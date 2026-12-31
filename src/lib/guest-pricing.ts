import type { Room, RoomGuestPricing } from "@/types/database";

/** The fields needed to render/snapshot a guest-composition tier. */
export type TierLabelInput = Pick<RoomGuestPricing, "adults" | "children" | "detail">;

const WORDS = {
  th: { adults: "ผู้ใหญ่", children: "เด็ก", olderChildren: "เด็กโต", infants: "เด็กเล็ก" },
  en: { adults: "Adults", children: "Children", olderChildren: "Older children", infants: "Young children" },
} as const;

/**
 * Compose the human-readable label for a guest-composition pricing tier.
 *
 *   th -> "ผู้ใหญ่ 2 เด็ก 1 อายุ 0-5 ปี"
 *   en -> "2 Adults, 1 Children · อายุ 0-5 ปี"
 *
 * `detail` is free text supplied by the host (age range / extra-guest note).
 * Self-contained (no translator) so the booking page, the booking API
 * snapshot, and notifications all produce an identical string.
 *
 * A zero adults count is dropped when there are children, so a children-only
 * extra-guest row reads "เด็ก 1" rather than "ผู้ใหญ่ 0 เด็ก 1". It is still shown
 * when children is 0 too, so an all-zero tier never collapses to an empty label.
 */
export function composeTierLabel(tier: TierLabelInput, locale: string = "th"): string {
  const isEn = locale.startsWith("en");
  const w = isEn ? WORDS.en : WORDS.th;
  const detail = tier.detail?.trim();
  const showAdults = tier.adults > 0 || tier.children === 0;

  const parts: string[] = [];
  if (isEn) {
    if (showAdults) parts.push(`${tier.adults} ${w.adults}`);
    if (tier.children > 0) parts.push(`${tier.children} ${w.children}`);
    let label = parts.join(", ");
    if (detail) label += ` · ${detail}`;
    return label;
  }
  if (showAdults) parts.push(`${w.adults} ${tier.adults}`);
  if (tier.children > 0) parts.push(`${w.children} ${tier.children}`);
  let label = parts.join(" ");
  if (detail) label += ` ${detail}`;
  return label;
}

/**
 * Total surcharge for a stay. The composition surcharge is charged PER NIGHT,
 * like a `per_night` room option, so it scales with the number of nights.
 */
export function computeCompositionSurcharge(surcharge: number, nights: number): number {
  if (!surcharge || nights <= 0) return 0;
  return surcharge * nights;
}

/** The fields `resolveGuestPricing` needs from a tier row. */
export type TierPricingInput = TierLabelInput & Pick<RoomGuestPricing, "id" | "surcharge" | "sort_order">;

/**
 * True when the host defined a "ใช้ราคาปกติ" row — the baseline composition that
 * charges the room's normal rate, stored as `surcharge === 0`. Its presence is what
 * makes the tier list a COMPLETE set of alternatives, so the list can stand in for
 * the guest picker. Without it every row costs extra, the list is only a set of
 * optional add-ons, and the +/- stepper has to supply the base headcount.
 */
export function hasDefaultPriceTier(tiers: Pick<RoomGuestPricing, "surcharge">[]): boolean {
  return tiers.some((t) => t.surcharge === 0);
}

export interface GuestPricingResolution {
  numGuests: number;
  /** Per-night total → `bookings.guest_pricing_surcharge` (rescales on date change). */
  surchargePerNight: number;
  /** Joined snapshot → `bookings.guest_pricing_label`; null when nothing is selected. */
  label: string | null;
}

/**
 * Single source of truth for a room line's headcount, per-night surcharge and label —
 * shared by the booking dialog, the cart and both booking API routes so all four agree.
 *
 * Two modes, decided by the room's own tiers (never by the client):
 *   - base-tier mode: one tier is picked and IS the headcount, as it has always been.
 *   - stepper mode:   the stepper is the base party and ticked tiers add extra guests
 *                     on top, their surcharges stacking.
 *
 * @param roomTiers     every ACTIVE tier of the room
 * @param selectedIds   chosen tier ids (at most one in base-tier mode)
 * @param stepperGuests the +/- value; ignored in base-tier mode
 */
