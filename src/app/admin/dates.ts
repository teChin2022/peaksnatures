import { BILLING_TIME_ZONE, billingTodayStr } from "@/lib/billing-dates";
import { fmtDateStr } from "@/lib/format-date";

/** Dates as the admin host and homestay pages write them: Bangkok days, and the year only when it is not this one. */

const thisYear = (d: string) => d.slice(0, 4) === billingTodayStr().slice(0, 4);
const monthDay = (d: string) => fmtDateStr(d, "MMM d", "en");
const clock = new Intl.DateTimeFormat("en-GB", { timeZone: BILLING_TIME_ZONE, hour: "2-digit", minute: "2-digit" });

/** The Bangkok calendar day of a timestamp. */
export const dayOf = (iso: string) => billingTodayStr(new Date(iso));
/** "Dec 1, 2026" */
export const fullDay = (d: string) => fmtDateStr(d, "MMM d, yyyy", "en");
/** "Dec 1" */
export const shortDay = (d: string) => (thisYear(d) ? monthDay(d) : fullDay(d));
/** "Dec 26, 18:31"; an earlier year shows its date alone. */
export function stamp(iso: string): string {
  const d = dayOf(iso);
  return thisYear(d) ? `${monthDay(d)}, ${clock.format(new Date(iso))}` : fullDay(d);
}
/** "today, 09:12", "yesterday, 18:40", then as `stamp`. */
export function sinceWhen(iso: string): string {
  const ago = (Date.parse(billingTodayStr()) - Date.parse(dayOf(iso))) / 86_400_000;
  return ago === 0 || ago === 1 ? `${ago ? "yesterday" : "today"}, ${clock.format(new Date(iso))}` : stamp(iso);
}
/** A stay: "Dec 28–30", or "Dec 31 – Jan 2, 2027" across two months. */
export const stay = (from: string, to: string) =>
  from === to ? shortDay(from) : from.slice(0, 7) === to.slice(0, 7)
    ? `${monthDay(from)}–${Number(to.slice(8))}${thisYear(to) ? "" : `, ${to.slice(0, 4)}`}`
    : `${shortDay(from)} – ${shortDay(to)}`;
/** What an invoice covers, always with its year: "Sep 21 – Nov 30, 2026". */
export const period = (from: string, to: string) =>
  `${from.slice(0, 4) === to.slice(0, 4) ? monthDay(from) : fullDay(from)} – ${fullDay(to)}`;
