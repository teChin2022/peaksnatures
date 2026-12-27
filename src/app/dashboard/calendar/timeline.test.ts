import { describe, expect, it } from "vitest";
import { buildAvailabilityLookup } from "@/lib/booking-dates";
import { blockRuns, covers, dayAfter, endWhenLeft, freeLine, monthSpan, nightState, nightsOf, overlaps, pickNight, shortName, stayLines, type BlockedDate } from "./timeline";

const span = (from: string, to: string) => ({ from, to });
const stay = (id: string, check_in: string, check_out: string) => ({ id, check_in, check_out });
const block = (date: string, room_id: string | null = null, reason: string | null = null): BlockedDate => ({ id: `${room_id}-${date}`, date, room_id, reason });

describe("days and spans", () => {
  it("counts the nights slept, across a month and a year", () => {
    expect(dayAfter("2026-12-31")).toBe("2027-01-01");
    expect(dayAfter("2026-03-01", -1)).toBe("2026-02-28");
    expect(nightsOf(span("2026-12-30", "2027-01-02"))).toEqual(["2026-12-30", "2026-12-31", "2027-01-01"]);
  });

  it("lets one stay start the day another leaves", () => {
    expect(overlaps(span("2026-12-26", "2026-12-28"), span("2026-12-28", "2026-12-30"))).toBe(false);
    expect(overlaps(span("2026-12-26", "2026-12-28"), span("2026-12-27", "2026-12-30"))).toBe(true);
    expect(covers(span("2026-12-01", "2027-01-01"), span("2026-12-01", "2027-01-01"))).toBe(true);
    expect(covers(span("2026-12-01", "2027-01-01"), span("2026-12-31", "2027-01-02"))).toBe(false);
  });

  it("spans a whole month, whatever its length", () => {
    expect(monthSpan("2026-02")).toEqual(span("2026-02-01", "2026-03-01"));
    expect(monthSpan("2026-12")).toEqual(span("2026-12-01", "2027-01-01"));
    expect(monthSpan("2026-04")).toEqual(span("2026-04-01", "2026-05-01"));
  });
});

describe("stayLines", () => {
  it("keeps stays that follow each other on one line, and puts overlapping ones on their own", () => {
    const lines = stayLines([stay("c", "2026-12-28", "2026-12-30"), stay("a", "2026-12-26", "2026-12-28"), stay("b", "2026-12-27", "2026-12-29")]);
    expect(lines.map((s) => [s.id, s.line])).toEqual([["a", 0], ["b", 1], ["c", 0]]);
  });

  it("never drops a stay, even past the house's units", () => {
    expect(stayLines(["a", "b", "c"].map((id) => stay(id, "2026-12-26", "2026-12-27"))).map((s) => s.line)).toEqual([0, 1, 2]);
  });
});

// 2026-12-27: a guest who left early kept every booked night on the calendar, so the next booking looked like a double one.
describe("endWhenLeft", () => {
  const left = (checked_out_at: string | null, status = "completed") => endWhenLeft({ ...stay("a", "2027-01-10", "2027-01-15"), status, checked_out_at }).check_out;

  it("ends a stay on the day the guest checked out, by Bangkok's calendar", () => {
    expect(left("2027-01-12T03:00:00Z")).toBe("2027-01-12");
    expect(left("2027-01-11T17:30:00Z")).toBe("2027-01-12"); // 00:30 on the 12th in Bangkok
  });

  it("keeps one night for a guest who left on the day they came, so the booking stays on the calendar", () => {
    expect(left("2027-01-10T09:00:00Z")).toBe("2027-01-11");
    expect(left("2027-01-02T09:00:00Z")).toBe("2027-01-11");
  });

  it("never makes a stay longer, and leaves one still going, or ended by the host, as booked", () => {
    expect(left("2027-01-16T03:00:00Z")).toBe("2027-01-15");
    expect(left(null)).toBe("2027-01-15");
    expect(left("2027-01-12T03:00:00Z", "confirmed")).toBe("2027-01-15");
  });
});

describe("freeLine", () => {
  const taken = stayLines([stay("a", "2026-12-26", "2026-12-27"), stay("b", "2026-12-26", "2026-12-29")]); // lines 0 and 1

  it("stays on the tapped line while it is free there, then moves to one that is", () => {
    expect(freeLine(taken, span("2026-12-30", "2026-12-31"), 1)).toBe(1);
    expect(freeLine(taken, span("2026-12-28", "2026-12-30"), 1)).toBe(0);
  });

  it("opens a line below when each night is free but on different lines", () => {
    expect(freeLine(taken, span("2026-12-26", "2026-12-30"), 0)).toBe(2);
  });
});

