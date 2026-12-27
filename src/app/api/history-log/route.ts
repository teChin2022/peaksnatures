import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient, createServiceRoleClient } from "@/lib/supabase/server";
import { logEvent, EventType } from "@/lib/history-log";
import { getHostAccess } from "@/lib/host-access";

/**
 * What the dashboard may log from the browser, and what each entry is about. Everything else is logged
 * by the route that does it. The caller's own entity_type is not used: the admin pages find entries by it.
 */
const ABOUT = {
  [EventType.HOST_LOGOUT]: "login",
  [EventType.PROFILE_UPDATED]: "host",
  [EventType.PROPERTY_CREATED]: "homestay",
  [EventType.PROPERTY_UPDATED]: "homestay",
  // Its row is gone, so its id cannot be checked: the entry keeps the name and sits under the homestay.
  [EventType.ROOM_DELETED]: "homestay",
  [EventType.ROOM_CREATED]: "room",
  [EventType.ROOM_UPDATED]: "room",
  [EventType.PRICE_UPDATED]: "room",
  [EventType.PROMO_CODE_CREATED]: "promo_code",
  [EventType.PROMO_CODE_UPDATED]: "promo_code",
  [EventType.CHECKOUT]: "booking",
} as const;
const TABLES = { room: "rooms", promo_code: "promo_codes", booking: "bookings" } as const;

const bodySchema = z.object({
  event_type: z.enum(Object.keys(ABOUT) as [keyof typeof ABOUT, ...(keyof typeof ABOUT)[]]),
  homestay_id: z.guid().nullish(),
  entity_id: z.string().min(1),
  data: z.record(z.string(), z.unknown()).nullish(),
});

/**
 * POST /api/history-log
 * Dashboard pages that write to Supabase from the browser log it here: always as the
 * signed-in person, and only about the host they own or work for.
 */
export async function POST(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid event" }, { status: 400 });
    }
    const { event_type: eventType, homestay_id: homestayId, entity_id: entityId, data } = parsed.data;
    const about = ABOUT[eventType];
    const log = (entityType: string, entityId: string, details: Record<string, unknown> = data ?? {}) =>
      logEvent({ homestayId: homestayId ?? null, entityType, entityId, eventType, actorType: "host", actorId: user.id, data: details, req });

    if (about === "login") {
      // Any login may sign out, also one whose host is still waiting for approval.
      await logEvent({ entityType: "host", entityId: user.id, eventType, actorType: "host", actorId: user.id, data: { email: user.email }, req });
      return NextResponse.json({ success: true });
    }

    const sc = createServiceRoleClient();
    const access = await getHostAccess(sc, user.id);
    if (!access) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    if (about === "host") {
      await log("host", access.hostId);
      return NextResponse.json({ success: true });
    }

    if (!homestayId) {
      return NextResponse.json({ error: "Invalid event" }, { status: 400 });
    }
    const { data: homestay } = await sc.from("homestays").select("id").eq("id", homestayId).eq("host_id", access.hostId).maybeSingle();
    if (!homestay) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    if (about === "homestay") {
      await log("homestay", homestayId);
      return NextResponse.json({ success: true });
    }

    if (!z.guid().safeParse(entityId).success) {
      return NextResponse.json({ error: "Invalid event" }, { status: 400 });
    }
    const { data: item } = await sc.from(TABLES[about]).select("id").eq("id", entityId).eq("homestay_id", homestayId).maybeSingle();
    if (!item) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    await log(about, entityId);
    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json(
      { error: "Failed to log event" },
      { status: 500 }
    );
  }
}