export function resolveGuestPricing(
  roomTiers: TierPricingInput[],
  selectedIds: string[],
  stepperGuests: number,
  locale: string = "th",
): GuestPricingResolution {
  const selected = roomTiers
    .filter((t) => selectedIds.includes(t.id))
    .sort((a, b) => a.sort_order - b.sort_order);

  const surchargePerNight = selected.reduce((sum, t) => sum + (t.surcharge || 0), 0);
  // " + " rather than ", ": composeTierLabel already uses a comma internally in EN.
  const label = selected.length > 0 ? selected.map((t) => composeTierLabel(t, locale)).join(" + ") : null;

  const numGuests = hasDefaultPriceTier(roomTiers)
    ? (selected[0] ? selected[0].adults + selected[0].children : stepperGuests)
    : selected.reduce((sum, t) => sum + t.adults + t.children, stepperGuests);

  return { numGuests, surchargePerNight, label };
}

/**
 * The +/- part of a line's resolved headcount: what is left once its ticked groups are taken off.
 * The browser sends this one, because the server adds the groups itself (`resolveGuestPricing`).
 */
export function stepperGuests(
  roomTiers: Pick<RoomGuestPricing, "id" | "adults" | "children">[],
  selectedIds: string[],
  numGuests: number,
): number {
  const extras = roomTiers.filter((t) => selectedIds.includes(t.id)).reduce((sum, t) => sum + t.adults + t.children, 0);
  return Math.max(1, numGuests - extras);
}

/**
 * One-line guest summary for a cart line. In base-tier mode the tier label says it all;
 * in stepper mode the headcount leads and any ticked extras follow.
 *
 *   base-tier -> "ผู้ใหญ่ 2 เด็ก 1"
 *   stepper   -> "4 ท่าน · เด็กเพิ่ม 1 + ผู้ใหญ่เพิ่ม 1"
 *
 * `guestsWord` is passed in so this stays translator-free like `composeTierLabel`.
 * `numGuests` is the line's already-resolved headcount.
 */
export function composeLineGuestLabel(
  roomTiers: TierPricingInput[],
  selectedIds: string[],
  numGuests: number,
  guestsWord: string,
  locale: string = "th",
): string {
  const { label } = resolveGuestPricing(roomTiers, selectedIds, numGuests, locale);
  if (hasDefaultPriceTier(roomTiers) && label) return label;
  const head = `${numGuests} ${guestsWord}`;
  return label ? `${head} · ${label}` : head;
}

/* ---------- separate counters per guest type (migration 090), a fourth way a host can turn on ---------- */

/** Adults first: the order that fills the places the house's price includes. */
const TYPE_KEYS = ["adults", "children", "infants"] as const;
export type GuestTypeKey = (typeof TYPE_KEYS)[number];
/** How many of each type the guest picked. Limits and prices always come from the house. */
export type GuestCounts = Record<GuestTypeKey, number>;

/** For counts read back from storage. */
export const isGuestCounts = (v: unknown): v is GuestCounts =>
  !!v && typeof v === "object" && TYPE_KEYS.every((key) => { const n = (v as Record<string, unknown>)[key]; return Number.isInteger(n) && (n as number) >= 0; });

/** What `guestTypesOf` reads, as a PostgREST select list for the booking routes. */
export const GUEST_TYPE_COLUMNS =
  "max_guests, guest_types_enabled, included_guests, adult_max, adult_extra_price, child_max, child_max_age, child_extra_price, infant_max, infant_max_age, infant_extra_price";
export type GuestTypeColumns = Pick<
  Room,
  | "max_guests" | "guest_types_enabled" | "included_guests" | "adult_max" | "adult_extra_price"
  | "child_max" | "child_max_age" | "child_extra_price" | "infant_max" | "infant_max_age" | "infant_extra_price"
>;

export interface GuestType {
  key: GuestTypeKey;
  max: number;
  /** Per night, for each guest beyond the included places. */
  price: number;
  /** Ages the type covers; null is open-ended. */
  from: number | null;
  to: number | null;
}
export interface GuestTypes {
  /** The house's own limit: every guest counts, young children too. */
  total: number;
  included: number;
  types: GuestType[];
}

/**
 * The house's counters, or null when it counts guests one of the older ways. A house limit lowered since the counters
 * were set cuts them to fit, so the two can be saved apart.
 */
