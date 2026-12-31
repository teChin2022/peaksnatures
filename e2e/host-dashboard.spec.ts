import { expect, test, type Page } from "@playwright/test";
import { HOST_STATE, T, clickNav, openDashboard, requireHost, startHostSession, type HostSession } from "./host-support";
import { COUNTERS } from "./support";

/**
 * Host dashboard flows from the 2026-11-17 critique: saving the homestay page,
 * the unsaved-changes guards, a blank house price, and confirming a booking
 * from the Pending tab. Reads the test host's real data; writes are stubbed.
 *
 *   E2E_HOST_STATE=e2e/.auth/host.json npx playwright test host-dashboard
 */

test.use({ storageState: HOST_STATE });

let session: HostSession | undefined;

test.beforeEach(async ({ page }) => {
  requireHost();
  session = await startHostSession(page);
});

test.afterEach(() => {
  if (!session) return; // skipped before it started (no saved login)
  expect(session.blockedWrites, "a write reached the network without a stub").toEqual([]);
  session = undefined;
});

const H = T.dashboardHomestay;

/** The page edits one topic at a time. */
const openBasics = (page: Page) => page.locator("#topic-basic").click();

test("homestay: an edit shows the save bar, and saving writes that topic only and clears the bar", async ({ page }) => {
  await session!.stubWrite("PATCH", /\/rest\/v1\/(homestays|hosts)\b/, () => ({ status: 204 }));
  await session!.stubWrite("POST", /\/api\/history-log$/, () => ({ body: { ok: true } }));
  await session!.stubWrite("POST", /\/api\/host\/refresh-guest-pages$/, () => ({ body: { success: true } }));
  await openDashboard(page, "/dashboard/homestay");
  await openBasics(page);

  const tagline = page.locator("#homestay-tagline");
  await tagline.fill(`${await tagline.inputValue()} e2e`);
  const status = page.getByRole("status").filter({ hasText: H.unsavedChanges });
  await expect(status).toBeVisible();

  await page.getByRole("button", { name: H.save, exact: true }).click();
  await expect(page.getByText(H.saved, { exact: true })).toBeVisible();
  await expect(status).toHaveCount(0);

  const homestayWrite = session!.writes.find((w) => w.key.endsWith("/homestays"));
  expect((homestayWrite?.body as { tagline?: string })?.tagline).toMatch(/ e2e$/);
  expect(homestayWrite?.body).not.toHaveProperty("gallery");
  expect(session!.writes.some((w) => w.key.endsWith("/hosts"))).toBe(false);
  // Guests read a cached page: a save must ask the server to clear it.
  expect(session!.writes.map((w) => w.key)).toContain("POST /api/host/refresh-guest-pages");
});

