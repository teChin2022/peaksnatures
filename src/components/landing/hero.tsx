"use client";

import Image from "next/image";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { ChevronDown, MapPin, Search, ShieldCheck, Star, Users, Wallet, Zap } from "lucide-react";

interface LandingHeroProps {
  /** The search box text; LandingContent owns it so the results' "clear" can empty it. */
  query: string;
  onQueryChange: (query: string) => void;
  /** Guests wanted, 0 for any; the list keeps homestays that take that many in all. */
  guests: number;
  onGuestsChange: (guests: number) => void;
  /** The most guests any listed homestay takes: the guest menu stops there. */
  maxGuests: number;
  onSearch?: (location: string) => void;
}

// Same entrance as the /[slug] hero: CSS, so it runs without JavaScript, and
// motion-safe: so "Reduce motion" shows the lines at once.
const RISE =
  "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4 motion-safe:duration-700 motion-safe:fill-mode-both";

/** `<nw>` keeps a Thai compound whole where Chrome's dictionary would split it (โฮม|สเตย์ at 375px). */
const nw = (chunks: ReactNode) => <span className="whitespace-nowrap">{chunks}</span>;

/** Owner's comp (2026-12-19): the promise on the left, the search panel under it, then what every booking here shares. */
export function LandingHero({ query, onQueryChange, guests, onGuestsChange, maxGuests, onSearch }: LandingHeroProps) {
  const t = useTranslations("home.hero");
  const handleSearch = () => {
    onSearch?.(query.trim());
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById("unique-homestays")?.scrollIntoView({ behavior: reduce ? "auto" : "smooth" });
    // Focus leaves the box so a phone's keyboard closes instead of covering the results; the list heading takes it (as on "clear").
    document.querySelector<HTMLElement>("#unique-homestays h2")?.focus({ preventScroll: true });
  };

  // Each line is true for every listed host: an admin approves a host before the listing shows, guests pay the host's
  // own PromptPay or bank, only a stayed booking can leave a review, and booking needs no account.
  const trust = [
    { icon: ShieldCheck, text: t("trustReviewed") },
    { icon: Wallet, text: t("trustPayDirect") },
    { icon: Star, text: t("trustRealReviews"), fill: true },
    { icon: Zap, text: t("trustNoAccount"), fill: true },
  ];
  // Each field is a rounded tile inside the white panel; the ring shows on the tile whose control has keyboard focus.
  const field = "relative flex h-14 items-center rounded-xl transition-colors hover:bg-mist has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-pine";

  return (
    <section className="relative overflow-hidden bg-pine-deep">
      <div className="absolute inset-0">
        {/* images.unoptimized (settled) means no generated srcSet, so phones get their own file: the
            portrait crop object-cover shows there, 800×1200 and 179 KB instead of 1920px and 527 KB.
            Eager + high priority instead of `priority`, whose preload would fetch the big file on phones too.
            Sea of fog at sunrise, the owner's pick from the comp's mock (2026-12-19); the portrait is cut at the
            same 60% framing. shortcut: both files are cut from this one photo; re-cut the portrait if it changes. */}
        {/* Positioned, so the fill image's parent check passes (Next warns on a static parent). */}
        <picture className="absolute inset-0">
          <source media="(max-width: 767px)" srcSet="/hero-mountain-portrait.jpg" />
          <Image
            src="/hero-mountain.jpg"
            alt={t("imageAlt")}
            fill
            loading="eager"
            fetchPriority="high"
            className="object-cover object-[60%_40%]"
          />
        </picture>
      </div>
      {/* Photo Scrim Rule, where the words are: phones flat black/55 (4.75:1 for white over a white patch); from md the
          copy sits in the left 65%, which keeps black/55 or more, and the photo clears to the right as in the owner's
          comp. A top band keeps the transparent header's white links readable over a bright sky. */}
      <div className="absolute inset-0 bg-black/55 md:bg-transparent md:bg-linear-to-r md:from-black/60 md:via-black/55 md:via-65% md:to-black/15" />
      <div className="absolute inset-x-0 top-0 hidden h-32 bg-linear-to-b from-black/45 to-transparent md:block" />

      <div className="relative mx-auto max-w-7xl px-4 pt-28 pb-8 sm:px-6 md:pt-32 md:pb-10 lg:px-8">
        <h1 className={`${RISE} max-w-3xl text-[1.75rem] leading-[1.25] font-bold text-white text-shadow-lg text-shadow-black/30 sm:text-[2.5rem] lg:text-[2.75rem] lg:leading-[1.2]`}>
          {t("title1")}
          <br />
          {t("title2")}
        </h1>

        <p className={`${RISE} motion-safe:delay-150 mt-4 max-w-[34rem] text-base leading-relaxed font-medium text-white text-shadow-lg text-shadow-black/30 text-pretty md:text-lg lg:text-xl lg:leading-relaxed`}>
          {t.rich("subtitle", { nw })}
        </p>

        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            handleSearch();
          }}
          className={`${RISE} motion-safe:delay-300 mt-8 flex max-w-3xl flex-col gap-1 rounded-2xl bg-white p-1.5 shadow-md md:mt-10 md:flex-row md:items-center md:gap-0`}
        >
          <div className={`${field} md:flex-1`}>
            <MapPin size={20} aria-hidden="true" className="pointer-events-none absolute left-4 text-ink-2" />
            <label htmlFor="landing-search" className="sr-only">
              {t("searchLabel")}
            </label>
            <input
              id="landing-search"
              type="text"
              enterKeyHint="search"
              autoComplete="off"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder={t("searchPlaceholder")}
              className="h-full w-full bg-transparent pr-4 pl-12 text-base text-ink outline-none placeholder:text-ink-3"
            />
          </div>

          <span aria-hidden="true" className="mx-3 h-px bg-line md:mx-1 md:h-8 md:w-px" />

          <div className={`${field} md:w-60`}>
            <Users size={20} aria-hidden="true" className="pointer-events-none absolute left-4 text-ink-2" />
            <label htmlFor="landing-guests" className="sr-only">
              {t("guestsLabel")}
            </label>
            <select
              id="landing-guests"
              value={guests}
              onChange={(e) => onGuestsChange(Number(e.target.value))}
              className={`h-full w-full cursor-pointer appearance-none bg-transparent pr-10 pl-12 text-base outline-none ${guests ? "text-ink" : "text-ink-3"}`}
            >
              <option value={0}>{t("guestsAny")}</option>
              {Array.from({ length: Math.max(maxGuests, guests) }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {t("guestsCount", { count: n })}
                </option>
              ))}
            </select>
            <ChevronDown size={18} aria-hidden="true" className="pointer-events-none absolute right-4 text-ink-2" />
          </div>

          <button
            type="submit"
            className="mt-1 inline-flex h-13 items-center justify-center gap-2.5 rounded-xl bg-pine px-7 text-base font-semibold text-white transition-colors outline-none hover:bg-pine-hover focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2 md:mt-0 md:ml-1.5"
          >
            <Search size={20} aria-hidden="true" />
            {t("search")}
          </button>
        </form>

        <ul
          aria-label={t("trustLabel")}
          className={`${RISE} motion-safe:delay-500 mt-8 grid max-w-3xl grid-cols-2 gap-x-4 gap-y-5 text-white md:mt-10 md:flex md:gap-0 md:divide-x md:divide-white/30`}
        >
          {trust.map(({ icon: Icon, text, fill }) => (
            <li key={text} className="flex items-center gap-3 md:flex-1 md:px-5 md:first:pl-0 md:last:pr-0">
              <Icon size={28} strokeWidth={1.75} aria-hidden="true" className={`shrink-0 ${fill ? "fill-white" : ""}`} />
              <span className="text-sm leading-snug font-medium whitespace-pre-line text-shadow-md text-shadow-black/30">{text}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
