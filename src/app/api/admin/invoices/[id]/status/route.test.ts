import { beforeEach, describe, expect, it, vi } from "vitest";
import { PATCH } from "./route";
import { signIn, signOut } from "../../../../../../../test/helpers/auth";
import { makeRequest, readJson } from "../../../../../../../test/helpers/request";
import type { QueryResponse } from "../../../../../../../test/helpers/supabase";

const h = vi.hoisted(() => ({
  createServerSupabaseClient: vi.fn(),
  createServiceRoleClient: vi.fn(),
  isAdmin: vi.fn(),
  logEvent: vi.fn(),
  afterCallbacks: [] as Array<() => unknown>,
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: h.createServerSupabaseClient,
  createServiceRoleClient: h.createServiceRoleClient,
}));
vi.mock("@/lib/admin", () => ({ isAdmin: h.isAdmin }));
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

const INVOICE = { id: "inv-1", host_id: "host-1", amount: 9000, period_start: "2027-01-01", period_end: "2027-12-31" };

const scenario = (invoices: QueryResponse = { data: INVOICE }, cancel: QueryResponse = { data: true }) =>
  signIn(h, { tables: { platform_admins: { data: { name: "Root" } }, invoices }, rpc: { cancel_open_invoice: cancel } });

const patch = (status: string) =>
  PATCH(makeRequest("/api/admin/invoices/inv-1/status", { method: "PATCH", body: { status } }), { params: Promise.resolve({ id: "inv-1" }) });

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  h.afterCallbacks.length = 0;
});

describe("PATCH /api/admin/invoices/[id]/status", () => {
  // The function also moves the host's term back; a plain status update would leave them a term nobody paid for.
  it("cancels through the database function, never by writing the status", async () => {
    const sc = scenario();
    await expect(readJson(await patch("cancelled"))).resolves.toEqual({ status: 200, body: { success: true } });
    expect(sc.rpc).toHaveBeenCalledWith("cancel_open_invoice", { p_invoice_id: "inv-1", p_cancelled_by: "Root" });
    expect(sc.builderFor("invoices").update).not.toHaveBeenCalled();

    for (const cb of h.afterCallbacks) await cb();
    expect(h.logEvent).toHaveBeenCalledWith(expect.objectContaining({
      entityId: "inv-1",
      eventType: "INVOICE_CANCELLED",
      actorType: "admin",
      data: { host_id: "host-1", amount: 9000, period_start: "2027-01-01", period_end: "2027-12-31", cancelled_by: "Root" },
    }));
  });

  it.each([
    ["is paid or already cancelled", { data: INVOICE }, { data: false }, 409],
    ["does not exist", { data: null }, { data: false }, 404],
    ["could not be cancelled", { data: INVOICE }, { data: null, error: { message: "db down" } }, 500],
  ])("says so, and logs nothing, when the invoice %s", async (_label, invoices, cancel, status) => {
    scenario(invoices, cancel);
    expect((await patch("cancelled")).status).toBe(status);
    expect(h.afterCallbacks).toHaveLength(0);
  });

  it("marks an invoice paid, with the time", async () => {
    const sc = scenario();
    expect((await patch("paid")).status).toBe(200);
    expect(sc.builderFor("invoices").update).toHaveBeenCalledWith({ status: "paid", updated_by: "Root", paid_at: expect.any(String) });
    expect(sc.rpc).not.toHaveBeenCalled();
  });

  // From a page opened before the host moved plan: paid, it would be for a term they no longer have.
  it("will not bring a cancelled invoice back", async () => {
    const sc = scenario({ data: null });
    expect((await patch("paid")).status).toBe(409);
    expect(sc.builderFor("invoices").neq).toHaveBeenCalledWith("status", "cancelled");
    expect(h.afterCallbacks).toHaveLength(0);
  });

  it("refuses a status it does not know, a host, and a signed-out caller", async () => {
    scenario();
    expect((await patch("refunded")).status).toBe(400);
    signIn(h, { admin: false });
    expect((await patch("cancelled")).status).toBe(401);
    signOut(h);
    expect((await patch("cancelled")).status).toBe(401);
  });
});
