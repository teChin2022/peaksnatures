import { expect, test, type Locator, type Page } from "@playwright/test";
import { HOST_STATE, T, openDashboard, requireHost, startHostSession, type HostSession } from "./host-support";

/**
 * จองด่วน from the 2026-12-16 critique (F1, F6, F8): the ticked house's taken
 * nights are greyed in the date picker, a clash is named under the houses, and
 * nights selected on the calendar carry into the dialog. 2026-12-25: several
 * houses in one booking, several bookings in a row. 2026-12-26: the calendar's
 * house rows, blocking and opening nights, and its way to a booking. Reads the test host's real
 * houses; the taken nights and the booking write are stubbed.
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

// The save button: "บันทึก" for one house, "บันทึก 3 หลัง" for three; never "บันทึกแล้วเพิ่มอีก".
const SAVE = /^บันทึก( \d+ หลัง)?$/;

/** Picks the first free check-in and check-out (the check-out picker opens by itself, critique F21). */
async function pickFreeStay(page: Page, dialog: Locator) {
  await dialog.locator("#qb-checkin").click();
  for (let i = 0; i < 2; i++) {
    await page.locator("[data-radix-popper-content-wrapper]").last().locator("[data-day] button:not([disabled])").first().click();
  }
}

test("quick booking: the house's taken night is greyed, and a clash is named under the houses", async ({ page }) => {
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

  // House first: tick the first one (already ticked when the host has only one).
  const firstHouse = await dialog.locator("[data-house]").first().getAttribute("data-house");
  await dialog.getByRole("checkbox").first().check();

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
  // The save button stays in reach at the end of the form, where the clash above would be out of sight.
  await dialog.locator("#qb-notes").scrollIntoViewIfNeeded();
  await dialog.getByRole("button", { name: SAVE }).click();

  const error = dialog.locator("#qb-dates-error");
  await expect(error).toBeInViewport({ ratio: 1 });
  await expect(error).toContainText(D.qbDatesClosed.split("{house} ")[1]);
  await expect(error.getByRole("link", { name: D.qbOpenCalendar })).toHaveAttribute("href", "/dashboard/calendar");
  // One house is sent as it always was.
  expect(session!.writes).toMatchObject([{ key: "POST /api/bookings/quick", body: { room_id: firstHouse, num_guests: 2 } }]);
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
  await expect(dialog.locator("[data-house]").first()).toBeVisible();
  test.skip((await dialog.locator("[data-house]").count()) < 2, "one house only: it is ticked already");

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

  const first = dialog.locator("[data-house]").first();
  await expect(first).toContainText(D.qbHouseFull);
  await expect(first.getByRole("checkbox")).toBeDisabled();
  await expect(dialog.locator("[data-house]").nth(1)).not.toContainText(D.qbHouseFull);
});

