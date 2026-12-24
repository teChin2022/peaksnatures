import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TOOL_INPUT, TOOL_TEXTAREA } from "@/components/booking/tool-classes";

// /book critique 2026-12-16 (F32, owner approved every piece): the pages /book links to join
// /, /[slug] and /book on Mist Ridge. These views hold many client-only states (lookup, change
// dates, cancel, check-in, balance payment, check-out, review), so their source is checked
// rather than each rendered state; no earth or brand class may drift back.
const FILES = [
  "src/app/[slug]/change-booking/page.tsx",
  "src/app/[slug]/check-in-out/page.tsx",
  "src/app/[slug]/reviews/page.tsx",
  "src/app/[slug]/tool-page.tsx",
  "src/app/upload-slip/[sessionId]/page.tsx",
  "src/app/upload-slip/[sessionId]/slip-uploader.tsx",
  "src/components/booking/booking-search-view.tsx",
  "src/components/booking/change-calendar.tsx",
  "src/components/booking/date-change-sent-dialog.tsx",
  "src/components/booking/guest-lookup-card.tsx",
  "src/components/booking/host-contact-links.tsx",
  "src/components/booking/slip-picker.tsx",
  "src/components/booking/tool-classes.ts",
  "src/components/booking/tool-shell.tsx",
  "src/components/reviews/review-submission.tsx",
  "src/components/reviews/review-form-inline.tsx",
];
const OLD_PALETTE = /(?<![\w-])(?:[\w-]+:)*!?(?:bg|text|border|ring|ring-offset|fill|divide|outline|accent|selection)-(?:earth|brand)\b/g;

describe("the guest booking lookup, check-in/out and review pages", () => {
  it.each(FILES)("%s uses the Mist Ridge palette, not earth or brand", (file) => {
    expect(readFileSync(file, "utf8").match(OLD_PALETTE) ?? []).toEqual([]);
  });

  // The shared Input and Textarea bring an earth muted grey placeholder; these pages type into their own fields.
  it.each(FILES)("%s has no shared Input or Textarea", (file) => {
    expect(readFileSync(file, "utf8")).not.toMatch(/components\/ui\/(?:input|textarea)"/);
  });

  it("gives typed fields Ink 3 placeholders", () => {
    expect(TOOL_INPUT).toContain("placeholder:text-ink-3");
    expect(TOOL_TEXTAREA).toContain("placeholder:text-ink-3");
  });
});
