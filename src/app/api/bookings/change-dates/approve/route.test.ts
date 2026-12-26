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
