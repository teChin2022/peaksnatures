import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, PATCH, POST } from "./route";
import { signIn, signOut, sessionError } from "../../../../../test/helpers/auth";
import { makeRequest, readJson } from "../../../../../test/helpers/request";

const mocks = vi.hoisted(() => ({
  createServerSupabaseClient: vi.fn(),
  createServiceRoleClient: vi.fn(),
  afterCallbacks: [] as Array<() => unknown>,
  logEvent: vi.fn(),
  alertAdmins: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: mocks.createServerSupabaseClient,
  createServiceRoleClient: mocks.createServiceRoleClient,
}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (cb: () => unknown) => {
    mocks.afterCallbacks.push(cb);
  },
}));
vi.mock("@/lib/history-log", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/history-log")>()),
  logEvent: mocks.logEvent,
}));
vi.mock("@/lib/admin-alert", () => ({ alertAdmins: mocks.alertAdmins }));

const runAfter = async () => {
  for (const cb of mocks.afterCallbacks.splice(0)) await cb();
};

const HOST = { data: { id: "host-1" } };
const SETTINGS = {
  host_id: "host-1",
  status: "approved",
  requested_at: "2026-11-19T03:00:00Z",
  decided_at: "2026-11-19T04:00:00Z",
  enabled: false,
  can_answer: true,
  can_set_dates: true,
  can_suggest_houses: true,
  can_navigate: true,
  instructions: null,
  daily_reply_cap: 50,
};

const get = () => GET();
const post = () => POST(makeRequest("/api/host/ai-admin", { method: "POST" }));
const patch = (body: unknown) => PATCH(makeRequest("/api/host/ai-admin", { method: "PATCH", body }));

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.afterCallbacks.length = 0;
  mocks.logEvent.mockReset().mockResolvedValue(undefined);
  mocks.alertAdmins.mockReset().mockResolvedValue(undefined);
});

