"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ChevronDown, SearchX, Tent } from "lucide-react";
import { getProvinceLabel } from "@/lib/provinces";
import { HomestayCard } from "./homestay-card";
import type { LandingHomestay } from "./landing-content";

const PAGE_SIZE = 50;
const MAX_PLACES = 6;


export function UniqueHomestays({
  homestays,
  locationFilter,
  guests = 0,
  onClearFilter,
  onPickPlace,
}: {
  homestays: LandingHomestay[];
  locationFilter?: string;
  /** Guests wanted, 0 for any. */
  guests?: number;
  onClearFilter?: () => void;
  onPickPlace?: (place: string) => void;
}) {
  const t = useTranslations("home.list");
  const th = useTranslations("home.hero");
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [prevFilter, setPrevFilter] = useState(`${locationFilter}|${guests}`);

  // Reset paging when the hero search changes
  const filterKey = `${locationFilter}|${guests}`;
  if (prevFilter !== filterKey) {
    setPrevFilter(filterKey);
    setVisibleCount(PAGE_SIZE);
  }

  const q = (locationFilter ?? "").trim();
  const needle = q.toLowerCase();
  // The province matches in both languages, so a destination tile (and "Chiang Mai" typed on the English page) finds it.
  const matches = (h: LandingHomestay) =>
    [h.name, h.location, h.tagline ?? "", ...(h.province ? [getProvinceLabel(h.province, "th"), getProvinceLabel(h.province, "en")] : [])]
      .some((v) => v.toLowerCase().includes(needle));
  // The guest total is every open house together: a group may book several houses.
  const filtered = homestays.filter((h) => (!q || matches(h)) && (!guests || h.max_guests >= guests));
  const filtering = q !== "" || guests > 0;
  const filterLabel = [q ? `“${q}”` : "", guests ? th("guestsCount", { count: guests }) : ""].filter(Boolean).join(" · ");

  // The clear button disappears with the search, so focus moves to the list heading.
  const clear = () => {
    onClearFilter?.();
    headingRef.current?.focus();
  };

  // Where homestays are, as the hosts wrote it: a miss shows these so the guest can tap one instead of guessing again.
  const places = [...new Map(homestays.map((h) => [h.location.trim().toLowerCase(), h.location.trim()])).values()]
    .filter(Boolean)
    .slice(0, MAX_PLACES);
  const pickPlace = (place: string) => {
    onPickPlace?.(place);
    headingRef.current?.focus();
  };

  const displayed = filtered.slice(0, visibleCount);
  const remaining = filtered.length - displayed.length;
  // With no match the empty panel below says it all; the count line stays only for screen readers.
  const noMatch = filtering && filtered.length === 0;

  // Owner's comp (2026-12-19): a short label over a sans heading, then four cards to a row from lg.
  return (
    <section id="unique-homestays" className="scroll-mt-[69px] bg-mist pt-12 pb-14 md:pt-14 md:pb-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="mb-6 md:mb-8">
          <p className="mb-2 flex items-center gap-3 text-sm font-semibold text-pine">
            <span aria-hidden="true" className="h-0.5 w-8 rounded-full bg-pine" />
            {t("eyebrow")}
          </p>
          <h2
            ref={headingRef}
            tabIndex={-1}
            className="text-2xl leading-snug font-bold text-ink outline-none md:text-3xl"
          >
            {/* Kept whole, so a phone breaks after "วิวสวย", not inside "ไม่ควร|พลาด". */}
            {t.rich("title", { nw: (chunks) => <span className="whitespace-nowrap">{chunks}</span> })}
          </h2>
          {/* Always mounted, so screen readers announce the count when a search runs. */}
          <div className={filtering && !noMatch ? "mt-3 flex flex-wrap items-center gap-x-3 gap-y-1" : "flex"}>
            <p aria-live="polite" className={noMatch ? "sr-only" : "text-sm text-ink-2"}>
              {filtering ? t("results", { count: filtered.length, filter: filterLabel }) : ""}
            </p>
            {filtering && !noMatch && (
              <button
                type="button"
                onClick={clear}
                className="rounded-sm text-sm font-semibold text-pine underline underline-offset-4 outline-none hover:text-pine-hover focus-visible:ring-2 focus-visible:ring-pine"
              >
                {t("clearSearch")}
              </button>
            )}
          </div>
        </div>

        {displayed.length > 0 ? (
          <>
            {/* One list for every width: a vertical stack on phones (owner's pick 2026-11-13, Booking.com-style), a grid from sm. */}
            <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6">
              {displayed.map((h) => (
                <li key={h.slug}>
                  <HomestayCard
                    slug={h.slug}
                    name={h.name}
                    location={h.location}
                    heroImageUrl={h.hero_image_url}
                    gallery={h.gallery}
                    minPrice={h.min_price}
                    priceFrom={h.price_from}
                    maxGuests={h.max_guests}
                    houseCount={h.house_count}
                    reviewCount={h.review_count}
                    averageRating={h.average_rating}
                    isHostVerified={h.is_host_verified}
                  />
                </li>
              ))}
            </ul>

            {remaining > 0 && (
              <div className="mt-12 flex justify-center">
                <button
                  type="button"
                  onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                  className="group inline-flex items-center gap-2 rounded-full border border-line-strong bg-transparent px-10 py-4 text-sm font-bold text-ink transition-colors hover:border-ink-2 hover:bg-mist-2 outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2"
                >
                  {t("loadMore")}
                  <span className="font-normal text-ink-2">{t("loadMoreCount", { count: remaining })}</span>
                  <ChevronDown size={16} aria-hidden="true" className="motion-safe:transition-transform motion-safe:group-hover:translate-y-0.5" />
                </button>
              </div>
            )}
          </>
        ) : (
          // DESIGN.md EmptyState pattern (icon, title, one line, one action) on a Mist 2 panel.
          <div className="flex flex-col items-center rounded-2xl bg-mist-2 px-6 py-14 text-center">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-white">
              {filtering ? <SearchX className="h-5 w-5 text-ink-2" aria-hidden="true" /> : <Tent className="h-5 w-5 text-ink-2" aria-hidden="true" />}
            </div>
            <p className="text-xl font-semibold text-ink break-words [overflow-wrap:anywhere]">
              {filtering ? t("noMatchTitle", { filter: filterLabel }) : t("emptyTitle")}
            </p>
            <p className="mt-2 max-w-sm text-sm text-ink-2">
              {q ? t("noMatchHint") : guests ? t("noMatchGuestsHint") : t("emptyHint")}
            </p>
            {q && places.length > 0 && (
              <div className="mt-5 flex max-w-md flex-wrap items-center justify-center gap-2">
                <span className="text-sm text-ink-2">{t("noMatchPlaces")}</span>
                {places.map((place) => (
                  <button
                    key={place}
                    type="button"
                    onClick={() => pickPlace(place)}
                    className="inline-flex min-h-11 items-center rounded-full border border-line-strong bg-white px-4 py-2 text-center text-sm font-semibold leading-snug text-ink outline-none transition-colors hover:border-ink-2 focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2 focus-visible:ring-offset-mist-2"
                  >
                    {place}
                  </button>
                ))}
              </div>
            )}
            {filtering && (
              <button
                type="button"
                onClick={clear}
                className="mt-6 inline-flex min-h-11 items-center rounded-full bg-pine px-6 text-sm font-semibold text-white outline-none transition-colors hover:bg-pine-hover focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2 focus-visible:ring-offset-mist-2"
              >
                {t("showAll")}
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
