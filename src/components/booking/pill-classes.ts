/**
 * The guest pages' pill buttons in their dialogs (DESIGN.md: 15px medium, 48px,
 * no shadow, colour transition only; /book critique 2026-12-16, F20). Callers
 * add the width (`w-full`, `flex-1`). `h-auto` lets it override `<Button>`'s h-9.
 */
const PILL =
  "inline-flex h-auto min-h-12 cursor-pointer items-center justify-center gap-2 rounded-full px-6 py-2.5 text-[15px] font-medium shadow-none transition-colors disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2";

export const PILL_PRIMARY = `${PILL} border-0 bg-pine text-white hover:bg-pine-hover`;
export const PILL_SECONDARY = `${PILL} border border-line-strong bg-white text-ink hover:bg-mist hover:text-ink`;

/**
 * A dialog on /book (redesign 2026-12-22), over DialogContent: a bottom sheet on phones, centred from sm. Title, a
 * scrolling body and a footer are its rows; callers add the width from sm.
 */
export const SHEET_DIALOG =
  "top-auto bottom-0 left-0 flex max-h-[92dvh] max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-t-[20px] rounded-b-none border-0 bg-white p-0 sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:max-h-[88dvh] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[18px]";
