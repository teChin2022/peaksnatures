"use client";

import { useTranslations } from "next-intl";

import { HTMLContent } from "@/components/ui/html-content";

interface PoliciesSectionProps {
  content: string | null;
}

function isEmptyRichText(value: string | null): boolean {
  if (!value) return true;
  const trimmed = value.trim();
  return trimmed === "" || trimmed === "<p></p>" || trimmed === "<p><br></p>";
}

export function PoliciesSection({ content }: PoliciesSectionProps) {
  const t = useTranslations("policies");

  if (isEmptyRichText(content)) return null;

  // A card of the fine print under the map (redesign 2026-12-20); the page gives the column. The text keeps a reading width.
  return (
    <section id="policies" className="min-w-0 scroll-mt-20 rounded-[14px] bg-white p-5 shadow-soft md:px-8 md:py-6">
      <h2 className="mb-3 text-base font-bold text-ink">{t("title")}</h2>
      {/* In full: it is the contract. The 10-line clamp faded out the no-refund clause on phones (critique 2026-12-15). */}
      <HTMLContent content={content as string} className="max-w-2xl leading-relaxed text-ink-2" />
    </section>
  );
}
