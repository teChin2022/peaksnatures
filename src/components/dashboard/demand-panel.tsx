"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Skeleton } from "@/components/ui/skeleton";
import type { DemandStage } from "@/lib/demand-events";
import type { DemandStats } from "@/lib/demand-stats";
import { fmtDateStr } from "@/lib/format-date";
import { cn } from "@/lib/utils";

export const RANGES = [7, 30, 90] as const;
type Range = (typeof RANGES)[number];

/** The demand request behind both dashboards: the chosen range and what came back for it. */
export function useDemandStats(endpoint: string) {
  const [days, setDays] = useState<Range>(30);
  // Keyed by the request that produced it, so `loading` is derived rather than
  // a second piece of state, and a slow response for 90d can never overwrite a
  // newer one for 7d.
  const requestKey = `${endpoint}|${days}`;
  const [result, setResult] = useState<{ key: string; stats: DemandStats | null; failed?: boolean } | null>(null);
  const loading = result?.key !== requestKey;
  const stats = result?.key === requestKey ? result.stats : null;
  const failed = result?.key === requestKey && !!result.failed;

  useEffect(() => {
    let cancelled = false;
    // endpoint may already carry ?homestay_id=, so build rather than concat.
    const url = new URL(endpoint, window.location.origin);
    url.searchParams.set("days", String(days));
    fetch(url.toString())
      .then((res) => (res.ok ? (res.json() as Promise<DemandStats>) : Promise.reject(new Error(String(res.status)))))
      .then((json) => {
        if (!cancelled) setResult({ key: requestKey, stats: json });
      })
      .catch(() => {
        if (!cancelled) setResult({ key: requestKey, stats: null, failed: true });
      });
    return () => {
      cancelled = true;
    };
  }, [endpoint, days, requestKey]);

  return { days, setDays, loading, failed, stats };
}

export interface FunnelRow {
  key: DemandStage | "bookedStandard" | "bookedQuick";
  sessions: number;
  /** A side row: part of the row above, not a step of its own. */
  side: boolean;
  /** Share lost since the step before; null on the first step, a side row, or no loss. */
  dropPct: number | null;
}

const STAGE_KEYS = {
  page_view: "demandStagePageView",
  calendar_view: "demandStageCalendarView",
  dates_selected: "demandStageDatesSelected",
  step_dates: "demandStageStep1",
  step_details: "demandStageStep2",
  step_payment: "demandStageStep3",
  slip_uploaded: "demandStageSlip",
  booking_submitted: "demandStageDone",
  bookedStandard: "demandBookedStandard",
  bookedQuick: "demandBookedQuick",
} as const satisfies Record<FunnelRow["key"], string>;

/** The funnel as both dashboards list it. */
export function funnelRows(stats: DemandStats): FunnelRow[] {
  // The slip row is a side row: quick booking uploads no slip on the page, so it gets no
  // drop-off of its own and "booked" is compared with the payment page instead.
  const steps = stats.funnel.filter((f) => f.stage !== "slip_uploaded");
  const quick = stats.totals?.quickConversions ?? 0;
  return stats.funnel.flatMap((row): FunnelRow[] => {
    const side = row.stage === "slip_uploaded";
    const i = steps.indexOf(row);
    const prev = side || i <= 0 ? 0 : steps[i - 1].sessions;
    // Drop-off against the previous stage, not against the top —
    // that is the number that says which screen loses people.
    const drop = prev > 0 ? Math.round(((prev - row.sessions) / prev) * 100) : 0;
    const main = { key: row.stage, sessions: row.sessions, side, dropPct: drop > 0 ? drop : null };
    if (row.stage !== "booking_submitted" || quick <= 0) return [main];
    return [
      main,
      { key: "bookedStandard", sessions: row.sessions - quick, side: true, dropPct: null },
      { key: "bookedQuick", sessions: quick, side: true, dropPct: null },
    ];
  });
}

const H3 = "text-sm font-semibold text-earth-900";
const EMPTY = "px-4 py-10 text-center text-sm text-earth-600";
/** Phones: words on one line, the bar full width under them. From md: one row, each list setting its own columns. */
const ROW = "mt-3 grid grid-cols-[minmax(0,1fr)_auto_56px] items-center gap-x-3 gap-y-1 text-xs tabular-nums";
const TRACK = "col-span-full row-start-2 flex h-2.5 gap-0.5 md:col-span-1 md:col-start-2 md:row-start-1";
const width = (n: number, max: number) => ({ width: `${Math.max(1, (n / max) * 100)}%` });

