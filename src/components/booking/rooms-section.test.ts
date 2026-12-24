// @vitest-environment happy-dom
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RoomsSection } from "@/components/booking/rooms-section";
import type { BookingCatalog } from "@/components/booking/booking-cart-context";
import type { BlockedDate, Room } from "@/types/database";
import { booked, house, mountInCart, option, tier } from "../../../test/helpers/booking-cart";

vi.mock("next-intl", async () => (await import("../../../test/helpers/booking-cart")).intlKeys());
const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

let page: ReturnType<typeof mountInCart>;
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-10T05:00:00Z"), toFake: ["Date"] });
  page = mountInCart();
});
afterEach(() => {
  page.unmount();
  window.location.hash = "";
  vi.useRealTimers();
  vi.clearAllMocks();
});

const show = (rooms: Room[], catalog: Partial<BookingCatalog> = {}, props: Partial<Parameters<typeof RoomsSection>[0]> = {}) =>
  page.render(
    { rooms: rooms.filter((r) => r.is_active), ...catalog },
    createElement(RoomsSection, { rooms, seasonalPrices: catalog.seasonalPrices, specialPrices: catalog.specialPrices, ...props }),
  );
const STAY = ["2026-12-20", "2026-12-22"] as const;
const row = (id: string) => page.box.querySelector<HTMLElement>(`[data-room-id="${id}"]`)!;
const main = (id: string) => row(id).querySelector<HTMLButtonElement>("[data-room-main]")!;
const order = () => [...page.box.querySelectorAll("[data-room-id]")].map((el) => el.getAttribute("data-room-id"));
const summaries = (id: string) => [...row(id).querySelectorAll<HTMLButtonElement>("[data-edit-line]")];
const inRow = (id: string, text: string) => [...row(id).querySelectorAll("button")].find((b) => b.textContent?.includes(text));

describe("the house list", () => {
  it("shows every house before dates, priced a night, with nothing to choose yet", () => {
    show([house("a"), house("b")]);
    expect(order()).toEqual(["a", "b"]);
    expect(page.box.textContent).toContain("housesHint");
    expect(row("a").textContent).toContain("฿1,500 perNight");
    expect(main("a").disabled).toBe(true);
    page.stay("2026-12-20");
    expect(main("a").disabled).toBe(true);
  });

  // Owner, 2026-12-24: the old availability calendar listed the houses free on a tapped night.
  it("says which houses are free on the check-in night, before the check-out is picked", () => {
    show([house("taken"), house("free"), house("pair", { quantity: 2 }), house("shut", { is_active: false })], {
      bookedRanges: [booked("taken", "2026-12-20", "2026-12-21"), booked("pair", "2026-12-20", "2026-12-21"), booked("free", "2026-12-21", "2026-12-22")],
    });
    expect(page.box.textContent).not.toMatch(/legendBooked|legendAvailable/);
    page.stay("2026-12-20");
    expect(page.box.textContent).toContain("nightFree:อาทิตย์ที่ 20 ธ.ค.,2,4");
    expect(row("taken").textContent).toContain("legendBooked");
    expect(row("taken").textContent).not.toContain("฿");
    expect(main("taken")).toBeNull();
    expect(row("free").textContent).toContain("legendAvailable");
    expect(row("pair").textContent).toContain("available:1");
    expect(row("shut").textContent).toContain("closedTag");
    // Nothing moves under the guest's finger, and nothing can be chosen yet.
    expect(order()).toEqual(["taken", "free", "pair", "shut"]);
    expect(main("free").disabled).toBe(true);
  });

  it("counts a night the host blocked as taken", () => {
    show([house("a"), house("b")], { blockedDates: [{ room_id: "a", date: "2026-12-20" } as BlockedDate] });
    page.stay("2026-12-20");
    expect(row("a").textContent).toContain("legendBooked");
    expect(row("b").textContent).toContain("legendAvailable");
  });

  it("puts free houses first once a stay is picked, and keeps full and closed ones readable", () => {
    show([house("full"), house("shut", { is_active: false }), house("free")], { bookedRanges: [booked("full", "2026-12-21", "2026-12-22")] });
    page.stay(...STAY);
    expect(order()).toEqual(["free", "full", "shut"]);
    expect(page.box.textContent).toContain("housesFree:1,2");
    expect(row("full").textContent).toContain("fullTag");
    expect(row("shut").textContent).toContain("closedTag");
    // Neither can be chosen, and neither quotes a price it can't sell at.
    for (const id of ["full", "shut"]) {
      expect(main(id)).toBeNull();
      expect(row(id).textContent).not.toContain("฿");
    }
  });

  it("counts units, not houses, and says when more than one can be chosen", () => {
    show([house("a", { quantity: 3 }), house("b")], { bookedRanges: [booked("a", "2026-12-20", "2026-12-21")] });
    page.stay(...STAY);
    expect(page.box.textContent).toContain("housesFree:3,4 · severalHint");
    expect(row("a").textContent).toContain("available:2");
  });

  it("offers other dates when no house is free for the whole stay", () => {
    show([house("a")], { bookedRanges: [booked("a", "2026-12-21", "2026-12-23")] });
    page.stay(...STAY);
    expect(page.box.textContent).toContain("noneTitle");
    const asked = vi.fn();
    document.addEventListener("open-dates", asked);
    page.click(page.button("otherDates"));
    document.removeEventListener("open-dates", asked);
    expect(asked).toHaveBeenCalledTimes(1);
    expect(order()).toEqual(["a"]);
  });

  it("tags the house most guests book, in the palette's colours", () => {
    show([house("a"), house("b")], {}, { popularRoomIds: new Set(["a"]) });
    const tag = [...row("a").querySelectorAll("span")].find((s) => s.textContent === "popular")!;
    expect(tag.className).toMatch(/\bbg-amber-100\b.*\btext-amber-800\b/);
    expect(row("b").textContent).not.toContain("popular");
  });
});

