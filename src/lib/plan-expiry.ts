/**
 * Host block / plan expiry utilities.
 *
 * Free and Commission stop the same way: the host has the whole next day to put it
 * right, and bookings stop at 00:00 after that. Every boundary is a Bangkok
 * calendar day, and Day 0 is the day it starts:
 *   Free         Day 0 = plan_free_expires_at, the last free day
 *   Commission   Day 0 = wallet_negative_since, the day the wallet reached ฿0 or
 *                less (a credit limit, 0 unless set in the database, moves that line)
 *   Day +1 ............. Last day to choose a plan or top up
 *   Day +2 onwards ..... New bookings blocked
 *
 * Fixed-rate hosts get no such day: they are blocked the day after an unpaid
 * invoice passes its due_date. A bill issued on the 1st is due that day, so a
 * host who hasn't paid by the end of the 1st stops taking new bookings on the
 * 2nd; a bill issued on any other day is due in 5. GRACE_PERIOD_DAYS does not
 * apply to this plan.
 *
 * Who is told what, and when: cron/billing/free-plan.ts and lib/wallet-block.ts.
 */

import { billingToday, billingTodayStr } from "@/lib/billing-dates";

export type PlanPhase = "active" | "grace" | "blocked";

/** Months a newly approved host uses the platform free. The home page (`home.hosts` in messages/*.json) and the host manual say it too. */
export const FREE_TRIAL_MONTHS = 3;

/**
 * plan_free_expires_at for a host approved now, as the approve route writes it and the admin page
 * announces it. Counted from the Bangkok day; a day the last month lacks runs over (30 Nov gives 2 Mar).
 */
export function freeTrialEndsAt(now?: Date): string {
  const day = billingToday(now);
  day.setUTCMonth(day.getUTCMonth() + FREE_TRIAL_MONTHS);
  return day.toISOString();
}

/** Whole days a host keeps after Day 0. `billing.graceDesc` in messages/*.json says "today", so it holds only while this is 1. */
export const GRACE_PERIOD_DAYS = 1;

export interface PlanExpiryInfo {
  phase: PlanPhase;
  /** Days since expiry (negative = days until expiry). null if no expiry set. */
  daysSinceExpiry: number | null;
}

/**
 * Full state needed to determine whether a host is blocked.
 * For free-plan hosts only plan_type + plan_free_expires_at are needed; other
 * fields are ignored. Fixed-rate needs has_past_due_invoice. Commission needs
 * the wallet fields.
 */
export interface HostBlockState {
  plan_type: string;
  plan_free_expires_at: string | null;
  has_past_due_invoice?: boolean;
  wallet_balance?: number;
  wallet_credit_limit?: number | null;
  wallet_negative_since?: string | null;
}

/**
 * Determine the free-plan expiry phase for a host.
 *
 * Counts whole days on the Bangkok billing calendar rather than milliseconds
 * between instants. plan_free_expires_at is TIMESTAMPTZ, but every writer sends
 * a bare YYYY-MM-DD which Postgres stores at 00:00+00 — 07:00 in Bangkok. That
 * made a host told "free until the 31st" leave `active` at breakfast time on
 * the 31st, seventeen hours early.
 *
 * Day 0 — the expiry date itself — is a free day, matching every other end date
 * on the platform: a fixed-rate term is active on its last day, and an invoice
 * does not block until the day after its due_date.
 */
export function getPlanExpiryInfo(
  planType: string,
  planFreeExpiresAt: string | null,
  now: Date = new Date(),
): PlanExpiryInfo {
  if (planType !== "free" || !planFreeExpiresAt) {
    return { phase: "active", daysSinceExpiry: null };
  }

  const expiresAt = new Date(planFreeExpiresAt);
  if (Number.isNaN(expiresAt.getTime())) {
    // Unreachable from the TIMESTAMPTZ column, but this function gates six
    // booking routes and billingToday() throws a RangeError on an invalid
    // Date. Keep the outcome the millisecond arithmetic used to produce for a
    // bad value rather than 500-ing the booking path.
    return { phase: "blocked", daysSinceExpiry: null };
  }

  // Both anchors are UTC midnight, so the gap is an exact multiple of a day.
  const daysSinceExpiry = Math.round(
    (billingToday(now).getTime() - billingToday(expiresAt).getTime()) / 86_400_000,
  );

  if (daysSinceExpiry <= 0) return { phase: "active", daysSinceExpiry };
  return { phase: daysSinceExpiry <= GRACE_PERIOD_DAYS ? "grace" : "blocked", daysSinceExpiry };
}

/**
 * The first Bangkok day (YYYY-MM-DD) without new bookings for a host who does nothing:
 * `start` is a Free host's plan_free_expires_at or a Commission host's wallet_negative_since.
 */
export function bookingsStopOn(start: string): string {
  const day = billingToday(new Date(start));
  day.setUTCDate(day.getUTCDate() + GRACE_PERIOD_DAYS + 1);
  return day.toISOString().slice(0, 10);
}

/**
 * Check if a host is soft-blocked from new bookings.
 * Behavior depends on plan_type:
 * - free: blocked after GRACE_PERIOD_DAYS past plan_free_expires_at
 * - fixed_rate: blocked if has_past_due_invoice is true (no grace)
 * - commission: blocked from bookingsStopOn(wallet_negative_since) while the balance is at ฿0
 *   or less (at the credit limit or past it, for a host who has one)
 */
export function isHostBlocked(state: HostBlockState): boolean {
  if (state.plan_type === "free") {
    return getPlanExpiryInfo("free", state.plan_free_expires_at).phase === "blocked";
  }

  if (state.plan_type === "fixed_rate") {
    return state.has_past_due_invoice === true;
  }

  if (state.plan_type === "commission") {
    if (!state.wallet_negative_since) return false;
    if ((state.wallet_balance ?? 0) > -(state.wallet_credit_limit ?? 0)) return false;
    return billingTodayStr() >= bookingsStopOn(state.wallet_negative_since);
  }

  return false;
}
