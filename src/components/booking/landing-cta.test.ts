import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { LandingBookBar, LandingBookCard } from "@/components/booking/landing-cta";

vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children?: ReactNode }) => createElement("a", { href, ...rest }, children),
}));

type Props = { price?: { price: number; from: boolean } | null; bookingDisabled?: boolean };
const bar = async (props: Props = {}) =>
  renderToStaticMarkup(await LandingBookBar({ bookHref: "/baan/book", price: { price: 1500, from: true }, ...props }));
const card = async (props: Props & { quickOnly?: boolean } = {}) =>
  renderToStaticMarkup(await LandingBookCard({ bookHref: "/baan/book", price: { price: 1500, from: true }, ...props }));
const hrefs = (html: string) => [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);

describe.each([
  ["LandingBookBar", bar],
  ["LandingBookCard", card],
])("%s", (_, render) => {
  it("shows tonight's price, as a minimum when the houses are priced apart", async () => {
    const html = await render();
    expect(html).toContain("฿1,500");
    expect(html).toContain("card.from");
    expect(html).not.toContain("card.price");
  });

  it("labels it 'price' when every house costs the same", async () => {
    const html = await render({ price: { price: 1500, from: false } });
    expect(html).toContain("card.price");
    expect(html).not.toContain("card.from");
  });

  it("shows no price without one", async () => {
    expect(await render({ price: null })).not.toContain("฿");
  });

  // Owner's pick, 2026-12-20: /book reads no dates from a link, so the date fields open its date panel.
  it("sends the dates on to /book's date panel", async () => {
    expect(hrefs(await render())).toContain("/baan/book#date-panel");
  });

  // Owner, 2026-12-22: a notice in place of the whole card looked broken. The words are never faded: at 40% opacity
  // the old Pine pill read at 2.2:1.
  it("keeps the price and a disabled button that says why, with no link, while bookings are off", async () => {
    const html = await render({ bookingDisabled: true });
    expect(html).not.toContain("href=");
    expect(html).toContain("฿1,500");
    const reason = html.match(/<button[^>]*>(?:(?!<\/button>).)*unavailableTitle<\/button>/)![0];
    expect(reason).toContain("disabled");
    expect(reason).not.toContain("opacity-");
  });
});

describe("LandingBookBar", () => {
  it("books straight on to /book beside the dates", async () => {
    expect(hrefs(await bar())).toEqual(["/baan/book#date-panel", "/baan/book"]);
    expect(await bar()).toContain("bookNow");
  });

  // cookie-consent.tsx lifts its notice over a [data-bottom-bar]; from lg the booking card takes over.
  it("marks itself as the bottom bar, below lg only", async () => {
    expect(await bar()).toMatch(/<div data-bottom-bar="true" class="fixed [^"]*\blg:hidden\b/);
  });
});

describe("LandingBookCard", () => {
  it("offers check-in, check-out and the availability check, all on to the date panel", async () => {
    const html = await card();
    expect(hrefs(html)).toEqual(Array(3).fill("/baan/book#date-panel"));
    for (const key of ["checkIn", "checkOut", "checkAvailability", "note"]) expect(html).toContain(key);
  });

  // Owner, 2026-12-22. A quick-only host confirms by hand, so "confirmed automatically" would be false there.
  it("says who gets the money and who confirms, by the host's booking mode", async () => {
    const html = await card();
    expect(html).toContain("payDirect");
    expect(html).toContain("paymentStepAutoConfirm");
    expect(html).not.toContain("paymentStepHostConfirms");
    const quick = await card({ quickOnly: true });
    expect(quick).toContain("paymentStepHostConfirms");
    expect(quick).not.toContain("paymentStepAutoConfirm");
  });

  it("keeps its normal parts while bookings are off: both date fields, disabled, and a note that says why", async () => {
    const off = await card({ bookingDisabled: true });
    expect(off.match(/<button[^>]*disabled=""/g)).toHaveLength(3);
    for (const key of ["pickCheckIn", "pickCheckOut", "unavailableDesc", "payDirect"]) expect(off).toContain(key);
    for (const key of ["checkAvailability", "note"]) expect(off).not.toContain(key);
  });

  // Nothing on /book could take a guest count, so the comp's guests field is left out.
  it("asks for no guest count", async () => {
    expect(await card()).not.toContain("guests");
  });

  it("shows from lg only: below it the bottom bar books", async () => {
    expect(await card()).toMatch(/^<aside class="hidden [^"]*\blg:block\b/);
  });
});
