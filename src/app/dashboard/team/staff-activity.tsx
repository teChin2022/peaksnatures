"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ChevronRight, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { CARD, FOCUS, Nothing, PILL_BUTTON } from "@/components/dashboard/edit-panel";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { BILLING_TIME_ZONE, billingTodayStr } from "@/lib/billing-dates";
import { fmtDateStr } from "@/lib/format-date";
import { cn, initialOf } from "@/lib/utils";
import { readJson } from "../billing/read-billing";
import { dayAfter } from "../calendar/timeline";
import { dayOf, useActionWords } from "./action-words";
import type { ActivityPage, StaffAction, StaffPerson } from "./activity";

const PAD = "px-4 lg:px-6";
const clock = new Intl.DateTimeFormat("en-GB", { timeZone: BILLING_TIME_ZONE, hour: "2-digit", minute: "2-digit" });
const rowId = (action: StaffAction) => `did-${action.id}`;

/** Null: it could not be read. `staff` is one person's id, or "" for everyone. */
const readPage = (staff: string, before = ""): Promise<ActivityPage | null> =>
  readJson(`/api/host/staff/activity?${new URLSearchParams({ ...(staff && { staff }), ...(before && { before }) })}`);

function ActionRow({ action, person, houses }: { action: StaffAction; person: StaffPerson | undefined; houses: Record<string, string> }) {
  const { did, lines } = useActionWords()(action, houses);
  const name = person?.name ?? "";
  const cells = (
    <>
      <span aria-hidden className={cn("row-span-2 mt-px grid size-8 place-items-center rounded-full text-xs font-semibold", person?.removed ? "bg-earth-100 text-earth-700" : "bg-brand-50 text-brand-700")}>
        {initialOf(name)}
      </span>
      <span className="min-w-0 [overflow-wrap:anywhere]"><span className="font-semibold">{name}</span> {did}</span>
      <time dateTime={action.at} className="text-xs leading-[21px] text-earth-700">{clock.format(new Date(action.at))}</time>
      {action.booking && <ChevronRight className="mt-[3px] h-4 w-4 text-earth-600" aria-hidden />}
      <span className="col-span-2 col-start-2 row-start-2 min-w-0 [overflow-wrap:anywhere]">
        {lines.map((parts, i) => (
          <small key={i} className="block text-xs leading-[1.6] text-earth-700">
            {/* A part moves to the next line whole, so dates and prices stay in one piece. */}
            {parts.map((part, n) => <Fragment key={n}>{n > 0 && " · "}<span className="inline-block max-w-full">{part}</span></Fragment>)}
          </small>
        ))}
      </span>
    </>
  );
  const row = cn("grid grid-cols-[32px_minmax(0,1fr)_auto_16px] items-start gap-x-3 py-[11px] text-sm leading-normal text-earth-900 tabular-nums", PAD);
  return action.booking ? (
    // Opens the booking's own details (bookings page, ?booking=).
    <Link href={`/dashboard/bookings?booking=${action.booking.id}`} className={cn(row, "transition-colors hover:bg-earth-50 focus-visible:rounded-xl focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none focus-visible:ring-inset")}>{cells}</Link>
  ) : <div className={row}>{cells}</div>;
}

