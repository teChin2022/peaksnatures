import { expect, test, type Page } from "@playwright/test";
import { HOST_STATE, T, openDashboard, requireHost, startHostSession, type HostSession } from "./host-support";

/**
 * The host's กระเป๋าเงิน/ใบแจ้งหนี้: topping up, paying an invoice, and the two lists.
 * The money is answered here; the login, the page and its requests are real. Nothing is paid: writes are stubbed.
 *
 *   E2E_HOST_STATE=e2e/.auth/host.json npx playwright test host-wallet --workers=1
 */

test.use({ storageState: HOST_STATE });

const W = T.walletPage;
const B = T.billing;
const baht = (n: number) => `฿${n.toLocaleString("en-US")}`;
const fill = (message: string, values: Record<string, string | number>) => Object.entries(values).reduce((text, [key, value]) => text.replace(`{${key}}`, String(value)), message);
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
const plus = (days: number) => new Date(Date.parse(today) + days * 86_400_000).toISOString().slice(0, 10);

const PLAN = {
  plan_type: "commission", plan_free_expires_at: null, plan_pending_type: null, plan_pending_effective_at: null, plan_pending_term_months: null,
  wallet_balance: 1250, wallet_negative_since: null as string | null, wallet_credit_limit: 0, effective_commission_pct: 3, effective_quick_commission_pct: 1, effective_fixed_rate: 590,
  fixed_rate_term_months: null, fixed_rate_term_started_at: null, fixed_rate_term_ends_at: null, fixed_rate_term_tiers: [{ months: 1, discount_pct: 0 }],
  // Not a real account: the code must not be payable.
  platform_payment: { promptpay_id: "0000000000", bank_name: "ธนาคารตัวอย่าง", bank_account_number: "000-0-00000-0", bank_account_name: "E2E", payment_display: "bank" },
  invoices: [] as unknown[], recent_transactions: [],
};
const BILL = { id: "inv-e2e", amount: 590, period_start: today, period_end: plus(29), status: "pending", due_date: plus(-1), paid_at: null, term_months: 1, discount_pct: 0, slip_trans_ref: null, easyslip_verified: false };
const SLIP = { name: "slip.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64") };
const row = (id: string, amount: number, over: object = {}) => ({ id, type: amount > 0 ? "topup" : "ai_usage", amount, balance_after: 1250, description: null, reference_id: null, created_at: `${today}T03:00:00Z`, booking: null, ...over });

let session: HostSession | undefined;
/** What the page reads next. */
let plan: typeof PLAN;
let invoices: unknown[];
let ledger: ReturnType<typeof row>[];

test.beforeEach(async ({ page }) => {
  requireHost();
  session = await startHostSession(page);
  plan = PLAN;
  invoices = [];
  ledger = [row("top-old", 1000), ...Array.from({ length: 12 }, (_, i) => row(`ai-${i}`, -5 - i))].reverse();
  await page.route(/\/api\/host\/billing$/, (route) => route.fulfill({ json: plan }));
  await page.route(/\/api\/host\/invoices\?/, (route) => route.fulfill({ json: { invoices } }));
  // The real route's paging and filter, on these rows.
  await page.route(/\/api\/host\/wallet\/transactions\?/, (route) => {
    const q = new URL(route.request().url()).searchParams, flow = q.get("flow"), size = Number(q.get("limit")), from = (Number(q.get("page")) - 1) * size;
    const rows = ledger.filter((r) => !flow || (flow === "in" ? r.amount > 0 : r.amount < 0));
    return route.fulfill({ json: { transactions: rows.slice(from, from + size), total: rows.length } });
  });
});

test.afterEach(() => {
  if (!session) return; // skipped before it started (no saved login)
  expect(session.blockedWrites, "a write reached the network without a stub").toEqual([]);
  session = undefined;
});

const title = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });
/** The rows of the open list; a toast is a list item too. */
const rows = (page: Page) => page.getByRole("tabpanel").getByRole("listitem");
const openWallet = async (page: Page, path = "/dashboard/wallet") => {
  await openDashboard(page, path);
  await expect(title(page, W.title)).toBeVisible();
};

test("wallet: topping up, and landing on the new amount and its row", async ({ page }) => {
  await session!.stubWrite("POST", /\/api\/host\/wallet\/topup$/, () => {
    plan = { ...PLAN, wallet_balance: 2250 };
    ledger = [row("top-new", 1000, { balance_after: 2250 }), ...ledger];
    return { body: { success: true, new_balance: 2250 } };
  });
  await openWallet(page);
  await page.getByRole("button", { name: B.topUp, exact: true }).click();
  await expect(title(page, B.topUp)).toBeFocused();
  await expect(page.getByRole("radio", { name: baht(500) })).toBeChecked();
  await page.getByRole("radio", { name: baht(1000) }).check();
  await page.getByRole("button", { name: fill(B.goPay, { amount: baht(1000) }) }).click();

  await expect(title(page, B.payBill)).toBeVisible();
  await expect(page.getByText(PLAN.platform_payment.bank_account_number)).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles(SLIP);
  await page.getByRole("button", { name: B.sendSlip }).click();
  await expect(page.getByText(fill(W.topupDone, { amount: baht(1000) }))).toBeVisible();
  await expect(title(page, W.title)).toBeFocused();
  await expect(page.getByText(baht(2250), { exact: true })).toBeVisible();
  await expect(rows(page).first()).toContainText(`+${baht(1000)}`);
  expect(session!.writes.map((w) => w.key)).toEqual(["POST /api/host/wallet/topup"]);
  // The steps took their history entries with them: one Back leaves the page.
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(/\/dashboard\/wallet$/);
});

