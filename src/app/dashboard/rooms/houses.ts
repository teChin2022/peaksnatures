import { fmtDateStr } from "@/lib/format-date";
import { formatSpecialPriceRule } from "@/lib/special-price-label";
import type { Room, RoomGuestPricing, RoomOption, RoomSeasonalPrice, RoomSpecialPrice } from "@/types/database";

/** The four lists a house carries, by the table each lives in, in the order the page shows and copies them. */
export const LISTS = {
  season: "room_seasonal_prices",
  special: "room_special_prices",
  tier: "room_guest_pricing",
  option: "room_options",
} as const;
export type ListKind = keyof typeof LISTS;
export const LIST_KINDS = Object.keys(LISTS) as ListKind[];

export type House = Room & {
  room_seasonal_prices: RoomSeasonalPrice[];
  room_special_prices: RoomSpecialPrice[];
  room_guest_pricing: RoomGuestPricing[];
  room_options: RoomOption[];
};

/** The one thing being edited. `id` is the list item's, null for a new one and for the house's own parts. */
export interface Target {
  kind: "photos" | "basic" | "base" | ListKind;
  id: string | null;
}
export const isList = (kind: string): kind is ListKind => kind in LISTS;

/** Everything any of the forms edits, as typed. Each form uses its own few. */
export interface Draft {
  name: string;
  images: string[];
  description: string;
  guests: string;
  quantity: string;
  /** A night's price (the house's or a season's), or what a service costs. */
  price: string;
  /** Added on top, per night: a special day's or a guest group's. */
  surcharge: string;
  start: string;
  end: string;
  rule: "weekday" | "date";
  /** 0=Sunday … 6=Saturday, matching JS Date.getDay(). */
  weekdays: number[];
  dates: string[];
  /** A weekly rule kept to a date range, not all year. */
  windowed: boolean;
  adults: string;
  children: string;
  detail: string;
  /** This group pays the house's own price: stored as a surcharge of 0. */
  atBase: boolean;
  per: RoomOption["pricing_type"];
}

export const BLANK: Draft = {
  name: "", images: [], description: "", guests: "2", quantity: "1", price: "", surcharge: "", start: "", end: "",
  rule: "weekday", weekdays: [], dates: [], windowed: false, adults: "2", children: "0", detail: "", atBase: false, per: "per_night",
};

/** Lists as the page shows them: seasons by date with the finished ones last, the rest in the host's order. */
export function arranged(house: House, today: string): House {
  const byOrder = <T extends { sort_order: number }>(rows: T[] | null) => [...(rows ?? [])].sort((a, b) => a.sort_order - b.sort_order);
  return {
    ...house,
    images: house.images ?? [],
    room_seasonal_prices: [...(house.room_seasonal_prices ?? [])].sort(
      (a, b) => Number(a.end_date < today) - Number(b.end_date < today) || a.start_date.localeCompare(b.start_date),
    ),
    room_special_prices: byOrder(house.room_special_prices),
    room_guest_pricing: byOrder(house.room_guest_pricing),
    room_options: byOrder(house.room_options),
  };
}

/** What a form opens with. An item that is gone opens as a new one. */
export function draftOf(house: House, { kind, id }: Target): Draft {
  switch (kind) {
    case "photos":
      return { ...BLANK, images: house.images };
    case "basic":
      return { ...BLANK, name: house.name, description: house.description ?? "", guests: String(house.max_guests), quantity: String(house.quantity) };
    case "base":
      return { ...BLANK, price: String(house.price_per_night) };
    case "season": {
      const row = house.room_seasonal_prices.find((s) => s.id === id);
      return row ? { ...BLANK, name: row.name, start: row.start_date, end: row.end_date, price: String(row.price_per_night) } : BLANK;
    }
    case "special": {
      const row = house.room_special_prices.find((s) => s.id === id);
      if (!row) return BLANK;
      const { name, rule_type, weekdays, dates, start_date, end_date, surcharge } = row;
      return {
        ...BLANK, name, rule: rule_type, weekdays: weekdays ?? [], dates: dates ?? [], start: start_date ?? "", end: end_date ?? "",
        windowed: start_date !== null || end_date !== null, surcharge: String(surcharge),
      };
    }
    case "tier": {
      const row = house.room_guest_pricing.find((s) => s.id === id);
      if (!row) return BLANK;
      const atBase = row.surcharge === 0;
      return { ...BLANK, adults: String(row.adults), children: String(row.children), detail: row.detail ?? "", atBase, surcharge: atBase ? "" : String(row.surcharge) };
    }
    case "option": {
      const row = house.room_options.find((s) => s.id === id);
      return row ? { ...BLANK, name: row.name, price: String(row.price), per: row.pricing_type } : BLANK;
    }
  }
}

/** The season these dates would run into. Two seasons on one night would leave its price to chance. */
export function clashingSeason(house: House, draft: Pick<Draft, "start" | "end">, id: string | null) {
  return house.room_seasonal_prices.find((s) => s.id !== id && draft.start <= s.end_date && draft.end >= s.start_date);
}

const whole = (value: string) => parseInt(value, 10);
const above0 = (value: string) => whole(value) > 0; // false for a blank box too: NaN > 0

export type Problems = Partial<Record<keyof Draft, string>>;

