"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ChevronRight, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { CARD, FOCUS, PILL_BUTTON } from "@/components/dashboard/edit-panel";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BILLING_TIME_ZONE, billingTodayStr } from "@/lib/billing-dates";
import { fmtNetTHB } from "@/lib/format-currency";
import { fmtDateStr, fmtStay } from "@/lib/format-date";
import type { InvoiceRow } from "@/lib/invoice";
import { cn } from "@/lib/utils";
import { LINK, PAD, PaidBill } from "../billing/plan-cards";
import { paidBills } from "../billing/plan-view";
import type { usePages } from "./use-pages";

export type Tab = "moves" | "bills";
export type Flow = "all" | "in" | "out";

/** A row of GET /api/host/wallet/transactions. */
export interface Move {
  id: string;
  type: string;
  amount: number;
  balance_after: number;
  description: string | null;
  reference_id: string | null;
  created_at: string;
  /** Set on commission and refund rows whose booking still exists. */
  booking: { guest_name: string; check_in: string; check_out: string; booking_source: string | null; room: { name: string } | null } | null;
}

type Pages<Row extends { id: string }> = ReturnType<typeof usePages<Row>>;

const FLOWS = [["all", "all"], ["in", "moneyIn"], ["out", "moneyOut"]] as const;
const EDGE = "-mx-4 px-4 lg:-mx-6 lg:px-6";
/** Two lines where it is narrow, one line of columns where the card is wide. */
const COLUMNS = "@3xl:grid-cols-[96px_minmax(0,1.1fr)_minmax(0,1.3fr)_96px_104px_16px] @3xl:gap-x-4";
const clock = new Intl.DateTimeFormat("en-GB", { timeZone: BILLING_TIME_ZONE, hour: "2-digit", minute: "2-digit" });
/** The day it happened in Bangkok. */
const dayOf = (move: Move) => billingTodayStr(new Date(move.created_at));

function MoveRow({ move }: { move: Move }) {
  const t = useTranslations("walletPage");
  const td = useTranslations("dashboard");
  const locale = useLocale();
  const { type, booking, description, reference_id: ref } = move;
  const day = fmtDateStr(dayOf(move), "d MMM", locale);
  const time = clock.format(new Date(move.created_at));

  // What the wallet RPCs' callers write into `description`: deductCommission, charge_guest_ai_day, the admin's wallet route.
  const pct = description?.match(/(\d+(?:\.\d+)?)\s*%/)?.[1];
  const replies = description?.match(/\((\d+) คำตอบ\)/)?.[1];
  const reason = description?.replace(/^Admin adjustment:\s*/, "");
  const kind = type === "commission" ? (pct ? t("commissionPct", { pct }) : t("commission")) : type === "refund" ? t("refund") : null;
  const [name, detail] =
    kind ? (booking ? [booking.guest_name, kind] : [kind, ref && t("bookingRef", { ref: ref.slice(0, 8) })])
    : type === "topup" ? [t("topup"), null]
    : type === "ai_usage" ? [t("guestAi"), replies && t("aiReplies", { n: Number(replies) })]
    : type === "adjustment" ? [t("adjustment"), reason]
    : [description || type, null];

  // deductCommission's rule: anything but "guest" was entered by the host.
  const channel = (source: string | null) => {
    if (!source || source === "guest") return td("typeWebsite");
    const key = `source${source.split("_").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join("")}` as Parameters<typeof td>[0];
    return source === "other" ? td("typeQuick") : `${td("typeQuick")} ${td.has(key) ? td(key) : source}`;
  };

  const cells = (
    <>
      <span className="hidden text-earth-900 @3xl:row-span-2 @3xl:block">{day}<small className="block text-xs leading-[1.6] text-earth-700">{time}</small></span>
      <span className="font-medium [overflow-wrap:anywhere] text-earth-900 @3xl:col-start-2">{name}</span>
      <span className={cn("col-start-2 row-start-1 self-start text-right font-semibold whitespace-nowrap @3xl:col-start-4 @3xl:row-span-2 @3xl:self-center", move.amount > 0 ? "text-brand" : "text-earth-900")}>
        {move.amount > 0 && "+"}{fmtNetTHB(move.amount)}
      </span>
      <span className="col-start-1 row-start-2 text-xs leading-[1.6] [overflow-wrap:anywhere] text-earth-700 @3xl:col-start-2">
        <span className="@3xl:hidden">{day}{detail ? " · " : ` ${time}`}</span>
        {detail}
      </span>
      {booking && (
        <span className="hidden text-earth-900 @3xl:col-start-3 @3xl:row-span-2 @3xl:row-start-1 @3xl:block">
          {booking.room?.name}
          <small className="block text-xs leading-[1.6] text-earth-700">{fmtStay(booking.check_in, booking.check_out, locale)} · {channel(booking.booking_source)}</small>
        </span>
      )}
      <span className="col-start-2 row-start-2 self-start text-right text-xs leading-[1.6] whitespace-nowrap text-earth-700 @3xl:col-start-5 @3xl:row-span-2 @3xl:row-start-1 @3xl:self-center @3xl:text-sm">
        <span className="@3xl:sr-only">{t("left")} </span>{fmtNetTHB(move.balance_after)}
      </span>
      {booking && <ChevronRight className="col-start-3 row-span-2 row-start-1 h-4 w-4 text-earth-600 @3xl:col-start-6" aria-hidden />}
    </>
  );
  const row = cn("grid grid-cols-[minmax(0,1fr)_auto_16px] items-center gap-x-2.5 py-[11px] text-sm tabular-nums", EDGE, COLUMNS);
  return booking && ref ? (
    // Opens the booking's own details (bookings page, ?booking=).
    <Link href={`/dashboard/bookings?booking=${ref}`} className={cn(row, "transition-colors hover:bg-earth-50 focus-visible:rounded-xl focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none focus-visible:ring-inset")}>{cells}</Link>
  ) : <div className={row}>{cells}</div>;
}

