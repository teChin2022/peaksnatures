"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useTranslations, useLocale } from "next-intl";
import { addDays, addMonths, differenceInCalendarDays, format, isBefore, isSameDay, parseISO, startOfToday } from "date-fns";
import { th as thLocale } from "date-fns/locale";
import { Loader2 } from "lucide-react";
import { stayText } from "@/app/dashboard/bookings/bookings";
import { dayAfter } from "@/app/dashboard/calendar/timeline";
import { BOOKED_DAY_MODIFIER } from "@/components/booking/calendar-legend";
import { FOCUS, LABEL, NUMBER, PILL_BUTTON, PRIMARY, TextField } from "@/components/dashboard/edit-panel";
import { fetchAvailability, type Availability } from "@/components/dashboard/quick-booking-dialog";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { billingTodayStr } from "@/lib/billing-dates";
import { firstUnavailableNight, getStayNightKeys, unavailableNightsForRoom } from "@/lib/booking-dates";
import { fmtTHB } from "@/lib/format-currency";
import { fmtDate, fmtDateStr, fmtStay } from "@/lib/format-date";
import { hostErrorKey } from "@/lib/host-error";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

export interface ChangeQuickBookingTarget {
  id: string;
  homestay_id: string;
  room_id: string | null;
  room_name: string;
  guest_name: string;
  num_guests: number;
  check_in: string;
  check_out: string;
  total_price: number;
  amount_paid: number;
}

interface ChangeQuickBookingDialogProps {
  /** Mount one per booking (key by id): the form starts from the booking. */
  booking: ChangeQuickBookingTarget;
  /** The houses of the booking's own homestay. */
  rooms: { id: string; name: string; price_per_night: number; max_guests: number }[];
  /** Houses of the same booking that stay where they are. */
  otherHouses?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
}

/** Refusals about the chosen house, said on its row. The rest are said by the save button. */
const HOUSE_ERRORS = {
  DATES_UNAVAILABLE: "datesUnavailable",
  DATES_BLOCKED: "datesBlocked",
  DATES_HELD: "datesHeld",
} as const;
type HouseError = keyof typeof HOUSE_ERRORS;

const ALERT = "rounded-[10px] bg-red-50 px-3 py-2.5 text-sm font-medium text-red-700";
const FULL_DAY = "bg-earth-200 text-earth-700 line-through decoration-earth-500 decoration-2";
const FULL_DAY_MODIFIER =
  "[&_.day-btn]:bg-earth-200! [&_.day-btn]:text-earth-700! [&_.day-btn]:line-through [&_.day-btn]:decoration-earth-500 [&_.day-btn]:decoration-2";
const MONTH_BUTTON = cn("grid size-11 place-items-center rounded-full text-earth-700 transition-colors hover:bg-earth-100 aria-disabled:pointer-events-none aria-disabled:opacity-40", FOCUS);
const NEW = "font-semibold text-brand";

const bold = (chunks: ReactNode) => <b className="font-semibold">{chunks}</b>;

/** Taken nights in words: "15 ก.พ.", "14 และ 15 ก.พ.", "19–22 ก.พ."; nights apart from each other are listed. */
function nightsText(nights: string[], locale: string, two: (first: string, last: string) => string): string {
  const runs: string[][] = [];
  for (const night of nights) {
    const run = runs.at(-1);
    if (run && dayAfter(run.at(-1)!) === night) run.push(night);
    else runs.push([night]);
  }
  return runs
    .map((run) => {
      const [first, last] = [run[0], run.at(-1)!];
      if (run.length === 1) return fmtDateStr(first, "d MMM", locale);
      if (run.length > 2) return fmtStay(first, last, locale);
      return two(fmtDateStr(first, first.slice(0, 7) === last.slice(0, 7) ? "d" : "d MMM", locale), fmtDateStr(last, "d MMM", locale));
    })
    .join(", ");
}

/** The booking on one line, before or after the change. What is new stands out. */
function Line({ label, house, stay, price, changed }: {
  label: string;
  house: string;
  stay: string;
  price: string;
  changed?: { house: boolean; stay: boolean; price: boolean };
}) {
  return (
    <div className={cn("grid grid-cols-[40px_minmax(0,1fr)_auto] gap-2 leading-6", changed ? "text-earth-900" : "text-earth-700")}>
      <dt>{label}</dt>
      <dd className="flex min-w-0">
        <span className={cn("truncate", changed?.house && NEW)}>{house}</span>
        <span className="mx-1.5" aria-hidden>·</span>
        <span className={cn("shrink-0 whitespace-nowrap", changed?.stay && NEW)}>{stay}</span>
      </dd>
      <dd className={cn(changed?.price && NEW)}>{price}</dd>
    </div>
  );
}

