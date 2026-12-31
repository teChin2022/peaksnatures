// @vitest-environment happy-dom
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HouseOptions, newLine } from "@/components/booking/house-options";
import { useBookingCart, type BookingCatalog } from "@/components/booking/booking-cart-context";
import { house, mountInCart, option, tier } from "../../../test/helpers/booking-cart";
import { GUEST_TYPES } from "../../../test/fixtures/db";

vi.mock("next-intl", async () => (await import("../../../test/helpers/booking-cart")).intlKeys());

const room = house("a", { max_guests: 4 });
let page: ReturnType<typeof mountInCart>;
beforeEach(() => {
  page = mountInCart();
});
afterEach(() => page.unmount());

function Options() {
  const { lines, catalog } = useBookingCart();
  return lines[0] ? createElement(HouseOptions, { room: catalog.rooms[0], line: lines[0] }) : null;
}
const show = (catalog: Partial<BookingCatalog>) => {
  page.render({ rooms: [room], ...catalog }, createElement(Options));
  page.stay("2026-12-20", "2026-12-22");
  page.click(add());
};
/** Adds the house the way its row does. */
const add = () => {
  const b = document.createElement("button");
  b.onclick = () => page.cart.addLine(newLine(page.cart.catalog, page.cart.catalog.rooms[0]));
  return b;
};
const line = () => page.cart.lines[0];
const inputs = (type: string) => [...page.box.querySelectorAll<HTMLInputElement>(`input[type=${type}]`)];

