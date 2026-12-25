"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { fmtNetTHB, fmtTHB } from "@/lib/format-currency";

export interface IncomeBar {
  /** "Dec" */
  short: string;
  /** "Dec 2026" */
  full: string;
  income: number;
  commission: number;
  refunds: number;
  fixedRate: number;
}

/** Forest at 65%, mixed rather than see-through: the gridlines run behind the bars. */
const PAST = "bg-[color-mix(in_srgb,var(--color-brand)_65%,white)]";

const compact = new Intl.NumberFormat("en-US", { notation: "compact" });

/** Round gridlines from 0 up to the tallest bar: the largest 1, 2 or 5 step that fits at least twice. */
export function axisTicks(max: number): number[] {
  if (max < 2) return [0];
  const ten = 10 ** Math.floor(Math.log10(max / 2));
  const step = [5, 2, 1].map((n) => n * ten).find((s) => s <= max / 2)!;
  return Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step);
}

/** Twelve months of platform income, oldest first. The Revenue page has the same months as a table. */
export function IncomeChart({ months }: { months: IncomeBar[] }) {
  const [active, setActive] = useState<number | null>(null);
  const last = months.length - 1;
  const max = Math.max(0, ...months.map((m) => m.income));
  // A month can net below zero when refunds outrun income: no bar, the tooltip has the figure.
  const pct = (n: number) => (max > 0 ? Math.max(0, (n / max) * 100) : 0);
  const shown = active === null ? null : months[active];
  const name = (i: number) => `${months[i].full}${i === last ? " so far" : ""}`;

  return (
    <div
      role="group"
      tabIndex={0}
      aria-label="Income by month. Use the left and right arrow keys to read each month; the Revenue page has them as a table."
      // A finger lifting also "leaves": keep a tapped month on screen.
      onPointerLeave={(e) => e.pointerType !== "touch" && setActive(null)}
      onBlur={() => setActive(null)}
      onKeyDown={(e) => {
        const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
        if (!step) return;
        e.preventDefault();
        setActive((i) => (i === null ? last : Math.min(last, Math.max(0, i + step))));
      }}
      className="relative mt-5 min-h-[148px] flex-1 rounded pb-[22px] pl-8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
    >
      {/* Absolute inside the stretched card, so the plot fills whatever height the queue beside it needs. */}
      <div className="absolute inset-0 bottom-[22px] left-8">
        {axisTicks(max).map((v) => (
          <div key={v} aria-hidden className={cn("absolute inset-x-0 border-t", v === 0 ? "border-earth-200" : "border-earth-100")} style={{ bottom: `${pct(v)}%` }}>
            <span className="absolute -top-[9px] right-full mr-2 text-xs leading-[18px] tabular-nums text-earth-600">{compact.format(v)}</span>
          </div>
        ))}
        <div className="relative grid h-full grid-cols-12" aria-hidden>
          {months.map((m, i) => (
            <div
              key={m.full}
              data-month={m.full}
              className="relative flex items-end justify-center"
              onPointerEnter={() => setActive(i)}
              onPointerDown={() => setActive(i)}
            >
              <div
                className={cn("w-[62%] max-w-6 rounded-t", active === i ? "bg-brand-700" : i === last ? "bg-brand" : PAST)}
                style={{ height: `${pct(m.income)}%` }}
              />
              {/* Below xl twelve names do not fit: every second one, counted back from this month. */}
              <span
                className={cn(
                  "absolute top-full left-1/2 mt-1 -translate-x-1/2 text-xs leading-[18px] text-earth-600",
                  i === last && "font-semibold text-earth-900",
                  (last - i) % 2 === 1 && "max-xl:hidden",
                )}
              >
                {m.short}
              </span>
            </div>
          ))}
        </div>
        {shown && active !== null && (
          <div
            className="pointer-events-none absolute z-10 w-40 -translate-x-1/2 rounded-lg border border-earth-200 bg-white px-3 py-2 text-xs leading-normal text-earth-600 shadow-md"
            style={{ left: `clamp(48px, ${((active + 0.5) / months.length) * 100}%, calc(100% - 80px))`, bottom: `calc(${pct(shown.income)}% + 8px)` }}
          >
            <p>{name(active)}</p>
            <p className="text-sm font-semibold text-earth-900">{fmtNetTHB(shown.income)}</p>
            <p>Commission {fmtTHB(shown.commission)}</p>
            {shown.refunds > 0 && <p>Refunds −{fmtTHB(shown.refunds)}</p>}
            <p>Fixed Rate {fmtTHB(shown.fixedRate)}</p>
          </div>
        )}
      </div>
      <p className="sr-only" aria-live="polite">
        {shown && active !== null && `${name(active)}: ${fmtNetTHB(shown.income)}`}
      </p>
    </div>
  );
}
