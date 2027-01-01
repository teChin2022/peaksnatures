import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { signIn, signOut } from "../../../../../../test/helpers/auth";
import { makeRequest, readJson } from "../../../../../../test/helpers/request";
import { makeBillingConfig } from "../../../../../../test/fixtures/db";
import type { QueryResponse } from "../../../../../../test/helpers/supabase";
import { LOW_WALLET_THRESHOLD } from "@/lib/wallet-thresholds";

const h = vi.hoisted(() => ({
  createServerSupabaseClient: vi.fn(),
  createServiceRoleClient: vi.fn(),
  logEvent: vi.fn(),
  afterCallbacks: [] as Array<() => unknown>,
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: h.createServerSupabaseClient,
  createServiceRoleClient: h.createServiceRoleClient,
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

// The real billing module, with only the config read stubbed — the pricing this
// route returns to the host is exactly what production computes.
const getBillingConfig = vi.fn();
vi.mock("@/lib/billing", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/billing")>()),
  getBillingConfig: () => getBillingConfig(),
}));

const CONFIG = makeBillingConfig({ fixed_rate_amount: 1500 });

const baseHost: {
  id: string;
  name: string;
  plan_type: string;
  plan_free_expires_at: string | null;
  fixed_rate_override: number | null;
  fixed_rate_term_months: number | null;
  fixed_rate_term_ends_at: string | null;
  plan_pending_type: string | null;
  wallet_balance: number | null;
} = {
  id: "host-1",
  name: "Peaks Homestay",
  plan_type: "commission",
  plan_free_expires_at: null,
  fixed_rate_override: null,
  fixed_rate_term_months: null,
  fixed_rate_term_ends_at: null,
  plan_pending_type: null,
  wallet_balance: 5000,
};

type HostRow = Partial<typeof baseHost>;

/** What the cron issues when a 12-month term runs out; issuing it moved the host's term on. */
const RENEWAL = {
  id: "inv-renewal", amount: 15300, status: "overdue", due_date: "2026-08-01", paid_at: null,
  period_start: "2026-08-01", period_end: "2027-07-31",
};

function mockClient(host: HostRow = {}, extra: Record<string, unknown> = {}) {
  return signIn(h, {
    tables: {
      hosts: { data: { ...baseHost, ...host } },
      invoices: { data: [] },
      ...extra,
    },
  });
}

const post = (body: Record<string, unknown>) =>
  POST(makeRequest("/api/host/plan/switch", { body }));

/**
 * The `.update()` payload written to `hosts`, or null if none was. The route
 * reads `hosts` before it writes, so this scans every builder rather than
 * assuming which `.from("hosts")` call did the writing.
 */
const hostUpdate = (supabase: ReturnType<typeof mockClient>) => {
  for (const { table, builder } of supabase.calls) {
    if (table !== "hosts") continue;
    const update = builder.update as ReturnType<typeof vi.fn>;
    if (update.mock.calls.length) return update.mock.calls[0][0] as Record<string, unknown>;
  }
  return null;
};

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  h.afterCallbacks.length = 0;
  getBillingConfig.mockResolvedValue(CONFIG);
  mockClient();
  vi.useFakeTimers();
  // 20 Aug: 12 of 31 days left, so every quote below is prorated.
  vi.setSystemTime(new Date("2026-08-20T06:00:00Z"));
  return () => vi.useRealTimers();
});

