"use client";

import { Fragment, useEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import { addMonths, differenceInCalendarMonths, format, isBefore, isSameDay, isSameMonth, parseISO, startOfMonth, startOfToday } from "date-fns";
import { Root, useDayPicker, type DayButton, type DayProps, type Modifiers, type MonthCaption } from "react-day-picker";
import { th as thLocale } from "react-day-picker/locale/th";
import { AlertTriangle, ArrowRight, CalendarDays, ChevronDown } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Calendar } from "@/components/ui/calendar";
import { useBookingCart } from "@/components/booking/booking-cart-context";
import { buildAvailabilityLookup, firstUnavailableNight, makeStayDisabledMatcher, unavailableNightsForRoom } from "@/lib/booking-dates";
import { DemandEvent } from "@/lib/demand-events";
import { trackDemandOnce } from "@/lib/demand-track";
import { fmtDate } from "@/lib/format-date";
import { cn } from "@/lib/utils";
import type { Room } from "@/types/database";

export const dayKey = (d: Date) => format(d, "yyyy-MM-dd");
/** The calendars run from this month to this many months on. */
const MONTHS_AHEAD = 12;

/** /book's one calendar look, over the shared Calendar's defaults (which the dashboard keeps). */
const CLASS_NAMES = {
  months: "relative flex gap-8",
  // The month list takes the days' place; hidden, they also leave the tab order.
  month: "relative w-full min-w-0 has-data-month-list:[&>table]:invisible [&+&]:before:absolute [&+&]:before:inset-y-2 [&+&]:before:-left-4 [&+&]:before:w-px [&+&]:before:bg-line",
  month_caption: "flex h-11 items-center justify-center",
  caption_label: "text-base font-bold text-ink select-none",
  // Fixed: the days shrink with the card on a small phone, where seven 40px circles are wider than it.
  month_grid: "w-full table-fixed border-collapse",
  nav: "pointer-events-none absolute inset-x-0 top-0 z-10 flex justify-between",
  button_previous: "pointer-events-auto flex size-11 items-center justify-center rounded-full text-ink transition-colors hover:bg-mist aria-disabled:pointer-events-none aria-disabled:text-line-strong outline-none focus-visible:ring-2 focus-visible:ring-pine",
  button_next: "pointer-events-auto flex size-11 items-center justify-center rounded-full text-ink transition-colors hover:bg-mist aria-disabled:pointer-events-none aria-disabled:text-line-strong outline-none focus-visible:ring-2 focus-visible:ring-pine",
  weekdays: "my-1 flex rounded-lg bg-mist",
  weekday: "flex-1 text-center text-[13px] leading-8 font-normal text-ink-2 select-none",
  today: "",
  disabled: "",
  range_start: "",
  range_middle: "",
  range_end: "",
};

/** One day's number in its circle: free, partly free (dot), full (struck through), today, or picked. */
function DayFace({ m, children }: { m: Modifiers; children: React.ReactNode }) {
  const picked = m.checkIn || m.checkOut;
  return (
    <>
      {/* The band joining check-in to check-out, behind the circles. */}
      {m.stay && <span aria-hidden className={cn("absolute inset-y-0.5 bg-pine-mist", m.checkIn ? "right-0 left-1/2" : m.checkOut ? "right-1/2 left-0" : "inset-x-0")} />}
      <span
        className={cn(
          "relative flex aspect-square w-10 max-w-full items-center justify-center rounded-full transition-colors lining-nums",
          m.today && "font-bold ring-1 ring-line-strong ring-inset",
          picked
            ? "bg-pine font-bold text-white"
            : m.past
              ? "text-line-strong"
              : m.leaveOnly
                ? "text-ink ring-[1.5px] ring-pine ring-inset group-hover/btn:bg-pine-mist"
                : m.full
                  ? "bg-red-100 text-red-700 line-through decoration-red-500 decoration-2"
                  : "group-hover/btn:bg-pine-mist",
          m.partly && !picked && "after:absolute after:bottom-1 after:size-[5px] after:rounded-full after:bg-amber-700",
        )}
      >
        {children}
      </span>
    </>
  );
}

