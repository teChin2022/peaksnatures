import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bookingsStopOn, freeTrialEndsAt, getPlanExpiryInfo, isHostBlocked } from "@/lib/plan-expiry";

const NOW = new Date("2026-06-10T12:00:00Z");
/** An expiry `days` before NOW, so daysSinceExpiry lands exactly on `days`. */
const expiryDaysAgo = (days: number) =>
  new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000).toISOString();

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

describe("getPlanExpiryInfo", () => {
  it("reports active for any plan that is not free", () => {
    for (const plan of ["commission", "fixed_rate", "enterprise"]) {
      expect(getPlanExpiryInfo(plan, expiryDaysAgo(30))).toEqual({
        phase: "active",
        daysSinceExpiry: null,
      });
    }
  });

  it("reports active for a free plan with no expiry set", () => {
    expect(getPlanExpiryInfo("free", null)).toEqual({
      phase: "active",
      daysSinceExpiry: null,
    });
  });

  it("counts down while the plan is still live", () => {
    expect(getPlanExpiryInfo("free", expiryDaysAgo(-10))).toEqual({
      phase: "active",
      daysSinceExpiry: -10,
    });
  });

  it("stays active for the whole of the expiry day itself", () => {
    // Day 0 is the last free day, not the first grace day — the same reading
    // every other end date on the platform gets.
    expect(getPlanExpiryInfo("free", expiryDaysAgo(0))).toEqual({
      phase: "active",
      daysSinceExpiry: 0,
    });
  });

  it("enters grace the day after expiry", () => {
    expect(getPlanExpiryInfo("free", expiryDaysAgo(1))).toEqual({
      phase: "grace",
      daysSinceExpiry: 1,
    });
  });

  it("blocks on the second day after expiry", () => {
    expect(getPlanExpiryInfo("free", expiryDaysAgo(2))).toEqual({ phase: "blocked", daysSinceExpiry: 2 });
  });

  it("stays blocked long after expiry", () => {
    expect(getPlanExpiryInfo("free", expiryDaysAgo(400))).toMatchObject({ phase: "blocked" });
  });

  it("falls back to blocked on an unparseable expiry instead of throwing", () => {
    // billingToday() raises RangeError on an invalid Date, and this function
    // gates the booking routes.
    expect(getPlanExpiryInfo("free", "not-a-date")).toEqual({
      phase: "blocked",
      daysSinceExpiry: null,
    });
  });
});

describe("getPlanExpiryInfo across the Bangkok day boundary", () => {
  /** What Postgres stores for a bare '2026-08-31' — 07:00 in Bangkok. */
  const EXPIRES = "2026-08-31T00:00:00Z";
  const at = (iso: string) => getPlanExpiryInfo("free", EXPIRES, new Date(iso)).phase;

  it("no longer expires the host mid-morning on their last free day", () => {
    // 08:00 on 31 Aug in Bangkok. Comparing instants put them in grace here.
    expect(at("2026-08-31T01:00:00Z")).toBe("active");
    // 23:00 on 31 Aug in Bangkok — still their day.
    expect(at("2026-08-31T16:00:00Z")).toBe("active");
  });

  it("turns over at Bangkok midnight", () => {
    expect(at("2026-08-31T16:59:59Z")).toBe("active");
    // 00:00 on 1 Sep in Bangkok.
    expect(at("2026-08-31T17:00:00Z")).toBe("grace");
  });

  it("gives the whole next day, then blocks from Bangkok midnight", () => {
    // 23:59:59 on 1 Sep in Bangkok.
    expect(at("2026-09-01T16:59:59Z")).toBe("grace");
    // 00:00 on 2 Sep in Bangkok.
    expect(at("2026-09-01T17:00:00Z")).toBe("blocked");
  });
});