function Demand({ stats }: { stats: DemandStats }) {
  const t = useTranslations("dashboard");
  const locale = useLocale();
  // Not simply page_view: its dwell delay lets a later stage out-count it now and then.
  const top = Math.max(0, ...stats.funnel.map((f) => f.sessions));
  if (top === 0) return <p className={EMPTY}>{t("demandEmpty")}</p>;
  const maxRequested = Math.max(1, ...stats.topDates.map((d) => d.requested));

  return (
    <>
      <div className="grid grid-cols-3 divide-x divide-earth-100 border-b border-earth-200">
        {[
          [t("demandSessions"), stats.totals.sessions.toLocaleString()],
          [t("demandConversion"), `${stats.totals.conversionPct}%`],
          [t("demandLost"), stats.totals.lostDemand.toLocaleString()],
        ].map(([label, value]) => (
          <div key={label} className="p-3 first:pl-4 md:px-5 md:py-3.5 md:first:pl-5">
            <p className="text-xs text-earth-600">{label}</p>
            <p className="text-xl leading-[1.4] font-semibold tabular-nums text-earth-900 md:text-[22px]">{value}</p>
          </div>
        ))}
      </div>

      <div className="grid divide-y divide-earth-200 xl:grid-cols-2 xl:divide-x xl:divide-y-0">
        <div className="p-4 md:p-5">
          <h3 className={H3}>{t("demandFunnelTitle")}</h3>
          <p className="text-xs text-earth-600">{t("demandFunnelHint")}</p>
          {funnelRows(stats).map((row) => (
            <div key={row.key} className={cn(ROW, "md:grid-cols-[132px_minmax(0,1fr)_36px_44px]")}>
              <span className={row.side ? "pl-3 text-earth-600" : "text-earth-700"}>{t(STAGE_KEYS[row.key])}</span>
              <div className={TRACK}>
                <div className={cn("rounded-r", row.side ? "bg-brand/65" : "bg-brand")} style={width(row.sessions, top)} />
              </div>
              <span className="text-right font-medium text-earth-900">{row.sessions.toLocaleString()}</span>
              <span className="text-right text-earth-600">{row.dropPct !== null && `−${row.dropPct}%`}</span>
            </div>
          ))}
        </div>

        <div className="p-4 md:p-5">
          <h3 className={H3}>{t("demandTopDatesTitle")}</h3>
          <p className="mt-0.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-earth-600">
            {[
              ["bg-brand", t("demandHouseFree")],
              ["bg-amber-600", t("demandHouseFull")],
            ].map(([color, label]) => (
              <span key={label} className="flex items-center gap-1.5">
                <span className={cn("h-2.5 w-2.5 rounded-[3px]", color)} aria-hidden />
                {label}
              </span>
            ))}
          </p>
          {stats.topDates.length === 0 && <p className={EMPTY}>{t("demandEmpty")}</p>}
          {stats.topDates.map((d) => (
            <div key={d.date} className={cn(ROW, "md:grid-cols-[52px_minmax(0,1fr)_28px_56px]")}>
              <span className="text-earth-700">{fmtDateStr(d.date, "d MMM", locale)}</span>
              <div className={TRACK}>
                {d.requested > d.unavailable && (
                  <div className="bg-brand last:rounded-r" style={width(d.requested - d.unavailable, maxRequested)} />
                )}
                {d.unavailable > 0 && <div className="rounded-r bg-amber-600" style={width(d.unavailable, maxRequested)} />}
              </div>
              <span className="text-right font-medium text-earth-900">{d.requested.toLocaleString()}</span>
              <span className="text-right text-earth-600">{d.unavailable > 0 && `${d.unavailable} ${t("demandSoldOut")}`}</span>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

/**
 * Guest demand on the host's overview: the bookings that did NOT happen. The admin's Platform
 * Dashboard lays the same figures out its own way (admin-demand-section.tsx);
 * useDemandStats and funnelRows are shared, so the two never disagree.
 */
export function DemandPanel({ endpoint }: { endpoint: string }) {
  const t = useTranslations("dashboard");
  const { days, setDays, loading, failed, stats } = useDemandStats(endpoint);

  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-3 md:mb-2.5">
        {/* Phones: the button that opens the section already names it. */}
        <h2 className="text-base font-semibold text-earth-900 max-md:hidden">{t("demandTitle")}</h2>
        <div role="group" aria-label={t("demandRangeLabel")} className="flex rounded-full bg-earth-100 p-0.5 max-md:w-full">
          {RANGES.map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={days === r}
              onClick={() => setDays(r)}
              className={cn(
                "h-10 cursor-pointer rounded-full px-3.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand max-md:flex-1 md:h-8",
                days === r ? "bg-white text-earth-900 shadow-sm" : "text-earth-600 hover:text-earth-800",
              )}
            >
              {t(`demandRange${r}`)}
            </button>
          ))}
        </div>
      </div>
      <div className="overflow-hidden rounded-[18px] border border-earth-200 bg-white">
        {loading ? (
          <div className="space-y-2 p-5" aria-hidden>
            {[1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-6 w-full" />)}
          </div>
        ) : failed || !stats ? (
          <p role="alert" className="px-4 py-10 text-center text-sm text-red-700">{t("demandError")}</p>
        ) : (
          <Demand stats={stats} />
        )}
      </div>
    </>
  );
}
