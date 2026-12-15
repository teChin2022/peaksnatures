"use client";

import { useTranslations } from "next-intl";

import { HTMLContent } from "@/components/ui/html-content";
import { SectionHeading } from "@/components/booking/section-mark";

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

  // A column of the page's check-in + policies pair (side by side from lg); the page gives the container.
  return (
    <section id="policies" className="min-w-0 scroll-mt-20">
      {/* Fine print: the smaller, unnumbered heading tier (critique 2026-12-15). */}
      <SectionHeading minor>{t("title")}</SectionHeading>
      <div className="mt-5 rounded-[20px] bg-white px-6 py-6 md:px-10 md:py-8">
        {/* In full: it is the contract. The 10-line clamp faded out the no-refund clause on phones (critique 2026-12-15). */}
        <HTMLContent content={content as string} className="leading-relaxed text-ink-2" />
      </div>
    </section>
  );
}
