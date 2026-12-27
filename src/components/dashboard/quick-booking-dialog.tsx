"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations, useLocale } from "next-intl";
import { format, startOfToday, addMonths, parseISO } from "date-fns";
import { th as thLocale } from "date-fns/locale";
import { fmtDate } from "@/lib/format-date";
import {
  CalendarIcon,
  Check,
  Loader2,
  Minus,
  Plus,
  Info,
  ShieldAlert,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { toast } from "sonner";
import { isValidEmail, isValidIntlPhone, sanitizeIntlPhoneInput } from "@/lib/utils";
import { hostErrorKey } from "@/lib/host-error";
import { createClient } from "@/lib/supabase/client";
import { billingTodayStr } from "@/lib/billing-dates";
import {
  firstUnavailableNight,
  makeStayDisabledMatcher,
  unavailableNightsForRoom,
} from "@/lib/booking-dates";
import { BOOKED_DAY_MODIFIER, CalendarLegend, LEGEND_SWATCH } from "@/components/booking/calendar-legend";

interface Room {
  id: string;
  name: string;
  price_per_night: number;
  max_guests: number;
  /** Set when the host's houses span several homestays: the booking files under the house's own. */
  homestay_id?: string;
}

interface QuickBookingDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  homestayId: string;
  rooms: Room[];
  /** After the dialog closes with something saved: a refetch while it is open would reset the form. */
  onSuccess?: () => void;
  defaultCheckIn?: Date;
  defaultCheckOut?: Date;
  /** Ticks a house, e.g. the one the calendar is filtered to. */
  defaultRoomId?: string;
}

export interface Availability {
  booked: { id: string; room_id: string | null; check_in: string; check_out: string }[];
  blocked: { homestay_id: string; room_id: string | null; date: string }[];
  quantity: Record<string, number>;
}

type DatesError = "DATES_UNAVAILABLE" | "DATES_BLOCKED" | "DATES_HELD" | "DATES_REQUESTED";

/**
 * The houses' taken nights, read fresh with the host's own session (the public
 * availability route is cached for 60s). Null when a read fails: the route
 * still checks the dates on submit.
 */
export async function fetchAvailability(homestayIds: string[], roomIds: string[]): Promise<Availability | null> {
  const supabase = createClient();
  const today = billingTodayStr();
  const [booked, blocked, rooms] = await Promise.all([
    supabase
      .from("bookings")
      .select("room_id, check_in, check_out, id")
      .in("room_id", roomIds)
      .in("status", ["pending", "confirmed", "verified"])
      .gte("check_out", today),
    supabase.from("blocked_dates").select("homestay_id, room_id, date").in("homestay_id", homestayIds).gte("date", today),
    supabase.from("rooms").select("id, quantity").in("id", roomIds),
  ]);
  if (booked.error || blocked.error || rooms.error) return null;
  const quantities = (rooms.data as unknown as { id: string; quantity: number | null }[] | null) ?? [];
  return {
    booked: (booked.data as unknown as Availability["booked"] | null) ?? [],
    blocked: (blocked.data as unknown as Availability["blocked"] | null) ?? [],
    quantity: Object.fromEntries(quantities.map((r) => [r.id, r.quantity || 1])),
  };
}

const BOOKING_SOURCES = [
  { value: "walk_in", labelKey: "sourceWalkIn" },
  { value: "phone", labelKey: "sourcePhone" },
  { value: "booking_com", labelKey: "sourceBookingCom" },
  { value: "agoda", labelKey: "sourceAgoda" },
  { value: "airbnb", labelKey: "sourceAirbnb" },
  { value: "trip_com", labelKey: "sourceTripCom" },
  { value: "other", labelKey: "sourceOther" },
] as const;

const DEFAULT_GUESTS = 2;

