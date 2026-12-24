import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { signIn, signOut } from "../../../../../test/helpers/auth";
import { readJson } from "../../../../../test/helpers/request";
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

const mockClient = (over: Record<string, QueryResponse> = {}) =>
  signIn(h, {
    tables: {
      hosts: { data: { id: "host-1" } },
      host_staff: { data: null },
      homestays: { data: [{ slug: "retreat" }] },
      ...over,
    },
  });

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("POST /api/host/refresh-guest-pages", () => {
  it("clears the host's own homestay page and the home page", async () => {
    const supabase = mockClient();

    await expect(readJson(await POST())).resolves.toEqual({ status: 200, body: { success: true } });
    expect(supabase.builderFor("homestays").eq).toHaveBeenCalledWith("host_id", "host-1");
    expect(h.revalidateTag.mock.calls).toEqual([
      ["homestay-page:retreat", { expire: 0 }],
      ["landing-rows", { expire: 0 }],
    ]);
  });

  // Staff logins (migration 081) edit the houses page too.
  it("clears the page of the host a staff login works for", async () => {
    const supabase = mockClient({ hosts: { data: null }, host_staff: { data: { host_id: "host-7" } } });

    expect((await POST()).status).toBe(200);
    expect(supabase.builderFor("homestays").eq).toHaveBeenCalledWith("host_id", "host-7");
    expect(h.revalidateTag).toHaveBeenCalledWith("homestay-page:retreat", { expire: 0 });
  });

  it("turns away a signed-out caller", async () => {
    signOut(h);
    await expect(readJson(await POST())).resolves.toEqual({ status: 401, body: { error: "Unauthorized" } });
    expect(h.revalidateTag).not.toHaveBeenCalled();
  });

  it("refuses a login that works for no host", async () => {
    mockClient({ hosts: { data: null } });
    await expect(readJson(await POST())).resolves.toEqual({ status: 403, body: { error: "Forbidden" } });
    expect(h.revalidateTag).not.toHaveBeenCalled();
  });

  it("reports 500 when the homestay cannot be read, without the database message", async () => {
    mockClient({ homestays: { error: { message: "timeout" } } });
    await expect(readJson(await POST())).resolves.toEqual({ status: 500, body: { error: "Failed to refresh" } });
    expect(h.revalidateTag).not.toHaveBeenCalled();
  });
});
