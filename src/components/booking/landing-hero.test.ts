import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LandingHero } from "@/components/booking/landing-hero";

const intl = vi.hoisted(() => ({ locale: "th" }));
vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
  getLocale: async () => intl.locale,
}));

beforeEach(() => {
  intl.locale = "th";
});

const hero = async ({
  bookingDisabled,
  name = "บ้านริมธาร",
  tagline = "ตื่นมากับทะเลหมอก",
  heroImageUrl = null,
}: { bookingDisabled?: boolean; name?: string; tagline?: string; heroImageUrl?: string | null } = {}) =>
  renderToStaticMarkup(
    await LandingHero({
      name,
      tagline,
      heroImageUrl,
      discoverHref: "#gallery",
      bookingDisabled,
    }),
  );

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

describe("LandingHero", () => {
  it("says only the homestay's name and tagline, then the cue to scroll", async () => {
    expect(text(await hero())).toBe("บ้านริมธาร ตื่นมากับทะเลหมอก discover");
  });

  it("says up front when the host can't take bookings", async () => {
    expect(await hero()).not.toContain("unavailableTitle");
    expect(await hero({ bookingDisabled: true })).toContain("unavailableTitle");
  });

  it("keeps each word of the name whole, so a Thai name wraps at its spaces", async () => {
    const html = await hero({ name: "อิงค์เขาแคมป์ปิ้ง ม่อนเงาะ" });
    expect(html).toContain('<span class="inline-block max-w-full">อิงค์เขาแคมป์ปิ้ง</span> <span class="inline-block max-w-full">ม่อนเงาะ</span>');
  });

  it("centres the name and tagline over the photo", async () => {
    const html = await hero();
    expect(html).toMatch(/<section class="[^"]*\bitems-center\b[^"]*\bjustify-center\b/);
    expect(html).toMatch(/<div class="[^"]*\btext-center\b[^"]*"><h1/);
  });

  // Critique 2026-12-15 (F30): alt={name} made a screen reader read the name twice, the h1 sitting on the photo.
  it("leaves the photo behind the name out of the reading order", async () => {
    const html = await hero({ heroImageUrl: "https://x.example/hero.webp" });
    expect(html).toMatch(/<img[^>]*alt=""/);
    expect(html).not.toMatch(/<img[^>]*alt="บ้านริมธาร"/);
  });

  it("scrolls on to the section it is given", async () => {
    expect(await hero()).toContain('href="#gallery"');
  });

  // Critique 2026-12-15 (F35): italic followed the page's language, so an English page without a translation slanted
  // the host's Thai tagline (Thai has no italic face: the browser fakes one). It follows the tagline's own script now.
  it("slants a Latin tagline only, on either language's page", async () => {
    const taglineClass = (html: string, tagline: string) => html.match(new RegExp(`<p class="([^"]*)">${tagline}</p>`))![1];
    expect(taglineClass(await hero(), "ตื่นมากับทะเลหมอก")).not.toMatch(/\bitalic\b/);
    expect(taglineClass(await hero({ tagline: "Wake above the clouds" }), "Wake above the clouds")).toMatch(/\bitalic\b/);
    intl.locale = "en";
    expect(taglineClass(await hero(), "ตื่นมากับทะเลหมอก")).not.toMatch(/\bitalic\b/);
    expect(taglineClass(await hero({ tagline: "Wake above the clouds" }), "Wake above the clouds")).toMatch(/\bitalic\b/);
  });

  it("slants the scroll cue on the English page only: it is the page's own copy", async () => {
    expect(await hero()).not.toMatch(/class="[^"]*\bitalic\b[^"]*">discover/);
    intl.locale = "en";
    expect(await hero()).toMatch(/class="[^"]*\bitalic\b[^"]*">discover/);
  });
});
