import { format, parseISO } from "date-fns";
import { th as thLocale, enUS as enLocale } from "date-fns/locale";
import type { Booking, BookingGroup, Homestay, Host, PromoCode, Room } from "@/types/database";
import { getProvinceLabel } from "@/lib/provinces";
import { cartMoney } from "@/lib/booking-carts";
import { localizeStrings } from "@/lib/translation/localize-strings";
import type { SupportedLocale } from "@/lib/translation/types";
import { bookingCode } from "@/lib/quick-booking";
import { alertAdmins, alertHostUnreachable } from "@/lib/admin-alert";
import { escapeHtml, type EmailHouse, type EmailOption } from "@/lib/email-layout";
import {
  cancelledEmail,
  checkingEmail,
  confirmedEmail,
  movedEmail,
  notMovedEmail,
  quickEmail,
  type GuestEmailStay,
} from "@/lib/guest-emails";
import {
  cancelledHostEmail,
  dateChangeHostEmail,
  hostApprovedEmail,
  hostDeclinedEmail,
  newBookingHostEmail,
  noticeHostEmail,
  staffAccountEmail,
  type HostEmailBooking,
  type HostEmailMove,
  type HostNoticeAction,
  type StaffAccountAction,
} from "@/lib/host-emails";

/**
 * What a new-booking host notification says about payment: `confirmed` (slip
 * verified), `flagged` (EasySlip could not verify the slip) or `quick` (a guest
 * quick booking: nothing was sent, the host checks the transfer by hand).
 */
export type HostNotificationType = "confirmed" | "flagged" | "quick";

interface BookingDetails {
  booking: Booking;
  homestay: Homestay;
  host: Host;
  room?: Room;
}

function formatBookingDate(dateStr: string, locale: string): string {
  const date = parseISO(dateStr);
  if (locale === "th") {
    const formatted = format(date, "d MMM yyyy", { locale: thLocale });
    const ceYear = date.getFullYear();
    const beYear = ceYear + 543;
    return formatted.replace(String(ceYear), String(beYear));
  }
  return format(date, "MMM d, yyyy", { locale: enLocale });
}

function bookingNights(checkIn: string, checkOut: string): number {
  return Math.max(
    1,
    Math.round((parseISO(checkOut).getTime() - parseISO(checkIn).getTime()) / 86400000)
  );
}

interface LocalizedGuestEmailContent {
  homestayName: string;
  homestayLocation: string;
  roomName: string | null;
  selectedOptions: EmailOption[];
}

async function localizeGuestEmailContent(
  homestay: Homestay,
  roomName: string | null,
  selectedOptions: EmailOption[],
  locale: string,
): Promise<LocalizedGuestEmailContent> {
  if (locale !== "en") {
    return {
      homestayName: homestay.name,
      homestayLocation: homestay.location,
      roomName,
      selectedOptions,
    };
  }

  const strings: Record<string, string | null> = {
    homestayName: homestay.name,
    homestayLocation: homestay.location,
    roomName,
  };
  selectedOptions.forEach((o, i) => {
    strings[`option_${i}`] = o.name;
  });

  const translated = await localizeStrings(
    `email:homestay:${homestay.id}`,
    strings,
    "en" as SupportedLocale,
  );

  return {
    homestayName: translated.homestayName ?? homestay.name,
    homestayLocation: translated.homestayLocation ?? homestay.location,
    roomName: translated.roomName ?? roomName,
    selectedOptions: selectedOptions.map((o, i) => ({
      ...o,
      name: translated[`option_${i}`] ?? o.name,
    })),
  };
}

// ============================================================
// EMAIL NOTIFICATION (Resend)
// ============================================================

