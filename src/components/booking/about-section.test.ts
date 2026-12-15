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

  // Critique 2026-12-15: a dialog for a few more rows, where every other "more" on the page opens in place.
  it("opens the whole list in place, and closes it again", () => {
    render(amenities(8));
    const rows = () => [...container.querySelectorAll("#amenities .grid > div")];
    expect(rows()).toHaveLength(6);

    act(() => showAll()!.click());
    expect(rows()).toHaveLength(8);
    expect(rows().some((r) => r.className.includes("max-md:hidden"))).toBe(false);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    const toggle = container.querySelector("#amenities button")!;
    expect(toggle.textContent).toBe("showLess");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelector(`#${toggle.getAttribute("aria-controls")}`)).toBe(container.querySelector("#amenities .grid"));

    act(() => (toggle as HTMLButtonElement).click());
    expect(rows()).toHaveLength(6);
    expect(showAll()!.getAttribute("aria-expanded")).toBe("false");
  });

  // Owner 2026-12-13: each list is a section of its own; since 2026-12-15 it is fine print: the smaller heading, no "0N" mark.
  it("is its own fine-print section with a heading, and renders nothing when empty", () => {
    render(amenities(2));
    expect(container.querySelector("section#amenities h2")?.textContent).toBe("amenities");
    expect(container.querySelector("section#amenities h2")?.className).toContain("text-2xl");
    expect(container.querySelector('[class*="counter-increment"]')).toBeNull();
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
  const about = (props: { location?: string; hasMap?: boolean } = {}) =>
    act(() => root.render(createElement(AboutSection, { description: "<p>Hello</p>", maxGuests: 4, location: "", hasMap: false, ...props })));

  // Critique 2026-12-15 (F26): the description was serif at 20-24px; DESIGN.md keeps the serif for names, headings and
  // prices. Owner: the sans, a step above body so it still opens the page.
  it("sets the description in the reading sans, as a lead", () => {
    about();
    const body = [...container.querySelectorAll("div")].find((d) => d.innerHTML === "<p>Hello</p>")!;
    expect(body.className).not.toContain("font-serif");
    expect(body.className).toMatch(/\btext-lg\b.*\bmd:text-xl\b/);
  });

  it("no longer holds the amenities or rules", () => {
    about();
    expect(container.querySelector("#amenities, #rules, h3")).toBeNull();
  });

  // Critique 2026-12-15: "where" first appeared under the map, about 64% down a phone page.
  it("says where the place is beside the capacity, with a link down to the map when there is one", () => {
    about({ location: "บ้านม่อนเงาะ จ.เชียงใหม่", hasMap: true });
    expect(container.textContent).toContain("upToGuests");
    expect(container.textContent).toContain("บ้านม่อนเงาะ จ.เชียงใหม่");
    expect(container.querySelector('a[href="#location"]')?.textContent).toBe("mapTitle");

    about({ location: "บ้านม่อนเงาะ จ.เชียงใหม่", hasMap: false });
    expect(container.textContent).toContain("บ้านม่อนเงาะ จ.เชียงใหม่");
    expect(container.querySelector('a[href="#location"]')).toBeNull();
  });

  it("leaves the place out when the host gave no address, and keeps the capacity a plain line", () => {
    about({ location: "  " });
    expect(container.querySelector("svg.lucide-map-pin")).toBeNull();
    expect(container.querySelector(".rounded-full.border")).toBeNull();
  });
});
