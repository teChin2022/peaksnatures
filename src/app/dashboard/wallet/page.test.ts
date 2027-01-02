// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ fetch: vi.fn(), toast: { success: vi.fn(), error: vi.fn() } }));

vi.mock("next-intl", () => {
  const t = (key: string, values?: Record<string, unknown>) =>
    values ? `${key} ${Object.values(values).filter((v) => typeof v !== "function").join(" ")}`.trim() : key;
  return { useTranslations: () => Object.assign(t, { rich: t, has: (key: string) => key !== "sourceNewSite" }), useLocale: () => "en" };
});
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/wallet", useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("next/link", () => ({
  default: ({ children, ...props }: { children: unknown; href: string }) => createElement("a", props, children as never),
}));
vi.mock("sonner", () => ({ toast: h.toast }));
// happy-dom has no canvas.
vi.mock("@/components/dashboard/promptpay-qr", () => ({
  PromptPayQr: ({ promptpayId, amount, children }: { promptpayId: string; amount: number; children: unknown }) =>
    createElement("div", { "data-testid": "qr" }, `${promptpayId} ${amount}`, children as never),
}));

import WalletPage from "./page";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PROMPTPAY = { promptpay_id: "0800000000", bank_name: null, bank_account_number: null, bank_account_name: "Peaksnature", payment_display: "qr" };
const billing = (over: Record<string, unknown> = {}) => ({
  plan_type: "commission", plan_free_expires_at: null, wallet_balance: 1250, wallet_negative_since: null, fixed_rate_term_tiers: [], platform_payment: PROMPTPAY, invoices: [], ...over,
});
const invoice = (over: Record<string, unknown> = {}) => ({
  id: "inv-1", amount: 590, period_start: "2026-12-01", period_end: "2026-12-31", status: "pending", due_date: "2026-12-29", paid_at: null,
  term_months: 1, discount_pct: 0, slip_trans_ref: null, easyslip_verified: false, ...over,
});
const paid = (id: string, over: Record<string, unknown> = {}) =>
  invoice({ id, status: "paid", period_start: "2026-10-01", period_end: "2027-03-31", term_months: 6, discount_pct: 8, amount: 3257, paid_at: "2026-10-01T02:00:00Z", slip_trans_ref: "REF123", easyslip_verified: true, ...over });
const STAY = { guest_name: "Somsri", check_in: "2026-12-28", check_out: "2026-12-30", booking_source: "guest", room: { name: "Riverside" } };
const move = (id: string, over: Record<string, unknown> = {}) => ({
  id, type: "commission", amount: -180, balance_after: 1250, description: "Commission 3% on booking bk-1", reference_id: "bk-1", created_at: "2026-12-26T07:32:00Z", booking: STAY, ...over,
});
const TOPUP = move("top", { type: "topup", amount: 1000, balance_after: 1592, description: null, reference_id: null, booking: null });

const MOVES = "/api/host/wallet/transactions?page=1&limit=10";
const BILLS = "/api/host/invoices?page=1&limit=20";

let container: HTMLDivElement;
let root: Root;
/** What each address answers: the last one again, once there is only one. */
let answers: Record<string, { status?: number; body: unknown }[]>;

