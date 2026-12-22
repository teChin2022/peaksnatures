import type { ReactNode } from "react";
import Image from "next/image";
import { BadgeCheck, MapPin, Star, Users } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { Breadcrumbs } from "@/components/seo/breadcrumbs";
import { LandingGallery } from "@/components/booking/gallery-section";
import { ExpandableText } from "@/components/booking/expandable-text";
import { ListIcon } from "@/components/booking/list-icon";
import { autoIconKey, withoutLatinGloss } from "@/lib/list-icons";

interface LandingIntroProps {
  name: string;
  tagline: string | null;
  /** Sanitized rich text (getHomestayData); empty when it has no text. */
  description: string;
  /** homestays.location, the address as the host wrote it. */
  location: string;
  /** The host's main photo first, then the gallery (page.tsx). */
  photos: string[];
  /** The main photo, faint behind the top of the page from lg. */
  heroImageUrl: string | null;
  verified: boolean;
  averageRating: number;
  reviewCount: number;
  /** The open houses' total guests; 0 leaves the fact out. */
  maxGuests: number;
  amenities: string[];
  /** Icon keys resolved from the Thai labels (data.ts); re-picked from the words when a translation changed the count. */
  amenityIcons?: string[];
  /** The desktop booking card (LandingBookCard), beside the photos from lg. */
  bookCard: ReactNode;
}

/** Facts in the row under the photos: the capacity, then the first amenities. The amenities strip starts after them. */
export const FACT_AMENITIES = 3;

const mist = (percent: number) => `color-mix(in srgb, var(--color-mist) ${percent}%, transparent)`;
/**
 * Mist over the photo behind the top (mock slug-real.html, owner 2026-12-22): it stays clear beside the photos and to the
 * right, and is veiled where text sits. Sized for a black photo: Ink keeps 4.5:1 from 55% mist (the name 3:1 from 43%),
 * Ink 2 (header links, description) from 83%. Check with a black photo before thinning it.
 */
const BACKDROP_VEIL = [
  `linear-gradient(to bottom, ${mist(88)} 0, ${mist(88)} 64px, ${mist(50)} 110px, ${mist(38)} 200px, ${mist(0)} 330px, ${mist(10)} 420px, ${mist(86)} 530px, var(--color-mist) 640px)`,
  `linear-gradient(to right, ${mist(60)} 0, ${mist(42)} 45%, ${mist(42)} 70%, ${mist(0)} 90%)`,
].join(", ");

/**
 * The top of the homestay landing (redesign 2026-12-20, from the owner's comp): name, verified badge, where it is and
 * its rating, the photos, the tagline and description, and four quick facts. Phones open on a photo carousel under the
 * header; from lg the photos are a grid under the title, with the booking card beside them.
 */
