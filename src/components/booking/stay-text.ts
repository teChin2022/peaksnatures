import type { DateRange } from "react-day-picker";
import { isSameMonth } from "date-fns";
import { fmtDate } from "@/lib/format-date";

/** A full stay in words: "24 – 25 ธ.ค. 2569", "Dec 24 – 25, 2026"; "" until both dates are picked. `year: false` drops the year. */
export function fmtStay(range: DateRange | undefined, nights: number, locale: string, { year = true } = {}): string {
  const { from, to } = range ?? {};
  if (!from || !to || nights < 1) return "";
  const one = isSameMonth(from, to);
  return locale === "th"
    ? `${fmtDate(from, one ? "d" : "d MMM", locale)} – ${fmtDate(to, year ? "d MMM yyyy" : "d MMM", locale)}`
    : `${fmtDate(from, "MMM d", locale)} – ${fmtDate(to, `${one ? "d" : "MMM d"}${year ? ", yyyy" : ""}`, locale)}`;
}
