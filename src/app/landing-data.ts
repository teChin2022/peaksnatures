import { unstable_cache } from "next/cache";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { fetchPastDueHostIds } from "@/lib/billing";
import { localizeStrings } from "@/lib/translation/localize-strings";
import type { SupportedLocale } from "@/lib/translation/types";
import type { Homestay } from "@/types/database";

/*
 * Data for the platform landing (/). Server only: it reads with the
 * service-role client, so never import it from a "use client" file.
 */

export async function loadLandingRows() {
  const supabase = createServiceRoleClient();
  const { data: homestayRows, error: homestayError } = await supabase
    .from("homestays")
    .select("*")
    .eq("is_active", true)
    .order("created_at", { ascending: false });
  if (homestayError) throw homestayError;
  const homestays = (homestayRows as unknown as Homestay[]) || [];

  // Fetch rooms, hosts, and reviews in parallel (all depend only on homestayIds/hostIds)
  const homestayIds = homestays.map((h) => h.id);
  const hostIds = [...new Set(homestays.map((h) => h.host_id))];

  const [rooms, hosts, reviews, quotes, pastDueHostIds] = homestayIds.length
    ? await Promise.all([
        supabase
          .from("rooms")
          .select("id, homestay_id, price_per_night, max_guests, quantity, room_seasonal_prices(room_id, start_date, end_date, price_per_night)")
          .in("homestay_id", homestayIds)
          .eq("is_active", true),
        supabase
          .from("hosts")
          .select("id, status, is_verified, plan_type, plan_free_expires_at, wallet_balance, wallet_credit_limit, wallet_negative_since")
          .in("id", hostIds),
        supabase
          .from("reviews")
          .select("homestay_id, rating")
          .in("homestay_id", homestayIds),
        // The few the home page quotes: well rated and with words. Small on purpose, so whole comments stay out of the cache.
        supabase
          .from("reviews")
          .select("homestay_id, guest_name, rating, comment")
          .in("homestay_id", homestayIds)
          .gte("rating", 4)
          .not("comment", "is", null)
          .order("rating", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(30),
        fetchPastDueHostIds(hostIds, supabase),
      ])
    : [{ data: [], error: null }, { data: [], error: null }, { data: [], error: null }, { data: [], error: null }, new Set<string>()];
  const failed = [rooms, hosts, reviews, quotes].find((r) => r.error);
  if (failed) throw failed.error;

  return {
    homestays,
    roomRows: rooms.data,
    hostRows: hosts.data,
    reviewRows: reviews.data,
    quoteRows: (quotes.data ?? []) as QuoteRow[],
    pastDueHostIds: [...pastDueHostIds], // a Set does not survive the cache's JSON
  };
}

type QuoteRow = { homestay_id: string; guest_name: string; rating: number; comment: string | null };

/**
 * Up to `max` reviews for the home page, best first (the rows come sorted): only homestays still listed, only
 * with words, one per homestay. The guest is named by first name only, a step back from the homestay page.
 */
export function pickReviewQuotes(rows: QuoteRow[], listedIds: Set<string>, max = 3) {
  const picked: { homestayId: string; guestName: string; rating: number; comment: string }[] = [];
  for (const row of rows) {
    const comment = row.comment?.trim();
    if (!comment || !listedIds.has(row.homestay_id) || picked.some((p) => p.homestayId === row.homestay_id)) continue;
    picked.push({ homestayId: row.homestay_id, guestName: row.guest_name.trim().split(/\s+/)[0], rating: row.rating, comment });
    if (picked.length === max) break;
  }
  return picked;
}

/**
 * The root layout reads the locale cookie, so / renders on every request and
 * its `revalidate` never applies. This 60s data cache is what keeps a visit
 * off the database. A failed read throws so it is never cached.
 */
export const getLandingRows = unstable_cache(loadLandingRows, ["landing-rows"], { revalidate: 60, tags: ["landing-rows"] });

type CardText = { id: string; name: string; tagline: string | null; location: string };

/**
 * The cards' host-typed text in the visitor's language. Translated per homestay after the
 * data cache (which holds Thai only), through the Redis-cached Gemini call; any failure keeps the Thai.
 * Own namespace: localizeStrings evicts other field sets under the same one.
 */
export async function localizeLandingHomestays<T extends CardText>(homestays: T[], locale: SupportedLocale): Promise<T[]> {
  if (locale === "th") return homestays;
  return Promise.all(
    homestays.map(async (h) => {
      const l = await localizeStrings(
        `landing:homestay:${h.id}`,
        { name: h.name, tagline: h.tagline, location: h.location },
        locale,
      );
      return { ...h, name: l.name ?? h.name, tagline: l.tagline ?? h.tagline, location: l.location ?? h.location };
    }),
  );
}
