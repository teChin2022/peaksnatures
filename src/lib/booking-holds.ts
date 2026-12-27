import type { createServiceRoleClient } from "@/lib/supabase/server";

type ServiceClient = ReturnType<typeof createServiceRoleClient>;

/**
 * True when guests at checkout, plus the bookings already there, fill the house for these dates.
 * A booking being moved passes its own id, so it does not count against itself.
 */
export async function isHeldByGuests(
  supabase: ServiceClient,
  roomId: string,
  quantity: number,
  checkIn: string,
  checkOut: string,
  exceptBookingId?: string,
): Promise<boolean> {
  const { count: holdCount } = await supabase
    .from("booking_holds")
    .select("id", { count: "exact", head: true })
    .eq("room_id", roomId)
    .lt("check_in", checkOut)
    .gt("check_out", checkIn)
    .gt("expires_at", new Date().toISOString());
  if (!holdCount) return false;

  let booked = supabase
    .from("bookings")
    .select("id", { count: "exact", head: true })
    .eq("room_id", roomId)
    .in("status", ["pending", "confirmed", "verified"])
    .lt("check_in", checkOut)
    .gt("check_out", checkIn);
  if (exceptBookingId) booked = booked.neq("id", exceptBookingId);
  const { count: bookingCount } = await booked;
  return (bookingCount || 0) + holdCount >= quantity;
}
