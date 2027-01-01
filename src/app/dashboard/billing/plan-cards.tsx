"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ChevronRight } from "lucide-react";
import { CARD, FOCUS, PILL_BUTTON, PRIMARY } from "@/components/dashboard/edit-panel";
import { Button } from "@/components/ui/button";
import { billingTodayStr } from "@/lib/billing-dates";
import { fmtNetTHB, fmtTHB } from "@/lib/format-currency";
import { fmtDateStr, fmtRange } from "@/lib/format-date";
import { invoiceStatus, type InvoiceRow } from "@/lib/invoice";
import { bookingsStopOn } from "@/lib/plan-expiry";
import { cn } from "@/lib/utils";
import { LOW_WALLET_THRESHOLD } from "@/lib/wallet-thresholds";
import { addDays, freePlan, nextBill, openBill, paidBills, paidTerm, replaceableBill, type BillingData } from "./plan-view";

export const PLAN_NAME = { free: "freePlan", commission: "commissionPlan", fixed_rate: "fixedRatePlan" } as const;
export const SECTION = "border-t border-earth-200 py-4";
export const HEADING = "text-sm font-semibold text-earth-900";
export const LINK = cn("cursor-pointer rounded-sm text-sm font-medium text-brand underline-offset-4 hover:underline", FOCUS);
export const PAD = "px-4 lg:px-6";
const NOTE = "mt-2 text-xs leading-[1.6] text-pretty text-earth-700";
export const AMOUNT = "text-[32px] leading-tight font-semibold text-earth-900 tabular-nums";
/** The wallet page, with the top-up already open. */
export const TOP_UP = "/dashboard/wallet?topup=1";
/** Days before the paid term ends when paying ahead becomes the page's main button. */
const SOON = 14;

export const longDay = (date: string, locale: string) => fmtDateStr(date, "d MMM yyyy", locale);
/** The year only when it is not this one. */
const nearDay = (date: string, locale: string) => fmtDateStr(date, date.slice(0, 4) === billingTodayStr().slice(0, 4) ? "d MMM" : "d MMM yyyy", locale);
/** A moment's date in Bangkok. */
const dayOf = (moment: string | Date) => billingTodayStr(new Date(moment));

export function Line({ label, children, total }: { label: ReactNode; children: ReactNode; total?: boolean }) {
  return (
    <div className={cn("flex justify-between gap-4 py-[5px]", total && "mt-1 items-baseline border-t border-earth-200 pt-2.5 font-semibold")}>
      <dt className={cn("min-w-0", total ? "text-earth-900" : "text-earth-700")}>{label}</dt>
      <dd className={cn("text-right [overflow-wrap:anywhere] text-earth-900 tabular-nums [&>small]:block [&>small]:text-xs [&>small]:leading-[1.6] [&>small]:text-earth-700", total && "text-lg")}>{children}</dd>
    </div>
  );
}

/** What each kind of booking costs on Commission. */
export function Rates({ data }: { data: BillingData }) {
  const t = useTranslations("billing");
  const rate = (pct: number | null) => (pct == null ? "–" : `${pct}%`);
  return (
    <>
      <dl className="text-sm">
        <Line label={t("guestRate")}>{rate(data.effective_commission_pct)}<small>{t("guestRateOf")}</small></Line>
        <Line label={t("quickRate")}>{rate(data.effective_quick_commission_pct)}<small>{t("quickRateOf")}</small></Line>
      </dl>
      <p className={NOTE}>{t("rateNote")}</p>
    </>
  );
}

/** Something to act on, edge to edge in its card: amber while there is time, red once guests are refused. */
function Alert({ as: Heading = "h3", closed, title, amount, line, hint, children }: {
  as?: "h2" | "h3";
  closed: boolean;
  title: string;
  amount?: string;
  line?: string;
  hint: string;
  children?: ReactNode;
}) {
  const t = useTranslations("billing");
  return (
    <section className={cn("-mx-4 border-t p-4 last:pb-[18px] lg:-mx-6 lg:px-6 lg:py-[18px] [&+section]:border-transparent", closed ? "border-red-200 bg-red-50" : "border-amber-200 bg-amber-50")}>
      <Heading className={cn("text-sm font-semibold", closed ? "text-red-700" : "text-amber-800")}>{title}</Heading>
      {amount && <p className={AMOUNT}>{amount}</p>}
      {line && <p className="text-sm text-earth-800 tabular-nums">{line}</p>}
      <p className="mt-2 text-sm leading-[1.55] text-pretty text-earth-800 tabular-nums">{hint}</p>
      {children}
      {closed && <p className="mt-2 text-xs leading-[1.6] text-earth-800">{t("blockedAlsoStops")}</p>}
    </section>
  );
}

