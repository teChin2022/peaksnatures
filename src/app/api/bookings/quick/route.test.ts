import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { POST } from "./route";
import { createSupabaseMock, type QueryResponse, type SupabaseMockOptions } from "../../../../../test/helpers/supabase";
import { makeRequest, readJson } from "../../../../../test/helpers/request";

const h = vi.hoisted(() => ({
  createServerSupabaseClient: vi.fn(),
  createServiceRoleClient: vi.fn(),
  logEvent: vi.fn(),
  deductCommission: vi.fn(),
  getHostBlockState: vi.fn(),
  isHostBlocked: vi.fn(),
  computeRoomRateTotal: vi.fn(),
  revalidateTag: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidateTag: h.revalidateTag }));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: h.createServerSupabaseClient,
  createServiceRoleClient: h.createServiceRoleClient,
}));
vi.mock("@/lib/history-log", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/history-log")>()),
  logEvent: h.logEvent,
}));
vi.mock("@/lib/billing", () => ({
  deductCommission: h.deductCommission,
  getHostBlockState: h.getHostBlockState,
}));
vi.mock("@/lib/plan-expiry", () => ({ isHostBlocked: h.isHostBlocked }));
vi.mock("@/lib/booking-pricing", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/booking-pricing")>()),
  computeRoomRateTotal: h.computeRoomRateTotal,
}));

const uuid = (n: number) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
const HOMESTAY_ID = uuid(1);
const ROOM_ID = uuid(2);
const BOOKING_ID = "booking-created";

const body = (over: Record<string, unknown> = {}) => ({
  homestay_id: HOMESTAY_ID,
  room_id: ROOM_ID,
  guest_name: "Walk-in Guest",
  guest_phone: "0898765432",
  check_in: "2026-06-01",
  check_out: "2026-06-03",
  num_guests: 2,
  total_price: 2000,
  ...over,
});

function tables(over: Record<string, QueryResponse | QueryResponse[]> = {}) {
  return {
    hosts: { data: { id: "host-1", name: "Somchai" } },
    homestays: { data: { id: HOMESTAY_ID } },
    booking_holds: { count: 0 },
    bookings: [{}, { data: { id: BOOKING_ID, total_price: 2000 } }],
    rooms: { data: { homestay_id: HOMESTAY_ID, quantity: 1 } },
    ...over,
  };
}

function mockClient(options: Partial<SupabaseMockOptions> = {}) {
  h.createServerSupabaseClient.mockResolvedValue(createSupabaseMock({ user: { id: "user-1" } }));
  const supabase = createSupabaseMock({
    tables: tables(),
    rpc: { create_booking_atomic: { data: BOOKING_ID } },
    ...options,
  });
  h.createServiceRoleClient.mockReturnValue(supabase);
  return supabase;
}

const post = (payload: unknown) => POST(makeRequest("/api/bookings/quick", { body: payload }));

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  h.getHostBlockState.mockResolvedValue(null);
  h.isHostBlocked.mockReturnValue(false);
  h.computeRoomRateTotal.mockResolvedValue(3000);
  h.deductCommission.mockResolvedValue(undefined);
  h.logEvent.mockResolvedValue(undefined);
  mockClient();
});