describe("GET /api/host/ai-admin", () => {
  const WALLET = { data: { plan_type: "commission", wallet_balance: 500, phone: "0812345678" } };
  const TODAY = { day: "2026-12-29", replies: 12, amount: "6.00", charged_amount: null, charged_at: null };
  /** What the page reads, in the tables it reads it from; `over` replaces a table. */
  const tables = (over: Record<string, unknown> = {}) => ({
    hosts: [HOST, WALLET],
    host_ai_settings: { data: SETTINGS },
    platform_guest_ai_config: { data: { enabled: true, daily_cap: 1000, price_per_reply: "0.50" } },
    ai_usage_daily: [{ data: [TODAY, { ...TODAY, day: "2026-12-28", replies: 7, amount: "3.50", charged_amount: 4, charged_at: "2026-12-28T17:01:00Z" }] }, { data: [{ replies: 12 }, { replies: 30 }] }],
    homestays: { data: { slug: "pine-creek", is_active: true, faq: [{ question: "จอดรถได้ไหม", answer: "ได้" }], check_in_info: "<p>เลี้ยวซ้าย</p>" } },
    ...over,
  }) as Parameters<typeof signIn>[1] extends { tables?: infer T } ? T : never;
  const read = async (over?: Record<string, unknown>) => {
    const sc = signIn(mocks, { tables: tables(over) });
    const { status, body } = await readJson(await get());
    return { sc, status, body: body as Record<string, unknown> };
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-28T17:30:00Z")); // 00:30 on the 29th in Bangkok
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns the host's own row, usage and page, scoped to its hosts row", async () => {
    const { sc, status, body } = await read();
    expect({ status, body }).toEqual({
      status: 200,
      body: {
        settings: SETTINGS,
        pricePerReply: 0.5,
        usage: { today: 12, month: 19, monthCost: 10 },
        stop: null,
        walletAfter: 493,
        walletFloor: 300,
        missing: [],
        slug: "pine-creek",
        phone: "0812345678",
      },
    });
    expect(sc.builderFor("hosts").eq).toHaveBeenCalledWith("user_id", "user-1");
    expect(sc.builderFor("hosts", 1).eq).toHaveBeenCalledWith("id", "host-1");
    expect(sc.builderFor("host_ai_settings").eq).toHaveBeenCalledWith("host_id", "host-1");
    expect(sc.builderFor("homestays").eq).toHaveBeenCalledWith("host_id", "host-1");
    // This month in Bangkok, and older days still to be charged; then every host's replies today.
    expect(sc.builderFor("ai_usage_daily").eq).toHaveBeenCalledWith("host_id", "host-1");
    expect(sc.builderFor("ai_usage_daily").or).toHaveBeenCalledWith("day.gte.2026-12-01,charged_at.is.null");
    expect(sc.builderFor("ai_usage_daily", 1).select).toHaveBeenCalledWith("replies");
    expect(sc.builderFor("ai_usage_daily", 1).eq).toHaveBeenCalledWith("day", "2026-12-29");
  });

  it("returns null settings and no stop before the host ever asked", async () => {
    const { status, body } = await read({ host_ai_settings: { data: null }, ai_usage_daily: { data: [] }, platform_guest_ai_config: { data: null } });
    expect(status).toBe(200);
    expect(body).toMatchObject({ settings: null, pricePerReply: 0, stop: null, usage: { today: 0, month: 0, monthCost: 0 } });
  });

  it.each([
    ["the platform is off", { platform_guest_ai_config: { data: { enabled: false, daily_cap: 1000, price_per_reply: "0.50" } } }, "platform_off"],
    ["every host together reached the platform's cap", { platform_guest_ai_config: { data: { enabled: true, daily_cap: 42, price_per_reply: "0.50" } } }, "platform_cap"],
    ["the host's own cap is reached", { host_ai_settings: { data: { ...SETTINGS, daily_reply_cap: 12 } } }, "host_cap"],
    ["a Commission wallet would drop under its floor", { hosts: [HOST, { data: { ...WALLET.data, wallet_balance: 306 } }] }, "wallet_low"],
  ])("says why guests get no answer when %s", async (_, over, stop) => {
    expect((await read(over)).body).toMatchObject({ stop });
  });

  it("lets a Fixed Rate wallet run down to zero", async () => {
    const { body } = await read({ hosts: [HOST, { data: { ...WALLET.data, plan_type: "fixed_rate", wallet_balance: 7 } }] });
    expect(body).toMatchObject({ stop: null, walletAfter: 0, walletFloor: 0 });
  });

  it("names the topics with nothing to answer from, and offers no link to a closed homestay", async () => {
    const closed = { slug: "pine-creek", is_active: false, faq: [{ question: "จอดรถได้ไหม", answer: " " }], check_in_info: "<p> </p>" };
    expect((await read({ homestays: { data: closed } })).body).toMatchObject({ missing: ["faq", "info"], slug: null });
    expect((await read({ homestays: { data: null } })).body).toMatchObject({ missing: ["faq", "info"], slug: null });
  });

  it("answers 401 without a session and 404 for a login with no hosts row (staff)", async () => {
    signOut(mocks);
    expect((await get()).status).toBe(401);
    sessionError(mocks);
    expect((await get()).status).toBe(401);
    signIn(mocks, { tables: { hosts: { data: null } } });
    expect((await get()).status).toBe(404);
  });

  // Never a zero or "still answering" for a figure that could not be read.
  it.each([
    ["host_ai_settings", { error: { message: "boom" } }],
    ["platform_guest_ai_config", { error: { message: "boom" } }],
    ["ai_usage_daily", [{ error: { message: "boom" } }, { data: [] }]],
    ["ai_usage_daily", [{ data: [] }, { error: { message: "boom" } }]],
    ["hosts", [HOST, { error: { message: "boom" } }]],
    ["homestays", { error: { message: "boom" } }],
  ])("answers 500 when reading %s fails", async (table, reply) => {
    await expect(read({ [table]: reply })).resolves.toMatchObject({ status: 500, body: { error: "Failed to load" } });
  });
});