test("homestay: leaving with unsaved edits asks first, by link and by Back", async ({ page }) => {
  await openDashboard(page, "/dashboard");
  await clickNav(page, "/dashboard/homestay");
  await expect(page).toHaveURL(/\/dashboard\/homestay$/);

  await openBasics(page);
  await page.locator("#homestay-tagline").fill("unsaved e2e edit");

  // A menu link: held, Stay keeps the page.
  await clickNav(page, "/dashboard/bookings");
  await expect(page.getByRole("dialog", { name: H.leaveTitle })).toBeVisible();
  await page.getByRole("button", { name: H.leaveStay }).click();
  await expect(page).toHaveURL(/\/dashboard\/homestay$/);

  // Browser Back: asks too; Leave goes back for real.
  await page.goBack();
  await expect(page.getByRole("dialog", { name: H.leaveTitle })).toBeVisible();
  await page.getByRole("button", { name: H.leaveConfirm }).click();
  if (test.info().project.name === "phone") {
    // The topic covers the list on a phone: Back closes it first, and the next one leaves.
    await expect(page.locator("#topic-basic")).toBeFocused();
    await expect(page).toHaveURL(/\/dashboard\/homestay$/);
    await page.goBack();
  }
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("houses: a blank price is refused in place, with nothing written", async ({ page }) => {
  await openDashboard(page, "/dashboard/rooms");
  await page.getByRole("button", { name: T.dashboardRooms.addRoom }).first().click();
  await page.locator("#house-name").fill("e2e house");
  await page.getByRole("button", { name: T.dashboardRooms.createRoom }).click();

  await expect(page.getByText(T.dashboardRooms.errorPrice)).toBeVisible();
  await expect(page.locator("#house-price")).toBeFocused();
  await expect(page.locator("#house-price")).toHaveAttribute("aria-invalid", "true");

  // Back with the typed name asks before dropping it; staying keeps it, and the next Back asks again.
  await page.goBack();
  await expect(page.getByRole("dialog", { name: T.dashboardRooms.leaveTitle })).toBeVisible();
  await page.getByRole("button", { name: T.dashboardRooms.leaveStay }).click();
  await expect(page.locator("#house-name")).toHaveValue("e2e house");
  await page.goBack();
  await page.getByRole("button", { name: T.dashboardRooms.leaveConfirm }).click();
  await expect(page.locator("#house-name")).toHaveCount(0);
  await expect(page).toHaveURL(/\/dashboard\/rooms$/);
});

/**
 * The test host rarely has a pending booking, so the bookings read is rewritten
 * in the browser to show its rows as pending with an unverified slip. Nothing is
 * written: the confirm call is stubbed by the session.
 */
async function showRowsAsPending(page: Page) {
  await page.route(/\/rest\/v1\/bookings\?/, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const response = await route.fetch();
    const body = await response.json().catch(() => null);
    if (!Array.isArray(body)) return route.fulfill({ response });
    return route.fulfill({ response, json: body.map((row) => ({ ...row, status: "pending", easyslip_verified: false })) });
  });
}

/** Opens the first booking of the list; skips when the test host has none. Its buttons live in the open booking, not in the list. */
async function openFirstBooking(page: Page) {
  const first = page.locator("[role=tabpanel][data-state=active] button[id^=booking-]").first();
  await first.waitFor({ timeout: 20_000 }).catch(() => {});
  test.skip((await first.count()) === 0, "The test host has no booking at all.");
  await first.click();
  await expect(page.locator("#booking-heading")).toBeVisible();
}

test("bookings: confirming shows the amount to check first, then confirms", async ({ page }) => {
  await session!.stubWrite("POST", /\/api\/bookings\/update-status$/, (request) => ({
    body: { member_ids: [(request.postDataJSON() as { booking_id: string }).booking_id] },
  }));
  await showRowsAsPending(page);
  await openDashboard(page, "/dashboard/bookings?tab=all");

  const D = T.dashboard;
  await openFirstBooking(page);
  await page.getByRole("button", { name: D.confirmBooking, exact: true }).click();

  // Confirming is irreversible, so it first shows the amount to check against the bank.
  const check = page.getByRole("dialog").filter({ hasText: D.confirmBookingAmount });
  await expect(check).toBeVisible();
  await expect(check.getByText(D.confirmBookingEffects)).toBeVisible();
  await expect(check.getByText(/^฿[\d,]+$/)).toBeVisible();
  expect(session!.writes, "nothing is written before the host confirms the check").toEqual([]);

  await check.getByRole("button", { name: D.confirmBookingButton }).click();
  await expect(check).toBeHidden();
  expect(session!.writes.map((w) => w.key)).toEqual(["POST /api/bookings/update-status"]);
  expect(session!.writes[0].body).toMatchObject({ status: "confirmed" });
});

test("bookings: closing the confirm check writes nothing", async ({ page }) => {
  await showRowsAsPending(page);
  await openDashboard(page, "/dashboard/bookings?tab=all");
  await openFirstBooking(page);
  await page.getByRole("button", { name: T.dashboard.confirmBooking, exact: true }).click();
  await page.getByRole("button", { name: T.dashboard.confirmBookingKeep }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  expect(session!.writes).toEqual([]);
});

test("bookings: on phones a booking takes the list's place, and Back brings the list back", async ({ page }) => {
  await openDashboard(page, "/dashboard/bookings?tab=all");
  await openFirstBooking(page);
  const search = page.getByRole("searchbox", { name: T.dashboard.searchLabel });
  if ((page.viewportSize()?.width ?? 0) >= 1024) return expect(search).toBeVisible(); // side by side
  await expect(search).toBeHidden();
  await page.goBack();
  await expect(search).toBeVisible();
  await expect(page.locator("#booking-heading")).toHaveCount(0);
  await expect(page).toHaveURL(/\/dashboard\/bookings/);
});

/** The Bangkok calendar day `days` from today (the browser's timezone), as YYYY-MM-DD. */
const dayFromToday = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" });

test("bookings: the host moves a booking they entered to new dates at a new price", async ({ page }) => {
  await session!.stubWrite("POST", /\/api\/bookings\/change-dates\/host$/, () => ({ body: { success: true } }));
  // Shown as walk-in bookings, confirmed, a month ahead: the kind the host may move.
  const [checkIn, checkOut, newCheckOut] = [dayFromToday(30), dayFromToday(32), dayFromToday(33)];
  await page.route(/\/rest\/v1\/bookings\?/, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const response = await route.fetch();
    const body = await response.json().catch(() => null);
    if (!Array.isArray(body)) return route.fulfill({ response });
    return route.fulfill({
      response,
      json: body.map((row) => ({
        ...row,
        status: "confirmed",
        booking_source: "walk_in",
        group_id: null,
        checked_in_at: null,
        checked_out_at: null,
        check_in: checkIn,
        check_out: checkOut,
      })),
    });
  });
  // The form's own read of taken nights: no other booking, and the night after the new stay closed.
  await page.route(/\/rest\/v1\/bookings\?select=room_id%2Ccheck_in%2Ccheck_out/, (route) =>
    route.fulfill({ contentType: "application/json", body: "[]" }));
  await page.route(/\/rest\/v1\/blocked_dates/, (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify([{ homestay_id: "any", room_id: null, date: newCheckOut }]) }));
  await openDashboard(page, "/dashboard/bookings?tab=all");

  const D = T.dashboard;
  await openFirstBooking(page);

  await page.getByRole("button", { name: D.changeBookingButton }).click();
  const dialog = page.getByRole("dialog", { name: D.changeBookingTitle });
  const save = dialog.getByRole("button", { name: D.changeBookingSave });
  await expect(save, "nothing changed yet").toBeDisabled();

  await dialog.locator("#cb-checkout").click();
  const day = async (iso: string) => {
    const button = dialog.locator(`td[data-day="${iso}"] button`);
    // The day may sit in next month's page.
    if (!(await button.count())) await dialog.getByRole("button", { name: T.dashboardCalendar.nextMonth }).click();
    return button;
  };
  // Across the closed night: no house is free, so it can't be picked. Leaving that morning is fine.
  await expect(await day(dayFromToday(34))).toBeDisabled();
  if (!(await dialog.locator(`td[data-day="${newCheckOut}"]`).count())) await dialog.getByRole("button", { name: T.dashboardCalendar.prevMonth }).click();
  await (await day(newCheckOut)).click();
  await expect(dialog.locator("#cb-calendar").getByRole("grid")).toHaveCount(0);
  await expect(dialog.locator("#cb-note"), "one more night at the old price").toHaveText(D.changeBookingSamePriceMore.replace("{count}", "1"));
  const price = dialog.locator("#cb-price");
  const newPrice = Number(await price.inputValue()) + 1000;
  await price.fill(String(newPrice));
  await expect(dialog.getByText(D.changeBookingGuestNote)).toBeVisible();
  // Once moved, the page reads the booking and the list again: what is stored may differ from what was sent.
  const reread = [/[?&]id=eq\./, /[?&]limit=20/].map((part) =>
    page.waitForResponse((r) => r.url().includes("/rest/v1/bookings?") && part.test(r.url())),
  );
  await save.click();

  await expect(page.getByText(D.changeBookingSuccess)).toBeVisible();
  expect(session!.writes.map((w) => w.key)).toEqual(["POST /api/bookings/change-dates/host"]);
  expect(session!.writes[0].body).toMatchObject({
    new_check_in: checkIn,
    new_check_out: newCheckOut,
    total_price: newPrice,
  });
  await Promise.all(reread);
});

