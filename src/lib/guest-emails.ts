import {
  GUEST_PALETTE,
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
  stayText,
  telHref,
  totalRows,
  weekdayDate,
  type EmailHouse,
  type EmailRow,
} from "@/lib/email-layout";
import { fmtDateStr } from "@/lib/format-date";
import { directionsUrl } from "@/lib/map-links";
import { hostContactLink } from "@/lib/quick-booking";
import { SITE_URL } from "@/lib/seo";
import type { Homestay } from "@/types/database";

/** The HTML of every guest booking email. lib/notifications.ts reads the data, picks one and sends it. */

const E = emailParts(GUEST_PALETTE);

/** One booking, or a cart of several houses paid as one. Plain text: the builders escape it. */
export interface GuestEmailStay {
  isTh: boolean;
  homestay: Pick<Homestay, "slug" | "location" | "map_embed_url" | "hero_image_url" | "check_in_time" | "check_out_time" | "facebook_url">;
  /** The homestay's name and address in the guest's language. */
  name: string;
  location: string;
  hostPhone: string | null;
  guestName: string;
  code: string;
  houses: EmailHouse[];
  total: number;
  discount: number;
  /** What the guest has transferred; not yet checked while the booking is pending. */
  paid: number;
}

/**
 * A page of the homestay's own booking site. A plain URL with nothing about the
 * booking in it: those pages ask the guest for phone and email themselves and
 * keep them out of URLs on purpose (api/bookings/search).
 */
const siteLink = (s: GuestEmailStay, path = "") => escapeHtml(`${SITE_URL}/${encodeURIComponent(s.homestay.slug)}${path}`);

const textOf = (s: GuestEmailStay) => (th: string, en: string) => (s.isTh ? th : en);
/** "คุณนภา ใจดี" / "Anna Berg". */
const guest = (s: GuestEmailStay) => escapeHtml(s.isTh ? `คุณ${s.guestName}` : s.guestName);
const joined = (...parts: (string | false)[]) => parts.filter(Boolean).join(" · ");
const callLabel = (s: GuestEmailStay) => (s.isTh ? "โทรหาที่พัก" : "Call the host");
const hostPhone = (s: GuestEmailStay) => s.hostPhone?.trim() || null;

function page(s: GuestEmailStay, preview: string, body: string, withPhoto = false): string {
  const t = textOf(s);
  const phone = hostPhone(s);
  const photo = s.homestay.hero_image_url;
  return E.frame({
    lang: s.isTh ? "th" : "en",
    name: escapeHtml(s.name),
    preview,
    photo: withPhoto && photo?.startsWith("https://") ? escapeHtml(photo) : null,
    body,
    foot: [
      `<strong>${escapeHtml(s.name)}</strong>`,
      escapeHtml(s.location),
      ...(phone ? [`${t("โทร", "Phone")} ${E.link(phoneLabel(phone), telHref(phone))}`] : []),
      t("ระบบจองโดย Peaksnature", "Booking system by Peaksnature"),
    ].join("<br>"),
  });
}

/** Check-in and check-out side by side. Nothing when the houses have different dates: each house then shows its own. */
function dateTiles(s: GuestEmailStay, top?: number): string {
  if (!sameStay(s.houses)) return "";
  const t = textOf(s);
  const L = emailWords(s.isTh);
  const { checkIn, checkOut } = s.houses[0];
  // The English date with its year wraps in a tile; the preview line carries the year.
  const day = (date: string) => (s.isTh ? weekdayDate(date, true) : fmtDateStr(date, "EEE, MMM d", "en"));
  const from = escapeHtml(s.homestay.check_in_time);
  const by = escapeHtml(s.homestay.check_out_time);
  return E.tiles(
    [L.checkIn, day(checkIn), from && t(`ตั้งแต่ ${from} น.`, `from ${from}`)],
    [L.checkOut, day(checkOut), by && t(`ก่อน ${by} น.`, `before ${by}`)],
    top,
  );
}

/** Check-in first, then the way there and the host's phone. */
function arriveButtons(s: GuestEmailStay): string {
  const t = textOf(s);
  const directions = directionsUrl(s.homestay.map_embed_url, s.homestay.location);
  const phone = hostPhone(s);
  return (
    E.button(t("เช็คอิน / เช็คเอาท์", "Check-in / Check-out"), siteLink(s, "/check-in-out")) +
    E.buttonRow([
      ...(directions ? [[t("เส้นทาง", "Directions"), escapeHtml(directions)] as [string, string]] : []),
      ...(phone ? [[callLabel(s), telHref(phone)] as [string, string]] : []),
    ])
  );
}

function callButton(s: GuestEmailStay, options: { top?: number; outline?: boolean } = { outline: true }): string {
  const phone = hostPhone(s);
  return phone ? E.button(callLabel(s), telHref(phone), options) : "";
}

