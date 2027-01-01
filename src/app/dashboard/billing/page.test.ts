// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ fetch: vi.fn(), toast: { success: vi.fn(), error: vi.fn() } }));

vi.mock("next-intl", () => {
  const t = (key: string, values?: Record<string, unknown>) =>
    values ? `${key} ${Object.values(values).filter((v) => typeof v !== "function").join(" ")}`.trim() : key;
  return { useTranslations: () => Object.assign(t, { rich: t }), useLocale: () => "en" };
});
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/billing", useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("next/link", () => ({
  default: ({ children, ...props }: { children: unknown; href: string }) => createElement("a", props, children as never),
}));
vi.mock("sonner", () => ({ toast: h.toast }));
// happy-dom has no canvas.
vi.mock("@/components/dashboard/promptpay-qr", () => ({
  PromptPayQr: ({ promptpayId, amount, children }: { promptpayId: string; amount: number; children: unknown }) =>
    createElement("div", { "data-testid": "qr" }, `${promptpayId} ${amount}`, children as never),
}));

import BillingPage from "./page";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TIERS = [{ months: 1, discount_pct: 0 }, { months: 3, discount_pct: 0 }, { months: 6, discount_pct: 8 }, { months: 12, discount_pct: 15 }];
const PROMPTPAY = { promptpay_id: "0800000000", bank_name: null, bank_account_number: null, bank_account_name: "Peaksnature", payment_display: "qr" };
const billing = (over: Record<string, unknown> = {}) => ({
  plan_type: "commission", plan_free_expires_at: null, plan_pending_type: null, plan_pending_effective_at: null, plan_pending_term_months: null,
  wallet_balance: 1250, wallet_negative_since: null, wallet_credit_limit: 0, effective_commission_pct: 3, effective_quick_commission_pct: 1, effective_fixed_rate: 590,
  fixed_rate_term_months: null, fixed_rate_term_ends_at: null, fixed_rate_term_tiers: TIERS, platform_payment: PROMPTPAY, invoices: [], ...over,
});
const invoice = (over: Record<string, unknown> = {}) => ({
  id: "inv-1", amount: 590, period_start: "2026-12-01", period_end: "2026-12-31", status: "pending", due_date: "2026-12-29", paid_at: null,
  term_months: 1, discount_pct: 0, slip_trans_ref: null, easyslip_verified: false, ...over,
});
const PAID = invoice({ id: "paid-1", amount: 3257, period_start: "2026-10-01", period_end: "2027-03-31", status: "paid", due_date: "2026-10-01", paid_at: "2026-10-01T02:00:00Z", term_months: 6, discount_pct: 8 });
const HALF_YEAR = { plan_type: "fixed_rate", fixed_rate_term_months: 6, fixed_rate_term_ends_at: "2027-03-31", invoices: [PAID] };
const LAPSED = { plan_type: "fixed_rate", fixed_rate_term_months: 1, fixed_rate_term_ends_at: "2026-11-30" };
const QUOTE = { error: "PAYMENT_REQUIRED", amount: 1884, stub_amount: 114, term_amount: 1770, period_start: "2026-12-26", period_end: "2027-03-31", term_months: 3, discount_pct: 0 };

let container: HTMLDivElement;
let root: Root;
/** What each address answers: the last one again, once there is only one. */
let answers: Record<string, { status?: number; body: unknown }[]>;

