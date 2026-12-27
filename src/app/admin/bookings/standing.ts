import { bookingType, isHostEntered, type BookingOrigin } from "@/app/dashboard/bookings/bookings";
import { billingTodayStr } from "@/lib/billing-dates";
import { PENDING_STATUSES } from "@/lib/booking-filters";
import { fmtTHB } from "@/lib/format-currency";
import type { BookingStatus } from "@/types/database";
import { dayOf, shortDay, sinceWhen, stay } from "../dates";
import type { Standing } from "../standing";

/** How a booking reads to an admin: where it stands and why, its money, and what waits on the host. */
export interface StandingBooking {
  status: BookingStatus;
  guest_name: string;
  check_in: string;
  check_out: string;
  created_at: string;
  checked_in_at: string | null;
  checked_out_at: string | null;
  cancelled_by: string | null;
  cancelled_at: string | null;
}

/** Only the host can move it on. Nothing writes "verified" any more; old rows may still hold it. */
export const isWaiting = (b: { status: BookingStatus }) => PENDING_STATUSES.includes(b.status);
/** Called off, by anyone. "rejected" is an old status too. */
export const isOff = (b: { status: BookingStatus }) => b.status === "cancelled" || b.status === "rejected";

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
export const nightsOf = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** `askedAt`: when the guest asked for other dates, if the host has not answered. */
export function bookingStanding(b: StandingBooking, askedAt?: string): Standing {
  const today = billingTodayStr();
  if (isWaiting(b)) {
    if (b.check_in < today) return { tone: "bad", title: "Never confirmed", note: `Stay began ${shortDay(b.check_in)}` };
    if (b.check_in === today) return { tone: "bad", title: "Waiting for host", note: "Stay begins today" };
    return { tone: "warn", title: "Waiting for host", note: `Since ${sinceWhen(b.created_at)}` };
  }
  if (isOff(b)) {
    // The routes write the guest's own name when the guest cancels, and the host's when the host does.
    const by = b.cancelled_by && (b.cancelled_by === b.guest_name ? "By the guest" : "By the host");
    const note = [by, b.cancelled_at && shortDay(dayOf(b.cancelled_at))].filter(Boolean).join(", ");
    return { tone: "off", title: b.status === "rejected" ? "Rejected" : "Cancelled", note };
  }
  if (b.status === "completed") {
    return { tone: "", title: "Completed", note: b.checked_out_at ? `Checked out ${shortDay(dayOf(b.checked_out_at))}` : `Stay ended ${shortDay(b.check_out)}` };
  }
  if (askedAt) return { tone: "warn", title: "Date change waiting", note: `Asked ${shortDay(dayOf(askedAt))}` };
  if (b.check_out < today) return { tone: "", title: "Stay over", note: "Not checked out" };
  if (b.checked_in_at) return { tone: "ok", title: "Staying now", note: `Checked in ${sinceWhen(b.checked_in_at)}` };
  return { tone: "", title: "Confirmed", note: `Booked ${sinceWhen(b.created_at)}` };
}

/** What the total's small line says. `short`: some of it is still owed, which a phone row shows too. */
export function paidNote(b: { status: BookingStatus; total_price: number; amount_paid: number }): { text: string; short: boolean } {
  // Until the host confirms, the amount is only what the guest says they sent.
  if (isWaiting(b)) return { text: "Not checked yet", short: false };
  if (b.amount_paid >= b.total_price) return { text: "Paid in full", short: false };
  return { text: b.amount_paid ? `${fmtTHB(b.amount_paid)} paid` : "Nothing paid", short: true };
}

/** The channels a host picks from (quick-booking-dialog), as "Recorded by the host" goes on. */
const CHANNELS: Record<string, string> = {
  booking_com: ", from Booking.com",
  agoda: ", from Agoda",
  airbnb: ", from Airbnb",
  trip_com: ", from Trip.com",
  walk_in: ", walk-in",
  phone: ", by phone",
};

/** How a booking came in, and how its payment was checked. */
export function bookingOrigin(b: BookingOrigin): { how: string; slip: string } {
  const type = bookingType(b);
  if (type === "recorded") return { how: `Recorded by the host${CHANNELS[b.booking_source ?? ""] ?? ""}`, slip: "" };
  if (type === "quick") return { how: "Quick booking on the website", slip: "Slip sent in the host’s chat" };
  return { how: "Booked on the website", slip: b.easyslip_verified ? "Slip checked by the system" : "Slip on file, not checked by the system" };
}

export interface DateChange {
  created_at: string;
  new_check_in: string;
  new_check_out: string;
  price_difference: number;
  /** The house asked for, when it is another one. */
  new_house: string | null;
}

/** What has to be said before anything else on a booking: something only the host can settle. */
export function bookingAlert(
  b: StandingBooking & BookingOrigin,
  { host, claimed, change }: { host: string; /** What the guest says they sent, for every house booked together. */ claimed: number; change: DateChange | null },
): { tone: "warn" | "bad"; title: string; text: string } | null {
  if (isWaiting(b)) {
    const today = billingTodayStr();
    const type = bookingType(b);
    const paid = `The guest says they paid ${fmtTHB(claimed)}`;
    const claim = isHostEntered(b) ? ""
      : b.check_in < today ? `${paid}. `
      : type === "quick" ? `${paid} and sent the slip in ${host}’s chat. `
      : `${paid}, but the system could not check the slip. `;
    const only = "Only the host can confirm or cancel it.";
    if (b.check_in < today) return { tone: "bad", title: `${host} never confirmed this booking`, text: `The stay began ${shortDay(b.check_in)}. ${claim}${only}` };
    const soon = b.check_in === today;
    return { tone: soon ? "bad" : "warn", title: `Waiting for ${host} to confirm`, text: `${soon ? "The stay begins today. " : ""}${claim}${only}` };
  }
  if (b.status !== "confirmed" || !change) return null;
  const { price_difference: diff, new_house: house } = change;
  const price = diff ? `for ${fmtTHB(Math.abs(diff))} ${diff > 0 ? "more" : "less"}` : "at the same price";
  return {
    tone: "warn",
    title: `${host} has not answered a date change`,
    text: `The guest asked on ${shortDay(dayOf(change.created_at))} to move to ${stay(change.new_check_in, change.new_check_out)}${house ? ` in ${house}` : ""}, ${price}. Only the host can approve it.`,
  };
}