/** What the list says when it has no rows to show. */
const Nothing = ({ title, hint, alert, children }: { title: string; hint?: string; alert?: boolean; children?: ReactNode }) => (
  <div role={alert ? "alert" : undefined} className="px-4 pt-10 pb-11 text-center text-sm text-balance text-earth-700">
    <p className="text-base font-semibold text-earth-900">{title}</p>
    {hint && <p className="mt-0.5">{hint}</p>}
    {children}
  </div>
);

const Reading = () => (
  <div aria-hidden className="space-y-4 border-t border-earth-200 py-4">
    {[1, 2, 3, 4, 5].map((n) => <Skeleton key={n} className="h-9 rounded-lg" />)}
  </div>
);

/** What moved money in or out of the wallet, and the invoices that were paid. */
export function Lists({ tab, onTab, flow, onFlow, moves, bills }: {
  tab: Tab;
  onTab: (tab: Tab) => void;
  flow: Flow;
  onFlow: (flow: Flow) => void;
  moves: Pages<Move>;
  bills: Pages<InvoiceRow>;
}) {
  const t = useTranslations("walletPage");
  const locale = useLocale();
  const paid = paidBills(bills.rows ?? []);

  const again = (list: { reload: () => void }) => <Button variant="outline" onClick={list.reload} className={cn(PILL_BUTTON, "mt-4")}>{t("again")}</Button>;
  const more = (list: Pages<Move> | Pages<InvoiceRow>, shown?: string) => list.more && (
    <div className="flex flex-col items-center justify-between gap-2.5 border-t border-earth-200 pt-3.5 pb-4 text-xs text-earth-700 tabular-nums @3xl:flex-row">
      <span>{shown}</span>
      <Button
        variant="outline"
        disabled={list.busy}
        onClick={async () => {
          if (!(await list.loadMore())) toast.error(t("moreFailed"));
        }}
        className={cn(PILL_BUTTON, "w-full @3xl:w-auto")}
      >
        {list.busy && <Loader2 className="animate-spin" aria-hidden />}
        {t("more")}
      </Button>
    </div>
  );

  const ledger = (rows: Move[]) => {
    const months: { month: string; rows: Move[] }[] = [];
    for (const move of rows) {
      const month = dayOf(move).slice(0, 7);
      if (months.at(-1)?.month !== month) months.push({ month, rows: [] });
      months.at(-1)!.rows.push(move);
    }
    return (
      <>
        <div aria-hidden className={cn("hidden border-t border-earth-200 py-2 text-xs font-medium text-earth-700 @3xl:grid", EDGE, COLUMNS)}>
          <span>{t("colDate")}</span><span>{t("colWhat")}</span><span>{t("colBooking")}</span><span className="text-right">{t("colAmount")}</span><span className="text-right">{t("colLeft")}</span>
        </div>
        {months.map(({ month, rows }) => (
          <section key={month}>
            <h3 className={cn("border-t border-b border-t-earth-200 border-b-earth-100 bg-earth-50 py-1.5 text-xs leading-[1.6] font-semibold text-earth-700", EDGE)}>{fmtDateStr(`${month}-01`, "MMMM yyyy", locale)}</h3>
            <ul className="divide-y divide-earth-100">{rows.map((move) => <li key={move.id}><MoveRow move={move} /></li>)}</ul>
          </section>
        ))}
        {more(moves, t("shownOf", { shown: rows.length, total: moves.total ?? rows.length }))}
        <p className="border-t border-earth-200 pt-3 pb-3.5 text-xs leading-[1.6] text-earth-700">
          {t.rich("monthTotals", { link: (text) => <Link href="/dashboard/expenses" className={cn(LINK, "text-xs underline")}>{text}</Link> })}
        </p>
      </>
    );
  };

  // Nothing ever moved, or nothing could be read: there is nothing to filter.
  const filters = tab === "moves" && !(flow === "all" && (moves.rows === null || moves.rows?.length === 0));
  return (
    <Tabs value={tab} onValueChange={(value) => onTab(value as Tab)} className={cn(CARD, PAD, "@container block min-w-0")}>
      <div className="grid gap-3 pt-3.5 pb-3 @3xl:flex @3xl:min-h-[70px] @3xl:items-center @3xl:justify-between @3xl:pt-4 @3xl:pb-3.5">
        <TabsList aria-label={t("listsLabel")} className="w-full rounded-full bg-earth-100 p-0.5 group-data-[orientation=horizontal]/tabs:h-auto @3xl:w-[340px]">
          {(["moves", "bills"] as const).map((value) => (
            <TabsTrigger
              key={value}
              value={value}
              className="h-11 rounded-full border-0 px-1.5 text-earth-600 after:hidden hover:text-earth-800 focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none data-[state=active]:bg-white data-[state=active]:text-earth-900 lg:h-9"
            >
              {t(value)}
            </TabsTrigger>
          ))}
        </TabsList>
        {filters && (
          <div role="group" aria-label={t("filterLabel")} className="flex gap-2">
            {FLOWS.map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={flow === value}
                onClick={() => onFlow(value)}
                className={cn("min-h-11 cursor-pointer rounded-full border px-3.5 text-sm font-medium transition-colors lg:min-h-10", FOCUS, flow === value ? "border-brand bg-brand-50 text-brand" : "border-earth-300 bg-white text-earth-800 hover:border-earth-500")}
              >
                {t(label)}
              </button>
            ))}
          </div>
        )}
      </div>

      <TabsContent value="moves">
        {moves.rows === undefined ? <Reading />
          : moves.rows === null ? <Nothing alert title={t("movesFailed")} hint={t("movesFailedHint")}>{again(moves)}</Nothing>
          : moves.rows.length > 0 ? ledger(moves.rows)
          : <Nothing title={t(flow === "all" ? "noMoves" : flow === "in" ? "noIn" : "noOut")} hint={flow === "all" ? t("noMovesHint") : undefined} />}
      </TabsContent>
      <TabsContent value="bills">
        {bills.rows === undefined ? <Reading />
          : bills.rows === null ? <Nothing alert title={t("billsFailed")}>{again(bills)}</Nothing>
          : paid.length > 0 ? (
            <>
              <ul className="divide-y divide-earth-100 border-t border-earth-200 text-sm tabular-nums">{paid.map((row) => <PaidBill key={row.id} row={row} full />)}</ul>
              {more(bills)}
            </>
          ) : <div className="border-t border-earth-200"><Nothing title={t("noBills")} hint={t("noBillsHint")} /></div>}
      </TabsContent>
    </Tabs>
  );
}
