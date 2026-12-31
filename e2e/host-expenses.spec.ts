import { expect, test, type Page } from "@playwright/test";
import { HOST_STATE, T, clickNav, openDashboard, requireHost, startHostSession, type HostSession } from "./host-support";
import { billingTodayStr } from "../src/lib/billing-dates";

/**
 * Income & Expenses (/dashboard/expenses, owner only): the month summary, adding
 * an expense, correcting and deleting one, and the bookings behind the income. The month's data is stubbed (the page reads
 * nothing else), and so are the writes.
 *
 *   E2E_HOST_STATE=e2e/.auth/host.json npx playwright test host-expenses --workers=1
 */

test.use({ storageState: HOST_STATE });

const E = T.expenses;
const MONTH = billingTodayStr().slice(0, 7);
const WAGES_ID = "5f0b6f0e-1111-4111-8111-111111111111";
const STAY_ID = "5f0b6f0e-3333-4333-8333-333333333333";
const MONTH_DATA = {
  month: MONTH,
  revenue: 48500,
  commission: 2910,
  planFees: 0,
  aiFees: 0,
  totalExpenses: 9200,
  net: 36390,
  previousNet: 21000,
  bookings: [
    { id: STAY_ID, guest_name: "สมชาย ใจดี", check_in: `${MONTH}-02`, check_out: `${MONTH}-04`, booking_source: "guest", total_price: 30000, amount_paid: 15000, room: { name: "บ้านริมน้ำ" } },
    { id: "5f0b6f0e-4444-4444-8444-444444444444", guest_name: "Emma Wilson", check_in: `${MONTH}-01`, check_out: `${MONTH}-02`, booking_source: "phone", total_price: 18500, amount_paid: 18500, room: { name: "บ้านต้นสน" } },
  ],
  expenses: [
    { id: WAGES_ID, spent_on: `${MONTH}-01`, category: "wages", amount: 6000, note: "แม่บ้าน 2 คน" },
    { id: "5f0b6f0e-2222-4222-8222-222222222222", spent_on: `${MONTH}-01`, category: "utilities", amount: 3200, note: null },
  ],
};

let session: HostSession | undefined;

/** Answers the page's month reads; returns the months it asked for ("" = this month). */
async function stubMonth(page: Page, status = 200) {
  const asked: string[] = [];
  await page.route(/\/api\/host\/expenses(\?|$)/, (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const month = new URL(route.request().url()).searchParams.get("month") ?? "";
    asked.push(month);
    return status === 200
      ? route.fulfill({ status, contentType: "application/json", body: JSON.stringify({ ...MONTH_DATA, month: month || MONTH }) })
      : route.fulfill({ status, contentType: "application/json", body: JSON.stringify({ error: "Failed to load" }) });
  });
  return asked;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** An expense's row: its label starts with the action, then the category. */
const rowButton = (category: string) => new RegExp(`^${escape(E.editAria.split("{")[0])}${escape(category)}`);
/** No sideways scrolling, whatever is on the page. */
const fits = (page: Page) => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

test.beforeEach(async ({ page }) => {
  requireHost();
  session = await startHostSession(page);
});

test.afterEach(() => {
  if (!session) return; // skipped before it started (no saved login)
  expect(session.blockedWrites, "a write reached the network without a stub").toEqual([]);
  session = undefined;
});

test("the owner's menu opens the month summary: income, charges, expenses and net profit", async ({ page }, testInfo) => {
  await stubMonth(page);
  await openDashboard(page, "/dashboard");
  await clickNav(page, "/dashboard/expenses");
  await expect(page).toHaveURL(/\/dashboard\/expenses$/);

  const summary = page.getByRole("region", { name: new RegExp(escape(E.summaryAria.split("{")[0].trim())) });
  await expect(summary.getByText(E.net, { exact: true })).toBeVisible();
  await expect(summary.getByText("฿36,390")).toBeVisible();
  await expect(summary.getByText(E.lastMonth.replace("{amount}", "฿21,000"))).toBeVisible();
  await expect(summary.getByText("฿48,500")).toBeVisible();
  await expect(summary.getByText(T.dashboard.owesAmount.replace("{amount}", "฿15,000"))).toBeVisible();
  // One line for the platform's charges, naming only the ones there are; each one is in the list.
  await expect(summary.getByText("−฿2,910")).toBeVisible();
  await expect(summary.getByText(E.commission, { exact: true })).toBeVisible();
  await expect(summary.getByText(E.planFees)).toHaveCount(0); // nothing paid for a plan this month
  await expect(summary.getByText("−฿9,200")).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "แม่บ้าน 2 คน" })).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: E.fromWallet })).toBeVisible();
  // This is the current month: nothing to move forward to.
  await expect(page.getByRole("button", { name: E.nextMonth })).toBeDisabled();

  await fits(page);
  await page.screenshot({ path: testInfo.outputPath("expenses.png"), fullPage: true });
});

