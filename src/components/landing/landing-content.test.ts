import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LandingContent } from "@/components/landing/landing-content";
import { withIntl } from "../../../test/helpers/intl";

const homestay = {
  slug: "ing-khoa",
  name: "อิงเขา แคมปิ้ง",
  location: "ม่อนเงาะ เชียงใหม่",
  hero_image_url: null,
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

// The server HTML is what a phone on slow 4G sees until hydration: nothing in
// it may wait for JavaScript to become visible (design-direction §7 "Visible at rest").
const serverHtml = (locale: "th" | "en" = "th") =>
  renderToString(withIntl(createElement(LandingContent, { homestays: [homestay], stats: [] }), locale));

// Visible text: <nw> spans sit inside Thai phrases, so phrase checks read the text, not the markup.
const text = (html: string) => html.replace(/<[^>]+>/g, "");
// The guest "why" section runs from its id to the host band ("สำหรับเจ้าของที่พัก"); the host section follows.
const hostBand = "สำหรับเจ้าของที่พัก";
const guestSection = (html: string) => text(html.slice(html.indexOf('id="why-peaksnature"'), html.indexOf(hostBand)));
const hostSection = (html: string) => text(html.slice(html.indexOf(hostBand)));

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

  // Owner's pick 2026-11-13: guests first, so the homestays follow the hero.
  it("puts the homestays before the why and host sections", () => {
    const html = serverHtml();
    const at = (id: string) => html.indexOf(`id="${id}"`);
    expect(at("unique-homestays")).toBeGreaterThan(html.indexOf("<h1"));
    expect(at("unique-homestays")).toBeLessThan(at("why-peaksnature"));
    expect(at("why-peaksnature")).toBeLessThan(html.indexOf('href="/register"'));
  });

  // DESIGN.md: no tracked, uppercased or slanted Thai; Mist Ridge text never lighter than Ink 3 (Line is for rules).
  // Every string in these sections is Thai, so the classes alone are enough to check.
  it("keeps Thai upright and untracked, and text at Ink 3 or darker", () => {
    const html = serverHtml();
    // The one tracked thing is the chapter mark's Latin numeral ("01 ——"), aria-hidden: tracking breaks Thai, not digits.
    const withoutMarks = html.replaceAll("tracking-[0.2em] text-ink-2 lining-nums [counter-increment:landing-section]", "");
    expect(withoutMarks).not.toMatch(/\bitalic\b|\buppercase\b|tracking-\[|tracking-(tight|widest)/);
    expect(html).not.toMatch(/(?<![\w-])text-line/);
  });

  // Owner, 2026-12-13: / joins /[slug] and /book on Mist Ridge, so no earth/brand class is left to drift back.
  it("uses the Mist Ridge palette, not earth or brand", () => {
    // With stats, so the band (hidden when empty) is checked too.
    const stats = [{ value: "172", label: "bookings" as const }, { value: "4.1", label: "rating" as const, count: "10", star: true }];
    const html = renderToString(withIntl(createElement(LandingContent, { homestays: [homestay], stats })));
    expect(html).toContain("172");
    expect(html).not.toMatch(/(?<![\w-])(?:[\w-]+:)*(?:bg|text|border|ring|ring-offset|fill|divide|outline|selection)-(?:earth|brand)\b/);
  });

  // Owner-approved copy (2026-11-13): only claims true for every host; no curation, luxury or deposit claims.
  // Deposits are a host setting, so only the guest section is barred from them (the host rows name it, 2026-12-13).
  it("pitches booking direct, without unverifiable claims", () => {
    const html = serverHtml();
    expect(html).toContain("โอนตรงเข้าบัญชีเจ้าของที่พัก");
    expect(html).toContain("รีวิวจากผู้เข้าพักจริง");
    expect(html).not.toMatch(/หรูหรา|คัดสรร|คัดเลือก|ยั่งยืน|ถูกสร้างขึ้น|ไม่มีค่าลงประกาศ/);
    expect(guestSection(html)).not.toContain("มัดจำ");
  });

  // Owner-approved (2026-12-13), each checked in code: no account (api/bookings), change requests before
  // check-in with no host switch (api/bookings/change-dates), check-in by phone + email. No QR check-in exists.
  it("tells guests they need no account and what they can do after booking", () => {
    const html = serverHtml();
    expect(guestSection(html)).toContain("ไม่ต้องสมัครสมาชิก");
    expect(guestSection(html)).toContain("เลือกวันและบ้านพัก (จองหลายหลังได้)");
    expect(guestSection(html)).toContain("ขอเปลี่ยนวันหรือบ้านพักได้ก่อนเช็คอิน");
    expect(html).not.toContain("QR");
  });

  // Owner's picks (2026-12-13): all four host groups, no prices or rates (they live in platform_billing_config),
  // and other channels named generically: nothing syncs with Agoda or Booking.com.
  it("lists what hosts get, without prices or other sites' names", () => {
    const html = serverHtml();
    const hosts = hostSection(html);
    for (const title of [
      "หน้าจองของคุณเอง",
      "ลดความเสี่ยงจากสลิปปลอม",
      "งานแต่ละวันในที่เดียว",
      "กันวันไม่ให้จองซ้อน",
      "ตั้งราคาและเงื่อนไขได้เอง",
      "เห็นตัวเลขของที่พัก",
    ]) {
      expect(hosts).toContain(title);
    }
    expect(hosts).not.toMatch(/฿|\d\s*%/);
    expect(html).not.toMatch(/Agoda|Booking\.com/i);
  });

  // Critique 2026-12-17 (owner: host chapter first): the guest/host switch is a label above the host heading,
  // the six rows sit in three labelled pairs, and phones get a sign-up link before the list, not only the card at the end.
  it("opens the host chapter with its label, three groups and an early sign-up link", () => {
    const html = serverHtml();
    const host = html.slice(html.indexOf(hostBand));
    const at = (needle: string) => host.indexOf(needle);
    expect(host.startsWith(`${hostBand}</p></div><h2`)).toBe(true); // label shares the chapter mark's row, then the heading
    expect(html).not.toContain("py-3 bg-mist text-center"); // the old 48px strip
    const labels = ["รับจอง", "งานประจำวัน", "ราคาและตัวเลข"].map((label) => at(`>${label}</p>`));
    expect(labels.every((i) => i > 0)).toBe(true);
    expect([...labels].sort((a, b) => a - b)).toEqual(labels);
    // The lg:hidden link comes before the first group; the card's link comes after the last row.
    const links = [...host.matchAll(/href="\/register"/g)].map((m) => m.index!);
    expect(links).toHaveLength(2);
    expect(links[0]).toBeLessThan(labels[0]);
    const early = at('<div class="mb-10 lg:hidden">');
    expect(early).toBeGreaterThan(0);
    expect(early).toBeLessThan(links[0]);
    expect(links[1]).toBeGreaterThan(labels[2]);
    expect(serverHtml("en")).toContain(">Get booked</p>");
  });

  // Critique 2026-12-17 F16 (owner picked all 19; static mark only, the reveal motion stays /[slug]'s): the same
  // "0N ——" chapter mark as the homestay pages, one per section, each before its heading.
  it("numbers the three sections with the /[slug] chapter mark, ahead of their headings", () => {
    const html = serverHtml();
    const marks = [...html.matchAll(/\[counter-increment:landing-section\]/g)].map((m) => m.index!);
    expect(marks).toHaveLength(3);
    const at = (id: string) => html.indexOf(id);
    expect(marks[0]).toBeGreaterThan(at('id="unique-homestays"'));
    expect(marks[0]).toBeLessThan(at('id="why-peaksnature"'));
    expect(marks[1]).toBeGreaterThan(at('id="why-peaksnature"'));
    expect(marks[1]).toBeLessThan(at(hostBand));
    expect(marks[2]).toBeLessThan(at(hostBand)); // the audience label sits on the mark's row
    expect(html.slice(marks[2], at(hostBand))).not.toContain("<h2");
    expect(html).not.toContain("data-reveal-pending"); // no RevealScope here: the rule is drawn in the server HTML
  });

  // Critique 2026-12-17 F19: the scrolled navbar is 69px (py-3 + 44px buttons + border, measured in Chrome at 375);
  // an 80px offset left 11px of hero photo showing under it after a search. Change both together if the navbar changes.
  it("scrolls the search and menu anchors to exactly under the scrolled navbar", () => {
    const html = serverHtml();
    for (const id of ["unique-homestays", "why-peaksnature"]) {
      expect(html).toMatch(new RegExp(`id="${id}" class="scroll-mt-\\[69px\\]`));
    }
  });

  // Pine #1F3A33 inside Ink #17201D headings is about 1.4:1 apart: it read as a mistake, not an accent (owner, 2026-12-17).
  it("sets section headings in one colour", () => {
    expect(serverHtml()).not.toMatch(/<h[23][^>]*>(?:(?!<\/h[23]>)[\s\S])*text-pine/);
  });

  // Owner-approved copy (2026-12-13): the first view says what Peaksnature is.
  it("puts the direct-booking promise in the hero", () => {
    const hero = serverHtml().split('role="search"')[0];
    expect(hero.replace(/<[^>]+>/g, "")).toContain("จองและชำระเงินกับเจ้าของโฮมสเตย์โดยตรง ไม่ผ่านคนกลาง");
    // Chrome's Thai dictionary breaks โฮม|สเตย์ at 375px; the word stays whole.
    expect(hero).toContain('<span class="whitespace-nowrap">โฮมสเตย์</span>');
  });

  // Owner-approved (2026-12-13). True in both booking modes: "send the slip" (upload or Messenger),
  // "once confirmed" (system or host), and checkout always shows the cancellation terms.
  it("says how booking works and that cancellation terms show before paying", () => {
    const html = serverHtml();
    expect(html).toContain("ขั้นตอนการจอง");
    expect(text(html)).toContain("เงื่อนไขการยกเลิกของแต่ละที่พักแสดงให้เห็นก่อนชำระเงิน");
    expect(html).not.toContain("อัตโนมัติ");
  });

  // Owner-approved (2026-12-13): approval first, then 1 free month (api/admin/hosts/[id]/approve sets it);
  // no host screens every booking, so no "คัดกรองก่อนตอบรับ".
  it("tells hosts about approval and the free month", () => {
    const html = serverHtml();
    expect(html).toContain("ทีมงานตรวจสอบและอนุมัติก่อนเปิดหน้าจอง ใช้ฟรี 1 เดือนหลังอนุมัติ");
    expect(html).toContain("ลดความเสี่ยงจากสลิปปลอม");
    expect(html).not.toContain("คัดกรองก่อนตอบรับ");
  });

  // Critique 2026-12-17 F5 (owner-approved wording): the booking process is four numbered steps, then the cancellation note.
  it("lists the booking process as four steps with the cancellation note after them", () => {
    const html = serverHtml();
    const steps = html.match(/<ol class="list-decimal[^>]*>([\s\S]*?)<\/ol>/);
    expect(steps).toBeTruthy();
    expect([...steps![1].matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => text(m[1]))).toEqual([
      "เลือกวันและบ้านพัก (จองหลายหลังได้)",
      "ระบบกันบ้านพักไว้ระหว่างชำระเงิน",
      "โอนเงินแล้วส่งสลิป",
      "รับอีเมลเมื่อยืนยันการจอง",
    ]);
    const after = html.slice(html.indexOf("</ol>"));
    expect(text(after.slice(0, after.indexOf("</p>")))).toContain("เงื่อนไขการยกเลิกของแต่ละที่พักแสดงให้เห็นก่อนชำระเงิน");
    // A list inside <p> is invalid HTML and React reports it as a hydration error.
    expect(html).not.toMatch(/<p(?:\s[^>]*)?>(?:(?!<\/p>)[\s\S])*<ol/);
  });

  // Critique 2026-12-17 F2/F3 (owner-approved): the host section is the host's own booking page, not a listing,
  // and "free" says for how long.
  it("calls the host offer an own booking page and says the free period in the headline", () => {
    const hosts = hostSection(serverHtml());
    expect(hosts).toContain("เปิดหน้าจองโฮมสเตย์ของคุณเอง");
    expect(hosts).toContain("เริ่มใช้ฟรี 1 เดือน");
    expect(hosts).not.toMatch(/ลงประกาศ|สมัครฟรี/);
    expect(serverHtml("en")).toContain("Open your homestay&#x27;s own booking page");
    expect(text(serverHtml("en"))).toContain("Start free for 1 month");
  });

  // Chrome's Thai dictionary split these at 375–1280px (ราย|ได้, บริการ|เสริม, Walk-|in); <nw> keeps them whole.
  it("keeps Thai compounds and the page URL on one line", () => {
    const html = serverHtml();
    for (const whole of ["รายได้", "บริการเสริม", "Walk-in", "peaksnature.com/ชื่อของคุณ", "ชำระเงิน"]) {
      expect(html).toContain(`<span class="whitespace-nowrap">${whole}</span>`);
    }
    expect(html).not.toContain("&lt;nw&gt;");
    expect(serverHtml("en")).toContain('<span class="whitespace-nowrap">peaksnature.com/your-name</span>');
  });

  it("renders English on the English locale", () => {
    const html = serverHtml("en");
    expect(html).toContain("Where are you going?");
    expect(html).toContain("Book directly with ");
    expect(html).toContain("Price");
    // Only the homestay's own data (name, location) may stay Thai.
    const thai = html.replaceAll(homestay.name, "").replaceAll(homestay.location, "").match(/[ก-ฺเ-๛]+/g); // Thai letters, not the ฿ sign (U+0E3F)
    expect(thai).toBeNull();
  });

  it("labels the stats band in the visitor's language", () => {
    const stats = [
      { value: "36", label: "homestays" as const },
      { value: "4.8", label: "rating" as const, count: "11", star: true },
    ];
    const html = renderToString(withIntl(createElement(LandingContent, { homestays: [homestay], stats })));
    expect(html).toContain("โฮมสเตย์ที่เปิดให้จอง");
    expect(html).toContain("จาก 11 รีวิวผู้เข้าพักจริง");
  });

  // DESIGN.md Photo Scrim Rule: white text holds 4.5:1 over any photo. Flat black/55 over pure
  // white gives L≈0.171, so 4.75:1; the old gradient was ~black/20–30 behind the subtitle.
  it("puts the hero copy on a flat scrim that holds 4.5:1 over any photo", () => {
    const html = serverHtml();
    expect(html).toContain("bg-black/55");
    expect(html).not.toContain("bg-gradient");
  });

  // Owner's pick 2026-11-13: phones get a vertical list, not a sideways carousel, and each card renders once.
  it("lists homestays once, without a horizontal swipe row", () => {
    const html = serverHtml();
    expect(html.match(/href="\/ing-khoa"/g)).toHaveLength(1);
    expect(html).not.toContain("overflow-x-auto");
    expect(html).toContain("aspect-[4/3] sm:aspect-[4/5]");
  });

  // With fewer than 3 homestays a 3-column grid left a hole at lg; two fill the row with wider photos.
  it("fills the row when only two homestays are listed", () => {
    const two = [homestay, { ...homestay, slug: "doi-view", name: "ดอยวิว" }];
    const html = renderToString(withIntl(createElement(LandingContent, { homestays: two, stats: [] })));
    expect(html).not.toContain("lg:grid-cols-3");
    expect(html).toContain("lg:aspect-[4/3]");
    expect(serverHtml()).not.toContain("lg:aspect-[4/3]"); // one homestay keeps the normal card
  });

  // images.unoptimized is settled, so phones need their own file: an 800×1200 portrait crop
  // (111 KB) instead of the 2000px, 620 KB original. No preload, or phones fetch both.
  it("serves phones the small portrait hero and preloads neither", () => {
    const html = serverHtml();
    expect(html).toMatch(/<source media="\(max-width: 767px\)" srcSet="\/hero-mountain-portrait\.jpg"\/>/);
    expect(html).not.toContain('rel="preload"');
    // Vitest doesn't load next.config (no unoptimized), so match the file name, not the exact src.
    expect(html).toMatch(/<img[^>]*fetchPriority="high"[^>]*hero-mountain\.jpg/);
  });

  it("has no scroll progress bar", () => {
    expect(serverHtml()).not.toContain("z-[60]");
  });
});
