"use client";

import Image from "next/image";
import { Check, ChevronDown, House, Images, Plus, Users } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useBookingCart, type CartLine } from "@/components/booking/booking-cart-context";
import { HouseOptions, houseChoices } from "@/components/booking/house-options";
import { composeLineGuestLabel } from "@/lib/guest-pricing";
import { cn } from "@/lib/utils";
import type { Room } from "@/types/database";

const TAG = "rounded-full px-2 py-px text-xs font-semibold whitespace-nowrap";
const LINK = "relative z-[2] -my-3 inline-flex min-h-11 cursor-pointer items-center rounded-sm text-[13px] font-semibold text-pine underline underline-offset-4 hover:text-pine-hover outline-none focus-visible:ring-2 focus-visible:ring-pine";

/**
 * One house on /book (redesign 2026-12-22): photo, name, guests, price and a round tick. Tapping the row chooses the
 * house or lets it go; its photo and "ดูรายละเอียด" open the details. A chosen house shows its units underneath, each with
 * its guests and add-ons to edit in place: the page has no cart.
 */
export function HouseRow({
  room,
  state,
  nightFree,
  price,
  priceNote,
  lines,
  remaining,
  popular,
  arrived,
  locked,
  openLine,
  onOpenLine,
  onToggle,
  onAddUnit,
  onRemoveUnit,
  onDetails,
}: {
  room: Room;
  /** "wait": no full stay yet, so nothing can be chosen. "booked": the same, and taken on the check-in night. */
  state: "wait" | "booked" | "free" | "full" | "closed";
  /** Units free on the check-in night, while only the check-in is picked. */
  nightFree?: number;
  price: number;
  priceNote: string;
  /** Its chosen units for this stay. */
  lines: CartLine[];
  /** Units still free for this stay, beside the chosen ones. */
  remaining: number;
  popular: boolean;
  /** The house the guest came from on the landing (/book#house-<id>). */
  arrived: boolean;
  locked: boolean;
  openLine: string | null;
  onOpenLine: (lineId: string | null) => void;
  onToggle: () => void;
  onAddUnit: () => void;
  onRemoveUnit: (lineId: string) => void;
  onDetails: () => void;
}) {
  const t = useTranslations("bookPage");
  const tb = useTranslations("booking");
  const tc = useTranslations("common");
  const tr = useTranslations("rooms");
  const ta = useTranslations("availability");
  const th = useTranslations("home.hero");
  const locale = useLocale();
  const { catalog } = useBookingCart();
  const off = state === "full" || state === "closed";
  const dim = off || state === "booked";
  const chosen = lines.length > 0;
  const { tiers, any: hasChoices } = houseChoices(catalog, room);

  return (
    <li
      id={`house-${room.id}`}
      data-room-id={room.id}
      className={cn("scroll-mt-4 rounded-xl ring-inset transition-colors", chosen ? "bg-pine-mist/55 ring-[1.5px] ring-pine" : "bg-white ring-1 ring-line")}
    >
      <div className="relative grid grid-cols-[104px_minmax(0,1fr)_44px] p-1.5 @min-[470px]:grid-cols-[128px_minmax(0,1fr)_48px]">
        <button
          type="button"
          onClick={onDetails}
          aria-label={t("showPhotos", { name: room.name })}
          className="relative z-[2] min-h-[88px] cursor-pointer overflow-hidden rounded-lg bg-mist-2 outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-1 @min-[470px]:min-h-[92px]"
        >
          {room.images[0] ? (
            <Image src={room.images[0]} alt="" fill sizes="128px" className={cn("object-cover", dim && "opacity-65 grayscale")} />
          ) : (
            <House aria-hidden className="mx-auto size-8 text-fog" strokeWidth={1.25} />
          )}
          {room.images.length > 1 && (
            <span aria-hidden className="absolute bottom-[5px] left-[5px] inline-flex items-center gap-[3px] rounded-full bg-black/65 px-1.5 py-px text-xs text-white">
              <Images className="size-3.5" />
              {room.images.length}
            </span>
          )}
        </button>

        <div className="flex min-w-0 flex-col justify-center py-1 pr-1 pl-3 @min-[470px]:grid @min-[470px]:grid-cols-[minmax(0,1fr)_auto] @min-[470px]:content-center @min-[470px]:items-center @min-[470px]:pl-4">
          <h3 className={cn("flex flex-wrap items-center gap-x-2 gap-y-0.5 text-base leading-snug font-bold break-words @min-[470px]:col-span-full @min-[470px]:text-[17px]", dim ? "text-ink-2" : "text-ink")}>
            {room.name}
            {off && <span className={`${TAG} bg-mist-2 text-ink-2`}>{t(state === "full" ? "fullTag" : "closedTag")}</span>}
            {state === "booked" && <span className={`${TAG} bg-mist-2 text-ink-2`}>{tr("legendBooked")}</span>}
            {!dim && popular && <span className={`${TAG} bg-amber-100 text-amber-800`}>{tr("popular")}</span>}
            {!dim && arrived && <span className={`${TAG} bg-pine-mist text-pine`}>{t("seenTag")}</span>}
            {state === "wait" && nightFree !== undefined && (
              <span className={`${TAG} bg-pine-mist text-pine`}>{room.quantity > 1 ? tr("available", { count: nightFree }) : tr("legendAvailable")}</span>
            )}
            {state === "free" && room.quantity > 1 && (
              <span className={`${TAG} bg-pine-mist text-pine`}>{chosen ? ta("roomLeftCount", { count: remaining }) : tr("available", { count: remaining })}</span>
            )}
          </h3>
          <div className="flex flex-wrap items-center gap-x-2.5 text-[13px] text-ink-2">
            {!off && (
              <span className="inline-flex items-center gap-[5px] whitespace-nowrap">
                <Users aria-hidden className="size-3.5" />
                {th("guestsCount", { count: room.max_guests })}
              </span>
            )}
            {state !== "closed" && (
              <button type="button" onClick={onDetails} aria-label={`${state === "full" ? t("seeFreeDays") : ta("viewDetails")} ${room.name}`} className={LINK}>
                {state === "full" ? t("seeFreeDays") : ta("viewDetails")}
              </button>
            )}
          </div>
          {!dim && (
            <p className="text-[13px] whitespace-nowrap text-ink-2">
              <span className="text-lg font-bold text-pine tabular-nums lining-nums @min-[470px]:text-xl">฿{price.toLocaleString()}</span> {priceNote}
            </p>
          )}
        </div>

        {!dim && (
          <>
            {/* The whole row is the choice; the photo and the link sit above it. */}
            <button
              type="button"
              role="checkbox"
              aria-checked={chosen}
              aria-label={t("chooseNamed", { name: room.name })}
              data-room-main
              disabled={state === "wait" || locked}
              onClick={onToggle}
              className="absolute inset-0 z-[1] cursor-pointer rounded-xl outline-none focus-visible:outline-2 focus-visible:-outline-offset-[3px] focus-visible:outline-pine disabled:cursor-default"
            />
            <span
              aria-hidden
              className={cn(
                "flex size-[26px] items-center justify-center self-center justify-self-center rounded-full border-[1.5px] text-white",
                chosen ? "border-pine bg-pine" : state === "wait" ? "border-line bg-mist-2" : "border-line-strong bg-white",
              )}
            >
              {chosen && <Check className="size-4" />}
            </span>
          </>
        )}
      </div>

      {lines.map((line, i) => {
        const open = openLine === line.lineId;
        const words = [
          composeLineGuestLabel(tiers, line.tierIds, line.numGuests, tc("guests"), locale),
          line.optionIds.length > 0 && t("addOnCount", { count: line.optionIds.length }),
        ].filter(Boolean);
        return (
          <div key={line.lineId} className="mx-3.5 border-t border-pine/15 py-1">
            {hasChoices ? (
              <button
                type="button"
                data-edit-line={line.lineId}
                aria-expanded={open}
                onClick={() => onOpenLine(open ? null : line.lineId)}
                className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-md text-left text-sm text-ink outline-none focus-visible:ring-2 focus-visible:ring-pine"
              >
                <span className="min-w-0 flex-1">
                  {lines.length > 1 && <b className="font-bold">{t("unitNumber", { number: i + 1 })} · </b>}
                  {words.join(" · ")}
                </span>
                <span className="inline-flex shrink-0 items-center gap-1 font-semibold whitespace-nowrap text-pine">
                  {open ? tc("done") : t("editOptions")}
                  <ChevronDown aria-hidden className={cn("size-4 transition-transform motion-reduce:transition-none", open && "rotate-180")} />
                </span>
              </button>
            ) : (
              <p className="flex min-h-11 items-center text-sm text-ink">
                {lines.length > 1 && <b className="mr-1 font-bold">{t("unitNumber", { number: i + 1 })} ·</b>}
                {words.join(" · ")}
              </p>
            )}
            {open && <HouseOptions room={room} line={line} />}
            {/* One of several units: unticking the row lets them all go. */}
            {lines.length > 1 && (open || !hasChoices) && (
              <button
                type="button"
                onClick={() => onRemoveUnit(line.lineId)}
                aria-label={`${tb("removeRoom")} ${t("unitNumber", { number: i + 1 })}`}
                className="-mt-2 mb-1 inline-flex min-h-11 cursor-pointer items-center rounded-sm text-sm font-semibold text-red-700 underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-pine"
              >
                {tb("removeRoom")}
              </button>
            )}
          </div>
        );
      })}
      {chosen && remaining > 0 && (
        <div className="mx-3.5 flex justify-end border-t border-pine/15 py-1">
          <button
            type="button"
            disabled={locked}
            onClick={onAddUnit}
            className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-md text-sm font-semibold text-pine hover:text-pine-hover outline-none focus-visible:ring-2 focus-visible:ring-pine"
          >
            <Plus aria-hidden className="size-4" />
            {tr("selectAnother")}
          </button>
        </div>
      )}
    </li>
  );
}
