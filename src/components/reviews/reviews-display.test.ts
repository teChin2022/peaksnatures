// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReviewsDisplay } from "@/components/reviews/reviews-display";
import type { Review } from "@/types/database";
import { getProvinceLabel } from "@/lib/provinces";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key, useLocale: () => "en" }));

// Tells React this is a test renderer, so act() flushes effects without warning.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type ReviewWithProvince = Review & { bookings: { guest_province: string | null } | null };

const review = (over: Partial<ReviewWithProvince> = {}): ReviewWithProvince => ({
  id: "review-1",
  homestay_id: "homestay-1",
  booking_id: "booking-1",
  guest_name: "Somchai Jaidee",
  rating: 5,
  comment: "Woke up to a sea of mist. ".repeat(10),
  topic: null,
  rating_environment: null,
  rating_cleanliness: null,
  rating_service: null,
  rating_value: null,
  photos: [],
  impression_tags: [],
  would_return: null,
  stay_highlight: null,
  created_at: "2026-10-01T10:00:00Z",
  created_by: "guest",
  updated_at: "2026-10-01T10:00:00Z",
  updated_by: "guest",
  bookings: { guest_province: null },
  ...over,
});

// happy-dom does no layout: a test sets the comment's sizes and fires the observer itself.
let fireResize = () => {};
class FakeResizeObserver {
  callback: ResizeObserverCallback;
  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
  }
  observe() {
    fireResize = () => this.callback([], this as unknown as ResizeObserver);
  }
  disconnect() {
    fireResize = () => {};
  }
}

function layout(scrollHeight: number, clientHeight: number) {
  vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(scrollHeight);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(clientHeight);
  act(() => fireResize());
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const render = (reviews: ReviewWithProvince[]) =>
  act(() =>
    root.render(
      createElement(ReviewsDisplay, {
        reviews,
        averageRating: 4.5,
        totalCount: reviews.length,
        categoryAverages: {},
        homestayId: "homestay-1",
      }),
    ),
  );
const readMoreButton = () => [...container.querySelectorAll("button")].find((b) => b.textContent?.startsWith("readMore"));
const dialogs = () => [...document.querySelectorAll('[role="dialog"]')];
const press = (key: string) =>
  act(() => {
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  });

describe("ReviewsDisplay all-reviews modal", () => {
  it("shows each guest's province, paged from /api/reviews (the browser client can't read bookings)", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ reviews: [review({ id: "m1", bookings: { guest_province: "เชียงใหม่" } })], totalCount: 7 }),
    });
    vi.stubGlobal("fetch", fetchMock);
    // Seven reviews: one more than the grid shows, so "see all" appears.
    render(Array.from({ length: 7 }, (_, i) => review({ id: `g${i}` })));

    await act(async () => [...container.querySelectorAll("button")].find((b) => b.textContent === "seeAllReviews")!.click());

    expect(fetchMock).toHaveBeenCalledWith("/api/reviews?homestay_id=homestay-1&page=1&limit=20");
    expect(dialogs()[0].textContent).toContain(getProvinceLabel("เชียงใหม่", "en"));
  });

  // Critique 2026-12-13: a failed load left "showing 0 of 10" and a load-more button, and no word of what happened.
  it("says the reviews did not load and retries, instead of showing none of them", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ reviews: [review({ id: "m1", guest_name: "Retry Guest" })], totalCount: 7 }) });
    vi.stubGlobal("fetch", fetchMock);
    render(Array.from({ length: 7 }, (_, i) => review({ id: `g${i}` })));

    await act(async () => [...container.querySelectorAll("button")].find((b) => b.textContent === "seeAllReviews")!.click());

    const dialog = dialogs()[0];
    expect(dialog.querySelector('[role="alert"]')?.textContent).toBe("loadError");
    expect(dialog.textContent).not.toContain("showingCount");
    expect([...dialog.querySelectorAll("button")].some((b) => b.textContent === "loadMore")).toBe(false);

    await act(async () => [...dialog.querySelectorAll("button")].find((b) => b.textContent === "retry")!.click());

    expect(fetchMock).toHaveBeenLastCalledWith("/api/reviews?homestay_id=homestay-1&page=1&limit=20");
    expect(dialogs()[0].querySelector('[role="alert"]')).toBeNull();
    expect(dialogs()[0].textContent).toContain("Retry Guest");
  });
});

