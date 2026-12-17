// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LandingContent } from "@/components/landing/landing-content";
import { withIntl } from "../../../test/helpers/intl";

// Tells React this is a test renderer, so act() flushes effects without warning.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const base = {
  hero_image_url: null,
  gallery: [],
  min_price: 1200,
  price_from: false,
  max_guests: 4,
  house_count: 1,
  review_count: 0,
  average_rating: 0,
  is_host_verified: false,
};
const homestays = [
  { ...base, slug: "ing-khoa", name: "อิงเขา แคมปิ้ง", location: "อ.แม่แตง จ.เชียงใหม่", tagline: "ทะเลหมอก" },
  { ...base, slug: "doi-view", name: "ดอยวิว", location: "อ.จอมทอง จ.เชียงใหม่", tagline: null },
  { ...base, slug: "nan-river", name: "ริมน่าน", location: "อ.เมือง จ.น่าน", tagline: "ริมแม่น้ำ" },
];

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(withIntl(createElement(LandingContent, { homestays, stats: [] }))));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

// initialQuery only seeds the state, so a different one needs a fresh mount.
const mount = (props: Partial<Parameters<typeof LandingContent>[0]>, list = homestays) => {
  act(() => root.unmount());
  root = createRoot(container);
  act(() => root.render(withIntl(createElement(LandingContent, { homestays: list, stats: [], ...props }))));
};

const input = () => container.querySelector<HTMLInputElement>("#landing-search")!;
const liveText = () => container.querySelector('[aria-live="polite"]')?.textContent ?? "";
const buttonByText = (text: string) =>
  [...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === text);
// Each card renders twice (phone swipe row and desktop grid), so count distinct links.
const shownSlugs = () =>
  [...new Set([...container.querySelectorAll("#unique-homestays a[href]")].map((a) => a.getAttribute("href")))];

async function search(value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input(), value);
    input().dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => container.querySelector("form")!.requestSubmit());
}

