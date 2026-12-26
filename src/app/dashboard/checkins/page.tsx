"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { AskDialog, CARD } from "@/components/dashboard/edit-panel";
import { ErrorView } from "@/components/error-view";
import { Skeleton } from "@/components/ui/skeleton";
import { billingTodayStr } from "@/lib/billing-dates";
import { countAttachmentsByBooking } from "@/lib/booking-attachments";
import { groupIntoCarts } from "@/lib/booking-carts";
import { completeStay } from "@/lib/complete-stay";
import { fmtTHB } from "@/lib/format-currency";
import { fmtDateStr } from "@/lib/format-date";
import { hostErrorKey } from "@/lib/host-error";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { cartId } from "../bookings/bookings";
import { GuestEntry, isDone, owed, payable, type Guest, type House, type Side } from "./guest-entry";

const COLUMNS =
  "id, homestay_id, group_id, room_id, guest_name, guest_phone, check_in, check_out, num_guests, total_price, amount_paid, status, checked_in_at, checked_out_at, booking_source, easyslip_verified, payment_slip_hash, payment_slip_url, selected_options, notes";

interface Day {
  /** Bangkok's date when it was read: a page left open keeps saying which day it shows. */
  today: string;
  /** Who a check-out is recorded under. */
  by: string;
  houses: House[];
}

const sideOf = (house: House, today: string): Side => (house.check_in === today ? "in" : "out");

/** Everyone who starts or ends a stay today, whoever still waits for the host first. Null: nobody is signed in. */
async function readDay(): Promise<Day | null> {
  const supabase = createClient();
  const today = billingTodayStr();
  // No user_id filter: RLS shows a login only its own host, or the one it is staff of (081),
  // so the host read need not wait for getUser().
  const [{ data: { user } }, { data: hostRow, error: hostError }] = await Promise.all([
    supabase.auth.getUser(),
    supabase.from("hosts").select("id, name").single(),
  ]);
  if (!user) return null;
  // PGRST116 is "no row": a new account, not a failed read.
  if (hostError && hostError.code !== "PGRST116") throw hostError;
  const host = hostRow as { id: string; name: string | null } | null;
  const day: Day = { today, by: host?.name || user.id, houses: [] };
  if (!host) return day;

  const { data: homestayRows, error: homestayError } = await supabase.from("homestays").select("id").eq("host_id", host.id);
  if (homestayError) throw homestayError;
  const homestayIds = ((homestayRows as { id: string }[] | null) ?? []).map((h) => h.id);
  if (homestayIds.length === 0) return day;

  const [{ data: bookingRows, error: bookingError }, { data: roomRows }] = await Promise.all([
    supabase
      .from("bookings")
      .select(COLUMNS)
      .in("homestay_id", homestayIds)
      .in("status", ["confirmed", "completed"])
      .or(`check_in.eq.${today},check_out.eq.${today}`)
      .order("guest_name", { ascending: true }),
    supabase.from("rooms").select("id, name").in("homestay_id", homestayIds),
  ]);
  if (bookingError) throw bookingError;
  const rows = (bookingRows as unknown as Omit<House, "room_name" | "images">[] | null) ?? [];
  if (rows.length === 0) return day;

  // Counts only. The guest is at the door: what was agreed in chat must not be forgotten.
  const { data: imageRows } = await supabase.from("booking_attachments").select("booking_id").in("booking_id", rows.map((b) => b.id));
  const images = countAttachmentsByBooking(imageRows as { booking_id: string }[] | null);
  const names = new Map(((roomRows as { id: string; name: string }[] | null) ?? []).map((r) => [r.id, r.name]));
  const houses = rows.map((b) => ({ ...b, room_name: names.get(b.room_id ?? "") ?? "-", images: images[b.id] ?? 0 }));
  const waits = (h: House) => Number(isDone(h, sideOf(h, today)));
  return { ...day, houses: houses.sort((a, b) => waits(a) - waits(b)) };
}

