// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlatformBillingConfig } from "@/types/database";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

import type { AdminHostDetail } from "./data";
import { HostScreen } from "./host-screen";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const config = {
  commission_pct: 5,
  quick_commission_pct: 5,
  fixed_rate_amount: 900,
  fixed_rate_term_tiers: [{ months: 1, discount_pct: 0 }, { months: 3, discount_pct: 10 }],
} as PlatformBillingConfig;

const host = {
  id: "host-1", user_id: "user-1", name: "Wang", email: "wang@example.com", phone: "0800000101", status: "approved", is_verified: true,
  created_at: "2026-01-05T03:00:00Z", commission_pct_override: null, quick_commission_pct_override: null, fixed_rate_override: null,
  fixed_rate_term_months: null, fixed_rate_term_ends_at: null, plan_type: "commission", plan_free_expires_at: null,
  wallet_balance: 500, wallet_credit_limit: 0, wallet_negative_since: null,
} as AdminHostDetail["host"];

const detail = (over: Partial<AdminHostDetail["host"]> = {}): AdminHostDetail => ({
  host: { ...host, ...over },
  blocked: false,
  standing: { tone: "", title: "Wallet ฿500", note: "" },
  openInvoice: null,
  homestays: [{ id: "hs-1", name: "Cozy Villa", slug: "cozy-villa", is_active: true, guests: { tone: "ok", title: "Open", note: "" } }],
  staff: [],
  wallet: [{ id: "t-1", title: "Commission", note: "5%, Dao", amount: -45, balance_after: 500, status: "verified", created_at: "2026-12-26T03:00:00Z" }],
  invoices: [{ id: "i-1", amount: 900, period_start: "2026-11-01", period_end: "2026-11-30", status: "pending", due_date: "2026-11-01", paid_at: null, term_months: 1 }],
  bookings: [{ id: "b-1", guest_name: "Dao", check_in: "2026-12-30", check_out: "2027-01-02", total_price: 4500, status: "confirmed" }],
  logs: [{ id: "l-1", title: "Plan changed", done_by: "Mali, admin", created_at: "2026-12-26T03:00:00Z" }],
});

let root: Root;
let container: HTMLDivElement;
let answer: { ok: boolean; body: unknown };
const fetchMock = vi.fn();

const button = (name: string, scope: ParentNode = document.body) =>
  [...scope.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === name || b.textContent?.trim() === name);
