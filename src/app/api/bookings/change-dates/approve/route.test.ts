import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { signIn, signOut } from "../../../../../../test/helpers/auth";
import { makeRequest, readJson } from "../../../../../../test/helpers/request";
import type { QueryResponse } from "../../../../../../test/helpers/supabase";

const h = vi.hoisted(() => ({
  createServerSupabaseClient: vi.fn(),
  createServiceRoleClient: vi.fn(),
  refundCommission: vi.fn(),
  deductCommission: vi.fn(),
  getHostBlockState: vi.fn(),
  isHostBlocked: vi.fn(),
  revalidateTag: vi.fn(),
  logEvent: vi.fn(),
  afterCallbacks: [] as Array<() => unknown>,
}));

vi.mock("next/cache", () => ({ revalidateTag: h.revalidateTag }));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: h.createServerSupabaseClient,
  createServiceRoleClient: h.createServiceRoleClient,
}));
vi.mock("@/lib/billing", () => ({
  refundCommission: h.refundCommission,
  deductCommission: h.deductCommission,
  getHostBlockState: h.getHostBlockState,
}));
vi.mock("@/lib/plan-expiry", () => ({ isHostBlocked: h.isHostBlocked }));
vi.mock("@/lib/notifications", () => ({ sendDateChangeEmailToGuest: vi.fn() }));
vi.mock("@/lib/booking-pricing", () => ({ computeRoomRateTotal: vi.fn() }));
vi.mock("@/lib/history-log", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/history-log")>()),
  logEvent: h.logEvent,
}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (cb: () => unknown) => {
    h.afterCallbacks.push(cb);
  },
}));

const REQUEST = {
  id: "dcr-1",
  booking_id: "bk-1",
  old_check_in: "2026-11-01",
  old_check_out: "2026-11-03",
  new_check_in: "2026-11-05",
  new_check_out: "2026-11-08",
  old_total_price: 3000,
  new_total_price: 4500,
  price_difference: 1500,
  easyslip_verified: false,
  old_room_id: null,
  new_room_id: null,
  additional_payment: 0,
};
const BOOKING = { id: "bk-1", homestay_id: "hs-1", room_id: null, commission_base: null, amount_paid: 3000 };

function mockClient(plan_type: string, rpc: QueryResponse = {}) {
  return signIn(h, {
    rpc: { approve_date_change_atomic: rpc },
    tables: {
      date_change_requests: { data: REQUEST },
      bookings: { data: BOOKING },
      homestays: { data: { id: "hs-1", hosts: { id: "host-1", user_id: "user-1", name: "Peaks", plan_type } } },
    },
  });
}

const approve = async () => {
  const res = await POST(makeRequest("/api/bookings/change-dates/approve", { body: { request_id: "dcr-1" } }));
  for (const cb of h.afterCallbacks) await cb();
  return res;
};

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  h.afterCallbacks.length = 0;
  h.getHostBlockState.mockResolvedValue({ plan_type: "commission" });
  h.isHostBlocked.mockReturnValue(false);
  h.refundCommission.mockResolvedValue("done");
});

describe("POST /api/bookings/change-dates/approve — commission", () => {
  it("re-prices the fee for a host on Commission: refund the old, charge the new", async () => {
    mockClient("commission");
    const res = await approve();

    expect(res.status).toBe(200);
    expect(h.refundCommission).toHaveBeenCalledWith("bk-1");
    expect(h.deductCommission).toHaveBeenCalledWith("bk-1");
    expect(h.refundCommission.mock.invocationCallOrder[0]).toBeLessThan(
      h.deductCommission.mock.invocationCallOrder[0],
    );
  });

  it("charges nothing for a booking that never paid commission", async () => {
    h.refundCommission.mockResolvedValue("nothing");
    mockClient("commission");
    expect((await approve()).status).toBe(200);
    expect(h.deductCommission).not.toHaveBeenCalled();
  });

  // deductCommission charges nothing off Commission, so this pair used to hand
  // the fee back to a host who had since switched to Fixed Rate.
  it.each(["fixed_rate", "free"])("leaves the fee alone for a host now on %s", async (plan) => {
    mockClient(plan);
    const res = await approve();

    expect(res.status).toBe(200);
    expect(h.refundCommission).not.toHaveBeenCalled();
    expect(h.deductCommission).not.toHaveBeenCalled();
  });

  it("clears the cached availability, so the next guest sees the new dates taken", async () => {
    mockClient("commission");
    await approve();
    expect(h.revalidateTag).toHaveBeenCalledWith("booking-availability:hs-1", { expire: 0 });
  });

  // The only record of the decision: the dashboard does not log it.
  it("logs the approval once, with both stays and who approved it", async () => {
    mockClient("commission");
    await approve();
    expect(h.logEvent).toHaveBeenCalledTimes(1);
    expect(h.logEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "BOOKING_DATE_CHANGE_APPROVED", entityId: "bk-1", homestayId: "hs-1", actorType: "host", actorId: "user-1",
        data: expect.objectContaining({ old_check_in: "2026-11-01", new_check_in: "2026-11-05", price_difference: 1500 }),
      }),
    );
  });

  it("leaves the cache alone when the dates are taken", async () => {
    mockClient("commission", { error: { message: "DATES_UNAVAILABLE" } });
    expect((await approve()).status).toBe(409);
    expect(h.revalidateTag).not.toHaveBeenCalled();
  });

  it("turns away a signed-out caller", async () => {
    signOut(h);
    await expect(readJson(await approve())).resolves.toEqual({
      status: 401,
      body: { error: "Unauthorized" },
    });
  });
});

