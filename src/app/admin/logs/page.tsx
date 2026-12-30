"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Banknote, CalendarDays, ChevronDown, ChevronRight, Home, ListFilter, Loader2, ScrollText, Settings, TriangleAlert, User, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/admin/empty-state";
import { LoadError, NETWORK_ERROR, actionFailed } from "@/components/admin/load-error";
import { PageHeader } from "@/components/admin/page-header";
import { TABLE_CARD } from "@/components/admin/table-classes";
import { BILLING_TIME_ZONE, billingTodayStr } from "@/lib/billing-dates";
import { fmtBangkokTime } from "@/lib/format-date";
import { EventType, LOG_TOPICS, PROBLEM_EVENTS, TOPIC_EVENTS, eventLabel, topicEvents, type LogTopic } from "@/lib/history-event-types";
import { logDetails, logSummary, logTitle, type LogEntry } from "@/lib/log-entry";
import { cn } from "@/lib/utils";

interface LogRow extends LogEntry {
  id: string;
  place: string | null;
  done_by: string;
  host_id: string | null;
  booking_id: string | null;
  ip_address: string | null;
  created_at: string;
}

interface LogsResponse {
  data: LogRow[];
  nextCursor: string | null;
  /** Present when filtered by host_id; null for a host that no longer exists. */
  host?: { name: string } | null;
  /** Present for one booking's story; no guest when its row is gone. */
  booking?: { guest: string | null };
}

/** The answer to one query. `key` says which, so an older answer never shows under newer filters. */
type Loaded = { key: string } & ({ failed: true } | (LogsResponse & { failed?: false }));

const PAGE_SIZE = 50;

// ============================================================
// Filters: the URL holds them, so a reload, a link and Back all agree
// ============================================================

const NO_FILTERS = { topic: "", event_type: "", host_id: "", actor_type: "", until: "", booking_id: "" };
type Filters = typeof NO_FILTERS;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTORS = { guest: "Guest", host: "Host", admin: "Admin", system: "System" };
const EVENTS: readonly string[] = Object.values(EventType);

/** A malformed value in the link is ignored; the route would refuse it. */
const VALID: Record<keyof Filters, (v: string) => boolean> = {
  topic: (v) => (LOG_TOPICS as readonly string[]).includes(v),
  event_type: (v) => EVENTS.includes(v),
  host_id: (v) => UUID.test(v),
  actor_type: (v) => v in ACTORS,
  until: (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)),
  booking_id: (v) => UUID.test(v),
};

function readFilters(params: { get(key: string): string | null }): Filters {
  const read = (key: keyof Filters) => {
    const v = params.get(key) ?? "";
    return v && VALID[key](v) ? v : "";
  };
  return { topic: read("topic"), event_type: read("event_type"), host_id: read("host_id"), actor_type: read("actor_type"), until: read("until"), booking_id: read("booking_id") };
}

const search = (values: Record<string, string>) => new URLSearchParams(Object.entries(values).filter(([, v]) => v)).toString();

/** The native History API: Next updates useSearchParams from it without a trip to the server. */
function go(filters: Filters, how: "push" | "replace" = "replace") {
  const qs = search(filters);
  window.history[how === "push" ? "pushState" : "replaceState"](null, "", qs ? `/admin/logs?${qs}` : "/admin/logs");
}

function apiQuery({ until, booking_id, ...filters }: Filters): string {
  const limit = String(PAGE_SIZE);
  if (booking_id) return search({ limit, booking_id });
  // "This day and older" is everything before the next Bangkok midnight.
  const before = until && new Date(Date.parse(`${until}T00:00:00+07:00`) + 86_400_000).toISOString();
  return search({ limit, ...filters, before });
}

const fetchLogs = async (query: string, signal?: AbortSignal): Promise<LogsResponse | null> => {
  const r = await fetch(`/api/admin/logs?${query}`, { signal });
  return r.ok ? r.json() : null;
};

// ============================================================
// How an entry looks
// ============================================================

