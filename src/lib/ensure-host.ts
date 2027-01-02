import { after, type NextRequest } from "next/server";
import type { User } from "@supabase/supabase-js";
import type { createServiceRoleClient } from "@/lib/supabase/server";
import { notifyAdminsNewHostRegistration } from "@/lib/notifications";
import { logEvent, EventType } from "@/lib/history-log";
import { isValidPhone } from "@/lib/utils";

/**
 * Gives a newly signed-in owner their host record, pending an admin's approval.
 * Does nothing for a platform admin, a staff login, or an owner who has one.
 *
 * Runs in the email-link callback and again at password login: a confirmation
 * link opened in another browser confirms the email but cannot sign in there,
 * so the callback never gets this far.
 *
 * `user` must come from a sign-in Supabase just verified.
 */
export async function ensureHostRecord(
  sc: ReturnType<typeof createServiceRoleClient>,
  user: User,
  req: NextRequest,
): Promise<void> {
  // If a lookup fails, create nothing: the user can retry, but a stray row
  // would give an admin a host, or split a staff login (081) from its own.
  const { data: admin, error: adminError } = await sc.from("platform_admins").select("id").eq("user_id", user.id).maybeSingle();
  if (admin || adminError) return;
  const { data: staff, error: staffError } = await sc.from("host_staff").select("id").eq("user_id", user.id).maybeSingle();
  if (staff || staffError) return;
  const { data: host, error: hostError } = await sc.from("hosts").select("id").eq("user_id", user.id).maybeSingle();
  if (host || hostError) return;

  const name = user.user_metadata?.name || user.email?.split("@")[0] || "Host";
  // user_metadata is client-writable (signUp can be called directly with the anon key), so re-check it.
  const metaPhone = user.user_metadata?.phone;
  const phone = typeof metaPhone === "string" && isValidPhone(metaPhone) ? metaPhone : null;
  const { error } = await sc.from("hosts").insert({
    user_id: user.id,
    name,
    email: user.email!,
    phone,
    promptpay_id: "",
    status: "pending",
    created_by: name,
  } as never);
  if (error) {
    console.error("Host record creation error:", error);
    return;
  }

  after(async () => {
    await logEvent({
      entityType: "host",
      entityId: user.id,
      eventType: EventType.HOST_REGISTERED,
      actorType: "host",
      actorId: user.id,
      data: { name, email: user.email },
      req,
    });
  });
  after(async () => {
    await notifyAdminsNewHostRegistration({
      hostName: name,
      hostEmail: user.email!,
      hostPhone: phone,
      appUrl: new URL(req.url).origin,
    }).catch((err) => console.error("[Admin Notify] Failed:", err));
  });
}
