import { useLocale, useTranslations } from "next-intl";
import { billingTodayStr } from "@/lib/billing-dates";
import { fmtNetTHB } from "@/lib/format-currency";
import { fmtDateStr, fmtStay } from "@/lib/format-date";
import { composeTierLabel } from "@/lib/guest-pricing";
import { blockRuns, dayAfter } from "../calendar/timeline";
import { TOPIC_LABELS } from "../homestay/topics";
import type { StaffAction } from "./activity";

/** Each part of a house that can be copied, as its key in the dashboardRooms messages; copying and reordering store a list with an "s". */
const COPIED = { seasons: "seasonalPricing", specials: "specialPricing", tiers: "guestPricing", options: "roomOptions", counters: "counters" } as const;
const PARTS = { photos: "photos", basic: "basic", ...COPIED } as const;

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const number = (v: unknown) => (typeof v === "number" || text(v) ? Number(v) : NaN);
const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
/** The message key an entry's own word stands for, if it is one of these. */
const oneOf = <T extends Record<string, string>>(keys: T, word: unknown) => (Object.hasOwn(keys, text(word)) ? keys[text(word) as keyof T] : null);

/** The day something happened, in Bangkok. */
export const dayOf = (action: StaffAction) => billingTodayStr(new Date(action.at));

/**
 * One action in words: what was done, then lines about it, each a list of parts. Entries are as
 * their page logged them, and older ones say less, so a part that is missing is left out.
 */
