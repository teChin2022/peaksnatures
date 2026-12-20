"use client";

import Link from "next/link";
import Image from "next/image";
import { useId } from "react";
import { useTranslations } from "next-intl";
import { BadgeCheck, House, MapPin, Star } from "lucide-react";

interface HomestayCardProps {
  slug: string;
  name: string;
  location: string;
  heroImageUrl: string | null;
  gallery: string[];
  minPrice: number | null;
  /** The houses cost different amounts, so minPrice is the cheapest: say "from". */
  priceFrom?: boolean;
  maxGuests: number;
  /** Houses open for booking; the line reads "บ้านพัก 3 หลัง | รวมสูงสุด 15 ท่าน" from two up. */
  houseCount?: number;
  reviewCount: number;
  averageRating: number;
  isHostVerified: boolean;
}

/** The owner's comp (2026-12-19): a white card, the photo carrying the badges and the score, the facts below. */
export function HomestayCard({
  slug,
  name,
  location,
  heroImageUrl,
  gallery,
  minPrice,
  priceFrom = false,
  maxGuests,
  houseCount = 1,
  reviewCount,
  averageRating,
  isHostVerified,
}: HomestayCardProps) {
  const t = useTranslations("home.card");
  // Fall back to the first gallery image when no hero image is set
  const mainImage = heroImageUrl || gallery[0] || null;
  // The link's name is what a screen reader reads for the whole card: the name and what decides the click (price or
  // closed, rating). Address, capacity and the badge are its description, not 35 words of name.
  const id = useId();
  const closed = minPrice === null;
  const labelledBy = [`${id}-name`, closed ? `${id}-closed` : `${id}-price`, reviewCount > 0 ? `${id}-rating` : ""].filter(Boolean).join(" ");
  const describedBy = [`${id}-location`, maxGuests > 0 ? `${id}-capacity` : "", isHostVerified ? `${id}-verified` : ""]
    .filter(Boolean)
    .join(" ");

  return (
    <Link
      href={`/${slug}`}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      // A link card may lift on hover (DESIGN.md), only when the visitor allows motion.
      className="group flex h-full flex-col overflow-hidden rounded-xl bg-white shadow-soft outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-4 focus-visible:ring-offset-mist motion-safe:transition-transform motion-safe:duration-200 motion-safe:hover:-translate-y-1"
    >
      <div className="relative aspect-[3/2] overflow-hidden bg-mist-2">
        {mainImage ? (
          <Image
            src={mainImage}
            alt=""
            fill
            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
            className="object-cover motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <span className="text-sm text-ink-2">{t("noImage")}</span>
          </div>
        )}
        <div className="absolute top-3 left-3 flex flex-col items-start gap-1.5">
          {isHostVerified && (
            <span id={`${id}-verified`} className="inline-flex items-center gap-1 rounded-full bg-pine px-2.5 py-1 text-xs font-semibold text-white">
              <BadgeCheck size={14} aria-hidden="true" />
              {t("verifiedHost")}
            </span>
          )}
          {/* No house open: said once, on the photo, so it scans before the name. */}
          {closed && (
            <span id={`${id}-closed`} className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-ink">
              {t("closed")}
            </span>
          )}
        </div>
        {reviewCount > 0 && (
          // The score sits on a bottom scrim: black/60 behind white text holds 4.5:1 over a white patch of photo.
          <div className="absolute inset-x-0 bottom-0 flex items-center gap-1.5 bg-linear-to-t from-black/60 from-40% to-transparent px-3 pt-8 pb-2.5 text-white">
            <Star size={16} className="fill-dawn text-dawn" aria-hidden="true" />
            <span className="text-sm font-bold" aria-hidden="true">{averageRating}</span>
            <span className="text-[13px]" aria-hidden="true">{t("reviewCount", { count: reviewCount })}</span>
            <span id={`${id}-rating`} className="sr-only">{t("ratingAria", { rating: averageRating, count: reviewCount })}</span>
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col p-4">
        <h3 id={`${id}-name`} className="line-clamp-2 text-base leading-snug font-semibold text-ink">{name}</h3>
        {/* Hosts type the full address: one line here, the whole of it on the homestay page. */}
        <p id={`${id}-location`} className="mt-1 flex items-start gap-1 text-[13px] text-ink-2">
          <MapPin size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
          <span className="line-clamp-1">{location}</span>
        </p>
        {maxGuests > 0 && (
          <p id={`${id}-capacity`} className="mt-1 flex items-start gap-1 text-[13px] text-ink-2">
            <House size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
            {/* A total over several houses reads as one place for 15 people: "รวม" says it is all of them (critique 2026-12-17 F13). */}
            {t(houseCount > 1 ? "capacityAll" : "capacity", { houses: houseCount, count: maxGuests })}
          </p>
        )}
        {/* Tonight's price of the cheapest open house; "from" only when the houses differ. */}
        {!closed && (
          <p id={`${id}-price`} className="mt-auto pt-3 text-[13px] text-ink-2">
            {t(priceFrom ? "from" : "price")}{" "}
            <span className="text-xl font-bold text-ink tabular-nums">฿{minPrice.toLocaleString("th-TH")}</span> {t("perNight")}
          </p>
        )}
      </div>
    </Link>
  );
}
