import type { HostBlockRow } from "@/lib/billing";
import { getEffectiveCommissionPct, getEffectiveFixedRate } from "@/lib/billing-calc";
import { billingTodayStr } from "@/lib/billing-dates";
import { fmtNetTHB, fmtTHB } from "@/lib/format-currency";
import { homestayHouseCount } from "@/lib/homestay-capacity";
import type { OpenInvoice } from "@/lib/host-blocked";
import { bookingsStopOn, getPlanExpiryInfo } from "@/lib/plan-expiry";
import { LOW_WALLET_THRESHOLD } from "@/lib/wallet-thresholds";
import type { PlatformBillingConfig } from "@/types/database";
import { dayOf, fullDay, shortDay } from "./dates";

/** One line on where something stands, and why. "ok" and "" are fine, "warn" needs a look, "bad" stops bookings. */
export interface Standing {
  tone: "" | "ok" | "warn" | "bad" | "off";
  title: string;
  note: string;
}

export interface StandingHost extends HostBlockRow {
  fixed_rate_term_months: number | null;
  fixed_rate_term_ends_at: string | null;
}

export const PLAN_LABELS: Record<string, string> = { free: "Free", commission: "Commission", fixed_rate: "Fixed Rate" };

export const termLabel = (months: number | null) => (months === 1 ? "Monthly" : `${months ?? "?"}-month term`);

export interface OwnRates {
  commission_pct_override: number | null;
  quick_commission_pct_override: number | null;
  fixed_rate_override: number | null;
}

/** What the plan costs this host: "5%", "3% guest, 5% quick, own rate", "฿750 a month, own rate". */
export function planPrice(h: OwnRates & { plan_type: string }, config: PlatformBillingConfig | null): string {
  if (!config || h.plan_type === "free") return "";
  if (h.plan_type === "fixed_rate") {
    return `${fmtTHB(getEffectiveFixedRate(h, config))} a month${h.fixed_rate_override ? ", own rate" : ""}`;
  }
  const guest = getEffectiveCommissionPct(h, config);
  const quick = getEffectiveCommissionPct(h, config, true);
  const own = h.commission_pct_override || h.quick_commission_pct_override ? ", own rate" : "";
  return (guest === quick ? `${guest}%` : `${guest}% guest, ${quick}% quick`) + own;
}

/**
 * Is this host mid-term on Fixed Rate? The same rule as `alreadyActiveFixedRate`
 * in api/admin/hosts/[id]/plan, so the form never offers a term the save would ignore.
 */
export const hasActiveTerm = (h: StandingHost): boolean =>
  h.plan_type === "fixed_rate" && !!h.fixed_rate_term_ends_at && h.fixed_rate_term_ends_at >= billingTodayStr();

/** The balance a Commission host is stopped at: ฿0, unless the database gives them credit. */
const stopLine = (h: StandingHost) => -(h.wallet_credit_limit ?? 0) || 0;

/** The day bookings stop for a host who can still take them but is running out of time, if nothing is done. */
function lastChance(h: StandingHost): string | null {
  if (h.plan_type === "commission") {
    return h.wallet_negative_since && (h.wallet_balance ?? 0) <= stopLine(h) ? bookingsStopOn(h.wallet_negative_since) : null;
  }
  const ends = h.plan_free_expires_at;
  return ends && getPlanExpiryInfo(h.plan_type, ends).phase === "grace" ? bookingsStopOn(ends) : null;
}

/**
 * Where a host stands with the platform. `blocked` comes from the booking gate
 * (isHostBlocked), so this only words the reason; it never decides it.
 */
