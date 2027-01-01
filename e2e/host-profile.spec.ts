import { expect, test, type Page } from "@playwright/test";
import { HOST_STATE, T, clickNav, openDashboard, requireHost, startHostSession, type HostSession } from "./host-support";

/**
 * The host's โปรไฟล์: one topic at a time, with one PIN for the protected ones.
 * The profile is answered here; the login, the page and its requests are real. Nothing is saved: writes are stubbed.
 *
 *   E2E_HOST_STATE=e2e/.auth/host.json npx playwright test host-profile --workers=1
 */

test.use({ storageState: HOST_STATE });

const P = T.dashboardProfile;
const fill = (message: string, values: Record<string, string | number>) => Object.entries(values).reduce((text, [key, value]) => text.replace(`{${key}}`, String(value)), message);
const PIN = "1234";
const PROFILE = {
  id: "e2e-host", role: "owner", bookingBlocked: false, name: "สมหญิง ตัวอย่าง", avatar_url: null, line_user_id: null, line_token_tail: null,
  notification_preference: "sms", payment_display: "qr", bank_name: null, bank_account_number: null, bank_account_name: null, require_otp: true, hasPinSet: true,
  masked: { email: "s***@example.com", phone: "08x-xxx-x678", promptpay_id: "x-xxxx-xx678" },
};
const FULL = { email: "somying@example.com", phone: "0812345678", promptpay_id: "0812345678" };

let session: HostSession | undefined;

test.beforeEach(async ({ page }) => {
  requireHost();
  session = await startHostSession(page);
  await page.route(/\/api\/host\/profile$/, (route) => route.fulfill({ json: PROFILE }));
  // The real route's answer: the PIN is right or it is not.
  await session.stubWrite("POST", /\/api\/host\/reveal-sensitive$/, (request) =>
    request.postDataJSON().pin === PIN ? { body: FULL } : { status: 403, body: { error: "Incorrect PIN" } });
  await session.stubWrite("POST", /\/api\/history-log$/, () => ({ body: {} }));
});

test.afterEach(() => {
  if (!session) return; // skipped before it started (no saved login)
  expect(session.blockedWrites, "a write reached the network without a stub").toEqual([]);
  session = undefined;
});

/** What was saved; the PIN check and the history log are not saves. */
const saves = () => session!.writes.filter((w) => !/reveal-sensitive|history-log/.test(w.key));
const row = (page: Page, topic: string) => page.locator(`#topic-${topic}`);
const heading = (page: Page, name: string) => page.getByRole("heading", { level: 2, name, exact: true });
const openProfile = async (page: Page) => {
  await openDashboard(page, "/dashboard/profile");
  await expect(page.getByRole("heading", { level: 1, name: P.title })).toBeVisible();
};
const unlock = async (page: Page, pin = PIN) => {
  await page.locator("#profile-pin").fill(pin);
  await page.getByRole("button", { name: P.unlock, exact: true }).click();
};
const save = (page: Page, name = P.save) => page.getByRole("button", { name, exact: true }).click();

test("profile: a new name is saved on its own, and guests get it at once", async ({ page }) => {
  await session!.stubWrite("PATCH", /\/rest\/v1\/hosts\b/, () => ({ status: 204 }));
  await session!.stubWrite("POST", /\/api\/host\/refresh-guest-pages$/, () => ({ body: { success: true } }));
  await openProfile(page);
  await row(page, "who").click();
  await page.locator("#profile-name").fill("สมหญิง ใจดี");
  await save(page);
  await expect(row(page, "who")).toContainText("สมหญิง ใจดี");
  await expect.poll(() => saves().map((w) => w.key)).toEqual(["PATCH /rest/v1/hosts", "POST /api/host/refresh-guest-pages"]);
  expect(saves()[0].body).toEqual({ name: "สมหญิง ใจดี", avatar_url: null, updated_by: PROFILE.name });
});

test("profile: one PIN opens the phone number and the account, and a changed account is asked about", async ({ page }) => {
  await session!.stubWrite("POST", /\/api\/host\/update-sensitive$/, () => ({ body: { success: true, masked: {} } }));
  await openProfile(page);
  await row(page, "contact").click();
  await unlock(page, "9999");
  await expect(page.getByText(P.errorPinWrong)).toBeVisible();
  await expect(page.locator("#profile-pin")).toBeFocused();
  await unlock(page);
  await expect(page.locator("#profile-phone")).toHaveValue(FULL.phone);

  const back = page.getByRole("button", { name: P.backToSections });
  if (await back.isVisible()) await back.click();
  await row(page, "payout").click();
  await expect(page.locator("#profile-promptpay")).toHaveValue(FULL.promptpay_id);
  await page.getByRole("radio", { name: P.payBank }).check();
  await page.locator("#profile-bank").selectOption("กสิกรไทย");
  await page.locator("#profile-account").fill("000-0-00000-0");
  await page.locator("#profile-holder").fill("ตัวอย่าง");
  await save(page);
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("000-0-00000-0");
  expect(saves()).toEqual([]);
  await dialog.getByRole("button", { name: P.payoutConfirmGo }).click();
  await expect(row(page, "payout")).toContainText(fill(P.sumBank, { bank: "ธ.กสิกรไทย", tail: "000" }));
  expect(saves().map((w) => w.body)).toEqual([{ pin: PIN, payment_display: "bank", bank_name: "กสิกรไทย", bank_account_number: "000-0-00000-0", bank_account_name: "ตัวอย่าง" }]);
});

