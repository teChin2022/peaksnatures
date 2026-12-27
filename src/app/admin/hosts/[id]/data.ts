import { createServiceRoleClient } from "@/lib/supabase/server";
import { HOST_BLOCK_COLUMNS, hostBlockStateFrom, type HostBlockRow } from "@/lib/billing";
import { isHostBlocked } from "@/lib/plan-expiry";
import { oldestOpenInvoices, type OpenInvoice } from "@/lib/host-blocked";
import { fetchHostLogs, hostLogScope } from "@/lib/host-logs";
import { logTitle } from "@/lib/log-entry";
import { guestStanding, hostStanding, type Standing } from "../../standing";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** How far back each list on the page reaches. */
export const DETAIL_LIMITS = { wallet: 50, invoices: 24, bookings: 20, logs: 30 } as const;

export interface AdminHost extends HostBlockRow {
  id: string;
  user_id: string;
  name: string;
  email: string;
  phone: string | null;
  status: string;
  is_verified: boolean;
  created_at: string;
  commission_pct_override: number | null;
  quick_commission_pct_override: number | null;
  fixed_rate_override: number | null;
  fixed_rate_term_months: number | null;
  fixed_rate_term_ends_at: string | null;
}

export interface AdminHostDetail {
  host: AdminHost;
  blocked: boolean;
  standing: Standing;
  /** A Fixed Rate host's oldest unpaid invoice. */
  openInvoice: OpenInvoice | null;
  homestays: { id: string; name: string; slug: string; is_active: boolean; guests: Standing }[];
  staff: { id: string; name: string; email: string }[];
  wallet: {
    id: string;
    title: string;
    note: string;
    amount: number;
    balance_after: number;
    status: string;
    created_at: string;
  }[];
  invoices: {
    id: string;
    amount: number;
    period_start: string;
    period_end: string;
    status: string;
    due_date: string;
    paid_at: string | null;
    term_months: number;
  }[];
  bookings: {
    id: string;
    guest_name: string;
    check_in: string;
    check_out: string;
    total_price: number;
    status: string;
  }[];
  logs: { id: string; title: string; done_by: string; created_at: string }[];
}

type LedgerRow = {
  id: string;
  type: string;
  amount: number;
  balance_after: number;
  description: string | null;
  status: string;
  created_at: string;
  created_by: string;
  reference_id: string | null;
};
type LogRow = {
  id: string;
  event_type: string;
  actor_type: string;
  actor_id: string | null;
  data: Record<string, unknown> | null;
  created_at: string;
};

const LEDGER_TITLES: Record<string, string> = { topup: "Top-up", commission: "Commission", refund: "Refund", adjustment: "Adjustment", ai_usage: "Guest AI" };

/** What moved the wallet: whose booking, who topped it up, or the reason an admin gave. */
function ledgerNote(t: LedgerRow, guest: string | undefined): string {
  if (t.type === "topup") return `By ${t.created_by}`;
  if (t.type === "adjustment") return `${(t.description ?? "").replace(/^Admin adjustment: /, "")} · by ${t.created_by}, admin`;
  // "ค่าผู้ช่วย AI 2026-12-25 (24 คำตอบ)", from charge_guest_ai_usage (086). The admin pages are in English.
  if (t.type === "ai_usage") {
    const replies = t.description?.match(/\((\d+) คำตอบ\)/)?.[1];
    return replies ? `${replies} ${replies === "1" ? "reply" : "replies"}` : "";
  }
  // "Commission 5% on booking 1a2b3c4d": the guest says more than the id.
  const pct = t.type === "commission" && t.description?.match(/[\d.]+%/)?.[0];
  return guest ? [pct, guest].filter(Boolean).join(", ") : t.description ?? "";
}

/** A failed read throws: as an empty list it would say "No invoices" about a host who owes one. */
function rowsOf<T>({ data, error }: { data: unknown; error: unknown }): T[] {
  if (error) throw error;
  return (data as T[] | null) ?? [];
}
const NONE = Promise.resolve({ data: [], error: null });

/**
 * Everything the admin host page shows, read with the service role. The caller
 * must already have checked isAdmin. Returns null for an unknown or malformed id.
 */
