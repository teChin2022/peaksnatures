"use client";

import { isBefore, isSameDay, startOfToday } from "date-fns";
import { Loader2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Root, type DateRange } from "react-day-picker";
import { Legend, MonthPicker, StayDayButton, dayKey, useCalendarBase } from "@/components/booking/stay-calendar";
import { Calendar } from "@/components/ui/calendar";
import { fmtDate } from "@/lib/format-date";

/**
 * The change form's date picker, in /book's calendar look. One house, so a night is free or booked. The picking itself
 * (which day starts a new stay, what a booked night does to it) stays with the form: it gets every tap from onSelect.
 */
export function ChangeCalendar({
  range,
  booked,
  isDisabled,
  loading,
  onSelect,
}: {
  range: DateRange | undefined;
  /** Nights nobody can sleep in this house, as yyyy-MM-dd. */
  booked: Set<string>;
  isDisabled: (day: Date) => boolean;
  loading: boolean;
  onSelect: (range: DateRange | undefined, day: Date) => void;
}) {
  const t = useTranslations("bookPage");
  const tb = useTranslations("booking");
  const tr = useTranslations("rooms");
  const ta = useTranslations("availability");
  const locale = useLocale();
  const base = useCalendarBase();
  const today = startOfToday();
  const from = range?.from;
  // The first tap gives the same day twice: the check-out is still missing.
  const to = from && range.to && isBefore(from, range.to) ? range.to : undefined;

  const isPast = (d: Date) => isBefore(d, today);
  const isFull = (d: Date) => !isPast(d) && booked.has(dayKey(d));
  const isLeaveOnly = (d: Date) => isFull(d) && !!from && !to && !isDisabled(d);

  const dayLabel = (d: Date) => {
    const name = fmtDate(d, "EEEE d MMMM yyyy", locale);
    if (isPast(d)) return name;
    const end = from && isSameDay(d, from) ? tb("checkInLabel") : to && isSameDay(d, to) ? tb("checkOutLabel") : null;
    return [name, end, t(isLeaveOnly(d) ? "dayLeaveOnly" : isFull(d) ? "dayFull" : "dayFree")].filter(Boolean).join(", ");
  };

  return (
    <div>
      {/* 44px days and months here at every width; /book's drop to 42px beside its house list. */}
      <div className="relative mt-4 lg:[&_[data-day]]:h-11 lg:[&_[data-month-list]_button]:h-11" aria-busy={loading}>
        <Calendar
          {...base}
          mode="range"
          selected={range}
          onSelect={onSelect}
          numberOfMonths={1}
          disabled={[{ before: today }, isDisabled]}
          modifiers={{
            past: isPast,
            full: isFull,
            leaveOnly: isLeaveOnly,
            checkIn: from ?? false,
            checkOut: to ?? false,
            stay: from && to ? { from, to } : false,
          }}
          labels={{ labelDayButton: dayLabel }}
          components={{ Root, DayButton: StayDayButton, MonthCaption: MonthPicker }}
        />
        {/* Over the calendar, so the days don't jump down and back while a house's nights load. */}
        {loading && <Loader2 aria-hidden className="pointer-events-none absolute top-1/2 left-1/2 -mt-3 -ml-3 size-6 animate-spin text-pine" />}
      </div>
      <Legend
        items={[
          ["free", tr("legendAvailable")],
          ["full", tr("legendBooked")],
          ["mine", ta("legendStay")],
        ]}
      />
    </div>
  );
}
