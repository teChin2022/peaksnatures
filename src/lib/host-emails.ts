import {
  HOST_PALETTE,
  baht,
  emailParts,
  emailWords,
  escapeHtml,
  houseRows,
  nightsText,
  nowrap,
  phoneLabel,
  sameStay,
  stayRange,
  telHref,
  totalRows,
  weekdayDate,
  type EmailHouse,
  type EmailRow,
} from "@/lib/email-layout";
import { SITE_URL } from "@/lib/seo";

/**
 * The HTML of every host email. Thai, like the SMS and LINE texts they stand in
 * for; the login emails follow the visitor's language. lib/notifications.ts and
 * the login routes send them.
 */

const E = emailParts(HOST_PALETTE);
const L = emailWords(true);
const SUPPORT = "mailto:support@peaksnature.com";
const FOOT = `<strong>Peaksnature</strong><br>${E.link("support@peaksnature.com", SUPPORT)}`;
/** Booking and billing emails go out only after SMS or LINE failed, and the host should know. */
const FALLBACK = "คุณได้รับอีเมลนี้เพราะส่ง SMS หรือ LINE ถึงคุณไม่สำเร็จ ตรวจเบอร์โทรและ LINE ได้ที่หน้าโปรไฟล์<br><br>";

const page = (preview: string, body: string, { fallback = false, lang = "th" as "th" | "en" } = {}) =>
  E.frame({ lang, name: "Peaksnature", preview, body, foot: (fallback ? FALLBACK : "") + FOOT });
const english = (html: string) => E.small(html);

// ------------------------------------------------------------
// Bookings
// ------------------------------------------------------------

/** One booking or a cart, as the host reads it. Plain text: the builders escape it. */
export interface HostEmailBooking {
  /** Opens the booking in the dashboard; a cart opens from any of its houses. */
  bookingId: string | undefined;
  code: string;
  guestName: string;
  guestPhone: string;
  guestEmail: string;
  houses: EmailHouse[];
  total: number;
  discount: number;
  /** What the guest transferred, or was asked to transfer, so far. */
  paid: number;
  isDeposit: boolean;
}

const who = (b: HostEmailBooking) => `คุณ${escapeHtml(b.guestName)}`;
const what = (b: HostEmailBooking) => (b.houses.length === 1 ? escapeHtml(b.houses[0].name) : `${b.houses.length} หลัง`);
const firstStay = (b: HostEmailBooking) => stayRange(b.houses[0].checkIn, b.houses[0].checkOut, true);
const dates = (b: HostEmailBooking) =>
  sameStay(b.houses)
    ? E.tiles([L.checkIn, weekdayDate(b.houses[0].checkIn, true)], [L.checkOut, weekdayDate(b.houses[0].checkOut, true)])
    : "";

const actions = (b: HostEmailBooking, label: string) =>
  E.button(label, `${SITE_URL}/dashboard/bookings${b.bookingId ? `?booking=${encodeURIComponent(b.bookingId)}` : ""}`) +
  E.button("โทรหาแขก", telHref(b.guestPhone), { top: 10, outline: true });

function details(b: HostEmailBooking, money: EmailRow[]): string {
  const code: EmailRow = [L.code, escapeHtml(b.code)];
  const houses = houseRows(b.houses, true);
  return (
    E.rule +
    E.rows([
      [
        "ผู้จอง",
        who(b),
        { sub: `${E.link(phoneLabel(b.guestPhone), telHref(b.guestPhone))}<br>${E.link(escapeHtml(b.guestEmail), `mailto:${escapeHtml(b.guestEmail)}`)}` },
      ],
      ...(b.houses.length === 1 ? [...houses, code] : [code, ...houses]),
      ...totalRows(b.total, b.discount, true),
      ...money,
    ])
  );
}

const collectRow = (due: number): EmailRow[] => (due > 0 ? [["เก็บเงินวันเข้าพัก", baht(due), { due: true }]] : []);