/** `drawn` runs once the page has first drawn, when it starts reading. */
async function open(data: Record<string, unknown> | null = billing(), more: typeof answers = {}, drawn?: () => void) {
  answers = { "/api/host/billing": [data ? { body: data } : { status: 500, body: {} }], [MOVES]: [{ body: { transactions: [], total: 0 } }], [BILLS]: [{ body: { invoices: [] } }], ...more };
  h.fetch.mockImplementation(async (url: string) => {
    drawn?.();
    const list = answers[url];
    if (!list) throw new Error(`no answer for ${url}`);
    const { status = 200, body } = list.length > 1 ? list.shift()! : list[0];
    if (body instanceof Error) throw body;
    return { ok: status < 400, status, json: async () => await body };
  });
  await act(async () => root.render(createElement(WalletPage)));
  await act(async () => {});
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-26T05:00:00Z"));
  vi.stubGlobal("fetch", h.fetch);
  vi.stubGlobal("scrollTo", vi.fn());
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.history.replaceState(null, "", "/");
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

const text = () => container.textContent ?? "";
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === name);
const el = (id: string) => document.getElementById(id);
const press = async (target: string | HTMLElement | null | undefined) => {
  const found = typeof target === "string" ? button(target) : target;
  if (!found) throw new Error(`no button "${target}"`);
  await act(async () => found.click());
};
const back = () => press(container.querySelector<HTMLElement>('[aria-label="back"]'));
const goTab = (name: string) => act(async () => button(name)!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 })));
const tab = () => container.querySelector('[role=tab][aria-selected="true"]')?.textContent;
const alertText = () => container.querySelector("[role=alert]")?.textContent;
const picked = () => container.querySelector<HTMLInputElement>("input:checked")?.value;
const pick = (amount: number) => act(async () => container.querySelector<HTMLInputElement>(`input[value="${amount}"]`)!.click());
const pickSlip = () =>
  act(async () => {
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, "files", { configurable: true, value: [new File(["x"], "slip.jpg", { type: "image/jpeg" })] });
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
const writes = () =>
  h.fetch.mock.calls.filter(([, init]) => init?.method === "POST").map(([url, init]) => [url, Object.fromEntries([...init.body].filter(([k]: [string]) => k !== "file"))]);
const asked = (url: string) => h.fetch.mock.calls.filter(([u]) => u === url).length;
const rows = () => [...container.querySelectorAll("li")].map((li) => li.textContent);

describe("WalletPage: what is in the wallet", () => {
  it("shows the error page, not ฿0, when it cannot be read", async () => {
    await open(null);
    expect(alertText()).toBeTruthy();
    expect(text()).not.toContain("฿");
  });

  it("says the amount and where the warning starts, from ฿300 up", async () => {
    await open(billing({ wallet_balance: 300 }));
    expect(text()).toContain("inWallet฿300walletWarnsAt ฿300");
  });

  it("says how much is missing under ฿300", async () => {
    await open(billing({ wallet_balance: 299 }));
    expect(text()).toContain("walletLow฿299walletLowHint ฿1 ฿300");
  });

  it.each([
    [false, "walletNegative−฿540walletNegativeHint 26 Dec 27 Dec"],
    [true, "closedTitle−฿540walletClosedHint 25 Dec"],
  ])("below zero, with bookings closed: %s", async (bookingBlocked, shown) => {
    await open(billing({ wallet_balance: -540, wallet_negative_since: "2026-12-25T03:00:00Z" }), { "/api/host/profile": [{ body: { bookingBlocked } }] });
    expect(text()).toContain(shown);
  });

  it.each([
    [299, "needForCommission ฿300", false],
    [300, "enoughForCommission", true],
  ])("on Free with ฿%i says whether it is enough for Commission", async (wallet_balance, shown, link) => {
    await open(billing({ plan_type: "free", wallet_balance }));
    expect(text()).toContain(shown);
    expect(container.querySelector('a[href="/dashboard/billing"]') !== null).toBe(link);
  });
});

describe("WalletPage: topping up", () => {
  it.each([[1250, "500"], [-200, "500"], [-201, "1000"], [-900, "1500"], [-1400, "1500"]])("with ฿%i in the wallet starts on ฿%s", async (wallet_balance, amount) => {
    await open(billing({ wallet_balance }), { "/api/host/profile": [{ body: {} }] });
    await press(el("go-topup"));
    expect(picked()).toBe(amount);
  });

  it("says what each amount leaves", async () => {
    await open(billing({ wallet_balance: -900 }), { "/api/host/profile": [{ body: {} }] });
    await press(el("go-topup"));
    expect(text()).toContain("oweNow ฿900");
    expect(text()).toContain("฿500stillOwe ฿400฿1,000willHave ฿100฿1,500willHave ฿600");
  });

  it("sends the slip with the amount, then shows the new amount and the new row", async () => {
    const heard = vi.fn();
    window.addEventListener("host:plan-changed", heard);
    await open(billing(), {
      "/api/host/billing": [{ body: billing() }, { body: billing({ wallet_balance: 2250 }) }],
      "/api/host/wallet/transactions?flow=out&page=1&limit=10": [{ body: { transactions: [move("a")], total: 1 } }],
      [MOVES]: [{ body: { transactions: [move("a")], total: 1 } }, { body: { transactions: [TOPUP, move("a")], total: 2 } }],
      "/api/host/wallet/topup": [{ body: { success: true, new_balance: 2250 } }],
    });
    // The new row is money in: a filter left on "out" would hide it.
    await press("moneyOut");
    await press(el("go-topup"));
    await pick(1000);
    await press("goPay ฿1,000");
    expect(text()).toContain("billTopUp");
    expect(container.querySelector("[data-testid=qr]")?.textContent).toContain("0800000000 1000");
    expect(button("sendSlip")?.disabled).toBe(true);
    await pickSlip();
    await press("sendSlip");
    await act(async () => {});
    expect(writes()).toEqual([["/api/host/wallet/topup", { amount: "1000" }]]);
    expect(h.toast.success).toHaveBeenCalledWith("topupDone ฿1,000");
    // The dashboard shell re-checks its "bookings paused" banner on this; a top-up left it up until a reload.
    expect(heard).toHaveBeenCalledOnce();
    expect(text()).toContain("฿2,250");
    expect(rows()[0]).toContain("topup+฿1,000");
    expect(button("all")?.getAttribute("aria-pressed")).toBe("true");
    expect(document.activeElement?.id).toBe("wallet-title");
    window.removeEventListener("host:plan-changed", heard);
  });

  // The page showed no account at all here, and still asked for a slip.
  it("shows the bank account when hosts pay by bank", async () => {
    await open(billing({ platform_payment: { ...PROMPTPAY, promptpay_id: null, bank_name: "Test Bank", bank_account_number: "000-0", payment_display: "bank" } }));
    await press(el("go-topup"));
    await press("goPay ฿500");
    expect(text()).toContain("bankTest Bank");
    expect(text()).toContain("000-0");
  });

  it.each([
    ["Bangkok Bank slips need a few minutes. Please try again shortly.", "slip_pending", false],
    ["Verification failed: x", "slip_failed", false],
    ["Amount mismatch: expected ฿500, got ฿50", "slip_amount", true],
  ])("a slip answered with %s", async (message, reason, needsAnother) => {
    await open(billing(), { "/api/host/wallet/topup": [{ body: { verified: false, message } }] });
    await press(el("go-topup"));
    await press("goPay ฿500");
    await pickSlip();
    await press("sendSlip");
    expect(alertText()).toContain(`${reason}${reason}_next`);
    expect(button("sendSlip")?.disabled).toBe(needsAnother);
    expect(h.toast.success).not.toHaveBeenCalled();
  });

  it("goes back one step at a time, and asks before losing a slip", async () => {
    await open();
    await press(el("go-topup"));
    await pick(1500);
    await press("goPay ฿1,500");
    await pickSlip();
    await back();
    expect(document.querySelector("[role=dialog]")?.textContent).toContain("leaveTitle");
    await press("leaveGo");
    expect(picked()).toBe("1500");
    await back();
    expect(document.activeElement?.id).toBe("go-topup");
    expect(writes()).toEqual([]);
  });

  it("opens on the amounts from another page's top-up button, once", async () => {
    window.history.replaceState(null, "", "/dashboard/wallet?topup=1");
    await open(billing({ wallet_balance: 120 }));
    expect(text()).toContain("haveNow ฿120");
    expect(window.location.search).toBe("");
  });

  // Next changes the address after the page has first drawn.
  it("opens on the amounts when the address arrives after the first draw", async () => {
    await open(billing(), {}, () => window.location.search || window.history.replaceState(null, "", "/dashboard/wallet?topup=1"));
    expect(text()).toContain("haveNow ฿1,250");
  });
});

describe("WalletPage: an invoice to pay", () => {
  const owing = (over = {}) => billing({ plan_type: "fixed_rate", wallet_balance: 0, invoices: [invoice(over)] });

  it.each([
    ["2026-12-29", "billDue฿590billPeriod 1 – 31 Dec 2026billPayBy 29 Dec 2026"],
    ["2026-12-25", "closedTitle฿590billPeriod 1 – 31 Dec 2026billOverdue 25 Dec 2026"],
  ])("due %s comes before the wallet", async (due_date, shown) => {
    await open(owing({ due_date }));
    expect(text()).toContain(shown);
    expect(text().indexOf("฿590")).toBeLessThan(text().indexOf("inWallet"));
  });

  it("is paid in the same step, and then stands with the paid ones", async () => {
    await open(owing(), {
      "/api/host/billing": [{ body: owing() }, { body: billing({ plan_type: "fixed_rate", wallet_balance: 0 }) }],
      [BILLS]: [{ body: { invoices: [invoice()] } }, { body: { invoices: [paid("inv-1")] } }],
      "/api/host/invoices/inv-1/pay": [{ body: { success: true } }],
    });
    await press(el("go-pay"));
    expect(text()).toContain("billPeriod 1 – 31 Dec 2026");
    await pickSlip();
    await press("sendSlip");
    await act(async () => {});
    expect(writes()).toEqual([["/api/host/invoices/inv-1/pay", {}]]);
    expect(h.toast.success).toHaveBeenCalledWith("doneBill");
    expect(el("go-pay")).toBeNull();
    expect(rows()).toHaveLength(1);
  });

  // Moved to another plan by an admin, a host can still owe one: it closes nothing there.
  it("is asked for on another plan too, without saying that bookings are closed", async () => {
    await open(billing(), { [BILLS]: [{ body: { invoices: [invoice({ due_date: "2026-12-01" })] } }] });
    expect(text()).toContain("billDue฿590billPeriod 1 – 31 Dec 2026billWasDue 1 Dec 2026");
    expect(text()).not.toContain("closedTitle");
  });
});

describe("WalletPage: the list it opens on", () => {
  it.each([
    ["commission", "/dashboard/wallet", "moves"],
    ["commission", "/dashboard/wallet?tab=invoices", "bills"],
    ["fixed_rate", "/dashboard/wallet", "bills"],
  ])("%s at %s", async (plan_type, url, shown) => {
    window.history.replaceState(null, "", url);
    await open(billing({ plan_type }));
    expect(tab()).toBe(shown);
  });

  it("opens the linked list when the address arrives after the first draw, and still switches", async () => {
    await open(billing(), {}, () => window.history.replaceState(null, "", "/dashboard/wallet?tab=invoices"));
    expect(text()).toContain("noBills");
    await goTab("moves");
    expect(text()).toContain("noMoves");
  });
});

describe("WalletPage: money in and out", () => {
  it("names each row, with a sign, what is left and its booking", async () => {
    await open(billing(), {
      [MOVES]: [{
        body: {
          total: 7,
          transactions: [
            move("a"),
            move("b", { type: "refund", amount: 105, balance_after: -40, description: "Commission refund for booking bk-1", booking: { ...STAY, booking_source: "booking_com" } }),
            move("c", { booking: null }),
            TOPUP,
            move("e", { type: "ai_usage", amount: -12, description: "ค่าผู้ช่วย AI 2026-12-25 (24 คำตอบ)", booking: null, reference_id: null }),
            move("f", { type: "adjustment", amount: 100, description: "Admin adjustment: Charged twice on 8 Dec", booking: null, reference_id: null }),
            move("g", { booking: { ...STAY, booking_source: "new_site" } }),
          ],
        },
      }],
    });
    const [a, b, c, d, e, f, g] = rows();
    expect(a).toContain("26 Dec14:32Somsri−฿18026 Dec · commissionPct 3Riverside28–30 Dec · typeWebsiteleft ฿1,250");
    expect(b).toContain("+฿105");
    expect(b).toContain("refundRiverside28–30 Dec · typeQuick sourceBookingComleft −฿40");
    expect(c).toContain("commissionPct 3−฿18026 Dec · bookingRef bk-1");
    expect(d).toContain("topup+฿1,00026 Dec 14:32");
    expect(e).toContain("guestAi−฿1226 Dec · aiReplies 24");
    expect(f).toContain("adjustment+฿10026 Dec · Charged twice on 8 Dec");
    expect(g).toContain("typeQuick new_site");
    expect([...container.querySelectorAll("li a")].map((link) => link.getAttribute("href"))).toEqual(Array(3).fill("/dashboard/bookings?booking=bk-1"));
  });

  // 00:30 on 1 December in Bangkok, still November in UTC.
  it("groups by the month in Bangkok", async () => {
    await open(billing(), { [MOVES]: [{ body: { transactions: [move("a", { created_at: "2026-11-30T17:30:00Z" }), move("b", { created_at: "2026-11-30T16:30:00Z" })], total: 2 } }] });
    expect([...container.querySelectorAll("h3")].map((x) => x.textContent)).toEqual(["December 2026", "November 2026"]);
    expect(rows()[0]).toContain("1 Dec00:30");
  });

  // The filters used to look at the loaded rows only, and said "none yet" when there were some further down.
  it("asks the server for each filter, and says which one is empty", async () => {
    await open(billing(), {
      [MOVES]: [{ body: { transactions: [move("a")], total: 40 } }],
      "/api/host/wallet/transactions?flow=in&page=1&limit=10": [{ body: { transactions: [TOPUP], total: 1 } }],
      "/api/host/wallet/transactions?flow=out&page=1&limit=10": [{ body: { transactions: [], total: 0 } }],
    });
    await press("moneyIn");
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toContain("topup+฿1,000");
    await press("moneyOut");
    expect(text()).toContain("noOut");
    expect(text()).not.toContain("noMoves");
    expect(button("all")).toBeDefined();
  });

  it("never shows a slow filter's rows under the one picked after it", async () => {
    let answer: (body: unknown) => void = () => {};
    await open(billing(), {
      [MOVES]: [{ body: { transactions: [move("a")], total: 1 } }],
      "/api/host/wallet/transactions?flow=in&page=1&limit=10": [{ body: new Promise((resolve) => (answer = resolve)) }],
      "/api/host/wallet/transactions?flow=out&page=1&limit=10": [{ body: { transactions: [move("a")], total: 1 } }],
    });
    await press("moneyIn");
    // Still being read: the rows of "all" are gone already.
    expect(rows()).toHaveLength(0);
    await press("moneyOut");
    await act(async () => answer({ transactions: [TOPUP], total: 1 }));
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toContain("Somsri");
  });

  // A failed read used to say "no transactions yet".
  it("says that it could not load, and loads again when asked", async () => {
    await open(billing(), { [MOVES]: [{ status: 500, body: {} }, { body: { transactions: [move("a")], total: 1 } }] });
    expect(alertText()).toContain("movesFailed");
    expect(text()).not.toContain("noMoves");
    expect(button("moneyIn")).toBeUndefined();
    await press("again");
    expect(rows()).toHaveLength(1);
  });

  it("adds the next page, leaving out a row it already had", async () => {
    const first = Array.from({ length: 10 }, (_, i) => move(`m${i}`));
    await open(billing(), {
      [MOVES]: [{ body: { transactions: first, total: 12 } }],
      // A new row on top has pushed m9 onto the second page.
      "/api/host/wallet/transactions?page=2&limit=10": [{ status: 500, body: {} }, { body: { transactions: [first[9], move("m10")], total: 12 } }],
    });
    expect(text()).toContain("shownOf 10 12");
    await press("more");
    expect(h.toast.error).toHaveBeenCalledWith("moreFailed");
    expect(rows()).toHaveLength(10);
    await press("more");
    expect(rows()).toHaveLength(11);
    expect(button("more")).toBeUndefined();
  });
});

describe("WalletPage: paid invoices", () => {
  it("says what each was for and how it was paid", async () => {
    window.history.replaceState(null, "", "/dashboard/wallet?tab=invoices");
    await open(billing(), { [BILLS]: [{ body: { invoices: [paid("a"), paid("b", { slip_trans_ref: null, easyslip_verified: false, discount_pct: 0, term_months: 1, period_start: "2026-10-26", period_end: "2026-10-31" })] } }] });
    expect(rows()).toEqual([
      "1 Oct 2026 – 31 Mar 2027฿3,257nMonths 6 discount 8paidOn 1 Oct 2026transferRef REF123",
      "26 – 31 Oct 2026฿3,257nDays 6paidOn 1 Oct 2026confirmedByTeam",
    ]);
  });

  // Only the newest 20 could ever be seen.
  it("loads older ones", async () => {
    await open(billing({ plan_type: "fixed_rate" }), {
      [BILLS]: [{ body: { invoices: Array.from({ length: 20 }, (_, i) => paid(`p${i}`)) } }],
      "/api/host/invoices?page=2&limit=20": [{ body: { invoices: [paid("p20")] } }],
    });
    await press("more");
    expect(rows()).toHaveLength(21);
    expect(button("more")).toBeUndefined();
  });

  it("says that they could not be loaded", async () => {
    await open(billing({ plan_type: "fixed_rate" }), { [BILLS]: [{ status: 500, body: {} }] });
    expect(alertText()).toContain("billsFailed");
    expect(text()).not.toContain("noBills");
    expect(asked(BILLS)).toBe(1);
  });
});
