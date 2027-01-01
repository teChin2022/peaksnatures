// Import-free on purpose: client components (the admin Logs page, StatusBadge) read it.

// ============================================================
// Event type constants
// ============================================================
export const EventType = {
  // Booking lifecycle
  BOOKING_CREATED: "BOOKING_CREATED",
  BOOKING_CONFIRMED: "BOOKING_CONFIRMED",
  BOOKING_CANCELLED: "BOOKING_CANCELLED",
  BOOKING_REJECTED: "BOOKING_REJECTED",
  BALANCE_PAID: "BALANCE_PAID",
  CHECKIN: "CHECKIN",
  CHECKOUT: "CHECKOUT",
  BOOKING_ATTACHMENT_ADDED: "BOOKING_ATTACHMENT_ADDED",
  BOOKING_ATTACHMENT_REMOVED: "BOOKING_ATTACHMENT_REMOVED",

  // Property management
  PROPERTY_CREATED: "PROPERTY_CREATED",
  PROPERTY_UPDATED: "PROPERTY_UPDATED",
  PROPERTY_TOGGLED: "PROPERTY_TOGGLED",

  // Room management
  ROOM_CREATED: "ROOM_CREATED",
  ROOM_UPDATED: "ROOM_UPDATED",
  ROOM_DELETED: "ROOM_DELETED",
  PRICE_UPDATED: "PRICE_UPDATED",

  // Promo codes
  PROMO_CODE_CREATED: "PROMO_CODE_CREATED",
  PROMO_CODE_UPDATED: "PROMO_CODE_UPDATED",
  PROMO_CODE_DELETED: "PROMO_CODE_DELETED",

  // Host lifecycle
  HOST_REGISTERED: "HOST_REGISTERED",
  HOST_APPROVED: "HOST_APPROVED",
  HOST_REJECTED: "HOST_REJECTED",
  HOST_LOGIN: "HOST_LOGIN",
  HOST_LOGOUT: "HOST_LOGOUT",
  FAILED_LOGIN: "FAILED_LOGIN",
  PROFILE_UPDATED: "PROFILE_UPDATED",

  // Blocked dates
  BLOCKED_DATE_ADDED: "BLOCKED_DATE_ADDED",
  BLOCKED_DATE_REMOVED: "BLOCKED_DATE_REMOVED",

  // Reviews
  REVIEW_SUBMITTED: "REVIEW_SUBMITTED",

  // Admin
  PASSWORD_CHANGED: "PASSWORD_CHANGED",
  ADMIN_LOGIN: "ADMIN_LOGIN",
  // A signed-in account that is not in platform_admins reached the admin gate.
  ADMIN_ACCESS_DENIED: "ADMIN_ACCESS_DENIED",
  HOST_VERIFIED: "HOST_VERIFIED",
  BOOKING_HOLD_RELEASED: "BOOKING_HOLD_RELEASED",
  BILLING_CONFIG_UPDATED: "BILLING_CONFIG_UPDATED",

  // Host staff logins (migration 081)
  STAFF_ADDED: "STAFF_ADDED",
  STAFF_PASSWORD_RESET: "STAFF_PASSWORD_RESET",
  STAFF_REMOVED: "STAFF_REMOVED",

  // Date change
  BOOKING_DATE_CHANGE_REQUESTED: "BOOKING_DATE_CHANGE_REQUESTED",
  BOOKING_DATE_CHANGE_APPROVED: "BOOKING_DATE_CHANGE_APPROVED",
  BOOKING_DATE_CHANGE_REJECTED: "BOOKING_DATE_CHANGE_REJECTED",

  // Billing & Plans
  COMMISSION_DEDUCTED: "COMMISSION_DEDUCTED",
  COMMISSION_REFUNDED: "COMMISSION_REFUNDED",
  WALLET_TOPUP: "WALLET_TOPUP",
  WALLET_ADJUSTMENT: "WALLET_ADJUSTMENT",
  WALLET_LOW_BALANCE: "WALLET_LOW_BALANCE",
  INVOICE_CREATED: "INVOICE_CREATED",
  INVOICE_PAID: "INVOICE_PAID",
  INVOICE_OVERDUE: "INVOICE_OVERDUE",
  INVOICE_CANCELLED: "INVOICE_CANCELLED",
  PLAN_CHANGED: "PLAN_CHANGED",
  PLAN_SWITCH_SCHEDULED: "PLAN_SWITCH_SCHEDULED",
  PLAN_EXPIRED: "PLAN_EXPIRED",
  RATE_OVERRIDE_CHANGED: "RATE_OVERRIDE_CHANGED",
  BILLING_RETRY_EXHAUSTED: "BILLING_RETRY_EXHAUSTED",
  // The daily billing cron's result; read back by src/lib/cron-health.ts.
  BILLING_RUN_FINISHED: "cron_billing_success",
  BILLING_RUN_FAILED: "cron_billing_failure",
  // A slip EasySlip verified that we then refused — real money with no row.
  PLATFORM_PAYMENT_REJECTED: "PLATFORM_PAYMENT_REJECTED",
  // A plan payment refused before the slip was checked: the same slip still works.
  PLATFORM_PAYMENT_STOPPED: "PLATFORM_PAYMENT_STOPPED",
  // An admin marked a rejected payment settled by hand (082), or undid that.
  PLATFORM_PAYMENT_SETTLED: "PLATFORM_PAYMENT_SETTLED",
  PLATFORM_PAYMENT_UNSETTLED: "PLATFORM_PAYMENT_UNSETTLED",

  // Guest AI assistant (migration 084)
  GUEST_AI_REQUESTED: "GUEST_AI_REQUESTED",
  GUEST_AI_APPROVED: "GUEST_AI_APPROVED",
  GUEST_AI_REJECTED: "GUEST_AI_REJECTED",
  GUEST_AI_SUSPENDED: "GUEST_AI_SUSPENDED",
  GUEST_AI_RESUMED: "GUEST_AI_RESUMED",
  GUEST_AI_CAP_CHANGED: "GUEST_AI_CAP_CHANGED",
  GUEST_AI_SETTINGS_CHANGED: "GUEST_AI_SETTINGS_CHANGED",
  // The platform kill switch or daily cap (migration 085).
  GUEST_AI_PLATFORM_CHANGED: "GUEST_AI_PLATFORM_CHANGED",
} as const;

