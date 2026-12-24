/**
 * The look of the guest pages after booking (check-in/out, change booking, review, slip upload), from the mock the
 * owner approved on 2026-12-24. Whole class strings, so Tailwind sees every one.
 */
export const TOOL_RING = "outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2";

export const TOOL_CARD = "rounded-[14px] bg-white p-4 shadow-soft md:p-6";
export const TOOL_H2 = "text-lg font-bold text-ink md:text-xl";

// Disabled is grey, never a faded pine: at half strength its label fell below 4.5:1.
const BTN = `inline-flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-full px-6 text-[15px] font-semibold transition-colors disabled:cursor-not-allowed disabled:border-transparent disabled:bg-line disabled:text-ink-2 ${TOOL_RING}`;
export const TOOL_PRIMARY = `${BTN} bg-pine text-white hover:bg-pine-hover`;
export const TOOL_OUTLINE = `${BTN} border border-line-strong bg-white text-ink hover:bg-mist`;
export const TOOL_DANGER = `${BTN} bg-red-700 text-white hover:bg-red-800`;

const LINK = `inline-flex min-h-11 cursor-pointer items-center rounded-sm text-sm font-semibold underline underline-offset-4 ${TOOL_RING}`;
export const TOOL_LINK = `${LINK} text-pine hover:text-pine-hover`;
export const TOOL_LINK_QUIET = `${LINK} text-ink-2 hover:text-ink`;
export const TOOL_LINK_DANGER = `${LINK} text-red-700 hover:text-red-800`;

const FIELD =
  "w-full rounded-xl border border-line-strong bg-white text-base text-ink transition-colors placeholder:text-ink-3 hover:border-ink-2 outline-none focus-visible:border-pine focus-visible:ring-2 focus-visible:ring-pine/25 disabled:cursor-not-allowed";
export const TOOL_INPUT = `${FIELD} h-12`;
export const TOOL_TEXTAREA = `${FIELD} p-3.5`;

/** Over DialogContent: centred, one column, no close X (each has its own close button). */
export const TOOL_DIALOG = "z-[70] block rounded-[18px] border-0 bg-white p-6 text-center sm:max-w-md";
