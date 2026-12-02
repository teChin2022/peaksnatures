// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, string>) =>
    values?.min ? `${key}:${values.min}` : values?.amount ? `${key}:${values.months}:${values.amount}` : key,
  useLocale: () => "th",
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/billing", useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
// Motion's animations reject on unmount in happy-dom; render plain elements instead.
vi.mock("motion/react", async () => {
  const { createElement: h } = await import("react");
  const MOTION_PROPS = new Set(["initial", "animate", "exit", "transition", "layout", "whileHover", "whileTap", "variants"]);
  const plain = (tag: string) => (props: Record<string, unknown>) =>
    h(tag, Object.fromEntries(Object.entries(props).filter(([k]) => !MOTION_PROPS.has(k))));
  return {
    motion: new Proxy({}, { get: (_t, tag: string) => plain(tag) }),
    AnimatePresence: ({ children }: { children: unknown }) => children,
  };
});
vi.mock("next/link", () => ({
  default: ({ children, href }: { children: unknown; href: string }) => createElement("a", { href }, children as never),
}));

import BillingPage from "./page";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const billing = (over: Record<string, unknown>) => ({
  plan_type: "fixed_rate", plan_free_expires_at: null, plan_pending_type: null, plan_pending_effective_at: null,
  plan_pending_term_months: null, wallet_balance: 141, effective_commission_pct: 3, effective_quick_commission_pct: 1,
  effective_fixed_rate: 10, fixed_rate_term_months: null, fixed_rate_term_started_at: null, fixed_rate_term_ends_at: null,
  fixed_rate_term_tiers: [], platform_payment: null, invoices: [], recent_transactions: [], ...over,
});

let container: HTMLDivElement;
let root: Root;

async function render(data: Record<string, unknown>) {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => data }));
  await act(async () => root.render(createElement(BillingPage)));
  await act(async () => {});
}

const ctaFor = (planKey: string) =>
  [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("switchToPlan") && b.closest("div")?.textContent?.includes(`payHow_${planKey}`));

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

// The three cards listed the same features; Jordan met the ฿300 wallet rule only when refused.
describe("BillingPage: plan cards", () => {
  it("says how each plan is paid, with the wallet minimum on Commission", async () => {
    await render(billing({}));
    expect(container.textContent).toContain("payHow_free");
    expect(container.textContent).toContain("payHow_commission:300");
    expect(container.textContent).toContain("payHow_fixed_rate");
  });

  it("explains that the free plan can't be chosen, instead of a faded button", async () => {
    await render(billing({}));
    expect(container.textContent).toContain("freeNotAvailable");
  });

  it("does not push Commission as the main choice to a host whose wallet can't take it", async () => {
    await render(billing({ wallet_balance: 141 }));
    expect(ctaFor("commission")?.className).not.toContain("bg-brand");
    await act(async () => root.unmount());
    root = createRoot(container);
    await render(billing({ wallet_balance: 500 }));
    expect(ctaFor("commission")?.className).toContain("bg-brand");
  });
});

// The next charge used to appear only inside the term picker dialog.
describe("BillingPage: a running Fixed Rate term", () => {
  it("says what happens when the term ends", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-17T05:00:00Z"));
    await render(billing({ fixed_rate_term_months: 3, fixed_rate_term_started_at: "2026-09-01", fixed_rate_term_ends_at: "2026-11-30" }));
    vi.useRealTimers();
    expect(container.textContent).toContain("afterTerm");
  });

  // Matches the cron's lapsed-term bill: the same term again, or the shortest offered.
  it("quotes the term the cron will renew, not the monthly rate", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-17T05:00:00Z"));
    await render(billing({
      plan_type: "fixed_rate",
      effective_fixed_rate: 750,
      fixed_rate_term_tiers: [{ months: 3, discount_pct: 0 }, { months: 6, discount_pct: 5 }, { months: 9, discount_pct: 10 }],
      fixed_rate_term_months: 1, fixed_rate_term_started_at: "2026-11-01", fixed_rate_term_ends_at: "2026-11-30",
    }));
    vi.useRealTimers();
    expect(container.textContent).toContain("afterTerm:3:2,250");
  });
});

// 2026-12-02: an overdue invoice said "pay by {a date already gone}", and the term box above the
// pay box offered a new term, which the server refuses while an invoice is open (UNPAID_INVOICE).
describe("BillingPage: an open Fixed Rate invoice", () => {
  const LAPSED = { fixed_rate_term_months: 3, fixed_rate_term_started_at: "2026-09-01", fixed_rate_term_ends_at: "2026-11-30" };
  const invoice = (due_date: string) => ({
    id: "inv-1", amount: 4275, period_start: "2026-12-01", period_end: "2027-02-28", status: "pending", due_date,
    paid_at: null, term_months: 3, discount_pct: 5, slip_trans_ref: null, easyslip_verified: false,
  });
  const renewButton = () => [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("renewTerm"));
  const at = async (iso: string, data: Record<string, unknown>) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(iso));
    await render(billing(data));
  };

  afterEach(() => vi.useRealTimers());

  it("says an overdue invoice was due, instead of asking to pay by a date gone by", async () => {
    await at("2026-12-02T05:00:00Z", { ...LAPSED, invoices: [invoice("2026-12-01")] });
    expect(container.textContent).toContain("overdueConsequence");
    expect(container.textContent).not.toContain("payByConsequence");
  });

  it("keeps 'pay by' on its due date", async () => {
    await at("2026-12-01T05:00:00Z", { ...LAPSED, invoices: [invoice("2026-12-01")] });
    expect(container.textContent).toContain("payByConsequence");
    expect(container.textContent).not.toContain("overdueConsequence");
  });

  it("offers no new term while the invoice is open, only paying it", async () => {
    await at("2026-12-02T05:00:00Z", { ...LAPSED, invoices: [invoice("2026-12-01")] });
    expect(renewButton()).toBeUndefined();
    expect(container.textContent).not.toContain("termExpired");
    expect(container.textContent).toContain("payNow");
  });

  it("does not promise a renewal 'unless you choose a new term' while an invoice is open", async () => {
    await at("2026-12-02T05:00:00Z", {
      fixed_rate_term_months: 3, fixed_rate_term_started_at: "2026-10-01", fixed_rate_term_ends_at: "2026-12-31",
      invoices: [invoice("2026-12-05")],
    });
    expect(container.textContent).not.toContain("afterTerm");
    expect(renewButton()).toBeUndefined();
  });

  it("still offers a new term once nothing is owed", async () => {
    await at("2026-12-02T05:00:00Z", { ...LAPSED, invoices: [] });
    expect(container.textContent).toContain("termExpired");
    expect(renewButton()).toBeDefined();
  });
});
