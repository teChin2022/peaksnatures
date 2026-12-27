// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BookingHeader } from "@/components/booking/booking-header";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key, useLocale: () => "th" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children?: ReactNode }) => createElement("a", { href, ...rest }, children),
}));
// The booking page's header pieces; the landing renders neither.
vi.mock("@/components/booking/resume-booking-dialog", () => ({ ResumeBookingDialog: () => null }));

// Tells React this is a test renderer, so act() flushes effects without warning.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const render = (
  props: {
    bookHref?: string;
    bookingDisabled?: boolean;
    navItems?: { href: string; label: string }[];
    resumeEnabled?: boolean;
    price?: { price: number; from: boolean } | null;
  } = {},
) =>
  act(() =>
    root.render(
      createElement(BookingHeader, { homestayName: "Baan", slug: "baan", homestayId: "homestay-1", ...props }),
    ),
  );
// The phone menu's trigger (common.menu on the landing); the sheet renders in a portal.
const openMenu = () => act(() => (container.querySelector('button[aria-label="menu"]') as HTMLButtonElement).click());
const menu = () => document.querySelector('[role="dialog"]');

// Re-critique 2026-12-16 (F9): from md the phone bar is gone and no price showed above the houses. Owner: the from-price
// beside the scrolled Book button, 768-1279 only (at xl the section links fill the row).
describe("BookingHeader price", () => {
  const price = () => [...container.querySelectorAll("p")].find((p) => p.textContent?.includes("฿"));

  it("shows tonight's price beside Book once scrolled, from lg until xl", () => {
    vi.spyOn(window, "scrollY", "get").mockReturnValue(2000);
    render({ bookHref: "/baan/book", price: { price: 1200, from: true } });
    expect(price()!.textContent).toContain("card.from");
    expect(price()!.textContent).toContain("฿1,200");
    expect(price()!.textContent).toContain("perNight");
    // Below lg the bottom bar shows it (redesign 2026-12-20).
    expect(price()!.className).toMatch(/\bhidden lg:block xl:hidden\b/);
    expect(price()!.className).toMatch(/\bvisible\b/);
  });

  it("labels a price every house shares 'price', not 'from'", () => {
    vi.spyOn(window, "scrollY", "get").mockReturnValue(2000);
    render({ bookHref: "/baan/book", price: { price: 900, from: false } });
    expect(price()!.textContent).toContain("card.price");
  });

  it("keeps it out of sight and out of reach over the hero", () => {
    vi.spyOn(window, "scrollY", "get").mockReturnValue(0);
    render({ bookHref: "/baan/book", price: { price: 1200, from: true } });
    expect(price()!.className).toMatch(/\binvisible\b/);
  });

  it("shows no price when the host can't take bookings, or on /book (no price given)", () => {
    vi.spyOn(window, "scrollY", "get").mockReturnValue(2000);
    render({ bookHref: "/baan/book", bookingDisabled: true, price: { price: 1200, from: true } });
    expect(price()).toBeUndefined();
    render({ bookHref: "/baan/book" });
    expect(price()).toBeUndefined();
  });
});

