import { describe, expect, it } from "vitest";
import { BLANK, arranged, clashingSeason, columnsOf, copiesFor, draftOf, nextOrder, pickDay, problems, whenText, type Draft, type House } from "./houses";

const audit = { created_at: "2026-01-01T00:00:00Z", created_by: "x", updated_at: "2026-01-01T00:00:00Z", updated_by: "x" };
const row = { ...audit, room_id: "r1" };
const season = (id: string, start_date: string, end_date: string) => ({ ...row, id, name: id, start_date, end_date, price_per_night: 1800 });
const HOUSE: House = {
  ...audit, id: "r1", homestay_id: "hs", name: "Baan", description: null, price_per_night: 1500, max_guests: 4, quantity: 1, images: ["a.jpg"], is_active: true,
  room_seasonal_prices: [season("high", "2026-11-01", "2027-02-28")],
  room_special_prices: [
    { ...row, id: "we", name: "Weekend", rule_type: "weekday", weekdays: [5, 6], dates: [], start_date: "2026-12-01", end_date: null, surcharge: 300, is_active: true, sort_order: 4 },
    { ...row, id: "ny", name: "New year", rule_type: "date", weekdays: [], dates: ["2026-12-31"], start_date: null, end_date: null, surcharge: 500, is_active: false, sort_order: 2 },
  ],
  room_guest_pricing: [{ ...row, id: "two", adults: 2, children: 0, detail: null, surcharge: 0, is_active: true, sort_order: 0 }],
  room_options: [{ ...row, id: "bbq", name: "BBQ", price: 450, pricing_type: "per_time", is_active: true, sort_order: 0 }],
};
const draft = (patch: Partial<Draft>): Draft => ({ ...BLANK, ...patch });
const list = (kind: "season" | "special" | "tier" | "option", id: string | null = null) => ({ kind, id });

describe("arranged", () => {
  it("puts finished seasons last and keeps the host's order elsewhere", () => {
    const house = arranged({ ...HOUSE, room_seasonal_prices: [season("past", "2026-06-01", "2026-09-30"), season("rain", "2027-06-01", "2027-09-30"), season("high", "2026-11-01", "2027-02-28")] }, "2026-12-26");
    expect(house.room_seasonal_prices.map((s) => s.id)).toEqual(["high", "rain", "past"]);
    expect(house.room_special_prices.map((s) => s.id)).toEqual(["ny", "we"]);
  });

  it("keeps a season on its last day among the running ones", () => {
    const house = arranged({ ...HOUSE, room_seasonal_prices: [season("next", "2027-01-01", "2027-01-31"), season("ends", "2026-12-01", "2026-12-26")] }, "2026-12-26");
    expect(house.room_seasonal_prices.map((s) => s.id)).toEqual(["ends", "next"]);
  });
});

describe("problems", () => {
  // An empty or zero price used to be saved as a free night.
  it.each(["", "0", "-100", "abc"])("refuses the nightly price %j", (price) => {
    expect(problems(draft({ price }), { kind: "base", id: null }, HOUSE)).toEqual({ price: "errorPrice" });
  });

  it("asks a new house for its name and price; the rest has a start value", () => {
    expect(problems(BLANK, null, null)).toEqual({ name: "errorName", price: "errorPrice" });
    expect(problems(draft({ name: "Baan", price: "1200" }), null, null)).toEqual({});
    expect(problems(draft({ name: "Baan", price: "1200", guests: "", quantity: "0" }), null, null)).toEqual({ guests: "errorGuests", quantity: "errorQuantity" });
  });

  it("refuses a season that shares a night with another, but not with itself", () => {
    const touching = draft({ name: "Songkran", start: "2027-02-28", end: "2027-04-16", price: "2000" });
    expect(problems(touching, list("season"), HOUSE)).toEqual({ start: "errorOverlap" });
    expect(clashingSeason(HOUSE, touching, null)?.name).toBe("high");
    expect(problems({ ...touching, start: "2027-03-01" }, list("season"), HOUSE)).toEqual({});
    expect(problems(touching, list("season", "high"), HOUSE)).toEqual({});
  });

  it("asks a season for both days", () => {
    expect(problems(draft({ name: "S", start: "2027-04-10", price: "1" }), list("season"), HOUSE)).toEqual({ start: "errorSeasonDates" });
  });

  it("asks a special day for the days its own rule uses", () => {
    const base = { name: "S", surcharge: "300" };
    expect(problems(draft({ ...base, dates: ["2026-12-31"] }), list("special"), HOUSE)).toEqual({ weekdays: "errorPickOneDay" });
    expect(problems(draft({ ...base, rule: "date", weekdays: [6] }), list("special"), HOUSE)).toEqual({ dates: "errorPickOneDay" });
    expect(problems(draft({ name: "S", surcharge: "0", weekdays: [6] }), list("special"), HOUSE)).toEqual({ surcharge: "errorSpecialPrice" });
  });

  it("wants an adult in every guest group, and an amount unless it pays the normal price", () => {
    expect(problems(draft({ adults: "0", children: "2", atBase: true }), list("tier"), HOUSE)).toEqual({ adults: "errorTierAdults" });
    expect(problems(draft({ surcharge: "" }), list("tier"), HOUSE)).toEqual({ surcharge: "errorTierSurcharge" });
    expect(problems(draft({ children: "" , atBase: true }), list("tier"), HOUSE)).toEqual({});
    expect(problems(draft({ children: "-1", atBase: true }), list("tier"), HOUSE)).toEqual({ children: "errorTierChildren" });
  });

  it("lets a service be free, but not unpriced", () => {
    expect(problems(draft({ name: "Tea", price: "0" }), list("option"), HOUSE)).toEqual({});
    expect(problems(draft({ name: "Tea" }), list("option"), HOUSE)).toEqual({ price: "errorOptionPrice" });
  });
});

