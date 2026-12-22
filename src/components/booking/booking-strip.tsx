"use client";

import { ArrowRight, ShieldCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { useNextStep } from "@/components/booking/use-next-step";
import { cn } from "@/lib/utils";

/**
 * The summary strip under the two cards, from md (redesign 2026-12-22): the stay, the total and the one next step.
 * It holds to the bottom of the screen once a house is chosen. The phone has MobileBookingBar.
 */
export function BookingStrip({ quickOnly = false }: { quickOnly?: boolean }) {
  const t = useTranslations("bookPage");
  const tb = useTranslations("booking");
  const tc = useTranslations("common");
  const next = useNextStep();
  if (!next) return null;
  const { step, label, run, stay, nightsText, houses, subtotal, from } = next;
  const chosen = step === "book";

  return (
    <div
      className={cn(
        "mt-5 hidden items-center gap-5 rounded-[18px] bg-pine-mist py-3.5 pr-3.5 pl-[22px] shadow-[0_0_0_1px_rgb(31_58_51/0.1),0_14px_32px_-18px_rgb(19_38_34/0.5)] md:flex",
        chosen && "sticky bottom-4 z-[8]",
      )}
    >
      <div className="hidden flex-[1.1] items-center gap-3.5 min-[1100px]:flex">
        <ShieldCheck aria-hidden className="size-7 shrink-0 text-pine" />
        <p className="min-w-0 text-[13px] leading-normal text-ink-2">
          <b className="block text-[15px] font-bold text-ink">{t("directTitle")}</b>
          {t(quickOnly ? "directQuick" : "directAuto")}
        </p>
      </div>
      <p aria-live="polite" className="min-w-0 flex-1 text-[13px] leading-normal text-ink-2 min-[1100px]:border-l min-[1100px]:border-pine/15 min-[1100px]:pl-5">
        <b className="block text-[15px] font-bold text-ink">{t("summaryTitle")}</b>
        {stay ? `${stay} (${nightsText}) · ${chosen ? houses : step === "house" ? tb("noRoomSelected") : t("noneFree")}` : t("noDates")}
      </p>
      <p className="text-right text-[28px] leading-tight font-bold whitespace-nowrap text-pine tabular-nums lining-nums">
        {chosen ? (
          `฿${subtotal.toLocaleString()}`
        ) : from ? (
          <>
            {from.from && <span className="text-[13px] font-medium text-ink-2">{t("from")} </span>}฿{from.price.toLocaleString()}
            <span className="text-[13px] font-medium text-ink-2">{tc("perNight")}</span>
          </>
        ) : null}
      </p>
      <button
        type="button"
        onClick={run}
        className="inline-flex min-h-14 shrink-0 cursor-pointer items-center gap-2 rounded-full bg-pine px-8 text-base font-semibold text-white transition-colors hover:bg-pine-hover outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2"
      >
        {label}
        <ArrowRight aria-hidden className="size-[18px]" />
      </button>
    </div>
  );
}
