import { describe, expect, it } from "vitest";
import { EventType as E } from "./history-event-types";
import { logDetails, logSummary, logTitle } from "./log-entry";

const entry = (event_type: string, data: Record<string, unknown> | null = {}, subject: string | null = null) => ({ event_type, data, subject });
const details = (data: Record<string, unknown> | null, event_type = "ANY") => logDetails(entry(event_type, data));

describe("logTitle", () => {
  it("says which way a switch went", () => {
    expect(logTitle(entry(E.PROPERTY_TOGGLED, { previous_is_active: true, new_is_active: false }))).toBe("Homestay turned off");
    expect(logTitle(entry(E.PROPERTY_TOGGLED, { previous_is_active: false, new_is_active: true }))).toBe("Homestay turned on");
    expect(logTitle(entry(E.HOST_VERIFIED, { is_verified: false }))).toBe("Host verification removed");
  });

  it("says when a house was opened or closed, and when a price is new or gone", () => {
    expect(logTitle(entry(E.ROOM_UPDATED, { name: "Doi View", is_active: false }))).toBe("House closed");
    expect(logTitle(entry(E.ROOM_UPDATED, { name: "Doi View", section: "basic" }))).toBe("House updated");
    expect(logTitle(entry(E.PRICE_UPDATED, { action: "deleted" }))).toBe("Price deleted");
    expect(logTitle(entry(E.PRICE_UPDATED, {}))).toBe("Price updated");
  });

  it("falls back to the event's name when the entry does not say", () => {
    expect(logTitle(entry(E.PROPERTY_TOGGLED, null))).toBe("Homestay turned on or off");
  });
});

