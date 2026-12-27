import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { signIn, signOut, sessionError } from "../../../../../test/helpers/auth";
import { makeRequest, readJson } from "../../../../../test/helpers/request";

const mocks = vi.hoisted(() => ({
  createServerSupabaseClient: vi.fn(),
  createServiceRoleClient: vi.fn(),
  isAdmin: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: mocks.createServerSupabaseClient,
  createServiceRoleClient: mocks.createServiceRoleClient,
}));
vi.mock("@/lib/admin", () => ({ isAdmin: mocks.isAdmin }));

const hostRow = { id: "host-1", user_id: "user-1", name: "Somchai", email: "a@b.co", phone: null, status: "approved", is_verified: true, created_at: "2026-01-01", plan_type: "commission", wallet_balance: 100, plan_free_expires_at: null, commission_pct_override: null, fixed_rate_override: null };

const get = (searchParams?: Record<string, string>) =>
  GET(makeRequest("/api/admin/hosts", { method: "GET", searchParams }));

const withHosts = (hosts: unknown[] = [hostRow], homestays: unknown[] = [], count = 1) =>
  signIn(mocks, {
    tables: { hosts: [{ count }, { data: hosts }], homestays: { data: homestays } },
  });

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  withHosts();
});

describe("GET /api/admin/hosts", () => {
  it("lists hosts with their homestay attached", async () => {
    withHosts([hostRow], [{ host_id: "host-1", name: "Retreat", slug: "retreat", is_active: true }]);

    const { status, body } = await readJson(await get());

    expect(status).toBe(200);
    expect(body).toMatchObject({
      total: 1,
      page: 1,
      limit: 20,
      totalPages: 1,
      data: [{ id: "host-1", homestay: { name: "Retreat", slug: "retreat", is_active: true } }],
    });
  });

  // Same gate as the booking routes: a Fixed Rate host with a blocking invoice.
  it("flags hosts whose bookings are blocked", async () => {
    signIn(mocks, {
      tables: {
        hosts: [{ count: 2 }, { data: [{ ...hostRow, id: "owing", plan_type: "fixed_rate" }, hostRow] }],
        homestays: { data: [] },
        invoices: { data: [{ host_id: "owing", amount: 900, due_date: "2026-12-01" }] },
      },
    });
    const { body } = await readJson(await get());
    const flags = (body as { data: { id: string; blocked: boolean }[] }).data.map((h) => [h.id, h.blocked]);
    expect(flags).toEqual([["owing", true], ["host-1", false]]);
  });

  it("reports a null homestay for a host who has not created one", async () => {
    withHosts([hostRow], []);
    const { body } = await readJson(await get());
    expect((body as { data: { homestay: unknown }[] }).data[0].homestay).toBeNull();
  });

  it("does not go looking for homestays when there are no hosts", async () => {
    const sc = signIn(mocks, { tables: { hosts: [{ count: 0 }, { data: [] }] } });
    const { body } = await readJson(await get());

    expect(body).toMatchObject({ data: [], total: 0, totalPages: 0 });
    expect(sc.calls.map((c) => c.table)).not.toContain("homestays");
  });

  it("keeps the result private to the caller", async () => {
    expect((await get()).headers.get("Cache-Control")).toBe("private, no-store");
  });

  describe("pagination", () => {
    it("defaults to the first page of twenty", async () => {
      const sc = withHosts();
      await get();
      expect(sc.builderFor("hosts", 1).range).toHaveBeenCalledWith(0, 19);
    });

    it("offsets by page", async () => {
      const sc = withHosts();
      await get({ page: "3", limit: "10" });
      expect(sc.builderFor("hosts", 1).range).toHaveBeenCalledWith(20, 29);
    });

    it("clamps the page size to a hundred", async () => {
      const sc = withHosts();
      await get({ limit: "5000" });
      expect(sc.builderFor("hosts", 1).range).toHaveBeenCalledWith(0, 99);
    });

    it("clamps nonsensical paging back to the first page", async () => {
      const sc = withHosts();
      await get({ page: "-4", limit: "0" });
      expect(sc.builderFor("hosts", 1).range).toHaveBeenCalledWith(0, 0);
    });

    // KNOWN GAP: Math.max(1, NaN) is NaN, so the clamps do not defend against
    // unparseable paging — the range bounds reach PostgREST as NaN rather than
    // falling back to the defaults. The same idiom appears across the admin and
    // host list routes. Pinned deliberately and flagged for review.
    it("passes NaN bounds through when the paging params are unparseable", async () => {
      const sc = withHosts();
      await get({ page: "abc", limit: "abc" });
      expect(sc.builderFor("hosts", 1).range).toHaveBeenCalledWith(NaN, NaN);
    });

    it("reports the page count for a longer list", async () => {
      withHosts([hostRow], [], 45);
      const { body } = await readJson(await get({ limit: "20" }));
      expect(body).toMatchObject({ total: 45, totalPages: 3 });
    });
  });

  describe("filtering", () => {
    it("narrows both the count and the page to a status", async () => {
      const sc = withHosts();
      await get({ status: "pending" });

      expect(sc.builderFor("hosts", 0).eq).toHaveBeenCalledWith("status", "pending");
      expect(sc.builderFor("hosts", 1).eq).toHaveBeenCalledWith("status", "pending");
    });

    it("returns every host when no status is given", async () => {
      const sc = withHosts();
      await get();
      expect(sc.builderFor("hosts", 1).eq).not.toHaveBeenCalled();
    });

    // "blocked" is isHostBlocked over approved hosts (Overview's count), not a column.
    describe("status=blocked", () => {
      const expiredFree = { ...hostRow, id: "expired", plan_type: "free", plan_free_expires_at: "2020-01-01" };
      const owing = { ...hostRow, id: "owing", plan_type: "fixed_rate" };
      const withApproved = () =>
        signIn(mocks, {
          tables: {
            hosts: { data: [expiredFree, hostRow, owing] },
            homestays: { data: [] },
            invoices: { data: [{ host_id: "owing", amount: 900, due_date: "2026-12-01" }] },
          },
        });
      const ids = (body: unknown) => (body as { data: { id: string; blocked: boolean }[] }).data.map((h) => [h.id, h.blocked]);

      it("lists only the approved hosts the booking routes would refuse, and counts them", async () => {
        const sc = withApproved();
        const { status, body } = await readJson(await get({ status: "blocked" }));

        expect(status).toBe(200);
        expect(ids(body)).toEqual([["expired", true], ["owing", true]]);
        expect(body).toMatchObject({ total: 2, totalPages: 1 });
        expect(sc.builderFor("hosts", 0).eq).toHaveBeenCalledWith("status", "approved");
      });

      it("pages the blocked list itself", async () => {
        withApproved();
        const { body } = await readJson(await get({ status: "blocked", page: "2", limit: "1" }));
        expect(ids(body)).toEqual([["owing", true]]);
        expect(body).toMatchObject({ total: 2, page: 2, totalPages: 2 });
      });

      it("keeps the search term", async () => {
        const sc = withApproved();
        await get({ status: "blocked", q: "somchai" });
        expect(sc.builderFor("hosts", 0).or).toHaveBeenCalled();
      });
    });

    it("refuses a status it does not know, before reading anything", async () => {
      const sc = withHosts();
      const { status, body } = await readJson(await get({ status: "deleted" }));
      expect(status).toBe(400);
      expect(body).toEqual({ error: "Invalid status" });
      expect(sc.calls.map((c) => c.table)).not.toContain("hosts");
    });
  });

  describe("failures", () => {
    it("refuses an anonymous caller", async () => {
      signOut(mocks);
      await expect(readJson(await get())).resolves.toEqual({ status: 401, body: { error: "Unauthorized" } });
    });

    it("refuses a caller whose session errored", async () => {
      sessionError(mocks);
      expect((await get()).status).toBe(401);
    });

    it("refuses a signed-in non-admin", async () => {
      signIn(mocks, { admin: false });
      expect((await get()).status).toBe(401);
    });

    it("reports 500 when the host query fails", async () => {
      signIn(mocks, { tables: { hosts: [{ count: 0 }, { data: null, error: { message: "boom" } }] } });
      await expect(readJson(await get())).resolves.toEqual({
        status: 500,
        body: { error: "Failed to fetch hosts" },
      });
    });

    it("reports 500 when something unexpected throws", async () => {
      mocks.createServerSupabaseClient.mockRejectedValue(new Error("no database"));
      await expect(readJson(await get())).resolves.toEqual({
        status: 500,
        body: { error: "Something went wrong" },
      });
    });
  });
});