/** Resend key and From address, or null when email is not configured (demo mode). */
function emailConfig(): { apiKey: string; fromEmail: string } | null {
  const apiKey = (process.env.RESEND_API_KEY || "").replace(/["']/g, "").trim();
  if (!apiKey) return null;
  const cleaned = (process.env.RESEND_FROM_EMAIL || "").replace(/["'\r\n]/g, "").trim();
  const fromEmail = cleaned
    ? cleaned.replace(/<([^>]+)>/, (_, email: string) => `<${email.replace(/\s+/g, "")}>`)
    : "Peaksnature <onboarding@resend.dev>";
  return { apiKey, fromEmail };
}

/** Builds and sends one email. Never throws: `label` names it in the log when it fails. */
async function sendEmail(
  label: string,
  to: string | string[],
  build: () => Promise<{ subject: string; html: string; text?: string }>,
): Promise<{ success: boolean; demo?: true; data?: unknown; error?: unknown }> {
  const config = emailConfig();
  if (!config) return { success: true, demo: true };

  try {
    const email = await build();
    const { Resend } = await import("resend");
    const { data, error } = await new Resend(config.apiKey).emails.send({ from: config.fromEmail, to, ...email });
    // Resend reports a refusal here; it does not throw.
    if (error) {
      console.error(`[Email] ${label} refused:`, JSON.stringify(error));
      return { success: false, error };
    }
    return { success: true, data };
  } catch (error) {
    console.error(`[Email] ${label} failed:`, error);
    return { success: false, error };
  }
}

/** One booked house for an email. `name` and `options` are already in the reader's language. */
function emailHouse(booking: Booking, name: string | null | undefined, options: EmailOption[]): EmailHouse {
  return {
    name: name || "Standard",
    checkIn: booking.check_in,
    checkOut: booking.check_out,
    nights: bookingNights(booking.check_in, booking.check_out),
    guests: booking.num_guests,
    guestsLabel: booking.guest_pricing_label,
    options,
    price: booking.total_price + (booking.discount_amount ?? 0),
  };
}

const optionsOf = (booking: Booking) =>
  Array.isArray(booking.selected_options) ? (booking.selected_options as unknown as EmailOption[]) : [];

async function guestStay(
  { booking, homestay, host, room }: Omit<BookingDetails, "room"> & { room?: Pick<Room, "name"> },
  locale: string,
): Promise<GuestEmailStay> {
  const localized = await localizeGuestEmailContent(homestay, room?.name ?? null, optionsOf(booking), locale);
  return {
    isTh: locale === "th",
    homestay,
    name: localized.homestayName,
    location: localized.homestayLocation,
    hostPhone: host.phone,
    guestName: booking.guest_name,
    code: bookingCode(booking.id),
    houses: [emailHouse(booking, localized.roomName, localized.selectedOptions)],
    total: booking.total_price,
    discount: booking.discount_amount ?? 0,
    paid: booking.amount_paid || 0,
  };
}

export async function sendBookingConfirmationEmail(details: BookingDetails, locale: string = "th", type: "confirmed" | "pending" = "confirmed") {
  return sendEmail("Booking confirmation", details.booking.guest_email, async () => {
    const stay = await guestStay(details, locale);
    return type === "confirmed"
      ? {
          subject: stay.isTh ? `การจองของคุณได้รับการยืนยันแล้ว – ${stay.name}` : `Your Booking Has Been Confirmed – ${stay.name}`,
          html: confirmedEmail(stay),
        }
      : {
          subject: stay.isTh ? `ได้รับการจองแล้ว — รอการตรวจสอบ — ${stay.name}` : `Booking Received — Pending Review — ${stay.name}`,
          html: checkingEmail(stay),
        };
  });
}

// ============================================================
// BOOKING STATUS UPDATE EMAIL (sent to guest after host review)
// ============================================================

export async function sendBookingStatusUpdateEmail(
  details: BookingDetails,
  newStatus: "confirmed" | "cancelled",
  locale: string = "th",
  reason?: string
) {
  // A host-confirmed booking gets the very email an automatically confirmed one
  // does. This used to be a copy that lacked the discount and the balance due.
  if (newStatus === "confirmed") {
    return sendBookingConfirmationEmail(details, locale, "confirmed");
  }

  return sendEmail("Booking cancellation", details.booking.guest_email, async () => {
    const stay = await guestStay(details, locale);
    return {
      subject: stay.isTh ? `การจองถูกยกเลิก – ${stay.name}` : `Booking Cancelled – ${stay.name}`,
      html: cancelledEmail(stay, reason),
    };
  });
}

// ============================================================
// SMS NOTIFICATION (sms-kub.com)
// ============================================================

function formatSmsDate(dateStr: string): string {
  const date = parseISO(dateStr);
  const beYear = (date.getFullYear() + 543) % 100;
  return format(date, "dMMM", { locale: thLocale }) + beYear;
}

function formatSmsDateSpaced(dateStr: string): string {
  const date = parseISO(dateStr);
  const beYear = (date.getFullYear() + 543) % 100;
  return format(date, "d MMM ", { locale: thLocale }) + beYear;
}

export function truncateForSms(message: string, maxLen: number = 70): string {
  if (message.length <= maxLen) return message;
  return message.slice(0, maxLen);
}

/**
 * Send one SMS through sms-kub. Every failure alerts the platform admins on
 * LINE, once per kind of failure per 30 minutes: sms-kub has no webhook, so
 * this call is the only place an outage (expired key, no credit) shows up.
 */
export async function sendSms(phone: string, message: string): Promise<{ success: boolean; error?: unknown }> {
  const result = await sendSmsOnce(phone, message);
  if (!result.success) {
    const { kind, detail } = describeSmsFailure(result.error);
    await alertAdmins(
      `⚠️ ส่ง SMS ไม่สำเร็จ (sms-kub)\nสาเหตุ: ${kind}\n${detail}\nเบอร์: …${phone.replace(/\D/g, "").slice(-4)}\nแจ้งซ้ำได้อีกครั้งใน 30 นาที`,
      `sms:${kind}`,
    );
  }
  return result;
}

/** A throttle key and a short, secret-free description of a sendSmsOnce error. */
function describeSmsFailure(error: unknown): { kind: string; detail: string } {
  if (error === "SMS API key not configured") return { kind: "no_api_key", detail: "SMS_KUB_API_KEY is not set" };
  if (error === "Invalid phone number") return { kind: "invalid_phone", detail: "Phone number has no digits" };
  if (error && typeof error === "object" && "status" in error) {
    const { status, body } = error as { status: number; body: unknown };
    const text = typeof body === "string" ? body : JSON.stringify(body);
    return { kind: `http_${status}`, detail: `HTTP ${status}: ${(text ?? "").slice(0, 200)}` };
  }
  if (error instanceof Error && error.name === "TimeoutError") return { kind: "timeout", detail: "No answer within 15s" };
  return { kind: "network", detail: error instanceof Error ? error.message.slice(0, 200) : "Request failed" };
}

async function sendSmsOnce(phone: string, message: string): Promise<{ success: boolean; error?: unknown }> {
  const apiKey = process.env.SMS_KUB_API_KEY;
  const sender = process.env.SMS_KUB_SENDER || "Peaksnature";

  if (!apiKey) {
    return { success: false, error: "SMS API key not configured" };
  }

  // sms-kub accepts "0812345678" or "66812345678", but NOT "+66812345678".
  // Strip non-digits to normalize "+66...", spaces, dashes, parens.
  const normalizedPhone = phone.replace(/\D/g, "");
  if (!normalizedPhone) {
    return { success: false, error: "Invalid phone number" };
  }

  try {
    const response = await fetch("https://console.sms-kub.com/api/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "key": apiKey,
      },
      body: JSON.stringify({
        to: [normalizedPhone],
        from: sender,
        message,
      }),
      signal: AbortSignal.timeout(15000),
    });

    const bodyText = await response.text().catch(() => "");
    let body: unknown = bodyText;
    try { body = JSON.parse(bodyText); } catch { /* keep raw text */ }

    if (!response.ok) {
      console.error("[SMS] API error:", response.status, body);
      return { success: false, error: { status: response.status, body } };
    }

    return { success: true };
  } catch (error) {
    // fetch throws on network error, DNS failure, or AbortSignal timeout.
    // Return a failure result so withRetry + email fallback can run instead of propagating.
    console.error("[SMS] Request threw:", error);
    return { success: false, error };
  }
}

async function withRetry(
  fn: () => Promise<{ success: boolean; error?: unknown }>,
  retries: number = 3,
): Promise<{ success: boolean; error?: unknown }> {
  let lastResult: { success: boolean; error?: unknown } = { success: false };
  for (let i = 0; i < retries; i++) {
    lastResult = await fn();
    if (lastResult.success) return lastResult;
    if (i < retries - 1) {
      await new Promise((r) => setTimeout(r, 500 * 2 ** i));
    }
  }
  return lastResult;
}

export async function sendHostSmsNotification(
  details: BookingDetails,
  type: HostNotificationType = "confirmed"
): Promise<{ success: boolean; error?: unknown }> {
  const phone = details.host.phone;
  if (!phone) {
    return { success: false, error: "Host phone not set" };
  }

  const { booking, room } = details;
  const nights = Math.round(
    (new Date(booking.check_out).getTime() - new Date(booking.check_in).getTime()) / (1000 * 60 * 60 * 24)
  );
  const guest = booking.guest_name.slice(0, 15);
  const roomName = (room?.name || "Standard").slice(0, 12);
  const status = type === "confirmed" ? "ยืนยันแล้ว" : type === "quick" ? "รอตรวจสลิป" : "รอตรวจสอบ";
  // The quick marker leads: truncateForSms cuts the END, and a quick booking
  // must never read like an auto-confirmed one.
  const label = type === "quick" ? "จองด่วน" : "จองใหม่";

  const isDeposit = booking.payment_type === "deposit";
  const priceLabel = isDeposit
    ? `มัดจำ ฿${(booking.amount_paid || 0).toLocaleString()}`
    : ` ฿${booking.total_price.toLocaleString()}`;

  const message = truncateForSms(
    `${label} ${guest} ${roomName} ${formatSmsDate(booking.check_in)} ${nights}คืน ${priceLabel} ${status}`
  );

  return sendSms(phone, message);
}

export async function sendHostCancellationSmsNotification(
  details: BookingDetails,
): Promise<{ success: boolean; error?: unknown }> {
  const phone = details.host.phone;
  if (!phone) {
    return { success: false, error: "Host phone not set" };
  }

  const { booking, room } = details;
  const nights = Math.round(
    (new Date(booking.check_out).getTime() - new Date(booking.check_in).getTime()) / (1000 * 60 * 60 * 24)
  );
  const guest = booking.guest_name.slice(0, 15);
  const roomName = (room?.name || "Standard").slice(0, 12);
  const refund = booking.amount_paid || 0;

  const message = truncateForSms(
    `ยกเลิก ${guest} ${roomName} ${formatSmsDate(booking.check_in)} ${nights}คืน คืนเงิน฿${refund.toLocaleString()}`
  );

  return sendSms(phone, message);
}

export async function sendDateChangeSmsNotification(
  details: BookingDetails,
  oldCheckIn: string,
  oldCheckOut: string,
  newCheckIn: string,
  newCheckOut: string,
  _priceDifference: number,
  newTotalPrice: number,
  newRoomName?: string,
): Promise<{ success: boolean; error?: unknown }> {
  const phone = details.host.phone;
  if (!phone) {
    return { success: false, error: "Host phone not set" };
  }

  const { booking, room } = details;
  const guest = booking.guest_name.slice(0, 30);
  const oldNights = Math.round(
    (new Date(oldCheckOut).getTime() - new Date(oldCheckIn).getTime()) / (1000 * 60 * 60 * 24)
  );
  const newNights = Math.round(
    (new Date(newCheckOut).getTime() - new Date(newCheckIn).getTime()) / (1000 * 60 * 60 * 24)
  );

  const roomPart = newRoomName
    ? ` ${(room?.name || "").slice(0, 10)}>${newRoomName.slice(0, 10)}`
    : "";

  const message = truncateForSms(
    `ขอเปลี่ยน ${guest}${roomPart} ${formatSmsDateSpaced(oldCheckIn)} ${oldNights}คืน > ${formatSmsDateSpaced(newCheckIn)} ${newNights}คืน ฿${booking.total_price.toLocaleString()} > ฿${newTotalPrice.toLocaleString()} รออนุมัติ`,
    134
  );

  return sendSms(phone, message);
}

/**
 * The email a host gets when SMS or LINE failed. Unlike a guest email, no key or
 * no address is a failure here. Takes builders, so one that throws is a failure
 * too and the admins still hear about it.
 */
async function sendHostFallbackEmail(
  hostEmail: string | null,
  subject: string,
  buildText: () => string,
  buildHtml: () => string,
): Promise<{ success: boolean; error?: unknown }> {
  if (!hostEmail) return { success: false, error: "Host email not set" };
  if (!emailConfig()) return { success: false, error: "RESEND_API_KEY not configured" };
  return sendEmail("Host fallback", [hostEmail], async () => ({ subject, text: buildText(), html: buildHtml() }));
}

export async function dispatchHostNotification(
  details: BookingDetails,
  sendSmsFn: () => Promise<{ success: boolean; error?: unknown }>,
  sendLineFn: () => Promise<{ success: boolean; error?: unknown }>,
  emailSubject: string,
  buildEmailText: () => string,
  buildEmailHtml: () => string,
): Promise<void> {
  const preference = details.host.notification_preference || "sms";

  const primaryFn = preference === "line" ? sendLineFn : sendSmsFn;

  const result = await withRetry(primaryFn, 3);

  if (!result.success) {
    const emailResult = await sendHostFallbackEmail(details.host.email, emailSubject, buildEmailText, buildEmailHtml);
    if (!emailResult.success) {
      console.error("[Notification] Email fallback also failed");
      await alertHostUnreachable({ host: details.host, about: emailSubject, bookingId: details.booking.id });
    }
  }
}

/**
 * Send a one-off operational alert (plan/billing reminder) to a host over their
 * preferred channel, falling back LINE → SMS → email until one succeeds.
 *
 * The SMS body is always passed through truncateForSms so an oversized message
 * can never be silently dropped by the gateway (the cause of the fixed-rate
 * term-expiry warnings never arriving). LINE and email carry the full text
 * (`fullText`, defaulting to `smsText`) since neither has a 70-char limit.
 */
export async function notifyHostAlert(
  host: {
    phone: string | null;
    email: string | null;
    notification_preference: string | null;
    line_channel_access_token: string | null;
    line_user_id: string | null;
  },
  smsText: string,
  emailSubject: string,
  /** The email's button. */
  action: HostNoticeAction,
  fullText?: string,
): Promise<{ success: boolean; channel: "line" | "sms" | "email" | null }> {
  const preference = host.notification_preference || "sms";
  const longText = fullText || smsText;

  // LINE first when preferred and configured.
  if (preference === "line" && host.line_channel_access_token && host.line_user_id) {
    try {
      const response = await fetch("https://api.line.me/v2/bot/message/push", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${host.line_channel_access_token}`,
        },
        body: JSON.stringify({
          to: host.line_user_id,
          messages: [{ type: "text", text: longText }],
        }),
        signal: AbortSignal.timeout(5000),
      });
      if (response.ok) return { success: true, channel: "line" };
      console.error("[notifyHostAlert] LINE push failed, falling back to SMS");
    } catch (err) {
      console.error("[notifyHostAlert] LINE push threw, falling back to SMS:", err);
    }
  }

  // SMS — always truncated to stay within a single segment.
  if (host.phone) {
    const result = await sendSms(host.phone, truncateForSms(smsText));
    if (result.success) return { success: true, channel: "sms" };
    console.error("[notifyHostAlert] SMS failed, falling back to email");
  }

  const emailResult = await sendHostFallbackEmail(
    host.email,
    emailSubject,
    () => longText,
    () => noticeHostEmail(emailSubject, longText, action),
  );
  if (emailResult.success) return { success: true, channel: "email" };
  console.warn("[notifyHostAlert] No channel reached the host:", emailResult.error);

  return { success: false, channel: null };
}

// ============================================================
// LINE MESSAGE BUILDERS (shared by LINE sending + email fallback)
// ============================================================

export function buildNewBookingMessage(
  details: BookingDetails,
  type: HostNotificationType = "confirmed"
): string {
  const { booking, homestay, room } = details;
  const checkIn = new Date(booking.check_in);
  const checkOut = new Date(booking.check_out);
  const nights = Math.round((checkOut.getTime() - checkIn.getTime()) / (1000 * 60 * 60 * 24));

  const header = type === "confirmed"
    ? `🎉 การจองใหม่ — ยืนยันแล้ว!`
    : type === "quick"
      ? `🕒 จองด่วน — รอตรวจสลิป`
      : `⚠️ การจองใหม่ — รอตรวจสอบ`;

  const paymentStatus = type === "confirmed"
    ? `✅ ชำระเงินแล้ว (ยืนยันอัตโนมัติ)`
    : type === "quick"
      ? `⏳ ยังไม่มีสลิปในระบบ — ตรวจยอดและสลิปในแชท Messenger แล้วกดยืนยันใน Dashboard`
      : `❌ ยืนยันสลิปไม่สำเร็จ — กรุณาตรวจสอบใน Dashboard`;

  // A quick booking carries the amount the guest was asked to transfer, not one
  // that has been checked, so it must not read "paid".
  const paidLabel = type === "quick" ? "ยอดที่ต้องโอน" : "ยอดที่ชำระ";

  return [
    header,
    `━━━━━━━━━━━━━━━━`,
    ``,
    `🏠 โฮมสเตย์: ${homestay.name}`,
    `🔖 Booking ID: ${booking.id.slice(0, 8)}...`,
    ``,
    `👤 ข้อมูลผู้จอง`,
    `   ชื่อ: ${booking.guest_name}`,
    `   อีเมล: ${booking.guest_email}`,
    `   โทร: ${booking.guest_phone}`,
    ...(booking.guest_province ? [`   จังหวัด: ${getProvinceLabel(booking.guest_province, "th")}`] : []),
    ``,
    `📋 รายละเอียดการจอง`,
    `   🛏️ บ้านพัก: ${room?.name || "Standard"}`,
    `   📅 เช็คอิน: ${formatBookingDate(booking.check_in, "th")}`,
    `   📅 เช็คเอาท์: ${formatBookingDate(booking.check_out, "th")}`,
    `   🌙 จำนวน: ${nights} คืน`,
    `   👥 ผู้เข้าพัก: ${booking.num_guests} ท่าน${booking.guest_pricing_label ? ` (${booking.guest_pricing_label})` : ""}`,
    ...(Array.isArray(booking.selected_options) && (booking.selected_options as { name: string; price: number }[]).length > 0 ? [
      `   🔧 บริการเพิ่มเติม: ${(booking.selected_options as { name: string; price: number }[]).map((o) => `${o.name} (+฿${o.price.toLocaleString()})`).join(", ")}`,
    ] : []),
    ``,
    `💰 การชำระเงิน`,
    `   ยอดรวม: ฿${booking.total_price.toLocaleString()}`,
    // This parenthetical reads as an explanation of the total above it, so only
    // print it when the base rate genuinely is the whole story. Seasonal prices,
    // special-date surcharges, options, guest-composition surcharges and promo
    // discounts each break the equality — and "฿1,800 × 3 คืน" sitting under a
    // ฿6,500 total reads to the host as a system error.
    ...(room && room.price_per_night * nights === booking.total_price
      ? [`   (฿${room.price_per_night.toLocaleString()} × ${nights} คืน)`]
      : []),
    ...((booking as Record<string, unknown>).payment_type === "deposit" ? [
      `   💳 ${paidLabel}: ฿${((booking as Record<string, unknown>).amount_paid as number || 0).toLocaleString()} (มัดจำ)`,
      `   ⏳ ยอดค้าง: ฿${(booking.total_price - ((booking as Record<string, unknown>).amount_paid as number || 0)).toLocaleString()} (ชำระเมื่อเข้าพัก)`,
    ] : type === "quick" ? [
      `   💳 ยอดที่ต้องโอน: ฿${booking.total_price.toLocaleString()}`,
    ] : []),
    `   ${paymentStatus}`,
    ``,
    `━━━━━━━━━━━━━━━━`,
    `📍 ${homestay.location}`,
  ].join("\n");
}

export function buildCancellationMessage(
  details: BookingDetails,
  reason?: string
): string {
  const { booking, homestay, room } = details;
  const checkIn = new Date(booking.check_in);
  const checkOut = new Date(booking.check_out);
  const nights = Math.round((checkOut.getTime() - checkIn.getTime()) / (1000 * 60 * 60 * 24));

  return [
    `❌ แขกยกเลิกการจอง`,
    `━━━━━━━━━━━━━━━━`,
    ``,
    `🏠 โฮมสเตย์: ${homestay.name}`,
    `🔑 Booking ID: ${booking.id.slice(0, 8)}...`,
    ``,
    `👤 ข้อมูลผู้จอง`,
    `   ชื่อ: ${booking.guest_name}`,
    `   อีเมล: ${booking.guest_email}`,
    `   โทร: ${booking.guest_phone}`,
    ``,
    `📋 รายละเอียดการจอง`,
    `   🛏️ บ้านพัก: ${room?.name || "Standard"}`,
    `   📅 เช็คอิน: ${formatBookingDate(booking.check_in, "th")}`,
    `   📅 เช็คเอาท์: ${formatBookingDate(booking.check_out, "th")}`,
    `   🌙 จำนวน: ${nights} คืน`,
    `   💰 ยอดรวม: ฿${booking.total_price.toLocaleString()}`,
    ``,
    `💸 ข้อมูลการคืนเงิน`,
    `   ชำระแบบ: ${booking.payment_type === "deposit" ? "มัดจำ" : "เต็มจำนวน"}`,
    `   ยอดที่ชำระแล้ว: ฿${(booking.amount_paid || 0).toLocaleString()}`,
    `   💰 ยอดคืน: ฿${(booking.amount_paid || 0).toLocaleString()}`,
    ...(reason ? [``, `📝 เหตุผล: ${reason}`] : []),
    ``,
    `━━━━━━━━━━━━━━━━`,
    `วันที่ดังกล่าวเปิดให้จองอีกครั้งแล้ว`,
  ].join("\n");
}

export function buildDateChangeMessage(
  details: BookingDetails,
  oldCheckIn: string,
  oldCheckOut: string,
  newCheckIn: string,
  newCheckOut: string,
  priceDifference: number,
  newTotalPrice: number,
  newRoomName?: string,
  paymentInfo?: {
    amountPaid: number;
    additionalPayment: number;
    paymentOption: "full" | "deposit";
    depositAvailable: boolean;
    newDeposit: number;
    fullOutstanding: number;
    paymentType: string;
  },
): string {
  const { booking, homestay, room } = details;

  const oldNights = Math.round((new Date(oldCheckOut).getTime() - new Date(oldCheckIn).getTime()) / (1000 * 60 * 60 * 24));
  const newNights = Math.round((new Date(newCheckOut).getTime() - new Date(newCheckIn).getTime()) / (1000 * 60 * 60 * 24));

  const roomChangeLine = newRoomName
    ? `🛏️ บ้านพักใหม่: ${newRoomName} (เดิม: ${room?.name || "Standard"})`
    : `🛏️ บ้านพัก: ${room?.name || "Standard"}`;

  const paymentLines: string[] = [];
  if (paymentInfo) {
    const { amountPaid, additionalPayment, paymentOption, depositAvailable, newDeposit: _newDeposit, fullOutstanding, paymentType } = paymentInfo;
    paymentLines.push(`💳 ประเภทการชำระ: ${paymentType === "deposit" ? "มัดจำ" : "เต็มจำนวน"}`);
    paymentLines.push(`💰 ยอดที่ชำระแล้ว: ฿${amountPaid.toLocaleString()}`);
    if (priceDifference > 0) {
      paymentLines.push(`💰 ส่วนต่างราคา: +฿${priceDifference.toLocaleString()}`);
    } else if (priceDifference < 0) {
      paymentLines.push(`💰 ส่วนต่างราคา: -฿${Math.abs(priceDifference).toLocaleString()}`);
    } else {
      paymentLines.push(`💰 ส่วนต่างราคา: ฿0 (เท่าเดิม)`);
    }
    if (additionalPayment > 0) {
      if (depositAvailable && paymentOption === "deposit") {
        paymentLines.push(`✅ ชำระเพิ่ม (มัดจำ): ฿${additionalPayment.toLocaleString()}`);
        const remaining = Math.max(0, newTotalPrice - amountPaid - additionalPayment);
        if (remaining > 0) {
          paymentLines.push(`⏳ ยอดคงเหลือ (ชำระวันเข้าพัก): ฿${remaining.toLocaleString()}`);
        }
      } else {
        paymentLines.push(`✅ ชำระเพิ่ม (เต็มจำนวน): ฿${additionalPayment.toLocaleString()}`);
      }
      paymentLines.push(`🧾 สลิปยืนยันแล้ว`);
    } else if (fullOutstanding === 0 && priceDifference <= 0) {
      paymentLines.push(`✅ ไม่ต้องชำระเพิ่ม`);
    }
  } else {
    if (priceDifference > 0) {
      paymentLines.push(`💰 ส่วนต่าง: +฿${priceDifference.toLocaleString()} (ชำระแล้ว)`);
    } else if (priceDifference < 0) {
      paymentLines.push(`💰 ส่วนต่าง: -฿${Math.abs(priceDifference).toLocaleString()}`);
    } else {
      paymentLines.push(`💰 ราคาเท่าเดิม`);
    }
  }

  return [
    `📅 แขกขอเปลี่ยน${newRoomName ? "บ้านพัก/วันเข้าพัก" : "วันเข้าพัก"}`,
    `━━━━━━━━━━━━━━━━`,
    ``,
    `🏠 โฮมสเตย์: ${homestay.name}`,
    `🔑 Booking ID: ${booking.id.slice(0, 8)}...`,
    ``,
    `👤 ผู้จอง: ${booking.guest_name}`,
    roomChangeLine,
    ``,
    `📋 วันเดิม`,
    `   📅 ${formatBookingDate(oldCheckIn, "th")} → ${formatBookingDate(oldCheckOut, "th")} (${oldNights} คืน)`,
    `   💰 ราคาเดิม: ฿${booking.total_price.toLocaleString()}`,
    ``,
    `📋 วันใหม่ที่ขอ`,
    `   📅 ${formatBookingDate(newCheckIn, "th")} → ${formatBookingDate(newCheckOut, "th")} (${newNights} คืน)`,
    `   💰 ราคาใหม่: ฿${newTotalPrice.toLocaleString()}`,
    ``,
    `━━━━━━━━━━━━━━━━`,
    `📊 สรุปการชำระเงิน`,
    ...paymentLines,
    ``,
    `━━━━━━━━━━━━━━━━`,
    `กรุณาอนุมัติหรือปฏิเสธใน Dashboard`,
  ].join("\n");
}

/** A booking as the host emails show it. In Thai, like the texts above. */
function hostBooking({ booking, room }: BookingDetails): HostEmailBooking {
  return {
    bookingId: booking.id,
    code: bookingCode(booking.id),
    guestName: booking.guest_name,
    guestPhone: booking.guest_phone,
    guestEmail: booking.guest_email,
    houses: [emailHouse(booking, room?.name, optionsOf(booking))],
    total: booking.total_price,
    discount: booking.discount_amount ?? 0,
    paid: booking.amount_paid || 0,
    isDeposit: booking.payment_type === "deposit",
  };
}

export const buildNewBookingEmail = (details: BookingDetails, type: HostNotificationType = "confirmed") =>
  newBookingHostEmail(hostBooking(details), type);

export const buildCancellationEmail = (details: BookingDetails, reason?: string) => cancelledHostEmail(hostBooking(details), reason);

export const buildDateChangeEmail = (details: BookingDetails, move: HostEmailMove) => dateChangeHostEmail(hostBooking(details), move);

export function buildGroupBookingEmail({ group, items }: GroupBookingDetails, type: HostNotificationType = "confirmed"): string {
  const money = cartMoney(items.map((it) => it.booking));
  return newBookingHostEmail(
    {
      bookingId: items[0]?.booking.id,
      code: bookingCode(group.id),
      guestName: group.guest_name,
      guestPhone: group.guest_phone,
      guestEmail: group.guest_email,
      houses: items.map((it) => emailHouse(it.booking, it.room?.name, optionsOf(it.booking))),
      total: money.total,
      discount: money.discount,
      paid: money.paid,
      isDeposit: money.deposit,
    },
    type,
  );
}

// ============================================================
// LINE NOTIFICATION (LINE Messaging API)
// ============================================================
export async function sendHostCancellationLineNotification(
  details: BookingDetails,
  reason?: string
) {
  const channelToken = details.host.line_channel_access_token;
  const lineUserId = details.host.line_user_id;

  if (!channelToken || !lineUserId) {
    return { success: false, error: "Host LINE credentials not configured" };
  }

  try {
    const messageText = buildCancellationMessage(details, reason);

    const response = await fetch("https://api.line.me/v2/bot/message/push", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${channelToken}`,
      },
      body: JSON.stringify({
        to: lineUserId,
        messages: [{ type: "text", text: messageText }],
      }),
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) {
      const errorData = await response.json();
      console.error("LINE cancellation notification error:", errorData);
      return { success: false, error: errorData };
    }

    return { success: true };
  } catch (error) {
    console.error("LINE cancellation notification error:", error);
    return { success: false, error };
  }
}

export async function sendHostLineNotification(
  details: BookingDetails,
  type: HostNotificationType = "confirmed"
) {
  const channelToken = details.host.line_channel_access_token;
  const lineUserId = details.host.line_user_id;

  if (!channelToken || !lineUserId) {
    return { success: false, error: "Host LINE credentials not configured" };
  }

  try {
    const messageText = buildNewBookingMessage(details, type);

    const response = await fetch("https://api.line.me/v2/bot/message/push", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${channelToken}`,
      },
      body: JSON.stringify({
        to: lineUserId,
        messages: [
          {
            type: "text",
            text: messageText,
          },
        ],
      }),
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) {
      const errorData = await response.json();
      console.error("LINE API error:", errorData);
      return { success: false, error: errorData };
    }

    return { success: true };
  } catch (error) {
    console.error("LINE notification error:", error);
    return { success: false, error };
  }
}

// ============================================================
// ADMIN NOTIFICATIONS — Host Registration
// ============================================================

interface NewHostInfo {
  hostName: string;
  hostEmail: string;
  hostPhone?: string | null;
  appUrl?: string;
}

export async function notifyAdminsNewHostRegistration(info: NewHostInfo) {
  try {
    const { createClient } = await import("@supabase/supabase-js");
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    const { data: admins } = await supabase
      .from("platform_admins")
      .select("email, line_user_id, line_channel_access_token");

    if (!admins || admins.length === 0) {
      return;
    }

    const appUrl = info.appUrl || process.env.NEXT_PUBLIC_APP_URL || "";
    const reviewLink = appUrl ? `${appUrl}/admin/hosts?status=pending` : "";

    const lineMsg = [
      `🆕 โฮสต์ใหม่สมัครเข้ามา`,
      `━━━━━━━━━━━━━━━━`,
      ``,
      `👤 ชื่อ: ${info.hostName}`,
      `📧 อีเมล: ${info.hostEmail}`,
      ...(info.hostPhone ? [`📱 เบอร์โทร: ${info.hostPhone}`] : []),
      ``,
      `กรุณาตรวจสอบและอนุมัติที่ Admin Panel`,
      ...(reviewLink ? [`🔗 ${reviewLink}`] : []),
    ].join("\n");

    const resendKey = (process.env.RESEND_API_KEY || "").replace(/["']/g, "").trim();
    let resendInstance: import("resend").Resend | null = null;
    let fromEmail = "";
    if (resendKey) {
      const { Resend } = await import("resend");
      resendInstance = new Resend(resendKey);
      const DEFAULT_FROM = "Peaksnature <onboarding@resend.dev>";
      const cleaned = (process.env.RESEND_FROM_EMAIL || "").replace(/["'\r\n]/g, "").trim();
      fromEmail = cleaned
        ? cleaned.replace(/<([^>]+)>/, (_, email: string) => `<${email.replace(/\s+/g, "")}>`)
        : DEFAULT_FROM;
    }

    const emailHtml = `
            <div style="font-family: 'Helvetica Neue', Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 8px; overflow: hidden;">
              <div style="background: #f9fafb; padding: 32px 24px; border-bottom: 1px solid #e5e7eb;">
                <h1 style="color: #111827; margin: 0; font-size: 22px; font-weight: 700;">New Host Registration</h1>
              </div>
              <div style="padding: 32px 24px;">
                <p style="font-size: 14px; color: #374151; margin: 0 0 24px;">A new host has registered and is waiting for your approval.</p>
                <div style="background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 20px; margin-bottom: 24px;">
                  <table style="width: 100%; border-collapse: collapse;">
                    <tr><td style="padding: 8px 0; color: #6b7280; font-size: 14px; vertical-align: top; white-space: nowrap;">Name</td><td style="padding: 8px 0; color: #111827; font-size: 14px; font-weight: 600;">${escapeHtml(info.hostName)}</td></tr>
                    <tr><td style="padding: 8px 0; color: #6b7280; font-size: 14px; vertical-align: top; white-space: nowrap;">Email</td><td style="padding: 8px 0; color: #111827; font-size: 14px;">${escapeHtml(info.hostEmail)}</td></tr>
                    ${info.hostPhone ? `<tr><td style="padding: 8px 0; color: #6b7280; font-size: 14px; vertical-align: top; white-space: nowrap;">Phone</td><td style="padding: 8px 0; color: #111827; font-size: 14px;">${escapeHtml(info.hostPhone)}</td></tr>` : ""}
                  </table>
                </div>
                ${reviewLink ? `<a href="${reviewLink}" style="display: inline-block; background: #2F5D50; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: 600;">Review in Admin Panel</a>` : ""}
                <div style="border-top: 1px solid #e5e7eb; padding-top: 24px; margin-top: 24px;">
                  <p style="font-size: 14px; color: #111827; font-weight: 700; margin: 0;">Peaksnature</p>
                  <p style="font-size: 12px; color: #6b7280; margin: 4px 0 0;">Nature Places in Thailand</p>
                </div>
              </div>
            </div>
          `;

    type Admin = { email: string; line_user_id: string | null; line_channel_access_token: string | null };

    const sendLine = async (admin: Admin) => {
      if (!admin.line_user_id || !admin.line_channel_access_token) return;
      try {
        await fetch("https://api.line.me/v2/bot/message/push", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${admin.line_channel_access_token}`,
          },
          body: JSON.stringify({
            to: admin.line_user_id,
            messages: [{ type: "text", text: lineMsg }],
          }),
          signal: AbortSignal.timeout(5000),
        });
      } catch (err) {
        console.error(`[Admin Notify] LINE failed for ${admin.email}:`, err);
      }
    };

    const sendEmail = async (admin: Admin) => {
      if (!resendInstance) {
        return;
      }
      try {
        const { error } = await resendInstance.emails.send({
          from: fromEmail,
          to: admin.email,
          subject: `New host registration – ${info.hostName}`,
          html: emailHtml,
        });
        // Resend reports a refusal here; it does not throw.
        if (error) console.error(`[Admin Notify] Email refused for ${admin.email}:`, JSON.stringify(error));
      } catch (err) {
        console.error(`[Admin Notify] Email failed for ${admin.email}:`, err);
      }
    };

    await Promise.allSettled(
      (admins as Admin[]).map((admin) =>
        Promise.allSettled([sendLine(admin), sendEmail(admin)]),
      ),
    );
  } catch (error) {
    console.error("[Admin Notify] Error:", error);
  }
}

