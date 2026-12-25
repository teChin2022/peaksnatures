"use client";

import { useEffect, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { SettingsSection } from "@/components/admin/settings-section";
import { StatusBadge } from "@/components/admin/status-badge";
import { fmtDate } from "@/lib/format-date";
import type { AdminListItem } from "@/app/api/admin/admins/route";

const when = (iso: string, format: string) => fmtDate(new Date(iso), format, "en");

/** Read-only: who can open /admin. Adding or removing an admin stays in the Supabase SQL editor. */
export function AdminListCard() {
  const [admins, setAdmins] = useState<AdminListItem[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    fetch("/api/admin/admins")
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((res: { data: AdminListItem[] }) => setAdmins(res.data))
      .catch(() => setFailed(true));
  }, []);

  return (
    <SettingsSection
      title="Platform admins"
      description="Everyone who can open this admin area. Admins are added or removed in the Supabase SQL editor."
    >
      {failed ? (
        <p className="py-3 text-sm text-red-700">Could not load the admin list. Reload to try again.</p>
      ) : admins === null ? (
        <Skeleton className="my-3 h-16 w-full" />
      ) : (
        <ul className="divide-y divide-earth-100">
          {admins.map((a) => (
            <li key={a.id} className="flex flex-wrap justify-between gap-x-4 gap-y-1.5 py-3 text-sm">
              <div className="min-w-0">
                <p className="text-base font-medium text-earth-900">{a.name}</p>
                <p className="break-all text-earth-600">{a.email}</p>
              </div>
              <div className="text-xs leading-relaxed text-earth-600 md:text-right">
                <StatusBadge
                  status={a.line_alerts ? "active" : "inactive"}
                  label={a.line_alerts ? "LINE alerts on" : "No LINE alerts"}
                />
                <p className="mt-0.5">Last login {a.last_login_at ? when(a.last_login_at, "MMM d, yyyy · HH:mm") : "not recorded"}</p>
                <p>Added {when(a.created_at, "MMM d, yyyy")}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </SettingsSection>
  );
}
