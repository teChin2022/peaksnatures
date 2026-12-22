"use client";

import { useId } from "react";
import { Check, Minus, Plus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useBookingCart, type BookingCatalog, type CartLine } from "@/components/booking/booking-cart-context";
import { calculateTotalPrice } from "@/lib/calculate-price";
import { composeTierLabel, hasDefaultPriceTier, resolveGuestPricing } from "@/lib/guest-pricing";
import { cn } from "@/lib/utils";
import type { Room } from "@/types/database";

const tiersOf = (catalog: BookingCatalog, roomId: string) =>
  catalog.guestPricing.filter((g) => g.room_id === roomId).sort((a, b) => a.sort_order - b.sort_order);

/** What a house can be set to: guest groups, add-ons, or more than one guest. */
export function houseChoices(catalog: BookingCatalog, room: Room) {
  const tiers = tiersOf(catalog, room.id);
  const options = catalog.roomOptions.filter((o) => o.room_id === room.id);
  return { tiers, options, any: tiers.length > 0 || options.length > 0 || room.max_guests > 1 };
}

/**
 * A house as it is first chosen: two guests (one when it sleeps one), or the host's "ใช้ราคาปกติ" group when there is
 * one, so จองเลย is never held up by a choice the guest did not know they had to make.
 */
export function newLine(catalog: BookingCatalog, room: Room): CartLine {
  const tiers = tiersOf(catalog, room.id);
  const base = tiers.find((t) => t.surcharge === 0);
  const tierIds = base ? [base.id] : [];
  const guests = Math.min(2, room.max_guests || 2);
  return {
    lineId: crypto.randomUUID(),
    roomId: room.id,
    numGuests: resolveGuestPricing(tiers, tierIds, guests).numGuests,
    tierIds,
    optionIds: [],
  };
}

/** One choice: a real radio or checkbox under a drawn box, its label and its price. */
function Choice({ type, name, checked, onChange, label, price }: { type: "radio" | "checkbox"; name: string; checked: boolean; onChange: () => void; label: string; price: string }) {
  return (
    <label
      className={cn(
        "flex min-h-12 cursor-pointer items-center gap-3 rounded-[10px] bg-white px-3 py-2 text-sm leading-snug text-ink ring-inset has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-pine",
        checked ? "ring-[1.5px] ring-pine" : "ring-1 ring-line",
      )}
    >
      <input type={type} name={name} checked={checked} onChange={onChange} className="sr-only" />
      <span
        aria-hidden
        className={cn(
          "flex size-5 shrink-0 items-center justify-center border-[1.5px] text-white",
          type === "radio" ? "rounded-full" : "rounded-[5px]",
          checked ? "border-pine bg-pine" : "border-line-strong bg-white",
        )}
      >
        {checked && <Check className="size-3.5" />}
      </span>
      <span className="min-w-0 flex-1">{label}</span>
      <span className="text-[13px] font-semibold whitespace-nowrap text-pine">{price}</span>
    </label>
  );
}

/**
 * The guests and add-ons of one chosen house, edited in place under its row (redesign 2026-12-22). Every tap updates
 * the line, so the row's price and the total follow at once.
 *
 * The guest part has two shapes, decided by whether the host defined a "ใช้ราคาปกติ" group (hasDefaultPriceTier). With
 * one, the list is a complete set of alternatives and stands in for the stepper. Without one, every group costs extra,
 * so the stepper is the base party and the groups stack on top of it.
 */
