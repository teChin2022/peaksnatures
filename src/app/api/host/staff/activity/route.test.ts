import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActivityPage } from "@/app/dashboard/team/activity";
import { GET } from "./route";
import { createSupabaseMock, type QueryResponse } from "../../../../../../test/helpers/supabase";
import { makeRequest } from "../../../../../../test/helpers/request";

const h = vi.hoisted(() => ({ createServerSupabaseClient: vi.fn(), createServiceRoleClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: h.createServerSupabaseClient,
  createServiceRoleClient: h.createServiceRoleClient,
}));

const uuid = (n: number) => `5f0b6f0e-1111-4111-8111-${String(n).padStart(12, "0")}`;
const NOI = uuid(1);
const NAT = uuid(2);
const BOOKING = uuid(10);
const CART = uuid(20);

const log = (id: string, over: Record<string, unknown> = {}) => ({
  id, event_type: "BOOKING_CONFIRMED", actor_id: NOI, entity_type: "booking", entity_id: BOOKING, data: null, created_at: "2026-12-27T07:32:11.5+00:00", ...over,
});
const booking = (id: string, room_id: string, group_id: string | null = null) => ({ id, group_id, guest_name: "Mali", room_id, check_in: "2026-12-28", check_out: "2026-12-30" });

function mockOwner(logs: QueryResponse, tables: Record<string, QueryResponse | QueryResponse[]> = {}, { signedIn = true, isOwner = true } = {}) {
  h.createServerSupabaseClient.mockResolvedValue(
    createSupabaseMock({ user: signedIn ? ({ id: "owner-1", email: "owner@example.com" } as { id: string }) : null }),
  );
  const sc = createSupabaseMock({
    tables: {
      hosts: { data: isOwner ? { id: "host-1", name: "Somchai" } : null },
      host_staff: { data: [{ user_id: NOI, name: "Noi" }] },
      homestays: { data: [{ id: "hs-1" }] },
      rooms: { data: [{ id: "r1", name: "Riverside" }, { id: "r2", name: "Hilltop" }] },
      // First who was removed, then what was done.
      history_logs: [{ data: [{ data: { staff_user_id: NAT, staff_name: "Nat", staff_email: "nat@example.com" } }] }, logs],
      ...tables,
    },
  });
  h.createServiceRoleClient.mockReturnValue(sc);
  return sc;
}
const get = async (searchParams: Record<string, string> = {}) => {
  const res = await GET(makeRequest("/api/host/staff/activity", { method: "GET", searchParams }));
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as ActivityPage };
};

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("GET /api/host/staff/activity: who may read it", () => {
  it("turns away a signed-out caller, and a staff login", async () => {
    mockOwner({ data: [log("a")] }, {}, { signedIn: false });
    expect((await get()).status).toBe(401);
    const sc = mockOwner({ data: [log("a")] }, {}, { isOwner: false });
    expect((await get()).status).toBe(404);
    expect(sc.calls.map((c) => c.table)).toEqual(["hosts"]);
  });

  it("reads only this host's staff, removals and homestays", async () => {
    const sc = mockOwner({ data: [log("a")] }, { bookings: { data: [booking(BOOKING, "r1")] } });
    expect((await get()).status).toBe(200);
    expect(sc.builderFor("host_staff").eq).toHaveBeenCalledWith("host_id", "host-1");
    expect(sc.builderFor("history_logs", 0).eq).toHaveBeenCalledWith("entity_id", "host-1");
    expect(sc.builderFor("history_logs", 1).in).toHaveBeenCalledWith("actor_id", [NOI, NAT]);
    expect(sc.builderFor("homestays").eq).toHaveBeenCalledWith("host_id", "host-1");
    // An entry may name any booking: only this host's own are looked up.
    expect(sc.builderFor("bookings").in).toHaveBeenCalledWith("homestay_id", ["hs-1"]);
    expect(sc.builderFor("rooms").in).toHaveBeenCalledWith("homestay_id", ["hs-1"]);
  });

  it("refuses a person who was never this host's staff, before reading what they did", async () => {
    const sc = mockOwner({ data: [log("a")] });
    expect((await get({ staff: uuid(99) })).status).toBe(400);
    expect(sc.calls.filter((c) => c.table === "history_logs")).toHaveLength(1);
  });
});