describe("POST /api/host/plan/switch", () => {
  describe("starting Fixed Rate", () => {
    it("quotes the prorated rest of the month for a monthly plan", async () => {
      const { status, body } = await readJson(
        await post({ plan_type: "fixed_rate", term_months: 1 }),
      );
      expect(status).toBe(402);
      expect(body).toMatchObject({
        error: "PAYMENT_REQUIRED",
        plan_type: "fixed_rate",
        amount: 581,
        stub_amount: 581,
        term_amount: 0,
        period_start: "2026-08-20",
        period_end: "2026-08-31",
        term_months: 1,
        prorated_days: 12,
      });
    });

    it("quotes the stub plus the discounted term for a prepaid plan", async () => {
      const { body } = await readJson(await post({ plan_type: "fixed_rate", term_months: 6 }));
      expect(body).toMatchObject({
        error: "PAYMENT_REQUIRED",
        amount: 8681, // 581 + 1500 × 6 × 0.90
        stub_amount: 581,
        term_amount: 8100,
        period_end: "2027-02-28",
        discount_pct: 10,
      });
    });

    // The quote is a price tag, not a commitment. If it wrote anything, an
    // abandoned payment would leave a host owing money for a plan they never got.
    it("writes nothing at all", async () => {
      const supabase = mockClient();
      await post({ plan_type: "fixed_rate", term_months: 6 });
      expect(hostUpdate(supabase)).toBeNull();
      expect(supabase.builderFor("hosts").insert).not.toHaveBeenCalled();
      // Read once, for an open invoice; never written.
      expect(supabase.calls.filter((c) => c.table === "invoices")).toHaveLength(1);
      expect(supabase.builderFor("invoices").insert).not.toHaveBeenCalled();
      expect(supabase.rpc).not.toHaveBeenCalled();
      expect(h.afterCallbacks).toHaveLength(0);
    });

    it("quotes a free host on the same terms as a commission host", async () => {
      mockClient({ plan_type: "free", plan_free_expires_at: "2026-08-01T00:00:00Z" });
      const { status, body } = await readJson(
        await post({ plan_type: "fixed_rate", term_months: 1 }),
      );
      expect(status).toBe(402);
      expect(body).toMatchObject({ error: "PAYMENT_REQUIRED", amount: 581 });
    });

    // An admin can move a host who owes an invoice off Fixed Rate. Nothing asked
    // for it here, so they paid for a new term and the old invoice blocked it.
    it.each(["commission", "free"])("demands an old unpaid invoice before quoting a host on %s", async (plan_type) => {
      const supabase = mockClient({ plan_type }, { invoices: { data: [{ id: "inv-old", amount: 1500, due_date: "2026-08-01" }] } });
      const { status, body } = await readJson(await post({ plan_type: "fixed_rate", term_months: 1 }));
      expect(status).toBe(402);
      expect(body).toEqual({ error: "UNPAID_INVOICE", invoice_id: "inv-old", amount: 1500, due_date: "2026-08-01" });
      expect(supabase.builderFor("invoices").in).toHaveBeenCalledWith("status", ["pending", "overdue"]);
    });

    it("refuses a term that is not configured", async () => {
      await expect(readJson(await post({ plan_type: "fixed_rate", term_months: 4 })))
        .resolves.toMatchObject({ status: 400 });
    });
  });

  describe("switching to Commission", () => {
    // An invoice closes bookings on Fixed Rate only, so it does not stand in the way here.
    it("does not ask a Free host for an old invoice", async () => {
      mockClient({ plan_type: "free" }, { invoices: { data: [{ id: "inv-old", amount: 1500, due_date: "2026-08-01" }] } });
      await expect(readJson(await post({ plan_type: "commission" }))).resolves.toMatchObject({ status: 200 });
    });

    it("applies immediately and clears the Fixed Rate term", async () => {
      const supabase = mockClient({
        plan_type: "fixed_rate",
        fixed_rate_term_months: 6,
        fixed_rate_term_ends_at: "2027-02-28",
      });
      const { status, body } = await readJson(await post({ plan_type: "commission" }));

      expect(status).toBe(200);
      expect(body).toMatchObject({ plan_type: "commission", applied_immediately: true });
      expect(hostUpdate(supabase)).toMatchObject({
        plan_type: "commission",
        fixed_rate_term_months: null,
        fixed_rate_term_started_at: null,
        fixed_rate_term_ends_at: null,
        plan_pending_type: null,
        plan_free_expires_at: null,
      });
    });

    it("records the forfeited days, which the host row no longer remembers", async () => {
      mockClient({
        plan_type: "fixed_rate",
        fixed_rate_term_months: 6,
        fixed_rate_term_ends_at: "2026-08-31",
      });
      const { body } = await readJson(await post({ plan_type: "commission" }));
      expect(body).toMatchObject({ forfeited_days: 12 }); // 20–31 Aug inclusive

      for (const cb of h.afterCallbacks) await cb();
      expect(h.logEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            from: "fixed_rate",
            to: "commission",
            immediate: true,
            forfeited_days: 12,
            forfeited_term_ends_at: "2026-08-31",
          }),
        }),
      );
    });

    it("reports no forfeiture when there was no term to lose", async () => {
      const { body } = await readJson(await post({ plan_type: "commission" })) as {
        body: Record<string, unknown>;
      };
      // A free host leaves nothing behind.
      expect(body).not.toHaveProperty("forfeited_days");
    });

    // Coming from Free and leaving Fixed Rate land on the same gate.
    describe.each(["free", "fixed_rate"])("the wallet gate, from %s", (plan) => {
      it.each([-100, 0, 1, LOW_WALLET_THRESHOLD - 1])("blocks a ฿%i wallet", async (balance) => {
        const supabase = mockClient({ plan_type: plan, wallet_balance: balance });
        const { status, body } = await readJson(await post({ plan_type: "commission" }));
        expect(status).toBe(402);
        expect(body).toMatchObject({
          error: "WALLET_LOW",
          wallet_balance: balance,
          required: LOW_WALLET_THRESHOLD,
        });
        expect(hostUpdate(supabase)).toBeNull();
      });

      it.each([LOW_WALLET_THRESHOLD, LOW_WALLET_THRESHOLD + 1])(
        "lets a ฿%i wallet through",
        async (balance) => {
          mockClient({ plan_type: plan, wallet_balance: balance });
          const { status } = await readJson(await post({ plan_type: "commission" }));
          expect(status).toBe(200);
        },
      );

      it("treats a null balance as empty", async () => {
        mockClient({ plan_type: plan, wallet_balance: null });
        const { body } = await readJson(await post({ plan_type: "commission" }));
        expect(body).toMatchObject({ error: "WALLET_LOW", wallet_balance: 0 });
      });
    });

    // Trapped: billed for the old term again, a host could neither change plan nor pick another term.
    describe("with an unpaid renewal", () => {
      const trapped = (host: HostRow = {}, rpc: Record<string, QueryResponse> = { cancel_open_invoice: { data: true } }) =>
        signIn(h, {
          tables: {
            hosts: { data: { ...baseHost, plan_type: "fixed_rate", fixed_rate_term_months: 12, fixed_rate_term_ends_at: RENEWAL.period_end, ...host } },
            invoices: { data: [RENEWAL] },
          },
          rpc,
        });

      it("cancels the bill, then changes the plan, and forfeits nothing", async () => {
        const supabase = trapped();
        expect((await post({ plan_type: "commission" })).status).toBe(200);
        expect(supabase.rpc).toHaveBeenCalledWith("cancel_open_invoice", { p_invoice_id: "inv-renewal", p_cancelled_by: "Peaks Homestay" });
        expect(hostUpdate(supabase)).toMatchObject({ plan_type: "commission", fixed_rate_term_ends_at: null });

        for (const cb of h.afterCallbacks) await cb();
        expect(h.logEvent).toHaveBeenCalledWith(expect.objectContaining({
          entityId: "inv-renewal",
          eventType: "INVOICE_CANCELLED",
          data: { host_id: "host-1", amount: 15300, period_start: "2026-08-01", period_end: "2027-07-31", replaced_by: "commission" },
        }));
        const change = h.logEvent.mock.calls.map(([event]) => event).find((event) => event.eventType === "PLAN_CHANGED");
        expect(change.data).toEqual({ from: "fixed_rate", to: "commission", immediate: true });
      });

      it("cancels nothing while the wallet is too low for Commission", async () => {
        const supabase = trapped({ wallet_balance: LOW_WALLET_THRESHOLD - 1 });
        const { body } = await readJson(await post({ plan_type: "commission" }));
        expect(body).toMatchObject({ error: "WALLET_LOW" });
        expect(supabase.rpc).not.toHaveBeenCalled();
      });

      // Paid in another tab a moment ago, say: the plan stays, and the host reads the page again.
      it.each([
        ["was paid in the meantime", { cancel_open_invoice: { data: false } }, 409],
        ["cannot be cancelled", { cancel_open_invoice: { data: null, error: { message: "db down" } } }, 500],
      ])("leaves the plan alone when the bill %s", async (_label, rpc, status) => {
        const supabase = trapped({}, rpc);
        expect((await post({ plan_type: "commission" })).status).toBe(status);
        expect(hostUpdate(supabase)).toBeNull();
      });

      // The page still showed the bill, so it warned of no days to lose.
      it("keeps a term that was paid after the page was opened", async () => {
        const supabase = mockClient({ plan_type: "fixed_rate", fixed_rate_term_ends_at: RENEWAL.period_end });
        const { status, body } = await readJson(await post({ plan_type: "commission", invoice_id: "inv-renewal" }));
        expect(status).toBe(409);
        expect(body).toEqual({ error: "INVOICE_CHANGED" });
        expect(hostUpdate(supabase)).toBeNull();
      });

      it("quotes another term from the day the unpaid one began, and cancels nothing yet", async () => {
        const supabase = trapped();
        const { status, body } = await readJson(await post({ plan_type: "fixed_rate", term_months: 1 }));
        expect(status).toBe(402);
        expect(body).toMatchObject({ error: "PAYMENT_REQUIRED", renewal: false, amount: 1500, period_start: "2026-08-01", period_end: "2026-08-31" });
        expect(supabase.rpc).not.toHaveBeenCalled();
        expect(hostUpdate(supabase)).toBeNull();
      });

      // Blocked since the 2nd of that first month: the months they could not use are not sold to them.
      it("quotes from this month when the unpaid term began long ago", async () => {
        vi.setSystemTime(new Date("2026-11-20T06:00:00Z"));
        trapped();
        const { body } = await readJson(await post({ plan_type: "fixed_rate", term_months: 1 }));
        expect(body).toMatchObject({ amount: 1500, period_start: "2026-11-01", period_end: "2026-11-30" });
      });

      it.each(["commission", "fixed_rate"])("still asks for an older debt before changing to %s", async (plan_type) => {
        const supabase = signIn(h, {
          tables: {
            hosts: { data: { ...baseHost, plan_type: "fixed_rate", fixed_rate_term_ends_at: RENEWAL.period_end } },
            invoices: { data: [{ ...RENEWAL, id: "inv-old", amount: 900, period_end: "2026-06-30", due_date: "2026-06-05" }, RENEWAL] },
          },
        });
        const { status, body } = await readJson(await post({ plan_type, term_months: 1 }));
        expect(status).toBe(402);
        expect(body).toMatchObject({ error: "UNPAID_INVOICE", invoice_id: "inv-old", amount: 900 });
        expect(supabase.rpc).not.toHaveBeenCalled();
      });
    });

    it("refuses to go on when the invoices cannot be read", async () => {
      const supabase = mockClient({ plan_type: "fixed_rate" }, { invoices: { data: null, error: { message: "timeout" } } });
      expect((await post({ plan_type: "commission" })).status).toBe(500);
      expect(hostUpdate(supabase)).toBeNull();
    });

    // A fixed-rate host must not be able to walk away from a bill by switching
    // plans, and is told to pay it rather than to top up — the debt is the
    // blocker, not the wallet.
    it("demands the unpaid invoice before the wallet", async () => {
      const supabase = mockClient(
        { plan_type: "fixed_rate", wallet_balance: 0 },
        { invoices: { data: [{ id: "inv-1", amount: 1500, due_date: "2026-08-05" }] } },
      );
      const { status, body } = await readJson(await post({ plan_type: "commission" }));
      expect(status).toBe(402);
      expect(body).toMatchObject({ error: "UNPAID_INVOICE", invoice_id: "inv-1", amount: 1500 });
      expect(hostUpdate(supabase)).toBeNull();
    });
  });

  // A renewal is paid for now and applied now, but the new term picks up where
  // the paid one ends: the days already bought are neither lost nor sold twice.
  describe("renewing Fixed Rate", () => {
    // The reported case. A monthly term paid to the 31st was scheduled for the
    // 1st and only billed then, instead of being bought on the spot.
    it("quotes the new term from the day after the paid one, and writes nothing", async () => {
      const supabase = mockClient({
        plan_type: "fixed_rate",
        fixed_rate_term_months: 1,
        fixed_rate_term_ends_at: "2026-08-31",
      });
      const { status, body } = await readJson(
        await post({ plan_type: "fixed_rate", term_months: 6 }),
      );

      expect(status).toBe(402);
      expect(body).toMatchObject({
        error: "PAYMENT_REQUIRED",
        renewal: true,
        amount: 8100, // 1500 × 6 × 0.90 — no stub: 20–31 Aug is already paid
        stub_amount: 0,
        period_start: "2026-09-01",
        period_end: "2027-02-28",
        term_months: 6,
      });
      expect(hostUpdate(supabase)).toBeNull();
      expect(h.afterCallbacks).toHaveLength(0);
    });

    it("starts after a longer term too, however far off its end is", async () => {
      mockClient({
        plan_type: "fixed_rate",
        fixed_rate_term_months: 6,
        fixed_rate_term_ends_at: "2027-02-28",
      });
      const { body } = await readJson(await post({ plan_type: "fixed_rate", term_months: 12 }));
      expect(body).toMatchObject({
        renewal: true,
        amount: 14400, // 1500 × 12 × 0.80
        period_start: "2027-03-01",
        period_end: "2028-02-29",
      });
    });

    // A term is still active on its last day, so it is renewed, not re-activated.
    it("renews on the term's last day from the next day", async () => {
      mockClient({ plan_type: "fixed_rate", fixed_rate_term_months: 1, fixed_rate_term_ends_at: "2026-08-20" });
      const { status, body } = await readJson(await post({ plan_type: "fixed_rate", term_months: 6 }));
      expect(status).toBe(402);
      expect(body).toMatchObject({
        renewal: true,
        amount: 8632, // 1500 × 11/31 for 21–31 Aug, plus 8100
        period_start: "2026-08-21",
      });
    });

    // /plan/activate refuses this before EasySlip; quoting it would have the
    // host transfer money for a renewal that cannot go through.
    it("demands the open invoice before quoting a renewal", async () => {
      mockClient(
        { plan_type: "fixed_rate", fixed_rate_term_ends_at: "2026-08-31" },
        { invoices: { data: [{ id: "inv-8", amount: 1500, due_date: "2026-08-25" }] } },
      );
      const { status, body } = await readJson(await post({ plan_type: "fixed_rate", term_months: 6 }));
      expect(status).toBe(402);
      expect(body).toMatchObject({ error: "UNPAID_INVOICE", invoice_id: "inv-8" });
    });
  });

  // Once the term is over there is nothing left to renew. This used to schedule
  // a "renewal" dated the day after a long-gone term, billed in arrears.
  describe("re-activating a lapsed Fixed Rate term", () => {
    it.each([
      ["has ended", "2026-07-31"],
      ["never existed", null],
    ])("quotes the whole month from the 1st when the term %s", async (_, endsAt) => {
      const supabase = mockClient({ plan_type: "fixed_rate", fixed_rate_term_ends_at: endsAt });
      const { status, body } = await readJson(await post({ plan_type: "fixed_rate", term_months: 1 }));

      expect(status).toBe(402);
      expect(body).toMatchObject({
        error: "PAYMENT_REQUIRED",
        amount: 1500,
        stub_amount: 0,
        period_start: "2026-08-01",
        period_end: "2026-08-31",
      });
      expect(hostUpdate(supabase)).toBeNull();
    });

    it("prices a prepaid term from the 1st too", async () => {
      mockClient({ plan_type: "fixed_rate", fixed_rate_term_ends_at: "2026-07-31" });
      const { body } = await readJson(await post({ plan_type: "fixed_rate", term_months: 6 }));
      expect(body).toMatchObject({
        amount: 8100, // 1500 × 6 × 0.90, no stub
        period_start: "2026-08-01",
        period_end: "2027-01-31",
      });
    });

    // A fresh term would leave the old invoice blocking the host anyway.
    it("demands the open invoice before quoting a new term", async () => {
      mockClient(
        { plan_type: "fixed_rate", fixed_rate_term_ends_at: "2026-07-31" },
        { invoices: { data: [{ id: "inv-7", amount: 1500, due_date: "2026-07-05" }] } },
      );
      const { status, body } = await readJson(await post({ plan_type: "fixed_rate", term_months: 1 }));
      expect(status).toBe(402);
      expect(body).toMatchObject({ error: "UNPAID_INVOICE", invoice_id: "inv-7" });
    });
  });

  // Fixed Rate never touches the wallet, so a Commission debt carried across
  // would never be collected — and the switch would lift its booking block.
  describe("the negative-wallet gate", () => {
    it.each(["commission", "free"])("refuses a %s host whose wallet is below zero", async (plan) => {
      const supabase = mockClient({ plan_type: plan, wallet_balance: -1 });
      const { status, body } = await readJson(await post({ plan_type: "fixed_rate", term_months: 1 }));
      expect(status).toBe(402);
      expect(body).toEqual({ error: "WALLET_NEGATIVE", wallet_balance: -1 });
      expect(hostUpdate(supabase)).toBeNull();
    });

    it("lets an empty wallet through to the quote", async () => {
      mockClient({ wallet_balance: 0 });
      await expect(readJson(await post({ plan_type: "fixed_rate", term_months: 1 })))
        .resolves.toMatchObject({ status: 402, body: { error: "PAYMENT_REQUIRED" } });
    });

    it("does not gate a renewal of a term that is still running", async () => {
      mockClient({ plan_type: "fixed_rate", fixed_rate_term_ends_at: "2027-02-28", wallet_balance: -500 });
      await expect(readJson(await post({ plan_type: "fixed_rate", term_months: 6 })))
        .resolves.toMatchObject({ status: 402, body: { error: "PAYMENT_REQUIRED" } });
    });
  });

  describe("guards", () => {
    it("turns away a signed-out caller", async () => {
      signOut(h);
      await expect(readJson(await post({ plan_type: "commission" })))
        .resolves.toEqual({ status: 401, body: { error: "Unauthorized" } });
    });

    it("rejects a plan type a host may not self-select", async () => {
      await expect(readJson(await post({ plan_type: "free" })))
        .resolves.toMatchObject({ status: 400 });
    });

    it("rejects switching to the plan already in use", async () => {
      await expect(readJson(await post({ plan_type: "commission" })))
        .resolves.toEqual({ status: 400, body: { error: "Already on this plan" } });
    });

    it("refuses while another switch is pending", async () => {
      mockClient({ plan_type: "free", plan_pending_type: "fixed_rate" });
      await expect(readJson(await post({ plan_type: "commission" })))
        .resolves.toMatchObject({ status: 400 });
    });
  });
});
