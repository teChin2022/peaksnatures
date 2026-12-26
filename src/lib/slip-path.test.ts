import { describe, expect, it } from "vitest";
import { guestSlipPath, slipStoragePath } from "./slip-path";

const ID = "55555555-5555-4555-8555-555555555555";

describe("slipStoragePath", () => {
  const SIGNED = "https://x.supabase.co/storage/v1/object/sign/payment-slips";

  it.each([`pending/${ID}/slip.jpg`, `bookings/${ID}/slip.png`])("returns a guest slip's path as it is: %s", (path) => {
    expect(slipStoragePath(path)).toBe(path);
  });

  it.each([
    [`${SIGNED}/pending/${ID}/slip.jpg?token=a.b.c`, `pending/${ID}/slip.jpg`],
    [`${SIGNED}/bookings/${ID}/slip.my%20slip?token=t`, `bookings/${ID}/slip.my slip`],
  ])("pulls the path out of a legacy signed URL: %s", (url, path) => {
    expect(slipStoragePath(url)).toBe(path);
  });

  // The value is guest input, and a host can edit it on their own bookings. The bucket also holds billing slips.
  it.each([
    null,
    "",
    "https://example.com/not-a-slip.jpg",
    "https://x.test/payment-slips/%",
    "wallet/host-2/a.jpg",
    `invoices/host-2/${ID}.jpg`,
    `plan-activation/host-2/${ID}.jpg`,
    `sessions/${ID}/slip.jpg`,
    `${SIGNED}/wallet/host-2/a.jpg?token=t`,
    `pending/${ID}/../../wallet/host-2/slip.jpg`,
    `${SIGNED}/pending/${ID}/slip.%2F..%2F..%2F..%2Fwallet%2Fhost-2%2Fa.jpg`,
  ])("has no path for %j", (value) => {
    expect(slipStoragePath(value)).toBeNull();
  });
});

describe("guestSlipPath", () => {
  const FOLDER = `pending/${ID}`;

  it.each([`${FOLDER}/slip.jpg`, `${FOLDER}/slip.HEIC`])("accepts what /api/verify-slip stores: %s", (path) => {
    expect(guestSlipPath(path)).toBe(path);
  });

  it.each([null, "", "pending/abc/slip.jpg", `${FOLDER}/other.jpg`, `${FOLDER}/slip.jpg/../../x`, `/${FOLDER}/slip.jpg`, "wallet/host-2/a.jpg", `https://x.test/payment-slips/${FOLDER}/slip.jpg`])(
    "refuses %j",
    (value) => {
      expect(guestSlipPath(value)).toBeNull();
    },
  );
});
