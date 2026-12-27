"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { BadgeCheck, ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { WORK_DONE } from "@/components/admin/admin-shell";
import { ConfirmDialog, type Question } from "@/components/admin/confirm-dialog";
import { EmptyState } from "@/components/admin/empty-state";
import { EmptyAction, ListBar, Pager, RowCard, RowsSkeleton, useListParams, useLoaded } from "@/components/admin/list-page";
import { LoadError, NETWORK_ERROR, actionFailed } from "@/components/admin/load-error";
import { PageHeader } from "@/components/admin/page-header";
import { StandingLine } from "@/components/admin/standing-line";
import { StatusBadge } from "@/components/admin/status-badge";
import { TABLE_CARD } from "@/components/admin/table-classes";
import { cn } from "@/lib/utils";
import type { PlatformBillingConfig } from "@/types/database";
import { fullDay, dayOf, sinceWhen } from "../dates";
import { PLAN_LABELS, planPrice, type OwnRates, type Standing } from "../standing";

interface HostRow extends OwnRates {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  is_verified: boolean;
  created_at: string;
  plan_type: string;
  homestay: { name: string; location: string; is_active: boolean } | null;
  standing: Standing;
}

interface HostsResponse {
  data: HostRow[];
  page: number;
  totalPages: number;
  counts: { pending: number; approved: number; blocked: number };
}

const FILTERS = ["pending", "blocked"] as const;
const COLUMNS = "md:grid-cols-[minmax(0,1.05fr)_minmax(0,1.3fr)_minmax(0,1.05fr)_minmax(0,1.5fr)_16px]";
const CONTACT = "inline-flex min-h-9 items-center lining-nums underline-offset-3 wrap-anywhere hover:text-brand hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand rounded md:min-h-0";

/** The approved hosts (or the filter's), and the people waiting on top of the first page. */
async function loadHosts(query: string, signal: AbortSignal): Promise<{ list: HostsResponse; waiting: HostRow[] }> {
  const { status, q, page } = Object.fromEntries(new URLSearchParams(query));
  const ask = async (params: Record<string, string>): Promise<HostsResponse> => {
    const r = await fetch(`/api/admin/hosts?${new URLSearchParams({ ...params, ...(q && { q }) })}`, { signal });
    if (!r.ok) throw new Error("hosts");
    return r.json();
  };
  const [list, waiting] = await Promise.all([
    ask({ status: status || "approved", page, limit: "20", counts: "1" }),
    !status && page === "1" ? ask({ status: "pending", limit: "100" }).then((r) => r.data) : [],
  ]);
  return status === "pending" ? { list: { ...list, data: [] }, waiting: list.data } : { list, waiting };
}

function WaitingRow({ host, onAsk }: { host: HostRow; onAsk: (what: "approve" | "reject", host: HostRow) => void }) {
  return (
    <li className={cn("grid gap-2 px-4 py-3.5 text-sm md:items-center md:gap-5 md:px-5 md:py-3", COLUMNS)}>
      <div>
        <p className="font-semibold text-earth-900">{host.name}</p>
        <p className="text-xs text-earth-600 lining-nums">Signed up {sinceWhen(host.created_at)}</p>
      </div>
      <div className="flex flex-wrap gap-x-4 text-earth-800 md:contents">
        <span className={cn(!host.phone && "max-md:hidden")}>{host.phone && <a href={`tel:${host.phone}`} className={CONTACT}>{host.phone}</a>}</span>
        <span><a href={`mailto:${host.email}`} className={CONTACT}>{host.email}</a></span>
      </div>
      <div className="grid grid-cols-2 gap-2 md:col-span-2 md:flex md:justify-end">
        <Button variant="outline" aria-label={`Reject ${host.name}`} onClick={() => onAsk("reject", host)} className="h-11 cursor-pointer border-earth-200 text-red-700 shadow-none hover:text-red-700 md:h-9">
          Reject
        </Button>
        <Button aria-label={`Approve ${host.name}`} onClick={() => onAsk("approve", host)} className="h-11 cursor-pointer hover:bg-brand-hover md:h-9">
          Approve
        </Button>
      </div>
    </li>
  );
}

function HostLine({ host, config }: { host: HostRow; config: PlatformBillingConfig | null }) {
  const { homestay, standing } = host;
  const quiet = standing.tone === "";
  return (
    <li>
      <Link
        href={`/admin/hosts/${host.id}`}
        className={cn(
          "grid grid-cols-[minmax(0,1fr)_16px] gap-x-3 gap-y-0.5 px-4 py-[13px] text-sm leading-normal text-earth-800 transition-colors hover:bg-earth-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand md:min-h-16 md:gap-x-5 md:px-5 md:py-[11px]",
          COLUMNS,
        )}
      >
        <span className="min-w-0 max-md:col-start-1">
          <span className="text-base font-semibold text-earth-900 md:text-sm">{host.name}</span>
          {host.is_verified && <BadgeCheck className="ml-[5px] inline-block size-4 align-[-3px] text-brand" role="img" aria-label="Verified" />}
          <span className="block text-xs text-earth-600 lining-nums max-md:hidden">{host.phone}</span>
        </span>
        <span className={cn("min-w-0 max-md:col-start-1", !homestay && "text-earth-600")}>
          {homestay?.name ?? "No homestay yet"}
          {homestay && !homestay.is_active && <StatusBadge status="inactive" label="Offline" className="ml-2" />}
          {homestay && <span className="block text-xs text-earth-600 max-md:hidden">{homestay.location}</span>}
        </span>
        {/* Phones: one line, and trouble takes it over from the plan. */}
        <span className="min-w-0 max-md:col-start-1 md:contents">
          <span className={cn("max-md:text-earth-600 md:block", (!quiet || host.plan_type === "free") && "max-md:hidden")}>
            {PLAN_LABELS[host.plan_type] ?? host.plan_type}
            <span className="md:hidden"> · </span>
            <span className="hidden text-xs text-earth-600 lining-nums md:block">{planPrice(host, config)}</span>
          </span>
          <StandingLine
            standing={standing}
            className={cn("min-w-0", quiet && "max-md:inline")}
            noteClassName={quiet ? "max-md:hidden" : "max-md:ml-1.5 max-md:inline"}
          />
        </span>
        <ChevronRight className="size-4 self-center text-earth-600 max-md:col-start-2 max-md:row-start-1 max-md:row-end-4" aria-hidden />
      </Link>
    </li>
  );
}

