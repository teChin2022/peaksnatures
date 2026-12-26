"use client";

import { useState, useEffect, type ReactNode } from "react";
import Link from "next/link";
import { useTranslations, useLocale } from "next-intl";
import { format, startOfMonth, subMonths } from "date-fns";
import { ChevronDown, ChevronRight, Inbox, LogIn, LogOut, Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { fmtTHB } from "@/lib/format-currency";
import { fmtDate, fmtDateStr, fmtStay } from "@/lib/format-date";
import { getProvinceLabel } from "@/lib/provinces";
import { todayWork } from "@/lib/today-work";
import { OTHERS, byProvince, bySource, monthFigures, revenueByMonth, topHouses, type OverviewBooking, type Ranked } from "@/lib/host-overview";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { SetupProfileModal } from "@/components/setup-profile-modal";
import { QuickBookingDialog } from "@/components/dashboard/quick-booking-dialog";
import { DemandPanel } from "@/components/dashboard/demand-panel";
import { ErrorView } from "@/components/error-view";
import { MonthBarChart } from "@/components/month-bar-chart";
import { StatusBadge } from "@/components/admin/status-badge";
import type { BookingStatus } from "@/types/database";

interface HostProfile {
  id: string;
  /** "staff" for a staff login (migration 081): the setup popup is the owner's to fill in. */
  role: "owner" | "staff";
  hasPhone: boolean;
  hasPromptpay: boolean;
  hasPinSet: boolean;
}

interface GuestRow {
  id: string;
  guest_name: string;
  status: BookingStatus;
  check_in: string;
  check_out: string;
  num_guests: number;
  room_id: string | null;
}

type RecentRow = Omit<GuestRow, "num_guests"> & { total_price: number };
type House = { id: string; name: string; quantity: number; price_per_night: number; max_guests: number; is_active: boolean };

interface Overview {
  now: Date;
  homestay: { id: string; name: string };
  houses: House[];
  /** Check-ins from this month and the 11 before it, plus any ahead. */
  bookings: OverviewBooking[];
  /** Bookings to confirm and date changes to answer, soonest first; the count is all of them. */
  waiting: { count: number; rows: (GuestRow & { dateChange?: boolean })[] };
  today: { checkins: GuestRow[]; checkouts: GuestRow[] };
  recent: RecentRow[];
}

/** Names under each of today's headings; the heading's count and link cover the rest. */
const MAX_ROWS = 5;

const CARD = "overflow-hidden rounded-[18px] border border-earth-200 bg-white";
const H2 = "text-base font-semibold text-earth-900";
const EMPTY = "px-4 py-7 text-center text-sm text-earth-600";
const ROW_LINK =
  "transition-colors hover:bg-earth-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand";

const STATUS_KEYS = {
  pending: "statusPending",
  verified: "statusVerified",
  confirmed: "statusConfirmed",
  rejected: "statusRejected",
  cancelled: "statusCancelled",
  completed: "statusCompleted",
} as const satisfies Record<BookingStatus, string>;

const SOURCE_KEYS = {
  direct: "sourceWeb",
  "booking.com": "sourceBookingCom",
  booking_com: "sourceBookingCom",
  agoda: "sourceAgoda",
  airbnb: "sourceAirbnb",
  "trip.com": "sourceTripCom",
  trip_com: "sourceTripCom",
  "walk-in": "sourceWalkIn",
  walk_in: "sourceWalkIn",
  phone: "sourcePhone",
  other: "sourceOther",
} as const;

/** One of today's three lists: how many, who they are, and where to deal with them. */
function TodayGroup({ href, label, icon, count, rows, empty, urgent }: {
  href: string;
  label: string;
  icon: ReactNode;
  count: number;
  rows: { id: string; name: string; aside?: string; detail: string }[];
  empty: string;
  urgent?: boolean;
}) {
  const t = useTranslations("dashboard");
  return (
    <div>
      <Link
        href={href}
        className={cn(
          "flex min-h-12 items-center gap-2 pr-3 pl-4 text-sm font-semibold underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand md:min-h-[52px] md:pl-5",
          count === 0 ? "font-medium text-earth-600" : urgent ? "bg-amber-50 text-amber-800" : "text-earth-900",
        )}
      >
        <span className={cn("[&_svg]:h-[18px] [&_svg]:w-[18px]", !(urgent && count > 0) && "text-earth-600")} aria-hidden>{icon}</span>
        {label}
        <span className={cn("ml-auto text-xl leading-none tabular-nums", count === 0 ? "font-medium" : "font-semibold")}>{count}</span>
        <ChevronRight className={cn("h-4 w-4", !(urgent && count > 0) && "text-earth-600")} aria-hidden />
      </Link>
      {rows.length === 0 ? (
        <p className="border-t border-earth-100 px-5 py-[18px] text-sm text-earth-600 max-md:hidden">{empty}</p>
      ) : (
        <ul>
          {rows.map((r) => (
            <li key={r.id} className="border-t border-earth-100">
              <Link href={`/dashboard/bookings?booking=${r.id}`} className={cn(ROW_LINK, "block px-4 py-[9px] text-sm md:px-5 md:py-2.5")}>
                <span className="flex justify-between gap-2 font-medium text-earth-900">
                  <span className="min-w-0 break-words">{r.name}</span>
                  {r.aside && <span className="shrink-0 text-xs leading-[21px] font-normal whitespace-nowrap text-earth-600">{r.aside}</span>}
                </span>
                <span className="block truncate text-xs text-earth-600">{r.detail}</span>
              </Link>
            </li>
          ))}
          {count > rows.length && (
            <li className="border-t border-earth-100">
              <Link href={href} className={cn(ROW_LINK, "flex min-h-11 items-center px-4 text-sm font-medium text-brand md:px-5")}>
                {t("moreRows", { count: count - rows.length })}
              </Link>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

/** Horizontal bars, longest first. The label sits above the bar until there is room beside it. */
function RankedBars({ title, hint, rows, share }: { title: string; hint: string; rows: Ranked[]; share?: boolean }) {
  const t = useTranslations("dashboard");
  const total = rows.reduce((sum, r) => sum + r.value, 0);
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="p-4 md:p-5">
      <h3 className="text-sm font-semibold text-earth-900">{title}</h3>
      <p className="text-xs text-earth-600">{hint}</p>
      {rows.length === 0 && <p className={EMPTY}>{t("noChartData")}</p>}
      {rows.map((r, i) => (
        // Two houses can share a name.
        <div key={i} className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 text-xs xl:grid-cols-[104px_minmax(0,1fr)_36px]">
          <span className="break-words text-earth-700">{r.name}</span>
          <span className="text-right font-medium tabular-nums text-earth-900 xl:col-start-3">
            {share ? `${Math.round((r.value / total) * 100)}%` : r.value.toLocaleString()}
          </span>
          <div className="col-span-full h-2.5 xl:col-span-1 xl:col-start-2 xl:row-start-1">
            <div className="h-full min-w-0.5 rounded-r bg-brand" style={{ width: `${(r.value / max) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Analysis waits behind one tap on phones, so today and this month stay a short read. */
function PhoneFold({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <section aria-label={label}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-[52px] w-full cursor-pointer items-center justify-between rounded-[18px] border border-earth-200 bg-white px-4 text-sm font-semibold text-earth-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand md:hidden"
      >
        {label}
        <ChevronDown className={cn("h-4 w-4 text-earth-600 transition-transform duration-200 motion-reduce:transition-none", open && "rotate-180")} aria-hidden />
      </button>
      <div id={id} className={cn("max-md:mt-3", !open && "max-md:hidden")}>{children}</div>
    </section>
  );
}

export default function DashboardPage() {
  const t = useTranslations("dashboard");
  const te = useTranslations("errorPage");
  const [hostProfile, setHostProfile] = useState<HostProfile | null>(null);
  const [data, setData] = useState<Overview | null>(null);
  // Failures used to look like data: an endless skeleton, or a dashboard of zeros.
  const [loadError, setLoadError] = useState(false);
  const [noHomestay, setNoHomestay] = useState(false);
  // Bumped after a recorded booking: refetch without a reload, so its toast stays.
  const [reloadKey, setReloadKey] = useState(0);
  const [quickBookingOpen, setQuickBookingOpen] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    const { signal } = ctrl;

    const fetchData = async () => {
      const supabase = createClient();
      // The profile route checks the session itself, so it need not wait for getUser().
      const [{ data: { user } }, profileRes] = await Promise.all([
        supabase.auth.getUser(),
        fetch("/api/host/profile", { signal }),
      ]);
      if (signal.aborted || !user) return;
      const profile = profileRes.ok ? await profileRes.json() : null;
      if (signal.aborted) return;
      if (!profile) { setLoadError(true); return; }

      setHostProfile({
        id: profile.id,
        role: profile.role === "staff" ? "staff" : "owner",
        hasPhone: profile.hasPhone,
        hasPromptpay: profile.hasPromptpay,
        hasPinSet: profile.hasPinSet,
      });

      const { data: homestayRow, error: homestayError } = await supabase
        .from("homestays")
        .select("id, name")
        .eq("host_id", profile.id)
        .limit(1)
        .maybeSingle();
      if (signal.aborted) return;
      if (homestayError) { setLoadError(true); return; }
      const homestay = homestayRow as { id: string; name: string } | null;
      if (!homestay) { setNoHomestay(true); return; }

      const now = new Date();
      const today = format(now, "yyyy-MM-dd");
      // Stats cover check-ins from this month and the 11 before it, plus any ahead (owner, 2026-11-20).
      // Unbounded, the read grew with every booking and stopped at Supabase's 1000-row cap;
      // newest first, so a cap still hit drops the oldest months, not this one.
      const statsSince = format(startOfMonth(subMonths(now, 11)), "yyyy-MM-dd");
      const guestColumns = "id, guest_name, status, check_in, check_out, num_guests, room_id";

      const [rooms, stats, todayRows, recent, pending, dateChanges] = await Promise.all([
        // Closed houses too: their bookings still need a name.
        supabase.from("rooms").select("id, name, quantity, price_per_night, max_guests, is_active").eq("homestay_id", homestay.id),
        supabase.from("bookings").select("status, total_price, guest_province, check_in, check_out, room_id, booking_source").eq("homestay_id", homestay.id).gte("check_in", statsSince).order("check_in", { ascending: false }),
        supabase
          .from("bookings")
          .select(guestColumns)
          .eq("homestay_id", homestay.id)
          .in("status", ["confirmed", "completed"])
          .or(`check_in.eq.${today},check_out.eq.${today}`)
          .order("guest_name"),
        supabase.from("bookings").select("id, guest_name, status, total_price, check_in, check_out, room_id").eq("homestay_id", homestay.id).order("created_at", { ascending: false }).limit(5),
        // Needs action matches the bookings page's Pending tab at any date, so it is counted, not windowed.
        supabase
          .from("bookings")
          .select(guestColumns, { count: "exact" })
          .eq("homestay_id", homestay.id)
          .in("status", ["pending", "verified"])
          .order("check_in")
          .limit(MAX_ROWS),
        // Guests waiting on a date change, as the Pending tab counts them: requests on
        // bookings that are not already counted above.
        supabase
          .from("date_change_requests")
          .select(`id, bookings!inner(homestay_id, ${guestColumns})`, { count: "exact" })
          .eq("bookings.homestay_id", homestay.id)
          .eq("status", "pending")
          .not("bookings.status", "in", '("pending","verified")')
          .order("created_at")
          .limit(MAX_ROWS),
      ]);
      if (signal.aborted) return;
      if ([rooms, stats, todayRows, recent, pending, dateChanges].some((r) => r.error)) { setLoadError(true); return; }

      const changes = (dateChanges.data as unknown as { bookings: GuestRow }[] | null) ?? [];
      setData({
        now,
        homestay,
        houses: (rooms.data as House[] | null) ?? [],
        bookings: (stats.data as OverviewBooking[] | null) ?? [],
        waiting: {
          count: (pending.count ?? 0) + (dateChanges.count ?? 0),
          rows: [...((pending.data as GuestRow[] | null) ?? []), ...changes.map((c) => ({ ...c.bookings, dateChange: true }))]
            .sort((a, b) => a.check_in.localeCompare(b.check_in))
            .slice(0, MAX_ROWS),
        },
        today: todayWork((todayRows.data as GuestRow[] | null) ?? [], today),
        recent: (recent.data as RecentRow[] | null) ?? [],
      });
    };

    fetchData().catch((e: unknown) => {
      if ((e as Error)?.name !== "AbortError") setLoadError(true);
    });

    return () => ctrl.abort();
  }, [reloadKey]);

  const content = () => {
    if (loadError) {
      return (
        <ErrorView
          title={te("title")}
          description={te("description")}
          retryLabel={te("retry")}
          onRetry={() => window.location.reload()}
          backHref="/dashboard/bookings"
          backLabel={t("viewAllBookings")}
        />
      );
    }
    if (noHomestay) {
      return (
        <div className="flex min-h-[60vh] flex-col items-center justify-center px-4 text-center">
          <h1 className="text-xl font-bold text-earth-900">{t("noHomestayTitle")}</h1>
          <p className="mt-2 max-w-md text-sm text-earth-700">{t("noHomestayDesc")}</p>
          <Link
            href="/dashboard/homestay"
            className="mt-6 inline-flex h-11 items-center justify-center rounded-full bg-brand px-6 text-sm font-semibold text-white hover:bg-brand-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
          >
            {t("noHomestayCta")}
          </Link>
        </div>
      );
    }
    if (!data) {
      return (
        <div className="space-y-6 md:space-y-7">
          <div className="space-y-2">
            <Skeleton className="h-7 w-48" />
            <Skeleton className="h-4 w-40" />
          </div>
          <Skeleton className="h-52 w-full rounded-[18px]" />
          <div className="grid gap-6 md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
            <Skeleton className="h-80 w-full rounded-[18px]" />
            <Skeleton className="h-80 w-full rounded-[18px]" />
          </div>
        </div>
      );
    }
    return <OverviewContent data={data} onRecordBooking={() => setQuickBookingOpen(true)} />;
  };

  const openHouses = data?.houses.filter((h) => h.is_active) ?? [];
  return (
    <div>
      {hostProfile?.role === "owner" && (!hostProfile.hasPhone || !hostProfile.hasPromptpay || !hostProfile.hasPinSet) && (
        <SetupProfileModal
          hasPhone={hostProfile.hasPhone}
          hasPromptpay={hostProfile.hasPromptpay}
          hasPinSet={hostProfile.hasPinSet}
          onComplete={() => {
            setHostProfile((prev) =>
              prev ? { ...prev, hasPhone: true, hasPromptpay: true, hasPinSet: true } : prev
            );
          }}
        />
      )}
      {data && !loadError && (
        <QuickBookingDialog
          open={quickBookingOpen}
          onOpenChange={setQuickBookingOpen}
          homestayId={data.homestay.id}
          rooms={openHouses}
          onSuccess={() => setReloadKey((k) => k + 1)}
        />
      )}
      {content()}
    </div>
  );
}

function OverviewContent({ data, onRecordBooking }: { data: Overview; onRecordBooking: () => void }) {
  const t = useTranslations("dashboard");
  const locale = useLocale();
  const { now, homestay, houses, bookings, waiting, today, recent } = data;

  const houseName = (id: string | null) => houses.find((h) => h.id === id)?.name;
  const line = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(" · ");
  const nights = (b: GuestRow) => Math.round((Date.parse(b.check_out) - Date.parse(b.check_in)) / 86_400_000);
  const openHouses = houses.filter((h) => h.is_active);

  const noBookings = bookings.length === 0;
  const units = openHouses.reduce((sum, h) => sum + h.quantity, 0);
  const current = monthFigures(bookings, units, now);
  const previous = monthFigures(bookings, units, subMonths(now, 1));
  // A dash, not a zero, where there is nothing to work a figure out from.
  const figure = (n: number | null, show: (n: number) => string) => (noBookings || n === null ? "–" : show(n));
  const count = (n: number) => n.toLocaleString();
  const percent = (n: number) => `${n}%`;
  const figures: [string, keyof typeof current, (n: number) => string][] = [
    [t("bookingsCount"), "bookings", count],
    [t("occupancyRate"), "occupancyPct", percent],
    [t("adr"), "adr", fmtTHB],
    [t("revpar"), "revpar", fmtTHB],
    [t("cancellations"), "cancelled", count],
    [t("directBookingPct"), "directPct", percent],
  ];

  const sourceName = (source: string) => (source in SOURCE_KEYS ? t(SOURCE_KEYS[source as keyof typeof SOURCE_KEYS]) : source);

  return (
    <div className="space-y-6 md:space-y-7">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl leading-[1.35] font-bold break-words text-earth-900">{homestay.name}</h1>
          <p className="text-sm text-earth-600">{fmtDate(now, locale === "th" ? "วันEEEEที่ d MMMM" : "EEEE, d MMMM", locale)}</p>
        </div>
        {openHouses.length > 0 && (
          <Button className="h-11 shrink-0 rounded-full bg-brand px-[18px] text-white hover:bg-brand-hover md:h-10" onClick={onRecordBooking}>
            <Plus className="h-4 w-4" aria-hidden />
            {t("quickBooking")}
          </Button>
        )}
      </div>

      {/* What needs the host now, before any figure (owner, 2026-11-17). */}
      <section aria-labelledby="today-work">
        <h2 id="today-work" className={cn(H2, "mb-2.5")}>{t("todayWork")}</h2>
        <div className={cn(CARD, "grid divide-y divide-earth-200 md:grid-cols-3 md:divide-x md:divide-y-0")}>
          <TodayGroup
            href="/dashboard/bookings?tab=pending"
            label={t("needsAction")}
            icon={<Inbox />}
            count={waiting.count}
            empty={t("noNeedsAction")}
            urgent
            rows={waiting.rows.map((b) => ({
              id: b.id,
              name: b.guest_name,
              aside: fmtStay(b.check_in, b.check_out, locale),
              detail: line(houseName(b.room_id), b.dateChange ? t("askedDateChange") : t(STATUS_KEYS[b.status])),
            }))}
          />
          <TodayGroup
            href="/dashboard/checkins"
            label={t("checkinsToday")}
            icon={<LogIn />}
            count={today.checkins.length}
            empty={t("noCheckinsToday")}
            rows={today.checkins.slice(0, MAX_ROWS).map((b) => ({
              id: b.id,
              name: b.guest_name,
              aside: t("peopleCount", { count: b.num_guests }),
              detail: line(houseName(b.room_id), t("nightsCount", { count: nights(b) })),
            }))}
          />
          <TodayGroup
            href="/dashboard/checkins#checkouts"
            label={t("checkoutsToday")}
            icon={<LogOut />}
            count={today.checkouts.length}
            empty={t("noCheckoutsToday")}
            rows={today.checkouts.slice(0, MAX_ROWS).map((b) => ({ id: b.id, name: b.guest_name, detail: line(houseName(b.room_id)) }))}
          />
        </div>
      </section>

      <div className="grid gap-6 md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <section aria-labelledby="this-month" className="flex flex-col">
          <h2 id="this-month" className={cn(H2, "mb-2.5")}>{t("monthHeading", { month: fmtDate(now, "LLLL", locale) })}</h2>
          <div className={cn(CARD, "flex-1 tabular-nums")}>
            <div className="border-b border-earth-200 px-4 pt-4 pb-[18px] md:px-5 md:pt-[18px] md:pb-5">
              <p className="text-sm text-earth-700">{t("revenueThisMonth")}</p>
              <p className="mt-0.5 text-[32px] leading-[1.25] font-semibold text-earth-900">{fmtTHB(current.revenue)}</p>
              <p className="text-xs text-earth-600">{t("lastMonth", { value: figure(previous.revenue, fmtTHB) })}</p>
            </div>
            <dl className="grid grid-cols-2">
              {figures.map(([label, key, show], i) => (
                <div key={key} className={cn("border-earth-100 px-4 py-3 md:px-5 md:py-[13px]", i % 2 === 1 && "border-l", i >= 2 && "border-t")}>
                  <dt className="text-xs text-earth-700">{label}</dt>
                  <dd className="text-lg leading-[1.45] font-semibold text-earth-900">{figure(current[key], show)}</dd>
                  <dd className="text-xs text-earth-600">{t("lastMonth", { value: figure(previous[key], show) })}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section aria-labelledby="recent-bookings" className="flex flex-col">
          <div className="mb-2.5 flex items-center justify-between gap-3">
            <h2 id="recent-bookings" className={H2}>{t("recentBookings")}</h2>
            {recent.length > 0 && (
              <Link
                href="/dashboard/bookings"
                className="-my-2.5 inline-flex min-h-11 items-center gap-0.5 rounded-sm text-sm font-medium text-brand underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              >
                {t("viewAllBookings")}
                <ChevronRight className="h-4 w-4" aria-hidden />
              </Link>
            )}
          </div>
          <div className={cn(CARD, "grid flex-1")}>
            {recent.length === 0 ? (
              <p className={cn(EMPTY, "self-center")}>{t("noRecentBookings")}</p>
            ) : (
              <ul className="grid auto-rows-fr divide-y divide-earth-100">
                {recent.map((b) => (
                  <li key={b.id}>
                    <Link
                      href={`/dashboard/bookings?booking=${b.id}`}
                      className={cn(ROW_LINK, "grid h-full grid-cols-[minmax(0,1fr)_auto] content-center items-center gap-x-3 px-4 py-[11px] text-sm md:px-5 md:py-2.5")}
                    >
                      <span className="truncate font-medium text-earth-900">{b.guest_name}</span>
                      <span className="text-right font-medium tabular-nums text-earth-900">{fmtTHB(b.total_price)}</span>
                      <span className="truncate text-xs text-earth-600">{line(houseName(b.room_id), fmtStay(b.check_in, b.check_out, locale))}</span>
                      <span className="text-right"><StatusBadge status={b.status} label={t(STATUS_KEYS[b.status])} /></span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>

      <div className="space-y-3 md:space-y-7">
        <PhoneFold id="last-12-months" label={t("last12Months")}>
          <h2 className={cn(H2, "mb-2.5 max-md:hidden")}>{t("last12Months")}</h2>
          <div className={CARD}>
            {noBookings ? (
              <p className={EMPTY}>{t("noChartData")}</p>
            ) : (
              <>
                <div className="border-b border-earth-200 p-4 md:p-5">
                  <h3 className="text-sm font-semibold text-earth-900">{t("revenueChart")}</h3>
                  <p className="text-xs text-earth-600">{t("revenueChartDesc")}</p>
                  <MonthBarChart
                    label={t("revenueChartKeys")}
                    months={revenueByMonth(bookings, now).map((m) => ({
                      key: m.month,
                      short: fmtDateStr(`${m.month}-01`, "LLL", locale),
                      full: fmtDateStr(`${m.month}-01`, "LLL yyyy", locale),
                      value: m.revenue,
                    }))}
                    formatTick={(v) => `฿${v >= 1000 ? `${v / 1000}k` : v}`}
                    axisWidth={48}
                    roundTop
                    className="mt-4 h-[190px] md:h-[220px]"
                    barClassName="max-w-9"
                    thinLabels="max-md:hidden"
                  />
                </div>
                <div className="grid divide-y divide-earth-200 md:grid-cols-3 md:divide-x md:divide-y-0">
                  <RankedBars
                    title={t("byHouse")}
                    hint={t("byHouseDesc")}
                    rows={topHouses(bookings).map((r) => ({ ...r, name: houseName(r.name) ?? t("sourceOther") }))}
                  />
                  <RankedBars
                    title={t("bookingSourcePerformance")}
                    hint={t("bookingSourceDesc")}
                    rows={bySource(bookings).map((r) => ({ ...r, name: sourceName(r.name) }))}
                    share
                  />
                  <RankedBars
                    title={t("guestProvinceDistribution")}
                    hint={t("guestProvinceDesc")}
                    rows={byProvince(bookings).map((r) => ({ ...r, name: r.name === OTHERS ? t("sourceOther") : getProvinceLabel(r.name, locale) }))}
                    share
                  />
                </div>
              </>
            )}
          </div>
        </PhoneFold>
        <PhoneFold id="guest-demand" label={t("demandTitle")}>
          <DemandPanel endpoint="/api/host/demand" />
        </PhoneFold>
      </div>
    </div>
  );
}
