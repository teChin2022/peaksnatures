"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, type Question } from "@/components/admin/confirm-dialog";
import { LINK } from "@/components/admin/detail";
import { EmptyState } from "@/components/admin/empty-state";
import { EmptyAction, ListBar, Pager, RowCard, RowsSkeleton, useListParams, useLoaded } from "@/components/admin/list-page";
import { LoadError, NETWORK_ERROR, actionFailed } from "@/components/admin/load-error";
import { PageHeader } from "@/components/admin/page-header";
import { StandingLine } from "@/components/admin/standing-line";
import { fmtTHB } from "@/lib/format-currency";
import { cn } from "@/lib/utils";
import type { BookingStatus } from "@/types/database";
import { stay } from "../dates";
import type { Standing } from "../standing";
import { nightsOf, paidNote, plural } from "./standing";

interface BookingRow {
  id: string;
  guest_name: string;
  guest_phone: string;
  check_in: string;
  check_out: string;
  num_guests: number;
  homestay_name: string | null;
  house_name: string | null;
  /** Booked together with other houses. */
  grouped: boolean;
  status: BookingStatus;
  total_price: number;
  amount_paid: number;
  standing: Standing;
}

/** Dates kept for a guest who is paying. */
interface HoldRow {
  id: string;
  check_in: string;
  check_out: string;
  guest_phone: string | null;
  house_name: string | null;
  homestay_name: string | null;
  minutes_left: number;
}

interface BookingsResponse {
  data: BookingRow[];
  page: number;
  totalPages: number;
  counts: { pending: number; checkout: number };
}

const FILTERS = ["pending", "confirmed", "completed", "cancelled", "checkout"] as const;
const COLUMNS = "md:grid-cols-[minmax(0,1.2fr)_minmax(0,1.12fr)_minmax(0,1.2fr)_92px_minmax(0,1.4fr)_16px]";
const HOLD_COLUMNS = "md:grid-cols-[minmax(0,1.3fr)_minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)_88px]";
/** Holds last ten minutes, so the list at checkout goes stale fast. */
const CHECKOUT_REFRESH_MS = 30_000;

async function loadBookings(query: string, signal: AbortSignal): Promise<{ list: BookingsResponse; holds: HoldRow[] }> {
  const get = async <T,>(url: string): Promise<T> => {
    const r = await fetch(url, { signal });
    if (!r.ok) throw new Error("bookings");
    return r.json();
  };
  const { status, q, page } = Object.fromEntries(new URLSearchParams(query));
  if (status === "checkout") {
    // One row, for the counts on the chips.
    const [list, holds] = await Promise.all([
      get<BookingsResponse>("/api/admin/bookings?limit=1&counts=1"),
      get<{ data: HoldRow[] }>("/api/admin/booking-holds"),
    ]);
    return { list: { data: [], page: 1, totalPages: 1, counts: { ...list.counts, checkout: holds.data.length } }, holds: holds.data };
  }
  const params = new URLSearchParams({ page, limit: "20", counts: "1", ...(status && { status }), ...(q && { q }) });
  return { list: await get<BookingsResponse>(`/api/admin/bookings?${params}`), holds: [] };
}

