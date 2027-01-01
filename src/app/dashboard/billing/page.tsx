"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { AskDialog } from "@/components/dashboard/edit-panel";
import { ErrorView } from "@/components/error-view";
import { Skeleton } from "@/components/ui/skeleton";
import { beforeBill } from "@/lib/billing-calc";
import { MyPlan, OtherPlans, PaidBills } from "./plan-cards";
import { replaceableBill, usualTerm } from "./plan-view";
import { readBilling, type Billing } from "./read-billing";
import { billOf, ChooseTerm, PayStep, ToCommission, type Bill } from "./steps";
import { STEP_SCREEN, usePaySteps } from "./use-pay-steps";

const COLUMNS = "mt-4 grid gap-4 lg:mt-5 lg:grid-cols-[minmax(0,1fr)_300px] lg:grid-rows-[auto_1fr] lg:items-start lg:gap-6 xl:grid-cols-[minmax(0,1fr)_360px]";

export default function DashboardBillingPage() {
  const t = useTranslations("billing");
  const te = useTranslations("errorPage");
  const [billing, setBilling] = useState<Billing | null>(null);
  const [loadError, setLoadError] = useState(false);
  const { shown, setShown, open, back, busy, setBusy, sendSlip, settle, leaveDialog, slip } = usePaySteps<"term" | "commission">();
  const [months, setMonths] = useState(1);
  const [cancelling, setCancelling] = useState(false);

  // Money: what could not be read is an error, never the old figures, which could be paid twice.
  const show = useCallback((next: Billing | null) => {
    setBilling(next);
    setLoadError(!next);
  }, []);
  useEffect(() => {
    readBilling().then(show);
  }, [show]);

  const readAgain = async () => show(await readBilling());

  /** An unpaid renewal: another term or plan cancels it, and is priced as if it had not been issued. */
  const replaced = billing && replaceableBill(billing.data);

  /** Asks the server for a plan. Fixed Rate is only priced here: paying for it is what starts it. */
  const switchTo = async (plan: "commission" | "fixed_rate") => {
    const asked = shown;
    setBusy(true);
    const res = await fetch("/api/host/plan/switch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(plan === "fixed_rate" ? { plan_type: plan, term_months: months } : { plan_type: plan, invoice_id: replaced?.id }),
    }).catch(() => null);
    const answer = await res?.json().catch(() => null);
    setBusy(false);
    if (res?.ok) return settle(t("doneCommission"), "plan-name", readAgain);
    // Not once the host has gone back.
    const pay = (bill: Bill) => setShown((now) => (now === asked ? { choice: plan === "fixed_rate" ? "term" : undefined, bill } : now));
    switch (answer?.error) {
      case "PAYMENT_REQUIRED":
        return pay({ amount: answer.amount, period: { from: answer.period_start, to: answer.period_end }, months: answer.term_months });
      // Older than the invoices this page lists, or issued since it was opened.
      case "UNPAID_INVOICE":
        toast.error(t("payBillFirst"));
        return pay({ amount: answer.amount, invoiceId: answer.invoice_id });
      // Paid or cancelled since the page was opened: the step now says what changing would lose.
      case "INVOICE_CHANGED":
        toast.error(t("billChanged"));
        return readAgain();
      // Spent since the page was opened: the step now says what is missing.
      case "WALLET_LOW":
      case "WALLET_NEGATIVE":
        return setBilling((now) => now && { ...now, data: { ...now.data, wallet_balance: answer.wallet_balance ?? 0 } });
    }
    toast.error(t("switchFailed"));
  };

  const send = async () => {
    const bill = shown?.bill;
    if (!bill) return;
    const taken = bill.invoiceId
      ? await sendSlip(`/api/host/invoices/${bill.invoiceId}/pay`, {})
      : await sendSlip("/api/host/plan/activate", { term_months: String(bill.months) });
    if (!taken) return;
    const ahead = shown.choice === "term" && billing?.data.plan_type === "fixed_rate";
    return settle(t(bill.invoiceId || replaced ? "doneBill" : ahead ? "doneAhead" : "doneFixedRate"), "plan-name", readAgain);
  };

  const cancelPending = async () => {
    setBusy(true);
    const res = await fetch("/api/host/plan/cancel", { method: "POST" }).catch(() => null);
    setBusy(false);
    if (!res?.ok) return toast.error(t("cancelFailed"));
    setCancelling(false);
    toast.success(t("cancelDone"));
    window.dispatchEvent(new Event("host:plan-changed"));
    show(await readBilling());
  };

  if (loadError) {
    return (
      <ErrorView
        title={te("title")}
        description={te("description")}
        retryLabel={te("retry")}
        onRetry={() => window.location.reload()}
        backHref="/dashboard"
        backLabel={te("dashboard")}
      />
    );
  }

  if (!billing || shown?.settling) {
    return (
      <div aria-hidden>
        <Skeleton className="h-7 w-40" />
        <div className={COLUMNS}>
          <Skeleton className="h-[320px] rounded-[18px]" />
          <Skeleton className="h-[160px] rounded-[18px]" />
        </div>
      </div>
    );
  }

  const { data, walletClosed } = billing;
  const beforeReplaced = beforeBill(data, replaced);
  const openTerm = () => {
    setMonths((replaced && data.fixed_rate_term_tiers.find((tier) => tier.months !== replaced.term_months)?.months) ?? usualTerm(data));
    open({ choice: "term" }, "go-term");
  };

  return (
    <div className={shown ? STEP_SCREEN : undefined}>
      {shown?.bill ? (
        <PayStep bill={shown.bill} data={data} {...slip} onSend={send} />
      ) : shown?.choice === "term" ? (
        <ChooseTerm data={beforeReplaced} replaced={replaced} months={months} busy={busy} onChange={setMonths} onBack={back} onNext={() => switchTo("fixed_rate")} />
      ) : shown ? (
        <ToCommission data={beforeReplaced} replaced={replaced} busy={busy} onBack={back} onSwitch={() => switchTo("commission")} />
      ) : (
        <>
          <h1 className="text-xl leading-[1.35] font-bold text-earth-900">{t("title")}</h1>
          <div className={COLUMNS}>
            <MyPlan
              data={data}
              walletClosed={walletClosed}
              onTerm={openTerm}
              onPay={(row) => open({ bill: billOf(row) }, "go-pay")}
            />
            <OtherPlans data={data} onTerm={openTerm} onCommission={() => open({ choice: "commission" }, "go-commission")} onCancelPending={() => setCancelling(true)} />
            <PaidBills invoices={data.invoices} />
          </div>
        </>
      )}

      {leaveDialog}
      <AskDialog
        open={cancelling}
        title={t("cancelTitle")}
        description={t("cancelDesc")}
        stay={t("leaveStay")}
        go={t("cancelPending")}
        tone="go"
        busy={busy}
        onStay={() => setCancelling(false)}
        onGo={cancelPending}
      />
    </div>
  );
}
