import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

// Thai leading vowels (เ แ โ ใ ไ) are written before the consonant they belong to: "เตเต้" starts with ต.
const THAI_LEADING_VOWEL = /^[\u0E40-\u0E44]/;

export function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => (word.replace(THAI_LEADING_VOWEL, "") || word)[0].toUpperCase())
    .slice(0, 2)
    .join("");
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * True when the text holds any Thai character. Thai gets no italic and no letter-spacing (DESIGN.md, the Upright and
 * No-Track Thai rules); decide by the text, not the page language, since a host's text can be Thai on the English page.
 */
export function hasThai(text: string): boolean {
  return /[\u0E00-\u0E7F]/.test(text);
}

export function isValidEmail(value: string): boolean {
  return EMAIL_RE.test(value.trim());
}

/** The sign-up password rule: 8+ characters with an uppercase letter, a digit and one of _ # @. */
export const PASSWORD_RE = /^(?=.*[A-Z])(?=.*[0-9])(?=.*[_#@]).{8,}$/;

export function sanitizePhoneInput(value: string): string {
  return value.replace(/\D/g, "").slice(0, 10);
}

export function isValidPhone(value: string): boolean {
  return /^\d{10}$/.test(value);
}

/**
 * A phone a host types for a booking from another channel, where guests are
 * often foreign: an optional leading + and 8–15 digits (E.164 length). Guest
 * checkout keeps the Thai 10-digit rule above.
 */
export const INTL_PHONE_RE = /^\+?\d{8,15}$/;

export function sanitizeIntlPhoneInput(value: string): string {
  const plus = value.trimStart().startsWith("+") ? "+" : "";
  return plus + value.replace(/\D/g, "").slice(0, 15);
}

export function isValidIntlPhone(value: string): boolean {
  return INTL_PHONE_RE.test(value);
}

/**
 * Add-friend link for whatever a host typed as their LINE ID. Hosts paste full
 * links as often as IDs, so a link is kept as-is rather than nested inside
 * another; an official account (@id) uses LINE's OA path, a personal ID `~`.
 */
export function lineUrl(lineId: string): string {
  const value = lineId.trim();
  if (/^https?:\/\//i.test(value)) return value;
  if (/^(line\.me|lin\.ee)\//i.test(value)) return `https://${value}`;
  if (value.startsWith("@")) return `https://line.me/R/ti/p/${encodeURIComponent(value)}`;
  return `https://line.me/ti/p/~${encodeURIComponent(value)}`;
}

/** First letter for the avatar disc: skips a Thai leading vowel (เ แ โ ใ ไ) so "เอก" shows "อ". */
export function initialOf(name: string): string {
  const chars = Array.from(name.trim());
  const first = chars.find((c) => !"เแโใไ".includes(c)) ?? chars[0] ?? "?";
  return first.toLocaleUpperCase();
}
