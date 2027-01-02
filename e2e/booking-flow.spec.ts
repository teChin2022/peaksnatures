import { expect, test, type Locator, type Page } from "@playwright/test";
import en from "../messages/en.json";
import {
  COUNTERS,
  CREATED_ID,
  T,
  addHouses,
  bookingPosts,
  chooseDates,
  chosenHouses,
  expectNoUnexpectedWrites,
  freePairs,
  nextButton,
  openCalendar,
  reachPayment,
  reachReview,
  requireSlug,
  startSession,
  tapHouse,
  type HostMode,
  type Session,
} from "./support";

/**
 * The guest booking flow in a real browser, up to and including placing the
 * booking. The host's mode is set per test by rewriting the page's own payload
 * (see support.ts), so the database needs no set-up and nothing is written:
 * every API write is stubbed, and the test fails if one was not.
 *
 * Unit tests (src/components/booking/booking-section.test.ts) cover the same
 * logic in a DOM; this checks it in the real page, at phone and desktop widths.
 */

// A real 1x1 PNG: the form compresses the slip through a canvas before sending it.
const SLIP_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);
const CODE = CREATED_ID.slice(0, 8);

let session: Session;

async function open(
  page: Page,
  context: Parameters<typeof startSession>[1],
  mode: HostMode,
  options: { holdMs?: number; turnstile?: "pass" | "blocked"; cancellationDays?: number; guestTypes?: typeof COUNTERS } = {},
) {
  session = await startSession(page, context, { mode, ...options });
  return session;
}

test.afterEach(() => {
  // Whatever a test checked, it must not have written anything it did not stub.
  if (session) expectNoUnexpectedWrites(session);
});

/** A message as the guest reads it: <nw> only keeps a Thai phrase on one line, <b> only makes it bold. */
const plain = (message: string) => message.replace(/<\/?(nw|b)>/g, "");

test.describe("the guest details step", () => {
  test("lets a guest book without choosing a province", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "quick");
    await reachPayment(page, slug, { province: false });

    await page.getByRole("button", { name: T.booking.quickSubmit }).click();
    await expect(page.getByRole("dialog").getByText(T.booking.quickPlacedTitle)).toBeVisible();
    expect(bookingPosts(session)[0].body).not.toHaveProperty("guest_province");
  });

  // A pasted number keeps its digits (maxLength used to cut "081-234-5678" before the dashes were stripped),
  // and a +66 number is refused with the 0 format instead of being saved without its last digit.
  test("takes a pasted number with dashes, and asks for the 0 format instead of +66", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    await page.goto(`/${slug}/book`);
    await chooseDates(page);
    await addHouses(page, 1, { book: true });
    const phone = page.locator("#bk-phone");

    // Checked here, while the details step is on screen (it unmounts once the guest moves on):
    // the required mark is the destructive-red asterisk, and the province carries none.
    await expect(page.locator('label[for="bk-name"] span.text-destructive')).toHaveCount(1);
    await expect(page.locator('label[for="bk-province"] span.text-destructive')).toHaveCount(0);

    await phone.focus();
    await page.keyboard.insertText("081-234-5678");
    await expect(phone).toHaveValue("0812345678");

    await phone.fill("");
    await phone.pressSequentially("+66812345678");
    await page.locator('[data-checkout="open"]').getByRole("checkbox").check();
    await page.locator("#bk-name").fill("ทดสอบ ระบบ");
    await page.locator("#bk-email").fill("e2e@example.com");
    await page.getByRole("button", { name: T.booking.continuePayment }).click();
    await expect(page.locator("#bk-phone-error")).toHaveText(T.booking.errorPhoneStartZero);
    await expect(phone).toBeFocused();
    await expect(page.getByRole("button", { name: T.booking.confirmProceed })).toHaveCount(0);
  });

  test("still sends the province when the guest chooses one", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "quick");
    await reachPayment(page, slug);
    await page.getByRole("button", { name: T.booking.quickSubmit }).click();
    await expect(page.getByRole("dialog").getByText(T.booking.quickPlacedTitle)).toBeVisible();
    expect(bookingPosts(session)[0].body).toHaveProperty("guest_province", expect.any(String));
  });
});

test.describe("a host on the normal flow", () => {
  test("keeps the slip upload, with no quick booking anywhere", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    await reachPayment(page, slug);

    // The slip upload is on the payment page itself, with no "I have transferred" screen first.
    await expect(page.getByRole("button", { name: T.booking.submitBooking })).toBeVisible();
    await expect(page.getByRole("button", { name: T.booking.iveTransferred })).toHaveCount(0);
    await expect(page.getByRole("button", { name: T.booking.quickSubmit })).toHaveCount(0);
    await expect(page.getByRole("button", { name: T.booking.quickSubmitAlt })).toHaveCount(0);
  });

  test("verifies the slip, then books with the slip fields and no quick flag", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    await reachPayment(page, slug);

    await page.locator('input[type="file"]').setInputFiles({ name: "slip.png", mimeType: "image/png", buffer: SLIP_PNG });
    await expect(page.getByRole("button", { name: T.booking.submitBooking })).toBeEnabled();
    await page.getByRole("button", { name: T.booking.submitBooking }).click();

    await expect(page.getByRole("dialog").getByText(T.booking.confirmedTitle)).toBeVisible();

    const paths = session.calls.map((c) => c.path);
    expect(paths.indexOf("/api/verify-slip")).toBeGreaterThan(-1);
    expect(paths.indexOf("/api/verify-slip")).toBeLessThan(paths.indexOf("/api/bookings"));

    const [post] = bookingPosts(session);
    expect(post.path).toBe("/api/bookings");
    expect(post.body).toMatchObject({ slip_hash: "hash-e2e", easyslip_verified: true });
    expect(post.body).not.toHaveProperty("quick");
  });

  // Bangkok Bank slips stay SLIP_PENDING for minutes. The guest is warned before transferring,
  // and a slip still pending goes to the host as a pending booking instead of a "retry" dead end.
  test("warns about Bangkok Bank before the transfer, and books a still-pending slip for the host", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    session.respond("POST /api/verify-slip", {
      body: { verified: false, slip_pending: true, reason: "SLIP_PENDING", slip_hash: "hash-bbl", payment_slip_url: "pending/bbl.jpg" },
    });
    await reachPayment(page, slug, { keepBblDialog: true });

    // The warning covers step 3 until the guest acknowledges it; the note then stays under the QR code.
    const dialog = page.getByRole("dialog", { name: plain(T.booking.bblSlipNote) });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: T.booking.bblAckButton }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId("bbl-slip-notice")).toBeVisible();

    await page.locator('input[type="file"]').setInputFiles({ name: "slip.png", mimeType: "image/png", buffer: SLIP_PNG });
    await page.getByRole("button", { name: T.booking.submitBooking }).click();

    await expect(page.getByRole("dialog").getByText(T.booking.confirmedTitlePending)).toBeVisible();
    const posts = bookingPosts(session);
    expect(posts).toHaveLength(1);
    expect(posts[0].body).toMatchObject({ slip_hash: "hash-bbl", easyslip_verified: false });
    expect(posts[0].body).not.toHaveProperty("quick");
  });

  // The slip passed, then the booking failed. EasySlip calls a checked slip a duplicate forever,
  // so a guest who has paid must never be asked for another slip, new dates, or a second transfer.
  for (const [status, desc] of [[500, plain(T.booking.paidNotBookedDesc)], [409, plain(T.booking.paidNotBookedTakenDesc)]] as const) {
    test(`ends on a "payment received" page with the host's contact when the booking fails (${status}) after the slip passed`, async ({ page, context }) => {
      const slug = requireSlug();
      await open(page, context, "normal");
      session.respond("POST /api/bookings", { status, body: { error: "e2e" } });
      await reachPayment(page, slug);

      await page.locator('input[type="file"]').setInputFiles({ name: "slip.png", mimeType: "image/png", buffer: SLIP_PNG });
      await page.getByRole("button", { name: T.booking.submitBooking }).click();

      const paid = page.getByTestId("paid-not-booked");
      await expect(paid.getByRole("heading", { name: T.booking.paidNotBookedTitle })).toBeVisible();
      await expect(paid).toContainText(desc);
      await expect(paid).toContainText("TR-E2E");
      await expect(paid.getByRole("link").first().or(paid.getByText(T.booking.hostContactNone))).toBeVisible();
      // Nothing invites a second transfer: no upload, no amount to pay, no clock, still in the checkout.
      await expect(page.getByRole("button", { name: T.booking.submitBooking })).toHaveCount(0);
      await expect(page.getByText(T.booking.amountToTransfer)).toHaveCount(0);
      await expect(page.getByRole("timer")).toHaveCount(0);
      await expect(page.locator('[data-checkout="open"]')).toBeAttached();
      expect(bookingPosts(session)).toHaveLength(1);
    });
  }

  // An iPad guest pays in a banking app on the same iPad: the "save the QR" step is for touch screens, not phone widths.
  test("asks to save the QR on a touch screen at any width, never with a mouse", async ({ page, context }, testInfo) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    await reachPayment(page, slug);

    const step = page.getByText(T.booking.payStep1);
    if (testInfo.project.name === "phone") {
      await expect(page.getByText(T.booking.phoneStepOpen)).toBeVisible();
      await page.setViewportSize({ width: 820, height: 1180 });
      await expect(step).toBeVisible();
      await expect(page.getByText(T.booking.phoneStepOpen)).toHaveCount(0);
    } else {
      await expect(step).toBeHidden();
    }
  });

  // The guest needs the picture in their banking app, and the 10-minute hold must still be theirs after saving it.
  test("on a phone, saves the QR without letting go of the hold", async ({ page, context }, testInfo) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    await reachPayment(page, slug);
    if (testInfo.project.name !== "phone") {
      await expect(page.getByText(T.booking.phoneStepOpen)).toHaveCount(0);
      return;
    }

    const url = page.url();
    const saved = page.waitForEvent("download");
    await page.getByRole("button", { name: T.booking.saveQrImage }).click();
    expect((await saved).suggestedFilename()).toMatch(/^promptpay-\d+(\.\d+)?\.png$/);

    await expect(page.getByText(T.booking.phoneStepOpen)).toBeVisible();
    await expect(page.getByText(T.booking.phoneQrAnyBank)).toBeVisible();
    expect(page.url()).toBe(url);
    await expect(page.getByRole("timer")).toBeVisible();
    await expect(page.getByRole("button", { name: T.booking.submitBooking })).toBeVisible();
    expect(session.calls.filter((c) => c.method === "DELETE")).toEqual([]);
  });
});

// The site header's name link, menu and TH/EN left mid-payment without the leave dialog.
test.describe("the checkout over the page", () => {
  test("hides the site header while it is open, and brings it back on the way out", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    const header = page.locator("[data-site-header]");
    await page.goto(`/${slug}/book`);
    await expect(header).toBeVisible();

    await reachReview(page, slug);
    const checkout = page.getByRole("dialog", { name: T.booking.yourBooking });
    await expect(checkout).toHaveAttribute("aria-modal", "true");
    await expect(header).toBeHidden();

    // Review → details → the houses.
    await checkout.getByRole("button", { name: T.common.back }).click();
    await checkout.getByRole("button", { name: T.common.back }).click();
    await expect(page.locator('[data-checkout="open"]')).toHaveCount(0);
    await expect(header).toBeVisible();
  });
});