// scroll-mt: on phones the date card brings a tapped check-in's week to the top of the screen.
const DAY = "relative flex scroll-mt-3 h-11 w-full items-center justify-center text-[15px] text-ink lg:h-[42px]";

export function StayDayButton({ day, modifiers, className, children, ...props }: ComponentProps<typeof DayButton>) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (modifiers.focused) ref.current?.focus();
  }, [modifiers.focused]);
  return (
    <button
      ref={ref}
      type="button"
      data-day={dayKey(day.date)}
      className={cn("group/btn cursor-pointer rounded-full outline-none focus-visible:ring-2 focus-visible:ring-pine disabled:cursor-not-allowed", DAY, className)}
      {...props}
    >
      <DayFace m={modifiers}>{children}</DayFace>
    </button>
  );
}

/** A day of a house's view-only calendar: a grid cell with text, not a button. */
function StaticDay({ day, modifiers, className, style, role, children }: DayProps) {
  const t = useTranslations("bookPage");
  const locale = useLocale();
  const status = modifiers.past ? "" : `, ${t(modifiers.full ? "dayFull" : "dayFree")}`;
  return (
    <td role={role} className={className} style={style} aria-label={`${fmtDate(day.date, "d MMMM yyyy", locale)}${status}`} data-day={dayKey(day.date)}>
      <span aria-hidden className={DAY}>
        <DayFace m={modifiers}>{children}</DayFace>
      </span>
    </td>
  );
}

/**
 * The month's name opens the list of months in the days' own space; picking one goes there (owner, 2026-12-22). A
 * calendar using it passes the library's own `Root`: the shared Calendar makes a new one each render, which rebuilt the
 * whole calendar and lost the open list and the focus.
 */
export function MonthPicker({ calendarMonth, displayIndex, children, ...props }: ComponentProps<typeof MonthCaption>) {
  const { goToMonth } = useDayPicker();
  const t = useTranslations("bookPage");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // On window, before the sheet around the calendar hears it: Escape closes the list, not the sheet.
      e.stopPropagation();
      setOpen(false);
      button.current?.focus();
    };
    const onLeave = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onLeave, true);
    window.addEventListener("focusin", onLeave);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onLeave, true);
      window.removeEventListener("focusin", onLeave);
    };
  }, [open]);

  const first = startOfMonth(startOfToday());
  const months = Array.from({ length: MONTHS_AHEAD + 1 }, (_, i) => addMonths(first, i));
  const years = [...new Set(months.map((m) => m.getFullYear()))];

  const go = (month: Date) => {
    // The month picked shows where its list opened; past either end, react-day-picker keeps to the range.
    goToMonth(addMonths(month, -displayIndex));
    setOpen(false);
    button.current?.focus();
  };

  return (
    <div ref={box} {...props}>
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="group/month inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-ink transition-colors hover:bg-mist aria-expanded:bg-mist outline-none focus-visible:ring-2 focus-visible:ring-pine"
      >
        {children}
        <span className="sr-only">, {t("chooseMonth")}</span>
        <ChevronDown aria-hidden className="size-4 transition-transform group-aria-expanded/month:rotate-180 motion-reduce:transition-none" />
      </button>
      {open && (
        <div data-month-list className="absolute inset-x-0 top-11 pt-1">
          {years.map((year) => (
            <Fragment key={year}>
              <p className="pl-1 text-[13px] leading-7 font-semibold text-ink-2">{fmtDate(new Date(year, 0), "yyyy", locale)}</p>
              <ul className="mb-1 grid grid-cols-4 gap-1">
                {months.map(
                  (m, i) =>
                    m.getFullYear() === year && (
                      <li key={i}>
                        <button
                          type="button"
                          aria-label={fmtDate(m, "MMMM yyyy", locale)}
                          aria-current={isSameMonth(m, calendarMonth.date) || undefined}
                          onClick={() => go(m)}
                          className="h-11 w-full cursor-pointer rounded-full text-[15px] text-ink transition-colors hover:bg-pine-mist aria-[current]:bg-pine aria-[current]:font-bold aria-[current]:text-white outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2 lg:h-[42px]"
                        >
                          {fmtDate(m, "MMM", locale)}
                        </button>
                      </li>
                    ),
                )}
              </ul>
            </Fragment>
          ))}
        </div>
      )}
    </div>
  );
}