const TopUp = ({ main }: { main?: boolean }) => {
  const t = useTranslations("billing");
  return (
    <Button asChild variant="outline" className={main ? cn(PRIMARY, "mt-3.5 max-lg:w-full") : PILL_BUTTON}>
      <Link href={TOP_UP}>{t("topUp")}</Link>
    </Button>
  );
};

/** A Commission wallet that is low, empty or below zero, with the way to top it up. */
export function WalletAlert({ as, data, closed, children }: { as?: "h2"; data: BillingData; closed: boolean; children: ReactNode }) {
  const t = useTranslations("billing");
  const locale = useLocale();
  const { wallet_balance: balance, wallet_negative_since: since, wallet_credit_limit: credit } = data;

  if (balance <= 0) {
    // Within their credit limit nothing stops.
    const stops = since && balance <= -(credit ?? 0) ? bookingsStopOn(since) : null;
    const hint = closed && since
      ? t("walletClosedHint", { date: nearDay(dayOf(since), locale) })
      // Past that day and not said to be closed: the server could not be asked.
      : stops && stops > billingTodayStr() ? t("walletNegativeHint", { last: nearDay(addDays(stops, -1), locale), date: nearDay(stops, locale) }) : t("walletNegativePlain");
    return <Alert as={as} closed={closed} title={t(closed ? "closedTitle" : balance < 0 ? "walletNegative" : "walletEmpty")} amount={fmtNetTHB(balance)} hint={hint}>{children}</Alert>;
  }
  return (
    <Alert as={as} closed={false} title={t("walletLow")} amount={fmtTHB(balance)} hint={t("walletLowHint", { short: fmtTHB(LOW_WALLET_THRESHOLD - balance), min: fmtTHB(LOW_WALLET_THRESHOLD) })}>
      {children}
    </Alert>
  );
}

function Wallet({ data, closed }: { data: BillingData; closed: boolean }) {
  const t = useTranslations("billing");
  if (data.wallet_balance < LOW_WALLET_THRESHOLD) return <WalletAlert data={data} closed={closed}><TopUp main /></WalletAlert>;
  return <Row title={t("wallet")} amount={fmtTHB(data.wallet_balance)} hint={t("walletWarnsAt", { min: fmtTHB(LOW_WALLET_THRESHOLD) })}><TopUp /></Row>;
}

/** An unpaid invoice. Past its due date it closes bookings, on Fixed Rate only (hostBlockStateFrom). */
export function BillAlert({ as, bill, planType, title, onPay }: { as?: "h2"; bill: InvoiceRow; planType: BillingData["plan_type"]; title: string; onPay: () => void }) {
  const t = useTranslations("billing");
  const locale = useLocale();
  const late = invoiceStatus(bill) === "overdue";
  const closes = planType === "fixed_rate";
  return (
    <Alert
      as={as}
      closed={late && closes}
      title={late && closes ? t("closedTitle") : title}
      amount={fmtTHB(bill.amount)}
      line={t("billPeriod", { period: fmtRange(bill.period_start, bill.period_end, locale) })}
      hint={t(late ? (closes ? "billOverdue" : "billWasDue") : closes ? "billPayBy" : "billDueOn", { date: longDay(bill.due_date, locale) })}
    >
      <Button id="go-pay" onClick={onPay} className={cn(PRIMARY, "mt-3.5 max-lg:w-full")}>{t("payBill")}</Button>
    </Alert>
  );
}

/** A figure with its button beside it. */
const Row = ({ title, amount, hint, children }: { title: string; amount: string; hint: string; children: ReactNode }) => (
  <section className={cn(SECTION, "flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5")}>
    <div className="min-w-0 flex-[1_1_200px]">
      <h3 className={HEADING}>{title}</h3>
      <p className="text-2xl leading-[1.35] font-semibold text-earth-900 tabular-nums">{amount}</p>
      <p className="text-sm text-pretty text-earth-700 tabular-nums">{hint}</p>
    </div>
    {children}
  </section>
);