export function QuickBookingDialog({
  open,
  onOpenChange,
  homestayId,
  rooms,
  onSuccess,
  defaultCheckIn,
  defaultCheckOut,
  defaultRoomId,
}: QuickBookingDialogProps) {
  const t = useTranslations("dashboard");
  const th = useTranslations("hostErrors");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();

  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  // Ticked houses: house id → its guests
  const [houses, setHouses] = useState<Record<string, number>>({});
  const [checkIn, setCheckIn] = useState<Date | undefined>(defaultCheckIn);
  const [checkOut, setCheckOut] = useState<Date | undefined>(defaultCheckOut);
  const [totalPrice, setTotalPrice] = useState("");
  const [amountPaid, setAmountPaid] = useState("");
  const [paidTouched, setPaidTouched] = useState(false);
  const [bookingSource, setBookingSource] = useState("");
  const [notes, setNotes] = useState("");
  // Which button is saving
  const [saving, setSaving] = useState<"close" | "more" | null>(null);
  // Saved with "save and add another" since the dialog opened, newest first
  const [saved, setSaved] = useState<{ name: string; house: string }[]>([]);
  // The platform carried over from the last save: not something typed for this guest
  const [carriedSource, setCarriedSource] = useState("");
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [checkOutOpen, setCheckOutOpen] = useState(false);
  // null while loading, "failed" when a read failed
  const [availability, setAvailability] = useState<Availability | "failed" | null>(null);
  const [phoneError, setPhoneError] = useState("");
  const [emailError, setEmailError] = useState("");
  // The house the server refused, and why
  const [datesError, setDatesError] = useState<{ code: DatesError; houseId: string } | null>(null);
  const [discardOpen, setDiscardOpen] = useState(false);
  // Set when a check-in pick should carry straight on to the check-out picker.
  const openCheckOutNext = useRef(false);
  const bodyRef = useRef<HTMLDivElement>(null);

  const homestayOf = (id: string) => rooms.find((r) => r.id === id)?.homestay_id ?? homestayId;
  const roomIdsKey = rooms.map((r) => r.id).join(",");
  const homestayIdsKey = [...new Set(rooms.map((r) => r.homestay_id ?? homestayId))].join(",");
  const reloadAvailability = useCallback(
    () =>
      fetchAvailability(homestayIdsKey.split(","), roomIdsKey.split(",")).then(
        (a) => setAvailability(a ?? "failed"),
        () => setAvailability("failed"),
      ),
    [homestayIdsKey, roomIdsKey],
  );
  useEffect(() => {
    if (open && roomIdsKey) void reloadAvailability();
  }, [open, roomIdsKey, reloadAvailability]);

  // The server's own block check (the one the route applies), asked on opening so a blocked
  // host is not left to fill the form for a 403. Fails open: the route still refuses.
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    if (!open) return;
    let live = true;
    fetch("/api/host/profile")
      .then((r) => (r.ok ? r.json() : null))
      .then((p: { bookingBlocked?: boolean | null } | null) => {
        if (live) setBlocked(p?.bookingBlocked === true);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [open]);

  // Everything typed for one guest; the platform is left to the caller. An only house stays ticked.
  const clearGuest = useCallback(() => {
    setGuestName("");
    setGuestPhone("");
    setGuestEmail("");
    setHouses(rooms.length === 1 ? { [rooms[0].id]: DEFAULT_GUESTS } : {});
    setCheckIn(undefined);
    setCheckOut(undefined);
    setTotalPrice("");
    setAmountPaid("");
    setPaidTouched(false);
    setNotes("");
    setPhoneError("");
    setEmailError("");
    setDatesError(null);
    setDiscardOpen(false);
  }, [rooms]);

  // Reset form when dialog opens
  useEffect(() => {
    if (open) {
      clearGuest();
      if (defaultRoomId) setHouses({ [defaultRoomId]: DEFAULT_GUESTS });
      setCheckIn(defaultCheckIn);
      setCheckOut(defaultCheckOut);
      setBookingSource("");
      setCarriedSource("");
      setSaved([]);
    }
  }, [open, rooms, defaultCheckIn, defaultCheckOut, defaultRoomId, clearGuest]);

  // The save buttons stay on screen, so the host may be far below the house it names.
  useEffect(() => {
    if (datesError) document.getElementById("qb-dates-error")?.scrollIntoView({ block: "nearest" });
  }, [datesError]);

  const nights =
    checkIn && checkOut
      ? Math.round((checkOut.getTime() - checkIn.getTime()) / (1000 * 60 * 60 * 24))
      : 0;

  const avail = availability && availability !== "failed" ? availability : null;
  // A homestay-wide block closes only that homestay's houses.
  const takenNights = (id: string) =>
    avail
      ? unavailableNightsForRoom(
          id,
          avail.quantity[id] ?? 1,
          avail.booked,
          avail.blocked.filter((b) => b.homestay_id === homestayOf(id)),
        )
      : new Set<string>();
  // The first night a house can't take on the chosen dates, or null
  const takenNight = (id: string) =>
    checkIn && checkOut ? firstUnavailableNight(takenNights(id), checkIn, checkOut) : null;

  const picked = rooms.filter((r) => houses[r.id]);
  // Saved together, so they share one homestay
  const pickedHomestay = picked[0] ? homestayOf(picked[0].id) : null;
  const guests = picked.reduce((sum, r) => sum + houses[r.id], 0);
  const usualPrice = picked.reduce((sum, r) => sum + r.price_per_night, 0) * nights;
  const pickedLabel = (list: Room[]) => (list.length > 1 ? t("qbHouseCount", { count: list.length }) : (list[0]?.name ?? ""));

  // Nights any ticked house can't take: greyed in both pickers.
  const unavailable = new Set(picked.flatMap((r) => [...takenNights(r.id)]));
  const isTaken = (date: Date) => unavailable.has(format(date, "yyyy-MM-dd"));

  // A ticked house that is not free, e.g. on dates carried in from the calendar or changed since.
  const takenHouse = picked.find((r) => takenNight(r.id));
  const clashId = datesError?.houseId ?? takenHouse?.id;
  const clashHouse = picked.find((r) => r.id === clashId);

  const toggleHouse = (id: string) => {
    setHouses(({ [id]: guestsNow, ...rest }) => (guestsNow ? rest : { ...rest, [id]: DEFAULT_GUESTS }));
    if (datesError?.houseId === id) setDatesError(null);
  };

  const agreedNum = totalPrice ? parseInt(totalPrice, 10) || 0 : 0;
  const paidNum = amountPaid ? parseInt(amountPaid, 10) || 0 : 0;
  const balance = Math.max(0, agreedNum - paidNum);
  const paidOver = paidNum > agreedNum;

  // The paid field mirrors the agreed price until the host edits it, so an OTA
  // booking where only a total is entered still records as fully paid.
  const handleAgreedChange = (v: string) => {
    setTotalPrice(v);
    if (!v || parseInt(v, 10) <= 0) {
      // Clearing the agreed price disables the paid input, so drop any stale
      // amount with it — otherwise a leftover value would block submit with no
      // editable field to correct it.
      setAmountPaid("");
      setPaidTouched(false);
    } else if (!paidTouched) {
      setAmountPaid(v);
    }
  };
  const handlePaidChange = (v: string) => {
    setPaidTouched(true);
    setAmountPaid(v);
  };

  const canSubmit =
    guestName.trim() &&
    guestPhone.trim() &&
    picked.length > 0 &&
    checkIn &&
    checkOut &&
    nights > 0 &&
    !takenHouse &&
    !paidOver;
  // Why the button is greyed, when it is only a field left empty.
  const missing = [
    !checkIn && t("checkInLabel"),
    !checkOut && t("checkOutLabel"),
    !picked.length && t("selectRoomLabel"),
    !guestName.trim() && t("guestNameLabel"),
    !guestPhone.trim() && t("guestPhoneLabel"),
  ].filter((f): f is string => !!f);

  // Typed input a tap outside or Esc would throw away; carried-in house and dates don't count.
  const dirty = !!(guestName.trim() || guestPhone || guestEmail.trim() || notes.trim() || totalPrice || bookingSource !== carriedSource);
  const close = () => {
    onOpenChange(false);
    if (saved.length) onSuccess?.();
  };
  const requestOpenChange = (next: boolean) => {
    if (!next && saving) return; // the booking may already be written: wait for the answer
    if (next) onOpenChange(next);
    else if (dirty) setDiscardOpen(true);
    else close();
  };

  const handleSubmit = async (then: "close" | "more") => {
    if (!canSubmit || !checkIn || !checkOut) return;
    const badPhone = !isValidIntlPhone(guestPhone);
    const badEmail = !!guestEmail.trim() && !isValidEmail(guestEmail);
    setPhoneError(badPhone ? t("qbPhoneInvalid") : "");
    setEmailError(badEmail ? t("errorInvalidEmail") : "");
    if (badPhone || badEmail) {
      document.getElementById(badPhone ? "qb-phone" : "qb-email")?.focus();
      return;
    }
    if (paidOver) {
      toast.error(t("errorPaidExceedsAgreed"), { id: "qb-error" });
      return;
    }
    setSaving(then);

    try {
      const res = await fetch("/api/bookings/quick", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          homestay_id: homestayOf(picked[0].id),
          ...(picked.length > 1
            ? { rooms: picked.map((r) => ({ room_id: r.id, num_guests: houses[r.id] })) }
            : { room_id: picked[0].id, num_guests: houses[picked[0].id] }),
          guest_name: guestName.trim(),
          guest_email: guestEmail.trim() || undefined,
          guest_phone: guestPhone.trim(),
          check_in: format(checkIn, "yyyy-MM-dd"),
          check_out: format(checkOut, "yyyy-MM-dd"),
          total_price: totalPrice ? parseInt(totalPrice, 10) : 0,
          amount_paid: amountPaid ? parseInt(amountPaid, 10) : 0,
          booking_source: bookingSource || "other",
          notes: notes.trim() || undefined,
        }),
      });

      if (!res.ok) {
        const err = await res.json();
        if (err.error === "DATES_UNAVAILABLE" || err.error === "DATES_BLOCKED" || err.error === "DATES_HELD" || err.error === "DATES_REQUESTED") {
          // Said under the houses, and the list catches up with what was taken.
          setDatesError({ code: err.error, houseId: err.room_id ?? picked[0].id });
          void reloadAvailability();
        } else {
          // A host blocked for an unpaid bill learns why, not "could not create the booking".
          const hostKey = hostErrorKey(err);
          toast.error(hostKey ? th(hostKey) : t("quickBookingError"), { id: "qb-error" });
        }
        return;
      }

      toast.dismiss("qb-error");
      const name = guestName.trim();
      const house = pickedLabel(picked);
      if (then === "more") {
        setSaved((list) => [{ name, house }, ...list]);
        setCarriedSource(bookingSource);
        clearGuest();
        void reloadAvailability();
        if (bodyRef.current) bodyRef.current.scrollTop = 0;
        document.getElementById("qb-checkin")?.focus();
        return;
      }

      const result = (await res.json().catch(() => null)) as { booking?: { id?: string } } | null;
      const bookingId = result?.booking?.id;
      toast.success(t("qbSaved", { name, house }), {
        // The bookings page reads ?booking= on mount only; there the new booking tops the refreshed list.
        action:
          bookingId && pathname !== "/dashboard/bookings"
            ? { label: t("qbViewBooking"), onClick: () => router.push(`/dashboard/bookings?booking=${bookingId}`) }
            : undefined,
      });
      onOpenChange(false);
      onSuccess?.();
    } catch {
      toast.error(t("quickBookingError"), { id: "qb-error" });
    } finally {
      setSaving(null);
    }
  };

  const clashNight = clashHouse ? takenNight(clashHouse.id) : null;
  const clashMessage = !clashHouse
    ? ""
    : datesError?.code === "DATES_UNAVAILABLE"
      ? t("qbDatesTaken", { house: clashHouse.name })
      : datesError?.code === "DATES_BLOCKED"
        ? t("qbDatesClosed", { house: clashHouse.name })
        : datesError?.code === "DATES_HELD"
          ? t("qbDatesHeld", { house: clashHouse.name })
          : datesError?.code === "DATES_REQUESTED"
            ? t("qbDatesRequested", { house: clashHouse.name })
            : clashNight
              ? t("qbHouseNotFree", { house: clashHouse.name, date: fmtDate(parseISO(clashNight), "d MMM yyyy", locale) })
              : "";

  // Why the buttons are greyed
  const blocker = takenHouse ? (
    rooms.length > 1 ? t("qbRemoveTaken") : clashMessage
  ) : missing.length > 0 ? (
    <>
      {t("qbMissing")}{" "}
      {/* Thai has no spaces: keep each field name whole when the line wraps */}
      {missing.map((field, i) => (
        <span key={field}>
          {i > 0 && " · "}
          <span className="whitespace-nowrap">{field}</span>
        </span>
      ))}
    </>
  ) : null;

  const pickerLegend = picked.length > 0 && (
    <div className="border-t px-3 py-2">
      <CalendarLegend
        className="justify-start"
        items={[{ swatch: LEGEND_SWATCH.full, label: t("qbLegendTaken") }]}
      />
    </div>
  );

  return (
    <>
    <Dialog open={open} onOpenChange={requestOpenChange}>
      <DialogContent className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-md">
        <DialogHeader className="gap-1 px-6 pt-6 pr-12 pb-3 text-left">
          <DialogTitle>{t("quickBooking")}</DialogTitle>
          <DialogDescription>{t("quickBookingDesc")}</DialogDescription>
        </DialogHeader>

        {blocked ? (
          <div id="qb-blocked" role="alert" className="mx-6 mb-6 flex items-start gap-3 rounded-xl bg-red-50 p-4">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-600" aria-hidden="true" />
            <div className="space-y-1">
              <p className="text-sm font-medium text-red-800">{t("qbBlockedTitle")}</p>
              <p className="text-sm text-red-700">{th("blocked")}</p>
            </div>
          </div>
        ) : (
        <>
        <div ref={bodyRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 pt-1 pb-5">
          {/* Always mounted, so a screen reader announces what fills it */}
          <div role="status" className={saved.length ? "flex gap-2.5 rounded-lg bg-brand-50 p-3 text-sm text-brand-700" : "sr-only"}>
            {saved.length > 0 && (
              <>
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
                <div>
                  <p className="font-semibold">{t("qbSavedCount", { count: saved.length })}</p>
                  <p>{t("qbSavedLast", saved[0])}</p>
                </div>
              </>
            )}
          </div>

          {/* Check-in / Check-out */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="qb-checkin">{t("checkInLabel")}</Label>
              <Popover open={checkInOpen} onOpenChange={setCheckInOpen}>
                <PopoverTrigger asChild>
                  <Button
                    id="qb-checkin"
                    variant="outline"
                    aria-label={`${t("checkInLabel")}: ${checkIn ? fmtDate(checkIn, "d MMM yyyy", locale) : t("qbNotChosen")}`}
                    className="h-11 w-full justify-start border-input text-left font-normal"
                    aria-describedby={clashMessage ? "qb-dates-error" : undefined}
                  >
                    <CalendarIcon className="h-4 w-4 text-earth-600" />
                    {checkIn ? fmtDate(checkIn, "d MMM yyyy", locale) : <span className="text-earth-600">—</span>}
                  </Button>
                </PopoverTrigger>
                <PopoverContent
                  className="w-auto p-0"
                  align="start"
                  onCloseAutoFocus={(e) => {
                    if (!openCheckOutNext.current) return;
                    openCheckOutNext.current = false;
                    e.preventDefault();
                    setCheckOutOpen(true);
                  }}
                >
                  <Calendar
                    mode="single"
                    selected={checkIn}
                    defaultMonth={checkIn}
                    onSelect={(d) => {
                      setCheckIn(d);
                      setCheckInOpen(false);
                      setDatesError(null);
                      const keepsCheckOut = !!(d && checkOut && d < checkOut && !firstUnavailableNight(unavailable, d, checkOut));
                      if (!keepsCheckOut) setCheckOut(undefined);
                      openCheckOutNext.current = !!d && !keepsCheckOut;
                    }}
                    locale={locale === "th" ? thLocale : undefined}
                    captionLayout="dropdown"
                    startMonth={startOfToday()}
                    endMonth={addMonths(startOfToday(), 24)}
                    disabled={[{ before: startOfToday() }, makeStayDisabledMatcher(unavailable, null)]}
                    modifiers={{ booked: isTaken }}
                    modifiersClassNames={{ booked: BOOKED_DAY_MODIFIER }}
                  />
                  {pickerLegend}
                </PopoverContent>
              </Popover>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="qb-checkout">{t("checkOutLabel")}</Label>
              <Popover open={checkOutOpen} onOpenChange={setCheckOutOpen}>
                <PopoverTrigger asChild>
                  <Button
                    id="qb-checkout"
                    variant="outline"
                    aria-label={`${t("checkOutLabel")}: ${checkOut ? fmtDate(checkOut, "d MMM yyyy", locale) : t("qbNotChosen")}`}
                    className="h-11 w-full justify-start border-input text-left font-normal"
                    aria-describedby={clashMessage ? "qb-dates-error" : undefined}
                  >
                    <CalendarIcon className="h-4 w-4 text-earth-600" />
                    {checkOut ? fmtDate(checkOut, "d MMM yyyy", locale) : <span className="text-earth-600">—</span>}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar
                    mode="single"
                    selected={checkOut}
                    defaultMonth={checkOut ?? checkIn}
                    onSelect={(d) => {
                      setCheckOut(d);
                      setCheckOutOpen(false);
                      setDatesError(null);
                    }}
                    locale={locale === "th" ? thLocale : undefined}
                    captionLayout="dropdown"
                    startMonth={startOfToday()}
                    endMonth={addMonths(startOfToday(), 24)}
                    // A taken night can still be the check-out: the guest leaves that morning.
                    disabled={[
                      (date) => (checkIn ? date <= checkIn : date <= startOfToday()),
                      makeStayDisabledMatcher(unavailable, checkIn ?? null),
                    ]}
                    modifiers={{ booked: isTaken }}
                    modifiersClassNames={{ booked: BOOKED_DAY_MODIFIER }}
                  />
                  {pickerLegend}
                </PopoverContent>
              </Popover>
            </div>
          </div>
          <p className="-mt-2 text-xs font-medium text-brand">
            {nights > 0 ? t("nightsCount", { count: nights }) : t("qbPickDatesFirst")}
          </p>

          {/* Houses: tick one or more; a house full on these dates can't be ticked */}
          <fieldset className="min-w-0">
            <legend className="mb-1.5 text-sm font-medium leading-none">
              {t("selectRoomLabel")}
              {rooms.length > 1 && <span className="font-normal text-earth-700"> {t("qbPickSeveral")}</span>}
            </legend>
            <div className="divide-y divide-earth-200 overflow-hidden rounded-md border border-input">
              {rooms.map((r) => {
                const count = houses[r.id];
                const full = !!takenNight(r.id);
                const elsewhere = !!pickedHomestay && homestayOf(r.id) !== pickedHomestay;
                const over = r.max_guests > 0 && count > r.max_guests;
                const clash = !!clashMessage && r.id === clashId;
                return (
                  <div
                    key={r.id}
                    data-house={r.id}
                    className={`flex min-h-[60px] items-center pr-0.5 ${clash ? "bg-red-50" : count ? "bg-brand-50" : ""}`}
                  >
                    <label className={`flex min-w-0 flex-1 items-center gap-2.5 py-2 pr-0.5 pl-3 ${!count && (full || elsewhere) ? "text-earth-600" : "cursor-pointer text-foreground"}`}>
                      <input
                        type="checkbox"
                        checked={!!count}
                        disabled={!count && (full || elsewhere)}
                        onChange={() => toggleHouse(r.id)}
                        className="size-5 shrink-0 rounded accent-brand"
                      />
                      <span className="min-w-0">
                        <span className="block text-[15px] font-medium break-words">{r.name}</span>
                        <span className={`block text-xs ${over ? "font-medium text-amber-800" : !count && full ? "" : "text-earth-700"}`}>
                          {over
                            ? t("qbGuestsOver", { max: r.max_guests })
                            : t("qbHouseInfo", { price: r.price_per_night.toLocaleString(), max: r.max_guests })}
                        </span>
                      </span>
                    </label>
                    {count ? (
                      <div role="group" aria-label={t("qbGuestsFor", { house: r.name })} className="flex shrink-0 items-center">
                        <button
                          type="button"
                          aria-label={tc("decrease")}
                          disabled={count <= 1}
                          onClick={() => setHouses((h) => ({ ...h, [r.id]: count - 1 }))}
                          className="flex h-11 w-10 cursor-pointer items-center justify-center rounded-md text-brand disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Minus className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <span aria-live="polite" className="min-w-11 text-center text-sm font-semibold whitespace-nowrap text-earth-900">
                          {t("qbGuestCount", { count })}
                        </span>
                        <button
                          type="button"
                          aria-label={tc("increase")}
                          onClick={() => setHouses((h) => ({ ...h, [r.id]: count + 1 }))}
                          className="flex h-11 w-10 cursor-pointer items-center justify-center rounded-md text-brand"
                        >
                          <Plus className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    ) : full ? (
                      <span className="shrink-0 pr-3.5 text-[13px] font-medium text-earth-600">{t("qbHouseFull")}</span>
                    ) : null}
                  </div>
                );
              })}
            </div>
            {clashMessage && clashHouse && (
              <div id="qb-dates-error" role="alert" className="mt-2 flex items-center gap-2.5 rounded-lg bg-red-50 px-3 py-2.5 text-[13px] text-red-800">
                <p className="min-w-0 flex-1">
                  <span className="font-semibold">{clashMessage}</span>
                  {datesError?.code === "DATES_BLOCKED" && (
                    <>
                      {" "}
                      <Link href="/dashboard/calendar" className="underline underline-offset-2" onClick={close}>
                        {t("qbOpenCalendar")}
                      </Link>
                    </>
                  )}
                  {datesError && <span className="block">{t("qbNothingSaved")}</span>}
                </p>
                {/* An only house can't be swapped: the host picks other dates */}
                {rooms.length > 1 && (
                  <Button variant="outline" className="h-10 shrink-0 px-3 text-foreground" onClick={() => toggleHouse(clashHouse.id)}>
                    {t("qbRemoveHouse")}
                  </Button>
                )}
              </div>
            )}
            {pickedHomestay && rooms.some((r) => homestayOf(r.id) !== pickedHomestay) && (
              <p className="mt-2 text-xs text-earth-700">{t("qbOneHomestay")}</p>
            )}
            {availability === "failed" && (
              <p className="mt-2 text-xs text-earth-700">{t("qbAvailabilityFailed")}</p>
            )}
          </fieldset>

          {/* Platform: optional, one tap; tapping the chosen one clears it */}
          <div className="space-y-1.5">
            <p id="qb-source-label" className="text-sm font-medium leading-none">{t("bookingSourceLabel")}</p>
            <div role="group" aria-labelledby="qb-source-label" className="flex flex-wrap gap-2">
              {BOOKING_SOURCES.map((src) => (
                <button
                  key={src.value}
                  type="button"
                  aria-pressed={bookingSource === src.value}
                  onClick={() => setBookingSource(bookingSource === src.value ? "" : src.value)}
                  className={`min-h-11 sm:min-h-9 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${
                    bookingSource === src.value
                      ? "border-brand bg-brand text-white"
                      : "border-earth-300 text-earth-800 hover:border-earth-400"
                  }`}
                >
                  {t(src.labelKey)}
                </button>
              ))}
            </div>
          </div>

          {/* Name + Phone — stacked on phones, where a foreign number needs the full width */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="qb-name">{t("guestNameLabel")}</Label>
              <Input
                id="qb-name"
                aria-required
                className="h-11"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder={t("guestNamePlaceholder")}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="qb-phone">{t("guestPhoneLabel")}</Label>
              <Input
                id="qb-phone"
                aria-required
                className="h-11"
                type="tel"
                inputMode="tel"
                maxLength={16}
                value={guestPhone}
                onChange={(e) => {
                  setGuestPhone(sanitizeIntlPhoneInput(e.target.value));
                  setPhoneError("");
                }}
                placeholder={t("guestPhonePlaceholder")}
                aria-invalid={!!phoneError}
                aria-describedby={phoneError ? "qb-phone-error" : undefined}
              />
              {phoneError && (
                <p id="qb-phone-error" role="alert" className="text-xs font-medium text-destructive">
                  {phoneError}
                </p>
              )}
            </div>
          </div>

          {/* Email: optional */}
          <div className="space-y-1.5">
            <Label htmlFor="qb-email">{t("guestEmailLabel")}</Label>
            <Input
              id="qb-email"
              className="h-11"
              type="email"
              value={guestEmail}
              onChange={(e) => {
                setGuestEmail(e.target.value);
                setEmailError("");
              }}
              placeholder={t("guestEmailPlaceholder")}
              aria-invalid={!!emailError}
              aria-describedby={emailError ? "qb-email-error" : undefined}
            />
            {emailError && (
              <p id="qb-email-error" role="alert" className="text-xs font-medium text-destructive">
                {emailError}
              </p>
            )}
          </div>

          {/* Agreed Price + Amount Paid row — the balance rides under the paid field */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="qb-agreed">{picked.length > 1 ? t("qbTotalPriceLabel") : t("agreedPriceLabel")}</Label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-earth-600 text-sm pointer-events-none">฿</span>
                <Input
                  id="qb-agreed"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={totalPrice}
                  onChange={(e) => handleAgreedChange(e.target.value)}
                  placeholder={t("totalPricePlaceholder")}
                  className="h-11 pl-7"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="qb-paid">{t("amountPaidInputLabel")}</Label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-earth-600 text-sm pointer-events-none">฿</span>
                <Input
                  id="qb-paid"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={amountPaid}
                  onChange={(e) => handlePaidChange(e.target.value)}
                  placeholder={t("totalPricePlaceholder")}
                  disabled={agreedNum <= 0}
                  aria-invalid={paidOver}
                  aria-describedby="qb-paid-hint"
                  className="h-11 pl-7"
                />
              </div>
              {/* Error takes the slot when invalid, otherwise the live balance */}
              {paidOver ? (
                <p id="qb-paid-hint" role="alert" className="text-xs font-medium text-destructive">
                  {t("errorPaidExceedsAgreed")}
                </p>
              ) : agreedNum > 0 ? (
                <p
                  id="qb-paid-hint"
                  className={`text-xs font-medium ${balance > 0 ? "text-amber-800" : "text-brand"}`}
                >
                  {balance > 0
                    ? t("balanceDue", { amount: balance.toLocaleString() })
                    : t("paymentFull")}
                </p>
              ) : null}
            </div>
          </div>

          {/* The houses' usual price, one tap away; a blank price is saved at ฿0 */}
          {usualPrice > 0 || picked.length > 1 || agreedNum <= 0 ? (
            <div className="-mt-2 space-y-1 text-xs">
              {usualPrice > 0 && (
                <button
                  type="button"
                  onClick={() => handleAgreedChange(String(usualPrice))}
                  className="text-left font-medium text-brand underline underline-offset-2"
                >
                  {t("qbUseBasePrice", { total: usualPrice.toLocaleString(), houses: picked.length, nights })}
                </button>
              )}
              {picked.length > 1 && <p className="text-earth-700">{t("qbPriceSplit")}</p>}
              {agreedNum <= 0 && <p className="text-earth-700">{t("qbBlankPriceZero")}</p>}
            </div>
          ) : null}

          {/* Notes */}
          <div className="space-y-1.5">
            <Label htmlFor="qb-notes">{t("notesLabel")}</Label>
            <Textarea
              id="qb-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t("notesPlaceholder")}
              rows={2}
            />
          </div>

          <p role="note" className="flex items-start gap-2 rounded-xl bg-earth-100 p-3 text-sm text-earth-800">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-earth-600" aria-hidden="true" />
            {t("qbConfirmNote")}
          </p>

        </div>

        {/* Stays in view: what will be saved, and the two ways to save it */}
        <div className="space-y-2.5 border-t border-earth-200 px-6 pt-3 pb-4">
          <div className="flex justify-between gap-3 text-sm text-earth-800">
            <span>
              {picked.length
                ? [
                    t("qbHouseCount", { count: picked.length }),
                    nights > 0 && t("nightsCount", { count: nights }),
                    t("qbGuestCount", { count: guests }),
                  ].filter(Boolean).join(" · ")
                : t("qbNoHouseYet")}
            </span>
            {picked.length > 0 && <span className="font-semibold text-earth-900">฿{agreedNum.toLocaleString()}</span>}
          </div>
          <div className="grid grid-cols-2 gap-2">
            {(["more", "close"] as const).map((then) => (
              <Button
                key={then}
                variant={then === "more" ? "outline" : "default"}
                className={`h-12 rounded-full px-2 ${then === "more" ? "border-brand text-brand hover:text-brand" : "font-semibold"}`}
                onClick={() => handleSubmit(then)}
                disabled={!canSubmit || !!saving}
                aria-describedby={blocker ? "qb-missing" : undefined}
              >
                {saving === then ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    {t("qbSaving")}
                  </>
                ) : then === "more" ? (
                  t("qbSaveMore")
                ) : (
                  t("qbSave", { count: picked.length })
                )}
              </Button>
            ))}
          </div>
          {blocker && (
            <p id="qb-missing" className="text-center text-xs text-earth-700">{blocker}</p>
          )}
        </div>
        </>
        )}
      </DialogContent>
    </Dialog>

    {/* A tap outside or Esc with details typed in asks first */}
    <Dialog open={discardOpen} onOpenChange={(o) => !o && setDiscardOpen(false)}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{t("qbDiscardTitle")}</DialogTitle>
          <DialogDescription className="text-sm text-earth-700">{t("qbDiscardDesc")}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="flex gap-2 sm:justify-end">
          <Button
            variant="outline"
            onClick={() => {
              setDiscardOpen(false);
              close();
            }}
          >
            {t("qbDiscardConfirm")}
          </Button>
          <Button onClick={() => setDiscardOpen(false)}>{t("qbDiscardKeep")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  );
}
