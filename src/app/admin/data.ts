import { createServiceRoleClient } from "@/lib/supabase/server";
import { HOST_BLOCK_COLUMNS, type HostBlockRow } from "@/lib/billing";
import { billingToday, billingTodayStr, blockingInvoiceFilter } from "@/lib/billing-dates";
import { getCronHealth, type CronHealth } from "@/lib/cron-health";
import { EventType } from "@/lib/history-event-types";
import { blockedHostIds } from "@/lib/host-blocked";
import { readAll } from "@/lib/read-all";
import { ATTENTION_WINDOW_DAYS, attentionItems, type AttentionItem } from "./attention";
import { countUnsettledRejected } from "./billing/rejected/data";
import { countStaleDateChanges } from "./bookings/date-changes/data";
import { countGuestAiRequested } from "./guest-ai/data";
import { monthLabel } from "./revenue/data";

/** A failed read throws: as a zero it would tell the admin "All clear". A failed head count can come back as null with no error. */
function countOf({ count, error }: { count: number | null; error: unknown }): number {
  if (error || count == null) throw error ?? new Error("count failed");
  return count;
}

/** The dashboard's queue. Caller must have checked isAdmin. */
export async function getAttention(): Promise<{ items: AttentionItem[]; cron: CronHealth }> {
  const sc = createServiceRoleClient();
  const since = new Date(Date.now() - ATTENTION_WINDOW_DAYS * 86_400_000).toISOString();

  const [pendingHosts, blockingInvoices, retriesExhausted, rejectedPayments, staleDateChanges, guestAiRequests, blockedHosts, cron] =
    await Promise.all([
      sc.from("hosts").select("id", { count: "exact", head: true }).eq("status", "pending").then(countOf),
      sc.from("invoices").select("id", { count: "exact", head: true }).or(blockingInvoiceFilter()).then(countOf),
      sc
        .from("history_logs")
        .select("id", { count: "exact", head: true })
        .eq("event_type", EventType.BILLING_RETRY_EXHAUSTED)
        .gte("created_at", since)
        .then(countOf),
      // Settled ones (082) no longer need anyone.
      countUnsettledRejected(since),
      countStaleDateChanges(),
      countGuestAiRequested(),
      // Approved hosts only: a pending host has nothing bookable to block.
      sc
        .from("hosts")
        .select(`id, ${HOST_BLOCK_COLUMNS}`)
        .eq("status", "approved")
        .then(async ({ data, error }) => {
          if (error) throw error;
          return (await blockedHostIds((data ?? []) as (HostBlockRow & { id: string })[], sc)).size;
        }),
      getCronHealth(),
    ]);

  return {
    cron,
    items: attentionItems({
      pendingHosts,
      rejectedPayments,
      blockingInvoices,
      retriesExhausted,
      blockedHosts,
      staleDateChanges,
      guestAiRequests,
      cron,
    }),
  };
}

export interface BookingTotal {
  bookings: number;
  /** Before promo discounts, as get_admin_revenue_total sums it. */
  value: number;
}

export interface MonthSoFar {
  /** "December" */
  month: string;
  current: BookingTotal;
  /** The same days of last month. */
  previous: BookingTotal & { label: string };
  pendingBookings: number;
  newHosts: number;
  hosts: number;
  homestays: { id: string; name: string }[];
  homestayCount: number;
  allTime: BookingTotal;
}

/** The statuses get_admin_revenue_total counts, so this month and all time agree. */
const SOLD = ["confirmed", "completed"] as const;

const bangkokMidnight = (day: Date) => new Date(`${day.toISOString().slice(0, 10)}T00:00:00+07:00`).toISOString();

/** Bookings made this Bangkok month, against the same days of last month. Caller must have checked isAdmin. */
export async function getMonthSoFar(now: Date = new Date()): Promise<MonthSoFar> {
  const sc = createServiceRoleClient();
  const today = billingToday(now);
  const [y, m, d] = [today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()];
  const monthStart = new Date(Date.UTC(y, m, 1));
  const lastStart = new Date(Date.UTC(y, m - 1, 1));
  // Day 0 is the last day of the month before: on the 31st, a 30-day month compares in full.
  const lastDay = Math.min(d, new Date(Date.UTC(y, m, 0)).getUTCDate());

  const [rows, pendingBookings, soldBookings, allValue, hosts, newHosts, homestays] = await Promise.all([
    readAll<{ id: string; created_at: string; total_price: number; discount_amount: number | null }>((from, to) =>
      sc
        .from("bookings")
        .select("id, created_at, total_price, discount_amount")
        .in("status", SOLD)
        .gte("created_at", bangkokMidnight(lastStart))
        .order("id")
        .range(from, to),
    ),
    sc.from("bookings").select("id", { count: "exact", head: true }).eq("status", "pending").then(countOf),
    sc.from("bookings").select("id", { count: "exact", head: true }).in("status", SOLD).then(countOf),
    // Summed in SQL: fetching rows here was capped by PostgREST's row limit.
    sc.rpc("get_admin_revenue_total").then(({ data, error }) => {
      if (error) throw error;
      return Number(data ?? 0);
    }),
    sc.from("hosts").select("id", { count: "exact", head: true }).then(countOf),
    sc.from("hosts").select("id", { count: "exact", head: true }).gte("created_at", bangkokMidnight(monthStart)).then(countOf),
    // The names are the demand panel's homestay filter.
    sc.from("homestays").select("id, name", { count: "exact" }).order("name"),
  ]);

  const current = { bookings: 0, value: 0 };
  const previous = { bookings: 0, value: 0 };
  const monthKey = monthStart.toISOString().slice(0, 7);
  for (const b of rows) {
    const day = billingTodayStr(new Date(b.created_at));
    const total = day.startsWith(monthKey) ? current : Number(day.slice(8)) <= lastDay ? previous : null;
    if (!total) continue;
    total.bookings += 1;
    total.value += b.total_price + (b.discount_amount ?? 0);
  }

  return {
    month: monthLabel(monthKey, "long"),
    current,
    previous: { ...previous, label: `${monthLabel(lastStart.toISOString().slice(0, 7), "short")} 1${lastDay > 1 ? `–${lastDay}` : ""}` },
    pendingBookings,
    newHosts,
    hosts,
    homestays: (homestays.data ?? []) as { id: string; name: string }[],
    homestayCount: countOf(homestays),
    allTime: { bookings: soldBookings, value: allValue },
  };
}
