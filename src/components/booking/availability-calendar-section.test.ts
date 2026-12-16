// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Room } from "@/types/database";
import type { CartLine } from "@/components/booking/booking-cart-context";

const h = vi.hoisted(() => ({
  toastError: vi.fn(),
  setDates: vi.fn(),
  available: true,
  remaining: 1,
  lines: [] as CartLine[],
  booked: [] as { room_id: string; check_in: string; check_out: string }[],
  dateRange: undefined as { from?: Date; to?: Date } | undefined,
}));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key, useLocale: () => "th" }));
vi.mock("sonner", () => ({ toast: { error: h.toastError } }));
vi.mock("@/lib/demand-track", () => ({ trackDemandOnce: () => {} }));

const house = {
  id: "r1", name: "Baan Mok", description: null, price_per_night: 1500, max_guests: 2,
  quantity: 1, images: [], is_active: true,
} as unknown as Room;

vi.mock("@/components/booking/booking-cart-context", () => ({
  useBookingCart: () => ({
    catalog: { rooms: [house], blockedDates: [], seasonalPrices: [], specialPrices: [] },
    liveBookedRanges: h.booked,
    dateRange: h.dateRange,
    setDates: h.setDates,
    lines: h.lines,
    isRoomAvailableForRange: () => h.available,
    remainingForRoom: () => h.remaining,
  }),
}));
// The real picker is covered by its own test; this one only needs its Done and scope.
vi.mock("@/components/booking/booking-calendar-dialog", () => ({
  BookingCalendarPanel: ({ roomId, onDone }: { roomId: string | null; onDone: () => void }) =>
    createElement("button", { type: "button", "data-room": roomId, onClick: onDone }, "picker-done"),
}));
vi.mock("@/components/booking/room-config-dialog", () => ({
  RoomConfigDialog: ({ open, room, editingLine }: { open: boolean; room: Room | null; editingLine: CartLine | null }) =>
    open ? createElement("div", { "data-testid": "config" }, `${room?.name}${editingLine ? " editing" : ""}`) : null,
}));

import { AvailabilityCalendarSection } from "@/components/booking/availability-calendar-section";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.useRealTimers();
  h.toastError.mockReset();
  h.setDates.mockReset();
  h.available = true;
  h.remaining = 1;
  h.lines = [];
  h.booked = [];
  h.dateRange = undefined;
  house.images.length = 0;
});

const button = (text: string) =>
  [...document.body.querySelectorAll("button")].find((b) => b.textContent === text) as HTMLButtonElement;
const tick = () => act(() => vi.advanceTimersByTime(150));
const config = () => document.body.querySelector('[data-testid="config"]');
const dialogs = () => document.body.querySelectorAll('[role="dialog"]');
const title = () => document.body.querySelector('[role="dialog"] h2')?.textContent;

const render = () => act(() => root.render(createElement(AvailabilityCalendarSection, { homestayId: "h1" })));
const days = () =>
  [...container.querySelectorAll<HTMLButtonElement>("button[aria-label]")].filter((b) =>
    b.getAttribute("aria-label")?.includes(" — "),
  );

/** Renders the section and taps the first day that has a status (past days have none). */
function openDay() {
  render();
  // A full stay folds the grid; unfold it first.
  const show = button("showCalendar");
  if (show) act(() => show.click());
  act(() => days()[0].click());
}

/** Day → ดูรายละเอียด → จองบ้านพักนี้ → เสร็จสิ้น. */
function bookFromDetail() {
  openDay();
  act(() => button("viewDetails").click());
  act(() => button("bookThisHouse").click());
  act(() => button("picker-done").click());
  tick();
}