export async function LandingIntro({
  name,
  tagline,
  description,
  location,
  photos,
  heroImageUrl,
  verified,
  averageRating,
  reviewCount,
  maxGuests,
  amenities,
  amenityIcons,
  bookCard,
}: LandingIntroProps) {
  const t = await getTranslations("landing");
  const ta = await getTranslations("about");
  const tr = await getTranslations("reviews");
  const th = await getTranslations("hostCard");
  const thai = (await getLocale()) === "th";

  const aligned = amenityIcons?.length === amenities.length;
  const facts = [
    ...(maxGuests > 0 ? [{ key: "guests", icon: <Users aria-hidden className="size-6 text-pine" />, label: ta("upToGuests", { count: maxGuests }) }] : []),
    ...amenities.slice(0, FACT_AMENITIES).map((label, i) => ({
      key: label,
      icon: <ListIcon name={(aligned && amenityIcons[i]) || autoIconKey(label, "amenity")} kind="amenity" className="size-6 text-pine" />,
      // The Thai page drops a preset's English gloss ("ไวไฟ (WiFi)"), as the amenities list does.
      label: thai ? withoutLatinGloss(label) : label,
    })),
  ];
  const score = averageRating.toFixed(1);
  const rating = reviewCount > 0 && (
    <a href="#reviews" className="inline-flex items-center gap-1 rounded-sm font-semibold text-ink outline-none hover:underline focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2">
      <Star aria-hidden className="size-4 fill-star text-star" />
      <span aria-hidden>{score}</span>
      <span aria-hidden className="font-normal text-ink-2 lg:text-ink">({reviewCount} {tr("review")})</span>
      <span className="sr-only">{tr("averageOutOf5", { score })}, {reviewCount} {tr("review")}</span>
    </a>
  );

  return (
    <section id="about" className="relative scroll-mt-20">
      {heroImageUrl && (
        // The comp's landscape behind the header and title.
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 hidden h-[640px] overflow-hidden lg:block">
          <Image src={heroImageUrl} alt="" fill sizes="100vw" className="object-cover object-[center_30%]" />
          <div className="absolute inset-0" style={{ background: BACKDROP_VEIL }} />
        </div>
      )}

      <LandingGallery part="carousel" images={photos} name={name} verified={verified} className="lg:hidden" />

      <div className="relative mx-auto max-w-7xl px-4 pt-5 sm:px-6 lg:px-8 lg:pt-[82px]">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-7">
          <div className="flex min-w-0 flex-col gap-4 lg:gap-3.5">
            {/* Read by screen readers on every width, shown from lg (the comp). */}
            <Breadcrumbs
              items={[{ label: t("home"), href: "/" }, { label: name }]}
              className="sr-only order-0 text-sm text-ink lg:not-sr-only"
            />

            <div className="order-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 lg:justify-start">
              <h1 className="text-[28px] leading-[1.3] font-bold text-ink lg:text-[40px] lg:leading-[1.25]">{name}</h1>
              {verified && (
                <span className="hidden items-center gap-1.5 rounded-full bg-white py-1.5 pr-3 pl-2 text-[13px] font-semibold text-pine lg:inline-flex">
                  <BadgeCheck aria-hidden className="size-[18px]" />
                  {th("verifiedHost")}
                </span>
              )}
              {rating && <span className="inline-flex h-9 items-center rounded-full bg-[#F6EEDF] px-3 text-[15px] lg:hidden">{rating}</span>}
            </div>

            {(location.trim() || rating) && (
              <p className="order-2 -mt-2 flex flex-wrap items-start gap-x-2 gap-y-1 text-[15px] text-ink-2 lg:-mt-2.5 lg:text-ink">
                {location.trim() && (
                  <span className="inline-flex items-start gap-2">
                    <MapPin aria-hidden className="mt-0.5 size-[18px] shrink-0 text-ink" />
                    {location}
                  </span>
                )}
                {rating && location.trim() && <span aria-hidden className="hidden opacity-50 lg:inline">•</span>}
                {rating && <span className="hidden lg:inline-flex">{rating}</span>}
              </p>
            )}

            <LandingGallery part="mosaic" images={photos} name={name} className="order-3 hidden lg:grid" />

            {facts.length > 0 && (
              <ul className="order-3 grid rounded-[14px] bg-pine-mist px-1 py-3.5 lg:order-6 lg:bg-white lg:px-2 lg:py-4 lg:shadow-soft" style={{ gridTemplateColumns: `repeat(${facts.length}, minmax(0, 1fr))` }}>
                {facts.map((fact) => (
                  <li
                    key={fact.key}
                    className="flex flex-col items-center gap-1.5 border-l border-pine/10 px-1.5 text-center text-[13px] leading-snug text-ink first:border-l-0 lg:flex-row lg:justify-center lg:gap-3 lg:border-line lg:text-left lg:text-sm"
                  >
                    {fact.icon}
                    <span className="min-w-0 text-balance">{fact.label}</span>
                  </li>
                ))}
              </ul>
            )}

            <LandingGallery part="thumbs" images={photos} name={name} className="order-4 lg:hidden" />

            {tagline && <p className="order-5 text-xl leading-snug font-bold text-pretty text-ink lg:order-4 lg:mt-1.5">{tagline}</p>}

            {description && (
            <div className="order-6 -mt-2 lg:order-5">
              <ExpandableText
                html={description}
                title={ta("title")}
                // Three lines at every width: at two, the read-more fade covered nearly all of the second.
                clampClassName="line-clamp-3"
                textClassName="text-[15px] leading-relaxed text-ink-2"
                fadeClassName="from-mist via-mist/80"
              />
            </div>
            )}
          </div>

          {bookCard}
        </div>
      </div>
    </section>
  );
}