describe("a house's price", () => {
  const season = (over: object) => [{ id: "s", room_id: "a", name: "Season", start_date: "2026-12-01", end_date: "2026-12-31", price_per_night: 2500, ...over } as never];

  it("is tonight's, from the Bangkok day", () => {
    show([house("a")], { seasonalPrices: season({}) });
    expect(row("a").textContent).toContain("฿2,500");
    // 01:00 on 1 Jan in Bangkok, while UTC still says 31 Dec: December's season is over.
    vi.setSystemTime(new Date("2026-12-31T18:00:00Z"));
    page.reload();
    show([house("a")], { seasonalPrices: season({}) });
    expect(row("a").textContent).toContain("฿1,500");
  });

  it("never quotes a cheaper season that has ended or not started", () => {
    show([house("a")], { seasonalPrices: [...season({ start_date: "2026-08-01", end_date: "2026-08-31", price_per_night: 3 }), ...season({ id: "t", start_date: "2027-05-01", end_date: "2027-05-31", price_per_night: 900 })] });
    expect(row("a").textContent).toContain("฿1,500");
  });

  it("is the whole stay's once dates are picked, then the chosen units' own total", () => {
    show([house("a")], { guestPricing: [tier("base", "a", 0), tier("three", "a", 400, 3)], roomOptions: [option("van", "a", 100, "per_time")] });
    page.stay(...STAY);
    expect(row("a").textContent).toContain("฿3,000 stayPriceNights:2");
    page.click(main("a"));
    expect(row("a").textContent).toContain("฿3,000");
    page.click(row("a").querySelectorAll("input[type=radio]")[1]);
    expect(row("a").textContent).toContain("฿3,800");
    page.click(row("a").querySelector("input[type=checkbox]"));
    expect(row("a").textContent).toContain("฿3,900");
    expect(page.cart.subtotal).toBe(3900);
  });
});

