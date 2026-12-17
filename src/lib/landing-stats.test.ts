import { describe, it, expect } from "vitest";
import { landingStats } from "./landing-stats";

let n = 0;
// Alternates two homestays unless told otherwise, so the rating clears its "from 2 homestays" rule.
const review = (rating: number, would_return: string | null, homestay_id = n++ % 2 ? "a" : "b") => ({ homestay_id, rating, would_return });

describe("landingStats", () => {
  it("shows every stat that clears its minimum", () => {
    // 11 reviews average 53/11 = 4.82; 10 answered would_return and 9 said yes → 90%,
    // the unanswered one is left out of the share.
    const reviews = [
      ...Array.from({ length: 9 }, () => review(5, "yes")),
      review(4, "maybe"),
      review(4, null),
    ];

    expect(landingStats({ homestays: 36, confirmedBookings: 1240, reviews })).toEqual([
      { value: "36", label: "homestays" },
      { value: "1,240", label: "bookings" },
      { value: "4.8", label: "rating", count: "11", star: true },
      { value: "90%", label: "returnRate" },
    ]);
  });

  it("shows a stat at its minimum and hides the band when only one stat would remain", () => {
    expect(landingStats({ homestays: 5, confirmedBookings: 50, reviews: [] })).toHaveLength(2);
    expect(landingStats({ homestays: 4, confirmedBookings: 50, reviews: [] })).toEqual([]);
  });

  // Critique 2026-12-17 F17: with every review on one homestay the platform rating is that card's rating again.
  it("hides the rating while one homestay holds all the reviews, and keeps the other stats", () => {
    const reviews = Array.from({ length: 11 }, () => review(5, "yes", "only"));
    expect(landingStats({ homestays: 36, confirmedBookings: 1240, reviews }).map((s) => s.label)).toEqual([
      "homestays",
      "bookings",
      "returnRate",
    ]);
    const two = [...reviews.slice(1), review(5, "yes", "other")];
    expect(landingStats({ homestays: 36, confirmedBookings: 1240, reviews: two }).map((s) => s.label)).toContain("rating");
  });
});
