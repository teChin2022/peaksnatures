import { describe, expect, it } from "vitest";
import { lapsedInvoiceMessage, lapsedTermInvoice, termExpiryMessage } from "./lapsed";
import { cronBillingDates } from "./dates";
import { billingTodayStr, isInvoiceBlocking } from "@/lib/billing-dates";
import { makeBillingConfig } from "../../../../../test/fixtures/db";

const CONFIG = makeBillingConfig({ fixed_rate_amount: 1500 });
const host = (
  fixed_rate_term_ends_at: string | null,
  fixed_rate_override: number | null = null,
  fixed_rate_term_months: number | null = null,
) => ({
  fixed_rate_term_ends_at,
  fixed_rate_override,
  fixed_rate_term_months,
});

// The owner's settings on 1 Dec 2569: no 1-month term on offer.
const TIERS_3_6_9 = makeBillingConfig({
  fixed_rate_amount: 750,
  fixed_rate_term_tiers: [
    { months: 3, discount_pct: 0 },
    { months: 6, discount_pct: 5 },
    { months: 9, discount_pct: 10 },
  ],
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

  describe("renews the term rather than falling back to monthly", () => {
    // 1 Dec 2569: a host on a 1-month term was billed ฿750 for one month
    // although only 3, 6 and 9-month terms were offered.
    it("bills the shortest offered term when the host's last one is no longer offered", () => {
      expect(lapsedTermInvoice(host("2026-11-30", null, 1), false, TIERS_3_6_9, runOn("2026-12-01"))).toMatchObject({
        amount: 2250,
        period_start: "2026-12-01",
        period_end: "2027-02-28",
        term_months: 3,
        discount_pct: 0,
        due_date: "2026-12-01",
      });
    });

    it("renews the host's own term with its discount", () => {
      expect(lapsedTermInvoice(host("2026-11-30", null, 6), false, TIERS_3_6_9, runOn("2026-12-01"))).toMatchObject({
        amount: 4275, // 750 × 6 × 95%
        period_start: "2026-12-01",
        period_end: "2027-05-31",
        term_months: 6,
        discount_pct: 5,
      });
    });

    it("bills a host who never had a term the shortest offered term", () => {
      expect(lapsedTermInvoice(host(null), false, TIERS_3_6_9, runOn("2026-12-14"))).toMatchObject({
        amount: 2250,
        period_start: "2026-12-01",
        period_end: "2027-02-28",
        term_months: 3,
        due_date: "2026-12-19",
      });
    });

    it("bills a term that ended mid-month from the day after, then the whole months", () => {
      expect(lapsedTermInvoice(host("2026-12-15", null, 3), false, TIERS_3_6_9, runOn("2026-12-17"))).toMatchObject({
        amount: 2637, // 16 of 31 days (387) + 3 × 750
        period_start: "2026-12-16",
        period_end: "2027-03-31",
        term_months: 3,
      });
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
      "ใบแจ้งหนี้ประจำเดือนตุลาคม 2569 ฿1,500 ครบกำหนดชำระภายใน 1 ต.ค. หากไม่ชำระ การจองใหม่จะถูกระงับตั้งแต่ 2 ต.ค. กรุณาเข้าระบบเพื่อชำระเงิน หรือเปลี่ยนเป็นแพลนค่าคอมมิชชั่น",
    );
  });

  it("names the months of a renewal longer than one", () => {
    const invoice = lapsedTermInvoice(host("2026-11-30", null, 1), false, TIERS_3_6_9, runOn("2026-12-01"))!;
    expect(lapsedInvoiceMessage(invoice, runOn("2026-12-01"))).toBe(
      "ใบแจ้งหนี้ต่ออายุ 3 เดือน (ธ.ค. 2569 – ก.พ. 2570) ฿2,250 ครบกำหนดชำระภายใน 1 ธ.ค. หากไม่ชำระ การจองใหม่จะถูกระงับตั้งแต่ 2 ธ.ค. กรุณาเข้าระบบเพื่อชำระเงิน หรือเปลี่ยนเป็นแพลนค่าคอมมิชชั่น",
    );
  });

  it("gives a mid-month bill no stop warning", () => {
    expect(lapsedInvoiceMessage(bill("2026-10-03"), runOn("2026-10-03"))).toBe(
      "ใบแจ้งหนี้ประจำเดือนตุลาคม 2569 ฿1,500 ครบกำหนดชำระภายใน 8 ต.ค. กรุณาเข้าระบบเพื่อชำระเงิน หรือเปลี่ยนเป็นแพลนค่าคอมมิชชั่น",
    );
  });
});

describe("termExpiryMessage — the alert 7 days before a term ends", () => {
  // Billed on the 1st and due that day: the only warning that comes in time.
  it("tells a term ending on a month's last day that the 1st's bill is due that day", () => {
    expect(termExpiryMessage(runOn("2026-12-24"))).toBe(
      "แพลน Fixed Rate จะหมดอายุใน 7 วัน (31 ธ.ค.) เข้าระบบต่ออายุรับส่วนลด หากไม่ต่ออายุก่อน ระบบจะออกใบแจ้งหนี้วันที่ 1 ม.ค. ครบกำหนดชำระภายในวันนั้น หากไม่ชำระ การจองใหม่จะถูกระงับตั้งแต่ 2 ม.ค.",
    );
    expect(termExpiryMessage(runOn("2027-02-21"))).toContain(
      "ระบบจะออกใบแจ้งหนี้วันที่ 1 มี.ค. ครบกำหนดชำระภายในวันนั้น หากไม่ชำระ การจองใหม่จะถูกระงับตั้งแต่ 2 มี.ค.",
    );
  });

  // Billed the day after it ends with 5 days to pay and a 2-day reminder.
  it("leaves a mid-month term's text as it was", () => {
    expect(termExpiryMessage(runOn("2026-12-08"))).toBe(
      "แพลน Fixed Rate จะหมดอายุใน 7 วัน (15 ธ.ค.) เข้าระบบต่ออายุรับส่วนลด",
    );
  });
});
