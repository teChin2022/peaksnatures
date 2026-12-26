"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ArrowLeft, Copy, Link2, Phone } from "lucide-react";
import { StatusBadge } from "@/components/admin/status-badge";
import { FOCUS, PILL_BUTTON, PRIMARY } from "@/components/dashboard/edit-panel";
import { Button } from "@/components/ui/button";
import { billingTodayStr } from "@/lib/billing-dates";
import { fmtTHB } from "@/lib/format-currency";
import { fmtDateStr } from "@/lib/format-date";
import { cn } from "@/lib/utils";
import type { PromoCode } from "@/types/database";
import { stayText } from "../bookings/bookings";
import { codeState, feesOf, isCancelled, isDone, isPayable, paymentsOf, whenText, type Referrer, type Use } from "./promos";

const PAGE = 10;
const LINK = cn("cursor-pointer rounded-sm text-sm font-medium text-brand underline-offset-4 hover:underline", FOCUS);
/** Runs to the panel's edges, so what follows needs no line above it. */
const TINTED = "-mx-4 border-t border-earth-200 p-4 sm:-mx-6 sm:px-6 lg:py-[18px] [&+section]:border-transparent";
const SECTION = "border-t border-earth-200 py-4";
const HEADING = "text-sm font-semibold text-earth-900";

const day = (date: string, locale: string) => fmtDateStr(date, "d MMM yyyy", locale);

/** What a code takes off, or what a referrer gets: "10%" or "฿300". */
export const amountText = (type: PromoCode["discount_type"] | null, value: number | null) =>
  type === "percentage" ? `${Number(value)}%` : fmtTHB(Number(value));

/** From lg a card beside the list; on phones it takes the list's place. */
function Panel({ title, badge, spaced, onBack, children }: { title: string; badge?: ReactNode; spaced?: boolean; onBack: () => void; children: ReactNode }) {
  const t = useTranslations("dashboardPromoCodes");
  return (
    <article aria-labelledby="promo-heading" className="flex min-w-0 flex-col max-lg:flex-1 lg:sticky lg:top-8 lg:max-h-[calc(100dvh-140px)] lg:min-h-[320px] lg:overflow-hidden lg:rounded-[18px] lg:border lg:border-earth-200 lg:bg-white">
      <div className="flex items-center gap-1 max-lg:pt-1 lg:gap-3 lg:px-6 lg:pt-[18px]">
        <button
          type="button"
          aria-label={t("backToList")}
          onClick={onBack}
          className="-ml-3 grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full text-earth-700 focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none lg:hidden"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden />
        </button>
        <h2 id="promo-heading" tabIndex={-1} className={cn("min-w-0 flex-1 text-lg leading-[1.4] font-semibold [overflow-wrap:anywhere] text-earth-900 outline-none", spaced && "tracking-[.02em]")}>{title}</h2>
        {badge}
      </div>
      <div className="@container lg:overflow-y-auto lg:px-6 lg:pt-0.5">{children}</div>
    </article>
  );
}

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-1">
      <dt className="shrink-0 text-earth-700">{label}</dt>
      <dd className="text-right [overflow-wrap:anywhere] text-earth-900 tabular-nums">{children}</dd>
    </div>
  );
}

/** The guest's name, opening their booking. The link covers both lines of its entry. */
function Guest({ use, muted }: { use: Use; muted?: boolean }) {
  const t = useTranslations("dashboardPromoCodes");
  const name = cn("min-w-0 [overflow-wrap:anywhere]", muted ? "text-earth-600" : "font-medium text-earth-900");
  if (!use.stay) return <span className={name}>{use.guest}</span>;
  return (
    <Link
      href={`/dashboard/bookings?booking=${use.stay.bookingId}`}
      aria-label={t("openBooking", { guest: use.guest })}
      className={cn(name, "relative justify-self-start rounded-sm underline-offset-4 outline-none after:absolute after:-inset-x-1 after:-top-2.5 after:-bottom-7 after:rounded-lg hover:underline focus-visible:after:ring-2 focus-visible:after:ring-brand")}
    >
      {use.guest}
    </Link>
  );
}

export const STATE_LABEL = { INACTIVE: "stateOff", EXPIRED: "stateExpired", MAX_USES: "stateUsedUp", NOT_STARTED: "stateScheduled" } as const;

