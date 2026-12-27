import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { createSupabaseMock, type QueryResponse } from "../../../../test/helpers/supabase";
import { makeRequest, readJson } from "../../../../test/helpers/request";

const h = vi.hoisted(() => ({ createServerSupabaseClient: vi.fn(), createServiceRoleClient: vi.fn(), logEvent: vi.fn() }));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: h.createServerSupabaseClient,
  createServiceRoleClient: h.createServiceRoleClient,
}));
vi.mock("@/lib/history-log", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/history-log")>()),
  logEvent: h.logEvent,
}));

const HOMESTAY = "5f0b6f0e-1111-4111-8111-111111111111";
const ROOM = "5f0b6f0e-2222-4222-8222-222222222222";
const CODE = "5f0b6f0e-3333-4333-8333-333333333333";
const BOOKING = "5f0b6f0e-4444-4444-8444-444444444444";
const VICTIM = "5f0b6f0e-9999-4999-8999-999999999999";

/** Signed in as staff of host-1, whose homestay holds ROOM, CODE and BOOKING unless a test says otherwise. */
function mockUser(tables: Record<string, QueryResponse | QueryResponse[]> = {}, signedIn = true) {
  h.createServerSupabaseClient.mockResolvedValue(
    createSupabaseMock({ user: signedIn ? ({ id: "user-1", email: "noi@example.com" } as { id: string }) : null }),
  );
  const sc = createSupabaseMock({
    tables: {
      hosts: { data: null },
      host_staff: { data: { host_id: "host-1" } },
      homestays: { data: { id: HOMESTAY } },
      rooms: { data: { id: ROOM } },
      promo_codes: { data: { id: CODE } },
      bookings: { data: { id: BOOKING } },
      ...tables,
    },
  });
  h.createServiceRoleClient.mockReturnValue(sc);
  return sc;
}
const post = async (body: unknown) => readJson(await POST(makeRequest("/api/history-log", { body })));
const roomEvent = { homestay_id: HOMESTAY, entity_type: "room", entity_id: ROOM, event_type: "ROOM_UPDATED", data: { name: "Doi View" } };

beforeEach(() => {
  h.logEvent.mockReset().mockResolvedValue(undefined);
});

describe("POST /api/history-log", () => {
  it("files a change under the signed-in person and their own homestay", async () => {
    const sc = mockUser();
    expect((await post(roomEvent)).status).toBe(200);
    expect(h.logEvent).toHaveBeenCalledWith(expect.objectContaining({
      homestayId: HOMESTAY, entityType: "room", entityId: ROOM, eventType: "ROOM_UPDATED", actorType: "host", actorId: "user-1", data: { name: "Doi View" },
    }));
    expect(sc.builderFor("homestays").eq).toHaveBeenCalledWith("host_id", "host-1");
    expect(sc.builderFor("rooms").eq).toHaveBeenCalledWith("homestay_id", HOMESTAY);
  });

  it("refuses an entry for a homestay that is not theirs", async () => {
    mockUser({ homestays: { data: null } });
    expect((await post(roomEvent)).status).toBe(403);
    expect(h.logEvent).not.toHaveBeenCalled();
  });

  // The admin's booking page shows every "booking" entry under the booking it names.
  it("files a check-out under a booking of that homestay", async () => {
    const sc = mockUser();
    expect((await post({ ...roomEvent, event_type: "CHECKOUT", entity_type: "booking", entity_id: BOOKING })).status).toBe(200);
    expect(sc.builderFor("bookings").eq).toHaveBeenCalledWith("homestay_id", HOMESTAY);
    expect(h.logEvent).toHaveBeenCalledWith(expect.objectContaining({ entityType: "booking", entityId: BOOKING }));
  });

  it("refuses a house, code or booking that is not in that homestay", async () => {
    mockUser({ rooms: { data: null }, promo_codes: { data: null }, bookings: { data: null } });
    expect((await post({ ...roomEvent, entity_id: VICTIM })).status).toBe(403);
    expect((await post({ ...roomEvent, event_type: "PROMO_CODE_UPDATED", entity_id: VICTIM })).status).toBe(403);
    expect((await post({ ...roomEvent, event_type: "CHECKOUT", entity_id: VICTIM })).status).toBe(403);
    expect(h.logEvent).not.toHaveBeenCalled();
  });

  it("refuses a login that works for no host", async () => {
    mockUser({ host_staff: { data: null } });
    expect((await post(roomEvent)).status).toBe(403);
    expect(h.logEvent).not.toHaveBeenCalled();
  });

  it("turns away a signed-out caller", async () => {
    mockUser({}, false);
    expect((await post(roomEvent)).status).toBe(401);
    expect(h.logEvent).not.toHaveBeenCalled();
  });

  it("decides itself what an entry is about", async () => {
    mockUser();
    await post({ ...roomEvent, entity_type: "booking" });
    expect(h.logEvent).toHaveBeenCalledWith(expect.objectContaining({ entityType: "room" }));
  });

  it.each(["BOOKING_CONFIRMED", "BOOKING_CANCELLED", "BOOKING_DATE_CHANGE_APPROVED", "BOOKING_DATE_CHANGE_REJECTED", "STAFF_REMOVED", "WALLET_TOPUP"])("does not take %s from a browser", async (event_type) => {
    mockUser();
    expect((await post({ ...roomEvent, event_type })).status).toBe(400);
    expect(h.logEvent).not.toHaveBeenCalled();
  });

  // Its row is gone by the time the page says so, so there is nothing to check its id against.
  it("files a deleted house under the homestay, never under the id it was sent", async () => {
    mockUser({ rooms: { data: null } });
    expect((await post({ ...roomEvent, event_type: "ROOM_DELETED", entity_id: VICTIM })).status).toBe(200);
    expect(h.logEvent).toHaveBeenCalledWith(expect.objectContaining({ entityType: "homestay", entityId: HOMESTAY, data: { name: "Doi View" } }));
  });

  it("files a profile change under the caller's own host", async () => {
    mockUser({ hosts: { data: { id: "host-1" } } });
    expect((await post({ entity_type: "host", entity_id: VICTIM, event_type: "PROFILE_UPDATED", data: { fields_updated: ["name"] } })).status).toBe(200);
    expect(h.logEvent).toHaveBeenCalledWith(expect.objectContaining({ entityType: "host", entityId: "host-1" }));
  });

  it("files a logout under the login itself, even one with no host yet", async () => {
    mockUser({ host_staff: { data: null } });
    expect((await post({ entity_type: "host", entity_id: VICTIM, event_type: "HOST_LOGOUT", data: { email: "someone@else.com" } })).status).toBe(200);
    expect(h.logEvent).toHaveBeenCalledWith(expect.objectContaining({ entityType: "host", entityId: "user-1", data: { email: "noi@example.com" } }));
  });

  it("refuses a body it cannot read", async () => {
    mockUser();
    expect((await post({ ...roomEvent, homestay_id: undefined })).status).toBe(400);
    expect((await post({ ...roomEvent, entity_id: "not-an-id" })).status).toBe(400);
    expect((await post(null)).status).toBe(400);
  });
});
