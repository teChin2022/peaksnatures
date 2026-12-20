# Playwright E2E tests

Moved out of CLAUDE.md on 2026-12-18; the rules are unchanged. `@playwright/test`.

- Run with `E2E_SLUG=<slug of a homestay with a free house> npm run test:e2e`.
  It starts `npm run dev` unless `E2E_BASE_URL` points at a deployed preview,
  uses the Chrome installed on the machine (`channel: "chrome"`, no browser
  download), and runs a 375 px `phone` and a 1280 px `desktop` project. Vitest
  does not pick `e2e/` up.
- The page is read from the DB `.env.local` points to; tests never write.
  `startSession` (`e2e/support.ts`) aborts every API write it does not stub and
  the test then fails. Do not loosen that guard to make a test pass.
- `startSession({ mode })` rewrites `guest_booking_mode` inside the page's own
  HTML payload, so a host's quick/both flow is tested without setting up or
  touching a host row. A fake script stands in for Cloudflare Turnstile, which
  gives an automated browser no token. If Next changes its payload format the
  rewrite fails loudly instead of silently testing the wrong mode.
- Copy comes from `messages/th.json`, so a wording change does not break specs.
- Prove an E2E test bites the same way as a unit test: break the code, see the
  spec fail, restore. Do not add packages for it (for example an axe plugin)
  without asking.