test.describe("a host on quick booking only", () => {
  test("has no slip upload: one button places the booking", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "quick");
    await reachPayment(page, slug);

    await expect(page.getByRole("button", { name: T.booking.quickSubmit })).toBeVisible();
    await expect(page.getByRole("button", { name: T.booking.iveTransferred })).toHaveCount(0);
    await expect(page.getByText(T.booking.quickPayStep4)).toBeVisible();
    await expect(page.getByText(T.booking.quickNoSlipTitle)).toBeVisible();
    await expect(page.getByText(T.booking.quickNoSlipDesc)).toBeVisible();
    // No slip goes through EasySlip here, so neither the Bangkok Bank dialog nor the note applies.
    await expect(page.getByText(plain(T.booking.bblSlipNote))).toHaveCount(0);
    await expect(page.getByRole("button", { name: T.booking.bblAckButton })).toHaveCount(0);
  });

  test("places the booking with no slip, and tells the guest what to do next", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "quick");
    await reachPayment(page, slug);
    await page.getByRole("button", { name: T.booking.quickSubmit }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText(T.booking.quickPlacedTitle)).toBeVisible();
    await expect(dialog.getByText(CODE)).toBeVisible();
    await expect(dialog.getByText(T.booking.amountToTransfer)).toBeVisible();
    // However the homestay set up its contacts, the guest is given a way to reach the host.
    await expect(dialog.locator('a[href^="https://m.me"], a[href^="https://www.facebook.com"], a[href^="tel:"]').first().or(dialog.getByText(T.booking.hostContactNone))).toBeVisible();

    const posts = bookingPosts(session);
    expect(posts).toHaveLength(1);
    expect(posts[0].body).toMatchObject({ quick: true, easyslip_verified: false });
    for (const key of ["slip_hash", "slip_trans_ref", "payment_slip_url", "easyslip_response"]) {
      expect(posts[0].body).not.toHaveProperty(key);
    }
    expect(session.calls.some((c) => c.path === "/api/verify-slip")).toBe(false);
  });

  test("sends the Turnstile token once the challenge passes", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "quick");
    await reachPayment(page, slug);
    // The widget is loaded on demand, so give it a moment to render before deciding there is none.
    const widgetUsed = await page
      .waitForFunction(() => Boolean((window as { __turnstileRendered?: boolean }).__turnstileRendered), null, { timeout: 5_000 })
      .then(() => true, () => false);
    test.skip(!widgetUsed, "NEXT_PUBLIC_TURNSTILE_SITE_KEY is not set here, so there is no challenge to pass");

    await page.getByRole("button", { name: T.booking.quickSubmit }).click();
    await expect(page.getByRole("dialog").getByText(T.booking.quickPlacedTitle)).toBeVisible();
    expect(bookingPosts(session)[0].body).toMatchObject({ turnstile_token: "e2e-token" });
  });

  test("still books when Cloudflare cannot be reached, without a token", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "quick", { turnstile: "blocked" });
    await reachPayment(page, slug);

    // The button waits a few seconds for a challenge that never arrives, then goes ahead.
    await expect(page.getByRole("button", { name: T.booking.quickSubmit })).toBeEnabled({ timeout: 20_000 });
    await page.getByRole("button", { name: T.booking.quickSubmit }).click();

    await expect(page.getByRole("dialog").getByText(T.booking.quickPlacedTitle)).toBeVisible();
    expect(bookingPosts(session)[0].body).not.toHaveProperty("turnstile_token");
  });

  test("books several houses in one booking, through the group route", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "quick");
    await reachPayment(page, slug, { houses: 2 });
    await page.getByRole("button", { name: T.booking.quickSubmit }).click();

    await expect(page.getByRole("dialog").getByText(T.booking.quickPlacedTitle)).toBeVisible();
    const [post] = bookingPosts(session);
    expect(post.path).toBe("/api/bookings/group");
    expect(post.body).toMatchObject({ quick: true, easyslip_verified: false });
    expect((post.body?.items as unknown[]).length).toBe(2);
  });

  test("explains a refusal and leaves the guest on the payment step", async ({ page, context }) => {
    const slug = requireSlug();
    const s = await open(page, context, "quick");
    await reachPayment(page, slug);
    s.respond("POST /api/bookings", { status: 429, body: { error: "no", code: "TOO_MANY_PENDING" } });
    await page.getByRole("button", { name: T.booking.quickSubmit }).click();

    await expect(page.getByText(T.booking.errorQuickPendingLimit)).toBeVisible();
    // No dialog opened over the checkout (which is itself a dialog, data-checkout).
    await expect(page.locator('[role="dialog"]:not([data-checkout])')).toHaveCount(0);
    await expect(page.getByRole("button", { name: T.booking.quickSubmit })).toBeEnabled();
  });

  test("shows the expired page with the host's contact when the hold runs out, in case the guest already transferred", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "quick", { holdMs: 5000 });
    await reachPayment(page, slug);

    await expect(page.getByRole("dialog").getByText(T.booking.quickExpiredTitle)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("dialog").getByText(T.booking.holdExpiredReleased)).toBeVisible();
  });
});

test.describe("a host on both", () => {
  test("keeps the upload first and offers the quick way as a second choice", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "both");
    await reachPayment(page, slug);

    await expect(page.getByRole("button", { name: T.booking.submitBooking })).toBeVisible();
    await expect(page.getByRole("button", { name: T.booking.quickSubmitAlt })).toBeVisible();
  });

  test("the second choice places a quick booking", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "both");
    await reachPayment(page, slug);
    await page.getByRole("button", { name: T.booking.quickSubmitAlt }).click();

    await expect(page.getByRole("dialog").getByText(T.booking.quickPlacedTitle)).toBeVisible();
    expect(bookingPosts(session)[0].body).toMatchObject({ quick: true, easyslip_verified: false });
  });
});

