import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { BookingFooter } from "@/components/booking/booking-footer";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) => (values ? `${key}(${Object.values(values).join(",")})` : key),
}));

type Props = Parameters<typeof BookingFooter>[0];
const footer = (props: Partial<Props> = {}) =>
  renderToStaticMarkup(createElement(BookingFooter, { homestayName: "บ้านริมธาร", slug: "baan", location: "เชียงใหม่", ...props }));
const nameClass = (html: string) => html.match(/<p class="([^"]*)"><span class="inline-block/)![1];
const hrefs = (html: string) => [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);

describe("BookingFooter", () => {
  // Critique 2026-12-15 (F35): letter-spacing pulled a Thai name's vowels and tone marks off their consonants. It
  // follows the name's own script.
  it("spaces a Latin name only", () => {
    expect(nameClass(footer())).not.toContain("tracking");
    expect(nameClass(footer({ homestayName: "Baan Rim Tarn" }))).toContain("tracking-wide");
  });

  // The landing passes its section links; /book gets one link back to the landing.
  it("leads with the page's own links, or one back to the landing", () => {
    const links = [{ href: "#about", label: "about" }, { href: "#rooms", label: "houses" }];
    expect(hrefs(footer({ aboutLinks: links })).slice(0, 2)).toEqual(["#about", "#rooms"]);
    expect(hrefs(footer())[0]).toBe("/baan");
  });

  it("offers the guest's booking tools, as the header menu does", () => {
    expect(hrefs(footer())).toEqual(expect.arrayContaining(["/baan/check-in-out", "/baan/change-booking", "/baan/reviews"]));
  });

  it("links to the host's policies only when they wrote some", () => {
    expect(hrefs(footer())).not.toContain("/baan#policies");
    expect(hrefs(footer({ hasPolicies: true }))).toContain("/baan#policies");
    expect(hrefs(footer())).toEqual(expect.arrayContaining(["/legal#privacy", "/legal#terms"]));
  });

  // White-label (owner, critique 2026-12-15): the homestay's own name, never the platform's.
  it("names the homestay in the copyright, and never the platform", () => {
    const html = footer();
    expect(html).toContain(`copyright(${new Date().getFullYear()},บ้านริมธาร)`);
    expect(html.toLowerCase()).not.toContain("peaksnature");
  });

  it("calls the host's number as stored and shows it formatted", () => {
    const html = footer({ hostPhone: "0622066259" });
    expect(html).toContain('href="tel:0622066259"');
    expect(html).toContain("062-206-6259");
  });

  it("keeps each word of the name whole, so a Thai name wraps at its spaces", () => {
    expect(footer({ homestayName: "อิงค์เขาแคมป์ปิ้ง ม่อนเงาะ" })).toContain(
      '<span class="inline-block max-w-full">อิงค์เขาแคมป์ปิ้ง</span> <span class="inline-block max-w-full">ม่อนเงาะ</span>',
    );
  });

  // The column is headed "นโยบาย": its link names whose policies they are.
  it("names the host's policies link apart from its column", () => {
    expect(footer({ hasPolicies: true })).toMatch(/href="\/baan#policies"[^>]*>hostPolicies</);
  });

  it("shows the tagline under the name only when there is one", () => {
    expect(footer({ tagline: "ตื่นมากับทะเลหมอก" })).toContain("ตื่นมากับทะเลหมอก");
    expect(footer()).not.toContain("max-w-[280px]");
  });
});