const TOPICS: { key: LogTopic; label: string }[] = [
  { key: "problems", label: "Problems" },
  { key: "bookings", label: "Bookings" },
  { key: "homestays", label: "Homestays" },
  { key: "money", label: "Money" },
  { key: "accounts", label: "Accounts" },
];
const TOPIC_ICONS: Record<keyof typeof TOPIC_EVENTS, LucideIcon> = { bookings: CalendarDays, homestays: Home, money: Banknote, accounts: User };
const TOPIC_OF = Object.entries(TOPIC_EVENTS) as [keyof typeof TOPIC_EVENTS, readonly string[]][];
/** Routine entries, quieter so the rest stands out. */
const QUIET: readonly string[] = [EventType.HOST_LOGIN, EventType.HOST_LOGOUT, EventType.ADMIN_LOGIN, EventType.BILLING_RUN_FINISHED];

const ICONS: Partial<Record<string, LucideIcon>> = {
  ...Object.fromEntries(TOPIC_OF.flatMap(([topic, events]) => events.map((e) => [e, TOPIC_ICONS[topic]]))),
  [EventType.BILLING_RUN_FINISHED]: Settings,
  ...Object.fromEntries(PROBLEM_EVENTS.map((e) => [e, TriangleAlert])),
};

/** What to do about an entry, where there is something to do. */
const NEXT_STEPS: Partial<Record<string, { say?: string; href?: string; link?: string }>> = {
  [EventType.PLATFORM_PAYMENT_REJECTED]: {
    say: "The bank slip was real, but the platform did not accept it. The host cannot send the same slip again, so settle it by hand.",
    href: "/admin/billing/rejected",
    link: "Settle in Rejected payments",
  },
  [EventType.PLATFORM_PAYMENT_STOPPED]: {
    say: "The host sent a slip for Fixed Rate, but it was not checked and nothing was recorded. Once the reason is cleared they can send the same slip again, within 1 hour of the transfer.",
  },
  [EventType.BILLING_RETRY_EXHAUSTED]: { say: "The system has stopped trying. Check the wallet and adjust it by hand." },
  [EventType.BILLING_RUN_FAILED]: { say: "The run stopped before it finished, so some hosts may not have been billed." },
  [EventType.INVOICE_OVERDUE]: { href: "/admin/billing?status=overdue", link: "Open Billing" },
};

