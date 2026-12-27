"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { BedDouble, ChevronLeft, ChevronRight, Phone, Plus, X } from "lucide-react";
import { parseISO } from "date-fns";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { billingTodayStr } from "@/lib/billing-dates";
import { cartMoney, groupIntoCarts, mergeById } from "@/lib/booking-carts";
import { buildAvailabilityLookup } from "@/lib/booking-dates";
import { PENDING_STATUSES } from "@/lib/booking-filters";
import { fmtTHB } from "@/lib/format-currency";
import { fmtDateStr, fmtStay } from "@/lib/format-date";
import { StatusBadge } from "@/components/admin/status-badge";
import { AskDialog, CARD, INPUT, LABEL, PILL_BUTTON, PRIMARY } from "@/components/dashboard/edit-panel";
import { QuickBookingDialog } from "@/components/dashboard/quick-booking-dialog";
import { ErrorView } from "@/components/error-view";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverAnchor } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { BookingTypeTag } from "../bookings/booking-type-tag";
import { STATUS_LABEL, cartId, stayText, type BookingRow } from "../bookings/bookings";
import { HouseRow, TONE, nightId, stayId, type StayTone } from "./house-row";
import { ICON_BUTTON, MonthPanel, MonthTrigger } from "./month-picker";
import {
  blockRuns, covers, dayAfter, endWhenLeft, freeLine, monthSpan, nightCount, nightState, nightsOf, overlaps, pickNight, stayLines,
  type BlockRun, type BlockedDate, type Span,
} from "./timeline";

const STAY_COLUMNS =
  "id, group_id, room_id, guest_name, guest_phone, check_in, check_out, num_guests, total_price, discount_amount, amount_paid, payment_type, status, checked_in_at, checked_out_at, booking_source, easyslip_verified, payment_slip_hash, payment_slip_url";

type Stay = Pick<
  BookingRow,
  | "id" | "group_id" | "room_id" | "guest_name" | "guest_phone" | "check_in" | "check_out" | "num_guests" | "total_price" | "discount_amount" | "amount_paid"
  | "payment_type" | "status" | "checked_in_at" | "checked_out_at" | "booking_source" | "easyslip_verified" | "payment_slip_hash" | "payment_slip_url"
>;

interface Room {
  id: string;
  name: string;
  price_per_night: number;
  max_guests: number;
  quantity: number | null;
  is_active: boolean;
}

const spanOf = (stay: Stay): Span => ({ from: stay.check_in, to: stay.check_out });

/** The bookings that keep a house in these nights, each with the other houses of its cart: a cart's money is one sum. */
async function readStays(homestayId: string, { from, to }: Span): Promise<Stay[]> {
  const supabase = createClient();
  const live = () => supabase.from("bookings").select(STAY_COLUMNS).eq("homestay_id", homestayId).not("status", "in", '("cancelled","rejected")');
  const { data, error } = await live().lt("check_in", to).gt("check_out", from).order("check_in", { ascending: true });
  if (error) throw error;
  const stays = (data as unknown as Stay[]) ?? [];
  const carts = [...new Set(stays.flatMap((s) => s.group_id ?? []))];
  if (carts.length === 0) return stays.map(endWhenLeft);
  const rest = await live().in("group_id", carts);
  if (rest.error) throw rest.error;
  return mergeById(stays, (rest.data as unknown as Stay[]) ?? []).map(endWhenLeft);
}

/** The stays of a span, kept while the next span loads: `nights` says which ones they are. */
function useStays(homestayId: string | null, from: string, to: string, version: number) {
  const [read, setRead] = useState<{ nights: Span; stays: Stay[] } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!homestayId) return;
    let live = true;
    readStays(homestayId, { from, to }).then(
      (stays) => {
        if (live) setRead({ nights: { from, to }, stays });
      },
      (error) => {
        console.error("Calendar bookings load error:", error);
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [homestayId, from, to, version]);
  return { read, failed };
}

