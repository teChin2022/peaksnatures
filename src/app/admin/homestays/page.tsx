"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { EmptyState } from "@/components/admin/empty-state";
import { EmptyAction, ListBar, Pager, RowCard, RowsSkeleton, useListParams, useLoaded } from "@/components/admin/list-page";
import { LoadError, NETWORK_ERROR, actionFailed } from "@/components/admin/load-error";
import { PageHeader } from "@/components/admin/page-header";
import { StandingLine } from "@/components/admin/standing-line";
import { cn } from "@/lib/utils";
import type { Standing } from "../standing";

interface HomestayRow {
  id: string;
  host_id: string;
  name: string;
  slug: string;
  location: string;
  is_active: boolean;
  host: { name: string } | null;
  /** What a guest meets on its page. */
  guests: Standing;
}

interface HomestaysResponse {
  data: HomestayRow[];
  totalPages: number;
  counts: { all: number; open: number; not: number; offline: number };
}

const FILTERS = ["open", "not", "offline"] as const;
const COLUMNS = "md:grid-cols-[minmax(0,1.25fr)_minmax(0,1.15fr)_minmax(0,0.85fr)_minmax(0,1.35fr)_48px]";
const LINK = "rounded underline-offset-3 hover:text-brand hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand";

async function loadHomestays(query: string, signal: AbortSignal): Promise<HomestaysResponse> {
  const r = await fetch(`/api/admin/homestays?${query}`, { signal });
  if (!r.ok) throw new Error("homestays");
  return r.json();
}

function HomestayLine({ homestay: h, busy, onSwitch }: { homestay: HomestayRow; busy: boolean; onSwitch: () => void }) {
  // Phones: the name with its switch, what guests meet, the place, then the page's link and the host.
  return (
    <li className={cn("grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 px-4 py-[13px] text-sm leading-normal text-earth-800 md:min-h-16 md:gap-x-5 md:px-5 md:py-[11px]", COLUMNS)}>
      <div className="min-w-0 max-md:contents">
        <p className="text-base font-semibold text-earth-900 max-md:order-1 md:text-sm">{h.name}</p>
        {h.is_active ? (
          <a
            href={`/${h.slug}`}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(LINK, "inline-flex w-fit items-center gap-1 text-earth-600 wrap-anywhere max-md:order-5 max-md:-mb-2.5 max-md:min-h-11 md:text-xs")}
          >
            /{h.slug}
            <ExternalLink className="size-[13px] shrink-0" aria-hidden />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        ) : (
          <p className="text-earth-600 wrap-anywhere max-md:order-5 max-md:-mb-2.5 max-md:flex max-md:min-h-11 max-md:items-center md:text-xs">/{h.slug}</p>
        )}
      </div>
      <p className="max-md:order-4 max-md:col-span-2 max-md:text-xs max-md:text-earth-600">{h.location}</p>
      <div className="min-w-0 max-md:order-6 max-md:-mb-2.5">
        {h.host ? (
          <Link href={`/admin/hosts/${h.host_id}`} className={cn(LINK, "inline-flex items-center gap-0.5 max-md:min-h-11 max-md:font-medium")}>
            {h.host.name}
            <ChevronRight className="size-4 text-earth-600 md:hidden" aria-hidden />
          </Link>
        ) : (
          "—"
        )}
      </div>
      <StandingLine standing={h.guests} className="max-md:order-3 max-md:col-span-2" noteClassName="max-md:ml-1.5 max-md:inline" />
      {/* The label makes the whole 44px corner a target on phones. */}
      <label className="grid h-11 w-13 cursor-pointer place-items-center max-md:order-2 max-md:-mt-2 max-md:-mr-2 max-md:justify-self-end md:-mt-1.5 md:-mr-1 md:ml-auto md:h-9 md:w-11">
        <Switch checked={h.is_active} aria-label={`${h.name} online`} onCheckedChange={onSwitch} disabled={busy} className="cursor-pointer data-[state=unchecked]:bg-earth-500" />
      </label>
    </li>
  );
}

export default function AdminHomestaysPage() {
  const { filter, q, page, go } = useListParams("/admin/homestays", "state", FILTERS);
  const { data, last, loading, failed, reload, retry } = useLoaded(
    new URLSearchParams({ page: String(page), limit: "20", ...(filter && { state: filter }), ...(q && { q }) }).toString(),
    loadHomestays,
  );
  const [askOff, setAskOff] = useState<HomestayRow | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const toggle = async (h: HomestayRow) => {
    setBusy(h.id);
    try {
      const r = await fetch(`/api/admin/homestays/${h.id}/toggle`, { method: "PATCH" });
      if (r.ok) {
        const { is_active } = await r.json();
        toast.success(`${h.name} is ${is_active ? "online" : "offline"}`);
        // What guests meet, the counts and the filter may all have changed with it.
        reload();
      } else {
        toast.error(actionFailed("change the homestay"));
      }
    } catch {
      toast.error(NETWORK_ERROR);
    } finally {
      setBusy(null);
      setAskOff(null);
    }
  };

  const counts = last?.counts;

  return (
    <div>
      <PageHeader title="Homestays" subtitle="Newest first" className="mb-4 md:mb-5" />

      <ListBar
        search={{ value: q, onSearch: (term) => go({ q: term }), label: "Search homestays by name, place or host", placeholder: "Homestay, place or host" }}
        chips={{
          label: "Show",
          value: filter,
          onChange: (f) => go({ filter: f }),
          options: [
            { value: "", label: "All", count: counts?.all },
            { value: "open", label: "Open", count: counts?.open },
            { value: "not", label: "Not bookable", count: counts?.not },
            { value: "offline", label: "Offline", count: counts?.offline },
          ],
        }}
      />

      {loading ? (
        <RowsSkeleton what="homestays" />
      ) : failed || !data ? (
        <div className="mt-4"><LoadError what="homestays" onRetry={retry} /></div>
      ) : data.data.length === 0 ? (
        <EmptyState
          className="mt-4"
          title={q ? "No homestays found" : filter ? "None right now" : "No homestays yet"}
          description={q ? `Nothing matches “${q}”.` : filter ? "No homestay is in this list." : "Homestays that approved hosts set up appear here."}
          action={
            q ? <EmptyAction onClick={() => go({ q: "" })}>Clear search</EmptyAction>
              : filter ? <EmptyAction onClick={() => go({ filter: "" })}>Show all homestays</EmptyAction> : undefined
          }
        />
      ) : (
        <>
          <RowCard
            label="Homestays"
            head={["Homestay", "Place", "Host", "For guests", <span key="online" className="block text-right">Online</span>]}
            columns={COLUMNS}
          >
            {data.data.map((h) => (
              // Taking a guest-facing page offline is asked first; putting it back is one press.
              <HomestayLine key={h.id} homestay={h} busy={busy === h.id} onSwitch={() => (h.is_active ? setAskOff(h) : toggle(h))} />
            ))}
          </RowCard>
          <Pager page={page} totalPages={data.totalPages} onPage={(p) => go({ page: p })} />
        </>
      )}

      <ConfirmDialog
        question={
          askOff && {
            title: `Take ${askOff.name} offline?`,
            body: `Guests cannot open or book /${askOff.slug} until you turn it back on. Bookings already made are kept. The host gets no message about it.`,
            action: "Take offline",
            danger: true,
            run: () => toggle(askOff),
          }
        }
        busy={busy !== null}
        onCancel={() => setAskOff(null)}
      />
    </div>
  );
}
