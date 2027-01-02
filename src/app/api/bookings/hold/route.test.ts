import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, POST } from "./route";
import { createSupabaseMock, type SupabaseMockOptions } from "../../../../../test/helpers/supabase";
import { makeRequest, readJson, uniqueIp } from "../../../../../test/helpers/request";

const { createServiceRoleClient } = vi.hoisted(() => ({ createServiceRoleClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createServiceRoleClient }));

const ROOM_ID = "22222222-2222-4222-8222-222222222222";
const HOLD_ID = "33333333-3333-4333-8333-333333333333";

const body = (over: Record<string, unknown> = {}) => ({
  room_id: ROOM_ID,
  check_in: "2026-06-01",
  check_out: "2026-06-03",
  session_id: "session-abc",
  ...over,
});

const acquire = (payload: unknown) =>
  POST(makeRequest("/api/bookings/hold", { body: payload, ip: uniqueIp() }));
const release = (payload: unknown) =>
  DELETE(makeRequest("/api/bookings/hold", { method: "DELETE", body: payload, ip: uniqueIp() }));

function mockClient(options: SupabaseMockOptions) {
  const supabase = createSupabaseMock(options);
  createServiceRoleClient.mockReturnValue(supabase);
  return supabase;
}

const rpcError = (message: string) => ({
  rpc: { acquire_booking_hold: { data: null, error: { message } } },
});

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  mockClient({ rpc: { acquire_booking_hold: { data: HOLD_ID } } });
});

describe("POST /api/bookings/hold", () => {
  it("holds the dates for ten minutes and reports when the hold lapses", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-01T10:00:00Z"));

    const { status, body: result } = await readJson(await acquire(body()));

    expect(status).toBe(200);
    expect(result).toEqual({ hold_id: HOLD_ID, expires_at: "2026-05-01T10:10:00.000Z" });
    vi.useRealTimers();
  });

  it("asks the database to acquire the hold atomically", async () => {
    const supabase = mockClient({ rpc: { acquire_booking_hold: { data: HOLD_ID } } });

    await acquire(body({ guest_phone: "0812345678" }));

    expect(supabase.rpc).toHaveBeenCalledWith("acquire_booking_hold", {
      p_room_id: ROOM_ID,
      p_check_in: "2026-06-01",
      p_check_out: "2026-06-03",
      p_session_id: "session-abc",
      p_hold_minutes: 10,
      p_guest_phone: "0812345678",
    });
  });

  it("passes a null phone when the guest has not given one", async () => {
    const supabase = mockClient({ rpc: { acquire_booking_hold: { data: HOLD_ID } } });
    await acquire(body());
    expect(supabase.rpc).toHaveBeenCalledWith("acquire_booking_hold", expect.objectContaining({ p_guest_phone: null }));
  });

  const roomOf = (host: object) => ({
    tables: {
      rooms: {
        data: {
          homestays: {
            host_id: "host-1",
            hosts: {
              plan_type: "free", plan_free_expires_at: null, wallet_balance: 0, wallet_credit_limit: null, wallet_negative_since: null,
              status: "approved", guest_booking_mode: "normal", deposit_amount: 500, deposit_by_month: null, ...host,
            },
          },
        },
      },
    },
    rpc: { acquire_booking_hold: { data: HOLD_ID } },
  });

  // 2027-01-01: nothing checked this before the QR, so a page opened before the stop could still take a payment.
  describe("a host whose bookings are stopped", () => {
    it("is refused before anything is held", async () => {
      const supabase = mockClient(roomOf({ plan_free_expires_at: "2020-01-01" }));
      await expect(readJson(await acquire(body()))).resolves.toEqual({
        status: 403,
        body: { error: "HOST_BLOCKED", message: "This homestay is not taking new bookings." },
      });
      expect(supabase.builderFor("rooms").eq).toHaveBeenCalledWith("id", ROOM_ID);
      expect(supabase.rpc).not.toHaveBeenCalled();
    });

    it("is refused for an unpaid invoice on Fixed Rate too", async () => {
      const options = roomOf({ plan_type: "fixed_rate" });
      mockClient({ ...options, tables: { ...options.tables, invoices: { data: [{ id: "inv-1" }] } } });
      expect((await acquire(body())).status).toBe(403);
    });

    it("does not stop a host in good standing, or a guest when the host cannot be read", async () => {
      mockClient(roomOf({}));
      expect((await acquire(body())).status).toBe(200);
      mockClient({ tables: { rooms: { error: { message: "timeout" } } }, rpc: { acquire_booking_hold: { data: HOLD_ID } } });
      expect((await acquire(body())).status).toBe(200);
    });
  });

  // 2027-01-02: the booking routes refused each of these only after the guest had paid.
  describe("a page opened before the host changed something", () => {
    const shown = { booking_mode: "normal", payment_type: "deposit" };

    it.each([
      ["a host who is no longer approved", { status: "pending" }, {}, "HOST_BLOCKED"],
      ["a host who went quick only", { guest_booking_mode: "quick" }, {}, "BOOKING_MODE_CHANGED"],
      ["a quick page whose host went back to slips", {}, { booking_mode: "quick" }, "BOOKING_MODE_CHANGED"],
      ["a deposit that was switched off", { deposit_amount: 0 }, {}, "DEPOSIT_OFF"],
      ["a deposit that is off for the check-in month", { deposit_by_month: { "6": 0 } }, {}, "DEPOSIT_OFF"],
    ])("refuses %s, before anything is held", async (_label, host, over, error) => {
      const supabase = mockClient(roomOf(host));
      const { status, body: result } = await readJson(await acquire(body({ ...shown, ...over })));
      expect(status).toBe(403);
      expect(result).toMatchObject({ error });
      expect(supabase.rpc).not.toHaveBeenCalled();
    });

    it("holds when the page still shows the host's own terms", async () => {
      mockClient(roomOf({}));
      expect((await acquire(body(shown))).status).toBe(200);
      mockClient(roomOf({ guest_booking_mode: "quick", deposit_amount: 0 }));
      expect((await acquire(body({ booking_mode: "quick", payment_type: "full" }))).status).toBe(200);
    });

    it("still holds for a tab opened before the page sent its terms", async () => {
      mockClient(roomOf({ guest_booking_mode: "quick", deposit_amount: 0 }));
      expect((await acquire(body())).status).toBe(200);
    });
  });

  it.each([
    ["a missing room", { room_id: undefined }],
    ["an unknown booking mode", { booking_mode: "later" }],
    ["a non-uuid room", { room_id: "not-a-uuid" }],
    ["a malformed check-in", { check_in: "01/06/2026" }],
    ["a malformed check-out", { check_out: "" }],
    ["an empty session id", { session_id: "" }],
  ])("refuses %s", async (_label, over) => {
    const { status, body: result } = await readJson(await acquire(body(over)));
    expect(status).toBe(400);
    expect(result).toMatchObject({ error: "Invalid hold data" });
  });

  it("returns 500 rather than throwing on a body that is not JSON", async () => {
    const req = makeRequest("/api/bookings/hold", { body: "not json", ip: uniqueIp() });
    expect((await POST(req)).status).toBe(500);
  });

  describe("when the dates cannot be held", () => {
    it("reports a conflict when they are already booked", async () => {
      mockClient(rpcError("DATES_UNAVAILABLE: already booked"));
      const { status, body: result } = await readJson(await acquire(body()));

      expect(status).toBe(409);
      expect(result).toMatchObject({ error: "DATES_UNAVAILABLE" });
    });

    it("reports a conflict when another guest is mid-booking", async () => {
      mockClient(rpcError("DATES_HELD by another session"));
      const { status, body: result } = await readJson(await acquire(body()));

      expect(status).toBe(409);
      expect(result).toMatchObject({ error: "DATES_HELD" });
    });

    // 2026-12-27: a page opened before the host closed the nights could still hold and pay for them.
    it("reports a conflict when the host has closed the nights", async () => {
      mockClient(rpcError("DATES_BLOCKED"));
      const { status, body: result } = await readJson(await acquire(body()));

      expect(status).toBe(409);
      expect(result).toMatchObject({ error: "DATES_BLOCKED" });
    });

    it("reports 404 when the room is gone", async () => {
      mockClient(rpcError("ROOM_NOT_FOUND"));
      expect((await acquire(body())).status).toBe(404);
    });

    it("reports 500 for any other database failure", async () => {
      mockClient(rpcError("deadlock detected"));
      const { status, body: result } = await readJson(await acquire(body()));

      expect(status).toBe(500);
      expect(result).toEqual({ error: "Failed to acquire hold" });
    });

    it("reports 500 when the error carries no message", async () => {
      mockClient({ rpc: { acquire_booking_hold: { data: null, error: {} } } });
      expect((await acquire(body())).status).toBe(500);
    });
  });

  it("rate limits a client hammering the endpoint", async () => {
    const ip = "203.0.113.20";
    const hammer = () => POST(makeRequest("/api/bookings/hold", { body: body(), ip }));

    for (let i = 0; i < 10; i++) expect((await hammer()).status).toBe(200);
    expect((await hammer()).status).toBe(429);
  });
});

