import { describe, expect, it } from "vitest";
import { guestTypesOf } from "@/lib/guest-pricing";
import { GUEST_TYPES } from "../../../../test/fixtures/db";
import { BLANK, arranged, clashingSeason, columnsOf, copiesFor, copyKinds, countersFor, draftOf, exampleParties, moved, nextOrder, pickDay, problems, whenText, type Draft, type House } from "./houses";

const audit = { created_at: "2026-01-01T00:00:00Z", created_by: "x", updated_at: "2026-01-01T00:00:00Z", updated_by: "x" };
const row = { ...audit, room_id: "r1" };
const season = (id: string, start_date: string, end_date: string) => ({ ...row, id, name: id, start_date, end_date, price_per_night: 1800 });
const HOUSE: House = {
  ...audit, id: "r1", homestay_id: "hs", name: "Baan", description: null, price_per_night: 1500, max_guests: 4, quantity: 1, images: ["a.jpg"], is_active: true,
  guest_types_enabled: false, included_guests: null, adult_max: null, adult_extra_price: null, child_max: null, child_max_age: null, child_extra_price: null,
  infant_max: null, infant_max_age: null, infant_extra_price: null,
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

describe("adults and children apart", () => {
  const counters = { kind: "counters", id: null } as const;
  const HOLDS = { ...HOUSE, ...GUEST_TYPES };
  const typed = (patch: Partial<Draft> = {}, house: House = HOLDS): Draft => ({ ...draftOf(house, counters), counted: true, ...patch });

  it("starts from the house: its price covers two when it has groups, everyone when it has none", () => {
    expect(draftOf(HOUSE, counters)).toMatchObject({
      counted: false, kids: "one", guests: "4", included: "2", adultMax: "4", adultPrice: "", childMax: "3", childPrice: "", childAge: "12", infantMax: "2", infantAge: "3",
    });
    expect(draftOf({ ...HOUSE, room_guest_pricing: [] }, counters)).toMatchObject({ included: "4" });
    expect(draftOf({ ...HOUSE, max_guests: 1 }, counters)).toMatchObject({ included: "1", adultMax: "1", childMax: "1" });
  });

  it("asks a house with groups for its extra prices before the first save; 0 will do", () => {
    expect(problems(typed({}, HOUSE), counters, HOUSE)).toEqual({ adultPrice: "errorExtraPrice", childPrice: "errorExtraPrice" });
    expect(problems(typed({ adultPrice: "0", childPrice: "0" }, HOUSE), counters, HOUSE)).toEqual({});
    // Nobody pays extra when the price covers everyone, so nothing is asked and nothing is charged.
    const all = typed({ included: "4" }, HOUSE);
    expect(problems(all, counters, HOUSE)).toEqual({});
    expect(columnsOf(all, "counters")).toMatchObject({ included_guests: 4, adult_extra_price: 0, child_extra_price: 0 });
  });

  it("opens and saves a house's own numbers unchanged", () => {
    expect(problems(typed(), counters, HOLDS)).toEqual({});
    expect(columnsOf(typed(), "counters")).toEqual(GUEST_TYPES);
  });

  it("drops the types the host does not take", () => {
    expect(columnsOf(typed({ kids: "one" }), "counters")).toMatchObject({ child_max: 3, infant_max: null, infant_max_age: null, infant_extra_price: null });
    expect(columnsOf(typed({ kids: "none", adultMax: "6" }), "counters")).toMatchObject({ child_max: null, child_max_age: null, child_extra_price: null, infant_max: null });
    expect(draftOf({ ...HOLDS, child_max: null, infant_max: null }, counters).kids).toBe("none");
  });

  it("switched off, writes the switch only, whatever else was typed", () => {
    const off = typed({ counted: false, guests: "", adultPrice: "" });
    expect(problems(off, counters, HOLDS)).toEqual({});
    expect(columnsOf(off, "counters")).toEqual({ guest_types_enabled: false });
  });

  it.each<[string, Partial<Draft>, object]>([
    ["a house limit the types cannot reach", { guests: "12" }, { guests: "errorTypesHold" }],
    ["a type over the house's limit", { guests: "3", adultMax: "4" }, { adultMax: "errorTypeMax" }],
    ["a price covering more than the house holds", { included: "7" }, { included: "errorIncluded" }],
    ["empty numbers", { guests: "", included: "0", adultMax: "" }, { guests: "errorGuests", included: "errorGuests", adultMax: "errorGuests" }],
    ["a negative price", { adultPrice: "-1" }, { adultPrice: "errorExtraPrice" }],
    ["young children as old as the older ones", { infantAge: "12" }, { infantAge: "errorInfantOlder" }],
    ["no ages", { childAge: "", infantAge: "" }, { childAge: "errorChildAge", infantAge: "errorInfantAge" }],
    ["an age the database refuses", { childAge: "18" }, { childAge: "errorAgeMax" }],
  ])("refuses %s", (_, patch, found) => {
    expect(problems(typed(patch), counters, HOLDS)).toEqual(found);
  });

  it("ignores a type that is not on screen", () => {
    expect(problems(typed({ kids: "one", infantMax: "", infantAge: "99" }), counters, HOLDS)).toEqual({});
  });

  it("shows the parties worth checking, each once", () => {
    const shown = (over = {}) => exampleParties(guestTypesOf({ ...GUEST_TYPES, ...over })!, "th").map((p) => [p.label, p.surchargePerNight]);
    expect(shown()).toEqual([
      ["ผู้ใหญ่ 2", 0], ["ผู้ใหญ่ 3", 300], ["ผู้ใหญ่ 2 เด็กโต 1", 150], ["ผู้ใหญ่ 2 เด็กเล็ก 1", 0], ["ผู้ใหญ่ 4 เด็กโต 2", 900],
    ]);
    expect(shown({ max_guests: 2, child_max: null, infant_max: null })).toEqual([["ผู้ใหญ่ 2", 0]]);
  });

  it("offers the counters for copying in place of the hidden groups", () => {
    expect(copyKinds(HOUSE)).toEqual(["season", "special", "tier", "option"]);
    expect(copyKinds(HOLDS)).toEqual(["season", "special", "counters", "option"]);
    expect(copyKinds({ ...HOLDS, room_guest_pricing: [] })).toContain("counters");
  });

  it("copies the counters without the house's own maximum", () => {
    const { max_guests, ...counted } = GUEST_TYPES;
    expect(countersFor(HOLDS, { max_guests })).toEqual(counted);
    // A smaller house cuts the limits to fit; its price still covers two.
    expect(countersFor(HOLDS, { max_guests: 3 })).toEqual({ ...counted, adult_max: 3, child_max: 3, infant_max: 2 });
    expect(countersFor(HOLDS, { max_guests: 1 })).toMatchObject({ included_guests: 1, adult_max: 1, child_max: 1, infant_max: 1 });
    // A bigger one keeps a type's own limit, but a limit as high as the whole house stays as high as the whole house.
    expect(countersFor(HOLDS, { max_guests: 10 })).toEqual(counted);
    expect(countersFor({ ...HOLDS, included_guests: 6, adult_max: 6 }, { max_guests: 10 })).toMatchObject({ included_guests: 10, adult_max: 10, child_max: 3 });
  });

  it("copies the types the host does not take as not taken", () => {
    expect(countersFor({ ...HOLDS, infant_max: null, infant_max_age: null, infant_extra_price: null }, { max_guests: 4 })).toMatchObject({ child_max: 3, infant_max: null, infant_max_age: null });
  });
});

describe("nextOrder", () => {
  it("goes after the last item even when an earlier one was deleted", () => {
    expect(nextOrder(HOUSE, "special")).toEqual({ sort_order: 5 });
    expect(nextOrder({ ...HOUSE, room_options: [] }, "option")).toEqual({ sort_order: 0 });
    expect(nextOrder(HOUSE, "season")).toEqual({});
  });
});

describe("moved", () => {
  const group = (id: string, sort_order: number) => ({ ...HOUSE.room_guest_pricing[0], id, sort_order });
  const places = (rows: { id: string; sort_order: number }[]) => rows.map((r) => [r.id, r.sort_order]);

  it("moves one group a place up or down", () => {
    const groups = [group("two", 0), group("three", 1), group("four", 2)];
    expect(places(moved(groups, "four", -1))).toEqual([["two", 0], ["four", 1], ["three", 2]]);
    expect(places(moved(groups, "two", 1))).toEqual([["three", 0], ["two", 1], ["four", 2]]);
    expect(places(groups)).toEqual([["two", 0], ["three", 1], ["four", 2]]);
  });

  it("gives every group its own number, also when older ones share one", () => {
    expect(places(moved([group("two", 0), group("three", 0), group("four", 7)], "three", -1))).toEqual([["three", 0], ["two", 1], ["four", 2]]);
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
