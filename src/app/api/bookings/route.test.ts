import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
import { POST } from "./route";
import { EventType } from "@/lib/history-log";
import { buildBookingRequest, type BookingSlipFields } from "@/lib/booking-request";
import { stepperGuests } from "@/lib/guest-pricing";
import { createSupabaseMock, type QueryResponse, type SupabaseMockOptions } from "../../../../test/helpers/supabase";
import { makeRequest, readJson } from "../../../../test/helpers/request";
import { GUEST_TYPES, makePromoCode } from "../../../../test/fixtures/db";

const h = vi.hoisted(() => ({
  createServiceRoleClient: vi.fn(),
  revalidateTag: vi.fn(),
  afterCallbacks: [] as Array<() => unknown>,
  logEvent: vi.fn(),
  deductCommission: vi.fn(),
  hostBlockStateFrom: vi.fn(),
  isHostBlocked: vi.fn(),
  sendBookingConfirmationEmail: vi.fn(),
  sendQuickBookingEmail: vi.fn(),
  sendHostSmsNotification: vi.fn(),
  sendHostLineNotification: vi.fn(),
  buildNewBookingMessage: vi.fn(),
  dispatchHostNotification: vi.fn(),
  sendRecommenderPromoUsedNotification: vi.fn(),
  rateLimitCheck: vi.fn(),
  verifyTurnstileToken: vi.fn(),
  claimVerifiedSlip: vi.fn(),
  releaseVerifiedSlip: vi.fn(),
}));

vi.mock("@/lib/rate-limit", () => ({ createRateLimiter: () => ({ check: h.rateLimitCheck }) }));
vi.mock("@/lib/turnstile", () => ({ verifyTurnstileToken: h.verifyTurnstileToken }));
vi.mock("@/lib/supabase/server", () => ({ createServiceRoleClient: h.createServiceRoleClient }));
vi.mock("next/cache", () => ({ revalidateTag: h.revalidateTag }));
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
vi.mock("@/lib/billing", () => ({
  deductCommission: h.deductCommission,
  hostBlockStateFrom: h.hostBlockStateFrom,
  HOST_BLOCK_COLUMNS: "plan_type, plan_free_expires_at, wallet_balance, wallet_credit_limit, wallet_negative_since",
}));
vi.mock("@/lib/plan-expiry", () => ({ isHostBlocked: h.isHostBlocked }));
vi.mock("@/lib/verified-slips", () => ({
  claimVerifiedSlip: h.claimVerifiedSlip,
  releaseVerifiedSlip: h.releaseVerifiedSlip,
}));
vi.mock("@/lib/notifications", () => ({
  sendBookingConfirmationEmail: h.sendBookingConfirmationEmail,
  sendQuickBookingEmail: h.sendQuickBookingEmail,
  sendHostLineNotification: h.sendHostLineNotification,
  sendHostSmsNotification: h.sendHostSmsNotification,
  dispatchHostNotification: h.dispatchHostNotification,
  buildNewBookingMessage: h.buildNewBookingMessage,
  buildNewBookingEmail: vi.fn(() => "<p>email</p>"),
  sendRecommenderPromoUsedNotification: h.sendRecommenderPromoUsedNotification,
}));

const uuid = (n: number) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
const HOMESTAY_ID = uuid(1);
const ROOM_ID = uuid(2);
const PROMO_ID = uuid(3);
const TIER_ID = uuid(4);
const OPTION_ID = uuid(5);
const BOOKING_ID = "booking-created";

const body = (over: Record<string, unknown> = {}) => ({
  homestay_id: HOMESTAY_ID,
  room_id: ROOM_ID,
  guest_name: "Nok Suwan",
  guest_email: "guest@example.com",
  guest_phone: "0898765432",
  check_in: "2026-01-12",
  check_out: "2026-01-14",
  num_guests: 2,
  total_price: 2000,
  slip_hash: "a".repeat(64),
  ...over,
});

/**
 * The homestay row as the route now reads it — one query carrying the host
 * (for the block check and the deposit) and the promo flag.
 */
const homestayRow = (over: Record<string, unknown> = {}) => ({
  host_id: "host-1",
  promo_codes_enabled: false,
  ...over,
  // A test's host fields layer over these (status included); `hosts: null` is a missing row.
  hosts: over.hosts === null ? null : {
    plan_type: "commission",
    plan_free_expires_at: null,
    wallet_balance: 5000,
    wallet_credit_limit: 0,
    wallet_negative_since: null,
    deposit_amount: 0,
    deposit_by_month: null,
    promptpay_id: "0812345678",
    bank_account_number: null,
    status: "approved",
    ...(over.hosts as Record<string, unknown> | undefined),
  },
});

/** The table script for a plain two-night booking at 1000/night. */
function tables(over: Record<string, QueryResponse | QueryResponse[]> = {}) {
  return {
    homestays: { data: homestayRow() },
    rooms: { data: { price_per_night: 1000, homestay_id: HOMESTAY_ID } },
    room_seasonal_prices: { data: [] },
    room_special_prices: { data: [] },
    room_options: { data: [] },
    room_guest_pricing: { data: [] },
    bookings: {
      data: {
        id: BOOKING_ID,
        total_price: 2000,
        homestay: { id: HOMESTAY_ID, name: "Retreat", host: { id: "host-1", name: "Somchai" } },
        room: { id: ROOM_ID, name: "Pine House" },
      },
    },
    promo_codes: { data: null },
    promo_redemptions: { data: [] },
    ...over,
  };
}

function mockClient(options: Partial<SupabaseMockOptions> = {}) {
  const supabase = createSupabaseMock({
    tables: tables(),
    rpc: { create_booking_atomic: { data: BOOKING_ID } },
    ...options,
  });
  h.createServiceRoleClient.mockReturnValue(supabase);
  return supabase;
}

const post = (payload: unknown) => POST(makeRequest("/api/bookings", { body: payload }));

const runAfter = async () => {
  for (const cb of h.afterCallbacks.splice(0)) await cb();
};

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  h.afterCallbacks.length = 0;
  h.sendBookingConfirmationEmail.mockResolvedValue(undefined);
  h.sendQuickBookingEmail.mockResolvedValue(undefined);
  h.sendHostSmsNotification.mockResolvedValue({ success: true });
  h.sendHostLineNotification.mockResolvedValue({ success: true });
  h.buildNewBookingMessage.mockReturnValue("message");
  // Invoke the channel callbacks the route hands over, so the closures that
  // build the SMS, LINE and email bodies actually run.
  h.dispatchHostNotification.mockImplementation(
    async (
      _details: unknown,
      sendSmsFn: () => unknown,
      sendLineFn: () => unknown,
      _subject: string,
      buildEmailBody: () => string,
    ) => {
      await sendSmsFn();
      await sendLineFn();
      buildEmailBody();
    },
  );
  h.sendRecommenderPromoUsedNotification.mockResolvedValue({ success: true });
  h.deductCommission.mockResolvedValue(undefined);
  h.logEvent.mockResolvedValue(undefined);
  h.hostBlockStateFrom.mockResolvedValue({ plan_type: "commission", plan_free_expires_at: null });
  h.isHostBlocked.mockReturnValue(false);
  h.rateLimitCheck.mockResolvedValue(null);
  h.verifyTurnstileToken.mockResolvedValue("pass");
  // The slip matches the server's record unless a test says otherwise.
  h.claimVerifiedSlip.mockResolvedValue(true);
  h.releaseVerifiedSlip.mockResolvedValue(undefined);
  mockClient();
});

