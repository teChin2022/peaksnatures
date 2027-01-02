import type { BillingData } from "./plan-view";

export interface Billing {
  data: BillingData;
  /** Guests are refused because the wallet stayed at ฿0 or less. */
  walletClosed: boolean;
}

/** Null: it could not be read. */
export async function readJson(url: string) {
  const res = await fetch(url).catch(() => null);
  return res?.ok ? res.json().catch(() => null) : null;
}

/** Null: it could not be read. */
export async function readBilling(): Promise<Billing | null> {
  const data = (await readJson("/api/host/billing")) as BillingData | null;
  if (!data) return null;
  // The booking routes' own answer, so the page never says closed when they are not.
  const profile = data.plan_type === "commission" && data.wallet_balance <= 0 ? await readJson("/api/host/profile") : null;
  return { data, walletClosed: profile?.bookingBlocked === true };
}
