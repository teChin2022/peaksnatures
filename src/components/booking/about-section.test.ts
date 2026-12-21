// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AmenityStrip, RulesCard } from "@/components/booking/about-section";

const intl = vi.hoisted(() => ({ locale: "th" }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key, useLocale: () => intl.locale }));

// Tells React this is a test renderer, so act() flushes effects without warning.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  intl.locale = "th";
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const items = (count: number) => Array.from({ length: count }, (_, i) => `Item ${i + 1}`);
const amenities = (labels: string[]) => act(() => root.render(createElement(AmenityStrip, { labels })));
const rules = (labels: string[]) => act(() => root.render(createElement(RulesCard, { labels })));
const rows = () => container.querySelectorAll("li");
const toggle = () => container.querySelector<HTMLButtonElement>("button[aria-expanded]");

describe.each([
  ["AmenityStrip", amenities, "amenities", 6],
  ["RulesCard", rules, "rules", 5],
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

  // Critique 2026-12-15: a dialog for a few more rows, where every other "more" on the page opens in place.
  it("opens the whole list in place, and closes it again", () => {
    render(items(visible + 2));
    expect(rows()).toHaveLength(visible);
    expect(toggle()!.textContent).toBe("showAll");

    act(() => toggle()!.click());
    expect(rows()).toHaveLength(visible + 2);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(toggle()!.textContent).toBe("showLess");
    expect(toggle()!.getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelector(`#${toggle()!.getAttribute("aria-controls")}`)).toBe(container.querySelector("ul"));

    act(() => toggle()!.click());
    expect(rows()).toHaveLength(visible);
    expect(toggle()!.getAttribute("aria-expanded")).toBe("false");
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

// Owner, 2026-12-21: the rules left the map's side for a full-width card under the amenities; one column left it empty.
it("flows the rules into two columns from sm and three from lg", () => {
  rules(items(5));
  expect(container.querySelector("ul")!.className).toMatch(/\bsm:grid-cols-2\b.*\blg:grid-cols-3\b/);
});