const dueOf = (s: GuestEmailStay, paid = s.paid) => Math.max(0, s.total - paid);

function dueRow(s: GuestEmailStay, due: number): EmailRow[] {
  return due > 0 ? [[emailWords(s.isTh).due, baht(due), { due: true }]] : [];
}

/** The booking code, the houses and the money. */
function bookingRows(s: GuestEmailStay, money: EmailRow[]): string {
  return E.rule + E.rows([[emailWords(s.isTh).code, escapeHtml(s.code)], ...houseRows(s.houses, s.isTh), ...totalRows(s.total, s.discount, s.isTh), ...money]);
}

const reasonNote = (s: GuestEmailStay, reason?: string) =>
  reason ? E.note(`<strong>${emailWords(s.isTh).reason}</strong><br>${escapeHtml(reason)}`) : "";

const firstCheckIn = (s: GuestEmailStay) => s.houses.map((h) => h.checkIn).sort()[0];

export function confirmedEmail(s: GuestEmailStay): string {
  const t = textOf(s);
  const L = emailWords(s.isTh);
  const count = s.houses.length;
  const arrival = firstCheckIn(s);
  const due = dueOf(s);
  const time = escapeHtml(s.homestay.check_in_time);
  const from = time && t(` ตั้งแต่ ${time} น.`, ` from ${time}`);
  const meet = nowrap(s.isTh ? `วัน${fmtDateStr(arrival, "EEEEที่ d MMM", "th")}` : fmtDateStr(arrival, "EEEE, MMMM d", "en"));
  return page(
    s,
    joined(
      count > 1 && t(`${count} หลัง`, `${count} houses`),
      t(`เช็คอิน ${weekdayDate(arrival, true)}`, `${count > 1 ? "check-in" : "Check-in"} ${weekdayDate(arrival, false)}`) + (count > 1 ? "" : from),
      due > 0 && t(`ชำระเมื่อเข้าพัก ${baht(due)}`, `${baht(due)} to pay on arrival`),
    ),
    E.h1(
      count > 1
        ? t(`ยืนยันการจองแล้ว ${count} หลัง`, `Your ${count} houses are confirmed`)
        : t("ยืนยันการจองแล้ว", "Your booking is confirmed"),
    ) +
      E.p(t(`${guest(s)} แล้วพบกัน${meet}`, `${guest(s)}, see you on ${meet}.`)) +
      dateTiles(s) +
      arriveButtons(s) +
      E.small(`${t("แผนเปลี่ยน?", "Plans changed?")} ${E.link(t("เปลี่ยนบ้านพัก / วันที่", "Change house or date"), siteLink(s, "/change-booking"))}`, 16) +
      bookingRows(s, [[L.paid, baht(s.paid)], ...dueRow(s, due)]),
    true,
  );
}

/** The slip could not be checked automatically, so the host checks it. */
export function checkingEmail(s: GuestEmailStay): string {
  const t = textOf(s);
  return page(
    s,
    t("เจ้าของที่พักกำลังตรวจสลิปของคุณ ไม่ต้องโอนซ้ำ", "The host is checking your slip. Please don't transfer again."),
    E.h1(t("ได้รับการจองแล้ว รอตรวจสลิป", "We have your booking. Your slip is being checked.")) +
      E.note(
        t(
          'ระบบตรวจสลิปของคุณอัตโนมัติไม่ได้ เจ้าของที่พักจะตรวจเองแล้วส่งอีเมลยืนยันให้ <strong style="white-space:nowrap">ไม่ต้องโอนซ้ำ</strong>',
          "We could not check your slip automatically. The host will check it and send you a confirmation email. <strong>Please don't transfer again.</strong>",
        ),
        true,
      ) +
      dateTiles(s) +
      callButton(s) +
      bookingRows(s, [[t("ยอดที่โอน", "Transferred"), baht(s.paid)], ...dueRow(s, dueOf(s))]),
  );
}

/**
 * A guest quick booking (lib/quick-booking.ts). Nothing has been paid or
 * verified, so it leads with what the guest still has to do: transfer, then send
 * the slip to the host in chat quoting the booking code.
 */
