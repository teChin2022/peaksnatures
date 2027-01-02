import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { createRateLimiter } from "@/lib/rate-limit";
import { hostBlockStateFrom, HOST_BLOCK_COLUMNS, type HostBlockRow } from "@/lib/billing";
import { isHostBlocked } from "@/lib/plan-expiry";
import { isHostApproved } from "@/lib/public-host";
import { guestBookingModeOf } from "@/lib/quick-booking";
import { getDepositForMonth } from "@/lib/get-deposit";
import type { Host } from "@/types/database";

const holdRateLimit = createRateLimiter({ limit: 10, windowMs: 60_000, name: "bookings-hold" });

const holdSchema = z.object({
  room_id: z.string().uuid(),
  check_in: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format"),
  check_out: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format"),
  session_id: z.string().min(1, "Session ID is required"),
  guest_phone: z.string().trim().optional(),
  // What the guest's page shows. Optional: a tab opened before these were sent still holds.
  booking_mode: z.enum(["normal", "quick", "both"]).optional(),
  payment_type: z.enum(["full", "deposit"]).optional(),
});

type HoldHost = HostBlockRow & Pick<Host, "status" | "guest_booking_mode" | "deposit_amount" | "deposit_by_month">;
const refuse = (error: string, message: string) => NextResponse.json({ error, message }, { status: 403 });

export async function POST(req: NextRequest) {
  try {
    // Rate limit by IP to prevent hold DoS
    const rateLimited = await holdRateLimit.check(req);
    if (rateLimited) return rateLimited;

    const body = await req.json();
    const parsed = holdSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid hold data" },
        { status: 400 }
      );
    }

    const { room_id, check_in, check_out, session_id, guest_phone, booking_mode, payment_type } = parsed.data;
    const supabase = createServiceRoleClient();

    // The last step before the QR, so whatever the host has stopped or changed is refused here, before the
    // guest pays. The booking routes rely on it: to them, a live hold means the checkout began earlier.
    const { data: roomRow } = await supabase
      .from("rooms")
      .select(`homestays(host_id, hosts(${HOST_BLOCK_COLUMNS}, status, guest_booking_mode, deposit_amount, deposit_by_month))`)
      .eq("id", room_id)
      .single();
    const homestay = (roomRow as unknown as { homestays: { host_id: string; hosts: HoldHost | null } | null } | null)?.homestays;
    const host = homestay?.hosts;
    if (host) {
      if (!isHostApproved(host) || isHostBlocked(await hostBlockStateFrom(homestay.host_id, host, supabase))) {
        return refuse("HOST_BLOCKED", "This homestay is not taking new bookings.");
      }
      if (booking_mode && booking_mode !== guestBookingModeOf(host)) {
        return refuse("BOOKING_MODE_CHANGED", "This homestay has changed how it takes bookings.");
      }
      if (payment_type === "deposit" && getDepositForMonth(host, new Date(check_in)) <= 0) {
        return refuse("DEPOSIT_OFF", "This homestay does not take a deposit for these dates.");
      }
    }

    const { data, error } = await supabase.rpc(
      "acquire_booking_hold" as never,
      {
        p_room_id: room_id,
        p_check_in: check_in,
        p_check_out: check_out,
        p_session_id: session_id,
        p_hold_minutes: 10,
        p_guest_phone: guest_phone || null,
      } as never
    );

    if (error) {
      console.error("Hold acquisition error:", error);

      if (error.message?.includes("DATES_UNAVAILABLE")) {
        return NextResponse.json(
          { error: "DATES_UNAVAILABLE", message: "These dates are no longer available." },
          { status: 409 }
        );
      }

      if (error.message?.includes("DATES_BLOCKED")) {
        return NextResponse.json(
          { error: "DATES_BLOCKED", message: "Some of these nights are closed." },
          { status: 409 }
        );
      }

      if (error.message?.includes("DATES_HELD")) {
        return NextResponse.json(
          { error: "DATES_HELD", message: "These dates are currently being booked by another guest." },
          { status: 409 }
        );
      }

      if (error.message?.includes("ROOM_NOT_FOUND")) {
        return NextResponse.json(
          { error: "ROOM_NOT_FOUND", message: "Room not found." },
          { status: 404 }
        );
      }

      return NextResponse.json(
        { error: "Failed to acquire hold" },
        { status: 500 }
      );
    }

    // Calculate expires_at for the client countdown
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    return NextResponse.json(
      { hold_id: data, expires_at: expiresAt },
      { status: 200 }
    );
  } catch (error) {
    console.error("Hold API error:", error);
    return NextResponse.json(
      { error: "Failed to acquire hold" },
      { status: 500 }
    );
  }
}

const deleteSchema = z.object({
  hold_id: z.string().uuid().optional(),
  session_id: z.string().min(1),
});

export async function DELETE(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = deleteSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid request" },
        { status: 400 }
      );
    }

    const { hold_id, session_id } = parsed.data;
    const supabase = createServiceRoleClient();

    // Release a single hold when hold_id is given, otherwise every hold in the
    // session — a multi-room cart holds several rooms under one session id.
    let query = supabase.from("booking_holds").delete().eq("session_id", session_id);
    if (hold_id) query = query.eq("id", hold_id);
    await query;

    return NextResponse.json({ released: true });
  } catch (error) {
    console.error("Hold release error:", error);
    return NextResponse.json(
      { error: "Failed to release hold" },
      { status: 500 }
    );
  }
}
