import type { Metadata } from "next";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { resolveSlugRedirect } from "@/lib/slug-redirect";
import { richTextToPlainText } from "@/lib/sanitize";
import { bookingPath } from "@/lib/booking-path";
import { allowsNormal, guestBookingModeOf } from "@/lib/quick-booking";
import { billingTodayStr } from "@/lib/billing-dates";
import { cardPrice, homestayPrice } from "@/lib/room-rates";
import { lodgingPrices } from "@/lib/lodging-prices";
import { galleryPhotos } from "@/lib/gallery-layout";
import { BookingHeader } from "@/components/booking/booking-header";
import { BookingFooter } from "@/components/booking/booking-footer";
import { FACT_AMENITIES, LandingIntro } from "@/components/booking/landing-hero";
import { AmenityStrip, RulesStrip } from "@/components/booking/about-section";
import { HostCard, LocationCard } from "@/components/booking/host-location-section";
import { CheckInInfoSection } from "@/components/booking/check-in-info-section";
import { PoliciesSection } from "@/components/booking/policies-section";
import { FaqSection } from "@/components/booking/faq-section";
import { LandingBookBar, LandingBookCard } from "@/components/booking/landing-cta";
import { PageViewTracker } from "@/components/booking/page-view-tracker";
import { RespectReducedMotion } from "@/components/respect-reduced-motion";
import { ReviewsDisplay } from "@/components/reviews/reviews-display";
import { BeforeStayCard, LandingRooms, type LandingRoom } from "@/components/booking/landing-rooms";
import { JsonLd } from "@/components/seo/json-ld";
import { SITE_URL } from "@/lib/seo";
import { homestayCapacity } from "@/lib/homestay-capacity";
import { getHomestayData, homestayMetadata, notFoundMetadata, readLocale } from "./data";

export const revalidate = 30;

interface PageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ promo?: string | string[] }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const data = await getHomestayData(slug, await readLocale());
  return data ? homestayMetadata(data.homestay, slug) : notFoundMetadata;
}

/**
 * The homestay's landing page: what guests read before they book. Booking
 * itself happens on /[slug]/book.
 */
