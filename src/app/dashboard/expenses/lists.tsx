"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ChevronRight } from "lucide-react";
import { LINK, PAD } from "@/app/dashboard/billing/plan-cards";
import { useChannel } from "@/app/dashboard/bookings/use-channel";
import { CARD, Nothing, PILL_BUTTON } from "@/components/dashboard/edit-panel";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fmtDateStr, fmtStay } from "@/lib/format-date";
import { cn } from "@/lib/utils";
import { baht, moneyOut, owed, platformCharges, platformTotal, spent, type ExpenseRow, type MonthData, type StayRow } from "./figures";

export type Tab = "out" | "in";

/** Bookings shown before the rest is asked for. */
const FIRST = 10;
const EDGE = "-mx-4 px-4 lg:-mx-6 lg:px-6";
/** Two lines where it is narrow, one line of columns where the card is wide. */
const ROW = cn(
  "grid min-h-[62px] w-[calc(100%+32px)] grid-cols-[minmax(0,1fr)_auto_16px] content-center items-center gap-x-2.5 py-2.5 text-left text-sm text-earth-900 tabular-nums lg:w-[calc(100%+48px)]",
  "@3xl:min-h-14 @3xl:grid-cols-[128px_minmax(0,1fr)_minmax(0,1.3fr)_128px_16px] @3xl:gap-x-4 @3xl:py-2",
  EDGE,
);
const TAPPED = "cursor-pointer transition-colors duration-300 hover:bg-earth-50 focus-visible:rounded-xl focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none focus-visible:ring-inset";

/** Its hint fits one line on a phone only from edge to edge. */
const EMPTY = "border-t border-earth-200 max-lg:[&>div]:-mx-4";

/** What a row says: its day, what it is, more about it, and the amount. */
function Cells({ day, name, by, about, short, amount, due, opens }: {
  day?: string;
  name: string;
  /** Under the name where there are columns. */
  by?: string;
  about?: ReactNode;
  /** The second line where there are none. */
  short: string;
  amount: string;
  due?: string;
  opens?: boolean;
}) {
  return (
    <>
      <span className="hidden whitespace-nowrap @3xl:col-start-1 @3xl:row-span-2 @3xl:row-start-1 @3xl:block">{day}</span>
      <span className="col-start-1 row-start-1 font-medium [overflow-wrap:anywhere] @3xl:col-start-2 @3xl:row-span-2">
        {name}
        {by && <small className="hidden text-xs leading-[1.6] font-normal text-earth-700 @3xl:block">{by}</small>}
      </span>
      <span className="col-start-1 row-start-2 line-clamp-2 text-xs leading-[1.6] [overflow-wrap:anywhere] text-earth-700 @3xl:hidden">{short}</span>
      <span className="hidden [overflow-wrap:anywhere] text-earth-800 @3xl:col-start-3 @3xl:row-span-2 @3xl:row-start-1 @3xl:block">{about}</span>
      <span className={cn("col-start-2 row-start-1 text-right font-semibold whitespace-nowrap @3xl:col-start-4", !due && "@3xl:row-span-2")}>{amount}</span>
      {due && <span className="col-start-2 row-start-2 self-start text-right text-xs leading-[1.6] font-medium whitespace-nowrap text-amber-800 @3xl:col-start-4">{due}</span>}
      {opens && <ChevronRight className="col-start-3 row-span-2 row-start-1 h-4 w-4 text-earth-600 @3xl:col-start-5" aria-hidden />}
    </>
  );
}

const Head = ({ title, note, value }: { title: string; note?: string; value: string }) => (
  <h2 className={cn("flex justify-between gap-3 border-t border-b border-t-earth-200 border-b-earth-100 bg-earth-50 py-1.5 text-xs leading-[1.6] font-semibold text-earth-700 tabular-nums", EDGE)}>
    <span>{title}{note && <span className="font-normal"> · {note}</span>}</span>
    <span className="whitespace-nowrap">{value}</span>
  </h2>
);

