"use client";

import { useTranslations } from "next-intl";
import { ChevronRight, CircleCheckBig, CreditCard, House, Search } from "lucide-react";

/**
 * Owner's comp (2026-12-19): how booking goes, in four steps. True in both booking modes: the slip is sent either way
 * and the guest is emailed once the booking is confirmed (by the slip check or by the host).
 */
export function BookingSteps() {
  const t = useTranslations("home.steps");
  const steps = [
    { icon: Search, title: t("searchTitle"), desc: t("searchDesc") },
    { icon: House, title: t("houseTitle"), desc: t("houseDesc") },
    { icon: CreditCard, title: t("payTitle"), desc: t("payDesc") },
    { icon: CircleCheckBig, title: t("confirmTitle"), desc: t("confirmDesc") },
  ];

  return (
    <section aria-labelledby="steps-title" className="bg-mist pb-14 md:pb-16">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="rounded-2xl bg-pine-mist px-6 py-7 lg:flex lg:items-center lg:gap-10 lg:px-10 lg:py-9">
          <div className="lg:w-[30%] lg:shrink-0 lg:border-r lg:border-line lg:pr-10">
            <h2 id="steps-title" className="text-2xl leading-snug font-bold text-pine lg:text-[1.625rem]">
              {t("title")}
            </h2>
            {/* <nw> keeps "ไม่กี่นาที" from ending alone on a line. */}
            <p className="mt-1 max-w-xs text-[15px] leading-relaxed text-pretty text-ink-2">
              {t.rich("intro", { nw: (chunks) => <span className="whitespace-nowrap">{chunks}</span> })}
            </p>
          </div>
          <ol className="mt-7 grid grid-cols-2 gap-x-4 gap-y-7 lg:mt-0 lg:flex lg:flex-1">
            {steps.map(({ icon: Icon, title, desc }, i) => (
              <li key={title} className="relative flex flex-col items-center text-center lg:flex-1">
                <span className="relative text-pine">
                  {/* The list is ordered for screen readers already; the number is for the eye. */}
                  <span aria-hidden="true" className="absolute -top-2.5 -left-7 flex size-6 items-center justify-center rounded-full bg-pine text-xs font-bold text-white">
                    {i + 1}
                  </span>
                  <Icon size={32} strokeWidth={1.75} aria-hidden="true" />
                </span>
                <h3 className="mt-3 text-[15px] font-bold text-ink">{title}</h3>
                <p className="mt-0.5 text-[13px] text-ink-2">{desc}</p>
                {i < steps.length - 1 && (
                  <ChevronRight size={20} aria-hidden="true" className="absolute top-2 -right-2.5 hidden text-pine lg:block" />
                )}
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
