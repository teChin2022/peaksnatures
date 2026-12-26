"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { AskDialog, PHONE_SCREEN } from "@/components/dashboard/edit-panel";
import { ErrorView } from "@/components/error-view";
import { Skeleton } from "@/components/ui/skeleton";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { useUnsavedChangesGuard } from "@/hooks/use-unsaved-changes-guard";
import { slipErrorKey, type SlipErrorKey } from "@/lib/slip-error";
import { cn } from "@/lib/utils";
import { MyPlan, OtherPlans, PaidBills } from "./plan-cards";
import { usualTerm, type BillingData } from "./plan-view";
import { ChooseTerm, PayStep, ToCommission, type Bill } from "./steps";

interface Billing {
  data: BillingData;
  /** Guests are refused because the wallet stayed negative. */
  walletClosed: boolean;
}

/** Null: it could not be read. */
async function readBilling(): Promise<Billing | null> {
  const read = async (url: string) => {
    const res = await fetch(url).catch(() => null);
    return res?.ok ? res.json().catch(() => null) : null;
  };
  const data = (await read("/api/host/billing")) as BillingData | null;
  if (!data) return null;
  // Whether guests are refused also depends on the host's credit limit, which only the server reads.
  const profile = data.plan_type === "commission" && data.wallet_balance < 0 ? await read("/api/host/profile") : null;
  return { data, walletClosed: profile?.bookingBlocked === true };
}

/** What stands in the page's place. */
type Step =
  | { kind: "term" }
  | { kind: "commission" }
  | { kind: "pay"; bill: Bill; fromTerm: boolean }
  /** Paid or switched: the new plan is being read. */
  | { kind: "settling" };

const COLUMNS = "mt-4 grid gap-4 lg:mt-5 lg:grid-cols-[minmax(0,1fr)_300px] lg:grid-rows-[auto_1fr] lg:items-start lg:gap-6 xl:grid-cols-[minmax(0,1fr)_360px]";