test("profile: leaving with unsaved edits asks first, by Back and by link", async ({ page, isMobile }) => {
  await openDashboard(page, "/dashboard/wallet");
  await clickNav(page, "/dashboard/profile");
  await expect(page).toHaveURL(/\/dashboard\/profile$/);
  await row(page, "who").click();
  await page.locator("#profile-name").fill("ยังไม่บันทึก");
  const dialog = page.getByRole("dialog");

  await page.goBack();
  await expect(dialog).toContainText(P.leaveTitle);
  await dialog.getByRole("button", { name: P.leaveStay }).click();
  await expect(page.locator("#profile-name")).toHaveValue("ยังไม่บันทึก");
  if (isMobile) {
    // On a phone Back leads to the list first.
    await page.goBack();
    await dialog.getByRole("button", { name: P.leaveConfirm }).click();
    await expect(row(page, "who")).toBeFocused();
    await expect(page).toHaveURL(/\/dashboard\/profile$/);
  } else {
    await clickNav(page, "/dashboard/calendar");
    await dialog.getByRole("button", { name: P.leaveConfirm }).click();
    await expect(page).toHaveURL(/\/dashboard\/calendar$/);
  }
  expect(saves()).toEqual([]);
});

test("profile: a wrong current password is said at the field, and nothing changes", async ({ page }) => {
  await page.route(/\/auth\/v1\/token\?grant_type=password/, (route) => route.fulfill({ status: 400, json: { error_code: "invalid_credentials", msg: "Invalid login credentials" } }));
  await openProfile(page);
  await row(page, "password").click();
  await page.locator("#profile-current").fill("Wrong_123");
  await page.locator("#profile-next").fill("New_12345");
  await page.locator("#profile-again").fill("New_12345");
  await save(page, P.savePassword);
  await expect(page.getByText(P.errorPasswordWrong)).toBeVisible();
  await expect(page.locator("#profile-current")).toBeFocused();
  expect(saves()).toEqual([]);
});

test("profile: open bookings stop the account from being deleted", async ({ page }) => {
  await session!.stubWrite("DELETE", /\/api\/auth\/delete-account$/, () => ({ status: 409, body: { error: "Open bookings", count: 2 } }));
  await openProfile(page);
  await row(page, "delete").click();
  const button = page.getByRole("button", { name: P.deleteButton, exact: true });
  await page.locator("#profile-pin").fill(PIN);
  await expect(button).toBeDisabled();
  await page.locator("#profile-word").fill(P.deleteConfirmWord);
  await button.click();
  await expect(heading(page, P.topicDelete)).toBeFocused();
  await expect(page.getByText(P.deleteStoppedTitle)).toBeVisible();
  await expect(page.getByText("2 รายการ")).toBeVisible();
  await expect(page).toHaveURL(/\/dashboard\/profile$/);
  expect(saves().map((w) => w.body)).toEqual([{ pin: PIN }]);
});

test("profile: money still owed stops the account from being deleted", async ({ page }) => {
  await session!.stubWrite("DELETE", /\/api\/auth\/delete-account$/, () => ({ status: 409, body: { error: "OWES_MONEY", amount: 3250 } }));
  await openProfile(page);
  await row(page, "delete").click();
  await page.locator("#profile-pin").fill(PIN);
  await page.locator("#profile-word").fill(P.deleteConfirmWord);
  await page.getByRole("button", { name: P.deleteButton, exact: true }).click();
  await expect(heading(page, P.topicDelete)).toBeFocused();
  await expect(page.getByText("฿3,250")).toBeVisible();
  await expect(page).toHaveURL(/\/dashboard\/profile$/);
});

test("profile: a failed read offers another try, not a new sign-up", async ({ page }) => {
  await page.route(/\/api\/host\/profile$/, (route) => route.fulfill({ status: 500, json: {} }));
  await openProfile(page);
  await expect(page.getByText(P.loadFailedTitle)).toBeVisible();
  await expect(page.getByRole("button", { name: P.retry })).toBeVisible();
});
