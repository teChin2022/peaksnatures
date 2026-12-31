"use client";

import { useState } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { HTMLContent } from "@/components/ui/html-content";
import { useBookingCart } from "@/components/booking/booking-cart-context";
import { openDates } from "@/components/booking/date-card";
import { optionsOf } from "@/components/booking/house-options";
import { PhotoViewer } from "@/components/booking/gallery-section";
import { PILL_PRIMARY, SHEET_DIALOG } from "@/components/booking/pill-classes";
import { RoomRateTable } from "@/components/booking/room-rate-table";
import { HouseCalendar } from "@/components/booking/stay-calendar";
import { cn } from "@/lib/utils";
import type { Room, RoomSeasonalPrice, RoomSpecialPrice } from "@/types/database";

/**
 * Everything about one house (redesign 2026-12-22): its photos, the host's description, its rates, its own free nights
 * and its add-ons, with the one action that fits: pick the dates, or choose this house.
 */
export function HouseDetailsDialog({
  room,
  price,
  priceNote,
  state,
  seasonalPrices,
  specialPrices,
  onChoose,
  onClose,
}: {
  room: Room;
  /** What the house's row shows: the stay's price, or tonight's before dates. */
  price: number;
  priceNote: string;
  state: "no-dates" | "free" | "chosen" | "full" | "closed";
  seasonalPrices: RoomSeasonalPrice[];
  specialPrices: RoomSpecialPrice[];
  onChoose: () => void;
  onClose: () => void;
}) {
  const t = useTranslations("bookPage");
  const tb = useTranslations("booking");
  const tc = useTranslations("common");
  const tr = useTranslations("rooms");
  const tg = useTranslations("gallery");
  const { catalog } = useBookingCart();
  const [photo, setPhoto] = useState(0);
  // The photo open full screen, if any.
  const [zoom, setZoom] = useState<number | null>(null);
  const options = optionsOf(catalog, room.id);
  const heading = "text-[15px] font-bold text-ink";
  const alt = (i: number) => tg("photoAlt", { name: room.name, number: i + 1 });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={undefined} className={`${SHEET_DIALOG} sm:max-w-[min(920px,calc(100%-3rem))]`}>
        <DialogTitle className="py-[18px] pr-14 pl-5 text-[19px] leading-snug font-bold text-ink">{room.name}</DialogTitle>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">
          <div className="grid gap-5 min-[900px]:grid-cols-2 min-[900px]:gap-7">
            <div className="min-w-0 space-y-5">
              {room.images.length > 0 && (
                <div>
                  <button
                    type="button"
                    aria-label={tg("showAll")}
                    onClick={() => setZoom(photo)}
                    className="relative block aspect-[4/3] w-full cursor-pointer overflow-hidden rounded-xl bg-mist-2 outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2"
                  >
                    <Image src={room.images[photo]} alt={alt(photo)} fill sizes="(min-width: 900px) 430px, 100vw" className="object-cover" />
                  </button>
                  {room.images.length > 1 && (
                    <div className="-mx-1 mt-1 flex gap-2 overflow-x-auto p-1 [scrollbar-width:none]">
                      {room.images.map((src, i) => (
                        <button
                          key={src}
                          type="button"
                          aria-label={tr("goToPhoto", { number: i + 1 })}
                          aria-current={i === photo}
                          onClick={() => setPhoto(i)}
                          className={cn(
                            "relative h-12 w-16 shrink-0 cursor-pointer overflow-hidden rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-1",
                            i === photo ? "ring-2 ring-pine" : "opacity-70 hover:opacity-100",
                          )}
                        >
                          <Image src={src} alt="" fill sizes="64px" className="object-cover" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {room.description && <HTMLContent content={room.description} className="text-[15px] leading-relaxed text-ink-2" />}
            </div>
            <div className="min-w-0 space-y-5">
              <section>
                <h3 className={`mb-2 ${heading}`}>{t("freeDaysOf", { name: room.name })}</h3>
                <HouseCalendar room={room} />
              </section>
              <RoomRateTable room={room} seasonalPrices={seasonalPrices} specialPrices={specialPrices} />
              {options.length > 0 && (
                <section>
                  <h3 className={heading}>{tb("options")}</h3>
                  <ul className="mt-1 text-sm">
                    {options.map((o) => (
                      <li key={o.id} className="flex items-baseline justify-between gap-4 border-b border-line py-2.5">
                        <span className="min-w-0 text-ink">{o.name}</span>
                        <span className="font-bold whitespace-nowrap text-ink">
                          +฿{o.price.toLocaleString()} <span className="text-[13px] font-normal text-ink-2">{tc(o.pricing_type === "per_time" ? "perStay" : "perNight")}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3 border-t border-line px-5 pt-3.5 pb-[calc(1.125rem+env(safe-area-inset-bottom))]">
          <p className="min-w-0 flex-1 text-[13px] text-ink-2">
            <span className="text-[22px] font-bold text-pine tabular-nums lining-nums">฿{price.toLocaleString()}</span> {priceNote}
          </p>
          <button
            type="button"
            disabled={state === "full" || state === "closed"}
            className={PILL_PRIMARY}
            onClick={() => {
              onClose();
              if (state === "free") onChoose();
              // After the dialog's exit: its scroll lock would swallow the scroll, or the phone's sheet would open under it.
              if (state === "no-dates") setTimeout(openDates, 250);
            }}
          >
            {state === "no-dates" ? t("datesTitle") : state === "free" ? tr("selectThisRoom") : state === "chosen" ? tr("chosen") : state === "full" ? t("fullTag") : t("closedTag")}
          </button>
        </div>
        <PhotoViewer
          images={room.images}
          index={zoom}
          onIndexChange={setZoom}
          title={room.name}
          description={tg("showAllCount", { count: room.images.length })}
          photoAlt={alt}
        />
      </DialogContent>
    </Dialog>
  );
}
