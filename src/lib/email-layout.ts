import { fmtDateStr } from "@/lib/format-date";
import { formatThaiPhone } from "@/lib/format-phone";

/**
 * The frame and parts every guest and host email is built from: tables, inline
 * styles and system fonts only, because mail apps drop the rest. The parts take
 * HTML, so a caller passes anything typed by a person through escapeHtml first.
 */

/**
 * For anything a guest or host typed (names, notes, add-ons, reasons) placed
 * inside email HTML. Subjects and LINE/SMS text are plain and stay unescaped.
 * Null-safe: an absent value renders as nothing.
 */
export function escapeHtml(text: string | null | undefined): string {
  return (text ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

interface Palette {
  bg: string;
  line: string;
  ink: string;
  ink2: string;
  act: string;
  tint: string;
  band: string;
}

/** Mist Ridge, the guest site's colours. */
export const GUEST_PALETTE: Palette = { bg: "#F3F4F1", line: "#D9DDD6", ink: "#17201D", ink2: "#4D5752", act: "#1F3A33", tint: "#E3EAE5", band: "#132622" };
/** Forest, the dashboard's colours. */
export const HOST_PALETTE: Palette = { bg: "#faf8f5", line: "#e0d5c8", ink: "#3a2e27", ink2: "#5f4d40", act: "#2F5D50", tint: "#EEF3F1", band: "#2F5D50" };
const AMBER = { bg: "#FCEFC7", ink: "#7A4D00" };

const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Noto Sans Thai', 'Helvetica Neue', Arial, sans-serif";
const T = 'role="presentation" cellpadding="0" cellspacing="0" border="0"';

/** `due` is the one amount still to pay: amber, and never wrapped. */
export type EmailRow = [label: string, value: string, options?: { line?: boolean; strong?: boolean; due?: boolean; sub?: string; labelSub?: string }];
type Tile = [label: string, value: string, sub?: string];
interface ButtonOptions {
  top?: number;
  outline?: boolean;
}

export const nowrap = (html: string) => `<span style="white-space:nowrap">${html}</span>`;
export const baht = (n: number) => `฿${n.toLocaleString()}`;
export const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "")}`;
export const phoneLabel = (phone: string) => escapeHtml(formatThaiPhone(phone).replaceAll("-", " "));

export function emailParts(c: Palette) {
  const h1 = (html: string) => `<h1 style="margin:0;font-size:24px;line-height:34px;font-weight:700;color:${c.ink}">${html}</h1>`;
  const h2 = (html: string) => `<h2 style="margin:24px 0 0;font-size:16px;line-height:24px;font-weight:700;color:${c.ink}">${html}</h2>`;
  const p = (html: string, { top = 8, size = 16, color = c.ink } = {}) =>
    `<p style="margin:${top}px 0 0;font-size:${size}px;line-height:${size >= 16 ? 26 : 23}px;color:${color}">${html}</p>`;
  const small = (html: string, top = 8) => p(html, { top, size: 14, color: c.ink2 });

  const tile = ([label, value, sub]: Tile) =>
    `<td width="48%" valign="top" bgcolor="${c.bg}" style="padding:12px 14px;border-radius:12px;background:${c.bg}"><div style="font-size:13px;line-height:20px;color:${c.ink2}">${label}</div><div style="font-size:16px;line-height:24px;font-weight:700;color:${c.ink}">${value}</div>${sub ? `<div style="font-size:13px;line-height:20px;color:${c.ink2}">${sub}</div>` : ""}</td>`;
  const gap = '<td width="4%" style="font-size:0">&nbsp;</td>';
  const tiles = (a: Tile, b: Tile, top = 20) => `<table ${T} width="100%" style="margin-top:${top}px"><tr>${tile(a)}${gap}${tile(b)}</tr></table>`;

  const rows = (list: EmailRow[]) =>
    `<table ${T} width="100%" style="margin-top:16px">${list
      .map(([label, value, o = {}], i) => {
        const line = o.line ? `border-top:1px solid ${c.line};` : "";
        // Mail apps collapse row spacing, so a ruled row pads itself and the row above it.
        const pad = (o.line ? "padding-top:12px;" : "") + (list[i + 1]?.[2]?.line ? "padding-bottom:12px;" : "");
        const big = o.strong || o.due;
        const sub = (html?: string) => (html ? `<div style="font-size:13px;line-height:20px;font-weight:400;color:${c.ink2}">${html}</div>` : "");
        return `<tr><td valign="top" style="${line}padding:6px 12px 6px 0;${pad}${o.due ? "white-space:nowrap;" : ""}font-size:15px;line-height:24px;color:${o.due ? AMBER.ink : big ? c.ink : c.ink2}${big ? ";font-weight:700" : ""}">${label}${sub(o.labelSub)}</td><td align="right" valign="top" style="${line}padding:6px 0;${pad}font-size:${big ? 18 : 15}px;line-height:24px;font-weight:${big ? 700 : 500};color:${o.due ? AMBER.ink : c.ink}">${value}${sub(o.sub)}</td></tr>`;
      })
      .join("")}</table>`;

  const note = (html: string, amber = false) => {
    const tone = amber ? AMBER : { bg: c.tint, ink: c.ink };
    return `<table ${T} width="100%" style="margin-top:20px"><tr><td bgcolor="${tone.bg}" style="padding:14px 16px;border-radius:12px;background:${tone.bg};font-size:15px;line-height:24px;color:${tone.ink}">${html}</td></tr></table>`;
  };

  const cell = (label: string, href: string, outline: boolean, width = "") => {
    const fill = outline ? "#ffffff" : c.act;
    return `<td ${width ? `width="${width}"` : ""} align="center" bgcolor="${fill}" style="border-radius:24px;background:${fill};border:1px solid ${c.act}"><a href="${href}" style="display:block;padding:12px 10px;font-size:15px;line-height:22px;font-weight:600;color:${outline ? c.act : "#ffffff"};text-decoration:none">${label}</a></td>`;
  };
  const button = (label: string, href: string, { top = 20, outline = false }: ButtonOptions = {}) =>
    `<table ${T} width="100%" style="margin-top:${top}px;max-width:340px"><tr>${cell(label, href, outline)}</tr></table>`;
  /** One or two outlined buttons on one line. */
  const buttonRow = (list: [label: string, href: string][]) =>
    list.length === 0
      ? ""
      : `<table ${T} width="100%" style="margin-top:10px;max-width:340px"><tr>${list.map(([label, href]) => cell(label, href, true, list.length > 1 ? "48%" : "")).join(gap)}</tr></table>`;

  /** A numbered list. */
  const steps = (list: string[]) =>
    `<table ${T} width="100%" style="margin-top:4px">${list.map((html, i) => `<tr><td width="26" valign="top" style="padding:4px 0;font-size:15px;line-height:24px;font-weight:700;color:${c.act}">${i + 1}</td><td style="padding:4px 0;font-size:15px;line-height:24px;color:${c.ink}">${html}</td></tr>`).join("")}</table>`;

  /** A one-time code, large enough to read and type from a phone. */
  const code = (digits: string) =>
    `<table ${T} width="100%" style="margin-top:20px"><tr><td align="center" bgcolor="${c.tint}" style="padding:18px 8px;border-radius:12px;background:${c.tint};font-size:36px;line-height:44px;font-weight:700;letter-spacing:6px;color:${c.ink}">${digits}</td></tr></table>`;

  const link = (label: string, href: string) => `<a href="${href}" style="color:${c.act};font-weight:600;text-decoration:underline">${label}</a>`;
  const rule = `<div style="height:1px;margin:24px 0 0;background:${c.line};font-size:0;line-height:0">&nbsp;</div>`;

  /** `preview` is the grey line a mail list shows after the subject; it is hidden in the email itself. */
  const frame = (o: { lang: "th" | "en"; name: string; preview: string; photo?: string | null; body: string; foot: string }) =>
    `<div lang="${o.lang}" style="margin:0;background:${c.bg};font-family:${FONT}">
<div style="display:none;max-height:0;overflow:hidden">${o.preview}</div>
<table ${T} width="100%" bgcolor="${c.bg}" style="background:${c.bg}"><tr><td align="center" style="padding:12px 12px 28px">
<table ${T} width="100%" style="max-width:600px;text-align:left">
<tr><td bgcolor="${c.band}" style="padding:16px 20px;border-radius:14px 14px 0 0;background:${c.band};font-size:17px;line-height:26px;font-weight:700;color:#ffffff">${o.name}</td></tr>
${o.photo ? `<tr><td bgcolor="${c.band}" style="font-size:0;line-height:0;background:${c.band}"><img src="${o.photo}" width="600" alt="${o.name}" style="display:block;width:100%;height:auto;aspect-ratio:50/19;object-fit:cover;border:0;color:#ffffff;font-size:14px"></td></tr>` : ""}
<tr><td bgcolor="#ffffff" style="padding:24px 20px 28px;border:1px solid ${c.line};border-top:0;border-radius:0 0 14px 14px;background:#ffffff">${o.body}</td></tr>
<tr><td style="padding:16px 20px 0;font-size:13px;line-height:20px;color:${c.ink2}">${o.foot}</td></tr>
</table></td></tr></table></div>`;

  return { h1, h2, p, small, tiles, rows, note, button, buttonRow, steps, code, link, rule, frame };
}

