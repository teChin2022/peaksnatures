import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BookingFooter } from "@/components/booking/booking-footer";

const intl = vi.hoisted(() => ({ locale: "th" }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key, useLocale: () => intl.locale }));

beforeEach(() => {
  intl.locale = "th";
});

const footer = (homestayName: string) => renderToStaticMarkup(createElement(BookingFooter, { homestayName, location: "เชียงใหม่" }));
const nameClass = (html: string) => html.match(/<h3 class="([^"]*)"/)![1];

// Critique 2026-12-15 (F35): the name's letter-spacing followed the page's language, so the English page without a
// translation spaced out a Thai name and pulled its vowels and tone marks off their consonants (DESIGN.md, the
// No-Track Thai Rule). It follows the name's own script now; the footer's own labels still follow the page.
describe("BookingFooter", () => {
  it("spaces a Latin name only, on either language's page", () => {
    expect(nameClass(footer("บ้านริมธาร"))).not.toContain("tracking");
    expect(nameClass(footer("Baan Rim Tarn"))).toContain("tracking-wide");
    intl.locale = "en";
    expect(nameClass(footer("บ้านริมธาร"))).not.toContain("tracking");
    expect(nameClass(footer("Baan Rim Tarn"))).toContain("tracking-wide");
  });

  it("sets its contact label in spaced capitals on the English page only", () => {
    expect(footer("Baan")).not.toMatch(/uppercase[^"]*">contact/);
    intl.locale = "en";
    expect(footer("Baan")).toMatch(/uppercase[^"]*">contact/);
  });
});
