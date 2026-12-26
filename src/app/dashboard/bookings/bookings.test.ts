import { describe, expect, it } from "vitest";
import { bookingType, countShift, housePrice, isHostEntered, rowBadge, stayText, type DisplayBooking } from "./bookings";

const NOW = new Date("2026-12-26T03:00:00Z"); // 10:00 in Bangkok

const booking = (over: Partial<DisplayBooking> = {}): DisplayBooking => ({
  id: "b-1", homestay_id: "hs-1", room_id: "r-1", group_id: null,
  guest_name: "Kitti", guest_email: "", guest_phone: "0812345678", notes: null,
  check_in: "2026-12-28", check_out: "2026-12-30", num_guests: 2,
  total_price: 3600, discount_amount: null, amount_paid: 3600, payment_type: "full",
  status: "confirmed", easyslip_verified: true, payment_slip_url: null, payment_slip_hash: "hash",
  guest_province: null, checked_in_at: null, checked_out_at: null, cancelled_by: null, cancel_reason: null,
  created_at: "2026-12-20T00:00:00Z", selected_options: null, booking_source: "guest", guest_pricing_label: null,
  homestay_name: "Doi", room_name: "บ้านริมธาร", ...over,
});
const pending = { status: "pending", easyslip_verified: false } as const;

describe("stayText", () => {
  it("leaves this year out and names any other", () => {
    expect(stayText("2026-12-28", "2026-12-30", "2026-12-26", "en")).toBe("28–30 Dec");
    expect(stayText("2026-12-31", "2027-01-02", "2026-12-26", "en")).toBe("31 Dec–2 Jan 2027");
    expect(stayText("2027-01-09", "2027-01-10", "2026-12-26", "th")).toBe("9–10 ม.ค. 2570");
  });
});

describe("housePrice", () => {
  it("takes the options out and puts the promo share back, so the lines add up to the total", () => {
    const b = booking({ total_price: 5800, discount_amount: 250, selected_options: [{ name: "BBQ", price: 450 }] });
    expect(housePrice(b)).toBe(5600);
    expect(housePrice(b) + 450 - 250).toBe(b.total_price);
  });
});

describe("isHostEntered", () => {
  it.each([["agoda", true], ["guest", false], [null, false]])("%s is %s", (booking_source, expected) => {
    expect(isHostEntered({ booking_source })).toBe(expected);
  });
});

describe("bookingType", () => {
  const quick = { easyslip_verified: false, payment_slip_hash: null, payment_slip_url: null };

  it("tells a booking on the site from a quick one and one the host recorded", () => {
    expect(bookingType(booking())).toBe("web");
    expect(bookingType(booking({ ...quick, status: "pending" }))).toBe("quick");
    expect(bookingType(booking({ booking_source: "agoda", payment_slip_hash: "quick_1767225600000" }))).toBe("recorded");
  });

  it.each(["confirmed", "completed", "cancelled"] as const)("still says quick once the booking is %s", (status) => {
    expect(bookingType(booking({ ...quick, status }))).toBe("quick");
  });

  it("does not take a guest's booking with a slip for a quick one", () => {
    expect(bookingType(booking({ ...pending, payment_slip_hash: "hash" }))).toBe("web");
    // Rows older than the slip hash have the slip's address alone.
    expect(bookingType(booking({ ...quick, payment_slip_url: "bookings/hs-1/slip.jpg" }))).toBe("web");
    expect(bookingType(booking({ ...quick, booking_source: null }))).toBe("web");
  });
});

describe("rowBadge", () => {
  const label = (cart: DisplayBooking[], tab: "all" | "pending" | "confirmed" = "all", asks = false) => rowBadge(cart, tab, asks, NOW)?.label ?? null;

  it("puts a date-change request before everything else", () => {
    expect(label([booking()], "confirmed", true)).toBe("askedDateChange");
  });

  it("tells a slip to check from one the guest sent in chat", () => {
    expect(label([booking(pending)], "pending")).toBe("statusPending");
    expect(label([booking({ ...pending, payment_slip_hash: null })], "pending")).toBe("badgeSlipInChat");
  });

  it("says a stay is over once every house still confirmed is past its check-out", () => {
    const over = { check_in: "2026-12-22", check_out: "2026-12-24" };
    expect(label([booking(over)], "confirmed")).toBe("stayOver");
    // Checked in but never completed: the host still has something to do.
    expect(label([booking({ ...over, checked_in_at: "2026-12-22T08:00:00Z" })], "confirmed")).toBe("stayOver");
    expect(label([booking(over), booking({ id: "b-2" })], "confirmed")).toBeNull();
    expect(label([booking(over), booking({ id: "b-2", status: "cancelled" })], "confirmed")).toBe("stayOver");
  });

  it("does not repeat the confirmed tab's own name", () => {
    expect(label([booking()], "confirmed")).toBeNull();
    expect(label([booking()], "all")).toBe("statusConfirmed");
    expect(label([booking({ checked_in_at: "2026-12-26T08:00:00Z" })], "confirmed")).toBe("guestCheckedIn");
  });

  it("speaks for the house still going when another was cancelled", () => {
    expect(label([booking({ status: "cancelled" }), booking({ id: "b-2" })])).toBe("statusConfirmed");
    expect(label([booking({ status: "cancelled" })])).toBe("statusCancelled");
  });
});

describe("countShift", () => {
  it("moves a confirmed cart from Pending to Confirmed, house by house", () => {
    expect(countShift(["pending", "verified"], "confirmed")).toEqual({ pending: -2, confirmed: 2 });
  });
  it("takes a cancelled or completed booking out of the tab it was in", () => {
    expect(countShift(["pending"], "cancelled")).toEqual({ pending: -1, confirmed: 0 });
    expect(countShift(["confirmed", "cancelled"], "cancelled")).toEqual({ pending: 0, confirmed: -1 });
    expect(countShift(["confirmed"], "completed")).toEqual({ pending: 0, confirmed: -1 });
  });
});
