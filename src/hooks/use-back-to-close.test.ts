// @vitest-environment happy-dom
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useBackToClose } from "@/hooks/use-back-to-close";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Layer({ open, onClose }: { open: boolean; onClose: () => void }) {
  useBackToClose(open, onClose);
  return null;
}

let container: HTMLDivElement;
let root: Root;
let push: ReturnType<typeof vi.spyOn>;
let back: ReturnType<typeof vi.spyOn>;
const closeA = vi.fn();
const closeB = vi.fn();

const render = (a: boolean, b = false) =>
  act(() =>
    root.render(
      createElement(Fragment, null, createElement(Layer, { open: a, onClose: closeA }), createElement(Layer, { open: b, onClose: closeB })),
    ),
  );
const pressBack = () => act(() => window.dispatchEvent(new PopStateEvent("popstate")));

beforeEach(() => {
  push = vi.spyOn(window.history, "pushState").mockImplementation(() => {});
  back = vi.spyOn(window.history, "back").mockImplementation(() => {});
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  closeA.mockReset();
  closeB.mockReset();
});

// Re-critique 2026-12-16 (F7): on a phone, Back with the photo viewer or the reviews open left the homestay page.
describe("useBackToClose", () => {
  it("adds one history entry when a layer opens, with no URL (Next's router then leaves the page alone)", () => {
    render(false);
    expect(push).not.toHaveBeenCalled();
    render(true);
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith(null, "");
  });

  it("closes the layer on Back, and pushes nothing while handling it (that reloads the App Router)", () => {
    render(true);
    pressBack();
    expect(closeA).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledTimes(1);
    render(false);
    expect(back).not.toHaveBeenCalled();
  });

  it("closes only the top layer: a photo over the reviews dialog first, then the dialog", () => {
    render(true);
    render(true, true);
    pressBack();
    expect(closeB).toHaveBeenCalledTimes(1);
    expect(closeA).not.toHaveBeenCalled();
    render(true, false);
    pressBack();
    expect(closeA).toHaveBeenCalledTimes(1);
  });

  it("drops its entry when closed with X or Esc, and that Back closes nothing beneath it", () => {
    render(true);
    render(true, true);
    render(true, false); // closed in the UI
    expect(back).toHaveBeenCalledTimes(1);
    pressBack(); // the popstate history.back() causes
    expect(closeA).not.toHaveBeenCalled();
    pressBack(); // the guest's own Back
    expect(closeA).toHaveBeenCalledTimes(1);
  });

  it("does nothing on Back once every layer is closed, so the next Back leaves the page", () => {
    render(true);
    render(false);
    pressBack(); // the dropped entry
    pressBack();
    expect(closeA).not.toHaveBeenCalled();
  });

  it("leaves history alone when unmounted open (a navigation away must not be undone)", () => {
    render(true);
    act(() => root.render(createElement(Fragment)));
    expect(back).not.toHaveBeenCalled();
    pressBack();
    expect(closeA).not.toHaveBeenCalled();
  });
});
