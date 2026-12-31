import type { ExpenseCategory, MonthSummary } from "@/lib/host-finance";

export interface ExpenseRow {
  id: string;
  spent_on: string;
  category: ExpenseCategory;
  amount: number;
  note: string | null;
}

/** A booking the month's income counts. */
export interface StayRow {
  id: string;
  guest_name: string;
  check_in: string;
  check_out: string;
  booking_source: string | null;
  total_price: number;
  amount_paid: number;
  room: { name: string } | null;
}

/** GET /api/host/expenses. */
export type MonthData = MonthSummary & { month: string; previousNet: number; bookings: StayRow[]; expenses: ExpenseRow[] };

/** Whole baht as ฿1,240; with satang always two places, ฿1,240.50. The sign is the caller's to add. */
export const baht = (n: number) => {
  const v = Math.abs(n);
  return `฿${v.toLocaleString("en-US", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
};
/** A profit, which can be a loss: "−฿8,436". */
export const netText = (n: number) => (n < 0 ? "−" : "") + baht(n);
/** Money out, taken off the profit; a net refund of commission is money back. */
export const takenOff = (n: number) => (n < 0 ? "+" : "−") + baht(n);
/** Money out in a list of money out: only money back needs a sign. */
export const spent = (n: number) => (n < 0 ? "+" : "") + baht(n);

const cents = (n: number) => Math.round(n * 100) / 100;
export const platformTotal = (m: MonthSummary) => cents(m.commission + m.planFees + m.aiFees);
export const moneyOut = (m: MonthSummary) => cents(platformTotal(m) + m.totalExpenses);
/** What the guest still has to pay for one booking. */
export const owed = (stay: Pick<StayRow, "total_price" | "amount_paid">) => Math.max(0, stay.total_price - stay.amount_paid);

/** The platform's charges of the month, the ones there are. */
export const platformCharges = (m: MonthSummary) => {
  const back = m.commission < 0;
  return ([
    [back ? "commissionRefund" : "commission", back ? "toWallet" : "fromWallet", m.commission],
    ["planFees", "byInvoice", m.planFees],
    ["aiFees", "fromWallet", m.aiFees],
  ] as const).filter(([, , amount]) => amount !== 0);
};
