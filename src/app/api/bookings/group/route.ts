import { NextRequest, NextResponse } from "next/server";
import { after } from "next/server";
import { revalidateTag } from "next/cache";
import { z } from "zod";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { deleteBookingDraft } from "@/lib/booking-draft-server";
import {
  sendGroupBookingConfirmationEmail,
  sendGroupQuickBookingEmail,
  sendGroupHostLineNotification,
  sendGroupHostSmsNotification,
  dispatchGroupHostNotification,
  buildGroupBookingMessage,
  buildGroupBookingEmail,
  sendRecommenderPromoUsedNotification,
  type HostNotificationType,
} from "@/lib/notifications";
import { loadGroupBookingDetails } from "@/lib/booking-group-details";
import type { Booking, PromoCode } from "@/types/database";
import { guestCountsSchema, verifyRoomLineItem, splitProportional, type LineItemInput } from "@/lib/booking-pricing";
import { getDepositForMonth } from "@/lib/get-deposit";
import { logEvent, EventType } from "@/lib/history-log";
import { deductCommission } from "@/lib/billing";
import { claimVerifiedSlip, releaseVerifiedSlip } from "@/lib/verified-slips";
import { guestSlipPath } from "@/lib/slip-path";
import { isHostApproved } from "@/lib/public-host";
import { holdsStays } from "@/lib/booking-holds";
import { guardGuestBookingMode, quickBookingRateLimit } from "../guest-quick";
import { computeCommissionAmount, computePromoDiscount, evaluatePromoCode } from "@/lib/promo-codes";

const groupSchema = z.object({
  homestay_id: z.string().uuid(),
  // Same caps as the draft route and the booking form's maxLength.
  guest_name: z.string().min(1, "Name is required").max(200),
  guest_email: z.string().email("Valid email required"),
  guest_phone: z.string().min(1, "Phone is required"),
  guest_province: z.string().optional(),
  notes: z.string().max(2000).optional(),
  locale: z.string().optional(),
  payment_type: z.enum(["full", "deposit"]).optional().default("full"),
  // What the guest was asked to transfer. Used only when a deposit or a discount has gone since.
  amount_paid: z.number().int().min(0).optional(),
  promo_code_id: z.string().uuid().optional(),
  session_id: z.string().optional(),
  // Slip verification data (slip verified ONCE for the combined amount).
  // Required unless this is a guest quick booking (`quick`): the host checks
  // payment by hand and no slip is sent.
  slip_hash: z.string().min(1, "Slip hash is required").optional(),
  slip_trans_ref: z.string().nullable().optional(),
  payment_slip_url: z.string().nullable().optional(),
  easyslip_response: z.unknown().optional(),
  // No `easyslip_verified`: decided on the server (claimVerifiedSlip below).
  items: z
    .array(
      z.object({
        room_id: z.string().uuid(),
        check_in: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format"),
        check_out: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format"),
        num_guests: z.number().int().min(1),
        guest_pricing_ids: z.array(z.string().uuid()).max(20).optional(),
        guest_counts: guestCountsSchema.optional(),
        selected_options: z
          .array(
            z.object({
              id: z.string().uuid(),
              name: z.string(),
              price: z.number().int().min(0),
              unit_price: z.number().int().min(0).optional(),
              pricing_type: z.enum(["per_night", "per_time"]).optional(),
            }),
          )
          .optional()
          .default([]),
        total_price: z.number().int().min(0).optional(),
      }),
    )
    .min(1, "At least one room is required"),
  // Guest quick booking: needs a host on `quick` or `both`. The server then
  // ignores every slip field sent with it.
  quick: z.boolean().optional(),
  turnstile_token: z.string().optional(),
}).superRefine((d, ctx) => {
  if (!d.quick && !d.slip_hash) {
    ctx.addIssue({ code: "custom", path: ["slip_hash"], message: "Slip hash is required" });
  }
});

