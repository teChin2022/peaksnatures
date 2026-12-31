import type { GuestAiStop, GuestAiUsage } from "@/lib/guest-ai/host-usage";
import type { HostAiSettings } from "@/types/database";

/** The host's own row, as /api/host/ai-admin returns it (HOST_AI_COLUMNS). */
export type GuestAiSettings = Omit<HostAiSettings, "decided_by" | "updated_at" | "wallet_low_notified_at">;
export type Ability = "can_answer" | "can_set_dates" | "can_suggest_houses" | "can_navigate";
export type Toggle = Ability | "enabled";
export type Patch = Partial<Pick<GuestAiSettings, Toggle | "instructions">>;

/** GET /api/host/ai-admin. */
export interface PageData {
  /** Null before the first request. */
  settings: GuestAiSettings | null;
  pricePerReply: number;
  usage: GuestAiUsage;
  /** Why guests get no answer although the assistant is on. */
  stop: GuestAiStop | null;
  walletAfter: number;
  walletFloor: number;
  /** Homestay topics it would answer from, still empty. */
  missing: ("faq" | "info")[];
  /** The booking page, while the homestay is open to guests. */
  slug: string | null;
  /** The host's public phone: the one long number an answer may carry. */
  phone: string | null;
}
