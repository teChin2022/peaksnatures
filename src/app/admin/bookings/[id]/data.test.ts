import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseMock, type QueryResponse } from "../../../../../test/helpers/supabase";

const h = vi.hoisted(() => ({ createServiceRoleClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: vi.fn(),
  createServiceRoleClient: h.createServiceRoleClient,
}));

import { getAdminBooking } from "./data";

const ID = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const GROUP = "33333333-3333-4333-8333-333333333333";
const row = {
  id: ID, group_id: null as string | null, room_id: "r-1", guest_name: "Mint", total_price: 3000, amount_paid: 3000, status: "confirmed",
  room: { name: "Cabin 1" },
  homestay: { name: "Mork Mai", slug: "mork-mai", is_active: true, host: { id: "h-1", user_id: "u-host", name: "Dao", phone: "0800000103" } },
};
const log = (id: string, entity_id: string, over = {}) => ({ id, entity_id, event_type: "BOOKING_CONFIRMED", actor_type: "guest", actor_id: null, data: null, created_at: "2026-12-26T04:02:00Z", ...over });

const withData = (tables: Record<string, QueryResponse | QueryResponse[]> = {}) => {
  const sc = createSupabaseMock({
    tables: { bookings: { data: row }, date_change_requests: { data: [] }, wallet_transactions: { data: [] }, host_staff: { data: [] }, history_logs: { data: [] }, ...tables },
  });
  h.createServiceRoleClient.mockReturnValue(sc);
  return sc;
};
const cart = [{ data: { ...row, group_id: GROUP } }, { data: [{ id: OTHER, total_price: 3000, amount_paid: 3000, status: "confirmed", room: { name: "Cabin 2" } }] }];

beforeEach(() => h.createServiceRoleClient.mockReset());

describe("getAdminBooking", () => {
  it("returns null for a malformed id without querying, and for an unknown one", async () => {
    const sc = withData();
    expect(await getAdminBooking("date-change")).toBeNull();
    expect(sc.from).not.toHaveBeenCalled();
    withData({ bookings: { data: null } });
    expect(await getAdminBooking(ID)).toBeNull();
  });

  it("names the house, the homestay and the host to call", async () => {
    withData();
    expect(await getAdminBooking(ID)).toMatchObject({
      house: "Cabin 1",
      homestay: { name: "Mork Mai", slug: "mork-mai" },
      host: { id: "h-1", name: "Dao", phone: "0800000103" },
      others: [], change: null, commission: null,
    });
  });

  it("adds up a commission that was refunded and taken again", async () => {
    withData({
      wallet_transactions: { data: [
        { type: "commission", amount: -240, description: "Commission 5% on booking 11111111" },
        { type: "refund", amount: 210, description: "Commission refund for booking 11111111" },
        { type: "commission", amount: -210, description: "Commission 5% on booking 11111111" },
      ] },
    });
    expect((await getAdminBooking(ID))?.commission).toEqual({ pct: "5%", amount: 240 });
  });

  it("names the other house only when the guest asks to change it", async () => {
    const asked = { created_at: "2026-12-24T12:52:00Z", new_check_in: "2027-01-05", new_check_out: "2027-01-08", price_difference: 600 };
    const sc = withData({ date_change_requests: { data: [{ ...asked, new_room_id: "r-1" }] } });
    expect((await getAdminBooking(ID))?.change).toEqual({ ...asked, new_house: null });
    expect(sc.calls.some((c) => c.table === "rooms")).toBe(false);
    withData({ date_change_requests: { data: [{ ...asked, new_room_id: "r-2" }] }, rooms: { data: [{ name: "Cabin 4" }] } });
    expect((await getAdminBooking(ID))?.change?.new_house).toBe("Cabin 4");
  });

  // update-status logs a whole cart's answer under the one house the host pressed.
  it("shows the host's answer to the cart, but not what happened to its other house alone", async () => {
    const sc = withData({
      bookings: cart,
      history_logs: { data: [
        log("host-cancel", OTHER, { event_type: "BOOKING_CANCELLED", actor_type: "host", actor_id: "u-host" }),
        log("guest-cancel", OTHER, { event_type: "BOOKING_CANCELLED" }),
        log("other-fee", OTHER, { event_type: "COMMISSION_DEDUCTED", actor_type: "system" }),
        log("own-fee", ID, { event_type: "COMMISSION_DEDUCTED", actor_type: "system" }),
        log("booked", GROUP),
      ] },
    });
    const detail = await getAdminBooking(ID);
    expect(sc.builderFor("history_logs").in).toHaveBeenCalledWith("entity_id", [ID, GROUP, OTHER]);
    expect(detail?.others).toEqual([{ id: OTHER, house: "Cabin 2", total_price: 3000, amount_paid: 3000, status: "confirmed" }]);
    expect(detail?.logs.map((l) => [l.id, l.done_by])).toEqual([["host-cancel", "Dao, host"], ["own-fee", "System"], ["booked", "Guest"]]);
  });

  it.each(["bookings", "date_change_requests", "wallet_transactions", "host_staff", "history_logs"])("throws when %s cannot be read", async (table) => {
    withData({ [table]: { error: { message: "down" } } });
    await expect(getAdminBooking(ID)).rejects.toBeTruthy();
  });
});
