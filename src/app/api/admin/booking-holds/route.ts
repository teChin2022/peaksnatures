import { NextRequest, NextResponse, after } from "next/server";
import {
  createServerSupabaseClient,
  createServiceRoleClient,
} from "@/lib/supabase/server";
import { isAdmin } from "@/lib/admin";
import { logEvent, EventType } from "@/lib/history-log";

export async function GET(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user || !(await isAdmin(user.id))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const sc = createServiceRoleClient();
    const now = new Date();

    // An expired hold keeps nothing (the next guest's hold sweeps it away), so it is not listed.
    const { data: holds, error } = await sc
      .from("booking_holds")
      .select("id, check_in, check_out, guest_phone, expires_at, room:rooms(name, homestay:homestays(name))")
      .gt("expires_at", now.toISOString())
      .order("expires_at", { ascending: true });

    if (error) {
      console.error("[Admin BookingHolds] query error:", error);
      return NextResponse.json({ error: "Failed to fetch holds" }, { status: 500 });
    }

    const data = (holds as unknown as {
      id: string; check_in: string; check_out: string; guest_phone: string | null; expires_at: string;
      room: { name: string; homestay: { name: string } | null } | null;
    }[]).map(({ room, expires_at, ...h }) => ({
      ...h,
      house_name: room?.name ?? null,
      homestay_name: room?.homestay?.name ?? null,
      // Counted here, on the clock that set it.
      minutes_left: Math.max(1, Math.ceil((Date.parse(expires_at) - now.getTime()) / 60_000)),
    }));

    return NextResponse.json({ data }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("[Admin BookingHolds] error:", error);
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user || !(await isAdmin(user.id))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await req.json();
    if (!id || typeof id !== "string") {
      return NextResponse.json({ error: "Missing hold id" }, { status: 400 });
    }

    const sc = createServiceRoleClient();
    const { data: deleted, error } = await sc
      .from("booking_holds")
      .delete()
      .eq("id", id)
      .select("room_id, check_in, check_out")
      .maybeSingle();

    if (error) {
      console.error("[Admin BookingHolds] delete error:", error);
      return NextResponse.json({ error: "Failed to delete hold" }, { status: 500 });
    }

    const hold = deleted as { room_id: string; check_in: string; check_out: string } | null;
    if (hold) {
      after(() =>
        logEvent({
          entityType: "booking_hold",
          entityId: id,
          eventType: EventType.BOOKING_HOLD_RELEASED,
          actorType: "admin",
          actorId: user.id,
          data: { room_id: hold.room_id, check_in: hold.check_in, check_out: hold.check_out },
          req,
        }),
      );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[Admin BookingHolds] error:", error);
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
  }
}
