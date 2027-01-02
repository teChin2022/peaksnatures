import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
import { POST } from "./route";
import { EventType } from "@/lib/history-log";
import { buildBookingRequest, type BookingSlipFields } from "@/lib/booking-request";
import { createQueryBuilder, createSupabaseMock, type QueryResponse } from "../../../../../test/helpers/supabase";
import { makeRequest, readJson } from "../../../../../test/helpers/request";
import { makePromoCode } from "../../../../../test/fixtures/db";

// Scope: the slip/verification rules and the guest quick booking gate this
// route shares with POST /api/bookings. Per-room pricing is verifyRoomLineItem's
// job and is tested in lib/booking-pricing*.test.ts, so it is stubbed here.

const h = vi.hoisted(() => ({
  createServiceRoleClient: vi.fn(),
  revalidateTag: vi.fn(),
  afterCallbacks: [] as Array<() => unknown>,
  logEvent: vi.fn(),
  deductCommission: vi.fn(),
  getHostBlockState: vi.fn(),
  isHostBlocked: vi.fn(),
  verifyRoomLineItem: vi.fn(),
  loadGroupBookingDetails: vi.fn(),
  deleteBookingDraft: vi.fn(),
  sendGroupBookingConfirmationEmail: vi.fn(),
  sendGroupQuickBookingEmail: vi.fn(),
  sendGroupHostSmsNotification: vi.fn(),
  sendGroupHostLineNotification: vi.fn(),
  dispatchGroupHostNotification: vi.fn(),
  buildGroupBookingMessage: vi.fn(),
  rateLimitCheck: vi.fn(),
  verifyTurnstileToken: vi.fn(),
  claimVerifiedSlip: vi.fn(),
  releaseVerifiedSlip: vi.fn(),
}));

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
  getHostBlockState: h.getHostBlockState,
}));
vi.mock("@/lib/plan-expiry", () => ({ isHostBlocked: h.isHostBlocked }));
vi.mock("@/lib/booking-pricing", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/booking-pricing")>()),
  verifyRoomLineItem: h.verifyRoomLineItem,
}));
vi.mock("@/lib/booking-group-details", () => ({ loadGroupBookingDetails: h.loadGroupBookingDetails }));
vi.mock("@/lib/booking-draft-server", () => ({ deleteBookingDraft: h.deleteBookingDraft }));
vi.mock("@/lib/notifications", () => ({
  sendGroupBookingConfirmationEmail: h.sendGroupBookingConfirmationEmail,
  sendGroupQuickBookingEmail: h.sendGroupQuickBookingEmail,
  sendGroupHostLineNotification: h.sendGroupHostLineNotification,
  sendGroupHostSmsNotification: h.sendGroupHostSmsNotification,
  dispatchGroupHostNotification: h.dispatchGroupHostNotification,
  buildGroupBookingMessage: h.buildGroupBookingMessage,
  buildGroupBookingEmail: vi.fn(() => "<p>email</p>"),
  sendRecommenderPromoUsedNotification: vi.fn(),
}));
vi.mock("@/lib/rate-limit", () => ({ createRateLimiter: () => ({ check: h.rateLimitCheck }) }));
vi.mock("@/lib/turnstile", () => ({ verifyTurnstileToken: h.verifyTurnstileToken }));
vi.mock("@/lib/verified-slips", () => ({
  claimVerifiedSlip: h.claimVerifiedSlip,
  releaseVerifiedSlip: h.releaseVerifiedSlip,
}));

const uuid = (n: number) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
const HOMESTAY_ID = uuid(1);
const ROOM_A = uuid(2);
const ROOM_B = uuid(3);
const GROUP_ID = "group-created";
const MEMBERS = [
  { id: "member-a", group_id: GROUP_ID, room_id: ROOM_A },
  { id: "member-b", group_id: GROUP_ID, room_id: ROOM_B },
];

const item = (room_id: string) => ({
  room_id,
  check_in: "2026-01-12",
  check_out: "2026-01-14",
  num_guests: 2,
});

