import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseMock, type SupabaseMockOptions } from "../../../test/helpers/supabase";

const h = vi.hoisted(() => ({ createServiceRoleClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: vi.fn(),
  createServiceRoleClient: h.createServiceRoleClient,
}));

import { getAttention, getMonthSoFar } from "./data";

// 2026-12-25 10:00 Bangkok
const NOW = new Date("2026-12-25T03:00:00Z");
const boom = { error: { message: "boom" } };

const withClient = (options: SupabaseMockOptions) => {
  const sc = createSupabaseMock(options);
  h.createServiceRoleClient.mockReturnValue(sc);
  return sc;
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe("getMonthSoFar", () => {
  let id = 0;
  const booking = (created_at: string, total_price: number, discount_amount: number | null = 0) => ({ id: `b${id++}`, created_at, total_price, discount_amount });
  // bookings: rows, pending, sold. hosts: all, new.
  const tables = (rows: unknown[]): Record<string, unknown> => ({
    bookings: [{ data: rows }, { count: 6 }, { count: 1284 }],
    hosts: [{ count: 14 }, { count: 2 }],
    homestays: { data: [{ id: "h1", name: "Baan Suan" }], count: 17 },
  });
  const withRows = (rows: unknown[], over: Record<string, unknown> = {}) =>
    withClient({ tables: { ...tables(rows), ...over } as SupabaseMockOptions["tables"], rpc: { get_admin_revenue_total: { data: 4126300 } } });

  it("totals this month against the same days of last month, before discounts", async () => {
    const sc = withRows([
      booking("2026-12-02T03:00:00Z", 900, 100),
      booking("2026-12-24T03:00:00Z", 2000, null),
      booking("2026-11-25T03:00:00Z", 700),
      booking("2026-11-26T03:00:00Z", 9999), // after the 25th
    ]);
    expect(await getMonthSoFar(NOW)).toEqual({
      month: "December",
      current: { bookings: 2, value: 3000 },
      previous: { bookings: 1, value: 700, label: "Nov 1–25" },
      pendingBookings: 6,
      newHosts: 2,
      hosts: 14,
      homestays: [{ id: "h1", name: "Baan Suan" }],
      homestayCount: 17,
      allTime: { bookings: 1284, value: 4126300 },
    });
    // Same statuses as get_admin_revenue_total, from midnight Bangkok on the 1st.
    expect(sc.builderFor("bookings", 0).in).toHaveBeenCalledWith("status", ["confirmed", "completed"]);
    expect(sc.builderFor("bookings", 0).gte).toHaveBeenCalledWith("created_at", "2026-10-31T17:00:00.000Z");
    expect(sc.builderFor("bookings", 2).in).toHaveBeenCalledWith("status", ["confirmed", "completed"]);
    expect(sc.builderFor("hosts", 1).gte).toHaveBeenCalledWith("created_at", "2026-11-30T17:00:00.000Z");
  });

  // 30 Nov 17:30 UTC is 1 Dec 00:30 in Bangkok; 16:30 UTC is still 30 Nov.
  it("files a booking under its Bangkok month", async () => {
    withRows([booking("2026-11-30T17:30:00Z", 500), booking("2026-11-30T16:30:00Z", 300)]);
    const month = await getMonthSoFar(new Date("2026-12-31T03:00:00Z"));
    expect(month.current).toEqual({ bookings: 1, value: 500 });
    // On the 31st a 30-day month compares in full.
    expect(month.previous).toEqual({ bookings: 1, value: 300, label: "Nov 1–30" });
  });

  it("compares January with last December, and the 1st with a single day", async () => {
    withRows([booking("2026-12-01T03:00:00Z", 300), booking("2026-12-02T03:00:00Z", 400), booking("2027-01-01T02:00:00Z", 100)]);
    const month = await getMonthSoFar(new Date("2027-01-01T03:00:00Z"));
    expect(month.month).toBe("January");
    expect(month.current.value).toBe(100);
    expect(month.previous).toEqual({ bookings: 1, value: 300, label: "Dec 1" });
  });

  it.each([
    ["the bookings", { bookings: [boom, { count: 6 }, { count: 1 }] }],
    ["a count", { bookings: [{ data: [] }, boom, { count: 1 }] }],
    // A head request that fails with an empty body carries no error, only a null count.
    ["a count with no error", { hosts: [{}, { count: 2 }] }],
    ["the homestays", { homestays: boom }],
  ])("throws when %s cannot be read, never a zero", async (_what, over) => {
    withRows([], over);
    await expect(getMonthSoFar(NOW)).rejects.toBeTruthy();
  });

  it("throws when the all-time value cannot be read", async () => {
    withClient({ tables: tables([]) as SupabaseMockOptions["tables"], rpc: { get_admin_revenue_total: boom } });
    await expect(getMonthSoFar(NOW)).rejects.toBeTruthy();
  });
});

describe("getAttention", () => {
  const cronRow = { event_type: "cron_billing_success", created_at: "2026-12-24T17:01:00Z" };
  // hosts: pending, approved. history_logs: retries, rejected payments, billing run.
  const quiet = {
    hosts: [{ count: 0 }, { data: [] }],
    invoices: { count: 0 },
    history_logs: [{ count: 0 }, { data: [] }, { data: cronRow }],
    date_change_requests: { count: 0 },
    host_ai_settings: { count: 0 },
  };

  it("is empty with a healthy billing run when nothing waits", async () => {
    withClient({ tables: quiet });
    expect(await getAttention()).toEqual({
      items: [],
      cron: { ok: true, lastRun: "2026-12-24T17:01:00Z", lastStatus: "success" },
    });
  });

  it("gathers the work behind every row", async () => {
    withClient({
      tables: {
        ...quiet,
        hosts: [
          { count: 3 },
          { data: [{ id: "a", plan_type: "free", plan_free_expires_at: "2026-01-01", wallet_balance: 0, wallet_credit_limit: 0, wallet_negative_since: null }] },
        ],
        invoices: { count: 4 },
        history_logs: [{ count: 1 }, { data: [{ id: "l1" }, { id: "l2" }] }, { data: cronRow }],
        date_change_requests: { count: 1 },
        host_ai_settings: { count: 5 },
      },
    });
    const { items } = await getAttention();
    expect(items.map((i) => [i.key, i.count])).toEqual([
      ["hosts", 3], ["payments", 2], ["invoices", 4], ["retries", 1], ["blocked", 1], ["dateChanges", 1], ["guestAi", 5],
    ]);
  });

  it.each([
    ["pending hosts", { hosts: [boom, { data: [] }] }],
    ["approved hosts", { hosts: [{ count: 0 }, boom] }],
    ["invoices", { invoices: boom }],
    ["billing retries", { history_logs: [boom, { data: [] }, { data: cronRow }] }],
    ["rejected payments", { history_logs: [{ count: 0 }, boom, { data: cronRow }] }],
    ["date changes", { date_change_requests: boom }],
    ["guest AI requests", { host_ai_settings: boom }],
  ])("throws when %s cannot be read, so the page never says All clear", async (_what, over) => {
    withClient({ tables: { ...quiet, ...over } });
    await expect(getAttention()).rejects.toBeTruthy();
  });
});
