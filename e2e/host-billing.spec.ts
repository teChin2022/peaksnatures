import { expect, test, type Page } from "@playwright/test";
import { HOST_STATE, T, openDashboard, requireHost, startHostSession, type HostSession } from "./host-support";

/**
 * The host's การเรียกเก็บเงิน: choosing a plan, paying for it, and what stands in the way.
 * The plan is answered here; the login, the page and its requests are real. Nothing is paid: writes are stubbed.
 *
 *   E2E_HOST_STATE=e2e/.auth/host.json npx playwright test host-billing --workers=1
 */

test.use({ storageState: HOST_STATE });

const B = T.billing;
const baht = (n: number) => `฿${n.toLocaleString("en-US")}`;
const fill = (message: string, values: Record<string, string | number>) => Object.entries(values).reduce((text, [key, value]) => text.replace(`{${key}}`, String(value)), message);
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
const plus = (days: number) => new Date(Date.parse(today) + days * 86_400_000).toISOString().slice(0, 10);

const PLAN = {
  plan_type: "commission", plan_free_expires_at: null, plan_pending_type: null, plan_pending_effective_at: null, plan_pending_term_months: null,
  wallet_balance: 1250, wallet_negative_since: null, wallet_credit_limit: 0, effective_commission_pct: 3, effective_quick_commission_pct: 1, effective_fixed_rate: 590,
  fixed_rate_term_months: null, fixed_rate_term_started_at: null, fixed_rate_term_ends_at: null,
  fixed_rate_term_tiers: [{ months: 1, discount_pct: 0 }, { months: 6, discount_pct: 8 }],
  // Not a real account: the code must not be payable.
  platform_payment: { promptpay_id: "0000000000", bank_name: "ธนาคารตัวอย่าง", bank_account_number: "000-0-00000-0", bank_account_name: "E2E", payment_display: "bank" },
  invoices: [], recent_transactions: [],
};
const TERM = { plan_type: "fixed_rate", fixed_rate_term_months: 6, fixed_rate_term_ends_at: plus(95) };
const QUOTE = { error: "PAYMENT_REQUIRED", amount: 3371, stub_amount: 114, term_amount: 3257, period_start: today, period_end: plus(186), term_months: 6, discount_pct: 8 };
const SLIP = { name: "slip.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64") };

let session: HostSession | undefined;
/** What the page reads next. */
let plan: Record<string, unknown>;

test.beforeEach(async ({ page }) => {
  requireHost();
  session = await startHostSession(page);
  plan = PLAN;
  await page.route(/\/api\/host\/billing$/, (route) => route.fulfill({ json: plan }));
});

test.afterEach(() => {
  if (!session) return; // skipped before it started (no saved login)
  expect(session.blockedWrites, "a write reached the network without a stub").toEqual([]);
  session = undefined;
});

const openBilling = async (page: Page) => {
  await openDashboard(page, "/dashboard/billing");
  await expect(page.getByText(B.yourPlan)).toBeVisible();
};
const title = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });

test("billing: choosing 6 months, paying, and landing on the new plan", async ({ page }) => {
  await session!.stubWrite("POST", /\/api\/host\/plan\/switch$/, () => ({ status: 402, body: QUOTE }));
  await session!.stubWrite("POST", /\/api\/host\/plan\/activate$/, () => {
    plan = { ...PLAN, ...TERM };
    return { body: { success: true } };
  });
  await openBilling(page);
  await page.getByRole("button", { name: B.fixedRatePlan }).click();
  await expect(title(page, B.toFixedRate)).toBeFocused();
  await page.getByRole("radio", { name: fill(B.nMonths, { n: 6 }) }).check();
  await page.getByRole("button", { name: B.goPay.split(" ")[0] }).click();

  await expect(title(page, B.payBill)).toBeVisible();
  await expect(page.getByText(baht(QUOTE.amount), { exact: true })).toBeVisible();
  const send = page.getByRole("button", { name: B.sendSlip });
  await expect(send).toBeDisabled();
  await page.locator('input[type="file"]').setInputFiles(SLIP);
  await expect(page.getByRole("img", { name: B.pickedSlip })).toBeVisible();
  await send.click();
  await expect(page.getByText(B.doneFixedRate)).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: B.fixedRatePlan })).toBeVisible();
  await expect(page.getByText(fill(B.daysLeft, { n: 96 }))).toBeVisible();
  expect(session!.writes.map((w) => w.key)).toEqual(["POST /api/host/plan/switch", "POST /api/host/plan/activate"]);
  expect(session!.writes[0].body).toEqual({ plan_type: "fixed_rate", term_months: 6 });
  // The steps took their history entries with them: one Back leaves the page.
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(/\/dashboard\/billing$/);
});

