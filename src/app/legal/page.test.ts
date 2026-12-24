import { createTranslator } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import th from "../../../messages/th.json";
import { withIntl } from "../../../test/helpers/intl";

const intl = vi.hoisted(() => ({ locale: "th" as "th" | "en" }));
// The real wording, so a missing key or an unhandled <nw> shows up here.
vi.mock("next-intl/server", () => ({
  getLocale: async () => intl.locale,
  getTranslations: async (namespace: "legalPage") => createTranslator({ locale: intl.locale, messages: intl.locale === "th" ? th : en, namespace }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import LegalPage from "./page";

const render = async (locale: "th" | "en") => {
  intl.locale = locale;
  const html = renderToStaticMarkup(withIntl(await LegalPage(), locale));
  return html.slice(html.indexOf("<main"), html.indexOf("</main>"));
};
const text = (html: string) => html.replace(/<[^>]*>/g, "").replaceAll("&amp;", "&");
const sections = (main: string) =>
  [...main.matchAll(/<section id="([^"]+)"[^>]*>(.*?)<\/section>/g)].map(([, id, body]) => ({ id, body, title: text(body.match(/<h2[^>]*>(.*?)<\/h2>/)![1]) }));

describe("/legal", () => {
  // /legal#privacy and #terms are linked from the footer, host sign-up and checkout.
  it("keeps the ids other pages link to", async () => {
    expect(sections(await render("th")).map((s) => s.id)).toEqual([
      "privacy", "terms", "cancellation", "cookies", "fraud-prevention", "dispute-resolution", "content-review", "host-agreement",
    ]);
  });

  it.each(["th", "en"] as const)("lists every policy in the contents, in order, under the same name and number (%s)", async (locale) => {
    const main = await render(locale);
    const contents = [...main.slice(main.indexOf("<nav"), main.indexOf("</nav>")).matchAll(/href="#([^"]+)"[^>]*><span[^>]*>(\d+)<\/span><span>(.*?)<\/span><\/a>/g)];
    expect(contents.map(([, id, n, title]) => [id, `${n}.${text(title)}`])).toEqual(sections(main).map((s) => [s.id, s.title]));
    expect(contents).toHaveLength(8);
    expect(text(main)).not.toMatch(/legalPage\.|&lt;/);
  });

  // The text numbers its own parts (1.1, 2.1 …), so a policy moved in the list would contradict it.
  it("numbers each policy as its text does", async () => {
    sections(await render("th")).forEach((s, i) => {
      const parts = [...s.body.matchAll(/<h3>(\d+)\.(\d+) /g)].map((m) => [Number(m[1]), Number(m[2])]);
      expect(parts.length).toBeGreaterThan(2);
      expect(parts).toEqual(parts.map((_, j) => [i + 1, j + 1]));
    });
  });

  it("tells English readers the text is in Thai, and marks it as Thai", async () => {
    expect(text(await render("en"))).toContain(en.legalPage.thaiOnly);
    expect(text(await render("th"))).not.toContain(th.legalPage.thaiOnly);
    expect((await render("en")).match(/<div lang="th"/g)).toHaveLength(8);
  });
});