// A failed read used to look like an empty day or an all-free month.
for (const [name, path] of [
  ["check-ins", "/dashboard/checkins"],
  ["calendar", "/dashboard/calendar"],
  ["bookings", "/dashboard/bookings"],
] as const) {
  test(`${name}: a failed bookings read shows the error page, not an empty list`, async ({ page }) => {
    await page.route(/\/rest\/v1\/bookings\b/, (route) =>
      route.request().method() === "GET" ? route.fulfill({ status: 500, contentType: "application/json", body: '{"message":"e2e"}' }) : route.fallback(),
    );
    await openDashboard(page, path);
    await expect(page.getByRole("alert").filter({ hasText: T.errorPage.title })).toBeVisible();
  });
}

/** Opens the test host's first house; skips when it has none. */
async function openFirstHouse(page: Page) {
  await openDashboard(page, "/dashboard/rooms");
  const first = page.locator("li button[id^=house-]").first();
  await first.waitFor({ timeout: 20_000 }).catch(() => {});
  test.skip((await first.count()) === 0, "The test host has no house.");
  await first.click();
  await expect(page.locator("#house-heading")).toBeVisible();
}

test("houses: a season is refused until it has its days, and leaving it unsaved asks first", async ({ page }) => {
  const R = T.dashboardRooms;
  await openFirstHouse(page);
  await page.locator("#row-season-new").click();
  await page.locator("#house-name").fill("e2e season");
  await page.locator("#house-price").fill("2500");
  await page.getByRole("button", { name: T.common.save, exact: true }).click();
  await expect(page.getByText(R.errorSeasonDates)).toBeVisible();

  // Two taps in the one calendar: the first day, then the last, which closes it.
  await page.locator("#house-start").click();
  const day = (n: number) => page.getByRole("gridcell").getByRole("button").nth(n);
  await day(9).click();
  await day(11).click();
  await expect(page.getByRole("grid")).toHaveCount(0);
  await expect(page.getByText(R.errorSeasonDates)).toHaveCount(0);

  await page.goBack();
  await expect(page.getByRole("dialog", { name: R.leaveTitle })).toBeVisible();
  await page.getByRole("button", { name: R.leaveConfirm }).click();
  await expect(page.locator("#house-price")).toHaveCount(0);
  expect(session!.blockedWrites).toEqual([]);
});