test("billing: Back goes one step at a time, and asks before losing a slip", async ({ page }) => {
  await session!.stubWrite("POST", /\/api\/host\/plan\/switch$/, () => ({ status: 402, body: QUOTE }));
  await openDashboard(page, "/dashboard");
  await page.goto("/dashboard/billing");
  await page.getByRole("button", { name: B.fixedRatePlan }).click();
  await page.getByRole("button", { name: B.goPay.split(" ")[0] }).click();
  await expect(title(page, B.payBill)).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles(SLIP);

  await page.goBack();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(B.leaveTitle);
  await dialog.getByRole("button", { name: B.leaveStay, exact: true }).click();
  await expect(page.getByRole("button", { name: B.sendSlip })).toBeEnabled();
  await page.goBack();
  await dialog.getByRole("button", { name: B.leaveGo, exact: true }).click();
  await expect(title(page, B.toFixedRate)).toBeVisible();
  await page.goBack();
  await expect(title(page, B.title)).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("billing: a refused slip says what to do with the money", async ({ page }) => {
  await session!.stubWrite("POST", /\/api\/host\/invoices\/inv-e2e\/pay$/, () => ({ status: 400, body: { verified: false, message: "Amount mismatch: expected ฿590, got ฿59" } }));
  plan = {
    ...PLAN, plan_type: "fixed_rate", fixed_rate_term_months: 1, fixed_rate_term_ends_at: plus(-1),
    invoices: [{ id: "inv-e2e", amount: 590, period_start: today, period_end: plus(29), status: "pending", due_date: today, paid_at: null, term_months: 1, discount_pct: 0, slip_trans_ref: null, easyslip_verified: false }],
  };
  await openBilling(page);
  await expect(page.getByText(B.payBillFirst)).toBeVisible();
  await page.getByRole("button", { name: B.payBill, exact: true }).click();
  await page.locator('input[type="file"]').setInputFiles(SLIP);
  await page.getByRole("button", { name: B.sendSlip }).click();
  await expect(page.getByRole("alert").filter({ hasText: B.slip_amount })).toContainText(T.home.contactEmailValue);
  await expect(page.getByRole("button", { name: B.sendSlip })).toBeDisabled();
});

test("billing: an old unpaid invoice comes before the plan", async ({ page }) => {
  await session!.stubWrite("POST", /\/api\/host\/plan\/switch$/, () => ({ status: 402, body: { error: "UNPAID_INVOICE", invoice_id: "inv-old", amount: 590, due_date: plus(-20) } }));
  await openBilling(page);
  await page.getByRole("button", { name: B.fixedRatePlan }).click();
  await page.getByRole("button", { name: B.goPay.split(" ")[0] }).click();
  await expect(page.getByText(B.payBillFirst)).toBeVisible();
  await expect(title(page, B.payBill)).toBeVisible();
  await expect(page.getByText(baht(590), { exact: true })).toBeVisible();
});

for (const [name, status, error, reason, link, resend] of [
  ["a wallet that fell below zero", 402, "Top up your wallet to at least ฿0 before switching to Fixed Rate.", "slip_wallet", "/dashboard/wallet?topup=1", true],
  ["a payment that could not be saved", 500, "Failed to activate plan", "slip_unsaved", `mailto:${T.home.contactEmailValue}`, false],
] as const) {
  test(`billing: ${name} says what to do with the money`, async ({ page }) => {
    await session!.stubWrite("POST", /\/api\/host\/plan\/switch$/, () => ({ status: 402, body: QUOTE }));
    await session!.stubWrite("POST", /\/api\/host\/plan\/activate$/, () => ({ status, body: { error } }));
    await openBilling(page);
    await page.getByRole("button", { name: B.fixedRatePlan }).click();
    await page.getByRole("button", { name: B.goPay.split(" ")[0] }).click();
    await page.locator('input[type="file"]').setInputFiles(SLIP);
    const send = page.getByRole("button", { name: B.sendSlip });
    await send.click();
    const alert = page.getByRole("alert").filter({ hasText: B[reason] });
    await expect(alert).toBeVisible();
    await expect(alert.getByRole("link")).toHaveAttribute("href", link);
    await (resend ? expect(send).toBeEnabled() : expect(send).toBeDisabled());
    await alert.scrollIntoViewIfNeeded();
    await page.screenshot({ path: test.info().outputPath(`${reason}.png`) });
  });
}

test("billing: an unpaid renewal can be left for another term or for Commission", async ({ page }) => {
  // 12 months billed again on the 1st of this month. Issuing the bill moved the term on.
  const first = `${today.slice(0, 7)}-01`;
  const end = new Date(Date.UTC(Number(first.slice(0, 4)) + 1, Number(first.slice(5, 7)) - 1, 0)).toISOString().slice(0, 10);
  plan = {
    ...PLAN, plan_type: "fixed_rate", fixed_rate_term_months: 12, fixed_rate_term_started_at: first, fixed_rate_term_ends_at: end,
    fixed_rate_term_tiers: [...PLAN.fixed_rate_term_tiers, { months: 12, discount_pct: 15 }],
    invoices: [{ id: "inv-renewal", amount: 6018, period_start: first, period_end: end, status: "pending", due_date: first, paid_at: null, term_months: 12, discount_pct: 15, slip_trans_ref: null, easyslip_verified: false }],
  };
  await session!.stubWrite("POST", /\/api\/host\/plan\/switch$/, () => {
    plan = PLAN;
    return { body: { success: true, plan_type: "commission" } };
  });
  const cancelled = page.getByText(fill(B.replacesBill, { amount: baht(6018) }));
  await openBilling(page);
  await expect(page.getByRole("button", { name: B.payBill, exact: true })).toBeVisible();
  await expect(cancelled).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("renewal.png"), fullPage: true });

  await page.getByRole("button", { name: B.otherTerm }).click();
  await expect(title(page, B.payTerm)).toBeFocused();
  await expect(cancelled).toBeVisible();
  await expect(page.getByRole("radio", { name: fill(B.nMonths, { n: 1 }), exact: false }).first()).toBeChecked();
  await expect(page.getByRole("button", { name: fill(B.goPay, { amount: baht(590) }) })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("other-term.png"), fullPage: true });
  await page.getByRole("button", { name: B.back, exact: true }).click();

  await page.getByRole("button", { name: new RegExp(`^${B.commissionPlan}`) }).click();
  await expect(cancelled).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("to-commission.png"), fullPage: true });
  expect(session!.writes).toEqual([]);
  await page.getByRole("button", { name: B.switchGo, exact: true }).click();
  await expect(page.getByText(B.doneCommission)).toBeVisible();
  expect(session!.writes).toEqual([{ key: "POST /api/host/plan/switch", body: { plan_type: "commission", invoice_id: "inv-renewal" } }]);
});

