import { NextRequest, NextResponse, after } from "next/server";
import {
  createServerSupabaseClient,
  createServiceRoleClient,
} from "@/lib/supabase/server";
import { logEvent, EventType } from "@/lib/history-log";
import {
  beforeBill,
  billingToday,
  computeImmediateFixedRateInvoice,
  fixedRateStartDate,
  getBillingConfig,
  isValidTermMonths,
  unpaidRenewalBill,
} from "@/lib/billing";
import { LOW_WALLET_THRESHOLD } from "@/lib/wallet-thresholds";

/** Whole days left in a term, counting today. 0 once the term has ended. */
function daysRemaining(termEndsAt: string, today: Date): number {
  const end = new Date(`${termEndsAt}T00:00:00Z`).getTime();
  const diff = Math.floor((end - today.getTime()) / 86_400_000) + 1;
  return diff > 0 ? diff : 0;
}

export async function POST(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json();
    const { plan_type } = body;
    const term_months_raw = body?.term_months;

    if (!plan_type || !["commission", "fixed_rate"].includes(plan_type)) {
      return NextResponse.json({ error: "Invalid plan type. Choose commission or fixed_rate." }, { status: 400 });
    }

    let term_months: number | null = null;
    if (plan_type === "fixed_rate") {
      const config = await getBillingConfig();
      if (!config) {
        return NextResponse.json({ error: "Billing config not found" }, { status: 500 });
      }
      const parsed = Number(term_months_raw);
      if (!Number.isInteger(parsed) || !isValidTermMonths(parsed, config)) {
        return NextResponse.json(
          { error: "Invalid term_months. Pick one of the configured subscription terms." },
          { status: 400 },
        );
      }
      term_months = parsed;
    }

    const sc = createServiceRoleClient();

    const { data: host } = await sc
      .from("hosts")
      .select("id, plan_type, name, plan_free_expires_at, fixed_rate_override, fixed_rate_term_months, fixed_rate_term_ends_at, plan_pending_type, wallet_balance")
      .eq("user_id", user.id)
      .single();

    if (!host) {
      return NextResponse.json({ error: "Host not found" }, { status: 404 });
    }

    const hostRow = host as {
      id: string;
      plan_type: string;
      name: string;
      plan_free_expires_at: string | null;
      fixed_rate_override: number | null;
      fixed_rate_term_months: number | null;
      fixed_rate_term_ends_at: string | null;
      plan_pending_type: string | null;
      wallet_balance: number | null;
    };

    const today = billingToday();
    const todayStr = today.toISOString().split("T")[0];

    const { data: openRows, error: openError } = await sc
      .from("invoices")
      .select("id, amount, due_date, status, period_start, period_end, paid_at")
      .eq("host_id", hostRow.id)
      .in("status", ["pending", "overdue"])
      .order("due_date", { ascending: true });
    if (openError) {
      console.error("[Plan Switch] open invoices error:", openError);
      return NextResponse.json({ error: "Failed to switch plan" }, { status: 500 });
    }
    const openInvoices = (openRows ?? []) as { id: string; amount: number; due_date: string; status: string; period_start: string; period_end: string; paid_at: string | null }[];

    // A renewal nobody has paid for does not hold the host to that term: they are
    // priced as if it had not been issued, and it is cancelled once they pay for
    // another term (activate_fixed_rate_plan) or move to Commission (below).
    const unpaidRenewal = unpaidRenewalBill(hostRow, openInvoices);
    const typedHost = beforeBill(hostRow, unpaidRenewal);

    // A renewal extends a term that is still running. It is paid for now, like
    // any Fixed Rate purchase, and fixedRateStartDate starts it the day after
    // the paid term ends, so no day is charged twice. Once the term has ended
    // (or never existed) there is nothing to extend: the host re-activates from
    // the 1st instead.
    const isFixedRateRenewal =
      typedHost.plan_type === "fixed_rate" &&
      plan_type === "fixed_rate" &&
      !!typedHost.fixed_rate_term_ends_at &&
      typedHost.fixed_rate_term_ends_at >= todayStr;

    if (typedHost.plan_type === plan_type && plan_type !== "fixed_rate") {
      return NextResponse.json({ error: "Already on this plan" }, { status: 400 });
    }

    if (typedHost.plan_pending_type) {
      return NextResponse.json(
        { error: "A plan switch is already pending — cancel it first." },
        { status: 400 },
      );
    }

    // A fixed-rate host can't walk away from any other unpaid invoice by
    // switching to Commission, nor buy a fresh term past one — the old invoice
    // would keep blocking them either way. The debt has to be settled first.
    // Checked before the wallet gates below so the host is told to pay the
    // invoice, not to top up. A host on Commission or Free can owe one too, when
    // an admin moved them off Fixed Rate: it starts blocking again the moment
    // they are back.
    if (typedHost.plan_type === "fixed_rate" || plan_type === "fixed_rate") {
      const openInvoice = openInvoices.find((invoice) => invoice !== unpaidRenewal);
      if (openInvoice) {
        return NextResponse.json(
          {
            error: "UNPAID_INVOICE",
            invoice_id: openInvoice.id,
            amount: openInvoice.amount,
            due_date: openInvoice.due_date,
          },
          { status: 402 },
        );
      }
    }

    // Commission is deducted from the wallet per booking, so a near-empty
    // wallet goes negative on the very first booking. Gate on the same figure
    // the low-balance warning uses, rather than a second threshold that would
    // let a host through at ฿1 and straight into the red.
    if (plan_type === "commission" && (typedHost.wallet_balance ?? 0) < LOW_WALLET_THRESHOLD) {
      return NextResponse.json(
        {
          error: "WALLET_LOW",
          wallet_balance: typedHost.wallet_balance ?? 0,
          required: LOW_WALLET_THRESHOLD,
        },
        { status: 402 },
      );
    }

    // ── Starting or renewing Fixed Rate: quote now, activate on payment ──
    // Nothing is written here. The host is quoted, and POST /plan/activate
    // recomputes this same figure from the slip before anything is persisted,
    // so an abandoned payment leaves no invoice and no plan change behind.
    if (plan_type === "fixed_rate") {
      // Fixed Rate never touches the wallet, so a debt carried over from
      // Commission would never be collected — and switching would lift the
      // block that debt earned. A renewing host is already past that gate.
      if (!isFixedRateRenewal && (typedHost.wallet_balance ?? 0) < 0) {
        return NextResponse.json(
          { error: "WALLET_NEGATIVE", wallet_balance: typedHost.wallet_balance },
          { status: 402 },
        );
      }

      const config = await getBillingConfig();
      if (!config) {
        return NextResponse.json({ error: "Billing config not found" }, { status: 500 });
      }
      const quote = computeImmediateFixedRateInvoice(
        typedHost,
        config,
        term_months!,
        fixedRateStartDate(typedHost, today),
      );

      return NextResponse.json(
        { error: "PAYMENT_REQUIRED", plan_type, renewal: isFixedRateRenewal, ...quote },
        { status: 402 },
      );
    }

    // ── Switching to Commission: applies immediately ──
    // fixed_rate returned above, so plan_type is commission from here on.
    const forfeitedTermEndsAt =
      typedHost.plan_type === "fixed_rate" ? typedHost.fixed_rate_term_ends_at : null;
    const forfeitedDays = forfeitedTermEndsAt ? daysRemaining(forfeitedTermEndsAt, today) : 0;

    // The page offered this as cancelling an unpaid bill. Paid since, in another
    // tab say, going on would throw away the term that payment bought.
    if (body.invoice_id && body.invoice_id !== unpaidRenewal?.id) {
      return NextResponse.json({ error: "INVOICE_CHANGED" }, { status: 409 });
    }

    // First, and on its own: if the plan change below fails, the host is on
    // Fixed Rate with a lapsed term, which tonight's run bills again.
    if (unpaidRenewal) {
      const { data: cancelled, error: cancelError } = await sc.rpc(
        "cancel_open_invoice" as never,
        { p_invoice_id: unpaidRenewal.id, p_cancelled_by: typedHost.name } as never,
      );
      if (cancelError) {
        console.error("[Plan Switch] cancel invoice error:", cancelError);
        return NextResponse.json({ error: "Failed to switch plan" }, { status: 500 });
      }
      // Paid between the read above and here.
      if (!cancelled) {
        return NextResponse.json({ error: "INVOICE_CHANGED" }, { status: 409 });
      }
      after(() =>
        logEvent({
          entityType: "billing",
          entityId: unpaidRenewal.id,
          eventType: EventType.INVOICE_CANCELLED,
          actorType: "host",
          actorId: user.id,
          data: {
            host_id: typedHost.id,
            amount: unpaidRenewal.amount,
            period_start: unpaidRenewal.period_start,
            period_end: unpaidRenewal.period_end,
            replaced_by: "commission",
          },
          req,
        }),
      );
    }

    const { error: applyError } = await sc
      .from("hosts")
      .update({
        plan_type: "commission",
        plan_pending_type: null,
        plan_pending_effective_at: null,
        plan_pending_term_months: null,
        plan_free_expires_at: null,
        // Leaving fixed_rate behind — clear stale term fields.
        fixed_rate_term_months: null,
        fixed_rate_term_started_at: null,
        fixed_rate_term_ends_at: null,
        updated_by: typedHost.name,
      } as never)
      .eq("id", typedHost.id);

    if (applyError) {
      console.error("[Plan Switch] apply error:", applyError);
      return NextResponse.json({ error: "Failed to switch plan" }, { status: 500 });
    }

    after(async () => {
      await logEvent({
        entityType: "host",
        entityId: typedHost.id,
        eventType: EventType.PLAN_CHANGED,
        actorType: "host",
        actorId: user.id,
        data: {
          from: typedHost.plan_type,
          to: "commission",
          immediate: true,
          // The forfeiture is not recoverable from the host row once the term
          // fields are cleared, so it has to live in the audit trail.
          ...(forfeitedDays > 0
            ? {
                forfeited_days: forfeitedDays,
                forfeited_term_ends_at: forfeitedTermEndsAt,
                forfeited_term_months: typedHost.fixed_rate_term_months,
              }
            : {}),
        },
        req,
      });
    });

    return NextResponse.json({
      success: true,
      plan_type: "commission",
      applied_immediately: true,
      ...(forfeitedDays > 0 ? { forfeited_days: forfeitedDays } : {}),
    });
  } catch (err) {
    console.error("[Plan Switch] unexpected error:", err);
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
  }
}
