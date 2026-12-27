import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, GET } from "./route";
import { type QueryResponse } from "../../../../../test/helpers/supabase";
import { signIn, signOut } from "../../../../../test/helpers/auth";
import { makeRequest, readJson } from "../../../../../test/helpers/request";

const h = vi.hoisted(() => ({
  createServerSupabaseClient: vi.fn(),
  createServiceRoleClient: vi.fn(),
  isAdmin: vi.fn(),
  afterCallbacks: [] as Array<() => unknown>,
  logEvent: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: h.createServerSupabaseClient,
  createServiceRoleClient: h.createServiceRoleClient,
}));
vi.mock("@/lib/admin", () => ({ isAdmin: h.isAdmin }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (cb: () => unknown) => {
    h.afterCallbacks.push(cb);
  },
}));
vi.mock("@/lib/history-log", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/history-log")>()),
  logEvent: h.logEvent,
}));

const hold = { room_id: "room-1", check_in: "2026-12-01", check_out: "2026-12-03" };
const del = (body: unknown = { id: "hold-1" }) =>
  DELETE(makeRequest("/api/admin/booking-holds", { method: "DELETE", body }));
const withHold = (response: QueryResponse) => signIn(h, { tables: { booking_holds: response } });
const runAfter = async () => {
  for (const cb of h.afterCallbacks.splice(0)) await cb();
};

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  h.afterCallbacks.length = 0;
  h.logEvent.mockReset().mockResolvedValue(undefined);
  withHold({ data: hold });
});

describe("DELETE /api/admin/booking-holds", () => {
  it("releases the hold and records it in the audit log", async () => {
    const sc = withHold({ data: hold });

    await expect(readJson(await del())).resolves.toEqual({ status: 200, body: { success: true } });
    expect(sc.builderFor("booking_holds").eq).toHaveBeenCalledWith("id", "hold-1");

    await runAfter();
    expect(h.logEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        entityType: "booking_hold",
        entityId: "hold-1",
        eventType: "BOOKING_HOLD_RELEASED",
        actorType: "admin",
        actorId: "user-1",
        data: hold,
      }),
    );
  });

  it("logs nothing when the hold had already expired away", async () => {
    withHold({ data: null });
    expect((await del()).status).toBe(200);
    await runAfter();
    expect(h.logEvent).not.toHaveBeenCalled();
  });

  it("refuses a missing hold id", async () => {
    await expect(readJson(await del({}))).resolves.toEqual({ status: 400, body: { error: "Missing hold id" } });
  });

  it("refuses a signed-in non-admin", async () => {
    signIn(h, { admin: false });
    expect((await del()).status).toBe(401);
  });

  it("refuses an anonymous caller", async () => {
    signOut(h);
    expect((await del()).status).toBe(401);
  });

  it("reports 500 and logs nothing when the delete fails", async () => {
    withHold({ error: { message: "db down" } });
    await expect(readJson(await del())).resolves.toEqual({ status: 500, body: { error: "Failed to delete hold" } });
    await runAfter();
    expect(h.logEvent).not.toHaveBeenCalled();
  });
});

describe("GET /api/admin/booking-holds", () => {
  const get = () => GET(makeRequest("/api/admin/booking-holds", { method: "GET" }));
  const row = { id: "hold-1", check_in: "2026-12-31", check_out: "2027-01-02", guest_phone: null, expires_at: "2026-12-27T03:26:30Z", room: { name: "Hill House", homestay: { name: "Baan Suan Doi" } } };

  it("lists only holds still running, with the minutes left", async () => {
    vi.useFakeTimers();
    vi.setSystemTime("2026-12-27T03:20:00Z");
    try {
      const sc = withHold({ data: [row] });
      await expect(readJson(await get())).resolves.toEqual({
        status: 200,
        body: { data: [{ id: "hold-1", check_in: "2026-12-31", check_out: "2027-01-02", guest_phone: null, house_name: "Hill House", homestay_name: "Baan Suan Doi", minutes_left: 7 }] },
      });
      expect(sc.builderFor("booking_holds").gt).toHaveBeenCalledWith("expires_at", "2026-12-27T03:20:00.000Z");
    } finally {
      vi.useRealTimers();
    }
  });

  it("refuses anyone who is not an admin, and reports a failed read", async () => {
    signIn(h, { admin: false });
    expect((await get()).status).toBe(401);
    signOut(h);
    expect((await get()).status).toBe(401);
    withHold({ error: { message: "db down" } });
    await expect(readJson(await get())).resolves.toEqual({ status: 500, body: { error: "Failed to fetch holds" } });
  });
});
