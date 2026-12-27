import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { BadgeCheck } from "lucide-react";
import { ALERT_ACTION, BackLink, DetailAlert } from "@/components/admin/detail";
import { Button } from "@/components/ui/button";
import { isAdmin } from "@/lib/admin";
import { getBillingConfig } from "@/lib/billing";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { hostAlert } from "../../standing";
import { DETAIL_LIMITS, getAdminHostDetail } from "./data";
import { HostScreen } from "./host-screen";

export default async function AdminHostDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !(await isAdmin(user.id))) redirect("/");

  const { id } = await params;
  const [detail, config] = await Promise.all([getAdminHostDetail(id), getBillingConfig()]);
  if (!detail) notFound();
  const { host } = detail;
  const alert = hostAlert(host, detail.blocked, detail.openInvoice);

  return (
    <div>
      <BackLink href="/admin/hosts">Hosts</BackLink>
      <h1 className="flex items-center gap-2 font-serif text-2xl leading-tight text-earth-900">
        <span className="min-w-0 wrap-anywhere">{host.name}</span>
        {host.is_verified && <BadgeCheck className="mt-0.5 size-4 shrink-0 text-brand" role="img" aria-label="Verified" />}
      </h1>

      {alert && (
        <DetailAlert
          {...alert}
          action={alert.link && (
            <Button asChild variant="outline" className={ALERT_ACTION}>
              <Link href={alert.link.href}>{alert.link.label}</Link>
            </Button>
          )}
        />
      )}

      {/* Keyed: a form or a chosen tab belongs to one host. */}
      <HostScreen key={host.id} detail={detail} config={config} limits={DETAIL_LIMITS} />
    </div>
  );
}