// ============================================================
// HOST APPROVAL / REJECTION EMAILS
// ============================================================

export async function sendHostApprovalEmail(hostEmail: string, hostName: string) {
  return sendEmail("Host approval", hostEmail, async () => ({
    subject: "บัญชีโฮสต์ของคุณได้รับการอนุมัติแล้ว – Peaksnature",
    html: hostApprovedEmail(hostName),
  }));
}

export async function sendHostRejectionEmail(hostEmail: string, hostName: string) {
  return sendEmail("Host rejection", hostEmail, async () => ({
    subject: "แจ้งผลการสมัครบัญชีโฮสต์ – Peaksnature",
    html: hostDeclinedEmail(hostName),
  }));
}

const STAFF_ACCOUNT_SUBJECT: Record<StaffAccountAction, string> = {
  added: "มีการเพิ่มบัญชีทีมงาน – Peaksnature",
  password_reset: "มีการเปลี่ยนรหัสผ่านบัญชีทีมงาน – Peaksnature",
  removed: "มีการลบบัญชีทีมงาน – Peaksnature",
};

/**
 * Tells the owner, at their login email, that a staff login changed. A stolen
 * owner session should not be able to add a login quietly.
 */
export async function sendStaffAccountEmail(
  ownerEmail: string,
  info: { staffName: string; staffEmail: string; action: StaffAccountAction },
) {
  return sendEmail("Staff account", ownerEmail, async () => ({
    subject: STAFF_ACCOUNT_SUBJECT[info.action],
    html: staffAccountEmail(info),
  }));
}