export function MyPlan({ data, walletClosed, onTerm, onPay }: {
  data: BillingData;
  /** Guests are refused because the wallet stayed at ฿0 or less. */
  walletClosed: boolean;
  onTerm: () => void;
  onPay: (invoice: InvoiceRow) => void;
}) {
  const t = useTranslations("billing");
  const locale = useLocale();

  const commission = () => {
    const rates = <section key="rates" className={SECTION}><Rates data={data} /></section>;
    const wallet = <Wallet key="wallet" data={data} closed={walletClosed} />;
    return data.wallet_balance < LOW_WALLET_THRESHOLD ? [wallet, rates] : [rates, wallet];
  };

  const free = freePlan(data.plan_free_expires_at);
  const freeSection = () => {
    if (!free) return null;
    if (free.phase === "active") {
      return (
        <section className={SECTION}>
          <dl className="text-sm"><Line label={t("usableUntil")}>{longDay(free.until, locale)}<small>{t("daysLeft", { n: free.daysLeft })}</small></Line></dl>
          <p className={NOTE}>{t("freeClosesOn", { date: longDay(free.closesOn, locale) })}</p>
        </section>
      );
    }
    const closed = free.phase === "blocked";
    return <Alert closed={closed} title={t(closed ? "closedTitle" : "freeExpiredTitle")} hint={closed ? t("freeClosedHint") : t("freeGraceHint", { date: nearDay(addDays(free.closesOn, -1), locale) })} />;
  };

  const fixedRate = () => {
    const bill = openBill(data.invoices);
    if (bill) return <BillAlert bill={bill} planType="fixed_rate" title={t("billDue")} onPay={() => onPay(bill)} />;
    const term = paidTerm(data);
    const canPay = !data.plan_pending_type && data.fixed_rate_term_tiers.length > 0;
    if (!term) {
      return (
        <Alert closed={false} title={t("unpaidTerm")} hint={t("unpaidTermHint")}>
          {canPay && <Button id="go-term" onClick={onTerm} className={cn(PRIMARY, "mt-3.5 max-lg:w-full")}>{t("chooseTerm")}</Button>}
        </Alert>
      );
    }
    const months = data.fixed_rate_term_months ?? 1;
    const off = data.invoices.find((row) => row.status === "paid" && row.period_end === term.until)?.discount_pct ?? 0;
    const next = nextBill(data, term.until, months);
    const sameDay = next.due === next.issued;
    return (
      <>
        <section className={SECTION}>
          <dl className="text-sm">
            {/* "1 month" buys the rest of a month, so its end date says more. */}
            {months > 1 && <Line label={t("prepaid")}>{t("nMonths", { n: months })}{off > 0 && ` ${t("discount", { pct: off })}`}</Line>}
            <Line label={t("usableUntil")}>{longDay(term.until, locale)}<small>{t("daysLeft", { n: term.daysLeft })}</small></Line>
          </dl>
        </section>
        {/* A legacy scheduled switch would replace this bill. */}
        {!data.plan_pending_type && data.effective_fixed_rate != null && (
          <Row
            title={t("nextBill")}
            amount={fmtTHB(next.amount)}
            hint={t(sameDay ? "nextBillSameDay" : "nextBillHint", { date: nearDay(next.issued, locale), months: next.months, due: nearDay(next.due, locale), closes: nearDay(next.closesOn, locale) })}
          >
            {canPay && <Button id="go-term" variant="outline" onClick={onTerm} className={term.daysLeft <= SOON ? PRIMARY : PILL_BUTTON}>{t("payAhead")}</Button>}
          </Row>
        )}
      </>
    );
  };

  const line = {
    free: free && free.phase !== "active" ? t("freeEndedOn", { date: longDay(free.until, locale) }) : t("freeLine"),
    commission: t("commissionLine"),
    fixed_rate: data.effective_fixed_rate == null ? t("noCommission") : t("fixedRateLine", { rate: fmtTHB(data.effective_fixed_rate) }),
  }[data.plan_type];

  return (
    <section aria-labelledby="plan-name" className={cn(CARD, PAD, "min-w-0")}>
      <div className="py-4 lg:pt-5 lg:pb-[18px]">
        <p className="text-sm text-earth-700">{t("yourPlan")}</p>
        <h2 id="plan-name" tabIndex={-1} className="text-[22px] leading-[1.35] font-semibold text-earth-900 outline-none">{t(PLAN_NAME[data.plan_type])}</h2>
        <p className="mt-0.5 text-sm text-earth-700 tabular-nums">{line}</p>
      </div>
      {data.plan_type === "commission" ? commission() : data.plan_type === "free" ? freeSection() : fixedRate()}
    </section>
  );
}

const CardHead = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="flex items-center justify-between gap-3 pt-3.5 pb-3 lg:pt-4">
    <h2 className="text-base font-semibold text-earth-900">{title}</h2>
    {children}
  </div>
);