test("houses: counting adults and children apart asks for the extra prices, then saves them all at once", async ({ page }) => {
  const R = T.dashboardRooms;
  // Every house as one that sleeps six and never had the counters, whether or not the database has migration 090.
  await page.route(/\/rest\/v1\/rooms\?/, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const response = await route.fetch();
    const rows = (await response.json()) as object[];
    const never = Object.fromEntries(Object.keys(COUNTERS).map((column) => [column, null]));
    return route.fulfill({ response, json: rows.map((row) => ({ ...row, ...never, max_guests: 6, guest_types_enabled: false })) });
  });
  await session!.stubWrite("PATCH", /\/rest\/v1\/rooms\?/, () => ({ status: 204 }));
  await session!.stubWrite("POST", /\/api\/history-log$/, () => ({ body: { ok: true } }));
  await session!.stubWrite("POST", /\/api\/host\/refresh-guest-pages$/, () => ({ body: { success: true } }));
  await openFirstHouse(page);
  await page.locator("#row-counters-new").click();
  await page.locator("#house-counted").click();
  await page.locator("#house-included").fill("2");
  await page.getByRole("button", { name: R.kidsTwo }).click();
  const save = page.getByRole("button", { name: T.common.save, exact: true });
  await save.click();
  await expect(page.locator("#house-adultPrice")).toBeFocused();
  await expect(page.getByText(R.errorExtraPrice)).toHaveCount(3);

  await page.locator("#house-adultPrice").fill("300");
  await page.locator("#house-childPrice").fill("150");
  await page.locator("#house-infantPrice").fill("0");
  // The table the host checks before saving: one more adult, one more older child.
  const extra = (party: string) => page.locator("dl > div").filter({ has: page.getByText(party, { exact: true }) }).locator("dd");
  await expect(extra("ผู้ใหญ่ 3")).toHaveText("+฿300");
  await expect(extra("ผู้ใหญ่ 2 เด็กโต 1")).toHaveText("+฿150");
  await save.click();
  await expect(page.getByText(R.saved)).toBeVisible();
  expect(session!.writes.find((w) => w.key.endsWith("/rooms"))?.body).toMatchObject({
    guest_types_enabled: true, max_guests: 6, included_guests: 2, adult_max: 6, adult_extra_price: 300,
    child_max: 5, child_max_age: 12, child_extra_price: 150, infant_max: 2, infant_max_age: 3, infant_extra_price: 0,
  });
  expect(session!.blockedWrites).toEqual([]);
});

