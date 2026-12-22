import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LandingIntro } from "@/components/booking/landing-hero";

const intl = vi.hoisted(() => ({ locale: "th" }));
const t = (key: string, values?: Record<string, unknown>) => (values ? `${key}(${Object.values(values).join(",")})` : key);
vi.mock("next-intl/server", () => ({
  getTranslations: async () => t,
  getLocale: async () => intl.locale,
}));
vi.mock("next-intl", () => ({ useTranslations: () => t, useLocale: () => intl.locale }));

beforeEach(() => {
  intl.locale = "th";
});

type Props = Parameters<typeof LandingIntro>[0];
const intro = async (props: Partial<Props> = {}) =>
  renderToStaticMarkup(
    await LandingIntro({
      name: "บ้านริมธาร",
      tagline: "ตื่นมากับทะเลหมอก",
      description: "<p>บ้านไม้ริมลำธาร</p>",
      location: "ต.เมืองก๋าย อ.แม่แตง จ.เชียงใหม่",
      photos: ["/a.jpg", "/b.jpg", "/c.jpg"],
      heroImageUrl: null,
      verified: false,
      averageRating: 4.8,
      reviewCount: 12,
      maxGuests: 6,
      amenities: ["ไวไฟ (WiFi)", "ที่จอดรถ", "วิวภูเขา", "อาหารเช้า"],
      bookCard: createElement("aside", { id: "card" }),
      ...props,
    }),
  );

describe("LandingIntro", () => {
  it("names the place in the one h1, with where it is and its tagline", async () => {
    const html = await intro();
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).toMatch(/<h1[^>]*>บ้านริมธาร<\/h1>/);
    expect(html).toContain("ต.เมืองก๋าย อ.แม่แตง จ.เชียงใหม่");
    expect(html).toContain("ตื่นมากับทะเลหมอก");
    expect(html).toContain("บ้านไม้ริมลำธาร");
  });

  it("places the booking card it is given beside the photos", async () => {
    expect(await intro()).toContain('<aside id="card"></aside>');
  });

  // The comp's breadcrumb: shown from lg, read by screen readers everywhere, and still the BreadcrumbList for search.
  it("keeps the breadcrumb and its structured data", async () => {
    const html = await intro();
    expect(html).toMatch(/<nav aria-label="Breadcrumb" class="sr-only[^"]*lg:not-sr-only/);
    expect(html).toContain('"@type":"BreadcrumbList"');
  });

  it("links the rating to the reviews, and says it with its scale to screen readers", async () => {
    const html = await intro();
    expect(html).toContain('href="#reviews"');
    expect(html).toContain("averageOutOf5(4.8)");
  });

  it("shows no rating before the first review", async () => {
    expect(await intro({ reviewCount: 0, averageRating: 0 })).not.toContain('href="#reviews"');
  });

  it("badges a verified host only", async () => {
    expect(await intro()).not.toContain("verifiedHost");
    expect(await intro({ verified: true })).toContain("verifiedHost");
  });

  it("leads the facts with the capacity, then the first three amenities", async () => {
    const facts = (await intro()).match(/<ul class="order-3 grid[^"]*"[^>]*>.*?<\/ul>/)![0];
    expect(facts.match(/<li/g)).toHaveLength(4);
    expect(facts).toContain("upToGuests(6)");
    expect(facts).toContain("ที่จอดรถ");
    expect(facts).not.toContain("อาหารเช้า");
  });

  // As the amenities list does: the Thai page drops a preset's English gloss.
  it("drops the English gloss from an amenity on the Thai page only", async () => {
    expect(await intro()).toContain(">ไวไฟ</span>");
    intl.locale = "en";
    expect(await intro()).toContain(">ไวไฟ (WiFi)</span>");
  });

  it("leaves out the capacity without open houses, and the facts row with nothing to say", async () => {
    expect(await intro({ maxGuests: 0 })).not.toContain("upToGuests");
    expect(await intro({ maxGuests: 0, amenities: [] })).not.toMatch(/<ul class="order-3 grid/);
  });

  it("leaves out an empty description", async () => {
    expect(await intro({ description: "" })).not.toContain("readMore");
    expect(await intro({ description: "" })).not.toContain('class="order-6');
  });

  // The landscape behind the title is decoration: alt="" keeps it out of the reading order.
  it("puts the main photo behind the top from lg, veiled, out of the reading order", async () => {
    expect(await intro()).not.toContain("hidden h-[640px]");
    const html = await intro({ heroImageUrl: "https://x.example/hero.webp" });
    const backdrop = html.match(/<div aria-hidden="true" class="[^"]*h-\[640px\][^"]*">.*?<\/div>/)![0];
    expect(backdrop).toMatch(/<img[^>]*alt=""/);
    expect(backdrop).toMatch(/style="background:linear-gradient\(to bottom, color-mix\(in srgb, var\(--color-mist\) 88%/);
  });
});
