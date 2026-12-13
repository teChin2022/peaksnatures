import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PoliciesSection } from "@/components/booking/policies-section";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));

describe("PoliciesSection", () => {
  // A policy card spends ~6 lines on its heading and preamble, so 6 lines on phones cut the first
  // cancellation rule mid-sentence ("…คืนเงินให้ 70%…", critique 2026-12-13). Read more still opens the rest.
  it("shows 10 lines of the policy before Read more on every width, phones included", () => {
    const html = renderToStaticMarkup(createElement(PoliciesSection, { content: "<p>นโยบายการยกเลิก</p>" }));
    expect(html).toContain('class="line-clamp-10"');
    expect(html).not.toContain("line-clamp-6");
  });

  it("renders nothing when the host wrote no policy", () => {
    expect(renderToStaticMarkup(createElement(PoliciesSection, { content: "<p></p>" }))).toBe("");
  });
});
