// @vitest-environment happy-dom
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HomestayCard } from "@/components/landing/homestay-card";
import { withIntl } from "../../../test/helpers/intl";

// Critique 2026-12-17 F14: the card is one link, so its whole text was its accessible name (about 35 words).
// The name is now what decides the click; address, capacity, tagline and the badge become its description.
function link(props: Partial<ComponentProps<typeof HomestayCard>> = {}) {
  document.body.innerHTML = renderToStaticMarkup(
    withIntl(createElement(HomestayCard, {
      slug: "ing-khoa",
      name: "อิงเขา แคมปิ้ง",
      location: "อ.แม่แตง จ.เชียงใหม่",
      heroImageUrl: "https://example.test/a.jpg",
      gallery: [],
      minPrice: 1200,
      maxGuests: 15,
      houseCount: 3,
      tagline: "ทะเลหมอก",
      reviewCount: 8,
      averageRating: 3.9,
      isHostVerified: true,
      ...props,
    })),
  );
  const a = document.querySelector("a")!;
  const text = (attr: string) =>
    (a.getAttribute(attr) ?? "").split(" ").filter(Boolean).map((id) => document.getElementById(id)?.textContent?.trim() ?? `MISSING:${id}`).join(" ");
  return { name: text("aria-labelledby"), description: text("aria-describedby") };
}

describe("HomestayCard accessible name", () => {
  it("names the link by homestay, price and rating, and describes it by the rest", () => {
    const { name, description } = link();
    expect(name).toContain("อิงเขา แคมปิ้ง");
    expect(name).toContain("1,200");
    expect(name).toContain("คะแนน 3.9 จาก 8 รีวิว");
    expect(name).not.toMatch(/แม่แตง|หลัง|ทะเลหมอก|ยืนยันตัวตน/);
    expect(description).toContain("อ.แม่แตง จ.เชียงใหม่");
    expect(description).toContain("3 หลัง · รวมสูงสุด 15 ท่าน");
    expect(description).toContain("ทะเลหมอก");
    expect(description).toContain("โฮสต์ยืนยันตัวตนแล้ว");
    expect(`${name} ${description}`).not.toContain("MISSING");
  });

  it("names a closed homestay by its closed badge instead of a price, and leaves out what is not shown", () => {
    const { name, description } = link({ minPrice: null, reviewCount: 0, tagline: null, isHostVerified: false, maxGuests: 0 });
    expect(name).toBe("อิงเขา แคมปิ้ง ไม่พร้อมรับจองชั่วคราว");
    expect(description).toBe("อ.แม่แตง จ.เชียงใหม่");
  });
});