test("quick booking: two houses go in one save, then the form is ready for the next guest", async ({ page }) => {
  // Nothing taken, so the first two houses are free.
  await page.route(/\/rest\/v1\/bookings\?select=room_id%2Ccheck_in%2Ccheck_out/, (route) =>
    route.fulfill({ contentType: "application/json", body: "[]" }));
  await page.route(/\/rest\/v1\/blocked_dates/, (route) => route.fulfill({ contentType: "application/json", body: "[]" }));
  await session!.stubWrite("POST", /\/api\/bookings\/quick$/, () => ({ status: 201, body: { booking: { id: "e2e" } } }));

  await openDashboard(page, "/dashboard/bookings");
  await page.getByRole("button", { name: D.quickBooking }).first().click();
  const dialog = page.getByRole("dialog");
  const houses = dialog.locator("[data-house]");
  await expect(houses.first()).toBeVisible();
  test.skip((await houses.count()) < 2, "The test host has one house only.");

  await pickFreeStay(page, dialog);
  await houses.nth(0).getByRole("checkbox").check();
  // Houses of a second homestay can't join the same booking.
  const second = dialog.locator("[data-house]:not(:has(input:disabled)):not(:has(input:checked))").first();
  test.skip((await second.count()) === 0, "The test host's homestays have one house each.");
  const ids = [await houses.nth(0).getAttribute("data-house"), await second.getAttribute("data-house")];
  await dialog.locator(`[data-house="${ids[1]}"]`).getByRole("checkbox").check();
  await dialog.locator(`[data-house="${ids[1]}"]`).getByRole("button", { name: T.common.increase }).click();
  await dialog.locator("#qb-name").fill("E2E ทดสอบ");
  await dialog.locator("#qb-phone").fill("0812345678");

  // The buttons stay on screen however far the form is scrolled.
  await expect(dialog.getByRole("button", { name: "บันทึก 2 หลัง" })).toBeInViewport({ ratio: 1 });
  await dialog.getByRole("button", { name: D.qbSaveMore }).click();

  await expect(dialog.getByRole("status")).toContainText("E2E ทดสอบ · 2 หลัง");
  await expect(dialog.locator("#qb-name")).toHaveValue("");
  await expect(dialog.getByRole("checkbox", { checked: true })).toHaveCount(0);
  expect(session!.writes).toMatchObject([
    {
      key: "POST /api/bookings/quick",
      body: { rooms: [{ room_id: ids[0], num_guests: 2 }, { room_id: ids[1], num_guests: 3 }] },
    },
  ]);

  // Nothing typed since the save: Esc closes without asking.
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

// 2026-12-27: a guest's waiting date change was ignored, and the nights they may have paid for went to someone else.
test("quick booking: nights a guest has asked to move to are refused, and the form says to answer that request", async ({ page }) => {
  await page.route(/\/rest\/v1\/bookings\?select=room_id%2Ccheck_in%2Ccheck_out/, (route) =>
    route.fulfill({ contentType: "application/json", body: "[]" }));
  await page.route(/\/rest\/v1\/blocked_dates/, (route) => route.fulfill({ contentType: "application/json", body: "[]" }));
  await session!.stubWrite("POST", /\/api\/bookings\/quick$/, () => ({ status: 409, body: { error: "DATES_REQUESTED" } }));

  await openDashboard(page, "/dashboard/bookings");
  await page.getByRole("button", { name: D.quickBooking }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("checkbox").first().check();
  await pickFreeStay(page, dialog);
  await dialog.locator("#qb-name").fill("E2E ทดสอบ");
  await dialog.locator("#qb-phone").fill("0812345678");
  await dialog.getByRole("button", { name: SAVE }).click();

  const error = dialog.locator("#qb-dates-error");
  await expect(error).toBeInViewport({ ratio: 1 });
  await expect(error).toContainText(D.qbDatesRequested.split("{house} ")[1]);
  await expect(error).toContainText(D.qbNothingSaved);
  // What the host typed is still there for after they have answered.
  await expect(dialog.locator("#qb-name")).toHaveValue("E2E ทดสอบ");
});

const C = T.dashboardCalendar;

/** A free night of the calendar's rows: its button, house and date. */
async function freeNights(page: Page) {
  // "บ้านริมธาร คืนวันที่ 28 ธ.ค. ว่าง": a blocked night's label ends with its reason instead.
  const free = page.getByRole("button", { name: new RegExp(`คืนวันที่ .+ ${C.freeNight.split(" ").at(-1)}$`) });
  await free.first().waitFor({ timeout: 20_000 }).catch(() => {});
  const ids = await free.evaluateAll((els) => els.map((el) => el.id));
  return ids.map((id) => ({ id, house: id.slice(6, 42), date: id.slice(43, 53) }));
}

const dayAfter = (date: string, days: number) => new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);

/** Two free nights in a row in one house, a week further on when this one has none. */
async function freePair(page: Page) {
  for (let week = 0; week < 4; week++) {
    const nights = await freeNights(page);
    for (const first of nights) {
      const second = nights.find((n) => n.house === first.house && n.date === dayAfter(first.date, 1));
      if (second) return [first, second];
    }
    await page.getByRole("button", { name: C.nextWeek }).click();
  }
  return null;
}

test("calendar: nights tapped in a house open the booking form with that house and those dates", async ({ page }) => {
  await openDashboard(page, "/dashboard/calendar");
  const pair = await freePair(page);
  test.skip(!pair, "The test host has no two free nights in a row for a month.");
  const [first, second] = pair!;

  await page.locator(`[id="${first.id}"]`).click();
  await page.locator(`[id="${second.id}"]`).click();
  const tray = page.locator("main section[aria-live]");
  await expect(tray).toContainText("2 คืน");
  // On phones the tray sits over the page: the tapped night must stay in sight above it.
  const [night, box] = await Promise.all([page.locator(`[id="${second.id}"]`).boundingBox(), tray.boundingBox()]);
  expect(night!.y + night!.height).toBeLessThanOrEqual(box!.y);
  await tray.getByRole("button", { name: C.quickBooking }).click();

  const dialog = page.getByRole("dialog");
  await expect(dialog.locator("#qb-checkin")).toContainText(new RegExp(`^${Number(first.date.slice(8))} `));
  await expect(dialog.locator("#qb-checkout")).toContainText(new RegExp(`^${Number(dayAfter(first.date, 2).slice(8))} `));
  await expect(dialog.locator(`[data-house="${first.house}"]`).getByRole("checkbox")).toBeChecked();
});

test("calendar: a house's nights are blocked with a reason, then opened again", async ({ page }) => {
  let held = true;
  await session!.stubWrite("POST", /\/api\/blocked-dates$/, (request) => {
    const { dates, reason, room_id } = request.postDataJSON() as { dates: string[]; reason: string; room_id: string };
    if (held) return { status: 409, body: { error: "DATES_HELD", dates } };
    return { status: 201, body: { blocked: dates.map((date) => ({ id: `e2e-${date}`, date, reason, room_id })) } };
  });
  await session!.stubWrite("DELETE", /\/api\/blocked-dates$/, () => ({ body: { unblocked: [] } }));

  await openDashboard(page, "/dashboard/calendar");
  const pair = await freePair(page);
  test.skip(!pair, "The test host has no two free nights in a row for a month.");
  const [first, second] = pair!;
  await page.locator(`[id="${first.id}"]`).click();
  await page.locator(`[id="${second.id}"]`).click();
  await page.getByRole("button", { name: C.blockDate }).click();

  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(T.dashboard.reasonLabel).fill("ซ่อมหลังคา");
  const go = dialog.getByRole("button", { name: C.blockNights.replace("{count}", "2") });
  await go.click();
  await expect(dialog.getByRole("alert")).toHaveText(C.errorDatesHeld);
  held = false;
  await go.click();
  await expect(dialog).toHaveCount(0);

  const blocked = page.locator(`[id="night-${first.house}-${first.date}-0"]`);
  await expect(blocked).toHaveAccessibleName(/ซ่อมหลังคา$/);
  await blocked.click();
  await page.getByRole("button", { name: C.unblockRun.replace("{count}", "2") }).click();
  await expect(blocked).not.toHaveAccessibleName(/ซ่อมหลังคา$/);

  const nights = { dates: [first.date, second.date], room_id: first.house };
  expect(session!.writes).toMatchObject([
    { key: "POST /api/blocked-dates", body: { ...nights, reason: "ซ่อมหลังคา" } },
    { key: "POST /api/blocked-dates", body: { ...nights, reason: "ซ่อมหลังคา" } },
    { key: "DELETE /api/blocked-dates", body: nights },
  ]);
});

// 2026-12-27: every booked night stayed on the calendar, so the next booking looked like a double one.
test("calendar: the nights after a guest left early are free again", async ({ page }) => {
  // A stay booked from two days ago for ten nights, whose guest left today, in the test host's first house.
  let house = "";
  await page.route(/\/rest\/v1\/rooms\?/, async (route) => {
    const response = await route.fetch();
    const rooms = (await response.json()) as { id: string; is_active?: boolean }[];
    if (Array.isArray(rooms)) house ||= (rooms.find((r) => r.is_active) ?? rooms[0])?.id ?? "";
    await route.fulfill({ response, json: rooms });
  });
  await page.route(/\/rest\/v1\/blocked_dates/, (route) => route.fulfill({ contentType: "application/json", body: "[]" }));
  await page.route(/\/rest\/v1\/bookings\?.*checked_out_at/, async (route) => {
    await expect.poll(() => house).not.toBe("");
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify([{
        id: "e2e-early", group_id: null, room_id: house, guest_name: "E2E ออกก่อน", guest_phone: "0812345678", check_in: bangkokDay(-2), check_out: bangkokDay(8),
        num_guests: 2, total_price: 10000, discount_amount: 0, amount_paid: 10000, payment_type: "full", status: "completed", checked_in_at: `${bangkokDay(-2)}T07:00:00Z`,
        checked_out_at: `${bangkokDay()}T00:30:00Z`, booking_source: "walk_in", easyslip_verified: false, payment_slip_hash: null, payment_slip_url: null,
      }]),
    });
  });

  await openDashboard(page, "/dashboard/calendar");
  await expect.poll(() => house).not.toBe("");
  for (const night of [bangkokDay(), bangkokDay(1)]) await expect(page.locator(`button[id="night-${house}-${night}-0"]`)).toBeVisible();
  await page.getByRole("button", { name: C.prevWeek }).click();
  await expect(page.locator("#stay-e2e-early")).toBeVisible();
});

