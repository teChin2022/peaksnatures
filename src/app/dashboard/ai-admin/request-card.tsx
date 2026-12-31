"use client";

import { useLocale, useTranslations } from "next-intl";
import { Check, Loader2 } from "lucide-react";
import { longDay } from "@/app/dashboard/billing/plan-cards";
import { StatusBadge } from "@/components/admin/status-badge";
import { CARD, PRIMARY } from "@/components/dashboard/edit-panel";
import { Button } from "@/components/ui/button";
import { billingTodayStr } from "@/lib/billing-dates";
import { cn } from "@/lib/utils";
import type { GuestAiSettings } from "./data";
import { MailTeam } from "./mail-team";

/** Two equal buttons across a phone, their own width beside each other from lg. */
const ACTION = "max-lg:h-12 max-lg:flex-1 max-lg:font-semibold";

/** From asking to switching it on. `sent` is the day the request went out. */
function Steps({ sent }: { sent?: string }) {
  const t = useTranslations("guestAi");
  const steps = [
    [t("step1"), sent ? t("step1Done", { date: sent }) : t("step1Body")],
    [t("step2"), t("step2Body")],
    [t("step3"), t("step3Body")],
  ];
  return (
    <ol className="mt-[18px] text-sm">
      {steps.map(([title, text], i) => (
        <li key={title} aria-current={sent && i === 1 ? "step" : undefined} className="relative grid grid-cols-[28px_minmax(0,1fr)] gap-3 pb-4 last:pb-0 not-last:before:absolute not-last:before:top-[30px] not-last:before:bottom-0.5 not-last:before:left-[13.5px] not-last:before:border-l not-last:before:border-earth-300">
          <span
            aria-hidden
            className={cn(
              "grid h-7 w-7 place-items-center rounded-full border text-xs font-semibold",
              sent && i === 0 ? "border-brand bg-brand text-white" : sent && i === 1 ? "border-amber-600 bg-amber-50 text-amber-800" : "border-earth-300 bg-white text-earth-700",
            )}
          >
            {sent && i === 0 ? <Check className="h-4 w-4" /> : i + 1}
          </span>
          <div>
            <p className="leading-7 font-semibold text-earth-900">{title}</p>
            <p className="text-xs leading-[1.6] text-earth-700">{text}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

/** Before the assistant is approved, or once the team has suspended it. */
export function RequestCard({ settings, pricePerReply, asking, onAsk }: {
  settings: GuestAiSettings | null;
  pricePerReply: number;
  asking: boolean;
  onAsk: () => void;
}) {
  const t = useTranslations("guestAi");
  const locale = useLocale();
  const state = settings && settings.status !== "approved" ? settings.status : "none";
  const canAsk = state === "none" || state === "rejected";
  return (
    <section className={cn(CARD, "px-4 py-5 lg:px-7 lg:pt-[26px] lg:pb-7")}>
      {state === "suspended" && <StatusBadge status="" tone="destructive" label={t("suspendedBadge")} className="mb-2" />}
      <h2 id="ai-request" tabIndex={-1} className="mb-1 text-lg leading-[1.4] font-semibold text-earth-900 outline-none">{t(`${state}Title`)}</h2>
      <p className="text-sm text-earth-700">{t(`${state}Body`)}</p>
      {state === "none" && <Steps />}
      {state === "requested" && settings && <Steps sent={longDay(billingTodayStr(new Date(settings.requested_at)), locale)} />}
      {state !== "requested" && (
        <div className="mt-[18px] flex flex-wrap gap-2">
          {canAsk && (
            <Button disabled={asking} onClick={onAsk} className={cn(PRIMARY, ACTION)}>
              {asking && <Loader2 className="animate-spin" aria-hidden />}
              {t(state === "none" ? "request" : "requestAgain")}
            </Button>
          )}
          {state !== "none" && <MailTeam label={t("contactTeam")} className={ACTION} />}
        </div>
      )}
      {canAsk && <p className="mt-2.5 text-xs text-earth-700">{pricePerReply > 0 ? t("requestCost", { price: pricePerReply.toFixed(2) }) : t("requestFree")}</p>}
    </section>
  );
}