describe("logSummary", () => {
  // Payloads as each route's logEvent call stores them (ids already named by the API).
  it.each<[string, string, Record<string, unknown>, string | null, string]>([
    ["a booking", E.BOOKING_CONFIRMED, { guest_name: "Ploy", check_in: "2026-12-28", check_out: "2026-12-30", total_price: 4200, room: "Doi View" }, "Ploy", "Ploy · Dec 28–30 · ฿4,200"],
    ["a cart, whose id names no booking", E.BOOKING_CREATED, { guest_name: "Ton", room_count: 3, total_price: 9000 }, null, "Ton · 3 houses · ฿9,000"],
    ["a booking a host confirmed", E.BOOKING_CONFIRMED, { previous_status: "pending", new_status: "confirmed" }, "Ton", "Ton"],
    ["a stay across two months", E.BOOKING_HOLD_RELEASED, { room: "Doi View", check_in: "2026-12-31", check_out: "2027-01-02" }, null, "Doi View · Dec 31 – Jan 2"],
    ["a date change", E.BOOKING_DATE_CHANGE_APPROVED, { old_check_in: "2027-01-02", old_check_out: "2027-01-04", new_check_in: "2027-01-09", new_check_out: "2027-01-11", price_difference: 600 }, "Ton", "Ton · Jan 2–4 → Jan 9–11 · +฿600"],
    ["a cheaper date change", E.BOOKING_DATE_CHANGE_REQUESTED, { price_difference: -600 }, "Ton", "Ton · −฿600"],
    ["a review", E.REVIEW_SUBMITTED, { rating: 5, guest_name: "Kanya" }, null, "Kanya · 5 out of 5"],
    ["a season's price", E.PRICE_UPDATED, { action: "created", name: "New Year", price_per_night: 2400 }, "Doi View", "Doi View · New Year · ฿2,400 a night"],
    ["a service", E.PRICE_UPDATED, { section: "option", name: "BBQ", price: 300 }, "Doi View", "Doi View · BBQ · ฿300"],
    ["a promo code switched off", E.PROMO_CODE_UPDATED, { code: "NEWYEAR100", enabled: false }, null, "NEWYEAR100 · Turned off"],
    ["prices copied to other houses", E.PRICE_UPDATED, { copied_section: "seasons", target_rooms: ["Cabin 1", "Cabin 2"] }, "Doi View", "Doi View · Copied seasons to Cabin 1, Cabin 2"],
    ["a deleted house", E.ROOM_DELETED, { name: "Old Barn" }, null, "Old Barn"],
    ["a house deleted before its name was kept", E.ROOM_DELETED, {}, null, ""],
    ["a few blocked dates", E.BLOCKED_DATE_ADDED, { dates: ["2027-01-01", "2026-12-31"], reason: "Repairs", room: "Riverside" }, null, "Riverside · Dec 31, Jan 1 · Repairs"],
    ["many blocked dates, for every house", E.BLOCKED_DATE_ADDED, { dates: ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-09"], room_id: null }, null, "All houses · Dec 1 – Dec 9 (4 dates)"],
    ["commission", E.COMMISSION_DEDUCTED, { commission_amount: 210, commission_pct: 5, commission_base: 4200 }, "Ploy", "Ploy · ฿210, 5% of ฿4,200"],
    ["a wallet top-up", E.WALLET_TOPUP, { amount: 1000, new_balance: 1340, slip_hash: "x" }, null, "฿1,000 · Balance now ฿1,340"],
    ["money added to a wallet", E.WALLET_ADJUSTMENT, { amount: 300, reason: "Charged twice" }, null, "+฿300 · Charged twice"],
    ["money taken from a wallet", E.WALLET_ADJUSTMENT, { amount: -300 }, null, "−฿300"],
    ["an invoice taken back", E.INVOICE_CANCELLED, { amount: 9000, period_start: "2027-01-01", period_end: "2027-12-31", replaced_by: "commission" }, null, "฿9,000 · Jan 1 – Dec 31"],
    ["a plan change by the host", E.PLAN_CHANGED, { from: "commission", to: "fixed_rate", term_months: 3 }, null, "Commission → Fixed rate · 3 months"],
    ["a plan change by an admin", E.PLAN_CHANGED, { plan_type: "fixed_rate", term_months: 1 }, null, "Fixed rate · 1 month"],
    ["a host's own rate", E.RATE_OVERRIDE_CHANGED, { previous: { commission_pct_override: null, fixed_rate_override: 500 }, new: { commission_pct_override: 3, fixed_rate_override: 500 } }, null, "Commission: platform rate → 3%"],
    ["several platform settings", E.BILLING_CONFIG_UPDATED, { before: { quick_commission_pct: 4, promptpay_id: "081" }, after: { quick_commission_pct: 3, promptpay_id: "082" } }, null, "Quick booking commission: 4% → 3% and 1 more"],
    ["a payment of the wrong amount", E.PLATFORM_PAYMENT_REJECTED, { reason: "amount_mismatch", slip_amount: 1500, expected_amount: 2000 }, null, "Sent ฿1,500, expected ฿2,000"],
    ["a payment stopped before the slip check", E.PLATFORM_PAYMENT_STOPPED, { reason: "wallet_below_zero", host_id: "h", term_months: 6 }, null, "Wallet below zero"],
    ["a payment refused for another reason", E.PLATFORM_PAYMENT_REJECTED, { reason: "slip_too_old", slip_amount: 2000, expected_amount: 2000 }, null, "฿2,000 · Slip too old"],
    ["a billing retry given up on", E.BILLING_RETRY_EXHAUSTED, { operation: "deduct_commission", attempts: 5 }, "Preecha", "Preecha · Commission, 5 tries"],
    ["a failed billing run", E.BILLING_RUN_FAILED, { error: "Connection timed out" }, null, "Connection timed out"],
    ["a wrong login code", E.FAILED_LOGIN, { email: "a@example.com", reason: "invalid_code" }, null, "Wrong code · a@example.com"],
    ["a rejected host, whose row is gone", E.HOST_REJECTED, { host_name: "Fah", host_email: "fah@example.com" }, null, "Fah · fah@example.com"],
    ["a daily reply cap", E.GUEST_AI_CAP_CHANGED, { from: 50, to: 100, host_name: "Nok" }, null, "50 → 100 replies a day"],
    ["profile fields", E.PROFILE_UPDATED, { fields_updated: ["phone", "bank_name"], sensitive: true }, null, "Phone, Bank name"],
    ["an event it has never seen", "SOME_NEW_EVENT", { is_active: true, plan_type: "free" }, null, "Shown to guests: Yes · Plan type: Free"],
  ])("reads %s", (_, event, data, subject, expected) => {
    expect(logSummary(entry(event, data, subject))).toBe(expected);
  });

  // "duplicate" is also the code a refused slip stores.
  it("leaves a reason a guest typed as they typed it", () => {
    expect(logSummary(entry(E.BOOKING_CANCELLED, { reason: "duplicate" }, "Ton"))).toBe("Ton · duplicate");
  });

  // Hosts' browsers write some events themselves (/api/history-log), so data can hold anything.
  it("never breaks on data of the wrong shape", () => {
    const odd = { check_in: 5, check_out: {}, total_price: "abc", dates: "x", reason: ["a"], room_count: null, previous: 1, new: { a: 1 }, name: {}, rating: "x", amount: [], target_rooms: 3, copied_section: 1, fields_updated: "x", commission_amount: {}, new_is_active: "no" };
    for (const event of [...Object.values(E), "UNKNOWN"]) {
      for (const data of [odd, {}, null]) {
        expect(typeof logSummary(entry(event, data))).toBe("string");
        expect(typeof logTitle(entry(event, data))).toBe("string");
        expect(logSummary(entry(event, data))).not.toMatch(/undefined|NaN|\[object/);
      }
    }
  });
});

describe("logDetails", () => {
  it("reads flags as Yes / No, and leaves out empty values", () => {
    expect(details({ enabled: true, otp_skipped: false, note: "", reason: null, ip: undefined })).toEqual({
      changes: [],
      facts: [{ label: "Enabled", value: "Yes" }, { label: "OTP skipped", value: "No" }],
    });
    expect(details(null)).toEqual({ changes: [], facts: [] });
  });

  // Logs store { to, from } (to first), which read backwards as two facts.
  it("shows a from/to pair as one change, codes as words", () => {
    expect(details({ to: "fixed_rate", from: "commission", host_name: "Wang" })).toEqual({
      changes: [{ label: "Changed", was: "Commission", now: "Fixed rate" }],
      facts: [{ label: "Host name", value: "Wang" }],
    });
    expect(details({ to: "approved" }).facts).toEqual([{ label: "To", value: "approved" }]);
  });

  it("splits an object pair into one change per field that changed", () => {
    expect(
      details({
        previous: { fixed_rate_override: null, commission_pct_override: 3 },
        new: { fixed_rate_override: 500, commission_pct_override: 3 },
        set_by: "super_admin",
      }),
    ).toEqual({
      changes: [{ label: "Monthly price", was: "Platform rate", now: "฿500" }],
      facts: [{ label: "Set by", value: "super_admin" }],
    });
  });

  it("pairs old_ and previous_ keys with their new_ ones, and drops what stayed the same", () => {
    expect(
      details({ old_check_in: "2027-01-02", new_check_in: "2027-01-09", old_room: "Cabin 2", new_room: "Cabin 2", price_difference: 600 }),
    ).toEqual({
      changes: [{ label: "Check-in", was: "Jan 2, 2027", now: "Jan 9, 2027" }],
      facts: [{ label: "Price difference", value: "+฿600" }],
    });
    expect(details({ previous_is_active: true, new_is_active: false }).changes).toEqual([{ label: "Shown to guests", was: "Yes", now: "No" }]);
    // No previous_balance: a fact, not half a change.
    expect(details({ new_balance: 940 }).facts).toEqual([{ label: "Wallet after", value: "฿940" }]);
  });

  it("reads dates (times in Bangkok), codes, money and percentages, and hides ids that lead nowhere", () => {
    expect(
      details({
        plan_type: "fixed_rate",
        plan_free_expires_at: "2026-09-30T00:00:00.000Z",
        period_end: "2026-11-30",
        commission_pct: "5.00",
        total_price: 4200,
        slug: "cozy-villa",
        slip_path: "wallet/abc.jpg",
        request_id: "r-1",
      }).facts.map((f) => f.value),
    ).toEqual(["Fixed rate", "Sep 30, 2026, 07:00", "Nov 30, 2026", "5%", "฿4,200", "cozy-villa"]);
  });

  it("words the reason of a refused payment", () => {
    expect(details({ reason: "amount_mismatch" }, E.PLATFORM_PAYMENT_REJECTED).facts).toEqual([{ label: "Reason", value: "Amount does not match" }]);
  });
});