describe("DELETE /api/bookings/hold", () => {
  it("releases every hold in the session when no hold is named", async () => {
    const supabase = mockClient({ tables: { booking_holds: {} } });

    await expect(readJson(await release({ session_id: "session-abc" }))).resolves.toEqual({
      status: 200,
      body: { released: true },
    });

    const builder = supabase.builderFor("booking_holds");
    expect(builder.delete).toHaveBeenCalled();
    expect(builder.eq).toHaveBeenCalledWith("session_id", "session-abc");
    expect(builder.eq).toHaveBeenCalledTimes(1);
  });

  it("releases a single hold when one is named", async () => {
    const supabase = mockClient({ tables: { booking_holds: {} } });

    await release({ session_id: "session-abc", hold_id: HOLD_ID });

    const builder = supabase.builderFor("booking_holds");
    expect(builder.eq).toHaveBeenCalledWith("session_id", "session-abc");
    expect(builder.eq).toHaveBeenCalledWith("id", HOLD_ID);
  });

  it.each([
    ["a missing session", {}],
    ["an empty session", { session_id: "" }],
    ["a non-uuid hold id", { session_id: "s", hold_id: "nope" }],
  ])("refuses %s", async (_label, payload) => {
    const { status, body: result } = await readJson(await release(payload));
    expect(status).toBe(400);
    expect(result).toEqual({ error: "Invalid request" });
  });

  it("returns 500 rather than throwing on a body that is not JSON", async () => {
    const req = makeRequest("/api/bookings/hold", { method: "DELETE", body: "not json", ip: uniqueIp() });
    expect((await DELETE(req)).status).toBe(500);
  });
});