const exactTime = new Intl.DateTimeFormat("en-US", {
  timeZone: BILLING_TIME_ZONE,
  month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

/** "Today, December 26", "Thursday, December 24"; the year only when it is not this one. */
function dayLabel(day: string, today: string): string {
  const date = new Date(day);
  const fmt = (options: Intl.DateTimeFormatOptions) => date.toLocaleDateString("en-US", { timeZone: "UTC", ...options });
  const monthDay = fmt({ month: "long", day: "numeric", ...(day.slice(0, 4) !== today.slice(0, 4) && { year: "numeric" }) });
  const ago = (Date.parse(today) - Date.parse(day)) / 86_400_000;
  return `${ago === 0 ? "Today" : ago === 1 ? "Yesterday" : fmt({ weekday: "long" })}, ${monthDay}`;
}

const FOCUS = "focus:outline-none focus-visible:ring-2 focus-visible:ring-brand";
/** Every column on one line from xl, where the page is wide enough; two or three lines below that. */
const COLUMNS = "xl:grid-cols-[42px_16px_196px_minmax(0,1fr)_158px_118px_16px] xl:gap-x-3.5 xl:px-5";
const STEP_LINK = cn("inline-flex min-h-11 cursor-pointer items-center gap-0.5 rounded text-sm font-medium text-brand underline-offset-4 hover:underline md:min-h-9", FOCUS);
const PILL = "h-11 cursor-pointer rounded-full border-earth-500 bg-white px-5 text-earth-900 hover:bg-earth-50";

/** Opens a booking's story; absent when already in one. */
type OpenStory = ((bookingId: string) => void) | undefined;

function Entry({ log, onStory }: { log: LogRow; onStory: OpenStory }) {
  const { changes, facts } = logDetails(log);
  const { say, href, link } = NEXT_STEPS[log.event_type] ?? {};
  const rows = [
    ...facts,
    ...(log.ip_address ? [{ label: "IP address", value: log.ip_address }] : []),
    { label: "Time", value: exactTime.format(new Date(log.created_at)) },
  ];
  return (
    <div id={`log-${log.id}`} className="bg-earth-50 pr-4 pb-3.5 pl-[42px] text-sm text-earth-800 xl:pt-1 xl:pr-5 xl:pl-[106px]">
      {say && <p className="mb-2.5 max-w-[62ch]">{say}</p>}
      {changes.length > 0 && (
        <table className="mb-2.5 w-full xl:w-auto xl:min-w-[560px]">
          <thead>
            <tr className="text-left text-xs text-earth-600">
              {["Changed", "Before", "After"].map((h) => (
                <th key={h} scope="col" className="pr-3 pb-1 font-medium xl:pr-8">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {changes.map((c, i) => (
              <tr key={i} className="border-t border-earth-200 align-top">
                <td className="py-1.5 pr-3 text-earth-600 xl:w-[210px]">{c.label}</td>
                <td className="py-1.5 pr-3 break-words xl:pr-8">{c.was}</td>
                <td className="py-1.5 font-semibold break-words text-earth-900 xl:pr-8">{c.now}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <dl className="grid grid-cols-[minmax(0,132px)_minmax(0,1fr)] gap-x-3 gap-y-[5px] xl:grid-cols-[196px_minmax(0,1fr)] xl:gap-x-3.5">
        {rows.map((f, i) => (
          <div key={i} className="contents">
            <dt className="text-earth-600">{f.label}</dt>
            <dd className="min-w-0 wrap-anywhere">{f.value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-2 flex flex-wrap gap-x-5">
        {href && <Link href={href} className={STEP_LINK}>{link}<ChevronRight className="size-4" aria-hidden /></Link>}
        {log.booking_id && onStory && (
          <button type="button" onClick={() => onStory(log.booking_id!)} className={STEP_LINK}>
            Everything about this booking<ChevronRight className="size-4" aria-hidden />
          </button>
        )}
        {log.host_id && <Link href={`/admin/hosts/${log.host_id}`} className={STEP_LINK}>Open host<ChevronRight className="size-4" aria-hidden /></Link>}
      </div>
    </div>
  );
}

function Row({ log, open, onToggle, onStory }: { log: LogRow; open: boolean; onToggle: () => void; onStory: OpenStory }) {
  const problem = PROBLEM_EVENTS.includes(log.event_type);
  const quiet = QUIET.includes(log.event_type);
  const summary = logSummary(log);
  const Icon = ICONS[log.event_type] ?? ScrollText;
  return (
    <li>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={open ? `log-${log.id}` : undefined}
        className={cn(
          "grid w-full cursor-pointer grid-cols-[16px_minmax(0,1fr)_auto] gap-x-2.5 gap-y-px px-4 py-[11px] text-left text-sm text-earth-800 transition-colors hover:bg-earth-50 xl:min-h-11 xl:items-center xl:py-[9px]",
          COLUMNS, FOCUS, "focus-visible:ring-inset", open && "bg-earth-50",
        )}
      >
        <span className="col-start-3 row-start-1 text-xs leading-[21px] tabular-nums text-earth-600 xl:col-start-1 xl:text-sm">{fmtBangkokTime(log.created_at).slice(-5)}</span>
        <Icon className={cn("col-start-1 row-start-1 mt-[3px] size-4 xl:col-start-2 xl:mt-0", problem ? "text-red-700" : "text-earth-600")} aria-hidden />
        <span className={cn("col-start-2 row-start-1 xl:col-start-3", quiet ? "text-earth-700" : "font-semibold text-earth-900 xl:font-medium", problem && "text-red-700 xl:font-semibold")}>
          {logTitle(log)}
        </span>
        {summary && <span title={summary} className="col-span-2 col-start-2 row-start-2 wrap-anywhere xl:col-span-1 xl:col-start-4 xl:row-start-1 xl:truncate">{summary}</span>}
        <span className="col-start-2 row-start-3 text-xs leading-[1.6] text-earth-600 xl:col-start-5 xl:row-start-1 xl:truncate xl:text-sm xl:text-earth-800">
          {log.place}
          <span className="xl:hidden">{log.place && " · "}{log.done_by}</span>
        </span>
        <span className="hidden truncate xl:col-start-6 xl:row-start-1 xl:block">{log.done_by}</span>
        <ChevronRight className={cn("col-start-3 row-start-3 size-4 self-center justify-self-end text-earth-600 transition-transform motion-reduce:transition-none xl:col-start-7 xl:row-start-1", open && "rotate-90")} aria-hidden />
      </button>
      {open && <Entry log={log} onStory={onStory} />}
    </li>
  );
}

// ============================================================
// The filter fields
// ============================================================

const FIELD = "block min-w-0 text-xs font-medium text-earth-700 lg:w-[190px]";

function SelectField({ id, label, value, onChange, children }: { id: string; label: string; value: string; onChange: (v: string) => void; children: React.ReactNode }) {
  return (
    <div className={FIELD}>
      <label htmlFor={id}>{label}</label>
      <div className="relative mt-1">
        <select
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={cn("h-11 w-full cursor-pointer appearance-none truncate rounded-md border border-input bg-white pr-8 pl-2.5 text-base font-normal text-earth-900 md:h-9 md:text-sm", FOCUS)}
        >
          {children}
        </select>
        <ChevronDown className="pointer-events-none absolute top-1/2 right-2 size-4 -translate-y-1/2 text-earth-600" aria-hidden />
      </div>
    </div>
  );
}

/** Keeps what is being typed: a year half typed ("0202") is a valid date, and must not filter or reset the field. */
function DayField({ value, today, onChange }: { value: string; today: string; onChange: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setDraft(value);
  }
  return (
    <div className={FIELD}>
      <label htmlFor="log-until">This day and older</label>
      <Input
        id="log-until"
        type="date"
        max={today}
        value={draft}
        onChange={(e) => {
          const day = e.target.value;
          setDraft(day);
          if (day === "" || (day >= "2020" && day <= today)) onChange(day);
        }}
        className="mt-1 h-11 bg-white px-2.5 font-normal text-earth-900 md:h-9"
      />
    </div>
  );
}

type HostOption = { id: string; name: string; homestay: { name: string } | null };

function FilterFields({ filters, open, hostName, today }: { filters: Filters; open: boolean; hostName: string; today: string }) {
  const [hosts, setHosts] = useState<HostOption[]>([]);
  useEffect(() => {
    // Without the list, the host picker still offers the host already chosen.
    fetch("/api/admin/hosts?limit=100")
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((res: { data: HostOption[] }) => setHosts(res.data))
      .catch(() => {});
  }, []);

  const set = (patch: Partial<Filters>) => go({ ...filters, ...patch });
  const offered = filters.topic ? topicEvents(filters.topic as LogTopic) : EVENTS;

  return (
    <div className={cn("mt-3 grid-cols-2 gap-3 rounded-xl border border-earth-100 bg-white p-3.5 md:mt-3.5 md:grid md:border-0 md:bg-transparent md:p-0 lg:flex lg:items-end", open ? "grid" : "hidden")}>
      <SelectField id="log-event" label="Event" value={filters.event_type} onChange={(event_type) => set({ event_type })}>
        <option value="">All events</option>
        {TOPIC_OF.map(([topic, events]) => {
          const shown = events.filter((e) => offered.includes(e));
          return shown.length > 0 && (
            <optgroup key={topic} label={TOPICS.find((t) => t.key === topic)!.label}>
              {shown.map((e) => <option key={e} value={e}>{eventLabel(e)}</option>)}
            </optgroup>
          );
        })}
      </SelectField>
      <SelectField id="log-host" label="Host" value={filters.host_id} onChange={(host_id) => set({ host_id })}>
        <option value="">All hosts</option>
        {filters.host_id && !hosts.some((h) => h.id === filters.host_id) && <option value={filters.host_id}>{hostName}</option>}
        {hosts.map((h) => <option key={h.id} value={h.id}>{h.homestay ? `${h.name} · ${h.homestay.name}` : h.name}</option>)}
      </SelectField>
      <SelectField id="log-actor" label="Done by" value={filters.actor_type} onChange={(actor_type) => set({ actor_type })}>
        <option value="">Anyone</option>
        {Object.entries(ACTORS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
      </SelectField>
      <DayField value={filters.until} today={today} onChange={(until) => set({ until })} />
      {activeCount(filters) > 0 && (
        <button
          type="button"
          onClick={() => {
            go({ ...NO_FILTERS, topic: filters.topic });
            document.getElementById("log-event")?.focus(); // this button is about to go
          }}
          className={cn(STEP_LINK, "col-span-2 justify-self-start px-1")}
        >
          Clear filters
        </button>
      )}
    </div>
  );
}

const activeCount = (f: Filters) => [f.event_type, f.host_id, f.actor_type, f.until].filter(Boolean).length;

// ============================================================
// The page
// ============================================================

export default function AdminLogsPage() {
  const filters = readFilters(useSearchParams());
  const query = apiQuery(filters);
  const [attempt, setAttempt] = useState(0);
  const key = `${query}#${attempt}`;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    const abort = new AbortController();
    fetchLogs(query, abort.signal)
      .then((res) => {
        if (!abort.signal.aborted) setLoaded(res ? { key, ...res } : { key, failed: true });
      })
      .catch(() => {
        if (!abort.signal.aborted) setLoaded({ key, failed: true });
      });
    return () => abort.abort();
  }, [query, key]);

  const now = loaded?.key === key ? loaded : null;
  const logs = now && !now.failed ? now : null;
  const story = filters.booking_id !== "";
  const count = activeCount(filters);
  const today = billingTodayStr();

  const loadMore = async () => {
    if (!logs?.nextCursor) return;
    setLoadingMore(true);
    try {
      const more = new URLSearchParams(query);
      more.set("before", logs.nextCursor);
      const res = await fetchLogs(more.toString());
      // The rows already shown stay, whatever happens to the older ones.
      if (!res) toast.error(actionFailed("load older logs"));
      else setLoaded((prev) => (prev?.key === key && !prev.failed ? { ...prev, data: [...prev.data, ...res.data], nextCursor: res.nextCursor } : prev));
    } catch {
      toast.error(NETWORK_ERROR);
    } finally {
      setLoadingMore(false);
    }
  };

  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  // A step into the booking, so Back returns to this list.
  const openStory: OpenStory = story ? undefined : (booking_id) => go({ ...filters, booking_id }, "push");

  const days = new Map<string, LogRow[]>();
  for (const log of logs?.data ?? []) {
    const day = billingTodayStr(new Date(log.created_at));
    days.set(day, [...(days.get(day) ?? []), log]);
  }

  return (
    <div>
      <PageHeader
        title="Logs"
        subtitle="Newest first, Bangkok time"
        className="mb-4 flex-nowrap items-center md:mb-5"
        actions={
          !story && (
            <Button
              variant="outline"
              onClick={() => setShowFilters(!showFilters)}
              aria-expanded={showFilters}
              className={cn(PILL, "gap-2 px-3.5 md:hidden")}
            >
              <ListFilter className="size-4 text-earth-600" aria-hidden />
              Filters
              {count > 0 && <span className="rounded-full bg-brand px-[7px] text-xs leading-5 font-semibold text-white">{count}</span>}
            </Button>
          )
        }
      />

      {story ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-earth-200 bg-brand-50 py-1 pr-1 pl-4 text-sm text-earth-900 md:py-0">
          <p>{logs?.booking?.guest ? <>Everything about the booking of <b className="font-semibold">{logs.booking.guest}</b></> : "Everything about this booking"}</p>
          {/* Focused because the link that opened this is gone from the page. */}
          <button type="button" autoFocus onClick={() => go({ ...filters, booking_id: "" })} className={cn(STEP_LINK, "gap-1.5 px-3 whitespace-nowrap md:min-h-11")}>
            <X className="size-4" aria-hidden />
            Show all logs
          </button>
        </div>
      ) : (
        <>
          <div role="group" aria-label="Topic" className="flex gap-1.5 py-0.5 max-sm:-mx-4 max-sm:overflow-x-auto max-sm:px-4 max-sm:[scrollbar-width:none] md:gap-2">
            {[{ key: "", label: "All" }, ...TOPICS].map((t) => (
              <button
                key={t.key}
                type="button"
                aria-pressed={filters.topic === t.key}
                // The chosen event may not belong to the new topic.
                onClick={() => go({ ...filters, topic: t.key, event_type: "" })}
                className={cn(
                  "h-11 shrink-0 cursor-pointer rounded-full border px-3 text-sm font-medium transition-colors focus-visible:ring-offset-1 md:h-9 md:px-3.5",
                  FOCUS,
                  filters.topic === t.key ? "border-brand bg-brand text-white" : "border-earth-200 bg-white text-earth-700 hover:border-earth-500",
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
          <FilterFields filters={filters} open={showFilters} hostName={logs?.host?.name ?? (logs ? "Unknown host" : "…")} today={today} />
        </>
      )}

      <div className="mt-4">
        {!now ? (
          <Card className={TABLE_CARD} aria-busy="true" aria-label="Loading logs">
            <div className="divide-y divide-earth-100">
              {[1, 2, 3, 4, 5, 6, 7].map((i) => (
                <div key={i} className="space-y-2 px-4 py-3.5">
                  <div className="skeleton-warm h-3 w-full" />
                  <div className="skeleton-warm h-3 w-3/5" />
                </div>
              ))}
            </div>
          </Card>
        ) : now.failed ? (
          <LoadError what="logs" onRetry={() => setAttempt(attempt + 1)} />
        ) : now.data.length === 0 ? (
          <EmptyState
            title="No logs found"
            description={count > 0 || filters.topic || story ? "Nothing matches these filters." : "Platform activity will be recorded here as it happens."}
            action={
              (count > 0 || filters.topic || story) && (
                <Button variant="outline" className={PILL} onClick={() => go(NO_FILTERS)}>Clear filters</Button>
              )
            }
          />
        ) : (
          <>
            <Card className={TABLE_CARD}>
              <div aria-hidden className={cn("hidden border-b border-earth-200 py-[9px] text-xs font-medium text-earth-600 xl:grid", COLUMNS)}>
                <span>Time</span>
                <span className="col-start-3">What happened</span>
                <span>Details</span>
                <span>Homestay or host</span>
                <span>Done by</span>
              </div>
              {[...days].map(([day, rows], i) => (
                <section key={day}>
                  <h2 className={cn("border-b border-earth-100 bg-earth-50 px-4 py-[7px] text-xs leading-[1.6] font-semibold text-earth-700 xl:px-5 xl:py-1.5", i > 0 && "border-t border-t-earth-200")}>
                    {dayLabel(day, today)}
                  </h2>
                  <ul className="divide-y divide-earth-100">
                    {rows.map((log) => <Row key={log.id} log={log} open={open.has(log.id)} onToggle={() => toggle(log.id)} onStory={openStory} />)}
                  </ul>
                </section>
              ))}
            </Card>
            {now.nextCursor && (
              <div className="mt-4 flex justify-center">
                <Button variant="outline" className={PILL} onClick={loadMore} disabled={loadingMore}>
                  {loadingMore && <Loader2 className="size-4 animate-spin" aria-hidden />}
                  Show older
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
