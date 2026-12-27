import { expect, test, type Page } from "@playwright/test";
import { HOST_STATE, T, clickNav, openDashboard, requireHost, startHostSession, type HostSession } from "./host-support";

/**
 * The host's ส่วนลด/ผู้แนะนำ: making a code, turning codes off, and recording what a referrer was paid.
 * The codes and the bookings made with them are answered here; the login, the page and its requests are real.
 * Writes are stubbed.
 *
 *   E2E_HOST_STATE=e2e/.auth/host.json npx playwright test host-promo-codes --workers=1
 */

test.use({ storageState: HOST_STATE });

const P = T.dashboardPromoCodes;
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
const plus = (days: number) => new Date(Date.parse(today) + days * 86_400_000).toISOString().slice(0, 10);
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const CODE = {
  id: id(1), homestay_id: id(9), code: "E2EANN", discount_type: "percentage", discount_value: 10, recommender_name: "ครูอี", recommender_phone: "0812345678",
  recommender_promptpay: "0812345678", recommender_note: null, commission_type: "percentage", commission_value: 5, start_at: null, expires_at: null, max_uses: null,
  times_used: 2, one_use_per_guest: true, is_active: true, created_at: `${plus(-30)}T03:00:00Z`,
};
const use = (n: number, guest: string, checkIn: string, checkOut: string) => ({
  id: id(n), promo_code_id: CODE.id, group_id: null, discount_amount: 300, commission_amount: 150, payout_status: "pending", paid_at: null, paid_note: null,
  created_at: `${plus(-5)}T03:00:00Z`, created_by: guest, booking: { id: id(n + 100), group_id: null, guest_name: guest, check_in: checkIn, check_out: checkOut, status: "confirmed" },
});

let session: HostSession | undefined;

test.beforeEach(async ({ page }) => {
  requireHost();
  session = await startHostSession(page);
  // Every change is logged as well.
  await session.stubWrite("POST", /\/api\/history-log$/, () => ({ body: { success: true } }));
  const answer = (url: RegExp, body: unknown) => page.route(url, (route) => (route.request().method() === "GET" ? route.fulfill({ json: body }) : route.fallback()));
  await answer(/\/rest\/v1\/homestays\?.*promo_codes_enabled/, { id: id(9), slug: "e2e-baan-doi", promo_codes_enabled: true });
  await answer(/\/rest\/v1\/promo_codes\?/, [CODE]);
  await answer(/\/rest\/v1\/promo_redemptions\?/, [use(21, "แขก ยังพัก", today, plus(1)), use(22, "แขก กลับแล้ว", plus(-3), plus(-1))]);
});

test.afterEach(() => {
  if (!session) return; // skipped before it started (no saved login)
  expect(session.blockedWrites, "a write reached the network without a stub").toEqual([]);
  session = undefined;
});

const isPhone = (page: Page) => page.viewportSize()!.width < 1024;
const openCode = async (page: Page) => {
  await openDashboard(page, "/dashboard/promo-codes");
  await page.getByRole("listitem").getByRole("button", { name: CODE.code }).click();
  await expect(page.getByRole("heading", { level: 2, name: CODE.code })).toBeVisible();
};

test("promo codes: a blank discount is refused, and the new code is sent as typed", async ({ page }) => {
  await session!.stubWrite("POST", /\/rest\/v1\/promo_codes\b/, () => ({ status: 201, body: { id: CODE.id } }));
  await openDashboard(page, "/dashboard/promo-codes");
  await page.getByRole("button", { name: P.create }).click();
  const form = page.locator("form");
  await form.getByRole("button", { name: P.suggest }).click();
  await expect(form.getByLabel(P.codeLabel, { exact: true })).toHaveValue(/^EBD\d{3}$/);
  await form.getByRole("switch", { name: P.hasReferrer }).click();
  await form.getByLabel(P.nameLabel).fill("ครูใหม่");
  await form.getByRole("button", { name: P.create }).click();
  await expect(form.getByText(P.valueRequired)).toBeVisible();
  await expect(form.getByText(P.feeRequired)).toBeVisible();
  await expect(form.getByRole("spinbutton", { name: P.discountLabel })).toBeFocused();

  await form.getByRole("spinbutton", { name: P.discountLabel }).fill("0");
  await form.getByRole("spinbutton", { name: P.feePerUse }).fill("5");
  await form.getByRole("button", { name: P.create }).click();
  await expect(page.getByText(P.created)).toBeVisible();
  await expect.poll(() => session!.writes.map((w) => w.key)).toEqual(["POST /rest/v1/promo_codes", "POST /api/history-log"]);
  expect(session!.writes[0].body).toMatchObject({ discount_type: "percentage", discount_value: 0, recommender_name: "ครูใหม่", commission_value: 5, start_at: null, expires_at: null, max_uses: null });
});

