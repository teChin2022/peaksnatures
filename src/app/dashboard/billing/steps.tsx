"use client";

import { useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ArrowLeft, Copy, ImageUp, Loader2, Smartphone } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import { StatusBadge } from "@/components/admin/status-badge";
import { PRIMARY } from "@/components/dashboard/edit-panel";
import { PromptPayQr } from "@/components/dashboard/promptpay-qr";
import { Button } from "@/components/ui/button";
import { useFilePreview, useSlipFromPhone } from "@/hooks/use-slip-file";
import { fmtTHB } from "@/lib/format-currency";
import { fmtRange } from "@/lib/format-date";
import type { InvoiceRow } from "@/lib/invoice";
import { payMethod } from "@/lib/platform-payment";
import type { SlipErrorKey } from "@/lib/slip-error";
import { useIsMobile } from "@/lib/use-is-mobile";
import { cn } from "@/lib/utils";
import { LOW_WALLET_THRESHOLD } from "@/lib/wallet-thresholds";
import { HEADING, LINK, Line, longDay, Rates, SECTION, TOP_UP } from "./plan-cards";
import { addDays, freePlan, nextBill, paidTerm, quoteTerm, type BillingData } from "./plan-view";

/** What the host is paying for: an invoice they owe, or a term not yet bought. */
export interface Bill {
  amount: number;
  /** Unknown for an old invoice the page did not list. */
  period?: { from: string; to: string };
  invoiceId?: string;
  months?: number;
  /** Money for the wallet. */
  topUp?: true;
}

export const billOf = (row: InvoiceRow): Bill => ({ amount: row.amount, period: { from: row.period_start, to: row.period_end }, invoiceId: row.id });

/** A step takes the page's place, with the way back beside its title. On phones it is the whole screen. */
export function Step({ title, wide, busy, onBack, children }: { title: string; wide?: boolean; busy: boolean; onBack: () => void; children: ReactNode }) {
  const t = useTranslations("billing");
  return (
    <>
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-label={t("back")}
          disabled={busy}
          onClick={onBack}
          className="-ml-3 grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full text-earth-700 hover:bg-earth-100 focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden />
        </button>
        <h1 id="step-heading" tabIndex={-1} className="text-xl leading-[1.35] font-bold text-earth-900 outline-none">{title}</h1>
      </div>
      <div className={cn("mt-2 lg:mt-4 lg:rounded-[18px] lg:border lg:border-earth-200 lg:bg-white", wide ? "lg:max-w-[816px]" : "pb-6 lg:max-w-[592px] lg:px-6 lg:pt-[22px]")}>{children}</div>
    </>
  );
}

/** One of a few choices. */
export function RadioCard({ name, value, checked, onPick, children }: { name: string; value: number; checked: boolean; onPick: () => void; children: ReactNode }) {
  return (
    <label className={cn("flex cursor-pointer items-start gap-3 rounded-[14px] border p-3.5 transition-colors", checked ? "border-brand bg-brand-50" : "border-earth-300 hover:border-earth-500")}>
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={onPick}
        className="mt-px h-5 w-5 shrink-0 cursor-pointer appearance-none rounded-full border border-earth-500 bg-white checked:border-[6px] checked:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      />
      <span className="min-w-0 flex-1 tabular-nums">{children}</span>
    </label>
  );
}

const Warning = ({ children }: { children: ReactNode }) => (
  <p className="mb-4 rounded-xl bg-amber-50 px-3.5 py-3 text-sm leading-[1.55] text-earth-800 tabular-nums">{children}</p>
);

/** The wallet stands in the way: topping up is the only button. */
function TopUpFirst({ children }: { children: ReactNode }) {
  const t = useTranslations("billing");
  return (
    <section className="rounded-[14px] bg-amber-50 p-4 lg:px-6 lg:py-[18px]">
      <h2 className="text-sm font-semibold text-amber-800">{t("topUpFirst")}</h2>
      <p className="mt-2 text-sm leading-[1.55] text-pretty text-earth-800 tabular-nums">{children}</p>
      <Button asChild variant="outline" className={cn(PRIMARY, "mt-3.5 max-lg:w-full")}><Link href={TOP_UP}>{t("topUp")}</Link></Button>
    </section>
  );
}

/** Leaving Free cannot be undone, and gives up the days that are left. */
function LosesFree({ data }: { data: BillingData }) {
  const t = useTranslations("billing");
  if (data.plan_type !== "free") return null;
  const free = freePlan(data.plan_free_expires_at);
  if (!free) return <Warning>{t("losesFreePlan")}</Warning>;
  return free.daysLeft > 0 ? <Warning>{t("losesFreeDays", { days: free.daysLeft })}</Warning> : null;
}