test("wallet: a top-up button on the billing page opens the amounts, and Back leads out one step at a time", async ({ page }) => {
  await openDashboard(page, "/dashboard/billing");
  await page.getByRole("link", { name: B.topUp, exact: true }).click();
  await expect(title(page, B.topUp)).toBeVisible();
  await expect(page).toHaveURL(/\/dashboard\/wallet$/);
  await page.getByRole("button", { name: B.goPay.split(" ")[0] }).click();
  await page.locator('input[type="file"]').setInputFiles(SLIP);

  await page.goBack();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(B.leaveTitle);
  await dialog.getByRole("button", { name: B.leaveGo, exact: true }).click();
  await expect(title(page, B.topUp)).toBeVisible();
  await page.goBack();
  await expect(title(page, W.title)).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/dashboard\/billing$/);
  await expect(page.getByText(B.yourPlan)).toBeVisible();
});

test("wallet: at ฿0 it names the last day to top up, then says guests cannot book until there is money again", async ({ page }) => {
  let bookingBlocked = false;
  await page.route(/\/api\/host\/profile$/, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const response = await route.fetch();
    return route.fulfill({ response, json: { ...(await response.json()), bookingBlocked } });
  });
  const thai = (day: string) => new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(day));

  plan = { ...PLAN, wallet_balance: 0, wallet_negative_since: `${today}T00:00:00+07:00` };
  for (const path of ["/dashboard/billing", "/dashboard/wallet"]) {
    await openDashboard(page, path);
    const wallet = page.locator("section").filter({ has: page.getByRole("heading", { name: B.walletEmpty }) }).last();
    await expect(wallet).toContainText(thai(plus(1)));
    await expect(wallet).toContainText(thai(plus(2)));
  }

  bookingBlocked = true;
  plan = { ...plan, wallet_negative_since: `${plus(-2)}T12:00:00+07:00` };
  await openWallet(page);
  await expect(page.getByRole("heading", { name: B.closedTitle })).toBeVisible();

  await session!.stubWrite("POST", /\/api\/host\/wallet\/topup$/, () => {
    bookingBlocked = false;
    plan = { ...PLAN, wallet_balance: 500 };
    return { body: { success: true, new_balance: 500 } };
  });
  await page.getByRole("button", { name: B.topUp, exact: true }).click();
  await page.getByRole("button", { name: B.goPay.split(" ")[0] }).click();
  await page.locator('input[type="file"]').setInputFiles(SLIP);
  await page.getByRole("button", { name: B.sendSlip }).click();
  await expect(page.getByRole("heading", { name: B.closedTitle })).toHaveCount(0);
  await expect(page.getByText(baht(500), { exact: true }).first()).toBeVisible();
});

test("wallet: an overdue invoice comes first, is paid here, and joins the paid ones", async ({ page }) => {
  plan = { ...PLAN, plan_type: "fixed_rate", wallet_balance: 0, invoices: [BILL] };
  invoices = [BILL];
  await session!.stubWrite("POST", /\/api\/host\/invoices\/inv-e2e\/pay$/, () => {
    const done = { ...BILL, status: "paid", paid_at: `${today}T03:00:00Z`, slip_trans_ref: "E2EREF", easyslip_verified: true };
    plan = { ...plan, invoices: [done] };
    invoices = [done];
    return { body: { success: true } };
  });
  await openWallet(page);
  await expect(page.getByRole("heading", { name: B.closedTitle })).toBeVisible();
  await expect(page.getByRole("tab", { name: W.bills })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: B.payBill, exact: true }).click();
  await page.locator('input[type="file"]').setInputFiles(SLIP);
  await page.getByRole("button", { name: B.sendSlip }).click();
  await expect(page.getByText(B.doneBill)).toBeVisible();
  await expect(page.getByRole("heading", { name: B.closedTitle })).toHaveCount(0);
  await expect(rows(page)).toContainText("E2EREF");
});

test("wallet: the filter finds money in that is not on the first page", async ({ page }) => {
  await openWallet(page);
  const items = rows(page);
  await expect(items).toHaveCount(10);
  await expect(page.getByText(`+${baht(1000)}`)).toHaveCount(0);
  await page.getByRole("button", { name: W.moneyIn }).click();
  await expect(items).toHaveCount(1);
  await expect(items).toContainText(`+${baht(1000)}`);
  await page.getByRole("button", { name: W.all, exact: true }).click();
  await page.getByRole("button", { name: W.more }).click();
  await expect(items).toHaveCount(13);
  await expect(page.getByRole("button", { name: W.more })).toHaveCount(0);
});

test("wallet: a Bangkok Bank slip that is not ready can be sent again", async ({ page }) => {
  let ready = false;
  await session!.stubWrite("POST", /\/api\/host\/wallet\/topup$/, () => ({ body: ready ? { success: true, new_balance: 1750 } : { verified: false, message: "Bangkok Bank slips need a few minutes. Please try again shortly." } }));
  await openWallet(page);
  await page.getByRole("button", { name: B.topUp, exact: true }).click();
  await page.getByRole("button", { name: B.goPay.split(" ")[0] }).click();
  await page.locator('input[type="file"]').setInputFiles(SLIP);
  const send = page.getByRole("button", { name: B.sendSlip });
  await send.click();
  await expect(page.getByRole("alert").filter({ hasText: B.slip_pending })).toContainText(B.slip_pending_next);
  ready = true;
  await send.click();
  await expect(title(page, W.title)).toBeVisible();
});