export function OtherPlans({ data, onTerm, onCommission, onCancelPending }: {
  data: BillingData;
  onTerm: () => void;
  onCommission: () => void;
  onCancelPending: () => void;
}) {
  const t = useTranslations("billing");
  const locale = useLocale();
  const replaced = replaceableBill(data);
  const owes = data.plan_type === "fixed_rate" && !replaced && openBill(data.invoices) !== null;
  const pending = data.plan_pending_type;
  const best = Math.max(0, ...data.fixed_rate_term_tiers.map((tier) => tier.discount_pct));

  const row = (id: string, name: string, text: string, onClick: () => void) => (
    <button
      id={id}
      type="button"
      onClick={onClick}
      className="-mx-4 grid w-[calc(100%+2rem)] cursor-pointer grid-cols-[minmax(0,1fr)_16px] items-center gap-3 border-t border-earth-100 px-4 py-3 text-left text-sm transition-colors first:border-earth-200 hover:bg-earth-50 focus-visible:rounded-xl focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none focus-visible:ring-inset lg:-mx-6 lg:w-[calc(100%+3rem)] lg:px-6 lg:py-3.5"
    >
      <span>
        <span className="block font-semibold text-earth-900">{name}</span>
        <span className="mt-0.5 block text-xs leading-[1.6] text-pretty text-earth-700 tabular-nums">{text}</span>
      </span>
      <ChevronRight className="h-4 w-4 text-earth-600" aria-hidden />
    </button>
  );

  return (
    <section className={cn(CARD, PAD, "min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1")}>
      <CardHead title={t(data.plan_type === "free" ? "choosePlan" : "changePlan")} />
      {owes ? (
        <p className="border-t border-earth-200 py-3.5 text-sm text-earth-700">{t("payBillFirst")}</p>
      ) : pending ? (
        // Set before plan changes applied at once; the server refuses another until it is cancelled.
        <div className="border-t border-earth-200 py-3.5 text-sm text-earth-700">
          <p>
            {t(pending === data.plan_type ? "pendingRenewal" : "pendingSwitch", {
              plan: t(PLAN_NAME[pending as keyof typeof PLAN_NAME] ?? "freePlan"),
              months: data.plan_pending_term_months ?? 1,
              date: data.plan_pending_effective_at ? longDay(dayOf(data.plan_pending_effective_at), locale) : "–",
            })}
          </p>
          <Button id="cancel-pending" variant="outline" onClick={onCancelPending} className={cn(PILL_BUTTON, "mt-3")}>{t("cancelPending")}</Button>
        </div>
      ) : (
        <>
          <div>
            {(data.plan_type !== "fixed_rate" || replaced) && data.effective_fixed_rate != null && data.fixed_rate_term_tiers.some((tier) => tier.months !== replaced?.term_months) &&
              row("go-term", t(replaced ? "otherTerm" : "fixedRatePlan"), [t("fixedRateLine", { rate: fmtTHB(data.effective_fixed_rate) }), best > 0 && t("saveUpTo", { pct: best })].filter(Boolean).join(" "), onTerm)}
            {data.plan_type !== "commission" &&
              row("go-commission", t("commissionPlan"), t("commissionOffer", { guest: data.effective_commission_pct ?? "–", quick: data.effective_quick_commission_pct ?? "–" }), onCommission)}
          </div>
          <p className="border-t border-earth-200 pt-3 pb-3.5 text-xs leading-[1.6] text-pretty text-earth-700 tabular-nums">{replaced ? t("replacesBill", { amount: fmtTHB(replaced.amount) }) : t("samePlans")}</p>
        </>
      )}
    </section>
  );
}

/** One paid invoice. `full` adds the discount and how it was paid. */
export function PaidBill({ row, full }: { row: InvoiceRow; full?: boolean }) {
  const t = useTranslations("billing");
  const locale = useLocale();
  const { term_months: months, period_start: from, period_end: to } = row;
  // The rest of a month was sold as "1 month".
  const length = months === 1 && !from.endsWith("-01") ? t("nDays", { n: (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1 }) : t("nMonths", { n: months });
  // No verified slip means an admin marked it paid (Set Plan or Mark Paid).
  const how = row.slip_trans_ref ? t("transferRef", { ref: row.slip_trans_ref }) : !row.easyslip_verified && t("confirmedByTeam");
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 py-[11px]">
      <span className="font-medium text-earth-900">{fmtRange(from, to, locale)}</span>
      <span className="text-right font-medium text-earth-900">{fmtTHB(row.amount)}</span>
      <span className="text-xs text-earth-700">{length}{full && row.discount_pct > 0 && ` ${t("discount", { pct: row.discount_pct })}`}</span>
      <span className="text-right text-xs text-earth-700">{row.paid_at && t("paidOn", { date: longDay(dayOf(row.paid_at), locale) })}</span>
      {full && how && <span className="col-span-2 text-xs [overflow-wrap:anywhere] text-earth-700">{how}</span>}
    </li>
  );
}

export function PaidBills({ invoices }: { invoices: InvoiceRow[] }) {
  const t = useTranslations("billing");
  const paid = paidBills(invoices);
  if (paid.length === 0) return null;

  return (
    <section className={cn(CARD, PAD, "min-w-0")}>
      <CardHead title={t("paidBills")}>
        <Link href="/dashboard/wallet?tab=invoices" className={cn(LINK, "-my-2.5 inline-flex min-h-11 items-center")}>{t("seeAll")}</Link>
      </CardHead>
      <ul className="divide-y divide-earth-100 border-t border-earth-200 text-sm tabular-nums">
        {paid.map((row) => <PaidBill key={row.id} row={row} />)}
      </ul>
    </section>
  );
}
