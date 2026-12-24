import { cache, type ReactNode } from "react";
import { notFound, permanentRedirect } from "next/navigation";
import { BookingFooter } from "@/components/booking/booking-footer";
import { BookingHeader } from "@/components/booking/booking-header";
import { ToolHero, ToolSheet } from "@/components/booking/tool-shell";
import { Breadcrumbs } from "@/components/seo/breadcrumbs";
import { richTextToPlainText } from "@/lib/sanitize";
import { SITE_NAME } from "@/lib/seo";
import { resolveSlugRedirect } from "@/lib/slug-redirect";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { localizeStrings } from "@/lib/translation/localize-strings";
import type { Homestay, Host } from "@/types/database";
import { readLocale } from "./data";

/*
 * The guest pages after booking: check-in/out, change booking and review share one read and one shell (redesign
 * 2026-12-24). Server only: it reads with the service-role client, so never import it from a "use client" file, and
 * pass on only the host fields a page needs.
 */

const HOMESTAY_COLUMNS =
  "id, name, slug, tagline, location, policies, logo_url, hero_image_url, host_id, facebook_url, tiktok_url, instagram_url, line_id";
const HOST_COLUMNS = "name, phone, promptpay_id, cancellation_days, payment_display, bank_name, bank_account_number, bank_account_name";

type ToolHomestay = Pick<
  Homestay,
  "id" | "name" | "slug" | "tagline" | "location" | "policies" | "logo_url" | "hero_image_url" | "host_id" | "facebook_url" | "tiktok_url" | "instagram_url" | "line_id"
>;
type ToolHost = Pick<Host, "name" | "phone" | "promptpay_id" | "cancellation_days" | "payment_display" | "bank_name" | "bank_account_number" | "bank_account_name">;

/** An active homestay and its host as the host wrote them; null when the address matches none. */
export const getToolHomestay = cache(async function getToolHomestay(slug: string) {
  const supabase = createServiceRoleClient();
  const { data: homestayRow } = await supabase.from("homestays").select(HOMESTAY_COLUMNS).eq("slug", slug).eq("is_active", true).single();
  if (!homestayRow) return null;
  const homestay = homestayRow as unknown as ToolHomestay;
  const { data: hostRow } = await supabase.from("hosts").select(HOST_COLUMNS).eq("id", homestay.host_id).single();
  return { homestay, host: hostRow as unknown as ToolHost | null };
});

/** The same in the guest's language. */
export async function getLocalizedToolHomestay(slug: string) {
  const data = await getToolHomestay(slug);
  if (!data) return null;
  const { homestay, host } = data;
  const localized = await localizeStrings(
    `homestay:${homestay.id}`,
    { name: homestay.name, tagline: homestay.tagline, location: homestay.location, bank_name: host?.bank_name ?? null },
    await readLocale(),
  );
  return {
    homestay: { ...homestay, name: localized.name ?? homestay.name, tagline: localized.tagline, location: localized.location ?? homestay.location },
    host: host ? { ...host, bank_name: localized.bank_name } : null,
  };
}

/** The homestay for /[slug]/<path>, or a redirect from its old address, or a 404. */
export async function loadToolPage(slug: string, path: string) {
  const data = await getLocalizedToolHomestay(slug);
  if (data) return data;
  const newSlug = await resolveSlugRedirect(slug);
  if (newSlug) permanentRedirect(`/${newSlug}/${path}`);
  notFound();
}

export function ToolPage({ homestay, hostPhone, title, crumb, children }: { homestay: ToolHomestay; hostPhone?: string | null; title: string; crumb: string; children: ReactNode }) {
  return (
    // relative: the header lies over the photo and scrolls away with it, as on /book.
    <div className="relative flex min-h-screen flex-col bg-mist">
      <BookingHeader homestayName={homestay.name} logoUrl={homestay.logo_url} slug={homestay.slug} homestayId={homestay.id} />
      <main className="flex flex-1 flex-col">
        <Breadcrumbs items={[{ label: SITE_NAME, href: "/" }, { label: homestay.name, href: `/${homestay.slug}` }, { label: crumb }]} visuallyHidden />
        <ToolHero title={title} name={homestay.name} imageUrl={homestay.hero_image_url} />
        <ToolSheet>{children}</ToolSheet>
      </main>
      <BookingFooter
        homestayName={homestay.name}
        slug={homestay.slug}
        logoUrl={homestay.logo_url}
        tagline={homestay.tagline}
        location={homestay.location}
        hasPolicies={Boolean(richTextToPlainText(homestay.policies))}
        hostPhone={hostPhone}
        socialLinks={{ facebook_url: homestay.facebook_url, tiktok_url: homestay.tiktok_url, instagram_url: homestay.instagram_url, line_id: homestay.line_id }}
      />
    </div>
  );
}