describe("GET /api/admin/hosts: search", () => {
  it("searches name, email and phone on both the count and the page", async () => {
    const sc = withHosts();
    await get({ q: "Somchai" });
    const expected = 'name.ilike."%Somchai%",email.ilike."%Somchai%",phone.ilike."%Somchai%"';
    expect(sc.builderFor("hosts", 0).or).toHaveBeenCalledWith(expected);
    expect(sc.builderFor("hosts", 1).or).toHaveBeenCalledWith(expected);
  });

  it("does not filter on an empty search", async () => {
    const sc = withHosts();
    await get({ q: "  " });
    expect(sc.builderFor("hosts", 1).or).not.toHaveBeenCalled();
  });
});

// An admin often knows the place, not who runs it.
describe("GET /api/admin/hosts: search by homestay", () => {
  it("adds the hosts whose homestay name or link matches", async () => {
    const sc = withHosts([hostRow], [{ host_id: "host-1", name: "Rim Nam", slug: "rim-nam", is_active: true }]);
    await get({ q: "Rim" });

    expect(sc.builderFor("homestays", 0).or).toHaveBeenCalledWith('name.ilike."%Rim%",slug.ilike."%Rim%"');
    const expected = 'name.ilike."%Rim%",email.ilike."%Rim%",phone.ilike."%Rim%",id.in.(host-1)';
    expect(sc.builderFor("hosts", 0).or).toHaveBeenCalledWith(expected);
    expect(sc.builderFor("hosts", 1).or).toHaveBeenCalledWith(expected);
  });

  it("reports 500 when that lookup fails, rather than a list with hosts missing", async () => {
    signIn(mocks, { tables: { homestays: { error: { message: "boom" } } } });
    expect((await get({ q: "Rim" })).status).toBe(500);
  });
});