/** What each staff login did, newest first, for the owner. Nothing at all for a host who never had staff. */
export function StaffActivity({ noStaff }: { noStaff: boolean }) {
  const t = useTranslations("staffActivity");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [who, setWho] = useState("");
  const [asked, setAsked] = useState(0);
  /** `key` is what was asked for: one person's list is never shown as another's. */
  const [list, setList] = useState<{ key: string; page: ActivityPage | null } | null>(null);
  /** Kept from the last list read, so the names stay up while the next one loads. */
  const [people, setPeople] = useState<StaffPerson[]>([]);
  const [busy, setBusy] = useState(false);
  const focusNext = useRef("");
  const key = `${asked} ${who}`;
  const page = list?.key === key ? list.page : undefined;

  useEffect(() => {
    let left = false;
    readPage(who).then((read) => {
      if (left) return;
      setList({ key, page: read });
      if (read) setPeople(read.people);
    });
    return () => {
      left = true;
    };
  }, [key, who]);

  useEffect(() => {
    if (focusNext.current) document.getElementById(focusNext.current)?.focus();
    focusNext.current = "";
  }, [list]);

  if (page ? page.people.length === 0 : noStaff && people.length === 0) return null;

  const loadMore = async () => {
    if (!page) return;
    setBusy(true);
    const next = await readPage(who, page.actions.at(-1)?.at);
    setBusy(false);
    if (!next) return void toast.error(t("moreFailed"));
    // "Show more" may be gone now: the first new row takes the focus.
    if (next.actions[0]) focusNext.current = rowId(next.actions[0]);
    setList((last) => (last?.page === page ? { key, page: { ...next, actions: [...page.actions, ...next.actions] } } : last));
  };

  const today = billingTodayStr();
  const heading = (day: string) =>
    day === today ? t("today") : day === dayAfter(today, -1) ? t("yesterday") : fmtDateStr(day, day.slice(0, 4) === today.slice(0, 4) ? "EEEE d MMM" : "EEEE d MMM yyyy", locale);
  const days: { day: string; actions: StaffAction[] }[] = [];
  for (const action of page?.actions ?? []) {
    const day = dayOf(action);
    if (days.at(-1)?.day !== day) days.push({ day, actions: [] });
    days.at(-1)!.actions.push(action);
  }
  const person = people.find((p) => p.id === who);
  // Nobody did anything yet, or nothing could be read: there is nobody to pick.
  const pick = people.length > 0 && !(who === "" && page?.actions.length === 0);

  return (
    <section aria-labelledby="staff-activity" className={cn(CARD, "min-w-0")}>
      <div className={cn("pt-3.5 lg:pt-4", PAD, !pick && "pb-3.5")}>
        <h2 id="staff-activity" className="text-base font-semibold text-earth-900">{t("title")}</h2>
        <p className="mt-0.5 text-xs leading-[1.6] text-earth-700">{t("privateNote")}</p>
      </div>
      {pick && (
        <div role="group" aria-label={t("filterLabel")} className={cn("flex gap-2 overflow-x-auto pt-3 pb-3.5 [scrollbar-width:none] lg:flex-wrap lg:pb-4 [&::-webkit-scrollbar]:hidden", PAD)}>
          {[{ id: "", name: t("everyone"), removed: false }, ...people].map(({ id, name, removed }) => (
            <button
              key={id}
              type="button"
              aria-pressed={who === id}
              onClick={(e) => {
                setWho(id);
                e.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
              }}
              className={cn("min-h-11 max-w-[220px] shrink-0 scroll-mx-4 cursor-pointer truncate rounded-full border px-3.5 text-sm font-medium transition-colors lg:min-h-9", FOCUS, who === id ? "border-brand bg-brand-50 text-brand" : "border-earth-300 bg-white text-earth-800 hover:border-earth-500")}
            >
              {removed ? t("removed", { name }) : name}
            </button>
          ))}
        </div>
      )}

      {page === undefined ? (
        <div role="status" className={cn("space-y-4 border-t border-earth-200 py-4", PAD)}>
          <span className="sr-only">{tc("loading")}</span>
          {[1, 2, 3, 4, 5].map((n) => <Skeleton key={n} className="h-9 rounded-lg bg-earth-100" />)}
        </div>
      ) : page === null ? (
        <div className="border-t border-earth-200">
          <Nothing alert title={t("failed")} hint={t("failedHint")}>
            <Button variant="outline" onClick={() => setAsked((n) => n + 1)} className={cn(PILL_BUTTON, "mt-4")}>{t("again")}</Button>
          </Nothing>
        </div>
      ) : days.length === 0 ? (
        <div className="border-t border-earth-200">
          {person
            ? <Nothing title={t("emptyOf", { name: person.name })} hint={person.removed ? undefined : t("emptyOfHint", { name: person.name })} />
            : <Nothing title={t("empty")} hint={t("emptyHint")} />}
        </div>
      ) : (
        <>
          {days.map(({ day, actions }) => (
            <Fragment key={day}>
              <h3 className={cn("border-t border-b border-t-earth-200 border-b-earth-100 bg-earth-50 py-1.5 text-xs leading-[1.6] font-semibold text-earth-700", PAD)}>{heading(day)}</h3>
              <ul className="divide-y divide-earth-100">
                {actions.map((action) => (
                  <li key={action.id} id={rowId(action)} tabIndex={-1} className="outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-inset">
                    <ActionRow action={action} person={people.find((p) => p.id === action.by)} houses={page.houses} />
                  </li>
                ))}
              </ul>
            </Fragment>
          ))}
          {page.more && (
            <div className={cn("border-t border-earth-200 pt-3.5 pb-4 text-center", PAD)}>
              <Button variant="outline" disabled={busy} onClick={loadMore} className={cn(PILL_BUTTON, "w-full lg:w-auto")}>
                {busy && <Loader2 className="animate-spin" aria-hidden />}
                {t("more")}
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