describe("GET /api/host/staff/activity: what it returns", () => {
  it("names current and removed staff, and is never cached", async () => {
    mockOwner({ data: [] });
    const { body, cache } = await get();
    expect(body.people).toEqual([{ id: NOI, name: "Noi", removed: false }, { id: NAT, name: "Nat", removed: true }]);
    expect(cache).toBe("private, no-store");
  });

  it("falls back to the email of staff removed before names were kept", async () => {
    mockOwner({ data: [] }, { history_logs: [{ data: [{ data: { staff_user_id: NAT, staff_email: "nat@example.com" } }] }, { data: [] }] });
    expect((await get()).body.people[1].name).toBe("nat@example.com");
  });

  it("reads no actions for a host who never had staff", async () => {
    const sc = mockOwner({ data: [log("a")] }, { host_staff: { data: [] }, history_logs: { data: [] } });
    expect((await get()).body).toEqual({ people: [], houses: {}, actions: [], more: false });
    expect(sc.calls.filter((c) => c.table === "history_logs")).toHaveLength(1);
  });

  it("keeps to one person, and to what is older than the last row", async () => {
    const sc = mockOwner({ data: [] });
    expect((await get({ staff: NAT, before: "2026-12-27T07:32:11.5+00:00" })).status).toBe(200);
    expect(sc.builderFor("history_logs", 1).in).toHaveBeenCalledWith("actor_id", [NAT]);
    expect(sc.builderFor("history_logs", 1).lt).toHaveBeenCalledWith("created_at", "2026-12-27T07:32:11.5+00:00");
  });

  it("says when more follow, and holds the extra row back", async () => {
    mockOwner({ data: Array.from({ length: 21 }, (_, i) => log(`l${i}`, { entity_type: "room", entity_id: "r1", event_type: "ROOM_UPDATED" })) });
    const { body } = await get();
    expect(body.actions).toHaveLength(20);
    expect(body.more).toBe(true);
    expect(body.actions[0]).toMatchObject({ house: "r1", booking: null, by: NOI, data: {} });
  });

  it("gives a confirmed cart all its houses, and a check-in only its own", async () => {
    const [one, two] = [booking(BOOKING, "r1", CART), booking(uuid(11), "r2", CART)];
    mockOwner({ data: [log("a"), log("b", { event_type: "CHECKIN" })] }, { bookings: [{ data: [one] }, { data: [one, two] }] });
    expect((await get()).body.actions.map((a) => a.booking?.houses)).toEqual([["r1", "r2"], ["r1"]]);
  });

  it("finds a cart the host entered by its group id, and opens its first booking", async () => {
    mockOwner({ data: [log("a", { entity_id: CART })] }, { bookings: [{ data: [] }, { data: [booking(BOOKING, "r1", CART), booking(uuid(11), "r2", CART)] }] });
    expect((await get()).body.actions[0].booking).toEqual({ id: BOOKING, guest: "Mali", check_in: "2026-12-28", check_out: "2026-12-30", houses: ["r1", "r2"] });
  });

  it("lists an entry whose booking is gone, or whose id is not one", async () => {
    const sc = mockOwner({ data: [log("a"), log("b", { entity_id: "not-an-id" })] }, { bookings: { data: [] } });
    expect((await get()).body.actions.map((a) => a.booking)).toEqual([null, null]);
    expect(sc.builderFor("bookings").in).toHaveBeenCalledWith("id", [BOOKING]);
  });

  it.each(["host_staff", "homestays", "rooms", "bookings"])("fails rather than show less when %s cannot be read", async (table) => {
    mockOwner({ data: [log("a")] }, { [table]: { error: { message: "down" } } });
    const { status, body } = await get();
    expect(status).toBe(500);
    expect(body).toEqual({ error: "Internal server error" });
  });

  it("fails when the log cannot be read", async () => {
    mockOwner({ error: { message: "down" } });
    expect((await get()).status).toBe(500);
  });

  it("refuses a cursor that is not a time", async () => {
    mockOwner({ data: [] });
    expect((await get({ before: "yesterday" })).status).toBe(400);
  });
});