export async function getAdminHostDetail(hostId: string): Promise<AdminHostDetail | null> {
  if (!UUID.test(hostId)) return null;
  const sc = createServiceRoleClient();

  const { data: hostRow, error: hostError } = await sc
    .from("hosts")
    .select(
      `id, user_id, name, email, phone, status, is_verified, created_at, commission_pct_override, quick_commission_pct_override, fixed_rate_override, fixed_rate_term_months, fixed_rate_term_ends_at, ${HOST_BLOCK_COLUMNS}`,
    )
    .eq("id", hostId)
    .maybeSingle();
  if (hostError) throw hostError;
  if (!hostRow) return null;
  const host = hostRow as AdminHost;

  const [homestaysRes, staffRes, walletRes, invoicesRes, blockState, openInvoices] = await Promise.all([
    sc.from("homestays").select("id, name, slug, is_active").eq("host_id", hostId),
    sc.from("host_staff").select("id, user_id, name, email, created_at").eq("host_id", hostId).order("created_at"),
    sc
      .from("wallet_transactions")
      .select("id, type, amount, balance_after, description, status, created_at, created_by, reference_id")
      .eq("host_id", hostId)
      .order("created_at", { ascending: false })
      .limit(DETAIL_LIMITS.wallet),
    sc
      .from("invoices")
      .select("id, amount, period_start, period_end, status, due_date, paid_at, term_months")
      .eq("host_id", hostId)
      .order("created_at", { ascending: false })
      .limit(DETAIL_LIMITS.invoices),
    // The same state the booking routes gate on, so "blocked" here means blocked there.
    hostBlockStateFrom(hostId, host, sc),
    oldestOpenInvoices(host.plan_type === "fixed_rate" ? [hostId] : [], sc),
  ]);

  const homestays = rowsOf<{ id: string; name: string; slug: string; is_active: boolean }>(homestaysRes);
  const staff = rowsOf<{ id: string; user_id: string; name: string; email: string }>(staffRes);
  const ledger = rowsOf<LedgerRow>(walletRes);
  const invoices = rowsOf<AdminHostDetail["invoices"][number]>(invoicesRes);
  const homestayIds = homestays.map((h) => h.id);
  const logScope = hostLogScope(host, invoices.map((i) => i.id), homestayIds);
  // Written only by the wallet RPCs, so these are this host's own bookings. A text column: one non-id would fail the read.
  const ledgerBookings = [
    ...new Set(ledger.flatMap((t) => (t.reference_id && UUID.test(t.reference_id) && ["commission", "refund"].includes(t.type) ? [t.reference_id] : []))),
  ];

  const [roomsRes, bookingsRes, guestsRes, logsRes] = await Promise.all([
    homestayIds.length ? sc.from("rooms").select("homestay_id, quantity, is_active").in("homestay_id", homestayIds) : NONE,
    homestayIds.length
      ? sc
          .from("bookings")
          .select("id, guest_name, check_in, check_out, total_price, status")
          .in("homestay_id", homestayIds)
          .order("created_at", { ascending: false })
          .limit(DETAIL_LIMITS.bookings)
      : NONE,
    ledgerBookings.length ? sc.from("bookings").select("id, guest_name").in("id", ledgerBookings) : NONE,
    fetchHostLogs<LogRow>(sc, logScope, "id, event_type, actor_type, actor_id, data, created_at", { limit: DETAIL_LIMITS.logs }),
  ]);
  if (logsRes.error) throw logsRes.error;
  const rooms = rowsOf<{ homestay_id: string; quantity: number; is_active: boolean }>(roomsRes);
  const guestOf = new Map(rowsOf<{ id: string; guest_name: string }>(guestsRes).map((b) => [b.id, b.guest_name]));

  const adminIds = [...new Set(logsRes.rows.flatMap((l) => (l.actor_type === "admin" && l.actor_id ? [l.actor_id] : [])))];
  const admins = rowsOf<{ user_id: string; name: string; email: string }>(
    adminIds.length ? await sc.from("platform_admins").select("user_id, name, email").in("user_id", adminIds) : await NONE,
  );
  /** As the Logs page says it: "Nok, host", "Aom, staff", "Mali, admin". */
  const doneBy = (l: LogRow): string => {
    if (l.actor_type === "guest") return "Guest";
    if (l.actor_type === "system") return "System";
    if (l.actor_type === "admin") {
      const admin = admins.find((a) => a.user_id === l.actor_id);
      return admin ? `${admin.name || admin.email}, admin` : "Admin";
    }
    // A staff login acts as "host" (081).
    const member = staff.find((s) => s.user_id === l.actor_id);
    return member ? `${member.name}, staff` : l.actor_id === host.user_id ? `${host.name}, host` : "Host";
  };

  const blocked = isHostBlocked(blockState);
  const openInvoice = openInvoices.get(hostId) ?? null;
  const standing = hostStanding(host, blocked, openInvoice ?? undefined);

  return {
    host,
    blocked,
    standing,
    openInvoice,
    homestays: homestays.map((h) => ({
      ...h,
      guests: guestStanding({ is_active: h.is_active, rooms: rooms.filter((r) => r.homestay_id === h.id) }, standing),
    })),
    staff: staff.map(({ id, name, email }) => ({ id, name, email })),
    wallet: ledger.map((t) => ({
      id: t.id,
      title: LEDGER_TITLES[t.type] ?? t.type,
      note: ledgerNote(t, guestOf.get(t.reference_id ?? "")),
      amount: t.amount,
      balance_after: t.balance_after,
      status: t.status,
      created_at: t.created_at,
    })),
    invoices,
    bookings: rowsOf<AdminHostDetail["bookings"][number]>(bookingsRes),
    logs: logsRes.rows.map((l) => ({ id: l.id, title: logTitle({ ...l, subject: null }), done_by: doneBy(l), created_at: l.created_at })),
  };
}
