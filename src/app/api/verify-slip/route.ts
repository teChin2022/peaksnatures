import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { createRateLimiter } from "@/lib/rate-limit";
import {
  callEasySlipV2,
  computeSlipHash,
  extractVisibleDigits,
  matchesAccount,
  MAX_FILE_SIZE,
  ALLOWED_TYPES,
  MAX_SLIP_AGE_MS,
} from "@/lib/easyslip";
import { recordVerifiedSlip } from "@/lib/verified-slips";
import { hostBlockStateFrom, HOST_BLOCK_COLUMNS, type HostBlockRow } from "@/lib/billing";
import { isHostBlocked } from "@/lib/plan-expiry";
import { isHostApproved } from "@/lib/public-host";
import { allowsNormal, guestBookingModeOf } from "@/lib/quick-booking";

/**
 * Must exceed EASYSLIP_TOTAL_BUDGET_MS (45s) in src/lib/easyslip.ts. With no
 * maxDuration the platform default killed this mid-verification and the guest
 * got a bare 500. Vercel clamps this to the plan maximum.
 */
export const maxDuration = 60;

const slipRateLimit = createRateLimiter({ limit: 10, windowMs: 60_000, name: "verify-slip" });

/**
 * Pure slip verification endpoint.
 * Verifies the slip image via EasySlip V2, checks for duplicates, validates amount/receiver.
 * Does NOT create or modify bookings — the caller decides what to do next.
 *
 * Returns on success: { verified: true, slip_hash, slip_trans_ref, easyslip_response, payment_slip_url }
 * Returns on failure: { verified: false, message, reason, ... } or { error, duplicate: true } (409)
 * Returns on SLIP_PENDING: { verified: false, slip_pending: true, message, ... }
 *
 * EVERY failure path carries a stable `reason` code. The English `message` is
 * for logs and developers; `reason` is what the client maps to localised copy.
 * Without it the booking form could only say "verification failed" for a 4MB
 * photo, an unconfigured API key, a rate limit and a genuine mismatch alike —
 * which is indistinguishable from the feature being broken, and leaves the
 * guest retrying something that will never succeed.
 */