test("calendar: a booking's bar opens that booking on the bookings page", async ({ page }) => {
  await openDashboard(page, "/dashboard/calendar");
  const bar = page.locator("button[id^=stay-]").first();
  await bar.waitFor({ timeout: 20_000 }).catch(() => {});
  test.skip((await bar.count()) === 0, "The test host has no booking this week.");
  await bar.click();
  const tray = page.locator("main section[aria-live]");
  const guest = (await tray.getByRole("heading").locator("span").first().textContent())!;
  await tray.getByRole("link", { name: C.openBooking }).click();
  await expect(page).toHaveURL(/\/dashboard\/bookings\?booking=/);
  await expect(page.locator("#booking-heading")).toHaveText(guest);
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
  const first = panel.locator("button[id^=booking-]").first();
  await first.waitFor({ timeout: 20_000 }).catch(() => {});
  test.skip((await first.count()) === 0, "The test host has no booking at all.");
  await first.click();
  await expect(page.getByRole("article")).toContainText(`Agoda ${REF}`);
  const back = page.getByRole("button", { name: D.backToBookings });
  if (await back.isVisible()) await back.click(); // phones: the booking takes the list's place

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
  const first = panel.locator("button[id^=booking-]").first();
  await first.waitFor({ timeout: 20_000 }).catch(() => {});
  test.skip((await first.count()) === 0, "The test host has no booking at all.");
  await expect(first).toContainText(D.sourceAgoda);
  await first.click();
  const booking = page.getByRole("article");
  await expect(booking).toContainText(D.bookingRecordedFrom.replace("{source}", D.sourceAgoda));
  await expect(booking).not.toContainText(D.noSlip);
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
  await expect(dialog.getByRole("button", { name: SAVE })).toHaveCount(0);
});
