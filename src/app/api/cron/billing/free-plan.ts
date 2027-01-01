import { billingTodayStr } from "@/lib/billing-dates";
import { fmtDateStr } from "@/lib/format-date";
import { bookingsStopOn } from "@/lib/plan-expiry";
import type { CronBillingDates } from "./dates";

/**
 * What a Free host is told: three days before the plan ends, on its last day, and on
 * the day bookings stop. Null on any other day. The SMS is cut at 70 characters.
 */
export function freePlanMessage(
  expiresAt: string,
  dates: Pick<CronBillingDates, "today" | "in3Days">,
): { sms: string; text: string; subject: string } | null {
  const last = billingTodayStr(new Date(expiresAt));
  const stop = bookingsStopOn(expiresAt);
  const lastDay = fmtDateStr(last, "d MMM", "th");
  const stopDay = fmtDateStr(stop, "d MMM", "th");
  const otherwise = `กรุณาเลือกแพลนใหม่ มิฉะนั้นการจองใหม่จะถูกระงับตั้งแต่ ${stopDay}`;

  if (last === dates.in3Days) {
    return {
      sms: `แพลนฟรีหมด ${lastDay} เลือกแพลนใหม่ก่อนการจองหยุด ${stopDay}`,
      text: `แพลนฟรีของคุณใช้ได้ถึง ${lastDay} ${otherwise}`,
      subject: "แพลนฟรีใกล้หมดอายุ",
    };
  }
  if (last === dates.today) {
    return {
      sms: `แพลนฟรีใช้ได้วันนี้วันสุดท้าย เลือกแพลนใหม่ก่อนการจองหยุด ${stopDay}`,
      text: `วันนี้เป็นวันสุดท้ายของแพลนฟรี ${otherwise}`,
      subject: "แพลนฟรีหมดวันนี้",
    };
  }
  if (stop === dates.today) {
    return {
      sms: "การจองใหม่ถูกระงับแล้ว แพลนฟรีหมดอายุ กรุณาเลือกแพลนใหม่",
      text: `การจองใหม่ถูกระงับแล้ว เพราะแพลนฟรีหมดอายุเมื่อ ${lastDay} กรุณาเลือกแพลนใหม่เพื่อเปิดรับการจองอีกครั้ง`,
      subject: "การจองถูกระงับ",
    };
  }
  return null;
}