export function CodeDetail({ code, uses, enabled, url, today, busy, onBack, onCopy, onEdit, onFlip, onDelete, onAllow, onReferrer }: {
  code: PromoCode;
  /** Every booking made with it, newest first. */
  uses: Use[];
  /** Guests can use codes at all. */
  enabled: boolean;
  url: string;
  today: string;
  busy: boolean;
  onBack: () => void;
  onCopy: (text: string, what: "link" | "code") => void;
  onEdit: () => void;
  onFlip: () => void;
  onDelete: () => void;
  onAllow: () => void;
  onReferrer: (name: string) => void;
}) {
  const t = useTranslations("dashboardPromoCodes");
  const locale = useLocale();
  const [shown, setShown] = useState(PAGE);
  const state = codeState(code, today);
  const done = isDone(state);
  const discount = Number(code.discount_value) > 0;

  const share = !code.is_active ? (
    <section className={cn(TINTED, "flex flex-wrap items-center justify-between gap-x-4 gap-y-3 bg-earth-100 text-sm text-earth-700")}>
      <div className="flex-[1_1_220px]">
        <h3 className={HEADING}>{t("offTitle")}</h3>
        <p>{t("offHint")}</p>
      </div>
      <Button id="promo-flip" disabled={busy} onClick={onFlip} className={PRIMARY}>{t("turnOn")}</Button>
    </section>
  ) : done ? (
    <section className={cn(TINTED, "flex flex-wrap items-center justify-between gap-x-4 gap-y-3 bg-earth-100 text-sm text-earth-700")}>
      <div className="flex-[1_1_220px]">
        <h3 className={cn(HEADING, "tabular-nums")}>{state === "EXPIRED" ? t("expiredTitle", { date: day(code.expires_at!, locale) }) : t("usedUpTitle", { max: code.max_uses! })}</h3>
        <p>{t("endedHint")}</p>
      </div>
      <Button id="promo-edit" variant="outline" onClick={onEdit} className={PILL_BUTTON}>{t("editCode")}</Button>
    </section>
  ) : !enabled ? (
    <section className={cn(TINTED, "bg-amber-50")}>
      <h3 className="text-sm font-semibold text-amber-800">{t("masterOffTitle")}</h3>
      <p className="mt-1 text-sm text-pretty text-earth-800">{t("masterOffHint")}</p>
      <Button disabled={busy} onClick={onAllow} className={cn(PRIMARY, "mt-3")}>{t("allowCodes")}</Button>
    </section>
  ) : (
    <section className={SECTION}>
      <h3 className={cn(HEADING, "mb-2")}>{t("shareTitle")}</h3>
      <p className="text-sm text-earth-700">
        {t("shareHint")}
        {state === "NOT_STARTED" && ` ${t("startsOn", { date: day(code.start_at!, locale) })}`}
      </p>
      <p className="mt-2 text-sm font-medium [overflow-wrap:anywhere] text-earth-900">{url.replace(/^https?:\/\//, "")}</p>
      <div className="mt-3 grid grid-cols-2 gap-2 @md:flex">
        <Button id="promo-copy" onClick={() => onCopy(url, "link")} className={cn(PRIMARY, "has-[>svg]:px-2.5 @md:has-[>svg]:px-[18px]")}><Link2 aria-hidden />{t("copyLink")}</Button>
        <Button variant="outline" onClick={() => onCopy(code.code, "code")} className={cn(PILL_BUTTON, "has-[>svg]:px-2.5 @md:has-[>svg]:px-[18px]")}><Copy aria-hidden />{t("copyCode")}</Button>
      </div>
    </section>
  );

  return (
    <Panel
      title={code.code}
      spaced
      badge={state ? <StatusBadge status="muted" label={t(STATE_LABEL[state])} /> : enabled && <StatusBadge status="active" label={t("stateActive")} />}
      onBack={onBack}
    >
      <p className="pb-4 text-xs text-earth-600 tabular-nums">{t("createdOn", { date: day(billingTodayStr(new Date(code.created_at)), locale) })}</p>
      {share}

      <section className={SECTION}>
        <div className="-mt-2 -mb-1 flex items-center justify-between gap-2">
          <h3 className={cn(HEADING, "py-2.5")}>{t("details")}</h3>
          {/* An ended code has its own button for this, above. */}
          {(!done || !code.is_active) && <button id="promo-edit" type="button" onClick={onEdit} className={cn(LINK, "min-h-11 lg:min-h-10")}>{t("edit")}</button>}
        </div>
        <dl className="text-sm">
          <Line label={t("guestDiscount")}>
            {!discount ? t("noDiscount") : code.discount_type === "percentage" ? t("percentOfBooking", { value: Number(code.discount_value) }) : fmtTHB(Number(code.discount_value))}
          </Line>
          <Line label={t("validity")}>{whenText(code, today, locale, { from: (date) => t("from", { date }), until: (date) => t("until", { date }), always: t("noExpiry") })}</Line>
          <Line label={t("useCount")}>{code.max_uses != null ? t("usedOfMax", { count: code.times_used, max: code.max_uses }) : t("unlimited")}</Line>
          <Line label={t("perGuest")}>{t(code.one_use_per_guest ? "once" : "manyTimes")}</Line>
          <Line label={t("referrer")}>
            {code.recommender_name ? (
              <button type="button" onClick={() => onReferrer(code.recommender_name!.trim())} className={cn(LINK, "relative text-right after:absolute after:-inset-x-2 after:-inset-y-3")}>{code.recommender_name}</button>
            ) : t("none")}
          </Line>
          {code.recommender_name && (
            <Line label={t("feePerUse")}>
              {code.commission_type === "percentage" ? t("percentBeforeDiscount", { value: Number(code.commission_value) }) : fmtTHB(Number(code.commission_value ?? 0))}
            </Line>
          )}
        </dl>
      </section>

      <section className={SECTION}>
        <h3 className={cn(HEADING, "tabular-nums")}>{uses.length > 0 ? t("usesTitle", { count: uses.length }) : t("noUses")}</h3>
        {uses.length > 0 && (
          <ul className="mt-2 divide-y divide-earth-100 text-sm tabular-nums">
            {uses.slice(0, shown).map((use) => {
              const gone = isCancelled(use);
              return (
                <li key={use.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 py-[9px]">
                  <Guest use={use} muted={gone} />
                  <span className={cn("text-right", gone ? "text-earth-600" : "text-earth-900")}>{gone ? t("cancelled") : use.discount > 0 && t("off", { amount: fmtTHB(use.discount) })}</span>
                  <span className="text-xs leading-[1.7] text-earth-700">{use.stay && t("stay", { dates: stayText(use.stay.checkIn, use.stay.checkOut, today, locale) })}</span>
                  <span className="text-right text-xs leading-[1.7] text-earth-700">{use.fee > 0 && use.payout !== "cancelled" && t("fee", { amount: fmtTHB(use.fee) })}</span>
                </li>
              );
            })}
          </ul>
        )}
        {uses.length > shown && (
          <div className="grid justify-items-center pt-4">
            <Button variant="outline" onClick={() => setShown(shown + PAGE)} className={PILL_BUTTON}>{t("showMore", { count: uses.length - shown })}</Button>
          </div>
        )}
      </section>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-earth-200 pt-4 pb-6 lg:py-3.5">
        {!done && <Button id="promo-flip" variant="outline" disabled={busy} onClick={onFlip} className={PILL_BUTTON}>{t("turnOff")}</Button>}
        <button id="promo-delete" type="button" disabled={busy} onClick={onDelete} className={cn("ml-auto min-h-11 cursor-pointer rounded-full px-1 text-sm font-medium text-red-700 underline-offset-4 hover:underline disabled:opacity-50", FOCUS)}>{t("deleteCode")}</button>
      </div>
    </Panel>
  );
}

export function ReferrerDetail({ referrer, staff, today, busy, onBack, onCopy, onPay }: {
  referrer: Referrer;
  /** Only the owner records a payment. */
  staff: boolean;
  today: string;
  busy: boolean;
  onBack: () => void;
  onCopy: (text: string, what: "promptpay") => void;
  onPay: (uses: Use[]) => void;
}) {
  const t = useTranslations("dashboardPromoCodes");
  const locale = useLocale();
  const { phone, promptpay, codes, count, owed, paid } = referrer;
  // Paying before the guest has left is how a host pays for a stay that is then cancelled.
  const [ticked, setTicked] = useState(() => new Set(owed.filter((u) => isPayable(u, today)).map((u) => u.id)));
  const picked = owed.filter((u) => ticked.has(u.id));
  const name = referrer.name || t("referrer");

  const stayLine = (use: Use) =>
    [
      codes.length > 1 && use.code,
      use.stay && t("stay", { dates: stayText(use.stay.checkIn, use.stay.checkOut, today, locale) }),
      use.stay && (use.stay.cancelled ? t("cancelled") : !isPayable(use, today) && t("notCheckedOut")),
    ].filter(Boolean).join(" · ");

  return (
    <Panel title={referrer.name || t("noName")} onBack={onBack}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 pb-4">
        <p className="flex-[1_1_200px] text-xs [overflow-wrap:anywhere] text-earth-600 tabular-nums">{t("codesOf", { codes: codes.map((c) => c.code).join(", ") })} · {t("referredCount", { count })}</p>
        {phone && (
          <Button asChild variant="outline" className={cn(PILL_BUTTON, "has-[>svg]:px-[18px] [&_svg]:text-brand")}>
            <a href={`tel:${phone}`} aria-label={t("call", { name, phone })}>
              <Phone aria-hidden />
              <span className="tabular-nums">{phone}</span>
            </a>
          </Button>
        )}
      </div>

      {owed.length > 0 ? (
        <section className={cn(TINTED, "bg-amber-50")}>
          <h3 className="mb-3 text-sm font-semibold text-amber-800">{t("owed")}</h3>
          <p className="text-[32px] leading-tight font-semibold text-earth-900 tabular-nums">{fmtTHB(feesOf(owed))}</p>
          <div className="mt-1.5 flex min-h-11 flex-wrap items-center gap-x-3 text-sm text-earth-800 lg:min-h-10">
            {promptpay ? (
              <>
                <span>{t("promptpay")} <b className="font-semibold tabular-nums">{promptpay}</b></span>
                <button type="button" aria-label={t("copyPromptpay")} onClick={() => onCopy(promptpay, "promptpay")} className={cn(LINK, "inline-flex min-h-11 items-center gap-1.5 px-1 lg:min-h-10")}>
                  <Copy className="h-4 w-4" aria-hidden />
                  {t("copy")}
                </button>
              </>
            ) : t("noPromptpay")}
          </div>
          {staff ? (
            <>
              <ul className="mt-2 divide-y divide-amber-200 border-t border-amber-200 text-sm tabular-nums">
                {owed.map((use) => (
                  <li key={use.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 py-[9px]">
                    <Guest use={use} />
                    <span className="text-right text-earth-900">{fmtTHB(use.fee)}</span>
                    <span className="col-span-2 text-xs leading-[1.7] text-earth-700">{stayLine(use)}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-earth-700">{t("ownerOnly")}</p>
            </>
          ) : (
            <>
              <div className="mt-2 divide-y divide-amber-200 border-t border-amber-200 text-sm tabular-nums">
                {owed.map((use) => (
                  <label key={use.id} className="flex min-h-11 cursor-pointer items-start gap-2.5 py-2 text-earth-900">
                    <input
                      type="checkbox"
                      checked={ticked.has(use.id)}
                      onChange={() => setTicked(new Set(ticked.has(use.id) ? [...ticked].filter((id) => id !== use.id) : [...ticked, use.id]))}
                      className="size-5 shrink-0 cursor-pointer rounded accent-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:outline-none"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium [overflow-wrap:anywhere]">{use.guest}</span>
                      <span className="block text-xs leading-[1.7] text-earth-700">{stayLine(use)}</span>
                    </span>
                    <span className="font-medium">{fmtTHB(use.fee)}</span>
                  </label>
                ))}
              </div>
              <div className="mt-3 grid gap-2 @md:grid-cols-[minmax(0,1fr)_auto] @md:items-center">
                <p className="text-xs text-pretty text-earth-700">{t("payHint", { name })}</p>
                <Button id="promo-pay" disabled={busy || picked.length === 0} onClick={() => onPay(picked)} className={cn(PRIMARY, "tabular-nums")}>{t("recordPaid", { amount: fmtTHB(feesOf(picked)) })}</Button>
              </div>
            </>
          )}
        </section>
      ) : count === 0 && <p className={cn(TINTED, "bg-earth-100 text-sm text-earth-700")}>{t("noReferrals", { name })}</p>}

      {paid.length > 0 && (
        <section className={cn(SECTION, "pb-6")}>
          <h3 className={cn(HEADING, "mb-2 tabular-nums")}>{t("paidTotal", { amount: fmtTHB(feesOf(paid)) })}</h3>
          <ul className="divide-y divide-earth-100 text-sm tabular-nums">
            {paymentsOf(paid).map((uses) => (
              <li key={uses[0].id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 py-[9px]">
                <span className="font-medium text-earth-900">{day(uses[0].paidOn, locale)}</span>
                <span className="text-right text-earth-900">{fmtTHB(feesOf(uses))}</span>
                <span className="col-span-2 text-xs leading-[1.7] [overflow-wrap:anywhere] text-earth-700">
                  {uses.map((u) => u.guest).join(", ")}
                  {uses[0].note && <span className="block">{t("noteLine", { note: uses[0].note })}</span>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Panel>
  );
}
