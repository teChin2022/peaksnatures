import { guestBookingModeOf } from "@/lib/quick-booking";
import type { GuestBookingMode } from "@/types/database";

/** Everything the page edits, keyed by its column: the homestays row, then the hosts columns guests book under. */
export interface Fields {
  name: string;
  slug: string;
  tagline: string;
  description: string;
  location: string;
  map_embed_url: string;
  hero_image_url: string;
  logo_url: string;
  gallery: string[];
  amenities: string[];
  /** Hand-picked icons by label; anything absent gets autoIconKey's choice. */
  amenity_icons: Record<string, string>;
  prohibitions: string[];
  prohibition_icons: Record<string, string>;
  check_in_time: string;
  check_out_time: string;
  check_in_info: string;
  policies: string;
  faq: { question: string; answer: string }[];
  facebook_url: string;
  instagram_url: string;
  tiktok_url: string;
  line_id: string;
  deposit_amount: number;
  deposit_by_month: Record<string, number>;
  cancellation_days: number;
  booking_draft_hours: number;
  guest_booking_mode: GuestBookingMode;
}

type Field = keyof Fields;

/** The columns each topic saves. Every field belongs to exactly one topic. */
export const TOPIC_FIELDS = {
  images: ["hero_image_url", "gallery", "logo_url"],
  basic: ["name", "slug", "tagline", "description"],
  location: ["location", "map_embed_url"],
  amenities: ["amenities", "amenity_icons"],
  social: ["facebook_url", "instagram_url", "tiktok_url", "line_id"],
  times: ["check_in_time", "check_out_time"],
  rules: ["prohibitions", "prohibition_icons"],
  info: ["check_in_info"],
  faq: ["faq"],
  deposit: ["deposit_amount", "deposit_by_month"],
  cancellation: ["cancellation_days", "policies"],
  mode: ["guest_booking_mode", "booking_draft_hours"],
} as const satisfies Record<string, readonly Field[]>;

export type Topic = keyof typeof TOPIC_FIELDS;

/** Each topic's name, as its key in the dashboardHomestay messages. */
export const TOPIC_LABELS = {
  images: "images",
  basic: "basicInfo",
  location: "locationInfo",
  amenities: "amenities",
  social: "socialMedia",
  times: "checkInOutTimes",
  rules: "prohibitions",
  info: "checkInInfoTitle",
  faq: "faqTitle",
  deposit: "depositTopic",
  cancellation: "cancellationTopic",
  mode: "modeTopic",
} as const satisfies Record<Topic, string>;

export const TOPIC_GROUPS = [
  { label: "groupGuestPage", topics: ["images", "basic", "location", "amenities", "social"] },
  { label: "groupBeforeStay", topics: ["times", "rules", "info", "faq"] },
  { label: "groupBooking", topics: ["deposit", "cancellation", "mode"] },
] as const satisfies readonly { label: string; topics: readonly Topic[] }[];

/** Written to the hosts row; the rest go to homestays. */
const HOST_FIELDS: ReadonlySet<Field> = new Set<Field>([
  "deposit_amount", "deposit_by_month", "cancellation_days", "booking_draft_hours", "guest_booking_mode",
]);
/** NOT NULL columns: an empty one is stored as "", the others as null. */
const NEVER_NULL: ReadonlySet<Field> = new Set<Field>(["name", "slug", "description", "location"]);

type Row = Partial<Record<Field, unknown>>;

/** The form's values from what the database holds; `homestay` is null for a host who has none yet. */
export function fieldsFrom(host: Row, homestay: Row | null): Fields {
  const text = (key: Field) => (homestay?.[key] as string | null | undefined) || "";
  const list = <T,>(key: Field) => (Array.isArray(homestay?.[key]) ? (homestay[key] as T[]) : []);
  const map = <T,>(row: Row | null, key: Field) => (row?.[key] as Record<string, T> | null | undefined) || {};
  return {
    name: text("name"),
    slug: text("slug"),
    tagline: text("tagline"),
    description: text("description"),
    location: text("location"),
    map_embed_url: text("map_embed_url"),
    hero_image_url: text("hero_image_url"),
    logo_url: text("logo_url"),
    gallery: list("gallery"),
    amenities: list("amenities"),
    amenity_icons: map(homestay, "amenity_icons"),
    prohibitions: list("prohibitions"),
    prohibition_icons: map(homestay, "prohibition_icons"),
    check_in_time: text("check_in_time") || "14:00",
    check_out_time: text("check_out_time") || "11:00",
    check_in_info: text("check_in_info"),
    policies: text("policies"),
    faq: list("faq"),
    facebook_url: text("facebook_url"),
    instagram_url: text("instagram_url"),
    tiktok_url: text("tiktok_url"),
    line_id: text("line_id"),
    deposit_amount: (host.deposit_amount as number | null) || 0,
    deposit_by_month: map(host, "deposit_by_month"),
    cancellation_days: (host.cancellation_days as number | null) || 0,
    // `??`, not `||`: 0 is a real setting here (feature off), so `||`
    // would silently turn it back into the default on every save.
    booking_draft_hours: (host.booking_draft_hours as number | null) ?? 1,
    guest_booking_mode: guestBookingModeOf(host as { guest_booking_mode?: string | null }),
  };
}

/** Only the icons a host picked for items still in the list; the rest are auto-picked on render. */
const pickedIcons = (labels: string[], icons: Record<string, string>) =>
  Object.fromEntries(labels.filter((label) => icons[label]).map((label) => [label, icons[label]]));

/** The values as they are stored: trimmed, no blank questions, no icons for items no longer listed. */
export function cleaned(fields: Fields): Fields {
  const trimmed = Object.fromEntries(
    Object.entries(fields).map(([key, value]) => [key, typeof value === "string" ? value.trim() : value]),
  ) as unknown as Fields;
  return {
    ...trimmed,
    check_in_time: trimmed.check_in_time || "14:00",
    check_out_time: trimmed.check_out_time || "11:00",
    amenity_icons: pickedIcons(fields.amenities, fields.amenity_icons),
    prohibition_icons: pickedIcons(fields.prohibitions, fields.prohibition_icons),
    faq: fields.faq
      .map((f) => ({ question: f.question.trim(), answer: f.answer.trim() }))
      .filter((f) => f.question || f.answer),
  };
}

function stored(key: Field, value: Fields[Field]) {
  if (value === "" && !NEVER_NULL.has(key)) return null;
  if (key === "deposit_by_month" && Object.keys(value).length === 0) return null;
  return value;
}

/** What one topic writes to each table; null where it writes nothing. A topic never touches another topic's columns. */
export function columnsFor(fields: Fields, topic: Topic) {
  const pick = (toHost: boolean) => {
    const keys = (TOPIC_FIELDS[topic] as readonly Field[]).filter((key) => HOST_FIELDS.has(key) === toHost);
    return keys.length > 0 ? Object.fromEntries(keys.map((key) => [key, stored(key, fields[key])])) : null;
  };
  return { homestay: pick(false), host: pick(true) };
}

/** Every homestays column, for creating the row. */
export function newHomestayColumns(fields: Fields) {
  return Object.fromEntries(
    (Object.keys(fields) as Field[]).filter((key) => !HOST_FIELDS.has(key)).map((key) => [key, stored(key, fields[key])]),
  );
}

/** A link from a name: "Mountain View" → "mountain-view". A Thai name gives none, and the host types one. */
export const slugFrom = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export const isSlug = (slug: string) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug);