test("the income list names what is unpaid and opens that booking", async ({ page }, testInfo) => {
  await stubMonth(page);
  await openDashboard(page, "/dashboard/expenses");
  await page.getByRole("tab", { name: new RegExp(`^${escape(E.in)} `) }).click();

  const row = page.getByRole("tabpanel").getByRole("link", { name: /สมชาย ใจดี/ });
  await expect(row).toContainText(T.dashboard.owesAmount.replace("{amount}", "฿15,000"));
  await fits(page);
  await page.screenshot({ path: testInfo.outputPath("income.png"), fullPage: true });
  await expect(row).toHaveAttribute("href", `/dashboard/bookings?booking=${STAY_ID}`);
});

test("adding an expense checks the form, then saves it for the session's host", async ({ page }, testInfo) => {
  const asked = await stubMonth(page);
  await session!.stubWrite("POST", /\/api\/host\/expenses$/, () => ({ status: 201, body: { id: "new-1" } }));
  await openDashboard(page, "/dashboard/expenses");

  await page.getByRole("button", { name: E.add }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: E.save }).click();
  await expect(dialog.getByText(E.errorCategory)).toBeVisible();
  await expect(dialog.getByText(E.errorAmountRequired)).toBeVisible();
  // The first field with an error takes focus.
  await expect(dialog.getByRole("button", { name: E.categories.utilities })).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath("add-dialog-errors.png") });

  await dialog.getByLabel(E.amount).fill("450");
  await dialog.getByRole("button", { name: E.categories.laundry }).click();
  // No later month to pick a day from. Escape closes the calendar first, then the form; the amount stays.
  await dialog.locator("#expense-date").click();
  await expect(dialog.getByRole("button", { name: T.dashboardRooms.nextMonth })).toBeDisabled();
  await page.screenshot({ path: testInfo.outputPath("add-dialog-calendar.png") });
  await page.keyboard.press("Escape");
  await expect(dialog.getByRole("grid")).toHaveCount(0);
  await expect(dialog.getByLabel(E.amount)).toHaveValue("450");
  await dialog.getByLabel(E.note).fill("ผ้าปูที่นอน");
  await dialog.getByRole("button", { name: E.save }).click();

  await expect(page.getByText(E.saved)).toBeVisible();
  await expect(dialog).toBeHidden();
  expect(session!.writes).toEqual([
    {
      key: "POST /api/host/expenses",
      body: { spent_on: billingTodayStr(), category: "laundry", amount: 450, note: "ผ้าปูที่นอน" },
    },
  ]);
  // The month the expense landed in is read again.
  await expect.poll(() => asked.at(-1)).toBe(MONTH);
});

