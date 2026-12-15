"use client";

import { Fragment } from "react";
import Image from "next/image";
import { Phone, BadgeCheck, ExternalLink, MapPin, MessageCircle } from "lucide-react";

import { useTranslations, useLocale } from "next-intl";
import { getInitials, lineUrl } from "@/lib/utils";
import { hostContactLink } from "@/lib/quick-booking";
import { fmtDateStr } from "@/lib/format-date";
import { SectionHeading, SectionMark } from "@/components/booking/section-mark";
import { CountUp } from "@/components/booking/reveal";
import { formatThaiPhone } from "@/lib/format-phone";
import { directionsUrl, isMapEmbedUrl } from "@/lib/map-links";

interface HostLocationSectionProps {
  hostName: string;
  hostPhone: string | null;
  /** The homestay's Facebook page; the chat button opens it in Messenger (m.me) when the address allows. */
  facebookUrl?: string | null;
  /** The homestay's LINE ID or link, as the footer takes it. */
  lineId?: string | null;
  hostAvatarUrl: string | null;
  isVerified: boolean;
  hostCreatedAt: string;
  totalBookings: number;
  lastBookingDate: string | null;
  location: string;
  mapEmbedUrl: string | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** Older than this, "last booking" reads as a quiet listing rather than a lively one, so it is left out. */
const RECENT_BOOKING_DAYS = 30;

/** One figure of the host's track record: a large value over a small label, in a column of the stats row. */
function Stat({ value, label, small = false }: { value: React.ReactNode; label?: React.ReactNode; small?: boolean }) {
  return (
    <div className="px-2 [&+&]:border-l [&+&]:border-line">
      <p className={`font-serif leading-tight text-ink lining-nums ${small ? "text-xl" : "text-3xl"}`}>{value}</p>
      {label && <p className="mt-1 text-[13px] text-ink-2">{label}</p>}
    </div>
  );
}

/**
 * The landing's "Meet your host" section: the host's card and, beside it from
 * lg, the location map (anchor #location for the phone menu).
 */
export function HostLocationSection({
  hostName,
  hostPhone,
  facebookUrl,
  lineId,
  hostAvatarUrl,
  isVerified,
  hostCreatedAt,
  totalBookings,
  lastBookingDate,
  location,
  mapEmbedUrl: savedMapUrl,
}: HostLocationSectionProps) {
  const t = useTranslations("hostCard");
  const ta = useTranslations("about");
  const tl = useTranslations("landing");
  const locale = useLocale();

  const chat = hostContactLink(facebookUrl);
  // LINE stands in only without a usable Facebook page (owner, critique 2026-12-15), and only to a LINE address.
  const lineHref = !chat && lineId?.trim() ? lineUrl(lineId) : null;
  const line = lineHref && /^https?:\/\/(line\.me|lin\.ee)\//i.test(lineHref) ? lineHref : null;
  // Only a Maps embed link can show: a share link was a blank box (re-critique 2026-12-16). page.tsx asks the same for About's map link.
  const mapEmbedUrl = isMapEmbedUrl(savedMapUrl) ? savedMapUrl : null;
  const directions = mapEmbedUrl ? directionsUrl(mapEmbedUrl, location) : null;
  const now = Date.now();
  const diffMs = now - new Date(hostCreatedAt).getTime();
  const totalMonths = Math.max(0, Math.floor(diffMs / (30.44 * DAY_MS)));
  const yearsHosting = Math.floor(totalMonths / 12);
  const isUnderOneYear = yearsHosting < 1;
  const recentBookingDate =
    lastBookingDate && now - new Date(lastBookingDate).getTime() <= RECENT_BOOKING_DAYS * DAY_MS ? lastBookingDate : null;

  return (
    <section id="host" className="scroll-mt-20 py-14 md:py-20 lg:py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <SectionMark />
        <SectionHeading>{tl("meetHost")}</SectionHeading>

        {/* Side by side from lg only: at tablet width the split squeezed the name onto two lines and broke the date. */}
        <div className={`mt-8 grid grid-cols-1 gap-5 ${mapEmbedUrl ? "lg:grid-cols-[5fr_7fr]" : "lg:max-w-xl"}`}>
          {/* Who the host is. Verification is shown when earned, never flagged when missing (as in the hero).
              Phones center it like a contact card under the section's left-aligned heading; from md the avatar sits beside the name. */}
          <div className="rounded-[20px] bg-white px-6 py-7 text-center md:text-left">
            <div className="flex flex-col items-center gap-4 md:flex-row md:gap-5">
              {/* Initials on Mist 2 like the review cards: filled Pine is the booking action only (re-critique 2026-12-16). */}
              <div className="h-[88px] w-[88px] shrink-0 overflow-hidden rounded-full bg-mist-2">
                {hostAvatarUrl ? (
                  <Image src={hostAvatarUrl} alt={hostName} width={88} height={88} className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center font-serif text-3xl text-ink">
                    {getInitials(hostName)}
                  </div>
                )}
              </div>
              <div className="min-w-0">
                {/* Words stay whole, so a Thai name wraps between first and last name, not mid-word. */}
                <p className="font-serif text-[26px] leading-snug text-ink">
                  {hostName.split(" ").map((word, i) => (
                    <Fragment key={i}>
                      {i > 0 && " "}
                      <span className="whitespace-nowrap">{word}</span>
                    </Fragment>
                  ))}
                </p>
                {isVerified && (
                  <span className="mt-1 inline-flex items-center gap-1.5 text-sm font-medium text-pine">
                    <BadgeCheck className="h-4 w-4" />
                    {t("verifiedHost")}
                  </span>
                )}
              </div>
            </div>

            {(hostPhone || chat || line) && (
              <div className="mt-5 flex flex-wrap justify-center gap-2.5 md:justify-start">
                {hostPhone && (
                  // An outline pill like the chat beside it: Pine fills only the booking action (critique 2026-12-15).
                  <a
                    href={`tel:${hostPhone}`}
                    className="inline-flex min-h-12 items-center gap-2 whitespace-nowrap rounded-full border border-line-strong px-6 text-[15px] font-medium text-ink transition-colors hover:bg-mist outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2"
                  >
                    <Phone className="h-4 w-4" />
                    {formatThaiPhone(hostPhone)}
                  </a>
                )}
                {/* Chat beside the phone: Messenger when the page address allows it, else the Facebook page itself.
                    Built by hostContactLink, which never turns a non-Facebook address into a button. */}
                {chat && (
                  <a
                    href={chat.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-12 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-line-strong px-6 text-[15px] font-medium text-ink transition-colors hover:bg-mist outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2"
                  >
                    <MessageCircle className="h-4 w-4" />
                    {chat.kind === "messenger" ? t("chatOnMessenger") : t("openFacebookPage")}
                  </a>
                )}
                {line && (
                  <a
                    href={line}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-12 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-line-strong px-6 text-[15px] font-medium text-ink transition-colors hover:bg-mist outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2"
                  >
                    <MessageCircle className="h-4 w-4" />
                    {t("chatOnLine")}
                  </a>
                )}
              </div>
            )}

            {/* Track record. Zero bookings and an old or missing last booking are left out rather than shown as gaps. */}
            <div className={`mt-6 grid border-t border-line pt-5 ${totalBookings > 0 ? "grid-cols-2" : "grid-cols-1"}`}>
              {totalMonths === 0 ? (
                <Stat value={t("monthsHosting", { count: 0 })} small />
              ) : (
                <Stat
                  value={<CountUp value={isUnderOneYear ? totalMonths : yearsHosting} />}
                  label={isUnderOneYear ? t("monthsHosting", { count: totalMonths }) : t("yearsHosting", { count: yearsHosting })}
                />
              )}
              {totalBookings > 0 && (
                <Stat value={<CountUp value={totalBookings} />} label={t("totalBookings", { count: totalBookings })} />
              )}
            </div>
            {recentBookingDate && (
              <p className="mt-4 inline-flex items-center gap-2 text-sm text-ink-2">
                <span aria-hidden className="inline-flex h-2 w-2 rounded-full bg-ink-2" />
                {t("lastBooking")} {fmtDateStr(recentBookingDate, "d MMM yyyy", locale)}
              </p>
            )}
          </div>

          {mapEmbedUrl && (
            <div id="location" className="flex scroll-mt-20 flex-col overflow-hidden rounded-[20px] bg-white">
              {/* The tint holds the map's place until Google's frame paints: blank white read as broken. */}
              <iframe
                src={mapEmbedUrl}
                // flex-1 from lg only: its 0% basis in the auto-height card shrank the map to 150px below lg (re-critique 2026-12-16).
                className="h-72 w-full bg-mist-2 md:h-96 lg:h-auto lg:min-h-[320px] lg:flex-1"
                loading="lazy"
                allowFullScreen
                referrerPolicy="no-referrer-when-downgrade"
                title={ta("mapTitle")}
              />
              <div className="flex items-start gap-3 px-6 py-5">
                <MapPin className="mt-1 h-[18px] w-[18px] shrink-0 text-pine" aria-hidden />
                <div className="min-w-0">
                  <h3 className="font-medium text-ink">{ta("location")}</h3>
                  <p className="text-[15px] text-ink-2">{location}</p>
                  {/* Route to the map's own pin (critique 2026-12-15): the embed alone gave a phone no way to navigate. */}
                  {directions && (
                    <a
                      href={directions}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1 inline-flex min-h-11 items-center gap-1.5 rounded-sm text-[15px] font-medium text-pine underline underline-offset-4 hover:text-pine-hover outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2"
                    >
                      {ta("directions")}
                      <ExternalLink className="h-4 w-4" aria-hidden />
                    </a>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
