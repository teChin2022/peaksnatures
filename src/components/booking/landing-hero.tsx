import { Fragment } from "react";
import Image from "next/image";
import { Clock, MapPin } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { hasThai } from "@/lib/utils";
import { getProvinceLabel } from "@/lib/provinces";

interface LandingHeroProps {
  name: string;
  tagline: string | null;
  heroImageUrl: string | null;
  /** Where "Discover" scrolls to: the first section after the hero. */
  discoverHref: string;
  /** The host can't take bookings: says so up front. */
  bookingDisabled?: boolean;
  /** The province's value key, read from the host's Thai address (provinceFromAddress); null when it names none. */
  province?: string | null;
}

// The hero's lines rise in one after another; motion-safe: so "Reduce motion" shows them at once.
const RISE =
  "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4 motion-safe:duration-700 motion-safe:fill-mode-both";

/** Full-screen opening of the homestay landing (/[slug]): photo, name, tagline, a cue to scroll. */
export async function LandingHero({
  name,
  tagline,
  heroImageUrl,
  discoverHref,
  bookingDisabled = false,
  province = null,
}: LandingHeroProps) {
  const t = await getTranslations("landing");
  const tb = await getTranslations("booking");
  // Italic for Latin only: Thai has no italic face, so the browser would slant it artificially. The cue is the page's
  // own copy, so the page's language decides; the tagline is the host's, Thai even on the English page untranslated.
  const locale = await getLocale();
  const italic = locale === "en" ? "italic" : "";
  const taglineItalic = tagline && !hasThai(tagline) ? "italic" : "";

  return (
    // The name and tagline sit in the middle of the photo (owner, 2026-11-14).
    <section className="relative flex h-[100svh] min-h-[560px] w-full items-center justify-center overflow-hidden bg-pine-deep">
      {heroImageUrl && (
        // Slow zoom only: the photo is the page's largest paint, so it never fades in.
        <Image
          src={heroImageUrl}
          // A backdrop: the name is the h1 on top of it, so alt={name} read it twice (critique 2026-12-15).
          alt=""
          fill
          sizes="100vw"
          priority
          className="object-cover motion-safe:animate-in motion-safe:zoom-in-110 motion-safe:duration-[6000ms] motion-safe:ease-[cubic-bezier(0.16,1,0.3,1)]"
        />
      )}
      {/* Flat, so the text rows get the same shade wherever they sit: solid white over the brightest photo stays at 4.76:1. */}
      <div className="absolute inset-0 bg-black/55" />

      {/* Top padding clears the header; the bottom keeps the text above the scroll cue on short phone screens. */}
      <div className="relative z-10 mx-auto w-full max-w-4xl px-6 pt-16 pb-24 text-center text-white text-shadow-lg text-shadow-black/40 md:pb-0">
        <h1 className="font-serif text-5xl leading-[1.15] text-balance sm:text-6xl md:text-7xl lg:text-8xl">
          {/* The name rises from behind a mask (globals.css .hero-rise); the padding keeps Thai marks above and below the line inside it. */}
          <span className="-my-[0.12em] block overflow-hidden py-[0.12em]">
            <span className="hero-rise block">
              {/* Lines break at the name's spaces, not between Thai syllables ("แคมป์ | ปิ้ง"); a word too long for the line still wraps inside its box. */}
              {name.trim().split(/\s+/).map((word, i) => (
                <Fragment key={i}>
                  {i > 0 && " "}
                  <span className="inline-block max-w-full">{word}</span>
                </Fragment>
              ))}
            </span>
          </span>
        </h1>
        {tagline && (
          <p className={`mx-auto mt-4 max-w-[32ch] text-lg text-balance text-white/95 sm:text-xl md:text-2xl ${taglineItalic} ${RISE} motion-safe:delay-700`}>{tagline}</p>
        )}

        {/* Where it is, on the first screen (owner, re-critique 2026-12-16: it first appeared ~1,850px down). Solid
            white: at 15-16px, white/90 fell under 4.5:1 over the brightest photo. */}
        {province && (
          // A centred block of its own: inline, it shared a line with the unavailable notice below.
          <p className={`mx-auto mt-4 flex w-fit items-center gap-1.5 text-[15px] text-white md:text-base ${RISE} motion-safe:delay-800`}>
            <MapPin aria-hidden className="h-4 w-4 shrink-0" />
            {t("heroProvince", { province: getProvinceLabel(province, locale) })}
          </p>
        )}

        {/* The only other thing the hero says, and only when it is true (settled: blocked hosts show the notice). */}
        {bookingDisabled && (
          <p
            className={`mt-5 inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-sm font-medium text-amber-800 text-shadow-none ${RISE} motion-safe:delay-900`}
          >
            <Clock className="h-4 w-4" />
            {tb("unavailableTitle")}
          </p>
        )}
      </div>

      <a
        href={discoverHref}
        // Clears the sticky Book bar on mobile (LandingBookBar).
        className="group absolute bottom-[calc(6.5rem+env(safe-area-inset-bottom))] left-1/2 z-10 flex -translate-x-1/2 flex-col items-center gap-3 rounded-sm text-white outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:transition-none md:bottom-8 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-700 motion-safe:fill-mode-both motion-safe:delay-[1400ms]"
      >
        <span className={`font-serif text-sm underline-offset-4 group-hover:underline ${italic}`}>{t("discover")}</span>
        <span aria-hidden className="scroll-cue-line h-10 w-px bg-white/60" />
      </a>
    </section>
  );
}
