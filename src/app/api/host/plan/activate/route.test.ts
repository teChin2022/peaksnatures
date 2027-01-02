import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { signIn, signOut } from "../../../../../../test/helpers/auth";
import { makeFormRequest, readJson, uniqueIp } from "../../../../../../test/helpers/request";
import { makeBillingConfig } from "../../../../../../test/fixtures/db";
import type { QueryResponse } from "../../../../../../test/helpers/supabase";
import type { EasySlipV2Response } from "@/lib/easyslip";

const h = vi.hoisted(() => ({
  createServerSupabaseClient: vi.fn(),
  createServiceRoleClient: vi.fn(),
  callEasySlipV2: vi.fn(),
  getBillingConfig: vi.fn(),
  logEvent: vi.fn(),
  afterCallbacks: [] as Array<() => unknown>,
  alertStrandedPayment: vi.fn(),
  alertStoppedPayment: vi.fn(),
  notifyPlatformPayment: vi.fn(),
}));
vi.mock("@/lib/admin-alert", () => ({
  alertStrandedPayment: h.alertStrandedPayment,
  alertStoppedPayment: h.alertStoppedPayment,
  notifyPlatformPayment: h.notifyPlatformPayment,
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: h.createServerSupabaseClient,
  createServiceRoleClient: h.createServiceRoleClient,
}));
// Keep the real pure helpers (hashing, receiver matching); stub only the network call.
vi.mock("@/lib/easyslip", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/easyslip")>()),
  callEasySlipV2: h.callEasySlipV2,
}));
// Keep the real pricing — what this route charges must be what billing.ts says.
vi.mock("@/lib/billing", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/billing")>()),
  getBillingConfig: () => h.getBillingConfig(),
}));
vi.mock("@/lib/history-log", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/history-log")>()),
  logEvent: h.logEvent,
}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (cb: () => unknown) => {
    h.afterCallbacks.push(cb);
  },
}));

const RECEIVER = "0812345678";
const CONFIG = makeBillingConfig({ fixed_rate_amount: 1500, promptpay_id: RECEIVER });

/** Switching on 20 Aug: 12 of 31 days → 1500 × 12/31 = 581. */
const STUB = 581;
/** 6-month term at the fixture's 10% tier, on top of the stub. */
const SIX_MONTH_TOTAL = STUB + 8100;

const HOST: {
  id: string;
  name: string;
  plan_type: string;
  fixed_rate_override: number | null;
  fixed_rate_term_ends_at: string | null;
  wallet_balance: number | null;
} = {
  id: "host-1",
  name: "Peaks Homestay",
  plan_type: "commission",
  fixed_rate_override: null,
  fixed_rate_term_ends_at: null,
  wallet_balance: 0,
};

/** What the cron issues when a 12-month term runs out. */
const RENEWAL = {
  id: "inv-renewal", amount: 15300, status: "overdue", paid_at: null as string | null,
  period_start: "2026-08-01", period_end: "2027-07-31",
};

const slipFile = (name = "slip.jpg", type = "image/jpeg", bytes = 32) =>
  new File([new Uint8Array(bytes)], name, { type });

const noDuplicates = () => ({
  invoices: { data: [] },
  wallet_transactions: { data: [] },
  bookings: { data: [] },
  date_change_requests: { data: [] },
});

const easySlipSuccess = (amount: number, date = new Date().toISOString()): EasySlipV2Response =>
  ({
    success: true,
    message: "ok",
    data: {
      isDuplicate: false,
      matchedAccount: null,
      amountInSlip: amount,
      isAmountMatched: true,
      rawSlip: {
        transRef: "TXN-123",
        date,
        amount: { amount },
        receiver: { account: { proxy: { type: "MSISDN", account: "xxx-xxx-5678" } } },
      },
    },
  }) as unknown as EasySlipV2Response;

function mockClient(host: Partial<typeof HOST> = {}, rpc?: Record<string, QueryResponse>) {
  return signIn(h, {
    tables: { hosts: { data: { ...HOST, ...host } }, ...noDuplicates() },
    rpc: rpc ?? { activate_fixed_rate_plan: { data: [{ invoice_id: "inv-new" }] } },
  });
}

