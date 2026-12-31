"use client";

import { useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { addDays, endOfWeek, nextSaturday, parseISO } from "date-fns";
import { ArrowUp, ChevronDown } from "lucide-react";
import { FOCUS } from "@/components/dashboard/edit-panel";
import { billingTodayStr } from "@/lib/billing-dates";
import { fmtDate } from "@/lib/format-date";
import { cn } from "@/lib/utils";
import type { Ability } from "./data";

const PILL = "inline-flex h-9 shrink-0 items-center rounded-full px-[13px] text-[13px] font-medium";

function Turn({ question, children }: { question: string; children: ReactNode }) {
  const tg = useTranslations("guestAiAsk");
  return (
    <div>
      <p className="mb-[5px] text-[13px] text-ink-2">{tg("you")} <b className="font-semibold text-ink">{question}</b></p>
      <div className="rounded-2xl bg-mist px-3.5 py-[11px]">{children}</div>
    </div>
  );
}

/**
 * The guest's side, in the guest page's own colours and words: only what is switched on.
 * A picture, so nothing in it can be pressed. Phones fold it behind one tap unless `shown`.
 */
export function Sample({ can, live = false, shown = false }: {
  can: Record<Ability, boolean>;
  /** The host's own switches, not a preview of what they could have. */
  live?: boolean;
  shown?: boolean;
}) {
  const t = useTranslations("guestAi");
  const tg = useTranslations("guestAiAsk");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  // "Next weekend": the one after this week's.
  const saturday = nextSaturday(endOfWeek(parseISO(billingTodayStr()), { weekStartsOn: 1 }));
  const day = (date: Date) => fmtDate(date, "EEE d MMM", locale);
  const { can_answer: answers, can_set_dates: dates, can_suggest_houses: houses, can_navigate: pages } = can;
  return (
    <aside aria-label={t("sampleTitle")} className="lg:sticky lg:top-8 lg:col-start-2 lg:row-span-2 lg:row-start-1">
      {!shown && (
        <button
          type="button"
          aria-expanded={open}
          aria-controls="ai-sample"
          onClick={() => setOpen(!open)}
          className={cn("flex min-h-[52px] w-full cursor-pointer items-center justify-between rounded-[18px] border border-earth-200 bg-white px-4 text-sm font-semibold text-earth-900 lg:hidden", FOCUS)}
        >
          {t("sampleTitle")}
          <ChevronDown className={cn("h-[18px] w-[18px] text-earth-600 transition-transform duration-200 motion-reduce:transition-none", open && "rotate-180")} aria-hidden />
        </button>
      )}
      <div id="ai-sample" className={cn(!shown && (open ? "max-lg:mt-3" : "max-lg:hidden"))}>
        {(live || shown) && <h2 className={cn("mb-2.5 text-base leading-[1.4] font-semibold text-earth-900", live ? "max-lg:hidden" : "lg:hidden")}>{t("sampleTitle")}</h2>}
        <div className="rounded-[18px] border border-line bg-white px-4 pt-3.5 pb-4 text-sm leading-[1.55] text-ink">
          <p className="mb-2.5 text-base font-bold">{tg("title")}</p>
          <div className="grid gap-3.5">
            {answers && <Turn question={tg("example2")}><p>{t("sampleAnswer")}</p></Turn>}
            {(dates || houses) && (
              <Turn question={t(houses ? "sampleAskHouse" : "sampleAskDates")}>
                {dates && (
                  <>
                    <p className="font-semibold">{tg("datesSet", { from: day(saturday), to: day(addDays(saturday, 1)), nights: 1 })}</p>
                    <p>{tg("someFree", { free: 3, total: 4 })}</p>
                  </>
                )}
                {dates && houses && (
                  <div className="my-2 flex items-center justify-between gap-2.5 rounded-xl border border-line bg-white py-2 pr-2 pl-3">
                    <div className="min-w-0">
                      <p className="font-semibold">{t("sampleHouse")}</p>
                      <p className="text-xs text-ink-2">{tg("suggestMeta", { guests: 6, total: "3,800", nights: 1 })}</p>
                    </div>
                    <span className={cn(PILL, "bg-pine text-white")}>{t("sampleChoose")}</span>
                  </div>
                )}
                {houses && <p>{t("sampleFits")}</p>}
              </Turn>
            )}
            {pages && (
              <Turn question={t("sampleAskMove")}>
                <p>{t("sampleMove")}</p>
                <span className={cn(PILL, "mt-[9px] border border-line-strong bg-white")}>{tg("goChangeBooking")}</span>
              </Turn>
            )}
            {!answers && !dates && !houses && !pages && <p className="rounded-2xl bg-mist px-3.5 py-[18px] text-center text-ink-2">{t("sampleNone")}</p>}
          </div>
          <div aria-hidden className="mt-4 flex h-[46px] items-center justify-between rounded-full border border-line-strong pr-[5px] pl-4 text-ink-3">
            {tg("placeholder")}
            <span className="grid h-9 w-9 place-items-center rounded-full bg-pine text-white"><ArrowUp className="h-4 w-4" /></span>
          </div>
        </div>
        <p className="mt-2 text-xs text-earth-700">
          {live ? t("sampleLive") : <><span className="max-lg:hidden">{t("sampleTitled")}</span><span className="lg:hidden">{t("sampleOnly")}</span></>}
        </p>
      </div>
    </aside>
  );
}