export function ChooseTerm({ data, months, busy, onChange, onBack, onNext }: {
  data: BillingData;
  months: number;
  busy: boolean;
  onChange: (months: number) => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const t = useTranslations("billing");
  const locale = useLocale();
  const rate = data.effective_fixed_rate ?? 0;
  const renews = data.plan_type === "fixed_rate";
  const ahead = paidTerm(data) !== null;
  const quote = quoteTerm(data, months);
  const next = nextBill(data, quote.period_end, months);
  // The rest of a month is sold by the day, before the whole months begin.
  const stubEnd = quote.stub_amount > 0 ? addDays(quote.period_start, quote.prorated_days - 1) : null;
  const range = (from: string, to: string) => fmtRange(from, to, locale);

  return (
    <Step title={t(ahead ? "payAhead" : renews ? "payTerm" : "toFixedRate")} busy={busy} onBack={onBack}>
      <p className="mb-3.5 text-sm text-pretty text-earth-700">
        {renews ? t(ahead ? "aheadLead" : "lapsedLead", { date: longDay(quote.period_start, locale) }) : t("fixedRateLead")}
      </p>
      <LosesFree data={data} />
      <fieldset disabled={busy}>
        <legend className="sr-only">{t("howLong")}</legend>
        <div className="space-y-2">
          {data.fixed_rate_term_tiers.map((tier) => {
            const price = quoteTerm(data, tier.months);
            return (
              <RadioCard key={tier.months} name="term" value={tier.months} checked={tier.months === months} onPick={() => onChange(tier.months)}>
                <span className="flex flex-wrap items-center justify-between gap-x-3 text-sm font-semibold text-earth-900">
                  <span className="flex items-center gap-2">
                    {t("nMonths", { n: tier.months })}
                    {price.discount_pct > 0 && <StatusBadge status="active" label={t("discount", { pct: price.discount_pct })} />}
                  </span>
                  <span className="text-base">{fmtTHB(price.amount)}</span>
                </span>
                <span className="mt-0.5 block text-xs leading-[1.55] text-earth-700">
                  {tier.months === 1 && price.stub_amount > 0
                    ? t("restOfMonth", { days: price.prorated_days, rate: fmtTHB(rate) })
                    : [t("until", { date: longDay(price.period_end, locale) }), price.discount_pct > 0 && t("perMonth", { amount: fmtTHB(Math.round(price.term_amount / tier.months)) })].filter(Boolean).join(" ")}
                </span>
              </RadioCard>
            );
          })}
        </div>
      </fieldset>

      <section aria-live="polite" className={cn(SECTION, "mt-4")}>
        <h2 className={cn(HEADING, "mb-2")}>{t("payToday")}</h2>
        <dl className="text-sm">
          {stubEnd && <Line label={t("stubLine", { period: range(quote.period_start, stubEnd), days: quote.prorated_days })}>{fmtTHB(quote.stub_amount)}</Line>}
          {quote.term_amount > 0 && (
            <Line label={[range(stubEnd ? addDays(stubEnd, 1) : quote.period_start, quote.period_end), quote.discount_pct > 0 && `(${t("discount", { pct: quote.discount_pct })})`].filter(Boolean).join(" ")}>
              {fmtTHB(quote.term_amount)}
            </Line>
          )}
          <Line label={t("total")} total>{fmtTHB(quote.amount)}</Line>
        </dl>
        <p className="mt-2 text-xs leading-[1.6] text-earth-700 tabular-nums">
          {t("afterTerm", { date: longDay(next.issued, locale), months: next.months, amount: fmtTHB(next.amount) })}
          {!renews && data.wallet_balance > 0 && <span className="block">{t("walletKept", { amount: fmtTHB(data.wallet_balance) })}</span>}
        </p>
      </section>

      {/* The server refuses it too, except to a host already paying ahead. */}
      {data.wallet_balance < 0 && !ahead ? (
        <TopUpFirst>{t("clearDebt", { debt: fmtTHB(-data.wallet_balance) })}</TopUpFirst>
      ) : (
        <Button disabled={busy} onClick={onNext} className={cn(PRIMARY, "mt-1 min-w-[200px] tabular-nums max-lg:w-full")}>
          {busy && <Loader2 className="animate-spin" aria-hidden />}
          {t("goPay", { amount: fmtTHB(quote.amount) })}
        </Button>
      )}
    </Step>
  );
}

export function ToCommission({ data, busy, onBack, onSwitch }: { data: BillingData; busy: boolean; onBack: () => void; onSwitch: () => void }) {
  const t = useTranslations("billing");
  const locale = useLocale();
  const term = paidTerm(data);
  const short = LOW_WALLET_THRESHOLD - data.wallet_balance;
  return (
    <Step title={t("toCommission")} busy={busy} onBack={onBack}>
      <div className="pb-4">
        <p className="mb-3.5 text-sm text-pretty text-earth-700">{t("commissionLead")}</p>
        <LosesFree data={data} />
        {term && <Warning>{t("losesTerm", { date: longDay(term.until, locale), days: term.daysLeft })}</Warning>}
        <Rates data={data} />
      </div>
      {short > 0 ? (
        <TopUpFirst>{t("needsWallet", { min: fmtTHB(LOW_WALLET_THRESHOLD), balance: fmtTHB(data.wallet_balance), short: fmtTHB(short) })}</TopUpFirst>
      ) : (
        <>
          <dl className={cn(SECTION, "text-sm")}><Line label={t("walletNow")}>{fmtTHB(data.wallet_balance)}</Line></dl>
          <Button disabled={busy} onClick={onSwitch} className={cn(PRIMARY, "mt-1 min-w-[200px] tabular-nums max-lg:w-full", term && "bg-red-700 hover:bg-red-800")}>
            {busy && <Loader2 className="animate-spin" aria-hidden />}
            {term ? t("switchAndLose", { days: term.daysLeft }) : t("switchGo")}
          </Button>
        </>
      )}
    </Step>
  );
}

/** What the same slip can still go through after: a lost connection, a check that failed, a bank that is slow to report. */
const CAN_RESEND = ["network", "failed", "pending"];

/** Why the slip was refused, and what to do with money already sent. */
function Refused({ reason }: { reason: SlipErrorKey | "network" }) {
  const t = useTranslations("billing");
  const email = useTranslations("home")("contactEmailValue");
  return (
    <div role="alert" className={cn("mt-3 rounded-xl px-3.5 py-3 text-sm leading-[1.55] text-earth-800", reason === "pending" ? "bg-amber-50" : "bg-red-50")}>
      <p className={cn("font-semibold", reason === "pending" ? "text-amber-800" : "text-red-700")}>{t(`slip_${reason}`)}</p>
      <p>
        {t.rich(`slip_${reason}_next`, {
          mail: () => <a href={`mailto:${email}`} className="font-medium text-brand underline underline-offset-4">{email}</a>,
        })}
      </p>
    </div>
  );
}

export function PayStep({ bill, data, file, refused, sending, onFile, onBack, onSend }: {
  bill: Bill;
  data: BillingData;
  file: File | null;
  refused: SlipErrorKey | "network" | null;
  sending: boolean;
  onFile: (file: File | null) => void;
  onBack: () => void;
  onSend: () => void;
}) {
  const t = useTranslations("billing");
  const locale = useLocale();
  const isMobile = useIsMobile();
  const [fromPhone, setFromPhone] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const preview = useFilePreview(file);
  const uploadLink = useSlipFromPhone(fromPhone && !isMobile && !file, onFile);
  const payment = data.platform_payment;
  const method = payMethod(payment);
  const amount = <p className="mt-0.5 text-[32px] leading-tight font-semibold text-earth-900 tabular-nums">{fmtTHB(bill.amount)}</p>;

  const copyAccount = async () => {
    try {
      await navigator.clipboard.writeText(payment!.bank_account_number!);
      toast.success(t("accountCopied"));
    } catch {
      toast.error(t("copyFailed"));
    }
  };

  return (
    <Step title={t("payBill")} wide busy={sending} onBack={onBack}>
      <div className="lg:grid lg:grid-cols-2 lg:divide-x lg:divide-earth-200">
        <section className="border-t border-earth-200 py-4 lg:border-t-0 lg:px-6 lg:pt-[22px] lg:pb-[26px]">
          <h2 className={cn(HEADING, "mb-1")}>{t("payStep1")}</h2>
          {bill.topUp && <p className="text-sm text-earth-700">{t("billTopUp")}</p>}
          {bill.period && <p className="text-sm text-earth-700 tabular-nums">{t("billPeriod", { period: fmtRange(bill.period.from, bill.period.to, locale) })}</p>}
          {method === "bank" ? (
            <>
              {amount}
              <dl className="mt-2.5 divide-y divide-earth-100 text-sm [&_dd]:font-medium [&>div]:min-h-11 [&>div]:items-center [&>div]:py-0">
                <Line label={t("bank")}>{payment!.bank_name}</Line>
                <Line label={t("accountNumber")}>
                  <span className="inline-flex flex-wrap items-center justify-end gap-x-2">
                    {payment!.bank_account_number}
                    <button type="button" onClick={copyAccount} className={cn(LINK, "inline-flex min-h-11 items-center gap-1.5")}><Copy className="h-4 w-4" aria-hidden />{t("copy")}</button>
                  </span>
                </Line>
                {payment!.bank_account_name && <Line label={t("accountName")}>{payment!.bank_account_name}</Line>}
              </dl>
            </>
          ) : (
            <div className="text-center">
              {amount}
              {method === "qr" ? (
                <div className="mt-3">
                  <PromptPayQr promptpayId={payment!.promptpay_id!} amount={bill.amount}>
                    {payment!.bank_account_name && <p className="mt-2.5 text-sm font-medium text-earth-900">{payment!.bank_account_name}</p>}
                    <p className={cn("text-sm text-earth-700 tabular-nums", !payment!.bank_account_name && "mt-2.5")}>{t("promptpay", { id: payment!.promptpay_id!.replace(/^(\d{3})(\d{3})(\d{4})$/, "$1-$2-$3") })}</p>
                  </PromptPayQr>
                </div>
              ) : <p className="mt-3 text-sm text-pretty text-red-700">{t("noAccount")}</p>}
            </div>
          )}
        </section>

        <section className="border-t border-earth-200 py-4 max-lg:pb-6 lg:border-t-0 lg:px-6 lg:pt-[22px] lg:pb-[26px]">
          <h2 className={cn(HEADING, "mb-1")}>{t("payStep2")}</h2>
          {/* The routes refuse a slip older than an hour (easyslip.ts MAX_SLIP_AGE_MS). */}
          <p className="text-sm text-earth-700">{t("slipHint")}</p>
          <input ref={input} type="file" accept="image/*" aria-label={t("pickSlip")} className="hidden" onChange={(e) => onFile(e.target.files?.[0] ?? file)} />
          {file ? (
            <div className="mt-3 grid grid-cols-[104px_minmax(0,1fr)] items-center gap-3.5">
              {preview && <img src={preview} alt={t("pickedSlip")} className="max-h-52 w-[104px] rounded-[10px] border border-earth-200 bg-white object-contain" />}
              <div className="col-start-2">
                <p className="text-sm font-medium text-earth-900">{t("pickedSlip")}</p>
                <button type="button" disabled={sending} onClick={() => input.current?.click()} className={cn(LINK, "min-h-11")}>{t("otherSlip")}</button>
              </div>
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => input.current?.click()}
                className="mt-3 flex min-h-[132px] w-full cursor-pointer flex-col items-center justify-center gap-1 rounded-[14px] border-[1.5px] border-dashed border-earth-500 bg-white text-sm font-medium text-earth-900 transition-colors hover:bg-earth-50 focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:outline-none"
              >
                <ImageUp className="h-[26px] w-[26px] text-brand" aria-hidden />
                {t("pickSlip")}
              </button>
              {!isMobile && (
                <>
                  <button type="button" aria-expanded={fromPhone} onClick={() => setFromPhone(!fromPhone)} className={cn(LINK, "mt-1 inline-flex min-h-11 items-center gap-1.5 px-1")}>
                    <Smartphone className="h-4 w-4" aria-hidden />
                    {t("fromPhone")}
                  </button>
                  {/* Asked for, so it is never taken for the code that pays. */}
                  {fromPhone && (
                    <div className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4 rounded-[14px] border border-earth-200 p-3">
                      <QRCodeSVG value={uploadLink} size={88} level="M" role="img" aria-label={t("fromPhone")} />
                      <p className="text-sm text-pretty text-earth-800">{t("fromPhoneHint")}</p>
                    </div>
                  )}
                </>
              )}
            </>
          )}
          {refused && <Refused reason={refused} />}
          <Button disabled={!file || sending || (refused !== null && !CAN_RESEND.includes(refused))} onClick={onSend} className={cn(PRIMARY, "mt-4 w-full")}>
            {sending && <Loader2 className="animate-spin" aria-hidden />}
            {t("sendSlip")}
          </Button>
        </section>
      </div>
    </Step>
  );
}