describe("POST /api/bookings/quick", () => {
  it("records a confirmed walk-in booking in the host's name", async () => {
    const supabase = mockClient();

    const { status, body: result } = await readJson(await post(body()));

    expect(status).toBe(201);
    expect(result).toMatchObject({ booking: { id: BOOKING_ID } });
    expect(supabase.rpc).toHaveBeenCalledWith(
      "create_booking_atomic",
      expect.objectContaining({
        p_status: "confirmed",
        p_easyslip_verified: true,
        p_created_by: "Somchai",
        p_booking_source: "other",
        p_payment_type: "full",
        p_amount_paid: 2000,
        p_payment_slip_hash: expect.stringMatching(/^quick_\d+$/),
      }),
    );
  });

  it("clears the cached availability, so the next guest sees the dates taken", async () => {
    await post(body());
    expect(h.revalidateTag).toHaveBeenCalledWith(`booking-availability:${HOMESTAY_ID}`, { expire: 0 });
  });

  it("records the booking source the host chose", async () => {
    const supabase = mockClient();
    await post(body({ booking_source: "agoda" }));
    expect(supabase.rpc).toHaveBeenCalledWith(
      "create_booking_atomic",
      expect.objectContaining({ p_booking_source: "agoda" }),
    );
  });

  // "guest" is what selects the guest commission rate, so a host-entered
  // booking must not be able to claim it.
  it("refuses the guest booking source", async () => {
    const supabase = mockClient();
    const { status } = await readJson(await post(body({ booking_source: "guest" })));
    expect(status).toBe(400);
    expect(supabase.rpc).not.toHaveBeenCalled();
    expect(h.deductCommission).not.toHaveBeenCalled();
  });

  describe("what the guest handed over", () => {
    it("treats an omitted amount as paid in full", async () => {
      const supabase = mockClient();
      await post(body({ total_price: 2000 }));
      expect(supabase.rpc).toHaveBeenCalledWith(
        "create_booking_atomic",
        expect.objectContaining({ p_amount_paid: 2000, p_payment_type: "full" }),
      );
    });

    it("treats a shortfall as a deposit with a balance owing", async () => {
      const supabase = mockClient();
      await post(body({ total_price: 2000, amount_paid: 500 }));
      expect(supabase.rpc).toHaveBeenCalledWith(
        "create_booking_atomic",
        expect.objectContaining({ p_amount_paid: 500, p_payment_type: "deposit" }),
      );
    });

    it("clamps an overpayment down to the agreed price", async () => {
      const supabase = mockClient();
      await post(body({ total_price: 2000, amount_paid: 9999 }));
      expect(supabase.rpc).toHaveBeenCalledWith(
        "create_booking_atomic",
        expect.objectContaining({ p_amount_paid: 2000, p_payment_type: "full" }),
      );
    });

    it("accepts a booking recorded at no charge", async () => {
      const supabase = mockClient();
      await post(body({ total_price: 0 }));
      expect(supabase.rpc).toHaveBeenCalledWith(
        "create_booking_atomic",
        expect.objectContaining({ p_total_price: 0, p_amount_paid: 0, p_payment_type: "full" }),
      );
    });
  });

  describe("commission", () => {
    it("charges on the room's own rate, not the host-entered price", async () => {
      const supabase = mockClient();

      await post(body({ total_price: 0 }));

      expect(h.computeRoomRateTotal).toHaveBeenCalledWith(expect.anything(), ROOM_ID, "2026-06-01", "2026-06-03");
      expect(supabase.builderFor("bookings", 0).update).toHaveBeenCalledWith({ commission_base: 3000 });
      expect(h.deductCommission).toHaveBeenCalledWith(BOOKING_ID, 3000);
    });

    it("falls back to the booking total when the room has no resolvable rate", async () => {
      h.computeRoomRateTotal.mockResolvedValue(null);

      await post(body());

      expect(h.deductCommission).toHaveBeenCalledWith(BOOKING_ID, undefined);
      expect(console.warn).toHaveBeenCalledWith(
        expect.stringContaining("No room rate resolved"),
        expect.anything(),
      );
    });

    it("treats a zero room rate as no base", async () => {
      h.computeRoomRateTotal.mockResolvedValue(0);
      await post(body());
      expect(h.deductCommission).toHaveBeenCalledWith(BOOKING_ID, undefined);
    });

    it("still charges when the base could not be persisted", async () => {
      mockClient({
        tables: tables({
          bookings: [{ error: { message: "column missing" } }, { data: { id: BOOKING_ID } }],
        }),
      });

      expect((await post(body())).status).toBe(201);
      expect(h.deductCommission).toHaveBeenCalledWith(BOOKING_ID, 3000);
      expect(console.error).toHaveBeenCalledWith(
        "[QuickBooking] Failed to persist commission_base:",
        expect.anything(),
      );
    });
  });

  describe("validation", () => {
    it("refuses an anonymous caller", async () => {
      h.createServerSupabaseClient.mockResolvedValue(createSupabaseMock({ user: null }));
      await expect(readJson(await post(body()))).resolves.toEqual({
        status: 401,
        body: { error: "Unauthorized" },
      });
    });

    it.each([
      ["a non-uuid homestay", { homestay_id: "nope" }],
      ["a missing room", { room_id: undefined }],
      ["a missing name", { guest_name: "" }],
      ["a missing phone", { guest_phone: "" }],
      ["an invalid email", { guest_email: "not-an-email" }],
      ["a malformed date", { check_in: "01/06/2026" }],
      ["zero guests", { num_guests: 0 }],
      ["a negative price", { total_price: -1 }],
    ])("refuses %s", async (_label, over) => {
      const { status, body: result } = await readJson(await post(body(over)));
      expect(status).toBe(400);
      expect(result).toMatchObject({ error: "Invalid booking data" });
    });

    // Critique 2026-12-16 F2: OTA guests are often foreign; the host form takes + and 8–15 digits.
    it("accepts a foreign phone number", async () => {
      const supabase = mockClient();
      expect((await post(body({ guest_phone: "+447700900123" }))).status).toBe(201);
      expect(supabase.rpc).toHaveBeenCalledWith(
        "create_booking_atomic",
        expect.objectContaining({ p_guest_phone: "+447700900123" }),
      );
    });

    it.each(["12345", "081-234-5678", "+44 7700 900123", "abcdefghij"])("refuses the phone %s", async (phone) => {
      const supabase = mockClient();
      expect((await post(body({ guest_phone: phone }))).status).toBe(400);
      expect(supabase.rpc).not.toHaveBeenCalled();
    });

    it("accepts an empty email, since a walk-in guest may not give one", async () => {
      expect((await post(body({ guest_email: "" }))).status).toBe(201);
    });

    it("refuses a zero-night stay", async () => {
      await expect(readJson(await post(body({ check_out: "2026-06-01" })))).resolves.toEqual({
        status: 400,
        body: { error: "Invalid date range" },
      });
    });

    it("reports 404 when the caller is not a host", async () => {
      mockClient({ tables: tables({ hosts: { data: null } }) });
      await expect(readJson(await post(body()))).resolves.toEqual({
        status: 404,
        body: { error: "Host not found" },
      });
    });

    it("refuses a homestay the host does not own", async () => {
      mockClient({ tables: tables({ homestays: { data: null } }) });
      await expect(readJson(await post(body()))).resolves.toEqual({
        status: 403,
        body: { error: "Homestay not found or not owned by host" },
      });
    });

    // create_booking_atomic looks the house up by id alone, and house ids are
    // public, so a host could otherwise book another host's house.
    it("refuses a house that belongs to another homestay", async () => {
      const supabase = mockClient({
        tables: tables({ rooms: { data: { homestay_id: uuid(9), quantity: 1 } } }),
      });
      const { status, body: result } = await readJson(await post(body()));
      expect(status).toBe(404);
      expect(result).toMatchObject({ error: "ROOM_NOT_FOUND" });
      expect(supabase.rpc).not.toHaveBeenCalled();
    });

    it("refuses a house that does not exist", async () => {
      const supabase = mockClient({ tables: tables({ rooms: { data: null } }) });
      expect((await post(body())).status).toBe(404);
      expect(supabase.rpc).not.toHaveBeenCalled();
    });

    it("refuses a host who is soft-blocked over billing", async () => {
      h.getHostBlockState.mockResolvedValue({ plan_type: "free", plan_free_expires_at: "2020-01-01" });
      h.isHostBlocked.mockReturnValue(true);

      const { status, body: result } = await readJson(await post(body()));
      expect(status).toBe(403);
      expect(result).toMatchObject({ error: expect.stringContaining("temporarily blocked") });
    });
  });

  describe("competing with a guest mid-booking", () => {
    it("refuses when live holds plus bookings fill the room", async () => {
      mockClient({
        tables: tables({
          booking_holds: { count: 1 },
          bookings: [{ count: 0 }, {}, { data: { id: BOOKING_ID } }],
          rooms: { data: { homestay_id: HOMESTAY_ID, quantity: 1 } },
        }),
      });

      const { status, body: result } = await readJson(await post(body()));
      expect(status).toBe(409);
      expect(result).toMatchObject({ error: "DATES_HELD" });
    });

    it("proceeds when the room still has a spare unit", async () => {
      mockClient({
        tables: tables({
          booking_holds: { count: 1 },
          bookings: [{ count: 0 }, {}, { data: { id: BOOKING_ID } }],
          rooms: { data: { homestay_id: HOMESTAY_ID, quantity: 3 } },
        }),
      });
      expect((await post(body())).status).toBe(201);
    });

    it("treats a room with no quantity as fully held", async () => {
      mockClient({
        tables: tables({
          booking_holds: { count: 1 },
          bookings: [{ count: 0 }, {}, { data: { id: BOOKING_ID } }],
          rooms: { data: { homestay_id: HOMESTAY_ID, quantity: null } },
        }),
      });
      expect((await post(body())).status).toBe(409);
    });

    // 2026-12-27: the guest may already have paid the difference for the nights they asked to move to.
    it("refuses nights another guest is waiting to move to, before writing anything", async () => {
      const supabase = mockClient({ tables: tables({ date_change_requests: { count: 1 }, bookings: { count: 0 } }) });
      const { status, body: result } = await readJson(await post(body()));
      expect(status).toBe(409);
      expect(result).toMatchObject({ error: "DATES_REQUESTED", room_id: ROOM_ID });
      expect(supabase.rpc).not.toHaveBeenCalled();
    });

    it("saves nothing when it cannot tell whether a guest is paying", async () => {
      const supabase = mockClient({ tables: tables({ booking_holds: { error: { message: "timeout" } } }) });
      expect((await post(body())).status).toBe(500);
      expect(supabase.rpc).not.toHaveBeenCalled();
    });

    it("skips the hold check entirely when nothing is held", async () => {
      const supabase = mockClient({ tables: tables({ booking_holds: { count: 0 } }) });
      await post(body());
      const occupancyReads = supabase.calls.filter((c) => c.table === "bookings" && (c.builder.in as Mock).mock.calls.length > 0);
      expect(occupancyReads).toEqual([]);
    });
  });

  describe("when the dates cannot be taken", () => {
    const rpcFails = (message: string) =>
      mockClient({ rpc: { create_booking_atomic: { data: null, error: { message } } } });

    it.each([
      ["DATES_UNAVAILABLE", 409],
      ["DATES_BLOCKED", 409],
      ["ROOM_NOT_FOUND", 404],
    ])("maps %s to %i", async (message, expected) => {
      rpcFails(message);
      const { status, body: result } = await readJson(await post(body()));
      expect(status).toBe(expected);
      expect(result).toEqual({ error: message });
      expect(h.revalidateTag).not.toHaveBeenCalled();
    });

    it("reports 500 for any other database failure", async () => {
      rpcFails("deadlock detected");
      await expect(readJson(await post(body()))).resolves.toEqual({
        status: 500,
        body: { error: "Failed to create booking" },
      });
    });

    it("reports 500 when the error carries no message", async () => {
      mockClient({ rpc: { create_booking_atomic: { data: null, error: {} } } });
      expect((await post(body())).status).toBe(500);
    });
  });

  it("logs the booking against the host", async () => {
    await post(body({ booking_source: "walk_in", amount_paid: 500 }));

    expect(h.logEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        homestayId: HOMESTAY_ID,
        entityId: BOOKING_ID,
        actorType: "host",
        actorId: "user-1",
        data: expect.objectContaining({ booking_source: "walk_in", amount_paid: 500, quick_booking: true }),
      }),
    );
  });

  it("still returns the booking when logging fails", async () => {
    h.logEvent.mockRejectedValue(new Error("log table gone"));
    expect((await post(body())).status).toBe(201);
    expect(console.error).toHaveBeenCalledWith("Log error (non-blocking):", expect.anything());
  });

  it("reports 500 when something unexpected throws", async () => {
    h.createServerSupabaseClient.mockRejectedValue(new Error("no database"));
    await expect(readJson(await post(body()))).resolves.toEqual({
      status: 500,
      body: { error: "Internal server error" },
    });
  });
});

