import type { KeyboardEvent, ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Ban } from "lucide-react";
import { cn } from "@/lib/utils";
import { nightCount, nightsOf, overlaps, shortName, type BlockRun, type Span } from "./timeline";

export type StayTone = "here" | "confirmed" | "pending" | "done";

/** A bar's colours, also shown in the key under the calendar. */
export const TONE: Record<StayTone | "blocked", string> = {
  here: "border-transparent bg-brand text-white",
  confirmed: "border-transparent bg-brand-100 text-brand-700",
  pending: "border-amber-500 bg-amber-50 text-amber-800",
  done: "border-transparent bg-earth-100 text-earth-700",
  blocked: "border-transparent bg-earth-200 text-earth-800",
};

/** The buttons' ids, which is how the page gives them the focus back. */
export const nightId = (house: string, night: string, line = 0) => `night-${house}-${night}-${line}`;
export const stayId = (id: string) => `stay-${id}`;

const FOCUS_INSET = "focus-visible:relative focus-visible:z-[3] focus-visible:rounded-[10px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand";
/** Leaves room for the sticky dates above and the tray below when a tapped night scrolls into view. */
const CLEAR = "scroll-mt-40 scroll-mb-48 lg:scroll-mt-24 lg:scroll-mb-32";

export interface RowStay {
  id: string;
  line: number;
  guest: string;
  span: Span;
  tone: StayTone;
  label: string;
  open: boolean;
}

/** Where a span sits among the shown nights, and which of its ends run past them. */
function place(span: Span, shown: Span) {
  const start = Math.max(0, nightCount({ from: shown.from, to: span.from }));
  const end = nightCount({ from: shown.from, to: span.to < shown.to ? span.to : shown.to });
  return { gridColumn: `${start + 1} / ${end + 1}`, one: end - start === 1, before: span.from < shown.from, after: span.to > shown.to };
}

