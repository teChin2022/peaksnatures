import type { SupabaseClient } from "@supabase/supabase-js";
import type { Booking } from "@/types/database";

/**
 * Mark any pending redemption tied to this booking as cancelled.
 * Called after a booking flips to status='cancelled' or 'rejected'.
 *
 * A cart has one redemption for all its houses, keyed by group_id. A guest
 * cancels one house at a time, so it goes only when no house is left.
 *
 * Pending → cancelled only — once a redemption is 'paid' the host has
 * already sent money to the recommender and the audit row should stay.
 * Failure is logged but never thrown: cancellation must always succeed.
 */
export async function cancelRedemptionForBooking(
  supabase: SupabaseClient,
  booking: Pick<Booking, "id" | "group_id">,
  actor: string,
): Promise<void> {
  try {
    if (booking.group_id) {
      const { data: live, error } = await supabase
        .from("bookings")
        .select("id")
        .eq("group_id", booking.group_id)
        .not("status", "in", '("cancelled","rejected")')
        .limit(1);
      if (error) {
        console.error("[Promo] Failed to read the cart of booking", booking.id, error);
        return;
      }
      if (live.length > 0) return;
    }

    const { error } = await supabase
      .from("promo_redemptions")
      .update({
        payout_status: "cancelled",
        updated_by: actor,
      } as never)
      .eq(booking.group_id ? "group_id" : "booking_id", booking.group_id ?? booking.id)
      .eq("payout_status", "pending");
    if (error) {
      console.error("[Promo] Failed to cancel redemption for booking", booking.id, error);
    }
  } catch (e) {
    console.error("[Promo] Unexpected error cancelling redemption", booking.id, e);
  }
}
