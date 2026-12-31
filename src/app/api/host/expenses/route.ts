import { NextRequest, NextResponse } from "next/server";
import { billingTodayStr } from "@/lib/billing-dates";
import { MONTH_RE, PLATFORM_FEE_TX_TYPES, REVENUE_STATUSES, monthBounds, shiftMonth, summarizeMonth } from "@/lib/host-finance";
import type { createServiceRoleClient } from "@/lib/supabase/server";
import { ownerHost, parseExpense } from "./shared";

const NO_STORE = { "Cache-Control": "private, no-store" };

/** One Bangkok month: its figures, the bookings they count and the expenses recorded. Null when a query failed. */
async function readMonth(sc: ReturnType<typeof createServiceRoleClient>, hostId: string, homestayIds: string[], month: string) {
  const { from, to, fromTs, toTs } = monthBounds(month);
  const [bookings, wallet, invoices, expenses] = await Promise.all([
    homestayIds.length === 0
      ? { data: [], error: null }
      : sc
          .from("bookings")
          .select("id, guest_name, check_in, check_out, booking_source, total_price, amount_paid, room:rooms(name)")
          .in("homestay_id", homestayIds)
          .in("status", [...REVENUE_STATUSES])
          .gte("check_in", from)
          .lt("check_in", to)
          .order("check_in", { ascending: false })
          .order("created_at", { ascending: false }),
    sc
      .from("wallet_transactions")
      .select("amount, type")
      .eq("host_id", hostId)
      .in("type", [...PLATFORM_FEE_TX_TYPES])
      .gte("created_at", fromTs)
      .lt("created_at", toTs),
    sc
      .from("invoices")
      .select("amount")
      .eq("host_id", hostId)
      .eq("status", "paid")
      .gte("paid_at", fromTs)
      .lt("paid_at", toTs),
    sc
      .from("host_expenses")
      .select("id, spent_on, category, amount, note")
      .eq("host_id", hostId)
      .gte("spent_on", from)
      .lt("spent_on", to)
      .order("spent_on", { ascending: false })
      .order("created_at", { ascending: false }),
  ]);

  const failed = [bookings, wallet, invoices, expenses].find((r) => r.error);
  if (failed) {
    console.error("[HostExpenses] Query failed:", failed.error);
    return null;
  }

  const stays = (bookings.data as unknown as { total_price: number }[] | null) ?? [];
  const rows = (expenses.data as { id: string; spent_on: string; category: string; amount: number; note: string | null }[] | null) ?? [];
  return {
    summary: summarizeMonth({
      bookings: stays,
      walletRows: (wallet.data as { amount: number; type: string }[] | null) ?? [],
      invoices: (invoices.data as { amount: number }[] | null) ?? [],
      expenses: rows,
    }),
    bookings: stays,
    expenses: rows.map((r) => ({ ...r, amount: Number(r.amount) })),
  };
}

/**
 * GET /api/host/expenses?month=YYYY-MM — the month's profit summary (booking
 * income − platform charges − recorded expenses), the bookings and expense rows
 * behind it, and the month before's profit. The month defaults to this Bangkok
 * month.
 */
export async function GET(req: NextRequest) {
  try {
    const month = req.nextUrl.searchParams.get("month") ?? billingTodayStr().slice(0, 7);
    if (!MONTH_RE.test(month)) {
      return NextResponse.json({ error: "Invalid month" }, { status: 400 });
    }

    const owner = await ownerHost();
    if (owner instanceof NextResponse) return owner;
    const { sc, hostId } = owner;

    const homestays = await sc.from("homestays").select("id").eq("host_id", hostId);
    if (homestays.error) {
      console.error("[HostExpenses] Query failed:", homestays.error);
      return NextResponse.json({ error: "Failed to load" }, { status: 500 });
    }
    const homestayIds = ((homestays.data as { id: string }[] | null) ?? []).map((h) => h.id);

    const [current, previous] = await Promise.all([
      readMonth(sc, hostId, homestayIds, month),
      readMonth(sc, hostId, homestayIds, shiftMonth(month, -1)),
    ]);
    if (!current || !previous) {
      return NextResponse.json({ error: "Failed to load" }, { status: 500 });
    }

    return NextResponse.json(
      { month, ...current.summary, previousNet: previous.summary.net, bookings: current.bookings, expenses: current.expenses },
      { headers: NO_STORE },
    );
  } catch (error) {
    console.error("[HostExpenses] Error:", error);
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
  }
}

/** POST /api/host/expenses — record one expense for the signed-in owner. */
export async function POST(req: NextRequest) {
  try {
    const expense = parseExpense(await req.json().catch(() => null));
    if (!expense) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    const owner = await ownerHost();
    if (owner instanceof NextResponse) return owner;
    const { sc, hostId } = owner;

    const { data, error } = await sc
      .from("host_expenses")
      .insert({ host_id: hostId, ...expense } as never)
      .select("id")
      .single();
    if (error || !data) {
      console.error("[HostExpenses] Insert failed:", error);
      return NextResponse.json({ error: "Failed to save" }, { status: 500 });
    }

    return NextResponse.json({ id: (data as { id: string }).id }, { status: 201 });
  } catch (error) {
    console.error("[HostExpenses] Error:", error);
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
  }
}
