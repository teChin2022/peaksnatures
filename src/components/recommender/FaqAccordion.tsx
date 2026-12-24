import { getTranslations } from "next-intl/server";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { TOOL_RING } from "@/components/booking/tool-classes";
import { INFO_BODY, nw } from "@/components/landing/info-page";

const ITEMS = [
  { q: "q1", a: "a1" },
  { q: "q2", a: "a2" },
  { q: "q3", a: "a3" },
  { q: "q4", a: "a4" },
  { q: "q5", a: "a5" },
] as const;

export async function FaqAccordion() {
  const t = await getTranslations("recommenderStats.faq");

  return (
    <section aria-labelledby="faq-title" className="mt-12">
      <h2 id="faq-title" className="text-xl font-bold text-ink md:text-2xl">
        {t("title")}
      </h2>
      <Accordion type="single" collapsible defaultValue="q1" className="mt-4 border-t border-line">
        {ITEMS.map(({ q, a }) => (
          <AccordionItem key={q} value={q} className="border-line last:border-b">
            <AccordionTrigger
              className={`min-h-14 cursor-pointer rounded-sm py-3.5 text-base leading-snug font-semibold text-ink hover:text-pine [&>svg]:size-5 [&>svg]:stroke-[1.75] [&>svg]:text-ink-2 ${TOOL_RING}`}
            >
              <span>{t.rich(q, { nw })}</span>
            </AccordionTrigger>
            <AccordionContent className={`pb-5 whitespace-normal ${INFO_BODY}`}>{t.rich(a, { nw })}</AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </section>
  );
}