export function guestTypesOf(room: GuestTypeColumns): GuestTypes | null {
  if (!room.guest_types_enabled) return null;
  const total = Math.max(1, room.max_guests);
  const cap = (max: number | null) => Math.min(Math.max(1, max ?? total), total);
  const { child_max_age: older, infant_max_age: young } = room;
  const types: GuestType[] = [
    { key: "adults", max: cap(room.adult_max), price: room.adult_extra_price ?? 0, from: room.child_max !== null && older !== null ? older + 1 : null, to: null },
  ];
  if (room.child_max !== null) {
    types.push({ key: "children", max: cap(room.child_max), price: room.child_extra_price ?? 0, from: room.infant_max !== null && young !== null ? young + 1 : null, to: older });
    if (room.infant_max !== null) types.push({ key: "infants", max: cap(room.infant_max), price: room.infant_extra_price ?? 0, from: null, to: young });
  }
  return { total, included: Math.min(Math.max(1, room.included_guests ?? total), total), types };
}

/** "ผู้ใหญ่", "เด็กโต"… Children are plain "เด็ก" in a house with one child type. */
export function guestTypeName({ types }: Pick<GuestTypes, "types">, key: GuestTypeKey, locale: string = "th"): string {
  const w = locale.startsWith("en") ? WORDS.en : WORDS.th;
  return key === "children" && types.some((t) => t.key === "infants") ? w.olderChildren : w[key];
}

/** The ages a type covers, "อายุ 4–12 ปี", for the guest's counters and the host's form. `t` reads messages.guestTypes. */
export function guestAges({ from, to }: Pick<GuestType, "from" | "to">, t: (key: string, values: Record<string, number>) => string): string {
  if (to === null) return from === null ? "" : t("ageFrom", { from });
  if (from === null) return t("ageTo", { to });
  return from < to ? t("ageRange", { from, to }) : t("ageOne", { to });
}

/** A chosen house's guests in one line, whichever way it counts them. */
export function lineGuestLabel(
  room: GuestTypeColumns,
  roomTiers: TierPricingInput[],
  line: { tierIds: string[]; numGuests: number; counts?: GuestCounts },
  guestsWord: string,
  locale: string = "th",
): string {
  const types = guestTypesOf(room);
  return types && line.counts
    ? priceGuestCounts(types, line.counts, locale).label
    : composeLineGuestLabel(roomTiers, line.tierIds, line.numGuests, guestsWord, locale);
}

/** The nearest party the house takes: at least one adult, and nobody over a type's limit or the house's. */
export function fitGuestCounts({ total, types }: GuestTypes, counts: GuestCounts): GuestCounts {
  const fitted: GuestCounts = { adults: 0, children: 0, infants: 0 };
  let room = total;
  for (const { key, max } of types) {
    fitted[key] = Math.max(key === "adults" ? 1 : 0, Math.min(counts[key], max, room));
    room -= fitted[key];
  }
  return fitted;
}

export interface GuestCountsPrice extends GuestPricingResolution {
  label: string;
  /** The guests charged extra, in words; "" when nobody is. */
  charged: string;
  /** False when a type or the house is over its limit, or no adult comes along. */
  fits: boolean;
}

/** Headcount, extra price per night and words for one party. Used by the page, both booking routes and the host's preview. */
export function priceGuestCounts(house: GuestTypes, counts: GuestCounts, locale: string = "th"): GuestCountsPrice {
  const words = (list: [GuestTypeKey, number][]) =>
    list.map(([key, n]) => `${guestTypeName(house, key, locale)} ${n}`).join(locale.startsWith("en") ? ", " : " ");
  const party = TYPE_KEYS.map((key): [GuestTypeKey, number] => [key, counts[key]]).filter(([, n]) => n > 0);
  const charged: typeof party = [];
  let left = house.included;
  let surchargePerNight = 0;
  let fits = counts.adults >= 1;
  for (const [key, n] of party) {
    // A type the house does not take (any more) has no room and no price.
    const type = house.types.find((t) => t.key === key);
    if (n > (type?.max ?? 0)) fits = false;
    const extra = Math.max(0, n - left);
    left = Math.max(0, left - n);
    if (extra > 0 && type?.price) {
      surchargePerNight += extra * type.price;
      charged.push([key, extra]);
    }
  }
  const numGuests = party.reduce((sum, [, n]) => sum + n, 0);
  return { numGuests, surchargePerNight, label: words(party), charged: words(charged), fits: fits && numGuests <= house.total };
}
