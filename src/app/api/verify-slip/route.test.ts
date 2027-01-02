import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { createSupabaseMock, type SupabaseMockOptions } from "../../../../test/helpers/supabase";
import { makeFormRequest, readJson, uniqueIp } from "../../../../test/helpers/request";
import type { EasySlipV2Response } from "@/lib/easyslip";

const { createServiceRoleClient, callEasySlipV2 } = vi.hoisted(() => ({
  createServiceRoleClient: vi.fn(),
  callEasySlipV2: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createServiceRoleClient }));
// Keep the real pure helpers (hashing, account matching); stub only the network call.
vi.mock("@/lib/easyslip", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/easyslip")>()),
  callEasySlipV2,
}));

const RECEIVER = "0812345678";
const SLIP_TABLES = ["bookings", "booking_groups", "date_change_requests", "invoices", "wallet_transactions"];

const slipFile = (name = "slip.jpg", type = "image/jpeg", bytes = 32) =>
  new File([new Uint8Array(bytes)], name, { type });

const easySlipSuccess = (over: Record<string, unknown> = {}): EasySlipV2Response =>
  ({
    success: true,
    message: "ok",
    data: {
      isDuplicate: false,
      matchedAccount: null,
      amountInSlip: 2000,
      isAmountMatched: true,
      rawSlip: {
        transRef: "TXN-123",
        date: new Date().toISOString(),
        amount: { amount: 2000 },
        receiver: { account: { proxy: { type: "MSISDN", account: "xxx-xxx-5678" } } },
      },
      ...over,
    },
  }) as unknown as EasySlipV2Response;

/** No row anywhere carries this slip hash or transaction reference. */
const noDuplicates = () =>
  Object.fromEntries(SLIP_TABLES.map((t) => [t, [{ data: [] }, { data: [] }]]));

function mockClient(options: SupabaseMockOptions = {}) {
  const supabase = createSupabaseMock({ tables: noDuplicates(), ...options });
  createServiceRoleClient.mockReturnValue(supabase);
  return supabase;
}

