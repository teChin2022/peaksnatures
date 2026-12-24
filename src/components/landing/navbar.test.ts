// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LandingNavbar } from "@/components/landing/navbar";
import { LandingFooter } from "@/components/landing/footer";
import { MyBookingDialog } from "@/components/landing/my-booking-dialog";
import { MotionGlobalConfig } from "motion/react";
import { withIntl } from "../../../test/helpers/intl";

// happy-dom's Animation.cancel() rejects `finished`, which motion leaves unhandled when the
// menu closes mid-animation (3 "AbortError: The animation was canceled" per run). These tests
// check the menu, not its motion, so animations finish at once.
MotionGlobalConfig.skipAnimations = true;

// LanguageSwitcherIcon refreshes through the App Router, which a test renderer has no instance of.
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

// Tells React this is a test renderer, so act() flushes effects without warning.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(withIntl(createElement(LandingNavbar))));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const hostButton = () => container.querySelector<HTMLButtonElement>('button[aria-controls="landing-host-menu"]')!;

describe("LandingNavbar", () => {
  it("links the logo home and has no glass bar", () => {
    expect(container.querySelector('a[href="/"]')?.textContent).toBe("Peaksnature");
    expect(container.innerHTML).not.toContain("glass-nav");
    expect(container.innerHTML).not.toContain("backdrop-blur");
  });

  // /legal#terms opens part-way down, before any scroll event: the menu stayed white on the pale page (2026-12-24).
  it("is solid at once on a page opened part-way down", () => {
    const y = vi.spyOn(window, "scrollY", "get").mockReturnValue(4000);
    act(() => root.render(withIntl(createElement(LandingNavbar, { key: "again", sectionBase: "/" }))));
    expect(container.querySelector("nav")!.className).toContain("bg-white");
    y.mockReturnValue(0);
    act(() => void window.dispatchEvent(new Event("scroll")));
    expect(container.querySelector("nav")!.className).toContain("bg-transparent");
  });

  it("offers a language switch, like every other public page", () => {
    // "TH / EN" since 2026-12-15 (critique F19): named by its words, so voice control can say what it sees.
    expect(container.querySelector('button[title="เปลี่ยนภาษา"]')?.textContent).toBe("เปลี่ยนภาษา TH / EN");
  });

  it("labels the host menu in visible words and reports whether it is open", async () => {
    expect(hostButton().textContent).toBe("สำหรับเจ้าของที่พัก");
    expect(hostButton().getAttribute("aria-expanded")).toBe("false");
    await act(async () => hostButton().click());
    expect(hostButton().getAttribute("aria-expanded")).toBe("true");
    const register = container.querySelector('#landing-host-menu a[href="/register"]');
    expect(register).toBeTruthy();
    // A background tint alone was ~1.1:1; the links need a real ring.
    expect(register!.className).toContain("focus-visible:ring-2");
  });

  // Owner's comp (2026-12-19): the page's sections as words beside the logo; the provinces only when their tiles show.
  it("links the homestays from the header, and the provinces only when they are on the page", () => {
    const hrefs = () => [...container.querySelectorAll("nav ul a")].map((a) => [a.getAttribute("href"), a.textContent]);
    expect(hrefs()).toEqual([["#unique-homestays", "ที่พักทั้งหมด"]]);
    act(() => root.render(withIntl(createElement(LandingNavbar, { hasDestinations: true }))));
    expect(hrefs()).toEqual([["#unique-homestays", "ที่พักทั้งหมด"], ["#destinations", "จุดหมายปลายทาง"]]);
  });

  // /about shares this header, but the sections are on the home page.
  it("opens the home page's sections from another page, in the header and the phone menu", async () => {
    act(() => root.render(withIntl(createElement(LandingNavbar, { hasDestinations: true, sectionBase: "/" }))));
    const wanted = ["/#unique-homestays", "/#destinations"];
    expect([...container.querySelectorAll("nav ul a")].map((a) => a.getAttribute("href"))).toEqual(wanted);
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="เมนู"]')!.click());
    expect([...document.body.querySelectorAll('[role="dialog"] a')].map((a) => a.getAttribute("href"))).toEqual([...wanted, "/register", "/login"]);
  });

  // Owner, 2026-12-19: the wordmark is bold sans on /, like the headings.
  it("sets the wordmark in sans", () => {
    expect(container.querySelector('a[href="/"]')!.className).not.toContain("font-serif");
  });

  it("closes the host menu on Escape and returns focus to its button", async () => {
    await act(async () => hostButton().click());
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(hostButton().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(hostButton());
  });
});

