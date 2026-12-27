import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  createServerSupabaseClient,
  createServiceRoleClient,
} from "@/lib/supabase/server";
import { isAdmin } from "@/lib/admin";
import { HOST_BLOCK_COLUMNS } from "@/lib/billing";
import { blockedHostIds, oldestOpenInvoices } from "@/lib/host-blocked";
import { readAll } from "@/lib/read-all";
import { guestStanding, hostStanding, type Standing, type StandingHost } from "@/app/admin/standing";
import { adminSearchTerm, ilikeAny } from "../search-term";

const HOMESTAY_SELECT =
  `id, host_id, name, slug, location, is_active, created_at, host:hosts(id, name, fixed_rate_term_months, fixed_rate_term_ends_at, ${HOST_BLOCK_COLUMNS})`;

type HostRow = StandingHost & { id: string; name: string };
type Row = {
  id: string;
  host_id: string;
  name: string;
  slug: string;
  location: string;
  is_active: boolean;
  created_at: string;
  host: HostRow | null;
};
type RoomRow = { homestay_id: string; quantity: number; is_active: boolean };

/** What guests meet, not a column: open to book, not bookable for some reason, or taken offline by an admin. */
const stateSchema = z.enum(["open", "not", "offline"]).nullable();
const STATE_OF: Record<Standing["tone"], "open" | "not" | "offline"> = { ok: "open", "": "open", warn: "not", bad: "not", off: "offline" };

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
    const page = Math.max(1, parseInt(url.searchParams.get("page") || "1") || 1);
    const limit = Math.min(100, Math.max(1, parseInt(url.searchParams.get("limit") || "20") || 20));
    const offset = (page - 1) * limit;

    const state = stateSchema.safeParse(url.searchParams.get("state"));
    if (!state.success) {
      return NextResponse.json({ error: "Invalid state" }, { status: 400 });
    }

    const sc = createServiceRoleClient();
    const q = adminSearchTerm(url.searchParams.get("q"));
    let match: string | null = null;
    if (q) {
      // shortcut: a term matching over 100 hosts misses some (the ids ride in the URL); move to an RPC then.
      const { data: named, error } = await sc.from("hosts").select("id").or(ilikeAny(["name"], q)).limit(100);
      if (error) throw error;
      const ids = (named as { id: string }[]).map((h) => h.id);
      match = ilikeAny(["name", "slug", "location"], q) + (ids.length ? `,host_id.in.(${ids.join(",")})` : "");
    }

    // The state is worked out in code from the houses and the host's billing, so
    // filtering and counting by it needs every match; only one page goes out.
    const [homestays, rooms] = await Promise.all([
      readAll<Row>((from, to) => {
        const query = sc
          .from("homestays")
          .select(HOMESTAY_SELECT)
          .order("created_at", { ascending: false })
          .order("id")
          .range(from, to);
        return match ? query.or(match) : query;
      }),
      readAll<RoomRow>((from, to) => sc.from("rooms").select("homestay_id, quantity, is_active").order("id").range(from, to)),
    ]);
    const roomsOf = new Map<string, RoomRow[]>();
    for (const r of rooms) roomsOf.set(r.homestay_id, [...(roomsOf.get(r.homestay_id) ?? []), r]);

    const hosts = [...new Map(homestays.flatMap((h) => (h.host ? [[h.host.id, h.host] as const] : []))).values()];
    const [blocked, openInvoices] = await Promise.all([
      // Same gate as the booking routes, so "Bookings blocked" means guests really are refused.
      blockedHostIds(hosts, sc),
      oldestOpenInvoices(hosts.filter((h) => h.plan_type === "fixed_rate").map((h) => h.id), sc),
    ]);
    const standings = new Map(hosts.map((h) => [h.id, hostStanding(h, blocked.has(h.id), openInvoices.get(h.id))]));

    const all = homestays.map(({ host, ...h }) => ({
      ...h,
      host: host && { name: host.name },
      guests: guestStanding({ is_active: h.is_active, rooms: roomsOf.get(h.id) ?? [] }, (host && standings.get(host.id)) ?? null),
    }));
    const inState = (s: "open" | "not" | "offline") => all.filter((h) => STATE_OF[h.guests.tone] === s);
    const list = state.data ? inState(state.data) : all;

    return NextResponse.json({
      data: list.slice(offset, offset + limit),
      total: list.length,
      page,
      limit,
      totalPages: Math.ceil(list.length / limit),
      counts: { all: all.length, open: inState("open").length, not: inState("not").length, offline: inState("offline").length },
    }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("[Admin Homestays] error:", error);
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
  }
}
