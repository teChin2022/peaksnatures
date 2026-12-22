// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LandingGallery } from "@/components/booking/gallery-section";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) => (values && "count" in values ? `${key}(${values.count})` : key),
}));

// Tells React this is a test renderer, so act() flushes effects without warning.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const photos = (count: number) => Array.from({ length: count }, (_, i) => `/photo-${i + 1}.jpg`);

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

type Part = "mosaic" | "carousel" | "thumbs";
const render = (images: string[], part: Part, verified = false) =>
  act(() => root.render(createElement(LandingGallery, { images, name: "Baan", part, verified })));
const viewer = () => document.querySelector('[role="dialog"]');
const buttons = () => [...container.querySelectorAll("button")];
const press = (key: string) =>
  act(() => {
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  });

describe.each<Part>(["mosaic", "carousel", "thumbs"])("LandingGallery %s", (part) => {
  it("renders nothing without photos", () => {
    render([], part);
    expect(container.innerHTML).toBe("");
  });

  it("opens the tapped photo in a labelled viewer that arrow keys page through and Escape closes", () => {
    render(photos(6), part);
    act(() => container.querySelectorAll("img")[1].closest("button")!.click());

    expect(viewer()).not.toBeNull();
    const labels = [...viewer()!.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"));
    expect(labels).toEqual(expect.arrayContaining(["close", "prevPhoto", "nextPhoto"]));
    expect(viewer()!.textContent).toContain("2 / 6");

    press("ArrowRight");
    expect(viewer()!.textContent).toContain("3 / 6");

    press("Escape");
    expect(viewer()).toBeNull();
  });
});

describe("LandingGallery mosaic", () => {
  it("shows five photos and offers every one, counted", () => {
    render(photos(8), "mosaic");
    expect(container.querySelectorAll("img")).toHaveLength(5);
    const all = buttons().find((b) => b.textContent === "showAllCount(8)")!;
    act(() => all.click());
    expect(viewer()!.textContent).toContain("1 / 8");
  });

  // Whole span classes by count: one photo fills the grid, two split it, five take a big tile and four small.
  it("lays out by how many photos there are", () => {
    render(photos(1), "mosaic");
    expect(container.querySelector("button")!.className).toContain("col-span-3 row-span-2");
    expect(buttons().some((b) => b.textContent?.startsWith("showAllCount"))).toBe(false);
    render(photos(5), "mosaic");
    const tiles = buttons().filter((b) => b.querySelector("img"));
    expect(tiles.map((b) => b.className.includes("row-span-2"))).toEqual([true, false, false, false, false]);
  });

  it("loads the first photo first: it is the largest paint from lg", () => {
    render(photos(3), "mosaic");
    const [first, second] = [...container.querySelectorAll("img")];
    expect(first.getAttribute("loading")).not.toBe("lazy");
    expect(second.getAttribute("loading")).toBe("lazy");
  });
});

describe("LandingGallery carousel", () => {
  it("counts every photo on the button that opens them", () => {
    render(photos(9), "carousel");
    expect(container.querySelectorAll("img")).toHaveLength(5);
    expect(buttons().find((b) => b.textContent === "photoCount(9)")).toBeDefined();
  });

  it("badges a verified host only", () => {
    render(photos(2), "carousel");
    expect(container.textContent).not.toContain("verifiedHost");
    render(photos(2), "carousel", true);
    expect(container.textContent).toContain("verifiedHost");
  });

  it("gives the arrows names and hides the dots from screen readers; one photo needs neither", () => {
    render(photos(3), "carousel");
    expect(buttons().map((b) => b.getAttribute("aria-label")).filter(Boolean)).toEqual(["prevPhoto", "nextPhoto"]);
    expect(container.querySelectorAll('[aria-hidden="true"] > span')).toHaveLength(3);
    render(photos(1), "carousel");
    expect(buttons().some((b) => b.getAttribute("aria-label") === "nextPhoto")).toBe(false);
  });
});

describe("LandingGallery thumbs", () => {
  it("shows a strip only with two photos or more, with an arrow past three", () => {
    render(photos(1), "thumbs");
    expect(container.innerHTML).toBe("");
    render(photos(3), "thumbs");
    expect(buttons().some((b) => b.getAttribute("aria-label") === "nextPhoto")).toBe(false);
    render(photos(4), "thumbs");
    expect(buttons().some((b) => b.getAttribute("aria-label") === "nextPhoto")).toBe(true);
  });
});