export type EventTypeValue = (typeof EventType)[keyof typeof EventType];

// ============================================================
// Topics of the admin Logs page
// ============================================================

/** Every event under one topic, in the order the Event filter lists them (a test keeps the list complete). */
export const TOPIC_EVENTS = {
  bookings: [
    EventType.BOOKING_CREATED, EventType.BOOKING_CONFIRMED, EventType.BOOKING_CANCELLED, EventType.BOOKING_REJECTED,
    EventType.BALANCE_PAID, EventType.CHECKIN, EventType.CHECKOUT,
    EventType.BOOKING_DATE_CHANGE_REQUESTED, EventType.BOOKING_DATE_CHANGE_APPROVED, EventType.BOOKING_DATE_CHANGE_REJECTED,
    EventType.BOOKING_ATTACHMENT_ADDED, EventType.BOOKING_ATTACHMENT_REMOVED, EventType.BOOKING_HOLD_RELEASED,
    EventType.REVIEW_SUBMITTED,
  ],
  homestays: [
    EventType.PROPERTY_CREATED, EventType.PROPERTY_UPDATED, EventType.PROPERTY_TOGGLED,
    EventType.ROOM_CREATED, EventType.ROOM_UPDATED, EventType.ROOM_DELETED, EventType.PRICE_UPDATED,
    EventType.BLOCKED_DATE_ADDED, EventType.BLOCKED_DATE_REMOVED,
    EventType.PROMO_CODE_CREATED, EventType.PROMO_CODE_UPDATED, EventType.PROMO_CODE_DELETED,
  ],
  money: [
    EventType.COMMISSION_DEDUCTED, EventType.COMMISSION_REFUNDED,
    EventType.WALLET_TOPUP, EventType.WALLET_ADJUSTMENT, EventType.WALLET_LOW_BALANCE,
    EventType.INVOICE_CREATED, EventType.INVOICE_PAID, EventType.INVOICE_OVERDUE, EventType.INVOICE_CANCELLED,
    EventType.PLAN_CHANGED, EventType.PLAN_SWITCH_SCHEDULED, EventType.PLAN_EXPIRED,
    EventType.RATE_OVERRIDE_CHANGED, EventType.BILLING_CONFIG_UPDATED,
    EventType.PLATFORM_PAYMENT_STOPPED, EventType.PLATFORM_PAYMENT_REJECTED, EventType.PLATFORM_PAYMENT_SETTLED, EventType.PLATFORM_PAYMENT_UNSETTLED,
    EventType.BILLING_RETRY_EXHAUSTED, EventType.BILLING_RUN_FAILED, EventType.BILLING_RUN_FINISHED,
  ],
  accounts: [
    EventType.HOST_REGISTERED, EventType.HOST_APPROVED, EventType.HOST_REJECTED, EventType.HOST_VERIFIED,
    EventType.HOST_LOGIN, EventType.HOST_LOGOUT, EventType.ADMIN_LOGIN, EventType.FAILED_LOGIN, EventType.ADMIN_ACCESS_DENIED,
    EventType.PROFILE_UPDATED, EventType.PASSWORD_CHANGED,
    EventType.STAFF_ADDED, EventType.STAFF_PASSWORD_RESET, EventType.STAFF_REMOVED,
    EventType.GUEST_AI_REQUESTED, EventType.GUEST_AI_APPROVED, EventType.GUEST_AI_REJECTED, EventType.GUEST_AI_SUSPENDED,
    EventType.GUEST_AI_RESUMED, EventType.GUEST_AI_CAP_CHANGED, EventType.GUEST_AI_SETTINGS_CHANGED, EventType.GUEST_AI_PLATFORM_CHANGED,
  ],
} as const satisfies Record<string, readonly EventTypeValue[]>;

