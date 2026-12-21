"use client";

import { useState } from "react";
import { BedDouble } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { ListIcon } from "@/components/booking/list-icon";
import { autoIconKey, withoutLatinGloss, type ListKind } from "@/lib/list-icons";

/** Items before "show all": one desktop row of amenities, three phone rows of two. Rules show five. */
const VISIBLE: Record<ListKind, number> = { amenity: 6, rule: 5 };

/**
 * `icons` are resolved from the original Thai labels on the server. In English the labels are a translation that is
 * not guaranteed to keep the array's length, so a mismatched list re-picks icons from the words it shows.
 */
function useListItems(labels: string[], icons: string[] | undefined, kind: ListKind) {
  const thai = useLocale() === "th";
  const aligned = icons?.length === labels.length;
  return labels.map((label, i) => ({
    label: thai ? withoutLatinGloss(label) : label,
    icon: (aligned && icons[i]) || autoIconKey(label, kind),
  }));
}

/** "Show all" past what the list shows, "show less" once open; in place, like every other "more" on the page. */
function ShowAll({ count, kind, expanded, controls, onClick }: { count: number; kind: ListKind; expanded: boolean; controls: string; onClick: () => void }) {
  const t = useTranslations("about");
  const tc = useTranslations("common");
  if (count <= VISIBLE[kind]) return null;
  return (
    <button
      type="button"
      aria-expanded={expanded}
      aria-controls={controls}
      onClick={onClick}
      className="inline-flex min-h-11 shrink-0 items-center rounded-sm text-sm font-semibold whitespace-nowrap text-pine hover:text-pine-hover outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2"
    >
      {expanded ? tc("showLess") : t("showAll", { count })}
    </button>
  );
}

/** สิ่งอำนวยความสะดวก as a strip under the houses (redesign 2026-12-20): one row from lg, two columns on phones. */
export function AmenityStrip({ labels, icons }: { labels: string[]; icons?: string[] }) {
  const t = useTranslations("about");
  const [expanded, setExpanded] = useState(false);
  const items = useListItems(labels, icons, "amenity");
  if (items.length === 0) return null;
  const shown = expanded ? items : items.slice(0, VISIBLE.amenity);

  return (
    <section id="amenities" className="mt-5 flex scroll-mt-20 flex-col gap-3.5 rounded-[14px] bg-pine-mist p-4 lg:flex-row lg:items-center lg:gap-0 lg:px-5 lg:py-3.5">
      <h2 className="flex shrink-0 items-center gap-2.5 text-[15px] font-bold text-ink lg:mr-2 lg:self-stretch lg:border-r lg:border-pine/15 lg:pr-6">
        <BedDouble aria-hidden className="size-6 text-pine" />
        {t("amenities")}
      </h2>
      <ul id="amenities-list" className={`grid grid-cols-2 gap-x-4 gap-y-3 lg:flex-1 ${expanded ? "lg:grid-cols-4" : "lg:flex lg:gap-0"}`}>
        {shown.map((item) => (
          <li key={item.label} className={`flex items-center gap-2.5 text-sm text-ink ${expanded ? "" : "lg:flex-1 lg:justify-center"}`}>
            <ListIcon name={item.icon} kind="amenity" className="size-5 shrink-0 text-pine" />
            {item.label}
          </li>
        ))}
      </ul>
      <div className="lg:pl-4">
        <ShowAll count={items.length} kind="amenity" expanded={expanded} controls="amenities-list" onClick={() => setExpanded((open) => !open)} />
      </div>
    </section>
  );
}

/**
 * กฎของที่พัก as a full-width card under the amenity strip (owner, 2026-12-21; beside the map before). Columns so the
 * list doesn't leave the wide card empty. Unmatched rules get the ban icon (owner).
 */
export function RulesCard({ labels, icons }: { labels: string[]; icons?: string[] }) {
  const t = useTranslations("about");
  const [expanded, setExpanded] = useState(false);
  const items = useListItems(labels, icons, "rule");
  if (items.length === 0) return null;
  const shown = expanded ? items : items.slice(0, VISIBLE.rule);

  return (
    <section id="rules" className="mt-3.5 scroll-mt-20 rounded-[14px] bg-white p-5 shadow-soft lg:mt-5">
      <h2 className="mb-2 text-base font-bold text-ink">{t("rules")}</h2>
      <ul id="rules-list" className="grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((item) => (
          <li key={item.label} className="flex items-start gap-2.5 py-2 text-sm text-ink">
            <ListIcon name={item.icon} kind="rule" className="mt-px size-[18px] shrink-0 text-ink-2" />
            {item.label}
          </li>
        ))}
      </ul>
      <ShowAll count={items.length} kind="rule" expanded={expanded} controls="rules-list" onClick={() => setExpanded((open) => !open)} />
    </section>
  );
}
