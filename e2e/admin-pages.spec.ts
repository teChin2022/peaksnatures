import { expect, test, type Page } from "@playwright/test";
import { startHostSession, type HostSession } from "./host-support";

/**
 * Platform admin pages, signed in. Reads the real data the app points at;
 * nothing is written (the same guard as the host specs: every write a test has
 * not stubbed is aborted and the test fails).
 *
 * Save an admin login once (admin login always asks for the emailed code):
 *
 *   npx playwright open --channel=chrome --save-storage=e2e/.auth/admin.json http://localhost:3000/admin/login
 *
 * log in, close the window, then run
 *
 *   E2E_ADMIN_STATE=e2e/.auth/admin.json npx playwright test admin-pages
 *
 * e2e/.auth/ is gitignored; the file holds that session's cookies.
 */

const ADMIN_STATE = process.env.E2E_ADMIN_STATE;
test.use({ storageState: ADMIN_STATE });

let session: HostSession | undefined;

test.beforeEach(async ({ page }) => {
  test.skip(!ADMIN_STATE, "Set E2E_ADMIN_STATE to a saved admin storage state (see the comment at the top).");
  session = await startHostSession(page);
});

test.afterEach(() => {
  if (!session) return;
  expect(session.blockedWrites, "a write reached the network without a stub").toEqual([]);
  session = undefined;
});

async function openAdmin(page: Page, path: string) {
  await page.goto(path);
  await expect(page, "the saved admin login has expired: save e2e/.auth/admin.json again").not.toHaveURL(/\/admin\/login/);
}

const PAGES: [string, string][] = [
  ["/admin", "Platform Dashboard"],
  ["/admin/hosts", "Hosts"],
  ["/admin/homestays", "Homestays"],
  ["/admin/bookings", "Bookings"],
  ["/admin/bookings/date-changes", "Date change requests"],
  ["/admin/reviews", "Reviews"],
  ["/admin/billing", "Billing"],
  ["/admin/billing/rejected", "Rejected payments"],
  ["/admin/revenue", "Revenue"],
  ["/admin/promo-codes", "Promo Codes"],
  ["/admin/logs", "Logs"],
  ["/admin/settings", "Settings"],
];

