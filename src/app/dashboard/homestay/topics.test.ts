import { describe, expect, it } from "vitest";
import { TOPIC_FIELDS, TOPIC_GROUPS, cleaned, columnsFor, fieldsFrom, isSlug, newHomestayColumns, slugFrom, type Topic } from "./topics";

const host = { deposit_amount: 1000, deposit_by_month: { "12": 1500 }, cancellation_days: 7, booking_draft_hours: 0, guest_booking_mode: "quick" };
const homestay = { name: "Baan", slug: "baan", description: "<p>Hills</p>", location: "Chiang Mai", tagline: null, gallery: null, faq: null };
const topics = Object.keys(TOPIC_FIELDS) as Topic[];

describe("the topics", () => {
  it("cover every field once, and are all in the list", () => {
    const fields = topics.flatMap((topic) => [...TOPIC_FIELDS[topic]]);
    expect([...fields].sort()).toEqual(Object.keys(fieldsFrom({}, null)).sort());
    expect(TOPIC_GROUPS.flatMap((g) => [...g.topics]).sort()).toEqual([...topics].sort());
  });
});

describe("fieldsFrom", () => {
  it("reads nulls as empty, and keeps a draft time of 0, which means off", () => {
    expect(fieldsFrom(host, homestay)).toMatchObject({
      name: "Baan", tagline: "", gallery: [], faq: [], amenity_icons: {}, check_in_time: "14:00", check_out_time: "11:00",
      deposit_amount: 1000, deposit_by_month: { "12": 1500 }, cancellation_days: 7, booking_draft_hours: 0, guest_booking_mode: "quick",
    });
  });

  it("starts a new host on the defaults", () => {
    expect(fieldsFrom({}, null)).toMatchObject({ name: "", deposit_amount: 0, booking_draft_hours: 1, guest_booking_mode: "normal" });
  });
});

describe("columnsFor", () => {
  const fields = fieldsFrom(host, homestay);

  it("writes only that topic's columns, each to its own table", () => {
    for (const topic of topics) {
      const { homestay: a, host: b } = columnsFor(fields, topic);
      expect(Object.keys({ ...a, ...b }).sort(), topic).toEqual([...TOPIC_FIELDS[topic]].sort());
    }
    expect(columnsFor(fields, "deposit")).toEqual({ homestay: null, host: { deposit_amount: 1000, deposit_by_month: { "12": 1500 } } });
    expect(columnsFor(fields, "mode")).toEqual({ homestay: null, host: { guest_booking_mode: "quick", booking_draft_hours: 0 } });
    expect(columnsFor(fields, "cancellation")).toEqual({ homestay: { policies: null }, host: { cancellation_days: 7 } });
    expect(columnsFor(fields, "times")).toEqual({ homestay: { check_in_time: "14:00", check_out_time: "11:00" }, host: null });
  });

  it("stores an emptied field as null, but a NOT NULL one as an empty string", () => {
    expect(columnsFor({ ...fields, description: "" }, "basic").homestay).toEqual({ name: "Baan", slug: "baan", tagline: null, description: "" });
    expect(columnsFor({ ...fields, deposit_by_month: {} }, "deposit").host).toEqual({ deposit_amount: 1000, deposit_by_month: null });
  });
});

describe("cleaned", () => {
  it("trims, drops blank questions, and forgets icons of removed items", () => {
    const next = cleaned({
      ...fieldsFrom(host, homestay),
      name: " Baan ",
      check_in_time: "",
      amenities: ["WiFi"],
      amenity_icons: { WiFi: "wifi", Pool: "pool" },
      faq: [{ question: " Parking? ", answer: "" }, { question: " ", answer: "" }],
    });
    expect(next).toMatchObject({ name: "Baan", check_in_time: "14:00", amenity_icons: { WiFi: "wifi" }, faq: [{ question: "Parking?", answer: "" }] });
  });
});

describe("newHomestayColumns", () => {
  it("fills the homestays row and leaves the hosts settings alone", () => {
    const row = newHomestayColumns(fieldsFrom({}, null));
    expect(row).toMatchObject({ description: "", amenities: [], tagline: null, check_in_time: "14:00" });
    expect(row).not.toHaveProperty("deposit_amount");
    expect(row).not.toHaveProperty("guest_booking_mode");
  });
});

describe("the page link", () => {
  it("comes from a Latin name, and not at all from a Thai one", () => {
    expect(slugFrom("Mountain View!")).toBe("mountain-view");
    expect(slugFrom("บ้านสวน")).toBe("");
  });

  it.each([["baan-suan", true], ["a1", true], ["-baan", false], ["baan--suan", false], ["Baan", false], ["บ้าน", false], ["", false]])("%s: %s", (slug, ok) => {
    expect(isSlug(slug)).toBe(ok);
  });
});
