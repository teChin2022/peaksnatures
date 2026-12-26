import type { BookingStatus } from "@/types/database";
import { cartActionTargets } from "@/lib/booking-carts";
import { PENDING_STATUSES, type BookingTab } from "@/lib/booking-filters";
import { fmtDateStr, fmtStay } from "@/lib/format-date";
import { isGuestQuick, isQuickPending } from "@/lib/quick-booking";

export interface BookingRow {
  id: string;
  homestay_id: string;
  room_id: string | null;
  group_id: string | null;
  guest_name: string;
  guest_email: string;
  guest_phone: string;
  notes?: string | null;
  check_in: string;
  check_out: string;
  num_guests: number;
  total_price: number;
  discount_amount: number | null;
  amount_paid: number;
  payment_type: string;
  status: BookingStatus;
  easyslip_verified: boolean;
  payment_slip_url: string | null;
  payment_slip_hash: string | null;
  guest_province: string | null;
  checked_in_at: string | null;
  checked_out_at: string | null;
  cancelled_by: string | null;
  cancel_reason: string | null;
  created_at: string;
  selected_options: { name: string; price: number }[] | null;
  booking_source: string | null;
  guest_pricing_label: string | null;
}

export interface DisplayBooking extends BookingRow {
  homestay_name: string;
  room_name: string;
}

export interface DateChangeRequestRow {
  id: string;
  booking_id: string;
  old_check_in: string;
  old_check_out: string;
  new_check_in: string;
  new_check_out: string;
  old_total_price: number;
  new_total_price: number;
  price_difference: number;
  status: string;
  requested_by: string;
  easyslip_verified: boolean;
  payment_slip_url: string | null;
  old_room_id: string | null;
  new_room_id: string | null;
  old_room_name: string | null;
  new_room_name: string | null;
}

export const STATUS_LABEL = {
  pending: "statusPending",
  verified: "statusVerified",
  confirmed: "statusConfirmed",
  rejected: "statusRejected",
  cancelled: "statusCancelled",
  completed: "statusCompleted",
} as const satisfies Record<BookingStatus, string>;

/** A cart goes by its group id, the one the guest's email and the host's LINE message show. */
export const cartId = (cart: { id: string; group_id: string | null }[]) => cart[0].group_id ?? cart[0].id;

/** True for a booking the host typed in; a guest's own has "guest", or nothing on old rows. */
export const isHostEntered = (b: { booking_source: string | null }) => !!b.booking_source && b.booking_source !== "guest";

/** What tells how a booking came in. */
export type BookingOrigin = Pick<BookingRow, "booking_source" | "easyslip_verified" | "payment_slip_hash" | "payment_slip_url">;

/**
 * How a booking came in: on the site with a slip, as a quick booking with the slip in chat, or typed in by the host.
 * A quick booking never has a slip's address; rows older than the slip hash (2026-02-14) may have the address alone.
 */
export function bookingType(b: BookingOrigin): "web" | "quick" | "recorded" {
  if (isHostEntered(b)) return "recorded";
  return isGuestQuick(b) && !b.payment_slip_url ? "quick" : "web";
}

/** A stay's dates, with the year only when it is not this one: "28–30 Dec", "31 Dec–2 Jan 2027". */
export function stayText(checkIn: string, checkOut: string, today: string, locale: string): string {
  const year = checkOut.slice(0, 4) === today.slice(0, 4) ? "" : ` ${fmtDateStr(checkOut, "yyyy", locale)}`;
  return fmtStay(checkIn, checkOut, locale) + year;
}

/** The house alone. Its total also holds its options, and its share of the cart's promo has been taken off. */
export function housePrice(b: Pick<BookingRow, "total_price" | "discount_amount" | "selected_options">): number {
  return b.total_price + (b.discount_amount ?? 0) - (b.selected_options ?? []).reduce((sum, o) => sum + o.price, 0);
}

type BadgeLabel = (typeof STATUS_LABEL)[BookingStatus] | "askedDateChange" | "badgeSlipInChat" | "stayOver" | "guestCheckedIn";

/**
 * The one thing a list row says about its booking: what waits for the host first, then where the stay is.
 * Null where the open tab already says it.
 */
export function rowBadge(
  cart: DisplayBooking[],
  tab: BookingTab,
  asksDateChange: boolean,
  now: Date,
): { tone: "amber" | "earth" | "brand" | undefined; status: BookingStatus; label: BadgeLabel } | null {
  const waiting = cart.find((b) => PENDING_STATUSES.includes(b.status));
  const live = cart.filter((b) => b.status === "confirmed");
  const { status } = waiting ?? live[0] ?? cart[0];
  const badge = (label: BadgeLabel, tone?: "amber" | "earth" | "brand") => ({ status, label, tone });

  if (asksDateChange) return badge("askedDateChange", "amber");
  if (waiting) return isQuickPending(waiting) ? badge("badgeSlipInChat", "amber") : badge(STATUS_LABEL[status]);
  if (live.length > 0) {
    if (cartActionTargets(cart, now).completable.length === live.length) return badge("stayOver", "earth");
    if (live.some((b) => b.checked_in_at)) return badge("guestCheckedIn", "brand");
    if (tab === "confirmed") return null;
  }
  return badge(STATUS_LABEL[status]);
}

/** How far a tab's total moves when these bookings take a new status. */
export function countShift(before: BookingStatus[], after: BookingStatus): { pending: number; confirmed: number } {
  const shift = (inTab: (status: BookingStatus) => boolean) =>
    before.reduce((sum, was) => sum + Number(inTab(after)) - Number(inTab(was)), 0);
  return { pending: shift((s) => PENDING_STATUSES.includes(s)), confirmed: shift((s) => s === "confirmed") };
}
