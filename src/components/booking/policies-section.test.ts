import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PoliciesSection } from "@/components/booking/policies-section";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));

describe("PoliciesSection", () => {
  // It is the contract: a 6-line clamp cut the first cancellation rule (critique 2026-12-13), then the 10-line one
  // faded out "น้อยกว่า 7 วัน ขอสงวนสิทธิ์ไม่คืนเงิน" on phones (critique 2026-12-15). Every line shows.
  it("shows the whole policy, with no clamp and no Read more", () => {
    const html = renderToStaticMarkup(createElement(PoliciesSection, { content: "<p>นโยบายการยกเลิก</p><p>ไม่คืนเงิน</p>" }));
    expect(html).toContain("ไม่คืนเงิน");
    expect(html).not.toContain("line-clamp");
    expect(html).not.toContain("readMore");
  });

  it("renders nothing when the host wrote no policy", () => {
    expect(renderToStaticMarkup(createElement(PoliciesSection, { content: "<p></p>" }))).toBe("");
  });
});
