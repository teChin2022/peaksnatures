import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient, createServiceRoleClient } from "@/lib/supabase/server";
import { guestSlipPath, slipStoragePath } from "@/lib/slip-path";
import { getHostAccess } from "@/lib/host-access";

const ids = z.array(z.string().uuid()).min(1).max(100);
/** Bookings, or date-change requests. */
const schema = z.union([z.object({ booking_ids: ids }), z.object({ request_ids: ids })]);

/** Same lifetime the dashboard used when it signed slips itself. */
const SIGNED_URL_SECONDS = 60 * 60;

/**
 * POST /api/host/booking-slips — signed URLs for the payment slips of the
 * signed-in host's own bookings, or of the date-change requests on them.
 *
 * The dashboard used to sign slip paths in the browser, which needed a storage
 * policy letting every signed-in user read every slip in the bucket, any
 * tenant's (security audit 2026-11-15, F-09; policy dropped in migration 078).
 * Ownership is by booking: only bookings at this host's homestays are read,
 * and only their slips are signed.
 */
export async function POST(req: NextRequest) {
  try {
    const parsed = schema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    const supabase = await createServerSupabaseClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const sc = createServiceRoleClient();

    const access = await getHostAccess(sc, user.id);
    if (!access) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { data: homestayRows } = await sc
      .from("homestays")
      .select("id")
      .eq("host_id", access.hostId);
    const homestayIds = ((homestayRows as { id: string }[] | null) ?? []).map((h) => h.id);
    if (homestayIds.length === 0) {
      return NextResponse.json({ urls: {} }, { headers: { "Cache-Control": "private, no-store" } });
    }

    const forRequests = "request_ids" in parsed.data;
    const { data: rows } = await ("request_ids" in parsed.data
      ? sc
          .from("date_change_requests")
          .select("id, payment_slip_url, bookings!inner(homestay_id)")
          .in("id", parsed.data.request_ids)
          .in("bookings.homestay_id", homestayIds)
      : sc
          .from("bookings")
          .select("id, payment_slip_url")
          .in("id", parsed.data.booking_ids)
          .in("homestay_id", homestayIds));

    const slips = ((rows as { id: string; payment_slip_url: string | null }[] | null) ?? [])
      .map((row) => ({ id: row.id, path: (forRequests ? guestSlipPath : slipStoragePath)(row.payment_slip_url) }))
      .filter((s): s is { id: string; path: string } => s.path !== null);

    const urls: Record<string, string> = {};
    if (slips.length > 0) {
      const { data: signed } = await sc.storage
        .from("payment-slips")
        .createSignedUrls(slips.map((s) => s.path), SIGNED_URL_SECONDS);
      slips.forEach((s, i) => {
        const url = signed?.[i]?.signedUrl;
        if (url) urls[s.id] = url;
      });
    }

    return NextResponse.json({ urls }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[BookingSlips] Error:", error);
    return NextResponse.json({ error: "Failed to sign slips" }, { status: 500 });
  }
}
