import type { createServiceRoleClient } from "@/lib/supabase/server";

/**
 * Cache tags of the public pages of a host's homestay (src/app/[slug]/data.ts).
 * Throws on a failed read. A route that saves something guests must see at once
 * reads these before it writes, so it never saves and then cannot clear.
 */
export async function guestPageTags(
  sc: ReturnType<typeof createServiceRoleClient>,
  hostId: string,
): Promise<string[]> {
  const { data, error } = await sc.from("homestays").select("slug").eq("host_id", hostId);
  if (error) throw error;
  return ((data as { slug: string }[] | null) ?? []).map(({ slug }) => `homestay-page:${slug}`);
}
