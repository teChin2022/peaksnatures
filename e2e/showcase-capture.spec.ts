import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "@playwright/test";
import { expectNoUnexpectedWrites, requireSlug, startSession } from "./support";

/**
 * Source images for the laptop + phone showcase on `/` (src/components/landing/device-showcase.tsx).
 * Not a regression test.
 *
 *   SHOWCASE_CAPTURE=1 E2E_BASE_URL=https://peaksnature.com E2E_SLUG=view-sudkhet npx playwright test showcase-capture
 *
 * Saves a full-page PNG of /<slug> per project (phone 375 px, desktop 1280 px) and the top of
 * every section, to .impeccable/review/showcase/ (gitignored). Guarded by startSession: nothing is written.
 */

test.skip(!process.env.SHOWCASE_CAPTURE, "Set SHOWCASE_CAPTURE=1 to capture the showcase screenshots.");

const OUT = join(".impeccable", "review", "showcase");

test("showcase source", async ({ page, context }, testInfo) => {
  const slug = requireSlug();
  const session = await startSession(page, context);
  await page.goto(`/${slug}`);
  // Scroll through once so lazy photos load and the scroll reveals finish before the capture.
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += window.innerHeight / 2) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 200));
    }
    window.scrollTo(0, 0);
  });
  await page.waitForTimeout(1200);
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  // A full-page shot paints a fixed bottom bar once, mid-image; the showcase scrolls the image, so drop it.
  await page.evaluate(() => {
    for (const el of document.querySelectorAll<HTMLElement>("body *")) {
      const r = el.getBoundingClientRect();
      if (getComputedStyle(el).position === "fixed" && r.top > window.innerHeight / 2) el.style.visibility = "hidden";
    }
  });

  const sections = await page.evaluate(() =>
    [...document.querySelectorAll("section, #host, #reviews, #faq, #before-stay")].map((s) => ({
      id: s.id || null,
      heading: s.querySelector("h1, h2")?.textContent?.trim().slice(0, 40) ?? null,
      top: Math.round(s.getBoundingClientRect().top + window.scrollY),
    })),
  );
  mkdirSync(OUT, { recursive: true });
  const name = `${testInfo.project.name}`;
  await page.screenshot({ path: join(OUT, `${name}.png`), fullPage: true });
  writeFileSync(
    join(OUT, `${name}.json`),
    JSON.stringify({ viewport: page.viewportSize(), height: await page.evaluate(() => document.documentElement.scrollHeight), sections }, null, 2),
  );
  expectNoUnexpectedWrites(session);
});
