// @vitest-environment happy-dom
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HouseCalendar, StayCalendar } from "@/components/booking/stay-calendar";
import type { BookingCatalog } from "@/components/booking/booking-cart-context";
import type { BlockedDate, Room } from "@/types/database";
import { fmtDate } from "@/lib/format-date";
import { booked, house, mountInCart } from "../../../test/helpers/booking-cart";

const intl = vi.hoisted(() => ({ locale: "th" }));
vi.mock("next-intl", async () => (await import("../../../test/helpers/booking-cart")).intlKeys(() => intl.locale));
const track = vi.hoisted(() => vi.fn());
vi.mock("@/lib/demand-track", () => ({ trackDemandOnce: track }));

let page: ReturnType<typeof mountInCart>;
let seen: ((entries: { isIntersecting: boolean }[]) => void) | null;
beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 10, 9), toFake: ["Date"] });
  page = mountInCart();
  seen = null;
  vi.stubGlobal("IntersectionObserver", class {
    constructor(cb: typeof seen) {
      seen = cb;
    }
    observe() {}
    disconnect() {}
  });
});
afterEach(() => {
  page.unmount();
  vi.useRealTimers();
  track.mockClear();
  intl.locale = "th";
});

const show = (rooms: Room[], catalog: Partial<BookingCatalog> = {}) => page.render({ rooms, ...catalog }, createElement(StayCalendar));
const day = (iso: string) => page.box.querySelector<HTMLButtonElement>(`button[data-day="${iso}"]`)!;
const tap = (iso: string) => page.click(day(iso));
const picked = () => [page.cart.dateRange?.from, page.cart.dateRange?.to].map((d) => (d ? fmtDate(d, "yyyy-MM-dd", "en") : null));
const says = (iso: string) => day(iso).getAttribute("aria-label");

describe("picking a stay", () => {
  it("takes the first tap as check-in and the second as check-out, and says which is missing", () => {
    show([house("a")]);
    expect(page.box.textContent).toContain("tapCheckIn");
    tap("2026-12-20");
    expect(picked()).toEqual(["2026-12-20", null]);
    expect(page.box.textContent).toContain("tapCheckOut");
    tap("2026-12-22");
    expect(picked()).toEqual(["2026-12-20", "2026-12-22"]);
    expect(page.cart.nights).toBe(2);
    expect(says("2026-12-20")).toContain("checkInLabel");
    expect(says("2026-12-22")).toContain("checkOutLabel");
  });

  it("starts a new stay with a tap after a full one", () => {
    show([house("a")]);
    tap("2026-12-20");
    tap("2026-12-22");
    tap("2026-12-21");
    expect(picked()).toEqual(["2026-12-21", null]);
  });

  it("reads an earlier second tap as the check-in", () => {
    show([house("a")]);
    tap("2026-12-22");
    tap("2026-12-20");
    expect(picked()).toEqual(["2026-12-20", "2026-12-22"]);
  });

  it("never makes a stay of no nights from the same day twice", () => {
    show([house("a")]);
    tap("2026-12-20");
    tap("2026-12-20");
    expect(picked()).toEqual(["2026-12-20", null]);
  });

  it("refuses past days", () => {
    show([house("a")]);
    expect(day("2026-12-09").disabled).toBe(true);
    expect(day("2026-12-10").disabled).toBe(false);
  });

  it("writes the days the way each language does", () => {
    show([house("a")]);
    page.stay("2026-12-20", "2026-12-22");
    expect(page.box.textContent).toContain("อา. 20 ธ.ค.");
    intl.locale = "en";
    show([house("a")]);
    expect(page.box.textContent).toContain("Sun, Dec 20");
  });
});

describe("booked nights", () => {
  // Each house is taken on the 24th by its own booking; a homestay-wide block is not needed for a night to be full.
  const FULL_24 = { bookedRanges: [booked("a", "2026-12-24", "2026-12-25"), booked("b", "2026-12-24", "2026-12-26"), booked("a", "2026-12-28", "2026-12-29")] };

  it("tell a full night, a partly free one and a free one apart, in words and in looks", () => {
    show([house("a"), house("b")], FULL_24);
    expect(says("2026-12-24")).toMatch(/, dayFull$/);
    expect(day("2026-12-24").innerHTML).toContain("line-through");
    // Taken in one house only, whichever house it is.
    expect(says("2026-12-25")).toMatch(/, dayPartly$/);
    expect(says("2026-12-28")).toMatch(/, dayPartly$/);
    expect(day("2026-12-25").innerHTML).toContain(" bg-amber-100");
    expect(says("2026-12-26")).toMatch(/, dayFree$/);
    expect(day("2026-12-26").innerHTML).not.toContain("amber");
  });

  it("can't start a stay, but one may end on them: the guest leaves in the morning", () => {
    show([house("a"), house("b")], FULL_24);
    expect(day("2026-12-24").disabled).toBe(true);
    tap("2026-12-23");
    expect(day("2026-12-24").disabled).toBe(false);
    expect(says("2026-12-24")).toMatch(/, dayLeaveOnly$/);
    tap("2026-12-24");
    expect(picked()).toEqual(["2026-12-23", "2026-12-24"]);
    expect(page.box.querySelector("[role=alert]")).toBeNull();
  });

  it("can't be slept through: the stay starts again on the day tapped, and the page says why", () => {
    show([house("a"), house("b")], FULL_24);
    tap("2026-12-22");
    tap("2026-12-27");
    expect(picked()).toEqual(["2026-12-27", null]);
    expect(page.box.querySelector("[role=alert]")!.textContent).toBe("crossBookedTitlecrossBookedDesc:24 ธ.ค.,27 ธ.ค.");
    tap("2026-12-28");
    expect(page.box.querySelector("[role=alert]")).toBeNull();
  });

  it("count a night the host closed for the whole homestay as full", () => {
    show([house("a"), house("b")], { blockedDates: [{ id: "x", room_id: null, date: "2026-12-18" } as BlockedDate] });
    expect(says("2026-12-18")).toMatch(/, dayFull$/);
  });
});

