import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { STAFF_EVENTS, type ActivityPage, type StaffAction, type StaffPerson } from "@/app/dashboard/team/activity";
import { EventType } from "@/lib/history-event-types";
import { logQuery } from "@/lib/host-logs";
import { getStaffOwner } from "@/lib/host-staff";

const PAGE = 20;
const querySchema = z.object({
  /** One person only. */
  staff: z.guid().optional(),
  /** The last action's time: only older ones follow. */
  before: z.iso.datetime({ offset: true }).optional(),
});

type LogRow = { id: string; event_type: StaffAction["event"]; actor_id: string; entity_type: string; entity_id: string; data: Record<string, unknown> | null; created_at: string };
type BookingRow = { id: string; group_id: string | null; guest_name: string; room_id: string | null; check_in: string; check_out: string };

/** A failed read throws: an empty list would tell the owner that nothing was done. */
function rowsOf<T>({ data, error }: { data: unknown; error: unknown }): T[] {
  if (error) throw error;
  return (data ?? []) as T[];
}
const unique = (ids: (string | null)[]) => [...new Set(ids.filter((id) => id !== null))];

/** GET /api/host/staff/activity — what the owner's staff did, newest first. Owner-only: a staff login gets 404. */
export async function GET(req: NextRequest) {
  try {
    const owner = await getStaffOwner();
    if (owner instanceof NextResponse) return owner;
    const { host, sc } = owner;

    const query = querySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
    if (!query.success) {
      return NextResponse.json({ error: "Invalid query" }, { status: 400 });
    }
    const { staff, before } = query.data;

    const [current, removed, homestays] = await Promise.all([
      sc.from("host_staff").select("user_id, name").eq("host_id", host.id).order("created_at", { ascending: true }),
      // A removed login's row is gone; the log still knows it. Those removed before the name was kept show by email.
      logQuery(sc, "data", { limit: 50, eventType: EventType.STAFF_REMOVED }).eq("entity_type", "host").eq("entity_id", host.id),
      sc.from("homestays").select("id").eq("host_id", host.id),
    ]);
    const people: StaffPerson[] = [
      ...rowsOf<{ user_id: string; name: string }>(current).map((s) => ({ id: s.user_id, name: s.name, removed: false })),
      ...rowsOf<{ data: { staff_user_id: string; staff_name?: string; staff_email: string } }>(removed).map(({ data }) => ({
        id: data.staff_user_id, name: data.staff_name || data.staff_email, removed: true,
      })),
    ];
    const ids = staff ? people.filter((p) => p.id === staff).map((p) => p.id) : people.map((p) => p.id);
    if (staff && ids.length === 0) {
      return NextResponse.json({ error: "Invalid query" }, { status: 400 });
    }
    const send = (page: ActivityPage) => NextResponse.json(page, { headers: { "Cache-Control": "private, no-store" } });
    if (ids.length === 0) return send({ people, houses: {}, actions: [], more: false });

    // shortcut: no index on actor_id, so a quiet person's page reads back through the log; add one when it gets slow.
    const read = rowsOf<LogRow>(
      await logQuery(sc, "id, event_type, actor_id, entity_type, entity_id, data, created_at", { limit: PAGE + 1, before, eventTypes: STAFF_EVENTS, actorType: "host" }).in("actor_id", ids),
    );
    const logs = read.slice(0, PAGE);

    // Entries can come from a browser, so names are only ever looked up inside this host's own homestays.
    const homestayIds = rowsOf<{ id: string }>(homestays).map((h) => h.id);
    const bookings = async (column: "id" | "group_id", values: string[]) =>
      values.length === 0
        ? []
        : rowsOf<BookingRow>(await sc.from("bookings").select("id, group_id, guest_name, room_id, check_in, check_out").in("homestay_id", homestayIds).in(column, values));
    const asked = unique(logs.filter((l) => l.entity_type === "booking" && z.guid().safeParse(l.entity_id).success).map((l) => l.entity_id));
    const [rooms, byId] = await Promise.all([
      sc.from("rooms").select("id, name").in("homestay_id", homestayIds),
      bookings("id", asked),
    ]);
    // A cart the host entered is logged under its group id, not under one of its bookings.
    const carts = await bookings("group_id", unique([...asked.filter((id) => !byId.some((b) => b.id === id)), ...byId.map((b) => b.group_id)]));

    const bookingOf = (log: LogRow): StaffAction["booking"] => {
      if (log.entity_type !== "booking") return null;
      const one = byId.find((b) => b.id === log.entity_id);
      const cart = carts.filter((b) => b.group_id === (one?.group_id ?? log.entity_id));
      const first = one ?? cart[0];
      if (!first) return null;
      // Confirming and cancelling cover the whole cart; the rest is about one house.
      const whole = !one || log.event_type === EventType.BOOKING_CONFIRMED || log.event_type === EventType.BOOKING_CANCELLED;
      return {
        id: first.id, guest: first.guest_name, check_in: first.check_in, check_out: first.check_out,
        houses: unique((whole && cart.length > 0 ? cart : [first]).map((b) => b.room_id)),
      };
    };

    return send({
      people,
      houses: Object.fromEntries(rowsOf<{ id: string; name: string }>(rooms).map((r) => [r.id, r.name])),
      actions: logs.map((log) => ({
        id: log.id, at: log.created_at, by: log.actor_id, event: log.event_type,
        house: log.entity_type === "room" ? log.entity_id : null,
        data: log.data ?? {},
        booking: bookingOf(log),
      })),
      more: read.length > PAGE,
    });
  } catch (err) {
    console.error("[HostStaff] Activity error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
