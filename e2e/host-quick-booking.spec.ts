import { expect, test } from "@playwright/test";
import { HOST_STATE, T, openDashboard, requireHost, startHostSession, type HostSession } from "./host-support";

/**
 * จองด่วน from the 2026-12-16 critique (F1, F6, F8): the chosen house's taken
 * nights are greyed in the date picker, a clash is named under the dates, and
 * nights selected on the calendar carry into the dialog. Reads the test host's
 * real houses; the taken nights and the booking write are stubbed.
 *
 *   E2E_HOST_STATE=e2e/.auth/host.json npx playwright test host-quick-booking --workers=1
 */

test.use({ storageState: HOST_STATE });

let session: HostSession | undefined;

test.beforeEach(async ({ page }) => {
  requireHost();
  session = await startHostSession(page);
});

test.afterEach(() => {
  if (!session) return;
  expect(session.blockedWrites, "a write reached the network without a stub").toEqual([]);
  session = undefined;
});

const D = T.dashboard;
// The page runs in Asia/Bangkok (playwright.config), so "today" is Bangkok's.
const bangkokDay = (offset = 0) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date(Date.now() + offset * 86_400_000));

test("quick booking: the house's taken night is greyed, and a clash is named under the dates", async ({ page }) => {
  const today = bangkokDay();
  // The dialog's own read of taken nights: tonight is booked in the first house.
  await page.route(/\/rest\/v1\/bookings\?select=room_id%2Ccheck_in%2Ccheck_out/, (route) => {
    const firstRoom = /room_id=in\.%28([^%,]+)/.exec(route.request().url())?.[1];
    return route.fulfill({
      contentType: "application/json",
      body: JSON.stringify([{ room_id: firstRoom, check_in: today, check_out: bangkokDay(1) }]),
    });
  });
  await session!.stubWrite("POST", /\/api\/bookings\/quick$/, () => ({ status: 409, body: { error: "DATES_BLOCKED" } }));

  await openDashboard(page, "/dashboard/bookings");
  await page.getByRole("button", { name: D.quickBooking }).first().click();
  const dialog = page.getByRole("dialog");

  // House first: pick the first one (preselected when the host has only one).
  const house = dialog.locator("#qb-room");
  if (!(await house.textContent())?.includes("฿")) {
    await house.click();
    await page.getByRole("option").first().click();
  }

  await dialog.locator("#qb-checkin").click();
  const picker = page.locator("[data-radix-popper-content-wrapper]").last();
  await expect(picker.getByText(D.qbLegendTaken)).toBeVisible();
  await expect(picker.locator(`[data-day="${today}"] button`)).toBeDisabled();
  const free = picker.locator("[data-day] button:not([disabled])").first();
  const checkInDay = await free.locator("..").getAttribute("data-day");
  await free.click();
  // Critique F21: the check-out picker follows on its own, on the check-in's month.
  const checkOutPicker = page.locator("[data-radix-popper-content-wrapper]").last();
  await expect(checkOutPicker.locator(`[data-day="${checkInDay}"]`)).toBeVisible();
  await checkOutPicker.locator("[data-day] button:not([disabled])").first().click();

  await dialog.locator("#qb-name").fill("E2E ทดสอบ");
  await dialog.locator("#qb-phone").fill("0812345678");
  await dialog.getByRole("button", { name: D.createBooking }).click();

  const error = dialog.locator("#qb-dates-error");
  await expect(error).toContainText(D.qbDatesClosed.split("{house} ")[1]);
  await expect(error.getByRole("link", { name: D.qbOpenCalendar })).toHaveAttribute("href", "/dashboard/calendar");
  expect(session!.writes.map((w) => w.key)).toEqual(["POST /api/bookings/quick"]);
});

test("quick booking: dates picked first mark a house with no room left as full", async ({ page }) => {
  // The first house is booked from the night after tomorrow for three nights.
  await page.route(/\/rest\/v1\/bookings\?select=room_id%2Ccheck_in%2Ccheck_out/, (route) => {
    const firstRoom = /room_id=in\.%28([^%,]+)/.exec(route.request().url())?.[1];
    return route.fulfill({
      contentType: "application/json",
      body: JSON.stringify([{ room_id: firstRoom, check_in: bangkokDay(2), check_out: bangkokDay(5) }]),
    });
  });
  await openDashboard(page, "/dashboard/bookings");
  await page.getByRole("button", { name: D.quickBooking }).first().click();
  const dialog = page.getByRole("dialog");
  test.skip((await dialog.locator("#qb-room").textContent())?.includes("฿") ?? false, "one house only: it is preselected");

  // The check-out picker opens by itself after a check-in pick (critique F21).
  const pick = async (trigger: string, day: string) => {
    if (trigger === "#qb-checkin") await dialog.locator(trigger).click();
    const picker = page.locator("[data-radix-popper-content-wrapper]").last();
    // The night may sit in next month's page.
    if (!(await picker.locator(`[data-day="${day}"] button`).count())) await picker.getByRole("button", { name: /next/i }).click();
    await picker.locator(`[data-day="${day}"] button`).click();
  };
  await pick("#qb-checkin", bangkokDay(2));
  await pick("#qb-checkout", bangkokDay(3));

  await dialog.locator("#qb-room").click();
  const first = page.getByRole("option").first();
  await expect(first).toContainText(D.qbHouseFull);
  await expect(first).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("option").nth(1)).not.toContainText(D.qbHouseFull);
});