// ============================================================
// DATE CHANGE — LINE Notification to Host
// ============================================================
export async function sendDateChangeLineNotification(
  details: BookingDetails,
  oldCheckIn: string,
  oldCheckOut: string,
  newCheckIn: string,
  newCheckOut: string,
  priceDifference: number,
  newTotalPrice: number,
  newRoomName?: string,
  paymentInfo?: {
    amountPaid: number;
    additionalPayment: number;
    paymentOption: "full" | "deposit";
    depositAvailable: boolean;
    newDeposit: number;
    fullOutstanding: number;
    paymentType: string;
  },
) {
  const channelToken = details.host.line_channel_access_token;
  const lineUserId = details.host.line_user_id;

  if (!channelToken || !lineUserId) {
    return { success: false, error: "Host LINE credentials not configured" };
  }

  try {
    const messageText = buildDateChangeMessage(
      details, oldCheckIn, oldCheckOut, newCheckIn, newCheckOut,
      priceDifference, newTotalPrice, newRoomName, paymentInfo,
    );

    const response = await fetch("https://api.line.me/v2/bot/message/push", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${channelToken}`,
      },
      body: JSON.stringify({
        to: lineUserId,
        messages: [{ type: "text", text: messageText }],
      }),
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) {
      const errorData = await response.json();
      console.error("LINE date change notification error:", errorData);
      return { success: false, error: errorData };
    }

    return { success: true };
  } catch (error) {
    console.error("LINE date change notification error:", error);
    return { success: false, error };
  }
}

// ============================================================
// DATE CHANGE — Email to Guest (approved/rejected)
// ============================================================
export async function sendDateChangeEmailToGuest(
  details: BookingDetails,
  status: "approved" | "rejected",
  oldCheckIn: string,
  oldCheckOut: string,
  newCheckIn: string,
  newCheckOut: string,
  newTotalPrice: number,
  locale: string = "th",
  rejectReason?: string,
  roomChangeInfo?: { oldRoomName: string; newRoomName: string },
  roomName?: string,
  paymentInfo?: {
    oldTotalPrice: number;
    priceDifference: number;
    amountPaid: number;
    additionalPayment: number;
    newAmountPaid: number;
    remainingBalance: number;
  },
) {
  return sendEmail("Date change", details.booking.guest_email, async () => {
    const stay = await guestStay({ ...details, room: roomName ? { name: roomName } : details.room }, locale);
    const [house] = stay.houses;

    if (status === "rejected") {
      const kept = { ...stay, houses: [{ ...house, checkIn: oldCheckIn, checkOut: oldCheckOut, nights: bookingNights(oldCheckIn, oldCheckOut) }] };
      return {
        subject: stay.isTh ? `ปฏิเสธการเปลี่ยนวันเข้าพัก – ${stay.name}` : `Date Change Rejected – ${stay.name}`,
        html: notMovedEmail(kept, { checkIn: newCheckIn, checkOut: newCheckOut }, rejectReason),
      };
    }

    let houses = roomChangeInfo;
    if (locale === "en" && roomChangeInfo) {
      const extra = await localizeStrings(
        `email:room-change:${details.homestay.id}`,
        { oldRoom: roomChangeInfo.oldRoomName, newRoom: roomChangeInfo.newRoomName },
        "en" as SupportedLocale,
      );
      houses = {
        oldRoomName: extra.oldRoom ?? roomChangeInfo.oldRoomName,
        newRoomName: extra.newRoom ?? roomChangeInfo.newRoomName,
      };
    }
    const moved: GuestEmailStay = {
      ...stay,
      houses: [
        {
          ...house,
          name: houses?.newRoomName ?? house.name,
          checkIn: newCheckIn,
          checkOut: newCheckOut,
          nights: bookingNights(newCheckIn, newCheckOut),
        },
      ],
      total: newTotalPrice,
      // newAmountPaid is capped at the new total: a guest who moved to cheaper dates has still paid what they paid.
      paid: Math.max(paymentInfo?.newAmountPaid ?? 0, paymentInfo?.amountPaid ?? 0),
    };
    return {
      subject: stay.isTh ? `อนุมัติเปลี่ยนวันเข้าพักแล้ว – ${stay.name}` : `Date Change Approved – ${stay.name}`,
      html: movedEmail(moved, {
        oldCheckIn,
        oldCheckOut,
        oldHouse: houses?.oldRoomName,
        oldTotal: paymentInfo?.oldTotalPrice,
        extraPaid: Math.max(0, (paymentInfo?.newAmountPaid ?? 0) - (paymentInfo?.amountPaid ?? 0)),
        hasPayment: !!paymentInfo,
      }),
    };
  });
}

// ============================================================
// RECOMMENDER PROMO USAGE NOTIFICATION (SMS only — recommenders
// only have a phone field on the promo_codes table for v1)
// ============================================================
export async function sendRecommenderPromoUsedNotification(args: {
  promo: PromoCode;
  bookingId: string;
  guestName: string;
  discountAmount: number;
  commissionAmount: number;
}, locale: string = "th"): Promise<{ success: boolean; skipped?: boolean }> {
  const { promo, guestName, commissionAmount } = args;
  if (!promo.recommender_phone || commissionAmount <= 0) {
    return { success: true, skipped: true };
  }

  const isTh = locale !== "en";
  const guestShort = guestName.slice(0, 18);
  const message = isTh
    ? `รหัส ${promo.code} ถูกใช้โดย ${guestShort} คอมมิชชั่น ฿${commissionAmount.toLocaleString()} เจ้าของที่พักจะติดต่อโอนให้`
    : `Code ${promo.code} used by ${guestShort}. Commission ฿${commissionAmount.toLocaleString()}. Host will pay out shortly.`;

  return sendSms(promo.recommender_phone, truncateForSms(message, 140));
}

// ============================================================
// MULTI-ROOM GROUP NOTIFICATIONS
// One combined host message + one combined guest email for a cart of
// N rooms (a booking_groups parent + N member bookings rows).
// ============================================================

export interface GroupBookingDetails {
  group: BookingGroup;
  homestay: Homestay;
  host: Host;
  items: { booking: Booking; room?: Room }[];
}

function groupNights(b: Booking): number {
  return Math.round((new Date(b.check_out).getTime() - new Date(b.check_in).getTime()) / 86400000);
}

/** LINE message for a multi-room cart — clone of buildNewBookingMessage, looping rooms. */
export function buildGroupBookingMessage(
  details: GroupBookingDetails,
  type: HostNotificationType = "confirmed",
): string {
  const { group, homestay, items } = details;

  const header = type === "confirmed"
    ? `🎉 การจองใหม่ (${items.length} หลัง) — ยืนยันแล้ว!`
    : type === "quick"
      ? `🕒 จองด่วน (${items.length} หลัง) — รอตรวจสลิป`
      : `⚠️ การจองใหม่ (${items.length} หลัง) — รอตรวจสอบ`;

  const paymentStatus = type === "confirmed"
    ? `✅ ชำระเงินแล้ว (ยืนยันอัตโนมัติ)`
    : type === "quick"
      ? `⏳ ยังไม่มีสลิปในระบบ — ตรวจยอดและสลิปในแชท Messenger แล้วกดยืนยันใน Dashboard`
      : `❌ ยืนยันสลิปไม่สำเร็จ — กรุณาตรวจสอบใน Dashboard`;

  // The amount the guest was asked to transfer, not one that has been checked.
  const paidLabel = type === "quick" ? "ยอดที่ต้องโอน" : "ยอดที่ชำระ";

  const roomLines = items
    .map((it, idx) => {
      const b = it.booking;
      const nights = groupNights(b);
      const guestsLabel = b.guest_pricing_label ? ` (${b.guest_pricing_label})` : "";
      const opts = Array.isArray(b.selected_options) && (b.selected_options as { name: string; price: number }[]).length > 0
        ? `\n      🔧 ${(b.selected_options as { name: string; price: number }[]).map((o) => `${o.name} (+฿${o.price.toLocaleString()})`).join(", ")}`
        : "";
      // The house's own price: total_price carries its share of the cart promo,
      // which the ส่วนลด line below takes off once.
      return `   ${idx + 1}) ${it.room?.name || "Standard"} · ${formatBookingDate(b.check_in, "th")} → ${formatBookingDate(b.check_out, "th")} · ${nights} คืน · ${b.num_guests} ท่าน${guestsLabel} · ฿${(b.total_price + b.discount_amount).toLocaleString()}${opts}`;
    })
    .join("\n");

  const depositLines = group.payment_type === "deposit"
    ? [
        `   💳 ${paidLabel}: ฿${(group.amount_paid || 0).toLocaleString()} (มัดจำ)`,
        `   ⏳ ยอดค้าง: ฿${(group.total_price - (group.amount_paid || 0)).toLocaleString()} (ชำระเมื่อเข้าพัก)`,
      ]
    : type === "quick"
      ? [`   💳 ยอดที่ต้องโอน: ฿${group.total_price.toLocaleString()}`]
      : [];

  return [
    header,
    `━━━━━━━━━━━━━━━━`,
    ``,
    `🏠 โฮมสเตย์: ${homestay.name}`,
    `🔖 Booking Group: ${group.id.slice(0, 8)}...`,
    ``,
    `👤 ข้อมูลผู้จอง`,
    `   ชื่อ: ${group.guest_name}`,
    `   อีเมล: ${group.guest_email}`,
    `   โทร: ${group.guest_phone}`,
    ...(group.guest_province ? [`   จังหวัด: ${getProvinceLabel(group.guest_province, "th")}`] : []),
    ``,
    `📋 บ้านพักที่จอง (${items.length})`,
    roomLines,
    ``,
    `💰 การชำระเงิน`,
    ...(group.discount_amount > 0 ? [`   ส่วนลด: −฿${group.discount_amount.toLocaleString()}`] : []),
    `   ยอดรวมทั้งหมด: ฿${group.total_price.toLocaleString()}`,
    `   (ชำระเป็นสลิปเดียว)`,
    ...depositLines,
    `   ${paymentStatus}`,
    ``,
    `━━━━━━━━━━━━━━━━`,
    `📍 ${homestay.location}`,
  ].join("\n");
}

/** Host SMS for a cart — short: room count, combined total. Clone of sendHostSmsNotification. */
export async function sendGroupHostSmsNotification(
  details: GroupBookingDetails,
  type: HostNotificationType = "confirmed",
): Promise<{ success: boolean; error?: unknown }> {
  const phone = details.host.phone;
  if (!phone) {
    return { success: false, error: "Host phone not set" };
  }

  const { group, items } = details;
  const first = items[0]?.booking;
  const nights = first ? groupNights(first) : 0;
  const guest = group.guest_name.slice(0, 15);
  const status = type === "confirmed" ? "ยืนยันแล้ว" : type === "quick" ? "รอตรวจสลิป" : "รอตรวจสอบ";
  // The quick marker leads: truncateForSms cuts the END.
  const label = type === "quick" ? "จองด่วน" : "จองใหม่";
  const isDeposit = group.payment_type === "deposit";
  const priceLabel = isDeposit
    ? `มัดจำ ฿${(group.amount_paid || 0).toLocaleString()}`
    : `รวม ฿${group.total_price.toLocaleString()}`;

  const message = truncateForSms(
    `${label} ${guest} ${items.length} หลัง ${first ? formatSmsDate(first.check_in) : ""} ${nights}คืน ${priceLabel} ${status}`,
  );

  return sendSms(phone, message);
}

/** Host LINE push for a cart. Clone of sendHostLineNotification using the group builder. */
export async function sendGroupHostLineNotification(
  details: GroupBookingDetails,
  type: HostNotificationType = "confirmed",
): Promise<{ success: boolean; error?: unknown }> {
  const channelToken = details.host.line_channel_access_token;
  const lineUserId = details.host.line_user_id;

  if (!channelToken || !lineUserId) {
    return { success: false, error: "Host LINE credentials not configured" };
  }

  try {
    const messageText = buildGroupBookingMessage(details, type);
    const response = await fetch("https://api.line.me/v2/bot/message/push", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${channelToken}`,
      },
      body: JSON.stringify({
        to: lineUserId,
        messages: [{ type: "text", text: messageText }],
      }),
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      console.error("LINE API error (group):", errorData);
      return { success: false, error: errorData };
    }
    return { success: true };
  } catch (error) {
    console.error("LINE send error (group):", error);
    return { success: false, error };
  }
}

