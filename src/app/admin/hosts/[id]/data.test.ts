import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseMock, type QueryResponse } from "../../../../../test/helpers/supabase";

const h = vi.hoisted(() => ({ createServiceRoleClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: vi.fn(),
  createServiceRoleClient: h.createServiceRoleClient,
}));

import { getAdminHostDetail } from "./data";

const HOST_ID = "11111111-1111-4111-8111-111111111111";
const host = {
  id: HOST_ID,
  user_id: "user-1",
  name: "Somchai",
  email: "somchai@example.com",
  phone: null,
  status: "approved",
  is_verified: true,
  created_at: "2026-01-01T00:00:00Z",
  commission_pct_override: null,
  quick_commission_pct_override: null,
  fixed_rate_override: null,
  fixed_rate_term_months: null,
  fixed_rate_term_ends_at: null,
  plan_type: "commission",
  plan_free_expires_at: null,
  wallet_balance: 120,
  wallet_credit_limit: 0,
  wallet_negative_since: null,
};
const invoice = { id: "inv-1", amount: 500, period_start: "2026-11-01", period_end: "2026-11-30", status: "pending", due_date: "2026-11-05", paid_at: null, term_months: 1 };
const log = (id: string, created_at: string, over = {}) => ({ id, event_type: "X", actor_type: "host", actor_id: null, data: null, created_at, ...over });
const BOOKING_ID = "22222222-2222-4222-8222-222222222222";
const entry = (over = {}) => ({
  id: "t", type: "commission", amount: -45, balance_after: 120, description: "Commission 5% on booking 22222222", status: "verified",
  created_at: "2026-11-02T00:00:00Z", created_by: "system", reference_id: BOOKING_ID, ...over,
});

const withData = (tables: Record<string, QueryResponse | QueryResponse[]>) => {
  const sc = createSupabaseMock({
    tables: {
      hosts: { data: host },
      homestays: { data: [{ id: "hs-1", name: "Cozy", slug: "cozy", is_active: true }] },
      host_staff: { data: [] },
      wallet_transactions: { data: [] },
      invoices: [{ data: [invoice] }, { data: [] }],
      bookings: { data: [] },
      history_logs: [{ data: [] }, { data: [] }],
      ...tables,
    },
  });
  h.createServiceRoleClient.mockReturnValue(sc);
  return sc;
};

beforeEach(() => {
  h.createServiceRoleClient.mockReset();
});

