import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SectionHeading, SectionMark } from "@/components/booking/section-mark";

// Critique 2026-12-15: motion wrote its `initial` state into the server HTML, so every landing heading sat below its
// mask until the page hydrated (seconds on a slow phone, for ever without JavaScript). The server HTML is now the final
// state; RevealScope sets only below-the-fold headings back to "pending" after mount (globals.css "rise" and "rule").
describe("SectionHeading", () => {
  it("is in place in the server HTML, and marked for RevealScope's entrance", () => {
    const html = renderToStaticMarkup(createElement(SectionHeading, null, "บ้านพักและราคา"));
    expect(html).not.toMatch(/transform|translate|opacity/);
    // RevealScope watches the mask, which never moves. Watching the h2 itself failed: pending, it sits below the mask,
    // so at most ~11% of it ever shows and the 15% threshold was never met. No heading on the page rose.
    expect(html).toMatch(/^<div data-reveal-kind="rise" class="[^"]*overflow-hidden/);
    expect(html).toContain("บ้านพักและราคา");
  });
});

describe("SectionMark", () => {
  it("draws its line in the server HTML, and marks it for RevealScope", () => {
    const html = renderToStaticMarkup(createElement(SectionMark));
    expect(html).not.toMatch(/transform|scaleX/);
    expect(html).toMatch(/^<span aria-hidden="true" data-reveal-kind="rule"/);
  });
});
