import { describe, expect, it } from "vitest";
import { GUEST_PALETTE, HOST_PALETTE } from "@/lib/email-layout";
import {
  hostApprovedEmail,
  hostDeclinedEmail,
  loginCodeEmail,
  loginLinkEmail,
  noticeHostEmail,
  staffAccountEmail,
  type HostNoticeAction,
} from "@/lib/host-emails";
import { buildCancellationEmail, buildDateChangeEmail, buildGroupBookingEmail, buildNewBookingEmail } from "@/lib/notifications";
import { SITE_URL } from "@/lib/seo";
import type { Booking } from "@/types/database";
import { makeBooking, makeBookingGroup, makeHomestay, makeHost, makeRoom } from "../../test/fixtures/db";

const details = (booking: Partial<Booking> = {}) => ({
  booking: makeBooking({ id: "abcd1234-0000", ...booking }),
  homestay: makeHomestay(),
  host: makeHost(),
  room: makeRoom({ name: "บ้านสน" }),
});
const deposit = { payment_type: "deposit", total_price: 3000, amount_paid: 1000 } as const;
const cart = (second: Partial<Booking> = {}) => ({
  group: makeBookingGroup({ id: "cart5678-0000", guest_name: "นภา" }),
  homestay: makeHomestay(),
  host: makeHost(),
  items: [
    { booking: makeBooking({ id: "b-1", total_price: 2000, amount_paid: 2000 }), room: makeRoom({ name: "บ้านสน" }) },
    { booking: makeBooking({ id: "b-2", total_price: 1500, amount_paid: 1500, ...second }), room: makeRoom({ id: "r-2", name: "บ้านไผ่" }) },
  ],
});

/** What a reader sees, one space between pieces. */
const read = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");
const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);

describe("a new booking, as the host reads it", () => {
  it("opens that booking, calls the guest, and says what is left to collect", () => {
    const html = buildNewBookingEmail(details(deposit));
    expect(read(html)).toContain("การจองใหม่ ยืนยันแล้ว");
    expect(read(html)).toContain("และชำระมัดจำแล้ว");
    expect(read(html)).toContain("มัดจำที่ชำระแล้ว ฿1,000 เก็บเงินวันเข้าพัก ฿2,000");
    expect(hrefs(html).slice(0, 2)).toEqual([`${SITE_URL}/dashboard/bookings?booking=abcd1234-0000`, "tel:0898765432"]);
  });

  it("says nothing of money to collect once the guest has paid in full", () => {
    const text = read(buildNewBookingEmail(details()));
    expect(text).toContain("และชำระเงินแล้ว");
    expect(text).not.toContain("เก็บเงินวันเข้าพัก");
  });

  // Neither has a checked payment, so the email must not say the guest has paid.
  it.each(["flagged", "quick"] as const)("%s asks the host to check the money before confirming", (type) => {
    const text = read(buildNewBookingEmail(details(deposit), type));
    expect(text).toContain("รอคุณตรวจสลิป");
    expect(text).toContain("มัดจำที่ต้องตรวจ ฿1,000");
    expect(text).toContain("ตรวจสลิปและยืนยัน");
    expect(text).not.toContain("ชำระมัดจำแล้ว");
    expect(text).not.toContain("มัดจำที่ชำระแล้ว");
  });

  it("sends the host of a quick booking to the chat for the slip, which the system never had", () => {
    expect(read(buildNewBookingEmail(details(), "quick"))).toContain("ไม่มีสลิปในระบบ");
    expect(read(buildNewBookingEmail(details(), "flagged"))).not.toContain("Messenger");
  });

  it("adds up a cart, and opens it from its first house", () => {
    const html = buildGroupBookingEmail(cart());
    expect(read(html)).toContain("คุณนภา จอง 2 หลัง");
    expect(read(html)).toContain("ยอดรวม ฿3,500");
    expect(html).toContain("cart5678");
    expect(hrefs(html)[0]).toBe(`${SITE_URL}/dashboard/bookings?booking=b-1`);
  });

  it("dates each house of a cart whose houses differ, instead of one pair of dates for all", () => {
    const text = read(buildGroupBookingEmail(cart({ check_in: "2026-01-20", check_out: "2026-01-21" })));
    expect(text).toContain("12 – 14 ม.ค. 2569");
    expect(text).toContain("20 – 21 ม.ค. 2569");
    expect(text).not.toContain("เช็คเอาท์");
  });
});

describe("a cancellation, as the host reads it", () => {
  it("gives the amount to return and the guest's reason", () => {
    const text = read(buildCancellationEmail(details(deposit), "เปลี่ยนแผน"));
    expect(text).toContain("แขกชำระแล้ว (มัดจำ) ฿1,000 ยอดคืน ฿1,000");
    expect(text).toContain("เหตุผล เปลี่ยนแผน");
  });

  it("asks for no refund when nothing was paid, and shows no empty reason", () => {
    const text = read(buildCancellationEmail(details({ amount_paid: 0 })));
    expect(text).not.toContain("ยอดคืน");
    expect(text).not.toContain("เหตุผล");
  });
});