test("promo codes: only a guest who has left is ticked, and only the ticked one is recorded", async ({ page }) => {
  await session!.stubWrite("POST", /\/api\/host\/promo-redemptions\/[^/]+\/mark-paid$/, () => ({ body: { success: true } }));
  await openDashboard(page, "/dashboard/promo-codes");
  await page.getByRole("tab", { name: P.referrers }).click();
  await page.getByRole("listitem").getByRole("button", { name: "ครูอี" }).click();
  const left = page.getByRole("checkbox", { name: "แขก กลับแล้ว" });
  const staying = page.getByRole("checkbox", { name: "แขก ยังพัก" });
  await expect(left).toBeChecked();
  await expect(staying).not.toBeChecked();

  await staying.check();
  await page.getByRole("button", { name: P.recordPaid.replace("{amount}", "฿300") }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(P.payEarly.replace("{count}", "1"));
  await dialog.getByRole("button", { name: P.goBack }).click();
  await staying.uncheck();
  await page.getByRole("button", { name: P.recordPaid.replace("{amount}", "฿150") }).click();
  await expect(dialog).not.toContainText(P.payEarly.replace("{count}", "1"));
  await dialog.getByLabel(P.payNote).fill("โอนแล้ว");
  await dialog.getByRole("button", { name: P.payGo }).click();
  await expect(page.getByText(P.paidDone)).toBeVisible();
  expect(session!.writes).toEqual([{ key: `POST /api/host/promo-redemptions/${id(22)}/mark-paid`, body: { paid_note: "โอนแล้ว" } }]);
});

test("promo codes: a guest opens their booking", async ({ page }) => {
  await openCode(page);
  await page.getByRole("link", { name: P.openBooking.replace("{guest}", "แขก กลับแล้ว") }).click();
  await expect(page).toHaveURL(new RegExp(`/dashboard/bookings\\?booking=${id(122)}`));
});

test("promo codes: turning every code off asks first, and Esc leaves them on", async ({ page }) => {
  await openDashboard(page, "/dashboard/promo-codes");
  const master = page.getByRole("switch", { name: P.masterLabel });
  await master.click();
  await expect(page.getByRole("dialog")).toContainText(P.offAllTitle);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(master).toBeChecked();
  await expect(master).toBeFocused();
});

test("promo codes: unsaved edits are asked about, by the menu and by Back", async ({ page }) => {
  await openCode(page);
  await page.getByRole("button", { name: P.edit, exact: true }).click();
  const value = page.getByRole("spinbutton", { name: P.discountLabel });
  await value.fill("15");

  await clickNav(page, "/dashboard/rooms");
  const dialog = page.getByRole("dialog").filter({ hasText: P.leaveTitle });
  await dialog.getByRole("button", { name: P.leaveStay }).click();
  await expect(dialog).toHaveCount(0);
  if (isPhone(page)) await page.keyboard.press("Escape"); // the menu's drawer

  await page.goBack();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: P.leaveStay }).click();
  await expect(value).toHaveValue("15");
  await page.goBack();
  await dialog.getByRole("button", { name: P.leaveGo }).click();
  await expect(value).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 2, name: CODE.code })).toBeVisible();

  if (!isPhone(page)) return;
  await page.goBack();
  await expect(page.getByRole("heading", { level: 2, name: CODE.code })).toHaveCount(0);
  await expect(page.getByRole("listitem").getByRole("button", { name: CODE.code })).toBeFocused();
});
