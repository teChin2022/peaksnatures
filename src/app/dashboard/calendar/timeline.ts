import { addDays, differenceInCalendarDays, format, parseISO } from "date-fns";
import { billingTodayStr } from "@/lib/billing-dates";
import type { AvailabilityLookup } from "@/lib/booking-dates";

// The calendar's rules, on calendar days as yyyy-MM-dd strings. A span holds the nights slept:
// `to` is the check-out morning, when the house is free again.

export interface Span {
  from: string;
  to: string;
}

export const dayAfter = (day: string, days = 1) => format(addDays(parseISO(day), days), "yyyy-MM-dd");
export const nightCount = ({ from, to }: Span) => differenceInCalendarDays(parseISO(to), parseISO(from));
export const nightsOf = (span: Span) => Array.from({ length: nightCount(span) }, (_, i) => dayAfter(span.from, i));
export const overlaps = (a: Span, b: Span) => a.from < b.to && b.from < a.to;
export const covers = (outer: Span, inner: Span) => outer.from <= inner.from && inner.to <= outer.to;

/** The whole month (yyyy-MM) as a span. */
export function monthSpan(month: string): Span {
  const from = `${month}-01`;
  return { from, to: `${dayAfter(from, 31).slice(0, 7)}-01` };
}

interface Stay {
  id: string;
  check_in: string;
  check_out: string;
}

/**
 * A stay as it was lived: it ends the day the guest checked out, since the nights after that are sold again.
 * A guest who left on the day they came keeps one night, or the booking would vanish from the calendar.
 */
export function endWhenLeft<T extends Stay & { status: string; checked_out_at: string | null }>(stay: T): T {
  if (stay.status !== "completed" || !stay.checked_out_at) return stay;
  const left = billingTodayStr(new Date(stay.checked_out_at));
  const firstMorning = dayAfter(stay.check_in);
  const end = left > firstMorning ? left : firstMorning;
  return end < stay.check_out ? { ...stay, check_out: end } : stay;
}

/** Each stay with its line in the house's row: the first one nobody is on, so several units show side by side. */
export function stayLines<T extends Stay>(stays: T[]): (T & { line: number })[] {
  const ends: string[] = [];
  return [...stays]
    .sort((a, b) => a.check_in.localeCompare(b.check_in) || a.id.localeCompare(b.id))
    .map((stay) => {
      const free = ends.findIndex((end) => end <= stay.check_in);
      const line = free === -1 ? ends.length : free;
      ends[line] = stay.check_out;
      return { ...stay, line };
    });
}

/** The line for picked nights: the tapped one, else the first with nobody on it, else a new one below. */
export function freeLine(stays: (Stay & { line: number })[], span: Span, tapped: number): number {
  const taken = new Set(stays.filter((s) => overlaps(span, { from: s.check_in, to: s.check_out })).map((s) => s.line));
  if (!taken.has(tapped)) return tapped;
  let line = 0;
  while (taken.has(line)) line++;
  return line;
}

export interface BlockedDate {
  id: string;
  /** Null closes the whole homestay. */
  room_id: string | null;
  date: string;
  reason: string | null;
}

export interface BlockRun extends Span {
  roomId: string | null;
  reason: string | null;
}

/**
 * A house's blocked nights as unbroken runs with one reason. A night closed for the whole homestay counts as that
 * even when the house has its own block under it: unblocking the house alone would not open it.
 */
export function blockRuns(blocks: BlockedDate[], roomId: string): BlockRun[] {
  const byNight = new Map<string, BlockedDate>();
  for (const b of blocks) {
    if (b.room_id === null || (b.room_id === roomId && !byNight.has(b.date))) byNight.set(b.date, b);
  }
  const runs: BlockRun[] = [];
  for (const b of [...byNight.values()].sort((x, y) => x.date.localeCompare(y.date))) {
    const last = runs.at(-1);
    if (last && last.to === b.date && last.roomId === b.room_id && last.reason === b.reason) last.to = dayAfter(b.date);
    else runs.push({ roomId: b.room_id, reason: b.reason, from: b.date, to: dayAfter(b.date) });
  }
  return runs;
}

/**
 * What a night says for the whole homestay: how many units are free, "blocked" when the host closed every house,
 * or "full". Houses closed for booking don't count, and null means that is all of them.
 */
export function nightState(lookup: AvailabilityLookup, rooms: { is_active: boolean }[], night: string): number | "full" | "blocked" | null {
  const open = lookup.getBreakdown(night).filter((_, i) => rooms[i].is_active);
  if (open.length === 0) return null;
  const free = open.reduce((sum, house) => sum + house.free, 0);
  return free || (open.every((house) => house.blocked) ? "blocked" : "full");
}

/**
 * The nights picked in one house after a tap. A second night joins them into one stay when every night between is
 * free; a tap inside the stay starts again from that night, and tapping a lone night lets it go.
 */
export function pickNight(picked: Span | null, night: string, isFree: (night: string) => boolean): Span | null {
  const alone = { from: night, to: dayAfter(night) };
  if (!picked) return alone;
  if (picked.from <= night && night < picked.to) return nightCount(picked) === 1 ? null : alone;
  const joined = night < picked.from ? { from: night, to: picked.to } : { from: picked.from, to: alone.to };
  return nightsOf(joined).every(isFree) ? joined : alone;
}

/** The part of a guest's name that fits one night: "คุณสมชาย ใจดี" → "คุณสมชาย", "Mr. John Smith" → "John". */
export function shortName(name: string): string {
  const words = name.trim().split(/\s+/);
  const title = /^(คุณ|นาย|นาง|นางสาว|น\.ส\.|mr\.?|mrs\.?|ms\.?|miss)$/i.test(words[0]);
  return (title && words[1]) || words[0];
}
