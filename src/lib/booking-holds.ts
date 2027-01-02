import type { createServiceRoleClient } from "@/lib/supabase/server";

type ServiceClient = ReturnType<typeof createServiceRoleClient>;

const HOLDING = ["pending", "confirmed", "verified"];

/**
 * What stops a host taking these nights although no booking has them yet: a guest at checkout
 * ("hold"), or a guest's waiting request to move there ("request"). Null when neither fills the house.
 * A booking being moved passes its own id, so it does not count against itself.
 * Throws when a read fails: "could not tell" must never pass for "nobody is paying".
 */
export async function guestClaim(
  supabase: ServiceClient,
  roomId: string,
  quantity: number,
  checkIn: string,
  checkOut: string,
  exceptBookingId?: string,
): Promise<"hold" | "request" | null> {
  // A finished booking can leave its request waiting; only a live booking can still move.
  let asked = supabase
    .from("date_change_requests")
    .select("id, bookings!inner(status)", { count: "exact", head: true })
    .eq("status", "pending")
    .in("bookings.status", HOLDING)
    .eq("new_room_id", roomId)
    .lt("new_check_in", checkOut)
    .gt("new_check_out", checkIn);
  if (exceptBookingId) asked = asked.neq("booking_id", exceptBookingId);
  const [holds, requests] = await Promise.all([
    supabase
      .from("booking_holds")
      .select("id", { count: "exact", head: true })
      .eq("room_id", roomId)
      .lt("check_in", checkOut)
      .gt("check_out", checkIn)
      .gt("expires_at", new Date().toISOString()),
    asked,
  ]);
  if (holds.error) throw holds.error;
  if (requests.error) throw requests.error;
  const paying = holds.count || 0;
  const asking = requests.count || 0;
  if (!paying && !asking) return null;

  let booked = supabase
    .from("bookings")
    .select("id", { count: "exact", head: true })
    .eq("room_id", roomId)
    .in("status", HOLDING)
    .lt("check_in", checkOut)
    .gt("check_out", checkIn);
  if (exceptBookingId) booked = booked.neq("id", exceptBookingId);
  const bookings = await booked;
  if (bookings.error) throw bookings.error;
  const taken = bookings.count || 0;

  if (paying && taken + paying >= quantity) return "hold";
  // Already full of bookings: the database refuses that itself, with its own reason.
  if (asking && taken < quantity && taken + paying + asking >= quantity) return "request";
  return null;
}

/**
 * Whether this checkout still holds every one of these stays. A host whose bookings are stopped gets
 * no new hold (/api/bookings/hold), so a live one proves the guest reached the QR before the stop.
 * A failed read counts as held: that guest may have paid.
 */
export async function holdsStays(
  supabase: ServiceClient,
  sessionId: string | undefined,
  stays: { room_id: string; check_in: string; check_out: string }[],
): Promise<boolean> {
  if (!sessionId) return false;
  const { data, error } = await supabase
    .from("booking_holds")
    .select("room_id, check_in, check_out")
    .eq("session_id", sessionId)
    .gt("expires_at", new Date().toISOString());
  if (error) {
    console.error("[Holds] reading the session's holds failed:", error);
    return true;
  }
  const held = (data ?? []) as typeof stays;
  return stays.every((s) => held.some((h) => h.room_id === s.room_id && h.check_in === s.check_in && h.check_out === s.check_out));
}
