// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RoomLightbox } from "@/components/booking/room-lightbox";

vi.mock("next-intl", async () => (await import("../../../test/helpers/booking-cart")).intlKeys());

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

// The lightbox renders in a portal (a Radix dialog), so its parts live under document.body.
let onClose = vi.fn();
const render = (images: string[]) => {
  onClose = vi.fn();
  act(() => root.render(createElement(RoomLightbox, { images, name: "Baan", startIndex: 0, onClose })));
};
const lightbox = () => document.querySelector("[role=dialog]") as HTMLElement;
const thumbs = () => [...document.body.querySelectorAll("button[aria-current]")] as HTMLButtonElement[];

describe("RoomLightbox thumbnails", () => {
  it("shows one thumbnail per photo and jumps to the tapped one", () => {
    render(photos(4));
    expect(thumbs()).toHaveLength(4);
    expect(thumbs()[0].getAttribute("aria-current")).toBe("true");
    expect(thumbs()[2].getAttribute("aria-label")).toBe("goToPhoto:3");
    // The gallery's localized alt, not a hard-coded English "photo N".
    expect(lightbox().querySelector("img:not([alt=''])")?.getAttribute("alt")).toBe("photoAlt:Baan,1");

    act(() => thumbs()[2].click());
    expect(lightbox().textContent).toContain("3 / 4");
    expect(thumbs()[2].getAttribute("aria-current")).toBe("true");
    expect(thumbs()[0].getAttribute("aria-current")).toBe("false");
  });

  it("shows no strip for a single photo", () => {
    render(photos(1));
    expect(thumbs()).toHaveLength(0);
  });

  it("names its icon-only controls", () => {
    render(photos(3));
    const labels = [...lightbox().querySelectorAll("button")].map((b) => b.getAttribute("aria-label") ?? b.textContent?.trim());
    expect(labels).toEqual(expect.arrayContaining(["close", "prevPhoto", "nextPhoto"]));
    // Every button has a name: the icon ones by label, the thumbnails by "goToPhoto".
    expect(labels.every(Boolean)).toBe(true);
  });

  it("is a named dialog that Esc closes, with focus inside it", () => {
    render(photos(3));
    expect(lightbox().getAttribute("aria-labelledby")).toBeTruthy();
    expect(document.getElementById(lightbox().getAttribute("aria-labelledby")!)?.textContent).toBe("Baan");
    expect(lightbox().contains(document.activeElement)).toBe(true);
    act(() => {
      document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