export function HouseOptions({ room, line }: { room: Room; line: CartLine }) {
  const { catalog, dateRange, nights, updateLine } = useBookingCart();
  const t = useTranslations("bookPage");
  const tb = useTranslations("booking");
  const tc = useTranslations("common");
  const locale = useLocale();
  const uid = useId();
  const { tiers, options } = houseChoices(catalog, room);
  const hasBaseTier = hasDefaultPriceTier(tiers);
  const perNight = (n: number) => `฿${n.toLocaleString()}/${tc("night")}`;

  // A line's numGuests is the RESOLVED headcount: stepper + ticked groups. Peel the groups off to get the stepper back.
  const extras = tiers.filter((x) => line.tierIds.includes(x.id)).reduce((s, x) => s + x.adults + x.children, 0);
  const stepper = Math.max(1, line.numGuests - extras);
  const maxGuests = room.max_guests || 99;
  const setGuests = (tierIds: string[], base: number) =>
    updateLine(line.lineId, { tierIds, numGuests: resolveGuestPricing(tiers, tierIds, base, locale).numGuests });
  const toggle = (ids: string[], id: string) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);

  // The rate the normal-price group is charged: the check-in night's seasonal or special price (as booking-section's).
  const baseNightly =
    dateRange?.from && dateRange.to && nights > 0
      ? (calculateTotalPrice({
          basePricePerNight: room.price_per_night,
          checkIn: dateRange.from,
          checkOut: dateRange.to,
          seasons: catalog.seasonalPrices.filter((s) => s.room_id === room.id),
          specialPrices: catalog.specialPrices.filter((s) => s.room_id === room.id),
        }).breakdown[0]?.price ?? room.price_per_night)
      : room.price_per_night;

  const heading = "text-[13px] font-semibold text-ink-2";
  const step = "group/step flex size-11 cursor-pointer items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-pine disabled:cursor-not-allowed disabled:opacity-40";
  const stepFace = "flex size-[34px] items-center justify-center rounded-full border border-line-strong bg-white transition-colors group-enabled/step:group-hover/step:bg-mist";

  return (
    <div className="grid gap-3 pt-1 pb-3">
      {hasBaseTier ? (
        <div role="radiogroup" aria-labelledby={`${uid}-guests`} className="grid gap-2">
          <p id={`${uid}-guests`} className={heading}>
            {tb("numGuests")}
          </p>
          {tiers.map((tier) => (
            <Choice
              key={tier.id}
              type="radio"
              name={`${uid}-tier`}
              checked={line.tierIds[0] === tier.id}
              onChange={() => setGuests([tier.id], stepper)}
              label={composeTierLabel(tier, locale)}
              price={tier.surcharge > 0 ? `+${perNight(tier.surcharge)}` : perNight(baseNightly)}
            />
          ))}
        </div>
      ) : (
        room.max_guests > 1 && (
          <div role="group" aria-labelledby={`${uid}-guests`} className="grid gap-2">
            <p id={`${uid}-guests`} className={heading}>
              {tb("numGuests")} <span className="whitespace-nowrap">{t("maxGuests", { count: maxGuests })}</span>
            </p>
            <div className="flex min-h-12 items-center gap-3 rounded-[10px] bg-white py-0.5 pr-1.5 pl-3 text-sm text-ink ring-1 ring-line ring-inset">
              <span aria-live="polite" className="flex-1">
                {stepper} {tc("guests")}
              </span>
              <button type="button" aria-label={tc("decrease")} disabled={stepper <= 1} onClick={() => setGuests(line.tierIds, stepper - 1)} className={step}>
                <span className={stepFace}>
                  <Minus aria-hidden className="size-4" />
                </span>
              </button>
              <span aria-hidden className="min-w-[22px] text-center text-[15px] font-semibold tabular-nums lining-nums">
                {stepper}
              </span>
              <button type="button" aria-label={tc("increase")} disabled={stepper >= maxGuests} onClick={() => setGuests(line.tierIds, stepper + 1)} className={step}>
                <span className={stepFace}>
                  <Plus aria-hidden className="size-4" />
                </span>
              </button>
            </div>
          </div>
        )
      )}

      {/* Without a normal-price group every group costs extra by definition, so they stack like add-ons. */}
      {!hasBaseTier && tiers.length > 0 && (
        <div role="group" aria-labelledby={`${uid}-tiers`} className="grid gap-2">
          <p id={`${uid}-tiers`} className={heading}>
            {tb("guestPricing")}
          </p>
          {tiers.map((tier) => (
            <Choice
              key={tier.id}
              type="checkbox"
              name={`${uid}-tiers`}
              checked={line.tierIds.includes(tier.id)}
              onChange={() => setGuests(toggle(line.tierIds, tier.id), stepper)}
              label={composeTierLabel(tier, locale)}
              price={`+${perNight(tier.surcharge)}`}
            />
          ))}
        </div>
      )}

      {options.length > 0 && (
        <div role="group" aria-labelledby={`${uid}-options`} className="grid gap-2">
          <p id={`${uid}-options`} className={heading}>
            {tb("options")}
          </p>
          {options.map((o) => (
            <Choice
              key={o.id}
              type="checkbox"
              name={`${uid}-options`}
              checked={line.optionIds.includes(o.id)}
              onChange={() => updateLine(line.lineId, { optionIds: toggle(line.optionIds, o.id) })}
              label={o.name}
              price={o.pricing_type === "per_time" ? `+฿${o.price.toLocaleString()}${tc("perStay")}` : `+${perNight(o.price)}`}
            />
          ))}
        </div>
      )}
    </div>
  );
}