// 2026-12-27: an approval took the nights from a guest who was paying for them, and their slip bought nothing.
describe("POST /api/bookings/change-dates/approve: another guest on the payment page", () => {
  const heldClient = ({ holds = 1, booked = 0, quantity = 1, newRoom = "room-b" as string | null } = {}) =>
    signIn(h, {
      rpc: { approve_date_change_atomic: {} },
      tables: {
        date_change_requests: { data: { ...REQUEST, new_room_id: newRoom } },
        bookings: [{ data: { ...BOOKING, room_id: "room-a" } }, { count: booked }],
        homestays: { data: { id: "hs-1", hosts: { id: "host-1", user_id: "user-1", name: "Peaks", plan_type: "free" } } },
        rooms: { data: { quantity } },
        booking_holds: { count: holds },
      },
    });

  it("waits for that guest instead of taking the last house", async () => {
    const supabase = heldClient();
    const { status, body } = await readJson(await approve());
    expect(status).toBe(409);
    expect(body).toMatchObject({ error: "DATES_HELD" });
    expect(supabase.rpc).not.toHaveBeenCalled();
    expect(h.revalidateTag).not.toHaveBeenCalled();

    const holds = supabase.builderFor("booking_holds");
    expect(holds.eq).toHaveBeenCalledWith("room_id", "room-b");
    expect(holds.lt).toHaveBeenCalledWith("check_in", "2026-11-08");
    expect(holds.gt).toHaveBeenCalledWith("check_out", "2026-11-05");
    // The booking being moved must not count against itself.
    expect(supabase.builderFor("bookings", 1).neq).toHaveBeenCalledWith("id", "bk-1");
  });

  it("checks the booking's own house when only the dates change", async () => {
    const supabase = heldClient({ newRoom: null });
    expect((await approve()).status).toBe(409);
    expect(supabase.builderFor("booking_holds").eq).toHaveBeenCalledWith("room_id", "room-a");
  });

  it("approves when the house type still has one free", async () => {
    heldClient({ quantity: 2 });
    expect((await approve()).status).toBe(200);
  });

  it("changes nothing when it cannot tell whether a guest is paying", async () => {
    const supabase = signIn(h, {
      rpc: { approve_date_change_atomic: {} },
      tables: {
        date_change_requests: { data: { ...REQUEST, new_room_id: "room-b" } },
        bookings: { data: { ...BOOKING, room_id: "room-a" } },
        homestays: { data: { id: "hs-1", hosts: { id: "host-1", user_id: "user-1", name: "Peaks", plan_type: "free" } } },
        rooms: { data: { quantity: 1 } },
        booking_holds: { error: { message: "timeout" } },
      },
    });
    expect((await approve()).status).toBe(500);
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  // The host picks between two requests for the same nights by approving one.
  it("approves one of two requests for the same nights", async () => {
    signIn(h, {
      rpc: { approve_date_change_atomic: {} },
      tables: {
        date_change_requests: { data: { ...REQUEST, new_room_id: "room-b" }, count: 1 },
        bookings: [{ data: { ...BOOKING, room_id: "room-a" } }, { count: 0 }],
        homestays: { data: { id: "hs-1", hosts: { id: "host-1", user_id: "user-1", name: "Peaks", plan_type: "free" } } },
        rooms: { data: { quantity: 1 } },
        booking_holds: { count: 0 },
      },
    });
    expect((await approve()).status).toBe(200);
  });

  it("approves when nobody is paying", async () => {
    heldClient({ holds: 0 });
    expect((await approve()).status).toBe(200);
  });
});

// Staff logins (migration 081): user-1 is not the owner here, only a staff row can let it in.
describe("POST /api/bookings/change-dates/approve: staff", () => {
  const staffClient = (staffRow: unknown) =>
    signIn(h, {
      tables: {
        date_change_requests: { data: REQUEST },
        bookings: { data: BOOKING },
        homestays: { data: { id: "hs-1", hosts: { id: "host-1", user_id: "owner-9", name: "Peaks", plan_type: "commission" } } },
        host_staff: { data: staffRow },
      },
    });

  it("lets staff of the host approve a date change", async () => {
    const supabase = staffClient({ id: "staff-row" });
    expect((await approve()).status).toBe(200);
    expect(supabase.builderFor("host_staff").eq).toHaveBeenCalledWith("host_id", "host-1");
  });

  it("refuses a login that is not staff of this host", async () => {
    staffClient(null);
    expect((await approve()).status).toBe(403);
    expect(h.deductCommission).not.toHaveBeenCalled();
  });
});
