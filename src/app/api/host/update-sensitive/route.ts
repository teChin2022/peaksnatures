import { NextRequest, NextResponse, after } from "next/server";
import { revalidateTag } from "next/cache";
import { createServerSupabaseClient, createServiceRoleClient } from "@/lib/supabase/server";
import { z } from "zod";
import { digitsOf, isBankAccount, isHostPhone, isPromptpayId } from "@/lib/host-details";
import { refusePin } from "@/lib/security-pin";
import { isValidEmail } from "@/lib/utils";
import { logEvent, EventType } from "@/lib/history-log";
import { guestPageTags } from "@/lib/guest-page-tags";

const text = z.string().trim();
const schema = z
  .object({
    pin: z.string().min(1),
    email: text.refine(isValidEmail).optional(),
    phone: text.refine(isHostPhone).transform(digitsOf).optional(),
    promptpay_id: text.refine(isPromptpayId).transform(digitsOf).optional(),
    payment_display: z.enum(["qr", "bank"]).optional(),
    bank_name: text.min(1).max(60).optional(),
    bank_account_number: text.max(30).refine(isBankAccount).optional(),
    bank_account_name: text.min(1).max(120).optional(),
    require_otp: z.boolean().optional(),
  })
  // Guests told to transfer to a bank need the whole account.
  .refine((d) => d.payment_display !== "bank" || (d.bank_name && d.bank_account_number && d.bank_account_name));

function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!domain) return "***";
  return local.charAt(0) + "***@" + domain;
}

function maskPhone(phone: string): string {
  if (phone.length < 4) return "***";
  return phone.slice(0, 2) + "x-xxx-x" + phone.slice(-3);
}

function maskPromptpay(id: string): string {
  if (id.length < 4) return "***";
  return "x-xxxx-xx" + id.slice(-3);
}

export async function POST(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid input" }, { status: 400 });
    }
    // Only the fields that were sent; turning login OTP off is a downgrade, so it is behind the PIN too (audit F-11/F-13).
    const { pin, ...fields } = parsed.data;

    const serviceClient = createServiceRoleClient();

    const { data: hostRow } = await serviceClient
      .from("hosts")
      .select("id, name, security_pin_hash")
      .eq("user_id", user.id)
      .single();

    const host = hostRow as { id: string; name: string; security_pin_hash: string | null } | null;

    if (!host) {
      return NextResponse.json({ error: "Host not found" }, { status: 404 });
    }

    if (!host.security_pin_hash) {
      return NextResponse.json({ error: "No PIN set" }, { status: 400 });
    }

    const refused = await refusePin(user.id, pin, host.security_pin_hash);
    if (refused) return refused;

    const changed = Object.keys(fields);
    if (changed.length === 0) {
      return NextResponse.json({ error: "No fields to update" }, { status: 400 });
    }

    const pageTags = await guestPageTags(serviceClient, host.id);
    const { error } = await serviceClient
      .from("hosts")
      .update({ ...fields, updated_by: host.name } as never)
      .eq("id", host.id);

    if (error) {
      console.error("Update sensitive error:", error);
      return NextResponse.json({ error: "Failed to update" }, { status: 500 });
    }

    // Guests read the account to pay from the cached page: the next one must not get the old account.
    for (const tag of pageTags) revalidateTag(tag, { expire: 0 });

    // Log sensitive profile update in background
    after(async () => {
      await logEvent({
        entityType: "host",
        entityId: host.id,
        eventType: EventType.PROFILE_UPDATED,
        actorType: "host",
        actorId: user.id,
        data: { fields_updated: changed, sensitive: true },
        req,
      });
    });

    // Return masked values
    const result: Record<string, string> = {};
    if (fields.email) result.email = maskEmail(fields.email);
    if (fields.phone) result.phone = maskPhone(fields.phone);
    if (fields.promptpay_id) result.promptpay_id = maskPromptpay(fields.promptpay_id);

    return NextResponse.json({ success: true, masked: result });
  } catch (err) {
    console.error("Update sensitive error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
