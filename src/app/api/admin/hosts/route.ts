import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  createServerSupabaseClient,
  createServiceRoleClient,
} from "@/lib/supabase/server";
import { isAdmin } from "@/lib/admin";
import { blockedHostIds, oldestOpenInvoices } from "@/lib/host-blocked";
import { readAll } from "@/lib/read-all";
import { hostStanding } from "@/app/admin/standing";
import { adminSearchTerm, ilikeAny } from "../search-term";

const HOST_COLUMNS = ["name", "email", "phone"];
const HOST_SELECT =
  "id, user_id, name, email, phone, status, is_verified, created_at, plan_type, wallet_balance, wallet_credit_limit, wallet_negative_since, plan_free_expires_at, commission_pct_override, quick_commission_pct_override, fixed_rate_override, fixed_rate_term_months, fixed_rate_term_ends_at";
/** `blocked` is not a column: it is isHostBlocked over approved hosts, as on the Overview. */
const statusSchema = z.enum(["pending", "approved", "blocked"]).nullable();

type Row = { id: string; user_id: string; name: string; email: string; phone: string | null; status: string; is_verified: boolean; created_at: string; plan_type: string; wallet_balance: number; wallet_credit_limit: number | null; wallet_negative_since: string | null; plan_free_expires_at: string | null; commission_pct_override: number | null; quick_commission_pct_override: number | null; fixed_rate_override: number | null; fixed_rate_term_months: number | null; fixed_rate_term_ends_at: string | null };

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
    const page = Math.max(1, parseInt(url.searchParams.get("page") || "1"));
    const limit = Math.min(100, Math.max(1, parseInt(url.searchParams.get("limit") || "20")));
    const offset = (page - 1) * limit;

    const parsedStatus = statusSchema.safeParse(url.searchParams.get("status"));
    if (!parsedStatus.success) {
      return NextResponse.json({ error: "Invalid status" }, { status: 400 });
    }
    const statusFilter = parsedStatus.data;
    const sc = createServiceRoleClient();
    const q = adminSearchTerm(url.searchParams.get("q"));

    // A place is often known by its homestay's name, so that finds the host too.
    let match: string | null = null;
    if (q) {
      // shortcut: a term matching over 100 homestays misses some (the ids ride in the URL); move to an RPC then.
      const { data: named, error } = await sc.from("homestays").select("host_id").or(ilikeAny(["name", "slug"], q)).limit(100);
      if (error) throw error;
      const ids = [...new Set((named as { host_id: string }[]).map((h) => h.host_id))];
      match = ilikeAny(HOST_COLUMNS, q) + (ids.length ? `,id.in.(${ids.join(",")})` : "");
    }

    // "Blocked" is computed in code, so its page and its count need every approved host.
    const wantsCounts = url.searchParams.get("counts") === "1";
    const approved =
      wantsCounts || statusFilter === "blocked"
        ? await readAll<Row>((from, to) => {
            const query = sc
              .from("hosts")
              .select(HOST_SELECT)
              .eq("status", "approved")
              .order("created_at", { ascending: false })
              .order("id")
              .range(from, to);
            return match ? query.or(match) : query;
          })
        : null;
    // Same gate as the booking routes and the Overview's count, so the numbers agree.
    const approvedBlocked = approved && (await blockedHostIds(approved, sc));

    let rows: Row[];
    let total: number;
    let blocked: Set<string>;
    if (approved && approvedBlocked && (statusFilter === "approved" || statusFilter === "blocked")) {
      const all = statusFilter === "blocked" ? approved.filter((h) => approvedBlocked.has(h.id)) : approved;
      total = all.length;
      rows = all.slice(offset, offset + limit);
      blocked = approvedBlocked;
    } else {
      // Get total count
      let countQuery = sc.from("hosts").select("id", { count: "exact", head: true });
      if (statusFilter) countQuery = countQuery.eq("status", statusFilter);
      if (match) countQuery = countQuery.or(match);
      const { count } = await countQuery;

      // Get paginated hosts
      let hostsQuery = sc
        .from("hosts")
        .select(HOST_SELECT)
        .order("created_at", { ascending: false })
        .range(offset, offset + limit - 1);
      if (statusFilter) hostsQuery = hostsQuery.eq("status", statusFilter);
      if (match) hostsQuery = hostsQuery.or(match);
      const { data: hosts, error } = await hostsQuery;

      if (error) {
        console.error("[Admin Hosts] query error:", error);
        return NextResponse.json({ error: "Failed to fetch hosts" }, { status: 500 });
      }
      rows = hosts as Row[];
      total = count || 0;
      // Same gate as the booking routes, so the badge means bookings really are refused.
      blocked = await blockedHostIds(rows, sc);
    }

    let counts: { pending: number; approved: number; blocked: number } | undefined;
    if (approved && approvedBlocked && wantsCounts) {
      const pendingQuery = sc.from("hosts").select("id", { count: "exact", head: true }).eq("status", "pending");
      const { count: pending, error } = await (match ? pendingQuery.or(match) : pendingQuery);
      // A failed count can come back as null with no error; as a zero it would say no one is waiting.
      if (error || pending == null) throw error ?? new Error("pending count failed");
      counts = { pending, approved: approved.length, blocked: approvedBlocked.size };
    }

    // Each host's homestay, and why their billing stands where it does
    const hostIds = rows.map((h) => h.id);
    const [homestaysRes, openInvoices] = await Promise.all([
      hostIds.length
        ? sc.from("homestays").select("host_id, name, slug, location, is_active").in("host_id", hostIds)
        : { data: [], error: null },
      oldestOpenInvoices(rows.filter((h) => h.plan_type === "fixed_rate").map((h) => h.id), sc),
    ]);
    // As an empty list it would read "No homestay yet".
    if (homestaysRes.error) throw homestaysRes.error;

    const homestayMap = new Map(
      ((homestaysRes.data ?? []) as { host_id: string; name: string; slug: string; location: string; is_active: boolean }[]).map(
        ({ host_id, ...homestay }) => [host_id, homestay],
      ),
    );

    const data = rows.map((h) => ({
      ...h,
      homestay: homestayMap.get(h.id) || null,
      blocked: blocked.has(h.id),
      standing: hostStanding(h, blocked.has(h.id), openInvoices.get(h.id)),
    }));

    return NextResponse.json({
      data,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      counts,
    }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("[Admin Hosts] error:", error);
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
  }
}