/** Two weeks where they fit beside the menu, else one. */
const TWO_WEEKS = "(min-width: 1280px)";
const onWidthChange = (changed: () => void) => {
  const media = window.matchMedia(TWO_WEEKS);
  media.addEventListener("change", changed);
  return () => media.removeEventListener("change", changed);
};

const stayTone = (stay: Stay): StayTone =>
  PENDING_STATUSES.includes(stay.status) ? "pending" : stay.status === "completed" ? "done" : stay.checked_in_at ? "here" : "confirmed";

const TONE_LABEL = { here: "guestCheckedIn", confirmed: "statusConfirmed", pending: "statusPending", done: "statusCompleted" } as const satisfies Record<StayTone, string>;

/** What the host tapped: free nights in a house, a booking, or a night that is blocked in a house. */
type Tapped =
  | { kind: "nights"; roomId: string; night: string; line: number; span: Span }
  | { kind: "stay"; id: string }
  | { kind: "block"; roomId: string; night: string };

const buttonOf = (at: Tapped) => (at.kind === "stay" ? stayId(at.id) : nightId(at.roomId, at.night, at.kind === "nights" ? at.line : 0));

const NOTE = "mt-1.5 text-xs text-earth-600";

/** What was tapped and what can be done with it: under the calendar from lg, at the thumb below it. */
function Tray({ title, actions, onClose, children }: { title: ReactNode; actions: ReactNode; onClose: () => void; children: ReactNode }) {
  const tc = useTranslations("common");
  return (
    <section
      aria-live="polite"
      className="border-earth-200 bg-white max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-30 max-lg:border-t max-lg:p-4 max-lg:pb-[calc(1.25rem+env(safe-area-inset-bottom))] lg:sticky lg:bottom-4 lg:z-10 lg:mt-4 lg:flex lg:items-center lg:gap-6 lg:rounded-[18px] lg:border lg:px-5 lg:py-4"
    >
      <div className="min-w-0 flex-1 space-y-0.5 text-sm text-earth-700 tabular-nums">
        <h2 className="flex flex-wrap items-center gap-x-2 gap-y-1 text-base font-semibold text-earth-900 max-lg:pr-9">{title}</h2>
        {children}
      </div>
      <div className="flex gap-2 max-lg:mt-3 max-lg:[&>*]:flex-1 lg:shrink-0">{actions}</div>
      <button type="button" aria-label={tc("close")} onClick={onClose} className={cn(ICON_BUTTON, "max-lg:absolute max-lg:top-1.5 max-lg:right-1.5 lg:-mr-2 lg:-ml-4")}>
        <X className="h-[18px] w-[18px]" aria-hidden />
      </button>
    </section>
  );
}