describe("HouseOptions", () => {
  it("with a normal-price group: the groups are alternatives and set the headcount", () => {
    show({ guestPricing: [tier("base", "a", 0, 2), tier("four", "a", 800, 3, 1)] });
    expect(page.button("increase")).toBeUndefined();
    expect(page.box.querySelector("[role=radiogroup]")!.getAttribute("aria-labelledby")).toBeTruthy();
    expect(inputs("radio").map((i) => i.checked)).toEqual([true, false]);
    page.click(inputs("radio")[1]);
    expect(line()).toMatchObject({ tierIds: ["four"], numGuests: 4 });
    expect(page.cart.subtotal).toBe((1500 + 800) * 2);
  });

  it("lists the groups in the host's order, and starts on the first at the normal price", () => {
    const at = (sort_order: number, group: ReturnType<typeof tier>) => ({ ...group, sort_order });
    show({ guestPricing: [at(2, tier("base", "a", 0, 2)), at(0, tier("four", "a", 800, 4)), at(1, tier("kid", "a", 0, 2, 1))] });
    expect(inputs("radio").map((i) => i.closest("label")!.textContent)).toEqual([expect.stringContaining("ผู้ใหญ่ 4"), expect.stringContaining("เด็ก 1"), expect.stringMatching(/^ผู้ใหญ่ 2฿/)]);
    expect(line()).toMatchObject({ tierIds: ["kid"], numGuests: 3 });
  });

  it("without one: a stepper sets the party, within the house's limit, and groups stack on top of it", () => {
    show({ guestPricing: [tier("kid", "a", 200, 0, 1), tier("extra", "a", 500, 1)] });
    expect(line().numGuests).toBe(2);
    page.click(inputs("checkbox")[0]);
    page.click(inputs("checkbox")[1]);
    expect(line()).toMatchObject({ tierIds: ["kid", "extra"], numGuests: 4 });
    // The stepper still says 2: the two extra guests came from the groups.
    page.click(page.button("increase"));
    expect(line().numGuests).toBe(5);
    page.click(inputs("checkbox")[0]);
    expect(line()).toMatchObject({ tierIds: ["extra"], numGuests: 4 });
    page.click(page.button("increase"));
    expect(page.button("increase")!.disabled).toBe(true);
    for (let i = 0; i < 3; i += 1) page.click(page.button("decrease"));
    expect(page.button("decrease")!.disabled).toBe(true);
    expect(line().numGuests).toBe(2);
  });

  it("lists the add-ons in the host's order", () => {
    const at = (sort_order: number, id: string) => ({ ...option(id, "a", 300), sort_order });
    show({ roomOptions: [at(2, "bbq"), at(0, "van"), at(1, "tea")] });
    expect(inputs("checkbox").map((i) => i.closest("label")!.textContent)).toEqual(["van", "tea", "bbq"].map((id) => expect.stringContaining(`Option ${id}`)));
  });

  it("add-ons: per night or per stay, each worded so", () => {
    show({ roomOptions: [option("bbq", "a", 300), option("van", "a", 500, "per_time"), option("other", "b", 1)] });
    expect(inputs("checkbox")).toHaveLength(2);
    expect(page.box.textContent).toContain("+฿300/night");
    expect(page.box.textContent).toContain("+฿500perStay");
    inputs("checkbox").forEach((i) => page.click(i));
    expect(line().optionIds).toEqual(["bbq", "van"]);
    expect(page.cart.subtotal).toBe(1500 * 2 + 300 * 2 + 500);
  });

  describe("with adults and children on their own counters", () => {
    const on = (over: object = {}, ...others: ReturnType<typeof house>[]) =>
      show({ rooms: [house("a", { price_per_night: 1800, ...GUEST_TYPES, ...over }), ...others], guestPricing: [tier("base", "a", 0, 2), tier("four", "a", 800, 3, 1)] });
    const more = (name: string) => page.button(`moreOf:${name}`)!;
    const fewer = (name: string) => page.button(`fewerOf:${name}`)!;
    const stopped = (b: HTMLElement) => b.getAttribute("aria-disabled") === "true";
    const numbers = () => [...page.box.querySelectorAll("output")].map((o) => o.textContent);
    const status = () => page.box.querySelector("[role=status]")!.textContent;

    it("starts with two adults at the house's price, and hides the old groups", () => {
      on();
      expect(numbers()).toEqual(["2", "0", "0"]);
      expect(line()).toMatchObject({ numGuests: 2, tierIds: [], counts: { adults: 2, children: 0, infants: 0 } });
      expect(inputs("radio")).toHaveLength(0);
      expect(page.button("increase")).toBeUndefined();
      expect(page.cart.subtotal).toBe(3600);
      expect(page.box.textContent).toContain("ageFrom:13");
      expect(page.box.textContent).toContain("ageRange:4,12");
      expect(page.box.textContent).toContain("ageTo:3");
    });

    it("follows every tap: the count, the extra per night and the total", () => {
      on();
      page.click(more("เด็กโต"));
      page.click(more("เด็กโต"));
      page.click(more("เด็กเล็ก"));
      expect(line()).toMatchObject({ numGuests: 5, counts: { adults: 2, children: 2, infants: 1 } });
      expect(page.box.textContent).toContain("extraGuests:เด็กโต 2");
      expect(page.box.textContent).toContain("+฿300/night");
      expect(page.cart.subtotal).toBe(4200);
      page.click(fewer("เด็กโต"));
      page.click(fewer("ผู้ใหญ่"));
      expect(page.cart.subtotal).toBe(3600);
      expect(page.box.textContent).not.toContain("extraGuests");
    });

    it("stops at one adult, at a type's limit and at the house's, and says why", () => {
      on({}, house("b"));
      page.click(fewer("ผู้ใหญ่"));
      expect(stopped(fewer("ผู้ใหญ่"))).toBe(true);
      page.click(fewer("ผู้ใหญ่"));
      expect(numbers()).toEqual(["1", "0", "0"]);
      expect(stopped(fewer("เด็กโต"))).toBe(true);
      for (let i = 0; i < 4; i += 1) page.click(more("เด็กโต"));
      expect(numbers()).toEqual(["1", "3", "0"]);
      expect(status()).toBe("typeFull เด็กโต 3");
      for (let i = 0; i < 4; i += 1) page.click(more("ผู้ใหญ่"));
      expect(numbers()).toEqual(["3", "3", "0"]);
      expect(["ผู้ใหญ่", "เด็กโต", "เด็กเล็ก"].map((n) => stopped(more(n)))).toEqual([true, true, true]);
      expect(status()).toBe("houseFull:6 houseFullMore");
    });

    it("does not offer another house when there is none", () => {
      on({ max_guests: 2 });
      expect(status()).toBe("houseFull:2");
    });

    it("one child type is just เด็ก; none says so", () => {
      on({ infant_max: null, infant_max_age: null, infant_extra_price: null });
      expect(more("เด็ก")).toBeTruthy();
      expect(numbers()).toEqual(["2", "0"]);
      page.unmount();
      page = mountInCart();
      on({ child_max: null, child_max_age: null, child_extra_price: null, infant_max: null, infant_max_age: null, infant_extra_price: null });
      expect(numbers()).toEqual(["2"]);
      expect(page.box.textContent).toContain("noChildren");
    });

    it("says what more guests cost only when some do", () => {
      on();
      expect(page.box.textContent).toContain("includedGuests:2 extraPerNight ผู้ใหญ่ ฿300 เด็กโต ฿150 เด็กเล็ก free");
      page.unmount();
      page = mountInCart();
      on({ included_guests: 6 });
      expect(page.box.textContent).not.toContain("includedGuests");
    });

    it("keeps the party through a refresh", () => {
      on();
      page.click(more("เด็กโต"));
      page.stay("2099-01-10", "2099-01-12"); // a stay in the past is not kept
      page.reload();
      page.render({ rooms: page.cart.catalog.rooms }, createElement(Options));
      expect(line()).toMatchObject({ numGuests: 3, counts: { adults: 2, children: 1, infants: 0 } });
    });
  });
});
