"use client";

import { Fragment, useId } from "react";
import { Check, Minus, Plus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useBookingCart, type BookingCatalog, type CartLine } from "@/components/booking/booking-cart-context";
import { calculateTotalPrice } from "@/lib/calculate-price";
import {
  composeTierLabel,
  fitGuestCounts,
  guestAges,
  guestTypeName,
  guestTypesOf,
  hasDefaultPriceTier,
  priceGuestCounts,
  resolveGuestPricing,
  stepperGuests,
  type GuestCounts,
  type GuestType,
  type GuestTypes,
} from "@/lib/guest-pricing";
import { cn } from "@/lib/utils";
import type { Room } from "@/types/database";

const tiersOf = (catalog: BookingCatalog, roomId: string) =>
  catalog.guestPricing.filter((g) => g.room_id === roomId).sort((a, b) => a.sort_order - b.sort_order);

/** A house's extra services, in the host's order. */
export const optionsOf = (catalog: BookingCatalog, roomId: string) =>
  catalog.roomOptions.filter((o) => o.room_id === roomId).sort((a, b) => a.sort_order - b.sort_order);

/** What a house can be set to: its guests, by type or by group, and add-ons. Its groups stay hidden while it counts by type. */
export function houseChoices(catalog: BookingCatalog, room: Room) {
  const types = guestTypesOf(room);
  const tiers = types ? [] : tiersOf(catalog, room.id);
  const options = optionsOf(catalog, room.id);
  return { types, tiers, options, any: !!types || tiers.length > 0 || options.length > 0 || room.max_guests > 1 };
}

/**
 * A house as it is first chosen: two guests (one when it sleeps one), or the host's "ใช้ราคาปกติ" group when there is
 * one, so จองเลย is never held up by a choice the guest did not know they had to make.
 */
