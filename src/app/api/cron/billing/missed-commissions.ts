import type { createServiceRoleClient } from "@/lib/supabase/server";
import { alertAdmins } from "@/lib/admin-alert";
import { deductCommission } from "@/lib/billing";
import { computeRoomRateTotal } from "@/lib/booking-pricing";
import { readAll } from "@/lib/read-all";

type ServiceClient = ReturnType<typeof createServiceRoleClient>;

/** Any change to a booking counts, so a failed charge has two weeks of nights to be caught. */
const LOOK_BACK_DAYS = 14;
/** Ids travel in the URL. */
const IDS_PER_READ = 100;

interface BookingRow {
  id: string;
  room_id: string | null;
  check_in: string;
  check_out: string;
  booking_source: string | null;
  commission_base: number | null;
  created_at: string;
  homestay: { host_id: string; host: { plan_type: string } | null } | null;
}

async function readByIds<T>(ids: string[], read: (ids: string[], from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const rows: T[] = [];
  for (let i = 0; i < ids.length; i += IDS_PER_READ) {
    const some = ids.slice(i, i + IDS_PER_READ);
    rows.push(...(await readAll<T>((from, to) => read(some, from, to))));
  }
  return rows;
}

/**
 * Charges confirmed bookings whose commission was never taken. The retry queue only
 * knows failures that could be saved to it; this compares the bookings with the wallet
 * ledger, so it also finds a charge lost to an outage, and the new price of a date
 * change whose refund had to be retried.
 *
 * A booking made before its host joined Commission owes nothing, and only the log of
 * plan changes tells them apart. Without that record the booking is left alone.
 */
export async function chargeMissedCommissions(sc: ServiceClient, now = new Date()): Promise<{ due: number; charged: number }> {
  const since = new Date(now.getTime() - LOOK_BACK_DAYS * 86_400_000).toISOString();
  const bookings = (
    await readAll<BookingRow>((from, to) =>
      sc
        .from("bookings")
        .select("id, room_id, check_in, check_out, booking_source, commission_base, created_at, homestay:homestays(host_id, host:hosts(plan_type))")
        .in("status", ["confirmed", "completed"])
        .gte("updated_at", since)
        .order("id")
        .range(from, to),
    )
  ).filter((b) => b.homestay?.host?.plan_type === "commission");

  const ledger = await readByIds<{ reference_id: string; type: string }>(bookings.map((b) => b.id), (ids, from, to) =>
    sc.from("wallet_transactions").select("reference_id, type").in("reference_id", ids).in("type", ["commission", "refund"]).order("id").range(from, to),
  );
  const charges = new Map<string, number>();
  const refunds = new Map<string, number>();
  for (const { reference_id, type } of ledger) {
    const counts = type === "refund" ? refunds : charges;
    counts.set(reference_id, (counts.get(reference_id) ?? 0) + 1);
  }
  const unpaid = bookings.filter((b) => (charges.get(b.id) ?? 0) <= (refunds.get(b.id) ?? 0));

  const changes = await readByIds<{ entity_id: string; created_at: string; data: { to?: string; plan_type?: string } | null }>(
    [...new Set(unpaid.map((b) => b.homestay!.host_id))],
    (ids, from, to) =>
      sc.from("history_logs").select("entity_id, created_at, data").eq("event_type", "PLAN_CHANGED").in("entity_id", ids).order("created_at", { ascending: false }).range(from, to),
  );
  /** Newest first, so the first one seen is the plan the host is on. An admin's change is logged as plan_type. */
  const joined = new Map<string, number>();
  for (const { entity_id, created_at, data } of changes) {
    if (joined.has(entity_id)) continue;
    joined.set(entity_id, (data?.to ?? data?.plan_type) === "commission" ? Date.parse(created_at) : Infinity);
  }

  // Charged once already: it owed a fee whatever the plan was before.
  const due = unpaid.filter((b) => charges.has(b.id) || Date.parse(b.created_at) >= (joined.get(b.homestay!.host_id) ?? Infinity));

  const charged: string[] = [];
  for (const b of due) {
    let base: number | undefined;
    // Saved without its base, a quick booking would be charged on the price the host typed, which may be ฿0.
    if (b.commission_base === null && b.room_id && (b.booking_source ?? "guest") !== "guest") {
      base = (await computeRoomRateTotal(sc, b.room_id, b.check_in, b.check_out)) || undefined;
      if (base) await sc.from("bookings").update({ commission_base: base } as never).eq("id", b.id);
    }
    if ((await deductCommission(b.id, base)) === "done") charged.push(b.id);
  }

  if (charged.length > 0) {
    await alertAdmins(`Commission was missing on ${charged.length} confirmed booking(s) and has been charged now: ${charged.map((id) => id.slice(0, 8)).join(", ")}`);
  }
  return { due: due.length, charged: charged.length };
}
