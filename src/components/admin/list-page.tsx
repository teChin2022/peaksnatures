"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { FilterChips } from "@/components/admin/filter-chips";
import { SearchBox } from "@/components/admin/search-box";
import { PHONE_TAP, TABLE_CARD } from "@/components/admin/table-classes";
import { cn } from "@/lib/utils";

/**
 * A list whose filter, search and page live in the URL, so a reload, a link and
 * Back from a row all land on the same list. Written with the native History
 * API: Next updates useSearchParams from it without a trip to the server.
 */
export function useListParams<F extends string>(path: string, param: string, filters: readonly F[]) {
  const params = useSearchParams();
  const raw = params.get(param) ?? "";
  // A filter the page does not know means the whole list; the route would refuse it.
  const filter = (filters as readonly string[]).includes(raw) ? (raw as F) : ("" as const);
  const q = params.get("q") ?? "";
  const page = Math.max(1, Math.floor(Number(params.get("page"))) || 1);

  const go = (next: { filter?: F | ""; q?: string; page?: number }) => {
    const to = { filter, q, page: 1, ...next };
    const search = new URLSearchParams();
    if (to.filter) search.set(param, to.filter);
    if (to.q) search.set("q", to.q);
    if (to.page > 1) search.set("page", String(to.page));
    window.history.replaceState(null, "", search.size ? `${path}?${search}` : path);
  };
  return { filter, q, page, go };
}

/**
 * What `load` answers for `query`. An older answer never shows under a newer
 * query; `reload` asks again and keeps the list on screen meanwhile. Declare
 * `load` outside the component: a new function each render would fetch each render.
 */
export function useLoaded<T>(query: string, load: (query: string, signal: AbortSignal) => Promise<T>) {
  const [answer, setAnswer] = useState<{ query: string; data?: T } | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    load(query, abort.signal)
      .then((data) => {
        if (!abort.signal.aborted) setAnswer({ query, data });
      })
      .catch(() => {
        if (!abort.signal.aborted) setAnswer({ query });
      });
    return () => abort.abort();
  }, [query, round, load]);

  const current = answer?.query === query ? answer : null;
  return {
    data: current?.data,
    /** The newest answer to any query, for what should not blink between two (the counts). */
    last: answer?.data,
    loading: !current,
    failed: !!current && !current.data,
    reload: () => setRound((n) => n + 1),
    retry: () => { setAnswer(null); setRound((n) => n + 1); },
  };
}

/** Search and filters over a list: stacked on phones, on one line from md where they fit. */
export function ListBar<T extends string>({
  search,
  chips,
}: {
  search: React.ComponentProps<typeof SearchBox>;
  chips: React.ComponentProps<typeof FilterChips<T>>;
}) {
  return (
    <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center md:justify-between">
      <div className="md:order-last"><SearchBox {...search} /></div>
      <FilterChips {...chips} />
    </div>
  );
}

/** A white card of rows, with a small heading row above them from md (the rows' own grid columns). */
export function RowCard({ label, head, columns, children }: { label: string; head: React.ReactNode[]; columns: string; children: React.ReactNode }) {
  return (
    <Card role="region" aria-label={label} className={cn(TABLE_CARD, "mt-4 shadow-none")}>
      <div aria-hidden className={cn("hidden gap-x-5 border-b border-earth-200 px-5 py-[9px] text-xs font-medium text-earth-600 md:grid", columns)}>
        {head.map((h, i) => <span key={i}>{h}</span>)}
      </div>
      <ul className="divide-y divide-earth-100">{children}</ul>
    </Card>
  );
}

export function RowsSkeleton({ what }: { what: string }) {
  return (
    <Card role="status" aria-label={`Loading ${what}`} className={cn(TABLE_CARD, "mt-4 divide-y divide-earth-100 shadow-none")}>
      {Array.from({ length: 7 }, (_, i) => (
        <div key={i} className="space-y-2 px-4 py-3.5 md:px-5">
          <div className="skeleton-warm h-3 w-full rounded-md" />
          <div className="skeleton-warm h-3 w-3/5 rounded-md" />
        </div>
      ))}
    </Card>
  );
}

/** The way back to a full list from an empty one. */
export function EmptyAction({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <Button variant="outline" className="h-11 cursor-pointer border-earth-200 text-earth-800 shadow-none md:h-9" onClick={onClick}>
      {children}
    </Button>
  );
}

/** Previous and Next under a list that runs over one page. */
export function Pager({ page, totalPages, onPage }: { page: number; totalPages: number; onPage: (page: number) => void }) {
  if (totalPages <= 1) return null;
  const step = cn("cursor-pointer border-earth-200", PHONE_TAP);
  return (
    <div className="mt-4 flex items-center justify-between pt-2">
      <p className="text-sm text-earth-600">Page {page} of {totalPages}</p>
      <div className="flex items-center gap-2">
        <Button variant="outline" size="sm" className={step} onClick={() => onPage(page - 1)} disabled={page <= 1}>Previous</Button>
        <Button variant="outline" size="sm" className={step} onClick={() => onPage(page + 1)} disabled={page >= totalPages}>Next</Button>
      </div>
    </div>
  );
}
