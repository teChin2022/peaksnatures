import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  createServerSupabaseClient,
  createServiceRoleClient,
} from "@/lib/supabase/server";
import { isAdmin } from "@/lib/admin";
import { bookingStanding, type StandingBooking } from "@/app/admin/bookings/standing";
import { PENDING_STATUSES, searchOrFilter } from "@/lib/booking-filters";
import type { BookingStatus } from "@/types/database";
import { adminSearchTerm, ilikeAny } from "../search-term";

const GUEST_COLUMNS = ["guest_name", "guest_email", "guest_phone"];
/** What each filter holds. Nothing writes "verified" or "rejected" any more, but old rows may have them. */
const FILTERS = {
  pending: PENDING_STATUSES,
  confirmed: ["confirmed"],
  completed: ["completed"],
  cancelled: ["cancelled", "rejected"],
} satisfies Record<string, BookingStatus[]>;
const statusSchema = z.enum(["pending", "confirmed", "completed", "cancelled"]).nullable();

type ServiceClient = ReturnType<typeof createServiceRoleClient>;
type Row = StandingBooking & {
  id: string; group_id: string | null; guest_phone: string; num_guests: number; total_price: number; amount_paid: number;
  homestay: { name: string } | null; room: { name: string } | null;
};

/** A failed count can come back as null with no error; as a zero it would say no one is waiting. */
function countOf({ count, error }: { count: number | null; error: unknown }): number {
  if (error || count == null) throw error ?? new Error("count failed");
  return count;
}

/** Guest name, contact, notes or booking code (as the host's own search), then the homestay's or the host's name. */
async function searchFilter(sc: ServiceClient, q: string): Promise<string> {
  const { data: hosts, error: hostError } = await sc.from("hosts").select("id").or(ilikeAny(["name"], q)).limit(100);
  if (hostError) throw hostError;
  const hostIds = (hosts as { id: string }[]).map((h) => h.id);
  // shortcut: a term matching over 100 homestays misses some (the ids ride in the URL); move to an RPC then.
  const { data: homestays, error } = await sc
    .from("homestays")
    .select("id")
    .or(ilikeAny(["name", "slug"], q) + (hostIds.length ? `,host_id.in.(${hostIds.join(",")})` : ""))
    .limit(100);
  if (error) throw error;
  const homestayIds = (homestays as { id: string }[]).map((h) => h.id);
  // The shared search wants three letters; two are enough here, for names like "Om".
  return (searchOrFilter(q) ?? ilikeAny(GUEST_COLUMNS, q)) + (homestayIds.length ? `,homestay_id.in.(${homestayIds.join(",")})` : "");
}

export async function GET(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user || !(await isAdmin(user.id))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const url = new URL(req.url);
    const askedPage = Math.max(1, parseInt(url.searchParams.get("page") || "1") || 1);
    const limit = Math.min(100, Math.max(1, parseInt(url.searchParams.get("limit") || "20") || 20));
    const parsed = statusSchema.safeParse(url.searchParams.get("status"));
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid status" }, { status: 400 });
    }
    const statuses = parsed.data && FILTERS[parsed.data];
    const q = adminSearchTerm(url.searchParams.get("q"));

    const sc = createServiceRoleClient();
    const match = q && (await searchFilter(sc, q));

    let countQuery = sc.from("bookings").select("id", { count: "exact", head: true });
    if (statuses) countQuery = countQuery.in("status", statuses);
    if (match) countQuery = countQuery.or(match);
    const wantsCounts = url.searchParams.get("counts") === "1";
    const [total, counts] = await Promise.all([
      countQuery.then(countOf),
      wantsCounts
        ? Promise.all([
            sc.from("bookings").select("id", { count: "exact", head: true }).in("status", FILTERS.pending).then(countOf),
            sc.from("booking_holds").select("id", { count: "exact", head: true }).gt("expires_at", new Date().toISOString()).then(countOf),
          ]).then(([pending, checkout]) => ({ pending, checkout }))
        : undefined,
    ]);

    // Hosts answer while the list is open, so its last page can go away: show the new last one, not "none".
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const page = Math.min(askedPage, totalPages);
    const offset = (page - 1) * limit;
    let rowsQuery = sc
      .from("bookings")
      .select(
        "id, group_id, guest_name, guest_phone, check_in, check_out, num_guests, total_price, amount_paid, status, created_at, checked_in_at, checked_out_at, cancelled_by, cancelled_at, homestay:homestays(name), room:rooms(name)",
      )
      // The longest wait first among those waiting; the id keeps a group's houses in one order across pages.
      .order("created_at", { ascending: parsed.data === "pending" })
      .order("id")
      .range(offset, offset + limit - 1);
    if (statuses) rowsQuery = rowsQuery.in("status", statuses);
    if (match) rowsQuery = rowsQuery.or(match);
    const { data: bookings, error } = await rowsQuery;
    if (error) throw error;
    const rows = bookings as unknown as Row[];

    const confirmed = rows.filter((b) => b.status === "confirmed").map((b) => b.id);
    const { data: changes, error: changesError } = confirmed.length
      ? await sc.from("date_change_requests").select("booking_id, created_at").eq("status", "pending").in("booking_id", confirmed)
      : { data: [], error: null };
    if (changesError) throw changesError;
    const askedAt = new Map((changes as { booking_id: string; created_at: string }[]).map((c) => [c.booking_id, c.created_at]));

    return NextResponse.json({
      data: rows.map((b) => ({
        id: b.id,
        guest_name: b.guest_name,
        guest_phone: b.guest_phone,
        check_in: b.check_in,
        check_out: b.check_out,
        num_guests: b.num_guests,
        homestay_name: b.homestay?.name ?? null,
        house_name: b.room?.name ?? null,
        grouped: !!b.group_id,
        status: b.status,
        total_price: b.total_price,
        amount_paid: b.amount_paid,
        standing: bookingStanding(b, askedAt.get(b.id)),
      })),
      total,
      page,
      limit,
      totalPages,
      counts,
    }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("[Admin Bookings] error:", error);
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
  }
}