const at = (now: string) => vi.setSystemTime(new Date(now));
async function open(data: Record<string, unknown> | null, more: typeof answers = {}) {
  answers = { "/api/host/billing": [data ? { body: data } : { status: 500, body: {} }], ...more };
  await act(async () => root.render(createElement(BillingPage)));
  await act(async () => {});
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  // 00:30 on the 26th in Bangkok, still the 25th in UTC.
  at("2026-12-25T17:30:00Z");
  h.fetch.mockImplementation(async (url: string) => {
    const list = answers[url];
    if (!list) throw new Error(`no answer for ${url}`);
    const { status = 200, body } = list.length > 1 ? list.shift()! : list[0];
    if (body instanceof Error) throw body;
    return { ok: status < 400, status, json: async () => body };
  });
  vi.stubGlobal("fetch", h.fetch);
  vi.stubGlobal("scrollTo", vi.fn());
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

const text = () => container.textContent ?? "";
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim().startsWith(name));
const el = (id: string) => document.getElementById(id);
const press = async (target: string | HTMLElement | null | undefined) => {
  const found = typeof target === "string" ? button(target) : target;
  if (!found) throw new Error(`no button "${target}"`);
  await act(async () => found.click());
};
const back = () => press(container.querySelector<HTMLElement>('[aria-label="back"]'));
const dialog = () => document.querySelector("[role=dialog]");
const pickTerm = (months: number) => act(async () => container.querySelector<HTMLInputElement>(`input[value="${months}"]`)!.click());
const pickSlip = () =>
  act(async () => {
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, "files", { configurable: true, value: [new File(["x"], "slip.jpg", { type: "image/jpeg" })] });
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
/** What was sent: the address, and its body. */
const writes = () =>
  h.fetch.mock.calls.filter(([, init]) => init?.method === "POST").map(([url, init]) => [url, init.body instanceof FormData ? Object.fromEntries([...init.body].filter(([k]) => k !== "file")) : init.body && JSON.parse(init.body)]);

describe("BillingPage: reading it", () => {
  it("shows the error page, not a plan, when it cannot be read", async () => {
    await open(null);
    expect(container.querySelector("[role=alert]")).not.toBeNull();
    expect(text()).not.toContain("yourPlan");
  });
});

describe("BillingPage: Commission", () => {
  // The page never said what was in the wallet the plan is paid from.
  it("shows the rates and the wallet, and offers only the plan it can change to", async () => {
    await open(billing());
    expect(text()).toContain("guestRate3%");
    expect(text()).toContain("quickRate1%");
    expect(text()).toContain("฿1,250walletWarnsAt ฿300");
    expect(el("go-term")).not.toBeNull();
    expect(el("go-commission")).toBeNull();
    expect(text()).not.toContain("freePlan");
    expect(h.fetch).toHaveBeenCalledTimes(1);
  });

  it("says how much is missing when the wallet runs low", async () => {
    await open(billing({ wallet_balance: 120 }));
    expect(text()).toContain("walletLowHint ฿180 ฿300");
    // Straight to the amounts, not to a page with another button.
    expect(container.querySelector('a[href="/dashboard/wallet?topup=1"]')).not.toBeNull();
  });

  it.each([
    [0, "walletEmpty฿0"],
    [-540, "walletNegative−฿540"],
  ])("with ฿%i names the last day to top up and the day guests are refused, while they are still let in", async (wallet_balance, shown) => {
    await open(billing({ wallet_balance, wallet_negative_since: "2026-12-25T03:00:00Z" }), { "/api/host/profile": [{ body: { bookingBlocked: false } }] });
    expect(text()).toContain(`${shown}walletNegativeHint 26 Dec 27 Dec`);
    expect(text()).not.toContain("closedTitle");
  });

  // Within the credit limit nothing closes, however long it lasts.
  it.each([
    ["within the credit limit", { wallet_negative_since: "2026-12-25T03:00:00Z", wallet_credit_limit: 1000 }],
    ["once that day has gone by", { wallet_negative_since: "2026-11-01T03:00:00Z" }],
  ])("names no day %s", async (_, over) => {
    await open(billing({ wallet_balance: -540, ...over }), { "/api/host/profile": [{ body: { bookingBlocked: false } }] });
    expect(text()).toContain("walletNegativePlain");
  });

  it.each([[0, "฿0"], [-540, "−฿540"]])("with ฿%i says guests cannot book only when the server says so", async (wallet_balance, amount) => {
    await open(billing({ wallet_balance, wallet_negative_since: "2026-12-14T03:00:00Z" }), { "/api/host/profile": [{ body: { bookingBlocked: true } }] });
    expect(text()).toContain(`closedTitle${amount}walletClosedHint 14 Dec`);
    expect(text()).toContain("blockedAlsoStops");
  });
});

describe("BillingPage: Free", () => {
  it.each([
    ["2027-01-31", "31 Jan 2027daysLeft 37freeClosesOn 2 Feb 2027"],
    ["2026-12-25", "freeExpiredTitlefreeGraceHint 26 Dec"],
    ["2026-12-24", "closedTitlefreeClosedHint"],
  ])("ending %s", async (ends, shown) => {
    await open(billing({ plan_type: "free", plan_free_expires_at: `${ends}T00:00:00+00:00` }));
    expect(text()).toContain(shown);
    expect(el("go-term")).not.toBeNull();
    expect(el("go-commission")).not.toBeNull();
  });
});

describe("BillingPage: Fixed Rate", () => {
  it("shows the paid term, and the bill the cron will issue after it", async () => {
    await open(billing(HALF_YEAR));
    expect(text()).toContain("prepaidnMonths 6 discount 8");
    expect(text()).toContain("31 Mar 2027daysLeft 96");
    expect(text()).toContain("฿3,257nextBillSameDay 1 Apr 2027 6 1 Apr 2027 2 Apr 2027");
    expect(text()).toContain("paidBills");
    expect(container.querySelector('a[href="/dashboard/wallet?tab=invoices"]')).not.toBeNull();
  });

  // Priced from today's tiers, a discount since changed showed on a term that never had it.
  it("shows only a discount the term was paid with", async () => {
    await open(billing({ ...HALF_YEAR, invoices: [{ ...PAID, discount_pct: 0 }] }));
    expect(text()).not.toContain("discount");
  });

  it("asks for an open invoice, and offers no other plan until it is paid", async () => {
    await open(billing({ ...LAPSED, invoices: [invoice()] }));
    expect(text()).toContain("billDue฿590billPeriod 1 – 31 Dec 2026billPayBy 29 Dec 2026");
    expect(text()).toContain("payBillFirst");
    expect(el("go-commission")).toBeNull();
    expect(el("go-term")).toBeNull();
    expect(text()).not.toContain("nextBill");
  });

  // 2026-12-02: a page open past the due date still said "pay by" a date gone by.
  it.each([["2026-12-29T16:59:00Z", "billPayBy"], ["2026-12-29T17:01:00Z", "billOverdue"]])("at %s says %s", async (now, shown) => {
    at(now);
    await open(billing({ ...LAPSED, invoices: [invoice()] }));
    expect(text()).toContain(shown);
    expect(text().includes("closedTitle")).toBe(shown === "billOverdue");
  });

  it("offers a term when the last one is over and nothing is billed yet", async () => {
    await open(billing(LAPSED));
    expect(text()).toContain("unpaidTerm");
    await press(el("go-term"));
    expect(text()).toContain("lapsedLead 1 Dec 2026");
    expect(button("goPay")?.textContent).toBe("goPay ฿590");
  });
});

describe("BillingPage: a change set before changes applied at once", () => {
  const PENDING = billing({ plan_pending_type: "fixed_rate", plan_pending_effective_at: "2027-01-01T00:00:00Z", plan_pending_term_months: 3 });

  it("offers cancelling it, and no plan the server would refuse", async () => {
    await open(PENDING, { "/api/host/plan/cancel": [{ body: { success: true } }] });
    expect(el("go-term")).toBeNull();
    await press(el("cancel-pending"));
    expect(writes()).toEqual([]);
    answers["/api/host/billing"] = [{ body: billing() }];
    await press([...dialog()!.querySelectorAll("button")].at(-1));
    expect(writes()).toEqual([["/api/host/plan/cancel", undefined]]);
    expect(el("go-term")).not.toBeNull();
  });
});

describe("BillingPage: changing to Fixed Rate", () => {
  it("prices each term as the routes do, and says what is billed after it", async () => {
    await open(billing());
    await press(el("go-term"));
    expect(document.activeElement?.id).toBe("step-heading");
    expect(text()).toContain("nMonths 1฿114restOfMonth 6 ฿590");
    expect(button("goPay")?.textContent).toBe("goPay ฿114");
    await pickTerm(6);
    expect(text()).toContain("stubLine 26 – 31 Dec 2026 6฿114");
    expect(text()).toContain("1 Jan – 30 Jun 2027 (discount 8)฿3,257");
    // The payment screen used to promise the monthly rate from here on.
    expect(text()).toContain("afterTerm 1 Jul 2027 6 ฿3,257");
    expect(text()).toContain("walletKept ฿1,250");
    expect(button("goPay")?.textContent).toBe("goPay ฿3,371");
  });

  it("pays for the term the server priced, then shows the new plan", async () => {
    const heard = vi.fn();
    window.addEventListener("host:plan-changed", heard);
    await open(billing(), {
      "/api/host/billing": [{ body: billing() }, { body: billing(HALF_YEAR) }],
      "/api/host/plan/switch": [{ status: 402, body: QUOTE }],
      "/api/host/plan/activate": [{ body: { success: true } }],
    });
    await press(el("go-term"));
    await pickTerm(3);
    await press("goPay");
    expect(container.querySelector("[data-testid=qr]")?.textContent).toContain("0800000000 1884");
    expect(button("sendSlip")?.disabled).toBe(true);
    await pickSlip();
    await press("sendSlip");
    expect(writes()).toEqual([
      ["/api/host/plan/switch", { plan_type: "fixed_rate", term_months: 3 }],
      ["/api/host/plan/activate", { term_months: "3" }],
    ]);
    expect(h.toast.success).toHaveBeenCalledWith("doneFixedRate");
    expect(heard).toHaveBeenCalledOnce();
    expect(text()).toContain("daysLeft 96");
    expect(document.activeElement?.id).toBe("plan-name");
    window.removeEventListener("host:plan-changed", heard);
  });

  // The old figures would ask for the same money again.
  it("shows the error page when the plan cannot be read after paying", async () => {
    await open(billing(), {
      "/api/host/billing": [{ body: billing() }, { status: 500, body: {} }],
      "/api/host/plan/switch": [{ status: 402, body: QUOTE }],
      "/api/host/plan/activate": [{ body: { success: true } }],
    });
    await press(el("go-term"));
    await press("goPay");
    await pickSlip();
    await press("sendSlip");
    expect(h.toast.success).toHaveBeenCalledWith("doneFixedRate");
    expect(container.querySelector("[role=alert]")).not.toBeNull();
  });

  it("asks a host in debt to top up, instead of letting the server refuse", async () => {
    await open(billing({ wallet_balance: -540 }), { "/api/host/profile": [{ body: {} }] });
    await press(el("go-term"));
    expect(text()).toContain("clearDebt ฿540");
    expect(button("goPay")).toBeUndefined();
  });

  it("warns that the free days left are lost", async () => {
    await open(billing({ plan_type: "free", plan_free_expires_at: "2027-01-31T00:00:00+00:00" }));
    await press(el("go-term"));
    expect(text()).toContain("losesFreeDays 37");
  });

  // The page lists the last 5 invoices only.
  it("goes to an unpaid invoice the page did not know of", async () => {
    await open(billing(HALF_YEAR), {
      "/api/host/plan/switch": [{ status: 402, body: { error: "UNPAID_INVOICE", invoice_id: "old-9", amount: 750 } }],
      "/api/host/invoices/old-9/pay": [{ body: { success: true } }],
    });
    await press(el("go-term"));
    expect(text()).toContain("aheadLead 1 Apr 2027");
    expect(container.querySelector<HTMLInputElement>("input:checked")?.value).toBe("6");
    await press("goPay");
    expect(h.toast.error).toHaveBeenCalledWith("payBillFirst");
    await pickSlip();
    await press("sendSlip");
    expect(writes().at(-1)).toEqual(["/api/host/invoices/old-9/pay", {}]);
    expect(h.toast.success).toHaveBeenCalledWith("doneBill");
  });

  // Moved off Fixed Rate by an admin while an invoice was open.
  it("asks a Commission host for an old invoice before the plan", async () => {
    await open(billing(), {
      "/api/host/plan/switch": [{ status: 402, body: { error: "UNPAID_INVOICE", invoice_id: "old-9", amount: 750 } }],
      "/api/host/invoices/old-9/pay": [{ body: { success: true } }],
    });
    await press(el("go-term"));
    await press("goPay");
    expect(h.toast.error).toHaveBeenCalledWith("payBillFirst");
    expect(container.querySelector("[data-testid=qr]")?.textContent).toContain("0800000000 750");
    await pickSlip();
    await press("sendSlip");
    expect(writes().at(-1)).toEqual(["/api/host/invoices/old-9/pay", {}]);
  });

  it.each([
    [402, "Top up your wallet to at least ฿0 before switching to Fixed Rate.", "slip_wallet", false],
    [402, "Pay your open invoice before buying a new term.", "slip_invoice", true],
    [500, "Failed to activate plan", "slip_unsaved", true],
    [409, "Already on Fixed Rate with an active term.", "slip_unsaved", true],
  ])("says what to do with the money when the plan is refused (%#)", async (status, error, reason, needsAnother) => {
    await open(billing(), {
      "/api/host/plan/switch": [{ status: 402, body: QUOTE }],
      "/api/host/plan/activate": [{ status, body: { error } }],
    });
    await press(el("go-term"));
    await press("goPay");
    await pickSlip();
    await press("sendSlip");
    expect(container.querySelector("[role=alert]")?.textContent).toContain(`${reason}${reason}_next`);
    expect(button("sendSlip")?.disabled).toBe(needsAnother);
  });

  it("says so when the price could not be asked for", async () => {
    await open(billing(), { "/api/host/plan/switch": [{ body: new Error("offline") }] });
    await press(el("go-term"));
    await press("goPay");
    expect(h.toast.error).toHaveBeenCalledWith("switchFailed");
    expect(button("goPay")?.disabled).toBe(false);
  });
});

// The cron billed the last term again, and issuing that bill moved the term on.
describe("BillingPage: an unpaid renewal", () => {
  const RENEWAL = invoice({ id: "renewal", amount: 6018, period_start: "2026-12-01", period_end: "2027-11-30", due_date: "2026-12-01", term_months: 12, discount_pct: 15 });
  const TRAPPED = { plan_type: "fixed_rate", fixed_rate_term_months: 12, fixed_rate_term_ends_at: "2027-11-30", invoices: [RENEWAL] };

  it("can be paid, or left for another term or plan", async () => {
    await open(billing(TRAPPED));
    expect(el("go-pay")).not.toBeNull();
    expect(text()).not.toContain("payBillFirst");
    expect(el("go-term")?.textContent).toContain("otherTerm");
    expect(el("go-commission")).not.toBeNull();
    expect(text()).toContain("replacesBill ฿6,018");
  });

  it("sells another term from the day the unpaid one began", async () => {
    await open(billing(TRAPPED), {
      "/api/host/billing": [{ body: billing(TRAPPED) }, { body: billing({ ...TRAPPED, fixed_rate_term_months: 1, fixed_rate_term_ends_at: "2026-12-31", invoices: [] }) }],
      "/api/host/plan/switch": [{ status: 402, body: { ...QUOTE, amount: 590, period_start: "2026-12-01", period_end: "2026-12-31", term_months: 1 } }],
      "/api/host/plan/activate": [{ body: { success: true } }],
    });
    await press(el("go-term"));
    expect(text()).toContain("lapsedLead 1 Dec 2026");
    expect(text()).toContain("replacesBill ฿6,018");
    // A term other than the one on the bill is picked already.
    await press("goPay ฿590");
    await pickSlip();
    await press("sendSlip");
    expect(writes()).toEqual([
      ["/api/host/plan/switch", { plan_type: "fixed_rate", term_months: 1 }],
      ["/api/host/plan/activate", { term_months: "1" }],
    ]);
    expect(h.toast.success).toHaveBeenCalledWith("doneBill");
  });

  it("changes to Commission with no days to lose, naming the bill that goes", async () => {
    await open(billing(TRAPPED), { "/api/host/billing": [{ body: billing(TRAPPED) }, { body: billing() }], "/api/host/plan/switch": [{ body: { success: true } }] });
    await press(el("go-commission"));
    expect(text()).toContain("replacesBill ฿6,018");
    expect(text()).not.toContain("losesTerm");
    await press("switchGo");
    expect(writes()).toEqual([["/api/host/plan/switch", { plan_type: "commission", invoice_id: "renewal" }]]);
    expect(h.toast.success).toHaveBeenCalledWith("doneCommission");
  });

  // Paid in another tab: the same button would now throw a year away.
  it("shows the days to lose when the bill was paid in the meantime", async () => {
    const paid = { ...TRAPPED, invoices: [{ ...RENEWAL, status: "paid", paid_at: "2026-12-25T10:00:00Z" }] };
    await open(billing(TRAPPED), { "/api/host/billing": [{ body: billing(TRAPPED) }, { body: billing(paid) }], "/api/host/plan/switch": [{ status: 409, body: { error: "INVOICE_CHANGED" } }] });
    await press(el("go-commission"));
    await press("switchGo");
    expect(h.toast.error).toHaveBeenCalledWith("billChanged");
    expect(text()).toContain("losesTerm 30 Nov 2027 340");
    expect(button("switchAndLose 340")).toBeDefined();
  });

  it.each([
    ["an older bill is open too", [invoice({ id: "old", period_start: "2026-10-01", period_end: "2026-10-31", due_date: "2026-10-01" }), RENEWAL]],
    ["it was marked paid once", [{ ...RENEWAL, paid_at: "2026-12-02T02:00:00Z" }]],
  ])("is asked for first when %s", async (_label, invoices) => {
    await open(billing({ ...TRAPPED, invoices }));
    expect(text()).toContain("payBillFirst");
    expect(el("go-term")).toBeNull();
    expect(el("go-commission")).toBeNull();
  });
});

describe("BillingPage: changing to Commission", () => {
  it("says which paid days are lost, on the button too, and then switches", async () => {
    await open(billing(HALF_YEAR), { "/api/host/billing": [{ body: billing(HALF_YEAR) }, { body: billing() }], "/api/host/plan/switch": [{ body: { success: true } }] });
    await press(el("go-commission"));
    expect(text()).toContain("losesTerm 31 Mar 2027 96");
    expect(writes()).toEqual([]);
    await press("switchAndLose 96");
    expect(writes()).toEqual([["/api/host/plan/switch", { plan_type: "commission" }]]);
    expect(h.toast.success).toHaveBeenCalledWith("doneCommission");
    expect(text()).toContain("guestRate3%");
  });

  it("has no button while the wallet is too low", async () => {
    await open(billing({ ...HALF_YEAR, wallet_balance: 299 }));
    await press(el("go-commission"));
    expect(text()).toContain("needsWallet ฿300 ฿299 ฿1");
    expect(button("switch")).toBeUndefined();
  });

  it("shows what is missing when the wallet was spent in the meantime", async () => {
    await open(billing(HALF_YEAR), { "/api/host/plan/switch": [{ status: 402, body: { error: "WALLET_LOW", wallet_balance: 40, required: 300 } }] });
    await press(el("go-commission"));
    await press("switchAndLose");
    expect(text()).toContain("needsWallet ฿300 ฿40 ฿260");
  });
});

describe("BillingPage: paying an invoice", () => {
  const owing = billing({ ...LAPSED, invoices: [invoice()] });
  const pay = async (answer: { status?: number; body: unknown }) => {
    await open(owing, { "/api/host/invoices/inv-1/pay": [answer] });
    await press(el("go-pay"));
    await pickSlip();
    await press("sendSlip");
  };

  it.each([
    [{ status: 400, body: { message: "Amount mismatch: expected ฿590, got ฿59" } }, "slip_amount", true],
    [{ status: 409, body: { error: "This payment slip has already been used.", duplicate: true } }, "slip_duplicate", true],
    [{ status: 500, body: { error: "Something went wrong" } }, "slip_failed", false],
    [{ body: { verified: false, message: "Bangkok Bank slips need a few minutes. Please try again shortly." } }, "slip_pending", false],
    [{ body: new Error("offline") }, "slip_network", false],
  ])("says why a slip was refused, and what next (%#)", async (answer, reason, needsAnother) => {
    await pay(answer);
    expect(container.querySelector("[role=alert]")?.textContent).toContain(`${reason}${reason}_next`);
    expect(button("sendSlip")?.disabled).toBe(needsAnother);
    expect(h.toast.success).not.toHaveBeenCalled();
    await pickSlip();
    expect(container.querySelector("[role=alert]")).toBeNull();
    expect(button("sendSlip")?.disabled).toBe(false);
  });

  it("asks before leaving a slip that was not sent", async () => {
    await open(owing);
    await press(el("go-pay"));
    await pickSlip();
    await back();
    expect(dialog()?.textContent).toContain("leaveTitle");
    await press("leaveStay");
    expect(button("sendSlip")?.disabled).toBe(false);
    await back();
    await press("leaveGo");
    expect(text()).toContain("yourPlan");
    expect(document.activeElement?.id).toBe("go-pay");
    expect(writes()).toEqual([]);
  });

  it("goes back at once when no slip was picked", async () => {
    await open(owing);
    await press(el("go-pay"));
    await back();
    expect(dialog()).toBeNull();
    expect(text()).toContain("yourPlan");
  });

  it("shows bank details instead of the code when hosts pay by bank", async () => {
    await open({ ...owing, platform_payment: { ...PROMPTPAY, bank_name: "Test Bank", bank_account_number: "000-0", payment_display: "bank" } });
    await press(el("go-pay"));
    expect(text()).toContain("bankTest Bank");
    expect(container.querySelector("[data-testid=qr]")).toBeNull();
  });

  // Two codes side by side: a host could pay the one that only sends a picture.
  it("shows the code for sending a photo only when asked", async () => {
    await open(owing);
    await press(el("go-pay"));
    expect(text()).not.toContain("fromPhoneHint");
    await press("fromPhone");
    expect(text()).toContain("fromPhoneHint");
  });
});