/**
 * Dispatch a combined host notification for a cart (SMS/LINE preferred, email fallback).
 * Mirrors dispatchHostNotification but typed for GroupBookingDetails.
 */
export async function dispatchGroupHostNotification(
  details: GroupBookingDetails,
  sendSmsFn: () => Promise<{ success: boolean; error?: unknown }>,
  sendLineFn: () => Promise<{ success: boolean; error?: unknown }>,
  emailSubject: string,
  buildEmailText: () => string,
  buildEmailHtml: () => string,
): Promise<void> {
  const preference = details.host.notification_preference || "sms";
  const primaryFn = preference === "line" ? sendLineFn : sendSmsFn;
  const result = await withRetry(primaryFn, 3);
  if (!result.success) {
    const emailResult = await sendHostFallbackEmail(details.host.email, emailSubject, buildEmailText, buildEmailHtml);
    if (!emailResult.success) {
      console.error("[Notification] Group email fallback also failed");
      await alertHostUnreachable({ host: details.host, about: emailSubject, bookingId: details.items[0]?.booking.id });
    }
  }
}

interface LocalizedGroupRoom {
  name: string | null;
  options: EmailOption[];
}

async function localizeGroupEmailContent(
  homestay: Homestay,
  items: GroupBookingDetails["items"],
  locale: string,
): Promise<{ homestayName: string; homestayLocation: string; rooms: LocalizedGroupRoom[] }> {
  const rawRooms: LocalizedGroupRoom[] = items.map((it) => ({
    name: it.room?.name ?? null,
    options: optionsOf(it.booking),
  }));

  if (locale !== "en") {
    return { homestayName: homestay.name, homestayLocation: homestay.location, rooms: rawRooms };
  }

  const strings: Record<string, string | null> = {
    homestayName: homestay.name,
    homestayLocation: homestay.location,
  };
  rawRooms.forEach((r, i) => {
    strings[`room_${i}`] = r.name;
    r.options.forEach((o, j) => {
      strings[`room_${i}_opt_${j}`] = o.name;
    });
  });

  const translated = await localizeStrings(`email:homestay:${homestay.id}`, strings, "en" as SupportedLocale);

  return {
    homestayName: translated.homestayName ?? homestay.name,
    homestayLocation: translated.homestayLocation ?? homestay.location,
    rooms: rawRooms.map((r, i) => ({
      name: translated[`room_${i}`] ?? r.name,
      options: r.options.map((o, j) => ({ ...o, name: translated[`room_${i}_opt_${j}`] ?? o.name })),
    })),
  };
}