export function useActionWords() {
  const t = useTranslations("staffActivity");
  const td = useTranslations("dashboard");
  const tHomestay = useTranslations("dashboardHomestay");
  const tRooms = useTranslations("dashboardRooms");
  const tCalendar = useTranslations("dashboardCalendar");
  const tPromo = useTranslations("dashboardPromoCodes");
  const locale = useLocale();

  const stay = (from: unknown, to: unknown) => (isDay(from) && isDay(to) ? fmtStay(from, to, locale) : "");
  const baht = (v: unknown) => (Number.isFinite(number(v)) ? fmtNetTHB(number(v)) : "");
  /** On top of the night's own price; nothing on top is that price itself. */
  const extra = (v: unknown) => (number(v) === 0 ? tRooms("normalPrice") : baht(v) && `+${baht(v)}`);
  const change = (was: string, now: string) => (was && now && was !== now ? `${was} → ${now}` : now);
  /** Nights slept, so a run ends on its last night: "5–7 Jan, 12 Jan". */
  const nights = (dates: unknown) => {
    const days = (Array.isArray(dates) ? dates : []).filter(isDay);
    const runs = blockRuns(days.map((date) => ({ id: date, room_id: null, date, reason: null })), "");
    const said = runs.map(({ from, to }) => (dayAfter(from) === to ? fmtDateStr(from, "d MMM", locale) : fmtStay(from, dayAfter(to, -1), locale)));
    return said.length > 0 && tCalendar("nightsOn", { dates: said.join(", ") });
  };
  const channel = (source: string) => {
    const key = `source${source.split("_").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join("")}` as Parameters<typeof td>[0];
    return source && td.has(key) && td(key);
  };

  const read = ({ event, data: d, booking, house: houseId }: StaffAction, houses: Record<string, string>): [string, ...unknown[][]] => {
    const nameOf = (id: unknown) => houses[text(id)] ?? "";
    const names = (ids: unknown) => (Array.isArray(ids) ? ids : []).map(nameOf).filter(Boolean).join(", ");
    const guest = booking?.guest ?? text(d.guest_name);
    const inHouses = names(booking?.houses ?? d.room_ids);
    const reason = text(d.reason) && t("reason", { reason: text(d.reason) });
    // A price's own name is the season's or the service's, never the house's.
    const house = nameOf(houseId) || (event === "PRICE_UPDATED" ? "" : text(d.name));

    if (typeof d.copied_section === "string") {
      const list = oneOf(COPIED, d.copied_section);
      return [t("copied"), [house, list && tRooms(list)], [names(d.target_room_ids) && t("copiedTo", { houses: names(d.target_room_ids) })]];
    }
    switch (event) {
      case "BOOKING_CONFIRMED":
        return d.quick_booking === true
          ? [t("recorded"), [guest, inHouses, stay(d.check_in, d.check_out), channel(text(d.booking_source))]]
          : [t("confirmed"), [guest, inHouses, stay(booking?.check_in, booking?.check_out)]];
      case "BOOKING_CANCELLED":
        return [t("cancelled"), [guest, inHouses, stay(booking?.check_in, booking?.check_out)], [reason]];
      case "BOOKING_DATE_CHANGE_APPROVED":
      case "BOOKING_DATE_CHANGE_REJECTED": {
        const [was, now] = [stay(d.old_check_in, d.old_check_out), stay(d.new_check_in, d.new_check_out)];
        const dates = was !== now && change(was, now);
        const moved = d.old_room_id !== d.new_room_id && change(nameOf(d.old_room_id), nameOf(d.new_room_id));
        const price = number(d.old_total_price) !== number(d.new_total_price) && change(baht(d.old_total_price), baht(d.new_total_price));
        const did = event === "BOOKING_DATE_CHANGE_REJECTED" ? "rejectedChange" : d.by_host !== true ? "approvedChange" : dates ? "changedDates" : "changedHouse";
        return [t(did), [guest, moved || inHouses], [dates], [price && t("total", { price })], [reason]];
      }
      case "CHECKIN":
        return [t("checkedIn"), [guest, inHouses]];
      case "CHECKOUT":
        return [t("checkedOut"), [guest, inHouses]];
      case "BALANCE_PAID":
        return [t("cash"), [guest, baht(number(d.new_amount_paid) - number(d.previous_amount_paid))]];
      case "BOOKING_ATTACHMENT_ADDED":
        return [t("addedChat"), [guest, inHouses]];
      case "BOOKING_ATTACHMENT_REMOVED":
        return [t("deletedChat"), [guest, inHouses]];
      case "BLOCKED_DATE_ADDED":
      case "BLOCKED_DATE_REMOVED":
        return [t(event === "BLOCKED_DATE_ADDED" ? "blocked" : "unblocked"), [d.room_id ? nameOf(d.room_id) : tCalendar("everyHouse"), nights(d.dates), text(d.reason)]];

      case "ROOM_CREATED":
        return [t("addedHouse"), [house, baht(d.price_per_night)]];
      case "ROOM_DELETED":
        return [t("deletedHouse"), [house]];
      case "ROOM_UPDATED": {
        if (typeof d.is_active === "boolean") return [t(d.is_active ? "openedHouse" : "closedHouse"), [house]];
        const part = oneOf(PARTS, d.section);
        // Entries from before the part was kept say only the price as it was then.
        return [t(d.section === "base" ? "editedPrice" : "editedHouse"), [house, part ? tRooms(part) : baht(d.price_per_night) && `${tRooms("normalPrice")} ${change(baht(d.old_price_per_night), baht(d.price_per_night))}`]];
      }
      case "PRICE_UPDATED": {
        const section = text(d.section) || ("surcharge" in d ? "special" : "season");
        const called = section === "tier" ? composeTierLabel({ adults: number(d.adults) || 0, children: number(d.children) || 0, detail: null }, locale) : text(d.name);
        const [was, now] =
          section === "option" ? [baht(d.old_price), baht(d.price)]
          : section === "season" ? [baht(d.old_price_per_night), baht(d.price_per_night)]
          : [extra(d.old_surcharge), extra(d.surcharge)];
        return [t("pricing", { action: text(d.action), section }), [house, called, change(was, now)]];
      }

      case "PROPERTY_CREATED":
        return [t("createdPage"), [text(d.name)]];
      case "PROPERTY_UPDATED": {
        if (typeof d.promo_codes_enabled === "boolean") return [t(d.promo_codes_enabled ? "codesOn" : "codesOff")];
        const topic = oneOf(TOPIC_LABELS, d.topic);
        return [t("editedPage"), [topic && tHomestay(topic)]];
      }
      case "PROMO_CODE_CREATED":
      case "PROMO_CODE_UPDATED": {
        if (typeof d.enabled === "boolean") return [t(d.enabled ? "codeOn" : "codeOff"), [text(d.code)]];
        const amount = d.discount_type === "percentage" ? Number.isFinite(number(d.discount_value)) && `${number(d.discount_value)}%` : baht(d.discount_value);
        return [t(event === "PROMO_CODE_CREATED" ? "createdCode" : "editedCode"), [text(d.code), amount && tPromo("off", { amount })]];
      }
      case "PROMO_CODE_DELETED":
        return [t("deletedCode"), [text(d.code)]];
    }
  };

  return (action: StaffAction, houses: Record<string, string>) => {
    const [did, ...lines] = read(action, houses);
    return { did, lines: lines.map((parts) => parts.filter((part): part is string => typeof part === "string" && part !== "")).filter((parts) => parts.length > 0) };
  };
}
