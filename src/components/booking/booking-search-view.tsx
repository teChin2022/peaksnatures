"use client";

import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { Clock, CheckCircle2, XCircle, Loader2, LogIn, LogOut, CreditCard, Banknote, AlertTriangle, ArrowRight, ArrowRightLeft, ChevronDown, ChevronLeft, PenLine } from "lucide-react";
import { isValidEmail, isValidPhone } from "@/lib/utils";
import { motion, AnimatePresence } from "motion/react";
import { createClient } from "@/lib/supabase/client";
import type { DateRange } from "react-day-picker";
import { format, parseISO, subDays, eachDayOfInterval } from "date-fns";
import {
  getFullyBookedForRoom,
  firstUnavailableNight,
  makeStayDisabledMatcher,
} from "@/lib/booking-dates";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useTranslations, useLocale } from "next-intl";
import { toast } from "sonner";
import { fmtDate, fmtDateStr } from "@/lib/format-date";
import { billingTodayStr } from "@/lib/billing-dates";
import { useIsMobile } from "@/lib/use-is-mobile";
import { ReviewForm } from "@/components/reviews/review-form";
import { ChangeCalendar } from "@/components/booking/change-calendar";
import { DateChangeSentDialog, type DateChangeSent } from "@/components/booking/date-change-sent-dialog";
import { GuestLookupCard, LookupEmpty } from "@/components/booking/guest-lookup-card";
import { KeepWords } from "@/components/booking/keep-words";
import { PhonePaySteps } from "@/components/booking/phone-pay-steps";
import { SlipDrop, SlipPreview } from "@/components/booking/slip-picker";
import { fmtStayArrow } from "@/components/booking/stay-text";
import {
  TOOL_CARD, TOOL_DANGER, TOOL_DIALOG, TOOL_H2, TOOL_INPUT, TOOL_LINK_DANGER, TOOL_OUTLINE, TOOL_PRIMARY, TOOL_RING, TOOL_TEXTAREA,
} from "@/components/booking/tool-classes";
import { slipUploadPath } from "@/lib/slip-upload";
import generatePayload from "promptpay-qr";
import { QRCodeSVG } from "qrcode.react";
import { Turnstile, type TurnstileInstance } from "@marsidev/react-turnstile";

interface SearchResult {
  id: string;
  guest_name: string;
  guest_email: string;
  guest_phone: string;
  check_in: string;
  check_out: string;
  num_guests: number;
  total_price: number;
  amount_paid: number;
  payment_type: string;
  status: string;
  room_id: string | null;
  group_id: string | null;
  room_name: string;
  checked_in_at: string | null;
  checked_out_at: string | null;
  created_at: string;
  selected_options: { name: string; price: number }[] | null;
  has_review: boolean;
  pending_date_change: {
    id: string;
    new_check_in: string;
    new_check_out: string;
    new_total_price: number;
    price_difference: number;
    status: string;
    new_room_id: string | null;
    new_room_name: string | null;
  } | null;
}

const statusConfig: Record<string, { color: string; icon: React.ElementType }> = {
  pending: { color: "bg-amber-50 text-amber-800", icon: Clock },
  verified: { color: "bg-pine-mist text-pine", icon: CheckCircle2 },
  confirmed: { color: "bg-pine-mist text-pine", icon: CheckCircle2 },
  rejected: { color: "bg-red-50 text-red-700", icon: XCircle },
  cancelled: { color: "bg-red-50 text-red-700", icon: XCircle },
  completed: { color: "bg-mist-2 text-ink-2", icon: CheckCircle2 },
};

export type BookingSearchViewMode = "check-in-out" | "change-booking";

interface BookingSearchViewProps {
  mode: BookingSearchViewMode;
  homestayId: string;
  /** For the phone's slip page, which shows the homestay's name and photo. */
  homestaySlug: string;
  promptpayId?: string;
  hostName?: string;
  cancellationDays?: number;
  paymentDisplay?: string;
  bankName?: string | null;
  bankAccountNumber?: string | null;
  bankAccountName?: string | null;
  facebookUrl?: string | null;
  hostPhone?: string | null;
}

