// @vitest-environment happy-dom
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DateCard, openDates } from "@/components/booking/date-card";
import { house, mountInCart } from "../../../test/helpers/booking-cart";

vi.mock("next-intl", async () => (await import("../../../test/helpers/booking-cart")).intlKeys());
const screen = vi.hoisted(() => ({ mobile: false }));
vi.mock("@/lib/use-is-mobile", () => ({ useIsMobile: () => screen.mobile }));

let page: ReturnType<typeof mountInCart>;
const scrolled = vi.fn();
beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 10, 9) });
  page = mountInCart();
  Element.prototype.scrollIntoView = scrolled;
});
afterEach(() => {
  page.unmount();
  vi.useRealTimers();
  scrolled.mockClear();
  screen.mobile = false;
});

const show = () => page.render({ rooms: [house("a")] }, createElement(DateCard));
const dialog = () => document.body.querySelector("[role=dialog]");
const flash = () => page.box.querySelector("#date-panel")!.getAttribute("data-flash");

describe("DateCard", () => {
  it("has the calendar in the card from md, where 'choose dates' scrolls to it and rings it once", () => {
    show();
    expect(page.box.querySelector("button[data-day]")).not.toBeNull();
    act(() => openDates());
    expect(dialog()).toBeNull();
    expect(scrolled).toHaveBeenCalledTimes(1);
    expect(flash()).toBe("on");
    act(() => vi.advanceTimersByTime(1300));
    expect(flash()).toBeNull();
  });

  it("has one field on phones that opens the calendar in a sheet, and shows the stay once it is picked", () => {
    screen.mobile = true;
    show();
    expect(page.box.querySelector("button[data-day]")).toBeNull();
    expect(page.box.textContent).toContain("datesPlaceholder");
    act(() => openDates());
    expect(dialog()).not.toBeNull();
    page.stay("2026-12-24", "2026-12-26");
    expect(page.box.textContent).toContain("24 – 26 ธ.ค. 2569");
  });

  it("clears the dates from its heading", () => {
    show();
    expect(page.button("clearDates")).toBeUndefined();
    page.stay("2026-12-24", "2026-12-26");
    page.click(page.button("clearDates"));
    expect(page.cart.dateRange).toBeUndefined();
  });

  it("rings once when the guest AI assistant sets the dates", () => {
    show();
    act(() => void document.dispatchEvent(new Event("dates-applied")));
    expect(flash()).toBe("on");
  });
});