async function guestCart({ group, homestay, host, items }: GroupBookingDetails, locale: string): Promise<GuestEmailStay> {
  // From the house rows, not the group row: pay-balance settles one house and
  // never updates booking_groups, so a later cancel email would show old amounts.
  const money = cartMoney(items.map((it) => it.booking));
  const localized = await localizeGroupEmailContent(homestay, items, locale);
  return {
    isTh: locale === "th",
    homestay,
    name: localized.homestayName,
    location: localized.homestayLocation,
    hostPhone: host.phone,
    guestName: group.guest_name,
    code: bookingCode(group.id),
    houses: items.map((it, i) => emailHouse(it.booking, localized.rooms[i].name, localized.rooms[i].options)),
    total: money.total,
    discount: money.discount,
    paid: money.paid,
  };
}

/**
 * Guest email for a cart: a line per house and one combined total. Sent pending or
 * confirmed at checkout, and confirmed or cancelled when the host reviews it.
 */
export async function sendGroupBookingConfirmationEmail(
  details: GroupBookingDetails,
  locale: string = "th",
  type: "confirmed" | "pending" | "cancelled" = "confirmed",
  reason?: string,
) {
  return sendEmail("Cart", details.group.guest_email, async () => {
    const stay = await guestCart(details, locale);
    const n = details.items.length;
    if (type === "confirmed") {
      return {
        subject: stay.isTh ? `การจองของคุณได้รับการยืนยันแล้ว (${n} หลัง) – ${stay.name}` : `Your Booking Has Been Confirmed (${n} houses) – ${stay.name}`,
        html: confirmedEmail(stay),
      };
    }
    if (type === "cancelled") {
      return {
        subject: stay.isTh ? `การจองถูกยกเลิก (${n} หลัง) – ${stay.name}` : `Booking Cancelled (${n} houses) – ${stay.name}`,
        html: cancelledEmail(stay, reason),
      };
    }
    return {
      subject: stay.isTh ? `ได้รับการจองแล้ว — รอการตรวจสอบ — ${stay.name}` : `Booking Received — Pending Review — ${stay.name}`,
      html: checkingEmail(stay),
    };
  });
}