function BookingLine({ booking: b }: { booking: BookingRow }) {
  const paid = paidNote(b);
  return (
    <li>
      <Link
        href={`/admin/bookings/${b.id}`}
        className={cn(
          "grid grid-cols-[minmax(0,1fr)_auto_16px] gap-x-3 gap-y-0.5 px-4 py-[13px] text-sm leading-normal text-earth-800 lining-nums transition-colors hover:bg-earth-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand md:min-h-16 md:gap-x-5 md:px-5 md:py-[11px]",
          paid.short && "max-md:gap-x-2",
          COLUMNS,
        )}
      >
        <span className="min-w-0 max-md:col-start-1 max-md:row-start-1">
          <span className="text-base font-semibold wrap-anywhere text-earth-900 md:text-sm">{b.guest_name}</span>
          <span className="block text-xs text-earth-600 max-md:hidden">{b.guest_phone}</span>
        </span>
        {/* Phones: the stay and the place on one line; the house only where it tells a group's rows apart. */}
        <span className="min-w-0 max-md:col-start-1 max-md:col-end-3 max-md:row-start-2 md:contents">
          <span className="min-w-0">
            {stay(b.check_in, b.check_out)}
            <span className="hidden text-xs text-earth-600 md:block">{plural(nightsOf(b.check_in, b.check_out), "night")}, {plural(b.num_guests, "guest")}</span>
          </span>
          <span className="text-earth-600 md:hidden"> · </span>
          <span className="min-w-0">
            {b.homestay_name}
            {b.house_name && (
              <span className={cn("md:block md:text-xs md:text-earth-600", !b.grouped && "max-md:hidden")}>
                <span className="md:hidden">, </span>
                {b.house_name}
                {b.grouped && <span className="max-md:hidden"> · Group</span>}
              </span>
            )}
          </span>
        </span>
        <span className="contents text-right tabular-nums md:block">
          <span className="text-base font-semibold text-earth-900 max-md:col-start-2 max-md:row-start-1 md:block md:text-sm">{fmtTHB(b.total_price)}</span>
          <span className={cn("text-xs text-earth-600 md:block", paid.short ? "whitespace-nowrap max-md:col-start-2 max-md:row-start-3 max-md:self-center" : "max-md:hidden")}>{paid.text}</span>
        </span>
        <StandingLine
          standing={b.standing}
          className={cn("min-w-0 max-md:col-start-1 max-md:row-start-3", !paid.short && "max-md:col-end-3")}
          noteClassName="max-md:ml-1.5 max-md:inline-block"
        />
        <ChevronRight className="size-4 self-center text-earth-600 max-md:col-start-3 max-md:row-start-1 max-md:row-end-4" aria-hidden />
      </Link>
    </li>
  );
}

function HoldLine({ hold: h, onRelease }: { hold: HoldRow; onRelease: () => void }) {
  return (
    <li className={cn("grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 px-4 py-[13px] text-sm leading-normal text-earth-800 lining-nums *:col-start-1 md:min-h-16 md:items-center md:gap-x-5 md:px-5 md:py-[11px] md:*:col-auto", HOLD_COLUMNS)}>
      <span className="min-w-0">
        <span className="text-base font-semibold text-earth-900 md:text-sm">{h.homestay_name}</span>
        <span className="block text-xs text-earth-600">{h.house_name}</span>
      </span>
      <span>{stay(h.check_in, h.check_out)}</span>
      <span>
        {h.guest_phone
          ? <a href={`tel:${h.guest_phone}`} className={cn(LINK, "inline-flex min-h-8 items-center md:min-h-0")}>{h.guest_phone}</a>
          : <span className="text-earth-600">No phone yet</span>}
      </span>
      <span className="max-md:font-medium"><span className="md:hidden">Ends in </span>{plural(h.minutes_left, "minute")}</span>
      <Button
        variant="outline"
        aria-label={`Release ${h.house_name}, ${stay(h.check_in, h.check_out)}`}
        onClick={onRelease}
        className="h-11 cursor-pointer self-center border-earth-200 text-earth-800 shadow-none max-md:col-start-2! max-md:row-start-1 max-md:row-end-5 md:h-9"
      >
        Release
      </Button>
    </li>
  );
}