/** `confirmed`: the slip passed. `flagged`: it did not. `quick`: no slip was sent, it is in the chat. */
export function newBookingHostEmail(b: HostEmailBooking, type: "confirmed" | "flagged" | "quick"): string {
  const due = Math.max(0, b.total - b.paid);
  if (type === "confirmed") {
    return page(
      [who(b), what(b), firstStay(b), ...(due > 0 ? [`เก็บเงินวันเข้าพัก ${baht(due)}`] : [])].join(" · "),
      E.h1("การจองใหม่ ยืนยันแล้ว") +
        E.p(`${who(b)} จอง${b.houses.length > 1 ? " " : ""}${what(b)} ${nowrap(b.isDeposit ? "และชำระมัดจำแล้ว" : "และชำระเงินแล้ว")}`) +
        dates(b) +
        actions(b, "เปิดการจองนี้") +
        details(b, [[b.isDeposit ? "มัดจำที่ชำระแล้ว" : L.paid, baht(b.paid)], ...collectRow(due)]),
      { fallback: true },
    );
  }
  return page(
    `ตรวจสลิปของ${who(b)} แล้วยืนยันการจอง`,
    E.h1("การจองใหม่ รอคุณตรวจสลิป") +
      E.note(
        type === "quick"
          ? "แขกส่งสลิปให้คุณทางแชท Messenger ไม่มีสลิปในระบบ ตรวจว่ามียอดเข้าบัญชีแล้วก่อนกดยืนยัน"
          : "ระบบตรวจสลิปนี้อัตโนมัติไม่ได้ ตรวจว่ามียอดเข้าบัญชีแล้วก่อนกดยืนยัน",
        true,
      ) +
      dates(b) +
      actions(b, "ตรวจสลิปและยืนยัน") +
      details(b, [[b.isDeposit ? "มัดจำที่ต้องตรวจ" : "ยอดที่ต้องตรวจ", baht(b.paid), { strong: true }], ...collectRow(due)]),
    { fallback: true },
  );
}

export function cancelledHostEmail(b: HostEmailBooking, reason?: string): string {
  return page(
    `${who(b)} · ${what(b)} · ${firstStay(b)} เปิดให้จองอีกครั้งแล้ว`,
    E.h1("แขกยกเลิกการจอง") +
      E.p(`${who(b)} ยกเลิก${what(b)} วันเหล่านี้เปิดให้จองอีกครั้งแล้ว`) +
      dates(b) +
      (reason ? E.note(`<strong>${L.reason}</strong><br>${escapeHtml(reason)}`) : "") +
      actions(b, "เปิดการจองนี้") +
      details(b, [
        [b.isDeposit ? "แขกชำระแล้ว (มัดจำ)" : "แขกชำระแล้ว", baht(b.paid)],
        ...(b.paid > 0 ? [["ยอดคืน", baht(b.paid), { due: true }] as EmailRow] : []),
      ]),
    { fallback: true },
  );
}

/** What the guest asks for. The booking itself keeps its old dates, house and total until the host answers. */
export interface HostEmailMove {
  checkIn: string;
  checkOut: string;
  /** Only when the guest also asks for another house. */
  newHouse?: string;
  newTotal: number;
  /** Transferred with the request. Counts as paid only when its slip was verified, as on approval. */
  extraPaid: number;
  extraVerified: boolean;
}

