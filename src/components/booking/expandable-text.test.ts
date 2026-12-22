// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExpandableText } from "@/components/booking/expandable-text";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));

// Tells React this is a test renderer, so act() flushes effects without warning.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// happy-dom does no layout: each test sets the sizes and fires the observer itself.
let fireResize = () => {};
class FakeResizeObserver {
  callback: ResizeObserverCallback;
  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
  }
  observe() {
    fireResize = () => this.callback([], this as unknown as ResizeObserver);
  }
  disconnect() {
    fireResize = () => {};
  }
}

// From lg (owner, 2026-12-22) "more" opens a dialog; below it, in place. happy-dom is 1024px wide, so each test says which.
const screen = (lg: boolean) => vi.stubGlobal("matchMedia", (query: string) => ({ matches: lg && query === "(min-width: 1024px)" }));
const dialog = () => document.querySelector('[role="dialog"]');

function layout(scrollHeight: number, clientHeight: number) {
  vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(scrollHeight);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(clientHeight);
  act(() => fireResize());
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  screen(false);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root.render(createElement(ExpandableText, { html: "<p>ตื่นมากับทะเลหมอก</p>", title: "เกี่ยวกับที่พัก", clampClassName: "line-clamp-4" })),
  );
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const toggle = () => container.querySelector("button");
const clamped = () => container.querySelector(".line-clamp-4") !== null;

describe("ExpandableText", () => {
  it("shows the text, with no toggle while it fits", () => {
    layout(96, 96);
    expect(container.textContent).toContain("ตื่นมากับทะเลหมอก");
    expect(toggle()).toBeNull();
  });

  it("opens the rest in place below lg once the text is cut, with no dialog", () => {
    layout(200, 96);
    expect(toggle()?.textContent).toBe("readMore");
    act(() => toggle()!.click());
    expect(clamped()).toBe(false);
    expect(toggle()?.textContent).toBe("showLess");
    expect(toggle()?.getAttribute("aria-expanded")).toBe("true");
    expect(dialog()).toBeNull();
  });

  it("opens the whole text in a titled dialog from lg, and leaves the page's own cut", () => {
    screen(true);
    layout(200, 96);
    act(() => toggle()!.click());
    expect(dialog()!.querySelector("h2")!.textContent).toBe("เกี่ยวกับที่พัก");
    expect(dialog()!.textContent).toContain("ตื่นมากับทะเลหมอก");
    expect(clamped()).toBe(true);
    expect(toggle()?.textContent).toBe("readMore");
  });

  it("closes in place when the screen widened past lg while the text was open", () => {
    layout(200, 96);
    act(() => toggle()!.click());
    screen(true);
    act(() => toggle()!.click());
    expect(clamped()).toBe(true);
    expect(dialog()).toBeNull();
  });

  it("keeps the toggle while open, though nothing overflows then, and closes again", () => {
    layout(200, 96);
    act(() => toggle()!.click());
    layout(200, 200);
    expect(toggle()?.textContent).toBe("showLess");
    act(() => toggle()!.click());
    expect(clamped()).toBe(true);
    expect(toggle()?.textContent).toBe("readMore");
  });

  it("fades into the section's own background", () => {
    layout(200, 96);
    expect(container.querySelector(".from-mist")).not.toBeNull();
    act(() =>
      root.render(
        createElement(ExpandableText, {
          html: "<p>x</p>",
          title: "x",
          clampClassName: "line-clamp-4",
          fadeClassName: "from-white via-white/80",
        }),
      ),
    );
    layout(200, 96);
    expect(container.querySelector(".from-white")).not.toBeNull();
    expect(container.querySelector(".from-mist")).toBeNull();
  });
});
