/**
 * Guest AI limits the browser needs. Import-free: rules.ts builds zod schemas at
 * load, and importing a value from it put zod in every /[slug]/book bundle.
 */
export const QUESTION_MAX = 300;

const URL_LIKE = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|co|th|me|io|ly|app|link|xyz|info)\b)/i;
const LONG_NUMBER = /\d(?:[\s.-]?\d){8,}/g;

/**
 * True when a reply must not reach the guest (security review F-03): any link,
 * or any long number (account, PromptPay, phone) other than the host's own
 * public phone. A guest told by the "homestay's assistant" to pay into an
 * account would believe it. The host's page runs it on their notes: an answer
 * that repeats such a note is thrown away whole.
 */
export function replyIsUnsafe(reply: string, allowedNumbers: string[]): boolean {
  if (URL_LIKE.test(reply)) return true;
  const allowed = new Set(allowedNumbers.map((n) => n.replace(/\D/g, "")).filter(Boolean));
  for (const m of reply.match(LONG_NUMBER) ?? []) {
    if (!allowed.has(m.replace(/\D/g, ""))) return true;
  }
  return false;
}
