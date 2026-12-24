// @vitest-environment happy-dom
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BookSteps } from "@/components/booking/book-steps";
import { BookingStrip } from "@/components/booking/booking-strip";
import { MobileBookingBar } from "@/components/booking/mobile-booking-bar";
import { nextStep } from "@/components/booking/use-next-step";
import { booked, house, mountInCart } from "../../../test/helpers/booking-cart";

const intl = vi.hoisted(() => ({ locale: "th" }));
vi.mock("next-intl", async () => (await import("../../../test/helpers/booking-cart")).intlKeys(() => intl.locale));

let page: ReturnType<typeof mountInCart>;
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-10T05:00:00Z"), toFake: ["Date"] });
  page = mountInCart();
});
afterEach(() => {
  page.unmount();
  vi.useRealTimers();
  intl.locale = "th";
});

const heard = (name: string, run: () => void) => {
  const spy = vi.fn();
  document.addEventListener(name, spy);
  run();
  document.removeEventListener(name, spy);
  return spy.mock.calls.length;
};
const choose = (roomId: string) => act(() => page.cart.addLine({ lineId: roomId, roomId, numGuests: 2, tierIds: [], optionIds: [] }));
const ROOMS = [house("a", { price_per_night: 1500 }), house("b", { price_per_night: 900 })];

describe("nextStep", () => {
  it.each([
    [{ nights: 0, chosen: 0, freeHouses: 2 }, "dates"],
    [{ nights: 0, chosen: 1, freeHouses: 2 }, "dates"], // a half-picked stay prices nothing
    [{ nights: 2, chosen: 0, freeHouses: 2 }, "house"],
    [{ nights: 2, chosen: 0, freeHouses: 0 }, "other-dates"],
    [{ nights: 2, chosen: 1, freeHouses: 0 }, "book"],
  ] as const)("%o is %s", (state, step) => expect(nextStep(state)).toBe(step));
});

// The strip (md up) and the phone bar say the same things and send the guest to the same places.
describe.each([
  ["the summary strip", () => createElement(BookingStrip)],
  ["the phone bar", () => createElement(MobileBookingBar)],
])("%s", (_name, piece) => {
  const show = (bookedRanges = [] as ReturnType<typeof booked>[]) => page.render({ rooms: ROOMS, bookedRanges }, piece());
  const cta = () => [...page.box.querySelectorAll("button")].at(-1)!;

  it("asks for dates first, beside the lowest price tonight", () => {
    show();
    expect(cta().textContent).toBe("datesTitle");
    expect(page.box.textContent).toContain("฿900");
    expect(page.box.textContent).toContain("from");
    expect(heard("open-dates", () => page.click(cta()))).toBe(1);
  });

  it("then for a house", () => {
    show();
    page.stay("2026-12-24", "2026-12-25");
    expect(cta().textContent).toBe("housesTitle");
    expect(page.box.textContent).toContain("24 – 25 ธ.ค. 2569");
    expect(page.box.textContent).toContain("noRoomSelected");
  });

  it("or for other dates, when every house is taken", () => {
    show([booked("a", "2026-12-24", "2026-12-25"), booked("b", "2026-12-24", "2026-12-25")]);
    page.stay("2026-12-24", "2026-12-25");
    expect(cta().textContent).toBe("otherDates");
    expect(page.box.textContent).toContain("noneFree");
    expect(heard("open-dates", () => page.click(cta()))).toBe(1);
  });

  it("then names what is chosen and its total, and goes straight to the guest details", () => {
    show();
    page.stay("2026-12-24", "2026-12-26");
    choose("a");
    expect(page.box.textContent).toContain("Baan a");
    expect(page.box.textContent).toContain("฿3,000");
    expect(cta().textContent).toBe("bookNow");
    choose("b");
    expect(page.box.textContent).toContain("roomsCount:2");
    expect(page.box.textContent).toContain("฿4,800");
    expect(heard("proceed-booking", () => page.click(cta()))).toBe(1);
  });

  it("asks for the check-out alone once the check-in is picked", () => {
    show();
    page.stay("2026-12-24");
    expect(cta().textContent).toBe("pickCheckOut");
    expect(heard("open-dates", () => page.click(cta()))).toBe(1);
  });

  it("goes back to asking for dates when a new stay is half picked, even with houses chosen", () => {
    show();
    page.stay("2026-12-24", "2026-12-26");
    choose("a");
    page.stay("2026-12-28");
    expect(cta().textContent).toBe("pickCheckOut");
    expect(heard("proceed-booking", () => page.click(cta()))).toBe(0);
  });

  it("writes the stay month first in English", () => {
    intl.locale = "en";
    show();
    page.stay("2026-12-30", "2027-01-02");
    expect(page.box.textContent).toContain("Dec 30 – Jan 2, 2027");
  });
});

describe("the summary strip's trust line", () => {
  it("promises an automatic check only for hosts who have one", () => {
    page.render({ rooms: ROOMS }, createElement(BookingStrip, { quickOnly: false }));
    expect(page.box.textContent).toContain("directAuto");
    page.render({ rooms: ROOMS }, createElement(BookingStrip, { quickOnly: true }));
    expect(page.box.textContent).toContain("directQuick");
    expect(page.box.textContent).not.toContain("directAuto");
  });
});

describe("the phone bar", () => {
  it("leaves while the checkout is open over the page", () => {
    page.render({ rooms: ROOMS }, createElement(MobileBookingBar));
    const step = (name: string) => act(() => void document.dispatchEvent(new CustomEvent("booking-step", { detail: { step: name } })));
    step("details");
    expect(page.box.querySelector("[data-bottom-bar]")).toBeNull();
    step("dates");
    expect(page.box.querySelector("[data-bottom-bar]")).not.toBeNull();
  });

  it("has the guest AI's button only when the host has the assistant", () => {
    page.render({ rooms: ROOMS }, createElement(MobileBookingBar));
    expect(page.button("title")).toBeUndefined();
    page.render({ rooms: ROOMS }, createElement(MobileBookingBar, { guestAiEnabled: true }));
    expect(heard("open-guest-ai", () => page.click(page.button("title")))).toBe(1);
  });
});

describe("BookSteps", () => {
  const now = () => [...page.box.querySelectorAll("li")].findIndex((li) => li.getAttribute("aria-current") === "step") + 1;
  it("moves on with the guest: dates, house, confirm", () => {
    page.render({ rooms: ROOMS }, createElement(BookSteps));
    expect(now()).toBe(1);
    page.stay("2026-12-24", "2026-12-26");
    expect(now()).toBe(2);
    choose("a");
    expect(now()).toBe(3);
    page.stay("2026-12-28");
    expect(now()).toBe(1);
  });
});
