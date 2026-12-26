"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { ChevronRight } from "lucide-react";
import { CARD, PILL_BUTTON, PRIMARY, RadioCard } from "@/components/dashboard/edit-panel";
import { Button } from "@/components/ui/button";
import { fmtNetTHB, fmtTHB } from "@/lib/format-currency";
import type { InvoiceRow } from "@/lib/invoice";
import { TOPUP_AMOUNTS } from "@/lib/topup-amounts";
import { cn } from "@/lib/utils";
import { LOW_WALLET_THRESHOLD } from "@/lib/wallet-thresholds";
import { AMOUNT, BillAlert, HEADING, LINK, PAD, SECTION, WalletAlert } from "../billing/plan-cards";
import type { BillingData } from "../billing/plan-view";
import { Step } from "../billing/steps";

/** The smallest top-up that brings the wallet back to where hosts stop being warned, or the largest there is. */
export const usualTopUp = (balance: number): number => TOPUP_AMOUNTS.find((amount) => balance + amount >= LOW_WALLET_THRESHOLD) ?? TOPUP_AMOUNTS[TOPUP_AMOUNTS.length - 1];

/** What is owed, and what is in the wallet. */
export function Money({ data, walletClosed, bill, onPay, onTopUp }: {
  data: BillingData;
  walletClosed: boolean;
  bill: InvoiceRow | null;
  onPay: (bill: InvoiceRow) => void;
  onTopUp: () => void;
}) {
  const t = useTranslations("walletPage");
  const tb = useTranslations("billing");
  const { plan_type: plan, wallet_balance: balance } = data;
  const min = fmtTHB(LOW_WALLET_THRESHOLD);
  const topUp = (className: string) => <Button id="go-topup" variant="outline" onClick={onTopUp} className={className}>{tb("topUp")}</Button>;

  return (
    <section className={cn(CARD, PAD, "[&>:first-child]:border-t-0")}>
      {bill && <BillAlert as="h2" bill={bill} planType={plan} title={t("billDue")} onPay={() => onPay(bill)} />}
      {plan === "commission" && balance < LOW_WALLET_THRESHOLD ? (
        <WalletAlert as="h2" data={data} closed={walletClosed}>{topUp(cn(PRIMARY, "mt-3.5 max-lg:w-full"))}</WalletAlert>
      ) : (
        <section className={cn(SECTION, "flex items-center justify-between gap-4")}>
          <div className="min-w-0 text-sm text-pretty text-earth-700 tabular-nums">
            <h2 className={HEADING}>{t("inWallet")}</h2>
            <p className={AMOUNT}>{fmtNetTHB(balance)}</p>
            {plan === "commission" ? <p>{tb("walletWarnsAt", { min })}</p> : <p>{t(plan === "free" ? "freeNoCommission" : "fixedRateNoCommission")}</p>}
            {plan === "free" && (balance < LOW_WALLET_THRESHOLD ? <p>{t("needForCommission", { min })}</p> : (
              <>
                <p>{t("enoughForCommission")}</p>
                <Link href="/dashboard/billing" className={cn(LINK, "-mb-3 inline-flex min-h-11 items-center gap-0.5")}>{t("choosePlan")}<ChevronRight className="h-4 w-4" aria-hidden /></Link>
              </>
            ))}
          </div>
          {topUp(plan === "commission" ? PRIMARY : PILL_BUTTON)}
        </section>
      )}
    </section>
  );
}

export function ChooseAmount({ balance, amount, onChange, onBack, onNext }: { balance: number; amount: number; onChange: (amount: number) => void; onBack: () => void; onNext: () => void }) {
  const t = useTranslations("walletPage");
  const tb = useTranslations("billing");
  return (
    <Step title={tb("topUp")} busy={false} onBack={onBack}>
      <p className="mb-3.5 text-sm text-earth-700 tabular-nums">{t(balance < 0 ? "oweNow" : "haveNow", { amount: fmtTHB(Math.abs(balance)) })}</p>
      <fieldset>
        <legend className="sr-only">{t("howMuch")}</legend>
        <div className="space-y-2">
          {TOPUP_AMOUNTS.map((option) => {
            const then = balance + option;
            return (
              <RadioCard key={option} name="amount" value={option} checked={option === amount} onPick={() => onChange(option)}>
                <span className="block text-base leading-[1.4] font-semibold text-earth-900">{fmtTHB(option)}</span>
                <span className={cn("mt-0.5 block text-xs leading-[1.55]", then < 0 ? "text-amber-800" : "text-earth-700")}>
                  {t(then < 0 ? "stillOwe" : "willHave", { amount: fmtTHB(Math.abs(then)) })}
                </span>
              </RadioCard>
            );
          })}
        </div>
      </fieldset>
      <Button onClick={onNext} className={cn(PRIMARY, "mt-5 min-w-[200px] tabular-nums max-lg:w-full")}>{tb("goPay", { amount: fmtTHB(amount) })}</Button>
    </Step>
  );
}
