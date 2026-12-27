// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { FilterChips } from "./filter-chips";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => vi.restoreAllMocks());

// Back from a booking returned to "At checkout" with that chip out of sight on a phone.
it("scrolls the chosen filter into view, and leaves the row alone when it already is", async () => {
  // A 375px row over 120px chips, laid out from wherever the row is scrolled to.
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    if (this.tagName !== "BUTTON") return new DOMRect(0, 0, 375, 48);
    return new DOMRect([...this.parentElement!.children].indexOf(this) * 120 - this.parentElement!.scrollLeft, 0, 120, 44);
  });
  const container = document.createElement("div");
  const root = createRoot(container);
  const options = ["a", "b", "c", "d", "e", "f"].map((value) => ({ value, label: value }));
  const show = (value: string) => act(async () => root.render(createElement(FilterChips<string>, { label: "Show", options, value, onChange: () => {} })));

  await show("f");
  const row = container.firstElementChild as HTMLElement;
  expect(row.scrollLeft).toBe(361); // 6 × 120 + 16 − 375
  await show("e");
  expect(row.scrollLeft).toBe(361);
  await show("b");
  expect(row.scrollLeft).toBe(104); // 120 − 16
  act(() => root.unmount());
});