describe("getAdminHostDetail", () => {
  it("returns null for a malformed id without querying", async () => {
    const sc = withData({});
    expect(await getAdminHostDetail("1 or 1=1")).toBeNull();
    expect(sc.from).not.toHaveBeenCalled();
  });

  it("returns null for an unknown host", async () => {
    withData({ hosts: { data: null } });
    expect(await getAdminHostDetail(HOST_ID)).toBeNull();
  });

  it("reads bookings and homestay activity for the host's homestays", async () => {
    const sc = withData({});
    await getAdminHostDetail(HOST_ID);
    expect(sc.builderFor("bookings").in).toHaveBeenCalledWith("homestay_id", ["hs-1"]);
    expect(sc.builderFor("history_logs", 1).in).toHaveBeenCalledWith("homestay_id", ["hs-1"]);
  });

  it("finds host events under every id they are logged by", async () => {
    const sc = withData({});
    await getAdminHostDetail(HOST_ID);
    expect(sc.builderFor("history_logs", 0).in).toHaveBeenCalledWith("entity_id", [
      HOST_ID,
      "user-1",
      "somchai@example.com",
      "inv-1",
    ]);
  });

  it("merges both activity reads newest first, without duplicates", async () => {
    withData({
      history_logs: [
        { data: [log("a", "2026-11-03T00:00:00Z"), log("b", "2026-11-01T00:00:00Z")] },
        { data: [log("b", "2026-11-01T00:00:00Z"), log("c", "2026-11-02T00:00:00Z")] },
      ],
    });
    const detail = await getAdminHostDetail(HOST_ID);
    expect(detail?.logs.map((l) => l.id)).toEqual(["a", "c", "b"]);
  });

  it("skips the homestay reads when the host has none", async () => {
    const sc = withData({ homestays: { data: [] } });
    const detail = await getAdminHostDetail(HOST_ID);
    expect(detail?.bookings).toEqual([]);
    expect(sc.calls.filter((c) => c.table === "bookings")).toHaveLength(0);
    expect(sc.calls.filter((c) => c.table === "history_logs")).toHaveLength(1);
  });

  // Same gate as the booking routes: a fixed-rate host with a blocking invoice.
  it("marks a fixed-rate host with a past-due invoice as blocked", async () => {
    withData({
      hosts: { data: { ...host, plan_type: "fixed_rate" } },
      invoices: [{ data: [invoice] }, { data: [{ id: "inv-1" }] }],
    });
    expect((await getAdminHostDetail(HOST_ID))?.blocked).toBe(true);
  });

  it("does not mark a paid-up host as blocked", async () => {
    withData({ hosts: { data: { ...host, plan_type: "fixed_rate" } } });
    expect((await getAdminHostDetail(HOST_ID))?.blocked).toBe(false);
  });

  // An empty list would say "No invoices" about a host who owes one.
  it.each(["hosts", "homestays", "host_staff", "wallet_transactions", "rooms", "bookings", "history_logs"])(
    "throws when %s cannot be read",
    async (table) => {
      withData({ [table]: { error: { message: "down" } } });
      await expect(getAdminHostDetail(HOST_ID)).rejects.toBeTruthy();
    },
  );

  it("says what moved the wallet: the guest, the host, or the admin's reason", async () => {
    withData({
      wallet_transactions: {
        data: [
          entry({ id: "1" }),
          entry({ id: "2", type: "topup", amount: 500, description: "PromptPay", created_by: "Somchai", reference_id: "slip-ref-not-an-id" }),
          entry({ id: "3", type: "adjustment", amount: 100, description: "Admin adjustment: Goodwill", created_by: "Mali", reference_id: null }),
          entry({ id: "4", type: "refund", amount: 45, description: "Commission refund for booking 22222222" }),
          entry({ id: "5", type: "ai_usage", amount: -12, description: "ค่าผู้ช่วย AI 2026-12-25 (24 คำตอบ)", reference_id: null }),
        ],
      },
      bookings: [{ data: [] }, { data: [{ id: BOOKING_ID, guest_name: "Dao" }] }],
    });
    const detail = await getAdminHostDetail(HOST_ID);
    expect(detail?.wallet.map((t) => [t.title, t.note])).toEqual([
      ["Commission", "5%, Dao"],
      ["Top-up", "By Somchai"],
      ["Adjustment", "Goodwill · by Mali, admin"],
      ["Refund", "Dao"],
      ["Guest AI", "24 replies"],
    ]);
  });

  it("names who did each thing", async () => {
    withData({
      host_staff: { data: [{ id: "s-1", user_id: "user-2", name: "Aom", email: "aom@example.com" }] },
      platform_admins: { data: [{ user_id: "user-3", name: "Mali", email: "mali@example.com" }] },
      history_logs: [
        {
          data: [
            log("a", "2026-11-05T00:00:00Z", { actor_id: "user-1" }),
            log("b", "2026-11-04T00:00:00Z", { actor_id: "user-2" }),
            log("c", "2026-11-03T00:00:00Z", { actor_type: "admin", actor_id: "user-3" }),
            log("d", "2026-11-02T00:00:00Z", { actor_type: "system" }),
            log("e", "2026-11-01T00:00:00Z", { actor_type: "guest" }),
          ],
        },
        { data: [] },
      ],
    });
    const detail = await getAdminHostDetail(HOST_ID);
    expect(detail?.logs.map((l) => l.done_by)).toEqual(["Somchai, host", "Aom, staff", "Mali, admin", "System", "Guest"]);
  });

  it("says what guests meet on each homestay's page", async () => {
    withData({ rooms: { data: [{ homestay_id: "hs-1", quantity: 1, is_active: false }] } });
    expect((await getAdminHostDetail(HOST_ID))?.homestays[0].guests.title).toBe("Nothing to book");
  });
});
