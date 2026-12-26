import { describe, expect, it } from "vitest";
import { lapsedTermInvoice } from "@/app/api/cron/billing/lapsed";
import { cronBillingDates } from "@/app/api/cron/billing/dates";
import type { InvoiceRow } from "@/components/dashboard/invoice-summary";
import type { PlatformBillingConfig } from "@/types/database";
import { freePlan, nextBill, openBill, paidBills, paidTerm, quoteTerm, type BillingData } from "./plan-view";

const TIERS = [{ months: 1, discount_pct: 0 }, { months: 3, discount_pct: 0 }, { months: 6, discount_pct: 8 }, { months: 12, discount_pct: 15 }];
const data = (over: Partial<BillingData> = {}): BillingData => ({
  plan_type: "commission", plan_free_expires_at: null, plan_pending_type: null, plan_pending_effective_at: null, plan_pending_term_months: null,
  wallet_balance: 1250, wallet_negative_since: null, effective_commission_pct: 3, effective_quick_commission_pct: 1, effective_fixed_rate: 590,
  fixed_rate_term_months: null, fixed_rate_term_ends_at: null, fixed_rate_term_tiers: TIERS, platform_payment: null, invoices: [], ...over,
});
const invoice = (over: Partial<InvoiceRow>): InvoiceRow => ({
  id: "i", amount: 590, period_start: "2026-12-01", period_end: "2026-12-31", status: "paid", due_date: "2026-12-01", paid_at: "2026-12-01T02:00:00Z",
  term_months: 1, discount_pct: 0, slip_trans_ref: null, easyslip_verified: true, ...over,
});
/** A moment on that day in Bangkok that UTC still counts as the day before. */
const justAfterMidnight = (day: string) => new Date(Date.parse(`${day}T00:30:00+07:00`));
const day = (value: string) => new Date(`${value}T00:00:00Z`);

describe("freePlan", () => {
  const END = "2026-12-22T00:00:00+00:00";

  it("counts today, and names the first day guests are refused", () => {
    expect(freePlan("2027-01-31T00:00:00+00:00", justAfterMidnight("2026-12-26"))).toEqual({ phase: "active", until: "2027-01-31", daysLeft: 37, closesOn: "2027-02-07" });
  });

  it.each([
    ["2026-12-22", "active", 1],
    ["2026-12-23", "grace", 0],
    ["2026-12-28", "grace", 0],
    ["2026-12-29", "blocked", 0],
  ])("on %s the plan is %s", (today, phase, daysLeft) => {
    expect(freePlan(END, justAfterMidnight(today))).toEqual({ phase, until: "2026-12-22", daysLeft, closesOn: "2026-12-29" });
  });

  it("has nothing to count without an end date", () => {
    expect(freePlan(null)).toBeNull();
  });
});

describe("paidTerm", () => {
  const term = (ends: string | null) => data({ plan_type: "fixed_rate", fixed_rate_term_months: 6, fixed_rate_term_ends_at: ends });

  // The server counts today when it records forfeited_days; the old page showed one day less in one place.
  it("counts today, like the server's forfeited days", () => {
    expect(paidTerm(term("2027-03-31"), "2026-12-26")).toEqual({ until: "2027-03-31", daysLeft: 96 });
    expect(paidTerm(term("2026-12-26"), "2026-12-26")).toEqual({ until: "2026-12-26", daysLeft: 1 });
  });

  it("is over the day after it ends, and on any other plan", () => {
    expect(paidTerm(term("2026-12-25"), "2026-12-26")).toBeNull();
    expect(paidTerm(term(null), "2026-12-26")).toBeNull();
    expect(paidTerm(data({ fixed_rate_term_ends_at: "2027-03-31" }), "2026-12-26")).toBeNull();
  });
});

describe("quoteTerm", () => {
  it("sells the rest of this month and then whole months to a host coming from another plan", () => {
    expect(TIERS.map(({ months }) => quoteTerm(data(), months, day("2026-12-26")).amount)).toEqual([114, 1884, 3371, 6132]);
  });

  it("starts the day after the paid term for a host who pays ahead", () => {
    const quote = quoteTerm(data({ plan_type: "fixed_rate", fixed_rate_term_months: 6, fixed_rate_term_ends_at: "2027-03-31" }), 6, day("2026-12-26"));
    expect(quote).toMatchObject({ amount: 3257, stub_amount: 0, period_start: "2027-04-01", period_end: "2027-09-30" });
  });
});

// The payment screen promised the monthly rate on the 1st after a 6-month term; the cron bills 6 months again.
describe("nextBill", () => {
  it.each([[1, 590], [3, 1770], [6, 3257], [12, 6018]])("bills %i month(s) again when they run out", (months, amount) => {
    expect(nextBill(data(), "2027-06-30", months)).toEqual({ issued: "2027-07-01", due: "2027-07-01", closesOn: "2027-07-02", months, amount });
  });

  it("is the very invoice the cron issues", () => {
    for (const [end, months] of [["2027-03-31", 6], ["2027-01-15", 3], ["2026-12-31", 1], ["2027-02-28", 9]] as const) {
      const next = nextBill(data(), end, months);
      const issued = lapsedTermInvoice(
        { fixed_rate_override: null, fixed_rate_term_ends_at: end, fixed_rate_term_months: months },
        false,
        { fixed_rate_amount: 590, fixed_rate_term_tiers: TIERS } as unknown as PlatformBillingConfig,
        cronBillingDates(justAfterMidnight(next.issued)),
      );
      expect(issued).toMatchObject({ amount: next.amount, due_date: next.due, term_months: next.months, period_start: next.issued });
    }
  });
});

describe("invoices", () => {
  const rows = [
    invoice({ id: "new", status: "pending", due_date: "2027-01-01" }),
    invoice({ id: "old", status: "overdue", due_date: "2026-12-01" }),
    invoice({ id: "paid", status: "paid" }),
    invoice({ id: "void", status: "void" }),
  ];

  // /plan/switch asks for the oldest one first.
  it("asks for the open one due first", () => {
    expect(openBill(rows)?.id).toBe("old");
    expect(openBill([invoice({})])).toBeNull();
  });

  it("lists only what was paid", () => {
    expect(paidBills(rows).map((row) => row.id)).toEqual(["paid"]);
  });
});
