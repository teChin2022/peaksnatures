import { EventType } from "@/lib/history-event-types";

/** What the Team page lists: everything a staff login can change. Signing in and out are left out. */
export const STAFF_EVENTS = [
  EventType.BOOKING_CONFIRMED, EventType.BOOKING_CANCELLED, EventType.BALANCE_PAID, EventType.CHECKIN, EventType.CHECKOUT,
  EventType.BOOKING_DATE_CHANGE_APPROVED, EventType.BOOKING_DATE_CHANGE_REJECTED,
  EventType.BOOKING_ATTACHMENT_ADDED, EventType.BOOKING_ATTACHMENT_REMOVED,
  EventType.BLOCKED_DATE_ADDED, EventType.BLOCKED_DATE_REMOVED,
  EventType.PROPERTY_CREATED, EventType.PROPERTY_UPDATED,
  EventType.ROOM_CREATED, EventType.ROOM_UPDATED, EventType.ROOM_DELETED, EventType.PRICE_UPDATED,
  EventType.PROMO_CODE_CREATED, EventType.PROMO_CODE_UPDATED, EventType.PROMO_CODE_DELETED,
] as const;

export interface StaffPerson {
  /** The login's auth user id: what the log keeps. */
  id: string;
  name: string;
  removed: boolean;
}

export interface StaffAction {
  id: string;
  at: string;
  /** A StaffPerson's id. */
  by: string;
  event: (typeof STAFF_EVENTS)[number];
  /** The house it is about, for an entry about one. */
  house: string | null;
  /** As logged. Some of it is written by the staff's own browser, so read it as unknown. */
  data: Record<string, unknown>;
  /** Null once the booking is gone. */
  booking: { id: string; guest: string; check_in: string; check_out: string; houses: string[] } | null;
}

/** GET /api/host/staff/activity */
export interface ActivityPage {
  /** Current logins first, then the removed ones. Empty: this host never had staff. */
  people: StaffPerson[];
  /** Every house's name by id. */
  houses: Record<string, string>;
  actions: StaffAction[];
  more: boolean;
}