export default async function HomestayLandingPage({ params, searchParams }: PageProps) {
  const { slug } = await params;
  const { promo } = await searchParams;
  // Promo links (dashboard, recommenders) skip the landing: that guest came to book.
  if (promo !== undefined) redirect(bookingPath(slug, promo));

  const locale = await readLocale();
  const data = await getHomestayData(slug, locale);

  if (!data) {
    // Check if this is an old slug that should redirect
    const newSlug = await resolveSlugRedirect(slug);
    if (newSlug) {
      permanentRedirect(`/${newSlug}`);
    }
    notFound();
  }

  const { homestay, rooms, seasonalPrices, reviews, averageRating, categoryAverages, reviewCount, totalBookings, amenityIcons, prohibitionIcons, bookingDisabled, popularRoomId } = data;

  const activeRooms = rooms.filter((r) => r.is_active);
  // No open house means nothing to book: the landing's Book buttons are off and say so. /book is unchanged.
  const canBook = !bookingDisabled && activeRooms.length > 0;
  // Every price on the page is tonight's (Bangkok): the season covering today, else the base price.
  const today = billingTodayStr();
  // With every house closed, the closed ones' price, as their cards show: the booking card keeps its layout.
  const barPrice = homestayPrice(activeRooms.length > 0 ? activeRooms : rooms, seasonalPrices, today);
  const bookHref = bookingPath(homestay.slug);
  // Same rule as /book's tutorial: only a host without slip bookings loses the "confirmed automatically" line.
  const quickOnly = !allowsNormal(guestBookingModeOf(homestay.host));
  // The main photo leads the photos now that no full-screen hero shows it (redesign 2026-12-20).
  const photos = [...new Set([homestay.hero_image_url, ...galleryPhotos(homestay.gallery || [], activeRooms.map((r) => r.images ?? []))].filter((u): u is string => Boolean(u)))];
  // Every house; only the fields the cards show.
  const landingRooms: LandingRoom[] = rooms.map((r) => {
    // The same price as the house card on /book.
    const price = cardPrice(r.price_per_night, seasonalPrices.filter((s) => s.room_id === r.id), today);
    return {
      id: r.id,
      name: r.name,
      price,
      max_guests: r.max_guests,
      quantity: r.quantity,
      images: r.images ?? [],
      is_active: r.is_active,
    };
  });

  const pageUrl = `${SITE_URL}/${homestay.slug}`;

  const lodgingLd: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "LodgingBusiness",
    "@id": pageUrl,
    name: homestay.name,
    description: richTextToPlainText(homestay.description),
    url: pageUrl,
    image: [homestay.hero_image_url, ...(homestay.gallery || [])].filter(Boolean),
    address: {
      "@type": "PostalAddress",
      addressLocality: homestay.location,
      addressCountry: "TH",
    },
    telephone: homestay.host.phone ?? undefined,
    checkinTime: homestay.check_in_time ?? undefined,
    checkoutTime: homestay.check_out_time ?? undefined,
    sameAs: [homestay.facebook_url, homestay.instagram_url, homestay.tiktok_url].filter(Boolean),
    amenityFeature: (homestay.amenities || []).map((name) => ({
      "@type": "LocationFeatureSpecification",
      name,
      value: true,
    })),
    petsAllowed: (homestay.prohibitions || []).some((p) => /pet|สัตว์/i.test(p)) ? false : undefined,
  };
  // Search engines get the prices the page shows: each card's price, and the lowest as the range.
  const ldPrices = lodgingPrices(activeRooms, seasonalPrices, today);
  if (ldPrices) Object.assign(lodgingLd, ldPrices);
  if (reviewCount > 0 && averageRating > 0) {
    lodgingLd.aggregateRating = {
      "@type": "AggregateRating",
      ratingValue: averageRating,
      reviewCount,
      bestRating: 5,
      worstRating: 1,
    };
  }
  if (reviews.length > 0) {
    lodgingLd.review = reviews.slice(0, 5).map((r) => ({
      "@type": "Review",
      author: { "@type": "Person", name: r.guest_name },
      datePublished: r.created_at,
      reviewRating: {
        "@type": "Rating",
        ratingValue: r.rating,
        bestRating: 5,
        worstRating: 1,
      },
      reviewBody: r.comment ?? undefined,
    }));
  }

  const faqItems = (homestay.faq || []).filter(
    (f) => f.question?.trim() && f.answer?.trim(),
  );
  const faqLd = faqItems.length > 0
    ? {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        mainEntity: faqItems.map((f) => ({
          "@type": "Question",
          name: f.question,
          acceptedAnswer: { "@type": "Answer", text: f.answer },
        })),
      }
    : null;

  const tl = await getTranslations("landing");
  const hasPolicies = Boolean(richTextToPlainText(homestay.policies));
  // Section links: the header's xl row, the phone menu and the footer's first column. Only the sections that render:
  // each one hides itself when empty. Their own labels, not the section titles: the English titles were too long for
  // the 1280px header row (owner, 2026-12-15).
  const navItems = [
    { href: "#about", label: tl("nav.about") },
    ...(landingRooms.length > 0 ? [{ href: "#rooms", label: tl("nav.houses") }] : []),
    { href: "#host", label: tl("nav.host") },
    ...(reviewCount > 0 ? [{ href: "#reviews", label: tl("nav.reviews") }] : []),
    ...(faqItems.length > 0 ? [{ href: "#faq", label: tl("nav.faq") }] : []),
  ];

  return (
    <div className="relative min-h-screen bg-mist">
      <JsonLd data={lodgingLd} id="ld-lodging" />
      {faqLd && <JsonLd data={faqLd} id="ld-faq" />}
      <PageViewTracker homestayId={homestay.id} />
      <BookingHeader
        homestayName={homestay.name}
        logoUrl={homestay.logo_url}
        slug={homestay.slug}
        homestayId={homestay.id}
        bookHref={bookHref}
        bookingDisabled={!canBook}
        navItems={navItems}
        price={barPrice}
      />
      {/* Fixed to the bottom below lg; this early in the page so screen readers meet it before the footer. */}
      <LandingBookBar bookHref={bookHref} price={barPrice} bookingDisabled={!canBook} />

      <RespectReducedMotion>
      {/* The redesign of 2026-12-20 (owner's comp): the place and its booking card, the houses, then everything a guest
          checks before booking in cards. Every card hides itself when the host left it empty. */}
      <main className="pb-14 lg:pb-16">
        <LandingIntro
          name={homestay.name}
          tagline={homestay.tagline}
          description={richTextToPlainText(homestay.description) ? homestay.description : ""}
          location={homestay.location}
          photos={photos}
          heroImageUrl={homestay.hero_image_url}
          verified={homestay.host.is_verified}
          averageRating={averageRating}
          reviewCount={reviewCount}
          maxGuests={homestayCapacity(activeRooms)}
          amenities={homestay.amenities}
          amenityIcons={amenityIcons}
          bookCard={<LandingBookCard bookHref={bookHref} price={barPrice} bookingDisabled={!canBook} quickOnly={quickOnly} />}
        />

        <LandingRooms rooms={landingRooms} bookHref={bookHref} bookingDisabled={!canBook} severalHouses={activeRooms.length > 1} popularRoomId={popularRoomId} />

        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          {/* After the ones the facts row already shows: a place with three amenities had the same three twice (owner, 2026-12-22). */}
          <AmenityStrip
            labels={homestay.amenities.slice(FACT_AMENITIES)}
            icons={amenityIcons?.slice(FACT_AMENITIES)}
            severalHouses={activeRooms.length > 1}
          />
          {/* Under the amenities (owner, 2026-12-21): what the place has, then what it asks. */}
          <RulesStrip labels={homestay.prohibitions} icons={prohibitionIcons} />

          {/* Four across from xl: at 1024 each card was ~225px and the row stood 416px tall around one long card.
              Host first, then reviews (owner, 2026-12-21). One even column per card shown (layout A, owner
              2026-12-21): a fixed four left a homestay without reviews an empty last column. Two by two from md, an
              odd last card full width. */}
          <div className="grid gap-3.5 pt-6 md:grid-cols-2 md:max-xl:[&>:last-child:nth-child(odd)]:col-span-2 lg:gap-5 lg:pt-8 xl:grid-flow-col xl:grid-cols-none xl:auto-cols-fr">
            <HostCard
              hostName={homestay.host.name}
              hostPhone={homestay.host.phone}
              facebookUrl={homestay.facebook_url}
              lineId={homestay.line_id}
              hostAvatarUrl={homestay.host.avatar_url}
              isVerified={homestay.host.is_verified}
              hostCreatedAt={homestay.host.created_at}
              totalBookings={totalBookings}
            />
            {/* Results only: writing a review starts from the booking menu. */}
            {reviewCount > 0 && (
              <ReviewsDisplay
                reviews={reviews}
                averageRating={averageRating}
                totalCount={reviewCount}
                categoryAverages={categoryAverages}
                homestayId={homestay.id}
              />
            )}
            <FaqSection items={homestay.faq} />
            <BeforeStayCard
              checkInTime={homestay.check_in_time}
              checkOutTime={homestay.check_out_time}
              cancellationDays={homestay.host.cancellation_days ?? 0}
              quickOnly={quickOnly}
              hasPolicies={hasPolicies}
              bookingDisabled={!canBook}
            />
          </div>

          {/* The map, then the fine print, in full width cards; each renders nothing when empty. */}
          <div className="grid gap-3.5 pt-3.5 empty:hidden lg:gap-5 lg:pt-5">
            <LocationCard homestayName={homestay.name} location={homestay.location} mapEmbedUrl={homestay.map_embed_url} />
            <CheckInInfoSection content={homestay.check_in_info} />
            <PoliciesSection content={homestay.policies} />
          </div>
        </div>
      </main>
      </RespectReducedMotion>

      <BookingFooter
        homestayName={homestay.name}
        slug={homestay.slug}
        logoUrl={homestay.logo_url}
        tagline={homestay.tagline}
        location={homestay.location}
        hostPhone={homestay.host.phone}
        aboutLinks={navItems}
        hasPolicies={hasPolicies}
        socialLinks={{
          facebook_url: homestay.facebook_url,
          tiktok_url: homestay.tiktok_url,
          instagram_url: homestay.instagram_url,
          line_id: homestay.line_id,
        }}
      />
      {/* Room under the floating Book bar at the very bottom, in the footer's color. */}
      <div aria-hidden className="h-[calc(6rem+env(safe-area-inset-bottom))] bg-pine-deep lg:hidden" />
    </div>
  );
}
