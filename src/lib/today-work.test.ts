import { describe, expect, it } from "vitest";
import { todayWork } from "./today-work";

const b = (id: string, status: string, check_in: string, check_out: string) => ({ id, status, check_in, check_out });

describe("todayWork", () => {
  it("lists who arrives and who leaves today", () => {
    const { checkins, checkouts } = todayWork(
      [
        b("future", "pending", "2026-12-01", "2026-12-02"),
        b("arrives", "confirmed", "2026-11-17", "2026-11-18"),
        b("arrived, left early", "completed", "2026-11-17", "2026-11-18"),
        b("leaves", "confirmed", "2026-11-15", "2026-11-17"),
        b("already checked out", "completed", "2026-11-15", "2026-11-17"),
        b("cancelled", "cancelled", "2026-11-17", "2026-11-18"),
        b("not confirmed yet", "pending", "2026-11-17", "2026-11-17"),
      ],
      "2026-11-17",
    );
    expect(checkins.map((x) => x.id)).toEqual(["arrives", "arrived, left early"]);
    expect(checkouts.map((x) => x.id)).toEqual(["leaves"]);
  });

  it("is empty with no bookings", () => {
    expect(todayWork([], "2026-11-17")).toEqual({ checkins: [], checkouts: [] });
  });
});
