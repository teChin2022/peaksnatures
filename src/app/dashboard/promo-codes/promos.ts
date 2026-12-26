import { parseISO } from "date-fns";
import { billingTodayStr } from "@/lib/billing-dates";
import { fmtDateStr, fmtRange } from "@/lib/format-date";
import { evaluatePromoCode } from "@/lib/promo-codes";
import type { PromoCode, PromoRedemption } from "@/types/database";
import { stayText } from "../bookings/bookings";

/** One house of a booking that used a code. */
export interface House {
  id: string;
  group_id: string | null;
  guest_name: string;
  check_in: string;
  check_out: string;
  status: string;
}

export type RedemptionRow = Pick<
  PromoRedemption,
  "id" | "promo_code_id" | "group_id" | "discount_amount" | "commission_amount" | "payout_status" | "paid_at" | "paid_note" | "created_at" | "created_by"
> & { booking: House | null };

/** One booking made with a code. */
export interface Use {
  id: string;
  codeId: string;
  code: string;
  guest: string;
  discount: number;
  fee: number;
  payout: PromoRedemption["payout_status"];
  /** Bangkok's day. */
  paidOn: string;
  note: string;
  /** Null when its booking can no longer be read. */
  stay: { bookingId: string; checkIn: string; checkOut: string; cancelled: boolean } | null;
}

/** Uses in the order given, each with its stay: a cart runs from its first house in to its last one out. */
export function toUses(rows: RedemptionRow[], cartHouses: House[], codes: Pick<PromoCode, "id" | "code">[]): Use[] {
  const names = new Map(codes.map((c) => [c.id, c.code]));
  return rows.filter((r) => names.has(r.promo_code_id)).map((r) => {
    const houses = r.booking ? [r.booking] : cartHouses.filter((h) => r.group_id !== null && h.group_id === r.group_id);
    const live = houses.filter((h) => h.status !== "cancelled" && h.status !== "rejected");
    const counted = live.length > 0 ? live : houses;
    return {
      id: r.id,
      codeId: r.promo_code_id,
      code: names.get(r.promo_code_id)!,
      guest: houses[0]?.guest_name ?? r.created_by,
      discount: Number(r.discount_amount),
      fee: Number(r.commission_amount),
      payout: r.payout_status,
      paidOn: billingTodayStr(new Date(r.paid_at ?? r.created_at)),
      note: r.paid_note ?? "",
      stay: houses.length === 0 ? null : {
        bookingId: houses[0].id,
        checkIn: counted.map((h) => h.check_in).sort()[0],
        checkOut: counted.map((h) => h.check_out).sort().at(-1)!,
        cancelled: live.length === 0,
      },
    };
  });
}

/** A ฿0 fee stays "pending" for good: nothing is owed for it. */
export const isOwed = (use: Use) => use.payout === "pending" && use.fee > 0;
export const isCancelled = (use: Use) => use.payout === "cancelled" || !!use.stay?.cancelled;
/** The guest has been and gone, so the fee can no longer be lost to a cancellation. */
export const isPayable = (use: Use, today: string) => !!use.stay && !use.stay.cancelled && use.stay.checkOut <= today;
export const feesOf = (uses: Use[]) => uses.reduce((sum, u) => sum + u.fee, 0);

export type CodeState = "INACTIVE" | "EXPIRED" | "MAX_USES" | "NOT_STARTED" | null;

/** Why guests cannot use a code today, by the same rule their booking goes through. Null: they can. */
export function codeState(code: PromoCode, today: string): CodeState {
  const verdict = evaluatePromoCode(code, { now: parseISO(today) });
  return verdict.ok ? null : verdict.reason;
}
/** One that has not started yet still will. */
export const isDone = (state: CodeState) => state !== null && state !== "NOT_STARTED";

/** Codes guests can use first; otherwise in the order given. */
export function sortCodes(codes: PromoCode[], today: string): PromoCode[] {
  const done = (c: PromoCode) => Number(isDone(codeState(c, today)));
  return [...codes].sort((a, b) => done(a) - done(b));
}

export interface Referrer {
  /** Empty: fees of a code whose referrer was taken off it. */
  name: string;
  phone: string | null;
  promptpay: string | null;
  codes: PromoCode[];
  /** Every booking they brought that was not cancelled. */
  count: number;
  owed: Use[];
  paid: Use[];
}

/** Everyone who is or was paid for a code, the one owed most first. */
export function referrersOf(codes: PromoCode[], uses: Use[]): Referrer[] {
  const byName = new Map<string, Referrer>();
  for (const code of codes) {
    const name = code.recommender_name?.trim() ?? "";
    const own = uses.filter((u) => u.codeId === code.id && u.payout !== "cancelled");
    const owed = own.filter(isOwed);
    const paid = own.filter((u) => u.payout === "paid" && u.fee > 0);
    if (!name && owed.length + paid.length === 0) continue;
    const r = byName.get(name) ?? { name, phone: null, promptpay: null, codes: [], count: 0, owed: [], paid: [] };
    byName.set(name, {
      ...r,
      phone: r.phone ?? code.recommender_phone,
      promptpay: r.promptpay ?? code.recommender_promptpay,
      codes: [...r.codes, code],
      count: r.count + own.length,
      owed: [...r.owed, ...owed],
      paid: [...r.paid, ...paid],
    });
  }
  return [...byName.values()].sort((a, b) => feesOf(b.owed) - feesOf(a.owed) || feesOf(b.paid) - feesOf(a.paid) || a.name.localeCompare(b.name));
}

