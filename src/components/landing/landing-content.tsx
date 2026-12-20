"use client";

import { useEffect, useRef, useState } from "react";
import { LandingHero } from "./hero";
import { UniqueHomestays } from "./unique-homestays";
import { Destinations } from "./destinations";
import { BookingSteps } from "./booking-steps";
import { GuestReviews, type ReviewQuote } from "./guest-reviews";
import { HostBanner } from "./host-banner";

export interface LandingHomestay {
  slug: string;
  name: string;
  location: string;
  /** Province value key read from the Thai address ("จ."/"จังหวัด"), null without one. */
  province: string | null;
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

/** The platform home after the owner's comp (2026-12-19): hero search, homestays, provinces, steps, reviews, hosts. */
export function LandingContent({
  homestays,
  reviews = [],
  initialQuery = "",
  initialGuests = 0,
}: {
  homestays: LandingHomestay[];
  reviews?: ReviewQuote[];
  /** `?q=` from the address, so a shared link or Back from a homestay page keeps the search. */
  initialQuery?: string;
  /** `?guests=` likewise. */
  initialGuests?: number;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [locationFilter, setLocationFilter] = useState(initialQuery);
  const [guests, setGuests] = useState(initialGuests);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  // The address bar follows the filters (replaceState, so no history entry).
  const syncUrl = (term: string, count: number) => {
    const url = new URL(window.location.href);
    if (term) url.searchParams.set("q", term);
    else url.searchParams.delete("q");
    if (count) url.searchParams.set("guests", String(count));
    else url.searchParams.delete("guests");
    window.history.replaceState(null, "", url);
  };
  // Every change of the place filter goes through here.
  const applyFilter = (term: string) => {
    clearTimeout(timer.current);
    setLocationFilter(term);
    syncUrl(term, guests);
  };
  // Typing filters after a pause, not per key: Thai input composes in steps. Enter or Search applies at once.
  const changeQuery = (value: string) => {
    setQuery(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => applyFilter(value.trim()), 300);
  };
  const changeGuests = (count: number) => {
    setGuests(count);
    syncUrl(locationFilter, count);
  };
  const pick = (term: string) => {
    setQuery(term);
    applyFilter(term);
  };
  const clearAll = () => {
    clearTimeout(timer.current);
    setQuery("");
    setLocationFilter("");
    setGuests(0);
    syncUrl("", 0);
  };

  return (
    <>
      <LandingHero
        query={query}
        onQueryChange={changeQuery}
        guests={guests}
        onGuestsChange={changeGuests}
        maxGuests={Math.max(0, ...homestays.map((h) => h.max_guests))}
        onSearch={applyFilter}
      />
      <UniqueHomestays
        homestays={homestays}
        locationFilter={locationFilter}
        guests={guests}
        onClearFilter={clearAll}
        onPickPlace={pick}
      />
      <Destinations homestays={homestays} onPick={pick} />
      <BookingSteps />
      <GuestReviews reviews={reviews} />
      <HostBanner />
    </>
  );
}
