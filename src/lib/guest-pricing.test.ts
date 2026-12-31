import { describe, expect, it } from "vitest";
import {
  composeLineGuestLabel,
  composeTierLabel,
  computeCompositionSurcharge,
  hasDefaultPriceTier,
  fitGuestCounts,
  GUEST_TYPE_COLUMNS,
  guestAges,
  guestTypeName,
  guestTypesOf,
  priceGuestCounts,
  resolveGuestPricing,
  stepperGuests,
  type GuestCounts,
  type GuestTypeColumns,
  type TierPricingInput,
} from "@/lib/guest-pricing";
import { GUEST_TYPES } from "../../test/fixtures/db";

const tier = (over: Partial<TierPricingInput> = {}): TierPricingInput => ({
  id: "tier-1",
  adults: 2,
  children: 0,
  detail: null,
  surcharge: 0,
  sort_order: 0,
  ...over,
});

describe("composeTierLabel", () => {
  it("defaults to Thai and puts the word before the count", () => {
    expect(composeTierLabel({ adults: 2, children: 1, detail: null })).toBe("ผู้ใหญ่ 2 เด็ก 1");
  });

  it("puts the count before the word in English and joins with a comma", () => {
    expect(composeTierLabel({ adults: 2, children: 1, detail: null }, "en")).toBe("2 Adults, 1 Children");
  });

  it("treats any en-* locale as English", () => {
    expect(composeTierLabel({ adults: 2, children: 0, detail: null }, "en-GB")).toBe("2 Adults");
  });

  it("drops a zero adults count when there are children", () => {
    expect(composeTierLabel({ adults: 0, children: 1, detail: null })).toBe("เด็ก 1");
    expect(composeTierLabel({ adults: 0, children: 1, detail: null }, "en")).toBe("1 Children");
  });

  it("keeps the adults segment when both counts are zero, so the label is never empty", () => {
    expect(composeTierLabel({ adults: 0, children: 0, detail: null })).toBe("ผู้ใหญ่ 0");
  });

  it("omits the children segment when there are none", () => {
    expect(composeTierLabel({ adults: 2, children: 0, detail: null })).toBe("ผู้ใหญ่ 2");
  });

  it("appends trimmed host detail, with a separator only in English", () => {
    expect(composeTierLabel({ adults: 2, children: 1, detail: "  อายุ 0-5 ปี  " })).toBe(
      "ผู้ใหญ่ 2 เด็ก 1 อายุ 0-5 ปี",
    );
    expect(composeTierLabel({ adults: 2, children: 1, detail: "อายุ 0-5 ปี" }, "en")).toBe(
      "2 Adults, 1 Children · อายุ 0-5 ปี",
    );
  });

  it("ignores null, empty and whitespace-only detail", () => {
    for (const detail of [null, "", "   "]) {
      expect(composeTierLabel({ adults: 2, children: 0, detail })).toBe("ผู้ใหญ่ 2");
    }
  });
});

describe("computeCompositionSurcharge", () => {
  it("charges the surcharge once per night", () => {
    expect(computeCompositionSurcharge(500, 3)).toBe(1500);
  });

  it("returns 0 when there is no surcharge", () => {
    expect(computeCompositionSurcharge(0, 3)).toBe(0);
  });

  it("returns 0 for a zero or negative night count", () => {
    expect(computeCompositionSurcharge(500, 0)).toBe(0);
    expect(computeCompositionSurcharge(500, -2)).toBe(0);
  });
});

describe("hasDefaultPriceTier", () => {
  it("is true when some tier charges the room's normal rate", () => {
    expect(hasDefaultPriceTier([{ surcharge: 0 }, { surcharge: 500 }])).toBe(true);
  });

  it("is false when every tier costs extra, or there are no tiers", () => {
    expect(hasDefaultPriceTier([{ surcharge: 300 }, { surcharge: 500 }])).toBe(false);
    expect(hasDefaultPriceTier([])).toBe(false);
  });
});

