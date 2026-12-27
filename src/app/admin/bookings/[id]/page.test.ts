import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { signIn, signOut } from "../../../../../test/helpers/auth";
import type { AdminBookingDetail } from "./data";

const mocks = vi.hoisted(() => ({
  createServerSupabaseClient: vi.fn(), createServiceRoleClient: vi.fn(), isAdmin: vi.fn(), getAdminBooking: vi.fn(),
  redirect: vi.fn((to: string) => { throw new Error(`redirect ${to}`); }),
  notFound: vi.fn(() => { throw new Error("not found"); }),
}));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: mocks.createServerSupabaseClient, createServiceRoleClient: mocks.createServiceRoleClient }));
vi.mock("@/lib/admin", () => ({ isAdmin: mocks.isAdmin }));
vi.mock("./data", () => ({ getAdminBooking: mocks.getAdminBooking }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect, notFound: mocks.notFound }));

import AdminBookingPage from "./page";

const ID = "3f9c21ab-1111-4111-8111-111111111111";
const detail = (booking: Partial<AdminBookingDetail["booking"]> = {}, over: Partial<AdminBookingDetail> = {}): AdminBookingDetail => ({
  booking: {
    id: ID, group_id: null, room_id: "r-1", guest_name: "Ploy", guest_email: "ploy@example.com", guest_phone: "0800000203", check_in: "2026-12-28", check_out: "2026-12-30",
    num_guests: 3, total_price: 4200, discount_amount: 400, amount_paid: 2100, selected_options: [{ name: "Extra bed", price: 300 }], notes: null, status: "confirmed",
    created_at: "2026-12-26T11:31:00Z", checked_in_at: null, checked_out_at: null, cancelled_by: null, cancelled_at: null, cancel_reason: null,
    booking_source: "guest", easyslip_verified: true, payment_slip_hash: "secret-hash", payment_slip_url: "slips/secret.jpg", ...booking,
  },
  house: "Creek House", homestay: { name: "Baan Suan Doi", slug: "baan-suan-doi", is_active: true }, host: { id: "h-1", name: "Nok", phone: "0800000101" },
  others: [], change: null, commission: { pct: "5%", amount: 210 }, logs: [], ...over,
});
const open = async (d: AdminBookingDetail | null) => {
  mocks.getAdminBooking.mockResolvedValue(d);
  return renderToStaticMarkup(await AdminBookingPage({ params: Promise.resolve({ id: ID }) }));
};
const textOf = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime("2026-12-27T03:20:00Z");
  mocks.getAdminBooking.mockReset();
  signIn(mocks);
});
afterEach(() => vi.useRealTimers());

describe("Admin booking page", () => {
  it("turns away anyone who is not an admin before reading the booking", async () => {
    signOut(mocks);
    await expect(open(detail())).rejects.toThrow("redirect /");
    signIn(mocks, { admin: false });
    await expect(open(detail())).rejects.toThrow("redirect /");
    expect(mocks.getAdminBooking).not.toHaveBeenCalled();
  });

  it("says not found for an unknown booking", async () => {
    await expect(open(null)).rejects.toThrow("not found");
  });

  it("adds the money up from the house to what is still owed", async () => {
    const text = textOf(await open(detail()));
    // 4200 + 400 promo - 300 bed
    for (const line of ["Creek House ฿4,300", "Extra bed ฿300", "Promo code −฿400", "Total ฿4,200", "Paid ฿2,100", "Still to pay ฿2,100", "Our commission, 5% ฿210", "Slip checked by the system"]) {
      expect(text).toContain(line);
    }
  });

  it("never sends the slip's address or hash to the browser", async () => {
    expect(await open(detail())).not.toContain("secret");
  });

  it("offers to call the host only when something waits on them", async () => {
    expect(await open(detail())).not.toContain("Call Nok");
    const html = await open(detail({ status: "pending", check_in: "2026-12-30" }));
    expect(html).toContain('href="tel:0800000101"');
    expect(textOf(html)).toContain("Call Nok");
    expect(textOf(html)).toContain("Guest says paid ฿2,100");
  });

  it("links the houses booked together, under the code their messages carry", async () => {
    const html = await open(detail({ group_id: "c51f88d0-1111-4111-8111-111111111111" }, { others: [{ id: "b-2", house: "Pine House", total_price: 3000, amount_paid: 1500, status: "confirmed" }] }));
    expect(html).toContain('href="/admin/bookings/b-2"');
    expect(textOf(html)).toContain("฿3,600 paid for both");
    expect(textOf(html)).toContain("c51f88d0");
  });

  it("asks for nothing more on a cancelled booking, and gives the reason", async () => {
    const text = textOf(await open(detail({ status: "cancelled", cancelled_by: "Ploy", cancelled_at: "2026-12-24T01:19:00Z", cancel_reason: "Flight cancelled" })));
    expect(text).toContain("By the guest, Dec 24");
    expect(text).toContain("“Flight cancelled”");
    expect(text).not.toContain("Still to pay");
  });
});
