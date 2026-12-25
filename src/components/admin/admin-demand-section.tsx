"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { SectionLoadError } from "@/components/admin/load-error";
import { RANGES, funnelRows, useDemandStats, type FunnelRow } from "@/components/dashboard/demand-panel";
import type { DemandStats } from "@/lib/demand-stats";
import { fmtDateStr } from "@/lib/format-date";
import { cn } from "@/lib/utils";

// English only (no next-intl in /admin). Stages are named after the buttons guests press.
const STAGES: Record<FunnelRow["key"], string> = {
  page_view: "Page views",
  calendar_view: "Viewed calendar",
  dates_selected: "Selected dates",
  step_dates: "Tapped Book Now",
  step_details: "Tapped Confirm and pay",
  step_payment: "Reached payment",
  slip_uploaded: "Uploaded slip (standard)",
  booking_submitted: "Booked",
  bookedStandard: "Standard booking",
  bookedQuick: "Quick booking",
};

const H3 = "text-sm font-semibold text-earth-900";
const EMPTY = "py-10 text-center text-sm text-earth-600";
/** Phones: words on one line, the bar full width under them. From md: one row, each list setting its own columns. */
const ROW = "mt-2.5 grid grid-cols-[1fr_auto_64px] items-center gap-x-3 gap-y-1 text-xs leading-normal tabular-nums";
const TRACK = "col-span-full row-start-2 flex h-3 gap-0.5 md:col-span-1 md:col-start-2 md:row-start-1";
const width = (n: number, max: number) => ({ width: `${Math.max(1, (n / max) * 100)}%` });