describe("resolveGuestPricing", () => {
  describe("base-tier mode (a zero-surcharge tier exists)", () => {
    const tiers = [
      tier({ id: "base", adults: 2, children: 0, surcharge: 0, sort_order: 0 }),
      tier({ id: "big", adults: 4, children: 2, surcharge: 800, sort_order: 1 }),
    ];

    it("takes the headcount from the picked tier, ignoring the stepper", () => {
      expect(resolveGuestPricing(tiers, ["big"], 99)).toEqual({
        numGuests: 6,
        surchargePerNight: 800,
        label: "ผู้ใหญ่ 4 เด็ก 2",
      });
    });

    it("falls back to the stepper when nothing is picked", () => {
      expect(resolveGuestPricing(tiers, [], 3)).toEqual({
        numGuests: 3,
        surchargePerNight: 0,
        label: null,
      });
    });

    it("charges nothing extra for the base tier itself", () => {
      expect(resolveGuestPricing(tiers, ["base"], 99)).toMatchObject({ numGuests: 2, surchargePerNight: 0 });
    });
  });

  describe("stepper mode (every tier costs extra)", () => {
    const tiers = [
      tier({ id: "extra-adult", adults: 1, children: 0, surcharge: 300, sort_order: 0 }),
      tier({ id: "extra-child", adults: 0, children: 1, surcharge: 150, sort_order: 1 }),
    ];

    it("adds ticked tiers on top of the stepper and stacks their surcharges", () => {
      expect(resolveGuestPricing(tiers, ["extra-adult", "extra-child"], 4)).toEqual({
        numGuests: 6,
        surchargePerNight: 450,
        label: "ผู้ใหญ่ 1 + เด็ก 1",
      });
    });

    it("returns the bare stepper count when nothing is ticked", () => {
      expect(resolveGuestPricing(tiers, [], 4)).toEqual({
        numGuests: 4,
        surchargePerNight: 0,
        label: null,
      });
    });
  });

  it("orders the label by sort_order, not by the order ids were passed in", () => {
    const tiers = [
      tier({ id: "b", adults: 0, children: 1, surcharge: 150, sort_order: 2 }),
      tier({ id: "a", adults: 1, children: 0, surcharge: 300, sort_order: 1 }),
    ];

    expect(resolveGuestPricing(tiers, ["b", "a"], 2).label).toBe("ผู้ใหญ่ 1 + เด็ก 1");
  });

  it("ignores selected ids that do not belong to the room", () => {
    const tiers = [tier({ id: "known", surcharge: 300 })];
    expect(resolveGuestPricing(tiers, ["known", "ghost"], 2)).toMatchObject({ surchargePerNight: 300 });
  });

  it("handles a room with no tiers at all", () => {
    expect(resolveGuestPricing([], [], 5)).toEqual({ numGuests: 5, surchargePerNight: 0, label: null });
  });

  it("passes the locale through to the label", () => {
    const tiers = [tier({ id: "t", adults: 2, children: 1, surcharge: 300 })];
    expect(resolveGuestPricing(tiers, ["t"], 2, "en").label).toBe("2 Adults, 1 Children");
  });
});

describe("stepperGuests", () => {
  const add = [tier({ id: "three", adults: 3, surcharge: 300 }), tier({ id: "kid", adults: 0, children: 1, surcharge: 100, sort_order: 1 })];

  it.each([
    [["three"], 2],
    [["three", "kid"], 1],
    [[], 4],
  ])("gives back the +/- number whatever is ticked (%j on top of %i), so the server resolves what the guest saw", (ids, stepper) => {
    const { numGuests } = resolveGuestPricing(add, ids, stepper);
    expect(stepperGuests(add, ids, numGuests)).toBe(stepper);
    expect(resolveGuestPricing(add, ids, stepperGuests(add, ids, numGuests)).numGuests).toBe(numGuests);
  });

  it("is never below 1: a picked normal-price group is the whole party", () => {
    const pick = [tier({ id: "base", adults: 2, surcharge: 0 })];
    expect(stepperGuests(pick, ["base"], 2)).toBe(1);
  });
});