describe("POST /api/host/ai-admin", () => {
  const requested = { ...SETTINGS, status: "requested", decided_at: null };

  it("creates the request, logs it and alerts the admins", async () => {
    const sc = signIn(mocks, {
      tables: {
        hosts: [HOST, { data: { name: "บ้านม่อน" } }],
        host_ai_settings: [{ data: null }, { data: requested }],
      },
    });

    await expect(readJson(await post())).resolves.toEqual({ status: 201, body: { settings: requested } });
    expect(sc.builderFor("host_ai_settings", 1).insert).toHaveBeenCalledWith({ host_id: "host-1" });

    await runAfter();
    expect(mocks.logEvent).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: "GUEST_AI_REQUESTED", actorType: "host", actorId: "user-1", entityId: "host-1" }),
    );
    expect(mocks.alertAdmins).toHaveBeenCalledWith(expect.stringContaining("บ้านม่อน"));
  });

  it("re-opens a rejected request", async () => {
    const sc = signIn(mocks, {
      tables: {
        hosts: [HOST, { data: { name: "บ้านม่อน" } }],
        host_ai_settings: [{ data: { status: "rejected" } }, { data: requested }],
      },
    });

    expect((await post()).status).toBe(201);
    const update = sc.builderFor("host_ai_settings", 1);
    expect(update.update).toHaveBeenCalledWith(
      expect.objectContaining({ status: "requested", decided_at: null, decided_by: null }),
    );
    expect(update.eq).toHaveBeenCalledWith("status", "rejected");
  });

  it.each(["requested", "approved", "suspended"])("refuses a new request while %s", async (status) => {
    const sc = signIn(mocks, { tables: { hosts: HOST, host_ai_settings: { data: { status } } } });
    await expect(readJson(await post())).resolves.toEqual({ status: 409, body: { error: "Already requested" } });
    expect(sc.calls.filter((c) => c.table === "host_ai_settings")).toHaveLength(1);
    expect(mocks.afterCallbacks).toHaveLength(0);
  });

  it("answers 409 when a second request races the first (primary key)", async () => {
    signIn(mocks, {
      tables: { hosts: HOST, host_ai_settings: [{ data: null }, { error: { code: "23505", message: "duplicate key" } }] },
    });
    expect((await post()).status).toBe(409);
  });

  it("answers 500 on any other write error", async () => {
    signIn(mocks, { tables: { hosts: HOST, host_ai_settings: [{ data: null }, { error: { message: "boom" } }] } });
    expect((await post()).status).toBe(500);
  });

  it("answers 401 without a session", async () => {
    signOut(mocks);
    expect((await post()).status).toBe(401);
  });
});

describe("PATCH /api/host/ai-admin", () => {
  it("saves the host's settings on an approved assistant only", async () => {
    const saved = { ...SETTINGS, enabled: true, instructions: "ที่จอดรถ 3 คัน" };
    const sc = signIn(mocks, { tables: { hosts: HOST, host_ai_settings: { data: saved } } });

    await expect(readJson(await patch({ enabled: true, instructions: " ที่จอดรถ 3 คัน " }))).resolves.toEqual({
      status: 200,
      body: { settings: saved },
    });
    const update = sc.builderFor("host_ai_settings");
    expect(update.update).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: true, instructions: "ที่จอดรถ 3 คัน" }),
    );
    expect(update.eq).toHaveBeenCalledWith("host_id", "host-1");
    expect(update.eq).toHaveBeenCalledWith("status", "approved");

    await runAfter();
    // The instructions text itself never reaches the audit log.
    expect(mocks.logEvent).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: "GUEST_AI_SETTINGS_CHANGED", data: { enabled: true, instructions: "updated" } }),
    );
  });

  it("clears the instructions with an empty string", async () => {
    const sc = signIn(mocks, { tables: { hosts: HOST, host_ai_settings: { data: SETTINGS } } });
    expect((await patch({ instructions: "   " })).status).toBe(200);
    expect(sc.builderFor("host_ai_settings").update).toHaveBeenCalledWith(expect.objectContaining({ instructions: null }));
  });

  // Security review F-04: refused before any query runs.
  it.each([[{ status: "approved" }], [{ daily_reply_cap: 1000 }], [{ enabled: true, decided_by: "me" }], [{}], ["nope"]])(
    "refuses %j with 400 and writes nothing",
    async (body) => {
      const sc = signIn(mocks, { tables: { hosts: HOST } });
      await expect(readJson(await patch(body))).resolves.toEqual({ status: 400, body: { error: "Invalid request" } });
      expect(sc.calls).toHaveLength(0);
    },
  );

  it("answers 409 when the assistant is not approved", async () => {
    signIn(mocks, { tables: { hosts: HOST, host_ai_settings: { data: null } } });
    await expect(readJson(await patch({ enabled: true }))).resolves.toEqual({ status: 409, body: { error: "Not approved" } });
  });

  it("answers 500 when the save fails", async () => {
    signIn(mocks, { tables: { hosts: HOST, host_ai_settings: { error: { message: "boom" } } } });
    expect((await patch({ enabled: true })).status).toBe(500);
  });

  it("answers 401 without a session", async () => {
    signOut(mocks);
    expect((await patch({ enabled: true })).status).toBe(401);
  });
});
