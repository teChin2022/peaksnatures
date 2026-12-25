import { NextRequest, NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { z } from "zod";
import { createServerSupabaseClient, createServiceRoleClient } from "@/lib/supabase/server";
import { logEvent, EventType } from "@/lib/history-log";
import { computeRoomRateTotal, splitProportional } from "@/lib/booking-pricing";
import { deductCommission } from "@/lib/billing";
import { getHostAccess } from "@/lib/host-access";
import { INTL_PHONE_RE } from "@/lib/utils";

const houseSchema = z.object({
  room_id: z.string().uuid(),
  num_guests: z.number().int().min(1),
});

const quickBookingSchema = z.object({
  homestay_id: z.string().uuid(),
  guest_name: z.string().min(1, "Name is required"),
  guest_email: z.string().email().optional().or(z.literal("")),
  guest_phone: z.string().regex(INTL_PHONE_RE, "Invalid phone"),
  check_in: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format"),
  check_out: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format"),
  total_price: z.number().int().min(0).optional().default(0),
  amount_paid: z.number().int().min(0).optional(),
  // "guest" marks a guest booking and selects the guest commission rate.
  booking_source: z.string().refine((s) => s !== "guest", "Reserved booking source").optional().default("other"),
  notes: z.string().optional(),
}).and(
  // One house sends room_id + num_guests. Several houses for one guest send
  // `rooms`, are saved together or not at all, and share the one price.
  z.union([
    z.object({
      rooms: z.array(houseSchema).min(2).max(50).refine(
        (rooms) => new Set(rooms.map((r) => r.room_id)).size === rooms.length,
        "Duplicate house",
      ),
    }),
    houseSchema.transform((house) => ({ rooms: [house] })),
  ]),
);

type ServiceClient = ReturnType<typeof createServiceRoleClient>;

/** True when guests at checkout, plus the bookings already there, fill the house for these dates. */
async function isHeldByGuests(
  supabase: ServiceClient,
  roomId: string,
  quantity: number,
  checkIn: string,
  checkOut: string,
): Promise<boolean> {
  const { count: holdCount } = await supabase
    .from("booking_holds")
    .select("id", { count: "exact", head: true })
    .eq("room_id", roomId)
    .lt("check_in", checkOut)
    .gt("check_out", checkIn)
    .gt("expires_at", new Date().toISOString());
  if (!holdCount) return false;

  const { count: bookingCount } = await supabase
    .from("bookings")
    .select("id", { count: "exact", head: true })
    .eq("room_id", roomId)
    .in("status", ["pending", "confirmed", "verified"])
    .lt("check_in", checkOut)
    .gt("check_out", checkIn);
  return (bookingCount || 0) + holdCount >= quantity;
}

export async function POST(req: NextRequest) {
  try {
    const userClient = await createServerSupabaseClient();
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json();
    const parsed = quickBookingSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid booking data" },
        { status: 400 }
      );
    }

    const data = parsed.data;

    // The host enters an agreed price (total_price) and what the guest actually
    // handed over (amount_paid); the shortfall becomes the balance shown on the
    // booking. Omitting amount_paid means paid in full — the pre-existing API
    // contract. Clamped to total_price so a bad client can't record an overpayment.
    const amountPaid = Math.min(Math.max(data.amount_paid ?? data.total_price, 0), data.total_price);
    const paymentType = amountPaid < data.total_price ? "deposit" : "full";

    const supabase = createServiceRoleClient();

    // The host this user owns or is staff of
    const access = await getHostAccess(supabase, user.id);
    const { data: hostRow } = access
      ? await supabase.from("hosts").select("id, name").eq("id", access.hostId).single()
      : { data: null };

    if (!hostRow) {
      return NextResponse.json({ error: "Host not found" }, { status: 404 });
    }

    const host = hostRow as { id: string; name: string };

    // Check if host is soft-blocked
    const [{ isHostBlocked }, { getHostBlockState }] = await Promise.all([
      import("@/lib/plan-expiry"),
      import("@/lib/billing"),
    ]);
    const blockState = await getHostBlockState(host.id);
    if (blockState && isHostBlocked(blockState)) {
      return NextResponse.json(
        { error: "Your account is temporarily blocked. Please settle billing to continue." },
        { status: 403 }
      );
    }

    const { data: homestayRow } = await supabase
      .from("homestays")
      .select("id")
      .eq("id", data.homestay_id)
      .eq("host_id", host.id)
      .single();

    if (!homestayRow) {
      return NextResponse.json({ error: "Homestay not found or not owned by host" }, { status: 403 });
    }

    // The booking RPCs look a house up by id alone and house ids are public,
    // so tie every house to the host's homestay here.
    const houses = await Promise.all(
      data.rooms.map(async (house) => {
        const { data: roomRow } = await supabase
          .from("rooms")
          .select("homestay_id, quantity")
          .eq("id", house.room_id)
          .single();
        return { ...house, room: roomRow as { homestay_id: string; quantity: number | null } | null };
      }),
    );
    if (houses.some((h) => h.room?.homestay_id !== data.homestay_id)) {
      return NextResponse.json({ error: "ROOM_NOT_FOUND" }, { status: 404 });
    }

    // Validate dates
    const checkIn = new Date(data.check_in);
    const checkOut = new Date(data.check_out);
    const nights = Math.round((checkOut.getTime() - checkIn.getTime()) / (1000 * 60 * 60 * 24));

    if (nights <= 0) {
      return NextResponse.json({ error: "Invalid date range" }, { status: 400 });
    }

    // Check for active booking holds from other sessions
    const held = await Promise.all(
      houses.map((h) => isHeldByGuests(supabase, h.room_id, h.room?.quantity || 0, data.check_in, data.check_out)),
    );
    const heldHouse = houses.find((_, i) => held[i]);
    if (heldHouse) {
      return NextResponse.json(
        {
          error: "DATES_HELD",
          message: "These dates are currently being booked by a guest.",
          room_id: heldHouse.room_id,
        },
        { status: 409 }
      );
    }

    // Commission base: each house's own configured rate for these dates, not the
    // host-entered total_price (an OTA/walk-in figure that defaults to 0). Also
    // the weight that splits one price across several houses.
    const rates = await Promise.all(
      houses.map((h) => computeRoomRateTotal(supabase, h.room_id, data.check_in, data.check_out)),
    );
    const isGroup = houses.length > 1;

    const shared = {
      p_homestay_id: data.homestay_id,
      p_guest_name: data.guest_name,
      p_guest_email: data.guest_email || "",
      p_guest_phone: data.guest_phone,
      p_guest_province: null,
      p_total_price: data.total_price,
      p_status: "confirmed",
      p_easyslip_verified: true,
      p_payment_slip_hash: `quick_${Date.now()}`,
      p_slip_trans_ref: null,
      p_payment_slip_url: null,
      p_easyslip_response: null,
      p_session_id: null,
      p_notes: data.notes || null,
      p_payment_type: paymentType,
      p_amount_paid: amountPaid,
      p_created_by: host.name,
      p_booking_source: data.booking_source,
      p_discount_amount: 0,
    };

    // Use atomic RPC — overlap/blocked checks as regular bookings
    let rpcCall;
    if (isGroup) {
      const totals = splitProportional(data.total_price, rates.map((rate) => rate ?? 0));
      // Split by the totals, so rounding never marks a house paid above its price.
      const paid = splitProportional(amountPaid, totals);
      rpcCall = supabase.rpc("create_booking_group_atomic" as never, {
        ...shared,
        p_items: houses.map((h, i) => ({
          room_id: h.room_id,
          check_in: data.check_in,
          check_out: data.check_out,
          num_guests: h.num_guests,
          total_price: totals[i],
          amount_paid: paid[i],
          discount_amount: 0,
          selected_options: [],
        })),
      } as never);
    } else {
      rpcCall = supabase.rpc("create_booking_atomic" as never, {
        ...shared,
        p_room_id: houses[0].room_id,
        p_check_in: data.check_in,
        p_check_out: data.check_out,
        p_num_guests: houses[0].num_guests,
        p_selected_options: [],
      } as never);
    }
    // The new booking's id, or the group's when there are several houses
    const { data: createdId, error: rpcError } = await rpcCall;

    if (rpcError) {
      console.error("Quick booking error:", rpcError);

      // The group RPC names the house that failed: "DATES_BLOCKED:<room id>"
      const dates = /(DATES_UNAVAILABLE|DATES_BLOCKED)(?::([\w-]+))?/.exec(rpcError.message ?? "");
      if (dates) {
        return NextResponse.json({ error: dates[1], room_id: dates[2] }, { status: 409 });
      }
      if (rpcError.message?.includes("ROOM_NOT_FOUND")) {
        return NextResponse.json(
          { error: "ROOM_NOT_FOUND" },
          { status: 404 }
        );
      }

      return NextResponse.json(
        { error: "Failed to create booking" },
        { status: 500 }
      );
    }

    // Before the steps below, which can still throw: the dates are taken from here on.
    revalidateTag(`booking-availability:${data.homestay_id}`, { expire: 0 });

    let created = [{ id: createdId as string, room_id: houses[0].room_id }];
    if (isGroup) {
      const { data: members, error: membersError } = await supabase
        .from("bookings")
        .select("id, room_id")
        .eq("group_id", createdId as string);
      if (membersError || !members) {
        console.error("[QuickBooking] Group saved but not read back; its commission was not charged:", createdId, membersError);
      }
      created = (members as unknown as typeof created | null) ?? [];
    }

    for (const { id, room_id } of created) {
      const commissionBase = rates[houses.findIndex((h) => h.room_id === room_id)];
      const hasBase = Boolean(commissionBase && commissionBase > 0);
      if (hasBase) {
        // Stored on the row so a retry from the billing queue reuses the same base.
        const { error: baseError } = await supabase
          .from("bookings")
          .update({ commission_base: commissionBase } as never)
          .eq("id", id);
        if (baseError) {
          // Not fatal — the base is passed to deductCommission directly below, so
          // this booking is still charged correctly. Only a later retry would
          // lose it, hence the loud log.
          console.error("[QuickBooking] Failed to persist commission_base:", baseError);
        }
      } else {
        console.warn("[QuickBooking] No room rate resolved; commission falls back to total_price", {
          booking_id: id,
          room_id,
        });
      }

      // Commission deduction is financial — run synchronously before responding,
      // matching POST /api/bookings. No-ops for free and fixed-rate hosts.
      await deductCommission(id, hasBase ? commissionBase! : undefined);
    }

    // Fetch created booking (any house opens the whole group's card)
    const { data: booking } = created[0]
      ? await supabase.from("bookings").select("*").eq("id", created[0].id).single()
      : { data: null };

    // Log event
    try {
      await logEvent({
        entityType: "booking",
        entityId: createdId as string,
        eventType: EventType.BOOKING_CONFIRMED,
        actorType: "host",
        actorId: user.id,
        data: {
          booking_source: data.booking_source,
          guest_name: data.guest_name,
          check_in: data.check_in,
          check_out: data.check_out,
          total_price: data.total_price,
          amount_paid: amountPaid,
          quick_booking: true,
          ...(isGroup ? { room_count: houses.length, room_ids: houses.map((h) => h.room_id) } : {}),
        },
      });
    } catch (logErr) {
      console.error("Log error (non-blocking):", logErr);
    }

    return NextResponse.json({ booking }, { status: 201 });
  } catch (error) {
    console.error("Quick booking error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