const body = (over: Record<string, unknown> = {}) => ({
  homestay_id: HOMESTAY_ID,
  guest_name: "Nok Suwan",
  guest_email: "guest@example.com",
  guest_phone: "0898765432",
  payment_type: "full",
  slip_hash: "a".repeat(64),
  items: [item(ROOM_A), item(ROOM_B)],
  ...over,
});

/** A quick request carries no slip: the guest sends it to the host in chat. */
const quickBody = (over: Record<string, unknown> = {}) => body({ quick: true, slip_hash: undefined, ...over });

const homestay = (mode: string | undefined, deposit = 0) => ({
  host_id: "host-1",
  promo_codes_enabled: false,
  hosts: {
    deposit_amount: deposit,
    deposit_by_month: null,
    guest_booking_mode: mode,
    promptpay_id: "0812345678",
    bank_account_number: null,
    status: "approved",
  },
});

/** `lookup` is the waiting-bookings check a quick request makes first. */
function mockClient(mode: string | undefined, lookup?: QueryResponse, deposit = 0, heldRooms: string[] = []) {
  const supabase = createSupabaseMock({
    tables: {
      homestays: { data: homestay(mode, deposit) },
      bookings: lookup ? [lookup, { data: MEMBERS }] : { data: MEMBERS },
      booking_groups: { data: { id: GROUP_ID } },
      booking_holds: { data: heldRooms.map(item) },
    },
    rpc: { create_booking_group_atomic: { data: GROUP_ID } },
  });
  h.createServiceRoleClient.mockReturnValue(supabase);
  return supabase;
}

const post = (payload: unknown) => POST(makeRequest("/api/bookings/group", { body: payload }));
const runAfter = async () => {
  for (const cb of h.afterCallbacks.splice(0)) await cb();
};

const PENDING_RPC = {
  p_status: "pending",
  p_easyslip_verified: false,
  p_payment_slip_hash: null,
  p_slip_trans_ref: null,
  p_payment_slip_url: null,
  p_easyslip_response: null,
};

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  h.afterCallbacks.length = 0;
  h.deductCommission.mockResolvedValue(undefined);
  h.logEvent.mockResolvedValue(undefined);
  h.deleteBookingDraft.mockResolvedValue(undefined);
  h.getHostBlockState.mockResolvedValue({ plan_type: "commission" });
  h.isHostBlocked.mockReturnValue(false);
  // The senders are stubbed; the details only need to exist for the fan-out to run.
  h.loadGroupBookingDetails.mockResolvedValue({ group: { id: GROUP_ID }, items: [{}, {}] });
  h.sendGroupBookingConfirmationEmail.mockResolvedValue(undefined);
  h.sendGroupQuickBookingEmail.mockResolvedValue(undefined);
  h.sendGroupHostSmsNotification.mockResolvedValue({ success: true });
  h.sendGroupHostLineNotification.mockResolvedValue({ success: true });
  h.buildGroupBookingMessage.mockReturnValue("message");
  // Invoke the channel callbacks the route hands over, so each closure runs.
  h.dispatchGroupHostNotification.mockImplementation(
    async (_d: unknown, sms: () => unknown, line: () => unknown, _subject: string, body: () => string) => {
      await sms();
      await line();
      body();
    },
  );
  h.rateLimitCheck.mockResolvedValue(null);
  h.verifyTurnstileToken.mockResolvedValue("pass");
  // The slip matches the server's record unless a test says otherwise.
  h.claimVerifiedSlip.mockResolvedValue(true);
  h.releaseVerifiedSlip.mockResolvedValue(undefined);
  h.verifyRoomLineItem.mockImplementation(async (_s: unknown, _h: string, it: ReturnType<typeof item>) => ({
    ok: true,
    data: {
      room_id: it.room_id,
      check_in: it.check_in,
      check_out: it.check_out,
      nights: 2,
      num_guests: it.num_guests,
      base_price: 2000,
      options_total: 0,
      composition_surcharge: 0,
      gross: 2000,
      selected_options: [],
      guest_pricing_label: null,
      guest_pricing_surcharge: 0,
      over_limit: false,
    },
  }));
  mockClient("normal");
});