describe("isHostBlocked", () => {
  it("blocks a free host only once the day after the last free day is over", () => {
    expect(isHostBlocked({ plan_type: "free", plan_free_expires_at: expiryDaysAgo(1) })).toBe(false);
    expect(isHostBlocked({ plan_type: "free", plan_free_expires_at: expiryDaysAgo(2) })).toBe(true);
  });

  it("never blocks a free host with no expiry set", () => {
    expect(isHostBlocked({ plan_type: "free", plan_free_expires_at: null })).toBe(false);
  });

  it("blocks a fixed-rate host on a past-due invoice, with no grace", () => {
    const base = { plan_type: "fixed_rate", plan_free_expires_at: null };
    expect(isHostBlocked({ ...base, has_past_due_invoice: true })).toBe(true);
    expect(isHostBlocked({ ...base, has_past_due_invoice: false })).toBe(false);
    expect(isHostBlocked(base)).toBe(false); // undefined is not blocked
  });

  describe("commission hosts", () => {
    const base = {
      plan_type: "commission",
      plan_free_expires_at: null,
      wallet_balance: -500,
      wallet_credit_limit: 100,
      wallet_negative_since: expiryDaysAgo(30),
    };

    it("blocks when the wallet has been past its credit limit for over a day", () => {
      expect(isHostBlocked(base)).toBe(true);
    });

    it("does not block while the clock has not started", () => {
      expect(isHostBlocked({ ...base, wallet_negative_since: null })).toBe(false);
      expect(isHostBlocked({ ...base, wallet_negative_since: undefined })).toBe(false);
    });

    it("does not block while the balance is still inside the credit limit", () => {
      expect(isHostBlocked({ ...base, wallet_balance: -50, wallet_credit_limit: 100 })).toBe(false);
      // All of it used is not.
      expect(isHostBlocked({ ...base, wallet_balance: -99, wallet_credit_limit: 100 })).toBe(false);
      expect(isHostBlocked({ ...base, wallet_balance: -100, wallet_credit_limit: 100 })).toBe(true);
    });

    it("blocks at exactly ฿0 and opens above it", () => {
      for (const wallet_credit_limit of [0, null]) {
        expect(isHostBlocked({ ...base, wallet_balance: -1, wallet_credit_limit })).toBe(true);
        expect(isHostBlocked({ ...base, wallet_balance: 0, wallet_credit_limit })).toBe(true);
        expect(isHostBlocked({ ...base, wallet_balance: 1, wallet_credit_limit })).toBe(false);
      }
    });

    // 10 Jan at any hour in Bangkok: the host has all of the 11th, and bookings stop on the 12th.
    it.each(["2027-01-10T00:00:00+07:00", "2027-01-10T06:59:00+07:00", "2027-01-10T23:59:59+07:00"])("at ฿0 since %s, gives the whole next day", (since) => {
      const state = { ...base, wallet_balance: 0, wallet_credit_limit: 0, wallet_negative_since: new Date(since).toISOString() };
      vi.setSystemTime(new Date("2027-01-11T23:59:59+07:00"));
      expect(isHostBlocked(state)).toBe(false);
      vi.setSystemTime(new Date("2027-01-12T00:00:00+07:00"));
      expect(isHostBlocked(state)).toBe(true);
    });
  });

  it("never blocks a host on an unrecognised plan", () => {
    expect(isHostBlocked({ plan_type: "enterprise", plan_free_expires_at: expiryDaysAgo(400) })).toBe(false);
  });
});

describe("freeTrialEndsAt", () => {
  it.each([
    ["a plain day", "2026-06-15T05:00:00Z", "2026-09-15"],
    // 01:00 on 1 March in Bangkok, still 28 February in UTC.
    ["the first hours of a Bangkok day", "2026-02-28T18:00:00Z", "2026-06-01"],
    ["across the year", "2026-12-20T05:00:00Z", "2027-03-20"],
    ["a day the last month lacks: later, never earlier", "2026-11-30T05:00:00Z", "2027-03-02"],
  ])("is 3 months after %s", (_, now, last) => {
    expect(freeTrialEndsAt(new Date(now))).toBe(`${last}T00:00:00.000Z`);
  });
});

// Pages and messages name this day; it must be the day isHostBlocked starts saying so.
describe("bookingsStopOn", () => {
  const start = "2026-12-30T03:00:00Z";

  it("is the second day after the last free day or the day the wallet emptied", () => {
    expect(bookingsStopOn(start)).toBe("2027-01-01");
    // 00:30 on the 31st in Bangkok, still the 30th in UTC.
    expect(bookingsStopOn("2026-12-30T17:30:00Z")).toBe("2027-01-02");
  });

  it.each([
    ["Free", { plan_type: "free", plan_free_expires_at: start }],
    ["Commission", { plan_type: "commission", plan_free_expires_at: null, wallet_balance: 0, wallet_credit_limit: 0, wallet_negative_since: start }],
  ])("is the first day %s is blocked", (_, state) => {
    const from = Date.parse(`${bookingsStopOn(start)}T00:00:00+07:00`);
    vi.setSystemTime(from - 1);
    expect(isHostBlocked(state)).toBe(false);
    vi.setSystemTime(from);
    expect(isHostBlocked(state)).toBe(true);
  });
});
