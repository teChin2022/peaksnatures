import { NextRequest, NextResponse, after } from "next/server";
import { ownerHost } from "@/app/api/host/expenses/shared";
import { alertAdmins } from "@/lib/admin-alert";
import { billingTodayStr } from "@/lib/billing-dates";
import { guestAiStop, guestAiUsage, walletAfterReply } from "@/lib/guest-ai/host-usage";
import { guestAiWalletFloor } from "@/lib/guest-ai/rules";
import { logEvent, EventType } from "@/lib/history-log";
import { HOST_AI_COLUMNS, canRequestAi, hostAiSettingsSchema } from "@/lib/host-ai";
import { richTextToPlainText } from "@/lib/sanitize";
import type { HostAiStatus } from "@/types/database";

/**
 * The host's guest AI assistant (migration 084). Owner only: staff logins have
 * no hosts row, so ownerHost() answers them 404 (owner's call, 2026-11-19).
 *
 * GET   → { settings, pricePerReply, usage, stop, walletAfter, walletFloor, missing, slug, phone }
 *         (settings null before the first request; the price is the platform's, 086, so the host sees
 *         what a reply costs before asking; `stop` is why guests get no answer although it is on;
 *         `missing` names the empty homestay topics it would answer from; `phone` is the public one)
 * POST  → ask for the assistant (again after a rejection); admins are alerted
 * PATCH → change the host's own switch, permissions and instructions, only
 *         once approved. Status and the daily cap are the admin's.
 */

const NO_STORE = { "Cache-Control": "private, no-store" };

