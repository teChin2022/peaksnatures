import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { differenceInCalendarDays, parseISO } from "date-fns";
import { ChevronRight, CircleCheck, ListPlus, Loader2, Paperclip, Phone, StickyNote } from "lucide-react";
import { PILL_BUTTON, PRIMARY } from "@/components/dashboard/edit-panel";
import { Button } from "@/components/ui/button";
import { fmtTHB } from "@/lib/format-currency";
import { fmtDateStr } from "@/lib/format-date";
import { cn } from "@/lib/utils";
import { BookingTypeTag } from "../bookings/booking-type-tag";
import type { BookingRow } from "../bookings/bookings";

export type House = Pick<
  BookingRow,
  | "id" | "homestay_id" | "group_id" | "room_id" | "guest_name" | "guest_phone" | "check_in" | "check_out" | "num_guests" | "total_price" | "amount_paid"
  | "status" | "checked_in_at" | "checked_out_at" | "booking_source" | "easyslip_verified" | "payment_slip_hash" | "payment_slip_url" | "selected_options" | "notes"
> & { room_name: string; images: number };

export type Side = "in" | "out";

/** The houses one guest booked together that start, or end, today. */
export interface Guest {
  key: string;
  side: Side;
  houses: House[];
}

export const isDone = (house: House, side: Side) => house.status === "completed" || (side === "in" && !!house.checked_in_at);

const due = (house: House) => Math.max(0, house.total_price - house.amount_paid);
/** Cash can only be recorded while the booking is confirmed: checking out closes it. */
export const payable = (houses: House[]) => houses.filter((h) => h.status === "confirmed" && due(h) > 0);
export const owed = (houses: House[]) => houses.reduce((sum, h) => sum + due(h), 0);

const TIME = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit" });

