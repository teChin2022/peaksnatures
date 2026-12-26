import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  createServerSupabaseClient,
  createServiceRoleClient,
} from "@/lib/supabase/server";
import { isAdmin } from "@/lib/admin";
import { fetchHostLogs, hostLogScope, logQuery } from "@/lib/host-logs";
import { LOG_TOPICS, topicEvents } from "@/lib/history-event-types";

const LOG_COLUMNS = "id, homestay_id, entity_type, entity_id, event_type, actor_type, actor_id, data, ip_address, created_at";
const filterSchema = z.object({
  /** The last row's created_at, or midnight after the day asked for. */
  before: z.iso.datetime({ offset: true }).optional(),
  topic: z.enum(LOG_TOPICS).optional(),
  event_type: z.string().optional(),
  actor_type: z.enum(["guest", "host", "admin", "system"]).optional(),
  host_id: z.guid().optional(),
  booking_id: z.guid().optional(),
});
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

type ServiceClient = ReturnType<typeof createServiceRoleClient>;
type HostRow = { id: string; user_id: string; email: string; name: string };
type BookingRow = { id: string; guest_name: string; homestay_id: string };

const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
const rowsOf = <T,>(res: { data: unknown }) => (res.data as T[] | null) ?? [];

/**
 * Everything one booking left in the log. A cart is booked under its group id, but its
 * commission, date changes and check-ins sit under each house's own booking, and a review
 * under its own id, so all of them count as the booking.
 */