// Critique 2026-12-13: the landing promised "ยืนยันอัตโนมัติ" to every guest, though a quick-only host confirms by
// hand. The landing renders this on the server, so the payload rewrite can't fake a mode here: the test reads the
// E2E host's real mode from /book's payload and checks the landing says the matching line (Vitest covers both).
test.describe("landing booking facts", () => {
  test("says who confirms the booking, by the host's booking mode", async ({ page, context }) => {
    const slug = requireSlug();
    session = await startSession(page, context);
    const book = await (await page.request.get(`/${slug}/book`)).text();
    const mode = book.match(/guest_booking_mode\\*"\s*:\s*\\*"([^"\\]*)/)?.[1];
    expect(mode, "guest_booking_mode was not found in /book's payload; has the Next.js payload format changed?").toBeTruthy();
    const quickOnly = mode === "quick";

    await page.goto(`/${slug}`);
    // Paying in three steps since layout A (owner, 2026-12-21); the last one says who confirms.
    const card = page.locator("#before-stay");
    await expect(card).toContainText(quickOnly ? T.rooms.paymentStepHostConfirms : T.rooms.paymentStepAutoConfirm);
    await expect(card).not.toContainText(quickOnly ? T.rooms.paymentStepAutoConfirm : T.rooms.paymentStepHostConfirms);
    // The booking card beside the photos says it too, by the same rule (owner, 2026-12-22); it shows from lg.
    const aside = page.locator("#about aside");
    await expect(aside).toContainText(quickOnly ? T.rooms.paymentStepHostConfirms : T.rooms.paymentStepAutoConfirm);
    await expect(aside).not.toContainText(quickOnly ? T.rooms.paymentStepAutoConfirm : T.rooms.paymentStepHostConfirms);
  });

  // Owner, 2026-12-22: cheapest first, so the first house carries the page's "from" price; and the amenities strip
  // starts after the facts row (a place with three amenities showed the same three twice).
  test("leads with the cheapest house, keeps each price clear of its button, and lists no amenity twice", async ({ page, context }) => {
    const slug = requireSlug();
    session = await startSession(page, context);
    await page.goto(`/${slug}`);
    const cards = await page.locator("#rooms li", { has: page.locator('a[href*="/book#house-"]') }).evaluateAll((els) =>
      els.map((el) => {
        const price = [...el.querySelectorAll("span")].find((s) => s.textContent!.startsWith("฿"))!;
        const box = (n: Element) => n.getBoundingClientRect();
        const [p, b, c] = [box(price.parentElement!), box(el.querySelector("a")!), box(el)];
        return { price: Number(price.textContent!.replace(/\D/g, "")), overlaps: p.right > b.left && p.bottom > b.top && p.top < b.bottom, inside: b.right <= c.right && p.right <= c.right };
      }),
    );
    test.skip(cards.length === 0, "The E2E homestay has no open house.");
    const prices = cards.map((c) => c.price);
    expect(prices).toEqual([...prices].sort((a, b) => a - b));
    for (const c of cards) expect(c, JSON.stringify(c)).toMatchObject({ overlaps: false, inside: true });

    const facts = await page.locator("#about ul.order-3 li").allTextContents();
    const strip = await page.locator("#amenities li").allTextContents();
    expect(strip.filter((label) => facts.includes(label))).toEqual([]);
  });

  // The stay times and the cancellation window sat only in the host's prose; since the redesign of 2026-12-20 the landing
  // says them in its "before you stay" card. Whatever the E2E host set, the card says what /book's "before you stay"
  // lists, and links to the policies when the host wrote some.
  test("lists the same stay times and cancellation window as /book's before-you-stay", async ({ page, context }) => {
    const slug = requireSlug();
    session = await startSession(page, context);
    await page.goto(`/${slug}/book`);
    const facts = await page.locator('section[aria-labelledby="before-you-stay"] ul li').allTextContents();
    const windowNote = new RegExp(T.booking.cancellationPolicyNote.replace("{days}", "\\d+"));
    // /book always says how cancelling works: the window, or with none the homestay page's own line (clarify 2026-12-16, F25).
    expect(facts.filter((fact) => windowNote.test(fact) || fact === plain(T.rooms.cancellationNone))).toHaveLength(1);

    await page.goto(`/${slug}`);
    const card = page.locator("#before-stay");
    // "Several houses in one booking" when two or more are open (re-critique 2026-12-16, F5): in the houses' subtitle
    // since 2026-12-21, so the before-stay card no longer stands taller than the rest of its row.
    const several = (await page.locator('#rooms a[href*="/book#house-"]').count()) > 1;
    await expect(page.locator("#rooms h2 + p")).toHaveText(several ? T.rooms.severalHouses : T.rooms.chooseSubtitle);
    await expect(card).not.toContainText(T.rooms.severalHouses);
    for (const fact of facts) await expect(card).toContainText(fact);

    const policiesLink = card.locator('a[href="#policies"]');
    if ((await page.locator("#policies").count()) > 0) await expect(policiesLink).toHaveText(T.rooms.readPolicies);
    else await expect(policiesLink).toHaveCount(0);
  });

  // Redesign 2026-12-20 (owner's comp): what a guest checks before booking sits in cards under the houses, four in a row
  // from xl (host, reviews, FAQ, before you stay; two by two from md), then the map, then the fine print in full.
  // Owner, 2026-12-21: the house rules moved from beside the map to under the amenities, and the host came before the
  // reviews.
  test("sets the guest's checks out in cards: four in a row from xl, stacked on phones", async ({ page, context }, testInfo) => {
    const slug = requireSlug();
    session = await startSession(page, context);
    await page.goto(`/${slug}`);
    await expect(page.locator("#host")).toBeVisible();
    const boxes = await page.evaluate(() =>
      ["#amenities", "#rules", "#host", "#reviews", "#faq", "#before-stay", "#location", "#policies"]
        .map((id) => [id, document.querySelector(id)?.getBoundingClientRect()] as const)
        .filter((entry): entry is readonly [string, DOMRect] => Boolean(entry[1]))
        .map(([id, r]) => ({ id, top: Math.round(r.top + window.scrollY), left: Math.round(r.left), right: Math.round(r.right), bottom: Math.round(r.bottom + window.scrollY) })),
    );
    const row = boxes.filter((b) => ["#host", "#reviews", "#faq", "#before-stay"].includes(b.id));
    const [amenities, rules, map] = ["#amenities", "#rules", "#location"].map((id) => boxes.find((b) => b.id === id));
    // The rules under the amenities, above every card; the map under every card.
    if (amenities && rules) expect(rules.top).toBeGreaterThanOrEqual(amenities.bottom);
    if (rules) for (const card of row) expect(card.top, card.id).toBeGreaterThanOrEqual(rules.bottom);
    if (map) for (const card of row) expect(map.top, card.id).toBeGreaterThanOrEqual(card.bottom);
    if (testInfo.project.name === "desktop") {
      for (const card of row) expect(card.top, card.id).toBe(row[0].top);
      // Host first, left to right.
      for (let i = 1; i < row.length; i++) expect(row[i].left, row[i].id).toBeGreaterThan(row[i - 1].left);
      // Full width now that nothing sits beside them: the edges of the cards' grid.
      const grid = (await page.locator("#host").locator("..").boundingBox())!;
      for (const card of [rules, map]) if (card) expect([card.left, card.right], card.id).toEqual([Math.round(grid.x), Math.round(grid.x + grid.width)]);
      // One column per card shown (layout A, owner 2026-12-21): a fixed four left a homestay without reviews (or FAQ)
      // an empty last column, so the last card ends at the grid's edge too.
      expect(row.at(-1)!.right, row.at(-1)!.id).toBe(Math.round(grid.x + grid.width));
    } else {
      for (const card of row) expect(card.left, card.id).toBe(16);
      for (let i = 1; i < row.length; i++) expect(row[i].top).toBeGreaterThanOrEqual(row[i - 1].bottom);
    }
    // The policies come last, under every card (it is the contract: shown in full).
    const policies = boxes.find((b) => b.id === "#policies");
    if (policies) for (const card of boxes.filter((b) => b.id !== "#policies")) expect(policies.top).toBeGreaterThanOrEqual(card.bottom);
  });
});

// Critique 2026-12-15: on a 10k px phone page the menu held only the booking tools, and "where" first appeared under the map.
// Critique 2026-12-15 (F19, F3): the flag-emoji language menu became one "TH / EN" button on every guest page, and the
// landing's wide-screen booking menu is named in words instead of an icon beside six section links.
test.describe("the landing header", () => {
  test("switches the page to English and back in one tap each", async ({ page, context }) => {
    const slug = requireSlug();
    session = await startSession(page, context);
    await page.goto(`/${slug}`);
    const rooms = page.locator("#rooms h2");
    await expect(rooms).toHaveText(T.rooms.chooseTitle);
    const toEnglish = page.getByRole("button", { name: `${T.bookingMenu.languageAria} TH / EN`, exact: true });
    await toEnglish.click();
    await expect(rooms).toHaveText(en.rooms.chooseTitle);
    await page.getByRole("button", { name: `${en.bookingMenu.languageAria} TH / EN`, exact: true }).click();
    await expect(rooms).toHaveText(T.rooms.chooseTitle);
  });

  test("names the wide-screen booking menu, which opens the booking tools", async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "The named menu shows from 1280px; phones use the menu panel.");
    const slug = requireSlug();
    session = await startSession(page, context);
    await page.goto(`/${slug}`);
    await page.getByRole("button", { name: T.bookingMenu.myBooking, exact: true }).click();
    await expect(page.getByRole("menuitem", { name: T.bookingMenu.checkInOut })).toBeVisible();
    await page.keyboard.press("Escape");
    // The row fits on one line in both languages: the first English attempt wrapped every link and button onto two
    // lines without overflowing, and the Thai name touched the first link.
    const headerRow = () =>
      page.locator("nav > div").first().evaluate((row) => {
        const groups = [...row.children].filter((g) => g.getBoundingClientRect().width > 0).map((g) => g.getBoundingClientRect());
        const items = [...row.querySelectorAll("a, button")].filter((el) => el.getBoundingClientRect().width > 0);
        return {
          wrapped: items.filter((el) => el.getBoundingClientRect().height > 44 || el.getClientRects().length > 1).map((el) => el.textContent),
          closestGap: Math.min(...groups.slice(1).map((g, i) => g.left - groups[i].right)),
        };
      });
    await page.evaluate(() => window.scrollTo(0, 1400));
    for (const lang of ["th", "en"]) {
      if (lang === "en") {
        await page.getByRole("button", { name: `${T.bookingMenu.languageAria} TH / EN`, exact: true }).click();
        await expect(page.locator('nav a[href="#about"]')).toHaveText(en.landing.nav.about);
      }
      const { wrapped, closestGap } = await headerRow();
      expect(wrapped, lang).toEqual([]);
      expect(closestGap, lang).toBeGreaterThanOrEqual(20);
    }
  });
});

test.describe("finding your way on the landing", () => {
  test("the phone menu lists the sections first and jumps to one, the booking tools under them", async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== "phone", "the menu panel is for phones and tablets");
    const slug = requireSlug();
    session = await startSession(page, context);
    await page.goto(`/${slug}`);
    await page.getByRole("button", { name: T.common.menu, exact: true }).click();
    const menu = page.getByRole("dialog");
    await expect(menu.getByRole("heading", { name: T.bookingMenu.myBooking })).toBeVisible();
    await expect(menu.getByRole("link", { name: T.bookingMenu.checkInOut })).toBeVisible();
    // A panel over the page, not a blank screen (owner, 2026-12-27): a tap on the dimmed page below it closes it.
    const box = (await menu.boundingBox())!;
    const screen = page.viewportSize()!;
    expect(box.y + box.height).toBeLessThan(screen.height - 40);
    await page.touchscreen.tap(screen.width / 2, screen.height - 20);
    await expect(menu).toBeHidden();
    await page.getByRole("button", { name: T.common.menu, exact: true }).click();
    await menu.getByRole("link", { name: T.landing.nav.houses, exact: true }).click();
    await expect(menu).toBeHidden();
    await expect(page.locator("#rooms h2")).toBeInViewport();
  });

  test("the phone menu on the booking page opens the pay-later dialog, and keeps the menu closed behind it", async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== "phone", "the menu panel is for phones and tablets");
    const slug = requireSlug();
    session = await startSession(page, context);
    await page.goto(`/${slug}/book`);
    await page.getByRole("button", { name: T.bookingMenu.aria, exact: true }).click();
    const menu = page.getByRole("dialog");
    await expect(menu.getByRole("link", { name: T.landing.viewDetails, exact: true })).toBeVisible();
    const resume = menu.getByRole("button", { name: T.bookingMenu.resumeBooking, exact: true });
    test.skip((await resume.count()) === 0, "this host keeps no unpaid bookings");
    await resume.click();
    await expect(page.getByRole("dialog").getByRole("textbox").first()).toBeVisible();
    // Not getByRole: a menu left open behind the dialog is aria-hidden, so it would not be counted.
    await expect(page.locator('[role="dialog"]')).toHaveCount(1);
  });

  // Re-critique 2026-12-16 (F10): where the place is first appeared about 1,850px down. Since the redesign of
  // 2026-12-20 the address sits under the name, on the first screen at every width, with the booking card beside it
  // from lg and the bottom bar below lg.
  test("says what and where the place is on the first screen, with a way to book", async ({ page, context }, testInfo) => {
    const slug = requireSlug();
    session = await startSession(page, context);
    await page.goto(`/${slug}`);
    await expect(page.locator("#about h1")).toBeInViewport();
    const where = page.locator("#about p", { has: page.locator("svg.lucide-map-pin") });
    test.skip((await where.count()) === 0, "The E2E homestay has no address.");
    await expect(where).toBeInViewport();
    const book = testInfo.project.name === "desktop" ? page.locator("#about aside") : page.locator("[data-bottom-bar]");
    await expect(book).toBeInViewport();
  });

  // Re-critique 2026-12-16 (F9): the price sits beside the scrolled Book button until xl. Since the redesign of
  // 2026-12-20 the bottom bar books below lg, and at the top the booking card holds the price.
  test("shows tonight's price beside the header's Book button at 1024, not at the top, at 1280 or below lg", async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "the desktop project sets the tablet width itself");
    const slug = requireSlug();
    session = await startSession(page, context);
    await page.setViewportSize({ width: 1024, height: 800 });
    await page.goto(`/${slug}`);
    const price = page.locator("nav p", { hasText: "฿" });
    test.skip((await page.locator('#rooms a[href*="/book#house-"]').count()) === 0, "The E2E homestay has no open house to price.");
    await expect(price).toBeHidden(); // at the top, beside the booking card
    await page.locator("#rooms").scrollIntoViewIfNeeded();
    await expect(price).toBeVisible();
    await expect(price).toContainText(T.common.perNight);
    // In the same row as Book, to its left.
    const book = page.locator("nav").getByRole("link", { name: T.booking.bookHouse });
    const [p, b] = [(await price.boundingBox())!, (await book.boundingBox())!];
    expect(p.x + p.width).toBeLessThanOrEqual(b.x);
    expect(Math.abs(p.y + p.height / 2 - (b.y + b.height / 2))).toBeLessThanOrEqual(4);
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(price).toBeHidden();
    await page.setViewportSize({ width: 768, height: 1024 });
    await expect(price).toBeHidden();
    await expect(page.locator("[data-bottom-bar]")).toContainText(T.common.perNight);
  });

  test("the map card names the place and routes to it in Google Maps", async ({ page, context }) => {
    const slug = requireSlug();
    session = await startSession(page, context);
    await page.goto(`/${slug}`);
    test.skip((await page.locator("#location").count()) === 0, "The E2E homestay has no map.");
    // Topped by "where you'll be" and the homestay's name (owner, 2026-12-21).
    await expect(page.locator("#location h2")).toHaveText(T.about.whereYoullBe);
    await expect(page.locator("#location h2 + p")).toHaveText((await page.locator("h1").first().textContent()) ?? "");
    // The same address as under the name.
    await expect(page.locator("#about")).toContainText((await page.locator("#location h3 + p").textContent()) ?? "");
    // The route goes to the map's own place in Google Maps, in a new tab.
    const directions = page.locator("#location").getByRole("link", { name: T.about.directions });
    await expect(directions).toHaveAttribute("href", /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=/);
    await expect(directions).toHaveAttribute("target", "_blank");
  });

  // Re-critique 2026-12-16 (F1): flex-1 (basis 0%) in the auto-height map card shrank the map to 150px below lg.
  test("keeps the map's height on phones and tablets", async ({ page, context }, testInfo) => {
    const slug = requireSlug();
    session = await startSession(page, context);
    await page.goto(`/${slug}`);
    const map = page.locator("#location iframe");
    test.skip((await map.count()) === 0, "The E2E homestay has no map.");
    await expect(map).toBeVisible();
    const height = async () => Math.round((await map.boundingBox())!.height);
    if (testInfo.project.name === "phone") {
      expect(await height()).toBe(288);
    } else {
      await page.setViewportSize({ width: 768, height: 1024 });
      await expect.poll(height).toBe(320);
      // From lg a set height: the house rules it stretched beside moved up (owner, 2026-12-21).
      await page.setViewportSize({ width: 1280, height: 800 });
      await expect.poll(height).toBe(384);
    }
  });
});