describe("composeLineGuestLabel", () => {
  it("lets the tier label stand alone in base-tier mode", () => {
    const tiers = [
      tier({ id: "base", adults: 2, surcharge: 0 }),
      tier({ id: "big", adults: 4, children: 2, surcharge: 800, sort_order: 1 }),
    ];

    expect(composeLineGuestLabel(tiers, ["big"], 6, "ท่าน")).toBe("ผู้ใหญ่ 4 เด็ก 2");
  });

  it("leads with the headcount and appends the extras in stepper mode", () => {
    const tiers = [
      tier({ id: "extra-adult", adults: 1, children: 0, surcharge: 300, sort_order: 0 }),
      tier({ id: "extra-child", adults: 0, children: 1, surcharge: 150, sort_order: 1 }),
    ];

    expect(composeLineGuestLabel(tiers, ["extra-child", "extra-adult"], 6, "ท่าน")).toBe(
      "6 ท่าน · ผู้ใหญ่ 1 + เด็ก 1",
    );
  });

  it("shows the headcount alone when nothing is ticked", () => {
    const tiers = [tier({ id: "extra", adults: 1, surcharge: 300 })];
    expect(composeLineGuestLabel(tiers, [], 4, "ท่าน")).toBe("4 ท่าน");
  });

  it("shows the headcount alone in base-tier mode when nothing is picked", () => {
    const tiers = [tier({ id: "base", adults: 2, surcharge: 0 })];
    expect(composeLineGuestLabel(tiers, [], 2, "guests", "en")).toBe("2 guests");
  });
});

const counted = (over: Partial<GuestTypeColumns> = {}): GuestTypeColumns => ({ ...GUEST_TYPES, ...over });
const party = (adults: number, children = 0, infants = 0): GuestCounts => ({ adults, children, infants });
const price = (counts: GuestCounts, over: Partial<GuestTypeColumns> = {}, locale = "th") => priceGuestCounts(guestTypesOf(counted(over))!, counts, locale);

describe("guestTypesOf", () => {
  it("is null while the switch is off, whatever numbers are kept, and on a row read before migration 090", () => {
    expect(guestTypesOf(counted({ guest_types_enabled: false }))).toBeNull();
    expect(guestTypesOf({ max_guests: 4 } as GuestTypeColumns)).toBeNull();
  });

  it("lists the types a house takes, each with its limit, price and ages", () => {
    expect(guestTypesOf(counted())).toEqual({
      total: 6,
      included: 2,
      types: [
        { key: "adults", max: 4, price: 300, from: 13, to: null },
        { key: "children", max: 3, price: 150, from: 4, to: 12 },
        { key: "infants", max: 2, price: 0, from: null, to: 3 },
      ],
    });
    expect(guestTypesOf(counted({ infant_max: null }))!.types.map((t) => [t.key, t.from, t.to])).toEqual([["adults", 13, null], ["children", null, 12]]);
    expect(guestTypesOf(counted({ child_max: null, infant_max: null }))!.types).toEqual([{ key: "adults", max: 4, price: 300, from: null, to: null }]);
  });

  it("cuts limits and included places to a house limit lowered later", () => {
    const small = guestTypesOf(counted({ max_guests: 1 }))!;
    expect(small).toMatchObject({ total: 1, included: 1 });
    expect(small.types.map((t) => t.max)).toEqual([1, 1, 1]);
  });

  it("reads exactly the columns the booking routes select", () => {
    expect(GUEST_TYPE_COLUMNS.split(", ").sort()).toEqual(Object.keys(counted()).sort());
  });
});

