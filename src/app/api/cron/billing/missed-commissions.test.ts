import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseMock } from "../../../../../test/helpers/supabase";

const h = vi.hoisted(() => ({ deductCommission: vi.fn(), computeRoomRateTotal: vi.fn(), alertAdmins: vi.fn() }));
vi.mock("@/lib/billing", () => ({ deductCommission: h.deductCommission }));
vi.mock("@/lib/booking-pricing", () => ({ computeRoomRateTotal: h.computeRoomRateTotal }));
vi.mock("@/lib/admin-alert", () => ({ alertAdmins: h.alertAdmins }));

import { chargeMissedCommissions } from "./missed-commissions";

const NOW = new Date("2027-01-10T17:01:00Z");

const booking = (over: Record<string, unknown> = {}) => ({
  id: "bk-1",
  room_id: "room-1",
  check_in: "2027-01-20",
  check_out: "2027-01-22",
  booking_source: "guest",
  commission_base: null,
  created_at: "2027-01-09T03:00:00Z",
  homestay: { host_id: "host-1", host: { plan_type: "commission" } },
  ...over,
});
/** The switch to Commission the bookings above came after. */
const SWITCHED = { entity_id: "host-1", created_at: "2027-01-05T03:00:00Z", data: { from: "free", to: "commission" } };

const run = async (o: { bookings?: unknown[]; ledger?: unknown[]; switches?: unknown[] } = {}) => {
  const sc = createSupabaseMock({
    tables: {
      bookings: { data: o.bookings ?? [booking()] },
      wallet_transactions: { data: o.ledger ?? [] },
      history_logs: { data: o.switches ?? [SWITCHED] },
    },
  });
  return { sc, result: await chargeMissedCommissions(sc as never, NOW) };
};

beforeEach(() => {
  h.deductCommission.mockResolvedValue("done");
  h.computeRoomRateTotal.mockResolvedValue(null);
});

describe("chargeMissedCommissions", () => {
  it("charges a booking confirmed on Commission that has no fee, and tells the admins", async () => {
    const { sc, result } = await run();
    expect(h.deductCommission.mock.calls).toEqual([["bk-1", undefined]]);
    expect(result).toEqual({ due: 1, charged: 1 });
    expect(h.alertAdmins).toHaveBeenCalledTimes(1);
    // Confirmed or checked out, and touched in the last two weeks.
    expect(sc.builderFor("bookings").in).toHaveBeenCalledWith("status", ["confirmed", "completed"]);
    expect(sc.builderFor("bookings").gte).toHaveBeenCalledWith("updated_at", "2026-12-27T17:01:00.000Z");
  });

  it("leaves a booking whose fee was taken", async () => {
    const { result } = await run({ ledger: [{ reference_id: "bk-1", type: "commission" }] });
    expect(h.deductCommission).not.toHaveBeenCalled();
    expect(result).toEqual({ due: 0, charged: 0 });
    expect(h.alertAdmins).not.toHaveBeenCalled();
  });

  // A refund that failed inside a date change is retried by the queue; the new fee was then never taken.
  it("charges again when the fee was given back for a date change and not retaken", async () => {
    await run({
      bookings: [booking({ created_at: "2026-12-20T03:00:00Z" })], // from an earlier time on Commission
      ledger: [{ reference_id: "bk-1", type: "commission" }, { reference_id: "bk-1", type: "refund" }],
    });
    expect(h.deductCommission).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["was made before the host was on Commission", { bookings: [booking({ created_at: "2027-01-04T03:00:00Z" })] }],
    ["belongs to a host who has left Commission", { bookings: [booking({ homestay: { host_id: "host-1", host: { plan_type: "fixed_rate" } } })] }],
    ["has no record of when its host joined Commission", { switches: [] }],
    ["has a host whose last recorded switch was to another plan", { switches: [{ ...SWITCHED, created_at: "2027-01-06T03:00:00Z", data: { to: "fixed_rate" } }, SWITCHED] }],
  ])("never charges a booking that %s", async (_label, o) => {
    await run(o);
    expect(h.deductCommission).not.toHaveBeenCalled();
  });

  it("reads the switch an admin made too", async () => {
    await run({ switches: [{ ...SWITCHED, data: { plan_type: "commission", set_by: "Admin" } }] });
    expect(h.deductCommission).toHaveBeenCalledTimes(1);
  });

  // Charged on the house's rate, not the price the host typed, which may be ฿0.
  it("works out the base of a quick booking that was saved without one", async () => {
    h.computeRoomRateTotal.mockResolvedValue(3600);
    const { sc } = await run({ bookings: [booking({ booking_source: "walk_in" })] });
    expect(h.computeRoomRateTotal).toHaveBeenCalledWith(sc, "room-1", "2027-01-20", "2027-01-22");
    expect(sc.builderFor("bookings", 1).update).toHaveBeenCalledWith({ commission_base: 3600 });
    expect(h.deductCommission).toHaveBeenCalledWith("bk-1", 3600);
  });

  it("raises no alert when nothing was owed after all", async () => {
    h.deductCommission.mockResolvedValue("nothing");
    const { result } = await run();
    expect(result).toEqual({ due: 1, charged: 0 });
    expect(h.alertAdmins).not.toHaveBeenCalled();
  });

  it("throws on a failed read, which would pass for a booking with no fee", async () => {
    const sc = createSupabaseMock({ tables: { bookings: { data: [booking()] }, wallet_transactions: { error: { message: "timeout" } } } });
    await expect(chargeMissedCommissions(sc as never, NOW)).rejects.toMatchObject({ message: "timeout" });
    expect(h.deductCommission).not.toHaveBeenCalled();
  });
});