describe("blockRuns", () => {
  it("joins nights in a row with one reason, and splits on a gap, another reason or another reach", () => {
    const runs = blockRuns(
      [block("2027-01-06", "r1", "ซ่อม"), block("2027-01-05", "r1", "ซ่อม"), block("2027-01-07", "r1", "ทาสี"), block("2027-01-08"), block("2027-01-10", "r1"), block("2027-01-05", "r2")],
      "r1",
    );
    expect(runs).toEqual([
      { roomId: "r1", reason: "ซ่อม", from: "2027-01-05", to: "2027-01-07" },
      { roomId: "r1", reason: "ทาสี", from: "2027-01-07", to: "2027-01-08" },
      { roomId: null, reason: null, from: "2027-01-08", to: "2027-01-09" },
      { roomId: "r1", reason: null, from: "2027-01-10", to: "2027-01-11" },
    ]);
  });

  it("reads a night closed both ways as closed for the whole homestay, in either order", () => {
    const both = [block("2027-01-05"), block("2027-01-05", "r1", "ซ่อม")];
    for (const blocks of [both, [...both].reverse()]) expect(blockRuns(blocks, "r1")).toEqual([{ roomId: null, reason: null, from: "2027-01-05", to: "2027-01-06" }]);
  });
});

describe("nightState", () => {
  const rooms = [{ id: "r1", quantity: 1, is_active: true }, { id: "r2", quantity: 2, is_active: true }, { id: "r3", quantity: 5, is_active: false }];
  const booked = (room_id: string, check_in = "2026-12-26") => ({ room_id, check_in, check_out: "2026-12-27" });
  const on = (stays: ReturnType<typeof booked>[], blocks: BlockedDate[] = [], houses = rooms) => nightState(buildAvailabilityLookup(houses, stays, blocks), houses, "2026-12-26");

  it("counts free units, leaving out a house that is closed for booking", () => {
    expect(on([])).toBe(3);
    expect(on([booked("r1"), booked("r2")])).toBe(1);
  });

  it("tells a full night from one the host closed", () => {
    expect(on([booked("r1"), booked("r2"), booked("r2")])).toBe("full");
    expect(on([], [block("2026-12-26")])).toBe("blocked");
    expect(on([], [block("2026-12-26", "r1"), block("2026-12-26", "r2")])).toBe("blocked");
    expect(on([booked("r2"), booked("r2")], [block("2026-12-26", "r1")])).toBe("full");
  });

  it("says nothing when no house takes bookings", () => {
    expect(on([], [], [rooms[2]])).toBeNull();
  });
});

describe("pickNight", () => {
  const free = () => true;

  it("picks a night, then stretches to another one before or after it", () => {
    const one = pickNight(null, "2026-12-27", free);
    expect(one).toEqual(span("2026-12-27", "2026-12-28"));
    expect(pickNight(one, "2026-12-29", free)).toEqual(span("2026-12-27", "2026-12-30"));
    expect(pickNight(one, "2026-12-26", free)).toEqual(span("2026-12-26", "2026-12-28"));
  });

  it("lets a lone night go, and starts again from a night inside a longer stay", () => {
    expect(pickNight(span("2026-12-27", "2026-12-28"), "2026-12-27", free)).toBeNull();
    expect(pickNight(span("2026-12-27", "2026-12-30"), "2026-12-28", free)).toEqual(span("2026-12-28", "2026-12-29"));
  });

  it("never runs across a night that is taken", () => {
    expect(pickNight(span("2026-12-27", "2026-12-28"), "2026-12-30", (n) => n !== "2026-12-29")).toEqual(span("2026-12-30", "2026-12-31"));
  });
});

describe("shortName", () => {
  it("keeps the first name, past a title that stands alone", () => {
    expect(shortName("ธนกร ศรีสุข")).toBe("ธนกร");
    expect(shortName(" คุณ สมชาย ใจดี ")).toBe("สมชาย");
    expect(shortName("Mr. John Smith")).toBe("John");
    expect(shortName("นาย")).toBe("นาย");
  });
});