export interface EmailOption {
  name: string;
  price: number;
  unit_price?: number;
  pricing_type?: "per_night" | "per_time";
}

/** One booked house, its names already in the reader's language. Plain text: the rows below escape it. */
export interface EmailHouse {
  name: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  guests: number;
  guestsLabel: string | null;
  options: EmailOption[];
  /** Before any promo discount, so the houses add up to the subtotal. */
  price: number;
}

export const emailWords = (isTh: boolean) => {
  const t = (th: string, en: string) => (isTh ? th : en);
  return {
    checkIn: t("เช็คอิน", "Check-in"),
    checkOut: t("เช็คเอาท์", "Check-out"),
    code: t("รหัสจอง", "Booking code"),
    house: t("บ้านพัก", "House"),
    services: t("บริการเพิ่มเติม", "Services"),
    subtotal: t("ยอดก่อนหักส่วนลด", "Subtotal"),
    discount: t("ส่วนลด", "Discount"),
    total: t("ยอดรวม", "Total"),
    paid: t("ชำระแล้ว", "Paid"),
    due: t("ชำระเมื่อเข้าพัก", "Pay on arrival"),
    reason: t("เหตุผล", "Reason"),
  };
};

export const nightsText = (n: number, isTh: boolean) => (isTh ? `${n} คืน` : `${n} ${n === 1 ? "night" : "nights"}`);
/** "2 ท่าน" / "2 guests" / "1 guest": a guest count always carries its unit. */
const guestsText = (n: number, isTh: boolean) => (isTh ? `${n} ท่าน` : `${n} ${n === 1 ? "guest" : "guests"}`);