export function dateChangeHostEmail(b: HostEmailBooking, move: HostEmailMove): string {
  const [house] = b.houses;
  const movedDates = move.checkIn !== house.checkIn || move.checkOut !== house.checkOut;
  const newNights = Math.round((Date.parse(move.checkOut) - Date.parse(move.checkIn)) / 86400000);
  const difference = move.newTotal - b.total;
  const paid = b.paid + (move.extraVerified ? move.extraPaid : 0);
  const range = (from: string, to: string) => stayRange(from, to, true, false);
  const tileNote = (price: number, nights: number) => baht(price) + (newNights === house.nights ? "" : ` · ${nightsText(nights, true)}`);
  const houses = escapeHtml(house.name) + (move.newHouse ? ` เป็น${escapeHtml(move.newHouse)}` : "");
  return page(
    movedDates
      ? `${who(b)} ขอย้ายจาก ${range(house.checkIn, house.checkOut)} เป็น ${stayRange(move.checkIn, move.checkOut, true)}`
      : `${who(b)} ขอเปลี่ยนจาก${houses}`,
    E.h1(!move.newHouse ? "แขกขอเปลี่ยนวันเข้าพัก" : movedDates ? "แขกขอเปลี่ยนบ้านพักและวันเข้าพัก" : "แขกขอเปลี่ยนบ้านพัก") +
      E.p([who(b), houses, ...(newNights === house.nights ? [nightsText(newNights, true)] : [])].join(" · ")) +
      E.tiles(
        ["วันเดิม", range(house.checkIn, house.checkOut), tileNote(b.total, house.nights)],
        ["วันใหม่ที่ขอ", range(move.checkIn, move.checkOut), tileNote(move.newTotal, newNights)],
      ) +
      actions(b, "อนุมัติหรือปฏิเสธ") +
      E.rule +
      E.rows([
        ["ผู้จอง", who(b), { sub: E.link(phoneLabel(b.guestPhone), telHref(b.guestPhone)) }],
        [L.code, escapeHtml(b.code)],
        ["ส่วนต่าง", `${difference > 0 ? "+" : difference < 0 ? "−" : ""}${baht(Math.abs(difference))}`, { line: true }],
        ...(move.extraPaid > 0
          ? [
              (move.extraVerified
                ? ["ชำระเพิ่มแล้ว", baht(move.extraPaid), { sub: "สลิปยืนยันแล้ว" }]
                : ["แขกแจ้งว่าโอนเพิ่ม", baht(move.extraPaid), { sub: "ระบบตรวจสลิปไม่ได้ ตรวจยอดเข้าบัญชีก่อนอนุมัติ" }]) as EmailRow,
            ]
          : []),
        ["ชำระแล้วทั้งหมด", baht(paid)],
        ...collectRow(move.newTotal - paid),
      ]),
    { fallback: true },
  );
}

// ------------------------------------------------------------
// Plan, wallet and AI notices
// ------------------------------------------------------------

/** What a plan, wallet or AI notice asks the host to do: the button's words and where it goes. */
const NOTICE_ACTIONS = {
  topUp: ["เติมเงิน", "/dashboard/wallet?topup=1"],
  choosePlan: ["เลือกแพลน", "/dashboard/billing"],
  payInvoice: ["ชำระใบแจ้งหนี้", "/dashboard/wallet?tab=invoices"],
  openAi: ["เปิดผู้ช่วย AI", "/dashboard/ai-admin"],
} as const;
export type HostNoticeAction = keyof typeof NOTICE_ACTIONS;

export function noticeHostEmail(title: string, text: string, action: HostNoticeAction): string {
  const [label, path] = NOTICE_ACTIONS[action];
  return page(escapeHtml(text), E.h1(escapeHtml(title)) + E.p(escapeHtml(text)) + E.button(label, SITE_URL + path), { fallback: true });
}

// ------------------------------------------------------------
// Login
// ------------------------------------------------------------

export function loginCodeEmail(code: string, lang: "th" | "en"): string {
  const t = (th: string, en: string) => (lang === "th" ? th : en);
  return page(
    t("ใช้ได้ 5 นาที อย่าบอกรหัสนี้กับใคร", "Valid for 5 minutes. Don't share it with anyone."),
    E.h1(t("รหัสเข้าสู่ระบบ", "Your login code")) +
      E.code(code) +
      E.p(t("ใช้ได้ <strong>5 นาที</strong> อย่าบอกรหัสนี้กับใคร", "Valid for <strong>5 minutes</strong>. Don't share it with anyone."), { top: 16 }) +
      E.small(t("หากคุณไม่ได้ขอรหัสนี้ ไม่ต้องทำอะไร", "If you didn't request this code, you can ignore this email.")),
    { lang },
  );
}

export function loginLinkEmail(href: string, lang: "th" | "en"): string {
  const t = (th: string, en: string) => (lang === "th" ? th : en);
  return page(
    t("กดเพื่อเข้าสู่ระบบ ใช้ได้ 24 ชั่วโมง", "Tap to sign in. Valid for 24 hours."),
    E.h1(t("เข้าสู่ระบบ Peaksnature", "Sign in to Peaksnature")) +
      E.button(t("เข้าสู่ระบบ", "Sign in"), href) +
      E.p(
        t("ลิงก์นี้ใช้ได้ <strong>24 ชั่วโมง</strong> อย่าส่งต่อให้ใคร", "This link is valid for <strong>24 hours</strong>. Don't forward it to anyone."),
        { top: 16 },
      ) +
      E.small(t("หากคุณไม่ได้ขอลิงก์นี้ ไม่ต้องทำอะไร", "If you didn't request this link, you can ignore this email.")),
    { lang },
  );
}

