import { digitsOf, isBankAccount, isHostPhone, isPin, isPromptpayId } from "@/lib/host-details";
import { isValidEmail, PASSWORD_RE } from "@/lib/utils";

// What the host's profile page is made of. The page saves one topic at a time.

export type Topic = "who" | "contact" | "payout" | "alerts" | "otp" | "password" | "pin" | "delete";

export const TOPIC_GROUPS = [
  { label: "groupContact", topics: ["who", "contact", "payout"] },
  { label: "groupSafety", topics: ["alerts", "otp", "password", "pin"] },
  { label: null, topics: ["delete"] },
] as const satisfies readonly { label: string | null; topics: readonly Topic[] }[];

/** Opened with the PIN, once per visit. */
export const PROTECTED: readonly Topic[] = ["contact", "payout", "otp"];

/** What GET /api/host/profile says about an owner. */
export interface Profile {
  id: string;
  name: string;
  avatar_url: string | null;
  line_user_id: string | null;
  line_token_tail: string | null;
  notification_preference: "sms" | "line";
  payment_display: "qr" | "bank";
  bank_name: string | null;
  bank_account_number: string | null;
  bank_account_name: string | null;
  require_otp: boolean;
  hasPinSet: boolean;
  masked: { email: string; phone: string; promptpay_id: string };
}

/** The full values behind the PIN, with the PIN that opened them: each save sends it again. */
export interface Unlocked {
  pin: string;
  email: string;
  phone: string;
  promptpay_id: string;
}

export interface Draft {
  name: string;
  avatar: string | null;
  phone: string;
  email: string;
  way: "qr" | "bank";
  promptpay: string;
  bank: string;
  account: string;
  holder: string;
  channel: "sms" | "line";
  lineId: string;
  /** A new token. Blank keeps the saved one, which only shows its last four characters. */
  token: string;
  otp: boolean;
  current: string;
  next: string;
  again: string;
  word: string;
  pin: string;
}

export function draftFrom(p: Profile, unlocked: Unlocked | null): Draft {
  return {
    name: p.name,
    avatar: p.avatar_url,
    phone: unlocked?.phone ?? "",
    email: unlocked?.email ?? "",
    way: p.payment_display,
    promptpay: unlocked?.promptpay_id ?? "",
    bank: p.bank_name ?? "",
    account: p.bank_account_number ?? "",
    holder: p.bank_account_name ?? "",
    channel: p.notification_preference,
    lineId: p.line_user_id ?? "",
    token: "",
    otp: p.require_otp,
    current: "", next: "", again: "", word: "", pin: "",
  };
}

/** Guests get the bank account only when all of it is there; else they get the PromptPay code (booking-section.tsx). */
export const paidByBank = (p: Profile) => p.payment_display === "bank" && !!p.bank_name && !!p.bank_account_number && !!p.bank_account_name;
export const canBePaid = (p: Profile) => paidByBank(p) || p.masked.promptpay_id !== "";
export const lineReady = (p: Profile) => !!p.line_user_id && !!p.line_token_tail;

export const bankLabel = (bank: string) => (bank.startsWith("ธ.") ? bank : `ธ.${bank}`);
export const lastDigits = (account: string) => digitsOf(account).slice(-3);

/** A first PIN, or a new one: the same two boxes. */
export const newPinErrors = (d: Draft) => ({
  ...(!isPin(d.next) && { next: "errorNewPin" }),
  ...(d.next !== d.again && { again: "errorPinMismatch" }),
}) as const;

/** Message keys for what cannot be saved yet, by field. */
export function errorsIn(topic: Topic, d: Draft, p: Profile) {
  switch (topic) {
    case "who":
      return { ...(!d.name.trim() && { name: "errorName" }) } as const;
    case "contact":
      return { ...(!isHostPhone(d.phone) && { phone: "errorPhone" }), ...(!isValidEmail(d.email) && { email: "errorEmail" }) } as const;
    case "payout":
      if (d.way === "qr") return { ...(!isPromptpayId(d.promptpay) && { promptpay: "errorPromptpay" }) } as const;
      return { ...(!d.bank && { bank: "errorBank" }), ...(!isBankAccount(d.account) && { account: "errorAccount" }), ...(!d.holder.trim() && { holder: "errorHolder" }) } as const;
    case "alerts":
      if (d.channel === "sms") return {};
      // LINE user ids: U and 32 hex characters. Hosts paste the @id friends add them by.
      return { ...(!/^U[0-9a-f]{32}$/i.test(d.lineId.trim()) && { lineId: "errorLineId" }), ...(!p.line_token_tail && !d.token.trim() && { token: "errorLineToken" }) } as const;
    case "password":
      return { ...(!d.current && { current: "errorCurrentPassword" }), ...(!PASSWORD_RE.test(d.next) && { next: "errorPasswordRule" }), ...(d.next !== d.again && { again: "errorPasswordMismatch" }) } as const;
    case "pin":
      return { ...(!d.current && { current: "errorPinRequired" }), ...newPinErrors(d) } as const;
    default:
      return {};
  }
}
