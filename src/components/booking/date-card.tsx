"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { format } from "date-fns";
import { CalendarDays } from "lucide-react";
import { useTranslations } from "next-intl";
import { useBookingCartOptional } from "@/components/booking/booking-cart-context";
import { StayCalendar, type PickResult } from "@/components/booking/stay-calendar";
import { useIsMobile } from "@/lib/use-is-mobile";

const OPEN_DATES = "open-dates";
/** Takes the guest to the calendar from anywhere on the page. */
export const openDates = () => document.dispatchEvent(new Event(OPEN_DATES));

const noop = () => () => {};
const scrollMode = () => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth") as ScrollBehavior;
const scrollToTop = (el: Element | null | undefined) => el?.scrollIntoView({ behavior: scrollMode(), block: "start" });
export const scrollToHouses = () => scrollToTop(document.getElementById("rooms-section"));

/**
 * "ปฏิทินบ้านพักว่าง", the first card on /book (owner, 2026-12-24): the calendar itself at every width, which shows what is
 * free and picks the stay. `#date-panel` is the landing's link target.
 */
export function DateCard() {
  const ta = useTranslations("availability");
  const tb = useTranslations("booking");
  const isMobile = useIsMobile();
  // The calendar draws in the browser only: "today" on a UTC server is yesterday in Thailand until 07:00.
  const hydrated = useSyncExternalStore(noop, () => true, () => false);
  const cart = useBookingCartOptional();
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
      scrollToTop(document.getElementById("date-panel"));
      ring();
    };
    document.addEventListener("dates-applied", ring);
    document.addEventListener(OPEN_DATES, onOpen);
    return () => {
      document.removeEventListener("dates-applied", ring);
      document.removeEventListener(OPEN_DATES, onOpen);
      clearTimeout(timer);
    };
  }, []);

  if (!cart) return null;

  /**
   * On phones the houses sit under the calendar, so a tapped day brings them up (owner, 2026-12-24). A check-in stops at
   * its own week: the days that can end the stay remain on screen above the houses.
   */
  const showHouses = (day: Date, result: PickResult) => {
    if (!isMobile) return;
    requestAnimationFrame(() => {
      if (result === "stay") return scrollToHouses();
      const panel = document.getElementById("date-panel");
      scrollToTop(result === "crossed" ? panel : panel?.querySelector(`button[data-day="${format(day, "yyyy-MM-dd")}"]`));
    });
  };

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
          {ta("title")}
        </h2>
        {cart.dateRange?.from && (
          <button
            type="button"
            onClick={() => cart.setDates(undefined)}
            className="-my-2 ml-auto inline-flex min-h-11 cursor-pointer items-center rounded-sm text-sm font-semibold whitespace-nowrap text-pine underline underline-offset-4 hover:text-pine-hover outline-none focus-visible:ring-2 focus-visible:ring-pine"
          >
            {tb("clearDates")}
          </button>
        )}
      </div>
      {/* Its usual height is held until it draws, so the page does not jump. */}
      <div className="mt-3 min-h-[430px] md:min-h-[404px]">{hydrated && <StayCalendar onPick={showHouses} />}</div>
    </section>
  );
}