export function hostStanding(h: StandingHost, blocked: boolean, invoice?: OpenInvoice): Standing {
  const stopped = (note: string): Standing => ({ tone: "bad", title: "Bookings blocked", note });

  if (h.plan_type === "commission") {
    const balance = h.wallet_balance ?? 0;
    const title = `Wallet ${fmtNetTHB(balance)}`;
    if (blocked) return stopped(title);
    if (balance >= LOW_WALLET_THRESHOLD) return { tone: "", title, note: "" };
    const stops = lastChance(h);
    return { tone: "warn", title, note: stops ? `Bookings stop ${shortDay(stops)}` : balance < 0 ? "Below zero" : `Low, under ${fmtTHB(LOW_WALLET_THRESHOLD)}` };
  }

  if (h.plan_type === "fixed_rate") {
    if (blocked) return stopped(invoice ? `${shortDay(invoice.due_date)} invoice unpaid` : "Invoice unpaid");
    // The term is written when its invoice is sent, so an unpaid term must not read "Paid until".
    if (invoice) return { tone: "warn", title: `Invoice due ${shortDay(invoice.due_date)}`, note: "Not paid yet" };
    const ends = h.fixed_rate_term_ends_at;
    if (!ends) return { tone: "warn", title: "No term yet", note: "" };
    if (ends < billingTodayStr()) return { tone: "warn", title: `Term ended ${shortDay(ends)}`, note: "Next invoice not sent yet" };
    return { tone: "", title: `Paid until ${fullDay(ends)}`, note: termLabel(h.fixed_rate_term_months) };
  }

  const ends = h.plan_free_expires_at;
  if (!ends) return { tone: "", title: "Free, no end date", note: "" };
  const ended = `Free ended ${shortDay(dayOf(ends))}`;
  if (blocked) return stopped(ended);
  if (getPlanExpiryInfo("free", ends).phase === "active") return { tone: "", title: `Free until ${fullDay(dayOf(ends))}`, note: "" };
  return { tone: "warn", title: ended, note: `Bookings stop ${shortDay(bookingsStopOn(ends))}` };
}

export interface HostAlert {
  tone: "warn" | "bad";
  title: string;
  text: string;
  link?: { href: string; label: string };
}

/** What has to be said before anything else on a host's page: guests cannot book, or soon won't be able to. */
export function hostAlert(h: StandingHost & { status: string }, blocked: boolean, invoice: OpenInvoice | null): HostAlert | null {
  if (h.status !== "approved") {
    return { tone: "warn", title: "Waiting for approval", text: "They cannot take bookings yet.", link: { href: "/admin/hosts?status=pending", label: "Approve or reject" } };
  }
  const ends = h.plan_type === "free" ? h.plan_free_expires_at : null;
  if (!blocked) {
    const stops = lastChance(h);
    if (!stops) return null;
    return {
      tone: "warn",
      title: `Bookings stop on ${shortDay(stops)}`,
      text: ends
        ? `Free ended ${shortDay(dayOf(ends))}. Change the plan or its end date to keep them open.`
        : `The wallet is at ${fmtNetTHB(h.wallet_balance ?? 0)}. Bookings stay open if it is topped up above ${fmtNetTHB(stopLine(h))} before then.`,
    };
  }
  const title = "Guests cannot book";
  if (h.plan_type === "commission") {
    const since = h.wallet_negative_since ? ` since ${shortDay(dayOf(h.wallet_negative_since))}` : "";
    return { tone: "bad", title, text: `The wallet has been at ฿0 or less${since}. Bookings open again once it is above ${fmtNetTHB(stopLine(h))}.` };
  }
  if (h.plan_type === "fixed_rate") {
    const which = invoice ? `The ${fmtTHB(invoice.amount)} invoice due ${shortDay(invoice.due_date)}` : "An invoice";
    // Billing's Overdue chip lists exactly the invoices that block.
    return { tone: "bad", title, text: `${which} is not paid. Bookings open again once it is.`, link: { href: "/admin/billing?status=overdue", label: "Open in Billing" } };
  }
  return {
    tone: "bad",
    title,
    text: `Free ended${ends ? ` ${shortDay(dayOf(ends))} and bookings stopped ${shortDay(bookingsStopOn(ends))}` : ""}. Change the plan or its end date to open them.`,
  };
}

/** What a guest meets on a homestay's page. */
export function guestStanding(
  homestay: { is_active: boolean; rooms: { quantity?: number | null; is_active?: boolean | null }[] },
  host: Standing | null,
): Standing {
  if (!homestay.is_active) return { tone: "off", title: "Offline", note: "Guests cannot open the page" };
  if (host?.tone === "bad") return host;
  const all = homestayHouseCount(homestay.rooms.map((r) => ({ quantity: r.quantity })));
  const open = homestayHouseCount(homestay.rooms);
  if (!open) {
    return {
      tone: "warn",
      title: "Nothing to book",
      note: all > 1 ? `All ${all} houses are closed` : all ? "Its only house is closed" : "No house added yet",
    };
  }
  return { tone: "ok", title: "Open for booking", note: open < all ? `${open} of ${all} houses` : `${all} ${all === 1 ? "house" : "houses"}` };
}
