"use client";

import { useEffect, useRef, useState } from "react";
import type { LandingStat } from "@/lib/landing-stats";
import { LandingHero } from "./hero";
import { LandingStats } from "./stats";
import { WhyPeaksnature } from "./why-peaksnature";
import { UniqueHomestays } from "./unique-homestays";
import { ForHosts } from "./for-hosts";

interface HomestayData {
  slug: string;
  name: string;
  location: string;
  hero_image_url: string | null;
  gallery: string[];
  min_price: number | null;
  /** min_price is the cheapest of houses that cost different amounts: say "from". */
  price_from: boolean;
  max_guests: number;
  /** Houses open for booking: the card says "3 หลัง" before the guest total. */
  house_count: number;
  tagline: string | null;
  review_count: number;
  average_rating: number;
  is_host_verified: boolean;
}

export function LandingContent({
  homestays,
  stats,
  initialQuery = "",
}: {
  homestays: HomestayData[];
  stats: LandingStat[];
  /** `?q=` from the address, so a shared link or Back from a homestay page keeps the search. */
  initialQuery?: string;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [locationFilter, setLocationFilter] = useState(initialQuery);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  // Every change of the list goes through here: the filter, then the address bar (replaceState, so no history entry).
  const applyFilter = (term: string) => {
    clearTimeout(timer.current);
    setLocationFilter(term);
    const url = new URL(window.location.href);
    if (term) url.searchParams.set("q", term);
    else url.searchParams.delete("q");
    window.history.replaceState(null, "", url);
  };
  // Typing filters after a pause, not per key: Thai input composes in steps. Enter or Search applies at once.
  const changeQuery = (value: string) => {
    setQuery(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => applyFilter(value.trim()), 300);
  };
  const pick = (term: string) => {
    setQuery(term);
    applyFilter(term);
  };

  return (
    <>
      <LandingHero query={query} onQueryChange={changeQuery} onSearch={applyFilter} />
      <UniqueHomestays
        homestays={homestays}
        locationFilter={locationFilter}
        onClearFilter={() => pick("")}
        onPickPlace={pick}
      />
      <LandingStats stats={stats} />
      <WhyPeaksnature />
      <ForHosts />
    </>
  );
}
