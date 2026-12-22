"use client";

import { useRef } from "react";
import { CircleHelp } from "lucide-react";
import { useTranslations } from "next-intl";

import { ReadMoreDialog, useReadMore } from "@/components/booking/read-more-dialog";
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

/** The questions, in the card and in its dialog. */
function FaqList({ items, shown = items.length, id, defaultValue }: { items: FaqItem[]; shown?: number; id?: string; defaultValue?: string }) {
  return (
    <Accordion id={id} type="single" collapsible defaultValue={defaultValue} className="w-full border-t border-line">
      {items.map((item, i) => (
        // Past `shown`, hidden until "show all", but still in the HTML for crawlers that don't run JS.
        <AccordionItem key={i} value={`faq-${i}`} className={`border-line last:border-b ${i >= shown ? "hidden" : ""}`}>
          <AccordionTrigger className="min-h-12 rounded-sm py-2 text-sm font-medium text-ink outline-none hover:no-underline hover:text-ink-2 focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2 data-[state=open]:font-semibold [&>svg]:size-[18px] [&>svg]:text-ink-2">
            {item.question}
          </AccordionTrigger>
          {/* forceMount keeps closed answers in the HTML for crawlers that don't run JS */}
          <AccordionContent forceMount className="pb-3 text-sm leading-relaxed text-ink-2">{item.answer}</AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  );
}

/**
 * "คำถามที่พบบ่อย" as a card in the row under the houses (redesign 2026-12-20). The first answer shows from the start
 * (layout A of the four-card mock, owner 2026-12-21), so the card is never half empty beside its row. "Show all" opens
 * every question in a dialog from lg, where the longer card stretched its whole row, and in place below lg.
 */
export function FaqSection({ items }: { items: FaqItem[] }) {
  const t = useTranslations("faq");
  const ta = useTranslations("about");
  const tc = useTranslations("common");
  const { expanded, dialogOpen, toggle, closeDialog } = useReadMore();
  const buttonRef = useRef<HTMLButtonElement>(null);

  // Both halves, the rule the page's nav link and FAQPage JSON-LD count by.
  const visible = (items || []).filter((item) => item.question?.trim() && item.answer?.trim());
  if (visible.length === 0) return null;

  return (
    <article id="faq" className="flex scroll-mt-20 flex-col rounded-[14px] bg-white p-5 shadow-soft">
      <h2 className="mb-4 flex items-center gap-2.5 text-base font-bold text-ink">
        <CircleHelp aria-hidden className="size-[18px] text-pine" />
        {t("title")}
      </h2>
      <FaqList id="faq-list" items={visible} shown={expanded ? visible.length : VISIBLE} defaultValue="faq-0" />
      {visible.length > VISIBLE && (
        <p className="mt-auto pt-2">
          <button
            ref={buttonRef}
            type="button"
            aria-expanded={expanded || dialogOpen}
            aria-controls="faq-list"
            onClick={toggle}
            className="inline-flex min-h-11 items-center rounded-sm text-sm font-semibold text-pine hover:text-pine-hover outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2"
          >
            {expanded ? tc("showLess") : ta("showAll", { count: visible.length })}
          </button>
        </p>
      )}
      <ReadMoreDialog open={dialogOpen} onClose={closeDialog} title={t("title")} buttonRef={buttonRef}>
        <FaqList items={visible} />
      </ReadMoreDialog>
    </article>
  );
}
