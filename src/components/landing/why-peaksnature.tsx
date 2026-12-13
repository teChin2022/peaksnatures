"use client";

import { useTranslations } from "next-intl";
import { CalendarCheck, CalendarClock, ListChecks, Star, Wallet } from "lucide-react";
import { FeatureList, nw } from "./feature-list";

/** Why book here: only mechanisms true for every host (owner-approved copy, 2026-11-13; steps and after-booking rows 2026-12-13). */
export function WhyPeaksnature() {
  const t = useTranslations("home.why");
  const features = [
    { icon: <Wallet className="text-pine" size={22} aria-hidden="true" />, title: t("payTitle"), description: t.rich("payDesc", { nw }) },
    { icon: <CalendarCheck className="text-pine" size={22} aria-hidden="true" />, title: t("priceTitle"), description: t.rich("priceDesc", { nw }) },
    { icon: <Star className="text-pine" size={22} aria-hidden="true" />, title: t("reviewsTitle"), description: t.rich("reviewsDesc", { nw }) },
    { icon: <ListChecks className="text-pine" size={22} aria-hidden="true" />, title: t("stepsTitle"), description: t.rich("stepsDesc", { nw }) },
    { icon: <CalendarClock className="text-pine" size={22} aria-hidden="true" />, title: t("afterTitle"), description: t.rich("afterDesc", { nw }) },
  ];

  return (
    <section id="why-peaksnature" className="scroll-mt-20 py-14 md:py-20 lg:py-28 bg-white">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid lg:grid-cols-5 gap-12 lg:gap-20 items-start">
          <div className="lg:col-span-2 lg:sticky lg:top-32">
            <h2 className="text-3xl md:text-4xl lg:text-5xl font-serif text-ink mb-6 leading-tight">
              {t("title1")}
              {/* nowrap: at lg the column breaks "เจ้าของ|ที่พัก" mid-phrase otherwise. */}
              <span className="text-pine whitespace-nowrap">{t("title2")}</span>
            </h2>
            <p className="text-ink-2 leading-[1.8] text-base text-pretty">{t("intro")}</p>
          </div>

          <div className="lg:col-span-3">
            <FeatureList items={features} />
          </div>
        </div>
      </div>
    </section>
  );
}
