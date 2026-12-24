import { createTranslator } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import th from "../../../messages/th.json";
import { withIntl } from "../../../test/helpers/intl";

const intl = vi.hoisted(() => ({ locale: "th" as "th" | "en" }));
// The real wording, so a missing key or an unhandled <nw> shows up here.
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: "trustSafetyPage" | "hostGuidelinesPage" | "common") =>
    createTranslator({ locale: intl.locale, messages: intl.locale === "th" ? th : en, namespace }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import HostGuidelinesPage from "@/app/host-guidelines/page";
import TrustSafetyPage from "@/app/trust-safety/page";

const render = async (page: () => Promise<React.ReactNode>, locale: "th" | "en") => {
  intl.locale = locale;
  const html = renderToStaticMarkup(withIntl(await page(), locale));
  return { html, main: html.slice(html.indexOf("<main"), html.indexOf("</main>")) };
};
const text = (html: string) => html.replace(/<[^>]*>/g, "").replaceAll("&amp;", "&").replaceAll("&#x27;", "'");
const headings = (html: string) => [...html.matchAll(/<h([1-3])[^>]*>(.*?)<\/h\1>/g)].map((m) => `${m[1]} ${text(m[2])}`);

describe.each([
  ["/trust-safety", TrustSafetyPage, "trustSafetyPage"],
  ["/host-guidelines", HostGuidelinesPage, "hostGuidelinesPage"],
] as const)("%s", (_path, page, namespace) => {
  it.each(["th", "en"] as const)("shows every line of the %s wording, with no raw key or tag", async (locale) => {
    const shown = text((await render(page, locale)).main);
    for (const line of Object.values((locale === "th" ? th : en)[namespace])) expect(shown).toContain(text(line));
    expect(shown).not.toMatch(/Page\.|&lt;/);
  });

  // Owner, 2026-12-24: the home page's header and footer, whose links are sections of `/`.
  it("wears the home page's header and footer, linked back to the home page", async () => {
    const { html } = await render(page, "th");
    expect(html.match(/href="#[^"]*"/g)).toEqual(['href="#main"']);
    expect(html.slice(0, html.indexOf("<main"))).toContain('href="/#unique-homestays"');
    expect(html.slice(html.indexOf("</main>"))).toContain('href="/legal#privacy"');
  });
});

describe("/trust-safety", () => {
  it("has one heading per topic", async () => {
    expect(headings((await render(TrustSafetyPage, "th")).main)).toEqual([
      "1 ความปลอดภัย & ความน่าเชื่อถือ",
      "2 การตรวจสอบการชำระเงิน",
      "2 รีวิวจากผู้เข้าพักจริง",
      "2 เช็คอิน-เช็คเอาท์ผ่านหน้าเว็บ",
      "2 ความปลอดภัยของข้อมูล",
    ]);
  });
});

describe("/host-guidelines", () => {
  // The number used to be typed into each title; the list draws it now, so it must show once.
  it.each(["th", "en"] as const)("numbers the ten guidelines once each (%s)", async (locale) => {
    const guidelines = headings((await render(HostGuidelinesPage, locale)).main).slice(1, -1);
    expect(guidelines).toHaveLength(10);
    guidelines.forEach((h, i) => expect(h).toMatch(new RegExp(`^2 ${i + 1}[^\\d.]`)));
  });

  it("ends on one button, to host sign-up", async () => {
    const { main } = await render(HostGuidelinesPage, "th");
    expect([...main.matchAll(/<a [^>]*href="([^"]*)"/g)].map((m) => m[1])).toEqual(["/register"]);
  });
});
