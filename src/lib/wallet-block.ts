import { billingTodayStr } from "@/lib/billing-dates";
import { fmtDateStr } from "@/lib/format-date";
import { bookingsStopOn } from "@/lib/plan-expiry";

/** A Commission host's wallet at ฿0 or less. */
interface EmptyWallet {
  wallet_balance: number;
  wallet_credit_limit: number | null;
  wallet_negative_since: string;
}

const withinCredit = (host: EmptyWallet) => host.wallet_balance > -(host.wallet_credit_limit ?? 0);

/** What the host is told, at the charge that emptied the wallet and by the nightly run. The SMS is cut at 70 characters. */
export function walletBlockMessage(host: EmptyWallet, today = billingTodayStr()): { sms: string; text: string; subject: string } {
  const wallet = host.wallet_balance < 0 ? `กระเป๋าเงินติดลบ ฿${Math.abs(host.wallet_balance).toLocaleString()}` : "กระเป๋าเงินเหลือ ฿0";
  const stop = bookingsStopOn(host.wallet_negative_since);
  if (withinCredit(host)) {
    const sms = `${wallet} กรุณาเติมเงิน`;
    return { sms, text: sms, subject: wallet };
  }
  if (today >= stop) {
    return {
      sms: `การจองใหม่ถูกระงับแล้ว ${wallet} กรุณาเติมเงิน`,
      text: `การจองใหม่ถูกระงับแล้ว เพราะ${wallet} กรุณาเติมเงินให้มากกว่า ฿0 เพื่อเปิดรับการจองอีกครั้ง`,
      subject: "การจองถูกระงับ",
    };
  }
  const day = fmtDateStr(stop, "d MMM", "th");
  return {
    sms: `${wallet} การจองจะหยุด ${day} กรุณาเติมเงิน`,
    text: `${wallet} หากไม่เติมเงินให้มากกว่า ฿0 การจองใหม่จะถูกระงับตั้งแต่ ${day}`,
    subject: `การจองใหม่จะถูกระงับ ${day}`,
  };
}

/**
 * What the nightly run tells them: once on their last day to top up, and once on the
 * day bookings stop. Null on any other night, and within their credit limit, which
 * never stops bookings.
 */
export function walletBlockNotice(host: EmptyWallet, { today, tomorrow }: { today: string; tomorrow: string }) {
  const stop = bookingsStopOn(host.wallet_negative_since);
  return !withinCredit(host) && (stop === today || stop === tomorrow) ? walletBlockMessage(host, today) : null;
}
