import { after } from "next/server";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { logEvent, EventType } from "@/lib/history-log";
import { blockingInvoiceFilter } from "@/lib/billing-dates";
import { getEffectiveCommissionPct } from "@/lib/billing-calc";
import type { HostBlockState } from "@/lib/plan-expiry";
import type { PlatformBillingConfig } from "@/types/database";

// The billing calendar lives in its own import-free module so `"use client"`
// pages can share it; re-exported here so server callers keep one entry point.
export {
  BILLING_TIME_ZONE,
  billingToday,
  billingTodayStr,
  blockingInvoiceFilter,
} from "@/lib/billing-dates";

// Same arrangement for the pricing arithmetic: the admin "Set Plan" dialog and
// the host's term picker quote a term from the browser, so the formulas live in
// an import-free module and are re-exported here for server callers.
export {
  computeFixedRateInvoice,
  computeImmediateFixedRateInvoice,
  fixedRateStartDate,
  getEffectiveCommissionPct,
  getEffectiveFixedRate,
  getFixedRateDiscount,
  isValidTermMonths,
  beforeBill,
  unpaidRenewalBill,
} from "@/lib/billing-calc";

type ServiceClient = ReturnType<typeof createServiceRoleClient>;

/**
 * Get the platform billing config (singleton row).
 */
export async function getBillingConfig(): Promise<PlatformBillingConfig | null> {
  const supabase = createServiceRoleClient();
  const { data, error } = await supabase
    .from("platform_billing_config")
    .select("*")
    .limit(1)
    .single();

  if (error) {
    console.error("[Billing] Failed to fetch billing config:", error);
    return null;
  }
  return data as unknown as PlatformBillingConfig;
}

/** Host ids among `hostIds` that have an invoice blocking new bookings. */
export async function fetchPastDueHostIds(
  hostIds: string[],
  client?: ServiceClient,
): Promise<Set<string>> {
  if (hostIds.length === 0) return new Set();
  const supabase = client ?? createServiceRoleClient();
  const { data } = await supabase
    .from("invoices")
    .select("host_id")
    .in("host_id", hostIds)
    .or(blockingInvoiceFilter());
  return new Set(((data as { host_id: string }[] | null) ?? []).map((r) => r.host_id));
}

/** Single-host variant of fetchPastDueHostIds. */
export async function hasPastDueInvoice(
  hostId: string,
  client?: ServiceClient,
): Promise<boolean> {
  const supabase = client ?? createServiceRoleClient();
  const { data } = await supabase
    .from("invoices")
    .select("id")
    .eq("host_id", hostId)
    .or(blockingInvoiceFilter())
    .limit(1);
  return ((data as unknown[] | null)?.length ?? 0) > 0;
}

/**
 * Fetch the full state needed by isHostBlocked for a given host.
 * Does one hosts read and (for fixed_rate) one invoices read.
 */
export async function getHostBlockState(hostId: string): Promise<HostBlockState | null> {
  const supabase = createServiceRoleClient();
  const { data: hostRow } = await supabase
    .from("hosts")
    .select(HOST_BLOCK_COLUMNS)
    .eq("id", hostId)
    .single();

  if (!hostRow) return null;
  return hostBlockStateFrom(hostId, hostRow as unknown as HostBlockRow, supabase);
}

/**
 * The `hosts` columns hostBlockStateFrom needs. Exported so a caller that is
 * already reading the host — e.g. the booking route, which joins it off
 * `homestays` — can select exactly these and skip a second round trip.
 */
export const HOST_BLOCK_COLUMNS =
  "plan_type, plan_free_expires_at, wallet_balance, wallet_credit_limit, wallet_negative_since";

export interface HostBlockRow {
  plan_type: string;
  plan_free_expires_at: string | null;
  wallet_balance: number | null;
  wallet_credit_limit: number | null;
  wallet_negative_since: string | null;
}

/**
 * Build a HostBlockState from an already-fetched host row, doing only the one
 * lookup the row itself cannot answer (a fixed-rate host's past-due invoice).
 *
 * Split out of getHostBlockState so callers that hold the host row do not pay
 * for re-reading it, without either side re-deriving the mapping.
 */
export async function hostBlockStateFrom(
  hostId: string,
  host: HostBlockRow,
  client?: ServiceClient,
): Promise<HostBlockState> {
  const has_past_due_invoice =
    host.plan_type === "fixed_rate" ? await hasPastDueInvoice(hostId, client) : false;

  return {
    plan_type: host.plan_type,
    plan_free_expires_at: host.plan_free_expires_at,
    wallet_balance: host.wallet_balance ?? 0,
    wallet_credit_limit: host.wallet_credit_limit,
    wallet_negative_since: host.wallet_negative_since,
    has_past_due_invoice,
  };
}

