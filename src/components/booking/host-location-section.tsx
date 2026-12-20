"use client";

import { Fragment } from "react";
import Image from "next/image";
import { Phone, BadgeCheck, ExternalLink, MapPin, MessageCircle, User } from "lucide-react";

import { useTranslations, useLocale } from "next-intl";
import { getInitials, lineUrl } from "@/lib/utils";
import { hostContactLink } from "@/lib/quick-booking";
import { fmtDateStr } from "@/lib/format-date";
import { formatThaiPhone } from "@/lib/format-phone";
import { directionsUrl, isMapEmbedUrl } from "@/lib/map-links";

interface HostCardProps {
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
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** Older than this, "last booking" reads as a quiet listing rather than a lively one, so it is left out. */
const RECENT_BOOKING_DAYS = 30;

const CONTACT_PILL =
  "inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-line-strong px-4 text-[13px] font-semibold text-ink transition-colors hover:bg-mist outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2";

/**
 * "เจ้าของที่พัก" (redesign 2026-12-20): who the host is, their track record in one line, and how to reach them.
 * Verification is shown when earned, never flagged when missing.
 */
export function HostCard({
  hostName,
  hostPhone,
  facebookUrl,
  lineId,
  hostAvatarUrl,
  isVerified,
  hostCreatedAt,
  totalBookings,
  lastBookingDate,
}: HostCardProps) {
  const t = useTranslations("hostCard");
  const locale = useLocale();

  const chat = hostContactLink(facebookUrl);
  // LINE stands in only without a usable Facebook page (owner, critique 2026-12-15), and only to a LINE address.
  const lineHref = !chat && lineId?.trim() ? lineUrl(lineId) : null;
  const line = lineHref && /^https?:\/\/(line\.me|lin\.ee)\//i.test(lineHref) ? lineHref : null;
  const now = Date.now();
  const totalMonths = Math.max(0, Math.floor((now - new Date(hostCreatedAt).getTime()) / (30.44 * DAY_MS)));
  const years = Math.floor(totalMonths / 12);
  const hosting =
    totalMonths === 0
      ? t("monthsHosting", { count: 0 })
      : years < 1
        ? `${totalMonths} ${t("monthsHosting", { count: totalMonths })}`
        : `${years} ${t("yearsHosting", { count: years })}`;
  const recentBookingDate =
    lastBookingDate && now - new Date(lastBookingDate).getTime() <= RECENT_BOOKING_DAYS * DAY_MS ? lastBookingDate : null;

  return (
    <article id="host" className="flex scroll-mt-20 flex-col rounded-[14px] bg-white p-5 shadow-soft">
      <h2 className="mb-4 flex items-center gap-2.5 text-base font-bold text-ink">
        <User aria-hidden className="size-[18px] text-pine" />
        {t("title")}
      </h2>
      <div className="flex items-center gap-3.5">
        {/* Initials on Mist 2 like the review cards: filled Pine is the booking action only (re-critique 2026-12-16). */}
        <div className="size-16 shrink-0 overflow-hidden rounded-full bg-mist-2">
          {hostAvatarUrl ? (
            <Image src={hostAvatarUrl} alt={hostName} width={64} height={64} className="size-full object-cover" />
          ) : (
            <div className="flex size-full items-center justify-center text-xl font-semibold text-ink">{getInitials(hostName)}</div>
          )}
        </div>
        <div className="min-w-0">
          {/* Words stay whole, so a Thai name wraps between first and last name, not mid-word. */}
          <p className="text-base font-bold text-ink">
            {hostName.split(" ").map((word, i) => (
              <Fragment key={i}>
                {i > 0 && " "}
                <span className="whitespace-nowrap">{word}</span>
              </Fragment>
            ))}
          </p>
          {isVerified && (
            <span className="mt-0.5 inline-flex items-center gap-1 text-[13px] font-semibold text-pine">
              <BadgeCheck aria-hidden className="size-3.5" />
              {t("verifiedHost")}
            </span>
          )}
          {/* Zero bookings are left out rather than shown as a gap. */}
          <p className="mt-1 text-[13px] text-ink-2">
            <span className="whitespace-nowrap">{hosting}</span>
            {totalBookings > 0 && (
              <>
                {" · "}
                <span className="whitespace-nowrap">
                  {totalBookings.toLocaleString()} {t("totalBookings", { count: totalBookings })}
                </span>
              </>
            )}
          </p>
          {recentBookingDate && (
            <p className="mt-1 inline-flex items-center gap-2 text-[13px] text-ink-2">
              <span aria-hidden className="inline-flex size-2 rounded-full bg-ink-2" />
              {t("lastBooking")} {fmtDateStr(recentBookingDate, "d MMM yyyy", locale)}
            </p>
          )}
        </div>
      </div>

      {(hostPhone || chat || line) && (
        <div className="mt-auto flex flex-wrap gap-2 pt-4">
          {/* Chat first: Messenger when the page address allows it, else the Facebook page itself (hostContactLink
              never turns a non-Facebook address into a button). Outline pills: Pine fills only the booking action. */}
          {chat && (
            <a href={chat.href} target="_blank" rel="noopener noreferrer" className={CONTACT_PILL}>
              <MessageCircle aria-hidden className="size-4" />
              {chat.kind === "messenger" ? t("chatOnMessenger") : t("openFacebookPage")}
            </a>
          )}
          {line && (
            <a href={line} target="_blank" rel="noopener noreferrer" className={CONTACT_PILL}>
              <MessageCircle aria-hidden className="size-4" />
              {t("chatOnLine")}
            </a>
          )}
          {hostPhone && (
            <a href={`tel:${hostPhone}`} className={CONTACT_PILL}>
              <Phone aria-hidden className="size-4" />
              {formatThaiPhone(hostPhone)}
            </a>
          )}
        </div>
      )}
    </article>
  );
}

/**
 * The location map (anchor #location), beside the house rules from lg. Only a Maps embed link can show: a share link
 * was a blank box (re-critique 2026-12-16), so anything else renders nothing.
 */
export function LocationCard({ location, mapEmbedUrl: savedMapUrl }: { location: string; mapEmbedUrl: string | null }) {
  const ta = useTranslations("about");
  const mapEmbedUrl = isMapEmbedUrl(savedMapUrl) ? savedMapUrl : null;
  if (!mapEmbedUrl) return null;
  const directions = directionsUrl(mapEmbedUrl, location);

  return (
    <section id="location" className="flex scroll-mt-20 flex-col overflow-hidden rounded-[14px] bg-white shadow-soft">
      {/* The tint holds the map's place until Google's frame paints: blank white read as broken. */}
      <iframe
        src={mapEmbedUrl}
        className="h-72 w-full bg-mist-2 md:h-80 lg:h-auto lg:min-h-[260px] lg:flex-1"
        loading="lazy"
        allowFullScreen
        referrerPolicy="no-referrer-when-downgrade"
        title={ta("mapTitle")}
      />
      <div className="flex items-start gap-3 px-5 py-4">
        <MapPin aria-hidden className="mt-0.5 size-[18px] shrink-0 text-pine" />
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-ink">{ta("location")}</h2>
          <p className="text-sm text-ink-2">{location}</p>
        </div>
        {/* Route to the map's own pin (critique 2026-12-15): the embed alone gave a phone no way to navigate. */}
        {directions && (
          <a
            href={directions}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-sm text-sm font-semibold text-pine hover:text-pine-hover outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2"
          >
            {ta("directions")}
            <ExternalLink aria-hidden className="size-4" />
          </a>
        )}
      </div>
    </section>
  );
}