// ------------------------------------------------------------
// Accounts
// ------------------------------------------------------------

export function hostApprovedEmail(hostName: string): string {
  return page(
    "เข้าสู่ระบบและเริ่มจัดการโฮมสเตย์ของคุณได้เลย",
    E.h1("บัญชีของคุณได้รับอนุมัติแล้ว") +
      E.p(`คุณ${escapeHtml(hostName)} เข้าสู่ระบบและเริ่มจัดการโฮมสเตย์ของคุณได้เลย`) +
      english("Your host account is approved. You can now log in and set up your homestay.") +
      E.button("เข้าสู่ระบบ / Log in", `${SITE_URL}/login`),
  );
}

export function hostDeclinedEmail(hostName: string): string {
  return page(
    "บัญชีโฮสต์ยังไม่ผ่านการอนุมัติในครั้งนี้",
    E.h1("ผลการสมัครบัญชีโฮสต์") +
      E.p(`คุณ${escapeHtml(hostName)} ขออภัย บัญชีโฮสต์ของคุณไม่ผ่านการอนุมัติในครั้งนี้ หากมีข้อสงสัย ${nowrap("ติดต่อทีมงานได้")}`) +
      english("Your host application was not approved this time. If you have questions, please contact our team.") +
      E.button("ติดต่อทีมงาน / Contact us", SUPPORT, { outline: true }),
  );
}

export type StaffAccountAction = "added" | "password_reset" | "removed";

const STAFF_COPY: Record<StaffAccountAction, { title: string; text: string; preview: string; undo: string; en: string }> = {
  added: {
    title: "เพิ่มบัญชีทีมงานแล้ว",
    text: "บัญชีนี้เข้าแดชบอร์ดของคุณได้",
    preview: "เข้าแดชบอร์ดของคุณได้แล้ว",
    undo: "ลบบัญชีนี้ในหน้าทีมงาน แล้วเปลี่ยนรหัสผ่านในหน้าโปรไฟล์ทันที",
    en: "A staff login that can use your dashboard was added. If this wasn't you, remove it on the Team page and change your password.",
  },
  password_reset: {
    title: "ตั้งรหัสผ่านใหม่ให้บัญชีทีมงานแล้ว",
    text: "บัญชีนี้ต้องใช้รหัสผ่านใหม่เพื่อเข้าแดชบอร์ดของคุณ",
    preview: "มีรหัสผ่านใหม่แล้ว",
    undo: "ลบบัญชีนี้ในหน้าทีมงาน แล้วเปลี่ยนรหัสผ่านในหน้าโปรไฟล์ทันที",
    en: "A staff login's password was reset. If this wasn't you, remove it on the Team page and change your password.",
  },
  removed: {
    title: "ลบบัญชีทีมงานแล้ว",
    text: "บัญชีนี้เข้าแดชบอร์ดของคุณไม่ได้แล้ว",
    preview: "เข้าแดชบอร์ดของคุณไม่ได้แล้ว",
    // The login is already gone, so only the owner's own password is left to change.
    undo: "เปลี่ยนรหัสผ่านในหน้าโปรไฟล์ทันที",
    en: "A staff login was removed and can no longer use your dashboard. If this wasn't you, change your password.",
  },
};

export function staffAccountEmail(info: { staffName: string; staffEmail: string; action: StaffAccountAction }): string {
  const copy = STAFF_COPY[info.action];
  const name = escapeHtml(info.staffName);
  const email = escapeHtml(info.staffEmail);
  return page(
    `${name} (${email}) ${copy.preview}`,
    E.h1(copy.title) +
      E.p(copy.text) +
      E.rows([
        ["ชื่อ", name],
        ["อีเมล", email],
      ]) +
      E.note(`<strong>ไม่ใช่คุณ?</strong> ${copy.undo}`, true) +
      english(copy.en) +
      E.button("เปิดหน้าทีมงาน", `${SITE_URL}/dashboard/team`),
  );
}
