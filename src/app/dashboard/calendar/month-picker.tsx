"use client";

import { useLocale, useTranslations } from "next-intl";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { fmtDateStr } from "@/lib/format-date";
import { fmtTHB } from "@/lib/format-currency";
import { FOCUS } from "@/components/dashboard/edit-panel";
import { PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { dayAfter, monthSpan, nightsOf, type nightState } from "./timeline";

export const ICON_BUTTON = cn("grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full text-earth-700 transition-colors hover:bg-earth-100 lg:h-10 lg:w-10", FOCUS);

/** The dates on screen, as the button that opens the month. */
export function MonthTrigger({ dates }: { dates: string }) {
  const t = useTranslations("dashboardCalendar");
  return (
    <PopoverTrigger
      aria-label={`${dates} ${t("chooseDate")}`}
      className={cn("group mr-auto -ml-2.5 inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-sm font-semibold whitespace-nowrap text-earth-900 tabular-nums transition-colors hover:bg-earth-100 data-[state=open]:bg-earth-100 lg:min-h-10 lg:text-base", FOCUS)}
    >
      {dates}
      <ChevronDown className="h-4 w-4 text-earth-600 transition-transform group-data-[state=open]:rotate-180" aria-hidden />
    </PopoverTrigger>
  );
}

/** A month at a glance: the houses free each night, and what is confirmed in it. A tap takes the calendar there. */
export function MonthPanel({ month, today, stateOf, confirmed, onMonth, onDay }: {
  /** yyyy-MM */
  month: string;
  today: string;
  /** Null while the month loads. */
  stateOf: ((night: string) => ReturnType<typeof nightState>) | null;
  confirmed: { count: number; income: number } | null;
  onMonth: (month: string) => void;
  onDay: (day: string) => void;
}) {
  const t = useTranslations("dashboardCalendar");
  const locale = useLocale();
  const span = monthSpan(month);
  // Any Sunday starts the week's names.
  const weekdays = nightsOf({ from: "2026-02-01", to: "2026-02-08" });
  const blanks = weekdays.findIndex((d) => fmtDateStr(d, "EEE", "en") === fmtDateStr(span.from, "EEE", "en"));

  return (
    <PopoverContent
      align="start"
      sideOffset={8}
      collisionPadding={16}
      aria-label={t("chooseDate")}
      className="w-[calc(100vw-32px)] max-w-[392px] overflow-hidden rounded-[18px] border-earth-200 bg-white p-0 text-earth-900 max-sm:shadow-none"
    >
      <div className="flex items-center justify-between p-1">
        <button type="button" aria-label={t("prevMonth")} onClick={() => onMonth(dayAfter(span.from, -1).slice(0, 7))} className={ICON_BUTTON}>
          <ChevronLeft className="h-5 w-5" aria-hidden />
        </button>
        <p aria-live="polite" className="text-base font-semibold">{fmtDateStr(span.from, "MMMM yyyy", locale)}</p>
        <button type="button" aria-label={t("nextMonth")} onClick={() => onMonth(span.to.slice(0, 7))} className={ICON_BUTTON}>
          <ChevronRight className="h-5 w-5" aria-hidden />
        </button>
      </div>
      <div aria-busy={!stateOf} className="grid grid-cols-7 gap-0.5 px-1.5 pb-1.5 tabular-nums">
        {weekdays.map((d) => (
          <span key={d} className="py-1 text-center text-xs text-earth-600">{fmtDateStr(d, "EEE", locale)}</span>
        ))}
        {nightsOf(span).map((day, i) => {
          const past = day < today;
          const state = past || !stateOf ? null : stateOf(day);
          return (
            <button
              key={day}
              type="button"
              onClick={() => onDay(day)}
              style={i === 0 ? { gridColumnStart: blanks + 1 } : undefined}
              className={cn(
                "min-h-12 cursor-pointer rounded-[10px] py-1 text-center text-sm leading-5 transition-colors",
                past ? "text-earth-600" : "font-medium",
                state === "full" ? "bg-brand-100 text-brand-700 hover:brightness-95" : "hover:bg-earth-100",
                day === today && "ring-[1.5px] ring-brand ring-inset",
                "focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none focus-visible:ring-inset",
              )}
            >
              {i + 1}
              <span className={cn("block text-xs leading-4 whitespace-nowrap", state === "full" ? "font-medium" : "font-normal text-earth-600")}>
                {state === null ? "\u00a0" : typeof state === "number" ? t("freeUnits", { count: state }) : t(state)}
              </span>
            </button>
          );
        })}
      </div>
      <p className="flex min-h-[45px] justify-between gap-3 border-t border-earth-200 px-4 py-3 text-sm text-earth-700 tabular-nums">
        {confirmed && (
          <>
            {t("monthConfirmed", { count: confirmed.count })}
            <b className="font-semibold text-earth-900">{fmtTHB(confirmed.income)}</b>
          </>
        )}
      </p>
    </PopoverContent>
  );
}