// Critique 2026-12-15: motion wrote its `initial` state into the server HTML, so every section heading sat below its mask
// from the moment streaming showed the page until React hydrated (seconds on a slow phone). The landing's heading motion
// went with the redesign of 2026-12-20; these keep both pages' headings in place before hydration. The bundles are
// blocked to hold the page before hydration: turning JavaScript off would test nothing, since loading.tsx's streamed
// content then never leaves its hidden boundary.
test.describe("section headings before the page hydrates", () => {
  test("on /book are in place too, the houses' and the dates' (critique 2026-12-16, F11)", async ({ page, context }) => {
    const slug = requireSlug();
    session = await startSession(page, context);
    await page.route("**/_next/static/chunks/**/*.js", (route) => route.abort());
    await page.goto(`/${slug}/book`);
    for (const name of [T.bookPage.housesTitle, T.availability.title]) {
      const heading = page.getByRole("heading", { level: 2, name });
      await heading.scrollIntoViewIfNeeded();
      await expect(heading).toBeVisible();
      await expect(heading).toHaveCSS("transform", "none");
    }
  });

  test("are in place, not waiting below their masks", async ({ page, context }) => {
    const slug = requireSlug();
    session = await startSession(page, context);
    await page.route("**/_next/static/chunks/**/*.js", (route) => route.abort());
    await page.goto(`/${slug}`);
    const headings = page.locator("main h2");
    await expect(headings.first()).toBeVisible();
    expect(await headings.count()).toBeGreaterThan(3);
    for (const heading of await headings.all()) await expect(heading).toHaveCSS("transform", "none");
  });
});

test.describe("a house chosen on the landing", () => {
  test("opens /book on that house, marked as the one they looked at, before and after dates", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    await page.goto(`/${slug}`);
    const links = page.locator('#rooms a[href*="/book#house-"]');
    test.skip((await links.count()) < 2, "The E2E homestay needs two open houses: with one, every link lands on it anyway.");

    // The last house: a lost choice would leave the page at the first.
    const link = links.last();
    const id = (await link.getAttribute("href"))!.split("#house-")[1];
    await link.click();
    await expect(page).toHaveURL(new RegExp(`/${slug}/book#house-${id}$`));
    const card = page.locator(`[data-room-id="${id}"]`);
    await expect(card).toContainText(T.bookPage.seenTag);
    await expect(card).toBeInViewport();

    // Every house stays on the page once dates are picked; this one is marked, unless it is full for that stay.
    await chooseDates(page);
    await expect(card).toContainText(new RegExp(`${T.bookPage.seenTag}|${T.bookPage.fullTag}`));
  });
});

/** Owner, 2026-12-25: the viewer's thumbnails lay on the photo and hid its bottom; on phones the arrows covered it too. */
async function expectPhotoUncovered(viewer: Locator) {
  const photo = viewer.locator('img:not([alt=""])');
  await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  await viewer.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
  const covering = await viewer.evaluate((el) => {
    const p = el.querySelector('img:not([alt=""])')!.getBoundingClientRect();
    return [...el.querySelectorAll("button")]
      .filter((b) => {
        const r = b.getBoundingClientRect();
        return r.width > 0 && r.left < p.right - 1 && r.right > p.left + 1 && r.top < p.bottom - 1 && r.bottom > p.top + 1;
      })
      .map((b) => b.getAttribute("aria-label"));
  });
  expect(covering).toEqual([]);
}

// The three small photos under the phone's carousel (owner, 2026-12-25): the first repeated the photo above, and an
// arrow lay on the third.
test("the phone's photo row counts the photos it doesn't show, and opens the viewer from there", async ({ page, context }, testInfo) => {
  test.skip(testInfo.project.name !== "phone", "The row shows below lg.");
  const slug = requireSlug();
  await open(page, context, "normal");
  await page.goto(`/${slug}`);
  await page.waitForLoadState("networkidle");
  const more = page.getByRole("button", { name: new RegExp(`\\+${T.landing.photoCount.replace("{count}", "\\d+")}$`) });
  test.skip((await more.count()) === 0, "The E2E homestay needs more than four photos.");
  const total = Number((await more.textContent())!.match(/\d+/)![0]) + 4;
  await more.click();
  const viewer = page.getByRole("dialog");
  await expect(viewer).toContainText(`4 / ${total}`);
  await expectPhotoUncovered(viewer);
  await page.goBack();
  await expect(viewer).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe(`/${slug}`);
});

// Critique 2026-12-13: a house showed one photo, tapping it did nothing, and its others mixed unlabelled into the gallery.
test.describe("a house's own photos on the landing", () => {
  test("open from the house's card in the gallery's viewer, and close back to the card", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    await page.goto(`/${slug}`);
    const label = new RegExp(T.gallery.showAllCount.replace("{count}", "(\\d+)"));
    const opener = page.locator("#rooms li button", { hasText: label });
    test.skip((await opener.count()) === 0, "The E2E homestay needs a house with more than one photo.");

    const count = Number((await opener.first().textContent())!.match(label)![1]);
    await opener.first().scrollIntoViewIfNeeded();
    await opener.first().click();

    const viewer = page.getByRole("dialog");
    await expect(viewer).toBeVisible();
    await expect(viewer).toContainText(`1 / ${count}`);
    await expectPhotoUncovered(viewer);
    await page.keyboard.press("ArrowRight");
    await expect(viewer).toContainText(`2 / ${count}`);
    await page.keyboard.press("Escape");
    await expect(viewer).toHaveCount(0);
    await expect(opener.first()).toBeInViewport();
  });
});

// Re-critique 2026-12-16 (F7): on a phone, Back with a photo viewer or the reviews open left the homestay page.
test.describe("Back with a viewer or dialog open", () => {
  test("closes a house's photo viewer and keeps the guest on the page; once closed, Back leaves", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    await page.goto(`/${slug}`);
    const opener = page.locator("#rooms li button", { hasText: new RegExp(T.gallery.showAllCount.replace("{count}", "\\d+")) });
    test.skip((await opener.count()) === 0, "The E2E homestay needs a house with more than one photo.");
    await opener.first().scrollIntoViewIfNeeded();
    await opener.first().click();
    const viewer = page.getByRole("dialog");
    await expect(viewer).toBeVisible();

    await page.goBack();
    await expect(viewer).toHaveCount(0);
    expect(new URL(page.url()).pathname).toBe(`/${slug}`);
    await expect(opener.first()).toBeInViewport();

    // Closed with Escape, the viewer takes its history entry with it: the next Back leaves as usual.
    await opener.first().click();
    await expect(viewer).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(viewer).toHaveCount(0);
    await page.goBack();
    await expect(page).not.toHaveURL(new RegExp(`/${slug}$`));
  });

  test("closes a review's photo before the review it was opened from, then the review", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    await page.goto(`/${slug}`);
    // The summary card's quote opens the whole review (redesign 2026-12-20, matched to the comp 2026-12-21).
    const quote = page.locator("#reviews figure button").first();
    test.skip((await quote.count()) === 0, "The E2E homestay needs a review with words.");
    // A tap before hydration does nothing: wait for the page to settle.
    await page.waitForLoadState("networkidle");
    await quote.scrollIntoViewIfNeeded();
    await quote.click();
    // By element, not role: the photo's dialog hides the review's from the accessibility tree (aria-hidden).
    const dialogs = page.locator('[role="dialog"]');
    await expect(dialogs).toHaveCount(1);
    const photos = dialogs.first().locator("button img");
    test.skip((await photos.count()) === 0, "The quoted review has no photos.");
    await photos.first().click();
    await expect(dialogs).toHaveCount(2);
    await expectPhotoUncovered(dialogs.last());

    await page.goBack();
    await expect(dialogs).toHaveCount(1);
    await page.goBack();
    await expect(dialogs).toHaveCount(0);
    expect(new URL(page.url()).pathname).toBe(`/${slug}`);

    // The same photos sit under the quote (owner, 2026-12-22): one opens without the review, and Back closes it.
    await page.locator("#reviews figure button img").first().click();
    await expect(dialogs).toHaveCount(1);
    await page.goBack();
    await expect(dialogs).toHaveCount(0);
    expect(new URL(page.url()).pathname).toBe(`/${slug}`);
  });
});

// Owner, 2026-12-22: on a desktop "show all" in place stretched the whole row of four cards (FAQ) and pushed the page down.
test.describe("read more on the landing", () => {
  test("opens a dialog on a desktop and leaves the page as it was, and opens in place on a phone", async ({ page, context }, testInfo) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    await page.goto(`/${slug}`);
    await page.waitForLoadState("networkidle");
    const more = new RegExp(`^(${T.common.readMore}|${T.about.showAll.replace("{count}", "\\d+")})$`);
    const dialog = page.getByRole("dialog");
    const height = () => page.evaluate(() => document.documentElement.scrollHeight);
    let checked = 0;
    for (const id of ["#about", "#amenities", "#rules", "#faq", "#check-in-info"]) {
      const button = page.locator(id).getByRole("button", { name: more });
      if ((await button.count()) === 0) continue; // This homestay has nothing more to show there.
      checked++;
      await button.scrollIntoViewIfNeeded();
      const before = await height();
      await button.click();
      if (testInfo.project.name === "phone") {
        await expect(page.locator(id).getByRole("button", { name: T.common.showLess })).toBeVisible();
        await expect(dialog).toHaveCount(0);
        expect(await height(), id).toBeGreaterThan(before);
        continue;
      }
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole("heading").first()).toBeVisible();
      expect(await height(), id).toBe(before);
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(button, id).toBeFocused();
      await button.click();
      await expect(dialog).toBeVisible();
      await page.goBack();
      await expect(dialog).toHaveCount(0);
      expect(new URL(page.url()).pathname).toBe(`/${slug}`);
    }
    test.skip(checked === 0, "The E2E homestay has no text or list long enough to cut.");
  });
});

test.describe("Thai typography", () => {
  test("letter-spaces no Thai text, only Latin marked lang=en", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    await page.goto(`/${slug}`);
    await page.waitForLoadState("networkidle");

    const spacing = await page.evaluate(() => {
      const tracked = [...document.querySelectorAll<HTMLElement>('[class*="tracking-wide"], [class*="tracking-[0."]')];
      const of = (el: HTMLElement) => getComputedStyle(el).letterSpacing;
      return {
        thai: tracked.filter((el) => el.closest("[lang]")?.getAttribute("lang") === "th").map(of),
        latin: tracked.filter((el) => el.closest("[lang]")?.getAttribute("lang") === "en").map(of),
      };
    });
    // Since the redesign of 2026-12-20 a Thai-named homestay may have no tracked text on the page at all.
    expect(spacing.thai.every((s) => s === "normal")).toBe(true);
    // The house numerals were the landing's tracked Latin until 2026-12-13 (dropped: they doubled the section marks).
    // The Latin side is now checked on the done page's booking code, in "the checkout overlay".
    expect(spacing.latin.every((s) => s !== "normal")).toBe(true);
  });

  // Critique 2026-12-15 (F35): the hero tagline's italic and the footer name's letter-spacing followed the page's
  // language, so the English page slanted and spaced the host's untranslated Thai. They follow the text's script now.
  test("neither slants nor letter-spaces Thai on the English page", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    await page.goto(`/${slug}`);
    await page.getByRole("button", { name: `${T.bookingMenu.languageAria} TH / EN`, exact: true }).click();
    await expect(page.locator("#rooms h2")).toHaveText(en.rooms.chooseTitle);
    await page.waitForLoadState("networkidle");

    const bad = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("body *")]
        .filter((el) => [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && /[\u0E00-\u0E7F]/.test(n.textContent ?? "")))
        .filter((el) => getComputedStyle(el).fontStyle === "italic" || getComputedStyle(el).letterSpacing !== "normal")
        .map((el) => `${el.tagName} "${el.textContent!.slice(0, 30)}"`),
    );
    expect(bad).toEqual([]);
  });

  // Critique 2026-12-13: Chrome left lone words (เพิ่ม|เติม, กลาง|คืน) on the last lines of host text.
  test("wraps host text pretty", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    await page.goto(`/${slug}`);
    const hostText = page.locator('[class*="list-disc"]').first();
    test.skip((await hostText.count()) === 0, "The E2E homestay has no rich text on the page.");
    await expect(hostText).toHaveCSS("text-wrap-style", "pretty");
  });

  // Geist was loaded for months without ever reaching the body: the font has to be applied, not just declared.
  test("sets the text and the buttons in Anuphan, downloaded with the page, not the phone's own font", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    await page.goto(`/${slug}`);
    await page.waitForLoadState("networkidle");

    const font = await page.evaluate(async () => {
      await document.fonts.ready;
      const loaded: string[] = [];
      document.fonts.forEach((face) => {
        if (face.status === "loaded") loaded.push(face.family);
      });
      return {
        body: getComputedStyle(document.body).fontFamily,
        button: getComputedStyle(document.querySelector("button")!).fontFamily,
        loaded,
      };
    });
    expect(font.body).toContain("Anuphan");
    expect(font.button).toContain("Anuphan");
    expect(font.loaded.some((family) => family.includes("Anuphan"))).toBe(true);
  });
});

