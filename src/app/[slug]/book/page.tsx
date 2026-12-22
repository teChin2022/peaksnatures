import type { Metadata } from "next";
import dynamic from "next/dynamic";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { resolveSlugRedirect } from "@/lib/slug-redirect";
import { bookingPath } from "@/lib/booking-path";
import { richTextToPlainText } from "@/lib/sanitize";
import { HeroSection } from "@/components/booking/hero-section";
import { BookSteps } from "@/components/booking/book-steps";
import { DateCard } from "@/components/booking/date-card";
import { RoomsSection } from "@/components/booking/rooms-section";
import { BookingCartProvider } from "@/components/booking/booking-cart-context";
import { DemandTracker } from "@/components/booking/demand-tracker";
import { BookingHeader } from "@/components/booking/booking-header";
import { BookingFooter } from "@/components/booking/booking-footer";
import { BookingStrip } from "@/components/booking/booking-strip";
import { HowToBookBand } from "@/components/booking/how-to-book-band";
import { Breadcrumbs } from "@/components/seo/breadcrumbs";
import { RespectReducedMotion } from "@/components/respect-reduced-motion";
import { SITE_NAME, buildAlternates } from "@/lib/seo";
import { toBookingHost } from "@/lib/public-host";
import { allowsNormal, guestBookingModeOf } from "@/lib/quick-booking";
import { isGuestAiAvailable } from "@/lib/guest-ai/availability";
import { GuestAiAssistant, GuestAiEntryLink } from "@/components/booking/guest-ai-assistant";
import { getHomestayData, getPromoLinkInfo, homestayMetadata, notFoundMetadata, readLocale } from "../data";

const BookingSection = dynamic(() => import("@/components/booking/booking-section").then((m) => m.BookingSection));
const MobileBookingBar = dynamic(() => import("@/components/booking/mobile-booking-bar").then((m) => m.MobileBookingBar));


export const revalidate = 30;

const EMPTY_POPULAR_ROOM_IDS: ReadonlySet<string> = new Set();

interface PageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ promo?: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const data = await getHomestayData(slug, await readLocale());
  if (!data) return notFoundMetadata;

  const tb = await getTranslations("booking");
  const base = homestayMetadata(data.homestay, slug);
  // [slug]/opengraph-image only reaches its own segment, so /book names it:
  // promo links land here and LINE/Facebook previews read this page.
  const images = [`/${slug}/opengraph-image`];
  return {
    ...base,
    title: { absolute: `${data.homestay.name} — ${tb("bookHouse")} | ${SITE_NAME}` },
    alternates: buildAlternates(`/${slug}/book`),
    openGraph: { ...base.openGraph, images },
    twitter: { ...base.twitter, images },
    // The landing (/{slug}) is the page to rank; this one only takes the booking.
    robots: { index: false, follow: true },
  };
}