/** One month from now, as the approve route sets it (in UTC on the server). */
function freeUntil(): string {
  const d = new Date();
  d.setUTCMonth(d.getUTCMonth() + 1);
  return fullDay(dayOf(d.toISOString()));
}

export default function AdminHostsPage() {
  const { filter, q, page, go } = useListParams("/admin/hosts", "status", FILTERS);
  const { data, last, loading, failed, reload, retry } = useLoaded(
    new URLSearchParams({ status: filter, q, page: String(page) }).toString(),
    loadHosts,
  );
  const [config, setConfig] = useState<PlatformBillingConfig | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [busy, setBusy] = useState(false);

  // The platform's rates, for what each plan costs. Without them the row shows the plan alone.
  useEffect(() => {
    fetch("/api/admin/billing-config")
      .then((r) => (r.ok ? r.json() : null))
      .then(setConfig)
      .catch(() => {});
  }, []);

  const decide = async (what: "approve" | "reject", host: HostRow) => {
    setBusy(true);
    try {
      const r = await fetch(`/api/admin/hosts/${host.id}/${what}`, { method: what === "approve" ? "PATCH" : "DELETE" });
      if (r.ok) {
        toast.success(what === "approve" ? `${host.name} is approved` : `${host.name} was rejected`);
        window.dispatchEvent(new Event(WORK_DONE));
      } else {
        toast.error((await r.json().catch(() => null))?.error || actionFailed(`${what} this host`));
      }
      // Refused means someone else decided first, so the list is out of date either way.
      reload();
    } catch {
      toast.error(NETWORK_ERROR);
    } finally {
      setBusy(false);
      setQuestion(null);
    }
  };

  const ask = (what: "approve" | "reject", host: HostRow) =>
    setQuestion(
      what === "approve"
        ? {
            title: `Approve ${host.name}?`,
            body: `They can set up their homestay and take bookings. They start on Free until ${freeUntil()}, and we email them.`,
            action: "Approve",
            run: () => decide("approve", host),
          }
        : {
            title: `Reject ${host.name}?`,
            body: "Their account is deleted and we email them. This cannot be undone.",
            action: "Reject and delete",
            danger: true,
            run: () => decide("reject", host),
          },
    );

  const counts = last?.list.counts;
  const waiting = data?.waiting ?? [];
  const rows = data?.list.data ?? [];

  return (
    <div>
      <PageHeader title="Hosts" subtitle="Newest first" className="mb-4 md:mb-5" />

      <ListBar
        search={{ value: q, onSearch: (term) => go({ q: term }), label: "Search hosts by name, phone, email or homestay", placeholder: "Host, phone or homestay" }}
        chips={{
          label: "Show",
          value: filter,
          onChange: (f) => go({ filter: f }),
          options: [
            { value: "", label: "All", count: counts && counts.pending + counts.approved },
            { value: "pending", label: "To approve", count: counts?.pending },
            { value: "blocked", label: "Bookings blocked", count: counts?.blocked },
          ],
        }}
      />

      {loading ? (
        <RowsSkeleton what="hosts" />
      ) : failed ? (
        <div className="mt-4"><LoadError what="hosts" onRetry={retry} /></div>
      ) : (
        <>
          {waiting.length > 0 && (
            <Card role="region" aria-labelledby="to-approve" className={cn(TABLE_CARD, "mt-4 shadow-none")}>
              <h2 id="to-approve" className="border-b border-amber-200 bg-amber-50 px-4 py-[7px] text-xs font-semibold text-amber-800 md:px-5 md:py-1.5">To approve</h2>
              <ul className="divide-y divide-earth-100">
                {waiting.map((h) => <WaitingRow key={h.id} host={h} onAsk={ask} />)}
              </ul>
            </Card>
          )}
          {rows.length > 0 && (
            <RowCard label="Hosts" head={["Host", "Homestay", "Plan", "Billing"]} columns={COLUMNS}>
              {rows.map((h) => <HostLine key={h.id} host={h} config={config} />)}
            </RowCard>
          )}
          {waiting.length + rows.length === 0 && (
            <EmptyState
              className="mt-4"
              title={q ? "No hosts found" : filter === "pending" ? "No one is waiting" : filter === "blocked" ? "No host is blocked" : "No hosts yet"}
              description={q ? `Nothing matches “${q}”.` : filter === "blocked" ? "Every approved host can take bookings." : "New sign-ups appear here."}
              action={
                q ? <EmptyAction onClick={() => go({ q: "" })}>Clear search</EmptyAction>
                  : filter ? <EmptyAction onClick={() => go({ filter: "" })}>Show all hosts</EmptyAction> : undefined
              }
            />
          )}
          {data && <Pager page={page} totalPages={data.list.totalPages} onPage={(p) => go({ page: p })} />}
        </>
      )}

      <ConfirmDialog question={question} busy={busy} onCancel={() => setQuestion(null)} />
    </div>
  );
}
