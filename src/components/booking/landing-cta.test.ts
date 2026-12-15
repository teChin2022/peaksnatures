import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LandingBookBar, LandingCta } from "@/components/booking/landing-cta";

const intl = vi.hoisted(() => ({ locale: "th" }));
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  const { default: th } = await import("../../../messages/th.json");
  // Keys stand in for copy, except rich text: that renders the real Thai, whose <nw> marks decide where a headline may break.
  const thai = createTranslator({ locale: "th", messages: th }) as unknown as {
    rich: (key: string, values: Record<string, (chunks: ReactNode) => ReactNode>) => ReactNode;
  };
  return {
    getTranslations: async (namespace: string) =>
      Object.assign((key: string) => key, {
        rich: (key: string, values: Record<string, (chunks: ReactNode) => ReactNode>) => thai.rich(`${namespace}.${key}`, values),
      }),
    getLocale: async () => intl.locale,
  };
});
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children?: ReactNode }) => createElement("a", { href, ...rest }, children),
}));

beforeEach(() => {
  intl.locale = "th";
});

const bar = async (props: { price?: { price: number; from: boolean } | null; bookingDisabled?: boolean } = {}) =>
  renderToStaticMarkup(await LandingBookBar({ bookHref: "/baan/book", price: { price: 1500, from: true }, ...props }));
const band = async (bookingDisabled?: boolean, imageUrl: string | null = null, quickOnly?: boolean) =>
  renderToStaticMarkup(await LandingCta({ bookHref: "/baan/book", bookingDisabled, imageUrl, quickOnly, name: "บ้านริมดอย แม่กำปอง" }));

describe("LandingBookBar", () => {
  it("links to the booking page with tonight's price", async () => {
    const html = await bar();
    expect(html).toContain('href="/baan/book"');
    expect(html).toContain("฿1,500");
  });

  it("labels the price as a minimum when the houses are priced apart", async () => {
    const html = await bar();
    expect(html).toContain("card.from");
    expect(html).not.toContain("card.price");
  });

  it("labels it 'price' when every house costs the same", async () => {
    const html = await bar({ price: { price: 1500, from: false } });
    expect(html).toContain("card.price");
    expect(html).not.toContain("card.from");
  });

  // It was a Pine pill at 40% opacity: white on about #A5B0AD, 2.2:1, and it read as a broken button.
  it("is a readable notice, not a link, while the host can't take bookings", async () => {
    const html = await bar({ bookingDisabled: true });
    expect(html).not.toContain("href=");
    expect(html).not.toContain("opacity-40");
    expect(html).toContain("text-amber-800"); // 6.9:1 on amber-50, as the hero's notice
    expect(html).toContain("unavailableTitle");
  });

  it("never spaces or capitalises the label: the button reads as the header's does", async () => {
    expect(await bar()).not.toContain("tracking-widest");
    intl.locale = "en";
    expect(await bar()).not.toContain("uppercase");
  });

  it("gives the button the whole bar when there is no price", async () => {
    const html = await bar({ price: null });
    expect(html).not.toContain("฿");
    expect(html).toMatch(/<a [^>]*class="[^"]*\bw-full\b/);
  });
});

describe("LandingCta", () => {
  it("offers the booking page", async () => {
    const html = await band();
    expect(html).toContain('href="/baan/book"');
    expect(html).toContain("แล้วหรือยัง?");
  });

  // "พร้อมหนีความวุ่นวาย ไปพักผ่อนแล้วหรือยัง?" fit any resort; the page now ends on the place's own name (critique 2026-12-15).
  // The Thai title marks the phrases that must stay whole, and the name breaks only at its own spaces, as in the hero.
  it("names the place, keeping its words and the Thai phrases whole", async () => {
    const html = await band();
    expect(html).toContain('<span class="whitespace-nowrap">พร้อมไปพักที่</span>');
    expect(html).toContain('<span class="whitespace-nowrap">แล้วหรือยัง?</span>');
    expect(html).toContain('<span class="inline-block max-w-full">บ้านริมดอย</span> <span class="inline-block max-w-full">แม่กำปอง</span>');
  });

  it("names the action as the header and sticky bar do, and says how booking works", async () => {
    const html = await band();
    expect(html).toContain("bookHouse");
    expect(html).toContain("intro");
  });

  // bookingTutorial.intro says "ยืนยันอัตโนมัติ", false for a quick-only host; introQuick is /book's own line for them.
  it("says the host confirms, not the system, when the host takes quick bookings only", async () => {
    expect(await band()).not.toContain("introQuick");
    expect(await band(false, null, true)).toContain("introQuick");
  });

  it("shows the booking page's notice in place of the button while bookings are off", async () => {
    const html = await band(true);
    expect(html).not.toContain("href=");
    expect(html).toContain("unavailableTitle");
    expect(html).toContain("unavailableDesc");
  });

  it("sits over the homestay's own photo when it has one, and on solid Pine without", async () => {
    expect(await band(false, "/hero.jpg")).toContain("hero.jpg");
    expect(await band()).not.toContain("<img");
  });
});
