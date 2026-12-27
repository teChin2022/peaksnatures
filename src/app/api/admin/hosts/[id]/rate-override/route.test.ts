import { beforeEach, describe, expect, it, vi } from "vitest";
import { PATCH } from "./route";
import { signIn, signOut, sessionError } from "../../../../../../../test/helpers/auth";
import { makeRequest, readJson } from "../../../../../../../test/helpers/request";
import type { QueryResponse } from "../../../../../../../test/helpers/supabase";

const h = vi.hoisted(() => ({
  createServerSupabaseClient: vi.fn(),
  createServiceRoleClient: vi.fn(),
  isAdmin: vi.fn(),
  afterCallbacks: [] as Array<() => unknown>,
  logEvent: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: h.createServerSupabaseClient,
  createServiceRoleClient: h.createServiceRoleClient,
}));
vi.mock("@/lib/admin", () => ({ isAdmin: h.isAdmin }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (cb: () => unknown) => {
    h.afterCallbacks.push(cb);
  },
}));
vi.mock("@/lib/history-log", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/history-log")>()),
  logEvent: h.logEvent,
}));

const HOST_ID = "host-1";
const before = { commission_pct_override: 4, quick_commission_pct_override: null, fixed_rate_override: null };
const patch = (body: Record<string, unknown>) =>
  PATCH(makeRequest(`/api/admin/hosts/${HOST_ID}/rate-override`, { method: "PATCH", body }), {
    params: Promise.resolve({ id: HOST_ID }),
  });
const withHost = (update: QueryResponse = {}) =>
  signIn(h, { tables: { platform_admins: { data: { name: "Root" } }, hosts: [{ data: before }, update] } });

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  h.afterCallbacks.length = 0;
  h.logEvent.mockReset().mockResolvedValue(undefined);
  withHost();
});

describe("PATCH /api/admin/hosts/[id]/rate-override", () => {
  it("saves the rates sent, and null puts a host back on the platform rate", async () => {
    const sc = withHost();
    const body = { commission_pct_override: null, quick_commission_pct_override: 2.5, fixed_rate_override: 750 };

    await expect(readJson(await patch(body))).resolves.toEqual({ status: 200, body: { success: true } });
    expect(sc.builderFor("hosts", 1).update).toHaveBeenCalledWith({ ...body, updated_by: "Root" });
  });

  it("leaves a rate that was not sent alone", async () => {
    const sc = withHost();
    await patch({ fixed_rate_override: 750 });
    expect(sc.builderFor("hosts", 1).update).toHaveBeenCalledWith({ fixed_rate_override: 750, updated_by: "Root" });
  });

  it("records the old and new rates", async () => {
    await patch({ commission_pct_override: 3 });
    for (const cb of h.afterCallbacks) await cb();
    expect(h.logEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        entityId: HOST_ID,
        actorId: "user-1",
        data: { previous: before, new: { ...before, commission_pct_override: 3 }, set_by: "Root" },
      }),
    );
  });

  // 0 is refused because billing reads it as "not set" and charges the platform rate.
  it.each([
    { commission_pct_override: 150 },
    { commission_pct_override: -1 },
    { commission_pct_override: 0 },
    { commission_pct_override: "5" },
    { quick_commission_pct_override: 100.5 },
    { quick_commission_pct_override: 0 },
    { fixed_rate_override: -900 },
    { fixed_rate_override: 0 },
    { fixed_rate_override: 899.5 },
  ])("refuses %o before reading or writing", async (body) => {
    const sc = withHost();
    const res = await readJson(await patch(body));
    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: "A commission must be above 0 and at most 100, and the monthly price a whole number of baht above 0.",
    });
    expect(sc.calls).toHaveLength(0);
  });

  it("accepts 100, the highest rate", async () => {
    expect((await patch({ commission_pct_override: 100 })).status).toBe(200);
  });

  it("refuses anyone who is not an admin", async () => {
    signOut(h);
    expect((await patch({ commission_pct_override: 3 })).status).toBe(401);
    sessionError(h);
    expect((await patch({ commission_pct_override: 3 })).status).toBe(401);
    signIn(h, { admin: false });
    expect((await patch({ commission_pct_override: 3 })).status).toBe(401);
  });

  it("reports 500 when the save fails, and logs nothing", async () => {
    withHost({ error: { message: "constraint" } });
    await expect(readJson(await patch({ commission_pct_override: 3 }))).resolves.toEqual({
      status: 500,
      body: { error: "Failed to update rate override" },
    });
    expect(h.afterCallbacks).toHaveLength(0);
  });
});
