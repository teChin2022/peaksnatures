"use client";

import { useState } from "react";

import { MapPin, Users } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { ExpandableText } from "@/components/booking/expandable-text";
import { ListIcon } from "@/components/booking/list-icon";
import { SectionHeading, SectionMark } from "@/components/booking/section-mark";
import { autoIconKey, withoutLatinGloss, type ListKind } from "@/lib/list-icons";

/** Rows before "show all" from md: two rows of three amenities, three rows of two rules (two of three from lg). */
const VISIBLE_ITEMS = 6;
/** Phones show four: the amenities sit right before the houses, and six pushed them down (critique 2026-12-13). */
const PHONE_VISIBLE_ITEMS = 4;

/**
 * `icons` are resolved from the original Thai labels on the server. In English
 * the labels are a translation that is not guaranteed to keep the array's
 * length, so a mismatched list re-picks icons from the words it shows.
 */
function ListRows({ labels, icons, kind, limit }: { labels: string[]; icons?: string[]; kind: ListKind; limit?: number }) {
  const aligned = icons?.length === labels.length;
  // The Thai page drops a preset's English gloss ("ไวไฟ (WiFi)"): it wrapped the two-column grid. English keeps it.
  const thai = useLocale() === "th";
  return (
    <>
      {labels.slice(0, limit).map((label, i) => (
        <div key={label} className={`flex items-center gap-3 text-[15px] text-ink md:gap-4 ${limit && i >= PHONE_VISIBLE_ITEMS ? "max-md:hidden" : ""}`}>
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white md:h-14 md:w-14">
            <ListIcon
              name={(aligned && icons[i]) || autoIconKey(label, kind)}
              kind={kind}
              className={`h-6 w-6 md:h-7 md:w-7 ${kind === "rule" ? "text-ink-2" : "text-pine"}`}
            />
          </span>
          <span>{thai ? withoutLatinGloss(label) : label}</span>
        </div>
      ))}
    </>
  );
}

/**
 * "Show all" past what the list shows (from the 5th row on phones, the 7th from md), and "show less" once open.
 * Opens in place, like every other "more" on the page (critique 2026-12-15: it was a dialog).
 */
function ShowAllButton({ count, expanded, controls, onClick }: { count: number; expanded: boolean; controls: string; onClick: () => void }) {
  const t = useTranslations("about");
  const tc = useTranslations("common");
  if (count <= PHONE_VISIBLE_ITEMS) return null;
  return (
    <div className={`mt-3 ${count <= VISIBLE_ITEMS ? "md:hidden" : ""}`}>
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={controls}
        className="inline-flex min-h-11 items-center rounded-sm text-[15px] font-medium text-pine underline underline-offset-4 hover:text-pine-hover outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2"
        onClick={onClick}
      >
        {expanded ? tc("showLess") : t("showAll", { count })}
      </button>
    </div>
  );
}

/**
 * สิ่งอำนวยความสะดวก or กฎของที่พัก as a section of its own (owner, 2026-12-13;
 * they sat side by side inside About), in the fine print's tier: the smaller
 * heading and no "0N" mark (critique 2026-12-15). Renders nothing when empty.
 */
export function ListSection({ kind, labels, icons }: { kind: ListKind; labels: string[]; icons?: string[] }) {
  const t = useTranslations("about");
  const [expanded, setExpanded] = useState(false);
  if (labels.length === 0) return null;
  const id = kind === "rule" ? "rules" : "amenities";
  const title = t(kind === "rule" ? "rules" : "amenities");

  return (
    <section id={id} className="scroll-mt-20 pb-14 md:pb-20 lg:pb-28">
      {/* Rules open the fine print, in the FAQ's 820px reading column; at the wide container they sat 166px left of it
          (re-critique 2026-12-16). */}
      <div className={`mx-auto px-4 sm:px-6 ${kind === "rule" ? "max-w-[820px]" : "max-w-6xl"}`}>
        <SectionHeading minor>{title}</SectionHeading>
        {/* Rules in one column on phones: Thai rules are sentences, and two columns wrapped them to three lines.
            Two from sm: a third in the 820px column left about 240px a rule. */}
        <div id={`${id}-list`} className={`mt-5 grid gap-x-6 gap-y-4 ${kind === "rule" ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-2 md:grid-cols-3"}`}>
          <ListRows labels={labels} icons={icons} kind={kind} limit={expanded ? undefined : VISIBLE_ITEMS} />
        </div>
        <ShowAllButton count={labels.length} expanded={expanded} controls={`${id}-list`} onClick={() => setExpanded((open) => !open)} />
      </div>
    </section>
  );
}

interface AboutSectionProps {
  description: string;
  maxGuests: number;
  /** homestays.location, the address as the host wrote it. */
  location: string;
  /** The host section shows a map (#location), so the address links down to it. */
  hasMap: boolean;
}

export function AboutSection({ description, maxGuests, location, hasMap }: AboutSectionProps) {
  const t = useTranslations("about");

  return (
    <section id="about" className="scroll-mt-20 pb-14 md:pb-20 lg:pb-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        {/* Heading on the left, the place on the right from lg. Below lg the heading sits on top: at 4/12 the serif heading splits Thai words. */}
        <div className="grid grid-cols-1 gap-7 lg:grid-cols-12 lg:gap-14">
          <div className="lg:col-span-4">
            <SectionMark />
            <SectionHeading>{t("title")}</SectionHeading>
          </div>

          <div className="min-w-0 lg:col-span-8">
            <ExpandableText
              html={description}
              clampClassName="line-clamp-6 md:line-clamp-8"
              // The reading sans a step above body, so it still opens the page (owner, critique 2026-12-15: it was serif).
              textClassName="text-lg leading-relaxed text-ink md:text-xl"
              fadeClassName="from-mist via-mist/80"
            />
            {/* Who fits and where it is, as plain lines (critique 2026-12-15): "where" first appeared under the map,
                about 64% down a phone page, and the bordered capacity pill read as a button. */}
            {(maxGuests > 0 || location.trim()) && (
              <ul className="mt-5 flex flex-col gap-2 text-[15px] text-ink sm:flex-row sm:flex-wrap sm:gap-x-6">
                {maxGuests > 0 && (
                  <li className="flex items-start gap-2">
                    <Users className="mt-[3px] h-[18px] w-[18px] shrink-0 text-pine" aria-hidden />
                    {t("upToGuests", { count: maxGuests })}
                  </li>
                )}
                {location.trim() && (
                  <li className="flex items-start gap-2">
                    <MapPin className="mt-[3px] h-[18px] w-[18px] shrink-0 text-pine" aria-hidden />
                    <span>
                      {location}
                      {hasMap && (
                        <>
                          {" "}
                          <a
                            href="#location"
                            className="whitespace-nowrap rounded-sm font-medium text-pine underline underline-offset-4 hover:text-pine-hover outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2"
                          >
                            {t("mapTitle")}
                          </a>
                        </>
                      )}
                    </span>
                  </li>
                )}
              </ul>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