export default function CalendarPage() {
  const t = useTranslations("dashboardCalendar");
  const td = useTranslations("dashboard");
  const tr = useTranslations("dashboardRooms");
  const tn = useTranslations("dashboardNav");
  const te = useTranslations("errorPage");
  const tc = useTranslations("common");
  const locale = useLocale();
  const today = billingTodayStr();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [homestayId, setHomestayId] = useState<string | null>(null);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [blocks, setBlocks] = useState<BlockedDate[]>([]);
  // Goes up after a write, to read the bookings again.
  const [version, setVersion] = useState(0);

  const [from, setFrom] = useState(today);
  const twoWeeks = useSyncExternalStore(onWidthChange, () => window.matchMedia(TWO_WEEKS).matches, () => false);
  const shown: Span = { from, to: dayAfter(from, twoWeeks ? 14 : 7) };
  // A week more on each side, so the arrows show the next one at once.
  const { read, failed } = useStays(homestayId, dayAfter(shown.from, -7), dayAfter(shown.to, 7), version);
  const [monthOpen, setMonthOpen] = useState(false);
  const [month, setMonth] = useState(today.slice(0, 7));
  const inMonth = monthSpan(month);
  const { read: monthRead, failed: monthFailed } = useStays(monthOpen ? homestayId : null, inMonth.from, inMonth.to, version);

  const [tapped, setTapped] = useState<Tapped | null>(null);
  const [asking, setAsking] = useState(false);
  const [everyHouse, setEveryHouse] = useState(false);
  const [reason, setReason] = useState("");
  const [refusal, setRefusal] = useState<"errorDatesHeld" | "errorDatesBooked" | "errorBlock" | null>(null);
  const [busy, setBusy] = useState(false);
  // The dialog clears its form when these change: they are set once, as it opens.
  const [recording, setRecording] = useState<{ checkIn?: Date; checkOut?: Date; roomId?: string }>({});
  const [recordOpen, setRecordOpen] = useState(false);

  // The button to focus once the next screen is there.
  const focusNext = useRef<string | null>(null);
  useEffect(() => {
    const id = focusNext.current;
    focusNext.current = null;
    if (id) document.getElementById(id)?.focus({ preventScroll: true });
  });
  // Keeps what was tapped clear of the tray that opens for it.
  useEffect(() => {
    if (tapped) document.getElementById(buttonOf(tapped))?.scrollIntoView({ block: "nearest" });
  }, [tapped]);

  useEffect(() => {
    // What does not depend on the nights shown. Blocks stay whole: a run can go on past them.
    const load = async () => {
      const supabase = createClient();
      // No user_id filter: RLS shows a login only its own host, or the one it is staff of (081),
      // so the host read need not wait for getUser().
      const [
        {
          data: { user },
        },
        { data: hostRow, error: hostError },
      ] = await Promise.all([supabase.auth.getUser(), supabase.from("hosts").select("id").single()]);
      if (!user) return;
      // PGRST116 is "no row": a new account, not a failed read.
      if (hostError && hostError.code !== "PGRST116") throw hostError;
      const host = hostRow as { id: string } | null;
      if (host) {
        const { data: homestayRow, error: homestayError } = await supabase.from("homestays").select("id").eq("host_id", host.id).limit(1).single();
        if (homestayError && homestayError.code !== "PGRST116") throw homestayError;
        const homestay = homestayRow as { id: string } | null;
        if (homestay) {
          const [{ data: roomRows, error: roomError }, { data: blockedRows, error: blockedError }] = await Promise.all([
            supabase.from("rooms").select("id, name, price_per_night, max_guests, quantity, is_active").eq("homestay_id", homestay.id).order("created_at", { ascending: true }),
            supabase.from("blocked_dates").select("id, room_id, date, reason").eq("homestay_id", homestay.id),
          ]);
          if (roomError || blockedError) throw roomError ?? blockedError;
          setRooms((roomRows as unknown as Room[]) ?? []);
          setBlocks((blockedRows as unknown as BlockedDate[]) ?? []);
          setHomestayId(homestay.id);
        }
      }
      setLoading(false);
    };
    load().catch((error) => {
      console.error("Calendar load error:", error);
      setLoadError(true);
    });
  }, []);

  const stays = useMemo(() => read?.stays ?? [], [read]);
  const lookup = useMemo(() => buildAvailabilityLookup(rooms, stays, blocks), [rooms, stays, blocks]);
  const monthLookup = useMemo(() => monthRead && buildAvailabilityLookup(rooms, monthRead.stays, blocks), [rooms, monthRead, blocks]);

  // A failed read must not draw a calendar where every night looks free.
  if (loadError || failed || monthFailed) {
    return (
      <ErrorView
        title={te("title")}
        description={te("description")}
        retryLabel={te("retry")}
        onRetry={() => window.location.reload()}
        backHref="/dashboard"
        backLabel={te("dashboard")}
      />
    );
  }

  if (loading) {
    return (
      <div aria-hidden>
        <div className="flex items-center justify-between gap-3">
          <Skeleton className="h-7 w-24" />
          <Skeleton className="h-11 w-36 rounded-full lg:h-10" />
        </div>
        <Skeleton className="mt-4 h-9 w-48 rounded-full" />
        <Skeleton className="mt-3 h-[420px] rounded-[18px]" />
      </div>
    );
  }

  const heading = <h1 className="text-xl leading-[1.35] font-bold text-earth-900">{tn("calendar")}</h1>;

  if (!homestayId || rooms.length === 0) {
    return (
      <div>
        {heading}
        <div className={cn(CARD, "mt-4 grid justify-items-center px-5 py-12 text-center")}>
          <BedDouble className="h-8 w-8 text-earth-600" aria-hidden />
          <h2 className="mt-3 text-base font-semibold text-earth-900">{homestayId ? tr("noRooms") : t("noHomestay")}</h2>
          {homestayId && <p className="mt-1 text-sm text-earth-700">{t("noHousesHint")}</p>}
          <Button asChild className={cn(PRIMARY, "mt-5")}>
            {homestayId ? <Link href="/dashboard/rooms">{tr("addRoom")}</Link> : <Link href="/dashboard/homestay">{tr("goToHomestay")}</Link>}
          </Button>
        </div>
      </div>
    );
  }

  const nights = nightsOf(shown);
  const ready = read !== null && covers(read.nights, shown);
  const monthReady = monthRead !== null && covers(monthRead.nights, inMonth);
  const units = rooms.reduce((sum, r) => sum + (r.is_active ? r.quantity || 1 : 0), 0);
  const roomName = (id: string | null) => rooms.find((r) => r.id === id)?.name ?? t("noHouse");
  const day = (date: string) => fmtDateStr(date, "d MMM", locale);
  /** "28–30 Dec 2026", or one night's own date. */
  const dates = (first: string, last: string) => (first === last ? day(first) : fmtStay(first, last, locale)) + fmtDateStr(last, " yyyy", locale);
  const nightDates = (span: Span) => dates(span.from, dayAfter(span.to, -1));

  const goTo = (night: string) => {
    setFrom(night);
    setMonthOpen(false);
  };
  const close = () => {
    if (tapped) focusNext.current = buttonOf(tapped);
    setTapped(null);
  };

  /** A free unit on a night that has been read, from today on. */
  const isFree = (room: Room, night: string) =>
    night >= today && ready && covers(read.nights, { from: night, to: dayAfter(night) }) && lookup.getBreakdown(night)[rooms.indexOf(room)].free > 0;

  const openStay = tapped?.kind === "stay" ? stays.find((s) => s.id === tapped.id) : undefined;
  const openCart = openStay && groupIntoCarts(stays.filter((s) => cartId([s]) === cartId([openStay])).map((s) => ({ ...s, room_name: roomName(s.room_id) })))[0];
  const picked = tapped?.kind === "nights" ? tapped : null;
  const blockNight = tapped?.kind === "block" ? tapped.night : null;
  const run = tapped?.kind === "block" ? blockRuns(blocks, tapped.roomId).find((r) => r.from <= tapped.night && tapped.night < r.to) : undefined;

  const record = () => {
    setRecording(picked ? { checkIn: parseISO(picked.span.from), checkOut: parseISO(picked.span.to), roomId: picked.roomId } : {});
    setRecordOpen(true);
  };

  const startBlock = () => {
    setEveryHouse(false);
    setReason("");
    setRefusal(null);
    setAsking(true);
  };

  const block = async () => {
    if (!picked) return;
    setBusy(true);
    setRefusal(null);
    try {
      const res = await fetch("/api/blocked-dates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          homestay_id: homestayId,
          dates: nightsOf(picked.span),
          reason: reason.trim() || undefined,
          room_id: everyHouse ? null : picked.roomId,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setBlocks((prev) => [...prev, ...(data.blocked as BlockedDate[])]);
        setAsking(false);
        focusNext.current = nightId(picked.roomId, picked.span.from);
        setTapped(null);
        toast.success(t("blockDone", { count: nightCount(picked.span) }));
      } else {
        setRefusal(data.error === "DATES_HELD" ? "errorDatesHeld" : data.error === "DATES_BOOKED" ? "errorDatesBooked" : "errorBlock");
        // Someone booked since this page read them.
        if (data.error === "DATES_BOOKED") setVersion((v) => v + 1);
      }
    } catch {
      setRefusal("errorBlock");
    } finally {
      setBusy(false);
    }
  };

  /** Opens these nights again, for the houses the run closed. */
  const unblock = async (run: BlockRun, span: Span) => {
    const gone = nightsOf(span);
    setBusy(true);
    try {
      const res = await fetch("/api/blocked-dates", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ homestay_id: homestayId, dates: gone, room_id: run.roomId }),
      });
      if (!res.ok) throw new Error(`Unblock failed: ${res.status}`);
      setBlocks((prev) => prev.filter((b) => b.room_id !== run.roomId || !gone.includes(b.date)));
      close();
      toast.success(t("unblockDone"));
    } catch {
      toast.error(t("errorUnblock"));
    } finally {
      setBusy(false);
    }
  };

  const inView = stays.filter((s) => overlaps(spanOf(s), shown));
  const rowStays = (list: (Stay & { line: number })[]) =>
    list.map((s) => {
      const tone = stayTone(s);
      return {
        id: s.id,
        line: s.line,
        guest: s.guest_name,
        span: spanOf(s),
        tone,
        label: [s.guest_name, roomName(s.room_id), stayText(s.check_in, s.check_out, today, locale), td(TONE_LABEL[tone])].join(" "),
        open: !!openCart?.some((b) => b.id === s.id),
      };
    });
  const onStay = (id: string) => setTapped(tapped?.kind === "stay" && tapped.id === id ? null : { kind: "stay", id });

  const houseRow = (room: Room) => {
    const list = stayLines(inView.filter((s) => s.room_id === room.id));
    const runs = blockRuns(blocks, room.id);
    // A block of the whole homestay is open in every house's row: it opens again for all of them.
    const openRun = (run && (run.roomId ?? room.id) === room.id && runs.find((r) => r.from === run.from && r.roomId === run.roomId)) || null;
    const pick = picked?.roomId === room.id ? { span: picked.span, line: freeLine(list, picked.span, picked.line) } : null;
    const quantity = room.quantity || 1;
    // Every stay and pick has its line; a house of many units shows only the next free one below them.
    const used = Math.max(0, ...list.map((s) => s.line + 1));
    const lines = Math.max(used, Math.min(quantity, Math.max(2, used + 1)), pick ? pick.line + 1 : 0);
    return (
      <HouseRow
        key={room.id}
        id={room.id}
        name={room.name}
        note={!room.is_active ? tr("closedForBooking") : quantity > 1 ? t("unitsAndSleeps", { units: quantity, guests: room.max_guests }) : t("sleeps", { guests: room.max_guests })}
        shown={shown}
        lines={lines}
        ready={ready}
        stays={rowStays(list)}
        runs={runs}
        openRun={openRun}
        picked={pick}
        today={today}
        isFree={(night) => isFree(room, night)}
        nightLabel={(night) => t("freeNight", { house: room.name, date: day(night) })}
        blockLabel={(night, run) => t("blockedNight", { house: room.name, date: day(night), reason: run.reason ?? "" }).trim()}
        onStay={onStay}
        onNight={(night, line) => {
          const span = pickNight(pick?.span ?? null, night, (n) => isFree(room, n));
          setTapped(span && { kind: "nights", roomId: room.id, night, line, span });
        }}
        onBlock={(night) => setTapped(tapped?.kind === "block" && tapped.roomId === room.id && tapped.night === night ? null : { kind: "block", roomId: room.id, night })}
      />
    );
  };

  // A booking whose house is gone still has to show.
  const homeless = stayLines(inView.filter((s) => !rooms.some((r) => r.id === s.room_id)));

  const strong = (text: string) => <b className="font-medium text-earth-900">{text}</b>;
  const weekday = (date: string) => fmtDateStr(date, "EEE d MMM", locale);

  // The route refuses a house with a booking on any of its units.
  const houseBooked = !!picked && stays.some((s) => s.room_id === picked.roomId && overlaps(spanOf(s), picked.span));
  const pickedCount = picked ? nightCount(picked.span) : 0;
  const nightsTray = picked && (
    <Tray
      title={roomName(picked.roomId)}
      onClose={close}
      actions={
        <>
          <Button id="block-nights" variant="outline" disabled={houseBooked} onClick={startBlock} className={PILL_BUTTON}>{t("blockDate")}</Button>
          <Button onClick={record} className={PRIMARY}>{t("quickBooking")}</Button>
        </>
      }
    >
      <p>
        {t("checkIn")} {strong(weekday(picked.span.from))} · {t("checkOut")} {strong(weekday(picked.span.to))} · {td("nightsCount", { count: pickedCount })}
      </p>
      {(houseBooked || pickedCount === 1) && <p className={NOTE}>{t(houseBooked ? "houseBooked" : "tapMore")}</p>}
    </Tray>
  );

  const money = openCart && cartMoney(openCart);
  const waiting = !!openStay && PENDING_STATUSES.includes(openStay.status);
  const stayTray = openStay && openCart && money && (
    <Tray
      title={
        <>
          <span className="min-w-0 [overflow-wrap:anywhere]">{openStay.guest_name}</span>
          <BookingTypeTag booking={openStay} />
          <StatusBadge status={openStay.status} label={td(stayTone(openStay) === "here" ? "guestCheckedIn" : STATUS_LABEL[openStay.status])} />
        </>
      }
      onClose={close}
      actions={
        <>
          {openStay.guest_phone && (
            <Button asChild variant="outline" className={cn(PILL_BUTTON, "has-[>svg]:px-[18px] [&_svg]:text-brand")}>
              <a href={`tel:${openStay.guest_phone}`}>
                <Phone aria-hidden />
                {openStay.guest_phone}
              </a>
            </Button>
          )}
          <Button asChild className={PRIMARY}><Link href={`/dashboard/bookings?booking=${openStay.id}`}>{t("openBooking")}</Link></Button>
        </>
      }
    >
      <p>
        {strong(openCart.map((b) => b.room_name).join(", "))}
        {" · "}
        {openCart.every((b) => b.check_in === openStay.check_in && b.check_out === openStay.check_out)
          ? stayText(openStay.check_in, openStay.check_out, today, locale)
          : td("housesDatesDiffer", { count: openCart.length })}
        {" · "}
        <span className="whitespace-nowrap">{t("guestCount", { count: openCart.reduce((sum, b) => sum + b.num_guests, 0) })}</span>
      </p>
      <p>
        {fmtTHB(money.total)}
        {waiting && money.paid > 0 && ` · ${t("claimedPaid", { amount: fmtTHB(money.paid) })}`}
        {!waiting && money.total > 0 && money.paid >= money.total && ` · ${t("paid")}`}
        {openStay.status === "confirmed" && money.paid < money.total && (
          <> · <span className="font-medium text-amber-800">{td("owesAmount", { amount: fmtTHB(money.total - money.paid) })}</span></>
        )}
      </p>
    </Tray>
  );

  const runCount = run ? nightCount(run) : 0;
  const blockTray = run && blockNight && (
    <Tray
      title={run.roomId ? t("blockedHouse", { house: roomName(run.roomId) }) : t("blockedAll")}
      onClose={close}
      actions={
        <>
          {runCount > 1 && (
            <Button variant="outline" disabled={busy} onClick={() => unblock(run, { from: blockNight, to: dayAfter(blockNight) })} className={PILL_BUTTON}>
              {t("unblockOne", { date: day(blockNight) })}
            </Button>
          )}
          <Button disabled={busy} onClick={() => unblock(run, run)} className={PRIMARY}>{runCount > 1 ? t("unblockRun", { count: runCount }) : t("unblock")}</Button>
        </>
      }
    >
      <p className="[overflow-wrap:anywhere]">
        {[t("nightsOn", { dates: nightDates(run) }), td("nightsCount", { count: runCount }), run.reason].filter(Boolean).join(" · ")}
      </p>
      {!run.roomId && rooms.length > 1 && <p className={NOTE}>{t("unblockAllNote")}</p>}
    </Tray>
  );
  const openTray = nightsTray || stayTray || blockTray;

  const anyBooked = !!picked && stays.some((s) => overlaps(spanOf(s), picked.span));
  const confirmed = monthReady ? monthRead.stays.filter((s) => (s.status === "confirmed" || s.status === "completed") && s.check_in.startsWith(month)) : null;
  // Finished stays only show in the past, so their colour is only explained there.
  const tones: StayTone[] = ["here", "confirmed", "pending", ...(ready && inView.some((s) => stayTone(s) === "done") ? (["done"] as const) : [])];
  const choice = (label: string, every: boolean, note?: string) => (
    <label className={cn("flex min-h-11 items-start gap-2.5 py-2.5 text-sm", note ? "text-earth-600" : "cursor-pointer text-earth-900")}>
      <input type="radio" name="block-houses" checked={everyHouse === every} disabled={!!note} onChange={() => setEveryHouse(every)} className="mt-px h-5 w-5 shrink-0 accent-brand" />
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {label}
        {note && <span className="block text-xs">{note}</span>}
      </span>
    </label>
  );

  return (
    <div className={cn(openTray && "max-lg:pb-44")}>
      <div className="flex items-center justify-between gap-3">
        {heading}
        <Button onClick={record} className={cn(PRIMARY, "shrink-0 has-[>svg]:px-[18px]")}>
          <Plus aria-hidden />
          {t("quickBooking")}
        </Button>
      </div>

      <div
        onKeyDown={(e) => {
          if (e.key === "Escape" && tapped) close();
        }}
      >
        <Popover
          open={monthOpen}
          onOpenChange={(open) => {
            if (open) setMonth(from.slice(0, 7));
            setMonthOpen(open);
          }}
        >
          <PopoverAnchor asChild>
            <div className="mt-2 flex min-h-11 items-center gap-1 lg:mt-4">
              <MonthTrigger dates={dates(shown.from, dayAfter(shown.to, -1))} />
              {from !== today && <Button variant="outline" onClick={() => goTo(today)} className={cn(PILL_BUTTON, "px-3.5")}>{t("today")}</Button>}
              <button type="button" aria-label={t("prevWeek")} onClick={() => goTo(dayAfter(from, -7))} className={ICON_BUTTON}>
                <ChevronLeft className="h-5 w-5" aria-hidden />
              </button>
              <button type="button" aria-label={t("nextWeek")} onClick={() => goTo(dayAfter(from, 7))} className={ICON_BUTTON}>
                <ChevronRight className="h-5 w-5" aria-hidden />
              </button>
            </div>
          </PopoverAnchor>
          <MonthPanel
            month={month}
            today={today}
            stateOf={monthReady && monthLookup ? (night) => nightState(monthLookup, rooms, night) : null}
            confirmed={confirmed && { count: new Set(confirmed.map((s) => cartId([s]))).size, income: confirmed.reduce((sum, s) => sum + s.total_price, 0) }}
            onMonth={setMonth}
            onDay={goTo}
          />
        </Popover>

        {/* No overflow-hidden here: it would hold the dates back from sticking to the top. */}
        <div aria-busy={!ready} className={cn("mt-2 rounded-[18px] border border-earth-200 bg-white", monthOpen && "max-sm:invisible")}>
          <div className="sticky top-14 z-20 rounded-t-[17px] border-b border-earth-200 bg-white lg:top-0 lg:grid lg:grid-cols-[172px_minmax(0,1fr)]">
            <p className="hidden self-end px-4 py-2 text-xs text-earth-600 tabular-nums lg:block">{units > 0 && t("ofUnits", { count: units })}</p>
            <div className="grid lg:border-l lg:border-earth-200" style={{ gridTemplateColumns: `repeat(${nights.length}, minmax(0, 1fr))` }}>
              {nights.map((night) => {
                const past = night < today;
                const state = past || !ready ? null : nightState(lookup, rooms, night);
                return (
                  <div key={night} className="py-2 text-center text-xs text-earth-600 tabular-nums">
                    {fmtDateStr(night, "EEE", locale)}
                    <span
                      aria-current={night === today ? "date" : undefined}
                      className={cn(
                        "mx-auto grid h-7 place-items-center whitespace-nowrap",
                        night.endsWith("-01") ? "text-sm" : "text-base",
                        past ? "text-earth-600" : "font-semibold text-earth-900",
                        night === today && "w-fit min-w-7 rounded-full bg-brand px-1 text-white",
                      )}
                    >
                      {fmtDateStr(night, night.endsWith("-01") ? "d MMM" : "d", locale)}
                    </span>
                    <span className={cn("block whitespace-nowrap", state === "full" && "font-semibold text-brand")}>
                      {state === null ? "\u00a0" : typeof state === "number" ? t("freeUnits", { count: state }) : t(state)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
          {rooms.map(houseRow)}
          {homeless.length > 0 && (
            <HouseRow
              id="none"
              name={t("noHouse")}
              note={null}
              shown={shown}
              lines={Math.max(...homeless.map((s) => s.line + 1))}
              ready={ready}
              stays={rowStays(homeless)}
              runs={[]}
              openRun={null}
              picked={null}
              today={today}
              isFree={() => false}
              nightLabel={day}
              blockLabel={day}
              onStay={onStay}
              onNight={() => {}}
              onBlock={() => {}}
            />
          )}
        </div>

        <div className={cn("mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-earth-700", monthOpen && "max-sm:invisible")}>
          {([...tones, "blocked"] as const).map((tone) => (
            <span key={tone} className="flex items-center gap-1.5">
              <span aria-hidden className={cn("h-3 w-4 rounded border", TONE[tone])} />
              {tone === "blocked" ? t("blocked") : td(TONE_LABEL[tone])}
            </span>
          ))}
          {!openTray && <p className="basis-full text-earth-600 lg:flex-1 lg:basis-auto lg:text-right">{t("tapHint")}</p>}
        </div>

        {openTray}
      </div>

      {picked && (
        <AskDialog
          open={asking}
          title={t("blockTitle", { dates: nightDates(picked.span) })}
          description={t("blockDesc")}
          stay={tc("cancel")}
          go={t("blockNights", { count: nightCount(picked.span) })}
          tone="go"
          busy={busy}
          onStay={() => {
            focusNext.current = "block-nights";
            setAsking(false);
          }}
          onGo={block}
        >
          <div>
            {rooms.length > 1 && (
              <div role="radiogroup" aria-label={t("whichHouse")} className="-mt-2 mb-2">
                {choice(roomName(picked.roomId), false)}
                {choice(t("everyHouse"), true, anyBooked ? t("everyHouseBooked") : undefined)}
              </div>
            )}
            <label htmlFor="block-reason" className={LABEL}>
              {td("reasonLabel")} <span className="font-normal text-earth-600">{td("optional")}</span>
            </label>
            <Input id="block-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("reasonPlaceholder")} className={INPUT} />
            {refusal && <p role="alert" className="mt-3 rounded-[10px] bg-red-50 px-3 py-2.5 text-sm text-red-700">{t(refusal)}</p>}
          </div>
        </AskDialog>
      )}

      <QuickBookingDialog
        open={recordOpen}
        onOpenChange={setRecordOpen}
        homestayId={homestayId}
        rooms={rooms}
        defaultCheckIn={recording.checkIn}
        defaultCheckOut={recording.checkOut}
        defaultRoomId={recording.roomId}
        onSuccess={() => {
          setTapped(null);
          setVersion((v) => v + 1);
        }}
      />
    </div>
  );
}