/**
 * The host moves a booking they entered (จองด่วน) to another house or dates
 * and sets the agreed price. The guest is not told; the host does that.
 */
export function ChangeQuickBookingDialog({
  booking,
  rooms,
  otherHouses = 0,
  open,
  onOpenChange,
  onSuccess,
}: ChangeQuickBookingDialogProps) {
  const t = useTranslations("dashboard");
  const th = useTranslations("hostErrors");
  const tc = useTranslations("dashboardCalendar");
  const locale = useLocale();

  const [roomId, setRoomId] = useState(booking.room_id ?? "");
  const [checkIn, setCheckIn] = useState(() => parseISO(booking.check_in));
  const [checkOut, setCheckOut] = useState(() => parseISO(booking.check_out));
  // Which date the open calendar is for
  const [picking, setPicking] = useState<"in" | "out" | null>(null);
  const [month, setMonth] = useState(checkIn);
  const [priceFrom, setPriceFrom] = useState<"old" | "usual" | "typed">("old");
  const [typed, setTyped] = useState("");
  const [saving, setSaving] = useState(false);
  // Why the last save was refused: about the chosen house, or anything else
  const [refusal, setRefusal] = useState<{ house: HouseError } | { text: string } | null>(null);
  // null while loading, "failed" when a read failed: the route still checks the dates on save
  const [availability, setAvailability] = useState<Availability | "failed" | null>(null);

  const roomIdsKey = rooms.map((r) => r.id).join(",");
  const reloadAvailability = useCallback(
    () =>
      fetchAvailability([booking.homestay_id], roomIdsKey.split(",")).then(
        (a) => setAvailability(a ?? "failed"),
        () => setAvailability("failed"),
      ),
    [booking.homestay_id, roomIdsKey],
  );
  useEffect(() => {
    if (roomIdsKey) void reloadAvailability();
  }, [roomIdsKey, reloadAvailability]);

  // The save button stays on screen, so the host may be far below the house it is about.
  const refusedHouse = refusal && "house" in refusal ? refusal.house : null;
  useEffect(() => {
    if (refusedHouse) document.getElementById("cb-houses")?.scrollIntoView({ block: "nearest" });
  }, [refusedHouse]);

  // Nights each house can't take. The booking's own don't count: it is the one moving.
  const avail = availability && availability !== "failed" ? availability : null;
  const others = avail?.booked.filter((b) => b.id !== booking.id) ?? [];
  const taken = new Map(
    rooms.map((r) => [r.id, unavailableNightsForRoom(r.id, avail?.quantity[r.id] ?? 1, others, avail?.blocked ?? [])]),
  );
  const takenBy = (id: string) => taken.get(id) ?? new Set<string>();
  const anyFree = (from: Date, to: Date) => rooms.some((r) => !firstUnavailableNight(takenBy(r.id), from, to));

  const nights = differenceInCalendarDays(checkOut, checkIn);
  const nightsMore = nights - differenceInCalendarDays(parseISO(booking.check_out), parseISO(booking.check_in));
  const stayNights = getStayNightKeys(checkIn, checkOut);
  const takenNights = (id: string) => stayNights.filter((night) => takenBy(id).has(night));
  const noneFree = !anyFree(checkIn, checkOut);

  const newCheckIn = format(checkIn, "yyyy-MM-dd");
  const newCheckOut = format(checkOut, "yyyy-MM-dd");
  const movesHouse = roomId !== booking.room_id;
  const movesDates = newCheckIn !== booking.check_in || newCheckOut !== booking.check_out;
  const changed = movesHouse || movesDates;

  const room = rooms.find((r) => r.id === roomId);
  const usualPrice = (room?.price_per_night ?? 0) * nights;
  const price = priceFrom === "typed" ? typed : String(priceFrom === "usual" && changed ? usualPrice : booking.total_price);
  const priceNum = parseInt(price, 10);
  const priceValid = price !== "" && Number.isInteger(priceNum) && priceNum >= 0;
  const newPrice = priceValid && priceNum !== booking.total_price;
  const owed = priceValid ? priceNum - booking.amount_paid : 0;
  // Saving records no more paid than the price (approve_date_change_atomic).
  const refund = changed ? Math.max(0, -owed) : 0;

  // Why the button is greyed
  const blocker = noneFree
    ? t("changeBookingPickFreeDates")
    : !room || takenNights(roomId).length > 0
      ? t("changeBookingPickFreeHouse")
      : !priceValid
        ? t("changeBookingPriceMissing")
        : !changed
          ? // The route moves a booking; it does not reprice one that stays put.
            t(newPrice ? "changeBookingPriceOnly" : "changeBookingNothingNew")
          : null;
  // What the host may have missed further up
  const warning = blocker
    ? null
    : refund > 0
      ? t("changeBookingRefund", { amount: fmtTHB(refund) })
      : nightsMore !== 0 && !newPrice
        ? t(nightsMore > 0 ? "changeBookingSamePriceMore" : "changeBookingSamePriceFewer", { count: Math.abs(nightsMore) })
        : null;

  const today = startOfToday();
  const isPast = (day: Date) => isBefore(day, today);
  const isFull = (day: Date) => !isPast(day) && !anyFree(day, addDays(day, 1));
  const isTaken = (day: Date) => !isPast(day) && takenBy(roomId).has(format(day, "yyyy-MM-dd"));
  const isEnd = (day: Date) => isSameDay(day, checkIn) || isSameDay(day, checkOut);
  const dayLabel = (day: Date) =>
    [
      fmtDate(day, "EEEE d MMMM yyyy", locale),
      isSameDay(day, checkIn) ? t("stayCheckIn") : isSameDay(day, checkOut) && t("stayCheckOut"),
      isFull(day) ? t("changeBookingAllTaken") : isTaken(day) && t("changeBookingHouseTaken", { house: room?.name ?? "" }),
    ].filter(Boolean).join(", ");

  const togglePicking = (side: "in" | "out") => {
    setPicking(picking === side ? null : side);
    setMonth(side === "in" ? checkIn : checkOut);
  };
  const closeCalendar = () => {
    document.getElementById(`cb-check${picking}`)?.focus();
    setPicking(null);
  };
  const pickDay = (day: Date) => {
    setRefusal(null);
    if (picking === "in") {
      // A stay that moves usually keeps its length.
      setCheckIn(day);
      setCheckOut(addDays(day, nights));
      setMonth(day);
      setPicking("out");
    } else {
      setCheckOut(day);
      closeCalendar();
    }
  };

  const handleSubmit = async () => {
    if (blocker || saving) return;
    setSaving(true);
    setRefusal(null);
    try {
      const res = await fetch("/api/bookings/change-dates/host", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          booking_id: booking.id,
          new_room_id: roomId,
          new_check_in: newCheckIn,
          new_check_out: newCheckOut,
          total_price: priceNum,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        const code: unknown = data?.error;
        const hostKey = hostErrorKey(data);
        if (typeof code === "string" && Object.hasOwn(HOUSE_ERRORS, code)) {
          setRefusal({ house: code as HouseError });
          void reloadAvailability();
        } else {
          setRefusal({ text: code === "PENDING_EXISTS" ? t("changeBookingPendingExists") : hostKey ? th(hostKey) : t("changeBookingFailed") });
        }
        return;
      }
      toast.success(t("changeBookingSuccess"));
      onOpenChange(false);
      onSuccess?.();
    } catch {
      setRefusal({ text: t("changeBookingFailed") });
    } finally {
      setSaving(false);
    }
  };

  const dateField = (side: "in" | "out", label: string, date: Date) => (
    <button
      id={`cb-check${side}`}
      type="button"
      aria-expanded={picking === side}
      aria-controls="cb-calendar"
      onClick={() => togglePicking(side)}
      className={cn(
        "relative min-h-14 min-w-0 cursor-pointer rounded-[9px] px-3 py-1.5 text-left tabular-nums hover:bg-earth-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand",
        side === "out" && !picking && "before:absolute before:inset-y-2.5 before:left-0 before:border-l before:border-earth-200",
        picking === side && "bg-brand-50 ring-2 ring-brand hover:bg-brand-50",
      )}
    >
      <span className="block text-xs text-earth-700">{label}</span>
      <span className="block text-[15px] leading-6 font-medium whitespace-nowrap text-earth-900 sm:text-base">{fmtDate(date, "EEE d MMM yyyy", locale)}</span>
    </button>
  );

  const priceChoice = (from: "old" | "usual", label: ReactNode, value: number) => (
    <button
      type="button"
      aria-pressed={priceValid && priceNum === value}
      onClick={() => setPriceFrom(from)}
      className={cn(
        "min-h-10 cursor-pointer rounded-full border px-3.5 text-sm transition-colors",
        FOCUS,
        priceValid && priceNum === value ? "border-brand bg-brand-50 text-brand" : "border-earth-300 bg-white text-earth-800 hover:border-earth-500",
      )}
    >
      {label}
    </button>
  );

  return (
    <Dialog open={open} onOpenChange={(o) => !saving && onOpenChange(o)}>
      <DialogContent
        // Phones: a sheet at the thumb, the width of the screen.
        className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden rounded-[18px] border-0 p-0 max-sm:top-auto max-sm:bottom-0 max-sm:max-h-[94dvh] max-sm:max-w-none max-sm:translate-y-0 max-sm:rounded-b-none max-sm:data-[state=closed]:slide-out-to-bottom max-sm:data-[state=closed]:zoom-out-100 max-sm:data-[state=open]:slide-in-from-bottom max-sm:data-[state=open]:zoom-in-100 sm:max-w-md"
        onEscapeKeyDown={(e) => {
          if (!picking) return;
          e.preventDefault();
          closeCalendar();
        }}
      >
        <DialogHeader className="gap-0.5 px-4 pt-4 pr-14 pb-2.5 text-left sm:px-6 sm:pt-5 sm:pb-3">
          <DialogTitle className="leading-[1.4] text-earth-900">{t("changeBookingTitle")}</DialogTitle>
          <DialogDescription className="break-words text-earth-700">
            {booking.guest_name} · {t("qbGuestCount", { count: booking.num_guests })}
            {otherHouses > 0 && <span className="block">{t("changeBookingMoveOne", { house: booking.room_name, count: otherHouses })}</span>}
          </DialogDescription>
        </DialogHeader>

        <div className="grid min-h-0 flex-1 content-start gap-5 overflow-y-auto px-4 pt-1 pb-5 sm:px-6 [&>*]:min-w-0">
          <div role="group" aria-labelledby="cb-dates">
            <div className="flex justify-between gap-3 text-sm text-earth-700">
              <p id="cb-dates" className={LABEL}>{t("changeBookingDates")}</p>
              <p className="tabular-nums">
                {t("nightsCount", { count: nights })}
                {nightsMore !== 0 && (
                  <span className={cn("ml-2", NEW)}>
                    {t(nightsMore > 0 ? "changeBookingNightsMore" : "changeBookingNightsFewer", { count: Math.abs(nightsMore) })}
                  </span>
                )}
              </p>
            </div>
            <div className="grid grid-cols-2 rounded-[10px] border border-input bg-white">
              {dateField("in", t("stayCheckIn"), checkIn)}
              {dateField("out", t("stayCheckOut"), checkOut)}
            </div>
            <div id="cb-calendar">
              {picking && (
                <div className="mt-3 border-b border-earth-200 pb-1">
                  <p role="status" className="text-sm font-medium text-pretty text-brand">
                    {t(picking === "in" ? "changeBookingAskIn" : "changeBookingAskOut", { count: nights })}
                  </p>
                  <Calendar
                    // A fresh one per date, so the focus lands on a day that can be picked.
                    key={picking}
                    autoFocus
                    mode="range"
                    selected={{ from: checkIn, to: checkOut }}
                    onSelect={(_, day) => pickDay(day)}
                    month={month}
                    onMonthChange={setMonth}
                    locale={locale === "th" ? thLocale : undefined}
                    captionLayout="dropdown"
                    startMonth={today}
                    endMonth={addMonths(today, 24)}
                    showOutsideDays={false}
                    formatters={{ formatMonthDropdown: (date) => fmtDate(date, "LLLL", locale) }}
                    labels={{ labelDayButton: dayLabel, labelPrevious: () => tc("prevMonth"), labelNext: () => tc("nextMonth") }}
                    // Any night some house is free can be picked; the list below says which. A taken night can still
                    // be the check-out: the guest leaves that morning.
                    disabled={(day) =>
                      isPast(day) || (picking === "in" ? !anyFree(day, addDays(day, 1)) : day <= checkIn || !anyFree(checkIn, day))
                    }
                    modifiers={{ full: (day) => isFull(day) && !isEnd(day), taken: (day) => isTaken(day) && !isFull(day) && !isEnd(day) }}
                    modifiersClassNames={{ full: FULL_DAY_MODIFIER, taken: BOOKED_DAY_MODIFIER }}
                    className="p-0 tabular-nums [&_.day-btn]:text-[15px]"
                    classNames={{
                      month: "flex w-full flex-col",
                      month_grid: "w-full border-collapse",
                      month_caption: "flex h-11 w-full items-center justify-center px-12",
                      dropdowns: "flex h-11 items-center justify-center gap-1.5",
                      caption_label: "text-base font-semibold text-earth-900 select-none [&>svg]:hidden",
                      nav: "absolute inset-x-0 top-0 -mx-2 flex justify-between",
                      button_previous: MONTH_BUTTON,
                      button_next: MONTH_BUTTON,
                      weekday: "flex-1 py-1 text-center text-xs font-normal text-earth-600 select-none",
                      week: "mt-0.5 flex w-full",
                    }}
                  />
                  <div className="flex items-center justify-between gap-3 py-2">
                    <p className="flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-earth-700">
                      {room && (
                        <span className="flex items-center gap-1.5">
                          <span className="size-3.5 shrink-0 rounded-full bg-red-100" aria-hidden />
                          {t("changeBookingHouseTaken", { house: room.name })}
                        </span>
                      )}
                      <span className="flex items-center gap-1.5">
                        <span className={cn("size-3.5 shrink-0 rounded-full", FULL_DAY)} aria-hidden />
                        {t("changeBookingAllTaken")}
                      </span>
                    </p>
                    <Button type="button" variant="outline" className={PILL_BUTTON} onClick={closeCalendar}>{t("changeBookingDone")}</Button>
                  </div>
                </div>
              )}
            </div>
          </div>

          <fieldset id="cb-houses" aria-busy={!availability}>
            <legend className={LABEL}>{t("selectRoomLabel")}</legend>
            {noneFree && <p role="alert" className={cn(ALERT, "mb-2")}>{t("changeBookingNoneFree", { count: nights })}</p>}
            <div className="divide-y divide-earth-200 overflow-hidden rounded-[10px] border border-input">
              {rooms.map((r) => {
                const checked = r.id === roomId;
                const nightsTaken = takenNights(r.id);
                const full = nightsTaken.length > 0;
                const refused = checked ? refusedHouse : null;
                const wrong = checked && (full || !!refused);
                const small = r.max_guests > 0 && booking.num_guests > r.max_guests;
                return (
                  <label
                    key={r.id}
                    data-house={r.id}
                    className={cn(
                      "flex min-h-[58px] items-center gap-3 py-2 pr-3.5 pl-3",
                      wrong ? "cursor-pointer bg-red-50" : checked ? "cursor-pointer bg-brand-50" : full ? "cursor-not-allowed" : "cursor-pointer hover:bg-earth-50",
                    )}
                  >
                    <input
                      type="radio"
                      name="cb-house"
                      value={r.id}
                      checked={checked}
                      disabled={full && !checked}
                      onChange={() => {
                        setRoomId(r.id);
                        setRefusal(null);
                      }}
                      className={cn(
                        "h-5 w-5 shrink-0 cursor-[inherit] appearance-none rounded-full border border-earth-500 bg-white checked:border-[6px] disabled:border-earth-300 disabled:bg-earth-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand",
                        wrong ? "checked:border-red-700" : "checked:border-brand",
                      )}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2 leading-[22px]">
                        <span className={cn("min-w-0 text-[15px] break-words", full && !checked ? "text-earth-600" : "font-medium text-earth-900")}>{r.name}</span>
                        {r.id === booking.room_id && (
                          <span className="shrink-0 rounded-full bg-earth-100 px-2 text-xs leading-5 font-medium text-earth-800">{t("changeBookingSameHouse")}</span>
                        )}
                      </span>
                      <span
                        className={cn(
                          "block text-xs leading-[18px] tabular-nums",
                          wrong ? "font-medium text-red-700" : full ? "text-earth-600" : small ? "font-medium text-amber-800" : "text-earth-700",
                        )}
                      >
                        {full
                          ? t("changeBookingNotFree", { nights: nightsText(nightsTaken, locale, (first, last) => t("changeBookingTwoNights", { first, last })) })
                          : refused
                            ? t(HOUSE_ERRORS[refused])
                            : small
                              ? t("changeBookingTooSmall", { max: r.max_guests })
                              : t("qbHouseInfo", { price: r.price_per_night.toLocaleString(), max: r.max_guests })}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
            {refusedHouse && (
              <p id="cb-refused" role="alert" className={cn(ALERT, "mt-2")}>
                {t(refusedHouse === "DATES_HELD" ? "changeBookingNotSavedHeld" : "changeBookingNotSaved")}
              </p>
            )}
            {availability === "failed" && <p className="mt-2 text-xs text-earth-700">{t("qbAvailabilityFailed")}</p>}
          </fieldset>

          <div>
            <TextField
              id="cb-price"
              label={t(otherHouses > 0 ? "changeBookingHousePrice" : "changeBookingPriceLabel")}
              prefix="฿"
              type="number"
              inputMode="numeric"
              min={0}
              value={price}
              onChange={(e) => {
                setPriceFrom("typed");
                setTyped(e.target.value);
              }}
              aria-describedby="cb-price-hint"
              className={cn(NUMBER, "pl-4.5 tabular-nums")}
            />
            {changed && usualPrice > 0 && usualPrice !== booking.total_price && (
              <div role="group" aria-label={t("changeBookingFillPrice")} className="mt-2 flex flex-wrap gap-2 tabular-nums">
                {priceChoice("old", t.rich("changeBookingOldPrice", { amount: fmtTHB(booking.total_price), b: bold }), booking.total_price)}
                {priceChoice("usual", t.rich("changeBookingUsualPrice", { count: nights, amount: fmtTHB(usualPrice), b: bold }), usualPrice)}
              </div>
            )}
            <div id="cb-price-hint" className="mt-2 text-sm text-earth-700 tabular-nums">
              {!priceValid ? (
                t("changeBookingPriceZero")
              ) : refund > 0 ? (
                <p className="rounded-[10px] bg-amber-50 px-3 py-2.5 text-pretty text-amber-800">
                  {t.rich("changeBookingOverpaid", { paid: fmtTHB(booking.amount_paid), extra: fmtTHB(refund), price: fmtTHB(priceNum), b: bold })}
                </p>
              ) : (
                <>
                  {t("paidSoFar")} {fmtTHB(booking.amount_paid)}
                  {" · "}
                  {owed > 0 ? <span className="font-semibold text-amber-800">{t("owesAmount", { amount: fmtTHB(owed) })}</span> : t("paymentFull")}
                </>
              )}
            </div>
          </div>

          <p className="border-t border-earth-200 pt-4 text-xs leading-[1.55] text-pretty text-earth-700">{t("changeBookingCommission")}</p>
        </div>

        {/* Always in view: the booking as it is, as it will be, and the way to save it */}
        <div className="border-t border-earth-200 px-4 pt-2.5 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:px-6 sm:pt-3 sm:pb-4">
          <dl className="text-sm tabular-nums">
            <Line
              label={t(changed ? "changeBookingBefore" : "changeBookingNow")}
              house={booking.room_name}
              stay={stayText(booking.check_in, booking.check_out, billingTodayStr(), locale)}
              price={fmtTHB(booking.total_price)}
            />
            {changed && (
              <Line
                label={t("changeBookingAfter")}
                house={room?.name ?? "—"}
                stay={stayText(newCheckIn, newCheckOut, billingTodayStr(), locale)}
                price={priceValid ? fmtTHB(priceNum) : "—"}
                changed={{ house: movesHouse, stay: movesDates, price: newPrice }}
              />
            )}
          </dl>
          <Button className={cn(PRIMARY, "mt-2.5 h-12 w-full font-semibold lg:h-12")} onClick={handleSubmit} disabled={!!blocker || saving} aria-describedby="cb-note">
            {saving && <Loader2 className="animate-spin" aria-hidden />}
            {t("changeBookingSave")}
          </Button>
          <p
            id="cb-note"
            role="status"
            className={cn(
              "mt-2 text-center text-balance",
              refusal && "text" in refusal ? "text-sm font-medium text-red-700" : warning ? "text-sm font-medium text-amber-800" : "text-xs text-earth-700",
            )}
          >
            {refusal && "text" in refusal ? refusal.text : (blocker ?? warning ?? t("changeBookingGuestNote"))}
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
