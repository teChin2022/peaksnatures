import { format, parseISO } from "date-fns";
import { th as thLocale } from "date-fns/locale";

/**
 * Format a Date with locale support.
 * Thai locale uses Buddhist Era year (CE + 543).
 */
export function fmtDate(d: Date, pattern: string, locale: string): string {
  const opts = locale === "th" ? { locale: thLocale } : undefined;
  const formatted = format(d, pattern, opts);
  if (locale === "th") {
    const ceYear = d.getFullYear();
    const beYear = ceYear + 543;
    return formatted.replace(String(ceYear), String(beYear));
  }
  return formatted;
}

/**
 * Parse an ISO date string and format it with locale support.
 * Convenience wrapper around fmtDate for raw date strings like "2026-02-15".
 */
export function fmtDateStr(dateStr: string, pattern: string, locale: string): string {
  return fmtDate(parseISO(dateStr), pattern, locale);
}

/** A stay's dates, short: "28–30 Dec", or "31 Dec–2 Jan" across two months. */
export function fmtStay(checkIn: string, checkOut: string, locale: string): string {
  const sameMonth = checkIn.slice(0, 7) === checkOut.slice(0, 7);
  return `${fmtDateStr(checkIn, sameMonth ? "d" : "d MMM", locale)}–${fmtDateStr(checkOut, "d MMM", locale)}`;
}

/** A date range with its year, naming the month and year once when both ends share them: "1 Jun – 30 Sep 2027". */
export function fmtRange(start: string, end: string, locale: string): string {
  const pattern = start.slice(0, 4) !== end.slice(0, 4) ? "d MMM yyyy" : start.slice(0, 7) !== end.slice(0, 7) ? "d MMM" : "d";
  return `${fmtDateStr(start, pattern, locale)} – ${fmtDateStr(end, "d MMM yyyy", locale)}`;
}

const BANGKOK_TIME = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Bangkok",
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/**
 * A timestamp as Bangkok wall time, for server-rendered pages: the server runs
 * in UTC on Vercel, so fmtDate (process time zone) would be 7 hours early.
 */
export function fmtBangkokTime(iso: string): string {
  return BANGKOK_TIME.format(new Date(iso));
}
