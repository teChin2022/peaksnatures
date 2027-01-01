import { afterEach, describe, expect, it, vi } from "vitest";
import { getPlanExpiryInfo } from "@/lib/plan-expiry";
import { cronBillingDates } from "./dates";
import { freePlanMessage } from "./free-plan";

/** The cron's run on a Bangkok day: 00:01, which is 17:01 UTC the day before. */
const runOn = (day: string) => new Date(Date.parse(`${day}T00:01:00+07:00`));
const told = (ends: string, day: string) => freePlanMessage(ends, cronBillingDates(runOn(day)));
const JANUARY = Array.from({ length: 31 }, (_, i) => `2027-01-${String(i + 1).padStart(2, "0")}`);

afterEach(() => vi.useRealTimers());

// A bare date as the admin form writes it, and an approval at 01:00 in Bangkok on the 10th, which UTC calls the 9th.
describe.each(["2027-01-10T00:00:00+00:00", "2027-01-09T18:00:00+00:00"])("freePlanMessage, last free day 10 Jan (%s)", (ends) => {
  it("speaks three times, and names the day bookings stop while there is time", () => {
    expect(JANUARY.filter((day) => told(ends, day))).toEqual(["2027-01-07", "2027-01-10", "2027-01-12"]);
    expect(told(ends, "2027-01-07")!.sms).toBe("แพลนฟรีหมด 10 ม.ค. เลือกแพลนใหม่ก่อนการจองหยุด 12 ม.ค.");
    expect(told(ends, "2027-01-10")!.sms).toContain("หยุด 12 ม.ค.");
    expect(told(ends, "2027-01-12")!.text).toContain("หมดอายุเมื่อ 10 ม.ค.");
  });

  it("says bookings have stopped only when they have", () => {
    for (const day of JANUARY) {
      const stopped = told(ends, day)?.text.includes("ถูกระงับแล้ว");
      if (stopped !== undefined) expect(getPlanExpiryInfo("free", ends, runOn(day)).phase === "blocked").toBe(stopped);
    }
  });

  it("is inside the days the route reads from the database", () => {
    for (const day of JANUARY.filter((d) => told(ends, d))) {
      const { freeStoppedDay, in3DaysNext } = cronBillingDates(runOn(day));
      expect(Date.parse(ends)).toBeGreaterThanOrEqual(Date.parse(`${freeStoppedDay}T00:00:00+07:00`));
      expect(Date.parse(ends)).toBeLessThan(Date.parse(`${in3DaysNext}T00:00:00+07:00`));
    }
  });
});

it("fits one SMS, whatever the month", () => {
  for (let month = 1; month <= 12; month++) {
    const ends = `2027-${String(month).padStart(2, "0")}-26T00:00:00Z`;
    for (const offset of [-3, 0, 2]) {
      const day = new Date(Date.parse(ends) + offset * 86_400_000).toISOString().slice(0, 10);
      expect(told(ends, day)!.sms.length).toBeLessThanOrEqual(70);
    }
  }
});
