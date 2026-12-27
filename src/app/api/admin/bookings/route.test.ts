import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { signIn, signOut } from "../../../../../test/helpers/auth";
import { makeRequest, readJson } from "../../../../../test/helpers/request";
import type { QueryResponse } from "../../../../../test/helpers/supabase";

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

const booking = {
  id: "b-1", group_id: "g-1", guest_name: "Somchai", guest_phone: "0812345678",
  check_in: "2099-11-20", check_out: "2099-11-21", num_guests: 2, total_price: 1500, amount_paid: 1500, status: "confirmed",
  created_at: "2026-11-18T03:00:00Z", checked_in_at: null, checked_out_at: null, cancelled_by: null, cancelled_at: null,
  homestay: { name: "Cozy Villa" }, room: { name: "Pine House" },
};

const get = (searchParams?: Record<string, string>) =>
  GET(makeRequest("/api/admin/bookings", { method: "GET", searchParams }));

const withBookings = (tables: Record<string, QueryResponse | QueryResponse[]> = {}) =>
  signIn(mocks, { tables: { bookings: [{ count: 1 }, { data: [booking] }], date_change_requests: { data: [] }, hosts: { data: [] }, homestays: { data: [] }, ...tables } });

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("GET /api/admin/bookings", () => {
  it("lists bookings with their homestay, house and standing", async () => {
    withBookings();
    const { status, body } = await readJson(await get());
    expect(status).toBe(200);
    expect(body).toMatchObject({
      total: 1, page: 1, totalPages: 1,
      data: [{ id: "b-1", homestay_name: "Cozy Villa", house_name: "Pine House", grouped: true, standing: { title: "Confirmed" } }],
    });
    expect(body).not.toHaveProperty("counts");
  });

  it("says when a guest's date change waits on the host", async () => {
    const sc = withBookings({ date_change_requests: { data: [{ booking_id: "b-1", created_at: "2026-12-24T03:00:00Z" }] } });
    const { body } = await readJson(await get());
    expect(sc.builderFor("date_change_requests").in).toHaveBeenCalledWith("booking_id", ["b-1"]);
    expect(body).toMatchObject({ data: [{ standing: { tone: "warn", title: "Date change waiting" } }] });
  });

  it.each([
    ["pending", ["pending", "verified"], true],
    ["confirmed", ["confirmed"], false],
    ["cancelled", ["cancelled", "rejected"], false],
  ])("filters the count and the page by %s, the longest wait first", async (status, statuses, ascending) => {
    const sc = withBookings();
    await get({ status });
    expect(sc.builderFor("bookings", 0).in).toHaveBeenCalledWith("status", statuses);
    expect(sc.builderFor("bookings", 1).in).toHaveBeenCalledWith("status", statuses);
    expect(sc.builderFor("bookings", 1).order).toHaveBeenCalledWith("created_at", { ascending });
  });

  it.each(["paid", "verified"])("refuses %s, which is not one of the filters", async (status) => {
    const sc = withBookings();
    expect((await get({ status })).status).toBe(400);
    expect(sc.calls).toHaveLength(0);
  });

  it("answers with the last page when the one asked for is gone", async () => {
    const sc = withBookings({ bookings: [{ count: 41 }, { data: [booking] }] });
    const { body } = await readJson(await get({ page: "9" }));
    expect(sc.builderFor("bookings", 1).range).toHaveBeenCalledWith(40, 59);
    expect(body).toMatchObject({ page: 3, totalPages: 3 });
  });

  it("counts who is waiting and who is at checkout now", async () => {
    const sc = withBookings({ bookings: [{ count: 1 }, { count: 3 }, { data: [booking] }], booking_holds: { count: 2 } });
    const { body } = await readJson(await get({ counts: "1" }));
    expect(body).toMatchObject({ counts: { pending: 3, checkout: 2 } });
    expect(sc.builderFor("booking_holds").gt).toHaveBeenCalledWith("expires_at", expect.any(String));
  });

  it("finds a booking by its homestay's or its host's name too", async () => {
    const sc = withBookings({ hosts: { data: [{ id: "h-1" }] }, homestays: { data: [{ id: "hs-1" }, { id: "hs-2" }] } });
    await get({ q: "Nok" });
    expect(sc.builderFor("homestays").or).toHaveBeenCalledWith('name.ilike."%Nok%",slug.ilike."%Nok%",host_id.in.(h-1)');
    for (const n of [0, 1]) {
      expect(sc.builderFor("bookings", n).or).toHaveBeenCalledWith(expect.stringMatching(/^guest_name\.ilike\.%Nok%.*,homestay_id\.in\.\(hs-1,hs-2\)$/));
    }
  });

  it("finds a booking or a group by the code in its messages", async () => {
    const sc = withBookings();
    await get({ q: "c51f88d0" });
    expect(sc.builderFor("bookings", 1).or).toHaveBeenCalledWith(
      expect.stringContaining("and(group_id.gte.c51f88d0-0000-0000-0000-000000000000,group_id.lte.c51f88d0-ffff-ffff-ffff-ffffffffffff)"),
    );
  });

  it("keeps the admin's text from ending a condition", async () => {
    const sc = withBookings();
    await get({ q: ' s@example.com"),status.eq.x ' });
    const filter = vi.mocked(sc.builderFor("bookings", 1).or as (f: string) => void).mock.calls[0][0];
    expect(filter.split(",")).toHaveLength(4);
    expect(filter).toContain("guest_email.ilike.%s@example.comstatus.eq.x%");
  });

  it("searches on two letters, and ignores one", async () => {
    const sc = withBookings();
    await get({ q: "Om" });
    expect(sc.builderFor("bookings", 1).or).toHaveBeenCalledWith('guest_name.ilike."%Om%",guest_email.ilike."%Om%",guest_phone.ilike."%Om%"');
    const one = withBookings();
    await get({ q: "a" });
    expect(one.builderFor("bookings", 1).or).not.toHaveBeenCalled();
  });

  it("refuses an anonymous caller and a signed-in non-admin, reading nothing", async () => {
    signOut(mocks);
    expect((await get()).status).toBe(401);
    const sc = signIn(mocks, { admin: false });
    expect((await get()).status).toBe(401);
    expect(sc.calls).toHaveLength(0);
  });

  // A list without its reason, or a zero for a failed count, would read as real.
  it.each<[string, Record<string, QueryResponse | QueryResponse[]>]>([
    ["the page", { bookings: [{ count: 1 }, { error: { message: "boom" } }] }],
    ["the count", { bookings: [{}, { data: [booking] }] }],
    ["the date changes", { date_change_requests: { error: { message: "boom" } } }],
  ])("returns a generic error when %s cannot be read", async (_, tables) => {
    withBookings(tables);
    await expect(readJson(await get())).resolves.toEqual({ status: 500, body: { error: "Something went wrong" } });
  });
});
