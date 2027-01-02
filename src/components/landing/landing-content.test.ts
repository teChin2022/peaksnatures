import { createElement, type ComponentProps } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LandingContent } from "@/components/landing/landing-content";
import { topDestinations } from "@/components/landing/destinations";
import { MAX_STAFF_PER_HOST } from "@/lib/host-staff";
import { FREE_TRIAL_MONTHS } from "@/lib/plan-expiry";
import { withIntl } from "../../../test/helpers/intl";

const homestay = {
  slug: "ing-khoa",
  name: "อิงเขา แคมปิ้ง",
  location: "ม่อนเงาะ เชียงใหม่",
  province: null as string | null,
  hero_image_url: null as string | null,
  gallery: [],
  min_price: 1200,
  price_from: false,
  max_guests: 4,
  house_count: 1,
  tagline: null,
  review_count: 0,
  average_rating: 0,
  is_host_verified: false,
};
const review = { homestayId: "h1", homestayName: "อิงเขา แคมปิ้ง", guestName: "ออม", rating: 5, comment: "วิวสวยมาก เจ้าของใจดี" };

type Props = ComponentProps<typeof LandingContent>;
// The server HTML is what a phone on slow 4G sees until hydration: nothing in
// it may wait for JavaScript to become visible (design-direction §7 "Visible at rest").
const render = (props: Partial<Props> = {}, locale: "th" | "en" = "th") =>
  renderToString(withIntl(createElement(LandingContent, { homestays: [homestay], ...props }), locale));
const serverHtml = (locale: "th" | "en" = "th") => render({}, locale);
// Two provinces, so the destination tiles show; one review, so the reviews show.
const fullHtml = (locale: "th" | "en" = "th") =>
  render(
    {
      homestays: [
        { ...homestay, province: "chiang_mai", hero_image_url: "https://example.test/cm.jpg" },
        { ...homestay, slug: "nan", name: "ริมน่าน", location: "อ.เมือง จ.น่าน", province: "nan" },
      ],
      reviews: [review],
    },
    locale,
  );

// Visible text: <nw> spans sit inside Thai phrases, so phrase checks read the text, not the markup.
const text = (html: string) => html.replace(/<[^>]+>/g, "");
/** The host chapter, the last on the page, and everything before it, which speaks to guests. */
const hostPart = (html: string) => html.slice(html.indexOf('id="for-hosts"'));
const guestPart = (html: string) => html.slice(0, html.indexOf('id="for-hosts"'));