/** "done": charged by this call, or back with the host. "nothing": none owed, or none to give back. "failed": queued. */
export type FeeOutcome = "done" | "nothing" | "failed";

/**
 * Deduct commission from host wallet when a booking is confirmed.
 * Awaited before the response when a guest's verified slip confirms a booking
 * (it is financial, so never deferred), and inside after() when a host
 * approves one. Its own log and low-balance alert run in after() either way.
 *
 * Idempotent: skips if commission already deducted (and not refunded).
 * Supports date-change cycles (deduct → refund → deduct).
 *
 * `commissionBaseOverride` is for callers that computed the base themselves
 * (quick bookings, charged on the room rate rather than total_price). They also
 * persist it to bookings.commission_base for the retry queue — passing it here
 * as well means a failed persist can't silently downgrade the charge to
 * total_price, which for a quick booking is often 0.
 */
export async function deductCommission(
  bookingId: string,
  commissionBaseOverride?: number,
): Promise<FeeOutcome> {
  const supabase = createServiceRoleClient();

  try {
    // A guest waits on this, so the booking, its homestay and host come in one
    // read, alongside the config: they were four reads in a row.
    const [{ data: bookingRow, error: bookingError }, config] = await Promise.all([
      supabase
        .from("bookings")
        .select("id, total_price, discount_amount, commission_base, homestay_id, booking_source, homestay:homestays(host_id, host:hosts(id, plan_type, commission_pct_override, quick_commission_pct_override, wallet_balance, wallet_credit_limit, name, email, phone, notification_preference, line_channel_access_token, line_user_id))")
        .eq("id", bookingId)
        .single(),
      getBillingConfig(),
    ]);

    const booking = bookingRow as {
      id: string;
      total_price: number;
      discount_amount: number | null;
      commission_base: number | null;
      homestay_id: string;
      booking_source: string | null;
      homestay: {
        host_id: string;
        host: {
          id: string;
          plan_type: string;
          commission_pct_override: number | null;
          quick_commission_pct_override: number | null;
          wallet_balance: number;
          wallet_credit_limit: number | null;
          name: string;
          email: string | null;
          phone: string | null;
          notification_preference: string | null;
          line_channel_access_token: string | null;
          line_user_id: string | null;
        } | null;
      } | null;
    } | null;
    const host = booking?.homestay?.host;
    if (bookingError || !booking || !host) {
      console.error("[Billing] Booking or its host not read for commission:", bookingId, bookingError);
      return retryLater(bookingId, "deduct_commission", bookingError?.message ?? "Booking or host not found");
    }

    // Only deduct for commission plan hosts
    if (host.plan_type !== "commission") {
      return "nothing";
    }

    if (!config) {
      console.error("[Billing] Cannot deduct commission: billing config not found");
      return retryLater(bookingId, "deduct_commission", "Billing config not found");
    }

    // Read off the row, not passed in, so retries and date-change re-deductions
    // charge the same channel's rate. Same rule as the dashboard's ⚡ quick badge.
    const quick = !!booking.booking_source && booking.booking_source !== "guest";
    const commissionPct = getEffectiveCommissionPct(host, config, quick);
    // Platform commission is charged on the original subtotal (GMV) so
    // a host-issued promo doesn't silently shrink the platform's cut.
    // total_price is post-discount; adding discount_amount reconstructs
    // the original subtotal.
    //
    // commission_base overrides that when set — quick bookings carry a
    // host-entered total_price (an OTA/walk-in figure that may be 0), so they
    // are charged on the room's own configured rate instead.
    const commissionBase =
      commissionBaseOverride ??
      booking.commission_base ??
      booking.total_price + (booking.discount_amount || 0);
    // Wallet stores integer baht. Floor sub-baht commissions up to 1 so
    // small bookings still deduct something instead of silently rounding to 0.
    const rawCommission = commissionBase * commissionPct / 100;
    const commissionAmount =
      rawCommission > 0 && rawCommission < 1 ? 1 : Math.round(rawCommission);

    if (commissionAmount <= 0) return "nothing";

    // Idempotency: skip if commission already deducted (and not refunded)
    const [{ count: commissionCount }, { count: refundCount }] = await Promise.all([
      supabase
        .from("wallet_transactions")
        .select("id", { count: "exact", head: true })
        .eq("reference_id", bookingId)
        .eq("type", "commission"),
      supabase
        .from("wallet_transactions")
        .select("id", { count: "exact", head: true })
        .eq("reference_id", bookingId)
        .eq("type", "refund"),
    ]);

    if ((commissionCount ?? 0) > (refundCount ?? 0)) {
      return "nothing";
    }

    // Call the atomic deduction function
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: result, error: deductError } = await (supabase.rpc as any)(
      "deduct_wallet_commission",
      {
        p_host_id: host.id,
        p_amount: commissionAmount,
        p_booking_id: bookingId,
        p_description: `Commission ${commissionPct}% on booking ${bookingId.slice(0, 8)}`,
      },
    );

    if (deductError) {
      console.error("[Billing] Commission deduction failed:", deductError);
      return retryLater(bookingId, "deduct_commission", deductError.message);
    }

    const row = (result as { new_balance: number; transaction_id: string | null }[])?.[0];
    // The RPC repeats the idempotency check above under the host lock, and
    // charges nothing when a concurrent confirmation or a retry got there first.
    // Logging that, or alerting on its balance, would report a charge that
    // never happened.
    if (!row?.transaction_id) return "nothing";
    const newBalance = row.new_balance ?? 0;

    // The charge is done. The log and the alert (LINE/SMS with retries) need not
    // hold up the guest's response; after() also nests in a caller's after().
    after(async () => {
      try {
        await logEvent({
          homestayId: booking.homestay_id,
          entityType: "billing",
          entityId: bookingId,
          eventType: EventType.COMMISSION_DEDUCTED,
          actorType: "system",
          actorId: null,
          data: {
            host_id: host.id,
            booking_id: bookingId,
            total_price: booking.total_price,
            discount_amount: booking.discount_amount || 0,
            booking_source: booking.booking_source,
            commission_base: commissionBase,
            commission_pct: commissionPct,
            commission_amount: commissionAmount,
            new_balance: newBalance,
          },
        });

        // Notify host if wallet balance went negative
        if (newBalance < 0) {
          const creditLimit = host.wallet_credit_limit ?? 0;
          const overLimit = newBalance < -creditLimit;
          await notifyNegativeBalance(host, newBalance, overLimit);
        }
      } catch (error) {
        console.error("[Billing] Commission log or alert failed:", error);
      }
    });
    return "done";
  } catch (error) {
    console.error("[Billing] Unexpected error in deductCommission:", error);
    return retryLater(bookingId, "deduct_commission", error instanceof Error ? error.message : String(error));
  }
}