for (const [path, title] of PAGES) {
  test(`${path} loads its page, not an error, and fits the screen`, async ({ page }) => {
    await openAdmin(page, path);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(page.getByText(/^Couldn't load/)).toHaveCount(0);
    await expect(page.getByText("This page couldn't load")).toHaveCount(0);
    // Wide tables scroll inside their card; the page itself never scrolls sideways.
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

test("the menu marks the page you are on, and only that one", async ({ page }) => {
  await openAdmin(page, "/admin/billing/rejected");
  const menu = page.getByRole("button", { name: "Open menu" });
  if (await menu.isVisible()) await menu.click();
  const current = page.locator('nav[aria-label="Admin"] a[aria-current="page"]:visible');
  await expect(current).toHaveCount(1);
  await expect(current).toHaveAttribute("href", "/admin/billing/rejected");
});

test("taking a homestay offline asks first, and Cancel writes nothing", async ({ page }) => {
  await openAdmin(page, "/admin/homestays");
  const on = page.getByRole("switch", { checked: true }).first();
  test.skip((await on.count()) === 0, "no homestay is online to try this on");

  await on.click();
  const dialog = page.getByRole("dialog", { name: /^Take .+ offline\?$/ });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(on).toBeChecked();
});

test("bookings: the dashboard's pending total opens the filtered list, and search sends the term", async ({ page }) => {
  await openAdmin(page, "/admin");
  const pending = page.getByRole("link", { name: /Pending bookings/ });
  await expect(pending).toHaveAttribute("href", "/admin/bookings?status=pending");

  await openAdmin(page, "/admin/bookings?status=pending");
  await expect(page.getByRole("button", { name: /^Waiting for host/ })).toHaveAttribute("aria-pressed", "true");

  const searched = page.waitForRequest((r) => r.url().includes("/api/admin/bookings?") && r.url().includes("q=0812345678"));
  await page.getByRole("searchbox", { name: /Search bookings/ }).fill("0812345678");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await searched;
  await expect(page).toHaveURL(/status=pending&q=0812345678/);
});

// Redesigned 2026-12-27: a row opens the booking, which an admin only reads.
test("bookings: a row opens the booking, and Back returns to the same list", async ({ page }) => {
  await openAdmin(page, "/admin/bookings?status=completed");
  const first = page.getByRole("region", { name: "Bookings" }).getByRole("link").first();
  await expect(first.or(page.getByText("No completed bookings"))).toBeVisible();
  test.skip((await first.count()) === 0, "no completed booking to open");

  await first.click();
  await expect(page).toHaveURL(/\/admin\/bookings\/[0-9a-f-]{36}$/);
  for (const name of ["Stay", "Money", "Guest", "Host", "Booking code", "Activity"]) {
    await expect(page.getByRole("heading", { level: 2, name, exact: true })).toBeVisible();
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  await page.goBack();
  await expect(page.getByRole("button", { name: "Completed" })).toHaveAttribute("aria-pressed", "true");
});

test("bookings: releasing dates at checkout asks first, and Keep it writes nothing", async ({ page }) => {
  await page.route("**/api/admin/booking-holds", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { data: [{ id: "x-1", check_in: "2026-12-31", check_out: "2027-01-02", guest_phone: null, house_name: "Hill House", homestay_name: "Sample", minutes_left: 7 }] } })
      : route.fallback(),
  );
  await openAdmin(page, "/admin/bookings?status=checkout");
  await page.getByRole("button", { name: /^Release Hill House/ }).click();
  const dialog = page.getByRole("dialog", { name: /^Release Hill House/ });
  await dialog.getByRole("button", { name: "Keep it" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Release Hill House/ })).toBeFocused();
});

/** The first approved host's page, or false when there is none. */
async function openFirstHost(page: Page): Promise<boolean> {
  await openAdmin(page, "/admin/hosts");
  const first = page.locator('main a[href^="/admin/hosts/"]').first();
  await expect(first.or(page.getByText(/^No hosts/))).toBeVisible();
  if ((await first.count()) === 0) return false;
  await first.click();
  await expect(page).toHaveURL(/\/admin\/hosts\/[0-9a-f-]{36}$/);
  return true;
}

// Redesigned 2026-12-27: a row opens the host, and everything about them is edited there in place.
test("a host opens from the list, and a rate of 0 is refused in place", async ({ page }) => {
  test.skip(!(await openFirstHost(page)), "no approved host to try this on");
  await page.getByRole("button", { name: "Edit rates" }).click();
  const rate = page.getByLabel("Guest bookings", { exact: true });
  await expect(rate).toBeFocused();
  await rate.fill("0");
  await page.getByRole("button", { name: "Save rates" }).click();
  await expect(page.getByText("Enter a number above 0, up to 100.")).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name: "Edit rates" })).toBeFocused();
});

test("hosts: a search goes in the URL, and Clear search brings everyone back", async ({ page }) => {
  await openAdmin(page, "/admin/hosts");
  await page.getByRole("searchbox", { name: /Search hosts/ }).fill("zzzz-no-such-host");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\?q=zzzz-no-such-host$/);
  await expect(page.getByText("No hosts found")).toBeVisible();
  await page.getByText("Clear search", { exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/hosts$/);
  await expect(page.getByRole("searchbox", { name: /Search hosts/ })).toHaveValue("");
});

