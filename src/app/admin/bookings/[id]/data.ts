import type { BookingOrigin } from "@/app/dashboard/bookings/bookings";
import { EventType } from "@/lib/history-event-types";
import { logActors, logQuery } from "@/lib/host-logs";
import { logTitle } from "@/lib/log-entry";
import { createServiceRoleClient } from "@/lib/supabase/server";
import type { BookingStatus } from "@/types/database";
import type { DateChange, StandingBooking } from "../standing";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOG_LIMIT = 50;

export interface AdminBooking extends StandingBooking, BookingOrigin {
  id: string;
  group_id: string | null;
  room_id: string | null;
  guest_email: string;
  guest_phone: string;
  num_guests: number;
  total_price: number;
  discount_amount: number | null;
  amount_paid: number;
  selected_options: { name: string; price: number }[] | null;
  notes: string | null;
  cancel_reason: string | null;
}

export interface AdminBookingDetail {
  booking: AdminBooking;
  house: string | null;
  homestay: { name: string; slug: string; is_active: boolean } | null;
  host: { id: string; name: string; phone: string | null } | null;
  /** The other houses of the same cart. */
  others: { id: string; house: string | null; total_price: number; amount_paid: number; status: BookingStatus }[];
  /** The guest's request for other dates, while the host has not answered. */
  change: DateChange | null;
  /** What the platform has taken for this booking, after refunds; null when it never charged one. */
  commission: { pct: string | null; amount: number } | null;
  logs: { id: string; title: string; done_by: string; created_at: string }[];
}

type LogRow = {
  id: string;
  entity_id: string;
  event_type: string;
  actor_type: string;
  actor_id: string | null;
  data: Record<string, unknown> | null;
  created_at: string;
};

/** A failed read throws: as an empty list it would say "no commission" or "nothing happened". */
function rowsOf<T>({ data, error }: { data: unknown; error: unknown }): T[] {
  if (error) throw error;
  return (data as T[] | null) ?? [];
}
const NONE = Promise.resolve({ data: [], error: null });

/**
 * Everything the admin booking page shows, read with the service role. The caller
 * must already have checked isAdmin. Returns null for an unknown or malformed id.
 */
export async function getAdminBooking(id: string): Promise<AdminBookingDetail | null> {
  if (!UUID.test(id)) return null;
  const sc = createServiceRoleClient();

  const { data, error } = await sc
    .from("bookings")
    .select(
      "id, group_id, room_id, guest_name, guest_email, guest_phone, check_in, check_out, num_guests, total_price, discount_amount, amount_paid, selected_options, notes, status, created_at, checked_in_at, checked_out_at, cancelled_by, cancelled_at, cancel_reason, booking_source, easyslip_verified, payment_slip_hash, payment_slip_url, room:rooms(name), homestay:homestays(name, slug, is_active, host:hosts(id, user_id, name, phone))",
    )
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const { room, homestay: place, ...booking } = data as unknown as AdminBooking & {
    room: { name: string } | null;
    homestay: { name: string; slug: string; is_active: boolean; host: { id: string; user_id: string; name: string; phone: string | null } | null } | null;
  };
  const host = place?.host ?? null;

  const [othersRes, changesRes, ledgerRes, staffRes] = await Promise.all([
    booking.group_id
      ? sc.from("bookings").select("id, total_price, amount_paid, status, room:rooms(name)").eq("group_id", booking.group_id).neq("id", id)
      : NONE,
    sc
      .from("date_change_requests")
      .select("created_at, new_check_in, new_check_out, price_difference, new_room_id")
      .eq("booking_id", id)
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(1),
    // A text column: the wallet RPCs write the booking's id into it.
    sc
      .from("wallet_transactions")
      .select("type, amount, description")
      .eq("reference_id", id)
      .in("type", ["commission", "refund"])
      .order("created_at", { ascending: false }),
    host ? sc.from("host_staff").select("user_id, name").eq("host_id", host.id) : NONE,
  ]);
  const others = rowsOf<{ id: string; total_price: number; amount_paid: number; status: BookingStatus; room: { name: string } | null }>(othersRes)
    .map(({ room: r, ...o }) => ({ ...o, house: r?.name ?? null }))
    .sort((a, b) => (a.house ?? "").localeCompare(b.house ?? "", "th", { numeric: true }));
  const ledger = rowsOf<{ type: string; amount: number; description: string | null }>(ledgerRes);
  const [asked] = rowsOf<Omit<DateChange, "new_house"> & { new_room_id: string | null }>(changesRes);
  const newRoomId = asked?.new_room_id && asked.new_room_id !== booking.room_id ? asked.new_room_id : null;

  // A cart is logged under its group id; what happens to one house, under that house.
  const own = [id, ...(booking.group_id ? [booking.group_id] : [])];
  const [roomsRes, logsRes] = await Promise.all([
    newRoomId ? sc.from("rooms").select("name").eq("id", newRoomId) : NONE,
    logQuery(sc, "id, entity_id, event_type, actor_type, actor_id, data, created_at", { limit: LOG_LIMIT })
      .in("entity_type", ["booking", "billing"])
      .in("entity_id", [...own, ...others.map((o) => o.id)]),
  ]);
  const [newRoom] = rowsOf<{ name: string }>(roomsRes);
  // A host confirms or cancels a whole cart through one of its houses (update-status), so that entry is this house's too.
  const forAll: string[] = [EventType.BOOKING_CONFIRMED, EventType.BOOKING_CANCELLED];
  const logs = rowsOf<LogRow>(logsRes).filter((l) => own.includes(l.entity_id) || (l.actor_type === "host" && forAll.includes(l.event_type)));
  const doneBy = await logActors(sc, logs, host, rowsOf<{ user_id: string; name: string }>(staffRes));

  return {
    booking,
    house: room?.name ?? null,
    homestay: place && { name: place.name, slug: place.slug, is_active: place.is_active },
    host: host && { id: host.id, name: host.name, phone: host.phone },
    others,
    change: asked
      ? {
          created_at: asked.created_at,
          new_check_in: asked.new_check_in,
          new_check_out: asked.new_check_out,
          price_difference: asked.price_difference,
          new_house: newRoom?.name ?? null,
        }
      : null,
    // A date change refunds the fee and takes it again on the new price, so only the sum says what was kept.
    commission: ledger.length
      ? {
          pct: ledger.find((t) => t.type === "commission")?.description?.match(/[\d.]+%/)?.[0] ?? null,
          amount: -ledger.reduce((sum, t) => sum + t.amount, 0),
        }
      : null,
    logs: logs.map((l) => ({ id: l.id, title: logTitle({ ...l, subject: null }), done_by: doneBy(l), created_at: l.created_at })),
  };
}
