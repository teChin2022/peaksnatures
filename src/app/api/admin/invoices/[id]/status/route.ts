import { NextRequest, NextResponse, after } from "next/server";
import {
  createServerSupabaseClient,
  createServiceRoleClient,
} from "@/lib/supabase/server";
import { isAdmin } from "@/lib/admin";
import { logEvent, EventType } from "@/lib/history-log";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user || !(await isAdmin(user.id))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const body = await req.json();
    const { status } = body;

    if (!status || !["pending", "paid", "overdue", "cancelled"].includes(status)) {
      return NextResponse.json({ error: "Invalid status" }, { status: 400 });
    }

    const sc = createServiceRoleClient();

    // Fetch admin name
    const { data: adminRow } = await sc
      .from("platform_admins")
      .select("name")
      .eq("user_id", user.id)
      .single();
    const adminName = (adminRow as { name: string } | null)?.name || user.id;

    // Through the database function: cancelling a renewal also takes back the term
    // it had started (091).
    if (status === "cancelled") {
      const { data: row } = await sc
        .from("invoices")
        .select("host_id, amount, period_start, period_end")
        .eq("id", id)
        .maybeSingle();
      if (!row) return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
      const { host_id, amount, period_start, period_end } = row as { host_id: string; amount: number; period_start: string; period_end: string };

      const { data: cancelled, error: cancelError } = await sc.rpc(
        "cancel_open_invoice" as never,
        { p_invoice_id: id, p_cancelled_by: adminName } as never,
      );
      if (cancelError) {
        console.error("[Admin InvoiceStatus] cancel error:", cancelError);
        return NextResponse.json({ error: "Failed to cancel invoice" }, { status: 500 });
      }
      if (!cancelled) {
        return NextResponse.json({ error: "This invoice is already paid or cancelled. Reload the page." }, { status: 409 });
      }

      after(() =>
        logEvent({
          entityType: "billing",
          entityId: id,
          eventType: EventType.INVOICE_CANCELLED,
          actorType: "admin",
          actorId: user.id,
          data: { host_id, amount, period_start, period_end, cancelled_by: adminName },
          req,
        }),
      );
      return NextResponse.json({ success: true });
    }

    const updateData: Record<string, unknown> = {
      status,
      updated_by: adminName,
    };

    if (status === "paid") {
      updateData.paid_at = new Date().toISOString();
    }

    const { data: invoice, error: updateError } = await sc
      .from("invoices")
      .update(updateData as never)
      .eq("id", id)
      .neq("status", "cancelled")
      .select("id, host_id, amount, status")
      .maybeSingle();

    if (updateError) {
      console.error("[Admin InvoiceStatus] update error:", updateError);
      return NextResponse.json({ error: "Failed to update invoice" }, { status: 500 });
    }
    if (!invoice) {
      return NextResponse.json({ error: "This invoice was cancelled. Reload the page." }, { status: 409 });
    }

    const eventType = status === "paid" ? EventType.INVOICE_PAID : EventType.INVOICE_OVERDUE;

    after(async () => {
      await logEvent({
        entityType: "billing",
        entityId: id,
        eventType,
        actorType: "admin",
        actorId: user.id,
        data: {
          invoice_id: id,
          host_id: (invoice as { host_id: string }).host_id,
          status,
          marked_by: adminName,
        },
        req,
      });
    });

    return NextResponse.json({ success: true, invoice });
  } catch {
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
  }
}
