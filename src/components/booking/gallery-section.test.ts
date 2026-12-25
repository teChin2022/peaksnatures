// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LandingGallery, PhotoViewer } from "@/components/booking/gallery-section";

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

// The phone row starts at the second photo, so its second tile is the third.
describe.each<[Part, number]>([["mosaic", 2], ["carousel", 2], ["thumbs", 3]])("LandingGallery %s", (part, second) => {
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
    expect(viewer()!.textContent).toContain(`${second} / 6`);

    press("ArrowRight");
    expect(viewer()!.textContent).toContain(`${second + 1} / 6`);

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
  const srcs = () => [...container.querySelectorAll("img")].map((i) => i.getAttribute("src")!.match(/photo-\d+/)![0]);

  it("shows the three photos after the carousel's first, and nothing when they can't fill the row", () => {
    render(photos(3), "thumbs");
    expect(container.innerHTML).toBe("");
    render(photos(4), "thumbs");
    expect(srcs()).toEqual(["photo-2", "photo-3", "photo-4"]);
    expect(container.textContent).toBe("");
  });

  it("counts the photos not shown on the last tile, which opens the viewer there", () => {
    render(photos(26), "thumbs");
    expect(srcs()).toHaveLength(3);
    expect(buttons().map((b) => b.textContent)).toEqual(["", "", "+photoCount(22)"]);
    act(() => buttons()[2].click());
    expect(viewer()!.textContent).toContain("4 / 26");
  });
});

describe("PhotoViewer", () => {
  const onIndexChange = vi.fn();
  const open = (count: number, index = 0) => {
    onIndexChange.mockClear();
    act(() =>
      root.render(
        createElement(PhotoViewer, { images: photos(count), index, onIndexChange, title: "Baan", description: "all", photoAlt: (i: number) => `photo ${i + 1}` }),
      ),
    );
  };
  const thumbs = () => [...viewer()!.querySelectorAll<HTMLButtonElement>("button[aria-current]")];

  it("marks the current photo in the strip and goes to the tapped one", () => {
    open(4, 1);
    expect(thumbs().map((b) => b.getAttribute("aria-current"))).toEqual(["false", "true", "false", "false"]);
    expect(viewer()!.querySelector("img:not([alt=''])")!.getAttribute("alt")).toBe("photo 2");
    act(() => thumbs()[2].click());
    expect(onIndexChange).toHaveBeenLastCalledWith(2);
  });

  // The strip used to lie on the photo and hide its bottom edge.
  it("keeps the strip and the arrows out of the photo's own area", () => {
    open(4);
    const stage = viewer()!.querySelector("img:not([alt=''])")!.parentElement!;
    expect(stage.querySelectorAll("button")).toHaveLength(0);
  });

  it("goes round from the first photo to the last", () => {
    open(3);
    act(() => viewer()!.querySelector<HTMLButtonElement>('[aria-label="prevPhoto"]')!.click());
    expect(onIndexChange).toHaveBeenLastCalledWith(2);
  });

  it("turns the photo on a swipe over it, not on a swipe along the strip", () => {
    open(3);
    const swipe = (el: Element) => {
      const touch = (type: string, x: number) => {
        const e = new Event(type, { bubbles: true });
        Object.assign(e, { touches: [{ clientX: x, clientY: 0 }], changedTouches: [{ clientX: x, clientY: 0 }] });
        el.dispatchEvent(e);
      };
      act(() => {
        touch("touchstart", 200);
        touch("touchend", 50);
      });
    };
    swipe(thumbs()[0]);
    expect(onIndexChange).not.toHaveBeenCalled();
    swipe(viewer()!.querySelector("img:not([alt=''])")!);
    expect(onIndexChange).toHaveBeenLastCalledWith(1);
  });

  it("closes from the empty space around the photo, not from the photo", () => {
    open(3);
    const photo = viewer()!.querySelector<HTMLElement>("img:not([alt=''])")!;
    act(() => photo.click());
    expect(onIndexChange).not.toHaveBeenCalled();
    act(() => photo.parentElement!.click());
    expect(onIndexChange).toHaveBeenLastCalledWith(null);
  });

  it("shows one photo without a strip, arrows or a count", () => {
    open(1);
    expect(thumbs()).toHaveLength(0);
    expect([...viewer()!.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"))).toEqual(["close"]);
  });

  it("is a named dialog with focus inside, whose every button has a name", () => {
    open(3);
    expect(document.getElementById(viewer()!.getAttribute("aria-labelledby")!)?.textContent).toBe("Baan");
    expect(viewer()!.contains(document.activeElement)).toBe(true);
    expect([...viewer()!.querySelectorAll("button")].every((b) => b.getAttribute("aria-label"))).toBe(true);
  });
});