test("billing keeps its status filter in the URL", async ({ page }) => {
  await openAdmin(page, "/admin/billing?status=paid");
  await expect(page.getByRole("button", { name: "Paid", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "All", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/billing$/);
});

test("billing: cancelling an invoice says what it does, and sends nothing until confirmed", async ({ page }) => {
  await page.route(/\/api\/admin\/invoices\?/, (route) => route.fulfill({ json: {
    invoices: [{ id: "inv-e2e", host_id: "host-e2e", amount: 9000, period_start: "2027-01-01", period_end: "2027-12-31", status: "pending", due_date: "2027-01-01", paid_at: null, slip_url: null, easyslip_verified: false, created_at: "2027-01-01T00:00:00Z", host: { name: "E2E host" } }],
    total: 1,
  } }));
  await session!.stubWrite("PATCH", /\/api\/admin\/invoices\/inv-e2e\/status$/, () => ({ body: { success: true } }));
  await openAdmin(page, "/admin/billing");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("the next nightly run bills them again");
  await page.screenshot({ path: test.info().outputPath("cancel-invoice.png") });
  await dialog.getByRole("button", { name: "Keep it" }).click();
  expect(session!.writes).toEqual([]);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await dialog.getByRole("button", { name: "Cancel invoice" }).click();
  await expect(page.getByText("Invoice cancelled")).toBeVisible();
  expect(session!.writes).toEqual([{ key: "PATCH /api/admin/invoices/inv-e2e/status", body: { status: "cancelled" } }]);
});

test("the dashboard's blocked-hosts link opens the Blocked filter", async ({ page }) => {
  const listed = page.waitForRequest((r) => r.url().includes("/api/admin/hosts?") && r.url().includes("status=blocked"));
  await openAdmin(page, "/admin/hosts?status=blocked");
  await listed;
  await expect(page.getByRole("button", { name: /^Bookings blocked/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(/^Couldn't load/)).toHaveCount(0);
});

test("a host's activity opens in Logs, filtered to that host", async ({ page }) => {
  test.skip(!(await openFirstHost(page)), "no host to open");
  await page.getByRole("button", { name: "Activity", exact: true }).click();
  const allActivity = page.getByRole("link", { name: "All activity in Logs" });
  test.skip((await allActivity.count()) === 0, "this host has no recorded activity");

  await allActivity.click();
  await expect(page).toHaveURL(/\/admin\/logs\?host_id=[0-9a-f-]{36}$/);
  if (!(await page.getByLabel("Host", { exact: true }).isVisible())) await page.getByRole("button", { name: /^Filters/ }).click();
  await expect(page.getByLabel("Host", { exact: true })).not.toHaveValue("");
});

// Redesigned 2026-12-26: topics and filters live in the URL, and an entry opens in place.
test("logs: a topic goes in the URL, and an entry opens in place", async ({ page }) => {
  await openAdmin(page, "/admin/logs");
  const asked = page.waitForRequest((r) => r.url().includes("/api/admin/logs?") && r.url().includes("topic=money"));
  await page.getByRole("button", { name: "Money", exact: true }).click();
  await asked;
  await expect(page).toHaveURL(/\/admin\/logs\?topic=money$/);

  await page.getByRole("button", { name: "All", exact: true }).click();
  const entry = page.locator("main li > button").first();
  await expect(entry.or(page.getByText("No logs found"))).toBeVisible();
  test.skip((await entry.count()) === 0, "nothing has been logged yet");
  await entry.click();
  await expect(entry).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("main dt", { hasText: /^Time$/ })).toBeVisible();
});

// Read first, edit per section (2026-12-25). Writes nothing: the refused rate and the unconfirmed account never reach the API.
test("settings: a blank rate is refused, and a new payment account asks before saving", async ({ page }) => {
  await openAdmin(page, "/admin/settings");

  await page.getByRole("button", { name: "Edit commission" }).click();
  await page.getByLabel("Guest bookings").fill("");
  await page.getByRole("button", { name: "Save commission" }).click();
  await expect(page.getByText("Enter a number from 0 to 100.")).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();

  await page.getByRole("button", { name: "Edit where hosts pay" }).click();
  await page.getByRole("radio", { name: "PromptPay QR" }).check();
  await page.getByLabel("PromptPay ID").fill("0000000000");
  await page.getByRole("button", { name: "Save account" }).click();
  const dialog = page.getByRole("dialog", { name: "Change where hosts pay?" });
  await expect(dialog).toContainText("0000000000");
  await dialog.getByRole("button", { name: "Go back" }).click();
  await expect(page.getByLabel("PromptPay ID")).toHaveValue("0000000000");
});
