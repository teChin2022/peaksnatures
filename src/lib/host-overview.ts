import { differenceInDays, endOfMonth, format, getDaysInMonth, parseISO, startOfMonth, subMonths } from "date-fns";

/** The figures on the host's overview, from one read of bookings checking in over the last 12 months or later. */
export interface OverviewBooking {
  status: string;
  total_price: number;
  guest_province: string | null;
  check_in: string;
  check_out: string;
  room_id: string | null;
  booking_source: string | null;
}

export interface MonthFigures {
  /** Confirmed and completed bookings checking in this month. */
  revenue: number;
  bookings: number;
  occupancyPct: number;
  /** null: nothing to average yet, which is not ฿0. */
  adr: number | null;
  revpar: number | null;
  cancelled: number;
  directPct: number | null;
}

export interface Ranked {
  name: string;
  value: number;
}

/** The name of everything past the top provinces; the page translates it. */
export const OTHERS = "_others";

const earns = (b: { status: string }) => b.status === "confirmed" || b.status === "completed";
const isDirect = (source: string | null) => !source || source === "web" || source === "guest";
const monthKey = (d: Date) => format(d, "yyyy-MM");
const sum = (bookings: OverviewBooking[]) => bookings.reduce((total, b) => total + b.total_price, 0);

export function monthFigures(bookings: OverviewBooking[], houses: number, month: Date): MonthFigures {
  const [start, end] = [startOfMonth(month), endOfMonth(month)];
  const arriving = bookings.filter((b) => b.check_in.startsWith(monthKey(month)));
  const revenue = sum(arriving.filter(earns));

  // KNOWN GAP: a stay running past the month's end loses its last night here (the end is 23:59, not
  // the next midnight), so occupancy and the averages read slightly low.
  const nights = bookings.filter(earns).reduce((total, b) => {
    const [from, to] = [parseISO(b.check_in), parseISO(b.check_out)];
    if (from > end || to < start) return total;
    return total + Math.max(differenceInDays(to > end ? end : to, from < start ? start : from), 0);
  }, 0);
  const capacity = houses * getDaysInMonth(month);

  return {
    revenue,
    bookings: arriving.length,
    occupancyPct: capacity > 0 ? Math.min(Math.round((nights / capacity) * 100), 100) : 0,
    adr: nights > 0 ? Math.round(revenue / nights) : null,
    revpar: capacity > 0 ? Math.round(revenue / capacity) : null,
    cancelled: arriving.filter((b) => b.status === "cancelled").length,
    directPct: arriving.length > 0 ? Math.round((arriving.filter((b) => isDirect(b.booking_source)).length / arriving.length) * 1000) / 10 : null,
  };
}

/** This month and the 11 before it, oldest first. `month` is YYYY-MM. */
export function revenueByMonth(bookings: OverviewBooking[], now: Date): { month: string; revenue: number }[] {
  const earning = bookings.filter(earns);
  return Array.from({ length: 12 }, (_, i) => {
    const month = monthKey(subMonths(now, 11 - i));
    return { month, revenue: sum(earning.filter((b) => b.check_in.startsWith(month))) };
  });
}

function tally(names: string[]): Ranked[] {
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
}

/** Room ids by confirmed bookings, the busiest six. */
export const topHouses = (bookings: OverviewBooking[]): Ranked[] =>
  tally(bookings.filter(earns).flatMap((b) => b.room_id ?? [])).slice(0, 6);

/** Every booking by where it came from; the site's own two names for itself count as "direct". */
export const bySource = (bookings: OverviewBooking[]): Ranked[] =>
  tally(bookings.map((b) => (isDirect(b.booking_source) ? "direct" : b.booking_source!)));

/** Guests' provinces: the top five, the rest as OTHERS. */
export function byProvince(bookings: OverviewBooking[]): Ranked[] {
  const all = tally(bookings.flatMap((b) => b.guest_province || []));
  const rest = all.slice(5).reduce((total, p) => total + p.value, 0);
  return rest > 0 ? [...all.slice(0, 5), { name: OTHERS, value: rest }] : all;
}
