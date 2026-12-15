// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AboutSection, ListSection } from "@/components/booking/about-section";

const intl = vi.hoisted(() => ({ locale: "th" }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key, useLocale: () => intl.locale }));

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
  intl.locale = "th";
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
const render = (list: string[], kind: "amenity" | "rule" = "amenity") =>
  act(() => root.render(createElement(ListSection, { kind, labels: list })));
const showAll = () => [...container.querySelectorAll("button")].find((b) => b.textContent === "showAll");

describe("ListSection", () => {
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
    render(["ห้ามนำสัตว์เลี้ยงเข้ามาในที่พัก"], "rule");
    const list = container.querySelector("#rules .grid")!;
    expect(list.className).toContain("grid-cols-1");
    expect(list.className).toContain("sm:grid-cols-2");
  });

  it("opens every amenity in a dialog", () => {
    render(amenities(8));
    act(() => showAll()!.click());
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Amenity 8");
  });

  // Owner 2026-12-13: each list is a numbered section of its own; the header's #amenities link lands on it.
  it("is its own section with a heading, and renders nothing when empty", () => {
    render(amenities(2));
    expect(container.querySelector("section#amenities h2")?.textContent).toBe("amenities");
    render(["ห้ามสูบบุหรี่"], "rule");
    expect(container.querySelector("section#rules h2")?.textContent).toBe("rules");
    render([], "rule");
    expect(container.innerHTML).toBe("");
  });
});

// The presets' English gloss ("ไวไฟ (WiFi)") wrapped the Thai page's two-column grid to two lines (critique 2026-12-15).
describe("ListSection labels", () => {
  const labels = ["ไวไฟ (WiFi)", "ที่จอดรถ (2 คัน)"];
  const shown = () => [...container.querySelectorAll("#amenities span:not([class])")].map((s) => s.textContent);

  it("drops the English gloss on the Thai page and keeps the icon it picked", () => {
    render(labels);
    expect(shown()).toEqual(["ไวไฟ", "ที่จอดรถ (2 คัน)"]);
    expect(container.querySelector("#amenities svg")).not.toBeNull();
  });

  it("keeps the label whole on the English page", () => {
    intl.locale = "en";
    render(labels);
    expect(shown()).toEqual(labels);
  });
});

describe("AboutSection", () => {
  it("no longer holds the amenities or rules", () => {
    act(() => root.render(createElement(AboutSection, { description: "<p>Hello</p>", maxGuests: 4 })));
    expect(container.querySelector("#amenities, #rules, h3")).toBeNull();
  });
});
