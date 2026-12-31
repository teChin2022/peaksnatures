"use client";

import type { ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { PAD } from "@/app/dashboard/billing/plan-cards";
import { CARD } from "@/components/dashboard/edit-panel";
import { fmtDateStr } from "@/lib/format-date";
import { cn } from "@/lib/utils";
import { baht, netText, owed, platformCharges, platformTotal, takenOff, type MonthData } from "./figures";

function Line({ label, note, value, muted }: { label: string; note?: ReactNode; value: string; muted?: boolean }) {
  return (
    <div className={cn("grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 py-[11px] text-sm md:min-h-[62px] md:py-3", PAD)}>
      <dt>
        {label}
        {note && <span className="block text-xs leading-[1.6] text-earth-700">{note}</span>}
      </dt>
      <dd className={cn("whitespace-nowrap", muted ? "text-earth-700" : "font-semibold")}>{value}</dd>
    </div>
  );
}

/** The month's profit, and the three sums it comes from. */
export function Summary({ data }: { data: MonthData }) {
  const t = useTranslations("expenses");
  const td = useTranslations("dashboard");
  const locale = useLocale();
  const { bookings, expenses } = data;
  const charges = platformCharges(data);
  const due = bookings.reduce((sum, stay) => sum + owed(stay), 0);
  const loss = data.net < 0;
  return (
    <section
      aria-label={t("summaryAria", { month: fmtDateStr(`${data.month}-01`, "MMMM yyyy", locale) })}
      className={cn(CARD, "text-earth-900 tabular-nums md:grid md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]")}
    >
      <div className={cn("flex flex-col justify-center py-4 md:py-5", PAD)}>
        <p className="text-sm text-earth-700">{t(loss ? "loss" : "net")}</p>
        <p className={cn("mt-0.5 text-[32px] leading-tight font-semibold lg:text-[40px] lg:leading-[1.2]", loss && "text-red-700")}>{netText(data.net)}</p>
        <p className="text-xs leading-[1.6] text-earth-700">{t("lastMonth", { amount: netText(data.previousNet) })}</p>
      </div>
      <dl className="divide-y divide-earth-100 border-t border-earth-200 md:border-t-0 md:border-l">
        <Line
          label={t("income")}
          note={bookings.length > 0 && (
            <>
              {t("bookingCount", { count: bookings.length })}
              {due > 0 && <> · <span className="font-medium text-amber-800">{td("owesAmount", { amount: baht(due) })}</span></>}
            </>
          )}
          value={baht(data.revenue)}
        />
        {charges.length > 0 && <Line label={t("platformFees")} note={charges.map(([name]) => t(name)).join(" · ")} value={takenOff(platformTotal(data))} />}
        <Line
          label={t("recorded")}
          note={expenses.length > 0 && t("itemCount", { count: expenses.length })}
          value={expenses.length > 0 ? takenOff(data.totalExpenses) : t("noneRecorded")}
          muted={expenses.length === 0}
        />
      </dl>
      <p className={cn("border-t border-earth-200 pt-[11px] pb-[13px] text-xs leading-[1.6] text-earth-700 md:col-span-2 md:pt-3 md:pb-3.5", PAD)}>
        <span className="inline-block">{t("basisIncome")}</span> <span className="inline-block">{t("basisPlatform")}</span>
      </p>
    </section>
  );
}
