import { billingToday } from "@/lib/billing-dates";
import { GRACE_PERIOD_DAYS } from "@/lib/plan-expiry";

/**
 * Every date the daily billing cron works from, derived once from one instant.
 *
 * Split out of route.ts so the arithmetic is testable on its own: the route
 * needs a service-role client, notifications and the whole Supabase surface
 * mocked before it will run, which is why these dates went unexercised
 * for as long as they did.
 *
 * All of them are anchored to `billingToday()` — the Bangkok calendar — not to
 * `now.getUTC*()`. vercel.json runs this at `1 17 * * *` UTC, which is 00:01
 * the next day in Bangkok, where UTC still reads the day before: off
 * `now.getUTC*()` every window, both invoice periods and the monthly trigger
 * would be a day behind. Anchoring to the billing calendar makes the schedule a
 * scheduling decision.
 */
export interface CronBillingDates {
  /** UTC-midnight Date on the Bangkok calendar. The anchor for everything else. */
  todayDate: Date;
  today: string;
  tomorrow: string;
  yesterday: string;
  /** Free hosts to tell something, by last free day: [freeStoppedDay, in3DaysNext). See ./free-plan. */
  in3Days: string;
  in3DaysNext: string;
  /** Fixed-rate term pre-expiry window: [in7Days, in7DaysNext). */
  in7Days: string;
  in7DaysNext: string;
  /** The last free day of the Free hosts whose bookings stop today. */
  freeStoppedDay: string;
  /** Invoices due in 2 days get the "pay now" warning. */
  dueWarnDay: string;
  /** due_date for an invoice raised today. */
  dueInFiveDays: string;
  isFirstOfMonth: boolean;
  /** 1st of the current month — monthly invoice period_start. */
  monthStart: string;
  /** Last day of the current month — monthly invoice period_end. */
  monthEnd: string;
  /** 1st of the current month — monthly invoice due_date. */
  monthDueDate: string;
  /**
   * due_date for a lapsed term billed today: the 1st itself on the 1st, so an
   * unpaid host is blocked from 00:00 on the 2nd; five days out on any later
   * day, so a host who just settled an old bill is not blocked again at once.
   */
  lapsedTermDueDate: string;
}

/** `base` shifted by whole days, as YYYY-MM-DD. */
function dayStr(base: Date, offset: number): string {
  return new Date(
    Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate() + offset),
  )
    .toISOString()
    .split("T")[0];
}

/** A fixed day-of-month in `base`'s month, shifted by whole months. */
function monthDayStr(base: Date, monthOffset: number, day: number): string {
  return new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + monthOffset, day))
    .toISOString()
    .split("T")[0];
}

export function cronBillingDates(now: Date = new Date()): CronBillingDates {
  const todayDate = billingToday(now);
  const isFirstOfMonth = todayDate.getUTCDate() === 1;

  return {
    todayDate,
    today: dayStr(todayDate, 0),
    tomorrow: dayStr(todayDate, 1),
    yesterday: dayStr(todayDate, -1),
    in3Days: dayStr(todayDate, 3),
    in3DaysNext: dayStr(todayDate, 4),
    in7Days: dayStr(todayDate, 7),
    in7DaysNext: dayStr(todayDate, 8),
    freeStoppedDay: dayStr(todayDate, -(GRACE_PERIOD_DAYS + 1)),
    dueWarnDay: dayStr(todayDate, 2),
    dueInFiveDays: dayStr(todayDate, 5),
    isFirstOfMonth,
    monthStart: monthDayStr(todayDate, 0, 1),
    // Day 0 of next month is the last day of this one.
    monthEnd: monthDayStr(todayDate, 1, 0),
    monthDueDate: monthDayStr(todayDate, 0, 1),
    lapsedTermDueDate: dayStr(todayDate, isFirstOfMonth ? 0 : 5),
  };
}
