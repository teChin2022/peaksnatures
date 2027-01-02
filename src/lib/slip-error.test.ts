import { describe, expect, it } from "vitest";
import { slipErrorKey } from "./slip-error";

// The routes' own refusal bodies (invoices/[id]/pay, plan/activate, wallet/topup).
describe("slipErrorKey", () => {
  it("reads each refusal the routes send", () => {
    expect(slipErrorKey({ error: "This payment slip has already been used.", duplicate: true })).toBe("duplicate");
    expect(slipErrorKey({ error: "Slip already used", duplicate: true })).toBe("duplicate");
    expect(slipErrorKey({ message: "Slip is too old. Use a recent transfer." })).toBe("tooOld");
    expect(slipErrorKey({ message: "Receiver does not match platform account." })).toBe("receiver");
    expect(slipErrorKey({ message: "Amount mismatch: expected ฿1500, got ฿150" })).toBe("amount");
  });

  // It read as "check failed, use another slip", for a slip that only needed a few minutes.
  it("tells a Bangkok Bank slip that is not ready from a refused one", () => {
    expect(slipErrorKey({ message: "Bangkok Bank slips need a few minutes. Please try again shortly." })).toBe("pending");
  });

  // "Send it again" was wrong for these: EasySlip has seen the slip, so the resend is always a duplicate.
  it.each([
    "Failed to activate plan",
    "Already on Fixed Rate with an active term.",
    "Failed to update invoice",
    "Failed to process top-up",
  ])("tells a good slip we could not save from a bad one: %s", (error) => {
    expect(slipErrorKey({ error })).toBe("unsaved");
  });

  // These read as "use a clearer picture", for a slip nobody had looked at.
  it("says what stands in the way of a plan already paid for", () => {
    expect(slipErrorKey({ error: "Top up your wallet to at least ฿0 before switching to Fixed Rate." })).toBe("wallet");
    expect(slipErrorKey({ error: "Pay your open invoice before buying a new term." })).toBe("invoice");
  });

  // Cancelled by an admin, or in another tab, after the host had transferred: no resend can settle it.
  it("does not ask for a clearer slip for an invoice that was cancelled", () => {
    expect(slipErrorKey({ error: "This invoice was cancelled" })).toBe("cancelled");
  });

  it("falls back to a general failure", () => {
    expect(slipErrorKey({ error: "Something went wrong" })).toBe("failed");
    expect(slipErrorKey(null)).toBe("failed");
  });
});
