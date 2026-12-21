"use client";

import { Fragment } from "react";
import Image from "next/image";
import { Phone, BadgeCheck, ChevronRight, ExternalLink, Map as MapIcon, MapPin, MessageCircle, User } from "lucide-react";

import { useTranslations } from "next-intl";
import { getInitials, lineUrl } from "@/lib/utils";
import { hostContactLink } from "@/lib/quick-booking";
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
}

const DAY_MS = 24 * 60 * 60 * 1000;

// One tappable row per way to reach the host (layout A, owner 2026-12-21). The icon sits on Pine Mist: filled Pine is
// the booking action only.
const CONTACT_ROW =
  "group flex min-h-13 items-center gap-3 border-b border-line text-sm font-semibold text-ink outline-none focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-pine";
const CONTACT_ICON = "flex size-9 shrink-0 items-center justify-center rounded-full bg-pine-mist text-pine";
const CONTACT_GO = "ml-auto size-[18px] shrink-0 text-ink-3 group-hover:text-ink";

/**
 * "เจ้าของที่พัก" (redesign 2026-12-20; layout A of the four-card mock, owner 2026-12-21): the host centred, photo over
 * name, their record as two figures, and a row per way to reach them. Verification is shown when earned, never flagged
 * when missing. No "last booking" line: the comp has none (owner, 2026-12-21).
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
}: HostCardProps) {
  const t = useTranslations("hostCard");

  const chat = hostContactLink(facebookUrl);
  // LINE stands in only without a usable Facebook page (owner, critique 2026-12-15), and only to a LINE address.
  const lineHref = !chat && lineId?.trim() ? lineUrl(lineId) : null;
  const line = lineHref && /^https?:\/\/(line\.me|lin\.ee)\//i.test(lineHref) ? lineHref : null;
  const now = Date.now();
  const totalMonths = Math.max(0, Math.floor((now - new Date(hostCreatedAt).getTime()) / (30.44 * DAY_MS)));
  const years = Math.floor(totalMonths / 12);
  // Each stat is a number over its label; a host new this month has words only ("เพิ่งเปิดรับจอง").
  const stats: { value: string; label?: string }[] = [
    totalMonths === 0
      ? { value: t("monthsHosting", { count: 0 }) }
      : years < 1
        ? { value: String(totalMonths), label: t("monthsHosting", { count: totalMonths }) }
        : { value: String(years), label: t("yearsHosting", { count: years }) },
  ];
  // Zero bookings are left out rather than shown as a gap.
  if (totalBookings > 0) stats.push({ value: totalBookings.toLocaleString(), label: t("totalBookings", { count: totalBookings }) });

  return (
    <article id="host" className="flex scroll-mt-20 flex-col rounded-[14px] bg-white p-5 shadow-soft">
      <h2 className="mb-4 flex items-center gap-2.5 text-base font-bold text-ink">
        <User aria-hidden className="size-[18px] text-pine" />
        {t("title")}
      </h2>
      <div className="flex flex-col items-center gap-2.5 text-center">
        {/* Initials on Mist 2 like the review cards: filled Pine is the booking action only (re-critique 2026-12-16). */}
        <div className="size-22 shrink-0 overflow-hidden rounded-full bg-mist-2">
          {hostAvatarUrl ? (
            <Image src={hostAvatarUrl} alt={hostName} width={88} height={88} className="size-full object-cover" />
          ) : (
            <div className="flex size-full items-center justify-center text-2xl font-semibold text-ink">{getInitials(hostName)}</div>
          )}
        </div>
        <div className="min-w-0">
          {/* Words stay whole, so a Thai name wraps between first and last name, not mid-word. */}
          <p className="text-[17px] font-bold text-ink">
            {hostName.split(" ").map((word, i) => (
              <Fragment key={i}>
                {i > 0 && " "}
                <span className="whitespace-nowrap">{word}</span>
              </Fragment>
            ))}
          </p>
          {isVerified && (
            <span className="mt-0.5 inline-flex items-center gap-1 text-[13px] font-semibold text-pine">
              <BadgeCheck aria-hidden className="size-4" />
              {t("verifiedHost")}
            </span>
          )}
        </div>
      </div>
      {/* The record as two figures, not a line that wrapped mid-way (owner, 2026-12-21: the card sat half empty). */}
      <div className="mt-4 grid auto-cols-fr grid-flow-col divide-x divide-line rounded-[10px] bg-mist py-3 text-center">
        {stats.map((stat) => (
          <p key={stat.label ?? stat.value} className="flex flex-col px-2">
            <span className="text-xl leading-tight font-bold text-ink lining-nums">{stat.value}</span>
            {stat.label && <span className="mt-0.5 text-xs text-ink-2">{stat.label}</span>}
          </p>
        ))}
      </div>

      {(hostPhone || chat || line) && (
        // At the card's foot, so the rows line up across the row of four whatever the host's record says.
        <div className="mt-auto pt-4">
          <div className="border-t border-line">
            {/* Chat first: Messenger when the page address allows it, else the Facebook page itself (hostContactLink
                never turns a non-Facebook address into a button). */}
            {chat && (
              <a href={chat.href} target="_blank" rel="noopener noreferrer" className={CONTACT_ROW}>
                <span className={CONTACT_ICON}><MessageCircle aria-hidden className="size-[18px]" /></span>
                {chat.kind === "messenger" ? t("chatOnMessenger") : t("openFacebookPage")}
                <ChevronRight aria-hidden className={CONTACT_GO} />
              </a>
            )}
            {line && (
              <a href={line} target="_blank" rel="noopener noreferrer" className={CONTACT_ROW}>
                <span className={CONTACT_ICON}><MessageCircle aria-hidden className="size-[18px]" /></span>
                {t("chatOnLine")}
                <ChevronRight aria-hidden className={CONTACT_GO} />
              </a>
            )}
            {hostPhone && (
              <a href={`tel:${hostPhone}`} className={CONTACT_ROW}>
                <span className={CONTACT_ICON}><Phone aria-hidden className="size-[18px]" /></span>
                {formatThaiPhone(hostPhone)}
                <ChevronRight aria-hidden className={CONTACT_GO} />
              </a>
            )}
          </div>
        </div>
      )}
    </article>
  );
}

