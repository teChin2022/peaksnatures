"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { BellRing, CalendarCheck, ChartLine, Globe, ShieldCheck, Tags } from "lucide-react";
import { SectionMark } from "@/components/booking/section-mark";
import { FeatureList, nw } from "./feature-list";
import { DeviceShowcase } from "./device-showcase";

export function ForHosts() {
  const t = useTranslations("home.hosts");
  // What every host gets, checked against the dashboard (owner's picks 2026-12-13); no prices or rates here.
  // Three labelled pairs (owner, 2026-12-17): eleven identical rows read as one wall.
  const icon = (Icon: typeof Globe) => <Icon className="text-pine" size={22} aria-hidden="true" />;
  const groups = [
    {
      id: "host-group-booked",
      label: t("groupBooked"),
      items: [
        { icon: icon(Globe), title: t("pageTitle"), description: t.rich("pageDesc", { nw }) },
        { icon: icon(ShieldCheck), title: t("riskTitle"), description: t.rich("riskDesc", { nw }) },
      ],
    },
    {
      id: "host-group-daily",
      label: t("groupDaily"),
      items: [
        { icon: icon(BellRing), title: t("dayTitle"), description: t.rich("dayDesc", { nw }) },
        { icon: icon(CalendarCheck), title: t("calendarTitle"), description: t.rich("calendarDesc", { nw }) },
      ],
    },
    {
      id: "host-group-numbers",
      label: t("groupNumbers"),
      items: [
        { icon: icon(Tags), title: t("pricingTitle"), description: t.rich("pricingDesc", { nw }) },
        { icon: icon(ChartLine), title: t("numbersTitle"), description: t.rich("numbersDesc", { nw }) },
      ],
    },
  ];
  const ctaClass =
    "inline-flex min-h-11 items-center justify-center rounded-full bg-pine px-10 py-4 text-sm font-bold text-white transition-colors hover:bg-pine-hover outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2";

  return (
    <>
      <section className="py-14 md:py-20 lg:py-28 bg-mist">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid lg:grid-cols-2 gap-12 lg:gap-20 items-center">
            {/* Left — heading + benefits */}
            <div>
              {/* The guest part ends here: this label is what tells a guest they can stop and a host where theirs starts. */}
              <div className="mb-3 flex items-center gap-4">
                <SectionMark />
                <p className="text-sm font-semibold text-ink-3">{t("audience")}</p>
              </div>
              <h2 className="text-3xl md:text-4xl lg:text-5xl font-serif text-ink mb-4 leading-tight">
                {t("title1")}
                {/* nowrap: at 375 "ของคุณ" otherwise breaks and leaves "คุณ" alone on a line. */}
                <span className="whitespace-nowrap">
                  {t("title2")}
                  {t("title3")}
                </span>
              </h2>
              <p className="text-ink-2 leading-[1.8] text-base mb-6 lg:mb-10 text-pretty">{t("subtitle")}</p>
              {/* Below lg the card sits under the whole list and the showcase, about two screens down. */}
              <div className="mb-10 lg:hidden">
                <Link href="/register" className={ctaClass}>
                  {t("cta")}
                </Link>
              </div>

              {groups.map((group, i) => (
                <div key={group.id} role="group" aria-labelledby={group.id} className={i > 0 ? "mt-8" : undefined}>
                  <p id={group.id} className="border-b border-line pb-3 text-sm font-semibold text-ink-3">
                    {group.label}
                  </p>
                  <FeatureList items={group.items} />
                </div>
              ))}
            </div>

            {/* Right — the host page on laptop and phone, then the CTA card */}
            <div className="flex flex-col gap-10">
              <DeviceShowcase />
              <div className="text-center border border-line rounded-2xl p-10 md:p-14 bg-white">
                <h3 className="text-3xl md:text-4xl font-serif text-ink mb-4 text-balance">
                  {t("cardTitle1")}
                  {/* nowrap: the number stays with its unit. */}
                  <span className="whitespace-nowrap">{t("cardTitle2")}</span>
                </h3>
                <p className="text-ink-2 leading-relaxed mb-8 text-balance">{t("cardDesc")}</p>
                <Link href="/register" className={ctaClass}>
                  {t("cta")}
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