describe("ReviewsDisplay photo viewer", () => {
  it("layers over the review it was opened from, and Escape closes only the viewer", () => {
    render([review({ photos: ["/p1.jpg", "/p2.jpg"] })]);
    layout(91, 68);
    act(() => readMoreButton()!.click());
    act(() => dialogs()[0].querySelector("button img")!.closest("button")!.click());

    expect(dialogs()).toHaveLength(2);

    press("Escape");
    expect(dialogs()).toHaveLength(1);
    expect(dialogs()[0].textContent).toContain("Somchai Jaidee");
  });
});

// Critique 2026-12-13: one review got an 84px "5", a swipe strip with nothing to swipe to, and a third of a
// desktop row. Under 3 reviews the score steps down and the cards fill the row; from 3 the full treatment returns.
describe("ReviewsDisplay with few reviews", () => {
  const score = () => container.querySelector("span.lining-nums")!;
  const cardSlots = () => [...container.querySelectorAll("div.rounded-\\[20px\\].bg-white")].map((card) => card.parentElement!);

  it("shows one review at a modest size: a smaller score, one card at reading width, no swipe strip", () => {
    render([review()]);
    expect(score().className).toContain("text-5xl");
    expect(score().className).not.toContain("md:text-[84px]");
    const [slot] = cardSlots();
    expect(slot.className).not.toContain("w-[85%]");
    expect(slot.parentElement!.className).toContain("max-w-2xl");
    expect(slot.parentElement!.className).not.toContain("overflow-x-auto");
  });

  it("puts two reviews side by side from sm, stacked on phones, with no empty third column", () => {
    render([review(), review({ id: "review-2", booking_id: "booking-2" })]);
    const list = cardSlots()[0].parentElement!;
    expect(list.className).toContain("sm:grid-cols-2");
    expect(list.className).not.toContain("lg:grid-cols-3");
    expect(list.className).not.toContain("overflow-x-auto");
  });

  it("keeps the large score and the phone swipe strip from three reviews", () => {
    render([review(), review({ id: "review-2", booking_id: "booking-2" }), review({ id: "review-3", booking_id: "booking-3" })]);
    expect(score().className).toContain("md:text-[84px]");
    const slots = cardSlots();
    expect(slots).toHaveLength(3);
    expect(slots[0].className).toContain("w-[85%]");
    expect(slots[0].parentElement!.className).toContain("lg:grid-cols-3");
  });
});