test.describe("the booking page header", () => {
  test("shows only the name and address, on the same left edge as the cards, and scrolls away with the photo", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    await page.goto(`/${slug}/book`);

    const name = page.getByRole("heading", { level: 1 });
    await expect(name).toBeVisible();
    // Nothing else in the header: no rating, badges, promise or links.
    const hero = page.locator("section").filter({ has: name });
    await expect(hero.getByRole("link")).toHaveCount(0);
    const [nameLeft, cardLeft] = await Promise.all([name, page.locator("#date-panel")].map(async (l) => (await l.boundingBox())!.x));
    expect(Math.abs(nameLeft - cardLeft)).toBeLessThanOrEqual(1);

    // It belongs to the photo: no bar follows the guest down the page.
    const header = page.locator("[data-site-header]");
    await expect(header).toBeInViewport();
    await page.locator("#before-you-stay").scrollIntoViewIfNeeded();
    await expect(header).not.toBeInViewport();
  });
});

test.describe("on a phone", () => {
  // Harden 2026-12-16: a screen-reader score in the reviews' swipe row (absolute, with no positioned ancestor in the
  // row) widened the page to 1,787px; Chrome zoomed out to fit and the 100svh hero covered the houses.
  test("the homestay page fits the screen: nothing widens it sideways", async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== "phone", "phone layout only");
    const slug = requireSlug();
    await open(page, context, "normal");
    await page.goto(`/${slug}`);
    await expect(page.locator("footer")).toBeVisible(); // revealed, not still in the streamed hidden copy
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    expect(await page.evaluate(() => window.innerWidth)).toBe(375);
  });

  test("neither the payment step nor the confirmation overflows the screen sideways", async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== "phone", "phone layout only");
    const slug = requireSlug();
    await open(page, context, "both");
    await reachPayment(page, slug);

    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(await overflow()).toBeLessThanOrEqual(0);

    await page.getByRole("button", { name: T.booking.quickSubmitAlt }).click();
    await expect(page.getByRole("dialog").getByText(T.booking.quickPlacedTitle)).toBeVisible();
    expect(await overflow()).toBeLessThanOrEqual(0);

    // The done page is long on a phone: it must stay inside the screen and scroll,
    // or its title and its buttons end up out of reach.
    const dialog = page.getByRole("dialog");
    const box = (await dialog.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(375);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(812);

    await expect(dialog.getByText(T.booking.quickPlacedTitle)).toBeInViewport();
    const close = dialog.getByRole("link", { name: T.booking.backToHomestay, exact: true });
    await close.scrollIntoViewIfNeeded();
    await expect(close).toBeInViewport();
  });
});

/** A picked day on show: the next month's grid also holds hidden, buttonless cells for this month's last days. */
const SELECTED_DAY = '[aria-selected="true"] button[data-day]';

test.describe("the dates on /book", () => {
  // Owner, 2026-12-24: phones had one field that opened the calendar in a sheet, so nobody saw what was free.
  test("the availability calendar is open from the start, on phones too", async ({ page, context }, testInfo) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    await page.goto(`/${slug}/book`);
    const days = await openCalendar(page);
    await expect(page.locator("#date-panel").getByRole("heading", { name: T.availability.title })).toBeInViewport();
    if (testInfo.project.name !== "phone") return;
    // 44px days on a 375px phone (critique 2026-12-16, F30).
    const sizes = await days.evaluateAll((els) => els.slice(0, 14).map((el) => Math.round(Math.min(el.getBoundingClientRect().width, el.getBoundingClientRect().height))));
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(44);
  });

  // Owner, 2026-12-24: tapping a day goes to its details, the houses free that night.
  test("a check-in says which houses are free that night; on a phone each tap brings them into view", async ({ page, context }, testInfo) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    await page.goto(`/${slug}/book`);
    const days = await openCalendar(page);
    const [first] = await freePairs(days);
    test.skip(first === undefined, "no two free nights in a row on show");
    const houses = page.locator("#rooms-section");
    const scrolled = () => page.evaluate(() => window.scrollY);
    const before = await scrolled();

    await days.nth(first).click();
    await expect(houses).toContainText(T.bookPage.nightFree.split("{")[0]);
    await expect(houses.getByText(new RegExp(`^(${T.rooms.legendAvailable}|${T.rooms.legendBooked}|${T.rooms.available.replace("{count}", "\\d+")})$`)).first()).toBeAttached();
    await expect(nextButton(page, T.bookPage.pickCheckOut)).toBeVisible();
    if (testInfo.project.name !== "phone") {
      expect(await scrolled()).toBe(before);
      return;
    }
    await expect(page.locator("#rooms-heading")).toBeInViewport();
    await expect(houses.locator("[data-room-id] h3").first()).toBeInViewport();
    // The check-out is still there to be tapped, without scrolling back.
    await expect(days.nth(first + 1)).toBeInViewport({ ratio: 1 });

    await days.nth(first + 1).click();
    await expect.poll(async () => Math.round((await houses.boundingBox())!.y)).toBeLessThanOrEqual(20);
  });

  test("clears a picked stay, and is back to nothing chosen", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    await page.goto(`/${slug}/book`);
    const days = await openCalendar(page);
    const box = page.locator("#date-panel");
    const clear = box.getByRole("button", { name: T.booking.clearDates });
    await expect(clear).toHaveCount(0);

    const [first] = await freePairs(days);
    test.skip(first === undefined, "no two free nights in a row on show");
    await days.nth(first).click();
    await days.nth(first + 1).click();
    const selected = box.locator(SELECTED_DAY);
    await expect(selected).toHaveCount(2);

    await clear.click();
    await expect(clear).toHaveCount(0);
    await expect(selected).toHaveCount(0);
    await expect(nextButton(page, T.bookPage.datesTitle)).toBeVisible();
    await expect(page.locator("[data-room-main]:not([disabled])")).toHaveCount(0);
  });

  test("a tap after a full stay starts a new one from that day", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    await page.goto(`/${slug}/book`);
    const days = await openCalendar(page);
    const pairs = await freePairs(days);
    test.skip(pairs.length < 4, "needs a few free nights on show");
    const [start, , , next] = pairs;
    await days.nth(start).click();
    await days.nth(start + 1).click();
    const selected = page.locator("#date-panel").locator(SELECTED_DAY);
    await expect(selected).toHaveCount(2);
    const day = await days.nth(next).getAttribute("data-day");
    await days.nth(next).click();
    await expect(selected).toHaveCount(1);
    await expect(selected).toHaveAttribute("data-day", day!);
  });

  // Owner, 2026-12-22: the arrows were the only way to a month far ahead.
  test("the month's name opens every month in the days' place, and goes to the one picked", async ({ page, context }, testInfo) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    await page.goto(`/${slug}/book`);
    const phone = testInfo.project.name === "phone";
    await openCalendar(page);
    const box = page.locator("#date-panel");
    const name = box.getByRole("button", { name: T.bookPage.chooseMonth }).first();
    const list = box.locator("[data-month-list]");
    // By tag: a role locator skips the hidden one and finds the next month's.
    const table = box.locator("table").first();

    await name.click();
    const months = list.getByRole("button");
    await expect(months).toHaveCount(13);
    // The days wait hidden behind it, and it stays inside their space.
    await expect(table).toBeHidden();
    const overhang = await list.evaluate((el) => el.getBoundingClientRect().bottom - el.closest(":has(> table)")!.querySelector("table")!.getBoundingClientRect().bottom);
    expect(overhang).toBeLessThanOrEqual(1);
    if (phone) expect(Math.min(...(await months.evaluateAll((els) => els.map((el) => (el as HTMLElement).offsetHeight))))).toBeGreaterThanOrEqual(44);

    // Escape closes the list.
    await page.keyboard.press("Escape");
    await expect(list).toHaveCount(0);
    await expect(name).toBeFocused();

    await name.click();
    const target = months.nth(5);
    const label = (await target.getAttribute("aria-label"))!;
    await target.click();
    await expect(list).toHaveCount(0);
    await expect(name).toContainText(label);
    await expect(name).toBeFocused();
    await expect(table).toBeVisible();
  });

  test("the card fits a 320px phone: seven days with even gaps either side", async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== "phone", "phone layout only");
    const slug = requireSlug();
    await open(page, context, "normal");
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(`/${slug}/book`);
    await openCalendar(page);
    const gaps = await page.locator("#date-panel").evaluate((el) => {
      const r = el.getBoundingClientRect();
      const d = [...el.querySelectorAll("button[data-day]")].map((b) => b.getBoundingClientRect());
      return { left: Math.min(...d.map((x) => x.left)) - r.left, right: r.right - Math.max(...d.map((x) => x.right)) };
    });
    expect(gaps.right).toBeGreaterThanOrEqual(0);
    expect(Math.abs(gaps.left - gaps.right)).toBeLessThanOrEqual(4);
  });
});

test.describe("a house's details", () => {
  test("keep the choose button and close on screen, keep many photos inside, and choose the house", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    await page.goto(`/${slug}/book`);
    await chooseDates(page);
    const row = page.locator("#rooms-section [data-room-id]").filter({ has: page.locator("[data-room-main]:not([disabled])") }).first();
    await row.getByRole("button", { name: new RegExp(`^${T.availability.viewDetails}`) }).click();

    const dialog = page.getByRole("dialog");
    const choose = dialog.getByRole("button", { name: T.rooms.selectThisRoom });
    await expect(choose).toBeInViewport();
    // The body scrolls between a title and a footer that stay put.
    await dialog.getByText(T.rooms.priceDetailsTitle).scrollIntoViewIfNeeded();
    await expect(choose).toBeInViewport();
    await expect(dialog.getByRole("button", { name: "Close" })).toBeInViewport();

    // A house with 12 photos (2026-11-15: 8 pushed the photo past the dialog's right edge). The test houses have
    // fewer, so the thumbnail row is padded in place.
    const sideways = await dialog.evaluate((el) => {
      const thumb = el.querySelector("button[aria-current]");
      if (!thumb) return false;
      while (thumb.parentElement!.children.length < 12) thumb.parentElement!.append(thumb.cloneNode(true));
      // Any scroll container but the thumbnail row itself, which is meant to scroll sideways.
      return [el, ...el.querySelectorAll("*")].some(
        (n) => n !== thumb.parentElement && ["auto", "scroll"].includes(getComputedStyle(n).overflowX) && n.scrollWidth > n.clientWidth,
      );
    });
    expect(sideways).toBe(false);

    await choose.click();
    await expect(dialog).toBeHidden();
    await expect(row.locator("[data-room-main]")).toHaveAttribute("aria-checked", "true");
  });
});

