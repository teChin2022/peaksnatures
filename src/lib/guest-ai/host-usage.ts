import type { Database } from "@/types/database";

type UsageRow = Pick<Database["public"]["Tables"]["ai_usage_daily"]["Row"], "day" | "replies" | "amount" | "charged_amount" | "charged_at">;

/** Why the assistant answers nobody although the host switched it on. */
export type GuestAiStop = "platform_off" | "platform_cap" | "host_cap" | "wallet_low";

/** What the host's ผู้ช่วย AI page shows about the assistant at work. */
export interface GuestAiUsage {
  today: number;
  month: number;
  /** Whole baht: what this month's days took from the wallet, or will. */
  monthCost: number;
}

/** Accrued baht as whole baht, up, as charge_guest_ai_usage does. In satang first: 0.1 + 0.2 is not 0.3. */
const wholeBaht = (amount: number) => Math.ceil(Math.round(amount * 100) / 100);
/** NUMERIC arrives as a string from PostgREST. */
const owed = (row: UsageRow) => (row.charged_at ? 0 : Number(row.amount));

/** `rows`: this month's days, and any older one still to be charged. `today` is billingTodayStr(). */
export function guestAiUsage(rows: UsageRow[], today: string): GuestAiUsage {
  const month = rows.filter((row) => row.day.slice(0, 7) === today.slice(0, 7));
  return {
    today: month.find((row) => row.day === today)?.replies ?? 0,
    month: month.reduce((sum, row) => sum + row.replies, 0),
    monthCost: month.reduce((sum, row) => sum + (row.charged_at ? (row.charged_amount ?? 0) : wholeBaht(owed(row))), 0),
  };
}

/** The wallet once everything owed and one more reply are charged: what reserve_guest_ai_reply holds against the floor. */
export const walletAfterReply = (balance: number, rows: UsageRow[], price: number) =>
  balance - wholeBaht(rows.reduce((sum, row) => sum + owed(row), 0) + price);

/** The answer reserve_guest_ai_reply (086) would give a guest now, in its order; null when it would answer. */
export function guestAiStop(p: {
  platformOn: boolean;
  platformCap: number;
  platformToday: number;
  hostCap: number;
  hostToday: number;
  price: number;
  walletAfter: number;
  walletFloor: number;
}): GuestAiStop | null {
  if (!p.platformOn) return "platform_off";
  if (p.platformToday >= p.platformCap) return "platform_cap";
  if (p.hostToday >= p.hostCap) return "host_cap";
  if (p.price > 0 && p.walletAfter < p.walletFloor) return "wallet_low";
  return null;
}
