/**
 * The guest pages' pill buttons in their dialogs (DESIGN.md: 15px medium, 48px,
 * no shadow, colour transition only; /book critique 2026-12-16, F20). Callers
 * add the width (`w-full`, `flex-1`). `h-auto` lets it override `<Button>`'s h-9.
 */
const PILL =
  "inline-flex h-auto min-h-12 cursor-pointer items-center justify-center gap-2 rounded-full px-6 py-2.5 text-[15px] font-medium shadow-none transition-colors disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2";

export const PILL_PRIMARY = `${PILL} border-0 bg-pine text-white hover:bg-pine-hover`;
export const PILL_SECONDARY = `${PILL} border border-line-strong bg-white text-ink hover:bg-mist hover:text-ink`;