const post = (fields: Record<string, string | File> = {}) =>
  POST(
    makeFormRequest(
      "/api/host/plan/activate",
      { file: slipFile(), term_months: "1", ...fields },
      { ip: uniqueIp() },
    ),
  );

/** The arguments the activation RPC was called with, or null. */
const rpcArgs = (supabase: ReturnType<typeof mockClient>) => {
  const call = (supabase.rpc as ReturnType<typeof vi.fn>).mock.calls[0];
  return call ? (call[1] as Record<string, unknown>) : null;
};

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("EASYSLIP_API_KEY", "easyslip-key");
  h.afterCallbacks.length = 0;
  h.alertStrandedPayment.mockClear();
  h.alertStoppedPayment.mockClear();
  h.notifyPlatformPayment.mockClear();
  h.getBillingConfig.mockResolvedValue(CONFIG);
  h.callEasySlipV2.mockImplementation(async (...args: unknown[]) =>
    easySlipSuccess(args[4] as number),
  );
  mockClient();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-08-20T06:00:00Z"));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("POST /api/host/plan/activate", () => {
  describe("the amount is the server's, never the client's", () => {
    // The whole security model of this route. A host who edits the request must
    // still be charged what billing.ts says the plan costs.
    it.each([
      ["1", "a bargain"],
      ["999999", "an overpayment"],
      ["0", "nothing"],
    ])("ignores a client-sent amount of %s (%s)", async (amount) => {
      const supabase = mockClient();
      await post({ amount, term_months: "1" });

      expect(h.callEasySlipV2).toHaveBeenCalledWith(
        expect.anything(), expect.anything(), expect.anything(), expect.anything(), STUB,
      );
      expect(rpcArgs(supabase)).toMatchObject({ p_amount: STUB });
    });

    it("charges the stub plus the discounted term for a prepaid plan", async () => {
      const supabase = mockClient();
      await post({ term_months: "6" });
      expect(rpcArgs(supabase)).toMatchObject({
        p_amount: SIX_MONTH_TOTAL,
        p_term_months: 6,
        p_discount_pct: 10,
        p_period_start: "2026-08-20",
        p_period_end: "2027-02-28",
      });
    });

    it("charges whole months only once Bangkok has rolled into the 1st", async () => {
      // 01:00 on 1 September in Bangkok is 18:00 on 31 August in UTC. Pricing
      // off the UTC clock billed a ฿24 one-day stub for a 31 August the host
      // never bought, on top of the ฿2,250 term.
      vi.setSystemTime(new Date("2026-08-31T18:00:00Z"));
      h.getBillingConfig.mockResolvedValue(
        makeBillingConfig({
          fixed_rate_amount: 750,
          promptpay_id: RECEIVER,
          fixed_rate_term_tiers: [{ months: 3, discount_pct: 0 }],
        }),
      );
      const supabase = mockClient();
      await post({ term_months: "3" });

      expect(rpcArgs(supabase)).toMatchObject({
        p_amount: 2250,
        p_period_start: "2026-09-01",
        p_period_end: "2026-11-30",
      });
    });

    it("refuses a slip that does not match the recomputed amount", async () => {
      h.callEasySlipV2.mockResolvedValue(easySlipSuccess(1));
      const supabase = mockClient();
      const { status, body } = await readJson(await post());
      expect(status).toBe(200);
      expect(body).toMatchObject({ verified: false });
      expect(supabase.rpc).not.toHaveBeenCalled();
    });

    // Paid at 23:55 on 31 Aug (Bangkok) for the 1-day stub the dialog quoted,
    // uploaded at 00:05 on 1 Sep. Pricing at upload time asked ฿1,500 for a
    // whole September instead, refused the ฿48 slip — and EasySlip then called
    // the same slip a duplicate on every retry.
    it("charges what the quote was on the day the slip was paid", async () => {
      vi.setSystemTime(new Date("2026-08-31T17:05:00Z"));
      h.callEasySlipV2.mockResolvedValue(easySlipSuccess(48, "2026-08-31T16:55:00Z"));
      const supabase = mockClient();
      const { body } = await readJson(await post({ term_months: "1" }));

      expect(body).toMatchObject({ success: true });
      expect(rpcArgs(supabase)).toMatchObject({
        p_amount: 48, // 1500 × 1/31
        p_period_start: "2026-08-31",
        p_period_end: "2026-08-31",
      });
    });

    // The other way round: the price was on screen at 23:55, the transfer went
    // out at 00:03. Priced on the transfer's day alone, the shown amount was
    // refused and the slip was spent.
    it.each([
      ["the 1-day stub on a month's last night", "2026-08-31T17:03:00Z", "1", 48, "2026-08-31", "2026-08-31"],
      ["a prepaid term on a month's last night", "2026-08-31T17:03:00Z", "6", 48 + 8100, "2026-08-31", "2027-02-28"],
      ["a stub in the middle of a month", "2026-08-20T17:03:00Z", "1", STUB, "2026-08-20", "2026-08-31"],
    ])("accepts the price shown before midnight for a transfer just after it: %s", async (_, paidAt, months, amount, start, end) => {
      vi.setSystemTime(new Date(Date.parse(paidAt) + 60_000));
      h.callEasySlipV2.mockResolvedValue(easySlipSuccess(amount, paidAt));
      const supabase = mockClient();
      const { body } = await readJson(await post({ term_months: months }));

      expect(body).toMatchObject({ success: true, amount });
      expect(rpcArgs(supabase)).toMatchObject({ p_amount: amount, p_period_start: start, p_period_end: end });
    });

    it("still charges the new day's price when that is what was paid", async () => {
      vi.setSystemTime(new Date("2026-08-31T17:04:00Z"));
      h.callEasySlipV2.mockResolvedValue(easySlipSuccess(1500, "2026-08-31T17:03:00Z"));
      const supabase = mockClient();
      await post({ term_months: "1" });
      expect(rpcArgs(supabase)).toMatchObject({ p_amount: 1500, p_period_start: "2026-09-01", p_period_end: "2026-09-30" });
    });

    it("refuses yesterday's price from 01:00 on", async () => {
      vi.setSystemTime(new Date("2026-08-31T18:01:00Z"));
      h.callEasySlipV2.mockResolvedValue(easySlipSuccess(48, "2026-08-31T18:00:00Z"));
      const supabase = mockClient();
      const { body } = await readJson(await post({ term_months: "1" }));
      expect(body).toMatchObject({ verified: false, message: "Amount mismatch: expected ฿1500, got ฿48" });
      expect(supabase.rpc).not.toHaveBeenCalled();
    });

    // A lapsed Fixed Rate host re-enters monthly billing from the 1st — the same
    // whole month the daily cron would invoice them, never a cheaper stub.
    it("charges a lapsed Fixed Rate host the whole month from the 1st", async () => {
      const supabase = mockClient({ plan_type: "fixed_rate", fixed_rate_term_ends_at: "2026-07-31" });
      await post({ term_months: "1" });
      expect(rpcArgs(supabase)).toMatchObject({
        p_amount: 1500,
        p_period_start: "2026-08-01",
        p_period_end: "2026-08-31",
      });
    });

    it("still prorates a host coming from Commission on the same day", async () => {
      const supabase = mockClient({ plan_type: "commission" });
      await post({ term_months: "1" });
      expect(rpcArgs(supabase)).toMatchObject({ p_amount: STUB, p_period_start: "2026-08-20" });
    });

    // A mid-term host renews: the new term starts the day after the paid one,
    // so not one day they already bought is charged again.
    it("renews a host mid-term from the day after their term ends", async () => {
      const supabase = mockClient({ plan_type: "fixed_rate", fixed_rate_term_ends_at: "2026-08-31" });
      const { body } = await readJson(await post({ term_months: "6" }));
      expect(body).toMatchObject({ success: true });
      expect(rpcArgs(supabase)).toMatchObject({
        p_amount: 8100,
        p_term_months: 6,
        p_period_start: "2026-09-01",
        p_period_end: "2027-02-28",
      });
    });
  });

  // The nightly run billed them for 12 months again and they want one.
  it("sells another term over an unpaid renewal, which the RPC cancels with it", async () => {
    const supabase = signIn(h, {
      tables: {
        hosts: { data: { ...HOST, plan_type: "fixed_rate", fixed_rate_term_ends_at: RENEWAL.period_end } },
        ...noDuplicates(),
        invoices: [{ data: [RENEWAL] }, { data: [] }],
      },
      rpc: { activate_fixed_rate_plan: { data: [{ invoice_id: "inv-new" }] } },
    });
    expect((await post({ term_months: "1" })).status).toBe(200);
    expect(rpcArgs(supabase)).toMatchObject({ p_amount: 1500, p_period_start: "2026-08-01", p_period_end: "2026-08-31", p_term_months: 1 });

    for (const cb of h.afterCallbacks) await cb();
    expect(h.logEvent).toHaveBeenCalledWith(expect.objectContaining({
      entityId: "inv-renewal",
      eventType: "INVOICE_CANCELLED",
      data: { host_id: "host-1", amount: 15300, period_start: "2026-08-01", period_end: "2027-07-31", replaced_by: "fixed_rate" },
    }));
  });

  // Refused before the EasySlip call: after it, the slip is spent and the
  // host's transfer would be stranded.
  describe("refusals that must not spend the slip", () => {
    it("refuses a host whose wallet is below zero", async () => {
      const supabase = mockClient({ wallet_balance: -1 });
      const { status } = await readJson(await post());
      expect(status).toBe(402);
      expect(h.callEasySlipV2).not.toHaveBeenCalled();
      expect(supabase.rpc).not.toHaveBeenCalled();
    });

    // The host has already transferred by now. The refusal was silent: nobody
    // was told, and the page blamed the picture.
    it.each([
      ["the wallet is below zero", { wallet_balance: -1 }, [], "wallet_below_zero"],
      ["an invoice is unpaid", {}, [{ id: "inv-open" }], "unpaid_invoice"],
    ])("logs it and tells an admin when %s", async (_, host, openInvoices, reason) => {
      signIn(h, { tables: { hosts: { data: { ...HOST, ...host } }, ...noDuplicates(), invoices: { data: openInvoices } } });
      await post({ term_months: "6" });
      for (const cb of h.afterCallbacks) await cb();

      expect(h.logEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          entityId: "host-1",
          eventType: "PLATFORM_PAYMENT_STOPPED",
          data: { reason, host_id: "host-1", term_months: 6 },
        }),
      );
      expect(h.alertStoppedPayment).toHaveBeenCalledWith({ reason, hostName: "Peaks Homestay", hostId: "host-1" });
      // The slip was not checked and still works: not one for an admin to settle by hand.
      expect(h.alertStrandedPayment).not.toHaveBeenCalled();
    });

    // An admin can move a host who owes an invoice to Commission or Free. Paying
    // for Fixed Rate then succeeded, and the old invoice closed their bookings at once.
    it.each(["commission", "free"])("refuses a host on %s who still owes an old invoice", async (plan_type) => {
      const supabase = signIn(h, {
        tables: { hosts: { data: { ...HOST, plan_type } }, ...noDuplicates(), invoices: { data: [{ id: "inv-old" }] } },
      });
      const { status, body } = await readJson(await post());
      expect(status).toBe(402);
      expect(body).toEqual({ error: "Pay your open invoice before buying a new term." });
      expect(h.callEasySlipV2).not.toHaveBeenCalled();
      expect(supabase.rpc).not.toHaveBeenCalled();
    });

    it("refuses when the invoices cannot be read", async () => {
      const supabase = signIn(h, {
        tables: { hosts: { data: HOST }, ...noDuplicates(), invoices: { data: null, error: { message: "timeout" } } },
      });
      expect((await post()).status).toBe(500);
      expect(h.callEasySlipV2).not.toHaveBeenCalled();
      expect(supabase.rpc).not.toHaveBeenCalled();
    });

    // Issuing the renewal moved the term on, so the bill and the term end on the same day.
    // It is a debt all the same once it was ever marked paid, or when it is another period's.
    it.each([
      ["was marked paid before", { paid_at: "2026-08-01T03:00:00Z" }],
      ["is for an older period", { period_end: "2026-06-30" }],
    ])("refuses a host whose unpaid invoice %s", async (_label, over) => {
      const supabase = signIn(h, {
        tables: {
          hosts: { data: { ...HOST, plan_type: "fixed_rate", fixed_rate_term_ends_at: RENEWAL.period_end } },
          ...noDuplicates(),
          invoices: { data: [{ ...RENEWAL, ...over }] },
        },
      });
      expect((await post()).status).toBe(402);
      expect(h.callEasySlipV2).not.toHaveBeenCalled();
      expect(supabase.rpc).not.toHaveBeenCalled();
    });

    // Mirrors /plan/switch, which quotes a renewing host without the wallet gate.
    it("does not refuse a renewing host over a negative wallet", async () => {
      mockClient({ plan_type: "fixed_rate", fixed_rate_term_ends_at: "2026-08-31", wallet_balance: -500 });
      await expect(readJson(await post())).resolves.toMatchObject({ status: 200 });
    });

    it.each([
      ["lapsed", "2026-07-31"],
      ["running", "2026-08-31"],
    ])("refuses a Fixed Rate host with a %s term who still owes an invoice", async (_, endsAt) => {
      const supabase = signIn(h, {
        tables: {
          hosts: { data: { ...HOST, plan_type: "fixed_rate", fixed_rate_term_ends_at: endsAt } },
          ...noDuplicates(),
          invoices: { data: [{ id: "inv-open" }] },
        },
      });
      const { status } = await readJson(await post());
      expect(status).toBe(402);
      expect(h.callEasySlipV2).not.toHaveBeenCalled();
      expect(supabase.rpc).not.toHaveBeenCalled();
    });

    it("refuses when the platform has no receiving account configured", async () => {
      h.getBillingConfig.mockResolvedValue(
        makeBillingConfig({ fixed_rate_amount: 1500, promptpay_id: null, bank_account_number: null }),
      );
      await expect(readJson(await post())).resolves.toMatchObject({ status: 503 });
      expect(h.callEasySlipV2).not.toHaveBeenCalled();
    });
  });

  // After EasySlip verifies a slip it will never verify it again, so a refusal
  // from then on is the only record of a real transfer.
  describe("a verified slip that is refused", () => {
    it("is logged with what an admin needs to settle it", async () => {
      h.callEasySlipV2.mockResolvedValue(easySlipSuccess(1));
      await post();
      for (const cb of h.afterCallbacks) await cb();

      expect(h.logEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          eventType: "PLATFORM_PAYMENT_REJECTED",
          data: expect.objectContaining({
            reason: "amount_mismatch",
            host_id: "host-1",
            expected_amount: STUB,
            slip_amount: 1,
            trans_ref: "TXN-123",
            slip_path: expect.stringMatching(/^plan-activation\/host-1\//),
          }),
        }),
      );
      expect(h.alertStrandedPayment).toHaveBeenCalledWith({
        kind: "plan_activation",
        reason: "amount_mismatch",
        hostName: "Peaks Homestay",
        hostId: "host-1",
        expectedAmount: STUB,
        slipAmount: 1,
        transRef: "TXN-123",
      });
      expect(h.notifyPlatformPayment).not.toHaveBeenCalled();
    });

    it("is not logged when EasySlip itself could not verify it", async () => {
      h.callEasySlipV2.mockResolvedValue({
        success: false,
        error: { code: "INVALID", message: "unreadable" },
      } as unknown as EasySlipV2Response);
      await post();
      for (const cb of h.afterCallbacks) await cb();
      expect(h.logEvent).not.toHaveBeenCalled();
    });

    // Two activations with two different slips can both clear the active-term
    // check; the RPC re-checks it under the host lock.
    it("maps the RPC's ALREADY_ACTIVE to a 409 and logs it", async () => {
      mockClient({}, { activate_fixed_rate_plan: { error: { message: "ALREADY_ACTIVE" } } });
      await expect(readJson(await post())).resolves.toMatchObject({ status: 409 });
      for (const cb of h.afterCallbacks) await cb();
      expect(h.logEvent).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ reason: "already_active" }) }),
      );
    });
  });

  describe("a good activation", () => {
    it("records the invoice and flips the plan in one call", async () => {
      const supabase = mockClient();
      const { status, body } = await readJson(await post({ term_months: "6" }));

      expect(status).toBe(200);
      expect(body).toMatchObject({
        success: true,
        verified: true,
        plan_type: "fixed_rate",
        invoice_id: "inv-new",
        amount: SIX_MONTH_TOTAL,
        period_end: "2027-02-28",
      });
      expect(supabase.rpc).toHaveBeenCalledWith(
        "activate_fixed_rate_plan",
        expect.objectContaining({
          p_host_id: "host-1",
          p_slip_trans_ref: "TXN-123",
          p_created_by: "Peaks Homestay",
        }),
      );
    });

    // Owner, 2026-11-27: refusing it stranded a real transfer. It goes through
    // and the admins are told to check the slip.
    it("activates a slip paid to another account and flags it for an admin", async () => {
      h.getBillingConfig.mockResolvedValue(
        makeBillingConfig({ fixed_rate_amount: 1500, promptpay_id: "0899999999", bank_account_number: null }),
      );
      const supabase = mockClient();
      const { body } = await readJson(await post());
      expect(body).toMatchObject({ success: true, verified: true });
      expect(rpcArgs(supabase)).toMatchObject({ p_amount: STUB });

      for (const cb of h.afterCallbacks) await cb();
      expect(h.notifyPlatformPayment).toHaveBeenCalledWith(expect.objectContaining({ receiverUnverified: true }));
      expect(h.logEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          eventType: "INVOICE_PAID",
          data: expect.objectContaining({ receiver_unverified: true, receiver: { account: { proxy: { type: "MSISDN", account: "xxx-xxx-5678" } } }.account }),
        }),
      );
      expect(h.logEvent).not.toHaveBeenCalledWith(expect.objectContaining({ eventType: "PLATFORM_PAYMENT_REJECTED" }));
    });

    it("logs the payment and the plan change after the response is sent", async () => {
      await post({ term_months: "6" });
      expect(h.logEvent).not.toHaveBeenCalled();

      for (const cb of h.afterCallbacks) await cb();
      expect(h.logEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          entityType: "billing",
          data: expect.objectContaining({ amount: SIX_MONTH_TOTAL, activation: true }),
        }),
      );
      expect(h.logEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          entityType: "host",
          data: expect.objectContaining({ from: "commission", to: "fixed_rate", immediate: true }),
        }),
      );
      expect(h.notifyPlatformPayment).toHaveBeenCalledExactlyOnceWith({
        kind: "plan_activation",
        hostName: "Peaks Homestay",
        hostId: "host-1",
        amount: SIX_MONTH_TOTAL,
        transRef: "TXN-123",
        receiver: { account: { proxy: { type: "MSISDN", account: "xxx-xxx-5678" } } },
        receiverUnverified: false,
      });
      expect(h.logEvent.mock.calls[0][0].data).not.toHaveProperty("receiver_unverified");
    });
  });

  // Nothing may be persisted unless the slip is good — an abandoned or failed
  // payment must leave no invoice and no plan change behind.
  describe("nothing is written unless the slip verifies", () => {
    const expectNoWrite = async () => {
      const supabase = mockClient();
      await post();
      expect(supabase.rpc).not.toHaveBeenCalled();
      return supabase;
    };

    it("when EasySlip declines the slip", async () => {
      h.callEasySlipV2.mockResolvedValue({
        success: false,
        error: { code: "INVALID", message: "unreadable" },
      } as unknown as EasySlipV2Response);
      await expectNoWrite();
    });

    it("when the slip is too old", async () => {
      h.callEasySlipV2.mockResolvedValue(easySlipSuccess(STUB, "2020-01-01T00:00:00Z"));
      const { body } = await readJson(await post());
      expect(body).toMatchObject({ verified: false });
      await expectNoWrite();
    });


    it("when the term is not one that is configured", async () => {
      const supabase = mockClient();
      const { status } = await readJson(await post({ term_months: "4" }));
      expect(status).toBe(400);
      // Refused before the metered EasySlip call, not after.
      expect(h.callEasySlipV2).not.toHaveBeenCalled();
      expect(supabase.rpc).not.toHaveBeenCalled();
    });
  });

  describe("duplicate slips", () => {
    it.each(["invoices", "wallet_transactions", "bookings", "date_change_requests"])(
      "rejects a slip already recorded in %s",
      async (table) => {
        const supabase = signIn(h, {
          tables: {
            hosts: { data: HOST },
            ...noDuplicates(),
            // Invoices are read twice: open ones first, then the slip's hash.
            [table]: table === "invoices" ? [{ data: [] }, { data: [{ id: "existing" }] }] : { data: [{ id: "existing" }] },
          },
        });
        const { status, body } = await readJson(await post());
        expect(status).toBe(409);
        expect(body).toMatchObject({ duplicate: true });
        expect(supabase.rpc).not.toHaveBeenCalled();
      },
    );

    // Two requests can clear the hash check at once; the unique index on
    // invoices.slip_trans_ref is what actually stops the second one.
    it("maps the unique-index violation to a 409, not a 500", async () => {
      mockClient({}, {
        activate_fixed_rate_plan: {
          error: { message: 'duplicate key value violates unique constraint "idx_invoices_slip_trans_ref"' },
        },
      });
      await expect(readJson(await post()))
        .resolves.toMatchObject({ status: 409, body: { duplicate: true } });
    });

    it("still reports an unrelated RPC failure as a 500", async () => {
      mockClient({}, { activate_fixed_rate_plan: { error: { message: "HOST_NOT_FOUND" } } });
      await expect(readJson(await post())).resolves.toMatchObject({ status: 500 });
    });
  });

  describe("guards", () => {
    it("turns away a signed-out caller", async () => {
      signOut(h);
      await expect(readJson(await post()))
        .resolves.toEqual({ status: 401, body: { error: "Unauthorized" } });
    });

    it("lets a host whose term has already ended pay for a new one", async () => {
      mockClient({ plan_type: "fixed_rate", fixed_rate_term_ends_at: "2026-07-31" });
      await expect(readJson(await post())).resolves.toMatchObject({ status: 200 });
    });

    it("rejects a file that is not an image", async () => {
      await expect(readJson(await post({ file: slipFile("x.pdf", "application/pdf") })))
        .resolves.toEqual({ status: 400, body: { error: "Invalid file" } });
    });

    it("refuses when slip verification is not configured", async () => {
      vi.stubEnv("EASYSLIP_API_KEY", "");
      await expect(readJson(await post())).resolves.toMatchObject({ status: 503 });
    });
  });

  describe("rate limiting", () => {
    // Every call reaches the metered EasySlip API before any DB write.
    it("cuts off a burst from one address", async () => {
      const ip = uniqueIp();
      const fire = () =>
        POST(makeFormRequest(
          "/api/host/plan/activate",
          { file: slipFile(), term_months: "1" },
          { ip },
        ));

      const statuses: number[] = [];
      for (let i = 0; i < 7; i++) statuses.push((await fire()).status);

      expect(statuses.filter((s) => s === 429).length).toBeGreaterThan(0);
      expect(statuses.slice(0, 5).every((s) => s !== 429)).toBe(true);
    });
  });
});