describe("columnsOf", () => {
  it("creates a house closed, so guests cannot book one that is half set up", () => {
    expect(columnsOf(draft({ name: " Baan ", price: "1200" }), null)).toEqual({ name: "Baan", price_per_night: 1200, max_guests: 2, quantity: 1, images: [], is_active: false });
  });

  it("writes one form's columns only", () => {
    expect(columnsOf(draftOf(HOUSE, { kind: "basic", id: null }), "basic")).toEqual({ name: "Baan", description: null, max_guests: 4, quantity: 1 });
    expect(columnsOf(draftOf(HOUSE, { kind: "base", id: null }), "base")).toEqual({ price_per_night: 1500 });
    expect(columnsOf(draftOf(HOUSE, { kind: "photos", id: null }), "photos")).toEqual({ images: ["a.jpg"] });
  });

  it.each([
    ["season", "high", { name: "high", start_date: "2026-11-01", end_date: "2027-02-28", price_per_night: 1800 }],
    ["special", "we", { name: "Weekend", rule_type: "weekday", weekdays: [5, 6], dates: [], start_date: "2026-12-01", end_date: null, surcharge: 300 }],
    ["special", "ny", { name: "New year", rule_type: "date", weekdays: [], dates: ["2026-12-31"], start_date: null, end_date: null, surcharge: 500 }],
    ["tier", "two", { adults: 2, children: 0, detail: null, surcharge: 0 }],
    ["option", "bbq", { name: "BBQ", price: 450, pricing_type: "per_time" }],
  ] as const)("gives a %s back as it was read (%s)", (kind, id, columns) => {
    expect(columnsOf(draftOf(HOUSE, { kind, id }), kind)).toEqual(columns);
  });

  it("drops what the other rule left behind", () => {
    const both = draft({ name: "S", surcharge: "1", weekdays: [6], dates: ["2026-12-31"], windowed: true, start: "2026-12-01", end: "2026-12-31" });
    expect(columnsOf({ ...both, rule: "date" }, "special")).toMatchObject({ weekdays: [], dates: ["2026-12-31"], start_date: null, end_date: null });
    expect(columnsOf({ ...both, windowed: false }, "special")).toMatchObject({ weekdays: [6], dates: [], start_date: null, end_date: null });
  });

  it("ignores an amount typed before the group was set to the normal price", () => {
    expect(columnsOf(draft({ atBase: true, surcharge: "300" }), "tier")).toMatchObject({ surcharge: 0 });
  });
});

describe("nextOrder", () => {
  it("goes after the last item even when an earlier one was deleted", () => {
    expect(nextOrder(HOUSE, "special")).toEqual({ sort_order: 5 });
    expect(nextOrder({ ...HOUSE, room_options: [] }, "option")).toEqual({ sort_order: 0 });
    expect(nextOrder(HOUSE, "season")).toEqual({});
  });
});

describe("copiesFor", () => {
  it("leaves the source's id, house and audit columns behind, and keeps a switched-off rule off", () => {
    expect(copiesFor(HOUSE, "season", "r2")).toEqual([{ name: "high", start_date: "2026-11-01", end_date: "2027-02-28", price_per_night: 1800, room_id: "r2" }]);
    expect(copiesFor(HOUSE, "special", "r2")[1]).toEqual({
      name: "New year", rule_type: "date", weekdays: [], dates: ["2026-12-31"], start_date: null, end_date: null, surcharge: 500, is_active: false, sort_order: 1, room_id: "r2",
    });
  });
});

describe("pickDay", () => {
  it("takes the first day, then the last", () => {
    expect(pickDay({ start: "", end: "" }, "2027-04-10", "start")).toEqual({ start: "2027-04-10", end: "", next: "end" });
    expect(pickDay({ start: "2027-04-10", end: "" }, "2027-04-16", "end")).toEqual({ start: "2027-04-10", end: "2027-04-16", next: null });
  });

  it("never leaves the last day before the first", () => {
    expect(pickDay({ start: "2027-04-10", end: "2027-04-16" }, "2027-05-01", "start")).toEqual({ start: "2027-05-01", end: "", next: "end" });
    expect(pickDay({ start: "2027-04-10", end: "2027-04-16" }, "2027-04-01", "end")).toEqual({ start: "2027-04-01", end: "2027-04-16", next: "end" });
  });

  it("lets a weekly rule have a last day only", () => {
    expect(pickDay({ start: "", end: "" }, "2027-04-16", "end")).toEqual({ start: "", end: "2027-04-16", next: null });
  });
});

describe("whenText", () => {
  it("names each year once in a list of dates", () => {
    const rule = { rule_type: "date" as const, weekdays: [], dates: ["2027-01-01", "2026-12-30", "2026-12-31"], start_date: null, end_date: null };
    expect(whenText(rule, "th")).toBe("30 ธ.ค., 31 ธ.ค. 2569, 1 ม.ค. 2570");
    expect(whenText(rule, "en")).toBe("30 Dec, 31 Dec 2026, 1 Jan 2027");
  });

  it("says a weekly rule the way guests read it", () => {
    expect(whenText(HOUSE.room_special_prices[0], "th")).toBe("ทุกวันศุกร์, เสาร์ · ตั้งแต่ 1 ธ.ค. 2569");
  });
});
