import { createClient } from "@/lib/supabase/client";
import { logClientEvent } from "@/lib/history-log-client";

/** Ends these houses' stays, from the host's browser: the guest can then write a review. True once saved. */
export async function completeStay(houses: { id: string; homestay_id: string; status: string }[], updatedBy: string | null): Promise<boolean> {
  const { error } = await createClient()
    .from("bookings")
    .update({ status: "completed", updated_by: updatedBy } as never)
    .in("id", houses.map((b) => b.id));
  if (error) {
    console.error("Update booking error:", error);
    return false;
  }
  for (const house of houses) {
    logClientEvent({
      homestay_id: house.homestay_id,
      entity_type: "booking",
      entity_id: house.id,
      event_type: "CHECKOUT",
      data: { previous_status: house.status, new_status: "completed" },
    });
  }
  return true;
}
