import { describe, expect, it } from "vitest";
import { guestClaim } from "./booking-holds";
import { createSupabaseMock, type QueryResponse } from "../../test/helpers/supabase";

const client = (over: Record<string, QueryResponse> = {}) =>
  createSupabaseMock({ tables: { booking_holds: { count: 0 }, date_change_requests: { count: 0 }, bookings: { count: 0 }, ...over } });
const claim = (supabase: ReturnType<typeof client>, quantity = 1, except?: string) =>
  guestClaim(supabase as never, "room-a", quantity, "2027-01-12", "2027-01-14", except);

describe("guestClaim", () => {
  it("says nothing stands in the way when no guest is paying or asking", async () => {
    const supabase = client();
    await expect(claim(supabase)).resolves.toBeNull();
    expect(supabase.calls.some((c) => c.table === "bookings")).toBe(false);
  });

  it("tells a guest at checkout from a guest's waiting date change", async () => {
    await expect(claim(client({ booking_holds: { count: 1 } }))).resolves.toBe("hold");
    await expect(claim(client({ date_change_requests: { count: 1 } }))).resolves.toBe("request");
    // The one that is over in ten minutes is named first.
    await expect(claim(client({ booking_holds: { count: 1 }, date_change_requests: { count: 1 } }))).resolves.toBe("hold");
  });

  it("counts only waiting requests to move into this house on these nights", async () => {
    const supabase = client({ date_change_requests: { count: 1 } });
    await claim(supabase, 1, "bk-1");
    const requests = supabase.builderFor("date_change_requests");
    expect(requests.eq).toHaveBeenCalledWith("status", "pending");
    expect(requests.eq).toHaveBeenCalledWith("new_room_id", "room-a");
    expect(requests.lt).toHaveBeenCalledWith("new_check_in", "2027-01-14");
    expect(requests.gt).toHaveBeenCalledWith("new_check_out", "2027-01-12");
    // Checking a guest out leaves their request waiting: it must not hold nights for good.
    expect(requests.in).toHaveBeenCalledWith("bookings.status", ["pending", "confirmed", "verified"]);
    // A booking being moved counts neither its own request nor itself.
    expect(requests.neq).toHaveBeenCalledWith("booking_id", "bk-1");
    expect(supabase.builderFor("bookings").neq).toHaveBeenCalledWith("id", "bk-1");
  });

  it("lets the host book while a unit is left over", async () => {
    await expect(claim(client({ booking_holds: { count: 1 } }), 2)).resolves.toBeNull();
    await expect(claim(client({ date_change_requests: { count: 1 } }), 2)).resolves.toBeNull();
    await expect(claim(client({ booking_holds: { count: 1 }, date_change_requests: { count: 1 } }), 2)).resolves.toBe("request");
    await expect(claim(client({ date_change_requests: { count: 1 }, bookings: { count: 1 } }), 2)).resolves.toBe("request");
  });

  it("leaves a house already full of bookings to the database, which says so", async () => {
    await expect(claim(client({ date_change_requests: { count: 1 }, bookings: { count: 1 } }))).resolves.toBeNull();
  });

  // 2026-12-27: a failed read counted as "nobody is paying", so the nights could go from under a guest.
  it.each(["booking_holds", "date_change_requests"])("throws when %s cannot be read, instead of saying nobody is there", async (table) => {
    await expect(claim(client({ [table]: { error: { message: "timeout" } } }))).rejects.toMatchObject({ message: "timeout" });
  });

  it("throws when the bookings cannot be read", async () => {
    await expect(claim(client({ booking_holds: { count: 1 }, bookings: { error: { message: "timeout" } } }))).rejects.toMatchObject({ message: "timeout" });
  });
});
