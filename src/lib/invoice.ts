import { billingTodayStr, isInvoiceBlocking } from "@/lib/billing-dates";

export interface InvoiceRow {
  id: string;
  amount: number;
  period_start: string;
  period_end: string;
  status: string;
  due_date: string;
  paid_at: string | null;
  term_months: number;
  discount_pct: number;
  slip_trans_ref: string | null;
  easyslip_verified: boolean;
}

/** Overdue from the day it blocks bookings, not only once the cron flips status. */
export function invoiceStatus(
  invoice: Pick<InvoiceRow, "status" | "due_date">,
  today = billingTodayStr(),
): string {
  return isInvoiceBlocking(invoice, today) ? "overdue" : invoice.status;
}
