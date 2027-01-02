import { describe, expect, it, vi } from "vitest";
import { guestClaim, holdsStays } from "./booking-holds";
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

// 2027-01-01: a guest already paying when the host's bookings stopped transferred, then was refused.
describe("holdsStays", () => {
  const stay = (room_id: string, over: object = {}) => ({ room_id, check_in: "2027-01-12", check_out: "2027-01-14", ...over });
  const holds = (data: object[], stays = [stay("room-a"), stay("room-b")], session: string | undefined = "session-abc") => {
    const supabase = createSupabaseMock({ tables: { booking_holds: { data } } });
    return { supabase, held: holdsStays(supabase as never, session, stays) };
  };

  it("is true when this session's live holds cover every house, and reads only those", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-02T17:05:00Z") });
    try {
      const { supabase, held } = holds([stay("room-b"), stay("room-a")]);
      await expect(held).resolves.toBe(true);
      const read = supabase.builderFor("booking_holds");
      expect(read.eq).toHaveBeenCalledWith("session_id", "session-abc");
      expect(read.gt).toHaveBeenCalledWith("expires_at", "2027-01-02T17:05:00.000Z");
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ["no hold is live", []],
    ["one house of the cart is not held", [stay("room-a")]],
    ["the hold is for other nights", [stay("room-a"), stay("room-b", { check_out: "2027-01-15" })]],
  ])("is false when %s", async (_label, data) => {
    await expect(holds(data).held).resolves.toBe(false);
  });

  it("is false without a session, and reads nothing", async () => {
    const supabase = createSupabaseMock();
    await expect(holdsStays(supabase as never, undefined, [stay("room-a")])).resolves.toBe(false);
    expect(supabase.calls).toEqual([]);
  });

  it("counts a failed read as held: the guest may have paid", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const supabase = createSupabaseMock({ tables: { booking_holds: { error: { message: "timeout" } } } });
    await expect(holdsStays(supabase as never, "session-abc", [stay("room-a")])).resolves.toBe(true);
  });
});
