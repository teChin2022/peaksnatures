"use client";

import type { ComponentProps, ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { format, parseISO } from "date-fns";
import { th as thLocale } from "date-fns/locale";
import { CalendarDays } from "lucide-react";
import { Calendar } from "@/components/ui/calendar";
import { fmtDate, fmtDateStr } from "@/lib/format-date";
import { cn } from "@/lib/utils";

/** The box that shows a picked day and opens the calendar under it. */
export function DateButton({ day, empty, invalid, ...button }: { day: string; empty: string; invalid?: boolean } & ComponentProps<"button">) {
  const locale = useLocale();
  return (
    <button
      type="button"
      className={cn(
        "flex h-11 w-full cursor-pointer items-center gap-2 rounded-lg border border-input bg-white px-3 text-left text-base whitespace-nowrap tabular-nums outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-expanded:border-brand aria-expanded:ring-[3px] aria-expanded:ring-brand/25 lg:h-10 lg:text-sm",
        invalid && "border-destructive",
      )}
      {...button}
    >
      <CalendarDays className="h-4 w-4 shrink-0 text-earth-600" aria-hidden />
      {day ? fmtDateStr(day, "d MMM yyyy", locale) : <span className="text-earth-600">{empty}</span>}
    </button>
  );
}

/** One month, in the form itself. `picked` days are solid, the ones `between` them tinted. */
export function MonthCalendar({ from, today, last, picked, between, footer, onPick }: {
  /** The day whose month it opens on. */
  from: string;
  today: string;
  /** The last day that can be picked; no later month opens. */
  last?: string;
  picked: (day: string) => boolean;
  between?: (day: string) => boolean;
  /** Under the days. */
  footer?: ReactNode;
  onPick: (day: string) => void;
}) {
  const t = useTranslations("dashboardRooms");
  const locale = useLocale();
  const key = (d: Date) => format(d, "yyyy-MM-dd");
  const monthName = (d: Date) => fmtDate(d, "MMMM yyyy", locale);
  return (
    <Calendar
      defaultMonth={parseISO(from || today)}
      today={parseISO(today)}
      endMonth={last ? parseISO(last) : undefined}
      disabled={last ? { after: parseISO(last) } : undefined}
      showOutsideDays={false}
      footer={footer}
      locale={locale === "th" ? thLocale : undefined}
      formatters={{ formatCaption: monthName }}
      labels={{
        labelGrid: monthName,
        labelPrevious: () => t("prevMonth"),
        labelNext: () => t("nextMonth"),
        labelDayButton: (d, modifiers) => `${fmtDate(d, "d MMMM yyyy", locale)}${modifiers.selected ? `, ${t("picked")}` : ""}`,
      }}
      modifiers={{ selected: (d) => picked(key(d)), range_middle: (d) => between?.(key(d)) ?? false }}
      onDayClick={(d) => onPick(key(d))}
      classNames={{
        today: "[&_.day-btn]:font-bold [&_.day-btn]:underline [&_.day-btn]:underline-offset-4",
        disabled: "[&_.day-btn]:cursor-not-allowed [&_.day-btn]:text-earth-600 [&_.day-btn]:opacity-55 [&_.day-btn]:hover:bg-transparent",
        range_middle: "bg-brand-50 [&_.day-btn]:text-brand-700 [&_.day-btn]:hover:bg-brand-100",
      }}
      className="max-w-84 rounded-[14px] border border-earth-200 bg-white px-2 pt-2 pb-2.5 [&_.day-btn]:rounded-[10px] lg:[&_.day-btn]:size-[38px]"
    />
  );
}