test.describe("a house's photos on /book", () => {
  test("open from its row, are named in Thai, and their thumbnails are a 44px touch target", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    await page.goto(`/${slug}/book`);
    const photo = page.locator("#rooms-section [data-room-id]").first().locator("button").first();
    const name = (await photo.getAttribute("aria-label"))!.replace(T.bookPage.showPhotos.replace("{name}", ""), "");
    const dialog = page.getByRole("dialog");
    // The row works only once the page hydrates.
    await expect(async () => {
      await photo.click();
      await expect(dialog).toBeVisible({ timeout: 1000 });
    }).toPass();
    await expect(dialog.getByRole("heading", { name, exact: true })).toBeVisible();
    const alt = T.gallery.photoAlt.replace("{name}", name).replace("{number}", "1");
    await expect(dialog.getByRole("img", { name: alt, exact: true })).toBeAttached();
    await expect(dialog.getByRole("button", { name: T.gallery.showAll, exact: true })).toBeAttached();

    const thumbs = dialog.locator("button[aria-current]");
    test.skip((await thumbs.count()) === 0, "the first house has a single photo");
    const heights = await thumbs.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
  });

  // The page asks before a Back that would lose the booking: closing a photo must not count as one.
  test("open full screen over the details, and closing them never asks the guest to leave", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    await page.goto(`/${slug}/book`);
    await chooseDates(page);
    await page.locator("#rooms-section [data-room-id]").first().getByRole("button", { name: new RegExp(`^${T.availability.viewDetails}`) }).click();
    const dialogs = page.locator('[role="dialog"]');
    await expect(dialogs).toHaveCount(1);
    await dialogs.first().getByRole("button", { name: T.gallery.showAll, exact: true }).click();
    await expect(dialogs).toHaveCount(2);
    await expectPhotoUncovered(dialogs.last());

    await dialogs.last().getByRole("button", { name: T.common.close, exact: true }).click();
    await expect(dialogs).toHaveCount(1);
    await expect(dialogs.first().getByRole("button", { name: T.gallery.showAll, exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialogs).toHaveCount(0);
  });
});

test.describe("toasts", () => {
  test("a success toast's text passes AA (4.5:1) on its own tint", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    await page.route("**/api/promos/validate", (route) =>
      route.fulfill({ json: { valid: true, code_id: "promo-e2e", code: "E2E", discount_type: "percentage", discount_value: 10 } }),
    );
    await page.goto(`/${slug}/book`);
    await chooseDates(page);
    await addHouses(page, 1, { book: true });
    await expect(page.locator("#bk-name")).toBeVisible();
    test.skip((await page.locator("#bk-promo").count()) === 0, "this homestay has promo codes turned off");
    await page.locator("#bk-promo").fill("E2E");
    await page.getByRole("button", { name: T.booking.promoApply, exact: true }).click();
    const toast = page.locator('[data-sonner-toast][data-type="success"]').first();
    await expect(toast).toBeVisible();
    const ratio = await toast.evaluate((el) => {
      const rgb = (c: string) => c.match(/[\d.]+/g)!.slice(0, 3).map(Number);
      const lum = (c: string) => {
        const [r, g, b] = rgb(c).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const s = getComputedStyle(el);
      const [a, b] = [lum(s.color), lum(s.backgroundColor)].sort((x, y) => y - x);
      return (a + 0.05) / (b + 0.05);
    });
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });
});

test.describe("a host who changed the mode while the page was open", () => {
  test("a stale page that tries the other way is told to refresh", async ({ page, context }) => {
    const slug = requireSlug();
    const s = await open(page, context, "quick");
    await reachPayment(page, slug);
    s.respond("POST /api/bookings", { status: 403, body: { error: "no", code: "QUICK_NOT_ENABLED" } });
    await page.getByRole("button", { name: T.booking.quickSubmit }).click();

    await expect(page.getByText(T.booking.errorBookingModeChanged)).toBeVisible();
  });
});

test.describe("before paying: can the guest cancel, and how to reach the host", () => {
  const cases: [string, number, RegExp][] = [
    ["no online cancellation (0 days)", 0, new RegExp(`^${T.booking.cancellationNone}$`)],
    ["the free window still open", 1, new RegExp(`^${T.booking.freeCancellationUntil.replace("{date}", ".+")}$`)],
    ["the free window already passed", 3650, new RegExp(`^${T.booking.cancellationPassed.replace("{days}", "3650").replace(/[()]/g, "\\$&")}$`)],
  ];
  for (const [name, days, line] of cases) {
    test(`the review step always has a cancellation line: ${name}`, async ({ page, context }) => {
      const slug = requireSlug();
      await open(page, context, "normal", { cancellationDays: days });
      await reachReview(page, slug);
      const review = page.locator('[data-checkout="open"]');
      await expect(review.getByText(line)).toBeVisible();
    });
  }

  // Needs an E2E_SLUG host with a phone or a Facebook page: without either the line is left out on purpose.
  test("the payment step offers the host's contact under the do-not-close note", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    await reachPayment(page, slug);
    const contact = page.locator('[data-checkout="open"] p').filter({ hasText: T.booking.hostContactQuestion });
    await expect(contact).toBeVisible();
    await expect(contact.getByRole("link").first()).toHaveAttribute("href", /^(tel:|https:\/\/(m\.me|www\.facebook\.com)\/)/);
  });
});

test.describe("a chosen house's guests and add-ons", () => {
  test("are ready to book at once, with the normal-price group chosen when the house has groups", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    await page.goto(`/${slug}/book`);
    await chooseDates(page);
    await addHouses(page, 1);
    await expect(nextButton(page, T.common.bookNow)).toBeEnabled();

    const row = page.locator("#rooms-section [data-room-id]").filter({ has: chosenHouses(page) });
    const edit = row.locator("[data-edit-line]");
    test.skip((await edit.count()) === 0, "the first free house has nothing to choose");
    if ((await edit.getAttribute("aria-expanded")) !== "true") await edit.click();
    const groups = row.getByRole("radio");
    if ((await groups.count()) > 0) await expect(row.locator('input[type="radio"]:checked')).toHaveCount(1);
    await edit.click();
    await expect(edit).toHaveAttribute("aria-expanded", "false");
  });
});

test.describe("a house that counts adults and children apart", () => {
  const more = (page: Page, name: string) => page.locator("#rooms-section").getByRole("button", { name: T.bookPage.moreOf.replace("{name}", name) });

  /** Chooses the first free house with a place for a child beside the two adults. */
  async function chooseRoomyHouse(page: Page) {
    const free = page.locator('[data-room-main][aria-checked="false"]:not([disabled])');
    for (let i = 0; i < (await free.count()); i += 1) {
      const house = free.nth(i);
      const id = await house.locator("xpath=ancestor::*[@data-room-id][1]").getAttribute("data-room-id");
      await tapHouse(house);
      await expect(chosenHouses(page)).toHaveCount(1);
      const child = more(page, "เด็กโต");
      await expect(child).toBeVisible();
      if ((await child.getAttribute("aria-disabled")) !== "true") return page.locator(`[data-room-id="${id}"]`);
      await tapHouse(chosenHouses(page));
      await expect(chosenHouses(page)).toHaveCount(0);
    }
    return test.skip(true, "no free house has a place for a child") as never;
  }

  test("each type has its own counter, extra guests change the price, and the booking carries the counts", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "quick", { guestTypes: COUNTERS });
    let party = {};
    await reachPayment(page, slug, {
      houses: 0,
      onHouses: async () => {
        const row = await chooseRoomyHouse(page);
        const type = (name: string) => row.getByRole("group", { name, exact: true });
        // Choosing the house opens its counters; its old groups and its single counter are gone.
        await expect(type("ผู้ใหญ่")).toBeVisible();
        await expect(row.getByRole("radio")).toHaveCount(0);
        await expect(row.getByRole("button", { name: T.common.increase, exact: true })).toHaveCount(0);

        const extra = row.getByText(/^\+฿/).first();
        await expect(extra).toHaveText(/^\+฿300\//);
        const child = more(page, "เด็กโต");
        await child.focus();
        await page.keyboard.press("Enter");
        await expect(type("เด็กโต").getByRole("status")).toHaveText("1");
        await expect(extra).toHaveText(/^\+฿450\//);
        await expect(child).toBeFocused();
        await expect(row.locator("[data-edit-line]")).toContainText("ผู้ใหญ่ 2 เด็กโต 1");
        expect((await child.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        party = { adults: 2, children: 1, infants: 0 };
      },
    });
    await page.getByRole("button", { name: T.booking.quickSubmit }).click();
    await expect(page.getByRole("dialog").getByText(T.booking.quickPlacedTitle)).toBeVisible();

    const [post, ...rest] = bookingPosts(session);
    expect(rest).toEqual([]);
    expect(post.body).toMatchObject({ num_guests: 3, guest_counts: party });
  });

  test("a reload keeps who is coming", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "normal", { guestTypes: COUNTERS });
    await page.goto(`/${slug}/book`);
    await chooseDates(page);
    const line = (await chooseRoomyHouse(page)).locator("[data-edit-line]");
    await more(page, "เด็กเล็ก").click();
    await expect(line).toContainText("ผู้ใหญ่ 2 เด็กเล็ก 1");
    await page.reload();
    await expect(line).toContainText("ผู้ใหญ่ 2 เด็กเล็ก 1");
  });
});