export default async function HomestayBookingPage({ params, searchParams }: PageProps) {
  const { slug } = await params;
  const { promo: promoParam } = await searchParams;
  const locale = await readLocale();
  const data = await getHomestayData(slug, locale);

  if (!data) {
    // Check if this is an old slug that should redirect, keeping a promo code
    const newSlug = await resolveSlugRedirect(slug);
    if (newSlug) {
      permanentRedirect(bookingPath(newSlug, promoParam));
    }
    notFound();
  }

  // A host who can't take bookings: the landing says so up front. Here the guest could pick
  // dates and a house, and "จองเลย" then did nothing. No promo: the landing sends it back here.
  if (data.bookingDisabled) redirect(`/${data.homestay.slug}`);

  const { homestay, rooms, blockedDates, bookedRanges, seasonalPrices, specialPrices, roomOptions, guestPricing, bookingDisabled, mostBookedRoomId, hasConfirmedBookings } = data;

  const [initialPromo, guestAi] = await Promise.all([
    promoParam && homestay.promo_codes_enabled
      ? getPromoLinkInfo(homestay.id, promoParam)
      : null,
    // The guest AI assistant (migrations 084 / 085): off while bookings are blocked.
    !bookingDisabled && isGuestAiAvailable(homestay.host.id),
  ]);

  const activeRooms = rooms.filter((r) => r.is_active);
  const inactiveRooms = rooms.filter((r) => !r.is_active);

  // Shared catalog for the chosen houses — powers the calendar, the house rows,
  // the summary and the checkout from one source of truth.
  const cartCatalog = {
    rooms: activeRooms,
    seasonalPrices,
    specialPrices,
    roomOptions,
    guestPricing,
    blockedDates,
    bookedRanges,
  };

  const popularRoomId = hasConfirmedBookings && mostBookedRoomId && activeRooms.some((r) => r.id === mostBookedRoomId) ? mostBookedRoomId : null;
  const popularRoomIds = popularRoomId ? new Set<string>([popularRoomId]) : EMPTY_POPULAR_ROOM_IDS;
  const sortedActiveRooms = popularRoomId
    ? [...activeRooms.filter((r) => r.id === popularRoomId), ...activeRooms.filter((r) => r.id !== popularRoomId)]
    : activeRooms;
  const sortedRooms = [...sortedActiveRooms, ...inactiveRooms];

  const tb = await getTranslations("booking");

  const breadcrumbItems = [
    { label: SITE_NAME, href: "/" },
    { label: homestay.name, href: `/${homestay.slug}` },
    { label: tb("bookHouse") },
  ];

  // The booking form is a client component: its props land in the page source,
  // so it gets the homestay without the host row, and only the host fields it reads.
  const { host, ...homestayForClient } = homestay;
  const bookingHost = toBookingHost(host);
  const quickOnly = !allowsNormal(guestBookingModeOf(host));

  return (
    <div className="min-h-screen bg-mist">
      <RespectReducedMotion>
      <BookingCartProvider catalog={cartCatalog} homestayId={homestay.id}>
      <DemandTracker homestayId={homestay.id} />
      <BookingHeader
        homestayName={homestay.name}
        logoUrl={homestay.logo_url}
        slug={homestay.slug}
        homestayId={homestay.id}
        // Hidden when the host turned drafts off, and when bookings are
        // blocked at all — restoring into a dead form helps nobody.
        resumeEnabled={(homestay.host.booking_draft_hours ?? 0) > 0 && !bookingDisabled}
      />

      <main>
        <Breadcrumbs items={breadcrumbItems} visuallyHidden />
        <HeroSection name={homestay.name} location={homestay.location} heroImageUrl={homestay.hero_image_url} />

        {/* The sheet that rises over the photo. No z-index: the checkout opens full screen from inside it (booking-section). */}
        <div className="relative -mt-[26px] rounded-t-[26px] bg-mist pb-12">
          {activeRooms.length > 0 && (
            <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
              <BookSteps />
              {/* The open AI panel takes 380px, so until 1400px the two cards then stack (guest-ai-assistant). */}
              <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-[minmax(0,1.18fr)_minmax(0,1fr)] lg:items-start lg:gap-5">
                <DateCard />
                <RoomsSection rooms={sortedRooms} seasonalPrices={seasonalPrices} specialPrices={specialPrices} popularRoomIds={popularRoomIds} promo={initialPromo} />
              </div>
              <GuestAiEntryLink guestAiEnabled={guestAi} />
              <BookingStrip quickOnly={quickOnly} />
              <HowToBookBand
                imageUrl={homestay.gallery?.find((src) => src !== homestay.hero_image_url) ?? null}
                checkInTime={homestay.check_in_time}
                checkOutTime={homestay.check_out_time}
                cancellationDays={homestay.host.cancellation_days ?? 0}
                quickOnly={quickOnly}
              />
            </div>
          )}

          {/* The checkout, and the "no house open" card when there is nothing to choose. */}
          <BookingSection
            homestay={homestayForClient}
            rooms={activeRooms}
            blockedDates={blockedDates}
            bookedRanges={bookedRanges}
            host={bookingHost}
            seasonalPrices={seasonalPrices}
            specialPrices={specialPrices}
            roomOptions={roomOptions}
            guestPricing={guestPricing}
            bookingDisabled={bookingDisabled}
            initialPromo={initialPromo}
          />
        </div>
      </main>

      <MobileBookingBar guestAiEnabled={guestAi} />
            <GuestAiAssistant slug={homestay.slug} guestAiEnabled={guestAi} contact={{ lineId: homestay.line_id, phone: homestay.host.phone }} />
      </BookingCartProvider>

      <BookingFooter
        homestayName={homestay.name}
        slug={homestay.slug}
        logoUrl={homestay.logo_url}
        tagline={homestay.tagline}
        location={homestay.location}
        hasPolicies={Boolean(richTextToPlainText(homestay.policies))}
        hostPhone={homestay.host.phone}
        socialLinks={{
          facebook_url: homestay.facebook_url,
          tiktok_url: homestay.tiktok_url,
          instagram_url: homestay.instagram_url,
          line_id: homestay.line_id,
        }}
      />
      {/* Room for the phone bar under the footer's last line. */}
      {activeRooms.length > 0 && <div aria-hidden className="h-24 bg-pine-deep md:hidden" />}
      </RespectReducedMotion>
    </div>
  );
}
