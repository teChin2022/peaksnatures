import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { createSupabaseMock } from "../../../../../test/helpers/supabase";
import { makeRequest } from "../../../../../test/helpers/request";

// Only the Free and Commission alerts: who is read, and what they are sent. The rest of the run has its own modules and tests.
const h = vi.hoisted(() => ({ createServiceRoleClient: vi.fn(), notifyHostAlert: vi.fn(), logEvent: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createServiceRoleClient: h.createServiceRoleClient }));
vi.mock("@/lib/notifications", () => ({ notifyHostAlert: h.notifyHostAlert, sendSms: vi.fn() }));
vi.mock("@/lib/history-log", async (original) => ({ ...(await original<typeof import("@/lib/history-log")>()), logEvent: h.logEvent }));
vi.mock("@/lib/billing", () => ({
  computeFixedRateInvoice: vi.fn(),
  getBillingConfig: vi.fn().mockResolvedValue({}),
  isValidTermMonths: vi.fn(),
  processBillingRetryQueue: vi.fn().mockResolvedValue({}),
}));
vi.mock("./missed-commissions", () => ({ chargeMissedCommissions: vi.fn().mockResolvedValue({}) }));
vi.mock("./guest-ai", () => ({ chargeGuestAiUsage: vi.fn().mockResolvedValue({}) }));

const NONE = { data: [] };
/** The run of 00:01 on 12 Jan in Bangkok. The reads of `hosts`, in the order the run makes them. */
async function run(free: object[], emptyWallets: object[]) {
  const supabase = createSupabaseMock({ tables: { hosts: [{ data: free }, NONE, NONE, NONE, NONE, { data: emptyWallets }, NONE, NONE], invoices: NONE } });
  h.createServiceRoleClient.mockReturnValue(supabase);
  const res = await GET(makeRequest("/api/cron/billing", { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } }));
  return { supabase, body: await res.json(), status: res.status };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-11T17:01:00Z") });
  h.notifyHostAlert.mockResolvedValue({ success: true, channel: "line" });
});
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("GET /api/cron/billing: the one-day alerts", () => {
  it("tells each Free host what their date calls for, and logs only the plan that ends today", async () => {
    const free = (id: string, ends: string) => ({ id, name: id, plan_free_expires_at: `${ends}T00:00:00+00:00` });
    const { supabase, status } = await run([free("stopped", "2027-01-10"), free("choose", "2027-01-11"), free("last-day", "2027-01-12"), free("soon", "2027-01-15")], []);

    expect(status).toBe(200);
    expect(h.notifyHostAlert.mock.calls.map(([host, , subject, action]) => [host.id, subject, action])).toEqual([
      ["stopped", "การจองถูกระงับ", "choosePlan"], ["last-day", "แพลนฟรีหมดวันนี้", "choosePlan"], ["soon", "แพลนฟรีใกล้หมดอายุ", "choosePlan"],
    ]);
    const logged = h.logEvent.mock.calls.map(([event]) => event).filter((event) => event.entityType === "host");
    expect(logged.map((event) => [event.eventType, event.entityId])).toEqual([["PLAN_EXPIRED", "last-day"]]);

    const read = supabase.builderFor("hosts");
    // LINE and email too: these went by SMS only.
    for (const column of ["email", "notification_preference", "line_user_id"]) expect(read.select).toHaveBeenCalledWith(expect.stringContaining(column));
    expect(read.gte).toHaveBeenCalledWith("plan_free_expires_at", "2027-01-10T00:00:00+07:00");
    expect(read.lt).toHaveBeenCalledWith("plan_free_expires_at", "2027-01-16T00:00:00+07:00");
  });

  it("tells a Commission host at ฿0 on their last day and when bookings stop, and leaves the low warning to those with money", async () => {
    const wallet = (id: string, since: string) => ({ id, name: id, wallet_balance: 0, wallet_credit_limit: 0, wallet_negative_since: since });
    const { supabase, body } = await run([], [wallet("today", "2027-01-11T17:00:30Z"), wallet("last-day", "2027-01-11T03:00:00Z"), wallet("stopped", "2027-01-10T03:00:00Z"), wallet("long", "2027-01-02T03:00:00Z")]);

    expect(h.notifyHostAlert.mock.calls.map(([host, sms, , action]) => [host.id, sms, action])).toEqual([
      ["last-day", "กระเป๋าเงินเหลือ ฿0 การจองจะหยุด 13 ม.ค. กรุณาเติมเงิน", "topUp"],
      ["stopped", "การจองใหม่ถูกระงับแล้ว กระเป๋าเงินเหลือ ฿0 กรุณาเติมเงิน", "topUp"],
    ]);
    expect(body).toMatchObject({ results: { wallet_block_notifications: 2 } });
    expect(supabase.builderFor("hosts", 3).gt).toHaveBeenCalledWith("wallet_balance", 0);
    expect(supabase.builderFor("hosts", 5).lte).toHaveBeenCalledWith("wallet_balance", 0);
  });
});