/** "ส. 16 ม.ค. 2570" / "Sat, Jan 16, 2027". */
export const weekdayDate = (date: string, isTh: boolean) => fmtDateStr(date, isTh ? "EEE d MMM yyyy" : "EEE, MMM d, yyyy", isTh ? "th" : "en");

/** "16 – 18 ม.ค. 2570" / "Jan 16 – 18, 2027", naming the month and year once when both ends share them. */
export function stayRange(from: string, to: string, isTh: boolean, withYear = true): string {
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  const sameMonth = from.slice(0, 7) === to.slice(0, 7);
  const f = (date: string, pattern: string) => fmtDateStr(date, pattern, isTh ? "th" : "en");
  if (isTh) return `${f(from, sameMonth ? "d" : sameYear ? "d MMM" : "d MMM yyyy")} – ${f(to, withYear || !sameYear ? "d MMM yyyy" : "d MMM")}`;
  return `${f(from, sameYear ? "MMM d" : "MMM d, yyyy")} – ${f(to, `${sameMonth ? "d" : "MMM d"}${withYear || !sameYear ? ", yyyy" : ""}`)}`;
}

/** Every house shares one stay, so the dates can be shown once for all of them. */
export const sameStay = (houses: EmailHouse[]) => houses.every((h) => h.checkIn === houses[0].checkIn && h.checkOut === houses[0].checkOut);

export const stayText = (h: EmailHouse, isTh: boolean) =>
  `${nightsText(h.nights, isTh)} · ${guestsText(h.guests, isTh)}${h.guestsLabel ? ` (${escapeHtml(h.guestsLabel)})` : ""}`;

function optionPrice(o: EmailOption, nights: number, isTh: boolean): string {
  return o.pricing_type === "per_night" && o.unit_price !== undefined
    ? `${baht(o.unit_price)} × ${nightsText(nights, isTh)} = ${baht(o.price)}`
    : baht(o.price);
}

/** One house: its name, then a line per service. Several: a priced line per house. */
export function houseRows(houses: EmailHouse[], isTh: boolean): EmailRow[] {
  const L = emailWords(isTh);
  if (houses.length === 1) {
    const [h] = houses;
    return [
      [L.house, escapeHtml(h.name), { sub: stayText(h, isTh) }],
      ...h.options.map((o, i): EmailRow => [i === 0 ? L.services : "", escapeHtml(o.name), { sub: optionPrice(o, h.nights, isTh) }]),
    ];
  }
  const dated = !sameStay(houses);
  return houses.map((h, i) => [
    escapeHtml(h.name),
    baht(h.price),
    {
      line: i === 0,
      labelSub: [
        ...(dated ? [stayRange(h.checkIn, h.checkOut, isTh)] : []),
        stayText(h, isTh),
        ...h.options.map((o) => `${escapeHtml(o.name)} ${optionPrice(o, h.nights, isTh)}`),
      ].join("<br>"),
    },
  ]);
}

/** The total, with the subtotal and the discount above it when a promo took something off. */
export function totalRows(total: number, discount: number, isTh: boolean): EmailRow[] {
  const L = emailWords(isTh);
  if (discount <= 0) return [[L.total, baht(total), { line: true }]];
  return [
    [L.subtotal, baht(total + discount), { line: true }],
    [L.discount, `−${baht(discount)}`],
    [L.total, baht(total)],
  ];
}