test("deleting asks first, then removes that expense", async ({ page }) => {
  await stubMonth(page);
  await session!.stubWrite("DELETE", /\/api\/host\/expenses\/[0-9a-f-]+$/, () => ({ body: { ok: true } }));
  await openDashboard(page, "/dashboard/expenses");

  await page.getByRole("button", { name: rowButton(E.categories.wages) }).click();
  const form = page.getByRole("dialog", { name: E.editTitle });
  await form.getByRole("button", { name: E.remove }).click();
  const question = page.getByRole("dialog", { name: E.removeTitle });
  await expect(question.getByText("฿6,000")).toBeVisible();
  // Keeping it goes back to the form, at the button that asked.
  await question.getByRole("button", { name: E.keep }).click();
  await expect(form.getByRole("button", { name: E.remove })).toBeFocused();
  await form.getByRole("button", { name: E.remove }).click();
  await question.getByRole("button", { name: E.removeGo, exact: true }).click();

  await expect(page.getByText(E.removed)).toBeVisible();
  expect(session!.writes.map((w) => w.key)).toEqual([`DELETE /api/host/expenses/${WAGES_ID}`]);
  // The deleted row is gone; focus lands on the add button, not the top of the page.
  await expect(page.getByRole("button", { name: E.add })).toBeFocused();
});

test("tapping a row opens it filled in, and saving corrects that expense", async ({ page }) => {
  const asked = await stubMonth(page);
  await session!.stubWrite("PATCH", /\/api\/host\/expenses\/[0-9a-f-]+$/, () => ({ body: { id: WAGES_ID } }));
  await openDashboard(page, "/dashboard/expenses");

  const row = page.getByRole("button", { name: rowButton(E.categories.wages) });
  await row.click();
  const dialog = page.getByRole("dialog", { name: E.editTitle });
  // Closing it changes nothing, and goes back to the row.
  await page.keyboard.press("Escape");
  await expect(row).toBeFocused();
  await row.click();
  await expect(dialog.getByLabel(E.amount)).toHaveValue("6,000");
  await expect(dialog.getByLabel(E.note)).toHaveValue("แม่บ้าน 2 คน");
  await dialog.getByLabel(E.amount).fill("6500");
  await dialog.getByRole("button", { name: E.save }).click();

  await expect(page.getByText(E.updated)).toBeVisible();
  await expect(row).toBeFocused();
  expect(session!.writes).toEqual([
    {
      key: `PATCH /api/host/expenses/${WAGES_ID}`,
      body: { spent_on: `${MONTH}-01`, category: "wages", amount: 6500, note: "แม่บ้าน 2 คน" },
    },
  ]);
  await expect.poll(() => asked.at(-1)).toBe(MONTH);
});

test("an earlier month offers the way back to this month", async ({ page }) => {
  const asked = await stubMonth(page);
  await openDashboard(page, "/dashboard/expenses");
  const back = page.getByRole("button", { name: E.thisMonth, exact: true });
  await expect(back).toHaveCount(0); // already on this month

  await page.getByRole("button", { name: E.prevMonth }).click();
  await page.getByRole("button", { name: E.prevMonth }).click();
  await back.click();
  await expect.poll(() => asked.at(-1)).toBe(MONTH);
  await expect(back).toHaveCount(0);

  // Or straight to any month, from its name.
  await page.getByRole("button", { name: new RegExp(escape(E.chooseMonth)) }).click();
  await page.getByRole("button", { name: E.prevYear }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^มกราคม/ }).click();
  await expect.poll(() => asked.at(-1)).toBe(`${Number(MONTH.slice(0, 4)) - 1}-01`);
});

test("a failed load says so and retries", async ({ page }) => {
  const asked = await stubMonth(page, 500);
  await openDashboard(page, "/dashboard/expenses");

  await expect(page.getByRole("alert").filter({ hasText: E.errorLoad })).toBeVisible();
  const before = asked.length; // dev's StrictMode runs the first load twice
  await page.getByRole("button", { name: E.retry }).click();
  await expect.poll(() => asked.length).toBe(before + 1);
});
