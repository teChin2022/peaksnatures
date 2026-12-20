import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { isHostBlocked } from "@/lib/plan-expiry";
import { isHostApproved } from "@/lib/public-host";
import { provinceFromAddress } from "@/lib/provinces";
import { compareHomestays } from "@/lib/homestay-order";
import { billingTodayStr } from "@/lib/billing-dates";
import { homestayPrice } from "@/lib/room-rates";
import { homestayCapacity, homestayHouseCount } from "@/lib/homestay-capacity";
import type { Room, RoomSeasonalPrice } from "@/types/database";
import { getLandingRows, localizeLandingHomestays, pickReviewQuotes } from "./landing-data";
import { LandingNavbar } from "@/components/landing/navbar";
import { LandingContent } from "@/components/landing/landing-content";
import { LandingFooter } from "@/components/landing/footer";
import { RespectReducedMotion } from "@/components/respect-reduced-motion";
import {
  SITE_NAME,
  SITE_TITLE_DEFAULT,
  SITE_DESCRIPTION,
  DEFAULT_OG_IMAGE,
  buildAlternates,
} from "@/lib/seo";

export const revalidate = 60;

export const metadata: Metadata = {
  title: {
    absolute: SITE_TITLE_DEFAULT,
  },
  description: SITE_DESCRIPTION,
  alternates: buildAlternates("/"),
  openGraph: {
    title: SITE_TITLE_DEFAULT,
    description: SITE_DESCRIPTION,
    url: "/",
    type: "website",
    siteName: SITE_NAME,
    images: [DEFAULT_OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE_DEFAULT,
    description: SITE_DESCRIPTION,
    images: [DEFAULT_OG_IMAGE],
  },
};

export default async function Home({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const { q, guests } = await searchParams;
  // Only the first value, trimmed and capped: this string is echoed on the page and matched against the list.
  const initialQuery = (Array.isArray(q) ? q[0] : q)?.trim().slice(0, 100) ?? "";
  // A whole number of guests, 0 (any) when missing or nonsense.
  const initialGuests = Math.min(99, Math.max(0, parseInt((Array.isArray(guests) ? guests[0] : guests) ?? "", 10) || 0));
  const tc = await getTranslations("common");
  const { homestays, roomRows, hostRows, reviewRows, quoteRows, ...cached } = await getLandingRows();
  const pastDueHostIds = new Set(cached.pastDueHostIds);

  const rooms = (roomRows as unknown as (Pick<Room, "id" | "homestay_id" | "price_per_night" | "max_guests" | "quantity"> & {
    room_seasonal_prices: Pick<RoomSeasonalPrice, "room_id" | "start_date" | "end_date" | "price_per_night">[] | null;
  })[]) || [];
  // Tonight's price per homestay, as its /[slug] Book bar shows it: the cheapest house, "from" when they differ.
  const today = billingTodayStr();
  const priceMap = new Map(
    [...new Set(rooms.map((r) => r.homestay_id))].map((id) => {
      const own = rooms.filter((r) => r.homestay_id === id);
      return [id, homestayPrice(own, own.flatMap((r) => r.room_seasonal_prices ?? []), today)];
    }),
  );

  const hostVerifiedMap = new Map<string, boolean>();
  const blockedHostIds = new Set<string>();
  for (const host of (hostRows as {
    id: string;
    status: string;
    is_verified: boolean;
    plan_type: string;
    plan_free_expires_at: string | null;
    wallet_balance: number | null;
    wallet_credit_limit: number | null;
    wallet_negative_since: string | null;
  }[]) || []) {
    hostVerifiedMap.set(host.id, host.is_verified);
    if (
      // Not approved by an admin yet: no public listing (audit F-14).
      !isHostApproved(host) ||
      isHostBlocked({
        plan_type: host.plan_type,
        plan_free_expires_at: host.plan_free_expires_at,
        has_past_due_invoice: pastDueHostIds.has(host.id),
        wallet_balance: host.wallet_balance ?? 0,
        wallet_credit_limit: host.wallet_credit_limit,
        wallet_negative_since: host.wallet_negative_since,
      })
    ) {
      blockedHostIds.add(host.id);
    }
  }

  const reviewData = (reviewRows as { homestay_id: string; rating: number }[]) || [];
  const reviewCountMap = new Map<string, number>();
  const reviewSumMap = new Map<string, number>();
  for (const rv of reviewData) {
    reviewCountMap.set(rv.homestay_id, (reviewCountMap.get(rv.homestay_id) || 0) + 1);
    reviewSumMap.set(rv.homestay_id, (reviewSumMap.get(rv.homestay_id) || 0) + rv.rating);
  }

  // Filter out homestays whose host is soft-blocked (expired free plan past grace period)
  const activeHomestays = homestays.filter((h) => !blockedHostIds.has(h.host_id));

  const locale = (await getLocale()) === "en" ? "en" : "th";
  const localizedHomestays = await localizeLandingHomestays(activeHomestays, locale);

  // From the Thai address, before translation: the destination tiles and the search read it in either language.
  const provinceMap = new Map(activeHomestays.map((h) => [h.id, provinceFromAddress(h.location ?? "")]));
  // shortcut: reviewRows stops at Supabase's 1000-row max_rows, so past 1000 reviews the counts understate; move to an RPC aggregate before then.
  const homestayData = localizedHomestays.map((h) => {
    const count = reviewCountMap.get(h.id) || 0;
    const sum = reviewSumMap.get(h.id) || 0;
    return {
      slug: h.slug,
      name: h.name,
      location: h.location,
      province: provinceMap.get(h.id) ?? null,
      hero_image_url: h.hero_image_url,
      gallery: h.gallery || [],
      min_price: priceMap.get(h.id)?.price ?? null,
      price_from: priceMap.get(h.id)?.from ?? false,
      // The active houses' guests times how many of each (the rooms read is active houses only).
      max_guests: homestayCapacity(rooms.filter((r) => r.homestay_id === h.id)),
      house_count: homestayHouseCount(rooms.filter((r) => r.homestay_id === h.id)),
      tagline: h.tagline,
      review_count: count,
      average_rating: count > 0 ? Math.round((sum / count) * 10) / 10 : 0,
      is_host_verified: hostVerifiedMap.get(h.host_id) ?? false,
      created_at: h.created_at,
    };
  });

  homestayData.sort(compareHomestays);

  const nameMap = new Map(localizedHomestays.map((h) => [h.id, h.name]));
  const reviews = pickReviewQuotes(quoteRows, new Set(activeHomestays.map((h) => h.id))).map((r) => ({
    ...r,
    homestayName: nameMap.get(r.homestayId) ?? "",
  }));
  // The header links to the destination tiles only when they show (two provinces or more).
  const hasDestinations = new Set(homestayData.map((h) => h.province).filter(Boolean)).size >= 2;

  return (
    <RespectReducedMotion>
      <div className="min-h-screen bg-mist font-sans text-ink selection:bg-pine-mist">
        {/* First tab stop: past the header to the content (WCAG 2.4.1). */}
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[70] focus:rounded-full focus:bg-white focus:px-5 focus:py-3 focus:text-sm focus:font-semibold focus:text-ink focus:outline-none focus:ring-2 focus:ring-pine"
        >
          {tc("skipToContent")}
        </a>
        <LandingNavbar hasDestinations={hasDestinations} />
        <main id="main">
          <LandingContent homestays={homestayData} reviews={reviews} initialQuery={initialQuery} initialGuests={initialGuests} />
        </main>
        <LandingFooter />
      </div>
    </RespectReducedMotion>
  );
}
