"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { addDays } from "date-fns";
import { BedDouble, CalendarX2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { useBookingCartOptional } from "@/components/booking/booking-cart-context";
import { openDates } from "@/components/booking/date-card";
import { HouseDetailsDialog } from "@/components/booking/house-details-dialog";
import { houseChoices, newLine } from "@/components/booking/house-options";
import { HouseRow } from "@/components/booking/house-row";
import { PILL_PRIMARY } from "@/components/booking/pill-classes";
import { PromoLinkBanner, type PromoLink } from "@/components/booking/promo-link-banner";
import { billingTodayStr } from "@/lib/billing-dates";
import { freeUnitsForStay, getStayNightKeys } from "@/lib/booking-dates";
import { calculateTotalPrice } from "@/lib/calculate-price";
import { fmtDate } from "@/lib/format-date";
import { cardPrice, upcomingSeasons } from "@/lib/room-rates";
import type { Room, RoomSeasonalPrice, RoomSpecialPrice } from "@/types/database";

type BookingStep = "dates" | "details" | "payment";

const EMPTY_SEASONAL_PRICES: RoomSeasonalPrice[] = [];
const EMPTY_SPECIAL_PRICES: RoomSpecialPrice[] = [];
const EMPTY_POPULAR_IDS: ReadonlySet<string> = new Set();

const subscribeToHash = (onChange: () => void) => {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
};

/**
 * The house the guest picked on the landing: its cards link to /book#house-<id>. Read from the URL fragment,
 * which never reaches the server; anything that is not an open house of this homestay is ignored. A store,
 * not an effect: after a client navigation the fragment is in the URL only once the page has committed.
 */
function useArrivalHouseId(rooms: Room[]): string | null {
  const hash = useSyncExternalStore(subscribeToHash, () => window.location.hash, () => "");
  const id = hash.startsWith("#house-") ? decodeURIComponent(hash.slice("#house-".length)) : null;
  return id && rooms.some((r) => r.id === id && r.is_active) ? id : null;
}

interface RoomsSectionProps {
  /** Every house, open or closed, in the page's order (the popular house leads). */
  rooms: Room[];
  seasonalPrices?: RoomSeasonalPrice[];
  specialPrices?: RoomSpecialPrice[];
  popularRoomIds?: ReadonlySet<string>;
  /** The referral code a ?promo= link brought, if any. */
  promo?: PromoLink | null;
}

/**
 * "เลือกบ้านพัก" on /book (redesign 2026-12-22): every house in one list, beside the calendar from lg. Free houses lead
 * once a stay is picked; full and closed ones follow, still readable, so a house the guest came for never vanishes.
 */
export function RoomsSection({ rooms, seasonalPrices = EMPTY_SEASONAL_PRICES, specialPrices = EMPTY_SPECIAL_PRICES, popularRoomIds = EMPTY_POPULAR_IDS, promo = null }: RoomsSectionProps) {
  const t = useTranslations("bookPage");
  const tr = useTranslations("rooms");
  const tc = useTranslations("common");
  const locale = useLocale();
  const cart = useBookingCartOptional();
  const [bookingStep, setBookingStep] = useState<BookingStep>("dates");
  const [openLine, setOpenLine] = useState<string | null>(null);
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const arrivedId = useArrivalHouseId(rooms);
  const bookingLocked = bookingStep !== "dates";

  // Bring that house into view once. A hard load already sits there; after the landing's client navigation Next's own
  // fragment scroll ran before /book settled and left phones at the bottom of the page.
  useEffect(() => {
    if (!arrivedId) return;
    const frame = requestAnimationFrame(() => document.getElementById(`house-${arrivedId}`)?.scrollIntoView({ block: "start" }));
    return () => cancelAnimationFrame(frame);
  }, [arrivedId]);

  useEffect(() => {
    const handler = (e: Event) => setBookingStep((e as CustomEvent<{ step: BookingStep }>).detail.step);
    document.addEventListener("booking-step", handler);
    return () => document.removeEventListener("booking-step", handler);
  }, []);

  // A full stay (at least one night). A half-picked range counts as no dates: nothing chosen is shown or totalled.
  const from = cart?.dateRange?.from;
  const to = cart?.dateRange?.to;
  const nights = cart?.nights ?? 0;
  const datesChosen = !!from && !!to && nights > 0;
  // With the check-in alone, its own night: the houses then say who is free that night (owner, 2026-12-24).
  const nightKeys = useMemo(() => (from ? getStayNightKeys(from, to ?? addDays(from, 1)) : []), [from, to]);

  /** Chooses one more unit of a house, with its options open when its price depends on who comes. */
  const choose = (room: Room) => {
    if (!cart || !datesChosen || bookingLocked) return;
    if (!cart.isRoomAvailableForRange(room) || cart.remainingForRoom(room) <= 0) {
      toast.error(tr("roomUnavailableToast"));
      return;
    }
    const line = newLine(cart.catalog, room);
    cart.addLine(line);
    const { tiers, types } = houseChoices(cart.catalog, room);
    setOpenLine(types || tiers.length > 0 ? line.lineId : null);
    return line.lineId;
  };

  // The guest AI assistant's "choose this house" (docs/ai-admin-plan.md, phase 4): the row's own path, with the options
  // open, or those of a unit already chosen. No deps: it re-subscribes each render, so it always sees the current cart.
  useEffect(() => {
    const handler = (e: Event) => {
      const room = rooms.find((r) => r.id === (e as CustomEvent<{ roomId?: string }>).detail?.roomId);
      if (!room) return;
      const lineId = cart?.lines.find((l) => l.roomId === room.id)?.lineId ?? choose(room);
      if (!lineId) return;
      setOpenLine(lineId);
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      requestAnimationFrame(() => {
        const row = document.getElementById(`house-${room.id}`);
        row?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
        row?.querySelector<HTMLElement>("[data-room-main]")?.focus({ preventScroll: true });
      });
    };
    document.addEventListener("choose-house", handler);
    return () => document.removeEventListener("choose-house", handler);
  });

  // New dates can leave a chosen house unavailable (or fewer of its units free), so it must not stay counted: drop what
  // no longer fits and say which house. Runs on any full stay: the calendar writes each tap.
  useEffect(() => {
    if (!cart || bookingLocked || !datesChosen) return;
    const gone: string[] = [];
    for (const room of rooms) {
      const mine = cart.lines.filter((l) => l.roomId === room.id);
      if (mine.length === 0) continue;
      const free = freeUnitsForStay(room.id, room.quantity || 1, nightKeys, cart.liveBookedRanges, cart.catalog.blockedDates);
      if (mine.length <= free) continue;
      for (const line of mine.slice(free)) cart.removeLine(line.lineId);
      if (free > 0) toast(tr("trimmedForDates", { name: room.name, count: free }));
      else gone.push(room.name);
    }
    if (gone.length > 0) toast(tr("removedForDates", { names: new Intl.ListFormat(locale, { type: "conjunction" }).format(gone) }));
  }, [cart, bookingLocked, datesChosen, rooms, nightKeys, tr, locale]);

  if (!rooms.length || !cart) return null;

  const today = billingTodayStr();
  // Seasons that have ended never price a stay again.
  const seasonsOf = (id: string) => upcomingSeasons(seasonalPrices.filter((s) => s.room_id === id), today);
  const specialsOf = (id: string) => specialPrices.filter((s) => s.room_id === id);
  /** One unit at the normal rate: the whole stay, or tonight before a stay is picked. */
  const priceOf = (room: Room) =>
    datesChosen
      ? calculateTotalPrice({ basePricePerNight: room.price_per_night, checkIn: from, checkOut: to, seasons: seasonsOf(room.id), specialPrices: specialsOf(room.id) }).total
      : cardPrice(room.price_per_night, seasonsOf(room.id), today);
  const priceNote = datesChosen ? tr("stayPriceNights", { count: nights }) : tc("perNight");
  const linesOf = (id: string) => (datesChosen ? cart.lines.filter((l) => l.roomId === id) : []);
  const freeOf = (room: Room) => freeUnitsForStay(room.id, room.quantity || 1, nightKeys, cart.liveBookedRanges, cart.catalog.blockedDates);
  const checkInOnly = !!from && !datesChosen;
  const stateOf = (room: Room) =>
    !room.is_active ? "closed" : checkInOnly && freeOf(room) === 0 ? "booked" : !datesChosen ? "wait" : cart.isRoomAvailableForRange(room) ? "free" : "full";

  const active = rooms.filter((r) => r.is_active);
  const free = datesChosen ? active.filter((r) => cart.isRoomAvailableForRange(r)) : active;
  const list = [...free, ...active.filter((r) => !free.includes(r)), ...rooms.filter((r) => !r.is_active)];
  // Before a full stay `free` is every open house, and freeOf counts the check-in night alone.
  const freeUnits = free.reduce((s, r) => s + freeOf(r), 0);
  const allUnits = active.reduce((s, r) => s + (r.quantity || 1), 0);
  const details = detailsId ? rooms.find((r) => r.id === detailsId) : undefined;

  const removeLines = (lines: { lineId: string }[]) => {
    for (const line of lines) cart.removeLine(line.lineId);
  };

  return (
    <section id="rooms-section" aria-labelledby="rooms-heading" className="@container scroll-mt-4 rounded-[14px] bg-white p-4 shadow-soft md:p-6">
      <div className="flex items-center gap-3">
        <BedDouble aria-hidden className="size-6 text-pine" />
        {/* Checkout's Back lands here (booking-section), so it can take focus. */}
        <h2 id="rooms-heading" tabIndex={-1} className="scroll-mt-10 text-lg font-bold text-ink outline-none md:text-xl">
          {t("housesTitle")}
        </h2>
      </div>
      {(!datesChosen || free.length > 0) && (
        <p aria-live="polite" className="mt-1 text-sm text-ink-2">
          {datesChosen
            ? `${t("housesFree", { free: freeUnits, total: allUnits })}${freeUnits > 1 ? ` · ${t("severalHint")}` : ""}`
            : checkInOnly
              ? t("nightFree", { day: fmtDate(from, locale === "th" ? "EEEE'ที่' d MMM" : "EEE, MMM d", locale), free: freeUnits, total: allUnits })
              : t("housesHint")}
        </p>
      )}
      {promo && <PromoLinkBanner promo={promo} className="mt-3" />}
      {datesChosen && free.length === 0 && (
        <div className="mt-3.5 rounded-xl bg-mist px-5 py-7 text-center">
          <CalendarX2 aria-hidden className="mx-auto mb-2.5 size-8 text-pine" />
          <h3 className="text-[17px] font-bold text-ink">{t("noneTitle")}</h3>
          <p className="mx-auto mt-1.5 max-w-[38ch] text-sm text-ink-2">{t("noneBody")}</p>
          <button type="button" onClick={openDates} className={`mt-4 ${PILL_PRIMARY}`}>
            {t("otherDates")}
          </button>
        </div>
      )}
      <ul className="mt-3.5 grid gap-2.5">
        {list.map((room) => {
          const mine = linesOf(room.id);
          return (
            <HouseRow
              key={room.id}
              room={room}
              state={stateOf(room)}
              nightFree={checkInOnly ? freeOf(room) : undefined}
              price={mine.length > 0 ? mine.reduce((s, l) => s + cart.computeLineGross(l), 0) : priceOf(room)}
              priceNote={priceNote}
              lines={mine}
              remaining={cart.remainingForRoom(room)}
              popular={popularRoomIds.has(room.id)}
              arrived={room.id === arrivedId}
              locked={bookingLocked}
              openLine={openLine}
              onOpenLine={setOpenLine}
              onToggle={() => (mine.length > 0 ? removeLines(mine) : choose(room))}
              onAddUnit={() => choose(room)}
              onRemoveUnit={cart.removeLine}
              onDetails={() => setDetailsId(room.id)}
            />
          );
        })}
      </ul>
      {details && (
        <HouseDetailsDialog
          key={details.id}
          room={details}
          price={priceOf(details)}
          priceNote={priceNote}
          state={linesOf(details.id).length > 0 ? "chosen" : !datesChosen && details.is_active ? "no-dates" : (stateOf(details) as "free" | "full" | "closed")}
          seasonalPrices={seasonsOf(details.id)}
          specialPrices={specialsOf(details.id)}
          onChoose={() => choose(details)}
          onClose={() => setDetailsId(null)}
        />
      )}
    </section>
  );
}
