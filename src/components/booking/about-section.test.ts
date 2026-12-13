// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AboutSection } from "@/components/booking/about-section";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));

// Tells React this is a test renderer, so act() flushes effects without warning.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// happy-dom does no layout; the description's cut is covered in expandable-text.test.ts.
class FakeResizeObserver {
  observe() {}
  disconnect() {}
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
});

const amenities = (count: number) => Array.from({ length: count }, (_, i) => `Amenity ${i + 1}`);
const render = (list: string[]) =>
  act(() => root.render(createElement(AboutSection, { description: "<p>Hello</p>", amenities: list, maxGuests: 4 })));
const showAll = () => [...container.querySelectorAll("button")].find((b) => b.textContent === "showAll");

describe("AboutSection amenities", () => {
  it("offers the whole list once phones would cut it, past six", () => {
    render(amenities(8));
    expect(showAll()).toBeDefined();
  });

  it("needs no 'show all' for a short list", () => {
    render(amenities(4));
    expect(showAll()).toBeUndefined();
  });

  // Critique 2026-12-13: on phones six amenities and six rules stood between the guest and the houses.
  it("shows four rows on phones and six from md, with 'show all' only where rows are hidden", () => {
    render(amenities(6));
    const rows = [...container.querySelectorAll("#amenities .grid > div")];
    expect(rows).toHaveLength(6);
    expect(rows.map((r) => r.className.includes("max-md:hidden"))).toEqual([false, false, false, false, true, true]);
    expect(showAll()!.parentElement!.className).toContain("md:hidden");

    render(amenities(8));
    expect(showAll()!.parentElement!.className).not.toContain("md:hidden");
  });

  it("puts house rules in one column on phones", () => {
    act(() =>
      root.render(createElement(AboutSection, { description: "<p>Hello</p>", amenities: [], maxGuests: 4, prohibitions: ["ห้ามนำสัตว์เลี้ยงเข้ามาในที่พัก"] })),
    );
    const list = container.querySelector("h3 + div")!;
    expect(list.className).toContain("grid-cols-1");
    expect(list.className).toContain("sm:grid-cols-2");
  });

  it("opens every amenity in a dialog", () => {
    render(amenities(8));
    act(() => showAll()!.click());
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Amenity 8");
  });
});