describe("GET /api/admin/hosts: standing and counts", () => {
  const owing = { ...hostRow, id: "owing", plan_type: "fixed_rate", fixed_rate_term_months: 3, fixed_rate_term_ends_at: "2027-02-28" };
  const withApproved = (pending: { count?: number; error?: unknown } = { count: 3 }) =>
    signIn(mocks, {
      tables: {
        hosts: [{ data: [owing, hostRow] }, pending],
        homestays: { data: [] },
        invoices: { data: [{ host_id: "owing", amount: 2700, due_date: "2020-12-01" }] },
      },
    });

  it("says why a host is blocked", async () => {
    withApproved();
    const { body } = await readJson(await get({ status: "approved", counts: "1" }));
    expect((body as { data: { id: string; standing: unknown }[] }).data.map((h) => [h.id, h.standing])).toEqual([
      ["owing", { tone: "bad", title: "Bookings blocked", note: "Dec 1, 2020 invoice unpaid" }],
      ["host-1", { tone: "warn", title: "Wallet ฿100", note: "Low, under ฿300" }],
    ]);
  });

  it("counts every filter when asked, from one read of the approved hosts", async () => {
    const sc = withApproved();
    const { body } = await readJson(await get({ status: "approved", counts: "1", limit: "1" }));
    expect(body).toMatchObject({ counts: { pending: 3, approved: 2, blocked: 1 }, total: 2, totalPages: 2, data: [{ id: "owing" }] });
    expect(sc.calls.filter((c) => c.table === "hosts")).toHaveLength(2);
  });

  it("does not count for the pages that only need names", async () => {
    withHosts();
    expect((await readJson(await get({ limit: "100" }))).body).not.toHaveProperty("counts");
  });

  it("reports 500 when the waiting count fails, never zero", async () => {
    withApproved({ error: { message: "boom" } });
    expect((await get({ status: "approved", counts: "1" })).status).toBe(500);
  });

  it("reports 500 when the homestays cannot be read, never \"No homestay yet\"", async () => {
    signIn(mocks, { tables: { hosts: [{ count: 1 }, { data: [hostRow] }], homestays: { error: { message: "boom" } } } });
    expect((await get()).status).toBe(500);
  });
});