/** What was paid, one entry for each day and note, newest first. */
export function paymentsOf(paid: Use[]): Use[][] {
  const groups = new Map<string, Use[]>();
  for (const use of paid) {
    const key = `${use.paidOn} ${use.note}`;
    groups.set(key, [...(groups.get(key) ?? []), use]);
  }
  return [...groups.values()].sort((a, b) => b[0].paidOn.localeCompare(a[0].paidOn));
}

/** The dates a code works on, or the wording for an open end. */
export function whenText(
  { start_at: from, expires_at: to }: Pick<PromoCode, "start_at" | "expires_at">,
  today: string,
  locale: string,
  words: { from: (date: string) => string; until: (date: string) => string; always: string },
): string {
  const full = (day: string) => fmtDateStr(day, "d MMM yyyy", locale);
  if (from && to && from.slice(0, 4) !== to.slice(0, 4)) return fmtRange(from, to, locale);
  if (from && to) return from === to ? full(from) : stayText(from, to, today, locale);
  if (to) return words.until(to.slice(0, 4) === today.slice(0, 4) ? fmtDateStr(to, "d MMM", locale) : full(to));
  return from ? words.from(full(from)) : words.always;
}

export interface Draft {
  code: string;
  type: PromoCode["discount_type"];
  value: string;
  hasReferrer: boolean;
  name: string;
  phone: string;
  promptpay: string;
  note: string;
  feeType: PromoCode["discount_type"];
  fee: string;
  from: string;
  to: string;
  max: string;
  once: boolean;
}

export function draftOf(code: PromoCode | null): Draft {
  return {
    code: "",
    type: code?.discount_type ?? "percentage",
    value: code ? String(code.discount_value) : "",
    hasReferrer: !!code?.recommender_name,
    name: code?.recommender_name ?? "",
    phone: code?.recommender_phone ?? "",
    promptpay: code?.recommender_promptpay ?? "",
    note: code?.recommender_note ?? "",
    feeType: code?.commission_type ?? "percentage",
    fee: code?.commission_value != null ? String(code.commission_value) : "",
    from: code?.start_at ?? "",
    to: code?.expires_at ?? "",
    max: code?.max_uses != null ? String(code.max_uses) : "",
    once: code?.one_use_per_guest ?? true,
  };
}

const cleanCode = (typed: string) => typed.trim().toUpperCase();

export type Problems = Partial<Record<keyof Draft, "codeRequired" | "codeTaken" | "valueRequired" | "feeRequired" | "percentMax" | "nameRequired" | "maxInvalid">>;

/** What stops a save, by field. `codes`: the ones there are, or null while one of them is edited (its name is fixed). */
export function checkDraft(draft: Draft, codes: PromoCode[] | null): Problems {
  const problems: Problems = {};
  if (codes) {
    const code = cleanCode(draft.code);
    if (!code) problems.code = "codeRequired";
    else if (codes.some((c) => c.code === code)) problems.code = "codeTaken";
  }
  // A blank amount was saved as 0: a code that takes nothing off, without a word.
  const amount = (field: "value" | "fee", type: Draft["type"], missing: "valueRequired" | "feeRequired") => {
    if (draft[field] === "" || !(Number(draft[field]) >= 0)) problems[field] = missing;
    else if (type === "percentage" && Number(draft[field]) > 100) problems[field] = "percentMax";
  };
  amount("value", draft.type, "valueRequired");
  if (draft.hasReferrer) {
    if (!draft.name.trim()) problems.name = "nameRequired";
    amount("fee", draft.feeType, "feeRequired");
  }
  if (draft.max !== "" && !(Number.isInteger(Number(draft.max)) && Number(draft.max) >= 1)) problems.max = "maxInvalid";
  return problems;
}

/** The columns a draft writes. Its code only when it is new. */
export function toRow(draft: Draft, isNew: boolean) {
  const on = draft.hasReferrer;
  return {
    ...(isNew && { code: cleanCode(draft.code) }),
    discount_type: draft.type,
    discount_value: Number(draft.value),
    start_at: draft.from || null,
    expires_at: draft.to || null,
    max_uses: draft.max ? Number(draft.max) : null,
    one_use_per_guest: draft.once,
    recommender_name: on ? draft.name.trim() : null,
    // Digits only, so the /recommender lookup can match exactly.
    recommender_phone: (on && draft.phone.replace(/\D/g, "")) || null,
    recommender_promptpay: (on && draft.promptpay.trim()) || null,
    recommender_note: (on && draft.note.trim()) || null,
    commission_type: on ? draft.feeType : null,
    commission_value: on ? Number(draft.fee) : null,
  };
}

/** Initials of the page's address: "baan-suan-doi" gives BSD. */
function slugPrefix(slug: string): string {
  const parts = slug.split("-").map((p) => p.replace(/[^a-zA-Z0-9]/g, "")).filter(Boolean);
  if (parts.length === 0) return "PN";
  return (parts.length === 1 ? parts[0].slice(0, 3) : parts.map((p) => p[0]).join("").slice(0, 4)).toUpperCase();
}

/** A code short enough to say aloud, that is not in use yet. Empty when all 900 are. */
export function suggestCode(slug: string, codes: Pick<PromoCode, "code">[], random: () => number = Math.random): string {
  const taken = new Set(codes.map((c) => c.code));
  const free = Array.from({ length: 900 }, (_, i) => `${slugPrefix(slug)}${i + 100}`).filter((code) => !taken.has(code));
  return free[Math.floor(random() * free.length)] ?? "";
}