describe("choosing a house", () => {
  it("ticks the row, and a second tap lets the house go", () => {
    show([house("a"), house("b")]);
    page.stay(...STAY);
    page.click(main("b"));
    expect(main("b").getAttribute("aria-checked")).toBe("true");
    expect(page.cart.lines).toMatchObject([{ roomId: "b", numGuests: 2, tierIds: [], optionIds: [] }]);
    page.click(main("b"));
    expect(main("b").getAttribute("aria-checked")).toBe("false");
    expect(page.cart.lines).toEqual([]);
  });

  it("starts on the host's normal-price group, with the options open, so the booking is never held up", () => {
    show([house("a")], { guestPricing: [tier("three", "a", 400, 3), tier("base", "a", 0)] });
    page.stay(...STAY);
    page.click(main("a"));
    expect(page.cart.lines).toMatchObject([{ tierIds: ["base"], numGuests: 2 }]);
    expect(summaries("a")[0].getAttribute("aria-expanded")).toBe("true");
    expect(row("a").querySelectorAll("input[type=radio]")).toHaveLength(2);
    page.click(summaries("a")[0]);
    expect(row("a").querySelectorAll("input[type=radio]")).toHaveLength(0);
  });

  it("starts one guest in a house that sleeps one, with nothing to open", () => {
    show([house("a", { max_guests: 1 })]);
    page.stay(...STAY);
    page.click(main("a"));
    expect(page.cart.lines).toMatchObject([{ numGuests: 1 }]);
    expect(summaries("a")).toHaveLength(0);
  });

  it("adds units while some are free, edits each on its own, and takes one out", () => {
    show([house("a", { quantity: 2 })]);
    page.stay(...STAY);
    page.click(main("a"));
    page.click(inRow("a", "selectAnother"));
    expect(page.cart.lines).toHaveLength(2);
    expect(inRow("a", "selectAnother")).toBeUndefined();
    expect(row("a").textContent).toContain("unitNumber:2");
    const second = page.cart.lines[1].lineId;
    page.click(summaries("a")[1]);
    page.click(page.button("increase"));
    expect(page.cart.lines.map((l) => l.numGuests)).toEqual([2, 3]);
    page.click(page.button("removeRoom unitNumber:2"));
    expect(page.cart.lines).toHaveLength(1);
    expect(page.cart.lines[0].lineId).not.toBe(second);
  });

  it("is locked while the checkout is open", () => {
    show([house("a")]);
    page.stay(...STAY);
    act(() => void document.dispatchEvent(new CustomEvent("booking-step", { detail: { step: "details" } })));
    expect(main("a").disabled).toBe(true);
  });

  it("hides the choice, without losing it, while only a check-in is picked", () => {
    show([house("a")]);
    page.stay(...STAY);
    page.click(main("a"));
    page.stay("2026-12-24");
    expect(row("a").querySelector("[data-edit-line]")).toBeNull();
    page.stay("2026-12-24", "2026-12-25");
    expect(main("a").getAttribute("aria-checked")).toBe("true");
  });

  it("survives a refresh in the same tab", () => {
    show([house("a"), house("b")]);
    page.stay(...STAY);
    page.click(main("b"));
    page.reload();
    show([house("a"), house("b")]);
    expect(main("b").getAttribute("aria-checked")).toBe("true");
  });
});

describe("chosen houses when the dates change", () => {
  it("drops a house the new dates leave unavailable, and names it", () => {
    show([house("a"), house("b")], { bookedRanges: [booked("a", "2026-12-26", "2026-12-27")] });
    page.stay(...STAY);
    page.click(main("a"));
    page.click(main("b"));
    page.stay("2026-12-25", "2026-12-27");
    expect(page.cart.lines.map((l) => l.roomId)).toEqual(["b"]);
    expect(toast).toHaveBeenCalledWith("removedForDates:Baan a");
  });

  it("keeps as many units as are still free, and says how many", () => {
    show([house("a", { quantity: 2 })], { bookedRanges: [booked("a", "2026-12-26", "2026-12-27")] });
    page.stay(...STAY);
    page.click(main("a"));
    const first = page.cart.lines[0].lineId;
    page.click(inRow("a", "selectAnother"));
    page.stay("2026-12-25", "2026-12-27");
    expect(page.cart.lines.map((l) => l.lineId)).toEqual([first]);
    expect(toast).toHaveBeenCalledWith("trimmedForDates:Baan a,1");
  });

  it("leaves them alone while the checkout is open: its own checks decide there", () => {
    show([house("a")], { bookedRanges: [booked("a", "2026-12-26", "2026-12-27")] });
    page.stay(...STAY);
    page.click(main("a"));
    act(() => void document.dispatchEvent(new CustomEvent("booking-step", { detail: { step: "payment" } })));
    page.stay("2026-12-26", "2026-12-27");
    expect(page.cart.lines).toHaveLength(1);
    expect(toast).not.toHaveBeenCalled();
  });
});

