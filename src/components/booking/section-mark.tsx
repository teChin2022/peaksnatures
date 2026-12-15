import type { ReactNode } from "react";

/**
 * The "01 ——" mark above a landing section heading. Latin numerals carry the
 * spaced-caps look of the design, since letter-spacing breaks Thai text. A CSS
 * counter reset on the landing's <main> numbers the marks, so a section that
 * renders nothing leaves no gap in the count. The line draws in as the section
 * scrolls into view (RevealScope, globals.css "rule"); the server HTML has it drawn.
 */
export function SectionMark() {
  return (
    <span
      aria-hidden
      data-reveal-kind="rule"
      className="flex items-center gap-3.5 font-serif text-sm tracking-[0.2em] text-ink-2 lining-nums [counter-increment:landing-section] before:content-[counter(landing-section,decimal-leading-zero)]"
    >
      <span className="h-px w-14 origin-left bg-line-strong" />
    </span>
  );
}

/**
 * A landing section's heading: it slides up from behind a mask as it scrolls
 * into view (RevealScope, globals.css "rise"). The server HTML has it in place:
 * motion's `initial` state hid every heading until the page hydrated (critique
 * 2026-12-15). RevealScope watches the mask, which never moves: pending, the h2
 * shows at most ~11% of itself, under its threshold. The mask is padded so Thai
 * marks above and below the line are not clipped. `minor` is the fine print's tier (amenities, rules, check-in,
 * policies): smaller, and those sections carry no "0N" mark (critique 2026-12-15).
 */
export function SectionHeading({ children, minor = false }: { children: ReactNode; minor?: boolean }) {
  return (
    <div data-reveal-kind="rise" className="mt-2 overflow-hidden pt-2 pb-1 -mb-1">
      <h2
        className={`font-serif leading-[1.22] text-ink ${minor ? "text-2xl md:text-3xl" : "text-3xl md:text-4xl lg:text-5xl"}`}
      >
        {children}
      </h2>
    </div>
  );
}
