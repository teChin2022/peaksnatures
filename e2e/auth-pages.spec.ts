import { expect, test } from "@playwright/test";
import { T, expectNoUnexpectedWrites, startSession, type Session } from "./support";

/**
 * The host auth pages are in the brand and have structure (ui-audit A1, A2,
 * S14, S18): one <h1> inside <main>, a Thai <title>, named password toggles.
 * Pages are only opened, never submitted; startSession aborts any write.
 */

let session: Session;

test.afterEach(() => {
  if (session) expectNoUnexpectedWrites(session);
});

const PAGES = [
  { path: "/login", heading: T.auth.signIn, title: T.auth.signIn },
  { path: "/register", heading: T.auth.register, title: T.auth.registerAs },
  { path: "/forgot-password", heading: T.auth.forgotPasswordTitle, title: T.auth.forgotPasswordTitle },
];

for (const { path, heading, title } of PAGES) {
  test(`${path} has one h1 in main and a Thai title`, async ({ page, context }) => {
    session = await startSession(page, context);
    await page.goto(path);

    const main = page.getByRole("main");
    await expect(main).toHaveCount(1);
    await expect(main.getByRole("heading", { level: 1 })).toHaveText(heading);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page).toHaveTitle(new RegExp(title));
  });
}

test("the password toggle on /login says what it does", async ({ page, context }) => {
  session = await startSession(page, context);
  await page.goto("/login");
  const toggle = page.getByRole("button", { name: T.auth.showPassword });
  await expect(toggle).toBeAttached();
  await toggle.click();
  await expect(page.getByRole("button", { name: T.auth.hidePassword })).toBeAttached();
});

// The callback sends every link it cannot use to /login?error=auth_failed, which used to say nothing.
test("a link that failed says why, and what to do next", async ({ page, context }) => {
  session = await startSession(page, context);
  await page.goto("/login?error=auth_failed");
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(T.auth.errorLinkFailed);
});

test("an unconfirmed email can be sent the link again", async ({ page, context }) => {
  session = await startSession(page, context);
  const sent: unknown[] = [];
  await page.route("**/api/auth/send-otp", (route) => route.fulfill({ status: 401, json: { error: "EMAIL_NOT_CONFIRMED" } }));
  await page.route("**/api/auth/send-magic-link", (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ status: 200, json: { success: true } });
  });
  await page.goto("/login");
  await page.waitForFunction(() => (window as { __turnstilePassed?: boolean }).__turnstilePassed === true);
  const main = page.getByRole("main");
  await main.locator("#email").fill("host@example.com");
  await main.locator("#password").fill("not-a-real-password");
  await main.locator("button[type=submit]").click();

  await expect(main.getByRole("alert")).toHaveText(T.auth.errorEmailNotConfirmed);
  await main.getByRole("button", { name: T.auth.magicLinkButton }).click();
  await expect(main.getByRole("status")).toHaveText(T.auth.magicLinkSent.replace("{email}", "host@example.com"));
  await expect(main.getByRole("alert")).toHaveCount(0);
  expect(sent).toEqual([{ email: "host@example.com" }]);
});

// The rate limiter's 429 used to read as a general failure, which invites another try at once.
for (const path of ["/register", "/forgot-password"]) {
  test(`${path} says to wait when there were too many requests`, async ({ page, context }) => {
    session = await startSession(page, context);
    await page.route(`**/api/auth${path}`, (route) => route.fulfill({ status: 429, json: { error: "Too many requests. Please try again later." } }));
    await page.goto(path);
    await page.waitForFunction(() => (window as { __turnstilePassed?: boolean }).__turnstilePassed === true);
    const main = page.getByRole("main");
    await main.locator("#email").fill("host@example.com");
    if (path === "/register") {
      await main.locator("#name").fill("Somchai");
      await main.locator("#phone").fill("0812345678");
      await main.locator("#password").fill("Not_a_real_1");
      await main.locator("#confirmPassword").fill("Not_a_real_1");
      await main.getByRole("checkbox").check();
    }
    await main.locator("button[type=submit]").click();
    await expect(main.getByText(T.common.errorTooManyRequests)).toBeVisible();
  });
}