test("calendar: nights selected there open the quick booking with those dates", async ({ page }) => {
  await openDashboard(page, "/dashboard/calendar");

  // Two free nights in a row after today, in the month on screen.
  const days = page.locator("button[aria-pressed='false']");
  await expect(days.first()).toBeVisible();
  const labels = await days.evaluateAll((els) => els.map((el) => el.getAttribute("aria-label") ?? ""));
  const todayNum = Number(bangkokDay().slice(8));
  // A free day's label is only its date; booked or closed days add ", …".
  const free = labels.map((l) => ({ l, d: Number(l.split(" ")[0]) })).filter((x) => !x.l.includes(",") && x.d > todayNum);
  const pair = free.find((x, k) => free[k + 1]?.d === x.d + 1);
  test.skip(!pair, "no two free nights in a row left this month");

  // By label: a clicked day leaves the aria-pressed='false' list, shifting its indexes.
  await page.getByRole("button", { name: pair!.l, exact: true }).click();
  await page.getByRole("button", { name: free[free.indexOf(pair!) + 1].l, exact: true }).click();
  await page.getByRole("button", { name: T.dashboardCalendar.recordStay }).click();

  const dialog = page.getByRole("dialog");
  await expect(dialog.locator("#qb-checkin")).toContainText(new RegExp(`^${pair!.d} `));
  await expect(dialog.locator("#qb-checkout")).toContainText(new RegExp(`^${pair!.d + 2} `));
});

test("bookings: an OTA reference kept in the notes shows in the detail and is searched", async ({ page }) => {
  const REF = "AGD-884213";
  // Every row read carries the reference in its notes, as a host would have typed it.
  await page.route(/\/rest\/v1\/bookings\?select=\*/, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const response = await route.fetch();
    const body = await response.json().catch(() => null);
    if (!Array.isArray(body)) return route.fulfill({ response });
    return route.fulfill({ response, json: body.map((row) => ({ ...row, notes: `Agoda ${REF}` })) });
  });
  await openDashboard(page, "/dashboard/bookings?tab=all");

  const panel = page.locator("[role=tabpanel][data-state=active]");
  const details = panel.getByRole("button", { name: D.viewDetails }).first();
  await details.waitFor({ timeout: 20_000 }).catch(() => {});
  test.skip((await details.count()) === 0, "The test host has no booking at all.");
  await details.click();
  await expect(page.getByRole("dialog")).toContainText(`Agoda ${REF}`);
  await page.keyboard.press("Escape");

  const searched = page.waitForRequest((r) => r.url().includes("/rest/v1/bookings") && decodeURIComponent(r.url()).includes(`notes.ilike.%${REF}%`));
  await page.getByPlaceholder(D.searchGuestPlaceholder).fill(REF);
  await searched;
});

test("bookings: a booking the host recorded shows where it came from, not 'no slip' or an empty email", async ({ page }) => {
  // Every row read is turned into an Agoda booking the host typed in, with no email and no slip.
  await page.route(/\/rest\/v1\/bookings\?select=\*/, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const response = await route.fetch();
    const body = await response.json().catch(() => null);
    if (!Array.isArray(body)) return route.fulfill({ response });
    return route.fulfill({
      response,
      json: body.map((row) => ({ ...row, booking_source: "agoda", guest_email: "", payment_slip_url: null, group_id: null })),
    });
  });
  await openDashboard(page, "/dashboard/bookings?tab=all");

  const panel = page.locator("[role=tabpanel][data-state=active]");
  const details = panel.getByRole("button", { name: D.viewDetails }).first();
  await details.waitFor({ timeout: 20_000 }).catch(() => {});
  test.skip((await details.count()) === 0, "The test host has no booking at all.");
  await details.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(D.bookingRecordedFrom.replace("{source}", D.sourceAgoda));
  await expect(dialog).not.toContainText(D.noSlip);
});

test("quick booking: a blocked host is told on opening, with no form to fill", async ({ page }) => {
  // The server's answer says bookings are paused; everything else is the host's real profile.
  await page.route(/\/api\/host\/profile$/, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const response = await route.fetch();
    const body = await response.json().catch(() => null);
    return route.fulfill({ response, json: { ...(body ?? {}), bookingBlocked: true } });
  });
  await openDashboard(page, "/dashboard/bookings");
  await page.getByRole("button", { name: D.quickBooking }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("alert")).toContainText(D.qbBlockedTitle);
  await expect(dialog.locator("#qb-name")).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: D.createBooking })).toHaveCount(0);
});
