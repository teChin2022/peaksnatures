"use client";

import { ArrowRight, MessageCircleQuestion } from "lucide-react";
import { useTranslations } from "next-intl";
import { openGuestAi } from "@/components/booking/guest-ai-assistant";
import { useNextStep } from "@/components/booking/use-next-step";

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-white";

/**
 * The phone's bar on /book (redesign 2026-12-22): what is chosen so far on the left, the one next step on the right.
 * Always on screen while the guest is choosing; the checkout covers the page and has its own buttons.
 */
export function MobileBookingBar({ guestAiEnabled = false }: { guestAiEnabled?: boolean }) {
  const t = useTranslations("bookPage");
  const tb = useTranslations("booking");
  const tc = useTranslations("common");
  const ta = useTranslations("guestAiAsk");
  const next = useNextStep();
  if (!next?.browsing) return null;
  const { step, label, run, stay, nightsText, houses, subtotal, from } = next;

  return (
    <div
      // The cookie notice sits above any element marked so (cookie-consent.tsx, 5rem).
      data-bottom-bar
      className="fixed inset-x-3 bottom-[calc(0.625rem+env(safe-area-inset-bottom))] z-40 flex items-center gap-2.5 rounded-[18px] bg-pine-deep py-2.5 pr-2.5 pl-4 text-white shadow-[0_8px_24px_rgb(0_0_0/0.28)] md:hidden"
    >
      {guestAiEnabled && (
        <button
          type="button"
          aria-haspopup="dialog"
          aria-label={ta("title")}
          onClick={openGuestAi}
          className={`-ml-2 flex h-[50px] w-11 shrink-0 cursor-pointer touch-manipulation items-center justify-center rounded-xl hover:bg-white/10 ${FOCUS_RING}`}
        >
          <MessageCircleQuestion aria-hidden className="size-6" />
        </button>
      )}
      <div aria-live="polite" className="min-w-0 flex-1 text-[13px] leading-snug text-fog">
        {step === "book" ? (
          <>
            <p className="truncate">
              {t("total")} · {houses}
            </p>
            <p className="text-xl leading-tight font-bold whitespace-nowrap text-white tabular-nums lining-nums">฿{subtotal.toLocaleString()}</p>
          </>
        ) : stay ? (
          <>
            <p className="truncate text-base font-bold text-white">{stay}</p>
            <p className="truncate">
              {nightsText} · {step === "house" ? tb("noRoomSelected") : t("noneFree")}
            </p>
          </>
        ) : from ? (
          <>
            {/* "From" only when the houses cost different amounts (owner, 2026-11-18). */}
            <p>{t(from.from ? "from" : "price")}</p>
            <p className="text-xl leading-tight font-bold whitespace-nowrap text-white lining-nums">
              ฿{from.price.toLocaleString()} <span className="text-[13px] font-medium text-fog">{tc("perNight")}</span>
            </p>
          </>
        ) : null}
      </div>
      <button
        type="button"
        onClick={run}
        className={`inline-flex min-h-[50px] shrink-0 cursor-pointer touch-manipulation items-center gap-2 rounded-xl bg-white px-[18px] text-base font-bold whitespace-nowrap text-pine-deep transition-colors hover:bg-mist active:bg-mist ${FOCUS_RING} focus-visible:ring-offset-2 focus-visible:ring-offset-pine-deep`}
      >
        {label}
        {step === "book" && <ArrowRight aria-hidden className="size-[18px]" />}
      </button>
    </div>
  );
}
