import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { signIn, signOut, sessionError } from "../../../../../test/helpers/auth";
import { makeRequest, readJson } from "../../../../../test/helpers/request";

const mocks = vi.hoisted(() => ({
  createServerSupabaseClient: vi.fn(),
  createServiceRoleClient: vi.fn(),
  isAdmin: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: mocks.createServerSupabaseClient,
  createServiceRoleClient: mocks.createServiceRoleClient,
}));
vi.mock("@/lib/admin", () => ({ isAdmin: mocks.isAdmin }));

const host = { id: "host-1", name: "Somchai", plan_type: "free", plan_free_expires_at: null, wallet_balance: 0, wallet_credit_limit: 0, wallet_negative_since: null, fixed_rate_term_months: null, fixed_rate_term_ends_at: null };
const homestayRow = { id: "h-1", host_id: "host-1", name: "Retreat", slug: "retreat", location: "Chiang Mai", is_active: true, created_at: "2026-01-01", host };
const room = (homestay_id: string, is_active = true, quantity = 1) => ({ homestay_id, is_active, quantity });

const get = (searchParams?: Record<string, string>) =>
  GET(makeRequest("/api/admin/homestays", { method: "GET", searchParams }));

const withHomestays = (homestays: unknown[] = [homestayRow], rooms: unknown[] = [room("h-1")], more: Record<string, unknown> = {}) =>
  signIn(mocks, { tables: { homestays: { data: homestays }, rooms: { data: rooms }, ...more } });

type Body = { data: { id: string; guests: { title: string; note: string } }[]; total: number; totalPages: number; counts: Record<string, number> };
const list = async (searchParams?: Record<string, string>) => (await readJson(await get(searchParams))).body as Body;

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  withHomestays();
});

describe("GET /api/admin/homestays", () => {
  it("lists homestays with their host's name and what guests meet, and none of the host's billing", async () => {
    const { status, body } = await readJson(await get());

    expect(status).toBe(200);
    expect(body).toEqual({
      total: 1,
      page: 1,
      limit: 20,
      totalPages: 1,
      counts: { all: 1, open: 1, not: 0, offline: 0 },
      data: [{
        id: "h-1", host_id: "host-1", name: "Retreat", slug: "retreat", location: "Chiang Mai", is_active: true, created_at: "2026-01-01",
        host: { name: "Somchai" },
        guests: { tone: "ok", title: "Open for booking", note: "1 house" },
      }],
    });
  });

  it("reports a null host when the owner row is missing", async () => {
    withHomestays([{ ...homestayRow, host: null }]);
    expect((await list()).data[0]).toMatchObject({ host: null, guests: { title: "Open for booking" } });
  });

  it("keeps the result private to the caller", async () => {
    expect((await get()).headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("orders newest first", async () => {
    const sc = withHomestays();
    await get();
    expect(sc.builderFor("homestays").order).toHaveBeenCalledWith("created_at", { ascending: false });
  });

  it("pages the list, and an unreadable page number means the first", async () => {
    withHomestays([homestayRow, { ...homestayRow, id: "h-2" }, { ...homestayRow, id: "h-3" }]);
    const second = await list({ page: "2", limit: "2" });
    expect(second.data.map((h) => h.id)).toEqual(["h-3"]);
    expect(second).toMatchObject({ total: 3, totalPages: 2 });
    expect((await list({ page: "abc", limit: "2" })).data.map((h) => h.id)).toEqual(["h-1", "h-2"]);
  });

  // "Active" used to be all this page said, and it does not mean guests can book.
  describe("what guests meet", () => {
    const four = () =>
      withHomestays(
        [
          homestayRow,
          { ...homestayRow, id: "closed" },
          { ...homestayRow, id: "off", is_active: false },
          { ...homestayRow, id: "owing", host_id: "host-2", host: { ...host, id: "host-2", plan_type: "fixed_rate" } },
        ],
        [room("h-1", true, 2), room("h-1", false), room("closed", false), room("closed", false), room("off"), room("owing")],
        { invoices: { data: [{ host_id: "host-2", amount: 900, due_date: "2020-12-01" }] } },
      );

    it("tells the four states apart, and says why", async () => {
      four();
      const { data, counts } = await list();
      expect(data.map((h) => [h.id, h.guests.title, h.guests.note])).toEqual([
        ["h-1", "Open for booking", "2 of 3 houses"],
        ["closed", "Nothing to book", "All 2 houses are closed"],
        ["off", "Offline", "Guests cannot open the page"],
        ["owing", "Bookings blocked", "Dec 1, 2020 invoice unpaid"],
      ]);
      expect(counts).toEqual({ all: 4, open: 1, not: 2, offline: 1 });
    });

    it.each([
      ["open", ["h-1"]],
      ["not", ["closed", "owing"]],
      ["offline", ["off"]],
    ])("filters by %s, and keeps every count", async (state, ids) => {
      four();
      const body = await list({ state });
      expect(body.data.map((h) => h.id)).toEqual(ids);
      expect(body).toMatchObject({ total: ids.length, counts: { all: 4, open: 1, not: 2, offline: 1 } });
    });

    it("refuses a state it does not know, before reading anything", async () => {
      const sc = withHomestays();
      await expect(readJson(await get({ state: "deleted" }))).resolves.toEqual({ status: 400, body: { error: "Invalid state" } });
      expect(sc.calls).toHaveLength(0);
    });
  });

  it("searches the homestay, its place, and its host's name", async () => {
    const sc = withHomestays([homestayRow], [room("h-1")], { hosts: { data: [{ id: "host-1" }] } });
    await get({ q: "Som" });
    expect(sc.builderFor("hosts").or).toHaveBeenCalledWith('name.ilike."%Som%"');
    expect(sc.builderFor("homestays").or).toHaveBeenCalledWith(
      'name.ilike."%Som%",slug.ilike."%Som%",location.ilike."%Som%",host_id.in.(host-1)',
    );
  });

  describe("failures", () => {
    it("refuses an anonymous caller", async () => {
      signOut(mocks);
      await expect(readJson(await get())).resolves.toEqual({ status: 401, body: { error: "Unauthorized" } });
    });

    it("refuses a caller whose session errored", async () => {
      sessionError(mocks);
      expect((await get()).status).toBe(401);
    });

    it("refuses a signed-in non-admin", async () => {
      signIn(mocks, { admin: false });
      expect((await get()).status).toBe(401);
    });

    // Without its houses a homestay would read "No house added yet".
    it.each(["homestays", "rooms"])("reports 500 when the %s cannot be read", async (table) => {
      withHomestays([homestayRow], [room("h-1")], { [table]: { error: { message: "boom" } } });
      await expect(readJson(await get())).resolves.toEqual({ status: 500, body: { error: "Something went wrong" } });
    });

    it("reports 500 when something unexpected throws", async () => {
      mocks.createServerSupabaseClient.mockRejectedValue(new Error("no database"));
      expect((await get()).status).toBe(500);
    });
  });
});