describe("a date-change request, as the host reads it", () => {
  const move = { checkIn: "2026-01-23", checkOut: "2026-01-25", newTotal: 3400, extraPaid: 400, extraVerified: true };

  it("sets the old and new dates side by side and counts the verified extra payment", () => {
    const text = read(buildDateChangeEmail(details(deposit), move));
    expect(text).toContain("แขกขอเปลี่ยนวันเข้าพัก");
    expect(text).toContain("วันเดิม 12 – 14 ม.ค. ฿3,000");
    expect(text).toContain("วันใหม่ที่ขอ 23 – 25 ม.ค. ฿3,400");
    expect(text).toContain("ส่วนต่าง +฿400");
    expect(text).toContain("สลิปยืนยันแล้ว");
    expect(text).toContain("ชำระแล้วทั้งหมด ฿1,400 เก็บเงินวันเข้าพัก ฿2,000");
  });

  // The route files the request either way, so the email is all that tells the host.
  it("never counts an extra payment whose slip could not be verified", () => {
    const text = read(buildDateChangeEmail(details(deposit), { ...move, extraVerified: false }));
    expect(text).not.toContain("สลิปยืนยันแล้ว");
    expect(text).toContain("แขกแจ้งว่าโอนเพิ่ม ฿400 ระบบตรวจสลิปไม่ได้");
    expect(text).toContain("ชำระแล้วทั้งหมด ฿1,000 เก็บเงินวันเข้าพัก ฿2,400");
  });

  it("names both houses, and says 'house' when the dates stay", () => {
    const same = { ...move, checkIn: "2026-01-12", checkOut: "2026-01-14", newHouse: "บ้านไผ่", newTotal: 2500, extraPaid: 0 };
    const text = read(buildDateChangeEmail(details(deposit), same));
    expect(text).toContain("แขกขอเปลี่ยนบ้านพัก ");
    expect(text).toContain("บ้านสน เป็นบ้านไผ่");
    expect(text).toContain("ส่วนต่าง −฿500");
    expect(read(buildDateChangeEmail(details(deposit), { ...move, newHouse: "บ้านไผ่" }))).toContain("แขกขอเปลี่ยนบ้านพักและวันเข้าพัก");
  });
});

describe("notices, login and account emails", () => {
  it.each<[HostNoticeAction, string]>([
    ["topUp", "/dashboard/wallet?topup=1"],
    ["choosePlan", "/dashboard/billing"],
    ["payInvoice", "/dashboard/wallet?tab=invoices"],
    ["openAi", "/dashboard/ai-admin"],
  ])("%s opens %s", (action, path) => {
    expect(hrefs(noticeHostEmail("หัวข้อ", "ข้อความ", action))[0]).toBe(SITE_URL + path);
  });

  it.each(["th", "en"] as const)("login emails in %s carry the code or the link as given", (lang) => {
    expect(loginCodeEmail("482913", lang)).toContain(">482913<");
    expect(hrefs(loginLinkEmail("https://x.test/verify?token=a&type=b", lang))[0]).toBe("https://x.test/verify?token=a&type=b");
    expect(loginCodeEmail("482913", lang)).toContain(`lang="${lang}"`);
  });

  it("tells the owner how to undo a staff change, and never to remove a login that is already gone", () => {
    const mail = (action: "added" | "password_reset" | "removed") => read(staffAccountEmail({ staffName: "น้อย", staffEmail: "noi@example.com", action }));
    expect(mail("added")).toContain("ลบบัญชีนี้ในหน้าทีมงาน");
    expect(mail("password_reset")).toContain("ลบบัญชีนี้ในหน้าทีมงาน");
    expect(mail("removed")).not.toContain("ลบบัญชีนี้");
    expect(mail("removed")).toContain("เปลี่ยนรหัสผ่านในหน้าโปรไฟล์ทันที");
  });

  it("says why a booking or billing email came, and only there", () => {
    const why = "ส่ง SMS หรือ LINE ถึงคุณไม่สำเร็จ";
    expect(buildNewBookingEmail(details())).toContain(why);
    expect(noticeHostEmail("a", "b", "topUp")).toContain(why);
    for (const html of [hostApprovedEmail("a"), hostDeclinedEmail("a"), loginCodeEmail("1", "th")]) expect(html).not.toContain(why);
  });
});

describe("text a person typed", () => {
  const X = '<img src=x onerror="alert(1)">';
  const typed = { guest_name: X, guest_email: X, guest_phone: X, guest_pricing_label: X, selected_options: [{ name: X, price: 100 }] as unknown as Booking["selected_options"] };
  const room = makeRoom({ name: X });
  it.each<[string, string]>([
    ["new booking", buildNewBookingEmail({ ...details(typed), room })],
    ["cart", buildGroupBookingEmail({ ...cart(typed), group: makeBookingGroup({ guest_name: X, guest_email: X, guest_phone: X }) })],
    ["cancellation", buildCancellationEmail({ ...details(typed), room }, X)],
    ["date change", buildDateChangeEmail({ ...details(typed), room }, { checkIn: "2026-01-23", checkOut: "2026-01-25", newHouse: X, newTotal: 1, extraPaid: 0, extraVerified: false })],
    ["notice", noticeHostEmail(X, X, "topUp")],
    ["approved", hostApprovedEmail(X)],
    ["declined", hostDeclinedEmail(X)],
    ["staff", staffAccountEmail({ staffName: X, staffEmail: X, action: "added" })],
  ])("%s shows it as text", (_name, html) => {
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain('onerror="');
    expect(html).toContain("&lt;img src=x");
  });
});

describe("email colours", () => {
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };

  it.each([["guest", GUEST_PALETTE], ["host", HOST_PALETTE]])("%s text reads at 4.5:1 or better on everything it sits on", (_name, c) => {
    for (const [ink, on] of [[c.ink, "#ffffff"], [c.ink2, "#ffffff"], [c.ink2, c.bg], [c.ink, c.tint], [c.ink2, c.tint], [c.act, "#ffffff"], ["#ffffff", c.band], ["#7A4D00", "#ffffff"], ["#7A4D00", "#FCEFC7"]]) {
      expect(contrast(ink, on), `${ink} on ${on}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