/** The coloured bar, flush and square at an end that runs past the shown nights. */
function Bar({ at, open, className, children }: { at: ReturnType<typeof place>; open?: boolean; className: string; children: ReactNode }) {
  return (
    <span
      className={cn(
        "mx-0.5 flex h-[34px] min-w-0 flex-1 items-center gap-[5px] rounded-lg border px-[7px] text-xs font-medium lg:h-[38px] lg:px-2 lg:text-sm",
        at.before && "ml-0 rounded-l-none",
        at.after && "mr-0 rounded-r-none",
        open && "shadow-[0_0_0_2px_#fff,0_0_0_4px_var(--color-brand)]",
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Left and right move along the row; Tab leaves it for the next house. */
function moveAlong(e: KeyboardEvent<HTMLDivElement>) {
  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
  const stops = [...e.currentTarget.querySelectorAll<HTMLElement>("button")];
  const next = stops[stops.indexOf(document.activeElement as HTMLElement) + (e.key === "ArrowRight" ? 1 : -1)];
  if (!next) return;
  e.preventDefault();
  next.focus();
}

/** One house: a column per night, a line per unit. A bar covers the nights slept, so the check-out day stays free. */
export function HouseRow({ id, name, note, shown, lines, ready, stays, runs, openRun, picked, today, isFree, nightLabel, blockLabel, onStay, onNight, onBlock }: {
  id: string;
  name: string;
  note: ReactNode;
  shown: Span;
  lines: number;
  /** False while these nights load: one must not look free before that is known. */
  ready: boolean;
  stays: RowStay[];
  runs: BlockRun[];
  openRun: BlockRun | null;
  picked: { span: Span; line: number } | null;
  today: string;
  isFree: (night: string) => boolean;
  nightLabel: (night: string) => string;
  blockLabel: (night: string, run: BlockRun) => string;
  onStay: (id: string) => void;
  onNight: (night: string, line: number) => void;
  onBlock: (night: string) => void;
}) {
  const t = useTranslations("dashboardCalendar");
  const td = useTranslations("dashboard");
  const nights = nightsOf(shown);
  const everyLine = `1 / ${lines + 1}`;
  const isIn = (night: string, span: Span) => span.from <= night && night < span.to;

  // One tab stop per house: what is open in it, else its first button.
  const anyOpen = stays.some((s) => s.open) || openRun !== null || picked !== null;
  let buttons = 0;
  const tabIndex = (open: boolean) => ((anyOpen ? open : buttons++ === 0) ? 0 : -1);

  const cell = (night: string, x: number, line: number) => {
    const key = nightId(id, night, line);
    const stay = stays.find((s) => s.line === line && isIn(night, s.span));
    const run = !stay && runs.find((r) => isIn(night, r));
    const look = cn("border-l", x === 0 ? "border-l-transparent" : "border-l-earth-100", line > 0 && "border-t border-t-earth-100");
    const at = { gridColumn: x + 1, gridRow: line + 1 };
    if (run) {
      return line === 0 && (
        <button
          key={key}
          id={key}
          type="button"
          tabIndex={tabIndex(run === openRun)}
          aria-pressed={run === openRun}
          aria-label={blockLabel(night, run)}
          onClick={() => onBlock(night)}
          style={{ ...at, gridRow: everyLine }}
          className={cn(look, "cursor-pointer", CLEAR, FOCUS_INSET)}
        />
      );
    }
    if (stay || !isFree(night)) return <span key={key} aria-hidden style={at} className={cn(look, night < today && "bg-earth-50")} />;
    const chosen = picked !== null && picked.line === line && isIn(night, picked.span);
    return (
      <button
        key={key}
        id={key}
        type="button"
        tabIndex={tabIndex(chosen)}
        aria-pressed={chosen}
        aria-label={nightLabel(night)}
        onClick={() => onNight(night, line)}
        style={at}
        className={cn(look, "cursor-pointer transition-colors hover:bg-brand-50", CLEAR, FOCUS_INSET)}
      />
    );
  };

  const stayBar = (stay: RowStay) => {
    const at = place(stay.span, shown);
    return (
      <button
        key={stay.id}
        id={stayId(stay.id)}
        type="button"
        tabIndex={tabIndex(stay.open)}
        aria-pressed={stay.open}
        aria-label={stay.label}
        onClick={() => onStay(stay.id)}
        style={{ gridColumn: at.gridColumn, gridRow: stay.line + 1 }}
        className={cn("group z-[2] flex min-w-0 cursor-pointer items-center", CLEAR, FOCUS_INSET)}
      >
        <Bar at={at} open={stay.open} className={cn(TONE[stay.tone], "transition-[filter] group-hover:brightness-95", at.one && "px-1 lg:px-1 lg:text-xs")}>
          <span className={cn("overflow-hidden whitespace-nowrap", !at.one && "text-ellipsis")}>{at.one ? shortName(stay.guest) : stay.guest}</span>
        </Bar>
      </button>
    );
  };

  return (
    <div role="group" aria-label={name} className="border-earth-200 last:overflow-hidden last:rounded-b-[17px] [&+&]:border-t lg:grid lg:grid-cols-[172px_minmax(0,1fr)]">
      <div className="flex min-w-0 items-baseline gap-x-2 px-3 pt-2 pb-1 lg:flex-col lg:justify-center lg:py-1.5 lg:pl-4">
        <span className="line-clamp-2 min-w-0 text-sm font-medium [overflow-wrap:anywhere] text-earth-900">{name}</span>
        <span className="shrink-0 text-xs text-earth-600 tabular-nums">{note}</span>
      </div>
      <div
        onKeyDown={moveAlong}
        style={{ gridTemplateColumns: `repeat(${nights.length}, minmax(0, 1fr))` }}
        className="grid auto-rows-[44px] lg:auto-rows-[52px] lg:border-l lg:border-earth-200"
      >
        {!ready ? (
          <span style={{ gridRow: everyLine }} className="col-span-full m-[5px] animate-pulse rounded-lg bg-earth-100" />
        ) : (
          <>
            {/* In the order of the nights, so moving along the row reads as the calendar does. */}
            {nights.map((night, x) =>
              Array.from({ length: lines }, (_, line) => [
                cell(night, x, line),
                stays.filter((s) => s.line === line && (s.span.from === night || (x === 0 && s.span.from < night))).map(stayBar),
              ]),
            )}
            {runs.filter((run) => overlaps(run, shown)).map((run) => {
              const at = place(run, shown);
              return (
                <span key={run.from} aria-hidden style={{ gridColumn: at.gridColumn, gridRow: everyLine }} className={cn("pointer-events-none z-[1] flex min-w-0", lines === 1 ? "items-center" : "py-[5px]")}>
                  <Bar at={at} open={run === openRun} className={cn(TONE.blocked, lines > 1 && "h-auto lg:h-auto")}>
                    <Ban className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{run.reason || t("blocked")}</span>
                  </Bar>
                </span>
              );
            })}
            {picked && overlaps(picked.span, shown) && (
              <span aria-hidden style={{ gridColumn: place(picked.span, shown).gridColumn, gridRow: picked.line + 1 }} className="pointer-events-none z-[1] flex min-w-0 items-center">
                <Bar at={place(picked.span, shown)} className="justify-center border-2 border-brand bg-brand-50 px-0 font-semibold whitespace-nowrap text-brand lg:px-0">
                  {td("nightsCount", { count: nightCount(picked.span) })}
                </Bar>
              </span>
            )}
          </>
        )}
      </div>
    </div>
  );
}
