// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, string>) => (values ? `${key}:${Object.values(values).join(",")}` : key),
  useLocale: () => "th",
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/wallet", useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("next/link", () => ({
  default: ({ children, href }: { children: unknown; href: string }) => createElement("a", { href }, children as never),
}));
// Motion's animations reject on unmount in happy-dom; render plain elements instead.
vi.mock("motion/react", async () => {
  const { createElement: h } = await import("react");
  const MOTION_PROPS = new Set(["initial", "animate", "exit", "transition", "layout", "whileHover", "whileTap", "variants"]);
  const plain = (tag: string) => (props: Record<string, unknown>) =>
    h(tag, Object.fromEntries(Object.entries(props).filter(([k]) => !MOTION_PROPS.has(k))));
  return { motion: new Proxy({}, { get: (_t, tag: string) => plain(tag) }), AnimatePresence: ({ children }: { children: unknown }) => children };
});

import WalletPage from "./page";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

/** `drawn` runs once the page has first drawn, when it starts loading. */
async function render(balance: number, drawn?: () => void) {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    drawn?.();
    const body = url.startsWith("/api/host/billing")
      ? { plan_type: "commission", wallet_balance: balance, effective_commission_pct: 3, effective_quick_commission_pct: 1, platform_payment: { promptpay_id: "0812345678", bank_account_name: "Peaksnature", payment_display: "qr" }, invoices: [] }
      : url.startsWith("/api/host/wallet/transactions") ? { transactions: [], total: 0 }
      : url.startsWith("/api/host/wallet/topup") ? { success: true, new_balance: balance + 500 } : { invoices: [] };
    return { ok: true, json: async () => body };
  }));
  await act(async () => root.render(createElement(WalletPage)));
  await act(async () => {});
}

const qr = () => container.querySelector("svg");
const amountButton = (n: string) => [...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === `฿${n}`)!;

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

describe("WalletPage: top-up", () => {
  // A QR for ฿0 invited a hand-typed amount that the upload then refused.
  it("shows the PromptPay QR only once an amount is chosen", async () => {
    await render(141);
    expect(container.textContent).not.toContain("scanToPay");
    await act(async () => amountButton("500").click());
    expect(container.textContent).toContain("scanToPay");
    expect(amountButton("500").getAttribute("aria-pressed")).toBe("true");
  });

  it("says when one top-up can't cover what is owed", async () => {
    await render(-1400);
    expect(container.textContent).toContain("threshold_negative:300,1,700");
    expect(container.textContent).toContain("threshold_multiple:1,500");
  });

  it("does not mention several top-ups when one is enough", async () => {
    await render(141);
    expect(container.textContent).not.toContain("threshold_multiple");
  });
});

// The billing page's "see all" links to ?tab=invoices.
describe("WalletPage: the tab it opens on", () => {
  afterEach(() => window.history.replaceState(null, "", "/"));

  it.each([["/dashboard/wallet", "transactions"], ["/dashboard/wallet?tab=invoices", "invoices"]])("%s opens %s", async (url, tab) => {
    window.history.replaceState(null, "", url);
    await render(500);
    expect(container.textContent).toContain(tab === "invoices" ? "noInvoices" : "noTransactions");
    expect(container.textContent).not.toContain(tab === "invoices" ? "noTransactions" : "noInvoices");
  });

  // Next changes the address after the page has first drawn; read then, the link opened the other tab.
  it("opens the linked tab when the address arrives after the first draw, and still switches", async () => {
    await render(500, () => window.history.replaceState(null, "", "/dashboard/wallet?tab=invoices"));
    expect(container.textContent).toContain("noInvoices");
    await act(async () => [...container.querySelectorAll("button")].find((b) => b.textContent === "transactions")!.click());
    expect(container.textContent).toContain("noTransactions");
  });
});

describe("WalletPage: a top-up that goes through", () => {
  // The dashboard shell re-checks its "bookings paused" banner on this; a top-up left it up until a reload.
  it("tells the dashboard shell, so a wallet-blocked banner goes", async () => {
    await render(-400);
    const heard = vi.fn();
    window.addEventListener("host:plan-changed", heard);
    await act(async () => amountButton("500").click());
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, "files", { value: [new File(["x"], "slip.jpg", { type: "image/jpeg" })] });
    await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
    await act(async () => container.querySelector("form")!.requestSubmit());
    await act(async () => {});
    expect(vi.mocked(fetch)).toHaveBeenCalledWith("/api/host/wallet/topup", expect.objectContaining({ method: "POST" }));
    expect(heard).toHaveBeenCalledTimes(1);
    window.removeEventListener("host:plan-changed", heard);
  });
});

describe("WalletPage: a negative balance", () => {
  const negativeSince = () =>
    vi.stubGlobal("fetch", vi.fn(async (url: string) => ({
      ok: true,
      json: async () => url.startsWith("/api/host/billing")
        ? { plan_type: "commission", wallet_balance: -400, wallet_negative_since: "2026-11-10T03:00:00Z", effective_commission_pct: 3, effective_quick_commission_pct: 1, platform_payment: null, invoices: [] }
        : url.startsWith("/api/host/wallet/transactions") ? { transactions: [], total: 0 } : { invoices: [] },
    })));
  afterEach(() => vi.useRealTimers());

  it("names the moment bookings may close", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-15T05:00:00Z")); // before the block date
    negativeSince();
    await act(async () => root.render(createElement(WalletPage)));
    await act(async () => {});
    expect(container.textContent).toMatch(/blockFrom:18 พ\.ย\. 2569/);
  });

  // 2026-11-20: after the date the line still said "may close from", as if still to come.
  it("says so in the past once that moment has gone", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-20T05:00:00Z"));
    negativeSince();
    await act(async () => root.render(createElement(WalletPage)));
    await act(async () => {});
    expect(container.textContent).toMatch(/blockedSince:18 พ\.ย\. 2569/);
    expect(container.textContent).not.toContain("blockFrom:");
  });
});