function Demand({ stats }: { stats: DemandStats }) {
  // Not simply page_view: its dwell delay lets a later stage out-count it now and then.
  const top = Math.max(0, ...stats.funnel.map((f) => f.sessions));
  if (top === 0) return <p className={EMPTY}>No demand data for this period yet.</p>;
  const maxRequested = Math.max(1, ...stats.topDates.map((d) => d.requested));

  return (
    <>
      <div className="grid grid-cols-3 divide-x divide-earth-100 border-b border-earth-100">
        {[
          ["Visitors", stats.totals.sessions.toLocaleString()],
          ["Conversion", `${stats.totals.conversionPct}%`],
          ["Lost demand", stats.totals.lostDemand.toLocaleString()],
        ].map(([label, value]) => (
          <div key={label} className="px-3 py-3.5 first:pl-4 lg:px-5 lg:py-4 lg:first:pl-5">
            <p className="text-xs text-earth-600">{label}</p>
            <p className="text-[22px] leading-[1.3] font-semibold text-earth-900 lg:text-2xl lg:leading-[1.3]">{value}</p>
          </div>
        ))}
      </div>

      <div className="grid xl:grid-cols-2">
        <div className="p-4 lg:p-5">
          <h3 className={H3}>Booking funnel</h3>
          <p className="mt-0.5 text-xs text-earth-600">Visitors at each step, and the share lost since the step before</p>
          {funnelRows(stats).map((row) => (
            <div key={row.key} className={cn(ROW, "md:grid-cols-[148px_minmax(0,1fr)_40px_40px]")}>
              <span className={row.side ? "pl-3 text-earth-600" : "text-earth-700"}>{STAGES[row.key]}</span>
              <div className={TRACK}>
                <div className={cn("rounded-r", row.side ? "bg-brand/65" : "bg-brand")} style={width(row.sessions, top)} />
              </div>
              <span className="text-right font-medium text-earth-900">{row.sessions.toLocaleString()}</span>
              <span className="text-right text-earth-600">{row.dropPct !== null && `−${row.dropPct}%`}</span>
            </div>
          ))}
        </div>

        <div className="border-t border-earth-100 p-4 lg:p-5 xl:border-t-0 xl:border-l">
          <h3 className={H3}>Most requested dates</h3>
          <p className="mt-0.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-earth-600">
            {[
              ["bg-brand", "House available"],
              ["bg-amber-600", "No house available"],
            ].map(([color, label]) => (
              <span key={label} className="flex items-center gap-1.5">
                <span className={cn("h-2.5 w-2.5 rounded-[3px]", color)} aria-hidden />
                {label}
              </span>
            ))}
          </p>
          {stats.topDates.length === 0 && <p className={EMPTY}>No dates were requested in this period.</p>}
          {stats.topDates.map((d) => (
            <div key={d.date} className={cn(ROW, "md:grid-cols-[44px_minmax(0,1fr)_28px_64px]")}>
              <span className="text-earth-700">{fmtDateStr(d.date, "d MMM", "en")}</span>
              <div className={TRACK}>
                {d.requested > d.unavailable && (
                  <div className="bg-brand last:rounded-r" style={width(d.requested - d.unavailable, maxRequested)} />
                )}
                {d.unavailable > 0 && <div className="rounded-r bg-amber-600" style={width(d.unavailable, maxRequested)} />}
              </div>
              <span className="text-right font-medium text-earth-900">{d.requested.toLocaleString()}</span>
              <span className="text-right text-earth-600">{d.unavailable > 0 && `${d.unavailable} sold out`}</span>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

/**
 * Guest demand across the platform, narrowable to one homestay. The same figures as
 * the host's DemandPanel (shared request and funnel), laid out for the Platform Dashboard.
 */
export function AdminDemandSection({ homestays }: { homestays: { id: string; name: string }[] }) {
  const [homestayId, setHomestayId] = useState("");
  // Phones: the section is over 1,000px tall, so it waits behind one tap.
  const [shownOnPhone, setShownOnPhone] = useState(false);
  const { days, setDays, loading, failed, stats } = useDemandStats(
    `/api/admin/demand${homestayId ? `?homestay_id=${homestayId}` : ""}`,
  );

  return (
    <section aria-label="Guest demand">
      <button
        type="button"
        onClick={() => setShownOnPhone((v) => !v)}
        aria-expanded={shownOnPhone}
        aria-controls="admin-demand"
        className="flex min-h-12 w-full cursor-pointer items-center justify-between rounded-xl border border-earth-100 bg-white px-4 text-sm font-semibold text-earth-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand md:hidden"
      >
        {shownOnPhone ? "Hide guest demand" : "Show guest demand"}
        <ChevronDown className={cn("h-4 w-4 text-earth-600 transition-transform duration-200 motion-reduce:transition-none", shownOnPhone && "rotate-180")} aria-hidden />
      </button>
      <div id="admin-demand" className={cn("max-md:mt-5", !shownOnPhone && "max-md:hidden")}>
        <div className="mb-3 flex items-center justify-between gap-4">
          {/* Phones: the button above already names the section. */}
          <h2 className="font-serif text-xl leading-[1.3] text-earth-900 max-md:hidden">Guest demand</h2>
          <div className="flex min-w-0 gap-2 max-md:w-full">
            <select
              value={homestayId}
              onChange={(e) => setHomestayId(e.target.value)}
              className="h-11 min-w-0 rounded-full border border-earth-500 bg-white px-3 text-base text-earth-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 max-md:flex-1 md:h-9 md:w-50 md:text-sm"
              aria-label="Filter by homestay"
            >
              <option value="">All homestays</option>
              {homestays.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </select>
            <div role="group" aria-label="Period" className="flex shrink-0 rounded-full bg-earth-100 p-0.5">
              {RANGES.map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={days === r}
                  onClick={() => setDays(r)}
                  className={cn(
                    "cursor-pointer rounded-full px-3 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand",
                    days === r ? "bg-white text-earth-900 shadow-sm" : "text-earth-600 hover:text-earth-800",
                  )}
                >
                  {r}d
                </button>
              ))}
            </div>
          </div>
        </div>
        <Card className="gap-0 overflow-hidden border-earth-100 bg-white py-0 shadow-none">
          {loading ? (
            <div aria-busy="true" aria-label="Loading" className="space-y-4 p-5 md:min-h-[440px]">
              {Array.from({ length: 10 }, (_, i) => (
                <Skeleton key={i} className="h-5" />
              ))}
            </div>
          ) : failed || !stats ? (
            <SectionLoadError what="demand data" />
          ) : (
            <Demand stats={stats} />
          )}
        </Card>
      </div>
    </section>
  );
}
