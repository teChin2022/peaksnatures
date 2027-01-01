import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { period, shortDay, sinceWhen, stamp, stay } from "./dates";
import type { PlatformBillingConfig } from "@/types/database";
import { guestStanding, hasActiveTerm, hostAlert, hostStanding, planPrice, type StandingHost } from "./standing";

const host = (over: Partial<StandingHost> = {}): StandingHost => ({
  plan_type: "commission", plan_free_expires_at: null, wallet_balance: 1130, wallet_credit_limit: 0, wallet_negative_since: null,
  fixed_rate_term_months: null, fixed_rate_term_ends_at: null, ...over,
});
const say = (h: StandingHost, blocked = false, due?: string) => {
  const { tone, title, note } = hostStanding(h, blocked, due ? { host_id: "h", amount: 2700, due_date: due } : undefined);
  return [tone, title, note];
};

// 00:30 on Dec 27 in Bangkok, still Dec 26 in UTC: every day below is Bangkok's.
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-26T17:30:00Z") }));
afterEach(() => void vi.useRealTimers());

describe("hostStanding", () => {
  it("Commission: the balance, and whether it is low", () => {
    expect(say(host())).toEqual(["", "Wallet ฿1,130", ""]);
    expect(say(host({ wallet_balance: 300 }))).toEqual(["", "Wallet ฿300", ""]);
    expect(say(host({ wallet_balance: 299 }))).toEqual(["warn", "Wallet ฿299", "Low, under ฿300"]);
    // Emptied on the 26th: today is their last day to top up.
    const emptied = { wallet_negative_since: "2026-12-26T03:00:00Z" };
    expect(say(host({ wallet_balance: 0, ...emptied }))).toEqual(["warn", "Wallet ฿0", "Bookings stop Dec 28"]);
    expect(say(host({ wallet_balance: -20, ...emptied }))).toEqual(["warn", "Wallet −฿20", "Bookings stop Dec 28"]);
    expect(say(host({ wallet_balance: -20, wallet_credit_limit: 500, ...emptied }))).toEqual(["warn", "Wallet −฿20", "Below zero"]);
    expect(say(host({ wallet_balance: -420 }), true)).toEqual(["bad", "Bookings blocked", "Wallet −฿420"]);
  });

  it("Fixed Rate: paid until, or the invoice that is not", () => {
    const fixed = host({ plan_type: "fixed_rate", fixed_rate_term_months: 12, fixed_rate_term_ends_at: "2027-11-30" });
    expect(say(fixed)).toEqual(["", "Paid until Nov 30, 2027", "12-month term"]);
    expect(say({ ...fixed, fixed_rate_term_months: 1 })[2]).toBe("Monthly");
    // Its term is written when the invoice is sent, so "Paid until" would be untrue here.
    expect(say(fixed, false, "2026-12-30")).toEqual(["warn", "Invoice due Dec 30", "Not paid yet"]);
    expect(say(fixed, true, "2026-12-01")).toEqual(["bad", "Bookings blocked", "Dec 1 invoice unpaid"]);
  });

  it("Fixed Rate: a term is paid through its last day, and lapsed after it", () => {
    const ends = (d: string | null) => say(host({ plan_type: "fixed_rate", fixed_rate_term_months: 3, fixed_rate_term_ends_at: d }));
    expect(ends("2026-12-27")[1]).toBe("Paid until Dec 27, 2026");
    expect(ends("2026-12-26")).toEqual(["warn", "Term ended Dec 26", "Next invoice not sent yet"]);
    expect(ends(null)).toEqual(["warn", "No term yet", ""]);
  });

  it("Free: until its last day, one more day, then blocked", () => {
    const free = (d: string | null, blocked = false) => say(host({ plan_type: "free", plan_free_expires_at: d }), blocked);
    expect(free(null)).toEqual(["", "Free, no end date", ""]);
    expect(free("2026-12-27")).toEqual(["", "Free until Dec 27, 2026", ""]);
    expect(free("2026-12-26")).toEqual(["warn", "Free ended Dec 26", "Bookings stop Dec 28"]);
    expect(free("2026-12-18", true)).toEqual(["bad", "Bookings blocked", "Free ended Dec 18"]);
    // Approved at 01:00 in Bangkok: the 24th there, though the timestamp says the 23rd.
    expect(free("2027-01-23T18:00:00Z")[1]).toBe("Free until Jan 24, 2027");
  });
});

describe("guestStanding", () => {
  const rooms = (...open: boolean[]) => open.map((is_active) => ({ quantity: 1, is_active }));
  const meets = (is_active: boolean, list: { quantity: number; is_active: boolean }[], blocked = false) => {
    const s = guestStanding({ is_active, rooms: list }, hostStanding(host({ wallet_balance: -420 }), blocked));
    return [s.tone, s.title, s.note];
  };

  it("offline comes first, then the host's block, then the houses", () => {
    expect(meets(false, rooms(true), true)).toEqual(["off", "Offline", "Guests cannot open the page"]);
    expect(meets(true, rooms(false), true)).toEqual(["bad", "Bookings blocked", "Wallet −฿420"]);
    expect(meets(true, rooms(false, false))).toEqual(["warn", "Nothing to book", "All 2 houses are closed"]);
    expect(meets(true, rooms(false))[2]).toBe("Its only house is closed");
    expect(meets(true, [])[2]).toBe("No house added yet");
    expect(meets(true, rooms(true, false))).toEqual(["ok", "Open for booking", "1 of 2 houses"]);
    expect(meets(true, rooms(true))[2]).toBe("1 house");
  });

  it("counts a house once per unit", () => {
    expect(meets(true, [{ quantity: 3, is_active: true }, { quantity: 1, is_active: false }])[2]).toBe("3 of 4 houses");
  });
});