const post = (fields: Record<string, string | File> = {}) =>
  POST(
    makeFormRequest(
      "/api/verify-slip",
      { file: slipFile(), expected_amount: "2000", expected_receiver: RECEIVER, ...fields },
      { ip: uniqueIp() },
    ),
  );

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("EASYSLIP_API_KEY", "easyslip-key");
  mockClient();
  callEasySlipV2.mockResolvedValue(easySlipSuccess());
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("POST /api/verify-slip", () => {
  it("verifies a good slip and reports where it was stored", async () => {
    const { status, body } = await readJson(await post());

    expect(status).toBe(200);
    expect(body).toMatchObject({
      verified: true,
      message: "Payment verified!",
      slip_trans_ref: "TXN-123",
      payment_slip_signed_url: "https://storage.test/signed-slip",
    });
    expect((body as { slip_hash: string }).slip_hash).toHaveLength(64);
    expect((body as { payment_slip_url: string }).payment_slip_url).toMatch(/^pending\/.+\/slip\.jpg$/);
  });

  // The booking routes decide from this record, not from what the browser
  // relays back (F-01). It is what the slip says, whatever the client expected.
  it("records what EasySlip read off the slip, on the server", async () => {
    const supabase = mockClient();

    const { body } = await readJson(await post({ expected_amount: "1" }));

    expect(supabase.builderFor("verified_slips").upsert).toHaveBeenCalledWith(
      {
        slip_hash: (body as { slip_hash: string }).slip_hash,
        trans_ref: "TXN-123",
        amount: 2000,
        receiver: { account: { proxy: { type: "MSISDN", account: "xxx-xxx-5678" } } },
      },
      { onConflict: "slip_hash", ignoreDuplicates: true },
    );
  });

  // 2026-12-27: a slip sent in the last seconds is checked for up to 45s, and the hold ran out meanwhile.
  it("keeps the guest's live hold for two more minutes while the slip is checked, never shortening it", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-27T10:00:00Z"));
    try {
      const supabase = mockClient();
      await post({ session_id: "session-abc" });

      const hold = supabase.builderFor("booking_holds");
      expect(hold.update).toHaveBeenCalledWith({ expires_at: "2026-12-27T10:02:00.000Z" });
      expect(hold.eq).toHaveBeenCalledWith("session_id", "session-abc");
      expect(hold.gt).toHaveBeenCalledWith("expires_at", "2026-12-27T10:00:00.000Z"); // still live
      expect(hold.lt).toHaveBeenCalledWith("expires_at", "2026-12-27T10:02:00.000Z"); // and about to end
    } finally {
      vi.useRealTimers();
    }
  });

  it("still checks the slip when the hold cannot be kept, and touches no hold for a slip that has none", async () => {
    mockClient({ tables: { ...noDuplicates(), booking_holds: { error: { message: "timeout" } } } });
    await expect(readJson(await post({ session_id: "session-abc" }))).resolves.toMatchObject({ status: 200, body: { verified: true } });

    const supabase = mockClient();
    await post();
    expect(supabase.calls.some((c) => c.table === "booking_holds")).toBe(false);
  });

  // 2027-01-01: EasySlip calls a checked slip a duplicate forever, so a slip for a booking
  // that will be refused must never reach it.
  describe("a checkout at a homestay whose bookings are stopped", () => {
    const HOMESTAY_ID = "11111111-1111-4111-8111-111111111111";
    const checkout = { session_id: "session-abc", homestay_id: HOMESTAY_ID };
    const standing = (plan_free_expires_at: string | null, holds: object[] = [], host: object = {}) => ({
      ...noDuplicates(),
      homestays: { data: { host_id: "host-1", hosts: { plan_type: "free", plan_free_expires_at, wallet_balance: 0, wallet_credit_limit: null, wallet_negative_since: null, status: "approved", guest_booking_mode: "normal", ...host } } },
      // The first call extends the hold, the second reads it.
      booking_holds: [{}, { data: holds }],
    });

    it("refuses before EasySlip sees the slip when the guest holds nothing any more", async () => {
      const supabase = mockClient({ tables: standing("2020-01-01") });
      await expect(readJson(await post(checkout))).resolves.toEqual({
        status: 403,
        body: { error: "This homestay is not taking new bookings.", reason: "HOST_BLOCKED" },
      });
      expect(supabase.builderFor("homestays").eq).toHaveBeenCalledWith("id", HOMESTAY_ID);
      expect(callEasySlipV2).not.toHaveBeenCalled();
      expect(supabase.storage.upload).not.toHaveBeenCalled();
    });

    it("checks the slip of a guest whose hold is still live: their booking will be taken", async () => {
      mockClient({ tables: standing("2020-01-01", [{ id: "hold-1" }]) });
      await expect(readJson(await post(checkout))).resolves.toMatchObject({ status: 200, body: { verified: true } });
    });

    // 2027-01-02: the booking routes refuse these too.
    it("refuses before EasySlip for a host who went quick only, when the guest holds nothing any more", async () => {
      mockClient({ tables: standing(null, [], { guest_booking_mode: "quick" }) });
      await expect(readJson(await post(checkout))).resolves.toMatchObject({ status: 403, body: { reason: "NORMAL_NOT_ENABLED" } });
      expect(callEasySlipV2).not.toHaveBeenCalled();

      mockClient({ tables: standing(null, [{ id: "hold-1" }], { guest_booking_mode: "quick" }) });
      expect((await post(checkout)).status).toBe(200);
    });

    it("refuses before EasySlip for a host who is no longer approved, whatever the guest holds", async () => {
      mockClient({ tables: standing(null, [{ id: "hold-1" }], { status: "pending" }) });
      await expect(readJson(await post(checkout))).resolves.toMatchObject({ status: 403, body: { reason: "HOST_BLOCKED" } });
      expect(callEasySlipV2).not.toHaveBeenCalled();
    });

    it("checks slips as before for a host in good standing, and for a balance, which names no homestay", async () => {
      mockClient({ tables: standing(null) });
      expect((await post(checkout)).status).toBe(200);

      const supabase = mockClient({ tables: standing("2020-01-01") });
      expect((await post()).status).toBe(200);
      expect(supabase.calls.some((c) => c.table === "homestays")).toBe(false);
    });
  });

  it("records nothing for a slip EasySlip flags as reused", async () => {
    const supabase = mockClient();
    callEasySlipV2.mockResolvedValue(easySlipSuccess({ isDuplicate: true }));

    await post();

    expect(supabase.calls.some((c) => c.table === "verified_slips")).toBe(false);
  });

  it("uploads the slip and signs a preview URL for an hour", async () => {
    const supabase = mockClient();
    await post();

    expect(supabase.storage.from).toHaveBeenCalledWith("payment-slips");
    expect(supabase.storage.upload).toHaveBeenCalledWith(
      expect.stringMatching(/^pending\//),
      expect.any(File),
      { upsert: true, contentType: "image/jpeg" },
    );
    expect(supabase.storage.createSignedUrl).toHaveBeenCalledWith(expect.any(String), 3600);
  });

  it("still verifies when the preview URL cannot be signed", async () => {
    mockClient({ storage: { signedUrl: null } });
    const { body } = await readJson(await post());
    expect(body).toMatchObject({ verified: true, payment_slip_signed_url: null });
  });

  it("passes the expected amount to the verification service", async () => {
    await post({ expected_amount: "3500" });
    expect(callEasySlipV2).toHaveBeenCalledWith(
      expect.any(ArrayBuffer), "slip.jpg", "image/jpeg", "easyslip-key", 3500,
    );
  });

  describe("upload validation", () => {
    it("requires a file", async () => {
      const req = makeFormRequest("/api/verify-slip", { expected_amount: "2000" }, { ip: uniqueIp() });
      await expect(readJson(await POST(req))).resolves.toEqual({
        status: 400,
        body: { error: "No file uploaded", reason: "NO_FILE" },
      });
    });

    it("refuses a file over 4MB", async () => {
      const { status, body } = await readJson(await post({ file: slipFile("big.jpg", "image/jpeg", 4 * 1024 * 1024 + 1) }));
      expect(status).toBe(400);
      expect(body).toMatchObject({ error: expect.stringContaining("File too large") });
    });

    it("refuses a file that is not an accepted image", async () => {
      const { status, body } = await readJson(await post({ file: slipFile("doc.pdf", "application/pdf") }));
      expect(status).toBe(400);
      expect(body).toMatchObject({ error: expect.stringContaining("Invalid file type") });
    });

    it.each(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"])(
      "accepts %s",
      async (type) => {
        expect((await post({ file: slipFile(`slip.${type.split("/")[1]}`, type) })).status).toBe(200);
      },
    );

    it("reports 503 when slip verification is not configured", async () => {
      vi.stubEnv("EASYSLIP_API_KEY", "");
      await expect(readJson(await post())).resolves.toEqual({
        status: 503,
        body: { error: "Payment verification is not configured.", reason: "NOT_CONFIGURED" },
      });
    });
  });

  describe("duplicate detection", () => {
    it.each(SLIP_TABLES)("rejects a slip whose hash already appears in %s", async (table) => {
      mockClient({ tables: { ...noDuplicates(), [table]: [{ data: [{ id: "existing" }] }] } });

      const { status, body } = await readJson(await post());
      expect(status).toBe(409);
      expect(body).toMatchObject({ duplicate: true, error: expect.stringContaining("already been used") });
      expect(callEasySlipV2).not.toHaveBeenCalled();
    });

    it.each(SLIP_TABLES)("rejects a transaction reference already seen in %s", async (table) => {
      mockClient({
        tables: { ...noDuplicates(), [table]: [{ data: [] }, { data: [{ id: "existing" }] }] },
      });

      const { status, body } = await readJson(await post());
      expect(status).toBe(409);
      expect(body).toMatchObject({
        duplicate: true,
        error: expect.stringContaining("transaction has already been used"),
      });
    });

    it("rejects a slip the verification service itself flags as reused", async () => {
      callEasySlipV2.mockResolvedValue(easySlipSuccess({ isDuplicate: true }));

      const { status, body } = await readJson(await post());
      expect(status).toBe(409);
      expect(body).toMatchObject({ duplicate: true });
    });

    it("skips the reference check when the slip carries none", async () => {
      const slip = easySlipSuccess();
      (slip as { data: { rawSlip: { transRef: string | null } } }).data.rawSlip.transRef = null;
      callEasySlipV2.mockResolvedValue(slip);

      const { body } = await readJson(await post());
      expect(body).toMatchObject({ verified: true, slip_trans_ref: null });
    });
  });

  // Every failure carries a stable code. The booking form maps these to
  // localised copy; without them a 4MB photo, an unconfigured key, a rate limit
  // and a genuine mismatch all reach the guest as the same sentence, and the
  // guest retries something that can never succeed.
  describe("failure reason codes", () => {
    it("names an oversized file", async () => {
      const big = new File([new Uint8Array(5 * 1024 * 1024)], "slip.jpg", { type: "image/jpeg" });
      const { status, body } = await readJson(await post({ file: big }));
      expect(status).toBe(400);
      expect(body).toMatchObject({ reason: "FILE_TOO_LARGE" });
    });

    it("names an unsupported file type", async () => {
      const pdf = new File([new Uint8Array(32)], "slip.pdf", { type: "application/pdf" });
      const { status, body } = await readJson(await post({ file: pdf }));
      expect(status).toBe(400);
      expect(body).toMatchObject({ reason: "INVALID_FILE_TYPE" });
    });

    it("names a duplicate slip", async () => {
      mockClient({ tables: { ...noDuplicates(), bookings: [{ data: [{ id: "b1" }] }] } });
      const { status, body } = await readJson(await post());
      expect(status).toBe(409);
      expect(body).toMatchObject({ reason: "DUPLICATE", duplicate: true });
    });

    it("names an amount mismatch separately from a receiver mismatch", async () => {
      callEasySlipV2.mockResolvedValue(
        easySlipSuccess({ amountInSlip: 999, isAmountMatched: false }),
      );
      expect((await readJson(await post())).body).toMatchObject({
        verified: false,
        reason: "AMOUNT_MISMATCH",
      });
    });

    it("names a receiver mismatch", async () => {
      const slip = easySlipSuccess();
      (slip as { data: { rawSlip: { receiver: unknown } } }).data.rawSlip.receiver = {
        account: { proxy: { type: "MSISDN", account: "xxx-xxx-0000" } },
      };
      callEasySlipV2.mockResolvedValue(slip);
      expect((await readJson(await post())).body).toMatchObject({
        verified: false,
        reason: "RECEIVER_MISMATCH",
      });
    });

    it("keeps the upstream code when EasySlip itself fails", async () => {
      callEasySlipV2.mockResolvedValue({
        success: false,
        error: { code: "UPSTREAM_TIMEOUT", message: "timed out" },
      });
      expect((await readJson(await post())).body).toMatchObject({
        verified: false,
        reason: "UPSTREAM_TIMEOUT",
      });
    });

    it("namespaces an upstream code that is not already namespaced", async () => {
      callEasySlipV2.mockResolvedValue({
        success: false,
        error: { code: "HTTP_429", message: "rate limited" },
      });
      expect((await readJson(await post())).body).toMatchObject({
        reason: "UPSTREAM_HTTP_429",
      });
    });

    it("names a slip that is too old", async () => {
      const slip = easySlipSuccess();
      (slip as { data: { rawSlip: { date: string } } }).data.rawSlip.date =
        new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
      callEasySlipV2.mockResolvedValue(slip);
      expect((await readJson(await post())).body).toMatchObject({ reason: "SLIP_TOO_OLD" });
    });
  });

  describe("slip age", () => {
    const slipDated = (date: string) => {
      const slip = easySlipSuccess();
      (slip as { data: { rawSlip: { date: string } } }).data.rawSlip.date = date;
      callEasySlipV2.mockResolvedValue(slip);
    };

    it("accepts a slip from a few minutes ago", async () => {
      slipDated(new Date(Date.now() - 5 * 60 * 1000).toISOString());
      expect((await readJson(await post())).body).toMatchObject({ verified: true });
    });

    it("refuses a slip older than an hour", async () => {
      slipDated(new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString());
      const { body } = await readJson(await post());
      expect(body).toMatchObject({ verified: false, message: expect.stringContaining("too old") });
    });

    it("refuses a slip dated in the future", async () => {
      slipDated(new Date(Date.now() + 60 * 60 * 1000).toISOString());
      expect((await readJson(await post())).body).toMatchObject({ verified: false });
    });

    // KNOWN GAP: an unparseable date makes slipAgeMs NaN, and both comparisons
    // against NaN are false, so the freshness check waves the slip through —
    // even though its own message claims to catch an invalid date. Pinned
    // deliberately; security-relevant and flagged for review.
    it("lets a slip with an unreadable date through the age check", async () => {
      slipDated("not-a-date");
      expect((await readJson(await post())).body).toMatchObject({ verified: true });
    });
  });

  describe("amount and receiver matching", () => {
    const slipWith = (over: Record<string, unknown>) => {
      callEasySlipV2.mockResolvedValue(easySlipSuccess(over));
    };

    it("accepts the service's own amount match", async () => {
      slipWith({ isAmountMatched: true, amountInSlip: 99 });
      expect((await readJson(await post())).body).toMatchObject({ verified: true });
    });

    it("falls back to comparing the amounts itself", async () => {
      slipWith({ isAmountMatched: undefined, amountInSlip: 2000 });
      expect((await readJson(await post())).body).toMatchObject({ verified: true });
    });

    it("refuses a slip for the wrong amount", async () => {
      slipWith({ isAmountMatched: false, amountInSlip: 500 });
      const { body } = await readJson(await post());

      expect(body).toMatchObject({ verified: false });
      expect((body as { message: string }).message).toContain("expected ฿2000, got ฿500");
    });

    it("reads the amount off the raw slip when the service reports none", async () => {
      slipWith({ isAmountMatched: false, amountInSlip: undefined });
      expect((await readJson(await post())).body).toMatchObject({ verified: true });
    });

    it("refuses a slip paid to somebody else", async () => {
      slipWith({
        rawSlip: {
          transRef: "TXN-9",
          date: new Date().toISOString(),
          amount: { amount: 2000 },
          receiver: { account: { proxy: { type: "MSISDN", account: "xxx-xxx-9999" } } },
        },
      });

      const { body } = await readJson(await post());
      expect(body).toMatchObject({ verified: false });
      expect((body as { message: string }).message).toContain("Receiver account does not match");
    });

    it("matches the host's bank account when the PromptPay id does not", async () => {
      slipWith({
        rawSlip: {
          transRef: "TXN-9",
          date: new Date().toISOString(),
          amount: { amount: 2000 },
          receiver: { account: { bank: { type: "BANKAC", account: "123-4-56789-0" } } },
        },
      });

      const { body } = await readJson(await post({ expected_receiver_bank: "1234567890" }));
      expect(body).toMatchObject({ verified: true });
    });

    it("accepts any receiver when the host has none configured", async () => {
      slipWith({
        rawSlip: {
          transRef: "TXN-9",
          date: new Date().toISOString(),
          amount: { amount: 2000 },
          receiver: { account: { proxy: { type: "MSISDN", account: "xxx-xxx-0000" } } },
        },
      });

      const req = makeFormRequest(
        "/api/verify-slip",
        { file: slipFile(), expected_amount: "2000" },
        { ip: uniqueIp() },
      );
      expect((await readJson(await POST(req))).body).toMatchObject({ verified: true });
    });

    it("includes debug detail only outside production", async () => {
      slipWith({ isAmountMatched: false, amountInSlip: 500 });

      vi.stubEnv("NODE_ENV", "development");
      expect((await readJson(await post())).body).toHaveProperty("debug");

      vi.stubEnv("NODE_ENV", "production");
      expect((await readJson(await post())).body).not.toHaveProperty("debug");
    });
  });

  describe("verification failures", () => {
    it("tells the guest to retry a slip the bank has not settled yet", async () => {
      callEasySlipV2.mockResolvedValue({ success: false, error: { code: "SLIP_PENDING", message: "Pending" } });

      const { status, body } = await readJson(await post());
      expect(status).toBe(200);
      expect(body).toMatchObject({
        verified: false,
        slip_pending: true,
        message: expect.stringContaining("wait 2-3 minutes"),
      });
    });

    it("passes an upstream failure through as an unverified slip", async () => {
      callEasySlipV2.mockResolvedValue({
        success: false,
        error: { code: "UPSTREAM_TIMEOUT", message: "Slip verification timed out." },
      });

      const { status, body } = await readJson(await post());
      expect(status).toBe(200);
      expect(body).toMatchObject({
        verified: false,
        message: "Slip verification failed: Slip verification timed out.",
      });
    });

    it("reports 500 when something unexpected throws", async () => {
      createServiceRoleClient.mockImplementation(() => {
        throw new Error("no database");
      });
      await expect(readJson(await post())).resolves.toEqual({
        status: 500,
        body: { error: "Failed to verify slip", reason: "SERVER_ERROR" },
      });
    });
  });

  it("rate limits a client hammering the endpoint", async () => {
    const ip = "203.0.113.40";
    const hammer = () =>
      POST(makeFormRequest("/api/verify-slip", { file: slipFile(), expected_amount: "2000" }, { ip }));

    for (let i = 0; i < 10; i++) expect((await hammer()).status).toBe(200);
    expect((await hammer()).status).toBe(429);
  });
});