export default function AdminBookingsPage() {
  const { filter, q, page, go } = useListParams("/admin/bookings", "status", FILTERS);
  const { data, last, loading, failed, reload, retry } = useLoaded(
    new URLSearchParams({ status: filter, q, page: String(page) }).toString(),
    loadBookings,
  );
  const [question, setQuestion] = useState<Question | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (filter !== "checkout") return;
    const timer = setTimeout(reload, CHECKOUT_REFRESH_MS);
    return () => clearTimeout(timer);
    // Set again by each answer, so a slow one never piles up.
  }, [filter, data, reload]);

  const release = async (hold: HoldRow) => {
    setBusy(true);
    try {
      const r = await fetch("/api/admin/booking-holds", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: hold.id }),
      });
      if (r.ok) toast.success(`${hold.house_name} is free to book again`);
      else toast.error(actionFailed("release these dates"));
      reload();
    } catch {
      toast.error(NETWORK_ERROR);
    } finally {
      setBusy(false);
      setQuestion(null);
    }
  };
  const ask = (hold: HoldRow) =>
    setQuestion({
      title: `Release ${hold.house_name}, ${stay(hold.check_in, hold.check_out).replace(/, \d{4}/g, "")}?`,
      body: `A guest may be paying for it right now, and someone else could then book these dates first. It ends by itself in ${plural(hold.minutes_left, "minute")}.`,
      action: "Release dates",
      keep: "Keep it",
      danger: true,
      run: () => release(hold),
    });

  const counts = last?.list.counts;
  const rows = data?.list.data ?? [];
  const holds = data?.holds ?? [];
  const [emptyTitle, emptyText] = q ? ["No bookings found", `Nothing matches “${q}”.`]
    : filter === "pending" ? ["No booking is waiting", "Every host has answered."]
    : filter === "checkout" ? ["No one is at checkout", "Dates a guest is paying for appear here."]
    : filter ? [`No ${filter} bookings`, "They appear here as guests book and stay."]
    : ["No bookings yet", "They appear here as guests book."];

  return (
    <div>
      <PageHeader
        title="Bookings"
        subtitle={filter === "pending" ? "Longest wait first" : filter === "checkout" ? "Dates kept for 10 minutes while a guest pays" : "Newest first"}
        className="mb-4 md:mb-5"
      />

      <ListBar
        search={{
          value: q,
          // Dates at checkout have no guest to find yet, so a search looks through the bookings.
          onSearch: (term) => go({ q: term, ...(filter === "checkout" && { filter: "" }) }),
          label: "Search bookings by guest, phone, email, booking code, homestay or host",
          placeholder: "Guest, phone or homestay",
          // Six filters leave this much beside them on a laptop.
          className: "md:w-[326px]",
        }}
        chips={{
          label: "Show",
          value: filter,
          onChange: (f) => go({ filter: f, ...(f === "checkout" && { q: "" }) }),
          options: [
            { value: "", label: "All" },
            { value: "pending", label: "Waiting for host", count: counts?.pending },
            { value: "confirmed", label: "Confirmed" },
            { value: "completed", label: "Completed" },
            { value: "cancelled", label: "Cancelled" },
            { value: "checkout", label: "At checkout", count: counts?.checkout },
          ],
        }}
      />

      {loading ? (
        <RowsSkeleton what="bookings" />
      ) : failed ? (
        <div className="mt-4"><LoadError what="bookings" onRetry={retry} /></div>
      ) : (
        <>
          {rows.length > 0 && (
            <RowCard label="Bookings" head={["Guest", "Stay", "Homestay", <span key="total" className="block text-right">Total</span>, "Status"]} columns={COLUMNS}>
              {rows.map((b) => <BookingLine key={b.id} booking={b} />)}
            </RowCard>
          )}
          {holds.length > 0 && (
            <RowCard label="At checkout" head={["Homestay", "Stay", "Guest", "Ends in"]} columns={HOLD_COLUMNS}>
              {holds.map((h) => <HoldLine key={h.id} hold={h} onRelease={() => ask(h)} />)}
            </RowCard>
          )}
          {rows.length + holds.length === 0 && (
            <EmptyState
              className="mt-4"
              title={emptyTitle}
              description={emptyText}
              action={
                q ? <EmptyAction onClick={() => go({ q: "" })}>Clear search</EmptyAction>
                  : filter ? <EmptyAction onClick={() => go({ filter: "" })}>Show all bookings</EmptyAction> : undefined
              }
            />
          )}
          {data && <Pager page={data.list.page} totalPages={data.list.totalPages} onPage={(p) => go({ page: p })} />}
        </>
      )}

      <ConfirmDialog question={question} busy={busy} onCancel={() => setQuestion(null)} />
    </div>
  );
}