/**
 * Refund commission to host wallet when a confirmed booking is cancelled
 * or when a date/room change requires recalculation.
 *
 * Refunds the exact amount from the original commission transaction.
 * No-op if no commission was ever deducted for this booking.
 * Idempotent: skips if already fully refunded (commissionCount <= refundCount).
 */
export async function refundCommission(bookingId: string): Promise<FeeOutcome> {
  const supabase = createServiceRoleClient();

  try {
    // Find the most recent commission transaction for this booking
    const { data: commissionTxns, error: txnError } = await supabase
      .from("wallet_transactions")
      .select("id, host_id, amount")
      .eq("reference_id", bookingId)
      .eq("type", "commission")
      .order("created_at", { ascending: false });

    if (txnError) {
      console.error("[Billing] Commission not read for refund:", bookingId, txnError);
      return retryLater(bookingId, "refund_commission", txnError.message);
    }
    if (!commissionTxns || commissionTxns.length === 0) {
      // No commission was deducted — nothing to refund (e.g. pending booking)
      return "nothing";
    }

    // Check if already fully refunded
    const { count: refundCount, error: refundCountError } = await supabase
      .from("wallet_transactions")
      .select("id", { count: "exact", head: true })
      .eq("reference_id", bookingId)
      .eq("type", "refund");

    // Unread is not zero: the RPC does not check again, so a refunded fee would be paid back twice.
    if (refundCountError) {
      console.error("[Billing] Refunds not read for booking:", bookingId, refundCountError);
      return retryLater(bookingId, "refund_commission", refundCountError.message);
    }
    if (commissionTxns.length <= (refundCount ?? 0)) {
      return "done";
    }

    // Use the most recent commission transaction for the refund amount
    const latestCommission = commissionTxns[0] as { id: string; host_id: string; amount: number };
    const refundAmount = Math.abs(latestCommission.amount);
    const hostId = latestCommission.host_id;

    if (refundAmount <= 0) return "nothing";

    // Fetch booking for logging context
    const { data: bookingRow } = await supabase
      .from("bookings")
      .select("homestay_id, total_price")
      .eq("id", bookingId)
      .single();

    const booking = bookingRow as { homestay_id: string; total_price: number } | null;

    // Call the atomic refund function
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: result, error: refundError } = await (supabase.rpc as any)(
      "refund_wallet_commission",
      {
        p_host_id: hostId,
        p_amount: refundAmount,
        p_booking_id: bookingId,
        p_description: `Commission refund for booking ${bookingId.slice(0, 8)}`,
      },
    );

    if (refundError) {
      console.error("[Billing] Commission refund failed:", refundError);
      return retryLater(bookingId, "refund_commission", refundError.message);
    }

    const newBalance = (result as { new_balance: number }[])?.[0]?.new_balance ?? 0;

    // Log the event
    if (booking) {
      await logEvent({
        homestayId: booking.homestay_id,
        entityType: "billing",
        entityId: bookingId,
        eventType: EventType.COMMISSION_REFUNDED,
        actorType: "system",
        actorId: null,
        data: {
          host_id: hostId,
          booking_id: bookingId,
          refund_amount: refundAmount,
          new_balance: newBalance,
        },
      });
    }
    return "done";
  } catch (error) {
    console.error("[Billing] Unexpected error in refundCommission:", error);
    return retryLater(bookingId, "refund_commission", error instanceof Error ? error.message : String(error));
  }
}