export function useCalendarBase() {
  const locale = useLocale();
  const today = startOfToday();
  return {
    showOutsideDays: false,
    locale: locale === "th" ? thLocale : undefined,
    startMonth: today,
    endMonth: addMonths(today, MONTHS_AHEAD),
    formatters: { formatCaption: (d: Date) => fmtDate(d, "MMMM yyyy", locale) },
    className: "w-full p-0",
    classNames: CLASS_NAMES,
  } as const;
}

const SWATCH = "relative size-3.5 rounded-full ring-1 ring-inset";
const SWATCHES = {
  free: "bg-white ring-line-strong",
  partly: "bg-white ring-line-strong after:absolute after:inset-1 after:rounded-full after:bg-amber-700",
  full: "bg-red-100 ring-red-500",
  mine: "bg-pine ring-pine",
};

export function Legend({ items }: { items: [keyof typeof SWATCHES, string][] }) {
  return (
    <ul className="mt-3 flex flex-wrap gap-x-[18px] gap-y-1.5 border-t border-line pt-3 text-[13px] text-ink-2">
      {items.map(([swatch, label]) => (
        <li key={swatch} className="inline-flex items-center gap-[7px]">
          <span aria-hidden className={cn(SWATCH, SWATCHES[swatch])} />
          {label}
        </li>
      ))}
    </ul>
  );
}

/** What a tap did: a check-in, a full stay, or a new check-in because the stay would have crossed a full night. */
export type PickResult = "check-in" | "stay" | "crossed";

/**
 * The page's one availability calendar and date picker (redesign 2026-12-22): inline in the date card, and in a dialog
 * in the checkout. It reads and writes the shared cart dates; each night shows whether every house, some, or none is
 * free.
 *
 * Availability is measured in NIGHTS: a stay is half-open `[check-in, check-out)`, so a full night still works as a
 * CHECK-OUT (the guest leaves in the morning). Only starting or sleeping through such a night is refused.
 */
