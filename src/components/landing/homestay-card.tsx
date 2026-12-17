"use client";

import Link from "next/link";
import Image from "next/image";
import { useId } from "react";
import { useTranslations } from "next-intl";
import { MapPin, ShieldCheck, Star, Users } from "lucide-react";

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
  /** Houses open for booking; the guest total reads "3 หลัง · รวมสูงสุด 15 ท่าน" from two up. */
  houseCount?: number;
  tagline: string | null;
  reviewCount: number;
  averageRating: number;
  isHostVerified: boolean;
  /** Landscape photo from lg, for when two cards share the row. */
  wide?: boolean;
}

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
  tagline,
  reviewCount,
  averageRating,
  isHostVerified,
  wide = false,
}: HomestayCardProps) {
  const t = useTranslations("home.card");
  // The same line the homestay page shows under its description.
  const ta = useTranslations("about");
  // Fall back to the first gallery image when no hero image is set
  const mainImage = heroImageUrl || gallery[0] || null;
  // The link's name is what a screen reader reads for the whole card: the name and what decides the click (price or
  // closed, rating). Address, capacity, tagline and the badge are its description, not 35 words of name.
  const id = useId();
  const closed = minPrice === null;
  const labelledBy = [`${id}-name`, closed ? `${id}-closed` : `${id}-price`, reviewCount > 0 ? `${id}-rating` : ""].filter(Boolean).join(" ");
  const describedBy = [`${id}-location`, maxGuests > 0 ? `${id}-capacity` : "", tagline ? `${id}-tagline` : "", isHostVerified ? `${id}-verified` : ""]
    .filter(Boolean)
    .join(" ");

  return (
    <Link
      href={`/${slug}`}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      className="block rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-4 focus-visible:ring-offset-mist"
    >
      {/* Flat at rest (DESIGN.md); the small lift and zoom run only when the visitor allows motion. */}
      <div className="group cursor-pointer motion-safe:transition-transform motion-safe:duration-200 motion-safe:hover:-translate-y-1">
        <div className={`relative aspect-[4/3] sm:aspect-[4/5] ${wide ? "lg:aspect-[4/3]" : ""} rounded-2xl overflow-hidden mb-3`}>
          {mainImage ? (
            <Image
              src={mainImage}
              alt=""
              fill
              sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
              className="w-full h-full object-cover motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-[1.03]"
            />
          ) : (
            <div className="w-full h-full bg-mist-2 flex items-center justify-center">
              <span className="text-ink-2 text-sm">{t("noImage")}</span>
            </div>
          )}
          {/* No house open: said once, on the photo, so it scans before the name. */}
          {minPrice === null && (
            <span id={`${id}-closed`} className="absolute left-3 top-3 rounded-full bg-white px-3 py-1 text-xs font-semibold text-ink">{t("closed")}</span>
          )}
        </div>

        <div className="flex justify-between items-start gap-3">
          <div className="min-w-0">
            {/* DESIGN.md Title role: the place name in serif. */}
            <h3 id={`${id}-name`} className="font-serif text-2xl leading-[1.333] text-ink">{name}</h3>
            {/* items-start + mt-1: the icon stays on the first line when a long address wraps. */}
            <p id={`${id}-location`} className="text-sm text-ink-2 flex items-start gap-1">
              <MapPin size={12} aria-hidden="true" className="mt-1 shrink-0" /> {location}
            </p>
            {maxGuests > 0 && (
              <p id={`${id}-capacity`} className="text-sm text-ink-2 flex items-start gap-1">
                <Users size={12} aria-hidden="true" className="mt-1 shrink-0" />{" "}
                {/* A total over every house reads as one place for 15 people: say how many houses it is (critique 2026-12-17 F13). */}
                {houseCount > 1 ? t("capacityAll", { houses: houseCount, count: maxGuests }) : ta("upToGuests", { count: maxGuests })}
              </p>
            )}
            {tagline && (
              <p id={`${id}-tagline`} className="text-sm text-ink-2 mt-1 line-clamp-1">
                {tagline}
              </p>
            )}
            {isHostVerified && (
              <p id={`${id}-verified`} className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-pine">
                <ShieldCheck size={14} aria-hidden="true" />
                {t("verifiedHost")}
              </p>
            )}
            {/* Tonight's price of the cheapest open house; "from" only when the houses differ. Null means no house is open (badge on the photo). */}
            {minPrice !== null && (
              <p id={`${id}-price`} className="mt-3 text-sm text-ink-2">
                {t(priceFrom ? "from" : "price")} ฿
                {/* DESIGN.md Price role: serif, lining tabular figures (old-style ones read ฿100 as ฿1OO). */}
                <span className="font-serif text-2xl text-ink" style={{ fontFeatureSettings: '"lnum", "tnum"' }}>
                  {minPrice.toLocaleString("th-TH")}
                </span>{" "}
                {t("perNight")}
              </p>
            )}
          </div>
          {reviewCount > 0 && (
            <div className="flex shrink-0 items-center gap-1 pt-1 text-sm font-medium">
              <Star size={14} className="fill-star text-star" aria-hidden="true" />
              <span className="text-ink" aria-hidden="true">{averageRating}</span>
              <span className="text-ink-2 text-xs" aria-hidden="true">({reviewCount})</span>
              <span id={`${id}-rating`} className="sr-only">{t("ratingAria", { rating: averageRating, count: reviewCount })}</span>
            </div>
          )}
        </div>
      </div>
    </Link>
  );
}