describe("priceGuestCounts", () => {
  // The four rows of docs/guest-types-plan.md, section 2.
  it.each([
    [party(1, 0, 1), 0, ""],
    [party(1, 1, 1), 0, ""],
    [party(2, 2, 1), 300, "เด็กโต 2"],
    [party(3, 2, 1), 600, "ผู้ใหญ่ 1 เด็กโต 2"],
  ])("%o adds %i a night: included places fill adults first, then older children, then young", (counts, extra, charged) => {
    expect(price(counts)).toMatchObject({ surchargePerNight: extra, charged, fits: true });
  });

  it("charges a young child too once the host gives it a price", () => {
    expect(price(party(2, 0, 1), { infant_extra_price: 50 })).toMatchObject({ surchargePerNight: 50, charged: "เด็กเล็ก 1" });
  });

  it("charges nobody when the price includes everyone", () => {
    expect(price(party(3, 2, 1), { included_guests: 6 })).toMatchObject({ surchargePerNight: 0, charged: "" });
  });

  it("counts every guest and names only the types that come", () => {
    expect(price(party(2, 2, 1))).toMatchObject({ numGuests: 5, label: "ผู้ใหญ่ 2 เด็กโต 2 เด็กเล็ก 1" });
    expect(price(party(2, 0, 1)).label).toBe("ผู้ใหญ่ 2 เด็กเล็ก 1");
    expect(price(party(2, 1), { infant_max: null }).label).toBe("ผู้ใหญ่ 2 เด็ก 1");
    expect(price(party(2, 2, 1), {}, "en").label).toBe("Adults 2, Older children 2, Young children 1");
  });

  it.each([
    ["a full house", party(3, 2, 1), {}, true],
    ["one more than the house takes", party(3, 2, 2), {}, false],
    ["too many adults", party(5), {}, false],
    ["too many older children", party(1, 4), {}, false],
    ["no adult", party(0, 2), {}, false],
    ["children where none are taken", party(2, 1), { child_max: null, infant_max: null }, false],
    ["a young child where there is one child type", party(2, 1, 1), { infant_max: null }, false],
  ] as [string, GuestCounts, Partial<GuestTypeColumns>, boolean][])("knows whether the party fits: %s", (_, counts, over, fits) => {
    expect(price(counts, over).fits).toBe(fits);
  });

  it("still names and counts a type the house does not take, at no price, for the host to see", () => {
    expect(price(party(2, 1), { child_max: null, infant_max: null })).toMatchObject({ numGuests: 3, label: "ผู้ใหญ่ 2 เด็ก 1", surchargePerNight: 0 });
  });
});

describe("fitGuestCounts", () => {
  it.each([
    ["leaves a party that fits alone", party(2, 2, 1), {}, party(2, 2, 1)],
    ["keeps at least one adult", party(0, 1), {}, party(1, 1)],
    ["stops each type at its limit", party(9, 9, 9), {}, party(4, 2, 0)],
    ["drops types the house does not take", party(2, 1, 1), { child_max: null, infant_max: null }, party(2)],
    ["fits a house of one", party(2, 1), { max_guests: 1 }, party(1)],
  ] as [string, GuestCounts, Partial<GuestTypeColumns>, GuestCounts][])("%s", (_, counts, over, expected) => {
    const types = guestTypesOf(counted(over))!;
    expect(fitGuestCounts(types, counts)).toEqual(expected);
    expect(priceGuestCounts(types, expected).fits).toBe(true);
  });
});

it("guestTypeName: children are older children only beside young ones", () => {
  expect(guestTypeName(guestTypesOf(counted())!, "children")).toBe("เด็กโต");
  expect(guestTypeName(guestTypesOf(counted({ infant_max: null }))!, "children")).toBe("เด็ก");
});

it("guestAges: words for every kind of age range", () => {
  const t = (key: string, values: Record<string, number>) => `${key} ${Object.values(values).join("-")}`;
  expect(guestTypesOf(counted())!.types.map((type) => guestAges(type, t))).toEqual(["ageFrom 13", "ageRange 4-12", "ageTo 3"]);
  expect(guestAges({ from: 12, to: 12 }, t)).toBe("ageOne 12");
  expect(guestAges({ from: null, to: null }, t)).toBe("");
});