describe("AvailabilityCalendarSection: the house detail's photos", () => {
  const thumbs = () => [...document.body.querySelectorAll<HTMLButtonElement>('[role="dialog"] button[aria-current]')];
  const showDetail = (photos: number) => {
    house.images.push(...Array.from({ length: photos }, (_, i) => `/photo-${i + 1}.jpg`));
    openDay();
    act(() => button("viewDetails").click());
  };

  it("shows one thumbnail per photo, the first one current, and jumps to a tapped one", () => {
    showDetail(3);
    expect(thumbs()).toHaveLength(3);
    expect(thumbs().map((b) => b.getAttribute("aria-current"))).toEqual(["true", "false", "false"]);
    // The photo count, as on the house card.
    expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain("1 / 3");
    expect(thumbs()[2].getAttribute("aria-label")).toBe("goToPhoto");
    // The gallery's localized alt, not a hard-coded English "photo N".
    expect(document.body.querySelector('[role="dialog"] img')?.getAttribute("alt")).toBe("photoAlt");
    act(() => thumbs()[2].click());
    expect(thumbs().map((b) => b.getAttribute("aria-current"))).toEqual(["false", "false", "true"]);
    expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain("3 / 3");
    // The photo strip slides to the third photo.
    const strip = document.body.querySelector<HTMLElement>('[role="dialog"] [style*="translateX"]');
    expect(strip?.style.transform).toBe("translateX(-200%)");
  });

  it("shows no thumbnails and no count for a single photo", () => {
    showDetail(1);
    expect(thumbs()).toHaveLength(0);
    expect(document.body.querySelector('[role="dialog"]')?.textContent).not.toContain("1 / 1");
  });
});

describe("AvailabilityCalendarSection: polish (critique 2026-12-16)", () => {
  const partialDays = () => days().filter((b) => b.getAttribute("aria-label")!.endsWith(" — legendPartial"));

  it("marks a partly booked day with a dot as well as its tint, so status never rests on colour alone (F29)", () => {
    const quantity = house.quantity;
    (house as { quantity: number }).quantity = 2;
    // One of its two units booked for every night from long ago to long ahead.
    h.booked = [{ room_id: "r1", check_in: "2000-01-01", check_out: "2100-01-01" }];
    try {
      render();
      expect(partialDays().length).toBeGreaterThan(0);
      for (const day of partialDays()) expect(day.querySelector("[data-partial-dot]")).not.toBeNull();
      // The legend's swatch carries the same dot.
      const swatch = [...container.querySelectorAll("span")].find((s) => s.textContent === "legendPartial")!.firstElementChild!;
      expect(swatch.className).toContain("after:bg-amber-700");
    } finally {
      (house as { quantity: number }).quantity = quantity;
    }
  });

  it("puts no dot on a free day", () => {
    render();
    expect(partialDays()).toHaveLength(0);
    expect(container.querySelector("[data-partial-dot]")).toBeNull();
  });

  it("draws the grid card flat, with no shadow at rest (F23), under an untracked heading (F13)", () => {
    render();
    expect(container.querySelector<HTMLElement>("section div[id]")!.className).not.toMatch(/shadow/);
    expect(container.querySelector("h2")!.className).not.toMatch(/tracking-/);
  });

  it("describes the day's dialog in Ink 2, not the earth muted grey (F18)", () => {
    openDay();
    const dialog = document.body.querySelector('[role="dialog"]')!;
    const description = document.getElementById(dialog.getAttribute("aria-describedby")!)!;
    expect(description.className).toMatch(/\btext-ink-2\b/);
    expect(description.className).not.toMatch(/muted-foreground/);
  });
});

describe("AvailabilityCalendarSection: the day's house list", () => {
  it("books a free house straight from its row, without opening the details", () => {
    openDay();
    act(() => button("bookThisHouse").click());
    expect(title()).toBe("selectDates");
    expect(button("picker-done").dataset.room).toBe("r1");
    expect(h.setDates).toHaveBeenCalledWith({ from: expect.any(Date), to: undefined });
  });

  it("offers neither action on a house with nothing left that night", () => {
    // Its only unit booked for every night from long ago to long ahead.
    h.booked = [{ room_id: "r1", check_in: "2000-01-01", check_out: "2100-01-01" }];
    openDay();
    const row = document.body.querySelector('[role="dialog"] li')!;
    expect(row.textContent).toContain("roomBooked");
    expect(row.querySelectorAll("button")).toHaveLength(0);
  });
});

