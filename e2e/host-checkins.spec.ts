import { expect, test, type Page } from "@playwright/test";
import { HOST_STATE, T, openDashboard, requireHost, startHostSession, type HostSession } from "./host-support";

/**
 * The host's เช็คอินวันนี้: checking a guest in, cash on the way out, checking out.
 * Few hosts have guests both coming and leaving on the day a test runs, so the day's
 * bookings are answered here; the login, the page and its requests are real. Writes are stubbed.
 *
 *   E2E_HOST_STATE=e2e/.auth/host.json npx playwright test host-checkins --workers=1
 */

test.use({ storageState: HOST_STATE });

const C = T.checkins;
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
const plus = (days: number) => new Date(Date.parse(today) + days * 86_400_000).toISOString().slice(0, 10);
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const booking = (n: number, over: Record<string, unknown>) => ({
  id: id(n), homestay_id: id(1), group_id: null, room_id: id(2), guest_name: "E2E", guest_phone: "0812345678", check_in: today, check_out: plus(2), num_guests: 2,
  total_price: 3000, amount_paid: 1500, status: "confirmed", checked_in_at: null, checked_out_at: null, booking_source: "guest", easyslip_verified: true,
  payment_slip_hash: "e2e", payment_slip_url: null, selected_options: null, notes: null, ...over,
});
const DAY = [
  booking(11, { guest_name: "แขกมา สองหลัง", group_id: id(9) }),
  booking(12, { guest_name: "แขกมา สองหลัง", group_id: id(9), room_id: id(3) }),
  booking(13, { guest_name: "แขกกลับ ยังค้าง", check_in: plus(-1), check_out: today }),
];

let session: HostSession | undefined;

test.beforeEach(async ({ page }) => {
  requireHost();
  session = await startHostSession(page);
  const answer = (table: string, body: unknown) =>
    page.route(new RegExp(`/rest/v1/${table}\\?`), (route) => (route.request().method() === "GET" ? route.fulfill({ json: body }) : route.fallback()));
  await answer("bookings", DAY);
  await answer("rooms", [{ id: id(2), name: "บ้านหนึ่ง" }, { id: id(3), name: "บ้านสอง" }]);
  await answer("booking_attachments", []);
});

test.afterEach(() => {
  if (!session) return; // skipped before it started (no saved login)
  expect(session.blockedWrites, "a write reached the network without a stub").toEqual([]);
  session = undefined;
});

const guest = (page: Page, name: string) => page.getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3 }) }).filter({ hasText: name });

test("check-ins: a guest with two houses is checked in with one tap", async ({ page }) => {
  await session!.stubWrite("POST", /\/api\/bookings\/host-checkin$/, () => ({ body: { success: true, checked_in_at: new Date().toISOString() } }));
  await openDashboard(page, "/dashboard/checkins");
  const entry = guest(page, "แขกมา สองหลัง");
  await expect(entry).toHaveCount(1);
  await expect(entry).toContainText("บ้านสอง, บ้านหนึ่ง");
  await entry.getByRole("button", { name: C.checkInGuest.replace("{guest}", "แขกมา สองหลัง") }).click();
  await expect(entry).toContainText(C.checkedIn);
  expect(session!.writes.map((w) => (w.body as { booking_id: string }).booking_id).sort()).toEqual([id(11), id(12)]);
});

test("check-ins: a guest who leaves owing pays in cash first, then checks out", async ({ page }) => {
  await session!.stubWrite("POST", /\/api\/bookings\/host-cash-balance$/, () => ({ body: { success: true, amount_paid: 3000 } }));
  await session!.stubWrite("PATCH", /\/rest\/v1\/bookings\b/, () => ({ status: 204 }));
  await session!.stubWrite("POST", /\/api\/history-log$/, () => ({ body: { ok: true } }));
  // The overview's link: on phones it has to land on the check-outs.
  await openDashboard(page, "/dashboard/checkins#checkouts");
  const entry = guest(page, "แขกกลับ ยังค้าง");
  const dialog = page.getByRole("dialog");
  const checkOut = entry.getByRole("button", { name: C.checkOutGuest.replace("{guest}", "แขกกลับ ยังค้าง") });

  await checkOut.click();
  await expect(dialog).toContainText(C.owesTitle.replace("{amount}", "฿1,500"));
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(checkOut).toBeFocused();

  await entry.getByRole("button", { name: C.cashGuest.replace("{guest}", "แขกกลับ ยังค้าง") }).click();
  await dialog.getByRole("button", { name: C.cashGo }).click();
  await expect(entry).toContainText(C.paidInFull.replace("{amount}", "฿3,000"));
  await expect(checkOut).toBeFocused();

  await checkOut.click();
  await dialog.getByRole("button", { name: C.checkOut, exact: true }).click();
  await expect(entry).toContainText(C.checkedOut);
  await expect(entry.getByRole("button")).toHaveCount(0);

  const patch = session!.writes.find((w) => w.key === "PATCH /rest/v1/bookings");
  expect(patch?.body).toMatchObject({ status: "completed" });
  expect(Object.keys(patch!.body as object).sort()).toEqual(["status", "updated_by"]);
});

test("check-ins: the call link and the buttons are not covered by the guest's own link", async ({ page }) => {
  await openDashboard(page, "/dashboard/checkins");
  const entry = guest(page, "แขกมา สองหลัง");
  const over = (name: RegExp) => entry.getByRole(name.source === "^โทรหา" ? "link" : "button", { name }).click({ trial: true });
  await over(/^โทรหา/);
  await over(/^เช็คอิน/);
  await over(/^รับเงินสด/);
  await entry.getByRole("link", { name: C.openBooking.replace("{guest}", "แขกมา สองหลัง") }).click();
  await expect(page).toHaveURL(/\/dashboard\/bookings\?booking=/);
});
