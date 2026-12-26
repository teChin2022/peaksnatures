import { EventType } from "@/lib/history-event-types";
import { billingTodayStr } from "@/lib/billing-dates";
import { fmtBangkokTime } from "@/lib/format-date";
import type { CronHealth } from "@/lib/cron-health";

export const ATTENTION_WINDOW_DAYS = 30;
/** A guest's date-change request the host has left this long is worth a nudge. */
export const STALE_DATE_CHANGE_DAYS = 2;

export interface AttentionCounts {
  pendingHosts: number;
  rejectedPayments: number;
  blockingInvoices: number;
  retriesExhausted: number;
  blockedHosts: number;
  staleDateChanges: number;
  guestAiRequests: number;
  cron: CronHealth;
}

export interface AttentionItem {
  key: "cron" | "hosts" | "payments" | "invoices" | "retries" | "blocked" | "dateChanges" | "guestAi";
  /** Null for the billing run: it is a fault, not a pile of work. */
  count: number | null;
  /** Reads on from the count: "3" "hosts to approve". */
  label: string;
  detail?: string;
  href: string;
}

/** "today at 00:01", or "Dec 23, 2026, 00:01" for any other Bangkok day. */
export function runTime(iso: string, now: Date = new Date()): string {
  const at = fmtBangkokTime(iso);
  return billingTodayStr(new Date(iso)) === billingTodayStr(now) ? `today at ${at.slice(-5)}` : at;
}

function cronItem({ lastRun, lastStatus }: CronHealth): AttentionItem {
  const runs = (event: string) => `/admin/logs?event_type=${event}`;
  const row = { key: "cron", count: null, href: runs(EventType.BILLING_RUN_FINISHED) } as const;
  if (!lastRun) return { ...row, label: "Billing has never run" };
  return lastStatus === "failure"
    ? { ...row, href: runs(EventType.BILLING_RUN_FAILED), label: "Billing run failed", detail: `Last tried ${runTime(lastRun)}` }
    : { ...row, label: "Billing run is late", detail: `Last ran ${runTime(lastRun)}` };
}

/** What needs an admin's hand on the dashboard, each linking to where it is settled. A broken billing run comes first. */
export function attentionItems(c: AttentionCounts): AttentionItem[] {
  const recent = `Last ${ATTENTION_WINDOW_DAYS} days`;
  const work: (Omit<AttentionItem, "count" | "label"> & { count: number; one: string; many: string })[] = [
    { key: "hosts", count: c.pendingHosts, one: "host to approve", many: "hosts to approve", href: "/admin/hosts?status=pending" },
    {
      key: "payments",
      count: c.rejectedPayments,
      one: "rejected payment to settle",
      many: "rejected payments to settle",
      detail: recent,
      href: "/admin/billing/rejected",
    },
    { key: "invoices", count: c.blockingInvoices, one: "overdue invoice", many: "overdue invoices", href: "/admin/billing?status=overdue" },
    {
      key: "retries",
      count: c.retriesExhausted,
      one: "billing retry failed",
      many: "billing retries failed",
      detail: recent,
      href: `/admin/logs?event_type=${EventType.BILLING_RETRY_EXHAUSTED}`,
    },
    {
      key: "blocked",
      count: c.blockedHosts,
      one: "host with bookings blocked",
      many: "hosts with bookings blocked",
      href: "/admin/hosts?status=blocked",
    },
    {
      key: "dateChanges",
      count: c.staleDateChanges,
      one: `date change waiting over ${STALE_DATE_CHANGE_DAYS} days`,
      many: `date changes waiting over ${STALE_DATE_CHANGE_DAYS} days`,
      href: "/admin/bookings/date-changes",
    },
    {
      key: "guestAi",
      count: c.guestAiRequests,
      one: "guest AI request to approve",
      many: "guest AI requests to approve",
      href: "/admin/guest-ai",
    },
  ];
  return [
    ...(c.cron.ok ? [] : [cronItem(c.cron)]),
    ...work.filter((w) => w.count > 0).map(({ one, many, ...w }) => ({ ...w, label: w.count === 1 ? one : many })),
  ];
}