describe("a guest arriving for one house (#house-<id> from the landing)", () => {
  it("marks that house, under the id the landing links to", () => {
    window.location.hash = "#house-b";
    show([house("a"), house("b")]);
    expect(page.box.querySelector("#house-b")).toBe(row("b"));
    expect(row("b").textContent).toContain("seenTag");
    expect(row("a").textContent).not.toContain("seenTag");
  });

  it("ignores a fragment that names no open house of this homestay", () => {
    window.location.hash = "#house-elsewhere";
    show([house("a")]);
    expect(page.box.textContent).not.toContain("seenTag");
  });
});

describe("a house's details", () => {
  const dialog = () => document.body.querySelector<HTMLElement>("[role=dialog]")!;

  it("open from its photo or its link, and choose the house", () => {
    show([house("a")], { roomOptions: [option("bbq", "a", 300)] });
    page.stay(...STAY);
    page.click(page.button("viewDetails Baan a"));
    expect(dialog().textContent).toContain("Baan a");
    expect(dialog().textContent).toContain("Option bbq");
    expect(dialog().textContent).toContain("฿3,000");
    page.click(page.button("selectThisRoom"));
    expect(page.cart.lines).toHaveLength(1);
    expect(dialog()).toBeNull();
    page.click(page.button("showPhotos:Baan a"));
    expect(page.button("chosen")).toBeDefined();
  });

  it("ask for dates first when none are picked", () => {
    vi.useFakeTimers();
    show([house("a")]);
    page.click(page.button("viewDetails Baan a"));
    const asked = vi.fn();
    document.addEventListener("open-dates", asked);
    page.click([...dialog().querySelectorAll("button")].find((b) => b.textContent === "datesTitle"));
    act(() => vi.advanceTimersByTime(300));
    document.removeEventListener("open-dates", asked);
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it("still open for a full house, whose button chooses nothing", () => {
    show([house("a")], { bookedRanges: [booked("a", "2026-12-20", "2026-12-22")] });
    page.stay(...STAY);
    page.click(page.button("seeFreeDays Baan a"));
    expect([...dialog().querySelectorAll("button")].find((b) => b.textContent === "fullTag")!.disabled).toBe(true);
  });

  it("show the house's own booked nights in words as well as colour, to look at only", () => {
    show([house("a")], { blockedDates: [{ id: "b1", room_id: "a", date: "2026-12-20" } as BlockedDate] });
    page.click(page.button("viewDetails Baan a"));
    const grid = dialog().querySelector("[role=grid]")!;
    expect(grid.querySelectorAll("[role=gridcell]").length).toBeGreaterThan(27);
    expect(grid.querySelectorAll("button")).toHaveLength(0);
    const full = [...grid.querySelectorAll("[role=gridcell]")].filter((c) => c.getAttribute("aria-label")?.endsWith(", dayFull"));
    expect(full.map((c) => c.textContent)).toEqual(["20"]);
    expect(full[0].innerHTML).toContain("line-through");
  });
});

describe("the guest AI assistant's 'choose this house'", () => {
  const choose = (roomId: string) => act(() => void document.dispatchEvent(new CustomEvent("choose-house", { detail: { roomId } })));

  it("chooses the house as its row does and opens its options; again, it opens the same unit", () => {
    show([house("a"), house("b")]);
    page.stay(...STAY);
    choose("b");
    expect(page.cart.lines.map((l) => l.roomId)).toEqual(["b"]);
    expect(summaries("b")[0].getAttribute("aria-expanded")).toBe("true");
    page.click(summaries("b")[0]);
    choose("b");
    expect(page.cart.lines).toHaveLength(1);
    expect(summaries("b")[0].getAttribute("aria-expanded")).toBe("true");
  });

  it("refuses a house that is not free, and ignores an unknown one or one before dates", () => {
    show([house("a"), house("b")], { bookedRanges: [booked("b", "2026-12-20", "2026-12-22")] });
    choose("a");
    expect(page.cart.lines).toEqual([]);
    page.stay(...STAY);
    choose("zzz");
    choose("b");
    expect(page.cart.lines).toEqual([]);
    expect(toast.error).toHaveBeenCalledWith("roomUnavailableToast");
  });
});
