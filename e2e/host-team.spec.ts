import { expect, test } from "@playwright/test";
import type { ActivityPage, StaffAction } from "../src/app/dashboard/team/activity";
import { HOST_STATE, T, openDashboard, requireHost, startHostSession, type HostSession } from "./host-support";

/**
 * The owner's ทีมงาน: what each staff login did. The people and their actions are answered here;
 * the login, the page and its requests are real. Nobody is added or removed: writes are stubbed.
 *
 *   E2E_HOST_STATE=e2e/.auth/host.json npx playwright test host-team --workers=1
 */

test.use({ storageState: HOST_STATE });

const A = T.staffActivity;
const fill = (message: string, name: string) => message.replace("{name}", name);
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());

const NOI = { id: "5f0b6f0e-1111-4111-8111-000000000001", name: "น้อย", removed: false };
const EK = { id: "5f0b6f0e-1111-4111-8111-000000000002", name: "เอก", removed: false };
const ROWS = [NOI, EK].map((p) => ({ id: p.id, name: p.name, email: `${p.id.at(-1)}@example.com`, created_at: "2026-11-16T03:00:00Z" }));
const action = (n: number, by: string, over: Partial<StaffAction> = {}): StaffAction => ({
  id: `a${n}`, at: new Date(Date.parse(`${today}T04:00:00Z`) - n * 3_600_000).toISOString(), by, event: "ROOM_DELETED", house: null, data: { name: `บ้าน ${n}` }, booking: null, ...over,
});
/** 25 of them, so a second page follows the first 20. The newest opens a booking. */
const ACTIONS = [
  action(0, NOI.id, { event: "CHECKIN", booking: { id: "5f0b6f0e-1111-4111-8111-0000000000b1", guest: "Emma E2E", check_in: today, check_out: today, houses: ["r1"] } }),
  ...Array.from({ length: 24 }, (_, i) => action(i + 1, i % 2 ? NOI.id : EK.id)),
];

let session: HostSession | undefined;
let staff: typeof ROWS;
let people: ActivityPage["people"];
let down: boolean;

test.beforeEach(async ({ page }) => {
  requireHost();
  session = await startHostSession(page);
  staff = ROWS;
  people = [NOI, EK];
  down = false;
  await page.route(/\/api\/host\/staff$/, (route) => (route.request().method() === "GET" ? route.fulfill({ json: { staff } }) : route.fallback()));
  // The real route's paging and filter, on these rows.
  await page.route(/\/api\/host\/staff\/activity\?/, (route) => {
    if (down) return route.fulfill({ status: 500, json: { error: "x" } });
    const q = new URL(route.request().url()).searchParams;
    const rows = ACTIONS.filter((a) => (!q.get("staff") || a.by === q.get("staff")) && (!q.get("before") || a.at < q.get("before")!));
    return route.fulfill({ json: { people, houses: { r1: "บ้านริมน้ำ" }, actions: rows.slice(0, 20), more: rows.length > 20 } satisfies ActivityPage });
  });
});

test.afterEach(() => {
  if (!session) return; // skipped before it started (no saved login)
  expect(session.blockedWrites, "a write reached the network without a stub").toEqual([]);
  session = undefined;
});

test("team: everyone's actions, older ones on request, and one person's alone", async ({ page }) => {
  await openDashboard(page, "/dashboard/team");
  const list = page.getByRole("region", { name: A.title });
  const rows = list.getByRole("listitem");
  await expect(rows).toHaveCount(20);
  await expect(list.getByRole("heading", { name: A.today })).toBeVisible();
  await expect(rows.first()).toContainText("Emma E2E · บ้านริมน้ำ");
  await expect(rows.first().getByRole("link")).toHaveAttribute("href", /\/dashboard\/bookings\?booking=/);
  await expect(rows.nth(1).getByRole("link")).toHaveCount(0);

  await list.getByRole("button", { name: A.more }).click();
  await expect(rows).toHaveCount(25);
  await expect(rows.nth(20)).toBeFocused();
  await expect(list.getByRole("button", { name: A.more })).toHaveCount(0);

  await list.getByRole("button", { name: EK.name }).click();
  await expect(rows).toHaveCount(12);
  await expect(rows.filter({ hasText: NOI.name })).toHaveCount(0);
});

test("team: a removed login keeps its actions, under its own name", async ({ page }) => {
  await session!.stubWrite("DELETE", /\/api\/host\/staff\/[^/]+$/, () => {
    staff = [ROWS[0]];
    people = [NOI, { ...EK, removed: true }];
    return { body: { success: true } };
  });
  await openDashboard(page, "/dashboard/team");
  await page.getByRole("button", { name: fill(T.hostStaff.rowMenuAria, EK.name) }).click();
  await page.getByRole("menuitem", { name: T.hostStaff.confirmRemove }).click();
  await page.getByLabel(T.hostStaff.ownerPassword).fill("not-a-real-password");
  await page.getByRole("button", { name: T.hostStaff.confirmRemove, exact: true }).click();
  await page.getByRole("button", { name: fill(A.removed, EK.name) }).click();
  await expect(page.getByRole("region", { name: A.title }).getByRole("listitem")).toHaveCount(12);
});

test("team: says the list could not be read, and reads it on a second try", async ({ page }) => {
  down = true;
  await openDashboard(page, "/dashboard/team");
  const list = page.getByRole("region", { name: A.title });
  await expect(list.getByRole("alert")).toContainText(A.failed);
  await expect(page.getByText(ROWS[0].email)).toBeVisible();
  down = false;
  await list.getByRole("button", { name: A.again }).click();
  await expect(list.getByRole("listitem")).toHaveCount(20);
});

test("team: nothing about actions for a host with no staff", async ({ page }) => {
  staff = [];
  people = [];
  await openDashboard(page, "/dashboard/team");
  await expect(page.getByText(T.hostStaff.emptyTitle)).toBeVisible();
  await expect(page.getByText(A.title)).toHaveCount(0);
});