/**
 * The location map (anchor #location), full width under the cards since the rules moved up (owner, 2026-12-21). Only a
 * Maps embed link can show: a share link was a blank box (re-critique 2026-12-16), so anything else renders nothing.
 */
export function LocationCard({ homestayName, location, mapEmbedUrl: savedMapUrl }: { homestayName: string; location: string; mapEmbedUrl: string | null }) {
  const ta = useTranslations("about");
  const mapEmbedUrl = isMapEmbedUrl(savedMapUrl) ? savedMapUrl : null;
  if (!mapEmbedUrl) return null;
  const directions = directionsUrl(mapEmbedUrl, location);

  return (
    <section id="location" className="flex scroll-mt-20 flex-col overflow-hidden rounded-[14px] bg-white shadow-soft">
      <div className="px-5 pt-5 pb-4">
        <h2 className="flex items-center gap-2.5 text-base font-bold text-ink">
          <MapIcon aria-hidden className="size-[18px] text-pine" />
          {ta("whereYoullBe")}
        </h2>
        <p className="mt-1 text-sm text-ink-2">{homestayName}</p>
      </div>
      {/* The tint holds the map's place until Google's frame paints: blank white read as broken. */}
      <iframe
        src={mapEmbedUrl}
        className="h-72 w-full bg-mist-2 md:h-80 lg:h-96"
        loading="lazy"
        allowFullScreen
        referrerPolicy="no-referrer-when-downgrade"
        title={ta("mapTitle")}
      />
      <div className="flex items-start gap-3 px-5 py-4">
        <MapPin aria-hidden className="mt-0.5 size-[18px] shrink-0 text-pine" />
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-ink">{ta("location")}</h3>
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
