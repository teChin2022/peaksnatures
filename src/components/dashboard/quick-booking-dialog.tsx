"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations, useLocale } from "next-intl";
import { format, startOfToday, addMonths, parseISO } from "date-fns";
import { th as thLocale } from "date-fns/locale";
import { fmtDate } from "@/lib/format-date";
import {
  CalendarIcon,
  Loader2,
  Users,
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
  freeUnitsForStay,
  getStayNightKeys,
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
  onSuccess?: () => void;
  defaultCheckIn?: Date;
  defaultCheckOut?: Date;
  /** Preselects a house, e.g. the one the calendar is filtered to. */
  defaultRoomId?: string;
}

interface Availability {
  booked: { room_id: string | null; check_in: string; check_out: string }[];
  blocked: { homestay_id: string; room_id: string | null; date: string }[];
  quantity: Record<string, number>;
}

type DatesError = "DATES_UNAVAILABLE" | "DATES_BLOCKED" | "DATES_HELD";

/**
 * The houses' taken nights, read fresh with the host's own session (the public
 * availability route is cached for 60s). Null when a read fails: the route
 * still checks the dates on submit.
 */
async function fetchAvailability(homestayIds: string[], roomIds: string[]): Promise<Availability | null> {
  const supabase = createClient();
  const today = billingTodayStr();
  const [booked, blocked, rooms] = await Promise.all([
    supabase
      .from("bookings")
      .select("room_id, check_in, check_out")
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
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();


  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [roomId, setRoomId] = useState("");
  const [checkIn, setCheckIn] = useState<Date | undefined>(defaultCheckIn);
  const [checkOut, setCheckOut] = useState<Date | undefined>(defaultCheckOut);
  const [numGuests, setNumGuests] = useState("");
  const [totalPrice, setTotalPrice] = useState("");
  const [amountPaid, setAmountPaid] = useState("");
  const [paidTouched, setPaidTouched] = useState(false);
  const [bookingSource, setBookingSource] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [checkOutOpen, setCheckOutOpen] = useState(false);
  // null while loading, "failed" when a read failed
  const [availability, setAvailability] = useState<Availability | "failed" | null>(null);
  const [phoneError, setPhoneError] = useState("");
  const [emailError, setEmailError] = useState("");
  const [datesError, setDatesError] = useState<DatesError | null>(null);
  const [discardOpen, setDiscardOpen] = useState(false);
  // Set when a check-in pick should carry straight on to the check-out picker.
  const openCheckOutNext = useRef(false);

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

  // Reset form when dialog opens
  useEffect(() => {
    if (open) {
      setGuestName("");
      setGuestPhone("");
      setGuestEmail("");
      setRoomId(defaultRoomId ?? (rooms.length === 1 ? rooms[0].id : ""));
      setCheckIn(defaultCheckIn);
      setCheckOut(defaultCheckOut);
      setNumGuests("2");
      setTotalPrice("");
      setAmountPaid("");
      setPaidTouched(false);
      setBookingSource("");
      setNotes("");
      setPhoneError("");
      setEmailError("");
      setDatesError(null);
      setDiscardOpen(false);
    }
  }, [open, rooms, defaultCheckIn, defaultCheckOut, defaultRoomId]);

  const nights =
    checkIn && checkOut
      ? Math.round((checkOut.getTime() - checkIn.getTime()) / (1000 * 60 * 60 * 24))
      : 0;

  const avail = availability && availability !== "failed" ? availability : null;
  // A homestay-wide block closes only that homestay's houses.
  const blockedFor = (id: string) => avail?.blocked.filter((b) => b.homestay_id === homestayOf(id)) ?? [];
  const roomHomestay = roomId ? homestayOf(roomId) : homestayId;
  // Nights the chosen house can't take: greyed in both pickers.
  const unavailable = useMemo(
    () =>
      roomId && avail
        ? unavailableNightsForRoom(
            roomId,
            avail.quantity[roomId] ?? 1,
            avail.booked,
            avail.blocked.filter((b) => b.homestay_id === roomHomestay),
          )
        : new Set<string>(),
    [roomId, avail, roomHomestay],
  );
  const stayNights = checkIn && checkOut ? getStayNightKeys(checkIn, checkOut) : [];
  const isFull = (id: string) =>
    !!avail && stayNights.length > 0 &&
    freeUnitsForStay(id, avail.quantity[id] ?? 1, stayNights, avail.booked, blockedFor(id)) === 0;
  // A stay that runs over a taken night, e.g. dates carried in from the calendar.
  const conflictNight = roomId && checkIn && checkOut ? firstUnavailableNight(unavailable, checkIn, checkOut) : null;
  const room = rooms.find((r) => r.id === roomId);
  const houseName = room?.name ?? "";
  const guestsNum = parseInt(numGuests, 10);
  const guestsInvalid = !(guestsNum >= 1);
  const guestsOver = !!room && room.max_guests > 0 && guestsNum > room.max_guests;
  const isTaken = (date: Date) => unavailable.has(format(date, "yyyy-MM-dd"));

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
    roomId &&
    checkIn &&
    checkOut &&
    nights > 0 &&
    !conflictNight &&
    !guestsInvalid &&
    !paidOver;
  // Why the button is greyed, when it is only a field left empty.
  const missing = [
    !roomId && t("selectRoomLabel"),
    !checkIn && t("checkInLabel"),
    !checkOut && t("checkOutLabel"),
    !guestName.trim() && t("guestNameLabel"),
    !guestPhone.trim() && t("guestPhoneLabel"),
  ].filter((f): f is string => !!f);

  // Typed input a tap outside or Esc would throw away; carried-in house and dates don't count.
  const dirty = !!(guestName.trim() || guestPhone || guestEmail.trim() || notes.trim() || totalPrice || bookingSource);
  const requestOpenChange = (next: boolean) => {
    if (!next && saving) return; // the booking may already be written: wait for the answer
    if (!next && dirty) setDiscardOpen(true);
    else onOpenChange(next);
  };

  const handleSubmit = async () => {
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
    setSaving(true);

    try {
      const res = await fetch("/api/bookings/quick", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          homestay_id: homestayOf(roomId),
          room_id: roomId,
          guest_name: guestName.trim(),
          guest_email: guestEmail.trim() || undefined,
          guest_phone: guestPhone.trim(),
          check_in: format(checkIn, "yyyy-MM-dd"),
          check_out: format(checkOut, "yyyy-MM-dd"),
          num_guests: guestsNum,
          total_price: totalPrice ? parseInt(totalPrice, 10) : 0,
          amount_paid: amountPaid ? parseInt(amountPaid, 10) : 0,
          booking_source: bookingSource || "other",
          notes: notes.trim() || undefined,
        }),
      });

      if (!res.ok) {
        const err = await res.json();
        if (err.error === "DATES_UNAVAILABLE" || err.error === "DATES_BLOCKED" || err.error === "DATES_HELD") {
          // Said under the dates, and the pickers catch up with what was taken.
          setDatesError(err.error);
          void reloadAvailability();
        } else {
          // A host blocked for an unpaid bill learns why, not "could not create the booking".
          const hostKey = hostErrorKey(err);
          toast.error(hostKey ? th(hostKey) : t("quickBookingError"), { id: "qb-error" });
        }
        setSaving(false);
        return;
      }

      const saved = (await res.json().catch(() => null)) as { booking?: { id?: string } } | null;
      const bookingId = saved?.booking?.id;
      toast.dismiss("qb-error");
      toast.success(t("qbSaved", { name: guestName.trim(), house: houseName }), {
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
      setSaving(false);
    }
  };

  const datesMessage = conflictNight
    ? t("qbHouseNotFree", { house: houseName, date: fmtDate(parseISO(conflictNight), "d MMM yyyy", locale) })
    : datesError === "DATES_UNAVAILABLE"
      ? t("qbDatesTaken", { house: houseName })
      : datesError === "DATES_BLOCKED"
        ? t("qbDatesClosed", { house: houseName })
        : datesError === "DATES_HELD"
          ? t("qbDatesHeld", { house: houseName })
          : "";

  const pickerLegend = (
    <div className="border-t px-3 py-2">
      {roomId ? (
        <CalendarLegend
          className="justify-start"
          items={[{ swatch: LEGEND_SWATCH.full, label: t("qbLegendTaken") }]}
        />
      ) : (
        <p className="text-xs text-earth-700">{t("qbPickHouseFirst")}</p>
      )}
    </div>
  );

  return (
    <>
    <Dialog open={open} onOpenChange={requestOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader className="text-left">
          <DialogTitle>{t("quickBooking")}</DialogTitle>
          <DialogDescription>{t("quickBookingDesc")}</DialogDescription>
        </DialogHeader>

        {blocked ? (
          <div id="qb-blocked" role="alert" className="flex items-start gap-3 rounded-xl bg-red-50 p-4">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-600" aria-hidden="true" />
            <div className="space-y-1">
              <p className="text-sm font-medium text-red-800">{t("qbBlockedTitle")}</p>
              <p className="text-sm text-red-700">{th("blocked")}</p>
            </div>
          </div>
        ) : (
        <div className="space-y-4 pt-2">
          {/* House first: its taken nights then grey out in both date pickers */}
          <div className="space-y-1.5">
            <Label htmlFor="qb-room">{t("selectRoomLabel")}</Label>
            <Select
              value={roomId}
              onValueChange={(v) => {
                setRoomId(v);
                setDatesError(null);
              }}
            >
              <SelectTrigger id="qb-room" aria-required className="w-full data-[size=default]:h-11">
                <SelectValue placeholder={t("selectRoomPlaceholder")} />
              </SelectTrigger>
              <SelectContent>
                {rooms.map((r) => {
                  const full = isFull(r.id);
                  return (
                    <SelectItem key={r.id} value={r.id} disabled={full && r.id !== roomId}>
                      {r.name} — ฿{r.price_per_night.toLocaleString()}/{t("qbPerNight")}
                      {full && ` · ${t("qbHouseFull")}`}
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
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
                    aria-describedby={datesMessage ? "qb-dates-error" : undefined}
                  >
                    <CalendarIcon className="mr-2 h-4 w-4 text-earth-600" />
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
                    aria-describedby={datesMessage ? "qb-dates-error" : undefined}
                  >
                    <CalendarIcon className="mr-2 h-4 w-4 text-earth-600" />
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
          {nights > 0 && (
            <p className="text-xs text-brand font-medium -mt-2">
              {t("nightsCount", { count: nights })}
            </p>
          )}
          {datesMessage && (
            <p id="qb-dates-error" role="alert" className="-mt-2 text-xs font-medium text-destructive">
              {datesMessage}
              {datesError === "DATES_BLOCKED" && (
                <>
                  {" "}
                  <Link
                    href="/dashboard/calendar"
                    className="underline underline-offset-2"
                    onClick={() => onOpenChange(false)}
                  >
                    {t("qbOpenCalendar")}
                  </Link>
                </>
              )}
            </p>
          )}
          {availability === "failed" && (
            <p className="-mt-2 text-xs text-earth-700">{t("qbAvailabilityFailed")}</p>
          )}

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

          {/* Guests: how many people in the house */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="qb-guests">{t("numGuestsLabel")}</Label>
              <div className="relative">
                <Users className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-earth-600 pointer-events-none" />
                <Input
                  id="qb-guests"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  value={numGuests}
                  onChange={(e) => setNumGuests(e.target.value)}
                  aria-required
                  aria-invalid={guestsInvalid}
                  aria-describedby="qb-guests-hint"
                  className="h-11 pl-9"
                />
              </div>
            </div>
          </div>
          {guestsInvalid ? (
            <p id="qb-guests-hint" role="alert" className="-mt-2 text-xs font-medium text-destructive">
              {t("qbGuestsMin")}
            </p>
          ) : room && room.max_guests > 0 ? (
            <p id="qb-guests-hint" className={`-mt-2 text-xs ${guestsOver ? "font-medium text-amber-800" : "text-earth-700"}`}>
              {guestsOver
                ? t("qbGuestsOver", { max: room.max_guests })
                : t("qbGuestsMax", { max: room.max_guests })}
            </p>
          ) : null}

          {/* Agreed Price + Amount Paid row — the balance rides under the paid field */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="qb-agreed">{t("agreedPriceLabel")}</Label>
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

          {/* The house's usual price, one tap away; a blank price is saved at ฿0 */}
          {(room && nights > 0) || agreedNum <= 0 ? (
            <div className="-mt-2 space-y-1 text-xs">
              {room && nights > 0 && (
                <button
                  type="button"
                  onClick={() => handleAgreedChange(String(room.price_per_night * nights))}
                  className="text-left font-medium text-brand underline underline-offset-2"
                >
                  {t("qbUseBasePrice", {
                    total: (room.price_per_night * nights).toLocaleString(),
                    rate: room.price_per_night.toLocaleString(),
                    nights,
                  })}
                </button>
              )}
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

          {/* Submit */}
          <Button
            className="h-12 w-full rounded-full"
            onClick={handleSubmit}
            disabled={!canSubmit || saving}
            aria-describedby={missing.length ? "qb-missing" : undefined}
          >
            {saving ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {t("creating")}
              </>
            ) : (
              t("createBooking")
            )}
          </Button>
          {missing.length > 0 && (
            <p id="qb-missing" className="-mt-2 text-center text-xs text-earth-700">
              {t("qbMissing")}{" "}
              {/* Thai has no spaces: keep each field name whole when the line wraps */}
              {missing.map((field, i) => (
                <span key={field}>
                  {i > 0 && " · "}
                  <span className="whitespace-nowrap">{field}</span>
                </span>
              ))}
            </p>
          )}
        </div>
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
              onOpenChange(false);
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
