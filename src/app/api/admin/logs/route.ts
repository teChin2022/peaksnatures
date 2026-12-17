import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  createServerSupabaseClient,
  createServiceRoleClient,
} from "@/lib/supabase/server";
import { isAdmin } from "@/lib/admin";
import { fetchHostLogs, hostLogScope } from "@/lib/host-logs";
import { fieldLabel } from "@/lib/history-event-types";

const LOG_COLUMNS = "id, homestay_id, entity_type, entity_id, event_type, actor_type, actor_id, data, ip_address, created_at";
const hostIdSchema = z.string().uuid().nullable();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type NameKind = "host" | "room" | "booking" | "promo" | "user" | "staff";
/** Metadata ids that have a name: the key shown in their place, and what they name. */
const NAMED_IDS: Record<string, [string, NameKind]> = {
  host_id: ["host", "host"],
  room_id: ["room", "room"],
  old_room_id: ["old_room", "room"],
  new_room_id: ["new_room", "room"],
  room_ids: ["rooms", "room"],
  target_room_ids: ["target_rooms", "room"],
  booking_id: ["booking", "booking"],
  promo_code_id: ["promo_code", "promo"],
  user_id: ["user", "user"],
  staff_user_id: ["staff", "staff"],
};

type LogRow = {
  id: string;
  homestay_id: string | null;
  entity_type: string;
  entity_id: string;
  event_type: string;
  actor_type: string;
  actor_id: string | null;
  data: Record<string, unknown>;
  ip_address: string | null;
  created_at: string;
};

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
    const limit = Math.min(100, Math.max(1, parseInt(url.searchParams.get("limit") || "20")));
    const before = url.searchParams.get("before");
    const eventType = url.searchParams.get("event_type");
    const entityType = url.searchParams.get("entity_type");
    const actorType = url.searchParams.get("actor_type");
    const parsedHost = hostIdSchema.safeParse(url.searchParams.get("host_id"));
    if (!parsedHost.success) {
      return NextResponse.json({ error: "Invalid host_id" }, { status: 400 });
    }
    const hostId = parsedHost.data;

    const sc = createServiceRoleClient();

    let typedLogs: LogRow[];
    // Named back to the page so its filter chip can say whose logs these are.
    let host: { id: string; name: string } | null = null;
    if (hostId) {
      // The same rows as the host page's Activity (hostLogScope), with every invoice, not the latest few.
      const { data: hostRow } = await sc.from("hosts").select("id, user_id, email, name").eq("id", hostId).maybeSingle();
      if (!hostRow) {
        return NextResponse.json(
          { data: [], hasMore: false, nextCursor: null, host: null },
          { headers: { "Cache-Control": "private, no-store" } },
        );
      }
      const h = hostRow as { id: string; user_id: string; email: string; name: string };
      host = { id: h.id, name: h.name };
      const [homestaysRes, invoicesRes] = await Promise.all([
        sc.from("homestays").select("id").eq("host_id", h.id),
        sc.from("invoices").select("id").eq("host_id", h.id),
      ]);
      const ids = (res: { data: unknown }) => ((res.data as { id: string }[] | null) ?? []).map((r) => r.id);
      const { rows, error } = await fetchHostLogs<LogRow>(sc, hostLogScope(h, ids(invoicesRes), ids(homestaysRes)), LOG_COLUMNS, {
        limit: limit + 1,
        before,
        eventType,
        entityType,
        actorType,
      });
      if (error) {
        console.error("[Admin Logs] query error:", error);
        return NextResponse.json({ error: "Failed to fetch logs" }, { status: 500 });
      }
      typedLogs = rows;
    } else {
      let query = sc
        .from("history_logs")
        .select(LOG_COLUMNS)
        .order("created_at", { ascending: false })
        .limit(limit + 1);

      if (before) query = query.lt("created_at", before);
      if (eventType) query = query.eq("event_type", eventType);
      if (entityType) query = query.eq("entity_type", entityType);
      if (actorType) query = query.eq("actor_type", actorType);

      const { data: logs, error } = await query;

      if (error) {
        console.error("[Admin Logs] query error:", error);
        return NextResponse.json({ error: "Failed to fetch logs" }, { status: 500 });
      }
      typedLogs = (logs || []) as unknown as LogRow[];
    }

    const hasMore = typedLogs.length > limit;
    const items = hasMore ? typedLogs.slice(0, limit) : typedLogs;

    // ============================================================
    // Batch-resolve entity_id → label per entity_type
    // ============================================================
    // Metadata ids, UUIDs only: one bad value in an .in() list fails the whole lookup.
    const dataIds = (kind: NameKind) =>
      items.flatMap((l) =>
        Object.entries(l.data ?? {})
          .filter(([k]) => NAMED_IDS[k]?.[1] === kind)
          .flatMap(([, v]) => (Array.isArray(v) ? v : [v]))
          .filter((v): v is string => typeof v === "string" && UUID.test(v)),
      );
    const idsBy = (type: string, kind?: NameKind) =>
      [...new Set([...items.filter((l) => l.entity_type === type).map((l) => l.entity_id), ...(kind ? dataIds(kind) : [])])];

    const bookingIds = idsBy("booking", "booking");
    const homestayIds = idsBy("homestay");
    const roomIds = idsBy("room", "room");
    const hostEntityIds = idsBy("host", "host");
    const promoIds = [...new Set(dataIds("promo"))];
    const staffUserIds = [...new Set(dataIds("staff"))];
    const userIds = dataIds("user");

    // Actor IDs split by actor_type; a metadata user_id may be either.
    const hostActorIds = [
      ...new Set([...items.filter((l) => l.actor_type === "host" && l.actor_id).map((l) => l.actor_id as string), ...userIds]),
    ];
    const adminActorIds = [
      ...new Set([...items.filter((l) => l.actor_type === "admin" && l.actor_id).map((l) => l.actor_id as string), ...userIds]),
    ];

    // Homestay IDs from log context (for room/blocked_date/seasonal_price context)
    const contextHomestayIds = [
      ...new Set(items.map((l) => l.homestay_id).filter((id): id is string => !!id)),
    ];
    const allHomestayIds = [...new Set([...homestayIds, ...contextHomestayIds])];

    const [
      bookingsRes,
      homestaysRes,
      roomsRes,
      hostsByIdRes,
      hostsByUserRes,
      adminsByUserRes,
      promosRes,
      staffRes,
    ] = await Promise.all([
      bookingIds.length
        ? sc.from("bookings").select("id, guest_name, homestay_id").in("id", bookingIds)
        : Promise.resolve({ data: [] as { id: string; guest_name: string; homestay_id: string }[] }),
      allHomestayIds.length
        ? sc.from("homestays").select("id, name").in("id", allHomestayIds)
        : Promise.resolve({ data: [] as { id: string; name: string }[] }),
      roomIds.length
        ? sc.from("rooms").select("id, name, homestay_id").in("id", roomIds)
        : Promise.resolve({ data: [] as { id: string; name: string; homestay_id: string }[] }),
      hostEntityIds.length
        ? sc.from("hosts").select("id, name").in("id", hostEntityIds)
        : Promise.resolve({ data: [] as { id: string; name: string }[] }),
      hostActorIds.length
        ? sc.from("hosts").select("user_id, name").in("user_id", hostActorIds)
        : Promise.resolve({ data: [] as { user_id: string; name: string }[] }),
      adminActorIds.length
        ? sc.from("platform_admins").select("user_id, name, email").in("user_id", adminActorIds)
        : Promise.resolve({ data: [] as { user_id: string; name: string; email: string }[] }),
      promoIds.length
        ? sc.from("promo_codes").select("id, code").in("id", promoIds)
        : Promise.resolve({ data: [] as { id: string; code: string }[] }),
      staffUserIds.length
        ? sc.from("host_staff").select("user_id, name").in("user_id", staffUserIds)
        : Promise.resolve({ data: [] as { user_id: string; name: string }[] }),
    ]);

    const homestayNameMap = new Map<string, string>();
    for (const h of (homestaysRes.data || []) as { id: string; name: string }[]) {
      homestayNameMap.set(h.id, h.name);
    }
    const bookingMap = new Map<string, { guest_name: string; homestay_id: string }>();
    for (const b of (bookingsRes.data || []) as { id: string; guest_name: string; homestay_id: string }[]) {
      bookingMap.set(b.id, { guest_name: b.guest_name, homestay_id: b.homestay_id });
    }
    const roomMap = new Map<string, { name: string; homestay_id: string }>();
    for (const r of (roomsRes.data || []) as { id: string; name: string; homestay_id: string }[]) {
      roomMap.set(r.id, { name: r.name, homestay_id: r.homestay_id });
    }
    const hostByIdMap = new Map<string, string>();
    for (const h of (hostsByIdRes.data || []) as { id: string; name: string }[]) {
      hostByIdMap.set(h.id, h.name);
    }
    const hostByUserMap = new Map<string, string>();
    for (const h of (hostsByUserRes.data || []) as { user_id: string; name: string }[]) {
      hostByUserMap.set(h.user_id, h.name);
    }
    const adminByUserMap = new Map<string, { name: string; email: string }>();
    for (const a of (adminsByUserRes.data || []) as { user_id: string; name: string; email: string }[]) {
      adminByUserMap.set(a.user_id, { name: a.name, email: a.email });
    }

    const names: Record<NameKind, Map<string, string>> = {
      host: hostByIdMap,
      room: new Map([...roomMap].map(([id, r]) => [id, r.name])),
      booking: new Map([...bookingMap].map(([id, b]) => [id, b.guest_name])),
      promo: new Map(((promosRes.data || []) as { id: string; code: string }[]).map((p) => [p.id, p.code])),
      user: new Map([...[...adminByUserMap].map(([id, a]) => [id, a.name || a.email] as const), ...hostByUserMap]),
      staff: new Map(((staffRes.data || []) as { user_id: string; name: string }[]).map((s) => [s.user_id, s.name])),
    };
    // "host_id: <uuid>" reads "host: Wang". An id with no row left keeps its id, so it still points somewhere.
    const withNames = (data: Record<string, unknown> | null) =>
      Object.fromEntries(
        Object.entries(data ?? {}).map(([k, v]) => {
          const ref = NAMED_IDS[k];
          if (!ref || (data && ref[0] in data)) return [k, v];
          const list = Array.isArray(v) ? v : [v];
          const named = list.map((id) => (typeof id === "string" ? names[ref[1]].get(id) : undefined));
          return named.length && named.every(Boolean) ? [ref[0], Array.isArray(v) ? named : named[0]] : [k, v];
        }),
      );

    const data = items.map((l) => {
      // entity_label
      let entity_label: string;
      let entity_context: string | null = null;
      switch (l.entity_type) {
        case "booking": {
          const b = bookingMap.get(l.entity_id);
          entity_label = b ? `Booking · ${b.guest_name}` : "Booking";
          entity_context = b ? homestayNameMap.get(b.homestay_id) || null : null;
          break;
        }
        case "homestay": {
          const name = homestayNameMap.get(l.entity_id);
          entity_label = name ? `Homestay · ${name}` : "Homestay";
          break;
        }
        case "room": {
          const r = roomMap.get(l.entity_id);
          entity_label = r ? `Room · ${r.name}` : "Room";
          entity_context = r ? homestayNameMap.get(r.homestay_id) || null : null;
          break;
        }
        case "host": {
          const name = hostByIdMap.get(l.entity_id);
          entity_label = name ? `Host · ${name}` : "Host";
          break;
        }
        case "review":
          entity_label = "Review";
          entity_context = l.homestay_id ? homestayNameMap.get(l.homestay_id) || null : null;
          break;
        case "blocked_date":
          entity_label = "Blocked date";
          entity_context = l.homestay_id ? homestayNameMap.get(l.homestay_id) || null : null;
          break;
        case "seasonal_price":
          entity_label = "Seasonal price";
          entity_context = l.homestay_id ? homestayNameMap.get(l.homestay_id) || null : null;
          break;
        default:
          // "platform", "admin", "billing": words, not the stored code.
          entity_label = fieldLabel(l.entity_type);
      }

      // actor_label
      let actor_label: string;
      switch (l.actor_type) {
        case "system":
          actor_label = "System";
          break;
        case "guest": {
          // Guest actors don't have an actor_id; if the entity is a booking, use guest_name
          const b = l.entity_type === "booking" ? bookingMap.get(l.entity_id) : null;
          actor_label = b ? b.guest_name : "Guest";
          break;
        }
        case "host":
          actor_label = (l.actor_id && hostByUserMap.get(l.actor_id)) || "Host";
          break;
        case "admin": {
          const a = l.actor_id ? adminByUserMap.get(l.actor_id) : null;
          actor_label = a ? a.name || a.email : "Admin";
          break;
        }
        default:
          actor_label = l.actor_type;
      }

      return {
        id: l.id,
        entity_type: l.entity_type,
        event_type: l.event_type,
        actor_type: l.actor_type,
        entity_label,
        entity_context,
        actor_label,
        data: withNames(l.data),
        ip_address: l.ip_address,
        created_at: l.created_at,
      };
    });

    return NextResponse.json({
      data,
      hasMore,
      nextCursor: hasMore ? data[data.length - 1].created_at : null,
      ...(hostId ? { host } : {}),
    }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("[Admin Logs] error:", error);
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
  }
}
