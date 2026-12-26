import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cancelRedemptionForBooking } from "@/lib/promo-redemptions-server";
import { createSupabaseMock } from "../../test/helpers/supabase";

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const ONE_HOUSE = { id: "booking-1", group_id: null };
const CART = { id: "booking-1", group_id: "group-1" };

describe("cancelRedemptionForBooking", () => {
  it("cancels only the pending redemption tied to the booking", async () => {
    const supabase = createSupabaseMock({ tables: { promo_redemptions: {} } });

    await cancelRedemptionForBooking(supabase as unknown as SupabaseClient, ONE_HOUSE, "host-1");

    const builder = supabase.builderFor("promo_redemptions");
    expect(builder.update).toHaveBeenCalledWith({ payout_status: "cancelled", updated_by: "host-1" });
    expect(builder.eq).toHaveBeenCalledWith("booking_id", "booking-1");
    // A redemption already paid out must keep its audit row.
    expect(builder.eq).toHaveBeenCalledWith("payout_status", "pending");
    expect(supabase.calls).toHaveLength(1);
  });

  // A cart's fee is one row with booking_id null, so matching on the booking never found it.
  it("cancels a cart's fee by its group once no house is left", async () => {
    const supabase = createSupabaseMock({ tables: { bookings: { data: [] }, promo_redemptions: {} } });

    await cancelRedemptionForBooking(supabase as unknown as SupabaseClient, CART, "Nok");

    const houses = supabase.builderFor("bookings");
    expect(houses.eq).toHaveBeenCalledWith("group_id", "group-1");
    expect(houses.not).toHaveBeenCalledWith("status", "in", '("cancelled","rejected")');
    const fee = supabase.builderFor("promo_redemptions");
    expect(fee.update).toHaveBeenCalledWith({ payout_status: "cancelled", updated_by: "Nok" });
    expect(fee.eq).toHaveBeenCalledWith("group_id", "group-1");
    expect(fee.eq).toHaveBeenCalledWith("payout_status", "pending");
    expect(fee.eq).not.toHaveBeenCalledWith("booking_id", expect.anything());
  });

  it("keeps a cart's fee while another house is still booked", async () => {
    const supabase = createSupabaseMock({ tables: { bookings: { data: [{ id: "booking-2" }] } } });

    await cancelRedemptionForBooking(supabase as unknown as SupabaseClient, CART, "Nok");

    expect(supabase.calls.map((c) => c.table)).toEqual(["bookings"]);
  });

  it("keeps a cart's fee when its other houses cannot be read", async () => {
    const supabase = createSupabaseMock({ tables: { bookings: { error: { message: "timeout" } } } });

    await expect(
      cancelRedemptionForBooking(supabase as unknown as SupabaseClient, CART, "Nok"),
    ).resolves.toBeUndefined();
    expect(supabase.calls.map((c) => c.table)).toEqual(["bookings"]);
    expect(console.error).toHaveBeenCalled();
  });

  it("logs but never throws when the update fails", async () => {
    const supabase = createSupabaseMock({
      tables: { promo_redemptions: { error: { message: "constraint violation" } } },
    });

    await expect(
      cancelRedemptionForBooking(supabase as unknown as SupabaseClient, ONE_HOUSE, "host-1"),
    ).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalled();
  });

  it("swallows an unexpected client error so cancellation always completes", async () => {
    const exploding = { from: () => { throw new Error("client blew up"); } };

    await expect(
      cancelRedemptionForBooking(exploding as unknown as SupabaseClient, ONE_HOUSE, "admin"),
    ).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalled();
  });
});
