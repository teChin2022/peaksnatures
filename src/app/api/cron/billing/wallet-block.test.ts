import { afterEach, describe, expect, it, vi } from "vitest";
import { isHostBlocked } from "@/lib/plan-expiry";
import { cronBillingDates } from "./dates";
import { walletBlockNotice } from "./wallet-block";

/** Went below zero on 2 Jan at 14:00 in Bangkok, so bookings stop on 10 Jan at 14:00. */
const host = { wallet_balance: -120, wallet_credit_limit: 0, wallet_negative_since: "2027-01-02T07:00:00Z" };
/** The cron's run on a Bangkok day: 00:01, which is 17:01 UTC the day before. */
const runOn = (day: string) => new Date(Date.parse(`${day}T00:01:00+07:00`));
const notice = (day: string, over: Partial<typeof host> = {}) => walletBlockNotice({ ...host, ...over }, cronBillingDates(runOn(day)));

afterEach(() => vi.useRealTimers());

describe("walletBlockNotice", () => {
  it("speaks twice in the life of a debt: two days before bookings stop, and once they have", () => {
    const days = Array.from({ length: 20 }, (_, i) => `2027-01-${String(i + 3).padStart(2, "0")}`);
    expect(days.filter((day) => notice(day))).toEqual(["2027-01-08", "2027-01-11"]);
    expect(notice("2027-01-08")!.text).toContain("10 ม.ค.");
    expect(notice("2027-01-11")!.text).toContain("ถูกระงับแล้ว");
  });

  // The message says bookings have stopped, so the booking routes must agree by then.
  it("says they have stopped only when they have", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    for (const hour of ["00:00:30", "07:00:00", "23:59:59"]) {
      const since = new Date(Date.parse(`2027-01-02T${hour}+07:00`)).toISOString();
      vi.setSystemTime(runOn("2027-01-11"));
      expect(notice("2027-01-11", { wallet_negative_since: since })!.text).toContain("ถูกระงับแล้ว");
      expect(isHostBlocked({ plan_type: "commission", plan_free_expires_at: null, ...host, wallet_negative_since: since })).toBe(true);
    }
  });

  it("is silent for a host within their credit limit, who is never stopped", () => {
    for (const day of ["2027-01-08", "2027-01-11"]) expect(notice(day, { wallet_credit_limit: 120 })).toBeNull();
    expect(notice("2027-01-08", { wallet_credit_limit: 119 })).not.toBeNull();
  });

  // notifyHostAlert cuts an SMS at 70 characters.
  it("fits one SMS with a five-figure debt", () => {
    for (const day of ["2027-01-08", "2027-01-11"]) expect(notice(day, { wallet_balance: -12345 })!.sms.length).toBeLessThanOrEqual(70);
  });
});
