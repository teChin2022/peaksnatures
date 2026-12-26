import { describe, expect, it } from "vitest";
import { EventType, LOG_TOPICS, PROBLEM_EVENTS, TOPIC_EVENTS, eventLabel, fieldLabel, topicEvents } from "./history-event-types";

describe("eventLabel", () => {
  it("reads an event code as words", () => {
    expect(eventLabel(EventType.HOST_LOGOUT)).toBe("Host logout");
    expect(eventLabel(EventType.BOOKING_DATE_CHANGE_REQUESTED)).toBe("Date change requested");
  });

  it("uses the product's words for houses, homestays and check-in", () => {
    expect(eventLabel(EventType.ROOM_DELETED)).toBe("House deleted");
    expect(eventLabel(EventType.PROPERTY_UPDATED)).toBe("Homestay updated");
    expect(eventLabel(EventType.CHECKIN)).toBe("Check-in");
    expect(eventLabel(EventType.WALLET_TOPUP)).toBe("Wallet top-up");
  });

  it("spells AI in the guest assistant events", () => {
    expect(eventLabel(EventType.GUEST_AI_APPROVED)).toBe("Guest AI approved");
    expect(eventLabel(EventType.GUEST_AI_CAP_CHANGED)).toBe("Guest AI cap changed");
  });

  it("names the events whose code would mislead", () => {
    // HOST_VERIFIED is written for unverify too.
    expect(eventLabel(EventType.HOST_VERIFIED)).toBe("Host verification changed");
    // The billing cron writes its own lower-case codes.
    expect(eventLabel("cron_billing_failure")).toBe("Billing run failed");
  });

  it("gives every known event a label that is not the raw code", () => {
    for (const code of Object.values(EventType)) {
      expect(eventLabel(code)).not.toMatch(/_|^[A-Z]{2,}/);
    }
  });

  it("still reads an event it has never seen", () => {
    expect(eventLabel("SOME_NEW_EVENT")).toBe("Some new event");
  });
});

describe("fieldLabel", () => {
  it("reads metadata keys as words", () => {
    expect(fieldLabel("room_id")).toBe("House ID");
    expect(fieldLabel("commission_pct_override")).toBe("Commission");
    expect(fieldLabel("ip_address")).toBe("IP address");
    expect(fieldLabel("otpSkipped")).toBe("OTP skipped");
  });
});

describe("topics", () => {
  it("files every event under exactly one topic, so none is missing from the Logs filter", () => {
    const filed = Object.values(TOPIC_EVENTS).flat();
    expect([...filed].sort()).toEqual(Object.values(EventType).sort());
  });

  it("names the events of each topic, and problems across topics", () => {
    for (const topic of LOG_TOPICS) expect(topicEvents(topic).length).toBeGreaterThan(0);
    expect(topicEvents("problems")).toBe(PROBLEM_EVENTS);
    expect(topicEvents("money")).toContain(EventType.BILLING_RUN_FAILED);
  });
});