// Staff logins (migration 081) take walk-in bookings for the host they work for.
describe("POST /api/bookings/quick: staff", () => {
  const staffClient = (hostId: string) => {
    h.createServerSupabaseClient.mockResolvedValue(createSupabaseMock({ user: { id: "staff-1" } }));
    const supabase = createSupabaseMock({
      tables: tables({
        hosts: [{ data: null }, { data: { id: hostId, name: "Somchai" } }],
        host_staff: { data: { host_id: hostId } },
      }),
      rpc: { create_booking_atomic: { data: BOOKING_ID } },
    });
    h.createServiceRoleClient.mockReturnValue(supabase);
    return supabase;
  };

  it("records the booking for the host the staff member works for", async () => {
    const supabase = staffClient("host-1");

    const { status } = await readJson(await post(body()));

    expect(status).toBe(201);
    expect(supabase.builderFor("host_staff").eq).toHaveBeenCalledWith("user_id", "staff-1");
    expect(supabase.builderFor("hosts", 1).eq).toHaveBeenCalledWith("id", "host-1");
    expect(supabase.builderFor("homestays").eq).toHaveBeenCalledWith("host_id", "host-1");
  });

  it("looks the homestay up only under the staff member's own host", async () => {
    const supabase = staffClient("host-2");

    await post(body());

    expect(supabase.builderFor("homestays").eq).toHaveBeenCalledWith("host_id", "host-2");
    expect(supabase.builderFor("homestays").eq).not.toHaveBeenCalledWith("host_id", "host-1");
  });
});