export async function POST(req: NextRequest) {
  const rateLimited = await slipRateLimit.check(req);
  if (rateLimited) return rateLimited;

  // Before req.formData(), which is where the guest's upload actually happens.
  // The clock used to start after it, so the single most variable leg — a
  // multi-megabyte slip arriving over rural mobile data — was invisible, and a
  // request the guest waited 30s for logged total=3000ms and looked healthy.
  const tRequestStart = Date.now();

  try {
    const formData = await req.formData();
    const tUpload = Date.now() - tRequestStart;
    const file = formData.get("file") as File | null;
    const expectedAmount = Number(formData.get("expected_amount") || "0");
    const expectedReceiver = formData.get("expected_receiver") as string | null;
    const expectedReceiverBank = formData.get("expected_receiver_bank") as string | null;

    if (!file) {
      return NextResponse.json(
        { error: "No file uploaded", reason: "NO_FILE" },
        { status: 400 }
      );
    }

    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { error: "File too large. Maximum size is 4MB.", reason: "FILE_TOO_LARGE" },
        { status: 400 }
      );
    }

    if (!ALLOWED_TYPES.includes(file.type)) {
      return NextResponse.json(
        { error: "Invalid file type. Only JPEG, PNG, WebP, and HEIC images are allowed.", reason: "INVALID_FILE_TYPE" },
        { status: 400 }
      );
    }

    const apiKey = process.env.EASYSLIP_API_KEY;
    const supabase = createServiceRoleClient();

    // Phase timings. The function, the database and EasySlip sit in three
    // different places, so "which leg is slow" cannot be guessed from outside
    // — it has to be measured where it happens. One line per request.
    const t0 = Date.now();
    let tHash = 0;
    let tDupes = 0;

    // Compute file hash for duplicate detection (our own DB-level check)
    const fileBuffer = await file.arrayBuffer();
    const slipHash = await computeSlipHash(fileBuffer);
    tHash = Date.now() - t0;

    // Only a new booking's checkout names its homestay: a balance or a date change is for a booking already made.
    const homestayId = z.string().uuid().safeParse(formData.get("homestay_id"));

    // Cross-table duplicate slip check, and whether the homestay is still taking bookings
    const [{ data: homestayRow }, bk, grp, dc, inv, wtx] = await Promise.all([
      homestayId.success
        ? supabase.from("homestays").select(`host_id, hosts(${HOST_BLOCK_COLUMNS}, status, guest_booking_mode)`).eq("id", homestayId.data).single()
        : Promise.resolve({ data: null }),
      supabase.from("bookings").select("id").eq("payment_slip_hash", slipHash).limit(1),
      supabase.from("booking_groups").select("id").eq("payment_slip_hash", slipHash).limit(1),
      supabase.from("date_change_requests").select("id").eq("slip_hash", slipHash).limit(1),
      supabase.from("invoices").select("id").eq("slip_hash", slipHash).limit(1),
      supabase.from("wallet_transactions").select("id").eq("slip_hash", slipHash).limit(1),
    ]);

    tDupes = Date.now() - t0 - tHash;

    if ([bk, grp, dc, inv, wtx].some((r) => (r.data as unknown[] | null)?.length)) {
      return NextResponse.json(
        { error: "This payment slip has already been used for another booking.", duplicate: true, reason: "DUPLICATE" },
        { status: 409 }
      );
    }

    // Checked before any upload — no point storing a slip we can't verify.
    if (!apiKey) {
      return NextResponse.json(
        { error: "Payment verification is not configured.", reason: "NOT_CONFIGURED" },
        { status: 503 }
      );
    }

    // The check below can take most of a minute. A guest who sent the slip in the last seconds keeps
    // their nights until it is done. Only a hold still live: one that ran out may be someone else's now.
    const sessionId = formData.get("session_id");
    if (typeof sessionId === "string" && sessionId) {
      const now = Date.now();
      const checkedBy = new Date(now + 2 * 60_000).toISOString();
      const { error: holdError } = await supabase
        .from("booking_holds")
        .update({ expires_at: checkedBy } as never)
        .eq("session_id", sessionId)
        .gt("expires_at", new Date(now).toISOString())
        .lt("expires_at", checkedBy);
      if (holdError) console.error("[Verify Slip] keeping the hold failed (non-fatal):", holdError);
    }

    // Bookings stopped, or quick bookings only, and no live hold: the booking routes will refuse this guest
    // (holdsStays), and a host who is not approved takes no booking at all. EasySlip calls any slip it has
    // checked a duplicate forever, so refuse while the slip is still unused.
    const homestay = homestayRow as unknown as {
      host_id: string;
      hosts: (HostBlockRow & { status: string | null; guest_booking_mode: string | null }) | null;
    } | null;
    const host = homestay?.hosts;
    const approved = !host || isHostApproved(host);
    const refusal =
      host && (!approved || isHostBlocked(await hostBlockStateFrom(homestay.host_id, host, supabase)))
        ? "HOST_BLOCKED"
        : host && !allowsNormal(guestBookingModeOf(host))
          ? "NORMAL_NOT_ENABLED"
          : null;
    if (refusal) {
      const { data: liveHolds, error: liveError } = await supabase
        .from("booking_holds")
        .select("id")
        .eq("session_id", typeof sessionId === "string" ? sessionId : "")
        .gt("expires_at", new Date().toISOString())
        .limit(1);
      if (!approved || (!liveError && !(liveHolds as unknown[] | null)?.length)) {
        return NextResponse.json(
          { error: "This homestay is not taking new bookings.", reason: refusal },
          { status: 403 }
        );
      }
    }

    // Upload slip to temporary storage (will be moved to booking path after booking creation)
    const tempId = crypto.randomUUID();
    const ext = file.name.split(".").pop() || "jpg";
    const slipPath = `pending/${tempId}/slip.${ext}`;

    // The upload and its signed URL have nothing to do with the EasySlip call,
    // but used to run to completion before it started — measured at ~690ms of
    // dead time on a 1.5MB slip, on top of EasySlip's own 1-4s. Run both in
    // flight together; every response path below still gets its signed URL.
    const storageTask = (async (): Promise<string | null> => {
      try {
        const fileFromBuffer = new File([fileBuffer], file.name, { type: file.type });
        await supabase.storage
          .from("payment-slips")
          .upload(slipPath, fileFromBuffer, { upsert: true, contentType: file.type });

        const { data: signedUrlData } = await supabase.storage
          .from("payment-slips")
          .createSignedUrl(slipPath, 60 * 60); // 1 hour for immediate preview
        return signedUrlData?.signedUrl || null;
      } catch (err) {
        // The upload result was never error-checked here; a storage blip must
        // not become a 500 that costs the guest their verified slip.
        console.error("[Verify Slip] storage failed (non-fatal):", err);
        return null;
      }
    })();

    // --- Call EasySlip V2 API with auto-retry for SLIP_PENDING ---
    const tParallelStart = Date.now();
    let tEasySlip = 0;
    let tStorage = 0;
    const [easySlipData, paymentSlipSignedUrl] = await Promise.all([
      callEasySlipV2(
        fileBuffer,
        file.name,
        file.type,
        apiKey,
        expectedAmount,
      ).then((r) => {
        tEasySlip = Date.now() - tParallelStart;
        return r;
      }),
      storageTask.then((r) => {
        tStorage = Date.now() - tParallelStart;
        return r;
      }),
    ]);

    console.log(
      `[Verify Slip] ${Math.round(file.size / 1024)}KB` +
        ` upload=${tUpload}ms hash=${tHash}ms dupes=${tDupes}ms` +
        ` easyslip=${tEasySlip}ms storage=${tStorage}ms` +
        ` (parallel, wall ${Date.now() - tParallelStart}ms)` +
        ` server=${Date.now() - t0}ms total=${Date.now() - tRequestStart}ms`,
    );

    // Handle V2 error responses
    if (!easySlipData.success) {
      // Special handling for SLIP_PENDING (all retries exhausted)
      if (easySlipData.error.code === "SLIP_PENDING") {
        return NextResponse.json({
          verified: false,
          slip_pending: true,
          reason: "SLIP_PENDING",
          message: "Bangkok Bank slips need a few minutes to process. Please wait 2-3 minutes and try again.",
          slip_hash: slipHash,
          payment_slip_url: slipPath,
          payment_slip_signed_url: paymentSlipSignedUrl,
          easyslip_response: easySlipData,
        });
      }

      return NextResponse.json({
        verified: false,
        // Carries the upstream code so a timeout, a quota error and a genuinely
        // unreadable slip stay distinguishable in logs. Codes raised by
        // callEasySlipV2 itself are already namespaced (UPSTREAM_TIMEOUT,
        // UPSTREAM_UNREACHABLE) — don't stutter them.
        reason: easySlipData.error.code.startsWith("UPSTREAM_")
          ? easySlipData.error.code
          : `UPSTREAM_${easySlipData.error.code}`,
        message: `Slip verification failed: ${easySlipData.error.message}`,
        slip_hash: slipHash,
        payment_slip_url: slipPath,
        payment_slip_signed_url: paymentSlipSignedUrl,
        easyslip_response: easySlipData,
      });
    }

    const rawSlip = easySlipData.data.rawSlip;

    // V2 built-in duplicate detection
    if (easySlipData.data.isDuplicate) {
      return NextResponse.json(
        { error: "This payment slip has already been used.", duplicate: true, reason: "DUPLICATE" },
        { status: 409 }
      );
    }

    // Validate slip date — reject slips older than 1 hour
    const slipDate = new Date(rawSlip.date);
    const now = new Date();
    const slipAgeMs = now.getTime() - slipDate.getTime();

    if (slipAgeMs > MAX_SLIP_AGE_MS || slipAgeMs < 0) {
      return NextResponse.json({
        verified: false,
        reason: "SLIP_TOO_OLD",
        message: "Payment slip is too old or has an invalid date. Please use a recent transfer slip (within 1 hour).",
        slip_hash: slipHash,
        payment_slip_url: slipPath,
        payment_slip_signed_url: paymentSlipSignedUrl,
        easyslip_response: easySlipData,
      });
    }

    // Cross-table duplicate trans_ref check
    const transRef = rawSlip.transRef;
    if (transRef) {
      const [bkRef, grpRef, dcRef, invRef, wtxRef] = await Promise.all([
        supabase.from("bookings").select("id").eq("slip_trans_ref", transRef).limit(1),
        supabase.from("booking_groups").select("id").eq("slip_trans_ref", transRef).limit(1),
        supabase.from("date_change_requests").select("id").eq("slip_trans_ref", transRef).limit(1),
        supabase.from("invoices").select("id").eq("slip_trans_ref", transRef).limit(1),
        supabase.from("wallet_transactions").select("id").eq("slip_trans_ref", transRef).limit(1),
      ]);

      if ([bkRef, grpRef, dcRef, invRef, wtxRef].some((r) => (r.data as unknown[] | null)?.length)) {
        return NextResponse.json(
          { error: "This payment transaction has already been used for another booking.", duplicate: true, reason: "DUPLICATE" },
          { status: 409 }
        );
      }
    }

    const slipAmount = easySlipData.data.amountInSlip ?? rawSlip.amount.amount;

    // What the slip says, kept on the server. The routes that take the guest's
    // money decide from this record against their own amount and the host's
    // account (src/lib/verified-slips.ts), never from the verdict below, whose
    // expected amount and receiver came from the browser.
    await recordVerifiedSlip(supabase, {
      slipHash,
      transRef: transRef || null,
      amount: slipAmount,
      receiver: rawSlip.receiver ?? null,
    });

    // V2 built-in amount matching (if matchAmount was sent)
    const amountMatchedByV2 = easySlipData.data.isAmountMatched;
    const amountMatch = amountMatchedByV2 === true || slipAmount === expectedAmount;

    // Receiver matching (still our own — V2 matchAccount requires dashboard config)
    const receiverProxy = rawSlip.receiver?.account?.proxy?.account;
    const receiverBank = rawSlip.receiver?.account?.bank?.account;

    const expectedDigits = extractVisibleDigits(expectedReceiver);
    const expectedBankDigits = extractVisibleDigits(expectedReceiverBank);

    // Match against promptpay_id (proxy or bank) OR bank_account_number
    const receiverMatch =
      !expectedReceiver ||
      matchesAccount(receiverProxy, expectedDigits) ||
      matchesAccount(receiverBank, expectedDigits) ||
      (expectedBankDigits && matchesAccount(receiverBank, expectedBankDigits)) ||
      (expectedBankDigits && matchesAccount(receiverProxy, expectedBankDigits));

    if (!amountMatch || !receiverMatch) {
      return NextResponse.json({
        verified: false,
        reason: !amountMatch && !receiverMatch
          ? "AMOUNT_AND_RECEIVER_MISMATCH"
          : !amountMatch
            ? "AMOUNT_MISMATCH"
            : "RECEIVER_MISMATCH",
        message: `Verification mismatch. ${!amountMatch ? `Amount: expected ฿${expectedAmount}, got ฿${slipAmount}.` : ""} ${!receiverMatch ? "Receiver account does not match." : ""}`.trim(),
        slip_hash: slipHash,
        payment_slip_url: slipPath,
        payment_slip_signed_url: paymentSlipSignedUrl,
        easyslip_response: easySlipData,
        ...(process.env.NODE_ENV === "development" ? {
          debug: {
            expected_receiver: expectedReceiver,
            expected_normalized: expectedDigits,
            easyslip_proxy: receiverProxy || null,
            easyslip_bank: receiverBank || null,
            full_receiver: rawSlip.receiver,
            expected_amount: expectedAmount,
            slip_amount: slipAmount,
            v2_isAmountMatched: amountMatchedByV2,
          },
        } : {}),
      });
    }

    // All checks passed
    return NextResponse.json({
      verified: true,
      message: "Payment verified!",
      slip_hash: slipHash,
      slip_trans_ref: transRef || null,
      payment_slip_url: slipPath,
      payment_slip_signed_url: paymentSlipSignedUrl,
      easyslip_response: easySlipData,
    });
  } catch (error) {
    console.error("Verify slip error:", error);
    return NextResponse.json(
      { error: "Failed to verify slip", reason: "SERVER_ERROR" },
      { status: 500 }
    );
  }
}
