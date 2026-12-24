import { createTranslator } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import th from "../../../messages/th.json";
import { withIntl } from "../../../test/helpers/intl";

const intl = vi.hoisted(() => ({ locale: "th" as "th" | "en" }));
// The real wording, so a missing key or an unhandled <nw> shows up here.
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: "aboutPage" | "common") => createTranslator({ locale: intl.locale, messages: intl.locale === "th" ? th : en, namespace }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import AboutPage from "./page";

const page = async (locale: "th" | "en") => {
  intl.locale = locale;
  return renderToStaticMarkup(withIntl(await AboutPage(), locale));
};
const main = (html: string) => html.slice(html.indexOf("<main"), html.indexOf("</main>"));
const text = (html: string) => html.replace(/<[^>]*>/g, "");
const headings = (html: string) => [...main(html).matchAll(/<h([1-3])[^>]*>(.*?)<\/h\1>/g)].map((m) => `${m[1]} ${text(m[2])}`);

describe("/about", () => {
  // Owner, 2026-12-24: the Thai page showed six of its headings in English.
  it("heads every section in the page's own language", async () => {
    expect(headings(await page("th"))).toEqual([
      "1 เกี่ยวกับ Peaksnature",
      "2 เรื่องราวของเรา",
      "2 ภารกิจของเรา",
      "2 Peaksnature ต่างจากที่อื่นอย่างไร",
      "2 มาร่วมเดินทางกับเรา",
      "3 สำหรับนักเดินทาง",
      "3 สำหรับเจ้าของที่พัก",
    ]);
    expect(headings(await page("en"))).toEqual([
      "1 About Peaksnature",
      "2 Our Story",
      "2 Our Mission",
      "2 What Makes Peaksnature Different",
      "2 Join the Journey",
      "3 For Travelers",
      "3 For Hosts",
    ]);
  });

  it.each(["th", "en"] as const)("shows every line of the %s wording, with no raw key or tag", async (locale) => {
    const shown = text(main(await page(locale))).replaceAll("&#x27;", "'");
    for (const line of Object.values((locale === "th" ? th : en).aboutPage)) expect(shown).toContain(text(line));
    expect(shown).not.toMatch(/aboutPage\.|&lt;/);
  });

  it("leads travelers to the homestays and hosts to sign-up, one solid button", async () => {
    const links = [...main(await page("th")).matchAll(/<a [^>]*>/g)].map((m) => m[0]);
    expect(links.map((a) => a.match(/href="([^"]*)"/)![1])).toEqual(["/#unique-homestays", "/register"]);
    expect(links.filter((a) => a.includes("bg-pine "))).toHaveLength(1);
  });

  // The menu's links are sections of the home page; a bare "#unique-homestays" goes nowhere here.
  it("points the menu and footer at the home page's sections", async () => {
    const html = await page("th");
    expect(html.match(/href="#[^"]*"/g)).toEqual(['href="#main"']);
    expect(html.slice(0, html.indexOf("<main"))).toContain('href="/#unique-homestays"');
  });
});
