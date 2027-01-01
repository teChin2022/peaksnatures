import { billingTodayStr } from "@/lib/billing-dates";
import { fmtDateStr } from "@/lib/format-date";
import { GRACE_PERIOD_DAYS, walletBlockFrom } from "@/lib/plan-expiry";
import type { CronBillingDates } from "./dates";

/**
 * What a Commission host below zero is told: once two days before bookings stop, and
 * once on the first run after they have, as on the other plans. Null on any other day,
 * and for a debt within the host's credit limit, which never stops bookings.
 */
export function walletBlockNotice(
  host: { wallet_balance: number; wallet_credit_limit: number | null; wallet_negative_since: string },
  dates: Pick<CronBillingDates, "yesterday" | "dueWarnDay">,
): { sms: string; text: string; subject: string } | null {
  if (host.wallet_balance >= -(host.wallet_credit_limit ?? 0)) return null;
  const debt = `฿${Math.abs(host.wallet_balance).toLocaleString()}`;
  const blockDay = billingTodayStr(walletBlockFrom(host.wallet_negative_since));

  if (blockDay === dates.dueWarnDay) {
    const day = fmtDateStr(blockDay, "d MMM", "th");
    return {
      sms: `กระเป๋าเงินติดลบ ${debt} การจองจะหยุด ${day} กรุณาเติมเงิน`,
      text: `กระเป๋าเงินของคุณติดลบ ${debt} หากไม่เติมเงิน การจองใหม่จะถูกระงับตั้งแต่ ${day}`,
      subject: "การจองใหม่จะถูกระงับใน 2 วัน",
    };
  }
  if (blockDay === dates.yesterday) {
    return {
      sms: `การจองใหม่ถูกระงับแล้ว กระเป๋าเงินติดลบ ${debt} กรุณาเติมเงิน`,
      text: `การจองใหม่ถูกระงับแล้ว เพราะกระเป๋าเงินติดลบ ${debt} เกิน ${GRACE_PERIOD_DAYS} วัน กรุณาเติมเงินเพื่อเปิดรับการจองอีกครั้ง`,
      subject: "การจองถูกระงับ",
    };
  }
  return null;
}