describe("BookingHeader", () => {
  it("starts in its scrolled style when the page opens part-way down", () => {
    // A reload mid-page or a /baan#reviews link: no scroll event comes after mounting.
    vi.spyOn(window, "scrollY", "get").mockReturnValue(600);
    render({ bookHref: "/baan/book" });
    const nav = container.querySelector("nav")!.className;
    // Solid white with a Sand border once scrolled: the old glass let content show through.
    expect(nav).toContain("bg-white");
    expect(nav).toContain("border-line");
    expect(nav).not.toContain("glass-nav");
  });

  // Owner's phone, 2026-12-22: the shade repeated into the see-through 1px border and drew a black line on the photo.
  it("keeps the shade over the phone photo out of the header's border", () => {
    render({ bookHref: "/baan/book" });
    const nav = container.querySelector("nav")!.className;
    expect(nav).toContain("border-transparent");
    expect(nav).toContain("bg-gradient-to-b");
    expect(nav).toContain("bg-no-repeat");
  });

  it("links the landing's Book button to the booking page", () => {
    render({ bookHref: "/baan/book" });
    expect(container.querySelector('a[href="/baan/book"]')).not.toBeNull();
  });

  // Redesign 2026-12-20: at the top the booking card sits beside the photos, and below lg the bottom bar books.
  it("shows the landing's Book button from lg once scrolled only", () => {
    vi.spyOn(window, "scrollY", "get").mockReturnValue(0);
    render({ bookHref: "/baan/book" });
    expect(container.querySelector('nav a[href="/baan/book"]')!.className).toMatch(/(^|\s)hidden$/);
    vi.spyOn(window, "scrollY", "get").mockReturnValue(2000);
    render({ bookHref: "/baan/book" });
    expect(container.querySelector('nav a[href="/baan/book"]')!.className).toMatch(/\bhidden lg:inline-flex\b/);
  });

  // No full-screen hero repeats the name any more, so the landing's header names the place from the first paint, in
  // the page's bold sans; /book's hero still names it, so its header shows the name once scrolled.
  it("names the place at the top of the landing; /book has its photo header for that, and says where the way back goes", () => {
    vi.spyOn(window, "scrollY", "get").mockReturnValue(0);
    const name = () => [...container.querySelectorAll("nav span")].find((s) => s.textContent === "Baan");
    render({ bookHref: "/baan/book" });
    expect(name()!.className).toMatch(/\bfont-bold\b/);
    render({});
    expect(name()).toBeUndefined();
    expect(container.querySelector('nav a[href="/baan"]')!.textContent).toBe("backToStay");
  });

  it("stays on the photo of /book and scrolls away with it, while the landing's follows the page and turns solid", () => {
    vi.spyOn(window, "scrollY", "get").mockReturnValue(2000);
    const nav = () => container.querySelector("[data-site-header]")!.className;
    render({ bookHref: "/baan/book" });
    expect(nav()).toMatch(/\bfixed\b/);
    expect(nav()).toMatch(/\bbg-white\b/);
    render({});
    expect(nav()).toMatch(/\babsolute\b/);
    expect(nav()).not.toMatch(/\bbg-white\b/);
  });

  it("drops the landing's Book button while the host can't take bookings", () => {
    render({ bookHref: "/baan/book", bookingDisabled: true });
    expect(container.querySelector('a[href="/baan/book"]')).toBeNull();
  });

  it("offers Book inside the landing's phone menu, which dims the sticky Book bar", () => {
    render({ bookHref: "/baan/book" });
    openMenu();
    expect(menu()!.querySelector('a[href="/baan/book"]')?.textContent).toBe("bookHouse");
  });

  it("leaves Book out of the phone menu while the host can't take bookings", () => {
    render({ bookHref: "/baan/book", bookingDisabled: true });
    openMenu();
    expect(menu()).not.toBeNull();
    expect(menu()!.querySelector('a[href="/baan/book"]')).toBeNull();
  });

  // Owner, 2026-11-15: the landing's phone menu held the booking tools only, as on /book. Since 2026-12-15 (critique:
  // a 10k px phone page with no way to jump) its section links lead. Since 2026-12-27 the tools follow under
  // "การจองของฉัน" and Book closes the panel.
  it("puts the landing's section links in the header row and first in its phone menu, then the booking tools under their heading, then Book", () => {
    render({ bookHref: "/baan/book", navItems: [{ href: "#about", label: "about" }, { href: "#reviews", label: "reviews" }] });
    expect(container.querySelector('nav a[href="#about"]')).not.toBeNull();
    openMenu();
    const links = [...menu()!.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(links).toEqual(["#about", "#reviews", "/baan/check-in-out", "/baan/change-booking", "/baan/reviews", "/baan/book"]);
    expect(menu()!.querySelector("h3")!.textContent).toBe("myBooking");
    expect(menu()!.querySelector("h3")!.parentElement!.querySelectorAll("a")).toHaveLength(3);
  });

  // Critique 2026-12-15 (F3): on the landing's xl row, beside six section links, an icon-only ≡ read as "more links".
  it("names the booking menu in words on the landing's wide screens and on /book", () => {
    render({ bookHref: "/baan/book", navItems: [{ href: "#about", label: "about" }] });
    const landing = container.querySelector('button[aria-haspopup="menu"]')!;
    expect(landing.textContent).toBe("myBooking");
    expect(landing.hasAttribute("aria-label")).toBe(false);
    render({});
    const book = container.querySelector('button[aria-haspopup="menu"]')!;
    expect(book.hasAttribute("aria-label")).toBe(false);
    expect(book.textContent).toBe("myBooking");
  });

  it("gives the booking page the same tools, after a link back to the homestay's page", () => {
    render({ resumeEnabled: true });
    // On /book the phone menu's trigger is named "ตัวเลือกการจอง" (bookingMenu.aria); it comes before the desktop dropdown's.
    act(() => (container.querySelector('button[aria-label="aria"]') as HTMLButtonElement).click());
    const items = [...menu()!.querySelectorAll("a, button")]
      .map((el) => el.getAttribute("href") ?? el.textContent?.trim())
      .filter((v) => v !== "close" && v !== "");
    expect(items).toEqual(expect.arrayContaining(["/baan", "/baan/check-in-out", "/baan/change-booking", "resumeBooking", "/baan/reviews"]));
    expect(items.indexOf("/baan")).toBeLessThan(items.indexOf("/baan/check-in-out"));
  });
});