describe("POST /api/bookings/group", () => {
  // F-14: a host nobody approved could publish a page and take bookings.
  it("refuses a cart at a pending host's homestay", async () => {
    const supabase = mockClient("normal");
    supabase.from.mockImplementation((table: string) => {
      const pending = { ...homestay("normal"), hosts: { ...homestay("normal").hosts, status: "pending" } };
      return createQueryBuilder(table === "homestays" ? { data: pending } : {});
    });

    await expect(readJson(await post(body()))).resolves.toMatchObject({ status: 403, body: { code: "HOST_BLOCKED" } });
    expect(supabase.rpc).not.toHaveBeenCalled();
    expect(h.claimVerifiedSlip).not.toHaveBeenCalled();
  });

  describe("a normal (slip-verified) booking", () => {
    it("creates the group confirmed and charges commission per member", async () => {
      const supabase = mockClient("normal");
      const { status } = await readJson(await post(body()));

      expect(status).toBe(201);
      expect(supabase.rpc).toHaveBeenCalledWith(
        "create_booking_group_atomic",
        expect.objectContaining({
          p_status: "confirmed",
          p_easyslip_verified: true,
          p_payment_slip_hash: "a".repeat(64),
          p_total_price: 4000,
          p_amount_paid: 4000,
          p_booking_source: "guest",
        }),
      );
      expect(h.deductCommission.mock.calls.map((c) => c[0])).toEqual(["member-a", "member-b"]);
      expect(h.revalidateTag).toHaveBeenCalledWith("admin-stats", "max");
    });

    it("claims the slip once, for the combined amount, paid to this host's accounts", async () => {
      mockClient("normal");
      await post(body());

      expect(h.claimVerifiedSlip).toHaveBeenCalledTimes(1);
      expect(h.claimVerifiedSlip).toHaveBeenCalledWith(expect.anything(), {
        slipHash: "a".repeat(64),
        amount: 4000,
        promptpayId: "0812345678",
        bankAccountNumber: null,
      });
    });

    it("frees the slip again when a house was taken first", async () => {
      const supabase = mockClient("normal");
      supabase.rpc.mockResolvedValue({ data: null, error: { message: "DATES_UNAVAILABLE" } });

      expect((await post(body())).status).toBe(409);
      expect(h.releaseVerifiedSlip).toHaveBeenCalledWith(expect.anything(), "a".repeat(64));
    });

    it("keeps a slip the server could not match pending and charges nothing", async () => {
      const supabase = mockClient("normal");
      h.claimVerifiedSlip.mockResolvedValue(false);
      await post(body({ easyslip_verified: true }));

      expect(supabase.rpc).toHaveBeenCalledWith(
        "create_booking_group_atomic",
        expect.objectContaining({ p_status: "pending", p_easyslip_verified: false, p_payment_slip_hash: "a".repeat(64) }),
      );
      expect(h.deductCommission).not.toHaveBeenCalled();
    });

    it.each([
      ["an empty slip hash", { slip_hash: "" }],
      ["no slip hash on a normal booking", { slip_hash: undefined }],
      ["no rooms", { items: [] }],
      ["a name over 200 characters", { guest_name: "ก".repeat(201) }],
      ["a note over 2,000 characters", { notes: "x".repeat(2001) }],
    ])("refuses %s", async (_label, over) => {
      const supabase = mockClient("normal");
      const { status, body: result } = await readJson(await post(body(over)));
      expect(status).toBe(400);
      expect(result).toMatchObject({ error: "Invalid booking data" });
      expect(supabase.rpc).not.toHaveBeenCalled();
      expect(h.claimVerifiedSlip).not.toHaveBeenCalled();
    });

    // The form caps the fields at the same lengths (booking-section.tsx), as the draft route does.
    it("takes a name and a note right at the limits the form allows", async () => {
      const supabase = mockClient("normal");
      const { status } = await readJson(await post(body({ guest_name: "ก".repeat(200), notes: "x".repeat(2000) })));
      expect(status).toBe(201);
      expect(supabase.rpc).toHaveBeenCalledWith(
        "create_booking_group_atomic",
        expect.objectContaining({ p_guest_name: "ก".repeat(200), p_notes: "x".repeat(2000) }),
      );
    });

    it("refuses a host who is soft-blocked", async () => {
      h.isHostBlocked.mockReturnValue(true);
      const supabase = mockClient("normal");
      await expect(readJson(await post(body()))).resolves.toEqual({
        status: 403,
        body: { error: "This homestay is temporarily unavailable for new bookings", code: "HOST_BLOCKED" },
      });
      expect(supabase.rpc).not.toHaveBeenCalled();
    });

    // 2027-01-01: a guest who reached the QR before the stop transferred, and only then was refused.
    it.each([
      ["books the cart when live holds cover every house", [ROOM_A, ROOM_B], 201],
      ["refuses the cart when one house is not held", [ROOM_A], 403],
    ])("once the host is stopped, %s", async (_label, heldRooms, status) => {
      h.isHostBlocked.mockReturnValue(true);
      const supabase = mockClient("normal", undefined, 0, heldRooms);
      expect((await post(body({ session_id: "session-abc" }))).status).toBe(status);
      expect(supabase.builderFor("booking_holds").eq).toHaveBeenCalledWith("session_id", "session-abc");
      expect(supabase.rpc).toHaveBeenCalledTimes(status === 201 ? 1 : 0);
    });
  });

  describe("which flow the host has opened", () => {
    it("refuses a quick booking for a host on the normal flow", async () => {
      const supabase = mockClient("normal", { data: [] });
      await expect(readJson(await post(quickBody()))).resolves.toEqual({
        status: 403,
        body: { error: "Quick booking is not available for this homestay", code: "QUICK_NOT_ENABLED" },
      });
      expect(supabase.rpc).not.toHaveBeenCalled();
    });

    it("treats a host row without the column as normal", async () => {
      const supabase = mockClient(undefined, { data: [] });
      const { status, body: result } = await readJson(await post(quickBody()));
      expect(status).toBe(403);
      expect(result).toMatchObject({ code: "QUICK_NOT_ENABLED" });
      expect(supabase.rpc).not.toHaveBeenCalled();
    });

    it("refuses a normal booking for a host on quick only, even by direct POST", async () => {
      const supabase = mockClient("quick");
      await expect(readJson(await post(body()))).resolves.toEqual({
        status: 403,
        body: { error: "This homestay takes quick bookings only", code: "NORMAL_NOT_ENABLED" },
      });
      expect(supabase.rpc).not.toHaveBeenCalled();
      expect(h.deductCommission).not.toHaveBeenCalled();
    });

    // 2027-01-02: the guest was at the QR when the host went quick only, and was refused after paying.
    it.each([
      ["books the cart when live holds cover every house", [ROOM_A, ROOM_B], 201],
      ["refuses the cart when one house is not held", [ROOM_A], 403],
    ])("once the host is on quick only, %s", async (_label, heldRooms, status) => {
      const supabase = mockClient("quick", undefined, 0, heldRooms);
      expect((await post(body({ session_id: "session-abc" }))).status).toBe(status);
      expect(supabase.rpc).toHaveBeenCalledTimes(status === 201 ? 1 : 0);
    });

    it("still takes a normal booking from a host on both", async () => {
      const supabase = mockClient("both");
      expect((await post(body())).status).toBe(201);
      expect(supabase.rpc).toHaveBeenCalledWith(
        "create_booking_group_atomic",
        expect.objectContaining({ p_status: "confirmed" }),
      );
    });

    it("reads the mode in the same homestay query", async () => {
      const supabase = mockClient("quick", { data: [] });
      await post(quickBody());
      expect(supabase.builderFor("homestays").select).toHaveBeenCalledWith(
        expect.stringContaining("guest_booking_mode"),
      );
    });
  });

  describe("a quick booking", () => {
    it("is created pending with no slip on file and no commission", async () => {
      const supabase = mockClient("quick", { data: [] });
      const { status, body: result } = await readJson(await post(quickBody()));

      expect(status).toBe(201);
      expect(result).toMatchObject({ group: { id: GROUP_ID }, bookings: [{ id: "member-a" }, { id: "member-b" }] });
      expect(supabase.rpc).toHaveBeenCalledWith(
        "create_booking_group_atomic",
        expect.objectContaining({
          ...PENDING_RPC,
          p_total_price: 4000,
          p_amount_paid: 4000,
          p_booking_source: "guest",
          p_items: [
            expect.objectContaining({ room_id: ROOM_A }),
            expect.objectContaining({ room_id: ROOM_B }),
          ],
        }),
      );
      expect(h.deductCommission).not.toHaveBeenCalled();
    });

    it("works for a host on both", async () => {
      const supabase = mockClient("both", { data: [] });
      expect((await post(quickBody())).status).toBe(201);
      expect(supabase.rpc).toHaveBeenCalledWith("create_booking_group_atomic", expect.objectContaining(PENDING_RPC));
    });

    it("ignores any verification or slip the client sends with it", async () => {
      const supabase = mockClient("quick", { data: [] });
      await post(
        quickBody({
          easyslip_verified: true,
          slip_hash: "a".repeat(64),
          slip_trans_ref: "T123",
          payment_slip_url: "pending/x/slip.jpg",
          easyslip_response: { ok: true },
        }),
      );
      expect(supabase.rpc).toHaveBeenCalledWith("create_booking_group_atomic", expect.objectContaining(PENDING_RPC));
      expect(h.deductCommission).not.toHaveBeenCalled();
    });

    it("charges the host's deposit across the rooms when the guest chose one", async () => {
      const supabase = mockClient("quick", { data: [] }, 500);
      await post(quickBody({ payment_type: "deposit" }));
      expect(supabase.rpc).toHaveBeenCalledWith(
        "create_booking_group_atomic",
        expect.objectContaining({ ...PENDING_RPC, p_payment_type: "deposit", p_amount_paid: 1000 }),
      );
    });

    it("busts the availability cache but not the stats cache", async () => {
      mockClient("quick", { data: [] });
      await post(quickBody());
      expect(h.revalidateTag).toHaveBeenCalledWith(`booking-availability:${HOMESTAY_ID}`, { expire: 0 });
      expect(h.revalidateTag).not.toHaveBeenCalledWith("admin-stats", "max");
    });

    it("is logged as created and flagged quick", async () => {
      mockClient("quick", { data: [] });
      await post(quickBody());
      await runAfter();
      expect(h.logEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          eventType: EventType.BOOKING_CREATED,
          data: expect.objectContaining({ quick: true, room_count: 2 }),
        }),
      );
    });
  });

  describe("a party over a house's limit", () => {
    beforeEach(() => {
      const plain = h.verifyRoomLineItem.getMockImplementation()!;
      h.verifyRoomLineItem.mockImplementation(async (s: unknown, home: string, it: { room_id: string }) => {
        const line = await plain(s, home, it);
        return { ...line, data: { ...line.data, over_limit: it.room_id === ROOM_B } };
      });
    });

    it("is refused when nothing was paid", async () => {
      const supabase = mockClient("quick", { data: [] });
      await expect(readJson(await post(quickBody()))).resolves.toEqual({
        status: 400,
        body: { error: "More guests than this house takes", code: "GUEST_LIMIT" },
      });
      expect(supabase.rpc).not.toHaveBeenCalled();
    });

    it("is kept for the host to check when a slip came with it, and the slip is marked used", async () => {
      const supabase = mockClient("normal");
      expect((await post(body())).status).toBe(201);
      expect(supabase.rpc).toHaveBeenCalledWith("create_booking_group_atomic", expect.objectContaining({ p_status: "pending", p_easyslip_verified: false }));
      expect(h.claimVerifiedSlip).toHaveBeenCalledTimes(1);
      expect(h.deductCommission).not.toHaveBeenCalled();
    });
  });

  // 2027-01-02: these were refused here, after the guest had paid.
  describe("something the host changed while the guest was paying", () => {
    const PROMO_ID = uuid(4);
    const promoClient = (promo: object | null, over: { enabled?: boolean; redeemed?: object[] } = {}) => {
      const supabase = createSupabaseMock({
        tables: {
          homestays: { data: { ...homestay("normal"), promo_codes_enabled: over.enabled ?? true } },
          promo_codes: { data: promo },
          promo_redemptions: [{ data: over.redeemed ?? [] }, {}],
          bookings: { data: MEMBERS },
          booking_groups: { data: { id: GROUP_ID } },
        },
        rpc: { create_booking_group_atomic: { data: GROUP_ID } },
      });
      h.createServiceRoleClient.mockReturnValue(supabase);
      return supabase;
    };
    const code = (over: object = {}) => makePromoCode({ id: PROMO_ID, discount_value: 10, ...over });

    it.each([
      ["was switched off for the homestay", code(), { enabled: false }],
      ["was switched off", code({ is_active: false }), {}],
      ["expired", code({ expires_at: "2020-01-01" }), {}],
      ["was used up", code({ max_uses: 5, times_used: 5 }), {}],
    ])("keeps the price of a code that %s, and leaves the cart to the host", async (_label, promo, over) => {
      const supabase = promoClient(promo, over);
      expect((await post(body({ promo_code_id: PROMO_ID }))).status).toBe(201);
      expect(supabase.rpc).toHaveBeenCalledWith(
        "create_booking_group_atomic",
        expect.objectContaining({ p_total_price: 3600, p_discount_amount: 400, p_amount_paid: 3600, p_status: "pending", p_easyslip_verified: false }),
      );
      expect(h.claimVerifiedSlip).toHaveBeenCalledTimes(1);
      expect(h.deductCommission).not.toHaveBeenCalled();
    });

    it("confirms the cart as before while the code still works", async () => {
      const supabase = promoClient(code());
      expect((await post(body({ promo_code_id: PROMO_ID }))).status).toBe(201);
      expect(supabase.rpc).toHaveBeenCalledWith("create_booking_group_atomic", expect.objectContaining({ p_total_price: 3600, p_status: "confirmed" }));
    });

    it.each([
      ["is gone, or belongs to another homestay", null, {}],
      ["was already used by this guest", code({ one_use_per_guest: true }), { redeemed: [{ id: "redemption-1" }] }],
    ])("gives no discount for a code that %s, and still keeps the cart for the host", async (_label, promo, over) => {
      const supabase = promoClient(promo, over);
      // The QR asked for the discounted 3,600: that is what the slip shows, and the host sees 400 still owed.
      expect((await post(body({ promo_code_id: PROMO_ID, amount_paid: 3600 }))).status).toBe(201);
      expect(h.claimVerifiedSlip).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ amount: 3600 }));
      expect(supabase.rpc).toHaveBeenCalledWith(
        "create_booking_group_atomic",
        expect.objectContaining({ p_total_price: 4000, p_amount_paid: 3600, p_discount_amount: 0, p_status: "pending", p_easyslip_verified: false }),
      );
      const { p_items } = vi.mocked(supabase.rpc).mock.calls[0][1] as { p_items: { amount_paid: number }[] };
      expect(p_items.map((i) => i.amount_paid)).toEqual([1800, 1800]);
    });

    it("keeps the deposit the guest was shown, for the host to check", async () => {
      const supabase = mockClient("normal");
      expect((await post(body({ payment_type: "deposit", amount_paid: 1000 }))).status).toBe(201);
      expect(h.claimVerifiedSlip).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ amount: 1000 }));
      expect(supabase.rpc).toHaveBeenCalledWith(
        "create_booking_group_atomic",
        expect.objectContaining({ p_payment_type: "deposit", p_amount_paid: 1000, p_total_price: 4000, p_status: "pending", p_easyslip_verified: false }),
      );
    });

    it.each([[4000], [undefined], [0]])("takes a 'deposit' of %s at a host without one as the full price", async (amount_paid) => {
      const supabase = mockClient("normal");
      expect((await post(body({ payment_type: "deposit", amount_paid }))).status).toBe(201);
      expect(supabase.rpc).toHaveBeenCalledWith(
        "create_booking_group_atomic",
        expect.objectContaining({ p_payment_type: "full", p_amount_paid: 4000, p_status: "confirmed" }),
      );
    });
  });

  it("passes each house's counts to the price check", async () => {
    const guest_counts = { adults: 2, children: 1, infants: 0 };
    await post(body({ items: [{ ...item(ROOM_A), guest_counts }, item(ROOM_B)] }));
    expect(h.verifyRoomLineItem.mock.calls.map(([, , it]) => it.guest_counts)).toEqual([guest_counts, undefined]);
  });

  describe("the request the booking form builds", () => {
    /** The form's own payload builder, through JSON like the real fetch. */
    const fromForm = (slip: BookingSlipFields) => {
      const request = buildBookingRequest({
        homestayId: HOMESTAY_ID,
        guest: { name: "Nok Suwan", email: "guest@example.com", phone: "0898765432", province: "", note: "" },
        checkIn: "2026-01-12",
        checkOut: "2026-01-14",
        lines: [
          { roomId: ROOM_A, numGuests: 2, tierIds: [], optionIds: [] },
          { roomId: ROOM_B, numGuests: 2, tierIds: [], optionIds: [] },
        ],
        lineGross: () => 2000,
        stepperGuests: (l) => l.numGuests,
        optionsForLine: () => [],
        totalPrice: 4000,
        paymentType: "full",
        paymentAmount: 4000,
        sessionId: "session-1",
        locale: "th",
        slip,
      });
      expect(request.url).toBe("/api/bookings/group");
      return JSON.parse(JSON.stringify(request.body));
    };

    it("is accepted as a quick booking: pending, no slip, no commission", async () => {
      const supabase = mockClient("quick", { data: [] });
      const res = await post(fromForm({ easyslip_verified: false, quick: true, turnstile_token: "tok" }));

      expect(res.status).toBe(201);
      expect(h.verifyTurnstileToken).toHaveBeenCalledWith("tok");
      expect(supabase.rpc).toHaveBeenCalledWith("create_booking_group_atomic", expect.objectContaining(PENDING_RPC));
      expect(h.deductCommission).not.toHaveBeenCalled();
    });

    it("is accepted as a quick booking when Turnstile could not run (no token sent)", async () => {
      h.verifyTurnstileToken.mockResolvedValue("skip");
      mockClient("both", { data: [] });
      expect((await post(fromForm({ easyslip_verified: false, quick: true }))).status).toBe(201);
    });

    // Guest input: only an address /api/verify-slip gave out is kept, and a paying guest is never refused over it.
    it.each([
      ["the one we gave out", "pending/55555555-5555-4555-8555-555555555555/slip.jpg", "pending/55555555-5555-4555-8555-555555555555/slip.jpg"],
      ["a malformed one", "https://x.test/payment-slips/%", null],
      ["another host's billing slip", "wallet/host-2/a.jpg", null],
    ])("books a paid guest whatever the slip address, and stores %s only if it is ours", async (_, sent, stored) => {
      const supabase = mockClient("normal");
      const res = await post(
        fromForm({ slip_hash: "a".repeat(64), slip_trans_ref: "TR1", payment_slip_url: sent, easyslip_response: null, easyslip_verified: true }),
      );

      expect(res.status).toBe(201);
      expect(supabase.rpc).toHaveBeenCalledWith("create_booking_group_atomic", expect.objectContaining({ p_status: "confirmed", p_payment_slip_url: stored }));
    });

    it("is accepted as a verified normal booking, unchanged", async () => {
      const supabase = mockClient("normal");
      const res = await post(
        fromForm({ slip_hash: "a".repeat(64), slip_trans_ref: "TR1", payment_slip_url: null, easyslip_response: null, easyslip_verified: true }),
      );

      expect(res.status).toBe(201);
      expect(supabase.rpc).toHaveBeenCalledWith(
        "create_booking_group_atomic",
        expect.objectContaining({ p_status: "confirmed", p_easyslip_verified: true, p_payment_slip_hash: "a".repeat(64) }),
      );
    });
  });

  describe("who is told, and what", () => {
    it("sends the guest the quick-booking email, not the pending one", async () => {
      mockClient("quick", { data: [] });
      await post(quickBody());
      await runAfter();

      expect(h.sendGroupQuickBookingEmail).toHaveBeenCalledTimes(1);
      expect(h.sendGroupQuickBookingEmail).toHaveBeenCalledWith(expect.anything(), "th");
      expect(h.sendGroupBookingConfirmationEmail).not.toHaveBeenCalled();
    });

    it("tells the host in quick wording over their chosen channel, with a quick subject", async () => {
      mockClient("quick", { data: [] });
      await post(quickBody());
      await runAfter();

      expect(h.sendGroupHostSmsNotification).toHaveBeenCalledWith(expect.anything(), "quick");
      expect(h.sendGroupHostLineNotification).toHaveBeenCalledWith(expect.anything(), "quick");
      expect(h.buildGroupBookingMessage).toHaveBeenCalledWith(expect.anything(), "quick");
      expect(h.dispatchGroupHostNotification).toHaveBeenCalledWith(
        expect.anything(),
        expect.any(Function),
        expect.any(Function),
        expect.stringContaining("จองด่วน"),
        expect.any(Function),
        expect.any(Function),
      );
    });

    it("keeps the confirmation email and wording for a verified normal booking", async () => {
      mockClient("normal");
      await post(body());
      await runAfter();

      expect(h.sendGroupBookingConfirmationEmail).toHaveBeenCalledWith(expect.anything(), "th", "confirmed");
      expect(h.sendGroupQuickBookingEmail).not.toHaveBeenCalled();
      expect(h.sendGroupHostSmsNotification).toHaveBeenCalledWith(expect.anything(), "confirmed");
    });

    it("keeps the pending email and flagged wording for a slip that failed verification", async () => {
      mockClient("normal");
      h.claimVerifiedSlip.mockResolvedValue(false);
      await post(body());
      await runAfter();

      expect(h.sendGroupBookingConfirmationEmail).toHaveBeenCalledWith(expect.anything(), "th", "pending");
      expect(h.sendGroupQuickBookingEmail).not.toHaveBeenCalled();
      expect(h.sendGroupHostSmsNotification).toHaveBeenCalledWith(expect.anything(), "flagged");
    });
  });

  describe("abuse limits", () => {
    it("answers 429 from the rate limiter before touching the database", async () => {
      h.rateLimitCheck.mockResolvedValue(NextResponse.json({ error: "Too many requests." }, { status: 429 }));
      const supabase = mockClient("quick", { data: [] });

      expect((await post(quickBody())).status).toBe(429);
      expect(supabase.from).not.toHaveBeenCalled();
      expect(supabase.rpc).not.toHaveBeenCalled();
    });

    it("does not meter normal bookings", async () => {
      await post(body());
      expect(h.rateLimitCheck).not.toHaveBeenCalled();
    });

    it("refuses a token Cloudflare rejects, and fails open when it cannot be checked", async () => {
      h.verifyTurnstileToken.mockResolvedValue("fail");
      const supabase = mockClient("quick", { data: [] });
      await expect(readJson(await post(quickBody({ turnstile_token: "tok" })))).resolves.toEqual({
        status: 403,
        body: { error: "Verification failed", code: "TURNSTILE_FAILED" },
      });
      expect(h.verifyTurnstileToken).toHaveBeenCalledWith("tok");
      expect(supabase.rpc).not.toHaveBeenCalled();

      h.verifyTurnstileToken.mockResolvedValue("skip");
      mockClient("quick", { data: [] });
      expect((await post(quickBody())).status).toBe(201);
    });

    it("refuses a phone that already has two quick bookings waiting", async () => {
      const supabase = mockClient("quick", {
        data: [
          { id: "x1", group_id: null },
          { id: "x2", group_id: null },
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

    it("counts a cart as one booking, however many houses it holds", async () => {
      mockClient("quick", {
        data: [
          { id: "m1", group_id: "g1" },
          { id: "m2", group_id: "g1" },
          { id: "m3", group_id: "g1" },
        ],
      });
      expect((await post(quickBody())).status).toBe(201);
    });

    it("counts only this phone's unpaid, slip-less guest bookings at this homestay", async () => {
      const supabase = mockClient("quick", { data: [] });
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
      mockClient("quick", { error: { message: "boom" } });
      expect((await post(quickBody())).status).toBe(201);
    });
  });
});