function Spent({ data, savedId, onEdit }: { data: MonthData; savedId: string | null; onEdit: (row: ExpenseRow) => void }) {
  const t = useTranslations("expenses");
  const locale = useLocale();
  const charges = platformCharges(data);
  return (
    <>
      {data.expenses.length > 0 ? (
        <>
          <Head title={t("recorded")} value={baht(data.totalExpenses)} />
          <ul className="divide-y divide-earth-100">
            {data.expenses.map((row) => {
              const day = fmtDateStr(row.spent_on, "d MMM", locale);
              const name = t(`categories.${row.category}`);
              return (
                <li key={row.id}>
                  <button
                    id={`expense-${row.id}`}
                    type="button"
                    onClick={() => onEdit(row)}
                    aria-label={t("editAria", { category: name, date: day, amount: baht(row.amount) })}
                    className={cn(ROW, TAPPED, "scroll-my-20", row.id === savedId && "bg-brand-50")}
                  >
                    <Cells day={day} name={name} about={row.note} short={row.note ? `${day} · ${row.note}` : day} amount={baht(row.amount)} opens />
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <div className={EMPTY}><Nothing title={t("empty")} hint={t("emptyHint")} /></div>
      )}
      {charges.length > 0 && (
        <>
          <Head title={t("platformFees")} note={t("platformNote")} value={spent(platformTotal(data))} />
          <ul className="divide-y divide-earth-100">
            {charges.map(([name, how, amount]) => (
              <li key={name}><div className={ROW}><Cells name={t(name)} about={t(how)} short={t(how)} amount={spent(amount)} /></div></li>
            ))}
          </ul>
          <p className={cn("border-t border-earth-200 pt-3 pb-3.5 text-xs leading-[1.6] text-earth-700", EDGE)}>
            {t.rich("walletLink", { link: (text) => <Link href="/dashboard/wallet" className={cn(LINK, "text-xs underline")}>{text}</Link> })}
          </p>
        </>
      )}
    </>
  );
}

function Earned({ stays }: { stays: StayRow[] }) {
  const t = useTranslations("expenses");
  const td = useTranslations("dashboard");
  const locale = useLocale();
  const channel = useChannel();
  const [all, setAll] = useState(false);
  const nextRef = useRef<HTMLAnchorElement>(null);
  // The rest was asked for: go on from its first row.
  useEffect(() => {
    if (all) nextRef.current?.focus({ preventScroll: true });
  }, [all]);
  if (stays.length === 0) return <div className={EMPTY}><Nothing title={t("noStays")} hint={t("noStaysHint")} /></div>;
  const shown = all ? stays : stays.slice(0, FIRST);
  return (
    <>
      <Head title={t("staysTitle")} value={t("bookingCount", { count: stays.length })} />
      <ul className="divide-y divide-earth-100">
        {shown.map((stay, i) => {
          const dates = fmtStay(stay.check_in, stay.check_out, locale);
          return (
            <li key={stay.id}>
              {/* Opens the booking's own details (bookings page, ?booking=). */}
              <Link
                href={`/dashboard/bookings?booking=${stay.id}`}
                ref={i === FIRST ? nextRef : undefined}
                className={cn(ROW, TAPPED)}
              >
                <Cells
                  day={dates}
                  name={stay.guest_name}
                  by={channel(stay.booking_source)}
                  about={stay.room?.name}
                  short={stay.room ? `${stay.room.name} · ${dates}` : dates}
                  amount={baht(stay.total_price)}
                  due={owed(stay) > 0 ? td("owesAmount", { amount: baht(owed(stay)) }) : undefined}
                  opens
                />
              </Link>
            </li>
          );
        })}
      </ul>
      {shown.length < stays.length && (
        <div className="flex flex-col items-center justify-between gap-2.5 border-t border-earth-200 pt-3.5 pb-4 text-xs text-earth-700 tabular-nums @3xl:flex-row">
          <span>{t("shownOf", { shown: shown.length, total: stays.length })}</span>
          <Button variant="outline" onClick={() => setAll(true)} className={cn(PILL_BUTTON, "w-full @3xl:w-auto")}>{t("showAll")}</Button>
        </div>
      )}
    </>
  );
}

/** What the month's figures are made of: money out, then the bookings that brought it in. */
export function Lists({ data, tab, onTab, savedId, onEdit }: {
  data: MonthData;
  tab: Tab;
  onTab: (tab: Tab) => void;
  /** The expense just added or corrected, tinted for a moment. */
  savedId: string | null;
  onEdit: (row: ExpenseRow) => void;
}) {
  const t = useTranslations("expenses");
  const totals = { out: spent(moneyOut(data)), in: baht(data.revenue) };
  return (
    <Tabs value={tab} onValueChange={(value) => onTab(value as Tab)} className={cn(CARD, PAD, "@container block min-w-0")}>
      <div className="py-3.5 @3xl:pt-4">
        <TabsList aria-label={t("listsLabel")} className="w-full rounded-full bg-earth-100 p-0.5 group-data-[orientation=horizontal]/tabs:h-auto @3xl:w-[400px]">
          {(["out", "in"] as const).map((value) => (
            <TabsTrigger
              key={value}
              value={value}
              // Amounts too long for half a small phone go under the word.
              className="h-11 min-w-0 flex-wrap content-center gap-x-1 gap-y-0 rounded-full border-0 px-1.5 text-earth-600 tabular-nums after:hidden hover:text-earth-800 focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none data-[state=active]:bg-white data-[state=active]:text-earth-900 lg:h-9"
            >
              {t(value)} <span className="font-normal">{totals[value]}</span>
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      <TabsContent value="out"><Spent data={data} savedId={savedId} onEdit={onEdit} /></TabsContent>
      <TabsContent value="in"><Earned key={data.month} stays={data.bookings} /></TabsContent>
    </Tabs>
  );
}
