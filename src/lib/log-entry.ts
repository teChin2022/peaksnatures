import { fmtNetTHB } from "@/lib/format-currency";
import { EventType, eventLabel, fieldLabel } from "@/lib/history-event-types";

/*
 * One history_logs entry in words, for the admin Logs page (English-only).
 * `data` is whatever the event stored, and some events are written from the host's
 * browser, so every reader here takes any type and says nothing rather than break.
 */

type Data = Record<string, unknown>;

export interface LogEntry {
  event_type: string;
  /** The guest or house it is about, when its row still exists. */
  subject: string | null;
  data: Data | null;
}

const isRecord = (v: unknown): v is Data => typeof v === "object" && v !== null && !Array.isArray(v);
const isEmpty = (v: unknown) => v === null || v === undefined || v === "";

// ============================================================
// Values
// ============================================================

/** Why a sign-in or a payment was refused, as stored by those two events (any other reason was typed by a person). */
const REASONS: Partial<Record<string, string>> = {
  invalid_code: "Wrong code",
  code_expired: "Code expired",
  duplicate: "Slip already used",
  slip_too_old: "Slip too old",
  amount_mismatch: "Amount does not match",
  already_paid: "Already paid",
  already_active: "Plan already active",
  wallet_below_zero: "Wallet below zero",
  unpaid_invoice: "Older invoice unpaid",
  db_error: "System error",
};

const reason = ({ event_type, data }: LogEntry) => {
  const typed = text(data?.reason);
  const coded = event_type === EventType.FAILED_LOGIN || event_type === EventType.PLATFORM_PAYMENT_REJECTED || event_type === EventType.PLATFORM_PAYMENT_STOPPED;
  return coded ? (REASONS[typed] ?? typed) : typed;
};

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const CODE = /^[a-z]+(?:_[a-z]+)*$/;
/** Keys whose values are codes ("fixed_rate"); a name such as set_by "super_admin" stays as written. */
const CODE_KEY = /(?:^|_)(?:type|status|source|kind|mode|method|action|plan|operation|fields_updated)$/;
const PCT_KEY = /_pct(?:_override)?$/;
const MONEY_KEY = /(?:^|_)(?:amount|amount_paid|price|total_price|balance|difference|commission_base|threshold|surcharge|price_per_night|fixed_rate_override)$/;
/** A host's own rate, when there is none. */
const PLATFORM_RATE = "Platform rate";

// Built-in Intl, so client pages can use this file. Times read in Bangkok, like every admin time.
const timeFmt = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Bangkok", month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
const dayFmt = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
const shortDayFmt = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" });

const isDay = (v: unknown): v is string => typeof v === "string" && ISO_DAY.test(v) && !Number.isNaN(Date.parse(v));
const text = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
/** DECIMAL columns may arrive as strings. */
const number = (v: unknown) => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};
const baht = (v: unknown) => {
  const n = number(v);
  return n === null ? "" : fmtNetTHB(n);
};
const signedBaht = (v: unknown) => ((number(v) ?? 0) > 0 ? `+${baht(v)}` : number(v) === 0 ? "" : baht(v));

/** One value for people: Yes / No, money and percentages with their sign, dates as dates, codes as words. */
function fieldValue(v: unknown, key = ""): string {
  if (isEmpty(v)) return key.endsWith("_override") ? PLATFORM_RATE : "—";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (Array.isArray(v)) return v.map((x) => fieldValue(x, key)).join(", ");
  if (isRecord(v)) return Object.entries(v).map(([k, x]) => `${fieldLabel(k)}: ${fieldValue(x, k)}`).join(", ");
  if (PCT_KEY.test(key) && number(v) !== null) return `${number(v)}%`;
  if (MONEY_KEY.test(key) && number(v) !== null) return key === "price_difference" ? signedBaht(v) || baht(v) : baht(v);
  const s = String(v);
  if (ISO_TIME.test(s) && !Number.isNaN(Date.parse(s))) return timeFmt.format(new Date(s));
  if (isDay(s)) return dayFmt.format(new Date(s));
  if (CODE_KEY.test(key) && CODE.test(s)) return fieldLabel(s);
  return s;
}