export function newLine(catalog: BookingCatalog, room: Room): CartLine {
  const { types, tiers } = houseChoices(catalog, room);
  if (types) {
    const counts = fitGuestCounts(types, { adults: 2, children: 0, infants: 0 });
    return { lineId: crypto.randomUUID(), roomId: room.id, numGuests: counts.adults, counts, tierIds: [], optionIds: [] };
  }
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

const HEADING = "text-[13px] font-semibold text-ink-2";
const STEP = "group/step flex size-11 cursor-pointer items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-pine disabled:cursor-not-allowed disabled:opacity-40 aria-disabled:cursor-not-allowed aria-disabled:opacity-40";
const STEP_FACE = "flex size-[34px] items-center justify-center rounded-full border border-line-strong bg-white transition-colors group-enabled/step:group-hover/step:bg-mist group-aria-disabled/step:bg-white!";

/** Adults and children, each on its own counter, as the host set them (docs/guest-types-plan.md). */
function TypeCounters({ house, counts, moreHouses, onChange }: { house: GuestTypes; counts: GuestCounts; moreHouses: boolean; onChange: (counts: GuestCounts) => void }) {
  const t = useTranslations("bookPage");
  const tb = useTranslations("booking");
  const tc = useTranslations("common");
  const locale = useLocale();
  const uid = useId();
  const ta = useTranslations("guestTypes");
  const { total, included, types } = house;
  const { numGuests, surchargePerNight, charged } = priceGuestCounts(house, counts, locale);
  const nameOf = (type: GuestType) => guestTypeName(house, type.key, locale);
  const full = numGuests >= total;
  const stuck = types.filter(({ key, max }) => counts[key] >= max && max < total);

  return (
    <div role="group" aria-labelledby={`${uid}-guests`} className="grid gap-2">
      <p id={`${uid}-guests`} className={HEADING}>
        {tb("numGuests")} <span className="whitespace-nowrap">{t("maxGuests", { count: total })}</span>
      </p>
      <div className="divide-y divide-line rounded-[10px] bg-white text-sm text-ink ring-1 ring-line ring-inset">
        {types.map((type) => {
          const { key, max } = type;
          const n = counts[key];
          const name = nameOf(type);
          const ages = guestAges(type, ta);
          // aria-disabled, not disabled: a button that stops at a limit keeps the keyboard focus.
          const step = (by: 1 | -1, off: boolean) => (
            <button type="button" aria-label={t(by > 0 ? "moreOf" : "fewerOf", { name })} aria-disabled={off} onClick={() => !off && onChange({ ...counts, [key]: n + by })} className={STEP}>
              <span className={STEP_FACE}>{by > 0 ? <Plus aria-hidden className="size-4" /> : <Minus aria-hidden className="size-4" />}</span>
            </button>
          );
          return (
            <div key={key} role="group" aria-labelledby={`${uid}-${key}`} className="flex min-h-14 items-center py-1 pr-1.5 pl-3">
              <p className="min-w-0 flex-1 leading-5">
                <span id={`${uid}-${key}`} className="block font-medium">{name}</span>
                {ages && <span className="block text-xs leading-[18px] text-ink-2">{ages}</span>}
              </p>
              {step(-1, n <= (key === "adults" ? 1 : 0))}
              <output aria-live="polite" className="min-w-7 text-center text-[15px] font-semibold tabular-nums lining-nums">{n}</output>
              {step(1, full || n >= max)}
            </div>
          );
        })}
        {types.length === 1 && <p className="p-3 text-ink-2">{t("noChildren")}</p>}
        {surchargePerNight > 0 && (
          <p className="flex justify-between gap-3 px-3 py-2.5 tabular-nums lining-nums">
            <span>{t("extraGuests", { who: charged })}</span>
            <span className="font-semibold whitespace-nowrap text-pine">+฿{surchargePerNight.toLocaleString()}/{tc("night")}</span>
          </p>
        )}
      </div>
      {/* Whole phrases stay on one line, so Thai never breaks inside a name or a price. */}
      {included < total && types.some((type) => type.price > 0) && (
        <p className="text-[13px] leading-[1.55] text-ink-2 tabular-nums lining-nums *:whitespace-nowrap">
          <span>{t("includedGuests", { count: included })}</span> <span>{t("extraPerNight")}</span>
          {types.map((type) => (
            <Fragment key={type.key}>
              {" "}
              <span>{nameOf(type)} {type.price > 0 ? `฿${type.price.toLocaleString()}` : t("free")}</span>
            </Fragment>
          ))}
        </p>
      )}
      <p role="status" className="text-[13px] leading-[1.55] font-medium text-ink empty:hidden *:whitespace-nowrap">
        {full ? (
          <>
            <span>{t("houseFull", { count: total })}</span>
            {moreHouses && <> <span className="whitespace-normal!">{t("houseFullMore")}</span></>}
          </>
        ) : (
          stuck.length > 0 && (
            <>
              <span>{t("typeFull")}</span>
              {stuck.map((type) => (
                <Fragment key={type.key}>
                  {" "}
                  <span>{nameOf(type)} {type.max}</span>
                </Fragment>
              ))}
            </>
          )
        )}
      </p>
    </div>
  );
}

/**
 * The guests and add-ons of one chosen house, edited in place under its row (redesign 2026-12-22). Every tap updates
 * the line, so the row's price and the total follow at once.
 *
 * A house that counts by guest type shows its counters. Otherwise the guest part has two shapes, decided by whether the host defined a "ใช้ราคาปกติ" group (hasDefaultPriceTier). With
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
  const { types, tiers, options } = houseChoices(catalog, room);
  const hasBaseTier = hasDefaultPriceTier(tiers);
  const perNight = (n: number) => `฿${n.toLocaleString()}/${tc("night")}`;

  // A line's numGuests is the RESOLVED headcount: stepper + ticked groups.
  const stepper = stepperGuests(tiers, line.tierIds, line.numGuests);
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

  return (
    <div className="grid gap-3 pt-1 pb-3">
      {types ? (
        <TypeCounters
          house={types}
          counts={line.counts ?? fitGuestCounts(types, { adults: line.numGuests, children: 0, infants: 0 })}
          moreHouses={catalog.rooms.length > 1 || room.quantity > 1}
          onChange={(counts) => updateLine(line.lineId, { counts, numGuests: priceGuestCounts(types, counts).numGuests })}
        />
      ) : hasBaseTier ? (
        <div role="radiogroup" aria-labelledby={`${uid}-guests`} className="grid gap-2">
          <p id={`${uid}-guests`} className={HEADING}>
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
            <p id={`${uid}-guests`} className={HEADING}>
              {tb("numGuests")} <span className="whitespace-nowrap">{t("maxGuests", { count: maxGuests })}</span>
            </p>
            <div className="flex min-h-12 items-center gap-3 rounded-[10px] bg-white py-0.5 pr-1.5 pl-3 text-sm text-ink ring-1 ring-line ring-inset">
              <span aria-live="polite" className="flex-1">
                {stepper} {tc("guests")}
              </span>
              <button type="button" aria-label={tc("decrease")} disabled={stepper <= 1} onClick={() => setGuests(line.tierIds, stepper - 1)} className={STEP}>
                <span className={STEP_FACE}>
                  <Minus aria-hidden className="size-4" />
                </span>
              </button>
              <span aria-hidden className="min-w-[22px] text-center text-[15px] font-semibold tabular-nums lining-nums">
                {stepper}
              </span>
              <button type="button" aria-label={tc("increase")} disabled={stepper >= maxGuests} onClick={() => setGuests(line.tierIds, stepper + 1)} className={STEP}>
                <span className={STEP_FACE}>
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
          <p id={`${uid}-tiers`} className={HEADING}>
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
          <p id={`${uid}-options`} className={HEADING}>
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