test("houses: the adult and child counters copy to another house, which keeps its own maximum", async ({ page }) => {
  const R = T.dashboardRooms;
  // The first house counts apart and sleeps six; a second one, in the browser only, sleeps four and has two groups.
  await page.route(/\/rest\/v1\/rooms\?/, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const response = await route.fetch();
    const [first] = (await response.json()) as object[];
    const groups = [2, 3].map((adults, sort_order) => ({ id: `e2e-${adults}`, adults, children: 0, detail: null, surcharge: 300 * sort_order, is_active: true, sort_order }));
    const lists = { room_seasonal_prices: [], room_special_prices: [], room_options: [] };
    const off = Object.fromEntries(Object.keys(COUNTERS).map((column) => [column, null]));
    return route.fulfill({
      response,
      json: first ? [
        { ...first, ...COUNTERS, ...lists, room_guest_pricing: [], max_guests: 6, adult_max: 6, guest_types_enabled: true },
        { ...first, ...off, ...lists, id: "e2e-small", name: "e2e small", room_guest_pricing: groups, max_guests: 4, guest_types_enabled: false },
      ] : [],
    });
  });
  await session!.stubWrite("PATCH", /\/rest\/v1\/rooms\?/, () => ({ status: 204 }));
  await session!.stubWrite("POST", /\/api\/history-log$/, () => ({ body: { ok: true } }));
  await session!.stubWrite("POST", /\/api\/host\/refresh-guest-pages$/, () => ({ body: { success: true } }));
  await openFirstHouse(page);
  await page.getByRole("button", { name: R.copyToOthers }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("checkbox", { name: R.counters }).check();
  await expect(dialog.getByText("รายการราคาเดิม 2 รายการจะเก็บไว้")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("copy-counters.png") });
  // The page then reads what is stored: wait for it, or it is cut off when the test ends.
  const reread = page.waitForResponse((r) => r.request().method() === "GET" && /\/rest\/v1\/rooms\?/.test(r.url()));
  await dialog.getByRole("button", { name: R.copyAction, exact: true }).click();
  await expect(page.getByText(R.copySuccess.replace("{count}", "1"))).toBeVisible();
  await reread;
  const written = session!.writes.filter((w) => w.key.endsWith("/rooms")).map((w) => w.body);
  expect(written).toHaveLength(1);
  expect(written[0]).toMatchObject({ guest_types_enabled: true, adult_max: 4 });
  expect(written[0]).not.toHaveProperty("max_guests");
  expect(session!.blockedWrites).toEqual([]);
});

test("houses: a guest group and a service move with their arrows, and the new order is saved at once", async ({ page }) => {
  const R = T.dashboardRooms;
  const group = (id: string, adults: number, surcharge: number, sort_order: number) => ({ id, adults, children: 0, detail: null, surcharge, is_active: true, sort_order });
  await page.route(/\/rest\/v1\/rooms\?/, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const response = await route.fetch();
    const rows = (await response.json()) as object[];
    const groups = [group("e2e-two", 2, 0, 0), group("e2e-three", 3, 300, 1), group("e2e-four", 4, 600, 2)];
    const services = ["Tea", "BBQ"].map((name, sort_order) => ({ id: `e2e-${name}`, name, price: 100, pricing_type: "per_night", is_active: true, sort_order }));
    return route.fulfill({ response, json: rows.map((row) => ({ ...row, guest_types_enabled: false, room_guest_pricing: groups, room_options: services })) });
  });
  await session!.stubWrite("PATCH", /\/rest\/v1\/room_(guest_pricing|options)\?/, () => ({ status: 204 }));
  await session!.stubWrite("POST", /\/api\/history-log$/, () => ({ body: { ok: true } }));
  await session!.stubWrite("POST", /\/api\/host\/refresh-guest-pages$/, () => ({ body: { success: true } }));
  await openFirstHouse(page);
  const order = () => page.locator("[id^=row-tier-e2e]").evaluateAll((rows) => rows.map((row) => row.id.replace("row-tier-e2e-", "")));
  expect(await order()).toEqual(["two", "three", "four"]);

  const up = page.getByRole("button", { name: `${R.moveUp}: ผู้ใหญ่ 4`, exact: true });
  await up.click();
  expect(await order()).toEqual(["two", "four", "three"]);
  // The arrow travels with its group and keeps the focus, so the keyboard can go on.
  await expect(up).toBeFocused();
  await page.keyboard.press("Enter");
  expect(await order()).toEqual(["four", "two", "three"]);
  await expect(up).toBeFocused();
  await expect(up).toHaveAttribute("aria-disabled", "true");
  await expect.poll(() => session!.writes.filter((w) => w.key.endsWith("/room_guest_pricing")).map((w) => (w.body as { sort_order: number }).sort_order)).toEqual([1, 2, 0, 1]);

  await page.getByRole("button", { name: `${R.moveDown}: Tea`, exact: true }).click();
  await expect(page.locator("[id^=row-option-e2e]").first()).toHaveAttribute("id", "row-option-e2e-BBQ");
  await expect.poll(() => session!.writes.filter((w) => w.key.endsWith("/room_options")).length).toBe(2);
  expect(session!.blockedWrites).toEqual([]);
});