describe("LandingFooter", () => {
  it("sends help to /trust-safety instead of a second contact-form button", () => {
    const html = renderToStaticMarkup(withIntl(createElement(LandingFooter)));
    expect(html).toContain('href="/trust-safety"');
    expect(html).toContain("ความปลอดภัย &amp; ความน่าเชื่อถือ");
    expect(html).not.toContain("คำถามที่พบบ่อย");
    expect(html).not.toContain("<h4");
    // The wordmark is not a heading; the four link columns are the footer's sections (owner's comp, 2026-12-19).
    expect(html).toContain('<p class="text-[1.625rem] font-bold">Peaksnature</p>');
    expect([...html.matchAll(/<h2 [^>]*>([^<]*)<\/h2>/g)].map((m) => m[1])).toEqual(["เกี่ยวกับเรา", "นโยบาย", "ช่วยเหลือ", "สำหรับเจ้าของที่พัก"]);
  });

  // Shared with /legal: every link starts at the root, so none points at a section /legal does not have.
  // It is the only way to /host-guidelines since the grey PlatformFooter went (2026-12-24).
  it("keeps every link it had, each from the root", () => {
    const html = renderToStaticMarkup(withIntl(createElement(LandingFooter)));
    for (const href of ["/about", "/#unique-homestays", "/legal#privacy", "/legal#terms", "/trust-safety", "/register", "/login", "/host-guidelines", "/recommender"]) {
      expect(html).toContain(`href="${href}"`);
    }
    expect(html).not.toMatch(/href="#/);
    expect(html).toContain('id="contact"');
  });

  // Critique 2026-12-17 F12 (owner-approved wording): "เชื่อมต่อ" is a literal "Connect"; the referrer payouts link
  // is for hosts, so it sits with the host links.
  it("heads the help column 'ช่วยเหลือ' and keeps referrer stats with the host links", () => {
    const html = renderToStaticMarkup(withIntl(createElement(LandingFooter)));
    expect(html).toContain("ช่วยเหลือ");
    expect(html).not.toContain("เชื่อมต่อ");
    const at = (needle: string) => html.indexOf(needle);
    expect(at('href="/login"')).toBeLessThan(at('href="/recommender"'));
    expect(at("ช่วยเหลือ")).toBeLessThan(at('href="/register"'));
    expect(renderToStaticMarkup(withIntl(createElement(LandingFooter), "en"))).toContain(">Help<");
  });

  it("opens the my-booking note from the footer", async () => {
    act(() => root.render(withIntl(createElement(LandingFooter))));
    const open = [...container.querySelectorAll("button")].find((b) => b.textContent === "การจองของฉัน")!;
    expect(open).toBeTruthy();
    await act(async () => open.click());
    expect(document.body.textContent).toContain("ดูหรือเปลี่ยนการจองได้จากลิงก์ในอีเมลยืนยันการจอง");
  });
});

describe("MyBookingDialog", () => {
  // Critique 2026-12-17 F1: a guest who booked has no lookup on /, only the email link; the dialog says so.
  it("explains where to find a booking, in both languages", () => {
    act(() => root.render(withIntl(createElement(MyBookingDialog, { open: true, onOpenChange: () => {} }), "en")));
    expect(document.body.textContent).toContain("My booking");
    expect(document.body.textContent).toContain("To view or change a booking, use the link in your confirmation email");
  });
});

describe("LandingNavbar phone menu", () => {
  it("offers 'การจองของฉัน' and opens the note from it", async () => {
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="เมนู"]')!.click());
    const item = [...document.body.querySelectorAll("button")].find((b) => b.textContent === "การจองของฉัน");
    expect(item).toBeTruthy();
    await act(async () => item!.click());
    expect(document.body.textContent).toContain("ดูหรือเปลี่ยนการจองได้จากลิงก์ในอีเมลยืนยันการจอง");
  });
});
