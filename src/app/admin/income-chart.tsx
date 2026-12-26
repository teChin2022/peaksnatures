"use client";

import { MonthBarChart } from "@/components/month-bar-chart";
import { fmtTHB } from "@/lib/format-currency";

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

const compact = new Intl.NumberFormat("en-US", { notation: "compact" });

/** Twelve months of platform income, oldest first. The Revenue page has the same months as a table. */
export function IncomeChart({ months }: { months: IncomeBar[] }) {
  return (
    <MonthBarChart
      label="Income by month. Use the left and right arrow keys to read each month; the Revenue page has them as a table."
      months={months.map((m, i) => ({
        key: m.full,
        short: m.short,
        full: `${m.full}${i === months.length - 1 ? " so far" : ""}`,
        value: m.income,
        lines: [
          `Commission ${fmtTHB(m.commission)}`,
          ...(m.refunds > 0 ? [`Refunds −${fmtTHB(m.refunds)}`] : []),
          `Fixed Rate ${fmtTHB(m.fixedRate)}`,
        ],
      }))}
      formatTick={(v) => compact.format(v)}
      axisWidth={32}
      className="mt-5 min-h-[148px] flex-1"
      thinLabels="max-xl:hidden"
    />
  );
}
