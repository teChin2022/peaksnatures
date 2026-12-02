import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  data: null as Record<string, unknown> | null,
  // Next's redirect() throws to stop rendering; so does this one.
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  }),
}));

vi.mock("next/navigation", () => ({
  redirect: h.redirect,
  permanentRedirect: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
vi.mock("../data", () => ({
  getHomestayData: async () => h.data,
  getPromoLinkInfo: vi.fn(async () => null),
  homestayMetadata: vi.fn(),
  notFoundMetadata: {},
  readLocale: async () => "th",
}));
vi.mock("@/lib/slug-redirect", () => ({ resolveSlugRedirect: async () => null }));
vi.mock("@/lib/guest-ai/availability", () => ({ isGuestAiAvailable: async () => false }));

import HomestayBookingPage from "./page";

const homestayData = (bookingDisabled: boolean) => ({
  homestay: { id: "hs-1", slug: "baan", name: "Baan", tagline: null, hero_image_url: null, logo_url: null, promo_codes_enabled: true, host: { id: "host-1" } },
  rooms: [],
  blockedDates: [],
  bookedRanges: [],
  seasonalPrices: [],
  specialPrices: [],
  roomOptions: [],
  guestPricing: [],
  bookingDisabled,
  mostBookedRoomId: null,
  hasConfirmedBookings: false,
});

const open = (promo?: string) =>
  HomestayBookingPage({ params: Promise.resolve({ slug: "baan" }), searchParams: Promise.resolve(promo ? { promo } : {}) });

describe("/[slug]/book while the host can't take bookings", () => {
  beforeEach(() => {
    h.redirect.mockClear();
  });

  // The page used to stay usable: dates and a house could be chosen, and "จองเลย" then did nothing.
  it("sends the guest to the landing, which says bookings are paused", async () => {
    h.data = homestayData(true);
    await expect(open()).rejects.toThrow("NEXT_REDIRECT /baan");
  });

  it("drops a promo code: the landing sends promo links straight back to /book", async () => {
    h.data = homestayData(true);
    await expect(open("SUMMER")).rejects.toThrow("NEXT_REDIRECT /baan");
    expect(h.redirect).toHaveBeenCalledWith("/baan");
  });

  it("renders the booking page for a host who can take bookings", async () => {
    h.data = homestayData(false);
    await expect(open()).resolves.toBeTruthy();
    expect(h.redirect).not.toHaveBeenCalled();
  });
});
