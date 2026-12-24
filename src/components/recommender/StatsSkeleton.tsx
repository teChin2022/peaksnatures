"use client";

import { Skeleton } from "@/components/ui/skeleton";
import { STATS_CARD } from "./shared";

export function StatsSkeleton() {
  return (
    <div aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading recommender stats…</span>
      <div className={STATS_CARD}>
        <Skeleton className="h-5 w-28 bg-mist-2" />
        <Skeleton className="mt-3 h-10 w-40 bg-mist-2" />
        <Skeleton className="mt-5 h-2.5 w-full bg-mist-2" />
        <Skeleton className="mt-4 h-5 w-56 bg-mist-2" />
      </div>
      <Skeleton className="mt-10 h-7 w-32 bg-mist-2" />
      <div className="mt-4 divide-y divide-line border-y border-line">
        {[0, 1].map((i) => (
          <div key={i} className="py-5">
            <Skeleton className="h-6 w-32 bg-mist-2" />
            <Skeleton className="mt-2 h-5 w-44 bg-mist-2" />
            <Skeleton className="mt-3 h-5 w-60 bg-mist-2" />
          </div>
        ))}
      </div>
    </div>
  );
}