describe("AvailabilityCalendarSection: the check-out picker", () => {
  it("shows in the same dialog, and Back returns to where the guest came from", () => {
    openDay();
    act(() => button("viewDetails").click());
    act(() => button("bookThisHouse").click());
    expect(dialogs()).toHaveLength(1);
    expect(title()).toBe("selectDates");

    act(() => (document.body.querySelector('[aria-label="back"]') as HTMLButtonElement).click());
    expect(title()).toBe("Baan Mok");
    act(() => (document.body.querySelector('[aria-label="back"]') as HTMLButtonElement).click());
    expect(button("viewDetails")).toBeDefined();
  });

  it("opens the chosen house's config dialog when the picker is done", () => {
    bookFromDetail();
    expect(dialogs()).toHaveLength(0);
    expect(config()?.textContent).toBe("Baan Mok");
    expect(h.toastError).not.toHaveBeenCalled();
  });

  it("edits the house's cart line once every unit is already in the cart", () => {
    h.remaining = 0;
    h.lines = [{ lineId: "l1", roomId: "r1", numGuests: 2, tierIds: [], optionIds: [] }];
    bookFromDetail();
    expect(config()?.textContent).toBe("Baan Mok editing");
  });

  it("says the house is unavailable instead of opening it", () => {
    h.available = false;
    bookFromDetail();
    expect(config()).toBeNull();
    expect(h.toastError).toHaveBeenCalledWith("roomUnavailableToast");
  });
});

describe("AvailabilityCalendarSection: focus across the dialog's views", () => {
  const back = () => act(() => (document.body.querySelector('[aria-label="back"]') as HTMLButtonElement).click());

  it("lands on the house name when its details open, and on its ดูรายละเอียด after Back", () => {
    openDay();
    act(() => button("viewDetails").click());
    expect(document.activeElement?.tagName).toBe("H2");
    expect(document.activeElement?.textContent).toBe("Baan Mok");
    back();
    expect(document.activeElement).toBe(button("viewDetails"));
  });

  it("lands on the picker's title, and back on the row's จองบ้านพักนี้ after Back", () => {
    openDay();
    act(() => button("bookThisHouse").click());
    expect(document.activeElement?.textContent).toBe("selectDates");
    back();
    expect(document.activeElement).toBe(button("bookThisHouse"));
  });
});

describe("AvailabilityCalendarSection: leaving the check-out picker", () => {
  const before = { from: new Date(2026, 11, 24), to: new Date(2026, 11, 26) };
  const lastDates = () => h.setDates.mock.calls.at(-1)?.[0];

  it("puts the guest's earlier dates back on Back", () => {
    h.dateRange = before;
    openDay();
    act(() => button("bookThisHouse").click());
    expect(lastDates()).toEqual({ from: expect.any(Date), to: undefined });

    act(() => (document.body.querySelector('[aria-label="back"]') as HTMLButtonElement).click());
    expect(lastDates()).toBe(before);
    expect(button("viewDetails")).toBeDefined();
  });

  it("puts them back when the dialog is closed without Done", () => {
    h.dateRange = before;
    openDay();
    act(() => button("bookThisHouse").click());
    act(() => button("Close").click());
    expect(lastDates()).toBe(before);
  });

  it("clears the half-picked check-in when there were no dates before", () => {
    openDay();
    act(() => button("bookThisHouse").click());
    act(() => button("Close").click());
    expect(h.setDates).toHaveBeenLastCalledWith(undefined);
  });

  it("keeps the new dates once the guest presses Done", () => {
    h.dateRange = before;
    openDay();
    act(() => button("bookThisHouse").click());
    act(() => button("picker-done").click());
    tick();
    expect(h.setDates).toHaveBeenCalledTimes(1);
    expect(config()?.textContent).toBe("Baan Mok");
  });
});

