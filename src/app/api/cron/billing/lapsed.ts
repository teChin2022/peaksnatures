import { computeImmediateFixedRateInvoice, fixedRateStartDate, renewalTermMonths } from "@/lib/billing-calc";
import { fmtDateStr } from "@/lib/format-date";
import type { Host, PlatformBillingConfig } from "@/types/database";
import type { CronBillingDates } from "./dates";

/**
 * The invoice the daily cron issues a Fixed Rate host whose term has run out,
 * or null when they are not due one.
 *
 * This used to run on the 1st only. A cron that missed the 1st billed no
 * monthly host that month, and a host who settled last month's overdue invoice
 * mid-month was never billed for the current one — the 1st had skipped them
 * for owing, and the next 1st billed the next month. Now any day that finds a
 * lapsed term bills it.
 *
 * It renews the host's last term with its discount, or the shortest term
 * still offered (renewalTermMonths): a 3-month host is not dropped to monthly
 * billing at the full rate, and a 1-month term is billed only while it is
 * offered. Whole months from the 1st of the current month, whatever day the
 * host is caught, priced exactly like the host's own renewal, which
 * fixedRateStartDate also puts on the 1st, so waiting for this and paying up
 * front cost the same. (The one exception is fixedRateStartDate's: a term that
 * ended mid-month is billed from the day after, never twice for days it
 * already covered.)
 *
 * Kept out of route.ts so it is testable without the whole Supabase surface.
 */
export function lapsedTermInvoice(
  host: Pick<Host, "fixed_rate_override" | "fixed_rate_term_ends_at" | "fixed_rate_term_months">,
  hasOpenInvoice: boolean,
  config: PlatformBillingConfig,
  dates: Pick<CronBillingDates, "todayDate" | "today" | "lapsedTermDueDate">,
) {
  // Mid-term hosts already paid upfront. A term is active on its last day.
  if (host.fixed_rate_term_ends_at && host.fixed_rate_term_ends_at >= dates.today) return null;
  // Never stack a second bill on an unpaid one: that invoice already blocks
  // them, and the month they settle it in is billed the day after.
  if (hasOpenInvoice) return null;

  return {
    ...computeImmediateFixedRateInvoice(
      host,
      config,
      renewalTermMonths(host.fixed_rate_term_months, config),
      fixedRateStartDate({ ...host, plan_type: "fixed_rate" }, dates.todayDate),
    ),
    due_date: dates.lapsedTermDueDate,
  };
}

/** The host's SMS/LINE for a lapsed-term invoice. */
export function lapsedInvoiceMessage(
  invoice: { amount: number; period_start: string; period_end: string; due_date: string; term_months: number },
  dates: Pick<CronBillingDates, "today" | "tomorrow">,
): string {
  const title =
    invoice.term_months > 1
      ? `ต่ออายุ ${invoice.term_months} เดือน (${fmtDateStr(invoice.period_start, "MMM yyyy", "th")} – ${fmtDateStr(invoice.period_end, "MMM yyyy", "th")})`
      : `ประจำเดือน${fmtDateStr(invoice.period_start, "MMMM yyyy", "th")}`; // e.g. "ประจำเดือนพฤษภาคม 2569"
  const dueLabel = fmtDateStr(invoice.due_date, "d MMM", "th");
  // A bill due the day it is issued gets no 2-day reminder, so warn here.
  const blockNote =
    invoice.due_date === dates.today
      ? ` หากไม่ชำระ การจองใหม่จะถูกระงับตั้งแต่ ${fmtDateStr(dates.tomorrow, "d MMM", "th")}`
      : "";
  return `ใบแจ้งหนี้${title} ฿${invoice.amount.toLocaleString()} ครบกำหนดชำระภายใน ${dueLabel}${blockNote} กรุณาเข้าระบบเพื่อชำระเงิน`;
}