describe("dates", () => {
  it("are Bangkok days, with the year only when it is not this one", () => {
    expect(shortDay("2026-12-01")).toBe("Dec 1");
    expect(shortDay("2025-12-01")).toBe("Dec 1, 2025");
    expect(stamp("2026-12-25T18:05:00Z")).toBe("Dec 26, 01:05");
    expect(stamp("2025-12-25T18:05:00Z")).toBe("Dec 26, 2025");
    expect(sinceWhen("2026-12-26T17:10:00Z")).toBe("today, 00:10");
    expect(sinceWhen("2026-12-26T11:40:00Z")).toBe("yesterday, 18:40");
    expect(sinceWhen("2026-12-24T04:05:00Z")).toBe("Dec 24, 11:05");
  });

  it("write a stay and an invoice's period once per shared month and year", () => {
    expect(stay("2026-12-28", "2026-12-30")).toBe("Dec 28–30");
    expect(stay("2025-12-28", "2025-12-30")).toBe("Dec 28–30, 2025");
    expect(stay("2026-12-31", "2027-01-02")).toBe("Dec 31 – Jan 2, 2027");
    expect(period("2026-09-21", "2026-11-30")).toBe("Sep 21 – Nov 30, 2026");
    expect(period("2026-12-01", "2027-02-28")).toBe("Dec 1, 2026 – Feb 28, 2027");
  });
});

describe("hostAlert", () => {
  const alert = (over: Partial<StandingHost>, blocked: boolean, due?: string, status = "approved") => {
    const a = hostAlert({ ...host(over), status }, blocked, due ? { host_id: "h", amount: 2700, due_date: due } : null);
    return a && [a.tone, a.title, a.text, a.link?.href];
  };

  it("stays quiet while guests can book", () => {
    expect(alert({}, false)).toBeNull();
    expect(alert({ plan_type: "free", plan_free_expires_at: "2027-01-31T00:00:00Z" }, false)).toBeNull();
    expect(alert({ plan_type: "fixed_rate", fixed_rate_term_ends_at: "2027-01-31" }, false, "2026-12-30")).toBeNull();
  });

  it("says why guests cannot book, and what opens it again", () => {
    expect(alert({ wallet_balance: -420, wallet_negative_since: "2026-12-15T03:00:00Z" }, true)).toEqual([
      "bad", "Guests cannot book", "The wallet has been at ฿0 or less since Dec 15. Bookings open again once it is above ฿0.", undefined,
    ]);
    expect(alert({ wallet_balance: -900, wallet_credit_limit: 500 }, true)![2]).toContain("above −฿500");
    expect(alert({ plan_type: "fixed_rate" }, true, "2026-12-01")).toEqual([
      "bad", "Guests cannot book", "The ฿2,700 invoice due Dec 1 is not paid. Bookings open again once it is.", "/admin/billing?status=overdue",
    ]);
    expect(alert({ plan_type: "free", plan_free_expires_at: "2026-12-18T00:00:00Z" }, true)![2]).toBe(
      "Free ended Dec 18 and bookings stopped Dec 20. Change the plan or its end date to open them.",
    );
  });

  it("warns on a host's last day before they are blocked", () => {
    expect(alert({ plan_type: "free", plan_free_expires_at: "2026-12-26T00:00:00Z" }, false)!.slice(0, 2)).toEqual(["warn", "Bookings stop on Dec 28"]);
    expect(alert({ wallet_balance: 0, wallet_negative_since: "2026-12-26T03:00:00Z" }, false)).toEqual([
      "warn", "Bookings stop on Dec 28", "The wallet is at ฿0. Bookings stay open if it is topped up above ฿0 before then.", undefined,
    ]);
    expect(alert({ wallet_balance: -20, wallet_credit_limit: 500, wallet_negative_since: "2026-12-26T03:00:00Z" }, false)).toBeNull();
  });

  it("sends someone still waiting to the approval list", () => {
    expect(alert({ plan_type: "free" }, false, undefined, "pending")![3]).toBe("/admin/hosts?status=pending");
  });
});

describe("planPrice", () => {
  const config = { commission_pct: 5, quick_commission_pct: 5, fixed_rate_amount: 900 } as PlatformBillingConfig;
  const none = { commission_pct_override: null, quick_commission_pct_override: null, fixed_rate_override: null };

  it("says what the plan costs this host, and whether the rate is their own", () => {
    expect(planPrice({ ...none, plan_type: "commission" }, config)).toBe("5%");
    expect(planPrice({ ...none, plan_type: "commission", commission_pct_override: 3 }, config)).toBe("3% guest, 5% quick, own rate");
    expect(planPrice({ ...none, plan_type: "fixed_rate" }, config)).toBe("฿900 a month");
    expect(planPrice({ ...none, plan_type: "fixed_rate", fixed_rate_override: 750 }, config)).toBe("฿750 a month, own rate");
    expect(planPrice({ ...none, plan_type: "free" }, config)).toBe("");
    expect(planPrice({ ...none, plan_type: "commission" }, null)).toBe("");
  });
});

it("hasActiveTerm: through the term's last day in Bangkok, on Fixed Rate only", () => {
  const ends = (d: string | null, plan_type = "fixed_rate") => hasActiveTerm(host({ plan_type, fixed_rate_term_ends_at: d }));
  expect([ends("2026-12-27"), ends("2026-12-26"), ends(null), ends("2026-12-27", "commission")]).toEqual([true, false, false, false]);
});
