import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attentionItems, runTime, type AttentionCounts } from "./attention";

const healthy: AttentionCounts = {
  pendingHosts: 0,
  rejectedPayments: 0,
  blockingInvoices: 0,
  retriesExhausted: 0,
  blockedHosts: 0,
  staleDateChanges: 0,
  guestAiRequests: 0,
  cron: { ok: true, lastRun: "2026-11-17T17:01:00Z", lastStatus: "success" },
};

// 2026-11-18 10:00 Bangkok
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-18T03:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("attentionItems", () => {
  it("is empty when nothing needs an admin", () => {
    expect(attentionItems(healthy)).toEqual([]);
  });

  it("lists each problem with its count and where to settle it", () => {
    const items = attentionItems({ ...healthy, pendingHosts: 3, rejectedPayments: 2, blockingInvoices: 3, retriesExhausted: 1 });
    expect(items).toEqual([
      { key: "hosts", count: 3, label: "hosts to approve", href: "/admin/hosts?status=pending" },
      { key: "payments", count: 2, label: "rejected payments to settle", detail: "Last 30 days", href: "/admin/billing/rejected" },
      { key: "invoices", count: 3, label: "overdue invoices", href: "/admin/billing?status=overdue" },
      { key: "retries", count: 1, label: "billing retry failed", detail: "Last 30 days", href: "/admin/logs?event_type=BILLING_RETRY_EXHAUSTED" },
    ]);
  });

  it("flags blocked hosts, date changes left waiting and guest AI requests", () => {
    expect(attentionItems({ ...healthy, blockedHosts: 1, staleDateChanges: 3, guestAiRequests: 1 })).toEqual([
      { key: "blocked", count: 1, label: "host with bookings blocked", href: "/admin/hosts?status=blocked" },
      { key: "dateChanges", count: 3, label: "date changes waiting over 2 days", href: "/admin/bookings/date-changes" },
      { key: "guestAi", count: 1, label: "guest AI request to approve", href: "/admin/guest-ai" },
    ]);
  });

  it.each([
    [{ ok: false, lastRun: "2026-11-17T17:01:00Z", lastStatus: "failure" as const }, "Billing run failed", "Last tried today at 00:01", "cron_billing_failure"],
    [{ ok: false, lastRun: "2026-11-15T17:01:00Z", lastStatus: "success" as const }, "Billing run is late", "Last ran Nov 16, 2026, 00:01", "cron_billing_success"],
    [{ ok: false, lastRun: null, lastStatus: null }, "Billing has never run", undefined, "cron_billing_success"],
  ])("puts an unhealthy billing run first (%o → %s)", (cron, label, detail, event) => {
    const [first, second] = attentionItems({ ...healthy, pendingHosts: 1, cron });
    expect(first).toEqual({ key: "cron", count: null, label, ...(detail && { detail }), href: `/admin/logs?event_type=${event}` });
    expect(second).toMatchObject({ key: "hosts", label: "host to approve" });
  });
});

describe("runTime", () => {
  // 17:01 UTC on the 17th is already the 18th in Bangkok.
  it("says today by the Bangkok day, not the UTC one", () => {
    expect(runTime("2026-11-17T17:01:00Z")).toBe("today at 00:01");
    expect(runTime("2026-11-17T16:59:00Z")).toBe("Nov 17, 2026, 23:59");
  });
});
