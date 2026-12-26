"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { fmtNetTHB } from "@/lib/format-currency";

export interface MonthBar {
  /** Unique per month. */
  key: string;
  /** Under the bar: "Dec" */
  short: string;
  /** In the tooltip and for screen readers: "Dec 2026" */
  full: string;
  value: number;
  /** What the figure is made of, one line each under it in the tooltip. */
  lines?: string[];
}

/** Forest at 65%, mixed rather than see-through: the gridlines run behind the bars. */
const PAST = "bg-[color-mix(in_srgb,var(--color-brand)_65%,white)]";

/** Round gridlines from 0 up to the tallest bar: the largest 1, 2 or 5 step that fits at least twice. */
export function axisTicks(max: number): number[] {
  if (max < 2) return [0];
  const ten = 10 ** Math.floor(Math.log10(max / 2));
  const step = [5, 2, 1].map((n) => n * ten).find((s) => s <= max / 2)!;
  return Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step);
}

/** Twelve months of money, oldest first, this month last. Fills its box: the caller sets the height. */
export function MonthBarChart({
  months,
  label,
  formatTick,
  axisWidth,
  className,
  barClassName,
  thinLabels,
  roundTop,
}: {
  months: MonthBar[];
  /** What the chart shows, and that the arrow keys read it month by month. */
  label: string;
  formatTick: (value: number) => string;
  /** Room for the widest gridline label, in px. */
  axisWidth: number;
  className?: string;
  barClassName?: string;
  /** Hides every second month name where twelve do not fit, e.g. "max-md:hidden". */
  thinLabels: string;
  /** Ends the axis on a gridline above the tallest bar, instead of at the bar. */
  roundTop?: boolean;
}) {
  const [active, setActive] = useState<number | null>(null);
  const last = months.length - 1;
  const max = Math.max(0, ...months.map((m) => m.value));
  const ticks = axisTicks(max);
  if (roundTop && ticks.length > 1 && ticks.at(-1)! < max) ticks.push(ticks.length * ticks[1]);
  const top = roundTop ? Math.max(max, ticks.at(-1)!) : max;
  // A month can net below zero when refunds outrun income: no bar, the tooltip has the figure.
  const pct = (n: number) => (top > 0 ? Math.max(0, (n / top) * 100) : 0);
  const shown = active === null ? null : months[active];

  return (
    <div
      role="group"
      tabIndex={0}
      aria-label={label}
      // A finger lifting also "leaves": keep a tapped month on screen.
      onPointerLeave={(e) => e.pointerType !== "touch" && setActive(null)}
      onBlur={() => setActive(null)}
      onKeyDown={(e) => {
        const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
        if (!step) return;
        e.preventDefault();
        setActive((i) => (i === null ? last : Math.min(last, Math.max(0, i + step))));
      }}
      className={cn("relative rounded pb-[22px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand", className)}
      style={{ paddingLeft: axisWidth }}
    >
      {/* Absolute, so the plot fills whatever height the box is given. */}
      <div className="absolute inset-0 bottom-[22px]" style={{ left: axisWidth }}>
        {ticks.map((v) => (
          <div key={v} aria-hidden className={cn("absolute inset-x-0 border-t", v === 0 ? "border-earth-200" : "border-earth-100")} style={{ bottom: `${pct(v)}%` }}>
            <span className="absolute -top-[9px] right-full mr-2 text-xs leading-[18px] tabular-nums text-earth-600">{formatTick(v)}</span>
          </div>
        ))}
        <div className="relative grid h-full grid-cols-12" aria-hidden>
          {months.map((m, i) => (
            <div
              key={m.key}
              data-month={m.key}
              className="relative flex items-end justify-center"
              onPointerEnter={() => setActive(i)}
              onPointerDown={() => setActive(i)}
            >
              <div
                className={cn("w-[62%] max-w-6 rounded-t", active === i ? "bg-brand-700" : i === last ? "bg-brand" : PAST, barClassName)}
                style={{ height: `${pct(m.value)}%` }}
              />
              {/* Counted back from this month, so this month always keeps its name. */}
              <span
                className={cn(
                  "absolute top-full left-1/2 mt-1 -translate-x-1/2 text-xs leading-[18px] whitespace-nowrap text-earth-600",
                  i === last && "font-semibold text-earth-900",
                  (last - i) % 2 === 1 && thinLabels,
                )}
              >
                {m.short}
              </span>
            </div>
          ))}
        </div>
        {shown && active !== null && (
          <div
            className={cn(
              "pointer-events-none absolute z-10 -translate-x-1/2 rounded-lg border border-earth-200 bg-white px-3 py-2 text-xs leading-normal text-earth-600 shadow-md",
              shown.lines ? "w-40" : "w-max",
            )}
            style={{ left: `clamp(48px, ${((active + 0.5) / months.length) * 100}%, calc(100% - ${shown.lines ? 80 : 48}px))`, bottom: `calc(${pct(shown.value)}% + 8px)` }}
          >
            <p>{shown.full}</p>
            <p className="text-sm font-semibold text-earth-900">{fmtNetTHB(shown.value)}</p>
            {shown.lines?.map((line) => <p key={line}>{line}</p>)}
          </div>
        )}
      </div>
      <p className="sr-only" aria-live="polite">
        {shown && `${shown.full}: ${fmtNetTHB(shown.value)}`}
      </p>
    </div>
  );
}