describe("ReviewsDisplay cards", () => {
  // "Read more" once needed over 150 characters, but three lines hold about 100 Thai characters on a phone
  // card: a 120-character review was cut with no way to read the rest.
  it("offer read more whenever the comment is cut, however short", () => {
    render([review({ comment: "ตื่นมาเจอทะเลหมอก อากาศเย็นสบาย ".repeat(4) })]);
    layout(91, 68);
    expect(readMoreButton()).toBeDefined();
  });

  // Critique 2026-12-15 (F28): the date was created_at's UTC day, so a review written before 07:00 Bangkok showed
  // the day before. The instant must be read on the Bangkok calendar, whatever the process's time zone.
  it("dates a review by its Bangkok day: 03:30 on 29 March, not the UTC 28th", () => {
    render([review({ created_at: "2026-03-28T20:30:00Z" })]);
    expect(container.textContent).toContain("29 Mar 2026");
    expect(container.textContent).not.toContain("28 Mar 2026");
  });

  // Re-critique 2026-12-16 (F15): screen readers heard "4.1" and a card's "5" with no scale (the stars are hidden).
  it("reads each score with its scale, not the bare number", () => {
    render([review({ rating: 4 })]);
    const card = container.querySelector("div.rounded-\\[20px\\].bg-white")!;
    expect(card.querySelector(".sr-only")?.textContent).toBe("ratingOutOf5");
    const score = [...card.querySelectorAll("span")].find((s) => s.textContent === "4")!;
    expect(score.getAttribute("aria-hidden")).toBe("true");
    // Positioned, so the absolute sr-only text stays in the card, not out past the phone swipe row's edge.
    expect(score.parentElement!.className).toMatch(/\brelative\b/);
    const summary = container.querySelector(".lining-nums")!;
    expect(summary.getAttribute("aria-hidden")).toBe("true");
    // CountUp's own screen-reader figure sits inside the hidden number, so it isn't read twice.
    expect([...summary.parentElement!.children].find((c) => c.classList.contains("sr-only"))?.textContent).toBe("averageOutOf5");
  });

  it("offer no read more when the whole comment fits", () => {
    render([review()]);
    layout(68, 68);
    expect(readMoreButton()).toBeUndefined();
  });

  it("leave out the rating bars and the would-return line when the guest left them blank", () => {
    render([review()]);
    expect(container.textContent).not.toContain("categoryEnvironment");
    expect(container.textContent).not.toContain("wouldReturn");
  });

  // Owner 2026-12-13: the card leads with the guest's words; the bars wait in the full review, one tap away
  // even when the comment fits (a homestay with six reviews or fewer has no "see all").
  it("keep the rating bars off the card and offer them through read more, even when the comment fits", () => {
    render([review({ rating_environment: 4, would_return: "yes" })]);
    layout(68, 68);
    expect(container.textContent).not.toContain("categoryEnvironment");
    expect(container.textContent).not.toContain("wouldReturnDisplay");

    act(() => readMoreButton()!.click());

    const full = dialogs()[0].textContent;
    expect(full).toContain("categoryEnvironment");
    expect(full).not.toContain("categoryCleanliness");
    expect(full).toContain("wouldReturnDisplay");
    expect(full).toContain("wouldReturnYes");
  });

  it("lead with the comment in the body text colour, and are not stretched to the row's tallest card", () => {
    render([review(), review({ id: "review-2", booking_id: "booking-2" }), review({ id: "review-3", booking_id: "booking-3" })]);
    const card = container.querySelector("div.rounded-\\[20px\\].bg-white")!;
    expect(card.className).not.toContain("h-full");
    expect(card.querySelector("p")!.className).toContain("text-ink ");
    expect(card.querySelector("p")!.className).not.toContain("text-ink-2");
    // No lone word on the comment's last line (critique 2026-12-15, F33).
    expect(card.querySelector("p")!.className).toContain("text-pretty");
  });

  it("describe review photos in the visitor's language, by whose review they are from", () => {
    render([review({ photos: ["/p1.jpg"] })]);
    expect(container.querySelector("button img")!.getAttribute("alt")).toBe("photoAlt");
  });

  it("start a Thai name's avatar at its consonant", () => {
    render([review({ guest_name: "เตเต้" })]);
    expect(container.querySelector("div.rounded-full.bg-mist-2")!.textContent).toBe("ต");
  });

  // Critique 2026-12-15 (F10, F14, F15): Pine is the booking colour, chips carried a sparkle each, and "read more" was
  // 12px Thai with an arrow while every other "more" on the page is 15px and underlined.
  it("spend no Pine fill on a card, keep chips plain and use the page's read-more style", () => {
    render([review({ rating: 5, impression_tags: ["view"], comment: "ดีมาก", rating_service: 5 })]);
    const card = container.querySelector("div.rounded-\\[20px\\].bg-white")!;
    expect(card.querySelector('[class*="bg-pine"]')).toBeNull();
    expect(card.querySelector("svg.fill-star")).not.toBeNull();
    const chip = [...card.querySelectorAll("span.rounded-full")].find((el) => el.closest("div.flex-wrap.gap-1"));
    expect(chip).toBeDefined();
    expect(chip!.querySelector("svg")).toBeNull();
    const more = readMoreButton()!;
    expect(more.className).toContain("text-[15px]");
    expect(more.className).toContain("underline");
    expect(more.textContent).toBe("readMore");
  });
});