export function BookingSearchView({ mode, homestayId, homestaySlug, promptpayId, hostName, cancellationDays: propCancellationDays, paymentDisplay, bankName, bankAccountNumber, bankAccountName, facebookUrl, hostPhone }: BookingSearchViewProps) {
  const t = useTranslations("bookingSearch");
  const tb = useTranslations("booking");
  const tr = useTranslations("reviews");
  const trp = useTranslations("reviewsPage");
  const locale = useLocale();
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const canSearch = isValidPhone(phone) && isValidEmail(email);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [reviewingBookingId, setReviewingBookingId] = useState<string | null>(null);
  const [reviewingGuestEmail, setReviewingGuestEmail] = useState("");
  const [checkingIn, setCheckingIn] = useState<string | null>(null);
  const [confirmingCheckInId, setConfirmingCheckInId] = useState<string | null>(null);
  const [payingBalanceId, setPayingBalanceId] = useState<string | null>(null);
  const [balancePayMethod, setBalancePayMethod] = useState<"transfer" | "cash" | null>(null);
  const [balanceSlipFile, setBalanceSlipFile] = useState<File | null>(null);
  const [balanceSlipPreview, setBalanceSlipPreview] = useState<string | null>(null);
  const [submittingBalance, setSubmittingBalance] = useState(false);
  const balanceFileRef = useRef<HTMLInputElement>(null);
  const [cancellationDays, setCancellationDays] = useState(propCancellationDays || 0);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [submittingCancel, setSubmittingCancel] = useState(false);
  const [changingDatesId, setChangingDatesId] = useState<string | null>(null);
  const [dateRange, setDateRange] = useState<DateRange | undefined>(undefined);
  const [submittingDateChange, setSubmittingDateChange] = useState(false);
  const [dateChangePriceInfo, setDateChangePriceInfo] = useState<{ new_total_price: number; price_difference: number; additional_payment: number; amount_paid: number; deposit_available: boolean; new_deposit: number; full_outstanding: number } | null>(null);
  const [dcPaymentOption, setDcPaymentOption] = useState<"full" | "deposit">("deposit");
  const [dateChangeSlipFile, setDateChangeSlipFile] = useState<File | null>(null);
  const [dateChangeSlipPreview, setDateChangeSlipPreview] = useState<string | null>(null);
  const dateChangeFileRef = useRef<HTMLInputElement>(null);
  const [noRefundConfirmed, setNoRefundConfirmed] = useState(false);
  const isMobile = useIsMobile();
  const [dcUploadSessionId] = useState(() => crypto.randomUUID());
  const [dcPhoneSlipReceived, setDcPhoneSlipReceived] = useState(false);
  const dcPollingRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [dcDisabledDates, setDcDisabledDates] = useState<Set<string>>(new Set());
  // Set when a tap would have produced a stay running across an unusable night,
  // so the alert below can name the night that blocked it.
  const [dcCrossedNight, setDcCrossedNight] = useState<string | null>(null);
  const [dcLoadingAvailability, setDcLoadingAvailability] = useState(false);
  const [dcRooms, setDcRooms] = useState<{ id: string; name: string }[]>([]);
  const [dcSelectedRoomId, setDcSelectedRoomId] = useState<string | null>(null);
  const dcSummaryRef = useRef<HTMLDivElement>(null);
  // The price is previewed as soon as both dates are picked; a newer pick
  // makes an older answer stale.
  const [dcPreviewLoading, setDcPreviewLoading] = useState(false);
  const dcPreviewSeq = useRef(0);
  const dcScrollToSummary = useRef(false);
  const [dcUnavailableModal, setDcUnavailableModal] = useState<"unavailable" | "blocked" | null>(null);
  const dcUnavailableBookingRef = useRef<SearchResult | null>(null);
  const [dcSent, setDcSent] = useState<DateChangeSent | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileError, setTurnstileError] = useState(false);
  const turnstileRef = useRef<TurnstileInstance>(null);
  const turnstileSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const turnstilePassed = !!turnstileToken || turnstileError;

  const showCheckInOutActions = mode === "check-in-out";
  const showChangeBookingActions = mode === "change-booking";

  const isDcRangeValid = useMemo(() => {
    if (!dateRange?.from || !dateRange?.to) return false;
    const end = subDays(dateRange.to, 1);
    if (end < dateRange.from) return false;
    const days = eachDayOfInterval({ start: dateRange.from, end });
    return days.every((d) => !dcDisabledDates.has(format(d, "yyyy-MM-dd")));
  }, [dateRange, dcDisabledDates]);

  // Availability is measured in NIGHTS: a stay is half-open [check-in, check-out),
  // so a night that is booked or blocked for this room still works as a CHECK-OUT.
  // Only while the check-out is missing does such a night become tappable — and
  // only as the check-out of THIS stay. react-day-picker sets from===to on the
  // first tap, which is the "check-out still missing" state.
  const dcPendingCheckIn =
    dateRange?.from && (!dateRange.to || dateRange.to.getTime() === dateRange.from.getTime())
      ? dateRange.from
      : null;
  const isDcDayDisabled = useMemo(
    () => makeStayDisabledMatcher(dcDisabledDates, dcPendingCheckIn),
    [dcDisabledDates, dcPendingCheckIn],
  );

  const dcEffectiveAdditional = useMemo(() => {
    if (!dateChangePriceInfo) return 0;
    if (dateChangePriceInfo.deposit_available && dcPaymentOption === "deposit") {
      return Math.max(0, dateChangePriceInfo.new_deposit - dateChangePriceInfo.amount_paid);
    }
    return dateChangePriceInfo.full_outstanding;
  }, [dateChangePriceInfo, dcPaymentOption]);

  // When the submit itself is answered with PAYMENT_REQUIRED (the price moved
  // since the preview), the summary changes below the button: bring it into view.
  useEffect(() => {
    const el = dcSummaryRef.current;
    if (!dateChangePriceInfo || !el || !dcScrollToSummary.current) return;
    dcScrollToSummary.current = false;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    el.focus({ preventScroll: true });
  }, [dateChangePriceInfo]);

  const handleCheckin = async (bookingId: string, guestEmail: string, action: "checkin" | "checkout") => {
    setCheckingIn(bookingId);
    try {
      const res = await fetch("/api/bookings/checkin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ booking_id: bookingId, guest_email: guestEmail, action }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.error === "BALANCE_DUE") {
          setPayingBalanceId(bookingId);
          toast.error(t("balanceDueCheckout", { amount: data.balance_due.toLocaleString() }));
        } else if (data.error === "ALREADY_CHECKED_IN") {
          toast.error(t("alreadyCheckedIn"));
        } else if (data.error === "ALREADY_CHECKED_OUT") {
          toast.error(t("alreadyCheckedOut"));
        } else {
          toast.error(t("checkInOutError"));
        }
      } else {
        if (action === "checkin") {
          toast.success(t("checkedIn"));
          setResults((prev) =>
            prev.map((b) => (b.id === bookingId ? { ...b, checked_in_at: new Date().toISOString() } : b))
          );
        } else {
          toast.success(t("checkedOut"));
          setResults((prev) =>
            prev.map((b) => (b.id === bookingId ? { ...b, checked_out_at: new Date().toISOString(), status: "completed" } : b))
          );
        }
      }
    } catch {
      toast.error(t("checkInOutError"));
    } finally {
      setCheckingIn(null);
      setConfirmingCheckInId(null);
    }
  };

  const handlePayBalance = async (booking: SearchResult) => {
    if (!balanceSlipFile || !promptpayId) return;
    setSubmittingBalance(true);
    try {
      const balanceDue = booking.total_price - (booking.amount_paid || 0);

      const verifyForm = new FormData();
      verifyForm.append("file", balanceSlipFile);
      verifyForm.append("expected_amount", balanceDue.toString());
      verifyForm.append("expected_receiver", promptpayId);
      if (bankAccountNumber) {
        verifyForm.append("expected_receiver_bank", bankAccountNumber);
      }

      const verifyRes = await fetch("/api/verify-slip", {
        method: "POST",
        body: verifyForm,
      });
      const verifyData = await verifyRes.json();

      if (verifyRes.status === 409 && verifyData.duplicate) {
        toast.error(t("errorSlipDuplicate"));
        setBalanceSlipFile(null);
        setBalanceSlipPreview(null);
        if (balanceFileRef.current) balanceFileRef.current.value = "";
        setSubmittingBalance(false);
        return;
      }

      if (!verifyData.verified) {
        toast.error(verifyData.message || t("errorSlipVerify"));
        setBalanceSlipFile(null);
        setBalanceSlipPreview(null);
        if (balanceFileRef.current) balanceFileRef.current.value = "";
        setSubmittingBalance(false);
        return;
      }

      const payRes = await fetch("/api/bookings/pay-balance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          booking_id: booking.id,
          guest_email: booking.guest_email,
          method: "transfer",
          slip_hash: verifyData.slip_hash,
          slip_trans_ref: verifyData.slip_trans_ref || null,
          payment_slip_url: verifyData.payment_slip_url || null,
          easyslip_response: verifyData.easyslip_response || null,
        }),
      });

      if (!payRes.ok) {
        toast.error(t("errorPayment"));
        setSubmittingBalance(false);
        return;
      }

      toast.success(t("balancePaid"));
      setResults((prev) =>
        prev.map((b) =>
          b.id === booking.id
            ? { ...b, amount_paid: b.total_price, payment_type: "full" }
            : b
        )
      );
      setPayingBalanceId(null);
      setBalancePayMethod(null);
      setBalanceSlipFile(null);
      setBalanceSlipPreview(null);
    } catch {
      toast.error(t("errorPayment"));
    } finally {
      setSubmittingBalance(false);
    }
  };

  const handleReviewSuccess = (bookingId: string) => {
    setResults((prev) =>
      prev.map((b) => (b.id === bookingId ? { ...b, has_review: true } : b))
    );
    setReviewingBookingId(null);
    setReviewingGuestEmail("");
  };

  const handleCancelBooking = async (bookingId: string) => {
    setSubmittingCancel(true);
    try {
      const res = await fetch("/api/bookings/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          booking_id: bookingId,
          // The route checks it against the booking (the id alone is not enough).
          guest_email: results.find((b) => b.id === bookingId)?.guest_email,
          reason: cancelReason.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.error === "TOO_LATE") {
          toast.error(t("cancelTooLate", { days: data.cancellation_days }));
        } else if (data.error === "CANCELLATION_DISABLED") {
          toast.error(t("cancelNotAllowed"));
        } else {
          toast.error(t("cancelError"));
        }
        return;
      }
      toast.success(t("cancelSuccess"));
      setResults((prev) =>
        prev.map((b) => (b.id === bookingId ? { ...b, status: "cancelled" } : b))
      );
    } catch {
      toast.error(t("cancelError"));
    } finally {
      setSubmittingCancel(false);
      setCancellingId(null);
      setCancelReason("");
    }
  };

  const resetDateChangeState = useCallback(() => {
    dcPreviewSeq.current += 1;
    setDcPreviewLoading(false);
    setChangingDatesId(null);
    setDateRange(undefined);
    setDateChangePriceInfo(null);
    setDateChangeSlipFile(null);
    setDateChangeSlipPreview(null);
    setNoRefundConfirmed(false);
    setDcPhoneSlipReceived(false);
    setDcPaymentOption("deposit");
    setDcDisabledDates(new Set());
    setDcCrossedNight(null);
    setDcRooms([]);
    setDcSelectedRoomId(null);
    if (dcPollingRef.current) {
      clearInterval(dcPollingRef.current);
      dcPollingRef.current = null;
    }
  }, []);

  const handleDateChangeSubmit = async (booking: SearchResult) => {
    if (!dateRange?.from || !dateRange?.to) return;
    setSubmittingDateChange(true);
    try {
      const newCheckIn = format(dateRange.from, "yyyy-MM-dd");
      const newCheckOut = format(dateRange.to, "yyyy-MM-dd");

      const body: Record<string, unknown> = {
        booking_id: booking.id,
        guest_email: booking.guest_email,
        new_check_in: newCheckIn,
        new_check_out: newCheckOut,
        payment_option: dcPaymentOption,
      };

      if (dcSelectedRoomId && dcSelectedRoomId !== booking.room_id) {
        body.new_room_id = dcSelectedRoomId;
      }

      if (dateChangePriceInfo && dcEffectiveAdditional > 0 && dateChangeSlipFile && promptpayId) {
        const verifyForm = new FormData();
        verifyForm.append("file", dateChangeSlipFile);
        verifyForm.append("expected_amount", dcEffectiveAdditional.toString());
        verifyForm.append("expected_receiver", promptpayId);
        if (bankAccountNumber) {
          verifyForm.append("expected_receiver_bank", bankAccountNumber);
        }

        const verifyRes = await fetch("/api/verify-slip", { method: "POST", body: verifyForm });
        const verifyData = await verifyRes.json();

        if (verifyRes.status === 409 && verifyData.duplicate) {
          toast.error(t("errorSlipDuplicate"));
          setDateChangeSlipFile(null);
          setDateChangeSlipPreview(null);
          setDcPhoneSlipReceived(false);
          if (dateChangeFileRef.current) dateChangeFileRef.current.value = "";
          setSubmittingDateChange(false);
          return;
        }
        if (verifyData.slip_pending) {
          toast.error(t("errorSlipPending"));
          setSubmittingDateChange(false);
          return;
        }
        if (!verifyData.verified) {
          toast.error(verifyData.message || t("errorSlipVerify"));
          setDateChangeSlipFile(null);
          setDateChangeSlipPreview(null);
          setDcPhoneSlipReceived(false);
          if (dateChangeFileRef.current) dateChangeFileRef.current.value = "";
          setSubmittingDateChange(false);
          return;
        }

        body.slip_hash = verifyData.slip_hash;
        body.slip_trans_ref = verifyData.slip_trans_ref || null;
        body.payment_slip_url = verifyData.payment_slip_url || null;
        body.easyslip_response = verifyData.easyslip_response || null;
        body.easyslip_verified = verifyData.verified;
      }

      const res = await fetch("/api/bookings/change-dates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();

      if (!res.ok) {
        if (data.error === "PAYMENT_REQUIRED") {
          dcScrollToSummary.current = true;
          setDateChangePriceInfo({ new_total_price: data.new_total_price, price_difference: data.price_difference, additional_payment: data.additional_payment, amount_paid: data.amount_paid, deposit_available: data.deposit_available || false, new_deposit: data.new_deposit || 0, full_outstanding: data.full_outstanding || 0 });
          setSubmittingDateChange(false);
          return;
        }
        if (data.error === "PENDING_EXISTS") {
          toast.error(t("pendingExists"));
        } else if (data.error === "DATES_UNAVAILABLE") {
          dcUnavailableBookingRef.current = booking;
          setDcUnavailableModal("unavailable");
        } else if (data.error === "DATES_BLOCKED") {
          dcUnavailableBookingRef.current = booking;
          setDcUnavailableModal("blocked");
        } else {
          toast.error(data.message || t("dateChangeError"));
        }
        return;
      }

      setDcSent({
        checkIn: fmtDate(dateRange.from, "d MMM yyyy", locale),
        checkOut: fmtDate(dateRange.to, "d MMM yyyy", locale),
        roomName: dcSelectedRoomId && dcSelectedRoomId !== booking.room_id
          ? (dcRooms.find((r) => r.id === dcSelectedRoomId)?.name ?? null)
          : null,
      });
      setResults((prev) =>
        prev.map((b) =>
          b.id === booking.id
            ? {
                ...b,
                pending_date_change: {
                  id: data.request?.id || "",
                  new_check_in: newCheckIn,
                  new_check_out: newCheckOut,
                  new_total_price: data.new_total_price,
                  price_difference: data.price_difference,
                  status: "pending",
                  new_room_id: dcSelectedRoomId,
                  new_room_name: dcSelectedRoomId ? (dcRooms.find((r) => r.id === dcSelectedRoomId)?.name ?? null) : null,
                },
              }
            : b
        )
      );
      resetDateChangeState();
    } catch {
      toast.error(t("dateChangeError"));
    } finally {
      setSubmittingDateChange(false);
    }
  };

  // Asks the server for the new price without creating the request, so the
  // guest sees what they will pay, or the no-refund warning, before sending.
  // If the preview fails the guest can still send: the submit runs every check.
  const fetchDcPreview = async (booking: SearchResult, from: Date, to: Date) => {
    const seq = ++dcPreviewSeq.current;
    setDcPreviewLoading(true);
    try {
      const body: Record<string, unknown> = {
        booking_id: booking.id,
        guest_email: booking.guest_email,
        new_check_in: format(from, "yyyy-MM-dd"),
        new_check_out: format(to, "yyyy-MM-dd"),
        preview: true,
      };
      if (dcSelectedRoomId && dcSelectedRoomId !== booking.room_id) body.new_room_id = dcSelectedRoomId;
      const res = await fetch("/api/bookings/change-dates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (seq !== dcPreviewSeq.current) return;
      if (res.ok && data.preview) {
        setDateChangePriceInfo({ new_total_price: data.new_total_price, price_difference: data.price_difference, additional_payment: data.additional_payment, amount_paid: data.amount_paid, deposit_available: data.deposit_available || false, new_deposit: data.new_deposit || 0, full_outstanding: data.full_outstanding || 0 });
      } else if (data.error === "DATES_UNAVAILABLE" || data.error === "DATES_BLOCKED") {
        dcUnavailableBookingRef.current = booking;
        setDcUnavailableModal(data.error === "DATES_BLOCKED" ? "blocked" : "unavailable");
      } else if (data.error === "PENDING_EXISTS") {
        toast.error(t("pendingExists"));
      }
    } catch {
      // Network failure: leave the price unknown; the submit still checks it.
    } finally {
      if (seq === dcPreviewSeq.current) setDcPreviewLoading(false);
    }
  };

  const fetchDisabledDates = async (booking: SearchResult, overrideRoomId?: string) => {
    const targetRoomId = overrideRoomId || booking.room_id;
    setDcLoadingAvailability(true);
    try {
      const availRes = await fetch(`/api/bookings/availability?homestay_id=${homestayId}`, { cache: "no-store" });
      const availData = await availRes.json();
      const allRanges: { id: string; room_id: string | null; check_in: string; check_out: string }[] = availData.bookedRanges || [];
      // The guest's own nights are free for them: they are moving out of those.
      const bookedRanges = allRanges.filter((b) => b.id !== booking.id);

      const supabase = createClient();
      const { data: blockedRows } = await supabase
        .from("blocked_dates")
        .select("date, room_id")
        .eq("homestay_id", homestayId);

      let roomQty = 1;
      if (targetRoomId) {
        const { data: roomRow } = await supabase
          .from("rooms")
          .select("quantity")
          .eq("id", targetRoomId)
          .single();
        if (roomRow) roomQty = (roomRow as { quantity: number }).quantity || 1;
      }

      const booked = targetRoomId ? getFullyBookedForRoom(targetRoomId, roomQty, bookedRanges) : new Set<string>();
      const blocked = new Set<string>();
      (blockedRows || []).forEach((d: { date: string; room_id: string | null }) => {
        if (d.room_id === null || d.room_id === targetRoomId) {
          blocked.add(d.date);
        }
      });

      // Booked and blocked both mean "nobody can sleep here that night", and
      // both are equally fine to check out on, so one set covers the picker.
      setDcDisabledDates(new Set([...booked, ...blocked]));
    } catch {
      // Fail silently
    } finally {
      setDcLoadingAvailability(false);
    }
  };

  const fetchRoomsForHomestay = async () => {
    try {
      const supabase = createClient();
      const { data: roomRows } = await supabase
        .from("rooms")
        .select("id, name")
        .eq("homestay_id", homestayId)
        .order("name");
      setDcRooms((roomRows as { id: string; name: string }[]) || []);
    } catch {
      setDcRooms([]);
    }
  };

  const handleDcUnavailableClose = () => {
    const booking = dcUnavailableBookingRef.current;
    setDcUnavailableModal(null);
    dcUnavailableBookingRef.current = null;
    if (booking) {
      fetchDisabledDates(booking, dcSelectedRoomId || undefined);
    }
    setDateRange(undefined);
    setDateChangePriceInfo(null);
    setDateChangeSlipFile(null);
    setDateChangeSlipPreview(null);
    setNoRefundConfirmed(false);
    setDcPhoneSlipReceived(false);
    setDcPaymentOption("deposit");
    setDcCrossedNight(null);
  };

  useEffect(() => {
    if (
      dateChangePriceInfo &&
      dcEffectiveAdditional > 0 &&
      !dateChangeSlipFile &&
      !dcPhoneSlipReceived &&
      !isMobile
    ) {
      dcPollingRef.current = setInterval(async () => {
        try {
          const res = await fetch(`/api/slip-upload/${dcUploadSessionId}`);
          const data = await res.json();
          if (data.uploaded && data.url) {
            setDcPhoneSlipReceived(true);
            const response = await fetch(data.url);
            const blob = await response.blob();
            const file = new File([blob], "phone-slip.jpg", { type: blob.type });
            setDateChangeSlipFile(file);
            setDateChangeSlipPreview(data.url);
            toast.success(t("slipReceivedFromPhone"));
            if (dcPollingRef.current) {
              clearInterval(dcPollingRef.current);
              dcPollingRef.current = null;
            }
          }
        } catch {
          // ignore polling errors
        }
      }, 3000);
    }
    return () => {
      if (dcPollingRef.current) {
        clearInterval(dcPollingRef.current);
        dcPollingRef.current = null;
      }
    };
  }, [dateChangePriceInfo, dcEffectiveAdditional, dateChangeSlipFile, dcPhoneSlipReceived, isMobile, dcUploadSessionId, t]);

  const handleSearch = async () => {
    if (!canSearch) return;
    setLoading(true);
    setSearched(true);
    try {
      const res = await fetch("/api/bookings/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ homestay_id: homestayId, phone, email: email.trim() }),
      });
      const data = await res.json();
      setResults(data.bookings || []);
      if (data.cancellation_days !== undefined) {
        setCancellationDays(data.cancellation_days);
      }
    } catch {
      setResults([]);
    } finally {
      setLoading(false);
    }
  };

  const stay = dateRange?.from && dateRange.to && dateRange.to > dateRange.from ? { from: dateRange.from, to: dateRange.to } : null;
  const bank = paymentDisplay === "bank" && bankName && bankAccountNumber && bankAccountName
    ? { name: bankName, number: bankAccountNumber, holder: bankAccountName }
    : null;

  /** A new house, new dates, or another amount to pay: the slip chosen for the old one no longer counts. */
  const clearDcSlip = () => {
    setDateChangeSlipFile(null);
    setDateChangeSlipPreview(null);
    setDcPhoneSlipReceived(false);
  };
  const clearBalanceSlip = () => {
    setBalanceSlipFile(null);
    setBalanceSlipPreview(null);
    if (balanceFileRef.current) balanceFileRef.current.value = "";
  };
  /** Emptied first, so picking the same file again still counts as a change. */
  const pickFile = (input: HTMLInputElement | null) => {
    if (!input) return;
    input.value = "";
    input.click();
  };

  const renderBalance = (booking: SearchResult, balanceDue: number) => (
    <>
      <p id={`balance-due-${booking.id}`} className="text-[15px] font-semibold text-ink">{t("balanceBeforeCheckout")}</p>

      {payingBalanceId !== booking.id && (
        <button type="button" className={TOOL_PRIMARY} onClick={() => { setPayingBalanceId(booking.id); setBalancePayMethod(null); }}>
          <CreditCard aria-hidden className="size-[18px] shrink-0" />
          {t("payRemaining", { amount: balanceDue.toLocaleString() })}
        </button>
      )}

      {payingBalanceId === booking.id && !balancePayMethod && (
        <div className="flex flex-col gap-2.5 sm:flex-row">
          {promptpayId && (
            <button type="button" className={TOOL_OUTLINE} onClick={() => setBalancePayMethod("transfer")}>
              <CreditCard aria-hidden className="size-[18px] shrink-0" />
              {t("payViaTransfer")}
            </button>
          )}
          <button type="button" className={TOOL_OUTLINE} onClick={() => setBalancePayMethod("cash")}>
            <Banknote aria-hidden className="size-[18px] shrink-0" />
            {t("payViaCash")}
          </button>
        </div>
      )}

      {payingBalanceId === booking.id && balancePayMethod === "transfer" && promptpayId && (
        <>
          <input
            ref={balanceFileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0] || null;
              setBalanceSlipFile(f);
              setBalanceSlipPreview(f ? URL.createObjectURL(f) : null);
            }}
          />
          {balanceSlipPreview ? (
            <>
              <SlipPreview src={balanceSlipPreview} size="md" onChange={() => pickFile(balanceFileRef.current)} onRemove={clearBalanceSlip} disabled={submittingBalance} />
              <button type="button" className={TOOL_PRIMARY} onClick={() => handlePayBalance(booking)} disabled={submittingBalance}>
                {submittingBalance ? <Loader2 aria-hidden className="size-[18px] shrink-0 animate-spin" /> : <CreditCard aria-hidden className="size-[18px] shrink-0" />}
                {t("payRemaining", { amount: balanceDue.toLocaleString() })}
              </button>
            </>
          ) : isMobile ? (
            <PayOnPhone label={t("payRemainingLabel")} amount={balanceDue} promptpayId={promptpayId} hostName={hostName} bank={bank} onPickSlip={() => balanceFileRef.current?.click()} />
          ) : (
            <div className="grid gap-3.5 md:grid-cols-2 md:items-center">
              <PayTo label={t("payRemainingLabel")} amount={balanceDue} promptpayId={promptpayId} bank={bank} />
              <SlipDrop label={t("uploadSlip")} onClick={() => balanceFileRef.current?.click()} />
            </div>
          )}
        </>
      )}

      {/* Cash is recorded by the host (/dashboard/checkins), not by the guest. */}
      {payingBalanceId === booking.id && balancePayMethod === "cash" && (
        <p role="status" className="flex items-start gap-2.5 rounded-xl bg-mist p-3.5 text-[15px] leading-relaxed text-ink">
          <Banknote aria-hidden className="mt-0.5 size-5 shrink-0 text-pine" />
          {t("cashHandToHost", { amount: balanceDue.toLocaleString() })}
        </p>
      )}
    </>
  );

  const renderCancel = (booking: SearchResult) =>
    cancellingId === booking.id ? (
      <div className="space-y-3 rounded-xl bg-red-50 p-4">
        <p className="text-[15px] leading-relaxed font-semibold text-red-800">{t("cancelConfirmDesc")}</p>
        <textarea
          value={cancelReason}
          onChange={(e) => setCancelReason(e.target.value)}
          placeholder={t("cancelReasonPlaceholder")}
          aria-label={t("cancelReasonPlaceholder")}
          rows={2}
          className={TOOL_TEXTAREA}
        />
        <div className="flex flex-col-reverse gap-2.5 sm:flex-row">
          <button type="button" className={TOOL_OUTLINE} onClick={() => { setCancellingId(null); setCancelReason(""); }} disabled={submittingCancel}>
            {t("cancelKeepBooking")}
          </button>
          <button type="button" className={TOOL_DANGER} onClick={() => handleCancelBooking(booking.id)} disabled={submittingCancel}>
            {submittingCancel && <Loader2 aria-hidden className="size-[18px] shrink-0 animate-spin" />}
            {t("cancelConfirmButton")}
          </button>
        </div>
      </div>
    ) : (
      <div className="text-center">
        <button type="button" className={TOOL_LINK_DANGER} onClick={() => setCancellingId(booking.id)}>{t("cancelBooking")}</button>
      </div>
    );

  const renderCheckIn = (booking: SearchResult) => {
    if (booking.check_in > billingTodayStr()) {
      // Before the stay the button stays visible but disabled, with the day it opens.
      return (
        <>
          <button type="button" className={TOOL_PRIMARY} disabled aria-describedby={`checkin-from-${booking.id}`}>
            <LogIn aria-hidden className="size-[18px] shrink-0" />
            {t("checkIn")}
          </button>
          <p id={`checkin-from-${booking.id}`} className="text-center text-sm text-ink-2">
            {t("checkInFrom", { date: fmtDateStr(booking.check_in, "d MMM yyyy", locale) })}
          </p>
        </>
      );
    }
    if (confirmingCheckInId !== booking.id) {
      return (
        <button type="button" className={TOOL_PRIMARY} onClick={() => setConfirmingCheckInId(booking.id)}>
          <LogIn aria-hidden className="size-[18px] shrink-0" />
          {t("checkIn")}
        </button>
      );
    }
    return (
      <>
        <p className="text-[15px] font-semibold text-ink">{t("checkInConfirmTitle", { house: booking.room_name })}</p>
        <div className="flex flex-col-reverse gap-2.5 sm:flex-row">
          <button type="button" className={TOOL_OUTLINE} onClick={() => setConfirmingCheckInId(null)} disabled={checkingIn === booking.id}>
            {t("checkInNotYet")}
          </button>
          <button type="button" className={TOOL_PRIMARY} onClick={() => handleCheckin(booking.id, booking.guest_email, "checkin")} disabled={checkingIn === booking.id}>
            {checkingIn === booking.id ? <Loader2 aria-hidden className="size-[18px] shrink-0 animate-spin" /> : <LogIn aria-hidden className="size-[18px] shrink-0" />}
            {t("checkInConfirm")}
          </button>
        </div>
      </>
    );
  };

  /** The guest may still cancel: the host allows it, and the stay is far enough off. */
  const canCancel = (booking: SearchResult) => {
    if (cancellationDays <= 0) return false;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const checkInDate = new Date(booking.check_in);
    checkInDate.setHours(0, 0, 0, 0);
    return Math.floor((checkInDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24)) >= cancellationDays;
  };

  const renderBooking = (booking: SearchResult) => {
    const config = statusConfig[booking.status] || statusConfig.pending;
    const StatusIcon = config.icon;
    const isCheckedInStay = booking.status === "confirmed" && !!booking.checked_in_at && !booking.checked_out_at;
    const notStarted = booking.status === "confirmed" && !booking.checked_in_at;
    const balanceDue = booking.total_price - (booking.amount_paid || 0);
    const change = booking.pending_date_change;
    const hasActions = showChangeBookingActions || notStarted || isCheckedInStay || booking.status === "completed";

    return (
      <>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className={TOOL_H2}>{booking.room_name}</h2>
            {booking.group_id && (
              <span className="mt-1 inline-flex rounded-full bg-mist-2 px-2.5 py-0.5 text-[13px] font-medium text-ink-2">{t("groupBookingBadge")}</span>
            )}
          </div>
          <span className={`${CHIP} ${config.color}`}>
            <StatusIcon aria-hidden className="size-3.5" />
            {isCheckedInStay ? t("checkedIn") : t(`status.${booking.status}`)}
          </span>
        </div>

        <div className="mt-3.5 grid grid-cols-2 gap-2.5">
          <DateTile icon={LogIn} label={t("checkIn")}>{fmtDateStr(booking.check_in, "EEE d MMM yyyy", locale)}</DateTile>
          <DateTile icon={LogOut} label={t("checkOut")}>{fmtDateStr(booking.check_out, "EEE d MMM yyyy", locale)}</DateTile>
        </div>

        <dl className="mt-4 space-y-2 text-sm">
          <Row label={tb("fullName")}>{booking.guest_name}</Row>
          <Row label={tb("quickCodeLabel")}>{booking.id.slice(0, 8)}</Row>
          <Row label={tb("stayTotal")}>฿{booking.total_price.toLocaleString()}</Row>
          {booking.selected_options && booking.selected_options.length > 0 && (
            <Row label={t("options")}>{booking.selected_options.map((o) => o.name).join(", ")}</Row>
          )}
          {booking.payment_type === "deposit" && <Row label={t("amountPaid")}>฿{(booking.amount_paid || 0).toLocaleString()}</Row>}
          {balanceDue > 0 && (
            <div className="flex items-baseline justify-between gap-4 text-amber-800">
              <dt className="font-semibold">{t("remainingBalance")}</dt>
              <dd className="text-lg font-bold tabular-nums">฿{balanceDue.toLocaleString()}</dd>
            </div>
          )}
        </dl>

        {hasActions && (
          <div className="mt-4 space-y-2.5 border-t border-line pt-4">
            {notStarted && showCheckInOutActions && renderCheckIn(booking)}
            {notStarted && showCheckInOutActions && canCancel(booking) && renderCancel(booking)}

            {notStarted && change && (
              <div className="flex items-start gap-3 rounded-xl bg-amber-50 p-3.5 text-amber-900">
                <Clock aria-hidden className="mt-0.5 size-5 shrink-0" />
                <div className="text-sm leading-relaxed">
                  <p className="text-[15px] font-bold">{t("dateChangePending")}</p>
                  <p>
                    <KeepWords>
                      {t("dateChangePendingDesc", {
                        checkIn: fmtDateStr(change.new_check_in, "d MMM yyyy", locale),
                        checkOut: fmtDateStr(change.new_check_out, "d MMM yyyy", locale),
                      })}
                    </KeepWords>
                  </p>
                  {change.new_room_id && change.new_room_id !== booking.room_id && (
                    <p>{t("dateChangePendingRoom", { oldRoom: booking.room_name, newRoom: change.new_room_name || "—" })}</p>
                  )}
                </div>
              </div>
            )}

            {notStarted && showChangeBookingActions && !change && (
              <button
                type="button"
                className={TOOL_PRIMARY}
                onClick={() => {
                  setChangingDatesId(booking.id);
                  setDcSelectedRoomId(booking.room_id);
                  fetchDisabledDates(booking);
                  fetchRoomsForHomestay();
                }}
              >
                <ArrowRightLeft aria-hidden className="size-[18px] shrink-0" />
                {t("changeDates")}
              </button>
            )}

            {showChangeBookingActions && !notStarted && (
              <p className="text-sm leading-relaxed text-ink-2"><KeepWords>{t("dcNotChangeable")}</KeepWords></p>
            )}

            {showCheckInOutActions && isCheckedInStay && booking.checked_in_at && (
              <>
                <p className="flex items-center gap-2 text-sm text-ink-2">
                  <CheckCircle2 aria-hidden className="size-[18px] shrink-0 text-pine" />
                  {t("checkedInAt", { time: fmtDate(new Date(booking.checked_in_at), "d MMM yyyy HH:mm", locale) })}
                </p>
                {balanceDue > 0 && renderBalance(booking, balanceDue)}
                {/* Shown while a balance is due too, disabled, so the guest sees the step after paying. */}
                <button
                  type="button"
                  className={TOOL_PRIMARY}
                  onClick={() => handleCheckin(booking.id, booking.guest_email, "checkout")}
                  disabled={balanceDue > 0 || checkingIn === booking.id}
                  aria-describedby={balanceDue > 0 ? `balance-due-${booking.id}` : undefined}
                >
                  {checkingIn === booking.id ? <Loader2 aria-hidden className="size-[18px] shrink-0 animate-spin" /> : <LogOut aria-hidden className="size-[18px] shrink-0" />}
                  {t("checkOut")}
                </button>
              </>
            )}

            {showCheckInOutActions && booking.status === "completed" && (
              booking.has_review ? (
                <span className={`${CHIP} bg-pine-mist text-pine`}>
                  <CheckCircle2 aria-hidden className="size-3.5" />
                  {tr("reviewed")}
                </span>
              ) : (
                <button
                  type="button"
                  className={TOOL_OUTLINE}
                  onClick={() => {
                    setReviewingBookingId(booking.id);
                    setReviewingGuestEmail(booking.guest_email);
                  }}
                >
                  <PenLine aria-hidden className="size-[18px] shrink-0" />
                  {tr("writeReview")}
                </button>
              )
            )}
          </div>
        )}
      </>
    );
  };

  // The server refuses a request that changes nothing.
  const isSameStay = (booking: SearchResult, range: DateRange | undefined) =>
    !!range?.from &&
    !!range.to &&
    format(range.from, "yyyy-MM-dd") === booking.check_in &&
    format(range.to, "yyyy-MM-dd") === booking.check_out &&
    (!dcSelectedRoomId || dcSelectedRoomId === booking.room_id);

  const renderChangeForm = (booking: SearchResult) => {
    const sameStay = isSameStay(booking, dateRange);
    const price = dateChangePriceInfo;
    const mustPay = price !== null && dcEffectiveAdditional > 0;
    const cheaper = price !== null && dcEffectiveAdditional === 0 && price.price_difference < 0;
    // The amount to pay moves the buttons under the payment row, across the whole card.
    const payPanel = mustPay && !!promptpayId;
    const depositNow = price ? Math.max(0, price.new_deposit - price.amount_paid) : 0;
    const laterBalance = price ? Math.max(0, price.new_total_price - price.amount_paid - dcEffectiveAdditional) : 0;

    const buttons = (
      <div className={`flex flex-col-reverse gap-2.5 ${payPanel ? "sm:flex-row" : ""}`}>
        <button type="button" className={`${TOOL_OUTLINE} ${payPanel ? "sm:w-auto sm:px-8" : ""}`} onClick={resetDateChangeState} disabled={submittingDateChange}>
          {t("cancelDateChange")}
        </button>
        <button
          type="button"
          className={`${TOOL_PRIMARY} ${payPanel ? "py-3 leading-snug sm:flex-1" : "px-3!"}`}
          onClick={() => handleDateChangeSubmit(booking)}
          disabled={submittingDateChange || dcPreviewLoading || !isDcRangeValid || sameStay || (mustPay && !dateChangeSlipFile && !dcPhoneSlipReceived) || (cheaper && !noRefundConfirmed)}
        >
          {submittingDateChange && <Loader2 aria-hidden className="size-[18px] shrink-0 animate-spin" />}
          {mustPay ? t("dcConfirmPaySubmit", { amount: dcEffectiveAdditional.toLocaleString() }) : t("submitDateChange")}
        </button>
      </div>
    );

    return (
      <>
        <div className="flex items-start gap-1.5">
          <button
            type="button"
            onClick={resetDateChangeState}
            aria-label={t("cancelDateChange")}
            className={`-mt-1.5 -ml-2.5 inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink transition-colors hover:bg-mist ${TOOL_RING}`}
          >
            <ChevronLeft aria-hidden className="size-6" />
          </button>
          <div>
            <h2 className={TOOL_H2}>{t("changeDates")}</h2>
            <p className="text-sm text-ink-2">
              {booking.room_name} · {fmtStayArrow(parseISO(booking.check_in), parseISO(booking.check_out), locale, { year: false })} · ฿{booking.total_price.toLocaleString()}
            </p>
          </div>
        </div>

        <div className={`mt-4 grid gap-5 ${stay ? "md:grid-cols-2 md:gap-7" : ""}`}>
          <div className={stay ? "" : "md:mx-auto md:w-[330px]"}>
            {dcRooms.length > 1 && (
              <label className="block">
                <span className="block text-sm font-semibold text-ink">{t("selectRoom")}</span>
                <span className="relative mt-2 block">
                  <select
                    className={`${TOOL_INPUT} cursor-pointer appearance-none pr-10 pl-3.5`}
                    value={dcSelectedRoomId || ""}
                    onChange={(e) => {
                      const newRoomId = e.target.value;
                      dcPreviewSeq.current += 1;
                      setDcPreviewLoading(false);
                      setDcSelectedRoomId(newRoomId);
                      setDateRange(undefined);
                      setDateChangePriceInfo(null);
                      clearDcSlip();
                      setNoRefundConfirmed(false);
                      setDcCrossedNight(null);
                      fetchDisabledDates(booking, newRoomId);
                    }}
                  >
                    {dcRooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}{r.id === booking.room_id ? ` (${t("currentRoom")})` : ""}
                      </option>
                    ))}
                  </select>
                  <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-3.5 size-[18px] -translate-y-1/2 text-ink-2" />
                </span>
              </label>
            )}

            <ChangeCalendar
              range={dateRange}
              booked={dcDisabledDates}
              isDisabled={isDcDayDisabled}
              loading={dcLoadingAvailability}
              onSelect={(range, triggerDate) => {
                const blocker =
                  range?.from && range?.to
                    ? firstUnavailableNight(dcDisabledDates, range.from, range.to)
                    : null;
                // Beyond a night nobody can sleep in. Ignoring the tap
                // would strand the guest — react-day-picker turns a tap
                // on any earlier day into a range ENDING on the pending
                // check-in — so restart on the tapped day and say why.
                setDcCrossedNight(blocker);
                setDateRange(blocker ? { from: triggerDate, to: undefined } : range);
                setDateChangePriceInfo(null);
                clearDcSlip();
                setNoRefundConfirmed(false);
                if (!blocker && range?.from && range?.to && range.to > range.from && !isSameStay(booking, range)) {
                  fetchDcPreview(booking, range.from, range.to);
                } else {
                  dcPreviewSeq.current += 1;
                  setDcPreviewLoading(false);
                }
              }}
            />

            {dcCrossedNight && (
              <div role="alert" className="mt-3 flex items-start gap-2.5 rounded-xl bg-amber-50 px-3.5 py-3 text-sm leading-relaxed text-amber-900">
                <AlertTriangle aria-hidden className="mt-0.5 size-[18px] shrink-0" />
                <div>
                  <p className="font-bold">{t("crossBookedTitle")}</p>
                  <p>
                    <KeepWords>
                      {t("crossBookedDesc", {
                        date: fmtDateStr(dcCrossedNight, "d MMM", locale),
                        newDate: dateRange?.from ? fmtDate(dateRange.from, "d MMM", locale) : "",
                      })}
                    </KeepWords>
                  </p>
                </div>
              </div>
            )}
          </div>

          {stay && (
            <div className="space-y-3.5 border-t border-line pt-5 md:border-t-0 md:border-l md:pt-0 md:pl-7">
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-xl bg-mist px-3.5 py-3">
                <div>
                  <p className="text-[13px] text-ink-2">{t("currentDates")}</p>
                  <p className="text-[15px] font-semibold text-ink-2">{fmtStayArrow(parseISO(booking.check_in), parseISO(booking.check_out), locale, { year: false })}</p>
                </div>
                <ArrowRight aria-hidden className="size-4 text-ink-3" />
                <div className="text-right">
                  <p className="text-[13px] text-ink-2">{t("newDates")}</p>
                  <p className="text-[15px] font-bold text-ink">{fmtStayArrow(stay.from, stay.to, locale, { year: false })}</p>
                </div>
              </div>

              {sameStay && <p role="status" className="text-sm leading-relaxed text-ink-2"><KeepWords>{t("dcSameStay")}</KeepWords></p>}

              {dcPreviewLoading && (
                <p role="status" className="flex items-center gap-2 text-sm text-ink-2">
                  <Loader2 aria-hidden className="size-4 animate-spin" />
                  {t("dcPriceLoading")}
                </p>
              )}

              {price && !dcPreviewLoading && (
                <>
                  <div ref={dcSummaryRef} role="group" tabIndex={-1} aria-label={t("dcPriceSummary")} className={`scroll-mt-4 rounded-sm ${TOOL_RING}`}>
                    <dl className="space-y-2 text-sm">
                      <Row label={t("originalPrice")}>฿{booking.total_price.toLocaleString()}</Row>
                      <Row label={t("newPrice")}>฿{price.new_total_price.toLocaleString()}</Row>
                      {price.price_difference !== 0 && (
                        <Row label={t("priceDifference")}>{price.price_difference > 0 ? "+" : "−"}฿{Math.abs(price.price_difference).toLocaleString()}</Row>
                      )}
                      <Row label={t("amountPaid")}>฿{price.amount_paid.toLocaleString()}</Row>
                      {dcEffectiveAdditional > 0 && (
                        <div className="flex items-baseline justify-between gap-4 border-t border-line pt-2 text-ink">
                          <dt className="font-semibold">{t("additionalPaymentShort")}</dt>
                          <dd className="text-lg font-bold tabular-nums">฿{dcEffectiveAdditional.toLocaleString()}</dd>
                        </div>
                      )}
                      {laterBalance > 0 && <Row label={t("dcBalanceAtCheckin")}>฿{laterBalance.toLocaleString()}</Row>}
                    </dl>
                  </div>

                  {price.deposit_available && dcEffectiveAdditional > 0 && (
                    <div>
                      <p className="mb-2 text-sm font-semibold text-ink">{t("dcPaymentOptionTitle")}</p>
                      <div className="grid gap-2.5">
                        <PayOption
                          on={dcPaymentOption === "deposit"}
                          title={t("paymentDeposit")}
                          amount={depositNow}
                          desc={t("dcDepositDesc", { balance: Math.max(0, price.new_total_price - price.amount_paid - depositNow).toLocaleString() })}
                          onClick={() => { setDcPaymentOption("deposit"); clearDcSlip(); }}
                        />
                        <PayOption
                          on={dcPaymentOption === "full"}
                          title={t("paymentFull")}
                          amount={price.full_outstanding}
                          desc={t("dcFullDesc")}
                          onClick={() => { setDcPaymentOption("full"); clearDcSlip(); }}
                        />
                      </div>
                    </div>
                  )}

                  {dcEffectiveAdditional === 0 && price.price_difference >= 0 && (
                    <p className="flex items-start gap-2.5 rounded-xl bg-pine-mist px-3.5 py-3 text-sm leading-relaxed text-pine">
                      <CheckCircle2 aria-hidden className="mt-0.5 size-[18px] shrink-0" />
                      <span><KeepWords>{t("dcNoPaymentNeeded")}</KeepWords></span>
                    </p>
                  )}
                </>
              )}

              {cheaper && (
                <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-amber-50 p-3.5 text-sm leading-relaxed text-amber-900">
                  <input
                    type="checkbox"
                    checked={noRefundConfirmed}
                    onChange={(e) => setNoRefundConfirmed(e.target.checked)}
                    className="mt-0.5 size-5 shrink-0 accent-pine"
                  />
                  <span><KeepWords>{t("noRefundWarning", { amount: Math.abs(price.price_difference).toLocaleString() })}</KeepWords></span>
                </label>
              )}

              {!payPanel && buttons}
            </div>
          )}
        </div>

        {stay && payPanel && (
          <div className="mt-5 space-y-3.5 border-t border-line pt-5">
            <input
              ref={dateChangeFileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0] || null;
                setDateChangeSlipFile(f);
                setDateChangeSlipPreview(f ? URL.createObjectURL(f) : null);
              }}
            />
            {dateChangeSlipPreview || dcPhoneSlipReceived ? (
              <SlipPreview
                src={dateChangeSlipPreview}
                size="md"
                onChange={() => pickFile(dateChangeFileRef.current)}
                onRemove={() => {
                  clearDcSlip();
                  if (dateChangeFileRef.current) dateChangeFileRef.current.value = "";
                }}
                disabled={submittingDateChange}
              />
            ) : isMobile ? (
              <PayOnPhone label={t("additionalPaymentShort")} amount={dcEffectiveAdditional} promptpayId={promptpayId} hostName={hostName} bank={bank} onPickSlip={() => dateChangeFileRef.current?.click()} />
            ) : (
              <div className="grid gap-3.5 md:grid-cols-2">
                <PayTo label={t("additionalPaymentShort")} amount={dcEffectiveAdditional} promptpayId={promptpayId} bank={bank} />
                <div className="flex flex-col justify-center gap-3.5">
                  <SlipDrop label={t("uploadSlip")} onClick={() => dateChangeFileRef.current?.click()} />
                  {!isMobile && (
                    <div>
                      <div className="flex items-center gap-3 text-[13px] text-ink-2">
                        <span className="h-px flex-1 bg-line" />{t("orUploadFromPhone")}<span className="h-px flex-1 bg-line" />
                      </div>
                      <div className="mt-3 flex items-center gap-4 rounded-xl bg-mist p-3.5">
                        <div className="shrink-0 rounded-xl border border-line bg-white p-2">
                          {/* Level L: the homestay's address made the link longer, and a denser code is harder to scan. */}
                          <QRCodeSVG value={`${typeof window !== "undefined" ? window.location.origin : ""}${slipUploadPath(dcUploadSessionId, homestaySlug)}`} size={76} level="L" />
                        </div>
                        <div>
                          <p className="text-sm font-semibold text-ink"><KeepWords>{t("scanToUpload")}</KeepWords></p>
                          <p className="mt-1.5 flex items-center gap-2 text-[13px] text-ink-2">
                            <Loader2 aria-hidden className="size-3.5 animate-spin" />{t("waitingForPhoneUpload")}
                          </p>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
            {buttons}
          </div>
        )}
      </>
    );
  };

  return (
    <>
      <GuestLookupCard
        phone={phone}
        email={email}
        onPhone={setPhone}
        onEmail={setEmail}
        onSearch={handleSearch}
        label={t("search")}
        loadingLabel={trp("lookupLoading")}
        loading={loading}
        ready={canSearch && turnstilePassed}
        fieldsDisabled={!turnstilePassed}
        found={!loading && results.length > 0}
        challenge={
          turnstileSiteKey && !turnstilePassed && (
            <Turnstile
              ref={turnstileRef}
              siteKey={turnstileSiteKey}
              onSuccess={(token) => setTurnstileToken(token)}
              onExpire={() => setTurnstileToken(null)}
              onError={() => {
                setTurnstileToken(null);
                setTurnstileError(true);
              }}
              options={{ theme: "light", size: "normal" }}
            />
          )
        }
      />

      {!loading && searched && results.length === 0 && <LookupEmpty>{t("noResults")}</LookupEmpty>}

      {!loading && results.map((booking) => (
        <section key={booking.id} className={`${TOOL_CARD} overflow-hidden`}>
          <AnimatePresence mode="wait" initial={false}>
            {showChangeBookingActions && changingDatesId === booking.id ? (
              <motion.div key="calendar" initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 40 }} transition={{ duration: 0.25 }}>
                {renderChangeForm(booking)}
              </motion.div>
            ) : (
              <motion.div key="details" exit={{ opacity: 0, x: -40 }} transition={{ duration: 0.2 }}>
                {renderBooking(booking)}
              </motion.div>
            )}
          </AnimatePresence>
        </section>
      ))}

      <Dialog open={dcUnavailableModal !== null} onOpenChange={(o) => { if (!o) handleDcUnavailableClose(); }}>
        <DialogContent showCloseButton={false} className={TOOL_DIALOG} overlayClassName="z-[70]">
          <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-amber-50">
            <AlertTriangle aria-hidden className="size-6 text-amber-800" />
          </span>
          <DialogTitle className="mt-3 text-xl leading-normal font-bold text-balance text-ink">
            {dcUnavailableModal === "blocked" ? t("dcBlockedTitle") : t("dcUnavailableTitle")}
          </DialogTitle>
          <DialogDescription className="mt-2 text-[15px] leading-relaxed text-balance text-ink-2">
            <KeepWords>{dcUnavailableModal === "blocked" ? t("dcBlockedDesc") : t("dcUnavailableDesc")}</KeepWords>
          </DialogDescription>
          <button type="button" className={`${TOOL_PRIMARY} mt-5`} onClick={handleDcUnavailableClose}>
            {t("dcChooseDifferentDates")}
          </button>
        </DialogContent>
      </Dialog>

      <DateChangeSentDialog sent={dcSent} onClose={() => setDcSent(null)} facebookUrl={facebookUrl} hostPhone={hostPhone} />

      {reviewingBookingId && (
        <ReviewForm
          open={!!reviewingBookingId}
          onOpenChange={(open) => {
            if (!open) {
              setReviewingBookingId(null);
              setReviewingGuestEmail("");
            }
          }}
          bookingId={reviewingBookingId}
          guestEmail={reviewingGuestEmail}
          homestayId={homestayId}
          onSuccess={() => handleReviewSuccess(reviewingBookingId)}
        />
      )}
    </>
  );
}

