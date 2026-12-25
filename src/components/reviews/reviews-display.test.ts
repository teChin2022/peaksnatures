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

const render = (reviews: ReviewWithProvince[], categoryAverages: Record<string, number> = {}) =>
  act(() =>
    root.render(
      createElement(ReviewsDisplay, {
        reviews,
        averageRating: 4.5,
        totalCount: reviews.length,
        categoryAverages,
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

// The summary card quotes one review; its words open the whole review (photos, ratings) in a dialog.
const quote = () => container.querySelector<HTMLButtonElement>("#reviews figure button")!;
const openQuoted = () => act(() => quote().click());

describe("ReviewsDisplay photo viewer", () => {
  it("layers over the review it was opened from, and Escape closes only the viewer", () => {
    render([review({ photos: ["/p1.jpg", "/p2.jpg"] })]);
    openQuoted();
    act(() => dialogs()[0].querySelector("button img")!.closest("button")!.click());

    expect(dialogs()).toHaveLength(2);

    press("Escape");
    expect(dialogs()).toHaveLength(1);
    expect(dialogs()[0].textContent).toContain("Somchai Jaidee");
  });
});

// Redesign 2026-12-20; layout A of the four-card mock (owner, 2026-12-21): the score with its stars, the guests'
// averages, one guest's words with who and when, and every review one tap away.
describe("ReviewsDisplay summary card", () => {
  it("is the page's #reviews card, with the score out of 5 and the count", () => {
    render([review(), review({ id: "review-2", booking_id: "booking-2" })]);
    const card = container.querySelector("article#reviews")!;
    expect(card.querySelector("h2")!.textContent).toBe("fromGuests");
    expect(card.querySelector(".lining-nums")!.textContent).toBe("4.5");
    expect(card.textContent).toContain("2 reviewPlural");
    expect([...card.querySelectorAll("button")].some((b) => b.textContent === "seeAllReviews")).toBe(true);
  });

  // Re-critique 2026-12-16 (F15): screen readers heard "4.1" with no scale (the stars are hidden).
  it("reads the score with its scale, not the bare number", () => {
    render([review()]);
    const summary = container.querySelector(".lining-nums")!;
    expect(summary.getAttribute("aria-hidden")).toBe("true");
    expect(summary.nextElementSibling!.className).toBe("sr-only");
    expect(summary.nextElementSibling!.textContent).toBe("averageOutOf5");
  });

  it("quotes the latest review with words, with whose it is and when, and leaves the quote out with none", () => {
    render([review({ id: "silent", guest_name: "Quiet Guest", comment: null }), review({ id: "review-2", guest_name: "Talking Guest", comment: "Lovely mist." })]);
    expect(container.querySelector("#reviews q")!.textContent).toBe("Lovely mist.");
    expect(container.querySelector("#reviews figcaption")!.textContent).toContain("Talking Guest");
    expect(container.textContent).not.toContain("Quiet Guest");
    render([review({ comment: null })]);
    expect(container.querySelector("#reviews figure")).toBeNull();
    expect(container.textContent).toContain("1 review");
  });

  // Critique 2026-12-15 (F28): the date was created_at's UTC day, so a review written before 07:00 Bangkok showed
  // the day before. The instant must be read on the Bangkok calendar, whatever the process's time zone.
  it("dates the quote by its Bangkok day: 03:30 on 29 March, not the UTC 28th", () => {
    render([review({ created_at: "2026-03-28T20:30:00Z" })]);
    expect(container.querySelector("#reviews figcaption")!.textContent).toContain("29 Mar 2026");
  });

  it("gives the quoted guest's initials and province beside their name, and no province when the booking has none", () => {
    render([review({ guest_name: "Talking Guest", comment: "Lovely mist.", bookings: { guest_province: "bangkok" } })]);
    const caption = container.querySelector("#reviews figcaption")!;
    expect(caption.querySelector('[aria-hidden="true"]')!.textContent).toBe("TG");
    expect(caption.textContent).toContain("Talking GuestBangkok · ");
    render([review({ guest_name: "Talking Guest", comment: "Lovely mist." })]);
    expect(container.querySelector("#reviews figcaption")!.textContent).not.toContain(" · ");
  });

  it("cuts the quote to three lines in the body text colour; its words open the whole review", () => {
    render([review({ rating_environment: 4, would_return: "yes" })]);
    expect(quote().querySelector(".line-clamp-3")).not.toBeNull();
    expect(quote().className).toContain("text-ink ");
    expect(container.querySelector("#reviews")!.textContent).not.toContain("categoryEnvironment");

    openQuoted();
    const full = dialogs()[0].textContent;
    expect(full).toContain("Woke up to a sea of mist.");
    expect(full).toContain("categoryEnvironment");
    expect(full).not.toContain("categoryCleanliness");
    expect(full).toContain("wouldReturnDisplay");
    expect(full).toContain("wouldReturnYes");
  });
});

// Owner, 2026-12-22 (the comp's review photo): the quoted guest's photos sat only inside the opened review.
describe("ReviewsDisplay quoted guest's photos", () => {
  const thumbs = () => [...container.querySelectorAll<HTMLImageElement>("#reviews figure img")];
  it("shows up to four under the quote, and none without photos or without a quote", () => {
    render([review({ photos: ["/p1.jpg", "/p2.jpg", "/p3.jpg", "/p4.jpg", "/p5.jpg"] })]);
    expect(thumbs().map((i) => i.getAttribute("src"))).toEqual(["/p1.jpg", "/p2.jpg", "/p3.jpg", "/p4.jpg"]);
    expect(thumbs()[0].getAttribute("alt")).toBe("photoAlt");
    render([review({ photos: [] })]);
    expect(thumbs()).toHaveLength(0);
    render([review({ comment: null, photos: ["/p1.jpg"] })]);
    expect(thumbs()).toHaveLength(0);
  });

  it("opens the tapped photo in the viewer, which holds every one", () => {
    render([review({ photos: ["/p1.jpg", "/p2.jpg", "/p3.jpg", "/p4.jpg", "/p5.jpg"] })]);
    act(() => thumbs()[1].closest("button")!.click());
    expect(dialogs()).toHaveLength(1);
    expect(dialogs()[0].querySelector("img")!.getAttribute("src")).toContain("p2.jpg");
    expect(dialogs()[0].textContent).toContain("2 / 5");

    // Owner, 2026-12-25: the same viewer as the homestay's photos, with a strip of thumbnails to jump by.
    const strip = () => [...dialogs()[0].querySelectorAll<HTMLButtonElement>("button[aria-current]")];
    expect(strip()).toHaveLength(5);
    act(() => strip()[4].click());
    expect(dialogs()[0].textContent).toContain("5 / 5");
  });
});

// Owner, 2026-12-21: beside the other three cards the summary sat half empty; the guests' averages per category fill it.
describe("ReviewsDisplay category averages", () => {
  const bars = () => [...container.querySelectorAll("#reviews ul > li")];
  it("shows each category a guest rated, with one decimal, and none without ratings", () => {
    render([review()], { environment: 4, cleanliness: 0, service: 3.5, value: 4.3 });
    expect(bars().map((b) => b.textContent)).toEqual(["categoryEnvironment4.0", "categoryService3.5", "categoryValue4.3"]);
    render([review()], { environment: 0, cleanliness: 0, service: 0, value: 0 });
    expect(bars()).toHaveLength(0);
  });

  // §9: filled Pine is the booking action on /[slug].
  it("draws the bars in the star colour, not Pine", () => {
    render([review()], { environment: 4 });
    expect(bars()[0].querySelector(".bg-star")).not.toBeNull();
    expect(container.querySelector("#reviews")!.querySelector('[class*="bg-pine"]')).toBeNull();
  });
});

// The whole review, as the quote and "see all" open it.
describe("ReviewsDisplay full review", () => {
  it("leaves out the rating bars and the would-return line when the guest left them blank", () => {
    render([review()]);
    openQuoted();
    expect(dialogs()[0].textContent).not.toContain("categoryEnvironment");
    expect(dialogs()[0].textContent).not.toContain("wouldReturn");
  });

  it("reads the guest's score with its scale, not the bare number", () => {
    render([review({ rating: 4 })]);
    openQuoted();
    const score = [...dialogs()[0].querySelectorAll("span")].find((s) => s.textContent === "4")!;
    expect(score.getAttribute("aria-hidden")).toBe("true");
    expect(score.parentElement!.querySelector(".sr-only")!.textContent).toBe("ratingOutOf5");
  });

  it("describes review photos in the visitor's language, by whose review they are from", () => {
    render([review({ photos: ["/p1.jpg"] })]);
    openQuoted();
    expect(dialogs()[0].querySelector("button img")!.getAttribute("alt")).toBe("photoAlt");
  });

  it("starts a Thai name's avatar at its consonant", () => {
    render([review({ guest_name: "เตเต้" })]);
    openQuoted();
    expect(dialogs()[0].querySelector("div.rounded-full.bg-mist-2")!.textContent).toBe("ต");
  });

  // Critique 2026-12-15 (F10, F14): Pine is the booking colour, and chips carried a sparkle each. (The rating bars, when
  // the guest left any, have their own Pine fill; this review has none.)
  it("spends no Pine fill on the review and keeps chips plain", () => {
    render([review({ rating: 5, impression_tags: ["view"], comment: "ดีมาก" })]);
    openQuoted();
    const card = dialogs()[0];
    expect(card.querySelector('[class*="bg-pine"]')).toBeNull();
    const chip = [...card.querySelectorAll("span.rounded-full")].find((el) => el.closest("div.flex-wrap.gap-1"));
    expect(chip).toBeDefined();
    expect(chip!.querySelector("svg")).toBeNull();
  });
});
