// @vitest-environment happy-dom
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DateCard, openDates } from "@/components/booking/date-card";
import { booked, house, mountInCart } from "../../../test/helpers/booking-cart";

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

const show = (bookedRanges = [] as ReturnType<typeof booked>[]) => page.render({ rooms: [house("a")], bookedRanges }, createElement(DateCard), createElement("section", { id: "rooms-section" }));
/** Taps a day, then lets the frame that scrolls run: what was brought to the top of the screen, if anything. */
const tap = (iso: string) => {
  scrolled.mockClear();
  page.click(page.box.querySelector(`button[data-day="${iso}"]`));
  act(() => vi.advanceTimersByTime(50));
  const el = scrolled.mock.contexts[0] as HTMLElement | undefined;
  return el && (el.dataset.day ?? el.id);
};
const flash = () => page.box.querySelector("#date-panel")!.getAttribute("data-flash");

describe("DateCard", () => {
  // Owner, 2026-12-24: phones had one field that opened the calendar in a sheet, so nobody saw what was free.
  it.each([false, true])("shows the calendar at once (phone: %s), where 'choose dates' scrolls to it and rings it once", (mobile) => {
    screen.mobile = mobile;
    show();
    expect(page.box.querySelector("h2")!.textContent).toBe("title");
    expect(page.box.querySelector("button[data-day]")).not.toBeNull();
    act(() => openDates());
    expect(document.body.querySelector("[role=dialog]")).toBeNull();
    expect(scrolled).toHaveBeenCalledTimes(1);
    expect(flash()).toBe("on");
    act(() => vi.advanceTimersByTime(1300));
    expect(flash()).toBeNull();
  });

  // Owner, 2026-12-24: on a phone the houses sit under the calendar, so a tapped day has to bring them up.
  describe("on a phone, a tapped day brings the houses into view", () => {
    it("the check-in's own week goes to the top, so the houses show under the days still to be tapped", () => {
      screen.mobile = true;
      show();
      expect(tap("2026-12-20")).toBe("2026-12-20");
    });

    it("the check-out finishes the stay, so the houses take the screen", () => {
      screen.mobile = true;
      show();
      tap("2026-12-20");
      expect(tap("2026-12-22")).toBe("rooms-section");
    });

    it("a stay across a full night starts again: back to the top of the card, where it says why", () => {
      screen.mobile = true;
      show([booked("a", "2026-12-21", "2026-12-22")]);
      tap("2026-12-20");
      expect(tap("2026-12-23")).toBe("date-panel");
      expect(page.box.querySelector("[role=alert]")).not.toBeNull();
    });

    it("but never from tablets up, where they are side by side or close by", () => {
      show();
      expect(tap("2026-12-20")).toBeUndefined();
      expect(tap("2026-12-22")).toBeUndefined();
    });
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
