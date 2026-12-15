import type { Metadata } from "next";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { resolveSlugRedirect } from "@/lib/slug-redirect";
import { richTextToPlainText } from "@/lib/sanitize";
import { bookingPath } from "@/lib/booking-path";
import { isMapEmbedUrl } from "@/lib/map-links";
import { allowsNormal, guestBookingModeOf } from "@/lib/quick-booking";
import { billingTodayStr } from "@/lib/billing-dates";
import { cardPrice, homestayPrice } from "@/lib/room-rates";
import { lodgingPrices } from "@/lib/lodging-prices";
import { galleryPhotos } from "@/lib/gallery-layout";
import { BookingHeader } from "@/components/booking/booking-header";
import { BookingFooter } from "@/components/booking/booking-footer";
import { LandingHero } from "@/components/booking/landing-hero";
import { AboutSection, ListSection } from "@/components/booking/about-section";
import { GallerySection } from "@/components/booking/gallery-section";
import { HostLocationSection } from "@/components/booking/host-location-section";
import { CheckInInfoSection } from "@/components/booking/check-in-info-section";
import { PoliciesSection } from "@/components/booking/policies-section";
import { FaqSection } from "@/components/booking/faq-section";
import { LandingBookBar, LandingCta } from "@/components/booking/landing-cta";
import { PageViewTracker } from "@/components/booking/page-view-tracker";
import { SectionMark } from "@/components/booking/section-mark";
import { RevealScope } from "@/components/booking/reveal";
import { RespectReducedMotion } from "@/components/respect-reduced-motion";
import { ReviewsDisplay } from "@/components/reviews/reviews-display";
import { LandingRooms, type LandingRoom } from "@/components/booking/landing-rooms";
import { JsonLd } from "@/components/seo/json-ld";
import { Breadcrumbs } from "@/components/seo/breadcrumbs";
import { SITE_NAME, SITE_URL } from "@/lib/seo";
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

  const { homestay, rooms, seasonalPrices, reviews, averageRating, categoryAverages, reviewCount, totalBookings, lastBookingDate, amenityIcons, prohibitionIcons, bookingDisabled, province } = data;

  const activeRooms = rooms.filter((r) => r.is_active);
  // No open house means nothing to book: the landing shows the booking-off notice instead of Book links. /book is unchanged.
  const canBook = !bookingDisabled && activeRooms.length > 0;
  // Every price on the page is tonight's (Bangkok): the season covering today, else the base price.
  const today = billingTodayStr();
  const barPrice = homestayPrice(activeRooms, seasonalPrices, today);
  const bookHref = bookingPath(homestay.slug);
  // Same rule as /book's tutorial: only a host without slip bookings loses the "confirmed automatically" line.
  const quickOnly = !allowsNormal(guestBookingModeOf(homestay.host));
  const photos = galleryPhotos(homestay.gallery || [], activeRooms.map((r) => r.images ?? []));
  // Every house, bookable ones first as on the booking page; only the fields the cards show.
  const landingRooms: LandingRoom[] = [...activeRooms, ...rooms.filter((r) => !r.is_active)].map((r) => {
    // The same price as the house card on /book.
    const price = cardPrice(r.price_per_night, seasonalPrices.filter((s) => s.room_id === r.id), today);
    return {
      id: r.id,
      name: r.name,
      // Sanitized by getHomestayData; an editor left empty ("<p></p>") has no text and counts as none.
      description: richTextToPlainText(r.description) ? r.description : null,
      price,
      max_guests: r.max_guests,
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

  const breadcrumbItems = [
    { label: SITE_NAME, href: "/" },
    { label: homestay.name },
  ];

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
  // Section links: the header's xl row, and the phone menu above the booking tools. The numbered
  // chapters only, in page order (the fine print is reached from them: critique 2026-12-15), and
  // only to the sections that render: each one hides itself when empty.
  // Their own labels, not the section titles: the English titles were too long for the 1280px header row (owner,
  // 2026-12-15). Thai reads as the titles do.
  const navItems = [
    ...(photos.length > 0 ? [{ href: "#gallery", label: tl("nav.photos") }] : []),
    { href: "#about", label: tl("nav.about") },
    ...(landingRooms.length > 0 ? [{ href: "#rooms", label: tl("nav.houses") }] : []),
    ...(reviewCount > 0 ? [{ href: "#reviews", label: tl("nav.reviews") }] : []),
    { href: "#host", label: tl("nav.host") },
    ...(faqItems.length > 0 ? [{ href: "#faq", label: tl("nav.faq") }] : []),
  ];

  return (
    <div className="min-h-screen bg-mist">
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
      {/* Fixed to the bottom on phones; this early in the page so screen readers meet it before the footer. */}
      <LandingBookBar bookHref={bookHref} price={barPrice} bookingDisabled={!canBook} />

      <RespectReducedMotion>
      {/* Resets the counter that numbers each SectionMark. */}
      <main className="[counter-reset:landing-section]">
        {/* Scroll entrances for the photos, stars and closing band below (globals.css "Landing motion"). */}
        <RevealScope>
        <Breadcrumbs items={breadcrumbItems} visuallyHidden />
        <LandingHero
          name={homestay.name}
          tagline={homestay.tagline}
          province={province}
          heroImageUrl={homestay.hero_image_url}
          discoverHref={photos.length > 0 ? "#gallery" : "#about"}
          bookingDisabled={!canBook}
        />

        {/* What guests decide on comes first: photos, the place, its houses, reviews. Then host, map and the fine print. */}
        <GallerySection images={photos} name={homestay.name} />

        <AboutSection
          description={homestay.description}
          maxGuests={homestayCapacity(activeRooms)}
          location={homestay.location}
          hasMap={isMapEmbedUrl(homestay.map_embed_url)}
        />
        <ListSection kind="amenity" labels={homestay.amenities} icons={amenityIcons} />

        <LandingRooms
          rooms={landingRooms}
          bookHref={bookHref}
          bookingDisabled={!canBook}
          quickOnly={quickOnly}
          checkInTime={homestay.check_in_time}
          checkOutTime={homestay.check_out_time}
          cancellationDays={homestay.host.cancellation_days ?? 0}
          hasPolicies={Boolean(richTextToPlainText(homestay.policies))}
        />

        {/* Results only: writing a review starts from the booking page's menu. */}
        {reviewCount > 0 && (
          <section id="reviews" className="bg-pine-mist scroll-mt-20 py-14 md:py-20 lg:py-28">
            <div className="mx-auto max-w-6xl px-4 sm:px-6">
              <SectionMark />
              <ReviewsDisplay
                reviews={reviews}
                averageRating={averageRating}
                totalCount={reviewCount}
                categoryAverages={categoryAverages}
                homestayId={homestay.id}
              />
            </div>
          </section>
        )}

        <HostLocationSection
          hostName={homestay.host.name}
          hostPhone={homestay.host.phone}
          facebookUrl={homestay.facebook_url}
          lineId={homestay.line_id}
          hostAvatarUrl={homestay.host.avatar_url}
          isVerified={homestay.host.is_verified}
          hostCreatedAt={homestay.host.created_at}
          totalBookings={totalBookings}
          lastBookingDate={lastBookingDate}
          location={homestay.location}
          mapEmbedUrl={homestay.map_embed_url}
        />

        {/* The FAQ before the fine print, so the reading doesn't end on the no-refund line (owner, re-critique 2026-12-16). */}
        <FaqSection items={homestay.faq} />

        {/* House rules lead the fine print (owner, 2026-12-13). */}
        <ListSection kind="rule" labels={homestay.prohibitions} icons={prohibitionIcons} />

        {/* Check-in, then policies, in the FAQ's reading column. Side by side, the clamped check-in sat beside policies
            shown in full and left an 860px hole (owner, final polish 2026-12-15). Each renders nothing when empty. */}
        <div className="mx-auto grid max-w-[820px] gap-14 px-4 pb-14 empty:hidden sm:px-6 md:pb-20 lg:pb-28">
          <CheckInInfoSection content={homestay.check_in_info} />
          <PoliciesSection content={homestay.policies} />
        </div>

        <LandingCta bookHref={bookHref} bookingDisabled={!canBook} imageUrl={homestay.hero_image_url} quickOnly={quickOnly} name={homestay.name} />
        </RevealScope>
      </main>
      </RespectReducedMotion>

      <BookingFooter
        homestayName={homestay.name}
        logoUrl={homestay.logo_url}
        location={homestay.location}
        hostPhone={homestay.host.phone}
        socialLinks={{
          facebook_url: homestay.facebook_url,
          tiktok_url: homestay.tiktok_url,
          instagram_url: homestay.instagram_url,
          line_id: homestay.line_id,
        }}
      />
      {/* Room under the fixed Book bar at the very bottom, in the footer's color. */}
      <div aria-hidden className="h-[calc(5rem+env(safe-area-inset-bottom))] bg-pine-deep md:hidden" />
    </div>
  );
}