const click = (el: Element | undefined | null) => {
  if (!el) throw new Error("nothing to click");
  return act(async () => (el as HTMLElement).click());
};
const type = (name: string, value: string) =>
  act(async () => {
    const input = container.querySelector<HTMLInputElement>(`input[name=${name}]`)!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
const submit = () =>
  act(async () => {
    container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
const sent = () => fetchMock.mock.calls.map(([url, init]) => [init.method, url, init.body && JSON.parse(init.body)]);
const render = (d = detail(), c: PlatformBillingConfig | null = config) =>
  act(async () => root.render(createElement(HostScreen, { detail: d, config: c, limits: { wallet: 50, invoices: 24, bookings: 2 } })));
const shown = () => container.querySelector('[aria-label="History"] [aria-pressed="true"]')!.textContent;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-27T05:00:00Z") });
  answer = { ok: true, body: {} };
  refresh.mockReset();
  toast.success.mockReset();
  toast.error.mockReset();
  fetchMock.mockReset().mockImplementation(async () => ({ ok: answer.ok, json: async () => answer.body }));
  vi.stubGlobal("fetch", fetchMock);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Host page: rates", () => {
  it("shows what the host really pays, and marks only a rate of their own", async () => {
    // Billing reads a stored 0 as "not set", so the page must not call it their rate.
    await render(detail({ commission_pct_override: 0, quick_commission_pct_override: 3 }));
    const rows = [...container.querySelectorAll("dl > div")].map((r) => r.textContent);
    expect(rows).toEqual(["Guest bookings5%", "Quick bookingsOwn rate3%", "Fixed Rate฿900 a month"]);
  });

  it("refuses 0 and sends nothing", async () => {
    await render();
    await click(button("Edit rates"));
    await type("commission_pct_override", "0");
    await submit();
    expect(container.textContent).toContain("Enter a number above 0, up to 100.");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends an empty field as the platform rate, then reads the page again", async () => {
    await render(detail({ quick_commission_pct_override: 3 }));
    await click(button("Edit rates"));
    await type("commission_pct_override", "4.5");
    await type("quick_commission_pct_override", "");
    await submit();
    expect(sent()).toEqual([
      ["PATCH", "/api/admin/hosts/host-1/rate-override", { commission_pct_override: 4.5, quick_commission_pct_override: null, fixed_rate_override: null }],
    ]);
    expect(toast.success).toHaveBeenCalledWith("Rates saved");
    expect(refresh).toHaveBeenCalledOnce();
    expect(container.querySelector("form")).toBeNull();
    expect(document.activeElement).toBe(button("Edit rates"));
  });
});

describe("Host page: wallet", () => {
  it("sends a deduction as a negative amount and previews the balance it leaves", async () => {
    answer.body = { new_balance: 300 };
    await render();
    await click(button("Adjust wallet"));
    await click(button("Deduct"));
    await type("amount", "200");
    expect(container.textContent).toContain("Balance ฿500 → ฿300");
    expect(button("Deduct from wallet")!.disabled).toBe(true); // still no reason

    await type("reason", "Refunded a cancelled booking");
    await submit();
    expect(sent()).toEqual([["POST", "/api/admin/hosts/host-1/wallet", { amount: -200, reason: "Refunded a cancelled booking" }]]);
    expect(toast.success).toHaveBeenCalledWith("Wallet is now ฿300");
  });

  it("keeps what was typed when the server refuses", async () => {
    answer = { ok: false, body: { error: "Amount is too large" } };
    await render();
    await click(button("Adjust wallet"));
    await type("amount", "200");
    await type("reason", "Goodwill");
    await submit();
    expect(toast.error).toHaveBeenCalledWith("Amount is too large");
    expect(container.querySelector<HTMLInputElement>("input[name=reason]")!.value).toBe("Goodwill");
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe("Host page: plan", () => {
  const pick = (value: string) => click(container.querySelector(`input[value="${value}"]`));

  it("needs a term for Fixed Rate, says what it costs, and shows the invoice it made", async () => {
    answer.body = { invoice_created: true, amount: 2575 };
    await render();
    await click(button("Change plan"));
    await pick("fixed_rate");
    expect(button("Save plan")!.disabled).toBe(true);

    await pick("3");
    // Dec 27 to 31 is 5 of 31 days of ฿900, then 3 months at 10% off.
    expect(container.querySelector("form dl")!.textContent).toBe("Dec 27–31, 5 of 31 days฿145Jan 1 – Mar 31, 2027฿2,430Recorded as paid฿2,575");
    await submit();
    expect(sent()).toEqual([["PATCH", "/api/admin/hosts/host-1/plan", { plan_type: "fixed_rate", plan_free_expires_at: null, term_months: 3 }]]);
    expect(toast.success).toHaveBeenCalledWith("Plan saved. ฿2,575 recorded as paid.");
    expect(shown()).toBe("Invoices");
  });

  it("mid-term, offers no new term and warns that leaving loses the rest", async () => {
    await render(detail({ plan_type: "fixed_rate", fixed_rate_term_months: 3, fixed_rate_term_ends_at: "2026-12-27" }));
    await click(button("Change plan"));
    expect(container.querySelector('input[name="term"]')).toBeNull();
    expect(container.textContent).toContain("keeps running to Dec 27, 2026. Nothing is billed.");
    await pick("commission");
    expect(container.textContent).toContain("The rest of the term, to Dec 27, 2026, is lost with no refund.");
  });

  // Nothing stops a ฿0 wallet being put on Commission here, and its one day starts at once.
  it.each([[0, true], [-50, true], [1, false]])("moving a host with ฿%i in the wallet to Commission warns: %s", async (wallet_balance, warns) => {
    await render(detail({ plan_type: "free", wallet_balance }));
    await click(button("Change plan"));
    const warning = "After that bookings stop, unless the wallet is topped up first.";
    expect(container.textContent).not.toContain(warning);
    await pick("commission");
    expect(container.textContent!.includes(warning)).toBe(warns);
  });

  it("does not warn about a move for a host already on Commission", async () => {
    await render(detail({ wallet_balance: 0 }));
    await click(button("Change plan"));
    expect(container.textContent).not.toContain("After that bookings stop");
  });

  it("sends a cleared Free end date as none", async () => {
    await render(detail({ plan_type: "free", plan_free_expires_at: "2027-01-31T00:00:00Z" }));
    await click(button("Change plan"));
    const date = container.querySelector<HTMLInputElement>('input[type="date"]')!;
    expect(date.value).toBe("2027-01-31");
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(date, "");
      date.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await submit();
    expect(sent()[0][2]).toEqual({ plan_type: "free", plan_free_expires_at: null });
  });

  it("cannot sell a term while the platform's prices are missing", async () => {
    await render(detail(), null);
    await click(button("Change plan"));
    await pick("fixed_rate");
    expect(container.textContent).toContain("Couldn't load the terms.");
    expect(button("Save plan")!.disabled).toBe(true);
  });
});

describe("Host page: verified badge", () => {
  it("asks before removing what guests see, and only then calls the route", async () => {
    answer.body = { is_verified: false };
    await render();
    await click(button("Remove verified badge"));
    expect(fetchMock).not.toHaveBeenCalled();
    await click(button("Remove badge"));
    expect(sent()).toEqual([["PATCH", "/api/admin/hosts/host-1/verify", undefined]]);
    expect(toast.success).toHaveBeenCalledWith("Verified badge removed");
  });
});

describe("Host page: history", () => {
  it.each([["commission", "Wallet"], ["fixed_rate", "Invoices"], ["free", "Bookings"]])("opens a %s host on %s", async (plan_type, tab) => {
    await render(detail({ plan_type }));
    expect(shown()).toBe(tab);
  });

  it("says when a list is cut off, and only then", async () => {
    const d = detail();
    await render({ ...d, bookings: [d.bookings[0], { ...d.bookings[0], id: "b-2" }] });
    expect(container.textContent).not.toContain("Only the latest");
    await click(button("Bookings"));
    expect(container.textContent).toContain("Only the latest 2 are shown.");
  });

  it("calls an unpaid invoice past its due date overdue, and links to this host's logs", async () => {
    await render();
    await click(button("Invoices"));
    expect(container.querySelector('[aria-label="History"]')!.textContent).toContain("Overdue");
    await click(button("Activity"));
    expect(container.textContent).toContain("Mali, admin");
    expect(container.querySelector('a[href="/admin/logs?host_id=host-1"]')).not.toBeNull();
  });
});

describe("Host page: someone waiting for approval", () => {
  it("has nothing to edit yet", async () => {
    await render(detail({ status: "pending", plan_type: "free", wallet_balance: 0 }));
    for (const name of ["Change plan", "Edit rates", "Adjust wallet", "Remove verified badge"]) expect(button(name)).toBeUndefined();
  });
});
