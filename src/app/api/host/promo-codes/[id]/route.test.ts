import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE } from "./route";
import { signIn, signOut } from "../../../../../../test/helpers/auth";
import { makeRequest, readJson } from "../../../../../../test/helpers/request";

const h = vi.hoisted(() => ({
  createServerSupabaseClient: vi.fn(),
  createServiceRoleClient: vi.fn(),
  logEvent: vi.fn(),
}));

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (run: () => unknown) => run(),
}));
vi.mock("@/lib/history-log", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/history-log")>()),
  logEvent: h.logEvent,
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: h.createServerSupabaseClient,
  createServiceRoleClient: h.createServiceRoleClient,
}));

function mockClient(hostUserId: string, staffRow: unknown = null) {
  return signIn(h, {
    tables: {
      // First call is the ownership read, second is the delete.
      promo_codes: [
        { data: { id: "pc-1", code: "SUMMER", homestay_id: "hs-1", homestay: { host: { id: "host-1", user_id: hostUserId, name: "Peaks" } } } },
        {},
      ],
      promo_redemptions: { data: [] },
      host_staff: { data: staffRow },
    },
  });
}

const del = async () =>
  readJson(
    await DELETE(makeRequest("/api/host/promo-codes/pc-1", { method: "DELETE" }), {
      params: Promise.resolve({ id: "pc-1" }),
    }),
  );

const deleted = (supabase: ReturnType<typeof mockClient>) =>
  supabase.calls
    .filter((c) => c.table === "promo_codes")
    .some((c) => (c.builder.delete as ReturnType<typeof vi.fn>).mock.calls.length > 0);

beforeEach(() => {
  h.logEvent.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("DELETE /api/host/promo-codes/[id]", () => {
  it("lets the owner delete a code", async () => {
    const supabase = mockClient("user-1");
    expect((await del()).status).toBe(200);
    expect(deleted(supabase)).toBe(true);
  });

  // Staff logins (migration 081): user-1 is not the owner here, only a staff row can let it in.
  it("lets staff of the host delete a code", async () => {
    const supabase = mockClient("owner-9", { id: "staff-row" });
    expect((await del()).status).toBe(200);
    expect(supabase.builderFor("host_staff").eq).toHaveBeenCalledWith("host_id", "host-1");
    expect(deleted(supabase)).toBe(true);
    expect(h.logEvent).toHaveBeenCalledWith(expect.objectContaining({
      homestayId: "hs-1", entityType: "promo_code", entityId: "pc-1", eventType: "PROMO_CODE_DELETED", actorId: "user-1", data: { code: "SUMMER" },
    }));
  });

  it("refuses a login that is neither owner nor staff of this host", async () => {
    const supabase = mockClient("owner-9");
    expect((await del()).status).toBe(403);
    expect(deleted(supabase)).toBe(false);
    expect(h.logEvent).not.toHaveBeenCalled();
  });

  it("turns away a signed-out caller", async () => {
    signOut(h);
    expect((await del()).status).toBe(401);
  });
});
