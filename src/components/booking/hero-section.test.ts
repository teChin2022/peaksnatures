import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HeroSection } from "@/components/booking/hero-section";

const hero = (location: string | null = "อ.แม่แตง จ.เชียงใหม่") => renderToStaticMarkup(createElement(HeroSection, { name: "บ้านริมธาร", location, heroImageUrl: null }));
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

describe("HeroSection", () => {
  it("says only the homestay's name and address", () => {
    expect(text(hero())).toBe("บ้านริมธาร อ.แม่แตง จ.เชียงใหม่");
    expect(text(hero(null))).toBe("บ้านริมธาร");
  });

  it("renders visible and still: no entrance, parallax or scroll fade", () => {
    expect(hero()).not.toMatch(/style="[^"]*(opacity|transform|filter)/);
  });

  it("sets no uppercase or letter-spacing: Thai has no capitals and is never tracked", () => {
    expect(hero()).not.toMatch(/\b(uppercase|tracking-[a-z]+)\b/);
  });
});
