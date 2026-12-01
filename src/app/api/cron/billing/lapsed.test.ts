import { describe, expect, it } from "vitest";
import { lapsedInvoiceMessage, lapsedTermInvoice } from "./lapsed";
import { cronBillingDates } from "./dates";
import { billingTodayStr, isInvoiceBlocking } from "@/lib/billing-dates";
import { makeBillingConfig } from "../../../../../test/fixtures/db";

const CONFIG = makeBillingConfig({ fixed_rate_amount: 1500 });
const host = (fixed_rate_term_ends_at: string | null, fixed_rate_override: number | null = null) => ({
  fixed_rate_term_ends_at,
  fixed_rate_override,
});

/** The cron's 00:01 Bangkok run on the given Bangkok date. */
const runOn = (day: string) => cronBillingDates(new Date(`${day}T00:01:00+07:00`));

describe("lapsedTermInvoice", () => {
  it("bills the month on the 1st, due that same day", () => {
    expect(lapsedTermInvoice(host("2026-09-30"), false, CONFIG, runOn("2026-10-01"))).toMatchObject({
      amount: 1500,
      period_start: "2026-10-01",
      period_end: "2026-10-31",
      term_months: 1,
      due_date: "2026-10-01",
    });
  });

  it("lets an unpaid 1st-of-month bill take bookings all of the 1st, and blocks from 00:00 on the 2nd", () => {
    const invoice = { status: "pending", ...lapsedTermInvoice(host("2026-09-30"), false, CONFIG, runOn("2026-10-01"))! };
    // 23:59 on 1 Oct and 00:00:30 on 2 Oct in Bangkok.
    expect(isInvoiceBlocking(invoice, billingTodayStr(new Date("2026-10-01T16:59:00Z")))).toBe(false);
    expect(isInvoiceBlocking(invoice, billingTodayStr(new Date("2026-10-01T17:00:30Z")))).toBe(true);
  });

  // The free month this exists to close: September's invoice was overdue on
  // 1 Oct, so that run skipped them; they paid it on 2 Oct, and nothing billed
  // October until the 1 Nov run billed November.
  it("bills a late payer the whole current month the morning after they settle", () => {
    expect(lapsedTermInvoice(host("2026-09-30"), false, CONFIG, runOn("2026-10-03"))).toMatchObject({
      amount: 1500,
      period_start: "2026-10-01",
      period_end: "2026-10-31",
      due_date: "2026-10-08",
    });
  });

  it("charges the full month even on the last day of it — never a prorated stub", () => {
    expect(lapsedTermInvoice(host("2026-09-30"), false, CONFIG, runOn("2026-10-31"))).toMatchObject({
      amount: 1500,
      stub_amount: 0,
      period_start: "2026-10-01",
    });
  });

  it("catches up a month whose 1st-of-month run never happened", () => {
    expect(lapsedTermInvoice(host("2026-09-30"), false, CONFIG, runOn("2026-10-02"))).toMatchObject({
      period_start: "2026-10-01",
      amount: 1500,
    });
  });

  it("bills a host who never had a term", () => {
    expect(lapsedTermInvoice(host(null), false, CONFIG, runOn("2026-10-14"))).toMatchObject({
      period_start: "2026-10-01",
      period_end: "2026-10-31",
    });
  });

  it("bills a term that ended mid-month from the day after, never twice", () => {
    expect(lapsedTermInvoice(host("2026-10-12"), false, CONFIG, runOn("2026-10-14"))).toMatchObject({
      period_start: "2026-10-13",
      period_end: "2026-10-31",
      amount: 919, // 19 of 31 days
    });
  });

  it("prices off the host's own rate override", () => {
    expect(lapsedTermInvoice(host("2026-09-30", 900), false, CONFIG, runOn("2026-10-01"))).toMatchObject({
      amount: 900,
    });
  });

  describe("skips", () => {
    it("a host mid-term, who already paid up front", () => {
      expect(lapsedTermInvoice(host("2026-12-31"), false, CONFIG, runOn("2026-10-03"))).toBeNull();
    });

    it("a host on the last day of their term, which is still theirs", () => {
      expect(lapsedTermInvoice(host("2026-10-31"), false, CONFIG, runOn("2026-10-31"))).toBeNull();
    });

    // That invoice already blocks them; a second would only stack debt.
    it("a host who still owes an invoice", () => {
      expect(lapsedTermInvoice(host("2026-09-30"), true, CONFIG, runOn("2026-10-03"))).toBeNull();
    });
  });
});

describe("lapsedInvoiceMessage", () => {
  const bill = (day: string) => lapsedTermInvoice(host("2026-09-30"), false, CONFIG, runOn(day))!;

  // There is no 2-day reminder for a bill due the day it is issued.
  it("warns a 1st-of-month bill that bookings stop the next day", () => {
    expect(lapsedInvoiceMessage(bill("2026-10-01"), runOn("2026-10-01"))).toBe(
      "ใบแจ้งหนี้ประจำเดือนตุลาคม 2569 ฿1,500 ครบกำหนดชำระภายใน 1 ต.ค. หากไม่ชำระ การจองใหม่จะถูกระงับตั้งแต่ 2 ต.ค. กรุณาเข้าระบบเพื่อชำระเงิน",
    );
  });

  it("leaves a mid-month bill's text as it was", () => {
    expect(lapsedInvoiceMessage(bill("2026-10-03"), runOn("2026-10-03"))).toBe(
      "ใบแจ้งหนี้ประจำเดือนตุลาคม 2569 ฿1,500 ครบกำหนดชำระภายใน 8 ต.ค. กรุณาเข้าระบบเพื่อชำระเงิน",
    );
  });
});