const CHIP = "inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-[13px] font-semibold";

function DateTile({ icon: Icon, label, children }: { icon: React.ElementType; label: string; children: string }) {
  return (
    <div className="rounded-xl bg-mist px-3.5 py-3">
      <p className="flex items-center gap-1.5 text-[13px] text-ink-2">
        <Icon aria-hidden className="size-4 shrink-0" />
        {label}
      </p>
      <p className="mt-0.5 text-[15px] font-bold text-ink">{children}</p>
    </div>
  );
}

/** One line of a <dl>: the label on the left, the value on the right. */
function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-ink-2">{label}</dt>
      <dd className="text-right font-medium text-ink tabular-nums">{children}</dd>
    </div>
  );
}

function PayOption({ on, title, amount, desc, onClick }: { on: boolean; title: string; amount: number; desc: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`min-h-12 cursor-pointer rounded-xl border p-3.5 text-left transition-colors ${on ? "border-pine bg-pine-mist" : "border-line-strong bg-white hover:bg-mist"} ${TOOL_RING}`}
    >
      <span className="flex items-center justify-between text-[15px] font-bold text-ink">
        {title}
        {on && <CheckCircle2 aria-hidden className="size-5 text-pine" />}
      </span>
      <span className="block text-[15px] font-semibold text-ink tabular-nums">฿{amount.toLocaleString()}</span>
      <span className="mt-0.5 block text-[13px] leading-normal text-ink-2"><KeepWords>{desc}</KeepWords></span>
    </button>
  );
}