describe("LandingContent server render", () => {
  it("renders the hero, search and homestay cards visible", () => {
    const html = serverHtml();
    expect(html).toContain("<h1");
    expect(html).toContain("คุณกำลังจะไปไหน?");
    expect(html).toContain("อิงเขา แคมปิ้ง");
    expect(html).not.toMatch(/opacity:\s*0(?![.\d])/);
    expect(html).not.toMatch(/filter:\s*blur/);
    expect(html).not.toMatch(/transform:\s*translateY\(100%\)/);
  });

  // Owner's comp (2026-12-19): hero, homestays, provinces, steps, reviews, then the host banner.
  it("follows the comp's order", () => {
    const html = fullHtml();
    const order = ["<h1", 'id="unique-homestays"', 'id="destinations"', 'id="steps-title"', 'id="reviews-title"', 'id="for-hosts"'].map((n) =>
      html.indexOf(n),
    );
    expect(order.every((i) => i > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  // The comp drops the stats band and the "why" list (owner: "follow the mockup first"); what hosts get came back on
  // 2027-01-02, in the host chapter only.
  it("has no stats band or why list, and keeps the host tools out of the guest part", () => {
    const html = fullHtml();
    expect(html).not.toContain('id="why-peaksnature"');
    expect(guestPart(html)).not.toMatch(/การจองที่ยืนยันแล้ว|ลดความเสี่ยงจากสลิปปลอม|งานประจำวัน/);
  });

  // DESIGN.md: no tracked, uppercased or slanted Thai; Mist Ridge text never lighter than Ink 3 (Line is for rules).
  it("keeps Thai upright and untracked, and text at Ink 3 or darker", () => {
    const html = fullHtml();
    expect(html).not.toMatch(/\bitalic\b|\buppercase\b|tracking-\[|tracking-(tight|wide|widest)/);
    expect(html).not.toMatch(/(?<![\w-])text-line/);
  });

  // Owner, 2026-12-13: / joins /[slug] and /book on Mist Ridge, so no earth/brand class is left to drift back.
  it("uses the Mist Ridge palette, not earth or brand", () => {
    expect(fullHtml()).not.toMatch(/(?<![\w-])(?:[\w-]+:)*(?:bg|text|border|ring|ring-offset|fill|divide|outline|selection)-(?:earth|brand)\b/);
  });

  // Owner, 2026-12-19: headings on / are bold sans; the serif stays on the homestay pages.
  it("sets every heading in bold sans", () => {
    const html = fullHtml();
    expect(html).not.toContain("font-serif");
    for (const [, cls] of html.matchAll(/<h[12] [^>]*class="([^"]*)"/g)) expect(cls).toMatch(/font-bold/);
  });

  // Only claims true for every listed host (copy rules 2026-11-13, kept): no curation, luxury or deposit claims, no QR.
  it("makes no unverifiable claims", () => {
    const html = fullHtml();
    expect(html).not.toMatch(/หรูหรา|คัดสรร|คัดเลือก|ยั่งยืน|ถูกสร้างขึ้น|ไม่มีค่าลงประกาศ/);
    // Not every host takes a deposit or confirms by the slip check. Hosts may read that they can set a deposit.
    expect(guestPart(html)).not.toMatch(/มัดจำ|อัตโนมัติ/);
    expect(html).not.toContain("QR");
    expect(html).not.toMatch(/Agoda|Booking\.com/i);
    // No featured flag exists, so the list says what it is: all stays (owner, 2026-12-19).
    expect(html).not.toContain("ที่พักแนะนำ");
    expect(text(html)).toContain("ที่พักทั้งหมด");
  });

  // Owner's comp: four trust lines under the search, each true for every listed host.
  it("puts the four trust lines under the search", () => {
    const html = serverHtml();
    const trust = text(html.slice(html.indexOf('aria-label="จองกับ Peaksnature"')));
    for (const line of ["เจ้าของที่พัก\nผ่านการตรวจสอบ", "ชำระเงินตรงกับ\nเจ้าของที่พัก", "รีวิวจากผู้เข้าพักจริง", "จองง่าย\nไม่ต้องสมัครสมาชิก"]) {
      expect(trust).toContain(line);
    }
    expect(html.indexOf('role="search"')).toBeLessThan(html.indexOf('aria-label="จองกับ Peaksnature"'));
  });

  // No date search yet (owner, 2026-12-19): availability is per homestay and /book reads no dates from a link.
  it("searches by place and guests, with no date field", () => {
    const html = serverHtml();
    expect(html).toContain('id="landing-search"');
    expect(html).toContain('<select id="landing-guests"');
    expect(html).not.toMatch(/วันเข้าพัก|type="date"/);
    // The guest menu stops at the most any homestay takes.
    expect(html.match(/<option /g)).toHaveLength(1 + homestay.max_guests);
  });

  it("says how booking goes in four ordered steps", () => {
    const html = fullHtml();
    const steps = html.slice(html.indexOf('id="steps-title"'));
    expect([...steps.matchAll(/<h3[^>]*>([^<]*)<\/h3>/g)].slice(0, 4).map((m) => m[1])).toEqual([
      "ค้นหาที่พัก",
      "เลือกบ้านพัก",
      "ชำระเงิน",
      "ได้รับการยืนยัน",
    ]);
    expect(steps.indexOf("<ol")).toBeLessThan(steps.indexOf("<h3"));
  });

  // Real reviews only (DESIGN.md: never invent testimonials): no reviews, no section.
  it("quotes real reviews by first name and homestay, and hides the section without any", () => {
    const html = fullHtml();
    expect(text(html)).toContain("“วิวสวยมาก เจ้าของใจดี”");
    expect(text(html)).toContain("คุณออม · อิงเขา แคมปิ้ง");
    expect(html).toContain("คะแนน 5 จาก 5");
    expect(serverHtml()).not.toContain("reviews-title");
  });

  // Owner's mock, approved 2027-01-02: the banner, what a host gets, how to start, what comes after the trial.
  it("tells hosts what they get, how to start and what comes after the trial, in that order", () => {
    const host = hostPart(fullHtml());
    const headings = [...host.matchAll(/<h([2-4])[^>]*>(.*?)<\/h\1>/g)].map(([, level, inner]) => `${level} ${text(inner)}`);
    expect(headings).toEqual([
      "2 เปิดหน้าจองโฮมสเตย์ของคุณเอง",
      "3 มีอะไรให้ใช้บ้าง",
      "4 รับจอง",
      "4 งานประจำวัน",
      "4 ราคาและตัวเลข",
      "3 เริ่มต้นอย่างไร",
      "4 สมัคร",
      "4 ทีมงานอนุมัติ",
      "4 ตั้งค่าแล้วเปิดรับจอง",
      "4 ครบ 3 เดือน เลือกแพลน",
      "3 หลังครบ 3 เดือน",
    ]);
    // Platform prices change in the admin settings, so none is written here (owner, 2026-12-13).
    expect(text(host)).not.toMatch(/฿|\d\s*%/);
  });

  it("offers hosts the sign-up at both ends of their chapter, and nowhere before it", () => {
    const html = fullHtml();
    expect(hostPart(html).match(/href="\/register"/g)).toHaveLength(2);
    expect(guestPart(html)).not.toContain('href="/register"');
  });

  // The numbers live in code; the words must follow them, or the page promises what a host does not get.
  it.each([
    ["th", `ฟรี ${FREE_TRIAL_MONTHS} เดือน`, `ได้ถึง ${MAX_STAFF_PER_HOST} คน`],
    ["en", `free ${FREE_TRIAL_MONTHS}-month trial`, `up to ${MAX_STAFF_PER_HOST} staff logins`],
  ] as const)("promises the real trial length and staff limit (%s)", (locale, trial, staff) => {
    const host = text(hostPart(fullHtml(locale)));
    expect(host).toContain(trial);
    expect(host).toContain(staff);
    // Every month count in the chapter is the trial.
    const months = [...host.matchAll(/(\d+)[\s-]*(?:เดือน|month)/g)].map((m) => Number(m[1]));
    expect(months.length).toBeGreaterThan(3);
    expect(new Set(months)).toEqual(new Set([FREE_TRIAL_MONTHS]));
  });

  // Five columns in the drawn calendar, so five day names, written out (Chrome has no short Thai weekdays).
  it.each([
    ["th", "ศ8ส9อา10จ11อ12"],
    ["en", "Fri8Sat9Sun10Mon11Tue12"],
  ] as const)("names the five days of the example calendar (%s)", (locale, days) => {
    expect(text(hostPart(fullHtml(locale)))).toContain(days);
  });

  // Drawn examples with made-up houses: eyes only, and said to be examples.
  it("hides the example pictures from screen readers and says they are examples", () => {
    const host = hostPart(fullHtml());
    expect(text(host)).toContain("ภาพประกอบเป็นตัวอย่าง");
    for (const sample of ["สลิปจากแขก", "บ้านดอย", "กำไรสุทธิ"]) {
      const before = host.slice(0, host.indexOf(sample));
      expect(before.lastIndexOf('<div aria-hidden="true"')).toBeGreaterThan(before.lastIndexOf("<h4"));
    }
  });

  // Critique 2026-12-17 F19: the scrolled navbar is 69px; anchors land exactly under it.
  it("scrolls the search and menu anchors to exactly under the scrolled navbar", () => {
    const html = fullHtml();
    for (const id of ["unique-homestays", "destinations", "for-hosts"]) {
      expect(html).toMatch(new RegExp(`id="${id}"[^>]*class="scroll-mt-\\[69px\\]`));
    }
  });

  it("keeps Thai compounds whole", () => {
    const html = serverHtml();
    for (const whole of ["โฮมสเตย์", "เจ้าของที่พัก", "ที่คุณไม่ควรพลาด", "เริ่มต้นได้ในไม่กี่นาที"]) {
      expect(html).toContain(`<span class="whitespace-nowrap">${whole}</span>`);
    }
    expect(html).not.toContain("&lt;nw&gt;");
  });

  it("renders English on the English locale", () => {
    const html = render({ homestays: [{ ...homestay, province: "chiang_mai" }, { ...homestay, slug: "b", province: "nan" }] }, "en");
    expect(html).toContain("Where are you going?");
    expect(html).toContain("Book in 4 easy steps");
    expect(html).toContain("Chiang Mai");
    // Only the homestay's own data (name, location) may stay Thai.
    const thai = html.replaceAll(homestay.name, "").replaceAll(homestay.location, "").match(/[ก-ฺเ-๛]+/g); // Thai letters, not the ฿ sign (U+0E3F)
    expect(thai).toBeNull();
  });

  // DESIGN.md Photo Scrim Rule, kept where the words are: phones flat black/55 (4.75:1 over white); from md the copy
  // sits in the left 65%, which holds black/55 or more, and the photo clears to the right (owner's comp).
  it("keeps the hero copy on a scrim of black/55 or more", () => {
    const html = serverHtml();
    expect(html).toContain("bg-black/55 md:bg-transparent md:bg-linear-to-r md:from-black/60 md:via-black/55 md:via-65% md:to-black/15");
    expect(html).toMatch(/<h1 class="[^"]*max-w-3xl/);
  });

  it("lists homestays once, four to a row from lg, without a horizontal swipe row", () => {
    const html = serverHtml();
    expect(html.match(/href="\/ing-khoa"/g)).toHaveLength(1);
    expect(html).not.toContain("overflow-x-auto");
    expect(html).toContain("grid gap-5 sm:grid-cols-2 lg:grid-cols-4");
  });

  // images.unoptimized is settled, so phones need their own file. No preload, or phones fetch both.
  it("serves phones the small portrait hero and preloads neither", () => {
    const html = serverHtml();
    expect(html).toMatch(/<source media="\(max-width: 767px\)" srcSet="\/hero-mountain-portrait\.jpg"\/>/);
    expect(html).not.toContain('rel="preload"');
    // Vitest doesn't load next.config (no unoptimized), so match the file name, not the exact src.
    expect(html).toMatch(/<img[^>]*fetchPriority="high"[^>]*hero-mountain\.jpg/);
  });
});

describe("topDestinations", () => {
  const at = (slug: string, province: string | null, image: string | null = null) => ({ ...homestay, slug, province, hero_image_url: image });

  it("ranks provinces by how many homestays they have, ties in list order, at most four", () => {
    const list = [at("a", "nan"), at("b", "chiang_mai"), at("c", "chiang_mai"), at("d", "loei"), at("e", "phrae"), at("f", "lampang"), at("g", null)];
    expect(topDestinations(list).map((d) => [d.province, d.count])).toEqual([["chiang_mai", 2], ["nan", 1], ["loei", 1], ["phrae", 1]]);
  });

  // No photos of places exist: the tile borrows the first homestay photo found in that province.
  it("takes the first homestay photo in the province", () => {
    const list = [at("a", "nan"), at("b", "nan", "https://example.test/b.jpg"), at("c", "nan", "https://example.test/c.jpg")];
    expect(topDestinations(list)[0].image).toBe("https://example.test/b.jpg");
  });

  it("shows no tiles for a single province", () => {
    expect(render({ homestays: [at("a", "nan"), at("b", "nan")] })).not.toContain('id="destinations"');
  });
});