// ============================================================
// GUEST QUICK BOOKING EMAIL
// ============================================================
//
// Sent instead of the confirmed/pending emails when a guest quick booking is
// created (lib/quick-booking.ts).

const quickSubject = (stay: GuestEmailStay) =>
  stay.isTh ? `ได้รับการจองแล้ว — รอเจ้าของที่พักยืนยัน — ${stay.name}` : `Booking Received — Awaiting Host Confirmation — ${stay.name}`;

/** Guest email for a one-house quick booking. */
export async function sendQuickBookingEmail(details: BookingDetails, locale: string = "th") {
  return sendEmail("Quick booking", details.booking.guest_email, async () => {
    const stay = await guestStay(details, locale);
    const toTransfer = details.booking.payment_type === "deposit" ? stay.paid : stay.total;
    return { subject: quickSubject(stay), html: quickEmail(stay, toTransfer) };
  });
}

/** Guest email for a quick booking of several houses at once. */
export async function sendGroupQuickBookingEmail(details: GroupBookingDetails, locale: string = "th") {
  return sendEmail("Quick cart", details.group.guest_email, async () => {
    const stay = await guestCart(details, locale);
    const { deposit } = cartMoney(details.items.map((it) => it.booking));
    return { subject: quickSubject(stay), html: quickEmail(stay, deposit ? stay.paid : stay.total) };
  });
}
