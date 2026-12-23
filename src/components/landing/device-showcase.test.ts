// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeviceShowcase } from "@/components/landing/device-showcase";
import { withIntl } from "../../../test/helpers/intl";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Inline, not a utility class: globals.css's unlayered `animation` shorthand beats any Tailwind layer and
// resets the play state, so a class left the screens running after Pause (caught in Chrome, 2026-12-13).
const paused = (img: HTMLImageElement) => img.style.animationPlayState === "paused";
let container: HTMLDivElement;
let root: Root;
let reportVisible: (visible: boolean) => void;

beforeEach(() => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        reportVisible = (visible) => callback([{ isIntersecting: visible }]);
      }
      observe() {}
      disconnect() {}
    },
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(withIntl(createElement(DeviceShowcase))));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const images = () => [...container.querySelectorAll("img")];
const button = () => container.querySelector("button")!;

describe("DeviceShowcase", () => {
  it("shows the same page on a laptop and a phone, both scrolling", () => {
    expect(images().map((img) => img.alt)).toEqual(["ตัวอย่างหน้าจองของโฮมสเตย์บนคอมพิวเตอร์", "หน้าจองเดียวกันบนมือถือ"]);
    for (const img of images()) {
      expect(img.className).toContain("device-scroll");
      expect(paused(img)).toBe(false);
    }
  });

  // The last stop must leave exactly one screen of image (laptop 1280×800, phone 375×812), or the
  // screen shows empty space at the bottom. Guards a re-capture that updates the image but not its stops.
  it("ends each screen on the bottom of its own page", () => {
    const [laptop, phone] = images();
    const lastStop = (img: HTMLImageElement) => -parseFloat(img.style.getPropertyValue("--s2"));
    expect(100 - lastStop(laptop)).toBeCloseTo((800 / 1600) * 100, 2);
    expect(100 - lastStop(phone)).toBeCloseTo((812 / 2702) * 100, 2);
  });

  it("pauses and resumes from the button (WCAG 2.2.2)", () => {
    expect(button().getAttribute("aria-label")).toBe("หยุดการเลื่อนหน้าจอ");
    act(() => button().click());
    expect(button().getAttribute("aria-label")).toBe("เลื่อนหน้าจอต่อ");
    for (const img of images()) expect(paused(img)).toBe(true);
    act(() => button().click());
    for (const img of images()) expect(paused(img)).toBe(false);
  });

  // Critique 2026-12-17: the pause button sat alone under the laptop; it now belongs to the laptop screen.
  it("keeps the pause button on the laptop, not floating below it", () => {
    const bezel = images()[0].parentElement!.parentElement!;
    expect(bezel.contains(button())).toBe(true);
    expect(images()[1].closest(".relative")!.contains(button())).toBe(false);
  });

  it("stops the loop while off screen", () => {
    act(() => reportVisible(false));
    for (const img of images()) expect(paused(img)).toBe(true);
    act(() => reportVisible(true));
    for (const img of images()) expect(paused(img)).toBe(false);
  });
});
