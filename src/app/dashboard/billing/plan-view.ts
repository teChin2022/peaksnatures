import { cronBillingDates } from "@/app/api/cron/billing/dates";
import { computeImmediateFixedRateInvoice, fixedRateStartDate, renewalTermMonths, unpaidRenewalBill } from "@/lib/billing-calc";
import { billingToday, billingTodayStr } from "@/lib/billing-dates";
import type { InvoiceRow } from "@/lib/invoice";
import { bookingsStopOn, getPlanExpiryInfo } from "@/lib/plan-expiry";
import type { PlatformPayment } from "@/lib/platform-payment";
import type { FixedRateTermTier } from "@/types/database";

// What the host's billing page says, worked out with the rules the routes and the cron charge by.

/** The part of GET /api/host/billing this page reads. */
export interface BillingData {
  plan_type: "free" | "commission" | "fixed_rate";
  plan_free_expires_at: string | null;
  plan_pending_type: string | null;
  plan_pending_effective_at: string | null;
  plan_pending_term_months: number | null;
  wallet_balance: number;
  wallet_negative_since: string | null;
  wallet_credit_limit: number | null;
  effective_commission_pct: number | null;
  effective_quick_commission_pct: number | null;
  effective_fixed_rate: number | null;
  fixed_rate_term_months: number | null;
  fixed_rate_term_ends_at: string | null;
  fixed_rate_term_tiers: FixedRateTermTier[];
  platform_payment: PlatformPayment | null;
  /** The last 5, and only on Fixed Rate. */
  invoices: InvoiceRow[];
}

const DAY = 86_400_000;
/** YYYY-MM-DD, `days` later. */
export const addDays = (date: string, days: number) => new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);

/** Null: a free plan with no end date. */
export function freePlan(expiresAt: string | null, now = new Date()) {
  if (!expiresAt) return null;
  const { phase, daysSinceExpiry } = getPlanExpiryInfo("free", expiresAt, now);
  const until = billingTodayStr(new Date(expiresAt));
  return { phase, until, daysLeft: phase === "active" ? 1 - (daysSinceExpiry ?? 0) : 0, closesOn: bookingsStopOn(expiresAt) };
}

/** The Fixed Rate days already paid for, today included. Null: none left. */
export function paidTerm(data: BillingData, today = billingTodayStr()) {
  const until = data.fixed_rate_term_ends_at;
  if (data.plan_type !== "fixed_rate" || !until || until < today) return null;
  return { until, daysLeft: (Date.parse(until) - Date.parse(today)) / DAY + 1 };
}

const configOf = (data: BillingData) => ({ fixed_rate_amount: data.effective_fixed_rate ?? 0, fixed_rate_term_tiers: data.fixed_rate_term_tiers });

/** effective_fixed_rate already carries the host's own rate. */
const quoteFrom = (data: BillingData, months: number, start: Date) => computeImmediateFixedRateInvoice({ fixed_rate_override: null }, configOf(data), months, start);

/** What a term costs if it is paid for today, as /plan/switch and /plan/activate charge it. */
export const quoteTerm = (data: BillingData, months: number, today = billingToday()) => quoteFrom(data, months, fixedRateStartDate(data, today));

/** The term picked for a host at first: the one they have, or the shortest. */
export const usualTerm = (data: BillingData) => renewalTermMonths(data.plan_type === "fixed_rate" ? data.fixed_rate_term_months : null, configOf(data));

/** The bill the cron issues once a term of `months` ends on `until` (cron/billing/lapsed.ts): the same term again. */
export function nextBill(data: BillingData, until: string, months: number | null) {
  const issued = addDays(until, 1);
  const start = new Date(issued);
  const { amount, term_months } = quoteFrom(data, renewalTermMonths(months, configOf(data)), start);
  const due = cronBillingDates(start).lapsedTermDueDate;
  return { issued, due, closesOn: addDays(due, 1), months: term_months, amount };
}

const openBills = (invoices: InvoiceRow[]) =>
  invoices.filter((row) => row.status === "pending" || row.status === "overdue").sort((a, b) => a.due_date.localeCompare(b.due_date));

/** The unpaid invoice to settle first: the one due first, as /plan/switch picks it. */
export const openBill = (invoices: InvoiceRow[]) => openBills(invoices)[0] ?? null;

/** The unpaid renewal that another term or plan would cancel. Null while anything else is owed: that comes first. */
export const replaceableBill = (data: BillingData) => (openBills(data.invoices).length === 1 ? unpaidRenewalBill(data, data.invoices) : null);

export const paidBills = (invoices: InvoiceRow[]) => invoices.filter((row) => row.status === "paid");