export default function DashboardBillingPage() {
  const t = useTranslations("billing");
  const te = useTranslations("errorPage");
  const [billing, setBilling] = useState<Billing | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [step, setStep] = useState<Step | null>(null);
  const [months, setMonths] = useState(1);
  const [file, setFile] = useState<File | null>(null);
  const [refused, setRefused] = useState<SlipErrorKey | "network" | null>(null);
  const [busy, setBusy] = useState(false);
  /** Leaving a slip that was picked but not sent. */
  const [asking, setAsking] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  // Money: what could not be read is an error, never the old figures, which could be paid twice.
  const show = useCallback((next: Billing | null) => {
    setBilling(next);
    setLoadError(!next);
  }, []);
  useEffect(() => {
    readBilling().then(show);
  }, [show]);

  /** On the main page: what opened the step, or the plan once it has changed. */
  const returnTo = useRef<string | null>(null);
  useEffect(() => {
    if (!step && !returnTo.current) return; // the first paint
    window.scrollTo(0, 0);
    document.getElementById(step ? "step-heading" : returnTo.current!)?.focus({ preventScroll: true });
  }, [step]);

  const open = (next: Step, from: string) => {
    returnTo.current = from;
    setStep(next);
  };
  const goBack = () => {
    setFile(null);
    setRefused(null);
    setStep(step?.kind === "pay" && step.fromTerm ? { kind: "term" } : null);
  };
  const back = () => (file ? setAsking(true) : goBack());

  // One history entry for a step, and one more for paying a term just chosen, so Back returns to the choice.
  const chosen = step?.kind === "pay" && step.fromTerm;
  useBackToClose(step !== null && !(asking && !chosen), back);
  useBackToClose(chosen && !asking, back);
  const leaveGuard = useUnsavedChangesGuard(file !== null, false);

  /** Paid or switched: shows what is stored now, and tells the dashboard's banner. */
  const settle = async (done: string) => {
    setFile(null);
    setAsking(false);
    returnTo.current = "plan-name";
    setStep({ kind: "settling" });
    toast.success(done);
    window.dispatchEvent(new Event("host:plan-changed"));
    show(await readBilling());
    setStep(null);
  };

  /** Asks the server for a plan. Fixed Rate is only priced here: paying for it is what starts it. */
  const switchTo = async (plan: "commission" | "fixed_rate") => {
    const asked = step;
    setBusy(true);
    const res = await fetch("/api/host/plan/switch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(plan === "fixed_rate" ? { plan_type: plan, term_months: months } : { plan_type: plan }),
    }).catch(() => null);
    const answer = await res?.json().catch(() => null);
    setBusy(false);
    if (res?.ok) return settle(t("doneCommission"));
    // Not once the host has gone back.
    const pay = (bill: Bill) => setStep((now) => (now === asked ? { kind: "pay", bill, fromTerm: plan === "fixed_rate" } : now));
    switch (answer?.error) {
      case "PAYMENT_REQUIRED":
        return pay({ amount: answer.amount, period: { from: answer.period_start, to: answer.period_end }, months: answer.term_months });
      // Older than the invoices this page lists, or issued since it was opened.
      case "UNPAID_INVOICE":
        toast.error(t("payBillFirst"));
        return pay({ amount: answer.amount, invoiceId: answer.invoice_id });
      // Spent since the page was opened: the step now says what is missing.
      case "WALLET_LOW":
      case "WALLET_NEGATIVE":
        return setBilling((now) => now && { ...now, data: { ...now.data, wallet_balance: answer.wallet_balance ?? 0 } });
    }
    toast.error(t("switchFailed"));
  };

  const send = async () => {
    if (step?.kind !== "pay" || !file) return;
    const { bill, fromTerm } = step;
    setBusy(true);
    setRefused(null);
    const form = new FormData();
    form.append("file", file);
    if (!bill.invoiceId) form.append("term_months", String(bill.months));
    const answer = await fetch(bill.invoiceId ? `/api/host/invoices/${bill.invoiceId}/pay` : "/api/host/plan/activate", { method: "POST", body: form })
      .then((res) => res.json())
      .catch(() => null);
    setBusy(false);
    if (!answer?.success) return setRefused(answer ? slipErrorKey(answer) : "network");
    const ahead = fromTerm && billing?.data.plan_type === "fixed_rate";
    return settle(t(bill.invoiceId ? "doneBill" : ahead ? "doneAhead" : "doneFixedRate"));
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

  if (!billing || step?.kind === "settling") {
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
  const openTerm = () => {
    setMonths(usualTerm(data));
    open({ kind: "term" }, "go-term");
  };

  return (
    <div className={cn(step && cn(PHONE_SCREEN, "max-lg:-mx-4 max-lg:bg-white max-lg:px-4 max-lg:pt-1 max-lg:sm:-mx-6 max-lg:sm:px-6"))}>
      {step?.kind === "term" ? (
        <ChooseTerm data={data} months={months} busy={busy} onChange={setMonths} onBack={back} onNext={() => switchTo("fixed_rate")} />
      ) : step?.kind === "commission" ? (
        <ToCommission data={data} busy={busy} onBack={back} onSwitch={() => switchTo("commission")} />
      ) : step ? (
        <PayStep
          bill={step.bill}
          data={data}
          file={file}
          refused={refused}
          sending={busy}
          onFile={(next) => {
            setFile(next);
            setRefused(null);
          }}
          onBack={back}
          onSend={send}
        />
      ) : (
        <>
          <h1 className="text-xl leading-[1.35] font-bold text-earth-900">{t("title")}</h1>
          <div className={COLUMNS}>
            <MyPlan
              data={data}
              walletClosed={walletClosed}
              onTerm={openTerm}
              onPay={(row) => open({ kind: "pay", fromTerm: false, bill: { amount: row.amount, period: { from: row.period_start, to: row.period_end }, invoiceId: row.id } }, "go-pay")}
            />
            <OtherPlans data={data} onTerm={openTerm} onCommission={() => open({ kind: "commission" }, "go-commission")} onCancelPending={() => setCancelling(true)} />
            <PaidBills invoices={data.invoices} />
          </div>
        </>
      )}

      <AskDialog
        open={asking || leaveGuard.pendingHref !== null}
        title={t("leaveTitle")}
        description={t("leaveDesc")}
        stay={t("leaveStay")}
        go={t("leaveGo")}
        tone="stay"
        busy={busy}
        onStay={() => {
          setAsking(false);
          leaveGuard.stay();
        }}
        onGo={() => {
          if (leaveGuard.pendingHref) return leaveGuard.leave();
          setAsking(false);
          goBack();
        }}
      />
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
