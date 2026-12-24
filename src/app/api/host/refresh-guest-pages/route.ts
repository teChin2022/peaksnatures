import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { createServerSupabaseClient, createServiceRoleClient } from "@/lib/supabase/server";
import { getHostAccess } from "@/lib/host-access";
import { guestPageTags } from "@/lib/guest-page-tags";

/**
 * The dashboard writes prices and deposits from the browser, straight to
 * Supabase, so no server code sees the change. It calls this afterwards, and
 * the next guest gets the new price instead of the cached one. Takes no input:
 * the homestay comes from the session.
 */
export async function POST() {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const sc = createServiceRoleClient();
    const access = await getHostAccess(sc, user.id);
    if (!access) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    for (const tag of await guestPageTags(sc, access.hostId)) revalidateTag(tag, { expire: 0 });
    revalidateTag("landing-rows", { expire: 0 }); // the home page's price cards

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[RefreshGuestPages] Error:", error);
    return NextResponse.json({ error: "Failed to refresh" }, { status: 500 });
  }
}
