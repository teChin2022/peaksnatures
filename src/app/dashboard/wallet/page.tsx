"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { ErrorView } from "@/components/error-view";
import { Skeleton } from "@/components/ui/skeleton";
import { fmtTHB } from "@/lib/format-currency";
import type { InvoiceRow } from "@/lib/invoice";
import { openBill } from "../billing/plan-view";
import { readBilling, type Billing } from "../billing/read-billing";
import { billOf, PayStep } from "../billing/steps";
import { STEP_SCREEN, usePaySteps } from "../billing/use-pay-steps";
import { Lists, type Flow, type Move, type Tab } from "./lists";
import { ChooseAmount, Money, usualTopUp } from "./money";
import { usePages } from "./use-pages";

const query = () => new URLSearchParams(typeof window === "undefined" ? "" : window.location.search);

export default function DashboardWalletPage() {
  const t = useTranslations("walletPage");
  const tb = useTranslations("billing");
  const te = useTranslations("errorPage");
  const [billing, setBilling] = useState<Billing | null>(null);
  const [loadError, setLoadError] = useState(false);
  const { shown, setShown, open, back, sendSlip, settle, leaveDialog, slip } = usePaySteps<"amount">();
  const [amount, setAmount] = useState(0);
  const [picked, setTab] = useState<Tab | null>(null);
  const [flow, setFlow] = useState<Flow>("all");
  const moves = usePages<Move>(`/api/host/wallet/transactions?${flow === "all" ? "" : `flow=${flow}&`}`, "transactions", 10);
  const bills = usePages<InvoiceRow>("/api/host/invoices?", "invoices", 20);

  // Money: what could not be read is an error, never the old figures, which could be paid twice.
  const show = useCallback((next: Billing | null) => {
    setBilling(next);
    setLoadError(!next);
  }, []);
  const openTopUp = useCallback((balance: number) => {
    setAmount(usualTopUp(balance));
    open({ choice: "amount" }, "go-topup");
  }, [open]);

  useEffect(() => {
    readBilling().then((next) => {
      show(next);
      // ?topup: "top up" on another page. Read here, not on the first draw: after a click in the app the address changes only then.
      if (!next || !query().has("topup")) return;
      window.history.replaceState(null, "", window.location.pathname); // a reload after paying must not ask again
      openTopUp(next.data.wallet_balance);
    });
  }, [show, openTopUp]);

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
      <div aria-hidden className="space-y-4 lg:space-y-6">
        <Skeleton className="h-7 w-56" />
        <Skeleton className="h-[112px] rounded-[18px]" />
        <Skeleton className="h-[420px] rounded-[18px]" />
      </div>
    );
  }

  const { data, walletClosed } = billing;
  // GET /billing lists invoices on Fixed Rate only; a host moved to another plan can still owe one.
  const bill = openBill([...data.invoices, ...(bills.rows ?? [])]);
  // ?tab=invoices: the billing page's "see all". Not read on the first draw either.
  const tab = picked ?? (data.plan_type === "fixed_rate" || query().get("tab") === "invoices" ? "bills" : "moves");

  const send = async () => {
    const paying = shown?.bill;
    if (!paying) return;
    const taken = paying.invoiceId
      ? await sendSlip(`/api/host/invoices/${paying.invoiceId}/pay`, {})
      : await sendSlip("/api/host/wallet/topup", { amount: String(paying.amount) });
    if (!taken) return;
    if (paying.topUp) {
      // Where the new row is.
      setTab("moves");
      setFlow("all");
    }
    return settle(paying.topUp ? t("topupDone", { amount: fmtTHB(paying.amount) }) : tb("doneBill"), "wallet-title", async () => {
      moves.reload();
      bills.reload();
      show(await readBilling());
    });
  };

  return (
    <div className={shown ? STEP_SCREEN : undefined}>
      {shown?.bill ? (
        <PayStep bill={shown.bill} data={data} {...slip} onSend={send} />
      ) : shown ? (
        <ChooseAmount balance={data.wallet_balance} amount={amount} onChange={setAmount} onBack={back} onNext={() => setShown({ choice: "amount", bill: { amount, topUp: true } })} />
      ) : (
        <>
          <h1 id="wallet-title" tabIndex={-1} className="text-xl leading-[1.35] font-bold text-earth-900 outline-none">{t("title")}</h1>
          <div className="mt-4 grid gap-4 lg:mt-5 lg:gap-6">
            <Money data={data} walletClosed={walletClosed} bill={bill} onPay={(row) => open({ bill: billOf(row) }, "go-pay")} onTopUp={() => openTopUp(data.wallet_balance)} />
            <Lists tab={tab} onTab={setTab} flow={flow} onFlow={setFlow} moves={moves} bills={bills} />
          </div>
        </>
      )}
      {leaveDialog}
    </div>
  );
}
