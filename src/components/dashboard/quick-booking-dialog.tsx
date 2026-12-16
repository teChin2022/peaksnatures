"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import { useTranslations, useLocale } from "next-intl";
import { format, startOfToday, addMonths, parseISO } from "date-fns";
import { th as thLocale } from "date-fns/locale";
import { fmtDate } from "@/lib/format-date";
import {
  CalendarIcon,
  Loader2,
  Zap,
  Users,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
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
import { isValidEmail, isValidPhone, sanitizePhoneInput } from "@/lib/utils";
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
  blocked: { room_id: string | null; date: string }[];
  quantity: Record<string, number>;
}

type DatesError = "DATES_UNAVAILABLE" | "DATES_BLOCKED" | "DATES_HELD";

/**
 * The houses' taken nights, read fresh with the host's own session (the public
 * availability route is cached for 60s). Null when a read fails: the route
 * still checks the dates on submit.
 */
async function fetchAvailability(homestayId: string, roomIds: string[]): Promise<Availability | null> {
  const supabase = createClient();
  const today = billingTodayStr();
  const [booked, blocked, rooms] = await Promise.all([
    supabase
      .from("bookings")
      .select("room_id, check_in, check_out")
      .in("room_id", roomIds)
      .in("status", ["pending", "confirmed", "verified"])
      .gte("check_out", today),
    supabase.from("blocked_dates").select("room_id, date").eq("homestay_id", homestayId).gte("date", today),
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
  { value: "booking_com", labelKey: "sourceBookingCom" },
  { value: "agoda", labelKey: "sourceAgoda" },
  { value: "airbnb", labelKey: "sourceAirbnb" },
  { value: "trip_com", labelKey: "sourceTripCom" },
  { value: "walk_in", labelKey: "sourceWalkIn" },
  { value: "phone", labelKey: "sourcePhone" },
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

  const roomIdsKey = rooms.map((r) => r.id).join(",");
  const reloadAvailability = useCallback(
    () =>
      fetchAvailability(homestayId, roomIdsKey.split(",")).then(
        (a) => setAvailability(a ?? "failed"),
        () => setAvailability("failed"),
      ),
    [homestayId, roomIdsKey],
  );
  useEffect(() => {
    if (open && roomIdsKey) void reloadAvailability();
  }, [open, roomIdsKey, reloadAvailability]);

  // Reset form when dialog opens
  useEffect(() => {
    if (open) {
      setGuestName("");
      setGuestPhone("");
      setGuestEmail("");
      setRoomId(defaultRoomId ?? (rooms.length === 1 ? rooms[0].id : ""));
      setCheckIn(defaultCheckIn);
      setCheckOut(defaultCheckOut);
      setNumGuests("");
      setTotalPrice("");
      setAmountPaid("");
      setPaidTouched(false);
      setBookingSource("");
      setNotes("");
      setPhoneError("");
      setEmailError("");
      setDatesError(null);
    }
  }, [open, rooms, defaultCheckIn, defaultCheckOut, defaultRoomId]);

  const nights =
    checkIn && checkOut
      ? Math.round((checkOut.getTime() - checkIn.getTime()) / (1000 * 60 * 60 * 24))
      : 0;

  const avail = availability && availability !== "failed" ? availability : null;
  // Nights the chosen house can't take: greyed in both pickers.
  const unavailable = useMemo(
    () =>
      roomId && avail
        ? unavailableNightsForRoom(roomId, avail.quantity[roomId] ?? 1, avail.booked, avail.blocked)
        : new Set<string>(),
    [roomId, avail],
  );
  const stayNights = checkIn && checkOut ? getStayNightKeys(checkIn, checkOut) : [];
  const isFull = (id: string) =>
    !!avail && stayNights.length > 0 &&
    freeUnitsForStay(id, avail.quantity[id] ?? 1, stayNights, avail.booked, avail.blocked) === 0;
  // A stay that runs over a taken night, e.g. dates carried in from the calendar.
  const conflictNight = roomId && checkIn && checkOut ? firstUnavailableNight(unavailable, checkIn, checkOut) : null;
  const houseName = rooms.find((r) => r.id === roomId)?.name ?? "";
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
    !paidOver;

  const handleSubmit = async () => {
    if (!canSubmit || !checkIn || !checkOut) return;
    const badPhone = !isValidPhone(guestPhone);
    const badEmail = !!guestEmail.trim() && !isValidEmail(guestEmail);
    setPhoneError(badPhone ? t("errorInvalidPhone") : "");
    setEmailError(badEmail ? t("errorInvalidEmail") : "");
    if (badPhone || badEmail) {
      document.getElementById(badPhone ? "qb-phone" : "qb-email")?.focus();
      return;
    }
    if (paidOver) {
      toast.error(t("errorPaidExceedsAgreed"));
      return;
    }
    setSaving(true);

    try {
      const res = await fetch("/api/bookings/quick", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          homestay_id: homestayId,
          room_id: roomId,
          guest_name: guestName.trim(),
          guest_email: guestEmail.trim() || undefined,
          guest_phone: guestPhone.trim(),
          check_in: format(checkIn, "yyyy-MM-dd"),
          check_out: format(checkOut, "yyyy-MM-dd"),
          num_guests: numGuests ? parseInt(numGuests, 10) : 2,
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
          toast.error(hostKey ? th(hostKey) : t("quickBookingError"));
        }
        setSaving(false);
        return;
      }

      toast.success(t("quickBookingSuccess"));
      onOpenChange(false);
      onSuccess?.();
    } catch {
      toast.error(t("quickBookingError"));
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
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Zap className="h-5 w-5 text-brand" />
            {t("quickBooking")}
          </DialogTitle>
          <DialogDescription>{t("quickBookingDesc")}</DialogDescription>
        </DialogHeader>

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
              <SelectTrigger id="qb-room" className="w-full">
                <SelectValue placeholder={t("selectRoomPlaceholder")} />
              </SelectTrigger>
              <SelectContent>
                {rooms.map((r) => {
                  const full = isFull(r.id);
                  return (
                    <SelectItem key={r.id} value={r.id} disabled={full && r.id !== roomId}>
                      {r.name} — ฿{r.price_per_night.toLocaleString()}/{locale === "th" ? "คืน" : "night"}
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
                    className="w-full justify-start text-left font-normal"
                    aria-describedby={datesMessage ? "qb-dates-error" : undefined}
                  >
                    <CalendarIcon className="mr-2 h-4 w-4 text-earth-600" />
                    {checkIn ? fmtDate(checkIn, "d MMM yyyy", locale) : <span className="text-earth-600">—</span>}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar
                    mode="single"
                    selected={checkIn}
                    onSelect={(d) => {
                      setCheckIn(d);
                      setCheckInOpen(false);
                      setDatesError(null);
                      if (d && checkOut && (d >= checkOut || firstUnavailableNight(unavailable, d, checkOut))) {
                        setCheckOut(undefined);
                      }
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
                    className="w-full justify-start text-left font-normal"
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

          {/* Name + Phone row — the two required identity fields */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="qb-name">{t("guestNameLabel")}</Label>
              <Input
                id="qb-name"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder={t("guestNamePlaceholder")}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="qb-phone">{t("guestPhoneLabel")}</Label>
              <Input
                id="qb-phone"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                value={guestPhone}
                onChange={(e) => {
                  setGuestPhone(sanitizePhoneInput(e.target.value));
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

          {/* Email + Platform row — both optional metadata */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="qb-email">{t("guestEmailLabel")}</Label>
              <Input
                id="qb-email"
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
            <div className="space-y-1.5">
              <Label htmlFor="qb-source">{t("bookingSourceLabel")}</Label>
              <Select value={bookingSource} onValueChange={setBookingSource}>
                <SelectTrigger id="qb-source" className="w-full">
                  <SelectValue placeholder={t("bookingSourcePlaceholder")} />
                </SelectTrigger>
                <SelectContent>
                  {BOOKING_SOURCES.map((src) => (
                    <SelectItem key={src.value} value={src.value}>
                      {t(src.labelKey)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Guests: how many people in the house */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="qb-guests">{t("numGuestsLabel")} ({locale === "th" ? "ไม่บังคับ" : "optional"})</Label>
              <div className="relative">
                <Users className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-earth-600 pointer-events-none" />
                <Input
                  id="qb-guests"
                  type="number"
                  min={1}
                  value={numGuests}
                  onChange={(e) => setNumGuests(e.target.value)}
                  placeholder="2"
                  className="pl-9"
                />
              </div>
            </div>
          </div>

          {/* Agreed Price + Amount Paid row — the balance rides under the paid field */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="qb-agreed">{t("agreedPriceLabel")}</Label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-earth-600 text-sm pointer-events-none">฿</span>
                <Input
                  id="qb-agreed"
                  type="number"
                  min={0}
                  value={totalPrice}
                  onChange={(e) => handleAgreedChange(e.target.value)}
                  placeholder={t("totalPricePlaceholder")}
                  className="pl-7"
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
                  min={0}
                  value={amountPaid}
                  onChange={(e) => handlePaidChange(e.target.value)}
                  placeholder={t("totalPricePlaceholder")}
                  disabled={agreedNum <= 0}
                  aria-invalid={paidOver}
                  aria-describedby="qb-paid-hint"
                  className={`pl-7 ${paidOver ? "border-red-500 focus-visible:ring-red-500" : ""}`}
                />
              </div>
              {/* Error takes the slot when invalid, otherwise the live balance */}
              {paidOver ? (
                <p id="qb-paid-hint" className="text-xs font-medium text-red-600">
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

          {/* Submit */}
          <Button
            className="w-full"
            onClick={handleSubmit}
            disabled={!canSubmit || saving}
          >
            {saving ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {t("creating")}
              </>
            ) : (
              <>
                <Zap className="mr-2 h-4 w-4" />
                {t("createBooking")}
              </>
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