/**
 * Notify host when wallet balance goes negative after commission deduction.
 * Tries LINE → SMS → email in order until one succeeds.
 */
async function notifyNegativeBalance(
  host: {
    id: string;
    name: string;
    email: string | null;
    phone: string | null;
    notification_preference: string | null;
    line_channel_access_token: string | null;
    line_user_id: string | null;
  },
  balance: number,
  overLimit: boolean = false,
): Promise<void> {
  const urgencyPrefix = overLimit ? "URGENT: " : "";
  const message = overLimit
    ? `[Peaksnature] ${urgencyPrefix}ยอดเงินติดลบเกินวงเงินเครดิตของคุณ ฿${Math.abs(balance).toLocaleString()} — การรับจองใหม่จะถูกระงับหากยังไม่ชำระ / Your wallet is overdrawn beyond your credit limit (-฿${Math.abs(balance).toLocaleString()}). New bookings will be blocked until you top up.`
    : `[Peaksnature] ยอดเงินคงเหลือของคุณติดลบ ฿${Math.abs(balance).toLocaleString()} กรุณาเติมเงินเพื่อป้องกันการหยุดให้บริการ / Your wallet balance is -฿${Math.abs(balance).toLocaleString()}. Please top up to avoid service interruption.`;

  const preference = host.notification_preference || "sms";

  try {
    // LINE first if preferred and configured
    if (preference === "line" && host.line_channel_access_token && host.line_user_id) {
      const response = await fetch("https://api.line.me/v2/bot/message/push", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${host.line_channel_access_token}`,
        },
        body: JSON.stringify({
          to: host.line_user_id,
          messages: [{ type: "text", text: message }],
        }),
      });

      if (response.ok) {
        return;
      }
      console.error("[Billing] LINE notification failed, falling back to SMS");
    }

    // SMS fallback
    if (host.phone) {
      const { sendSms } = await import("@/lib/notifications");
      const result = await sendSms(host.phone, message);
      if (result.success) {
        return;
      }
      console.error("[Billing] SMS notification failed, falling back to email");
    }

    // Email fallback via Resend
    if (host.email) {
      const apiKey = (process.env.RESEND_API_KEY || "").replace(/["']/g, "").trim();
      if (!apiKey) {
        console.warn(`[Billing] Email fallback skipped — RESEND_API_KEY not configured`);
      } else {
        const { Resend } = await import("resend");
        const resend = new Resend(apiKey);
        const cleaned = (process.env.RESEND_FROM_EMAIL || "").replace(/["'\r\n]/g, "").trim();
        const fromEmail = cleaned
          ? cleaned.replace(/<([^>]+)>/, (_, email: string) => `<${email.replace(/\s+/g, "")}>`)
          : "Peaksnature <onboarding@resend.dev>";

        await resend.emails.send({
          from: fromEmail,
          to: [host.email],
          subject: `${urgencyPrefix}Peaksnature: Wallet balance is -฿${Math.abs(balance).toLocaleString()}`,
          text: message,
        });
        return;
      }
    }

    console.warn(`[Billing] Could not notify host ${host.id} about negative balance — no channel available`);
  } catch (error) {
    console.error("[Billing] Failed to send negative balance notification:", error);
  }
}

/**
 * Insert a row into billing_retry_queue so the cron can retry a failed
 * deduct/refund. Idempotent: skips if a pending row already exists for this
 * (booking_id, operation) — the partial unique index enforces this at the DB
 * level, so we just swallow conflicts.
 */
export async function enqueueBillingRetry(
  bookingId: string,
  operation: "deduct_commission" | "refund_commission",
  errorMessage: string | null,
): Promise<void> {
  const supabase = createServiceRoleClient();
  const { error } = await supabase
    .from("billing_retry_queue")
    .insert({
      booking_id: bookingId,
      operation,
      last_error: errorMessage,
    } as never);
  if (error && !String(error.message || "").toLowerCase().includes("duplicate")) {
    console.error("[Billing] Failed to enqueue retry:", error);
  }
}

/** Leaves a failed fee to the nightly cron. Never throws: the booking behind it is already saved. */
async function retryLater(
  bookingId: string,
  operation: "deduct_commission" | "refund_commission",
  reason: string,
): Promise<"failed"> {
  await enqueueBillingRetry(bookingId, operation, reason).catch((error) =>
    console.error("[Billing] Failed to enqueue retry:", error),
  );
  return "failed";
}

const MAX_RETRY_ATTEMPTS = 5;

/**
 * Process pending billing_retry_queue rows whose next_attempt_at has passed.
 * Called from the daily cron. Uses exponential backoff; escalates after
 * MAX_RETRY_ATTEMPTS and emits a BILLING_RETRY_EXHAUSTED event.
 */
export async function processBillingRetryQueue(): Promise<{
  processed: number;
  resolved: number;
  exhausted: number;
}> {
  const supabase = createServiceRoleClient();
  const { data: rows } = await supabase
    .from("billing_retry_queue")
    .select("id, operation, booking_id, attempts")
    .is("resolved_at", null)
    .lte("next_attempt_at", new Date().toISOString())
    .lt("attempts", MAX_RETRY_ATTEMPTS)
    .limit(100);

  const pending = (rows as {
    id: string;
    operation: "deduct_commission" | "refund_commission";
    booking_id: string;
    attempts: number;
  }[]) || [];

  let resolved = 0;
  let exhausted = 0;

  for (const row of pending) {
    const nextAttempts = row.attempts + 1;

    try {
      // Both are idempotent. A fee that turns out not to be owed (the host has left
      // Commission, say) is settled too: retrying it would only raise a false alarm.
      const outcome = row.operation === "deduct_commission"
        ? await deductCommission(row.booking_id)
        : await refundCommission(row.booking_id);

      if (outcome !== "failed") {
        await supabase
          .from("billing_retry_queue")
          .update({
            resolved_at: new Date().toISOString(),
            attempts: nextAttempts,
            last_attempt_at: new Date().toISOString(),
          } as never)
          .eq("id", row.id);
        resolved++;
        continue;
      }

      // Still unresolved — schedule next attempt with exponential backoff.
      const backoffMs = 60 * 60 * 1000 * Math.pow(2, nextAttempts); // 2h, 4h, 8h, 16h, 32h
      const nextAt = new Date(Date.now() + backoffMs).toISOString();

      if (nextAttempts >= MAX_RETRY_ATTEMPTS) {
        await supabase
          .from("billing_retry_queue")
          .update({
            attempts: nextAttempts,
            last_attempt_at: new Date().toISOString(),
            last_error: "Max attempts reached without resolution",
          } as never)
          .eq("id", row.id);

        const { data: bk } = await supabase
          .from("bookings")
          .select("homestay_id")
          .eq("id", row.booking_id)
          .single();

        await logEvent({
          homestayId: (bk as { homestay_id: string } | null)?.homestay_id || null,
          entityType: "billing",
          entityId: row.booking_id,
          eventType: EventType.BILLING_RETRY_EXHAUSTED,
          actorType: "system",
          actorId: null,
          data: { operation: row.operation, attempts: nextAttempts },
        });
        exhausted++;
      } else {
        await supabase
          .from("billing_retry_queue")
          .update({
            attempts: nextAttempts,
            last_attempt_at: new Date().toISOString(),
            next_attempt_at: nextAt,
          } as never)
          .eq("id", row.id);
      }
    } catch (err) {
      console.error(`[Billing] Retry ${row.id} threw:`, err);
      const backoffMs = 60 * 60 * 1000 * Math.pow(2, nextAttempts);
      await supabase
        .from("billing_retry_queue")
        .update({
          attempts: nextAttempts,
          last_attempt_at: new Date().toISOString(),
          next_attempt_at: new Date(Date.now() + backoffMs).toISOString(),
          last_error: err instanceof Error ? err.message : String(err),
        } as never)
        .eq("id", row.id);
    }
  }

  return { processed: pending.length, resolved, exhausted };
}