describe("landing search", () => {
  it("is a labelled search form with a named submit button", () => {
    expect(container.querySelector('form[role="search"]')).toBeTruthy();
    expect(container.querySelector('label[for="landing-search"]')?.textContent).toBe("สถานที่");
    expect(input().getAttribute("enterkeyhint")).toBe("search");
    expect(container.querySelector('button[type="submit"]')?.getAttribute("aria-label")).toBe("ค้นหา");
  });

  it("trims the query, echoes it with a count and scrolls to the list", async () => {
    await search("  เชียงใหม่  ");
    expect(shownSlugs()).toEqual(["/ing-khoa", "/doi-view"]);
    expect(liveText()).toBe("พบ 2 แห่งสำหรับ “เชียงใหม่”");
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
  });

  it("matches the tagline too", async () => {
    await search("ทะเลหมอก");
    expect(shownSlugs()).toEqual(["/ing-khoa"]);
  });

  it("clears from the result line: all homestays back, box emptied, focus on the list heading", async () => {
    await search("น่าน");
    expect(shownSlugs()).toEqual(["/nan-river"]);
    await act(async () => buttonByText("ล้างการค้นหา")!.click());
    expect(shownSlugs()).toHaveLength(3);
    expect(input().value).toBe("");
    expect(liveText()).toBe("");
    expect(document.activeElement?.tagName).toBe("H2");
  });

  it("offers one way back from no results, and still announces the zero count", async () => {
    await search("ภูเก็ต");
    expect(shownSlugs()).toEqual([]);
    expect(container.textContent).toContain("ไม่พบที่พักที่ตรงกับ “ภูเก็ต”");
    // One message, one action: the result line goes screen-reader-only and its clear link goes away.
    expect(liveText()).toBe("พบ 0 แห่งสำหรับ “ภูเก็ต”");
    expect(container.querySelector('[aria-live="polite"]')!.className).toContain("sr-only");
    expect(buttonByText("ล้างการค้นหา")).toBeUndefined();
    // DESIGN.md: no rounded-3xl or dashed panels on guest pages.
    expect(container.innerHTML).not.toMatch(/rounded-3xl|border-dashed/);
    await act(async () => buttonByText("ดูที่พักทั้งหมด")!.click());
    expect(shownSlugs()).toHaveLength(3);
    expect(input().value).toBe("");
  });

  it("pluralises the result line in English", async () => {
    act(() => root.render(withIntl(createElement(LandingContent, { homestays, stats: [] }), "en")));
    await search("เชียงใหม่");
    expect(liveText()).toBe("2 places for “เชียงใหม่”");
    await search("น่าน");
    expect(liveText()).toBe("1 place for “น่าน”");
  });

  it("shows everything for a blank search", async () => {
    await search("   ");
    expect(shownSlugs()).toHaveLength(3);
    expect(liveText()).toBe("");
  });

  // Critique 2026-12-17 F7: on a phone the keyboard stayed up over the results after Search.
  it("moves focus off the box to the list heading on search, so the keyboard closes", async () => {
    input().focus();
    expect(document.activeElement).toBe(input());
    await search("น่าน");
    expect(document.activeElement?.tagName).toBe("H2");
  });

  // F18: the list follows the typing after a pause; only Enter scrolls.
  it("filters while typing, after a pause, without scrolling", async () => {
    vi.useFakeTimers();
    try {
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input(), "น่าน");
        input().dispatchEvent(new Event("input", { bubbles: true }));
      });
      expect(shownSlugs()).toHaveLength(3); // not yet: Thai input composes in steps
      await act(async () => vi.advanceTimersByTime(300));
      expect(shownSlugs()).toEqual(["/nan-river"]);
      expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  // F15: a shared link or Back from a homestay page keeps the search.
  it("keeps the search in ?q= without adding a history entry, and drops it on clear", async () => {
    const before = window.history.length;
    await search("น่าน");
    expect(new URL(window.location.href).searchParams.get("q")).toBe("น่าน");
    expect(window.history.length).toBe(before);
    await act(async () => buttonByText("ล้างการค้นหา")!.click());
    expect(new URL(window.location.href).searchParams.has("q")).toBe(false);
  });

  it("opens already filtered from ?q=", () => {
    mount({ initialQuery: "น่าน" });
    expect(input().value).toBe("น่าน");
    expect(shownSlugs()).toEqual(["/nan-river"]);
    expect(liveText()).toBe("พบ 1 แห่งสำหรับ “น่าน”");
  });

  // F6 (owner: tappable places inside the no-match panel only): the places hosts wrote, once each, at most six.
  it("offers the places that have homestays when nothing matches, and a tap searches there", async () => {
    await search("ภูเก็ต");
    expect(container.textContent).toContain("มีที่พักใน:");
    const chips = [...container.querySelectorAll("button")].filter((b) => b.className.includes("min-h-11") && b.textContent !== "ดูที่พักทั้งหมด");
    expect(chips.map((b) => b.textContent)).toEqual(["อ.แม่แตง จ.เชียงใหม่", "อ.จอมทอง จ.เชียงใหม่", "อ.เมือง จ.น่าน"]);
    await act(async () => chips[2].click());
    expect(input().value).toBe("อ.เมือง จ.น่าน");
    expect(shownSlugs()).toEqual(["/nan-river"]);
    expect(document.activeElement?.tagName).toBe("H2");
  });

  it("shows no places on a normal result, and caps them at six without repeats", async () => {
    await search("น่าน");
    expect(container.textContent).not.toContain("มีที่พักใน:");
    const many = Array.from({ length: 9 }, (_, i) => ({ ...homestays[0], slug: `h${i}`, name: `ที่พัก ${i}`, location: `จ.เมือง ${i % 8}` }));
    mount({ initialQuery: "ภูเก็ต" }, many);
    const chips = [...container.querySelectorAll("button")].filter((b) => b.className.includes("min-h-11") && b.textContent !== "ดูที่พักทั้งหมด");
    expect(chips.map((b) => b.textContent)).toEqual(["จ.เมือง 0", "จ.เมือง 1", "จ.เมือง 2", "จ.เมือง 3", "จ.เมือง 4", "จ.เมือง 5"]);
  });
});