describe("AvailabilityCalendarSection: folding the month grid once the stay is chosen", () => {
  const gridBox = () => container.querySelector<HTMLElement>("section div[id]")!;
  const ahead = (n: number) => new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate() + n);
  const stayDays = () => days().filter((b) => b.getAttribute("aria-label")?.includes(", legendStay — "));

  it("before a full stay, shows the grid from tablets up and folds it on phones only, behind a phone-only toggle", () => {
    h.dateRange = { from: ahead(3), to: undefined };
    render();
    // Rendered for tablets and desktops; CSS (max-md) folds it on a phone, so the server HTML is folded there too.
    expect(gridBox().hidden).toBe(false);
    expect(days().length).toBeGreaterThan(0);
    expect(gridBox().className).toContain("max-md:hidden");
    expect([...container.querySelectorAll("p")].find((p) => p.textContent === "subtitle")!.className).toContain("max-md:hidden");
    const toggle = button("showCalendar");
    expect(toggle.className).toContain("md:hidden");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.getAttribute("aria-controls")).toBe(gridBox().id);

    act(() => toggle.click());
    expect(button("hideCalendar").getAttribute("aria-expanded")).toBe("true");
    expect(gridBox().className).not.toContain("max-md:hidden");

    act(() => button("hideCalendar").click());
    expect(gridBox().className).toContain("max-md:hidden");
  });

  it("folds at every width once the stay is complete, even after a phone opened it before dates", () => {
    h.dateRange = { from: ahead(3), to: undefined };
    render();
    act(() => button("showCalendar").click());
    h.dateRange = { from: ahead(3), to: ahead(5) };
    render();
    expect(gridBox().hidden).toBe(true);
    expect(button("showCalendar").className).not.toContain("md:hidden");
  });

  it("has its heading in place from the first paint, with no entrance waiting for a scroll", () => {
    render();
    const heading = container.querySelector("h2")!;
    expect(heading.textContent).toBe("title");
    expect(heading.getAttribute("style")).toBeNull();
  });

  it("folds the grid behind ดูปฏิทินว่างทั้งเดือน once check-in and check-out are chosen", () => {
    h.dateRange = { from: ahead(3), to: ahead(5) };
    render();
    const toggle = button("showCalendar");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.getAttribute("aria-controls")).toBe(gridBox().id);
    expect(gridBox().hidden).toBe(true);
    expect(days()).toHaveLength(0);
    expect(container.textContent).not.toContain("subtitle");
    // The heading stays, so the section can still be found and reopened.
    expect(container.querySelector("h2")?.textContent).toBe("title");
  });

  it("unfolds on the stay, marks its days and names them in the legend, then folds again", () => {
    h.dateRange = { from: ahead(3), to: ahead(5) };
    render();
    act(() => button("showCalendar").click());
    expect(gridBox().hidden).toBe(false);
    expect(button("hideCalendar").getAttribute("aria-expanded")).toBe("true");
    // Check-in, the night between and check-out.
    expect(stayDays()).toHaveLength(3);
    expect(stayDays()[0].className).toContain("outline-pine");
    expect(days().filter((b) => b.className.includes("outline-pine"))).toHaveLength(3);
    expect(container.textContent).toContain("legendStay");

    act(() => button("hideCalendar").click());
    expect(gridBox().hidden).toBe(true);
  });

  it("folds again for new dates, so the houses come first each time", () => {
    h.dateRange = { from: ahead(3), to: ahead(5) };
    render();
    act(() => button("showCalendar").click());
    h.dateRange = { from: ahead(10), to: ahead(12) };
    render();
    expect(gridBox().hidden).toBe(true);
    expect(button("showCalendar")).toBeDefined();
  });

  it("still opens the house's config dialog after a booking from the unfolded grid", () => {
    h.dateRange = { from: ahead(3), to: ahead(5) };
    bookFromDetail();
    expect(config()?.textContent).toBe("Baan Mok");
  });
});
