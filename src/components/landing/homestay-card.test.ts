import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HomestayCard } from "@/components/landing/homestay-card";
import { withIntl } from "../../../test/helpers/intl";

const card = (props: Partial<ComponentProps<typeof HomestayCard>> = {}) =>
  renderToStaticMarkup(
    withIntl(createElement(HomestayCard, {
      slug: "ing-khoa",
      name: "อิงเขา แคมปิ้ง",
      location: "จ.เชียงใหม่",
      heroImageUrl: "https://example.test/a.jpg",
      gallery: [],
      minPrice: 1200,
      maxGuests: 4,
      reviewCount: 0,
      averageRating: 0,
      isHostVerified: false,
      ...props,
    })),
  );

describe("HomestayCard", () => {
  it("labels the price 'ราคา' when the houses cost the same", () => {
    const html = card();
    expect(html).toContain("ราคา");
    expect(html).not.toContain("เริ่มต้น");
    // Owner's comp (2026-12-19): the amount in bold sans with the baht sign, tabular figures.
    expect(html).toMatch(/<span class="[^"]*font-bold[^"]*tabular-nums[^"]*">฿1,200<\/span>/);
  });

  it("labels it a starting price when the houses are priced apart", () => {
    expect(card({ priceFrom: true })).toContain("เริ่มต้น");
  });

  // Owner, 2026-12-19: headings on / are bold sans, not the serif.
  it("sets the homestay name in sans, not the serif", () => {
    const html = card();
    expect(html).toMatch(/<h3 id="[^"]*" class="[^"]*font-semibold[^"]*">อิงเขา แคมปิ้ง<\/h3>/);
    expect(html).not.toContain("font-serif");
  });

  it("shows the score with its review count on the photo, and reads it out in words", () => {
    const html = card({ reviewCount: 8, averageRating: 3.9 });
    expect(html).toContain("(8 รีวิว)");
    expect(html).toMatch(/<span id="[^"]*" class="sr-only">คะแนน 3.9 จาก 8 รีวิว<\/span>/);
    // On the photo, before the name.
    expect(html.indexOf("(8 รีวิว)")).toBeLessThan(html.indexOf("<h3"));
    // The bottom scrim keeps white text at 4.5:1 over a bright photo.
    expect(html).toContain("from-black/60");
  });

  // Movement only when the visitor allows it; the soft shadow is the comp's (/ only, DESIGN.md).
  it("lifts only under motion-safe", () => {
    const html = card();
    expect(html).toContain("shadow-soft");
    expect(html).not.toMatch(/shadow-(md|lg|xl)/);
    // A class token that starts with hover:/group-hover: (no motion-safe: in front) and moves things.
    expect(html).not.toMatch(/(?<![\w:-])(hover|group-hover):(-?translate|scale)/);
    expect(html).not.toContain("duration-700");
  });

  // A group has to know a homestay fits before it opens one (critique 2026-12-13).
  it("says how many houses and guests the homestay takes", () => {
    expect(card({ maxGuests: 6 })).toContain("บ้านพัก 1 หลัง | สูงสุด 6 ท่าน");
  });

  // Critique 2026-12-17 F13: the guest total is over every house; "สูงสุด 15" read as one place for 15 people.
  it("says the guest total is all the houses together, from two houses up", () => {
    expect(card({ maxGuests: 15, houseCount: 3 })).toContain("บ้านพัก 3 หลัง | รวมสูงสุด 15 ท่าน");
    expect(card({ maxGuests: 4, houseCount: 1 })).not.toContain("รวมสูงสุด");
  });

  it("leaves the guest count out when no house is open", () => {
    expect(card({ maxGuests: 0 })).not.toContain("สูงสุด");
  });

  // Hosts type a whole address; the card keeps it to one line.
  it("keeps the address to one line", () => {
    expect(card()).toMatch(/<span class="line-clamp-1">จ.เชียงใหม่<\/span>/);
  });

  // Scannable at a glance: the closed state sits on the photo, once (critique 2026-12-13).
  it("marks a closed homestay on its photo, once", () => {
    const html = card({ minPrice: null });
    expect(html.indexOf("ไม่พร้อมรับจองชั่วคราว")).toBeLessThan(html.indexOf("<h3"));
    expect(html.match(/ไม่พร้อมรับจองชั่วคราว/g)).toHaveLength(1);
  });

  it("says booking is closed when no house has a price", () => {
    const html = card({ minPrice: null });
    expect(html).not.toContain("฿");
    expect(html).toContain("ไม่พร้อมรับจองชั่วคราว");
  });

  it("shows the verified badge only for verified hosts, on the photo", () => {
    const html = card({ isHostVerified: true });
    expect(html).toContain("โฮสต์ยืนยันตัวตนแล้ว");
    expect(html.indexOf("โฮสต์ยืนยันตัวตนแล้ว")).toBeLessThan(html.indexOf("<h3"));
    expect(card({ isHostVerified: false })).not.toContain("ยืนยันตัวตน");
  });

  it("falls back to Thai copy without a photo", () => {
    const html = card({ heroImageUrl: null });
    expect(html).toContain("ยังไม่มีรูปภาพ");
    expect(html).not.toContain("No image");
  });

  it("does not repeat the name in the photo's alt (the link already reads it)", () => {
    expect(card()).toContain('alt=""');
  });
});