describe("POST /api/bookings", () => {
  it("creates the booking atomically and returns it", async () => {
    const supabase = mockClient();

    const { status, body: result } = await readJson(await post(body()));

    expect(status).toBe(201);
    expect(result).toMatchObject({ booking: { id: BOOKING_ID, total_price: 2000 } });
    expect(supabase.rpc).toHaveBeenCalledWith(
      "create_booking_atomic",
      expect.objectContaining({
        p_homestay_id: HOMESTAY_ID,
        p_room_id: ROOM_ID,
        p_total_price: 2000,
        p_status: "confirmed",
        p_amount_paid: 2000,
      }),
    );
  });

  it("marks a slip the server could not match as pending rather than confirmed", async () => {
    const supabase = mockClient();
    h.claimVerifiedSlip.mockResolvedValue(false);
    await post(body());

    expect(supabase.rpc).toHaveBeenCalledWith(
      "create_booking_atomic",
      expect.objectContaining({ p_status: "pending", p_easyslip_verified: false }),
    );
    expect(h.deductCommission).not.toHaveBeenCalled();
  });

  it("charges commission only once the slip is verified", async () => {
    await post(body());
    expect(h.deductCommission).toHaveBeenCalledWith(BOOKING_ID);
  });

  it("busts the availability and stats caches", async () => {
    await post(body());
    expect(h.revalidateTag).toHaveBeenCalledWith(`booking-availability:${HOMESTAY_ID}`, { expire: 0 });
    expect(h.revalidateTag).toHaveBeenCalledWith("admin-stats", "max");
  });

  it("leaves the stats cache alone for an unverified booking", async () => {
    h.claimVerifiedSlip.mockResolvedValue(false);
    await post(body());
    expect(h.revalidateTag).not.toHaveBeenCalledWith("admin-stats", "max");
  });

  describe("whether the slip paid for it is decided on the server", () => {
    it("claims the slip for the amount the server charges, paid to this host's accounts", async () => {
      await post(body({ total_price: 1 }));

      expect(h.claimVerifiedSlip).toHaveBeenCalledWith(expect.anything(), {
        slipHash: "a".repeat(64),
        amount: 2000,
        promptpayId: "0812345678",
        bankAccountNumber: null,
      });
    });

    it("claims the host's deposit, not the full price, for a deposit booking", async () => {
      mockClient({ tables: tables({ homestays: { data: homestayRow({ hosts: { deposit_amount: 500 } }) } }) });

      await post(body({ payment_type: "deposit" }));

      expect(h.claimVerifiedSlip).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ amount: 500 }));
    });

    // F-01: the client used to decide this itself, with `true` as the default.
    it("keeps a booking pending when the client says verified but the server cannot match the slip", async () => {
      const supabase = mockClient();
      h.claimVerifiedSlip.mockResolvedValue(false);

      await post(body({ easyslip_verified: true, slip_hash: "made-up" }));

      expect(supabase.rpc).toHaveBeenCalledWith(
        "create_booking_atomic",
        expect.objectContaining({ p_status: "pending", p_easyslip_verified: false, p_payment_slip_hash: "made-up" }),
      );
      expect(h.deductCommission).not.toHaveBeenCalled();
    });

    it("frees the slip again when the dates were taken first", async () => {
      mockClient({ rpc: { create_booking_atomic: { error: { message: "DATES_UNAVAILABLE" } } } });

      expect((await post(body())).status).toBe(409);
      expect(h.releaseVerifiedSlip).toHaveBeenCalledWith(expect.anything(), "a".repeat(64));
    });

    it("has nothing to free when the slip was never claimed", async () => {
      h.claimVerifiedSlip.mockResolvedValue(false);
      mockClient({ rpc: { create_booking_atomic: { error: { message: "DATES_UNAVAILABLE" } } } });

      await post(body());

      expect(h.releaseVerifiedSlip).not.toHaveBeenCalled();
    });
  });

  describe("validation", () => {
    // L-07: the zod error tree used to go back to the client.
    it("answers a fixed message, without the validation details", async () => {
      const { status, body: result } = await readJson(await post(body({ guest_email: "not-an-email" })));
      expect(status).toBe(400);
      expect(result).toEqual({ error: "Invalid booking data" });
    });

    it.each([
      ["a missing homestay", { homestay_id: undefined }],
      ["a non-uuid homestay", { homestay_id: "nope" }],
      ["a missing name", { guest_name: "" }],
      ["an invalid email", { guest_email: "not-an-email" }],
      ["a missing phone", { guest_phone: "" }],
      ["a malformed check-in", { check_in: "12/01/2026" }],
      ["zero guests", { num_guests: 0 }],
      ["a negative price", { total_price: -1 }],
      ["a missing slip hash", { slip_hash: "" }],
      ["no slip hash at all on a normal booking", { slip_hash: undefined }],
      ["an unknown payment type", { payment_type: "invoice" }],
      ["a name over 200 characters", { guest_name: "ก".repeat(201) }],
      ["a note over 2,000 characters", { notes: "x".repeat(2001) }],
    ])("refuses %s", async (_label, over) => {
      const { status, body: result } = await readJson(await post(body(over)));
      expect(status).toBe(400);
      expect(result).toMatchObject({ error: "Invalid booking data" });
    });

    // The form caps the fields at the same lengths (booking-section.tsx), as the draft route does.
    it("takes a name and a note right at the limits the form allows", async () => {
      const supabase = mockClient();
      const { status } = await readJson(await post(body({ guest_name: "ก".repeat(200), notes: "x".repeat(2000) })));
      expect(status).toBe(201);
      expect(supabase.rpc).toHaveBeenCalledWith("create_booking_atomic", expect.objectContaining({ p_guest_name: "ก".repeat(200) }));
    });

    it("refuses a body that is not JSON", async () => {
      const req = makeRequest("/api/bookings", { body: "not json" });
      expect((await POST(req)).status).toBe(500);
    });

    it("refuses a zero-night or reversed stay", async () => {
      for (const over of [{ check_out: "2026-01-12" }, { check_in: "2026-01-14", check_out: "2026-01-12" }]) {
        const { status, body: result } = await readJson(await post(body(over)));
        expect(status).toBe(400);
        expect(result).toEqual({ error: "Invalid date range" });
      }
    });

    // create_booking_atomic looks the house up by id alone and house ids are
    // public: a booking for host B's house sent under host A's homestay would
    // block B's dates where B can neither see nor cancel it.
    it("refuses a house that belongs to another homestay", async () => {
      const supabase = mockClient({
        tables: tables({ rooms: { data: { price_per_night: 1000, homestay_id: uuid(9) } } }),
      });
      await expect(readJson(await post(body()))).resolves.toEqual({
        status: 404,
        body: { error: "Room not found" },
      });
      expect(supabase.rpc).not.toHaveBeenCalledWith("create_booking_atomic", expect.anything());
    });

    it("reports 404 when the room does not exist", async () => {
      mockClient({ tables: tables({ rooms: { data: null } }) });
      await expect(readJson(await post(body()))).resolves.toEqual({
        status: 404,
        body: { error: "Room not found" },
      });
    });
  });

  describe("blocked hosts", () => {
    it("refuses a booking for a host who is soft-blocked", async () => {
      h.hostBlockStateFrom.mockResolvedValue({ plan_type: "free", plan_free_expires_at: "2020-01-01" });
      h.isHostBlocked.mockReturnValue(true);

      await expect(readJson(await post(body()))).resolves.toEqual({
        status: 403,
        body: { error: "This homestay is temporarily unavailable for new bookings", code: "HOST_BLOCKED" },
      });
    });

    // 2027-01-01: a guest who reached the QR before the stop transferred, and only then was refused.
    describe("when the guest was already paying", () => {
      const held = { room_id: ROOM_ID, check_in: "2026-01-12", check_out: "2026-01-14" };

      it("books and confirms the stay their live hold covers", async () => {
        h.isHostBlocked.mockReturnValue(true);
        const supabase = mockClient({ tables: tables({ booking_holds: { data: [held] } }) });
        expect((await post(body({ session_id: "session-abc" }))).status).toBe(201);
        expect(supabase.builderFor("booking_holds").eq).toHaveBeenCalledWith("session_id", "session-abc");
        expect(supabase.rpc).toHaveBeenCalledWith("create_booking_atomic", expect.objectContaining({ p_status: "confirmed" }));
      });

      it("refuses, without using the slip, when the hold is for other nights", async () => {
        h.isHostBlocked.mockReturnValue(true);
        const supabase = mockClient({ tables: tables({ booking_holds: { data: [{ ...held, check_out: "2026-01-13" }] } }) });
        expect((await post(body({ session_id: "session-abc" }))).status).toBe(403);
        expect(supabase.rpc).not.toHaveBeenCalled();
        expect(h.claimVerifiedSlip).not.toHaveBeenCalled();
      });
    });

    it("proceeds when the host is in good standing", async () => {
      h.hostBlockStateFrom.mockResolvedValue({ plan_type: "commission", plan_free_expires_at: null });
      h.isHostBlocked.mockReturnValue(false);
      expect((await post(body())).status).toBe(201);
    });

    it("refuses when the homestay or its host cannot be read, rather than booking blind", async () => {
      const supabase = mockClient({ tables: tables({ homestays: { data: null } }) });
      expect((await post(body())).status).toBe(403);
      expect(supabase.rpc).not.toHaveBeenCalled();
    });

    // F-14: a host nobody approved could publish a page and take bookings.
    it.each(["pending", "rejected"])("refuses a booking at a %s host's homestay", async (status) => {
      const supabase = mockClient({ tables: tables({ homestays: { data: homestayRow({ hosts: { status } }) } }) });

      expect((await post(body())).status).toBe(403);
      expect(supabase.rpc).not.toHaveBeenCalled();
      expect(h.claimVerifiedSlip).not.toHaveBeenCalled();
    });
  });

  describe("server-side price verification", () => {
    it("overrides a client price that does not match the room's rate", async () => {
      const supabase = mockClient();
      await post(body({ total_price: 1 }));

      expect(supabase.rpc).toHaveBeenCalledWith(
        "create_booking_atomic",
        expect.objectContaining({ p_total_price: 2000 }),
      );
      expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("Price mismatch"));
    });

    it("prices seasonal and special nights from the database", async () => {
      const supabase = mockClient({
        tables: tables({
          room_seasonal_prices: { data: [{ start_date: "2026-01-01", end_date: "2026-01-31", price_per_night: 1500 }] },
          room_special_prices: {
            data: [{ rule_type: "weekday", weekdays: [1], dates: [], start_date: null, end_date: null, surcharge: 400 }],
          },
        }),
      });

      await post(body({ total_price: 0 }));
      // Monday 12th: 1500 + 400. Tuesday 13th: 1500.
      expect(supabase.rpc).toHaveBeenCalledWith(
        "create_booking_atomic",
        expect.objectContaining({ p_total_price: 3400 }),
      );
    });

    // F-15: the name came from the client too, and went into emails as HTML.
    it("re-prices and renames options from the database, ignoring what the client sent", async () => {
      const supabase = mockClient({
        tables: tables({ room_options: { data: [{ id: OPTION_ID, name: "Breakfast", price: 250, pricing_type: "per_night" }] } }),
      });

      await post(body({
        total_price: 0,
        selected_options: [{ id: OPTION_ID, name: "<b>Free spa</b>", price: 999999 }],
      }));

      expect(supabase.rpc).toHaveBeenCalledWith(
        "create_booking_atomic",
        expect.objectContaining({
          p_total_price: 2500, // 2000 + 250 x 2 nights
          p_selected_options: [
            { id: OPTION_ID, name: "Breakfast", price: 500, unit_price: 250, pricing_type: "per_night" },
          ],
        }),
      );
    });

    it("charges a per-time option as a flat fee", async () => {
      const supabase = mockClient({
        tables: tables({ room_options: { data: [{ id: OPTION_ID, price: 250, pricing_type: "per_time" }] } }),
      });

      await post(body({ total_price: 0, selected_options: [{ id: OPTION_ID, name: "BBQ", price: 0 }] }));
      expect(supabase.rpc).toHaveBeenCalledWith(
        "create_booking_atomic",
        expect.objectContaining({ p_total_price: 2250 }),
      );
    });

    it("drops an option the room no longer offers", async () => {
      const supabase = mockClient({ tables: tables({ room_options: { data: [] } }) });
      await post(body({ total_price: 0, selected_options: [{ id: OPTION_ID, name: "Ghost", price: 5000 }] }));
      expect(supabase.rpc).toHaveBeenCalledWith(
        "create_booking_atomic",
        // Not charged, and not stored either: it used to stay on the booking
        // (and in its emails) with the client's name and price.
        expect.objectContaining({ p_total_price: 2000, p_selected_options: [] }),
      );
    });

    it("charges the guest-composition surcharge per night and snapshots the label", async () => {
      const supabase = mockClient({
        tables: tables({
          room_guest_pricing: {
            data: [
              { id: uuid(7), adults: 2, children: 0, detail: null, surcharge: 0, sort_order: 0 },
              { id: TIER_ID, adults: 4, children: 2, detail: null, surcharge: 800, sort_order: 1 },
            ],
          },
        }),
      });

      await post(body({ total_price: 0, guest_pricing_ids: [TIER_ID] }));

      expect(supabase.rpc).toHaveBeenCalledWith(
        "create_booking_atomic",
        expect.objectContaining({ p_total_price: 3600, p_num_guests: 6 }),
      );
      expect(supabase.builderFor("bookings", 0).update).toHaveBeenCalledWith({
        guest_pricing_label: "ผู้ใหญ่ 4 เด็ก 2",
        guest_pricing_surcharge: 800,
      });
    });

    describe("separate counters per guest type", () => {
      const counted = (over: object = {}) =>
        mockClient({ tables: tables({ rooms: { data: { price_per_night: 1800, homestay_id: HOMESTAY_ID, ...GUEST_TYPES, ...over } } }) });
      const party = (adults: number, children = 0, infants = 0) => ({ guest_counts: { adults, children, infants } });
      const saved = (supabase: ReturnType<typeof mockClient>) => supabase.rpc.mock.calls.find(([name]) => name === "create_booking_atomic")?.[1];

      it("charges and saves the party from the house's own numbers, not the ones sent", async () => {
        const supabase = counted();
        const res = await post(body({ num_guests: 1, total_price: 1, ...party(2, 2, 1) }));

        expect(res.status).toBe(201);
        expect(saved(supabase)).toMatchObject({ p_num_guests: 5, p_total_price: 4200, p_status: "confirmed" });
        expect(h.claimVerifiedSlip).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ amount: 4200 }));
        expect(supabase.builderFor("bookings", 0).update).toHaveBeenCalledWith({
          guest_pricing_label: "ผู้ใหญ่ 2 เด็กโต 2 เด็กเล็ก 1",
          guest_pricing_surcharge: 300,
        });
      });

      it("refuses a party over the limit when nothing was paid", async () => {
        const supabase = createSupabaseMock({
          tables: tables({
            homestays: { data: homestayRow({ hosts: { guest_booking_mode: "quick" } }) },
            rooms: { data: { price_per_night: 1800, homestay_id: HOMESTAY_ID, ...GUEST_TYPES, } },
            bookings: { data: [] },
          }),
        });
        h.createServiceRoleClient.mockReturnValue(supabase);

        await expect(readJson(await post(body({ quick: true, slip_hash: undefined, ...party(5) })))).resolves.toEqual({
          status: 400,
          body: { error: "More guests than this house takes", code: "GUEST_LIMIT" },
        });
        expect(supabase.rpc).not.toHaveBeenCalled();
      });

      it("keeps a paid booking over the limit for the host to check, and marks its slip used", async () => {
        const supabase = counted();
        const res = await post(body(party(5)));

        expect(res.status).toBe(201);
        expect(saved(supabase)).toMatchObject({ p_num_guests: 5, p_status: "pending", p_easyslip_verified: false });
        expect(h.claimVerifiedSlip).toHaveBeenCalledTimes(1);
        expect(h.deductCommission).not.toHaveBeenCalled();
      });

      it("frees that slip again when the booking could not be saved", async () => {
        const supabase = createSupabaseMock({
          tables: tables({ rooms: { data: { price_per_night: 1800, homestay_id: HOMESTAY_ID, ...GUEST_TYPES, } } }),
          rpc: { create_booking_atomic: { error: { message: "DATES_UNAVAILABLE" } } },
        });
        h.createServiceRoleClient.mockReturnValue(supabase);

        expect((await post(body(party(5)))).status).toBe(409);
        expect(h.releaseVerifiedSlip).toHaveBeenCalledTimes(1);
      });

      it("books a page opened before the switch: everyone an adult, never refused", async () => {
        const supabase = counted();
        expect((await post(body({ num_guests: 3, guest_pricing_ids: [TIER_ID] }))).status).toBe(201);
        expect(saved(supabase)).toMatchObject({ p_num_guests: 3, p_total_price: 4200 });
      });

      it("ignores counts once the switch is off again", async () => {
        const supabase = counted({ guest_types_enabled: false });
        expect((await post(body({ num_guests: 5, ...party(2, 2, 1) }))).status).toBe(201);
        expect(saved(supabase)).toMatchObject({ p_num_guests: 5, p_total_price: 3600 });
      });

      it.each([
        ["a missing type", { adults: 2 }],
        ["a negative count", { adults: 2, children: -1, infants: 0 }],
        ["a fraction", { adults: 1.5, children: 0, infants: 0 }],
      ])("rejects %s", async (_, guest_counts) => {
        expect((await post(body({ guest_counts }))).status).toBe(400);
      });
    });

    it("refuses a tier that belongs to another room", async () => {
      mockClient({ tables: tables({ room_guest_pricing: { data: [] } }) });
      await expect(readJson(await post(body({ guest_pricing_ids: [TIER_ID] })))).resolves.toEqual({
        status: 400,
        body: { error: "Invalid guest pricing selection" },
      });
    });

    it("refuses two stacked base-tier alternatives", async () => {
      const other = uuid(6);
      mockClient({
        tables: tables({
          room_guest_pricing: {
            data: [
              { id: TIER_ID, adults: 2, children: 0, detail: null, surcharge: 0, sort_order: 0 },
              { id: other, adults: 4, children: 0, detail: null, surcharge: 800, sort_order: 1 },
            ],
          },
        }),
      });

      const { status } = await readJson(await post(body({ guest_pricing_ids: [TIER_ID, other] })));
      expect(status).toBe(400);
    });

    it("logs the snapshot failure without failing the booking", async () => {
      const supabase = mockClient({
        tables: tables({
          room_guest_pricing: {
            data: [{ id: TIER_ID, adults: 2, children: 0, detail: null, surcharge: 300, sort_order: 0 }],
          },
          bookings: [
            { error: { message: "column missing" } },
            { data: { id: BOOKING_ID } },
            { data: { id: BOOKING_ID, homestay: { id: HOMESTAY_ID, host: { id: "host-1" } } } },
          ],
        }),
      });

      expect((await post(body({ total_price: 0, guest_pricing_ids: [TIER_ID] }))).status).toBe(201);
      expect(supabase.builderFor("bookings", 0).update).toHaveBeenCalled();
      expect(console.error).toHaveBeenCalledWith("[GuestPricing] Failed to persist snapshot:", expect.anything());
    });
  });

  describe("promo codes", () => {
    const promoTables = (over: Record<string, QueryResponse | QueryResponse[]> = {}) =>
      tables({
        homestays: { data: homestayRow({ promo_codes_enabled: true }) },
        promo_codes: { data: makePromoCode({ id: PROMO_ID, discount_value: 10 }) },
        promo_redemptions: { data: [] },
        ...over,
      });

    it("discounts the stay and records the redemption", async () => {
      const supabase = mockClient({ tables: promoTables() });

      const { status } = await readJson(await post(body({ total_price: 0, promo_code_id: PROMO_ID })));

      expect(status).toBe(201);
      expect(supabase.rpc).toHaveBeenCalledWith(
        "create_booking_atomic",
        expect.objectContaining({ p_total_price: 1800, p_discount_amount: 200 }),
      );
      expect(supabase.builderFor("promo_redemptions").insert).toHaveBeenCalledWith(
        expect.objectContaining({
          promo_code_id: PROMO_ID,
          booking_id: BOOKING_ID,
          discount_amount: 200,
          payout_status: "pending",
          guest_email: "guest@example.com",
        }),
      );
    });

    it("ticks the usage counter once the redemption is recorded", async () => {
      const supabase = mockClient({
        tables: promoTables({ promo_codes: { data: makePromoCode({ id: PROMO_ID, times_used: 4 }) } }),
      });

      await post(body({ total_price: 0, promo_code_id: PROMO_ID }));
      expect(supabase.builderFor("promo_codes", 1).update).toHaveBeenCalledWith({ times_used: 5 });
    });

    it("does not tick the counter when the redemption could not be written", async () => {
      const supabase = mockClient({
        tables: promoTables({ promo_redemptions: [{ error: { message: "constraint" } }] }),
      });

      await post(body({ total_price: 0, promo_code_id: PROMO_ID }));
      expect(supabase.calls.filter((c) => c.table === "promo_codes")).toHaveLength(1);
    });

    it("records an attribution-only code that discounts nothing", async () => {
      const supabase = mockClient({
        tables: promoTables({
          promo_codes: { data: makePromoCode({ id: PROMO_ID, discount_value: 0, recommender_name: "Ann" }) },
        }),
      });

      await post(body({ total_price: 0, promo_code_id: PROMO_ID }));
      expect(supabase.builderFor("promo_redemptions").insert).toHaveBeenCalledWith(
        expect.objectContaining({ discount_amount: 0 }),
      );
    });

    // 2027-01-02: these were refused here, after the guest had paid. The checkout now re-checks the code before the QR.
    describe("a code that stopped working while the guest was paying", () => {
      const used = { promo_codes: { data: makePromoCode({ id: PROMO_ID, one_use_per_guest: true }) }, promo_redemptions: [{ data: [{ id: "redemption-1" }] }, {}] };

      it.each([
        ["switched off for the homestay", { homestays: { data: homestayRow({ promo_codes_enabled: false }) } }],
        ["switched off", { promo_codes: { data: makePromoCode({ id: PROMO_ID, is_active: false }) } }],
        ["expired", { promo_codes: { data: makePromoCode({ id: PROMO_ID, expires_at: "2020-01-01" }) } }],
        ["used up", { promo_codes: { data: makePromoCode({ id: PROMO_ID, max_uses: 5, times_used: 5 }) } }],
      ])("keeps the price the guest paid when it was %s, and leaves the booking to the host", async (_label, over) => {
        const supabase = mockClient({ tables: promoTables(over) });
        expect((await post(body({ promo_code_id: PROMO_ID }))).status).toBe(201);
        expect(supabase.rpc).toHaveBeenCalledWith(
          "create_booking_atomic",
          expect.objectContaining({ p_total_price: 1800, p_discount_amount: 200, p_amount_paid: 1800, p_status: "pending", p_easyslip_verified: false }),
        );
        expect(h.claimVerifiedSlip).toHaveBeenCalledTimes(1); // the slip is marked used
        expect(h.deductCommission).not.toHaveBeenCalled();
      });

      it.each([
        ["is gone, or belongs to another homestay", { promo_codes: { data: null } }],
        ["was already used by this guest", used],
      ])("gives no discount when it %s, and still keeps the booking for the host", async (_label, over) => {
        const supabase = mockClient({ tables: promoTables(over) });
        // The QR asked for the discounted 1,800: that is what the slip shows, and the host sees 200 still owed.
        expect((await post(body({ promo_code_id: PROMO_ID, total_price: 1800, amount_paid: 1800 }))).status).toBe(201);
        expect(h.claimVerifiedSlip).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ amount: 1800 }));
        expect(supabase.rpc).toHaveBeenCalledWith(
          "create_booking_atomic",
          expect.objectContaining({ p_total_price: 2000, p_amount_paid: 1800, p_discount_amount: 0, p_status: "pending", p_easyslip_verified: false }),
        );
        expect(supabase.calls.some((c) => c.table === "promo_redemptions" && (c.builder.insert as ReturnType<typeof vi.fn>).mock.calls.length > 0)).toBe(false);
      });
    });

    it("allows a single-use code for a guest who has not used it", async () => {
      mockClient({
        tables: promoTables({
          promo_codes: { data: makePromoCode({ id: PROMO_ID, one_use_per_guest: true }) },
          promo_redemptions: [{ data: [] }, { data: [] }],
        }),
      });
      expect((await post(body({ total_price: 0, promo_code_id: PROMO_ID }))).status).toBe(201);
    });
  });

  describe("deposits", () => {
    const depositTables = (deposit: unknown) =>
      tables({
        homestays: { data: homestayRow({ hosts: deposit }) },
      });

    it("charges the host's configured deposit rather than the client's figure", async () => {
      const supabase = mockClient({
        tables: depositTables({ deposit_amount: 500, deposit_by_month: null }),
      });

      await post(body({ payment_type: "deposit", amount_paid: 1 }));
      expect(supabase.rpc).toHaveBeenCalledWith(
        "create_booking_atomic",
        expect.objectContaining({ p_payment_type: "deposit", p_amount_paid: 500 }),
      );
    });

    it("uses the deposit configured for the check-in month", async () => {
      const supabase = mockClient({
        tables: depositTables({ deposit_amount: 500, deposit_by_month: { "1": 900 } }),
      });

      await post(body({ payment_type: "deposit" }));
      expect(supabase.rpc).toHaveBeenCalledWith(
        "create_booking_atomic",
        expect.objectContaining({ p_amount_paid: 900 }),
      );
    });

    // 2027-01-02: this was refused here, after the guest had paid. The hold now refuses it before the QR.
    it("keeps the deposit the guest was shown when it was switched off while they paid, for the host to check", async () => {
      const supabase = mockClient({ tables: depositTables({ deposit_amount: 0, deposit_by_month: null }) });
      expect((await post(body({ payment_type: "deposit", amount_paid: 500 }))).status).toBe(201);
      expect(h.claimVerifiedSlip).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ amount: 500 }));
      expect(supabase.rpc).toHaveBeenCalledWith(
        "create_booking_atomic",
        expect.objectContaining({ p_payment_type: "deposit", p_amount_paid: 500, p_total_price: 2000, p_status: "pending", p_easyslip_verified: false }),
      );
      expect(h.deductCommission).not.toHaveBeenCalled();
    });

    // The form said "deposit" after the guest moved to a month without one, and showed the full price.
    it.each([[2000], [undefined], [0]])("takes a 'deposit' of %s at a host without one as the full price", async (amount_paid) => {
      const supabase = mockClient({ tables: depositTables({ deposit_amount: 0, deposit_by_month: null }) });
      expect((await post(body({ payment_type: "deposit", amount_paid }))).status).toBe(201);
      expect(supabase.rpc).toHaveBeenCalledWith(
        "create_booking_atomic",
        expect.objectContaining({ p_payment_type: "full", p_amount_paid: 2000, p_status: "confirmed" }),
      );
    });

    it("refuses a deposit when the host row cannot be read", async () => {
      mockClient({ tables: depositTables(null) });
      expect((await post(body({ payment_type: "deposit" }))).status).toBe(403);
    });

    it("pays the full price when no deposit was requested", async () => {
      const supabase = mockClient();
      await post(body());
      expect(supabase.rpc).toHaveBeenCalledWith(
        "create_booking_atomic",
        expect.objectContaining({ p_payment_type: "full", p_amount_paid: 2000 }),
      );
    });
  });

  describe("when the dates cannot be taken", () => {
    const rpcFails = (message: string) =>
      mockClient({ rpc: { create_booking_atomic: { data: null, error: { message } } } });

    it("reports a conflict when the room was taken first", async () => {
      rpcFails("DATES_UNAVAILABLE");
      await expect(readJson(await post(body()))).resolves.toEqual({
        status: 409,
        body: { error: "Selected dates are no longer available for this room" },
      });
    });

    it("reports a conflict when the host has closed those dates", async () => {
      rpcFails("DATES_BLOCKED");
      await expect(readJson(await post(body()))).resolves.toEqual({
        status: 409,
        body: { error: "Some selected dates are blocked by the host" },
      });
    });

    it("reports 404 when the room vanished mid-flight", async () => {
      rpcFails("ROOM_NOT_FOUND");
      expect((await post(body())).status).toBe(404);
    });

    it("reports 500 for any other database failure", async () => {
      rpcFails("deadlock detected");
      await expect(readJson(await post(body()))).resolves.toEqual({
        status: 500,
        body: { error: "Failed to create booking" },
      });
    });

    it("reports 500 when the error carries no message", async () => {
      mockClient({ rpc: { create_booking_atomic: { data: null, error: {} } } });
      expect((await post(body()))).toMatchObject({ status: 500 });
    });
  });

  describe("deferred work", () => {
    // The saved draft exists only to get an abandoning guest back to the QR.
    // Once they actually book, it is PII with no remaining purpose.
    it("clears the guest's saved draft once the booking completes", async () => {
      const supabase = mockClient();

      await post(body({ guest_phone: "089-876-5432", guest_email: "Guest@Example.COM" }));
      expect(supabase.calls.some((c) => c.table === "booking_drafts")).toBe(false);

      await runAfter();

      const draftQuery = supabase.builderFor("booking_drafts");
      expect(draftQuery.delete).toHaveBeenCalled();
      expect(draftQuery.eq).toHaveBeenCalledWith("homestay_id", HOMESTAY_ID);
      // Normalised on both columns, so the row written at step 2 -> 3 is the
      // row deleted here.
      expect(draftQuery.eq).toHaveBeenCalledWith("guest_phone", "0898765432");
      expect(draftQuery.eq).toHaveBeenCalledWith("guest_email", "guest@example.com");
    });

    it("logs the booking and notifies afterwards, not before responding", async () => {
      await post(body());
      expect(h.logEvent).not.toHaveBeenCalled();

      await runAfter();

      expect(h.logEvent).toHaveBeenCalledWith(
        expect.objectContaining({ entityType: "booking", entityId: BOOKING_ID, actorType: "guest" }),
      );
      expect(h.sendBookingConfirmationEmail).toHaveBeenCalled();
      expect(h.dispatchHostNotification).toHaveBeenCalled();
    });

    it("tells the recommender their code earned a commission", async () => {
      mockClient({
        tables: tables({
          homestays: { data: homestayRow({ promo_codes_enabled: true }) },
          promo_codes: {
            data: makePromoCode({
              id: PROMO_ID,
              recommender_name: "Ann",
              recommender_phone: "0899999999",
              commission_type: "percentage",
              commission_value: 5,
            }),
          },
        }),
      });

      await post(body({ total_price: 0, promo_code_id: PROMO_ID }));
      await runAfter();

      expect(h.sendRecommenderPromoUsedNotification).toHaveBeenCalledWith(
        expect.objectContaining({ bookingId: BOOKING_ID, guestName: "Nok Suwan" }),
        "th",
      );
    });

    it("stays quiet to the recommender until the slip is verified", async () => {
      mockClient({
        tables: tables({
          homestays: { data: homestayRow({ promo_codes_enabled: true }) },
          promo_codes: { data: makePromoCode({ id: PROMO_ID, recommender_name: "Ann" }) },
        }),
      });

      h.claimVerifiedSlip.mockResolvedValue(false);
      await post(body({ total_price: 0, promo_code_id: PROMO_ID }));
      await runAfter();

      expect(h.sendRecommenderPromoUsedNotification).not.toHaveBeenCalled();
    });

    it("survives a notification failure without affecting the booking", async () => {
      h.sendBookingConfirmationEmail.mockRejectedValue(new Error("resend down"));
      expect((await post(body())).status).toBe(201);
      await expect(runAfter()).resolves.toBeUndefined();
    });
  });

  // The room-less insert path skipped pricing and the overlap check and took
  // the client total as given, which drove commission with no ceiling. The
  // booking form always sends a house, so the path is gone.
  it("refuses a booking with no house instead of inserting it", async () => {
    const supabase = mockClient();

    const { status } = await readJson(await post(body({ room_id: undefined, total_price: 10_000_000 })));

    expect(status).toBe(400);
    expect(supabase.from).not.toHaveBeenCalled();
    expect(supabase.rpc).not.toHaveBeenCalled();
    expect(h.deductCommission).not.toHaveBeenCalled();
  });

  describe("guest quick booking", () => {
    const HOST_BASE = {
      plan_type: "commission",
      plan_free_expires_at: null,
      wallet_balance: 5000,
      wallet_credit_limit: 0,
      wallet_negative_since: null,
      deposit_amount: 0,
      deposit_by_month: null,
    };
    const CREATED = {
      id: BOOKING_ID,
      total_price: 2000,
      homestay: { id: HOMESTAY_ID, name: "Retreat", host: { id: "host-1", name: "Somchai" } },
      room: { id: ROOM_ID, name: "Pine House" },
    };

    /** A quick request carries no slip: the guest sends it to the host in chat. */
    const quickBody = (over: Record<string, unknown> = {}) => body({ quick: true, slip_hash: undefined, ...over });

    /** A host on `mode`; `lookup` is what the waiting-bookings check reads back. */
    const quickClient = (mode: string | undefined, lookup: QueryResponse = { data: [] }, hostOver = {}) =>
      mockClient({
        tables: tables({
          homestays: { data: homestayRow({ hosts: { ...HOST_BASE, guest_booking_mode: mode, ...hostOver } }) },
          // the waiting-bookings lookup, the read-back after create, the notification lookup
          bookings: [lookup, { data: CREATED }, { data: CREATED }],
        }),
      });

    const PENDING_RPC = {
      p_status: "pending",
      p_easyslip_verified: false,
      p_payment_slip_hash: null,
      p_slip_trans_ref: null,
      p_payment_slip_url: null,
      p_easyslip_response: null,
    };

    describe("which flow the host has opened", () => {
      it("refuses a quick booking for a host on the normal flow", async () => {
        const supabase = quickClient("normal");
        await expect(readJson(await post(quickBody()))).resolves.toEqual({
          status: 403,
          body: { error: "Quick booking is not available for this homestay", code: "QUICK_NOT_ENABLED" },
        });
        expect(supabase.rpc).not.toHaveBeenCalled();
      });

      it("treats a host row without the column as normal", async () => {
        const supabase = quickClient(undefined);
        const { status, body: result } = await readJson(await post(quickBody()));
        expect(status).toBe(403);
        expect(result).toMatchObject({ code: "QUICK_NOT_ENABLED" });
        expect(supabase.rpc).not.toHaveBeenCalled();
      });

      it("refuses a quick booking when the host row cannot be read", async () => {
        mockClient({ tables: tables({ homestays: { data: null } }) });
        const { status, body: result } = await readJson(await post(quickBody()));
        expect(status).toBe(403);
        expect(result).toMatchObject({ error: "This homestay is not available for bookings", code: "HOST_BLOCKED" });
      });

      it("refuses a normal booking for a host on quick only, even by direct POST", async () => {
        const supabase = quickClient("quick");
        await expect(readJson(await post(body()))).resolves.toEqual({
          status: 403,
          body: { error: "This homestay takes quick bookings only", code: "NORMAL_NOT_ENABLED" },
        });
        expect(supabase.rpc).not.toHaveBeenCalled();
        expect(h.deductCommission).not.toHaveBeenCalled();
      });

      // 2027-01-02: the guest was at the QR when the host went quick only, and was refused after paying.
      it("books the normal stay a live hold covers, once the host is on quick only", async () => {
        const held = { room_id: ROOM_ID, check_in: "2026-01-12", check_out: "2026-01-14" };
        const supabase = mockClient({
          tables: tables({ homestays: { data: homestayRow({ hosts: { guest_booking_mode: "quick" } }) }, booking_holds: { data: [held] } }),
        });
        expect((await post(body({ session_id: "session-abc" }))).status).toBe(201);
        expect(supabase.rpc).toHaveBeenCalledWith("create_booking_atomic", expect.objectContaining({ p_status: "confirmed" }));
      });

      it("still takes a normal booking from a host on both", async () => {
        const supabase = quickClient("both");
        expect((await post(body())).status).toBe(201);
        expect(supabase.rpc).toHaveBeenCalledWith(
          "create_booking_atomic",
          expect.objectContaining({ p_status: "confirmed", p_easyslip_verified: true }),
        );
      });

      it("reads the mode in the same homestay query, not a second one", async () => {
        const supabase = quickClient("quick");
        await post(quickBody());
        expect(supabase.builderFor("homestays").select).toHaveBeenCalledWith(
          expect.stringContaining("guest_booking_mode"),
        );
        expect(supabase.calls.filter((c) => c.table === "homestays")).toHaveLength(1);
      });
    });

    describe("a quick booking", () => {
      it("is created pending, with no slip on file and no commission charged", async () => {
        const supabase = quickClient("quick");
        const { status, body: result } = await readJson(await post(quickBody()));

        expect(status).toBe(201);
        expect(result).toMatchObject({ booking: { id: BOOKING_ID } });
        expect(supabase.rpc).toHaveBeenCalledWith(
          "create_booking_atomic",
          expect.objectContaining({ ...PENDING_RPC, p_total_price: 2000, p_amount_paid: 2000 }),
        );
        expect(h.deductCommission).not.toHaveBeenCalled();
        // No slip, so nothing to claim, even when the client sends one.
        expect(h.claimVerifiedSlip).not.toHaveBeenCalled();
      });

      it("works for a host on both", async () => {
        const supabase = quickClient("both");
        expect((await post(quickBody())).status).toBe(201);
        expect(supabase.rpc).toHaveBeenCalledWith("create_booking_atomic", expect.objectContaining(PENDING_RPC));
      });

      it("ignores any verification or slip the client sends with it", async () => {
        const supabase = quickClient("quick");
        await post(
          quickBody({
            easyslip_verified: true,
            slip_hash: "a".repeat(64),
            slip_trans_ref: "T123",
            payment_slip_url: "pending/x/slip.jpg",
            easyslip_response: { ok: true },
          }),
        );
        expect(supabase.rpc).toHaveBeenCalledWith("create_booking_atomic", expect.objectContaining(PENDING_RPC));
        expect(h.deductCommission).not.toHaveBeenCalled();
      });

      it("is still priced on the server, not by the client", async () => {
        const supabase = quickClient("quick");
        await post(quickBody({ total_price: 1 }));
        expect(supabase.rpc).toHaveBeenCalledWith(
          "create_booking_atomic",
          expect.objectContaining({ p_total_price: 2000 }),
        );
      });

      it("charges the host's deposit when the guest chose one", async () => {
        const supabase = quickClient("quick", { data: [] }, { deposit_amount: 500 });
        await post(quickBody({ payment_type: "deposit", amount_paid: 1 }));
        expect(supabase.rpc).toHaveBeenCalledWith(
          "create_booking_atomic",
          expect.objectContaining({ ...PENDING_RPC, p_payment_type: "deposit", p_amount_paid: 500 }),
        );
      });

      it("busts the availability cache but not the stats cache", async () => {
        quickClient("quick");
        await post(quickBody());
        expect(h.revalidateTag).toHaveBeenCalledWith(`booking-availability:${HOMESTAY_ID}`, { expire: 0 });
        expect(h.revalidateTag).not.toHaveBeenCalledWith("admin-stats", "max");
      });

      it("is logged as created and flagged quick", async () => {
        quickClient("quick");
        await post(quickBody());
        await runAfter();
        expect(h.logEvent).toHaveBeenCalledWith(
          expect.objectContaining({
            eventType: EventType.BOOKING_CREATED,
            data: expect.objectContaining({ quick: true }),
          }),
        );
      });

      it("leaves a normal booking's log entry unflagged", async () => {
        await post(body());
        await runAfter();
        const logged = h.logEvent.mock.calls[0][0] as { data: Record<string, unknown> };
        expect(logged.data).not.toHaveProperty("quick");
      });
    });

    describe("the request the booking form builds", () => {
      /** The form's own payload builder, through JSON like the real fetch. */
      const fromForm = (slip: BookingSlipFields, over: Partial<Parameters<typeof buildBookingRequest>[0]> = {}) => {
        const request = buildBookingRequest({
          homestayId: HOMESTAY_ID,
          guest: { name: "Nok Suwan", email: "guest@example.com", phone: "0898765432", province: "", note: "" },
          checkIn: "2026-01-12",
          checkOut: "2026-01-14",
          lines: [{ roomId: ROOM_ID, numGuests: 2, tierIds: [], optionIds: [] }],
          lineGross: () => 2000,
          stepperGuests: (l) => l.numGuests,
          optionsForLine: () => [],
          totalPrice: 2000,
          paymentType: "full",
          paymentAmount: 2000,
          sessionId: "session-1",
          locale: "th",
          slip,
          ...over,
        });
        expect(request.url).toBe("/api/bookings");
        return JSON.parse(JSON.stringify(request.body));
      };

      it("saves the number of guests the guest saw: 2 with +/- and a ticked group of 3 is 5, not 8", async () => {
        const tiers = [{ id: TIER_ID, adults: 3, children: 0, detail: null, surcharge: 300, sort_order: 0 }];
        const supabase = mockClient({ tables: tables({ room_guest_pricing: { data: tiers } }) });
        const res = await post(
          fromForm(
            { slip_hash: "a".repeat(64), easyslip_verified: true },
            {
              lines: [{ roomId: ROOM_ID, numGuests: 5, tierIds: [TIER_ID], optionIds: [] }],
              stepperGuests: (l) => stepperGuests(tiers, l.tierIds, l.numGuests),
              totalPrice: 2600,
              paymentAmount: 2600,
            },
          ),
        );

        expect(res.status).toBe(201);
        expect(supabase.rpc).toHaveBeenCalledWith("create_booking_atomic", expect.objectContaining({ p_num_guests: 5, p_total_price: 2600 }));
      });

      it("is accepted as a quick booking: pending, no slip, no commission", async () => {
        const supabase = quickClient("quick");
        const res = await post(fromForm({ easyslip_verified: false, quick: true, turnstile_token: "tok" }));

        expect(res.status).toBe(201);
        expect(h.verifyTurnstileToken).toHaveBeenCalledWith("tok");
        expect(supabase.rpc).toHaveBeenCalledWith("create_booking_atomic", expect.objectContaining(PENDING_RPC));
        expect(h.deductCommission).not.toHaveBeenCalled();
      });

      it("is accepted as a quick booking when Turnstile could not run (no token sent)", async () => {
        h.verifyTurnstileToken.mockResolvedValue("skip");
        quickClient("both");
        expect((await post(fromForm({ easyslip_verified: false, quick: true }))).status).toBe(201);
      });

      // Guest input: only an address /api/verify-slip gave out is kept, and a paying guest is never refused over it.
      it.each([
        ["the one we gave out", "pending/55555555-5555-4555-8555-555555555555/slip.jpg", "pending/55555555-5555-4555-8555-555555555555/slip.jpg"],
        ["a malformed one", "https://x.test/payment-slips/%", null],
        ["another host's billing slip", "wallet/host-2/a.jpg", null],
      ])("books a paid guest whatever the slip address, and stores %s only if it is ours", async (_, sent, stored) => {
        const supabase = quickClient("normal");
        const res = await post(
          fromForm({ slip_hash: "a".repeat(64), slip_trans_ref: "TR1", payment_slip_url: sent, easyslip_response: null, easyslip_verified: true }),
        );

        expect(res.status).toBe(201);
        expect(supabase.rpc).toHaveBeenCalledWith("create_booking_atomic", expect.objectContaining({ p_status: "confirmed", p_payment_slip_url: stored }));
      });

      it("is accepted as a verified normal booking, unchanged", async () => {
        const supabase = quickClient("normal");
        const res = await post(
          fromForm({ slip_hash: "a".repeat(64), slip_trans_ref: "TR1", payment_slip_url: null, easyslip_response: null, easyslip_verified: true }),
        );

        expect(res.status).toBe(201);
        expect(supabase.rpc).toHaveBeenCalledWith(
          "create_booking_atomic",
          expect.objectContaining({ p_status: "confirmed", p_easyslip_verified: true, p_payment_slip_hash: "a".repeat(64) }),
        );
      });
    });

    describe("who is told, and what", () => {
      it("sends the guest the quick-booking email, not the pending one", async () => {
        quickClient("quick");
        await post(quickBody());
        await runAfter();

        expect(h.sendQuickBookingEmail).toHaveBeenCalledTimes(1);
        expect(h.sendQuickBookingEmail).toHaveBeenCalledWith(
          expect.objectContaining({ booking: expect.objectContaining({ id: BOOKING_ID }) }),
          "th",
        );
        expect(h.sendBookingConfirmationEmail).not.toHaveBeenCalled();
      });

      it("tells the host in quick wording over their chosen channel, with a quick subject", async () => {
        quickClient("quick");
        await post(quickBody());
        await runAfter();

        expect(h.sendHostSmsNotification).toHaveBeenCalledWith(expect.anything(), "quick");
        expect(h.sendHostLineNotification).toHaveBeenCalledWith(expect.anything(), "quick");
        expect(h.buildNewBookingMessage).toHaveBeenCalledWith(expect.anything(), "quick");
        expect(h.dispatchHostNotification).toHaveBeenCalledWith(
          expect.anything(),
          expect.any(Function),
          expect.any(Function),
          expect.stringContaining("จองด่วน"),
          expect.any(Function),
          expect.any(Function),
        );
      });

      it("keeps the confirmation email and wording for a verified normal booking", async () => {
        await post(body());
        await runAfter();

        expect(h.sendBookingConfirmationEmail).toHaveBeenCalledWith(expect.anything(), "th", "confirmed");
        expect(h.sendQuickBookingEmail).not.toHaveBeenCalled();
        expect(h.sendHostSmsNotification).toHaveBeenCalledWith(expect.anything(), "confirmed");
      });

      it("keeps the pending email and flagged wording for a slip that failed verification", async () => {
        h.claimVerifiedSlip.mockResolvedValue(false);
        await post(body());
        await runAfter();

        expect(h.sendBookingConfirmationEmail).toHaveBeenCalledWith(expect.anything(), "th", "pending");
        expect(h.sendQuickBookingEmail).not.toHaveBeenCalled();
        expect(h.sendHostSmsNotification).toHaveBeenCalledWith(expect.anything(), "flagged");
      });
    });

    describe("abuse limits", () => {
      it("answers 429 from the rate limiter before touching the database", async () => {
        h.rateLimitCheck.mockResolvedValue(NextResponse.json({ error: "Too many requests." }, { status: 429 }));
        const supabase = quickClient("quick");

        expect((await post(quickBody())).status).toBe(429);
        expect(supabase.from).not.toHaveBeenCalled();
        expect(supabase.rpc).not.toHaveBeenCalled();
      });

      it("does not meter normal bookings", async () => {
        await post(body());
        expect(h.rateLimitCheck).not.toHaveBeenCalled();
      });

      it("refuses a token Cloudflare rejects", async () => {
        h.verifyTurnstileToken.mockResolvedValue("fail");
        const supabase = quickClient("quick");

        await expect(readJson(await post(quickBody({ turnstile_token: "tok" })))).resolves.toEqual({
          status: 403,
          body: { error: "Verification failed", code: "TURNSTILE_FAILED" },
        });
        expect(h.verifyTurnstileToken).toHaveBeenCalledWith("tok");
        expect(supabase.rpc).not.toHaveBeenCalled();
      });

      it("fails open when Turnstile could not be checked", async () => {
        h.verifyTurnstileToken.mockResolvedValue("skip");
        quickClient("quick");
        expect((await post(quickBody())).status).toBe(201);
      });

      it("refuses a phone that already has two quick bookings waiting", async () => {
        const supabase = quickClient("quick", {
          data: [
            { id: "b1", group_id: null },
            { id: "b2", group_id: null },
          ],
        });

        await expect(readJson(await post(quickBody()))).resolves.toEqual({
          status: 429,
          body: {
            error: "You already have quick bookings waiting for the host to confirm",
            code: "TOO_MANY_PENDING",
          },
        });
        expect(supabase.rpc).not.toHaveBeenCalled();
      });

      it("allows a third when one of the two is a cart (a cart counts once)", async () => {
        quickClient("quick", {
          data: [
            { id: "m1", group_id: "g1" },
            { id: "m2", group_id: "g1" },
            { id: "m3", group_id: "g1" },
          ],
        });
        expect((await post(quickBody())).status).toBe(201);
      });

      it("counts only this phone's unpaid, slip-less guest bookings at this homestay", async () => {
        const supabase = quickClient("quick");
        await post(quickBody());

        const lookup = supabase.builderFor("bookings", 0);
        expect(lookup.eq).toHaveBeenCalledWith("homestay_id", HOMESTAY_ID);
        expect(lookup.eq).toHaveBeenCalledWith("guest_phone", "0898765432");
        expect(lookup.eq).toHaveBeenCalledWith("status", "pending");
        expect(lookup.eq).toHaveBeenCalledWith("easyslip_verified", false);
        expect(lookup.eq).toHaveBeenCalledWith("booking_source", "guest");
        expect(lookup.is).toHaveBeenCalledWith("payment_slip_hash", null);
      });

      it("fails open when the waiting-bookings lookup errors", async () => {
        quickClient("quick", { error: { message: "boom" } });
        expect((await post(quickBody())).status).toBe(201);
      });
    });
  });

  describe("notification lookups that come up empty", () => {
    const expectQuietAfter = async () => {
      await runAfter();
      expect(h.sendBookingConfirmationEmail).not.toHaveBeenCalled();
      expect(h.dispatchHostNotification).not.toHaveBeenCalled();
      expect(console.error).toHaveBeenCalled();
    };

    it("gives up when the booking cannot be read back", async () => {
      mockClient({
        tables: tables({ bookings: [{ data: { id: BOOKING_ID } }, { data: null }] }),
      });
      await post(body());
      await expectQuietAfter();
    });

    it("gives up when the booking has no homestay attached", async () => {
      mockClient({
        tables: tables({ bookings: [{ data: { id: BOOKING_ID } }, { data: { id: BOOKING_ID, homestay: null } }] }),
      });
      await post(body());
      await expectQuietAfter();
    });

    it("gives up when the homestay has no host attached", async () => {
      mockClient({
        tables: tables({
          bookings: [
            { data: { id: BOOKING_ID } },
            { data: { id: BOOKING_ID, homestay: { id: HOMESTAY_ID, host: null } } },
          ],
        }),
      });
      await post(body());
      await expectQuietAfter();
    });
  });

  it("logs but does not rethrow when the recommender notice fails", async () => {
    mockClient({
      tables: tables({
        homestays: { data: homestayRow({ promo_codes_enabled: true }) },
        promo_codes: { data: makePromoCode({ id: PROMO_ID, recommender_name: "Ann" }) },
      }),
    });
    h.sendRecommenderPromoUsedNotification.mockRejectedValue(new Error("sms down"));

    await post(body({ total_price: 0, promo_code_id: PROMO_ID }));
    await expect(runAfter()).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledWith("[Promo] Recommender notify failed:", expect.anything());
  });

  it("reports 500 when something unexpected throws", async () => {
    h.createServiceRoleClient.mockImplementation(() => {
      throw new Error("no database");
    });
    await expect(readJson(await post(body()))).resolves.toEqual({
      status: 500,
      body: { error: "Failed to create booking" },
    });
  });
});
