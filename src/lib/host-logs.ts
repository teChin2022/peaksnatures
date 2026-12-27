import type { createServiceRoleClient } from "@/lib/supabase/server";

type ServiceClient = ReturnType<typeof createServiceRoleClient>;

/** Where a host's events sit in history_logs. Admin host detail and the Logs host filter share it. */
export interface HostLogScope {
  entityIds: string[];
  homestayIds: string[];
}

/** Host events are keyed by host id, auth user id, login email or invoice id; homestay events carry homestay_id. */
export function hostLogScope(
  host: { id: string; user_id: string; email: string },
  invoiceIds: string[],
  homestayIds: string[],
): HostLogScope {
  return { entityIds: [host.id, host.user_id, host.email, ...invoiceIds], homestayIds };
}

export interface LogQuery {
  limit: number;
  /** Only rows older than this created_at (the Logs page's cursor). */
  before?: string;
  eventType?: string;
  /** Any of these events (a topic on the Logs page). */
  eventTypes?: readonly string[];
  actorType?: string;
}

/** The newest logs matching the filters, newest first; the caller may narrow it further. */
export function logQuery(sc: ServiceClient, columns: string, q: LogQuery) {
  let query = sc.from("history_logs").select(columns).order("created_at", { ascending: false }).limit(q.limit);
  if (q.before) query = query.lt("created_at", q.before);
  if (q.eventType) query = query.eq("event_type", q.eventType);
  if (q.eventTypes) query = query.in("event_type", q.eventTypes);
  if (q.actorType) query = query.eq("actor_type", q.actorType);
  return query;
}

/**
 * The newest `limit` of a host's logs, newest first. Two indexed reads merged by id,
 * rather than an OR across two columns built as a filter string.
 */
export async function fetchHostLogs<T extends { id: string; created_at: string }>(
  sc: ServiceClient,
  scope: HostLogScope,
  columns: string,
  q: LogQuery,
): Promise<{ rows: T[]; error: unknown }> {
  const read = () => logQuery(sc, columns, q);
  const [byEntity, byHomestay] = await Promise.all([
    read().in("entity_id", scope.entityIds),
    scope.homestayIds.length ? read().in("homestay_id", scope.homestayIds) : Promise.resolve({ data: [], error: null }),
  ]);
  const error = byEntity.error ?? byHomestay.error;
  if (error) return { rows: [], error };

  const byId = new Map<string, T>();
  for (const row of [...((byEntity.data ?? []) as unknown as T[]), ...((byHomestay.data ?? []) as unknown as T[])]) {
    byId.set(row.id, row);
  }
  const rows = [...byId.values()].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, q.limit);
  return { rows, error: null };
}

/**
 * Who did each entry, as the Logs page says it: "Nok, host", "Aom, staff", "Mali, admin".
 * A failed read throws: as an empty list it would leave every admin nameless.
 */
export async function logActors(
  sc: ServiceClient,
  logs: { actor_type: string; actor_id: string | null }[],
  host: { user_id: string; name: string } | null,
  staff: { user_id: string; name: string }[],
): Promise<(log: { actor_type: string; actor_id: string | null }) => string> {
  const adminIds = [...new Set(logs.flatMap((l) => (l.actor_type === "admin" && l.actor_id ? [l.actor_id] : [])))];
  const { data, error } = adminIds.length
    ? await sc.from("platform_admins").select("user_id, name, email").in("user_id", adminIds)
    : { data: [], error: null };
  if (error) throw error;
  const admins = (data ?? []) as { user_id: string; name: string; email: string }[];

  return (l) => {
    if (l.actor_type === "guest") return "Guest";
    if (l.actor_type === "system") return "System";
    if (l.actor_type === "admin") {
      const admin = admins.find((a) => a.user_id === l.actor_id);
      return admin ? `${admin.name || admin.email}, admin` : "Admin";
    }
    // A staff login acts as "host" (081).
    const member = staff.find((s) => s.user_id === l.actor_id);
    return member ? `${member.name}, staff` : host && l.actor_id === host.user_id ? `${host.name}, host` : "Host";
  };
}