async function bookingLogIds(sc: ServiceClient, id: string): Promise<{ ids: string[]; guest: string | null }> {
  const { data } = await sc.from("bookings").select("id, guest_name, group_id").eq("id", id).maybeSingle();
  const booking = data as { guest_name: string; group_id: string | null } | null;
  const groupId = booking?.group_id ?? id;
  const members = rowsOf<{ id: string; guest_name: string }>(
    await sc.from("bookings").select("id, guest_name").eq("group_id", groupId),
  );
  const bookingIds = [...new Set([id, groupId, ...members.map((m) => m.id)])];
  const reviews = rowsOf<{ id: string }>(await sc.from("reviews").select("id").in("booking_id", bookingIds));
  return {
    ids: [...bookingIds, ...reviews.map((v) => v.id)],
    guest: booking?.guest_name ?? members[0]?.guest_name ?? null,
  };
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
    const limit = Math.min(100, Math.max(1, parseInt(url.searchParams.get("limit") || "20")));
    const parsed = filterSchema.safeParse(Object.fromEntries(url.searchParams));
    if (!parsed.success) {
      return NextResponse.json({ error: `Invalid ${String(parsed.error.issues[0].path[0])}` }, { status: 400 });
    }
    const { before, topic, event_type: eventType, actor_type: actorType, host_id: hostId, booking_id: bookingId } = parsed.data;
    const query = { limit: limit + 1, before, eventType, eventTypes: topic && topicEvents(topic), actorType };

    const sc = createServiceRoleClient();

    let typedLogs: LogRow[];
    // Named back to the page, so it can say whose logs these are.
    let host: { id: string; name: string } | null = null;
    let booking: { guest: string | null } | null = null;
    let readError: unknown = null;
    if (bookingId) {
      const { ids, guest } = await bookingLogIds(sc, bookingId);
      booking = { guest };
      // entity_type first: the index is (entity_type, entity_id).
      const { data, error } = await logQuery(sc, LOG_COLUMNS, query)
        .in("entity_type", ["booking", "billing", "review"])
        .in("entity_id", ids);
      typedLogs = (data ?? []) as unknown as LogRow[];
      readError = error;
    } else if (hostId) {
      // The same rows as the host page's Activity (hostLogScope), with every invoice, not the latest few.
      const { data: hostRow } = await sc.from("hosts").select("id, user_id, email, name").eq("id", hostId).maybeSingle();
      if (!hostRow) {
        return NextResponse.json(
          { data: [], hasMore: false, nextCursor: null, host: null },
          { headers: { "Cache-Control": "private, no-store" } },
        );
      }
      const h = hostRow as HostRow;
      host = { id: h.id, name: h.name };
      const [homestaysRes, invoicesRes] = await Promise.all([
        sc.from("homestays").select("id").eq("host_id", h.id),
        sc.from("invoices").select("id").eq("host_id", h.id),
      ]);
      const ids = (res: { data: unknown }) => rowsOf<{ id: string }>(res).map((r) => r.id);
      const { rows, error } = await fetchHostLogs<LogRow>(sc, hostLogScope(h, ids(invoicesRes), ids(homestaysRes)), LOG_COLUMNS, query);
      typedLogs = rows;
      readError = error;
    } else {
      const { data, error } = await logQuery(sc, LOG_COLUMNS, query);
      typedLogs = (data ?? []) as unknown as LogRow[];
      readError = error;
    }
    if (readError) {
      console.error("[Admin Logs] query error:", readError);
      return NextResponse.json({ error: "Failed to fetch logs" }, { status: 500 });
    }

    const hasMore = typedLogs.length > limit;
    const items = hasMore ? typedLogs.slice(0, limit) : typedLogs;

    // ============================================================
    // Names for the ids: whose homestay, which guest, who did it
    // ============================================================
    const uniq = (ids: (string | null)[]) => [...new Set(ids.filter((id): id is string => !!id))];
    // Metadata ids, UUIDs only: one bad value in an .in() list fails the whole lookup.
    const dataIds = (kind: NameKind) =>
      items.flatMap((l) =>
        Object.entries(l.data ?? {})
          .filter(([k]) => NAMED_IDS[k]?.[1] === kind)
          .flatMap(([, v]) => (Array.isArray(v) ? v : [v]))
          .filter(isUuid),
      );
    const entityIds = (...types: string[]) => items.filter((l) => types.includes(l.entity_type)).map((l) => l.entity_id);
    const actorIds = (type: string) => items.filter((l) => l.actor_type === type).map((l) => l.actor_id);

    // A billing event is about a booking, a host or an invoice: only its id says which.
    const billingIds = entityIds("billing").filter(isUuid);
    // Host events are keyed by host id, by auth user id (logout) or by login email (sign-ins).
    const hostKeys = entityIds("host");
    const read = <T,>(ids: string[], query: (ids: string[]) => PromiseLike<{ data: unknown }>): Promise<T[]> =>
      ids.length ? Promise.resolve(query(ids)).then((res) => rowsOf<T>(res)) : Promise.resolve([]);
    const hostsBy = (column: "id" | "user_id" | "email", ids: string[]) =>
      read<HostRow>(uniq(ids), (v) => sc.from("hosts").select("id, user_id, email, name").in(column, v));

    const [bookings, rooms, hostsById, hostsByUser, hostsByEmail, admins, promos, staff] = await Promise.all([
      read<BookingRow>(uniq([...entityIds("booking").filter(isUuid), ...billingIds, ...dataIds("booking")]), (v) =>
        sc.from("bookings").select("id, guest_name, homestay_id").in("id", v)),
      read<{ id: string; name: string; homestay_id: string }>(uniq([...entityIds("room").filter(isUuid), ...dataIds("room")]), (v) =>
        sc.from("rooms").select("id, name, homestay_id").in("id", v)),
      hostsBy("id", [...hostKeys.filter(isUuid), ...billingIds, ...dataIds("host")]),
      // A metadata user_id may be a host's or an admin's.
      hostsBy("user_id", uniq([...actorIds("host"), ...hostKeys.filter(isUuid), ...dataIds("user")])),
      hostsBy("email", hostKeys.filter((k) => k.includes("@"))),
      read<{ user_id: string; name: string; email: string }>(uniq([...actorIds("admin"), ...dataIds("user")]), (v) =>
        sc.from("platform_admins").select("user_id, name, email").in("user_id", v)),
      read<{ id: string; code: string }>(uniq(dataIds("promo")), (v) =>
        sc.from("promo_codes").select("id, code").in("id", v)),
      // A staff login acts as "host" (081), so a host actor may be either.
      read<{ user_id: string; name: string }>(uniq([...actorIds("host"), ...dataIds("staff")]), (v) =>
        sc.from("host_staff").select("user_id, name").in("user_id", v)),
    ]);

    const bookingMap = new Map(bookings.map((b) => [b.id, b]));
    const roomMap = new Map(rooms.map((r) => [r.id, r]));
    // Host ids, user ids and emails never collide, so one map answers for all three.
    const hostMap = new Map([
      ...hostsById.map((h) => [h.id, h] as const),
      ...hostsByUser.map((h) => [h.user_id, h] as const),
      ...hostsByEmail.map((h) => [h.email, h] as const),
    ]);
    const adminMap = new Map(admins.map((a) => [a.user_id, a.name || a.email]));
    const staffMap = new Map(staff.map((s) => [s.user_id, s.name]));

    const homestayIdOf = (l: LogRow) =>
      l.homestay_id ??
      (l.entity_type === "homestay" ? l.entity_id : null) ??
      bookingMap.get(l.entity_id)?.homestay_id ??
      roomMap.get(l.entity_id)?.homestay_id ??
      null;
    const hostOf = (l: LogRow) =>
      hostMap.get(l.entity_id) ??
      hostMap.get(String(l.data?.host_id ?? "")) ??
      (l.actor_type === "host" && l.actor_id ? hostMap.get(l.actor_id) : undefined);

    type HomestayRow = { id: string; name: string; host_id: string };
    const [homestays, homestaysOfHosts] = await Promise.all([
      read<HomestayRow>(uniq(items.map(homestayIdOf)).filter(isUuid), (v) =>
        sc.from("homestays").select("id, name, host_id").in("id", v)),
      read<HomestayRow>(uniq(items.map((l) => (homestayIdOf(l) ? null : hostOf(l)?.id ?? null))), (v) =>
        sc.from("homestays").select("id, name, host_id").in("host_id", v)),
    ]);
    const homestayMap = new Map(homestays.map((h) => [h.id, h]));

    const names: Record<NameKind, Map<string, string>> = {
      host: new Map([...hostMap].map(([id, h]) => [id, h.name])),
      room: new Map(rooms.map((r) => [r.id, r.name])),
      booking: new Map(bookings.map((b) => [b.id, b.guest_name])),
      promo: new Map(promos.map((p) => [p.id, p.code])),
      user: new Map([...adminMap, ...hostsByUser.map((h) => [h.user_id, h.name] as const)]),
      staff: staffMap,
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

    /** Who did it: "Nok, host", "Aom, staff", "Mali, admin"; the role alone when the login has no name left. */
    const doneBy = (l: LogRow) => {
      const id = l.actor_id ?? "";
      if (l.actor_type === "guest") return "Guest";
      if (l.actor_type === "system") return "System";
      if (l.actor_type === "admin") return adminMap.has(id) ? `${adminMap.get(id)}, admin` : "Admin";
      if (hostMap.has(id)) return `${hostMap.get(id)!.name}, host`;
      return staffMap.has(id) ? `${staffMap.get(id)}, staff` : "Host";
    };
    const bookingIdOf = (l: LogRow) => {
      if (l.entity_type === "booking" || bookingMap.has(l.entity_id)) return l.entity_id;
      return l.entity_type === "review" && isUuid(l.data?.booking_id) ? l.data.booking_id : null;
    };

    const data = items.map((l) => {
      const homestay = homestayMap.get(homestayIdOf(l) ?? "");
      const logHost = hostOf(l);
      const own = homestaysOfHosts.filter((h) => h.host_id === logHost?.id);
      return {
        id: l.id,
        event_type: l.event_type,
        // The guest or house it is about.
        subject: bookingMap.get(l.entity_id)?.guest_name ?? roomMap.get(l.entity_id)?.name ?? null,
        // The homestay; for a host without one (or with several), the host.
        place: homestay?.name ?? (own.length === 1 ? own[0].name : logHost?.name) ?? null,
        done_by: doneBy(l),
        host_id: homestay?.host_id ?? logHost?.id ?? null,
        booking_id: bookingIdOf(l),
        data: withNames(l.data),
        ip_address: l.ip_address,
        created_at: l.created_at,
      };
    });

    return NextResponse.json({
      data,
      hasMore,
      nextCursor: hasMore ? data[data.length - 1].created_at : null,
      ...(host ? { host } : {}),
      ...(booking ? { booking } : {}),
    }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("[Admin Logs] error:", error);
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
  }
}