test("billing: leaving a paid term says how many days go, and sends nothing until confirmed", async ({ page }) => {
  plan = { ...PLAN, ...TERM };
  await session!.stubWrite("POST", /\/api\/host\/plan\/switch$/, () => {
    plan = PLAN;
    return { body: { success: true, plan_type: "commission", forfeited_days: 96 } };
  });
  await openBilling(page);
  await page.getByRole("button", { name: B.commissionPlan }).click();
  const lose = page.getByRole("button", { name: fill(B.switchAndLose, { days: 96 }) });
  await expect(lose).toBeVisible();
  expect(session!.writes).toEqual([]);
  await lose.click();
  await expect(page.getByText(B.doneCommission)).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: B.commissionPlan })).toBeVisible();
  expect(session!.writes).toEqual([{ key: "POST /api/host/plan/switch", body: { plan_type: "commission" } }]);
});

test("billing: 'see all' opens the invoices, not the wallet's other list", async ({ page }) => {
  plan = { ...PLAN, ...TERM, invoices: [{ id: "paid", amount: 3257, period_start: plus(-87), period_end: plus(95), status: "paid", due_date: plus(-87), paid_at: `${plus(-87)}T02:00:00Z`, term_months: 6, discount_pct: 8, slip_trans_ref: null, easyslip_verified: true }] };
  await openBilling(page);
  await page.getByRole("link", { name: B.seeAll }).click();
  await expect(page).toHaveURL(/\/dashboard\/wallet\?tab=invoices$/);
  await expect(page.getByRole("tab", { name: T.walletPage.bills })).toHaveAttribute("aria-selected", "true");
});
