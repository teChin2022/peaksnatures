"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { CalendarDays, ChevronRight } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useBookingCartOptional } from "@/components/booking/booking-cart-context";
import { BookingCalendarDialog } from "@/components/booking/booking-calendar-dialog";
import { StayCalendar } from "@/components/booking/stay-calendar";
import { fmtStay } from "@/components/booking/stay-text";
import { useIsMobile } from "@/lib/use-is-mobile";

const OPEN_DATES = "open-dates";
/** Takes the guest to the dates from anywhere on the page: the sheet on phones, the calendar card from md. */
export const openDates = () => document.dispatchEvent(new Event(OPEN_DATES));

const noop = () => () => {};
const scrollMode = () => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth") as ScrollBehavior;
export const scrollToHouses = () => document.getElementById("rooms-section")?.scrollIntoView({ behavior: scrollMode(), block: "start" });

/**
 * "เลือกวันเข้าพัก" (redesign 2026-12-22): the calendar itself from md, one field that opens it in a sheet on phones.
 * `#date-panel` is the landing's link target.
 */
export function DateCard() {
  const t = useTranslations("bookPage");
  const tb = useTranslations("booking");
  const tc = useTranslations("common");
  const locale = useLocale();
  const isMobile = useIsMobile();
  // The calendar draws in the browser only: "today" on a UTC server is yesterday in Thailand until 07:00.
  const hydrated = useSyncExternalStore(noop, () => true, () => false);
  const cart = useBookingCartOptional();
  const [open, setOpen] = useState(false);
  // Rings the card once when something else pointed at it or set the dates (the guest AI's `dates-applied`).
  const [flash, setFlash] = useState(false);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ring = () => {
      setFlash(true);
      clearTimeout(timer);
      timer = setTimeout(() => setFlash(false), 1200);
    };
    const onOpen = () => {
      if (isMobile) return setOpen(true);
      document.getElementById("date-panel")?.scrollIntoView({ behavior: scrollMode(), block: "start" });
      ring();
    };
    document.addEventListener("dates-applied", ring);
    document.addEventListener(OPEN_DATES, onOpen);
    return () => {
      document.removeEventListener("dates-applied", ring);
      document.removeEventListener(OPEN_DATES, onOpen);
      clearTimeout(timer);
    };
  }, [isMobile]);

  if (!cart) return null;
  const { dateRange, nights } = cart;
  const stay = fmtStay(dateRange, nights, locale);

  return (
    <section
      id="date-panel"
      aria-labelledby="date-panel-title"
      data-flash={flash ? "on" : undefined}
      className="scroll-mt-4 rounded-[14px] bg-white p-4 shadow-soft ring-pine ring-offset-2 ring-offset-mist data-[flash=on]:ring-2 md:p-6 lg:sticky lg:top-4"
    >
      <div className="flex items-center gap-3">
        <CalendarDays aria-hidden className="size-6 text-pine" />
        <h2 id="date-panel-title" className="text-lg font-bold text-ink md:text-xl">
          {t("datesTitle")}
        </h2>
        {dateRange?.from && (
          <button
            type="button"
            onClick={() => cart.setDates(undefined)}
            className="-my-2 ml-auto hidden min-h-11 cursor-pointer items-center rounded-sm text-sm font-semibold text-pine underline underline-offset-4 hover:text-pine-hover outline-none focus-visible:ring-2 focus-visible:ring-pine md:inline-flex"
          >
            {tb("clearDates")}
          </button>
        )}
      </div>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="mt-3 flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-xl border border-line-strong bg-white px-3.5 py-2 text-left text-[15px] outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2 md:hidden"
      >
        <CalendarDays aria-hidden className="size-[18px] shrink-0 text-ink" />
        {stay ? (
          <span className="flex-1 font-semibold text-ink">
            {stay}
            <span className="block text-[13px] font-normal text-ink-2">
              {nights} {nights > 1 ? tc("nights") : tc("night")}
            </span>
          </span>
        ) : (
          <span className="flex-1 font-medium text-ink-3">{t("datesPlaceholder")}</span>
        )}
        <ChevronRight aria-hidden className="size-[18px] shrink-0 text-ink" />
      </button>
      {/* Its usual height is held until it draws, so the page does not jump. */}
      <div className="mt-3 hidden min-h-[404px] md:block">{hydrated && !isMobile && <StayCalendar />}</div>
      <BookingCalendarDialog
        open={open}
        onOpenChange={setOpen}
        // After the sheet's exit releases the body's scroll lock.
        onDone={() => setTimeout(scrollToHouses, 250)}
      />
    </section>
  );
}