export async function GET() {
  try {
    const owner = await ownerHost();
    if (owner instanceof NextResponse) return owner;
    const { sc, hostId } = owner;
    const today = billingTodayStr();

    const [settingsRead, platformRead, usageRead, platformTodayRead, hostRead, homestayRead] = await Promise.all([
      sc.from("host_ai_settings").select(HOST_AI_COLUMNS).eq("host_id", hostId).maybeSingle(),
      sc.from("platform_guest_ai_config").select("enabled, daily_cap, price_per_reply").maybeSingle(),
      // This month, and any older day the cron has not charged yet: the wallet floor counts those too.
      sc.from("ai_usage_daily").select("day, replies, amount, charged_amount, charged_at").eq("host_id", hostId).or(`day.gte.${today.slice(0, 7)}-01,charged_at.is.null`),
      sc.from("ai_usage_daily").select("replies").eq("day", today),
      sc.from("hosts").select("plan_type, wallet_balance, phone").eq("id", hostId).maybeSingle(),
      sc.from("homestays").select("slug, is_active, faq, check_in_info").eq("host_id", hostId).limit(1).maybeSingle(),
    ]);
    // A figure that could not be read is an error, never a zero or "still answering".
    const error = [settingsRead, platformRead, usageRead, platformTodayRead, hostRead, homestayRead].find((read) => read.error)?.error;
    if (error || !hostRead.data) {
      console.error("[Host AI] fetch error:", error);
      return NextResponse.json({ error: "Failed to load" }, { status: 500 });
    }

    const settings = settingsRead.data as { daily_reply_cap: number } | null;
    const platform = platformRead.data as { enabled: boolean; daily_cap: number; price_per_reply: number | string } | null;
    const host = hostRead.data as { plan_type: string; wallet_balance: number | null; phone: string | null };
    const homestay = homestayRead.data as { slug: string; is_active: boolean; faq: { question: string; answer: string }[] | null; check_in_info: string | null } | null;
    const rows = (usageRead.data ?? []) as Parameters<typeof guestAiUsage>[0];

    // NUMERIC arrives as a string.
    const pricePerReply = Number(platform?.price_per_reply ?? 0);
    const usage = guestAiUsage(rows, today);
    const walletFloor = guestAiWalletFloor(host.plan_type);
    const walletAfter = walletAfterReply(host.wallet_balance ?? 0, rows, pricePerReply);
    return NextResponse.json(
      {
        settings,
        pricePerReply,
        usage,
        stop: settings && guestAiStop({
          platformOn: !!platform?.enabled,
          platformCap: platform?.daily_cap ?? 0,
          platformToday: ((platformTodayRead.data ?? []) as { replies: number }[]).reduce((sum, row) => sum + row.replies, 0),
          hostCap: settings.daily_reply_cap,
          hostToday: usage.today,
          price: pricePerReply,
          walletAfter,
          walletFloor,
        }),
        walletAfter,
        walletFloor,
        missing: [
          ...(homestay?.faq?.some((item) => item.question.trim() && item.answer.trim()) ? [] : ["faq"]),
          ...(richTextToPlainText(homestay?.check_in_info) ? [] : ["info"]),
        ],
        // The booking page exists for guests only while the homestay is open.
        slug: homestay?.is_active ? homestay.slug : null,
        phone: host.phone,
      },
      { headers: NO_STORE },
    );
  } catch (error) {
    console.error("[Host AI] GET error:", error);
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const owner = await ownerHost();
    if (owner instanceof NextResponse) return owner;
    const { sc, hostId, userId } = owner;

    const { data: existing } = await sc.from("host_ai_settings").select("status").eq("host_id", hostId).maybeSingle();
    const current = ((existing as { status: HostAiStatus } | null)?.status ?? null) as HostAiStatus | null;
    if (!canRequestAi(current)) {
      return NextResponse.json({ error: "Already requested" }, { status: 409 });
    }

    const now = new Date().toISOString();
    const write =
      current === null
        ? sc.from("host_ai_settings").insert({ host_id: hostId } as never)
        : sc
            .from("host_ai_settings")
            .update({ status: "requested", requested_at: now, decided_at: null, decided_by: null, updated_at: now } as never)
            .eq("host_id", hostId)
            .eq("status", "rejected");
    const { data, error } = await write.select(HOST_AI_COLUMNS).maybeSingle();
    if (error || !data) {
      // A second request racing the first hits the primary key (23505) or finds the row already moved on.
      if (!data && (!error || (error as { code?: string }).code === "23505")) {
        return NextResponse.json({ error: "Already requested" }, { status: 409 });
      }
      console.error("[Host AI] request error:", error);
      return NextResponse.json({ error: "Failed to send request" }, { status: 500 });
    }

    const { data: host } = await sc.from("hosts").select("name").eq("id", hostId).maybeSingle();
    const hostName = (host as { name: string | null } | null)?.name || hostId;
    after(async () => {
      await logEvent({
        entityType: "host",
        entityId: hostId,
        eventType: EventType.GUEST_AI_REQUESTED,
        actorType: "host",
        actorId: userId,
        data: { host_name: hostName, again: current === "rejected" },
        req,
      });
      await alertAdmins(`มีคำขอเปิดผู้ช่วย AI ของแขก: ${hostName} (อนุมัติที่ /admin)`);
    });

    return NextResponse.json({ settings: data }, { status: 201 });
  } catch (error) {
    console.error("[Host AI] POST error:", error);
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const parsed = hostAiSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    const owner = await ownerHost();
    if (owner instanceof NextResponse) return owner;
    const { sc, hostId, userId } = owner;

    const changes = { ...parsed.data, ...(parsed.data.instructions === "" ? { instructions: null } : {}) };
    // Only an approved assistant takes settings; the status filter makes that one statement.
    const { data, error } = await sc
      .from("host_ai_settings")
      .update({ ...changes, updated_at: new Date().toISOString() } as never)
      .eq("host_id", hostId)
      .eq("status", "approved")
      .select(HOST_AI_COLUMNS)
      .maybeSingle();
    if (error) {
      console.error("[Host AI] update error:", error);
      return NextResponse.json({ error: "Failed to save" }, { status: 500 });
    }
    if (!data) {
      return NextResponse.json({ error: "Not approved" }, { status: 409 });
    }

    after(() =>
      logEvent({
        entityType: "host",
        entityId: hostId,
        eventType: EventType.GUEST_AI_SETTINGS_CHANGED,
        actorType: "host",
        actorId: userId,
        // Which fields changed; the instructions text itself stays out of the log.
        data: Object.fromEntries(
          Object.entries(changes).map(([k, v]) => [k, k === "instructions" ? (v ? "updated" : "cleared") : v]),
        ),
        req,
      }),
    );

    return NextResponse.json({ settings: data });
  } catch (error) {
    console.error("[Host AI] PATCH error:", error);
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
  }
}