/** What stops a save: the message key for each field, in on-screen order. Empty when the draft may be saved. */
export function problems(draft: Draft, target: Target | null, house: House | null): Problems {
  const found: Problems = {};
  const need = (field: keyof Draft, ok: boolean, message: string) => { if (!ok) found[field] = message; };
  const kind = target?.kind ?? "new";

  if (kind === "new" || kind === "basic") need("name", !!draft.name.trim(), "errorName");
  if (kind === "new" || kind === "base") need("price", above0(draft.price), "errorPrice");
  if (kind === "new" || kind === "basic") {
    need("guests", above0(draft.guests), "errorGuests");
    need("quantity", above0(draft.quantity), "errorQuantity");
  }
  if (kind === "season") {
    need("name", !!draft.name.trim(), "errorSeasonName");
    if (!draft.start || !draft.end || draft.end < draft.start) found.start = "errorSeasonDates";
    else need("start", !house || !clashingSeason(house, draft, target!.id), "errorOverlap");
    need("price", above0(draft.price), "errorPrice");
  }
  if (kind === "special") {
    need("name", !!draft.name.trim(), "errorSpecialName");
    if (draft.rule === "weekday") need("weekdays", draft.weekdays.length > 0, "errorPickOneDay");
    else need("dates", draft.dates.length > 0, "errorPickOneDay");
    need("surcharge", above0(draft.surcharge), "errorSpecialPrice");
  }
  if (kind === "tier") {
    need("adults", above0(draft.adults), "errorTierAdults");
    need("children", !(whole(draft.children) < 0), "errorTierChildren");
    need("surcharge", draft.atBase || above0(draft.surcharge), "errorTierSurcharge");
  }
  if (kind === "option") {
    need("name", !!draft.name.trim(), "errorOptionName");
    need("price", whole(draft.price) >= 0, "errorOptionPrice"); // 0 is a free service
  }
  return found;
}

/** The columns a form writes, and no others. A new house (null) starts closed: the host opens it once it is ready. */
export function columnsOf(draft: Draft, kind: Target["kind"] | null) {
  const name = draft.name.trim();
  switch (kind) {
    case null:
      return { name, price_per_night: whole(draft.price), max_guests: whole(draft.guests), quantity: whole(draft.quantity), images: [], is_active: false };
    case "photos":
      return { images: draft.images };
    case "basic":
      return { name, description: draft.description.trim() || null, max_guests: whole(draft.guests), quantity: whole(draft.quantity) };
    case "base":
      return { price_per_night: whole(draft.price) };
    case "season":
      return { name, start_date: draft.start, end_date: draft.end, price_per_night: whole(draft.price) };
    case "special": {
      // Weekday rules keep no dates and the other way round, so a rule switched mid-edit leaves nothing behind that still matches nights.
      const weekly = draft.rule === "weekday";
      const windowed = weekly && draft.windowed;
      return {
        name,
        rule_type: draft.rule,
        weekdays: weekly ? draft.weekdays : [],
        dates: weekly ? [] : draft.dates,
        start_date: (windowed && draft.start) || null,
        end_date: (windowed && draft.end) || null,
        surcharge: whole(draft.surcharge),
      };
    }
    case "tier":
      return { adults: whole(draft.adults), children: whole(draft.children) || 0, detail: draft.detail.trim() || null, surcharge: draft.atBase ? 0 : whole(draft.surcharge) };
    case "option":
      return { name, price: whole(draft.price), pricing_type: draft.per };
  }
}

/** The price an edit replaces, for the activity log. Empty when the price stays, or the item is new. */
export function oldPrice(house: House, target: Target, saved: object) {
  if (isList(target.kind) && target.id === null) return {};
  const before: object = columnsOf(draftOf(house, target), target.kind);
  const now = new Map<string, unknown>(Object.entries(saved));
  return Object.fromEntries(
    Object.entries(before).filter(([key, was]) => ["price_per_night", "surcharge", "price"].includes(key) && was !== now.get(key)).map(([key, was]) => [`old_${key}`, was]),
  );
}

/** Where a new item goes: after the last one. Seasons keep no order of their own. */
export function nextOrder(house: House, kind: ListKind) {
  return kind === "season" ? {} : { sort_order: Math.max(-1, ...house[LISTS[kind]].map((row) => row.sort_order)) + 1 };
}

const COPIED: Record<ListKind, readonly string[]> = {
  season: ["name", "start_date", "end_date", "price_per_night"],
  special: ["name", "rule_type", "weekdays", "dates", "start_date", "end_date", "surcharge", "is_active"],
  tier: ["adults", "children", "detail", "surcharge", "is_active"],
  option: ["name", "price", "pricing_type", "is_active"],
};

/** One list's rows as they are written to another house. */
export function copiesFor(house: House, kind: ListKind, roomId: string): Record<string, unknown>[] {
  return house[LISTS[kind]].map((row, i) => ({
    ...Object.fromEntries(COPIED[kind].map((column) => [column, row[column as keyof typeof row]])),
    ...(kind === "season" ? {} : { sort_order: i }),
    room_id: roomId,
  }));
}

/** One tap in the range calendar: the first day, then the last. A tap before the first day moves it. */
export function pickDay({ start, end }: Pick<Draft, "start" | "end">, day: string, picking: "start" | "end") {
  if (picking === "start") return { start: day, end: end && end < day ? "" : end, next: "end" as const };
  if (start && day < start) return { start: day, end, next: "end" as const };
  return { start, end: day, next: null };
}

/** When a special day applies. A short list of dates names each year once: "30 Dec, 31 Dec 2026, 1 Jan 2027". */
export function whenText(rule: Pick<RoomSpecialPrice, "rule_type" | "weekdays" | "dates" | "start_date" | "end_date">, locale: string): string {
  if (rule.rule_type === "weekday") return formatSpecialPriceRule(rule, locale);
  const dates = [...rule.dates].sort();
  return dates.map((d, i) => fmtDateStr(d, d.slice(0, 4) === dates[i + 1]?.slice(0, 4) ? "d MMM" : "d MMM yyyy", locale)).join(", ");
}