export function StayCalendar({ onPick }: { onPick?: (day: Date, result: PickResult) => void } = {}) {
  const { dateRange, setDates, nights, catalog, liveBookedRanges } = useBookingCart();
  const t = useTranslations("bookPage");
  const tb = useTranslations("booking");
  const tc = useTranslations("common");
  const ta = useTranslations("availability");
  const locale = useLocale();
  const base = useCalendarBase();
  const today = startOfToday();
  // A tap that would have run the stay across a full night: which night, and the day the stay restarted on.
  const [crossed, setCrossed] = useState<{ night: string; from: Date } | null>(null);
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [months, setMonths] = useState(1);

  const from = dateRange?.from;
  const complete = nights >= 1;
  const to = complete ? dateRange?.to : undefined;

  // Two months side by side once the card has room for them; measured, so a hidden month never takes the focus.
  useEffect(() => {
    if (!box || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setMonths(entry.contentRect.width >= 540 ? 2 : 1));
    observer.observe(box);
    return () => observer.disconnect();
  }, [box]);

  // The month follows dates set elsewhere (a restored stay, the guest AI), and stays put for a day the guest can see.
  const [month, setMonth] = useState(() => startOfMonth(from ?? today));
  const [seenFrom, setSeenFrom] = useState(from);
  if (from?.getTime() !== seenFrom?.getTime()) {
    setSeenFrom(from);
    const ahead = from ? differenceInCalendarMonths(from, month) : 0;
    if (from && (ahead < 0 || ahead >= months)) setMonth(startOfMonth(from));
  }

  /** Nights with no house free: a stay can end on them, not start or sleep there. */
  const fullNights = useMemo(() => {
    const perHouse = catalog.rooms.map((r) => unavailableNightsForRoom(r.id, r.quantity || 1, liveBookedRanges, catalog.blockedDates));
    return new Set([...(perHouse[0] ?? [])].filter((d) => perHouse.every((s) => s.has(d))));
  }, [catalog.rooms, catalog.blockedDates, liveBookedRanges]);
  const lookup = useMemo(
    () => buildAvailabilityLookup(catalog.rooms, liveBookedRanges, catalog.blockedDates),
    [catalog.rooms, liveBookedRanges, catalog.blockedDates],
  );
  // Only while the check-out is missing can a full night be tapped, and only as this stay's check-out.
  const isUnavailable = useMemo(() => makeStayDisabledMatcher(fullNights, from && !complete ? from : null), [fullNights, from, complete]);

  const isPast = (d: Date) => isBefore(d, today);
  const isFull = (d: Date) => !isPast(d) && fullNights.has(dayKey(d));
  const isLeaveOnly = (d: Date) => isFull(d) && !!from && !complete && !isUnavailable(d);
  const isPartly = (d: Date) => !isPast(d) && lookup.getStatus(dayKey(d)) === "partial";

  /** First tap: check-in. Second: the other end of the stay. After a full stay, a tap starts a new one. */
  const pick = (day: Date) => {
    if (!from || complete || isSameDay(day, from)) {
      setCrossed(null);
      setDates({ from: day, to: undefined });
      return onPick?.(day, "check-in");
    }
    const range = isBefore(day, from) ? { from: day, to: from } : { from, to: day };
    const night = firstUnavailableNight(fullNights, range.from, range.to);
    // The stay would sleep through a full night: start again on the day just tapped, and say why.
    setCrossed(night ? { night, from: day } : null);
    setDates(night ? { from: day, to: undefined } : range);
    onPick?.(day, night ? "crossed" : "stay");
  };

  const homestayId = catalog.rooms[0]?.homestay_id;
  // The funnel's "viewed calendar": a quarter of it on screen, once per page (demand-track).
  useEffect(() => {
    if (!box || !homestayId || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        observer.disconnect();
        trackDemandOnce(`calendar_view:${homestayId}`, { homestayId, eventType: DemandEvent.CALENDAR_VIEW, locale });
      },
      { threshold: 0.25 },
    );
    observer.observe(box);
    return () => observer.disconnect();
  }, [box, homestayId, locale]);

  const dayLabel = (d: Date) => {
    const name = fmtDate(d, "EEEE d MMMM yyyy", locale);
    if (isPast(d)) return name;
    const status = t(isLeaveOnly(d) ? "dayLeaveOnly" : isFull(d) ? "dayFull" : isPartly(d) ? "dayPartly" : "dayFree");
    const end = from && isSameDay(d, from) ? tb("checkInLabel") : to && isSameDay(d, to) ? tb("checkOutLabel") : null;
    return [name, end, status].filter(Boolean).join(", ");
  };
  const short = (d: Date) => fmtDate(d, locale === "th" ? "EEE d MMM" : "EEE, MMM d", locale);
  // Thai puts the day before the month ("29 ก.ค."), English the other way round.
  const alertDay = (d: Date) => fmtDate(d, locale === "th" ? "d MMM" : "MMM d", locale);

  return (
    <div ref={setBox}>
      {/* Which half is still missing, before the guest can get it wrong. */}
      <p aria-live="polite" className="flex min-h-[46px] flex-wrap items-center gap-x-2.5 gap-y-1 rounded-[10px] bg-mist px-3.5 py-2.5 text-[15px] text-ink-2 lg:min-h-[42px] lg:py-2">
        {from ? (
          <>
            <span>
              {tb("checkInLabel")} <b className="font-semibold text-ink">{short(from)}</b>
            </span>
            <ArrowRight aria-hidden className="size-4 text-ink-3" />
            {to ? (
              <>
                <span>
                  {tb("checkOutLabel")} <b className="font-semibold text-ink">{short(to)}</b>
                </span>
                <span className="ml-auto font-semibold text-pine">
                  {nights} {nights > 1 ? tc("nights") : tc("night")}
                </span>
              </>
            ) : (
              <b className="font-semibold text-pine">{t("tapCheckOut")}</b>
            )}
          </>
        ) : (
          <>
            <CalendarDays aria-hidden className="size-[18px] text-ink-3" />
            <span className="min-w-0 flex-1">{t.rich("tapCheckIn", { b: (chunks) => <b className="font-semibold text-ink">{chunks}</b> })}</span>
          </>
        )}
      </p>

      {crossed && !complete && from && isSameDay(from, crossed.from) && (
        <div role="alert" className="mt-2 flex gap-2.5 rounded-[10px] bg-amber-50 px-3.5 py-3 text-sm leading-normal text-amber-800 ring-1 ring-amber-200 ring-inset">
          <AlertTriangle aria-hidden className="mt-0.5 size-[18px] shrink-0" />
          <div>
            <p className="font-bold">{tb("crossBookedTitle")}</p>
            <p>{tb("crossBookedDesc", { date: alertDay(parseISO(crossed.night)), newDate: alertDay(from) })}</p>
          </div>
        </div>
      )}

      <div className="mt-4 lg:mt-2.5">
        <Calendar
          {...base}
          mode="range"
          selected={dateRange}
          // The next range is worked out here, not by react-day-picker: see pick().
          onSelect={(_range, day) => pick(day)}
          month={month}
          onMonthChange={setMonth}
          numberOfMonths={months}
          disabled={[{ before: today }, isUnavailable]}
          modifiers={{
            past: isPast,
            full: isFull,
            leaveOnly: isLeaveOnly,
            partly: isPartly,
            checkIn: from ?? false,
            checkOut: to ?? false,
            stay: from && to ? { from, to } : false,
          }}
          labels={{ labelDayButton: dayLabel }}
          components={{ Root, DayButton: StayDayButton, MonthCaption: MonthPicker }}
        />
      </div>
      <Legend
        items={[
          ["free", ta("legendAvailable")],
          ["partly", ta("legendPartial")],
          ["full", ta("legendFull")],
          ["mine", ta("legendStay")],
        ]}
      />
    </div>
  );
}

/** One house's own free and booked nights, to look at only (owner, 2026-11-14): dates are picked in StayCalendar. */
export function HouseCalendar({ room }: { room: Room }) {
  const { catalog, liveBookedRanges, dateRange } = useBookingCart();
  const tr = useTranslations("rooms");
  const base = useCalendarBase();
  const today = startOfToday();
  const booked = useMemo(
    () => unavailableNightsForRoom(room.id, room.quantity || 1, liveBookedRanges, catalog.blockedDates),
    [room.id, room.quantity, liveBookedRanges, catalog.blockedDates],
  );
  return (
    <div>
      <Calendar
        {...base}
        defaultMonth={dateRange?.from ?? today}
        modifiers={{ past: (d: Date) => isBefore(d, today), full: (d: Date) => !isBefore(d, today) && booked.has(dayKey(d)) }}
        components={{ Root, Day: StaticDay, MonthCaption: MonthPicker }}
      />
      <Legend items={[["free", tr("legendAvailable")], ["full", tr("legendBooked")]]} />
    </div>
  );
}
