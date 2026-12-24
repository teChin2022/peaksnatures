import { createTranslator } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import th from "../../messages/th.json";
import { withIntl } from "../../test/helpers/intl";

const intl = vi.hoisted(() => ({ locale: "th" as "th" | "en" }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: "notFound" | "pageNotFound" | "errorPage") =>
    createTranslator({ locale: intl.locale, messages: intl.locale === "th" ? th : en, namespace }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import NotFound from "./not-found";
import HomestayNotFound from "./[slug]/not-found";

const render = async (page: () => Promise<React.ReactNode>, locale: "th" | "en") => {
  intl.locale = locale;
  const html = renderToStaticMarkup(withIntl(await page(), locale));
  return { html, main: html.slice(html.indexOf("<main"), html.indexOf("</main>")) };
};
const text = (html: string) => html.replace(/<[^>]*>/g, "").replaceAll("&#x27;", "'");
const links = (html: string) => [...html.matchAll(/<a [^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/g)].map((m) => [m[1], text(m[2])]);

// Until 2026-12-24 a wrong address showed Thai guests an English page.
describe("a wrong address", () => {
  it.each([
    ["th", "ไม่พบหน้านี้", "ดูที่พักทั้งหมด", "กลับหน้าหลัก"],
    ["en", "Page not found", "Browse All Homestays", "Back to home"],
  ] as const)("says so in the guest's language and offers two ways on (%s)", async (locale, title, browse, home) => {
    const { main } = await render(NotFound, locale);
    expect(text(main.match(/<h1[^>]*>(.*?)<\/h1>/)![1])).toBe(title);
    expect(text(main)).not.toMatch(/pageNotFound|&lt;/);
    expect(links(main)).toEqual([["/#unique-homestays", browse], ["/", home]]);
  });

  it("keeps the site's header and footer", async () => {
    const { html } = await render(NotFound, "th");
    expect(html).toContain("<nav");
    expect(html.slice(html.indexOf("</main>"))).toContain('href="/about"');
  });
});

describe("a homestay that isn't there", () => {
  it.each(["th", "en"] as const)("offers the other homestays (%s)", async (locale) => {
    const { main } = await render(HomestayNotFound, locale);
    const t = (locale === "th" ? th : en).notFound;
    expect(text(main)).toContain(text(t.description));
    expect(links(main)).toEqual([["/#unique-homestays", t.browseAll]]);
  });
});
