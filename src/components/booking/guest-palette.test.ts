import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// /book critique 2026-12-16 (F32, owner approved every piece): the pages /book links to join
// /, /[slug] and /book on Mist Ridge. These views hold many client-only states (lookup, change
// dates, cancel, check-in, balance payment, check-out, review), so their source is checked
// rather than each rendered state; no earth or brand class may drift back.
const FILES = [
  "src/app/[slug]/change-booking/page.tsx",
  "src/app/[slug]/check-in-out/page.tsx",
  "src/app/[slug]/reviews/page.tsx",
  "src/components/booking/booking-search-view.tsx",
  "src/components/booking/date-change-sent-dialog.tsx",
  "src/components/reviews/review-submission.tsx",
  "src/components/reviews/review-form-inline.tsx",
];
const OLD_PALETTE = /(?<![\w-])(?:[\w-]+:)*!?(?:bg|text|border|ring|ring-offset|fill|divide|outline|accent|selection)-(?:earth|brand)\b/g;

describe("the guest booking lookup, check-in/out and review pages", () => {
  it.each(FILES)("%s uses the Mist Ridge palette, not earth or brand", (file) => {
    expect(readFileSync(file, "utf8").match(OLD_PALETTE) ?? []).toEqual([]);
  });

  it("gives typed fields Ink 3 placeholders, not the shared Input's earth muted grey", () => {
    for (const file of ["src/components/booking/booking-search-view.tsx", "src/components/reviews/review-submission.tsx"]) {
      expect(readFileSync(file, "utf8").match(/placeholder:text-ink-3/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    }
  });
});
