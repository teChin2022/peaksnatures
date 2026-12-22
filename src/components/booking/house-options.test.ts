// @vitest-environment happy-dom
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HouseOptions, newLine } from "@/components/booking/house-options";
import { useBookingCart, type BookingCatalog } from "@/components/booking/booking-cart-context";
import { house, mountInCart, option, tier } from "../../../test/helpers/booking-cart";

vi.mock("next-intl", async () => (await import("../../../test/helpers/booking-cart")).intlKeys());

const room = house("a", { max_guests: 4 });
let page: ReturnType<typeof mountInCart>;
beforeEach(() => {
  page = mountInCart();
});
afterEach(() => page.unmount());

function Options() {
  const { lines } = useBookingCart();
  return lines[0] ? createElement(HouseOptions, { room, line: lines[0] }) : null;
}
const show = (catalog: Partial<BookingCatalog>) => {
  page.render({ rooms: [room], ...catalog }, createElement(Options));
  page.stay("2026-12-20", "2026-12-22");
  page.click(add());
};
/** Adds the house the way its row does. */
const add = () => {
  const b = document.createElement("button");
  b.onclick = () => page.cart.addLine(newLine(page.cart.catalog, room));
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

  it("add-ons: per night or per stay, each worded so", () => {
    show({ roomOptions: [option("bbq", "a", 300), option("van", "a", 500, "per_time"), option("other", "b", 1)] });
    expect(inputs("checkbox")).toHaveLength(2);
    expect(page.box.textContent).toContain("+฿300/night");
    expect(page.box.textContent).toContain("+฿500perStay");
    inputs("checkbox").forEach((i) => page.click(i));
    expect(line().optionIds).toEqual(["bbq", "van"]);
    expect(page.cart.subtotal).toBe(1500 * 2 + 300 * 2 + 500);
  });
});