/** Paying on the phone that shows the page: the amount, the steps, and the slip under the last one. */
function PayOnPhone({ label, amount, promptpayId, hostName, bank, onPickSlip }: {
  label: string;
  amount: number;
  promptpayId: string;
  hostName?: string;
  bank: { name: string; number: string; holder: string } | null;
  onPickSlip: () => void;
}) {
  const t = useTranslations("bookingSearch");
  return (
    <div>
      <div className="mb-5 border-b border-line pb-4 text-center">
        <p className="text-sm text-ink-2">{label}</p>
        <p className="mt-0.5 text-[26px] font-bold text-ink lining-nums tabular-nums">฿{amount.toLocaleString()}</p>
      </div>
      <PhonePaySteps amount={amount} promptpayId={promptpayId} hostName={hostName} bank={bank}>
        <SlipDrop label={t("uploadSlip")} onClick={onPickSlip} />
      </PhonePaySteps>
    </div>
  );
}

/** Where to send the money on a computer: the host's bank account when they show one, or a PromptPay QR that carries the amount. */
function PayTo({ label, amount, promptpayId, bank }: {
  /** What the payment is, over a bank account; a QR says it is a transfer. */
  label: string;
  amount: number;
  promptpayId: string;
  bank: { name: string; number: string; holder: string } | null;
}) {
  const t = useTranslations("bookingSearch");
  return (
    <div className="rounded-xl border border-line p-4">
      <p className="text-center text-sm text-ink-2">{bank ? label : t("payViaTransfer")}</p>
      <p className="mt-0.5 text-center text-[26px] font-bold text-ink tabular-nums">฿{amount.toLocaleString()}</p>
      {bank ? (
        <dl className="mt-3 space-y-2 border-t border-line pt-3 text-sm">
          <Row label={t("bankTransferTitle")}>{bank.name}</Row>
          <Row label={t("bankAccountNo")}>{bank.number}</Row>
          <Row label={t("bankAccountHolderName")}>{bank.holder}</Row>
        </dl>
      ) : (
        <div className="mx-auto mt-3 w-fit rounded-xl border border-line bg-white p-3">
          <QRCodeSVG value={generatePayload(promptpayId, { amount })} size={152} level="M" />
        </div>
      )}
    </div>
  );
}