/** Something went wrong, or someone was kept out: red on the Logs page. */
export const PROBLEM_EVENTS: readonly string[] = [
  EventType.FAILED_LOGIN, EventType.ADMIN_ACCESS_DENIED,
  EventType.PLATFORM_PAYMENT_STOPPED, EventType.PLATFORM_PAYMENT_REJECTED, EventType.BILLING_RETRY_EXHAUSTED, EventType.BILLING_RUN_FAILED,
];

export const LOG_TOPICS = ["problems", "bookings", "homestays", "money", "accounts"] as const;
export type LogTopic = (typeof LOG_TOPICS)[number];

export function topicEvents(topic: LogTopic): readonly string[] {
  return topic === "problems" ? PROBLEM_EVENTS : TOPIC_EVENTS[topic];
}

// ============================================================
// Readable labels (admin is English-only)
// ============================================================

/** Words that read wrong when an enum is just lower-cased: user-facing copy says House and Homestay. */
const WORD_LABELS: Record<string, string> = {
  room: "house",
  rooms: "houses",
  property: "homestay",
  checkin: "check-in",
  checkout: "check-out",
  topup: "top-up",
  id: "ID",
  ip: "IP",
  otp: "OTP",
  ai: "AI",
  url: "URL",
  pct: "%",
};

/** Events whose plain reading would mislead, or says less than it could. */
const EVENT_LABELS: Partial<Record<string, string>> = {
  HOST_VERIFIED: "Host verification changed",
  PROPERTY_TOGGLED: "Homestay turned on or off",
  PLATFORM_PAYMENT_STOPPED: "Plan payment stopped",
  PLATFORM_PAYMENT_REJECTED: "Payment refused",
  PLATFORM_PAYMENT_SETTLED: "Refused payment settled",
  PLATFORM_PAYMENT_UNSETTLED: "Refused payment reopened",
  BOOKING_DATE_CHANGE_REQUESTED: "Date change requested",
  BOOKING_DATE_CHANGE_APPROVED: "Date change approved",
  BOOKING_DATE_CHANGE_REJECTED: "Date change rejected",
  BLOCKED_DATE_ADDED: "Dates blocked",
  BLOCKED_DATE_REMOVED: "Dates unblocked",
  RATE_OVERRIDE_CHANGED: "Host's rates changed",
  BILLING_CONFIG_UPDATED: "Platform billing changed",
  BILLING_RETRY_EXHAUSTED: "Billing retry failed",
  cron_billing_success: "Billing run finished",
  cron_billing_failure: "Billing run failed",
  STAFF_ADDED: "Staff login added",
  STAFF_REMOVED: "Staff login removed",
};

/** Metadata keys whose plain reading would mislead, or that a person would not know. */
const FIELD_LABELS: Partial<Record<string, string>> = {
  commission_pct: "Commission",
  commission_pct_override: "Commission",
  quick_commission_pct: "Quick booking commission",
  quick_commission_pct_override: "Quick booking commission",
  fixed_rate_amount: "Monthly price",
  fixed_rate_override: "Monthly price",
  fixed_rate_term_tiers: "Monthly plan discounts",
  discount_pct: "Discount",
  commission_amount: "Taken",
  refund_amount: "Returned",
  new_balance: "Wallet after",
  expected_amount: "Expected",
  slip_amount: "On the slip",
  trans_ref: "Bank reference",
  guest_name: "Guest",
  total_price: "Total",
  check_in: "Check-in",
  check_out: "Check-out",
  attempts: "Tries",
  operation: "Action",
  is_active: "Shown to guests",
  is_verified: "Verified",
  is_first_of_month: "First of the month",
};

function humanize(raw: string): string {
  const words = raw.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[_\s]+/).filter(Boolean).map((w) => WORD_LABELS[w] ?? w);
  const text = words.join(" ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "HOST_LOGOUT" → "Host logout". Unknown events still read as words, never as the raw code. */
export function eventLabel(eventType: string): string {
  return EVENT_LABELS[eventType] ?? humanize(eventType);
}

/** A metadata key for people: "room_id" → "House ID". */
export function fieldLabel(key: string): string {
  return FIELD_LABELS[key] ?? humanize(key);
}