test.describe("prices and a refresh on the house list", () => {
  test("with a stay chosen, a row prices the whole stay, the same total the page then asks for", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    await page.goto(`/${slug}/book`);
    await chooseDates(page);
    const row = page.locator("#rooms-section [data-room-id]").filter({ has: page.locator("[data-room-main]:not([disabled])") }).first();
    const price = row.locator("p").filter({ hasText: new RegExp(T.rooms.stayPriceNights.replace("{count}", "\\d+")) });
    const total = (await price.textContent())!.match(/฿[\d,]+/)![0];

    // The normal-price group is chosen for the guest, so the total is the one the row said.
    await tapHouse(row.locator("[data-room-main]"));
    await expect(nextButton(page, T.common.bookNow).locator("xpath=..")).toContainText(total);
  });

  test("each house shows tonight's price the same way on the homestay page and on /book", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    // Name → the price line as read ("฿1,500/คืน"), from each page's houses. On /book the name's line also has tags.
    const prices = (cards: string) =>
      page.locator(cards).evaluateAll((els) =>
        els.map((el) => {
          const price = [...el.querySelectorAll("p")].map((p) => p.textContent ?? "").find((t) => t.includes("฿")) ?? "";
          return [el.querySelector("h3")?.firstChild?.textContent?.trim() ?? "", price.replace(/\s+/g, "")] as const;
        }),
      );
    await page.goto(`/${slug}`);
    const landing = await prices("#rooms li");
    await page.goto(`/${slug}/book`);
    const book = await prices("#rooms-section [data-room-id]");
    expect(book.length).toBeGreaterThan(0);
    for (const [name, price] of book) {
      // Tonight's price, never a "from" floor (owner, 2026-11-18).
      expect(price.startsWith("฿"), `${name}: "${price}"`).toBe(true);
      const onLanding = landing.find(([n]) => n === name);
      expect(onLanding, `${name} is on the homestay page`).toBeDefined();
      expect(onLanding![1], name).toBe(price);
    }
  });

  // Owner, 2026-12-22: the homestay page showed nothing of the popular house /book tags and leads with.
  test("the homestay page tags the popular house /book tags, and both lead with it", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    // Each house's name, and whether it carries the tag.
    const houses = (cards: string) =>
      page.locator(cards).evaluateAll((els, tag) => els.map((el) => ({
        name: el.querySelector("h3")?.firstChild?.textContent?.trim(),
        popular: [...el.querySelectorAll("span")].some((s) => s.textContent === tag),
      })), T.rooms.popular);
    await page.goto(`/${slug}/book`);
    const book = await houses("#rooms-section [data-room-id]");
    test.skip(!book.some((h) => h.popular), "The E2E homestay has no confirmed booking for an open house.");
    await page.goto(`/${slug}`);
    const landing = await houses("#rooms li");
    expect(landing.filter((h) => h.popular)).toEqual(book.filter((h) => h.popular));
    expect(landing[0].popular).toBe(true);
    expect(book[0].popular).toBe(true);
  });

  test("the homestay page's structured data quotes the prices its cards show", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    await page.goto(`/${slug}`);
    const ld = JSON.parse((await page.locator("script#ld-lodging").textContent())!) as {
      priceRange?: string;
      makesOffer?: { name: string; price: number }[];
    };
    const digits = (t: string) => Number(t.replace(/[^\d]/g, ""));
    // Name → the card's figure (the first ฿ amount on its price line).
    const cards = await page.locator("#rooms li").evaluateAll((els) =>
      els.map((el) => [el.querySelector("h3")?.textContent ?? "", el.textContent?.match(/฿[\d,]+/)?.[0] ?? ""] as const),
    );
    expect(ld.makesOffer?.length).toBeGreaterThan(0);
    for (const offer of ld.makesOffer!) {
      const card = cards.find(([name]) => name === offer.name);
      expect(card, `${offer.name} has a card`).toBeDefined();
      expect(offer.price, offer.name).toBe(digits(card![1]));
    }
    expect(digits(ld.priceRange!)).toBe(Math.min(...ld.makesOffer!.map((o) => o.price)));
  });

  test("a reload keeps the stay and the chosen house", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    await page.goto(`/${slug}/book`);
    await chooseDates(page);
    await addHouses(page, 1);
    const name = await chosenHouses(page).getAttribute("aria-label");

    await page.reload();
    await expect(chosenHouses(page)).toHaveAttribute("aria-label", name!);
    await expect(nextButton(page, T.common.bookNow)).toBeVisible();
  });

  test("keeps a house that is full for the stay in the list, marked, with its free days one tap away", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    await page.goto(`/${slug}/book`);
    const cards = page.locator("#rooms-section [data-room-id]");
    test.skip((await cards.count()) < 2, "needs two houses: one full, one free");
    const roomId = (await cards.first().getAttribute("data-room-id"))!;
    // The page's live availability read (a GET) says the first house is taken every night, whatever its count.
    await page.route("**/api/bookings/availability*", (route) =>
      route.fulfill({ json: { bookedRanges: Array.from({ length: 20 }, () => ({ room_id: roomId, check_in: "2020-01-01", check_out: "2100-01-01" })) } }),
    );
    await page.reload();
    await chooseDates(page);

    const full = page.locator(`[data-room-id="${roomId}"]`);
    await expect(full).toContainText(T.bookPage.fullTag);
    await expect(full.locator("[data-room-main]")).toHaveCount(0);
    await full.getByRole("button", { name: new RegExp(`^${T.bookPage.seeFreeDays}`) }).click();
    await expect(page.getByRole("dialog").getByRole("heading", { name: new RegExp(`^${T.bookPage.freeDaysOf.split("{")[0]}`) })).toBeVisible();
  });
});

test.describe("booking without a cart", () => {
  test("one house: Book Now opens the guest details, and Back returns to the houses, still chosen", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    await page.goto(`/${slug}/book`);
    await chooseDates(page);
    await addHouses(page, 1, { book: true });
    const overlay = page.locator('[data-checkout="open"]');
    await expect(page.locator("#bk-name")).toBeVisible();
    await expect(overlay.getByRole("button", { name: T.bookingTutorial.reopen })).toBeVisible();

    await overlay.getByRole("button", { name: T.common.back }).click();
    await expect(page.locator('[data-checkout="closed"]')).toBeAttached();
    await expect(page.locator("#rooms-heading")).toBeFocused();
    await expect(chosenHouses(page).first()).toBeVisible();
  });

  test("several houses: Book Now takes them all to the guest details", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    await page.goto(`/${slug}/book`);
    await chooseDates(page);
    await addHouses(page, 2);
    const next = nextButton(page, T.common.bookNow);
    await expect(next.locator("xpath=..")).toContainText(T.booking.roomsCount.replace("{count}", "2"));
    await next.click();
    await expect(page.locator('[data-testid="details-stay"], aside section').filter({ visible: true }).first()).toContainText("฿");
    await expect(page.locator("#bk-name")).toBeVisible();
  });
});

test.describe("the checkout overlay", () => {
  const overlay = (page: Page) => page.locator('[data-checkout="open"]');
  // An open Radix dialog turns pointer events off on <body>, so a click goes through a covering
  // overlay and proves nothing. Both sit in the page's root stacking context, so z-index decides.
  const zIndex = (l: Locator) => l.evaluate((el) => Number(getComputedStyle(el).zIndex));
  const expectAbove = async (dialog: Locator, page: Page) =>
    expect(await zIndex(dialog)).toBeGreaterThan(await zIndex(overlay(page)));

  test("covers the whole screen for details and payment, with the site header hidden, and ends on the done page", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    // Choosing a province on the way needs the dropdown above the overlay: a covered option can't be clicked.
    await reachPayment(page, slug);

    await expect(overlay(page)).toBeVisible();
    const box = await overlay(page).boundingBox();
    const viewport = page.viewportSize()!;
    // The whole screen: the site header is hidden while it is open (its links left mid-payment).
    await expect(page.locator("[data-site-header]")).toBeHidden();
    expect(box!.x).toBe(0);
    expect(box!.y).toBe(0);
    expect(box!.width).toBe(viewport.width);
    expect(box!.y + box!.height).toBe(viewport.height);

    await page.locator('input[type="file"]').setInputFiles({ name: "slip.png", mimeType: "image/png", buffer: SLIP_PNG });
    await page.getByRole("button", { name: T.booking.submitBooking }).click();

    await expect(overlay(page).getByText(T.booking.confirmedTitle)).toBeVisible();
    // Latin marked lang=en keeps the tracking that globals.css strips from Thai (:lang(th)).
    const code = overlay(page).locator('p[lang="en"]', { hasText: new RegExp(CODE, "i") });
    await expect(code).toBeVisible();
    await expect(code).not.toHaveCSS("letter-spacing", "normal");
    // To the homestay's page, as it says (clarify 2026-12-16, F27), not back to the top of /book.
    await overlay(page).getByRole("link", { name: T.booking.backToHomestay }).click();
    await expect(page).toHaveURL(new RegExp(`/${slug}$`));
  });

  test("Back inside the checkout goes one step back at a time, from the review to the details to the houses", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    await reachReview(page, slug);
    const leave = page.getByRole("dialog").filter({ hasText: T.booking.leaveTitle });

    await page.goBack();
    await leave.getByRole("button", { name: T.booking.leaveBackToDetails }).click();
    await expect(leave).toBeHidden();
    await expect(page.locator("#bk-name")).toBeVisible();

    // The guard is armed again: the next Back asks again, one more step back.
    await page.goBack();
    await leave.getByRole("button", { name: T.booking.leaveBackToHouses }).click();
    await expect(page.locator('[data-checkout="closed"]')).toBeAttached();
    await expect(chosenHouses(page).first()).toBeVisible();
  });

  test("asks before leaving on Back, over the overlay, and staying keeps the checkout open", async ({ page, context }) => {
    const slug = requireSlug();
    await open(page, context, "normal");
    await reachPayment(page, slug);

    await page.goBack();
    const leave = page.getByRole("dialog").filter({ hasText: T.booking.leaveTitle });
    await expect(leave).toBeVisible();
    await expectAbove(leave, page);
    await leave.getByRole("button", { name: T.booking.leaveStay }).click();

    await expect(leave).toBeHidden();
    await expect(overlay(page)).toBeVisible();
    await expect(page.getByRole("button", { name: T.booking.submitBooking })).toBeVisible();
  });
});

test.describe("the guest AI assistant", () => {
  // A Bangkok day `days` ahead, as the route would send it.
  const dayAhead = (days: number) => new Date(Date.now() + 7 * 3_600_000 + days * 86_400_000).toISOString().slice(0, 10);

  test("asking sets the stay on the page, says what is free, and leads to the houses", async ({ page, context }, testInfo) => {
    const slug = requireSlug();
    const checkIn = dayAhead(60);
    const checkOut = dayAhead(61);
    // guestAi: the page shows the assistant without a host row (rewritten in its payload).
    session = await startSession(page, context, { mode: "normal", guestAi: true });
    session.respond("POST /api/guest-ai", {
      body: {
        reply: "ได้เลยค่ะ",
        answered: true,
        intent: { check_in: checkIn, check_out: checkOut, guests: 2, room_ids: [] },
        action: null,
      },
    });
    const G = T.guestAiAsk;
    await page.goto(`/${slug}/book`);

    // Phones: the link under the date panel. Desktop: the button in the corner. Same name.
    // Waited for: the corner button renders after hydration.
    const entry = page.getByRole("button", { name: G.title }).filter({ visible: true }).first();
    await expect(entry).toBeVisible({ timeout: 20_000 });
    await entry.click();
    const ask = page.getByLabel(G.inputLabel);
    // Focused on desktop; on phones the keyboard waits for a tap (critique 2026-11-19).
    if (testInfo.project.name === "desktop") await expect(ask).toBeFocused();
    else await expect(ask).not.toBeFocused();
    await ask.fill("เสาร์อาทิตย์หน้า 2 คน");
    await ask.press("Enter");

    // "เลือกวันให้แล้ว: {from} – {to} · {nights} คืน", worked out by the page from its own cart.
    const datesLine = page.getByText(G.datesSet.split("{")[0]);
    await expect(datesLine).toBeVisible();
    await expect(page.getByText(G.source)).toBeVisible();
    const call = session.calls.find((c) => c.path === "/api/guest-ai");
    expect(call?.body).toMatchObject({ slug, question: "เสาร์อาทิตย์หน้า 2 คน", locale: "th", history: [] });
    // The first question carries Turnstile's token: no session yet.
    expect((call?.body as { turnstileToken?: string }).turnstileToken).toBeTruthy();
    await page.screenshot({ path: testInfo.outputPath("guest-ai-answer.png") });

    // The page's own date panel now holds the stay (as text: on phones the sheet hides the page from the a11y tree).
    await expect(page.locator("#date-panel")).toContainText(String(Number(checkIn.slice(8))));

    // The assistant's own button, not the date panel's one of the same name.
    await page.locator('aside, [role="dialog"]').getByRole("button", { name: G.seeHouses }).click();
    await expect(page.locator("#rooms-section [data-room-id]").first()).toBeInViewport();
  });

  for (const mode of ["normal", "quick"] as const) {
    test(`a suggested house is chosen on the page, and Book Now leads to the guest details (${mode} host)`, async ({ page, context }, testInfo) => {
      const slug = requireSlug();
      session = await startSession(page, context, { mode, guestAi: true });
      const G = T.guestAiAsk;
      await page.goto(`/${slug}/book`);
      // Suggest every house: the assistant lists the ones free for the stay (at most two).
      const roomIds = await page.locator("#rooms-section [data-room-id]").evaluateAll((els) => els.map((el) => el.getAttribute("data-room-id")));
      session.respond("POST /api/guest-ai", {
        body: {
          reply: "แนะนำบ้านพักที่ว่างให้แล้วค่ะ",
          answered: true,
          intent: { check_in: dayAhead(75), check_out: dayAhead(76), guests: 2, room_ids: roomIds },
          action: null,
        },
      });

      const entry = page.getByRole("button", { name: G.title }).filter({ visible: true }).first();
      await expect(entry).toBeVisible({ timeout: 20_000 });
      await entry.click();
      await page.getByLabel(G.inputLabel).fill("อยากพักหลังที่เหมาะกับ 2 คน");
      await page.getByLabel(G.inputLabel).press("Enter");
      // With a priced card the source line drops "prices on the cards": its first part is in both.
      await expect(page.getByText(G.sourceDates)).toBeVisible();

      const suggestions = page.getByRole("list", { name: G.suggestTitle });
      test.skip((await suggestions.count()) === 0, "needs a house free 75 days ahead");
      await page.screenshot({ path: testInfo.outputPath(`suggested-${mode}.png`) });
      await suggestions.getByRole("button", { name: new RegExp(`^${G.chooseHouseAria.split("{")[0]}`) }).first().click();

      // Its row is ticked with the options open, as if the guest had tapped it.
      await expect(chosenHouses(page)).toHaveCount(1);
      await nextButton(page, T.common.bookNow).click();
      await expect(page.locator('[data-checkout="open"]')).toBeVisible();
      // Nothing was booked or held: the guest is at the details step.
      expect(session.calls.filter((c) => c.method === "POST" && c.path !== "/api/guest-ai")).toEqual([]);
    });
  }
});

