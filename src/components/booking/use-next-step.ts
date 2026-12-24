"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useBookingCartOptional } from "@/components/booking/booking-cart-context";
import { openDates, scrollToHouses } from "@/components/booking/date-card";
import { fmtStay } from "@/components/booking/stay-text";
import { billingTodayStr } from "@/lib/billing-dates";
import { homestayPrice } from "@/lib/room-rates";

export type NextStep = "dates" | "other-dates" | "house" | "book";

/** What the guest does next on /book. Chosen houses count only with a full stay: a half-picked one prices nothing. */
export function nextStep({ nights, chosen, freeHouses }: { nights: number; chosen: number; freeHouses: number }): NextStep {
  if (nights < 1) return "dates";
  if (chosen > 0) return "book";
  return freeHouses > 0 ? "house" : "other-dates";
}

/** The summary strip and the phone bar say the same thing; this is where it is worked out. */
export function useNextStep() {
  const t = useTranslations("bookPage");
  const tc = useTranslations("common");
  const tb = useTranslations("booking");
  const locale = useLocale();
  const cart = useBookingCartOptional();
  // Both leave the screen while the checkout is open over the page (booking-section sends its step).
  const [browsing, setBrowsing] = useState(true);
  useEffect(() => {
    const onStep = (e: Event) => setBrowsing((e as CustomEvent<{ step: string }>).detail.step === "dates");
    document.addEventListener("booking-step", onStep);
    return () => document.removeEventListener("booking-step", onStep);
  }, []);

  if (!cart || cart.catalog.rooms.length === 0) return null;
  const { nights, lines, catalog, dateRange, subtotal, isRoomAvailableForRange } = cart;
  const step = nextStep({ nights, chosen: lines.length, freeHouses: catalog.rooms.filter(isRoomAvailableForRange).length });
  // Half picked, only the check-out is missing; on phones the calendar's own line may have scrolled away.
  const label = { dates: t(dateRange?.from ? "pickCheckOut" : "datesTitle"), "other-dates": t("otherDates"), house: t("housesTitle"), book: tc("bookNow") }[step];
  const run = step === "book" ? () => document.dispatchEvent(new Event("proceed-booking")) : step === "house" ? scrollToHouses : openDates;

  return {
    step,
    label,
    run,
    browsing,
    stay: fmtStay(dateRange, nights, locale),
    nightsText: `${nights} ${nights > 1 ? tc("nights") : tc("night")}`,
    houses: lines.length === 1 ? (catalog.rooms.find((r) => r.id === lines[0].roomId)?.name ?? "") : tb("roomsCount", { count: lines.length }),
    subtotal,
    /** The page's usual price, shown until a house is chosen. */
    from: homestayPrice(catalog.rooms, catalog.seasonalPrices, billingTodayStr()),
  };
}
