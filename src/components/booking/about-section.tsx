"use client";

import { useState } from "react";
import { BedDouble, ScrollText, type LucideIcon } from "lucide-react";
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

/**
 * One strip for both lists (redesign 2026-12-20): one row from lg, two columns on phones. The house rules took the
 * amenities' look under them (owner, 2026-12-21); unmatched rules get the ban icon (owner).
 */
function ListStrip({ id, kind, title, note, Icon, labels, icons }: { id: string; kind: ListKind; title: string; note?: string; Icon: LucideIcon; labels: string[]; icons?: string[] }) {
  const [expanded, setExpanded] = useState(false);
  const items = useListItems(labels, icons, kind);
  if (items.length === 0) return null;
  const shown = expanded ? items : items.slice(0, VISIBLE[kind]);

  return (
    <section id={id} className="mt-5 flex scroll-mt-20 flex-col gap-3.5 rounded-[14px] bg-pine-mist p-4 lg:flex-row lg:items-center lg:gap-0 lg:px-5 lg:py-3.5">
      {/* One width for both strips from xl, so their dividers line up; at lg five rules need the room. */}
      <div className="flex shrink-0 items-center gap-2.5 lg:mr-2 lg:self-stretch lg:border-r lg:border-pine/15 lg:pr-6 xl:min-w-[218px]">
        <Icon aria-hidden className="size-6 shrink-0 text-pine" />
        <div>
          <h2 className="text-[15px] font-bold text-ink">{title}</h2>
          {note && <p className="text-xs text-ink-2">{note}</p>}
        </div>
      </div>
      <ul id={`${id}-list`} className={`grid grid-cols-2 gap-x-4 gap-y-3 lg:flex-1 ${expanded ? "lg:grid-cols-4" : "lg:flex lg:gap-2.5"}`}>
        {shown.map((item) => (
          <li key={item.label} className={`flex items-center gap-2.5 text-sm text-ink ${expanded ? "" : "lg:flex-1 lg:justify-center"}`}>
            <ListIcon name={item.icon} kind={kind} className="size-5 shrink-0 text-pine" />
            {item.label}
          </li>
        ))}
      </ul>
      <div className="lg:pl-4">
        <ShowAll count={items.length} kind={kind} expanded={expanded} controls={`${id}-list`} onClick={() => setExpanded((open) => !open)} />
      </div>
    </section>
  );
}

/** สิ่งอำนวยความสะดวก, under the houses. One list for the whole place, so with several houses it says they may differ. */
export function AmenityStrip({ labels, icons, severalHouses = false }: { labels: string[]; icons?: string[]; severalHouses?: boolean }) {
  const t = useTranslations("about");
  return <ListStrip id="amenities" kind="amenity" title={t("amenities")} note={severalHouses ? t("amenitiesMayDiffer") : undefined} Icon={BedDouble} labels={labels} icons={icons} />;
}

/** กฎของที่พัก, under the amenities. */
export function RulesStrip({ labels, icons }: { labels: string[]; icons?: string[] }) {
  const t = useTranslations("about");
  return <ListStrip id="rules" kind="rule" title={t("rules")} Icon={ScrollText} labels={labels} icons={icons} />;
}
