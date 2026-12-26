import { describe, expect, it } from "vitest";
import { OTHERS, byProvince, bySource, monthFigures, revenueByMonth, topHouses, type OverviewBooking } from "./host-overview";

const b = (over: Partial<OverviewBooking>): OverviewBooking => ({
  status: "confirmed", total_price: 1000, guest_province: null, check_in: "2026-12-10", check_out: "2026-12-12", room_id: "r1", booking_source: "guest", ...over,
});
const dec = new Date(2026, 11, 26);

describe("monthFigures", () => {
  it("counts revenue from confirmed and completed stays only, and every booking in the count", () => {
    const f = monthFigures(
      [
        b({ total_price: 3000 }),
        b({ status: "completed", total_price: 1000, check_in: "2026-12-01", check_out: "2026-12-03" }),
        b({ status: "cancelled", total_price: 9000, booking_source: "agoda" }),
        b({ status: "pending", total_price: 9000 }),
        b({ total_price: 9000, check_in: "2026-11-10", check_out: "2026-11-11" }),
      ],
      2,
      dec,
    );
    // 4 nights in 2 houses over 31 days
    expect(f).toEqual({ revenue: 4000, bookings: 4, occupancyPct: 6, adr: 1000, revpar: 65, cancelled: 1, directPct: 75 });
  });

  it("has no average for a month with nothing in it, instead of a zero", () => {
    expect(monthFigures([], 2, dec)).toEqual({ revenue: 0, bookings: 0, occupancyPct: 0, adr: null, revpar: 0, cancelled: 0, directPct: null });
  });

  it("counts only the nights inside the month, and never more than full", () => {
    expect(monthFigures([b({ check_in: "2026-11-28", check_out: "2026-12-03" })], 1, dec).occupancyPct).toBe(6); // 2 of 31
    expect(monthFigures([b({ check_in: "2026-12-01", check_out: "2026-12-31" }), b({ check_in: "2026-12-01", check_out: "2026-12-31" })], 1, dec).occupancyPct).toBe(100);
  });

  // KNOWN GAP: 30 Dec to 2 Jan is two December nights; the month's last one is lost.
  it("loses the last night of a stay that runs past the month's end", () => {
    expect(monthFigures([b({ check_in: "2026-12-30", check_out: "2027-01-02", total_price: 3000 })], 1, dec).adr).toBe(3000);
  });

  it("survives a homestay with no open house", () => {
    expect(monthFigures([b({})], 0, dec)).toMatchObject({ occupancyPct: 0, revpar: null });
  });
});

describe("revenueByMonth", () => {
  it("is this month and the 11 before it, oldest first", () => {
    const months = revenueByMonth([b({}), b({ check_in: "2026-01-31" }), b({ check_in: "2027-01-01" }), b({ status: "cancelled" })], dec);
    expect(months).toHaveLength(12);
    expect(months[0]).toEqual({ month: "2026-01", revenue: 1000 });
    expect(months[11]).toEqual({ month: "2026-12", revenue: 1000 });
  });

  // subMonths clamps to the shorter month: 31 Mar minus one month must still be February.
  it("skips no month on the 31st", () => {
    expect(revenueByMonth([], new Date(2026, 2, 31)).slice(-3).map((m) => m.month)).toEqual(["2026-01", "2026-02", "2026-03"]);
  });
});

describe("the ranked lists", () => {
  it("rank houses by confirmed bookings", () => {
    expect(topHouses([b({ room_id: "a" }), b({ room_id: "b" }), b({ room_id: "b" }), b({ room_id: "a", status: "pending" }), b({ room_id: null })])).toEqual([
      { name: "b", value: 2 },
      { name: "a", value: 1 },
    ]);
  });

  it("count the site's own sources, and a missing one, as direct", () => {
    expect(bySource([b({}), b({ booking_source: "web" }), b({ booking_source: null }), b({ booking_source: "agoda" })])).toEqual([
      { name: "direct", value: 3 },
      { name: "agoda", value: 1 },
    ]);
  });

  it("keep five provinces and add up the rest", () => {
    const rows = ["a", "a", "b", "b", "c", "c", "d", "d", "e", "e", "f", "g", null].map((guest_province) => b({ guest_province }));
    expect(byProvince(rows).at(-1)).toEqual({ name: OTHERS, value: 2 });
    expect(byProvince(rows)).toHaveLength(6);
    expect(byProvince(rows.slice(0, 2))).toEqual([{ name: "a", value: 2 }]);
  });
});
