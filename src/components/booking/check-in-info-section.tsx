"use client";

import { useTranslations } from "next-intl";

import { ExpandableText } from "@/components/booking/expandable-text";

interface CheckInInfoSectionProps {
  content: string | null;
}

function isEmptyRichText(value: string | null): boolean {
  if (!value) return true;
  const trimmed = value.trim();
  return trimmed === "" || trimmed === "<p></p>" || trimmed === "<p><br></p>";
}

export function CheckInInfoSection({ content }: CheckInInfoSectionProps) {
  const t = useTranslations("checkInInfo");

  if (isEmptyRichText(content)) return null;

  // A card of the fine print under the map (redesign 2026-12-20); the page gives the column. The text keeps a reading width.
  return (
    <section id="check-in-info" className="min-w-0 scroll-mt-20 rounded-[14px] bg-white p-5 shadow-soft md:px-8 md:py-6">
      <h2 className="mb-3 text-base font-bold text-ink">{t("title")}</h2>
      <ExpandableText html={content as string} title={t("title")} className="max-w-2xl" clampClassName="line-clamp-6 sm:line-clamp-10" fadeClassName="from-white via-white/80" />
    </section>
  );
}
