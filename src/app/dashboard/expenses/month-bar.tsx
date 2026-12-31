"use client";

import { useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { ICON_BUTTON } from "@/app/dashboard/calendar/month-picker";
import { FOCUS, PILL_BUTTON } from "@/components/dashboard/edit-panel";
import { Button } from "@/components/ui/button";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { fmtDateStr } from "@/lib/format-date";
import { shiftMonth } from "@/lib/host-finance";
import { cn } from "@/lib/utils";

const OFF = "disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent";

/** The month on screen: its name opens the twelve, the arrows step. Nothing after this month. */
export function MonthBar({ month, thisMonth, onMonth }: { month: string; thisMonth: string; onMonth: (month: string) => void }) {
  const t = useTranslations("expenses");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(() => Number(month.slice(0, 4)));
  const nameRef = useRef<HTMLButtonElement>(null);

  const go = (next: string) => {
    onMonth(next);
    // On this month the button that was pressed is gone or off.
    if (next === thisMonth) nameRef.current?.focus();
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setYear(Number(month.slice(0, 4)));
        setOpen(next);
      }}
    >
      <PopoverAnchor asChild>
        <div className="my-2 flex min-h-11 items-center gap-1 lg:mt-4 lg:mb-3">
          <PopoverTrigger
            ref={nameRef}
            className={cn("group mr-auto -ml-2.5 inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-base font-semibold whitespace-nowrap text-earth-900 tabular-nums transition-colors hover:bg-earth-100 data-[state=open]:bg-earth-100 lg:min-h-10", FOCUS)}
          >
            <span aria-live="polite">{fmtDateStr(`${month}-01`, "MMMM yyyy", locale)}</span>
            <span className="sr-only">{t("chooseMonth")}</span>
            <ChevronDown className="h-4 w-4 text-earth-600 transition-transform group-data-[state=open]:rotate-180" aria-hidden />
          </PopoverTrigger>
          {month < thisMonth && <Button variant="outline" onClick={() => go(thisMonth)} className={cn(PILL_BUTTON, "px-3.5")}>{t("thisMonth")}</Button>}
          <button type="button" aria-label={t("prevMonth")} onClick={() => go(shiftMonth(month, -1))} className={ICON_BUTTON}>
            <ChevronLeft className="h-5 w-5" aria-hidden />
          </button>
          <button type="button" aria-label={t("nextMonth")} disabled={month >= thisMonth} onClick={() => go(shiftMonth(month, 1))} className={cn(ICON_BUTTON, OFF)}>
            <ChevronRight className="h-5 w-5" aria-hidden />
          </button>
        </div>
      </PopoverAnchor>
      <PopoverContent align="start" collisionPadding={16} aria-label={t("chooseMonth")} className="w-[calc(100vw-32px)] max-w-84 rounded-[18px] border-earth-200 bg-white p-2 text-earth-900 tabular-nums">
        <div className="flex items-center justify-between">
          <button type="button" aria-label={t("prevYear")} onClick={() => setYear(year - 1)} className={ICON_BUTTON}>
            <ChevronLeft className="h-5 w-5" aria-hidden />
          </button>
          <p aria-live="polite" className="text-sm font-semibold">{fmtDateStr(`${year}-01-01`, "yyyy", locale)}</p>
          <button type="button" aria-label={t("nextYear")} disabled={year >= Number(thisMonth.slice(0, 4))} onClick={() => setYear(year + 1)} className={cn(ICON_BUTTON, OFF)}>
            <ChevronRight className="h-5 w-5" aria-hidden />
          </button>
        </div>
        <div className="mt-1 grid grid-cols-3 gap-1">
          {Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`).map((option) => (
            <button
              key={option}
              type="button"
              aria-label={fmtDateStr(`${option}-01`, "MMMM yyyy", locale)}
              aria-pressed={option === month}
              disabled={option > thisMonth}
              onClick={() => {
                setOpen(false);
                onMonth(option);
              }}
              className={cn(
                "h-11 cursor-pointer rounded-[10px] text-sm transition-colors focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none focus-visible:ring-inset disabled:cursor-not-allowed disabled:text-earth-600 disabled:opacity-55",
                option === month ? "bg-brand text-white focus-visible:ring-white" : "enabled:hover:bg-earth-100",
              )}
            >
              {fmtDateStr(`${option}-01`, "MMM", locale)}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
