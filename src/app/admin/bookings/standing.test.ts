import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bookingAlert, bookingOrigin, bookingStanding, paidNote, type StandingBooking } from "./standing";

const booking = (over: Partial<StandingBooking> = {}): StandingBooking => ({
  status: "confirmed", guest_name: "Mint", check_in: "2026-12-30", check_out: "2027-01-01", created_at: "2026-12-26T14:15:00Z",
  checked_in_at: null, checked_out_at: null, cancelled_by: null, cancelled_at: null, ...over,
});
const web = { booking_source: "guest", easyslip_verified: false, payment_slip_hash: "h", payment_slip_url: "p" };
const quick = { booking_source: "guest", easyslip_verified: false, payment_slip_hash: null, payment_slip_url: null };

beforeEach(() => {
  vi.useFakeTimers();
  // 01:30 on Dec 27 in Bangkok, still Dec 26 in UTC: "today" must be Bangkok's.
  vi.setSystemTime("2026-12-26T18:30:00Z");
});
afterEach(() => vi.useRealTimers());

describe("bookingStanding", () => {
  it.each<[string, Partial<StandingBooking>, object]>([
    ["waits for the host", { status: "pending" }, { tone: "warn", title: "Waiting for host", note: "Since yesterday, 21:15" }],
    ["treats an old verified row as waiting", { status: "verified" }, { title: "Waiting for host" }],
    ["turns red on the day the stay begins", { status: "pending", check_in: "2026-12-27" }, { tone: "bad", title: "Waiting for host", note: "Stay begins today" }],
    ["says the host never confirmed once it has begun", { status: "pending", check_in: "2026-12-26" }, { tone: "bad", title: "Never confirmed", note: "Stay began Dec 26" }],
    ["is confirmed", {}, { tone: "", title: "Confirmed", note: "Booked yesterday, 21:15" }],
    ["is staying, up to the day they leave", { check_in: "2026-12-25", check_out: "2026-12-27", checked_in_at: "2026-12-25T07:05:00Z" }, { tone: "ok", title: "Staying now", note: "Checked in Dec 25, 14:05" }],
    ["never says staying after the stay", { check_in: "2026-12-24", check_out: "2026-12-26", checked_in_at: "2026-12-24T07:05:00Z" }, { title: "Stay over", note: "Not checked out" }],
    ["is completed", { status: "completed", checked_out_at: "2026-12-21T04:20:00Z" }, { title: "Completed", note: "Checked out Dec 21" }],
    ["is completed without a check-out time", { status: "completed", check_out: "2026-12-21" }, { note: "Stay ended Dec 21" }],
    ["was cancelled by the guest", { status: "cancelled", cancelled_by: "Mint", cancelled_at: "2026-12-24T01:19:00Z" }, { tone: "off", title: "Cancelled", note: "By the guest, Dec 24" }],
    ["was cancelled by the host", { status: "cancelled", cancelled_by: "Nok", cancelled_at: "2026-12-24T01:19:00Z" }, { note: "By the host, Dec 24" }],
    ["does not guess who called off an old row", { status: "rejected" }, { tone: "off", title: "Rejected", note: "" }],
  ])("%s", (_, over, expected) => {
    expect(bookingStanding(booking(over))).toMatchObject(expected);
  });

  it("puts an unanswered date change before a plain confirmation, but not on a cancelled booking", () => {
    expect(bookingStanding(booking(), "2026-12-24T12:52:00Z")).toEqual({ tone: "warn", title: "Date change waiting", note: "Asked Dec 24" });
    expect(bookingStanding(booking({ status: "cancelled" }), "2026-12-24T12:52:00Z").title).toBe("Cancelled");
  });
});

describe("paidNote", () => {
  it.each([
    ["pending", 1000, 1000, "Not checked yet", false],
    ["confirmed", 1000, 1000, "Paid in full", false],
    ["confirmed", 1000, 400, "฿400 paid", true],
    ["confirmed", 1000, 0, "Nothing paid", true],
  ] as const)("%s, %i with %i paid", (status, total_price, amount_paid, text, short) => {
    expect(paidNote({ status, total_price, amount_paid })).toEqual({ text, short });
  });
});

describe("bookingOrigin", () => {
  it("says how it came in and who checked the slip", () => {
    expect(bookingOrigin({ ...web, easyslip_verified: true })).toEqual({ how: "Booked on the website", slip: "Slip checked by the system" });
    expect(bookingOrigin(web).slip).toBe("Slip on file, not checked by the system");
    expect(bookingOrigin(quick)).toEqual({ how: "Quick booking on the website", slip: "Slip sent in the host’s chat" });
    expect(bookingOrigin({ ...quick, booking_source: "agoda" })).toEqual({ how: "Recorded by the host, from Agoda", slip: "" });
    // Any text can be stored; an unknown one is left out rather than shown raw.
    expect(bookingOrigin({ ...quick, booking_source: "some_ota" }).how).toBe("Recorded by the host");
  });
});

describe("bookingAlert", () => {
  const about = { host: "Nok", claimed: 6000, change: null };
  it("tells what the guest says they paid, and that only the host can act", () => {
    expect(bookingAlert({ ...booking({ status: "pending" }), ...quick }, about)).toEqual({
      tone: "warn",
      title: "Waiting for Nok to confirm",
      text: "The guest says they paid ฿6,000 and sent the slip in Nok’s chat. Only the host can confirm or cancel it.",
    });
    expect(bookingAlert({ ...booking({ status: "pending" }), ...web }, about)?.text).toContain("but the system could not check the slip");
  });

  it("is red from the day the stay begins", () => {
    expect(bookingAlert({ ...booking({ status: "pending", check_in: "2026-12-27" }), ...web }, about)).toMatchObject({ tone: "bad", title: "Waiting for Nok to confirm" });
    expect(bookingAlert({ ...booking({ status: "pending", check_in: "2026-12-24" }), ...web }, about)).toMatchObject({ tone: "bad", title: "Nok never confirmed this booking" });
  });

  it.each([
    [600, null, "to move to Jan 5–8, 2027, for ฿600 more."],
    [-600, "Creek House", "to move to Jan 5–8, 2027 in Creek House, for ฿600 less."],
    [0, null, "to move to Jan 5–8, 2027, at the same price."],
  ])("spells out a date change that costs %i", (price_difference, new_house, text) => {
    const change = { created_at: "2026-12-24T12:52:00Z", new_check_in: "2027-01-05", new_check_out: "2027-01-08", price_difference, new_house };
    expect(bookingAlert({ ...booking(), ...web }, { ...about, change })?.text).toContain(text);
  });

  it("stays quiet when nothing waits", () => {
    expect(bookingAlert({ ...booking(), ...web }, about)).toBeNull();
    expect(bookingAlert({ ...booking({ status: "cancelled" }), ...web }, about)).toBeNull();
  });
});