async function sendGroupNotifications(
  groupId: string,
  supabase: ReturnType<typeof createServiceRoleClient>,
  locale: string,
  isVerified: boolean,
  quick: boolean,
) {
  try {
    const details = await loadGroupBookingDetails(supabase, groupId);
    if (!details) return;
    const { items } = details;

    // A quick booking has no slip to talk about: its own guest email (what to
    // transfer, where to send the slip) and its own host wording.
    const hostNotifType: HostNotificationType = quick ? "quick" : isVerified ? "confirmed" : "flagged";

    if (quick) {
      await sendGroupQuickBookingEmail(details, locale);
    } else {
      await sendGroupBookingConfirmationEmail(details, locale, isVerified ? "confirmed" : "pending");
    }

    const statusLabel = hostNotifType === "confirmed" ? "ยืนยันแล้ว" : hostNotifType === "quick" ? "จองด่วน รอตรวจสลิป" : "รอตรวจสอบ";
    await dispatchGroupHostNotification(
      details,
      () => sendGroupHostSmsNotification(details, hostNotifType),
      () => sendGroupHostLineNotification(details, hostNotifType),
      `การจองใหม่ (${items.length} หลัง) — ${statusLabel}`,
      () => buildGroupBookingMessage(details, hostNotifType),
      () => buildGroupBookingEmail(details, hostNotifType),
    );
  } catch (error) {
    console.error("Group notification error (non-blocking):", error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = groupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid booking data" },
        { status: 400 },
      );
    }
    const data = parsed.data;
    const quick = data.quick === true;
    if (quick) {
      const limited = await quickBookingRateLimit.check(req);
      if (limited) return limited;
    }
    const supabase = createServiceRoleClient();
    const locale = data.locale || "th";

    // Homestay + host config (block check + deposit) in one query.
    const { data: hsRow } = await supabase
      .from("homestays")
      .select("host_id, promo_codes_enabled, hosts(deposit_amount, deposit_by_month, guest_booking_mode, promptpay_id, bank_account_number, status)")
      .eq("id", data.homestay_id)
      .single();
    const homestayRow = hsRow as unknown as {
      host_id: string;
      promo_codes_enabled: boolean;
      hosts: {
        deposit_amount: number;
        deposit_by_month: Record<string, number> | null;
        guest_booking_mode: string | null;
        promptpay_id: string | null;
        bank_account_number: string | null;
        status: string | null;
      } | null;
    } | null;
    if (!homestayRow) {
      return NextResponse.json({ error: "Homestay not found" }, { status: 404 });
    }

    // Only an admin-approved host takes bookings (audit F-14).
    if (!isHostApproved(homestayRow.hosts)) {
      return NextResponse.json(
        { error: "This homestay is not available for bookings", code: "HOST_BLOCKED" },
        { status: 403 }
      );
    }
    // Soft-block check (expired plan / overdue invoice / overdrawn wallet).
    // A guest already at the QR when that happened may have paid: their live holds still book.
    if (homestayRow.host_id) {
      const [{ isHostBlocked }, { getHostBlockState }] = await Promise.all([
        import("@/lib/plan-expiry"),
        import("@/lib/billing"),
      ]);
      const blockState = await getHostBlockState(homestayRow.host_id);
      if (blockState && isHostBlocked(blockState) && !(await holdsStays(supabase, data.session_id, data.items))) {
        return NextResponse.json(
          { error: "This homestay is temporarily unavailable for new bookings", code: "HOST_BLOCKED" },
          { status: 403 },
        );
      }
    }

    // Which way this host takes bookings, decided here and not by the client.
    const modeError = await guardGuestBookingMode({
      supabase,
      homestayId: data.homestay_id,
      hostMode: homestayRow.hosts?.guest_booking_mode,
      quick,
      guestPhone: data.guest_phone,
      turnstileToken: data.turnstile_token,
      sessionId: data.session_id,
      stays: data.items,
    });
    if (modeError) return modeError;
    if (quick) {
      // Nothing was verified, whatever the client says: pending, no slip on
      // file, no commission until the host confirms each member.
      data.slip_hash = undefined;
      data.slip_trans_ref = null;
      data.payment_slip_url = null;
      data.easyslip_response = undefined;
    }

    // ---- Per-item server price re-verification (never trust client) ----
    const verified = [];
    for (const item of data.items) {
      const result = await verifyRoomLineItem(supabase, data.homestay_id, item as LineItemInput, locale);
      if (!result.ok) {
        return NextResponse.json({ error: result.error }, { status: result.status });
      }
      verified.push(result.data);
    }

    // With a slip the guest may have paid already: keep the booking, for the host to check.
    const overLimit = verified.some((v) => v.over_limit);
    if (overLimit && !data.slip_hash) {
      return NextResponse.json({ error: "More guests than this house takes", code: "GUEST_LIMIT" }, { status: 400 });
    }

    const combinedSubtotal = verified.reduce((sum, v) => sum + v.gross, 0);
    const weights = verified.map((v) => v.gross);

    // ---- Promo (resolved once against the combined subtotal) ----
    // The checkout checks the code again right before the QR, so the guest may have paid by now: never refuse
    // for it. One that stopped working since keeps the price they paid. One that is gone, or that this guest
    // has used, gives no discount. Either way the host checks the booking.
    let combinedDiscount = 0;
    let promoState: { promo: PromoCode; discount: number; subtotal: number } | null = null;
    let forHost = overLimit;
    let discountLost = false;
    if (data.promo_code_id) {
      const { data: promoRow } = await supabase
        .from("promo_codes")
        .select("*")
        .eq("id", data.promo_code_id)
        .eq("homestay_id", data.homestay_id)
        .maybeSingle();
      const promo = promoRow as unknown as PromoCode | null;
      let used = false;
      if (promo?.one_use_per_guest) {
        const phone = data.guest_phone.trim();
        const email = data.guest_email.trim().toLowerCase();
        const { data: existing } = await supabase
          .from("promo_redemptions")
          .select("id")
          .eq("promo_code_id", promo.id)
          .or(`guest_phone.eq.${phone},guest_email.eq.${email}`)
          .limit(1);
        used = !!existing && existing.length > 0;
      }
      discountLost = !promo || used;
      if (!promo || used || !homestayRow.promo_codes_enabled || !evaluatePromoCode(promo).ok) forHost = true;
      if (promo && !used) {
        combinedDiscount = computePromoDiscount(promo, combinedSubtotal);
        promoState = { promo, discount: combinedDiscount, subtotal: combinedSubtotal };
      }
    }

    const combinedTotal = Math.max(0, combinedSubtotal - combinedDiscount);

    // ---- Deposit (sum of per-room host deposit, by each room's check-in month) ----
    let amountPaid = combinedTotal;
    let paymentType = data.payment_type;
    const shown = data.amount_paid ?? 0;
    const shownLess = shown > 0 && shown < combinedTotal;
    if (paymentType === "deposit") {
      const hostDeposit = homestayRow.hosts;
      const combinedDeposit = hostDeposit
        ? verified.reduce((sum, v) => sum + getDepositForMonth(hostDeposit, new Date(v.check_in)), 0)
        : 0;
      if (combinedDeposit > 0) {
        amountPaid = Math.min(combinedDeposit, combinedTotal);
      } else if (shownLess) {
        // Switched off after the hold checked it: the guest may have paid what they were shown, so the host checks it.
        amountPaid = shown;
        forHost = true;
      } else {
        paymentType = "full";
      }
    } else {
      paymentType = "full";
      // The QR asked for a discount lost above: the host sees the rest as owed.
      if (discountLost && shownLess) amountPaid = shown;
    }

    // ---- Per-row money split (largest-remainder → Σ rows ≡ group exactly) ----
    const discountShares = splitProportional(combinedDiscount, weights);
    const nets = verified.map((v, i) => Math.max(0, v.gross - discountShares[i]));
    const amountPaidShares = paymentType === "deposit" || amountPaid < combinedTotal ? splitProportional(amountPaid, weights) : [...nets];

    const rpcItems = verified.map((v, i) => ({
      room_id: v.room_id,
      check_in: v.check_in,
      check_out: v.check_out,
      num_guests: v.num_guests,
      total_price: nets[i],
      discount_amount: discountShares[i],
      amount_paid: amountPaidShares[i],
      selected_options: v.selected_options,
      guest_pricing_label: v.guest_pricing_label,
      guest_pricing_surcharge: v.guest_pricing_surcharge,
    }));

    // Confirmed only when /api/verify-slip's record shows exactly the amount
    // charged above, paid to this host, and unused. Anything else is created
    // pending for the host to check, as a failed verification always was. So is
    // anything in `forHost`; its slip is still marked used.
    const slipHash = data.slip_hash;
    const paid =
      !!slipHash &&
      (await claimVerifiedSlip(supabase, {
        slipHash,
        amount: amountPaid,
        promptpayId: homestayRow.hosts?.promptpay_id ?? null,
        bankAccountNumber: homestayRow.hosts?.bank_account_number ?? null,
      }));
    const slipVerified = paid && !forHost;
    const status = slipVerified ? "confirmed" : "pending";

    const { data: groupId, error: rpcError } = await supabase.rpc("create_booking_group_atomic" as never, {
      p_homestay_id: data.homestay_id,
      p_guest_name: data.guest_name,
      p_guest_email: data.guest_email,
      p_guest_phone: data.guest_phone,
      p_guest_province: data.guest_province || null,
      p_notes: data.notes || null,
      p_status: status,
      p_easyslip_verified: slipVerified,
      p_payment_slip_hash: data.slip_hash ?? null,
      p_slip_trans_ref: data.slip_trans_ref || null,
      p_payment_slip_url: guestSlipPath(data.payment_slip_url),
      p_easyslip_response: data.easyslip_response || null,
      p_payment_type: paymentType,
      p_amount_paid: amountPaid,
      p_total_price: combinedTotal,
      p_discount_amount: combinedDiscount,
      p_session_id: data.session_id || null,
      p_created_by: data.guest_name,
      p_booking_source: "guest",
      p_items: rpcItems,
    } as never);

    if (rpcError) {
      console.error("Atomic group booking error:", rpcError);
      // No booking took the slip: free it for the guest's next try.
      if (paid && slipHash) await releaseVerifiedSlip(supabase, slipHash);
      const msg = rpcError.message || "";
      if (msg.includes("DATES_UNAVAILABLE")) {
        return NextResponse.json(
          { error: "One of the selected rooms is no longer available for these dates", code: "DATES_UNAVAILABLE" },
          { status: 409 },
        );
      }
      if (msg.includes("DATES_BLOCKED")) {
        return NextResponse.json(
          { error: "Some selected dates are blocked by the host", code: "DATES_BLOCKED" },
          { status: 409 },
        );
      }
      if (msg.includes("ROOM_NOT_FOUND")) {
        return NextResponse.json({ error: "Room not found" }, { status: 404 });
      }
      return NextResponse.json({ error: "Failed to create booking" }, { status: 500 });
    }

    const gid = groupId as unknown as string;

    // Fetch the created group + member bookings for the response.
    const [{ data: group }, { data: bookings }] = await Promise.all([
      supabase.from("booking_groups").select("*").eq("id", gid).single(),
      supabase.from("bookings").select("*").eq("group_id", gid).order("created_at", { ascending: true }),
    ]);

    const memberBookings = (bookings as unknown as Booking[]) || [];

    // Promo redemption — one row attached to the group.
    if (promoState) {
      const { promo, discount, subtotal } = promoState;
      const commission = computeCommissionAmount(promo, subtotal);
      const { error: redemptionErr } = await supabase.from("promo_redemptions").insert({
        promo_code_id: promo.id,
        booking_id: null,
        group_id: gid,
        discount_amount: discount,
        commission_amount: commission,
        payout_status: "pending",
        guest_phone: data.guest_phone.trim(),
        guest_email: data.guest_email.trim().toLowerCase(),
        created_by: data.guest_name,
        updated_by: data.guest_name,
      } as never);
      if (redemptionErr) {
        console.error("[Promo] Failed to record group redemption:", redemptionErr);
      } else {
        await supabase
          .from("promo_codes")
          .update({ times_used: promoState.promo.times_used + 1 } as never)
          .eq("id", promoState.promo.id);
      }
    }

    // Commission deduction is financial — run synchronously, per member row.
    if (slipVerified) {
      for (const b of memberBookings) {
        await deductCommission(b.id);
      }
    }

    after(async () => {
      await logEvent({
        homestayId: data.homestay_id,
        entityType: "booking",
        entityId: gid,
        eventType: slipVerified ? EventType.BOOKING_CONFIRMED : EventType.BOOKING_CREATED,
        actorType: "guest",
        actorId: null,
        data: {
          guest_name: data.guest_name,
          group_id: gid,
          room_count: memberBookings.length,
          room_ids: memberBookings.map((b) => b.room_id),
          total_price: combinedTotal,
          payment_type: paymentType,
          promo_code_id: data.promo_code_id || null,
          ...(quick ? { quick: true } : {}),
        },
        req,
      });
      await sendGroupNotifications(gid, supabase, locale, slipVerified, quick);
      if (promoState && slipVerified) {
        await sendRecommenderPromoUsedNotification(
          {
            promo: promoState.promo,
            bookingId: gid,
            guestName: data.guest_name,
            discountAmount: promoState.discount,
            commissionAmount: computeCommissionAmount(promoState.promo, promoState.subtotal),
          },
          locale,
        ).catch((e) => console.error("[Promo] Recommender notify failed:", e));
      }
      // They finished — the saved draft has done its job.
      await deleteBookingDraft(supabase, data.homestay_id, data.guest_phone, data.guest_email);
    });

    if (slipVerified) revalidateTag("admin-stats", "max");
    revalidateTag(`booking-availability:${data.homestay_id}`, { expire: 0 });

    return NextResponse.json({ group, bookings: memberBookings }, { status: 201 });
  } catch (error) {
    console.error("Group booking creation error:", error);
    return NextResponse.json({ error: "Failed to create booking" }, { status: 500 });
  }
}