// ============================================================
// Everything an entry stored
// ============================================================

export interface LogDetails {
  /** What was one thing and became another. */
  changes: { label: string; was: string; now: string }[];
  facts: { label: string; value: string }[];
}

/** Whole-value pairs ({ from, to }) and prefixed ones (old_check_in / new_check_in). */
const PAIRS: [string, string][] = [["from", "to"], ["previous", "new"], ["before", "after"]];
const PREFIXES: [string, string][] = [["old_", "new_"], ["previous_", "new_"], ["from_", "to_"]];
/** Ids and hashes that lead nowhere from this page. */
const HIDDEN = new Set(["request_id", "attachment_id", "group_id", "season_id", "special_id", "tier_id", "option_id", "slip_hash", "slip_path", "result_keys"]);

export function logDetails(entry: LogEntry): LogDetails {
  const d = entry.data ?? {};
  const changes: LogDetails["changes"] = [];
  const used = new Set<string>();
  const change = (key: string, was: unknown, now: unknown, label = fieldLabel(key)) => {
    if (JSON.stringify(was ?? null) === JSON.stringify(now ?? null)) return;
    changes.push({ label, was: fieldValue(was, key), now: fieldValue(now, key) });
  };

  for (const [a, b] of PAIRS) {
    if (!(a in d) || !(b in d)) continue;
    used.add(a).add(b);
    const [was, now] = [d[a], d[b]];
    if (isRecord(was) || isRecord(now)) {
      const w = isRecord(was) ? was : {};
      const n = isRecord(now) ? now : {};
      for (const k of new Set([...Object.keys(w), ...Object.keys(n)])) change(k, w[k], n[k]);
    } else {
      // Plans and statuses ("fixed_rate"), or a plain number.
      change("type", was, now, "Changed");
    }
  }
  for (const [a, b] of PREFIXES) {
    for (const key of Object.keys(d)) {
      const rest = key.slice(a.length);
      if (!key.startsWith(a) || !rest || !(b + rest in d)) continue;
      used.add(key).add(b + rest);
      change(rest, d[key], d[b + rest]);
    }
  }

  const facts = Object.entries(d)
    .filter(([k, v]) => !used.has(k) && !HIDDEN.has(k) && !isEmpty(v))
    .map(([k, v]) => ({ label: fieldLabel(k), value: k === "reason" ? reason(entry) : fieldValue(v, k) }));
  return { changes, facts };
}

// ============================================================
// The row: a title and one line
// ============================================================

/** The event, saying which way it went when the event name covers both. */
export function logTitle({ event_type, data }: LogEntry): string {
  if (event_type === EventType.PROPERTY_TOGGLED && typeof data?.new_is_active === "boolean") {
    return data.new_is_active ? "Homestay turned on" : "Homestay turned off";
  }
  if (event_type === EventType.HOST_VERIFIED && typeof data?.is_verified === "boolean") {
    return data.is_verified ? "Host verified" : "Host verification removed";
  }
  if (event_type === EventType.ROOM_UPDATED && typeof data?.is_active === "boolean") {
    return data.is_active ? "House opened" : "House closed";
  }
  if (event_type === EventType.PRICE_UPDATED && (data?.action === "created" || data?.action === "deleted")) {
    return data.action === "created" ? "Price added" : "Price deleted";
  }
  return eventLabel(event_type);
}

const line = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" · ");
const shortDay = (v: string) => shortDayFmt.format(new Date(v));
/** "Dec 28–30", or "Dec 31 – Jan 2" across two months. */
const stay = (from: unknown, to: unknown) =>
  !isDay(from) || !isDay(to)
    ? ""
    : from.slice(0, 7) === to.slice(0, 7)
      ? `${shortDay(from)}–${Number(to.slice(8))}`
      : `${shortDay(from)} – ${shortDay(to)}`;
