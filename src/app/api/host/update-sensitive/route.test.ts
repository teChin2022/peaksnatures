import bcrypt from "bcryptjs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { signIn, signOut } from "../../../../../test/helpers/auth";
import { makeRequest, readJson } from "../../../../../test/helpers/request";
import type { QueryResponse } from "../../../../../test/helpers/supabase";

const h = vi.hoisted(() => ({
  createServerSupabaseClient: vi.fn(),
  createServiceRoleClient: vi.fn(),
  revalidateTag: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidateTag: h.revalidateTag }));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: h.createServerSupabaseClient,
  createServiceRoleClient: h.createServiceRoleClient,
}));
vi.mock("@/lib/security-pin", () => ({
  pinAttemptKey: (id: string) => id,
  pinAttemptLimit: { checkKey: async () => null },
}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: () => {},
}));

const HOST = { id: "host-1", name: "Somchai", security_pin_hash: bcrypt.hashSync("1234", 4) };

const mockClient = (over: Record<string, QueryResponse | QueryResponse[]> = {}) =>
  signIn(h, { tables: { hosts: [{ data: HOST }, {}], homestays: { data: [{ slug: "retreat" }] }, ...over } });

const post = async (body: unknown) => readJson(await POST(makeRequest("/api/host/update-sensitive", { body })));

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

// Guests read the account to pay from the cached homestay page (src/app/[slug]/data.ts).
describe("POST /api/host/update-sensitive: the account guests pay into", () => {
  it("saves a new PromptPay and clears the cached page, so no guest pays the old one", async () => {
    const supabase = mockClient();

    const { status, body } = await post({ pin: "1234", promptpay_id: " 0812345678 " });

    expect(status).toBe(200);
    expect(body).toEqual({ success: true, masked: { promptpay_id: "x-xxxx-xx678" } });
    expect(supabase.builderFor("hosts", 1).update).toHaveBeenCalledWith({ promptpay_id: "0812345678", updated_by: "Somchai" });
    expect(supabase.builderFor("homestays").eq).toHaveBeenCalledWith("host_id", "host-1");
    expect(h.revalidateTag.mock.calls).toEqual([["homestay-page:retreat", { expire: 0 }]]);
  });

  it("clears it for a new bank account too", async () => {
    mockClient();
    const { status } = await post({ pin: "1234", payment_display: "bank", bank_name: "KBank", bank_account_number: "123", bank_account_name: "Somchai" });
    expect(status).toBe(200);
    expect(h.revalidateTag).toHaveBeenCalledWith("homestay-page:retreat", { expire: 0 });
  });

  // Read first: a saved account with an uncleared page is the case to avoid.
  it("saves nothing when the homestay cannot be read", async () => {
    const supabase = mockClient({ homestays: { error: { message: "timeout" } } });
    expect((await post({ pin: "1234", promptpay_id: "0812345678" })).status).toBe(500);
    expect(supabase.calls.filter((c) => c.table === "hosts")).toHaveLength(1);
    expect(h.revalidateTag).not.toHaveBeenCalled();
  });

  it("leaves the cache alone when the save fails", async () => {
    mockClient({ hosts: [{ data: HOST }, { error: { message: "timeout" } }] });
    await expect(post({ pin: "1234", promptpay_id: "0812345678" })).resolves.toEqual({ status: 500, body: { error: "Failed to update" } });
    expect(h.revalidateTag).not.toHaveBeenCalled();
  });

  it("writes nothing on a wrong PIN", async () => {
    const supabase = mockClient();
    await expect(post({ pin: "9999", promptpay_id: "0812345678" })).resolves.toEqual({ status: 403, body: { error: "Incorrect PIN" } });
    expect(supabase.calls).toHaveLength(1);
    expect(h.revalidateTag).not.toHaveBeenCalled();
  });

  it("turns away a signed-out caller", async () => {
    signOut(h);
    expect((await post({ pin: "1234", promptpay_id: "0812345678" })).status).toBe(401);
  });
});
