import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HTMLContent } from "@/components/ui/html-content";

describe("HTMLContent", () => {
  // Chrome's Thai dictionary breaks left lone words on host text's last lines ("เพิ่ม|เติม", "กลาง|คืน", a lone "พัก").
  // text-wrap: pretty pulled a word back in 11 of 192 blocks measured on /[slug] and added no line (2026-12-13).
  it("wraps host text with text-wrap: pretty, so a last line is not a lone word", () => {
    const html = renderToStaticMarkup(createElement(HTMLContent, { content: "<p>ห้ามส่งเสียงดังหลังเวลากลางคืน</p>", className: "text-sm" }));
    expect(html).toMatch(/class="[^"]*\btext-pretty\b[^"]*"/);
    expect(html).toContain("text-sm");
  });

  it("renders nothing without content", () => {
    expect(renderToStaticMarkup(createElement(HTMLContent, { content: "" }))).toBe("");
  });
});