export default function CheckinsPage() {
  const t = useTranslations("checkins");
  const td = useTranslations("dashboard");
  const th = useTranslations("hostErrors");
  const te = useTranslations("errorPage");
  const locale = useLocale();

  const [day, setDay] = useState<Day | null>(null);
  // A failed read must not read as "nobody arrives today".
  const [loadError, setLoadError] = useState(false);
  // Below xl one list shows at a time.
  const [tab, setTab] = useState<Side>("in");
  const [asking, setAsking] = useState<{ key: string; kind: "cash" | "out" } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ key: string; text: string } | null>(null);

  // The button just used is gone once its answer is saved: what to focus in its place.
  const focusNext = useRef<string | null>(null);
  useEffect(() => {
    const id = focusNext.current;
    focusNext.current = null;
    if (id) document.getElementById(id)?.focus({ preventScroll: true });
  });

  useEffect(() => {
    readDay().then(
      (read) => {
        setDay(read);
        // The overview's check-outs land here.
        if (window.location.hash === "#checkouts") setTab("out");
      },
      (error) => {
        console.error("Check-ins load error:", error);
        setLoadError(true);
      },
    );
  }, []);

  if (loadError) {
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

  const guests = (side: Side): Guest[] =>
    day ? groupIntoCarts(day.houses.filter((h) => sideOf(h, day.today) === side)).map((houses) => ({ key: `${side}-${cartId(houses)}`, side, houses })) : [];
  const lists = { in: guests("in"), out: guests("out") };
  const left = (guest: Guest) => guest.houses.filter((h) => !isDone(h, guest.side));

  const patch = (ids: string[], change: Partial<House>) =>
    setDay((d) => d && { ...d, houses: d.houses.map((h) => (ids.includes(h.id) ? { ...h, ...change } : h)) });

  /**
   * One request per house, each shown once it is saved: when a later one fails, trying again sends only the rest.
   * Returns why it stopped, or null.
   */
  const send = async (houses: House[], url: string, saved: (data: { checked_in_at: string; amount_paid: number }) => Partial<House>, fallback: string) => {
    for (const house of houses) {
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ booking_id: house.id }),
        });
        const data = await res.json();
        // Guests can check themselves in: then this is done, not refused.
        if (!res.ok && !(data.error === "ALREADY_CHECKED_IN" && data.checked_in_at)) {
          const key = hostErrorKey(data);
          return key ? th(key) : fallback;
        }
        patch([house.id], saved(data));
      } catch {
        return fallback;
      }
    }
    return null;
  };

  const run = async (guest: Guest, work: () => Promise<string | null>, done: string, focus: string) => {
    setBusy(guest.key);
    setProblem(null);
    const failed = await work();
    setBusy(null);
    if (failed) return setProblem({ key: guest.key, text: failed });
    focusNext.current = `${guest.key}-${focus}`;
    setAsking(null);
    toast.success(done);
  };

  const checkIn = (guest: Guest) =>
    run(
      guest,
      () => send(left(guest), "/api/bookings/host-checkin", (data) => ({ checked_in_at: data.checked_in_at }), t("checkInError")),
      t("checkInDone", { guest: guest.houses[0].guest_name }),
      "done",
    );
  const takeCash = (guest: Guest) =>
    run(
      guest,
      () => send(payable(guest.houses), "/api/bookings/host-cash-balance", (data) => ({ amount_paid: data.amount_paid }), t("cashError")),
      t("cashDone"),
      left(guest).length > 0 ? "go" : "done",
    );
  const checkOut = (guest: Guest) =>
    run(
      guest,
      async () => {
        const houses = left(guest);
        if (!(await completeStay(houses, day?.by ?? null))) return t("checkOutError");
        patch(houses.map((h) => h.id), { status: "completed" });
        return null;
      },
      t("checkOutDone", { guest: guest.houses[0].guest_name }),
      "done",
    );

  const ask = (guest: Guest, kind: "cash" | "out") => {
    setProblem(null);
    setAsking({ key: guest.key, kind });
  };

  const section = (side: Side, list: Guest[]) => {
    const out = side === "out";
    const done = list.filter((g) => left(g).length === 0).length;
    const count = { done, count: list.length };
    return (
      <section id={out ? "checkouts" : "checkins"} aria-labelledby={`${side}-title`} className={cn(tab !== side && "max-xl:hidden")}>
        <div className="mb-2 flex items-baseline justify-between gap-3">
          <h2 id={`${side}-title`} className="text-base leading-[1.4] font-semibold text-earth-900 max-xl:sr-only">{t(out ? "departures" : "arrivals")}</h2>
          {list.length > 0 && (
            <p className="text-sm text-earth-700 tabular-nums">
              {done === list.length ? t(out ? "allLeft" : "allArrived", count) : t(out ? "leftCount" : "arrivedCount", count)}
            </p>
          )}
        </div>
        {!day ? (
          <Skeleton className="h-[320px] rounded-[18px]" />
        ) : list.length === 0 ? (
          <div className={cn(CARD, "px-4 py-8 text-center text-sm text-earth-700 sm:py-11")}>
            {t(out ? "noCheckouts" : "noCheckins")}
            {!out && (
              <Link href="/dashboard/calendar" className="mx-auto mt-1 -mb-3 flex min-h-11 w-fit items-center rounded-sm font-medium text-brand underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none">
                {t("nextDays")}
              </Link>
            )}
          </div>
        ) : (
          <ul className={cn(CARD, "divide-y divide-earth-200")}>
            {list.map((guest) => (
              <GuestEntry
                key={guest.key}
                guest={guest}
                busy={busy === guest.key && !asking}
                disabled={busy !== null}
                problem={!asking && problem?.key === guest.key ? problem.text : null}
                onCash={() => ask(guest, "cash")}
                onGo={() => (out ? ask(guest, "out") : checkIn(guest))}
              />
            ))}
          </ul>
        )}
      </section>
    );
  };

  const dialog = () => {
    const guest = asking && [...lists.in, ...lists.out].find((g) => g.key === asking.key);
    if (!guest) return null;
    const { guest_name: name } = guest.houses[0];
    const amount = fmtTHB(owed(payable(guest.houses)));
    const text =
      asking.kind === "cash"
        ? {
            title: t("cashTitle", { amount }),
            description: <>{t("cashFrom", { guest: name, houses: payable(guest.houses).map((h) => h.room_name).join(", ") })}<br />{t("cashNoUndo")}</>,
            go: t("cashGo"),
          }
        : payable(guest.houses).length > 0
          ? { title: t("owesTitle", { amount }), description: t("owesDesc", { guest: name }), go: t("checkOutAnyway") }
          : { title: t("checkOutTitle", { guest: name }), description: t("checkOutDesc"), go: t("checkOut") };
    return (
      <AskDialog
        open
        {...text}
        stay={td("goBack")}
        tone="go"
        busy={busy !== null}
        onStay={() => {
          focusNext.current = `${guest.key}-${asking.kind === "cash" ? "cash" : "go"}`;
          setProblem(null);
          setAsking(null);
        }}
        onGo={() => (asking.kind === "cash" ? takeCash(guest) : checkOut(guest))}
      >
        {problem && <p role="alert" className="rounded-[10px] bg-red-50 px-3 py-2.5 text-sm text-red-700">{problem.text}</p>}
      </AskDialog>
    );
  };

  return (
    <div>
      <h1 className="text-xl leading-[1.35] font-bold text-earth-900">{t("title")}</h1>
      <p className="mt-0.5 text-sm text-earth-600">{fmtDateStr(day?.today ?? billingTodayStr(), locale === "th" ? "วันEEEEที่ d MMMM" : "EEEE, d MMMM", locale)}</p>

      <div role="group" aria-label={t("todayGuests")} className="mt-4 flex rounded-full bg-earth-100 p-0.5 xl:hidden">
        {(["in", "out"] as const).map((side) => (
          <button
            key={side}
            type="button"
            aria-pressed={tab === side}
            onClick={() => setTab(side)}
            className="h-10 flex-1 cursor-pointer rounded-full px-1.5 text-sm font-medium text-earth-600 outline-none hover:text-earth-800 focus-visible:ring-2 focus-visible:ring-brand aria-pressed:bg-white aria-pressed:text-earth-900 aria-pressed:shadow-sm"
          >
            {t(side === "in" ? "arrivals" : "departures")}
            {day && <span className="ml-1 font-normal tabular-nums">{lists[side].length}</span>}
          </button>
        ))}
      </div>

      <div className="mt-4 xl:mt-6 xl:grid xl:grid-cols-[minmax(0,4fr)_minmax(0,3fr)] xl:items-start xl:gap-6">
        {section("in", lists.in)}
        {section("out", lists.out)}
      </div>

      {dialog()}
    </div>
  );
}