test("bookings: search finds a booking by its code, and filters run on the server", async ({ page }) => {
  // A filter PostgREST cannot parse comes back 400 and shows as "no results": catch it here.
  const failed: string[] = [];
  page.on("response", (r) => {
    if (/\/rest\/v1\/bookings/.test(r.url()) && r.status() >= 400) failed.push(`${r.status()} ${decodeURIComponent(r.url())}`);
  });
  await openDashboard(page, "/dashboard/bookings?tab=all");
  const panel = page.locator("[role=tabpanel][data-state=active]");
  await expect(panel.locator(".animate-pulse")).toHaveCount(0);

  // The code is the first 8 characters of the booking's (or its cart's) id, which the row carries.
  const rowId = await panel.locator("button[id^=booking-]").first().getAttribute("id", { timeout: 20_000 }).catch(() => null);
  const code = rowId?.slice("booking-".length, "booking-".length + 8);
  test.skip(!code, "The test host has no booking to search for.");

  const D = T.dashboard;
  const resultLine = page.getByText(new RegExp(D.filterResultCount.replace("{count}", "(\\d+)")));
  await page.getByRole("searchbox", { name: D.searchLabel }).fill(code!);
  await expect(resultLine).toBeVisible();
  expect(Number(/\d+/.exec((await resultLine.textContent()) ?? "")?.[0])).toBeGreaterThanOrEqual(1);
  await expect(panel.locator(`button[id^="booking-${code}"]`).first()).toBeVisible();

  // Pending searches its statuses and its date-change bookings in one request.
  await page.getByRole("tab", { name: new RegExp(`^${D.pending}`) }).click();
  await expect(resultLine).toBeVisible();

  await page.getByRole("tab", { name: new RegExp(`^${D.allBookings}`) }).click();
  await page.getByRole("searchbox", { name: D.searchLabel }).fill("");
  // The fields sit behind the button: a panel beside the open booking, a bottom sheet on phones.
  await page.locator("#booking-filters").click();
  await page.getByRole("combobox", { name: D.filterSourceLabel }).click();
  await page.getByRole("option", { name: D.filterSourceQuick }).click();
  await page.getByRole("combobox", { name: D.filterStatus }).click();
  await page.getByRole("option", { name: D.pending, exact: true }).click();
  await page.screenshot({ path: test.info().outputPath("filters-open.png") });
  await page.getByRole("button", { name: new RegExp(D.filtersShowResults.replace("{count}", "\\d+")) }).click();
  await expect(page.getByRole("dialog")).toBeHidden();

  await expect(page.getByRole("button", { name: D.removeFilter.replace("{name}", D.filterSourceQuick) })).toBeVisible();
  await expect(page.getByRole("button", { name: D.removeFilter.replace("{name}", D.pending) })).toBeVisible();
  await expect(resultLine).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("filters-applied.png"), fullPage: true });
  expect(failed).toEqual([]);
});

test("promo codes: a failed read shows the error page, not 'no codes yet'", async ({ page }) => {
  await page.route(/\/rest\/v1\/promo_codes\b/, (route) =>
    route.request().method() === "GET" ? route.fulfill({ status: 500, contentType: "application/json", body: '{"message":"e2e"}' }) : route.fallback(),
  );
  await openDashboard(page, "/dashboard/promo-codes");
  await expect(page.getByRole("alert").filter({ hasText: T.errorPage.title })).toBeVisible();
});

test("houses: a house with bookings still to come cannot be deleted, and nothing is written", async ({ page }) => {
  const R = T.dashboardRooms;
  // The count of the house's unfinished bookings answers 2 (in the browser only).
  await page.route(/\/rest\/v1\/bookings\?.*room_id=eq\..*status=in\./, (route) =>
    route.request().method() === "HEAD"
      ? route.fulfill({ status: 200, headers: { "content-range": "*/2", "access-control-expose-headers": "content-range" } })
      : route.fallback(),
  );
  await openFirstHouse(page);
  const name = (await page.locator("#house-heading").textContent())!;
  await page.getByRole("button", { name: R.deleteHouse }).click();
  const blocked = page.getByRole("dialog", { name: R.deleteBlockedTitle.replace("{name}", name) });
  await expect(blocked).toBeVisible();
  await expect(blocked).toContainText("2");
  await expect(blocked.getByRole("button", { name: T.common.delete })).toHaveCount(0);
  await blocked.getByRole("button", { name: R.goBack, exact: true }).click();
  await expect(blocked).toHaveCount(0);
  expect(session!.blockedWrites).toEqual([]);
});
