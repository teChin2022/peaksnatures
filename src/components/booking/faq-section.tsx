"use client";

import { useState } from "react";
import { CircleHelp } from "lucide-react";
import { useTranslations } from "next-intl";

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";

interface FaqItem {
  question: string;
  answer: string;
}

/** Questions before "show all": the card keeps the row of four cards level. */
const VISIBLE = 4;

/**
 * "คำถามที่พบบ่อย" as a card in the row under the houses (redesign 2026-12-20). The first answer shows from the start
 * (layout A of the four-card mock, owner 2026-12-21), so the card is never half empty beside its row; the rest open in
 * place.
 */
export function FaqSection({ items }: { items: FaqItem[] }) {
  const t = useTranslations("faq");
  const ta = useTranslations("about");
  const tc = useTranslations("common");
  const [expanded, setExpanded] = useState(false);

  // Both halves, the rule the page's nav link and FAQPage JSON-LD count by.
  const visible = (items || []).filter((item) => item.question?.trim() && item.answer?.trim());
  if (visible.length === 0) return null;

  return (
    <article id="faq" className="flex scroll-mt-20 flex-col rounded-[14px] bg-white p-5 shadow-soft">
      <h2 className="mb-4 flex items-center gap-2.5 text-base font-bold text-ink">
        <CircleHelp aria-hidden className="size-[18px] text-pine" />
        {t("title")}
      </h2>
      <Accordion id="faq-list" type="single" collapsible defaultValue="faq-0" className="w-full border-t border-line">
        {visible.map((item, i) => (
          // Past the fourth, hidden until "show all", but still in the HTML for crawlers that don't run JS.
          <AccordionItem key={i} value={`faq-${i}`} className={`border-line last:border-b ${i >= VISIBLE && !expanded ? "hidden" : ""}`}>
            <AccordionTrigger className="min-h-12 rounded-sm py-2 text-sm font-medium text-ink outline-none hover:no-underline hover:text-ink-2 focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2 data-[state=open]:font-semibold [&>svg]:size-[18px] [&>svg]:text-ink-2">
              {item.question}
            </AccordionTrigger>
            {/* forceMount keeps closed answers in the HTML for crawlers that don't run JS */}
            <AccordionContent forceMount className="pb-3 text-sm leading-relaxed text-ink-2">{item.answer}</AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
      {visible.length > VISIBLE && (
        <p className="mt-auto pt-2">
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls="faq-list"
            onClick={() => setExpanded((open) => !open)}
            className="inline-flex min-h-11 items-center rounded-sm text-sm font-semibold text-pine hover:text-pine-hover outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2"
          >
            {expanded ? tc("showLess") : ta("showAll", { count: visible.length })}
          </button>
        </p>
      )}
    </article>
  );
}