// 2026-12-25: one guest, several houses. The host used to fill the whole form once per house.
describe("POST /api/bookings/quick: several houses", () => {
  const GROUP_ID = "group-created";
  const [A, B, C] = [uuid(3), uuid(4), uuid(5)];
  const RATES: Record<string, number> = { [A]: 2400, [B]: 3000, [C]: 1800 };
  const ownHouse = { data: { homestay_id: HOMESTAY_ID, quantity: 1 } };
  const members = [{ id: "bk-c", room_id: C }, { id: "bk-a", room_id: A }, { id: "bk-b", room_id: B }];

  const groupBody = (over: Record<string, unknown> = {}) => ({
    ...body({ room_id: undefined, num_guests: undefined, total_price: 6500, amount_paid: 2000 }),
    rooms: [
      { room_id: A, num_guests: 4 },
      { room_id: B, num_guests: 3 },
      { room_id: C, num_guests: 2 },
    ],
    ...over,
  });

  const groupClient = (options: Partial<SupabaseMockOptions> = {}, over: Parameters<typeof tables>[0] = {}) =>
    mockClient({
      tables: tables({
        rooms: ownHouse,
        bookings: [{ data: members }, {}, {}, {}, { data: { id: "bk-c", group_id: GROUP_ID } }],
        ...over,
      }),
      rpc: { create_booking_group_atomic: { data: GROUP_ID } },
      ...options,
    });

  const items = (supabase: ReturnType<typeof mockClient>) =>
    (supabase.rpc.mock.calls[0][1] as { p_items: { room_id: string; total_price: number; amount_paid: number }[] }).p_items;

  beforeEach(() => {
    h.computeRoomRateTotal.mockImplementation(async (_client: unknown, roomId: string) => RATES[roomId]);
  });

  it("saves them in one call as one confirmed group, with each house's own guests", async () => {
    const supabase = groupClient();

    const { status, body: result } = await readJson(await post(groupBody({ booking_source: "agoda", notes: "AGD-1" })));

    expect(status).toBe(201);
    expect(result).toMatchObject({ booking: { id: "bk-c", group_id: GROUP_ID } });
    expect(supabase.rpc).toHaveBeenCalledTimes(1);
    expect(supabase.rpc).toHaveBeenCalledWith(
      "create_booking_group_atomic",
      expect.objectContaining({
        p_status: "confirmed",
        p_easyslip_verified: true,
        p_created_by: "Somchai",
        p_booking_source: "agoda",
        p_notes: "AGD-1",
        p_guest_email: "",
        p_total_price: 6500,
        p_amount_paid: 2000,
        p_payment_type: "deposit",
      }),
    );
    expect(items(supabase)).toMatchObject([
      { room_id: A, check_in: "2026-06-01", check_out: "2026-06-03", num_guests: 4 },
      { room_id: B, check_in: "2026-06-01", check_out: "2026-06-03", num_guests: 3 },
      { room_id: C, check_in: "2026-06-01", check_out: "2026-06-03", num_guests: 2 },
    ]);
    expect(h.revalidateTag).toHaveBeenCalledWith(`booking-availability:${HOMESTAY_ID}`, { expire: 0 });
  });

  it("splits the price and the payment by each house's own rate, to the baht", async () => {
    const supabase = groupClient();
    await post(groupBody());
    expect(items(supabase).map((i) => i.total_price)).toEqual([2167, 2708, 1625]);
    expect(items(supabase).reduce((sum, i) => sum + i.amount_paid, 0)).toBe(2000);
  });

  // Splitting ฿40 of ฿41 by the rates gave the last house ฿5 paid on a ฿4 price.
  it("never records a house as paid above its own price", async () => {
    const D = uuid(6);
    const rates: Record<string, number> = { [A]: 2400, [B]: 3100, [C]: 1700, [D]: 900 };
    h.computeRoomRateTotal.mockImplementation(async (_client: unknown, roomId: string) => rates[roomId]);
    const supabase = groupClient();
    await post(groupBody({ rooms: [A, B, C, D].map((room_id) => ({ room_id, num_guests: 2 })), total_price: 41, amount_paid: 40 }));
    expect(items(supabase).map((i) => [i.total_price, i.amount_paid])).toEqual([[12, 12], [16, 15], [9, 9], [4, 4]]);
  });

  it("charges commission house by house, each on its own rate, whatever order they are read back in", async () => {
    const supabase = groupClient();
    await post(groupBody({ total_price: 0, amount_paid: 0 }));
    expect(supabase.builderFor("bookings", 0).eq).toHaveBeenCalledWith("group_id", GROUP_ID);
    expect(supabase.builderFor("bookings", 1).update).toHaveBeenCalledWith({ commission_base: 1800 });
    expect(h.deductCommission.mock.calls).toEqual([["bk-c", 1800], ["bk-a", 2400], ["bk-b", 3000]]);
  });

  it("logs one event for the group, naming its houses", async () => {
    groupClient();
    await post(groupBody());
    expect(h.logEvent).toHaveBeenCalledTimes(1);
    expect(h.logEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        entityId: GROUP_ID,
        data: expect.objectContaining({ quick_booking: true, room_count: 3, room_ids: [A, B, C] }),
      }),
    );
  });

  it("says so in the log when the saved houses cannot be read back to charge", async () => {
    groupClient({}, { bookings: [{ error: { message: "timeout" } }] });
    expect((await post(groupBody())).status).toBe(201);
    expect(h.deductCommission).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("commission was not charged"), GROUP_ID, expect.anything());
  });

  it.each(["DATES_UNAVAILABLE", "DATES_BLOCKED"])("names the house that failed on %s, and charges nothing", async (code) => {
    groupClient({ rpc: { create_booking_group_atomic: { data: null, error: { message: `${code}:${B}` } } } });
    await expect(readJson(await post(groupBody()))).resolves.toEqual({ status: 409, body: { error: code, room_id: B } });
    expect(h.deductCommission).not.toHaveBeenCalled();
    expect(h.revalidateTag).not.toHaveBeenCalled();
  });

  it("names the house a guest is holding at checkout, before writing anything", async () => {
    const supabase = groupClient({}, { booking_holds: [{ count: 0 }, { count: 1 }, { count: 0 }], bookings: [{ count: 0 }] });
    const { status, body: result } = await readJson(await post(groupBody()));
    expect(status).toBe(409);
    expect(result).toMatchObject({ error: "DATES_HELD", room_id: B });
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it("refuses the whole booking when one house belongs to another homestay", async () => {
    const supabase = groupClient({}, { rooms: [ownHouse, { data: { homestay_id: uuid(9), quantity: 1 } }, ownHouse] });
    const { status, body: result } = await readJson(await post(groupBody()));
    expect(status).toBe(404);
    expect(result).toMatchObject({ error: "ROOM_NOT_FOUND" });
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["the same house twice", { rooms: [{ room_id: A, num_guests: 2 }, { room_id: A, num_guests: 2 }] }],
    ["a house with no guests", { rooms: [{ room_id: A, num_guests: 2 }, { room_id: B, num_guests: 0 }] }],
    ["an empty list", { rooms: [] }],
  ])("refuses %s", async (_label, over) => {
    const supabase = groupClient();
    expect((await post(groupBody(over))).status).toBe(400);
    expect(supabase.rpc).not.toHaveBeenCalled();
  });
});
