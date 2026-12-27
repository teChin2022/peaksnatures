import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, BadgeCheck, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isAdmin } from "@/lib/admin";
import { getBillingConfig } from "@/lib/billing";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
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
      <Link
        href="/admin/hosts"
        className="-mt-2 inline-flex min-h-11 items-center gap-1.5 rounded text-sm text-earth-600 hover:text-brand focus:outline-none focus-visible:ring-2 focus-visible:ring-brand md:mt-0 md:mb-2.5 md:min-h-0"
      >
        <ArrowLeft className="size-4" aria-hidden />
        Hosts
      </Link>
      <h1 className="flex items-center gap-2 font-serif text-2xl leading-tight text-earth-900">
        <span className="min-w-0 wrap-anywhere">{host.name}</span>
        {host.is_verified && <BadgeCheck className="mt-0.5 size-4 shrink-0 text-brand" role="img" aria-label="Verified" />}
      </h1>

      {alert && (
        <div
          role="note"
          className={cn(
            "mt-3.5 grid grid-cols-[16px_minmax(0,1fr)] gap-x-2.5 gap-y-1 rounded-xl border px-4 py-3.5 text-sm text-earth-800 lining-nums md:grid-cols-[16px_minmax(0,1fr)_auto] md:items-center",
            alert.tone === "bad" ? "border-red-200 bg-red-50" : "border-amber-200 bg-amber-50",
          )}
        >
          <TriangleAlert className={cn("mt-[3px] size-[15px] self-start", alert.tone === "bad" ? "text-red-700" : "text-amber-800")} aria-hidden />
          <div>
            <p className={cn("font-semibold", alert.tone === "bad" ? "text-red-700" : "text-amber-800")}>{alert.title}</p>
            <p className="max-w-[70ch]">{alert.text}</p>
          </div>
          {alert.link && (
            <Button asChild variant="outline" className="mt-2 h-11 border-earth-200 text-earth-800 shadow-none max-md:col-start-2 max-md:justify-self-start md:mt-0 md:h-9">
              <Link href={alert.link.href}>{alert.link.label}</Link>
            </Button>
          )}
        </div>
      )}

      {/* Keyed: a form or a chosen tab belongs to one host. */}
      <HostScreen key={host.id} detail={detail} config={config} limits={DETAIL_LIMITS} />
    </div>
  );
}