/** Up to three dates by name; more as the first and last, with how many. */
const dates = (v: unknown) => {
  const days = (Array.isArray(v) ? v.filter(isDay) : []).sort();
  if (days.length <= 3) return days.map(shortDay).join(", ");
  return `${shortDay(days[0])} – ${shortDay(days[days.length - 1])} (${days.length} dates)`;
};
/** The first change in full (or its name alone, when the values are long), and how many more there are. */
const changed = (entry: LogEntry) => {
  const [first, ...rest] = logDetails(entry).changes;
  if (!first) return "";
  const show = (v: string) => (v === PLATFORM_RATE ? "platform rate" : v);
  const pair = `${show(first.was)} → ${show(first.now)}`;
  const what = first.label === "Changed" ? pair : pair.length > 40 ? first.label : `${first.label}: ${pair}`;
  return rest.length ? `${what} and ${rest.length} more` : what;
};

/** What matters about the entry, on one line; empty when the title already says it all. */
export function logSummary(entry: LogEntry): string {
  const { event_type, subject } = entry;
  const d = entry.data ?? {};
  const guest = subject || text(d.guest_name) || text(d.booking);
  const house = subject || text(d.name) || text(d.room);
  const email = text(d.email);

  switch (event_type) {
    case EventType.BOOKING_CREATED:
    case EventType.BOOKING_CONFIRMED:
      return line(guest, stay(d.check_in, d.check_out), (number(d.room_count) ?? 0) > 1 && `${number(d.room_count)} houses`, baht(d.total_price));
    case EventType.BOOKING_CANCELLED:
    case EventType.BOOKING_REJECTED:
      return line(guest, reason(entry));
    case EventType.BALANCE_PAID:
      return line(guest, baht(d.new_amount_paid) && `Paid ${baht(d.new_amount_paid)} in full`, d.method === "cash" && "Cash");
    case EventType.CHECKIN:
    case EventType.CHECKOUT:
    case EventType.BOOKING_ATTACHMENT_ADDED:
    case EventType.BOOKING_ATTACHMENT_REMOVED:
      return guest;
    case EventType.BOOKING_DATE_CHANGE_REQUESTED:
    case EventType.BOOKING_DATE_CHANGE_APPROVED:
    case EventType.BOOKING_DATE_CHANGE_REJECTED: {
      const [was, now] = [stay(d.old_check_in, d.old_check_out), stay(d.new_check_in, d.new_check_out)];
      return line(guest, was && now && `${was} → ${now}`, signedBaht(d.price_difference), reason(entry));
    }
    case EventType.BOOKING_HOLD_RELEASED:
      return line(text(d.room), stay(d.check_in, d.check_out));
    case EventType.REVIEW_SUBMITTED:
      return line(guest, number(d.rating) !== null && `${number(d.rating)} out of 5`);

    case EventType.PROPERTY_CREATED:
    case EventType.PROPERTY_UPDATED:
    case EventType.PROPERTY_TOGGLED:
      return "";
    case EventType.ROOM_CREATED:
    case EventType.ROOM_UPDATED:
    case EventType.ROOM_DELETED:
    case EventType.PRICE_UPDATED: {
      const targets = Array.isArray(d.target_rooms) ? d.target_rooms.map(text) : [];
      if (typeof d.copied_section === "string") {
        return line(subject, `Copied ${fieldLabel(d.copied_section).toLowerCase()} to ${targets.join(", ") || "other houses"}`);
      }
      // A price's data.name is the season or rule, not the house.
      const rule = event_type === EventType.PRICE_UPDATED && subject ? text(d.name) : "";
      return line(house, rule !== house && rule, baht(d.price_per_night) && `${baht(d.price_per_night)} a night`, baht(d.surcharge) && `+${baht(d.surcharge)}`, baht(d.price));
    }
    case EventType.PROMO_CODE_CREATED:
    case EventType.PROMO_CODE_UPDATED:
    case EventType.PROMO_CODE_DELETED:
      return line(text(d.code), typeof d.enabled === "boolean" && (d.enabled ? "Turned on" : "Turned off"));
    case EventType.BLOCKED_DATE_ADDED:
    case EventType.BLOCKED_DATE_REMOVED:
      return line(text(d.room) || "All houses", dates(d.dates), reason(entry));

    case EventType.COMMISSION_DEDUCTED:
      return line(guest, baht(d.commission_amount) && `${baht(d.commission_amount)}, ${number(d.commission_pct) ?? "?"}% of ${baht(d.commission_base)}`);
    case EventType.COMMISSION_REFUNDED:
      return line(guest, baht(d.refund_amount));
    case EventType.WALLET_TOPUP:
      return line(baht(d.amount), baht(d.new_balance) && `Balance now ${baht(d.new_balance)}`);
    case EventType.WALLET_ADJUSTMENT:
      return line(signedBaht(d.amount), reason(entry));
    case EventType.WALLET_LOW_BALANCE:
      return baht(d.wallet_balance) && `Balance ${baht(d.wallet_balance)}`;
    case EventType.INVOICE_CREATED:
    case EventType.INVOICE_PAID:
    case EventType.INVOICE_CANCELLED:
      return line(baht(d.amount), stay(d.period_start, d.period_end));
    case EventType.INVOICE_OVERDUE:
      return "";
    case EventType.PLAN_CHANGED: {
      const term = number(d.term_months);
      return line(changed({ ...entry, data: { from: d.from, to: d.to } }) || (isEmpty(d.plan_type) ? "" : fieldValue(d.plan_type, "plan_type")), term !== null && `${term} ${term === 1 ? "month" : "months"}`);
    }
    case EventType.PLAN_SWITCH_SCHEDULED:
      return isEmpty(d.cancelled_plan) ? "" : `Cancelled the switch to ${fieldValue(d.cancelled_plan, "cancelled_plan")}`;
    case EventType.PLAN_EXPIRED:
      return "The free plan ended";
    case EventType.RATE_OVERRIDE_CHANGED:
    case EventType.BILLING_CONFIG_UPDATED:
      return changed(entry);
    case EventType.PLATFORM_PAYMENT_REJECTED:
      return d.reason === "amount_mismatch" && baht(d.slip_amount) && baht(d.expected_amount)
        ? `Sent ${baht(d.slip_amount)}, expected ${baht(d.expected_amount)}`
        : line(baht(d.slip_amount), reason(entry));
    case EventType.PLATFORM_PAYMENT_STOPPED:
      return reason(entry);
    case EventType.PLATFORM_PAYMENT_SETTLED:
      return text(d.note);
    case EventType.PLATFORM_PAYMENT_UNSETTLED:
      return text(d.previous_note);
    case EventType.BILLING_RETRY_EXHAUSTED:
      return line(guest, `${d.operation === "refund_commission" ? "Commission refund" : "Commission"}, ${number(d.attempts) ?? "?"} tries`);
    case EventType.BILLING_RUN_FINISHED:
      return "";
    case EventType.BILLING_RUN_FAILED:
      return text(d.error);

    case EventType.HOST_APPROVED:
      return text(d.host_email);
    case EventType.HOST_REJECTED:
      // Rejecting deletes the host, so nothing else on the row can name them.
      return line(text(d.host_name), text(d.host_email));
    case EventType.HOST_VERIFIED:
    case EventType.GUEST_AI_REQUESTED:
    case EventType.GUEST_AI_APPROVED:
    case EventType.GUEST_AI_REJECTED:
    case EventType.GUEST_AI_SUSPENDED:
    case EventType.GUEST_AI_RESUMED:
      return "";
    case EventType.HOST_LOGIN:
      return line(email, d.otpSkipped === true && "Without a code");
    case EventType.FAILED_LOGIN:
      return line(reason(entry), email);
    case EventType.ADMIN_ACCESS_DENIED:
      return line("Signed in, but not an admin", text(d.user));
    case EventType.PROFILE_UPDATED:
      return Array.isArray(d.fields_updated) ? fieldValue(d.fields_updated, "fields_updated") : "";
    case EventType.STAFF_ADDED:
    case EventType.STAFF_REMOVED:
    case EventType.STAFF_PASSWORD_RESET:
      return text(d.staff_email);
    case EventType.GUEST_AI_CAP_CHANGED:
      return changed(entry) && `${changed(entry)} replies a day`;
    default:
      // HOST_REGISTERED, HOST_LOGOUT, ADMIN_LOGIN, PASSWORD_CHANGED; then any event not known here.
      return email || line(changed(entry), ...logDetails(entry).facts.slice(0, 3).map((f) => `${f.label}: ${f.value}`));
  }
}