export function quickEmail(s: GuestEmailStay, toTransfer: number): string {
  const t = textOf(s);
  const code = escapeHtml(s.code);
  const phone = hostPhone(s);
  const contact = hostContactLink(s.homestay.facebook_url);
  const call = phone && E.link(phoneLabel(phone), telHref(phone));
  const reach = contact
    ? E.button(
        contact.kind === "messenger"
          ? t("ส่งสลิปทาง Messenger", "Send your slip on Messenger")
          : t("เปิดเพจ Facebook ของเจ้าของที่พัก", "Open the host's Facebook page"),
        escapeHtml(contact.href),
      ) + (call ? E.small(`${t("หรือโทรหาเจ้าของที่พัก", "Or call the host")} ${call}`, 12) : "")
    : callButton(s, {}) ||
      E.p(t("เจ้าของที่พักจะติดต่อกลับทางเบอร์โทรที่คุณให้ไว้", "The host will contact you on the phone number you gave."), { top: 20, size: 15 });
  const steps = s.isTh
    ? ["โอนเงินตามยอดด้านบน (หากยังไม่ได้โอน)", "ส่งสลิปให้เจ้าของที่พัก พร้อมรหัสจองและชื่อของคุณ", "รออีเมลยืนยันหลังเจ้าของที่พักตรวจแล้ว"]
    : ["Transfer the amount above, if you have not already.", "Send the slip to the host with your booking code and name.", "Wait for the confirmation email once the host has checked it."];
  return page(
    s,
    t(`โอน ${baht(toTransfer)} แล้วส่งสลิปพร้อมรหัสจอง ${code}`, `Transfer ${baht(toTransfer)}, then send your slip with code ${code}`),
    E.h1(t("ได้รับการจองแล้ว เหลือส่งสลิป", "We have your booking. Now send your slip.")) +
      E.p(t("การจองจะยืนยันเมื่อเจ้าของที่พักตรวจการโอนเงินของคุณแล้ว", "It is confirmed once the host has checked your transfer.")) +
      E.tiles([t("ยอดที่ต้องโอน", "Amount to transfer"), baht(toTransfer)], [emailWords(s.isTh).code, code]) +
      reach +
      E.h2(t("สิ่งที่ต้องทำต่อไป", "What to do next")) +
      E.steps(steps) +
      dateTiles(s) +
      bookingRows(s, dueRow(s, dueOf(s, toTransfer))),
  );
}

/** The host cancelled or turned down the booking, whether or not it had been confirmed. */
export function cancelledEmail(s: GuestEmailStay, reason?: string): string {
  const t = textOf(s);
  const L = emailWords(s.isTh);
  const phone = hostPhone(s);
  const code = escapeHtml(s.code);
  const [house] = s.houses;
  const arrival = weekdayDate(firstCheckIn(s), s.isTh);
  return page(
    s,
    `${arrival} · ${t("หากโอนเงินแล้ว ติดต่อเจ้าของที่พักเรื่องเงิน", "If you have paid, contact the host about your money")}`,
    E.h1(t("การจองนี้ถูกยกเลิกแล้ว", "This booking was cancelled")) +
      E.p(
        t(
          `${guest(s)} เจ้าของที่พักยกเลิกการจองนี้ ขออภัยในความไม่สะดวก`,
          `${guest(s)}, the host cancelled this booking. We are sorry for the trouble.`,
        ),
      ) +
      reasonNote(s, reason) +
      E.h2(t("หากคุณโอนเงินแล้ว", "If you have already paid")) +
      E.p(
        t(
          `ติดต่อเจ้าของที่พักเรื่องเงินของคุณ พร้อมแจ้ง${nowrap(`รหัสจอง ${code}`)}`,
          `Contact the host about your money and quote booking code ${code}.`,
        ),
        { top: 2, size: 15 },
      ) +
      (phone ? E.button(`${callLabel(s)} ${phoneLabel(phone)}`, telHref(phone), { top: 14 }) : "") +
      E.button(t("จองที่พักอีกครั้ง", "Book another stay"), siteLink(s), { top: phone ? 10 : 14, outline: true }) +
      E.rule +
      E.rows([
        [L.code, code],
        ...(s.houses.length === 1
          ? [[L.house, escapeHtml(house.name), { sub: nightsText(house.nights, s.isTh) }] as EmailRow]
          : houseRows(s.houses, s.isTh)),
        ...(sameStay(s.houses)
          ? ([
              [L.checkIn, weekdayDate(house.checkIn, s.isTh), { line: s.houses.length > 1 }],
              [L.checkOut, weekdayDate(house.checkOut, s.isTh)],
            ] as EmailRow[])
          : []),
        // Nothing to add up for one house; a cart's prices need their discount to match the total.
        ...(s.houses.length === 1 ? [[L.total, baht(s.total)] as EmailRow] : totalRows(s.total, s.discount, s.isTh)),
      ]),
  );
}

/** What the host approved. `s` is the booking as it is now: new dates, new house, new total. */
export interface GuestEmailMove {
  oldCheckIn: string;
  oldCheckOut: string;
  /** Only when the house changed. */
  oldHouse?: string;
  oldTotal?: number;
  /** Paid along with the request and verified. */
  extraPaid: number;
  /** False when the payment figures are unknown, so none are shown. */
  hasPayment: boolean;
}

