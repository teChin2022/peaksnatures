// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AmenityStrip, RulesStrip } from "@/components/booking/about-section";

const intl = vi.hoisted(() => ({ locale: "th" }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key, useLocale: () => intl.locale }));

// Tells React this is a test renderer, so act() flushes effects without warning.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// From lg (owner, 2026-12-22) "more" opens a dialog; below it, in place. happy-dom is 1024px wide, so each test says which.
const screen = (lg: boolean) => vi.stubGlobal("matchMedia", (query: string) => ({ matches: lg && query === "(min-width: 1024px)" }));
const dialog = () => document.querySelector('[role="dialog"]');

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  intl.locale = "th";
  screen(false);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const items = (count: number) => Array.from({ length: count }, (_, i) => `Item ${i + 1}`);
const amenities = (labels: string[]) => act(() => root.render(createElement(AmenityStrip, { labels })));
const rules = (labels: string[]) => act(() => root.render(createElement(RulesStrip, { labels })));
const rows = () => container.querySelectorAll("li");
const toggle = () => container.querySelector<HTMLButtonElement>("button[aria-expanded]");

describe.each([
  ["AmenityStrip", amenities, "amenities", 6],
  ["RulesStrip", rules, "rules", 5],
] as const)("%s", (_, render, id, visible) => {
  it("is its own section with a heading, and renders nothing when empty", () => {
    render(items(2));
    expect(container.querySelector(`section#${id} h2`)!.textContent).toBe(id);
    render([]);
    expect(container.innerHTML).toBe("");
  });

  it(`needs no 'show all' up to ${visible}`, () => {
    render(items(visible));
    expect(rows()).toHaveLength(visible);
    expect(toggle()).toBeNull();
  });

  it("opens the whole list in place below lg, and closes it again", () => {
    render(items(visible + 2));
    expect(rows()).toHaveLength(visible);
    expect(toggle()!.textContent).toBe("showAll");

    act(() => toggle()!.click());
    expect(rows()).toHaveLength(visible + 2);
    expect(dialog()).toBeNull();
    expect(toggle()!.textContent).toBe("showLess");
    expect(toggle()!.getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelector(`#${toggle()!.getAttribute("aria-controls")}`)).toBe(container.querySelector("ul"));

    act(() => toggle()!.click());
    expect(rows()).toHaveLength(visible);
    expect(toggle()!.getAttribute("aria-expanded")).toBe("false");
  });

  // One rule for every "more" on the page (critique 2026-12-15), a dialog from lg since 2026-12-22 (owner).
  it("opens the whole list in a titled dialog from lg, and leaves the strip one row", () => {
    screen(true);
    render(items(visible + 2));
    act(() => toggle()!.click());
    expect(dialog()!.querySelector("h2")!.textContent).toBe(id);
    expect(dialog()!.querySelectorAll("li svg")).toHaveLength(visible + 2);
    expect(rows()).toHaveLength(visible);
  });

  // The presets' English gloss ("ไวไฟ (WiFi)") wrapped the Thai page's two-column grid (critique 2026-12-15).
  it("drops the English gloss on the Thai page only, and keeps the icon it picked", () => {
    const labels = ["ไวไฟ (WiFi)", "ที่จอดรถ (2 คัน)"];
    render(labels);
    expect([...rows()].map((r) => r.textContent)).toEqual(["ไวไฟ", "ที่จอดรถ (2 คัน)"]);
    expect(rows()[0].querySelector("svg")).not.toBeNull();
    intl.locale = "en";
    render([...labels]);
    expect([...rows()].map((r) => r.textContent)).toEqual(labels);
  });
});

// The comp: one row from lg, two columns on phones.
it("lays the amenities in two columns on phones and one row from lg", () => {
  amenities(items(3));
  expect(container.querySelector("ul")!.className).toMatch(/\bgrid-cols-2\b.*\blg:flex\b/);
});

// Owner, 2026-12-21: the rules under the amenities, in the amenities' strip: same band, heading, row and items.
it("gives the rules the amenities' strip", () => {
  // Classes minus lucide's icon name (lucide-bed-double, lucide-scroll-text): the icons differ, the look doesn't.
  const look = () => ["section", "section > div", "section > div > svg", "h2", "ul", "li", "li svg"].map((sel) => container.querySelector(sel)?.getAttribute("class")?.replace(/\blucide-[\w-]+/g, ""));
  amenities(items(3));
  const strip = look();
  rules(items(3));
  expect(look()).toEqual(strip);
  expect(strip.every(Boolean)).toBe(true);
});

// Owner, 2026-12-22: one list for the whole place. The page can't tell which house has what, so it never says "in every house".
it("says the amenities may differ by house only when there are several", () => {
  amenities(items(3));
  expect(container.textContent).not.toContain("amenitiesMayDiffer");
  act(() => root.render(createElement(AmenityStrip, { labels: items(3), severalHouses: true })));
  expect(container.querySelector("h2 + p")!.textContent).toBe("amenitiesMayDiffer");
});