export function GuestEntry({ guest: { key, side, houses }, busy, disabled, problem, onCash, onGo }: {
  guest: Guest;
  /** This guest's check-in is being saved. */
  busy: boolean;
  disabled: boolean;
  problem: string | null;
  onCash: () => void;
  /** Checks the guest in, or asks about checking them out. */
  onGo: () => void;
}) {
  const t = useTranslations("checkins");
  const td = useTranslations("dashboard");
  const locale = useLocale();
  const { guest_name: name, guest_phone: phone, check_in, check_out, id } = houses[0];
  const out = side === "out";

  const total = houses.reduce((sum, h) => sum + h.total_price, 0);
  const balance = owed(houses);
  const finished = houses.filter((h) => isDone(h, side));
  const done = finished.length === houses.length;
  const time = finished.map((h) => (out ? h.checked_out_at : h.checked_in_at)).filter((at) => at !== null).sort().at(-1);

  const house = (h: House, text: string) => (houses.length > 1 ? `${h.room_name}: ${text}` : text);
  const images = houses.reduce((sum, h) => sum + h.images, 0);
  const prepare = out ? [] : [
    ...houses.flatMap((h) => (h.selected_options ?? []).map((o) => [ListPlus, house(h, o.name)] as const)),
    // Houses booked together carry the same note.
    ...[...new Set(houses.map((h) => h.notes?.trim()))].flatMap((note) => (note ? [[StickyNote, note] as const] : [])),
    ...(images > 0 ? [[Paperclip, t("chatImages", { count: images })] as const] : []),
  ];

  const cash = payable(houses).length > 0 && (
    <Button
      id={`${key}-cash`}
      aria-label={t("cashGuest", { guest: name })}
      variant={out && !done ? "default" : "outline"}
      disabled={disabled}
      onClick={onCash}
      className={cn(out && !done ? PRIMARY : PILL_BUTTON, "px-2.5 sm:w-[116px]")}
    >
      {t("cash")}
    </Button>
  );
  // Someone who still owes pays before leaving, so there the cash button leads.
  const second = out && !!cash;
  const go = !done && (
    <Button
      id={`${key}-go`}
      aria-label={t(out ? "checkOutGuest" : "checkInGuest", { guest: name })}
      variant={second ? "outline" : "default"}
      disabled={disabled}
      onClick={onGo}
      className={cn(second ? PILL_BUTTON : PRIMARY, "px-2.5 max-sm:order-last sm:w-[116px]")}
    >
      {busy && <Loader2 className="animate-spin" aria-hidden />}
      {t(out ? "checkOut" : "checkIn")}
    </Button>
  );

  return (
    <li className="relative px-4 pt-3.5 pb-4 sm:grid sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-x-5 sm:px-5 sm:py-[18px]">
      <div className="relative min-w-0 text-sm leading-[1.5] text-earth-700 tabular-nums">
        <h3 className="flex flex-wrap items-center gap-x-2 gap-y-1 text-base leading-[1.4] font-semibold text-earth-900 max-sm:pr-12">
          {/* The whole description opens the booking; the call link and the buttons stay outside it. */}
          <Link
            href={`/dashboard/bookings?booking=${id}`}
            aria-label={t("openBooking", { guest: name })}
            className="min-w-0 [overflow-wrap:anywhere] underline-offset-4 outline-none after:absolute after:-inset-x-4 after:-top-3.5 after:-bottom-1.5 after:rounded-[18px] hover:underline focus-visible:after:ring-2 focus-visible:after:ring-brand focus-visible:after:ring-inset sm:after:-inset-x-5 sm:after:-inset-y-[18px]"
          >
            {name}
            <ChevronRight className="ml-0.5 inline h-4 w-4 align-[-2px] text-earth-600" aria-hidden />
          </Link>
          <BookingTypeTag booking={houses[0]} />
        </h3>
        <p className="mt-0.5">
          <b className="font-medium text-earth-900">{houses.map((h) => h.room_name).join(", ")}</b>
          {" · "}
          <span className="whitespace-nowrap">{td("peopleCount", { count: houses.reduce((sum, h) => sum + h.num_guests, 0) })}</span>
          {!out && (
            <>
              {" · "}
              <span className="whitespace-nowrap">
                {houses.every((h) => h.check_out === check_out)
                  ? t("stayUntil", { nights: differenceInCalendarDays(parseISO(check_out), parseISO(check_in)), date: fmtDateStr(check_out, "EEE d MMM", locale) })
                  : td("housesDatesDiffer", { count: houses.length })}
              </span>
            </>
          )}
        </p>
        <p className="mt-0.5">
          {balance > 0
            ? t.rich("owes", { amount: fmtTHB(balance), total: fmtTHB(total), b: (chunks) => <b className="font-semibold text-amber-800">{chunks}</b> })
            : t("paidInFull", { amount: fmtTHB(total) })}
        </p>
        {!done && finished.length > 0 && (
          <p className="mt-0.5 text-brand">{t(out ? "someCheckedOut" : "someCheckedIn", { houses: finished.map((h) => h.room_name).join(", ") })}</p>
        )}
        {prepare.length > 0 && (
          <ul className="mt-2.5 grid gap-1.5 text-earth-900">
            {prepare.map(([Icon, text], i) => (
              <li key={i} className="grid grid-cols-[16px_minmax(0,1fr)] gap-2 [overflow-wrap:anywhere] whitespace-pre-line">
                <Icon className="mt-[3px] h-4 w-4 text-earth-600" aria-hidden />
                {text}
              </li>
            ))}
          </ul>
        )}
      </div>

      {phone && (
        <a
          href={`tel:${phone}`}
          aria-label={t("call", { guest: name, phone })}
          className="z-[1] rounded-full text-brand outline-none hover:bg-earth-100 focus-visible:ring-2 focus-visible:ring-brand max-sm:absolute max-sm:top-2 max-sm:right-2.5 max-sm:grid max-sm:h-11 max-sm:w-11 max-sm:place-items-center sm:relative sm:mt-1 sm:-mb-2.5 sm:-ml-2.5 sm:inline-flex sm:h-10 sm:items-center sm:gap-1.5 sm:justify-self-start sm:px-2.5"
        >
          <Phone className="h-5 w-5 sm:h-4 sm:w-4" aria-hidden />
          <span className="hidden text-sm font-medium tabular-nums sm:inline">{phone}</span>
        </a>
      )}

      <div className="mt-3.5 grid grid-cols-2 items-center gap-2 sm:col-start-2 sm:row-span-2 sm:row-start-1 sm:mt-0 sm:grid-cols-1 sm:justify-items-end sm:self-start max-sm:[&>:only-child]:col-span-2">
        {done && (
          <p id={`${key}-done`} tabIndex={-1} className="flex min-h-7 items-center gap-1.5 text-sm font-medium text-brand tabular-nums outline-none sm:whitespace-nowrap">
            <CircleCheck className="h-[18px] w-[18px] shrink-0" aria-hidden />
            {time
              ? t(out ? "checkedOutAt" : "checkedInAt", { time: TIME.format(new Date(time)) })
              : t(out ? "checkedOut" : "checkedIn")}
          </p>
        )}
        {second ? <>{cash}{go}</> : <>{go}{cash}</>}
      </div>

      {problem && <p role="alert" className="mt-3 rounded-[10px] bg-red-50 px-3 py-2.5 text-sm text-red-700 sm:col-span-2">{problem}</p>}
    </li>
  );
}