export function movedEmail(s: GuestEmailStay, move: GuestEmailMove): string {
  const t = textOf(s);
  const L = emailWords(s.isTh);
  const [house] = s.houses;
  const movedDates = move.oldCheckIn !== house.checkIn || move.oldCheckOut !== house.checkOut;
  const due = move.hasPayment ? dueOf(s) : 0;
  const title = !move.oldHouse
    ? t("เปลี่ยนวันเข้าพักให้แล้ว", "Your dates have been changed")
    : movedDates
      ? t("เปลี่ยนบ้านพักและวันเข้าพักให้แล้ว", "Your house and dates have been changed")
      : t("เปลี่ยนบ้านพักให้แล้ว", "Your house has been changed");
  return page(
    s,
    joined(
      movedDates
        ? t(
            `วันใหม่ ${weekdayDate(house.checkIn, true)} ถึง ${weekdayDate(house.checkOut, true)}`,
            `New dates ${weekdayDate(house.checkIn, false)} to ${weekdayDate(house.checkOut, false)}`,
          )
        : `${t("บ้านพักใหม่", "New house")} ${escapeHtml(house.name)}`,
      due > 0 && t(`ชำระเมื่อเข้าพัก ${baht(due)}`, `${baht(due)} to pay on arrival`),
    ),
    E.h1(title) +
      E.p(
        movedDates
          ? t(
              `${guest(s)} เจ้าของที่พักอนุมัติคำขอของคุณแล้ว นี่คือวันใหม่ของคุณ`,
              `${guest(s)}, the host approved your request. These are your new dates.`,
            )
          : t(`${guest(s)} เจ้าของที่พักอนุมัติคำขอของคุณแล้ว`, `${guest(s)}, the host approved your request.`),
      ) +
      dateTiles(s) +
      (movedDates ? E.small(`${t("วันเดิม", "Before")}: <s>${stayRange(move.oldCheckIn, move.oldCheckOut, s.isTh)}</s>`, 10) : "") +
      arriveButtons(s) +
      E.rule +
      E.rows([
        [L.code, escapeHtml(s.code)],
        [
          L.house,
          escapeHtml(house.name),
          { sub: `${move.oldHouse ? `${t("เดิม", "was")} ${escapeHtml(move.oldHouse)}<br>` : ""}${stayText(house, s.isTh)}` },
        ],
        [
          t("ยอดรวมใหม่", "New total"),
          baht(s.total),
          { line: true, sub: move.oldTotal !== undefined && move.oldTotal !== s.total ? `${t("เดิม", "was")} ${baht(move.oldTotal)}` : undefined },
        ],
        ...(move.hasPayment
          ? [
              [
                L.paid,
                baht(s.paid),
                { sub: move.extraPaid > 0 ? t(`รวมที่ชำระเพิ่ม ${baht(move.extraPaid)}`, `with the extra ${baht(move.extraPaid)}`) : undefined },
              ] as EmailRow,
            ]
          : []),
        ...dueRow(s, due),
      ]),
  );
}

/** The host declined the change. `s` is the booking the guest still has. */
export function notMovedEmail(s: GuestEmailStay, asked: { checkIn: string; checkOut: string }, reason?: string): string {
  const t = textOf(s);
  const [house] = s.houses;
  const askedDates = asked.checkIn !== house.checkIn || asked.checkOut !== house.checkOut;
  const range = stayRange(asked.checkIn, asked.checkOut, s.isTh);
  return page(
    s,
    t(`การจองเดิม ${weekdayDate(house.checkIn, true)} ยังอยู่เหมือนเดิม`, `Your booking for ${weekdayDate(house.checkIn, false)} still stands`),
    E.h1(
      askedDates
        ? t(`เปลี่ยนวันไม่ได้ ${nowrap("การจองเดิมยังอยู่")}`, "Your dates could not be changed. Your booking still stands.")
        : t(`เปลี่ยนบ้านพักไม่ได้ ${nowrap("การจองเดิมยังอยู่")}`, "Your house could not be changed. Your booking still stands."),
    ) +
      E.p(
        askedDates
          ? t(`เจ้าของที่พักไม่อนุมัติวันที่ ${range}`, `The host did not approve ${range}.`)
          : t("เจ้าของที่พักไม่อนุมัติการเปลี่ยนบ้านพัก", "The host did not approve the change of house."),
      ) +
      reasonNote(s, reason) +
      E.h2(t("วันเข้าพักของคุณ", "Your stay")) +
      dateTiles(s, 8) +
      E.button(askedDates ? t("เลือกวันอื่น", "Choose other dates") : t("เลือกบ้านพักอื่น", "Choose another house"), siteLink(s, "/change-booking")) +
      callButton(s, { top: 10, outline: true }) +
      E.rule +
      E.rows([
        [emailWords(s.isTh).code, escapeHtml(s.code)],
        [emailWords(s.isTh).house, escapeHtml(house.name), { sub: stayText(house, s.isTh) }],
      ]),
  );
}
