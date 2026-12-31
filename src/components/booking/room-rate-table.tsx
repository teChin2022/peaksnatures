"use client";

import { useTranslations, useLocale } from "next-intl";
import { formatSpecialPriceRule } from "@/lib/special-price-label";
import { fmtDateStr } from "@/lib/format-date";
import { billingTodayStr } from "@/lib/billing-dates";
import { upcomingSeasons } from "@/lib/room-rates";
import { cn } from "@/lib/utils";
import type { Room, RoomSeasonalPrice, RoomSpecialPrice } from "@/types/database";

/**
 * A house's base, special and seasonal rates: what it costs across the year.
 * Shown in the house's details dialog on /book.
 */
export function RoomRateTable({
  room,
  seasonalPrices,
  specialPrices,
  className,
}: {
  room: Room;
  seasonalPrices: RoomSeasonalPrice[];
  specialPrices: RoomSpecialPrice[];
  className?: string;
}) {
  const t = useTranslations("rooms");
  const tc = useTranslations("common");
  const locale = useLocale();
  const today = billingTodayStr();
  // A season that has ended is not a price the guest can get.
  const seasons = upcomingSeasons(seasonalPrices, today).sort((a, b) => a.start_date.localeCompare(b.start_date));
  // The season the house card prices tonight by (cardPrice's rule), so the card's price is findable here.
  const nowId = seasons.find((s) => s.start_date <= today && today <= s.end_date)?.id;

  // The host's order, for reading only: calculateTotalPrice ranks overlapping rules itself.
  const specials = [...specialPrices].sort((a, b) => a.sort_order - b.sort_order);

  /** One rate: its name with what it applies to, and the price a night. */
  const row = (key: string, name: string, note: string | null, price: string, now = false) => (
    <li key={key} className="flex items-baseline justify-between gap-4 border-b border-line py-2.5">
      <span className="min-w-0">
        <span className="text-ink">{name}</span>
        {now && <span className="ml-1.5 rounded-full bg-pine-mist px-2 py-px text-xs font-semibold whitespace-nowrap text-pine">{t("seasonNow")}</span>}
        {note && <span className="block text-[13px] text-ink-2 lining-nums">{note}</span>}
      </span>
      <span className="font-bold whitespace-nowrap text-ink tabular-nums lining-nums">
        {price} <span className="text-[13px] font-normal text-ink-2">{tc("perNight")}</span>
      </span>
    </li>
  );
  const group = "mt-3 mb-0.5 text-[13px] font-semibold text-ink-2";

  return (
    <section className={cn("text-sm", className)}>
      {/* h3: the dialog that shows this table titles it with an h2. */}
      <h3 className="text-[15px] font-bold text-ink">{t("priceDetailsTitle")}</h3>
      {/* "Standard rate" (owner, 2026-12-16): the row's price may be a season's, tagged below. */}
      <ul>{row("base", t("ratePrice"), null, `฿${room.price_per_night.toLocaleString()}`)}</ul>
      {seasons.length > 0 && (
        <>
          <p className={group}>{t("seasonalRates")}</p>
          <ul>
            {seasons.map((s) =>
              row(s.id, s.name, `${fmtDateStr(s.start_date, "d MMM", locale)} – ${fmtDateStr(s.end_date, "d MMM yyyy", locale)}`, `฿${s.price_per_night.toLocaleString()}`, s.id === nowId),
            )}
          </ul>
        </>
      )}
      {specialPrices.length > 0 && (
        <>
          <p className={group}>{t("specialRates")}</p>
          <ul>{specials.map((s) => row(s.id, s.name, formatSpecialPriceRule(s, locale), `+฿${s.surcharge.toLocaleString()}`))}</ul>
        </>
      )}
    </section>
  );
}
