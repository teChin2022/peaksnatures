import { afterEach, describe, expect, it, vi } from "vitest";
import { cronBillingDates } from "@/app/api/cron/billing/dates";
import { isHostBlocked } from "@/lib/plan-expiry";
import { walletBlockMessage, walletBlockNotice } from "./wallet-block";

/** Below zero on 10 Jan at 14:00 in Bangkok: the 11th is the host's, and bookings stop on the 12th. */
const host = { wallet_balance: -120, wallet_credit_limit: 0, wallet_negative_since: "2027-01-10T07:00:00Z" };
/** The cron's run on a Bangkok day: 00:01, which is 17:01 UTC the day before. */
const runOn = (day: string) => new Date(Date.parse(`${day}T00:01:00+07:00`));
const notice = (day: string, over: Partial<typeof host> = {}) => walletBlockNotice({ ...host, ...over }, cronBillingDates(runOn(day)));

afterEach(() => vi.useRealTimers());

describe("walletBlockNotice", () => {
  it("speaks twice: on the last day to top up, and on the day bookings stop", () => {
    const days = Array.from({ length: 20 }, (_, i) => `2027-01-${String(i + 10).padStart(2, "0")}`);
    expect(days.filter((day) => notice(day))).toEqual(["2027-01-11", "2027-01-12"]);
    expect(notice("2027-01-11")!.sms).toBe("กระเป๋าเงินติดลบ ฿120 การจองจะหยุด 12 ม.ค. กรุณาเติมเงิน");
    expect(notice("2027-01-12")!.sms).toBe("การจองใหม่ถูกระงับแล้ว กระเป๋าเงินติดลบ ฿120 กรุณาเติมเงิน");
  });

  // The message says bookings have stopped, so the booking routes must agree at that minute.
  it("says they have stopped only when they have", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    for (const hour of ["00:00:30", "07:00:00", "23:59:59"]) {
      const state = { plan_type: "commission", plan_free_expires_at: null, ...host, wallet_negative_since: new Date(`2027-01-10T${hour}+07:00`).toISOString() };
      for (const [day, stopped] of [["2027-01-11", false], ["2027-01-12", true]] as const) {
        vi.setSystemTime(runOn(day));
        expect(notice(day, state)!.text.includes("ถูกระงับแล้ว")).toBe(stopped);
        expect(isHostBlocked(state)).toBe(stopped);
      }
    }
  });

  it("is silent for a host within their credit limit, who is never stopped", () => {
    for (const day of ["2027-01-11", "2027-01-12"]) expect(notice(day, { wallet_credit_limit: 121 })).toBeNull();
    expect(notice("2027-01-11", { wallet_credit_limit: 120 })).not.toBeNull();
  });
});

describe("walletBlockMessage", () => {
  it("names the day bookings stop from the charge that took the wallet to ฿0", () => {
    const { sms, text, subject } = walletBlockMessage({ ...host, wallet_balance: 0 }, "2027-01-10");
    expect(sms).toBe("กระเป๋าเงินเหลือ ฿0 การจองจะหยุด 12 ม.ค. กรุณาเติมเงิน");
    expect(text).toContain("มากกว่า ฿0");
    expect(subject).toContain("12 ม.ค.");
  });

  it("names no day within the credit limit", () => {
    expect(walletBlockMessage({ ...host, wallet_credit_limit: 500 }, "2027-01-20").sms).toBe("กระเป๋าเงินติดลบ ฿120 กรุณาเติมเงิน");
  });

  // notifyHostAlert cuts an SMS at 70 characters.
  it("fits one SMS with a five-figure debt", () => {
    for (const wallet_credit_limit of [0, 99999])
      for (const today of ["2027-01-10", "2027-01-12"]) expect(walletBlockMessage({ ...host, wallet_balance: -12345, wallet_credit_limit }, today).sms.length).toBeLessThanOrEqual(70);
  });
});