describe("the month on screen", () => {
  const months = () => page.box.textContent!;
  it("follows a stay set elsewhere, and stays put for a day already in view", () => {
    show([house("a")]);
    page.stay("2027-02-14", "2027-02-15");
    expect(months()).toContain("กุมภาพันธ์ 2570");
    tap("2027-02-20");
    expect(months()).toContain("กุมภาพันธ์ 2570");
  });
});

// Owner, 2026-12-22: only the arrows changed the month, one at a time.
describe("choosing the month", () => {
  const name = (i = 0) => page.box.querySelectorAll<HTMLButtonElement>("button[aria-expanded]")[i];
  const list = () => page.box.querySelector("[data-month-list]");
  const month = (label: string) => list()!.querySelector(`button[aria-label="${label}"]`);
  const shown = () => [...page.box.querySelectorAll("[role=status]")].map((s) => s.textContent);
  /** Two months side by side, as in a card with room for them. */
  const wide = () => vi.stubGlobal("ResizeObserver", class {
    constructor(private cb: (entries: { contentRect: { width: number } }[]) => void) {}
    observe() {
      this.cb([{ contentRect: { width: 600 } }]);
    }
    disconnect() {}
  });

  it("lists every month the calendar reaches, by year, with the one on show marked", () => {
    show([house("a")]);
    expect(list()).toBeNull();
    page.click(name());
    expect(name().getAttribute("aria-expanded")).toBe("true");
    expect([...list()!.querySelectorAll("p")].map((p) => p.textContent)).toEqual(["2569", "2570"]);
    const months = [...list()!.querySelectorAll("button")];
    expect(months).toHaveLength(13);
    expect(months.filter((m) => m.hasAttribute("aria-current")).map((m) => m.getAttribute("aria-label"))).toEqual(["ธันวาคม 2569"]);
  });

  it("goes to the month picked, closes, and gives the focus back; the stay is untouched", () => {
    show([house("a")]);
    tap("2026-12-20");
    page.click(name());
    page.click(month("เมษายน 2570"));
    expect(shown()).toEqual(["เมษายน 2570"]);
    expect(list()).toBeNull();
    expect(document.activeElement).toBe(name());
    expect(picked()).toEqual(["2026-12-20", null]);
  });

  it("with two months, shows the picked one where its list opened, and never fewer than two", () => {
    wide();
    show([house("a")]);
    expect(shown()).toEqual(["ธันวาคม 2569", "มกราคม 2570"]);
    page.click(name(1));
    page.click(month("เมษายน 2570"));
    expect(shown()).toEqual(["มีนาคม 2570", "เมษายน 2570"]);
    page.click(name(0));
    page.click(month("ธันวาคม 2570"));
    expect(shown()).toEqual(["พฤศจิกายน 2570", "ธันวาคม 2570"]);
    page.click(name(1));
    page.click(month("ธันวาคม 2569"));
    expect(shown()).toEqual(["ธันวาคม 2569", "มกราคม 2570"]);
  });

  it("closes on Escape before a sheet around it hears the key, and on a tap elsewhere", () => {
    show([house("a")]);
    const sheet = vi.fn();
    document.addEventListener("keydown", sheet, true);
    const escape = () => act(() => void name().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    page.click(name());
    escape();
    expect(list()).toBeNull();
    expect(sheet).not.toHaveBeenCalled();
    // Closed, the key is the sheet's again.
    escape();
    expect(sheet).toHaveBeenCalledTimes(1);
    document.removeEventListener("keydown", sheet, true);

    page.click(name());
    act(() => void day("2026-12-20").dispatchEvent(new Event("pointerdown", { bubbles: true })));
    expect(list()).toBeNull();
  });

  it("works on a house's own calendar too", () => {
    const room = house("a");
    page.render({ rooms: [room] }, createElement(HouseCalendar, { room }));
    page.click(name());
    page.click(month("มีนาคม 2570"));
    expect(shown()).toEqual(["มีนาคม 2570"]);
  });
});

describe("the funnel's calendar view", () => {
  it("counts once the calendar comes on screen, not on load", () => {
    show([house("a")]);
    act(() => seen!([{ isIntersecting: false }]));
    expect(track).not.toHaveBeenCalled();
    act(() => seen!([{ isIntersecting: true }]));
    expect(track).toHaveBeenCalledWith("calendar_view:h1", { homestayId: "h1", eventType: "calendar_view", locale: "th" });
  });
});
