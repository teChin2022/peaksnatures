import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { signIn, signOut } from "../../../../../test/helpers/auth";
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

const HOST_ID = "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";
const host = { id: HOST_ID, user_id: "user-1", email: "wang@example.com", name: "Wang" };

// System events about invoices: no label lookups beyond the homestay names.
const log = (id: string, created_at: string, homestay_id: string | null = null) => ({
  id,
  homestay_id,
  entity_type: "invoice",
  entity_id: "inv-1",
  event_type: "INVOICE_PAID",
  actor_type: "system",
  actor_id: null,
  data: {},
  ip_address: null,
  created_at,
});
const A = log("a", "2026-11-20T10:00:00Z");
const B = log("b", "2026-11-20T08:00:00Z");
const C = log("c", "2026-11-20T09:00:00Z", "hs-1");

const get = (searchParams?: Record<string, string>) =>
  GET(makeRequest("/api/admin/logs", { method: "GET", searchParams }));
const ids = (body: unknown) => (body as { data: { id: string }[] }).data.map((l) => l.id);

/** A host with one homestay and one invoice; entity-keyed logs first, homestay-keyed second. */
const withHostLogs = (byEntity: unknown[], byHomestay: unknown[], extra: Record<string, unknown> = {}) =>
  signIn(mocks, {
    tables: {
      hosts: { data: host },
      homestays: [{ data: [{ id: "hs-1" }] }, { data: [{ id: "hs-1", name: "Cozy" }] }],
      invoices: { data: [{ id: "inv-1" }] },
      history_logs: [{ data: byEntity }, { data: byHomestay }],
      ...extra,
    },
  });

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("GET /api/admin/logs", () => {
  it("refuses an anonymous caller", async () => {
    signOut(mocks);
    expect((await get()).status).toBe(401);
  });

  it("lists every host's logs with one read when no host is given, and names no host", async () => {
    const sc = signIn(mocks, { tables: { history_logs: { data: [A, B] }, homestays: { data: [] } } });
    const { status, body } = await readJson(await get());
    expect(status).toBe(200);
    expect(ids(body)).toEqual(["a", "b"]);
    expect(body).not.toHaveProperty("host");
    expect(sc.calls.filter((c) => c.table === "history_logs")).toHaveLength(1);
  });

  it("reads one topic as its list of events", async () => {
    const sc = signIn(mocks, { tables: { history_logs: { data: [A] } } });
    expect((await get({ topic: "problems" })).status).toBe(200);
    expect(sc.builderFor("history_logs").in).toHaveBeenCalledWith("event_type", expect.arrayContaining(["PLATFORM_PAYMENT_REJECTED", "cron_billing_failure"]));
  });

  it.each([
    ["topic", "everything"],
    ["actor_type", "robot"],
    ["before", "yesterday"],
    ["booking_id", "bk-1"],
  ])("refuses a %s it does not know, before reading anything", async (name, value) => {
    const sc = signIn(mocks, { tables: {} });
    const { status, body } = await readJson(await get({ [name]: value }));
    expect(status).toBe(400);
    expect(body).toEqual({ error: `Invalid ${name}` });
    expect(sc.calls).toHaveLength(0);
  });

  // The cursor is a created_at as Postgres writes it.
  it("takes a cursor with microseconds and an offset", async () => {
    const sc = signIn(mocks, { tables: { history_logs: { data: [] } } });
    expect((await get({ before: "2026-12-26T13:14:06.123456+00:00" })).status).toBe(200);
    expect(sc.builderFor("history_logs").lt).toHaveBeenCalledWith("created_at", "2026-12-26T13:14:06.123456+00:00");
  });

  describe("whose it is and who did it", () => {
    const u = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
    const nok = { id: u(1), user_id: u(2), email: "nok@example.com", name: "Nok" };
    const doi = { id: u(3), name: "Baan Suan Doi", host_id: u(1) };
    const rowOf = (body: unknown) => (body as { data: Record<string, unknown>[] }).data[0];
    const row = async (entry: Record<string, unknown>, tables: Record<string, unknown>) => {
      signIn(mocks, { tables: { history_logs: { data: [{ ...A, ...entry }] }, ...tables } as never });
      return rowOf((await readJson(await get())).body);
    };

    // It read "Billing by Admin": the entry holds the host only as its entity_id.
    it("says whose wallet an admin adjusted", async () => {
      expect(
        await row(
          { entity_type: "billing", entity_id: u(1), event_type: "WALLET_ADJUSTMENT", actor_type: "admin", actor_id: u(9), data: { amount: 300 } },
          { hosts: [{ data: [nok] }, { data: [] }], homestays: { data: [doi] }, platform_admins: { data: [{ user_id: u(9), name: "Mali", email: "m@example.com" }] } },
        ),
      ).toMatchObject({ place: "Baan Suan Doi", host_id: u(1), done_by: "Mali, admin", booking_id: null });
    });

    it("names the host when they have no homestay yet, or more than one", async () => {
      const approved = { entity_type: "host", entity_id: u(1), event_type: "HOST_APPROVED" };
      const hosts = [{ data: [nok] }, { data: [] }];
      expect(await row(approved, { hosts, homestays: { data: [] } })).toMatchObject({ place: "Nok", host_id: u(1) });
      expect(await row(approved, { hosts, homestays: { data: [doi, { ...doi, id: u(4) }] } })).toMatchObject({ place: "Nok" });
    });

    it("finds the host behind a sign-in, which is logged under the email", async () => {
      expect(
        await row({ entity_type: "host", entity_id: "nok@example.com", event_type: "FAILED_LOGIN", actor_type: "host" }, { hosts: { data: [nok] }, homestays: { data: [doi] } }),
      ).toMatchObject({ place: "Baan Suan Doi", done_by: "Host" });
    });

    it("names a staff login, which acts as a host", async () => {
      expect(
        await row(
          { entity_type: "booking", entity_id: u(5), event_type: "CHECKIN", actor_type: "host", actor_id: u(7) },
          { bookings: { data: [{ id: u(5), guest_name: "Anan", homestay_id: u(3) }] }, hosts: { data: [] }, homestays: { data: [doi] }, host_staff: { data: [{ user_id: u(7), name: "Aom" }] } },
        ),
      ).toMatchObject({ subject: "Anan", place: "Baan Suan Doi", done_by: "Aom, staff", booking_id: u(5), host_id: u(1) });
    });

    it("ties a commission to its booking, and leaves a platform-wide change without a place", async () => {
      expect(
        await row({ entity_type: "billing", entity_id: u(5), event_type: "COMMISSION_DEDUCTED" }, { bookings: { data: [{ id: u(5), guest_name: "Anan", homestay_id: u(3) }] }, homestays: { data: [doi] } }),
      ).toMatchObject({ subject: "Anan", booking_id: u(5), place: "Baan Suan Doi", done_by: "System" });
      expect(await row({ entity_type: "platform", entity_id: "config", event_type: "GUEST_AI_PLATFORM_CHANGED" }, {})).toMatchObject({ place: null, host_id: null, subject: null, booking_id: null });
    });
  });

  describe("booking_id", () => {
    const u = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

    // A cart is logged under its group id, its commission under each house's booking, a review under its own id.
    it("reads a whole cart's story from any of its bookings", async () => {
      const sc = signIn(mocks, {
        tables: {
          bookings: [{ data: { id: u(1), guest_name: "Ton", group_id: u(8) } }, { data: [{ id: u(1), guest_name: "Ton" }, { id: u(2), guest_name: "Ton" }] }],
          reviews: { data: [{ id: u(6) }] },
          history_logs: { data: [A] },
        },
      });
      const { status, body } = await readJson(await get({ booking_id: u(1) }));

      expect(status).toBe(200);
      expect(body).toMatchObject({ booking: { guest: "Ton" } });
      const q = sc.builderFor("history_logs");
      expect(q.in).toHaveBeenCalledWith("entity_type", ["booking", "billing", "review"]);
      expect(q.in).toHaveBeenCalledWith("entity_id", [u(1), u(8), u(2), u(6)]);
    });

    it("accepts the group id a cart is logged under, and still answers when the booking is gone", async () => {
      signIn(mocks, { tables: { bookings: [{ data: null }, { data: [{ id: u(1), guest_name: "Ton" }] }], history_logs: { data: [] } } });
      expect((await readJson(await get({ booking_id: u(8) }))).body).toMatchObject({ booking: { guest: "Ton" } });

      signIn(mocks, { tables: { bookings: [{ data: null }, { data: [] }], history_logs: { data: [A] } } });
      const { body } = await readJson(await get({ booking_id: u(8) }));
      expect(body).toMatchObject({ booking: { guest: null } });
      expect(ids(body)).toEqual(["a"]);
    });
  });

  describe("ids in the metadata", () => {
    const u = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
    const dataOf = (body: unknown) => (body as { data: { data: Record<string, unknown> }[] }).data[0].data;

    it("shows names in place of the ids, under a key without _id", async () => {
      const sc = signIn(mocks, {
        tables: {
          history_logs: {
            data: [{
              ...A,
              data: {
                host_id: u(1), room_id: u(2), old_room_id: u(3), room_ids: [u(2), u(3)], target_room_ids: [u(3)],
                booking_id: u(4), promo_code_id: u(5), user_id: u(6), staff_user_id: u(7), amount: 500,
              },
            }],
          },
          bookings: { data: [{ id: u(4), guest_name: "Somchai", homestay_id: "hs-1" }] },
          rooms: { data: [{ id: u(2), name: "Ban Mai", homestay_id: "hs-1" }, { id: u(3), name: "Ban Kao", homestay_id: "hs-1" }] },
          hosts: [{ data: [{ id: u(1), name: "Wang" }] }, { data: [{ user_id: u(6), name: "Wang" }] }],
          platform_admins: { data: [] },
          promo_codes: { data: [{ id: u(5), code: "RAINY10" }] },
          host_staff: { data: [{ user_id: u(7), name: "Noi" }] },
        },
      });
      const { status, body } = await readJson(await get());

      expect(status).toBe(200);
      expect(dataOf(body)).toEqual({
        host: "Wang", room: "Ban Mai", old_room: "Ban Kao", rooms: ["Ban Mai", "Ban Kao"], target_rooms: ["Ban Kao"],
        booking: "Somchai", promo_code: "RAINY10", user: "Wang", staff: "Noi", amount: 500,
      });
      expect(sc.builderFor("rooms", 0).in).toHaveBeenCalledWith("id", [u(2), u(3)]);
      expect(sc.builderFor("hosts", 1).in).toHaveBeenCalledWith("user_id", [u(6)]);
    });

    it("keeps an id whose row is gone, and never looks up a value that is not a UUID", async () => {
      const sc = signIn(mocks, {
        tables: {
          history_logs: { data: [{ ...A, data: { host_id: "unknown", room_ids: [u(2), u(3)] } }] },
          rooms: { data: [{ id: u(2), name: "Ban Mai", homestay_id: "hs-1" }] },
        },
      });
      const { body } = await readJson(await get());

      expect(dataOf(body)).toEqual({ host_id: "unknown", room_ids: [u(2), u(3)] });
      expect(sc.calls.map((c) => c.table)).not.toContain("hosts");
    });
  });

  describe("host_id", () => {
    it("refuses an id that is not a UUID, before reading anything", async () => {
      const sc = withHostLogs([], []);
      const { status, body } = await readJson(await get({ host_id: "wang" }));
      expect(status).toBe(400);
      expect(body).toEqual({ error: "Invalid host_id" });
      expect(sc.calls).toHaveLength(0);
    });

    // Same scope as the host page's Activity: host id, auth user id, login email, invoice ids; or its homestays.
    it("reads the host's logs by key and by homestay, merged newest first without repeats", async () => {
      const sc = withHostLogs([A, B], [C, A]);
      const { status, body } = await readJson(await get({ host_id: HOST_ID }));

      expect(status).toBe(200);
      expect(ids(body)).toEqual(["a", "c", "b"]);
      expect(body).toMatchObject({ host: { id: HOST_ID, name: "Wang" }, hasMore: false, nextCursor: null });
      expect(sc.builderFor("history_logs", 0).in).toHaveBeenCalledWith("entity_id", [HOST_ID, "user-1", "wang@example.com", "inv-1"]);
      expect(sc.builderFor("history_logs", 1).in).toHaveBeenCalledWith("homestay_id", ["hs-1"]);
    });

    it("pages the merged list with the same cursor as the unfiltered one", async () => {
      const sc = withHostLogs([A, B], [C]);
      const { body } = await readJson(await get({ host_id: HOST_ID, limit: "2" }));

      expect(ids(body)).toEqual(["a", "c"]);
      expect(body).toMatchObject({ hasMore: true, nextCursor: "2026-11-20T09:00:00Z" });
      expect(sc.builderFor("history_logs", 0).limit).toHaveBeenCalledWith(3);
      expect(sc.builderFor("history_logs", 1).limit).toHaveBeenCalledWith(3);
    });

    it("applies the cursor and the other filters to both reads", async () => {
      const sc = withHostLogs([], []);
      await get({ host_id: HOST_ID, before: "2026-11-19T00:00:00Z", event_type: "INVOICE_PAID", actor_type: "system" });
      for (const i of [0, 1]) {
        const q = sc.builderFor("history_logs", i);
        expect(q.lt).toHaveBeenCalledWith("created_at", "2026-11-19T00:00:00Z");
        expect(q.eq).toHaveBeenCalledWith("event_type", "INVOICE_PAID");
        expect(q.eq).toHaveBeenCalledWith("actor_type", "system");
      }
    });

    it("answers an unknown host with an empty list, not an error", async () => {
      const sc = withHostLogs([A], [], { hosts: { data: null } });
      const { status, body } = await readJson(await get({ host_id: HOST_ID }));
      expect(status).toBe(200);
      expect(body).toEqual({ data: [], hasMore: false, nextCursor: null, host: null });
      expect(sc.calls.map((c) => c.table)).not.toContain("history_logs");
    });

    it("reports 500 with a generic message when a read fails", async () => {
      signIn(mocks, {
        tables: {
          hosts: { data: host },
          homestays: { data: [{ id: "hs-1" }] },
          invoices: { data: [] },
          history_logs: [{ data: [A] }, { error: { message: "boom" } }],
        },
      });
      const { status, body } = await readJson(await get({ host_id: HOST_ID }));
      expect(status).toBe(500);
      expect(body).toEqual({ error: "Failed to fetch logs" });
    });
  });
});