test.describe("a host who can't take bookings", () => {
  // A real blocked host (unpaid past the due date, a Free plan expired 7+ days, or a wallet negative too long):
  // the redirect is decided on the server, so no payload rewrite can stand in for one.
  const blockedSlug = process.env.E2E_BLOCKED_SLUG;

  test("sends a /book link, promo and all, to the landing that says bookings are paused", async ({ page, context }) => {
    test.skip(!blockedSlug, "Set E2E_BLOCKED_SLUG to the slug of a homestay whose host is blocked.");
    session = await startSession(page, context);
    await page.goto(`/${blockedSlug}/book?promo=E2E`);

    await expect(page).toHaveURL(new RegExp(`/${blockedSlug}$`));
    // The booking card's button from lg, the phone bar's below it: only one of the two shows.
    await expect(page.getByRole("button", { name: T.booking.unavailableTitle })).toBeDisabled();
    await expect(page.getByRole("link", { name: T.booking.bookHouse })).toHaveCount(0);
  });
});

test.describe("sending the slip from a phone", () => {
  // Opened from the QR beside the slip upload; the checkout on the computer waits for it.
  const SESSION = "3f2a9c1e-0000-4000-8000-0000000e2e00";
  const S = T.slipUpload;
  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

  async function open(page: Page, context: Parameters<typeof startSession>[1], query: string, statuses: number[]) {
    session = await startSession(page, context);
    const sent: string[] = [];
    await page.route("**/api/slip-upload/*", (route) => {
      sent.push(`${route.request().method()} ${new URL(route.request().url()).pathname}`);
      return route.fulfill({ status: statuses.shift() ?? 200, contentType: "application/json", body: "{}" });
    });
    await page.goto(`/upload-slip/${SESSION}${query}`);
    return sent;
  }
  const choose = (page: Page) => page.locator('input[type="file"]').setInputFiles({ name: "slip.png", mimeType: "image/png", buffer: PNG });

  test("names the homestay, sends the slip once, and says the computer still has to confirm", async ({ page, context }) => {
    const slug = requireSlug();
    const sent = await open(page, context, `?h=${slug}`, [200]);
    await expect(page.getByRole("heading", { level: 1, name: S.title })).toBeVisible();
    // The name comes from the homestay's row: the page says more than its title.
    await expect(page.locator("h1 + p")).not.toBeEmpty();

    await choose(page);
    await page.getByRole("button", { name: S.send, exact: true }).click();
    await expect(page.getByRole("heading", { name: S.doneTitle })).toBeVisible();
    await expect(page.getByText(S.nextTitle)).toBeVisible();
    expect(sent).toEqual([`POST /api/slip-upload/${SESSION}`]);
  });

  test("keeps the slip when sending fails, and sends it again", async ({ page, context }) => {
    const sent = await open(page, context, "", [500, 200]);
    // A host paying the platform has no homestay in the link: the same page, without a name.
    await expect(page.locator("h1 + p")).toHaveCount(0);
    await choose(page);
    await page.getByRole("button", { name: S.send, exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: S.error })).toBeVisible();
    await expect(page.getByRole("img", { name: T.bookingSearch.slipPreview })).toBeVisible();
    await page.getByRole("button", { name: S.sendAgain }).click();
    await expect(page.getByRole("heading", { name: S.doneTitle })).toBeVisible();
    expect(sent).toHaveLength(2);
  });

  test("an unknown or made-up address is never shown", async ({ page, context }) => {
    for (const h of ["no-such-homestay-e2e", encodeURIComponent("Call 0999999999 for a refund")]) {
      await open(page, context, `?h=${h}`, []);
      await expect(page.getByRole("heading", { level: 1, name: S.title })).toBeVisible();
      await expect(page.locator("h1 + p")).toHaveCount(0);
      await expect(page.getByText("0999999999")).toHaveCount(0);
      await page.unrouteAll({ behavior: "ignoreErrors" });
    }
  });
});

// 2026-12-27: a page opened before the host closed the nights let the guest pay for them, then refused the booking.
test("nights the host has just closed are refused before the guest sees how to pay", async ({ page, context }) => {
  const slug = requireSlug();
  const s = await open(page, context, "normal");
  await reachReview(page, slug);
  s.respond("POST /api/bookings/hold", { status: 409, body: { error: "DATES_BLOCKED" } });
  await page.getByRole("button", { name: T.booking.confirmProceed }).click();

  await expect(page.getByText(T.booking.errorDatesUnavailable)).toBeVisible();
  await expect(page.locator('[data-checkout="open"]')).toHaveCount(0);
  await expect(page.getByText(T.booking.amountToTransfer)).toHaveCount(0);
  await openCalendar(page);
  expect(bookingPosts(s)).toEqual([]);
});

// 2027-01-01: the same page, opened before the host's bookings stopped. The guest paid, and only then was refused.
test.describe("a host whose bookings stopped while the page was open", () => {
  test("is refused before the guest sees how to pay, and says so", async ({ page, context }) => {
    const slug = requireSlug();
    const s = await open(page, context, "normal");
    await reachReview(page, slug);
    s.respond("POST /api/bookings/hold", { status: 403, body: { error: "HOST_BLOCKED" } });
    await page.getByRole("button", { name: T.booking.confirmProceed }).click();

    await expect(page.getByText(T.booking.errorHostStopped)).toBeVisible();
    await expect(page.locator('[data-checkout="open"]')).toHaveCount(0);
    await expect(page.getByText(T.booking.amountToTransfer)).toHaveCount(0);
    expect(bookingPosts(s)).toEqual([]);
  });

  // NORMAL_NOT_ENABLED (2027-01-02): the host now takes quick bookings only.
  for (const reason of ["HOST_BLOCKED", "NORMAL_NOT_ENABLED"] as const) {
    test(`leaves the slip unused when the hold is gone too, and tells the guest not to transfer again (${reason})`, async ({ page, context }) => {
      const slug = requireSlug();
      const s = await open(page, context, "normal");
      s.respond("POST /api/verify-slip", { status: 403, body: { reason } });
      await reachPayment(page, slug);
      await page.locator('input[type="file"]').setInputFiles({ name: "slip.png", mimeType: "image/png", buffer: SLIP_PNG });
      await page.getByRole("button", { name: T.booking.submitBooking }).click();

      await expect(page.getByRole("alert").filter({ hasText: T.booking[`slipError${reason}`] })).toBeVisible();
      await expect(page.getByTestId("paid-not-booked")).toHaveCount(0);
      expect(bookingPosts(s)).toEqual([]);
    });
  }
});

// 2027-01-02: each of these was refused only after the guest had paid. Now the review says so, and they decide again.
test.describe("something the host changed while the page was open", () => {
  for (const [error, message] of [
    ["BOOKING_MODE_CHANGED", T.booking.errorBookingModeNew],
    ["DEPOSIT_OFF", T.booking.errorDepositOff],
  ]) {
    test(`keeps the guest on the review, before they see how to pay (${error})`, async ({ page, context }) => {
      const slug = requireSlug();
      const s = await open(page, context, "normal");
      await reachReview(page, slug);
      s.respond("POST /api/bookings/hold", { status: 403, body: { error } });
      await page.getByRole("button", { name: T.booking.confirmProceed }).click();

      await expect(page.getByText(message)).toBeVisible();
      await expect(page.getByRole("button", { name: T.booking.confirmProceed })).toBeEnabled();
      await expect(page.getByText(T.booking.amountToTransfer)).toHaveCount(0);
      expect(s.calls.find((c) => c.method === "POST" && c.path === "/api/bookings/hold")?.body).toMatchObject({ booking_mode: "normal", payment_type: "full" });
      expect(bookingPosts(s)).toEqual([]);
    });
  }

  test("drops a promo code that stopped working, and holds nothing until the guest has seen the new price", async ({ page, context }) => {
    const slug = requireSlug();
    const s = await open(page, context, "normal");
    let answer: object = { valid: true, code_id: "promo-e2e", code: "E2E", discount_type: "percentage", discount_value: 10 };
    await page.route("**/api/promos/validate", (route) => route.fulfill({ json: answer }));
    await reachReview(page, slug);
    await page.goBack();
    await page.getByRole("dialog").filter({ hasText: T.booking.leaveTitle }).getByRole("button", { name: T.booking.leaveBackToDetails }).click();
    await expect(page.locator("#bk-name")).toBeVisible();
    test.skip((await page.locator("#bk-promo").count()) === 0, "this homestay has promo codes turned off");
    await page.locator("#bk-promo").fill("E2E");
    await page.getByRole("button", { name: T.booking.promoApply, exact: true }).click();
    await expect(page.locator('[data-sonner-toast][data-type="success"]').first()).toBeVisible();
    await page.getByRole("button", { name: T.booking.continuePayment }).click();

    answer = { valid: false, reason: "MAX_USES" };
    const confirm = page.getByRole("button", { name: T.booking.confirmProceed });
    const before = await confirm.innerText();
    await confirm.click();

    await expect(page.getByText(T.booking.errorPromoDropped.replace("{reason}", T.booking.promoErrorMAX_USES))).toBeVisible();
    await expect(confirm).not.toHaveText(before);
    await expect(page.getByText(T.booking.amountToTransfer)).toHaveCount(0);
    expect(s.calls.filter((c) => c.method === "POST" && c.path === "/api/bookings/hold")).toEqual([]);
    expect(bookingPosts(s)).toEqual([]);
  });
});
