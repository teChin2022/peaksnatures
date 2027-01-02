"use client";

import { useState, useMemo, useEffect, useRef, useCallback } from "react";
import dynamic from "next/dynamic";
import { format, differenceInDays, eachDayOfInterval, subDays, parseISO } from "date-fns";
import { fmtDate } from "@/lib/format-date";
import { slipUploadPath } from "@/lib/slip-upload";
import NextImage from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence, useInView, useReducedMotion } from "motion/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Wifi, Car, UtensilsCrossed, TreePine, Flame, Waves, Fish, BookOpen, Telescope, CheckCircle2, Loader2, ImageIcon, Smartphone, ArrowRight, ArrowLeft, Clock, AlertTriangle, Download, Shield, Minus, Plus, ShieldUser, ListPlus, HelpCircle, MessageCircle, Info, BedDouble, Check, ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { billingTodayStr } from "@/lib/billing-dates";
import { cancellationNote } from "@/lib/cancellation-note";
import { forgetSavedStay } from "@/lib/booking-session-store";
import { reconcileDraftWithCatalog, type ResumeDraftDetail } from "@/lib/booking-draft";
import { useTranslations, useLocale } from "next-intl";
import type { Homestay, Room, BlockedDate, RoomSeasonalPrice, RoomSpecialPrice, RoomOption, RoomGuestPricing } from "@/types/database";
import type { BookingHost } from "@/lib/public-host";
import { getPriceRange } from "@/lib/calculate-price";
import { lineGuestLabel, stepperGuests } from "@/lib/guest-pricing";
import { isValidEmail, isValidPhone, sanitizePhoneInput } from "@/lib/utils";
import { getFullyBookedForRoom } from "@/lib/booking-dates";
import { getDepositForMonth } from "@/lib/get-deposit";
import { HoldCountdown } from "@/components/booking/hold-countdown";
import { sortProvincesForLocale, getProvinceLabel } from "@/lib/provinces";
import { useIsMobile } from "@/lib/use-is-mobile";
import { prepareSlip } from "@/lib/prepare-slip";
import { DemandEvent } from "@/lib/demand-events";
import { trackDemand } from "@/lib/demand-track";
import { QRCodeSVG } from "qrcode.react";
import { HTMLContent } from "@/components/ui/html-content";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { BookingCalendarDialog } from "@/components/booking/booking-calendar-dialog";
import { BookingTutorialDialog } from "@/components/booking/booking-tutorial-dialog";
import { LeaveBookingDialog } from "@/components/booking/leave-booking-dialog";
import { useBookingCart } from "@/components/booking/booking-cart-context";
import { HostContactLinks } from "@/components/booking/host-contact-links";
import { QuickBookingNotice } from "@/components/booking/quick-booking-notice";
import { allowsNormal, allowsQuick, bookingCode, guestBookingModeOf } from "@/lib/quick-booking";
import { buildBookingRequest, type BookingSlipFields } from "@/lib/booking-request";
import { PILL_PRIMARY, SHEET_DIALOG } from "@/components/booking/pill-classes";
import { PhonePaySteps, PromptPayCode, savePromptPayCode } from "@/components/booking/phone-pay-steps";
import { fmtStay } from "@/components/booking/stay-text";

// Only a host who takes quick bookings needs it, so the other guests never load it.
const Turnstile = dynamic(() => import("@marsidev/react-turnstile").then((m) => m.Turnstile), { ssr: false });

interface BookedRange {
  room_id: string | null;
  check_in: string;
  check_out: string;
}

const EMPTY_BOOKED_RANGES: BookedRange[] = [];
const EMPTY_SEASONAL_PRICES: RoomSeasonalPrice[] = [];
const EMPTY_SPECIAL_PRICES: RoomSpecialPrice[] = [];
const EMPTY_ROOM_OPTIONS: RoomOption[] = [];
const EMPTY_GUEST_PRICING: RoomGuestPricing[] = [];

const TUTORIAL_COOKIE = "pn_booking_tutorial_seen";

function getCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(new RegExp(`(^| )${name}=([^;]+)`));
  return match ? decodeURIComponent(match[2]) : null;
}

function setCookie(name: string, value: string, days: number) {
  const expires = new Date(Date.now() + days * 864e5).toUTCString();
  document.cookie = `${name}=${encodeURIComponent(value)};expires=${expires};path=/;SameSite=Lax`;
}

const AMENITY_ICONS: Record<string, React.ElementType> = {
  WiFi: Wifi, Parking: Car, Kitchen: UtensilsCrossed, Garden: TreePine,
  BBQ: Flame, Kayaking: Waves, Fishing: Fish, Restaurant: UtensilsCrossed,
  Swimming: Waves, Telescope: Telescope, Fireplace: Flame, Library: BookOpen,
};

interface InitialPromoInfo {
  id: string;
  code: string;
  discount_type: "percentage" | "fixed";
  discount_value: number;
  recommender_name: string | null;
}

interface BookingSectionProps {
  homestay: Homestay;
  rooms: Room[];
  blockedDates: BlockedDate[];
  bookedRanges?: BookedRange[];
  host: BookingHost;
  seasonalPrices?: RoomSeasonalPrice[];
  specialPrices?: RoomSpecialPrice[];
  roomOptions?: RoomOption[];
  guestPricing?: RoomGuestPricing[];
  bookingDisabled?: boolean;
  initialPromo?: InitialPromoInfo | null;
}

type BookingStep = "dates" | "details" | "payment";

// How long the quick-booking button waits for Turnstile before going ahead
// without a token (the server treats a missing token as a pass, too).
const TURNSTILE_PATIENCE_MS = 8000;

// Checkout overlay (steps 2–3, Mist Ridge prototype): white cards on mist, one style set.
const CO_CARD = "rounded-[14px] bg-white px-4 py-5 shadow-soft md:p-7";
const CO_H2 = "text-xl leading-snug font-bold text-ink";
const CO_H3 = "text-base font-bold text-ink";
// The done, expired and paid-not-booked pages: one message, centred under a round icon.
const CO_H2_BIG = "mt-3.5 text-[23px] leading-snug font-bold text-balance text-ink";
const CO_ICON = "mx-auto flex size-[60px] items-center justify-center rounded-full";
const CO_WARN = "mt-3 flex gap-2.5 rounded-[10px] bg-amber-50 px-3.5 py-3 text-left text-sm leading-relaxed text-amber-800 ring-1 ring-amber-200 ring-inset";
const CO_NOTE = "mt-5 flex gap-2.5 rounded-[10px] bg-pine-mist px-3.5 py-3 text-sm leading-relaxed text-pine-deep";
const CO_LEAD = "mt-1 text-[15px] leading-relaxed text-ink-2";
const CO_LABEL = "text-sm font-semibold text-ink";
// Inputs, the province trigger and the note share one field style; placeholders take Ink 3, not the app-wide earth muted.
const CO_FIELD =
  "rounded-xl !border !border-line-strong !bg-white px-4 text-base text-ink !shadow-none transition-colors placeholder:text-ink-3 data-[placeholder]:text-ink-3 hover:!border-ink-2 focus-visible:!ring-2 focus-visible:!ring-pine focus-visible:!ring-offset-2 md:text-[15px]";
const CO_INPUT = `!h-12 ${CO_FIELD}`;
const CO_INPUT_ERR = "!border-destructive hover:!border-destructive";
const CO_ERROR = "text-[13px] font-medium text-destructive";
const CO_PRIMARY =
  "flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full bg-pine px-8 text-[15px] font-semibold text-white transition-colors hover:bg-pine-hover disabled:cursor-not-allowed disabled:opacity-50";
const CO_MONEY_LG = "text-2xl font-bold text-pine lining-nums tabular-nums";

export function BookingSection({
  homestay,
  rooms,
  blockedDates,
  bookedRanges = EMPTY_BOOKED_RANGES,
  host,
  seasonalPrices = EMPTY_SEASONAL_PRICES,
  specialPrices = EMPTY_SPECIAL_PRICES,
  roomOptions = EMPTY_ROOM_OPTIONS,
  guestPricing = EMPTY_GUEST_PRICING,
  bookingDisabled = false,
  initialPromo = null,
}: BookingSectionProps) {
  const t = useTranslations("booking");
  const tc = useTranslations("common");
  const tb = useTranslations("bookPage");
  const thc = useTranslations("hostCard");
  const tt = useTranslations("bookingTutorial");
  const tr = useTranslations("resumeBooking");
  const resumeEnabled = (host.booking_draft_hours ?? 0) > 0;
  const hostMode = guestBookingModeOf(host);
  const normalEnabled = allowsNormal(hostMode);
  const quickEnabled = allowsQuick(hostMode);
  const router = useRouter();
  const [step, setStep] = useState<BookingStep>("dates");
  const [showConfirmedModal, setShowConfirmedModal] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const checkoutShellRef = useRef<HTMLDivElement>(null);
  // Cart + shared dates live in the BookingCartProvider, so the sticky date bar,
  // room-card "Add to cart", the cart modal, and this panel all share one cart.
  const cart = useBookingCart();
  const { dateRange, lines: cartLines, setDates: setDateRange, clear: clearCart, addLine, isRoomAvailableForRange, computeLineGross, subtotal } = cart;
  // Step 1's empty state opens the real picker instead of pointing at the sticky bar.
  const [calendarOpen, setCalendarOpen] = useState(false);
  // The "draft" room currently being configured to add. The cart accumulates lines.
  const [selectedRoomId, setSelectedRoomId] = useState<string>("");
  const [numGuests, setNumGuests] = useState("2");
  const [guestName, setGuestName] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [guestProvince, setGuestProvince] = useState("");
  const [guestNote, setGuestNote] = useState("");
  const [errors, setErrors] = useState<{ name?: string; email?: string; phone?: string }>({});
  const locale = useLocale();
  const isMobile = useIsMobile();
  const provinceLabel = (v: string) => getProvinceLabel(v, locale);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Progress of the sequential room-hold requests (step 2 → 3), so the overlay
  // can show "reserving room 2 of 3" instead of a silent multi-second wait.
  const [holdProgress, setHoldProgress] = useState<{ done: number; total: number } | null>(null);
  const [slipFile, setSlipFile] = useState<File | null>(null);
  const [slipPreview, setSlipPreview] = useState<string | null>(null);
  // Why the slip was refused, shown in the upload card itself (a toast at the top was gone before a phone guest looked up).
  const [slipError, setSlipError] = useState<string | null>(null);
  // The slip passed but no booking was saved: the guest has paid. `taken` when the house went first.
  const [paidNotBooked, setPaidNotBooked] = useState<{ taken: boolean; transRef: string | null } | null>(null);
  // The hold ran out on the payment page: the overlay shows the expired page until the guest starts over.
  const [holdExpired, setHoldExpired] = useState(false);
  // A slip is with /api/verify-slip: the overlay shows the "checking your slip" card.
  const [verifyingSlip, setVerifyingSlip] = useState(false);
  const uploadCardRef = useRef<HTMLElement>(null);
  const [paymentOption, setPaymentOption] = useState<"full" | "deposit">("full");
  const [showWelcomeBack, setShowWelcomeBack] = useState(false);
  const [uploadSessionId, setUploadSessionId] = useState(() => crypto.randomUUID());
  const [holdId, setHoldId] = useState<string | null>(null);
  const [holdExpiresAt, setHoldExpiresAt] = useState<number | null>(null);
  const [showHeldModal, setShowHeldModal] = useState(false);
  // The Bangkok Bank warning covers step 3 once per checkout, until the guest acknowledges it.
  const [bblAcknowledged, setBblAcknowledged] = useState(false);
  // Guest quick booking: the booking was placed without a slip, and a hold that
  // runs out after the guest may already have transferred.
  const [quickPlaced, setQuickPlaced] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileError, setTurnstileError] = useState(false);
  const [turnstileNonce, setTurnstileNonce] = useState(0);
  const turnstileSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  // Fails open, like every other Turnstile call site: Cloudflare being
  // unreachable must never stop a guest from booking.
  const turnstilePassed = !turnstileSiteKey || !!turnstileToken || turnstileError;
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [showTutorial, setShowTutorial] = useState(false);
  const [showOptions, setShowOptions] = useState(false);
  const [selectedOptionIds, setSelectedOptionIds] = useState<string[]>([]);
  const [pdpaConsent, setPdpaConsent] = useState(false);
  const [promoInput, setPromoInput] = useState(initialPromo?.code ?? "");
  const [appliedPromo, setAppliedPromo] = useState<{ id: string; code: string; discount_type: "percentage" | "fixed"; discount_value: number } | null>(null);
  const [promoApplying, setPromoApplying] = useState(false);
  const autoPromoTriedRef = useRef(false);
  const [phoneSlipReceived, setPhoneSlipReceived] = useState(false);
  const [phoneSlipUrl, setPhoneSlipUrl] = useState<string | null>(null);
  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const phoneInputRef = useRef<HTMLInputElement>(null);
  const qrRef = useRef<HTMLCanvasElement>(null);

  // "How to book?" link in the checkout header: pulse once when it first shows,
  // unless the tutorial was already seen or the user prefers reduced motion.
  // useInView({ once }) flips false→true a single time; the keyframe array then
  // plays one shot (framer doesn't loop keyframes), so no state/timeout is needed.
  const helpPillRef = useRef<HTMLButtonElement>(null);
  const pillInView = useInView(helpPillRef, { once: true, amount: 0.6 });
  const reduceMotion = useReducedMotion();
  const pulseHelp = pillInView && !reduceMotion && !getCookie(TUTORIAL_COOKIE);

  const handleSlipSelect = async (file: File | null) => {
    if (slipPreview) URL.revokeObjectURL(slipPreview);
    setSlipError(null);

    // Shrink before it ever hits the network. Guests here are often on rural
    // mobile data, where an untouched 2-4MB phone screenshot is several
    // seconds of upload on its own — the largest single cost in the booking.
    // Done at selection time, not at submit, so the work overlaps the guest
    // still looking at the preview instead of the spinner.
    const prepared = file ? await prepareSlip(file) : null;

    setSlipFile(prepared);
    setSlipPreview(prepared ? URL.createObjectURL(prepared) : null);
    // Only an attach counts; clearing the slip is not a step backwards.
    if (prepared) {
      trackDemand({ homestayId: homestay.id, eventType: DemandEvent.SLIP_UPLOADED, locale });
    }
  };

  const handleRemoveSlip = () => {
    if (slipPreview) URL.revokeObjectURL(slipPreview);
    setSlipFile(null);
    setSlipPreview(null);
    setPhoneSlipReceived(false);
    setPhoneSlipUrl(null);
    if (galleryInputRef.current) galleryInputRef.current.value = "";
  };
  const [bookingId, setBookingId] = useState<string | null>(null);

  // Back from the banking app (Page Visibility API): the payment page is one page now, so bring
  // its slip upload card into view and greet them there.
  const handleVisibilityChange = useCallback(() => {
    if (document.visibilityState === "visible" && step === "payment" && normalEnabled && !slipFile && !holdExpired) {
      uploadCardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      setShowWelcomeBack(true);
      setTimeout(() => setShowWelcomeBack(false), 4000);
    }
  }, [step, normalEnabled, slipFile, holdExpired]);

  useEffect(() => {
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, [handleVisibilityChange]);

  // Poll for a cross-device slip upload while the payment page is waiting for a slip
  useEffect(() => {
    if (step === "payment" && normalEnabled && !holdExpired && !showConfirmedModal && !slipFile && !phoneSlipReceived) {
      pollingRef.current = setInterval(async () => {
        try {
          const res = await fetch(`/api/slip-upload/${uploadSessionId}`);
          const data = await res.json();
          if (data.uploaded && data.url) {
            setPhoneSlipReceived(true);
            setPhoneSlipUrl(data.url);
            setSlipPreview(data.url);
            // Create a dummy file reference so the submit button enables
            setSlipFile(new File(["phone-upload"], data.filename || "slip.jpg", { type: "image/jpeg" }));
            // Cross-device upload bypasses handleSlipSelect, so the funnel
            // stage has to be recorded here too or phone uploaders would look
            // like they abandoned at step 3.
            trackDemand({
              homestayId: homestay.id,
              eventType: DemandEvent.SLIP_UPLOADED,
              locale,
              data: { source: "cross_device" },
            });
            if (pollingRef.current) clearInterval(pollingRef.current);
          }
        } catch {
          // Silently ignore polling errors
        }
      }, 3000);
    }

    return () => {
      if (pollingRef.current) {
        clearInterval(pollingRef.current);
        pollingRef.current = null;
      }
    };
  }, [step, normalEnabled, holdExpired, showConfirmedModal, slipFile, phoneSlipReceived, uploadSessionId, homestay.id, locale]);

  // Listen for "book-room" custom event dispatched from RoomsSection
  useEffect(() => {
    const handler = (e: Event) => {
      const { roomId } = (e as CustomEvent<{ roomId: string }>).detail;
      if (roomId && rooms.some((r) => r.id === roomId)) {
        handleRoomChange(roomId);
        setStep("dates");
        sectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
        // First-time guests: surface the "How to book" tutorial once they reach the form
        if (!getCookie(TUTORIAL_COOKIE)) {
          setCookie(TUTORIAL_COOKIE, "1", 365);
          setTimeout(() => setShowTutorial(true), 600);
        }
      }
    };
    document.addEventListener("book-room", handler);
    return () => document.removeEventListener("book-room", handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rooms]);

  // --- Resume an abandoned booking ---------------------------------------
  // Dispatched by ResumeBookingDialog once a draft is found. Restoring runs in
  // three phases because each one needs the previous phase's state committed:
  //   1. guest fields + dates        (dates first: isRoomAvailableForRange reads
  //                                   the cart's CURRENT range, so reconciling
  //                                   before they land rejects every house)
  //   2. reconcile against the catalog, then rebuild the cart
  //   3. once the cart matches, re-acquire the holds through the normal path
  // Phase 3 deliberately reuses handleProceedToPayment untouched, which is what
  // gives the 409 DATES_UNAVAILABLE / DATES_HELD / 429 outcomes for free.
  const [pendingDraft, setPendingDraft] = useState<ResumeDraftDetail | null>(null);
  const [restoreExpected, setRestoreExpected] = useState<number | null>(null);
  const restoreSubtotalRef = useRef(0);
  const restoredRef = useRef(false);

  useEffect(() => {
    const handler = (e: Event) => {
      const draft = (e as CustomEvent<ResumeDraftDetail>).detail;
      if (!draft?.found) return;

      setGuestName(draft.guest.name);
      setGuestEmail(draft.guest.email);
      setGuestPhone(draft.phone);
      setGuestProvince(draft.guest.province);
      setGuestNote(draft.guest.note);
      setPaymentOption(draft.payment_option);
      setPromoInput(draft.promo_code ?? "");
      // Never trust a stored discount: the code is re-validated in phase 3.
      setAppliedPromo(null);
      // They consented in the dialog, so this is honest rather than a bypass.
      setPdpaConsent(true);
      handleRemoveSlip();
      // A fresh session id, always. It doubles as the cross-device slip path, so
      // reusing it would let the polling effect pick up a slip left over from
      // the abandoned attempt and treat it as a new upload. 049's same-phone
      // takeover means a new session id costs nothing for reclaiming the hold.
      setUploadSessionId(crypto.randomUUID());
      setStep("dates");
      setDateRange({ from: parseISO(draft.check_in), to: parseISO(draft.check_out) });
      setPendingDraft(draft);
      // The dialog that dispatched this is still open — it calls onOpenChange
      // only after we return — and Radix locks body scroll while a dialog is
      // mounted (react-remove-scroll sets overflow:hidden on <body>), so
      // scrolling here is a silent no-op: the guest is left wherever the header
      // menu was while the panel swaps to step 3 far below. Defer past the exit
      // animation, the same 250ms handleStayInBooking uses for this exact
      // reason. The houses are the landing spot: a clean restore opens step 3
      // over them, and a step-1 fallback needs the guest to choose again there
      // (the page has no booking card at step 1; chosen houses show on their cards).
      setTimeout(() => {
        document.getElementById("rooms-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 250);
    };
    document.addEventListener("resume-draft", handler);
    return () => document.removeEventListener("resume-draft", handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Steps 2–3 run full screen (z-45: every dialog the steps open sits at z-50 or above, so none
  // can open behind it). While open, the page behind is locked and taken out of the tab order, and
  // the site header is hidden: its links left mid-payment without the leave dialog. The same card
  // element moves, so no form state, hold or timer remounts.
  const checkoutOpen = step !== "dates";
  useEffect(() => {
    const shell = checkoutShellRef.current;
    if (!checkoutOpen || !shell) return;
    const root = document.documentElement;
    const previousOverflow = root.style.overflow;
    root.style.overflow = "hidden";
    // Everything in <main> beside the card's own ancestors; outside a <main> nothing is touched.
    const main = shell.closest("main");
    const inerted: HTMLElement[] = [];
    for (let el: HTMLElement = shell; main && el.parentElement && el !== main; el = el.parentElement) {
      for (const sibling of Array.from(el.parentElement.children)) {
        if (sibling !== el && sibling instanceof HTMLElement && !sibling.inert) {
          sibling.inert = true;
          inerted.push(sibling);
        }
      }
      if (el.parentElement === main) break;
    }
    // The footer sits beside <main>, outside the walk above.
    const footer = main?.parentElement?.querySelector<HTMLElement>(":scope > footer");
    if (footer && !footer.inert) {
      footer.inert = true;
      inerted.push(footer);
    }
    const siteHeader = document.querySelector<HTMLElement>("[data-site-header]");
    if (siteHeader) siteHeader.hidden = true;
    shell.focus({ preventScroll: true });
    return () => {
      root.style.overflow = previousOverflow;
      for (const el of inerted) el.inert = false;
      if (siteHeader) siteHeader.hidden = false;
    };
  }, [checkoutOpen]);
  // Each page of the overlay (details, review, payment, done, expired) starts at its top.
  useEffect(() => {
    if (checkoutOpen) checkoutShellRef.current?.scrollTo({ top: 0 });
  }, [step, checkoutOpen, showConfirmModal, showConfirmedModal, holdExpired, paidNotBooked]);

  // Broadcast the current step so MobileBookingBar can hide itself past step 1
  useEffect(() => {
    document.dispatchEvent(new CustomEvent("booking-step", { detail: { step } }));
  }, [step]);

  // Tell MobileBookingBar when this card is on screen above it, so the fixed bar
  // doesn't cover the step-1 button. The margins trim the header and the bar.
  useEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const send = (inView: boolean) => document.dispatchEvent(new CustomEvent("booking-card-view", { detail: { inView } }));
    const io = new IntersectionObserver(([entry]) => send(entry.isIntersecting), { rootMargin: "-72px 0px -88px 0px" });
    io.observe(el);
    return () => { io.disconnect(); send(false); };
  }, []);

  // Broadcast cart size so MobileBookingBar can show a count badge.
  useEffect(() => {
    document.dispatchEvent(new CustomEvent("cart-count", { detail: { count: cartLines.length } }));
  }, [cartLines.length]);

  // Live booked ranges fetched client-side to stay up-to-date
  const [liveBookedRanges, setLiveBookedRanges] = useState<BookedRange[]>(bookedRanges);

  useEffect(() => {
    // Fetch fresh availability on mount
    fetch(`/api/bookings/availability?homestay_id=${homestay.id}`)
      .then((res) => res.json())
      .then((data) => {
        if (data.bookedRanges) {
          setLiveBookedRanges(data.bookedRanges);
        }
      })
      .catch(() => {
        // Fall back to server-provided data
      });
  }, [homestay.id]);

  const blockedDateSet = useMemo(() => {
    return new Set(
      blockedDates
        .filter((d) => d.room_id === null || !selectedRoomId || d.room_id === selectedRoomId)
        .map((d) => d.date)
    );
  }, [blockedDates, selectedRoomId]);

  // Compute fully-booked dates (same pattern as blocked dates — always visible)
  // A booking with check_in=12, check_out=14 occupies nights 12 & 13 (not 14)
  // So disabled dates = check_in .. check_out-1 (check_out day is free for new check-in)
  const bookedDatesForRoom = useMemo(() => {
    if (selectedRoomId) {
      const roomObj = rooms.find((r) => r.id === selectedRoomId);
      return getFullyBookedForRoom(selectedRoomId, roomObj?.quantity || 1, liveBookedRanges);
    }

    // No room selected: a date is disabled if it is fully booked in ALL rooms
    if (rooms.length === 0) return new Set<string>();
    const perRoom = rooms.map((r) => getFullyBookedForRoom(r.id, r.quantity || 1, liveBookedRanges));
    const allDates = new Set<string>();
    perRoom.forEach((s) => s.forEach((d) => allDates.add(d)));
    const fullyBookedEverywhere = new Set<string>();
    allDates.forEach((d) => {
      if (perRoom.every((s) => s.has(d))) fullyBookedEverywhere.add(d);
    });
    return fullyBookedEverywhere;
  }, [selectedRoomId, liveBookedRanges, rooms]);


  const selectedRoom = rooms.find((r) => r.id === selectedRoomId);

  const optionsForRoom = useMemo(() => {
    if (!selectedRoomId) return [];
    return roomOptions.filter((o) => o.room_id === selectedRoomId);
  }, [selectedRoomId, roomOptions]);

  const seasonsByRoom = useMemo(() => {
    const map: Record<string, RoomSeasonalPrice[]> = {};
    for (const s of seasonalPrices) {
      if (!map[s.room_id]) map[s.room_id] = [];
      map[s.room_id].push(s);
    }
    return map;
  }, [seasonalPrices]);

  const specialsByRoom = useMemo(() => {
    const map: Record<string, RoomSpecialPrice[]> = {};
    for (const s of specialPrices) {
      if (!map[s.room_id]) map[s.room_id] = [];
      map[s.room_id].push(s);
    }
    return map;
  }, [specialPrices]);

  const nights = useMemo(() => {
    if (!dateRange?.from || !dateRange?.to) return 0;
    return differenceInDays(dateRange.to, dateRange.from);
  }, [dateRange]);

  const optionsTotal = useMemo(() => {
    return selectedOptionIds.reduce((sum, id) => {
      const opt = roomOptions.find((o) => o.id === id);
      if (!opt) return sum;
      return sum + (opt.pricing_type === "per_time" ? opt.price : opt.price * (nights || 1));
    }, 0);
  }, [selectedOptionIds, roomOptions, nights]);

  // Per-line gross + cart subtotal come from the shared cart context
  // (single source of truth — see booking-cart-context).

  // Cart subtotal (sum of all added lines) drives promo, totals, deposit, payment.
  const subtotalPrice = subtotal;

  const promoDiscount = useMemo(() => {
    if (!appliedPromo || subtotalPrice <= 0) return 0;
    const v = Number(appliedPromo.discount_value || 0);
    if (!Number.isFinite(v) || v <= 0) return 0;
    const raw = appliedPromo.discount_type === "percentage"
      ? Math.floor((subtotalPrice * v) / 100)
      : Math.floor(v);
    return Math.max(0, Math.min(raw, subtotalPrice));
  }, [appliedPromo, subtotalPrice]);

  const totalPrice = Math.max(0, subtotalPrice - promoDiscount);

  // Deposit scales with the number of rooms (shared dates → one check-in month).
  const resolvedDeposit = useMemo(() => {
    return getDepositForMonth(host, dateRange?.from) * cartLines.length;
  }, [host, dateRange?.from, cartLines.length]);

  const depositAvailable = resolvedDeposit > 0 && resolvedDeposit < totalPrice;
  // The choice can outlive the offer (other dates, a saved booking, the host switching it off): the server is told what the page asks for.
  const paymentType = paymentOption === "deposit" && depositAvailable ? "deposit" : "full";
  // Same test the QR card uses to decide between the bank details and the PromptPay QR.
  const payByBank = host.payment_display === "bank" && !!host.bank_name && !!host.bank_account_number && !!host.bank_account_name;

  const paymentAmount = useMemo(() => {
    if (paymentOption === "deposit" && depositAvailable) {
      return resolvedDeposit;
    }
    return totalPrice;
  }, [paymentOption, depositAvailable, resolvedDeposit, totalPrice]);

  // The review step's cancellation line: free until a date, window passed, or no online cancellation.
  const cancelNote = dateRange?.from ? cancellationNote(host.cancellation_days || 0, dateRange.from, billingTodayStr()) : null;

  const isDateRangeValid = useMemo(() => {
    if (!dateRange?.from || !dateRange?.to) return false;
    // Check occupied nights: from check-in to check-out - 1
    const lastNight = subDays(dateRange.to, 1);
    if (lastNight < dateRange.from) return false;
    const nights = eachDayOfInterval({ start: dateRange.from, end: lastNight });
    return !nights.some((d) => {
      const key = format(d, "yyyy-MM-dd");
      return blockedDateSet.has(key) || bookedDatesForRoom.has(key);
    });
  }, [dateRange, blockedDateSet, bookedDatesForRoom]);

  // Select the DRAFT room to configure. Dates are shared across the cart, so
  // (unlike the old single-room flow) we keep the chosen date range.
  const handleRoomChange = (roomId: string) => {
    setSelectedRoomId(roomId);
    setSelectedOptionIds([]);
    setNumGuests("2");
  };


  const checkPromo = useCallback(
    (code: string) =>
      fetch("/api/promos/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          homestay_id: homestay.id,
          code,
          subtotal: subtotalPrice,
          guest_phone: guestPhone || undefined,
          guest_email: guestEmail || undefined,
        }),
      }),
    [subtotalPrice, homestay.id, guestPhone, guestEmail],
  );

  const handleApplyPromo = useCallback(async (opts?: { silent?: boolean }) => {
    const silent = opts?.silent === true;
    const codeRaw = promoInput.trim();
    if (!codeRaw) return;
    if (subtotalPrice <= 0) {
      if (!silent) toast.error(t("promoErrorNoSubtotal"));
      return;
    }
    setPromoApplying(true);
    try {
      const res = await checkPromo(codeRaw);
      const data = await res.json();
      if (!res.ok || !data.valid) {
        if (!silent) {
          const reason = data.reason || "INVALID";
          toast.error(t(`promoError${reason}` as Parameters<typeof t>[0], { default: t("promoErrorINVALID") }));
        }
        return;
      }
      setAppliedPromo({
        id: data.code_id,
        code: data.code,
        discount_type: data.discount_type,
        discount_value: Number(data.discount_value),
      });
      if (!silent) toast.success(t("promoApplied"));
    } catch {
      if (!silent) toast.error(t("promoErrorINVALID"));
    } finally {
      setPromoApplying(false);
    }
  }, [promoInput, subtotalPrice, checkPromo, t]);

  // Auto-apply when a recommender link supplied ?promo= and dates+room produce a subtotal.
  // Fires at most once per session (autoPromoTriedRef), and only if the user has not
  // already applied or replaced the code manually.
  useEffect(() => {
    if (!initialPromo) return;
    if (autoPromoTriedRef.current) return;
    if (appliedPromo) return;
    if (subtotalPrice <= 0) return;
    if (promoInput.trim().toUpperCase() !== initialPromo.code.toUpperCase()) return;
    autoPromoTriedRef.current = true;
    void handleApplyPromo({ silent: true });
  }, [initialPromo, appliedPromo, subtotalPrice, promoInput, handleApplyPromo]);

  const handleRemovePromo = useCallback(() => {
    setAppliedPromo(null);
    setPromoInput("");
  }, []);

  // Demand funnel. A step is recorded when the guest advances OUT of it, not on
  // arrival: `step` initialises to "dates", so arrival-based tracking would make
  // step 1 a duplicate of page_view. Always sync and never awaited — this sits
  // in the hold-acquisition path and must not widen that race window.
  const trackStep = useCallback(
    (demandStep: "dates" | "details" | "payment", data?: Record<string, unknown>) => {
      trackDemand({
        homestayId: homestay.id,
        eventType: DemandEvent.CHECKOUT_STEP,
        step: demandStep,
        checkIn: dateRange?.from ? format(dateRange.from, "yyyy-MM-dd") : null,
        checkOut: dateRange?.to ? format(dateRange.to, "yyyy-MM-dd") : null,
        nights,
        locale,
        ...(data ? { data } : {}),
      });
    },
    [homestay.id, dateRange, nights, locale],
  );

  const handleProceedToDetails = () => {
    if (cartLines.length === 0) {
      toast.error(t("errorCartEmpty"));
      return;
    }
    trackStep("dates");
    // Always start at the form: a review left open by an earlier, abandoned try must not come back.
    setShowConfirmModal(false);
    setStep("details");
  };

  // The house dialog's "จองเลย", the phone bar and the desktop dock start checkout with this
  // event: the page has no cart. Only from step 1, so nothing outside the overlay can pull a
  // guest back out of a later step (and its hold).
  // No deps: re-subscribes each render so the handler always sees the current state.
  useEffect(() => {
    if (bookingDisabled || step !== "dates") return;
    const proceed = () => handleProceedToDetails();
    document.addEventListener("proceed-booking", proceed);
    return () => document.removeEventListener("proceed-booking", proceed);
  });

  // The province is optional: it feeds the host's guest-origin chart and nothing
  // the stay needs, so it is not asked for as a condition of booking.
  const validateGuestForm = useCallback((): { name?: string; email?: string; phone?: string } => {
    const e: { name?: string; email?: string; phone?: string } = {};
    if (!guestName.trim()) e.name = t("fieldRequired");
    if (!guestEmail.trim()) e.email = t("fieldRequired");
    else if (!isValidEmail(guestEmail)) e.email = t("errorInvalidEmail");
    if (!guestPhone.trim()) e.phone = t("fieldRequired");
    // +66 numbers lose the "+" and their last digit to the 10-digit cap: ask for the 0 format rather than store them.
    else if (!guestPhone.startsWith("0")) e.phone = t("errorPhoneStartZero");
    else if (!isValidPhone(guestPhone)) e.phone = t("errorInvalidPhone");
    return e;
  }, [guestName, guestEmail, guestPhone, t]);

  const focusFirstError = useCallback((e: { name?: string; email?: string; phone?: string }) => {
    // In the order the form shows them: name, phone, email.
    if (e.name) nameInputRef.current?.focus();
    else if (e.phone) phoneInputRef.current?.focus();
    else if (e.email) emailInputRef.current?.focus();
  }, []);

  const handleProceedToPayment = async () => {
    const formErrors = validateGuestForm();
    if (Object.keys(formErrors).length > 0) {
      // Can fire from the confirm summary (fields not visible there) — bounce
      // back to the details form so the inline errors are seen.
      setErrors(formErrors);
      setShowConfirmModal(false);
      focusFirstError(formErrors);
      return;
    }
    setErrors({});
    if (!dateRange?.from || !dateRange?.to || cartLines.length === 0) return;

    // The code was checked when it was applied, maybe before the guest typed a phone or email (a promo link).
    // The last look before they pay: one that no longer works goes, and they see the new price first. A failed
    // check does not stop them; the booking routes never refuse a paid booking for its code.
    if (appliedPromo) {
      setIsSubmitting(true);
      const check = await checkPromo(appliedPromo.code).then((res) => (res.ok ? res.json() : null)).catch(() => null);
      if (check?.valid === false) {
        handleRemovePromo();
        setIsSubmitting(false);
        toast.error(t("errorPromoDropped", { reason: t(`promoError${check.reason || "INVALID"}` as Parameters<typeof t>[0]) }));
        return;
      }
    }

    // Finished step 2. Recorded before the hold loop on purpose: the gap
    // between this and the "payment" event below is exactly the bookings lost
    // to a 409 hold conflict.
    trackStep("details");

    setIsSubmitting(true);
    setHoldProgress({ done: 0, total: cartLines.length });
    try {
      const checkIn = format(dateRange.from, "yyyy-MM-dd");
      const checkOut = format(dateRange.to, "yyyy-MM-dd");
      // Hold every room in the cart under the shared session id. Fired
      // together rather than one after another: each is an independent round
      // trip against a different room, so a 3-room cart used to pay three
      // serial latencies for work that has no ordering requirement. The
      // per-IP rate limit is unchanged — same number of requests either way.
      const settled = await Promise.all(
        cartLines.map(async (line) => {
          const res = await fetch("/api/bookings/hold", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              room_id: line.roomId,
              check_in: checkIn,
              check_out: checkOut,
              session_id: uploadSessionId,
              guest_phone: guestPhone.trim(),
              booking_mode: hostMode,
              payment_type: paymentType,
            }),
          });
          const payload = await res.json().catch(() => ({}));
          setHoldProgress((p) => (p ? { ...p, done: p.done + 1 } : p));
          return { status: res.status, ok: res.ok, payload };
        }),
      );

      // Promise.all preserves cart order, so the guest sees the same message
      // they would have before rather than whichever request happened to land
      // first.
      const failure = settled.find((r) => !r.ok);
      if (failure) {
        // Rooms that did succeed are held under this session and must be given
        // back — in flight together, any of them can win while another loses.
        // (The old loop only released on a 409, stranding rooms for the full
        // 10-minute hold on a 429 or a 500.)
        fetch("/api/bookings/hold", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ session_id: uploadSessionId }),
        }).catch(() => {});

        if (failure.status === 409) {
          if (failure.payload?.error === "DATES_UNAVAILABLE") {
            toast.error(t("errorDatesUnavailable"));
            fetch(`/api/bookings/availability?homestay_id=${homestay.id}`)
              .then((r) => r.json())
              .then((d) => { if (d.bookedRanges) setLiveBookedRanges(d.bookedRanges); })
              .catch(() => {});
            setStep("dates");
          } else if (failure.payload?.error === "DATES_BLOCKED") {
            toast.error(t("errorDatesUnavailable"));
            // Closed nights come with the page, not from the availability route.
            router.refresh();
            setStep("dates");
          } else {
            setShowHeldModal(true);
          }
        } else if (failure.status === 429) {
          toast.error(t("errorTooManyRequests"));
        } else if (failure.payload?.error === "HOST_BLOCKED") {
          toast.error(t("errorHostStopped"));
          // The page then sends the guest to the homestay's own page, which says it takes no bookings.
          router.refresh();
          setStep("dates");
        } else if (failure.payload?.error === "BOOKING_MODE_CHANGED" || failure.payload?.error === "DEPOSIT_OFF") {
          // They stay on the review, and the refresh brings the host's new terms to it.
          toast.error(t(failure.payload.error === "DEPOSIT_OFF" ? "errorDepositOff" : "errorBookingModeNew"));
          router.refresh();
        } else {
          toast.error(t("errorGeneric"));
        }
        setIsSubmitting(false);
        return;
      }

      const first = settled[0]?.payload;
      setHoldId(first?.hold_id ?? null);
      setHoldExpiresAt(first?.expires_at ? new Date(first.expires_at).getTime() : null);

      // Snapshot the form so a guest who switches to their banking app and
      // never comes back can restore it with their phone + email instead of
      // retyping steps 1 and 2. This is the ONLY reliable moment to write it: a
      // backgrounded or memory-killed tab fires no pagehide and no trustworthy
      // visibilitychange — the same reason handleHoldExpired never runs in that
      // case. Fire-and-forget, like trackDemand: a slow save must never delay
      // the QR, and its failure must never surface here.
      fetch("/api/bookings/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          homestay_id: homestay.id,
          guest_phone: guestPhone.trim(),
          guest_email: guestEmail.trim(),
          guest_name: guestName.trim(),
          guest_province: guestProvince,
          guest_note: guestNote,
          check_in: checkIn,
          check_out: checkOut,
          lines: cartLines.map((l) => ({
            room_id: l.roomId,
            num_guests: l.numGuests,
            tier_ids: l.tierIds,
            option_ids: l.optionIds,
            counts: l.counts,
          })),
          promo_code: appliedPromo?.code ?? (promoInput.trim() || null),
          payment_option: paymentOption,
          subtotal_at_save: subtotal,
          locale,
        }),
      }).catch(() => {});

      trackStep("payment", restoredRef.current ? { source: "resumed" } : undefined);
      setStep("payment");
    } catch {
      toast.error(t("errorGeneric"));
    } finally {
      setIsSubmitting(false);
      setHoldProgress(null);
    }
  };

  // handleProceedToPayment is a plain render-scope function, not a useCallback,
  // so calling it from an effect would capture a stale closure. Same shape as
  // releaseHoldRef below.
  const proceedRef = useRef(handleProceedToPayment);
  useEffect(() => { proceedRef.current = handleProceedToPayment; });

  // Phase 2: the draft's dates are committed, so the catalog check is meaningful.
  useEffect(() => {
    if (!pendingDraft) return;
    if (!dateRange?.from || !dateRange?.to) return;
    if (format(dateRange.from, "yyyy-MM-dd") !== pendingDraft.check_in) return;

    const result = reconcileDraftWithCatalog(pendingDraft, {
      rooms,
      roomOptions,
      guestPricing,
      isRoomAvailableForRange,
      todayStr: billingTodayStr(),
    });
    restoreSubtotalRef.current = pendingDraft.subtotal_at_save;
    setPendingDraft(null);

    if (result.reason === "past_dates") {
      setDateRange(undefined);
      toast.error(tr("restoredDatesPast"));
      return;
    }

    clearCart();
    for (const l of result.lines) {
      addLine({
        lineId: crypto.randomUUID(),
        roomId: l.room_id,
        numGuests: l.num_guests,
        tierIds: l.tier_ids,
        optionIds: l.option_ids,
        counts: l.counts,
      });
    }

    if (result.reason === "no_rooms") {
      toast.error(tr("restoredNoRooms"));
      return;
    }
    // Something is gone: stop at step 1 so they re-pick knowingly, rather than
    // paying for a cart we quietly edited. Their details stay filled in.
    if (result.droppedCount > 0) {
      toast.warning(
        result.droppedRoomNames.length > 0
          ? tr("restoredPartial", { names: result.droppedRoomNames.join(", ") })
          : tr("restoredPartialGeneric"),
      );
      return;
    }

    // The host changed who the house takes: they check the numbers before paying.
    if (result.recountRoomNames.length > 0) {
      toast.warning(tr("restoredGuestsChanged", { names: result.recountRoomNames.join(", ") }));
      return;
    }

    setRestoreExpected(result.lines.length);
  }, [pendingDraft, dateRange, rooms, roomOptions, guestPricing, isRoomAvailableForRange, clearCart, addLine, setDateRange, tr]);

  // Phase 3: the cart now reflects the restored lines, so the hold request will
  // see them.
  useEffect(() => {
    if (restoreExpected === null) return;
    if (cartLines.length !== restoreExpected) return;
    setRestoreExpected(null);

    void (async () => {
      // Re-validate rather than trust: a code can have expired or hit MAX_USES
      // since they saved.
      if (promoInput.trim()) await handleApplyPromo({ silent: true });
      if (restoreSubtotalRef.current > 0 && subtotal !== restoreSubtotalRef.current) {
        toast.warning(tr("restoredPriceChanged"));
      } else {
        toast.success(tr("restored"));
      }
      restoredRef.current = true;
      await proceedRef.current();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restoreExpected, cartLines.length]);

  const releaseHold = useCallback(() => {
    if (!holdId) return;
    // Release every hold in this session — a multi-room cart may have held
    // several rooms under the one session id, not just the first.
    fetch("/api/bookings/hold", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ session_id: uploadSessionId }),
    }).catch(() => { });
    setHoldId(null);
    setHoldExpiresAt(null);
  }, [holdId, uploadSessionId]);

  // Hold expiry callback — passed to <HoldCountdown onExpire />. The overlay switches to the
  // expired page, which tells every guest to contact the host if they already transferred.
  const handleHoldExpired = useCallback(() => {
    releaseHold();
    handleRemoveSlip();
    setHoldExpired(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // "Choose new dates" on the expired page: back to step 1 with the picker open.
  const handleStartOver = () => {
    setHoldExpired(false);
    setDateRange(undefined);
    setStep("dates");
    setTimeout(() => setCalendarOpen(true), 150);
  };

  const handleHeldModalClose = () => {
    setShowHeldModal(false);
    fetch(`/api/bookings/availability?homestay_id=${homestay.id}`)
      .then((res) => res.json())
      .then((data) => {
        if (data.bookedRanges) setLiveBookedRanges(data.bookedRanges);
      })
      .catch(() => { });
    setDateRange(undefined);
    setStep("dates");
  };

  const [slipVerified, setSlipVerified] = useState(false);

  // A quick booking the server turned down for a reason the guest can act on.
  // True once the guest has been told why, so the caller stops quietly.
  const explainQuickRefusal = async (res: Response): Promise<boolean> => {
    const { code } = (await res.json().catch(() => ({}))) as { code?: string };
    if (code === "TOO_MANY_PENDING") toast.error(t("errorQuickPendingLimit"));
    else if (code === "QUICK_NOT_ENABLED" || code === "NORMAL_NOT_ENABLED") toast.error(t("errorBookingModeChanged"));
    else if (code === "GUEST_LIMIT") toast.error(t("errorGuestLimit"));
    else if (code === "TURNSTILE_FAILED") toast.error(t("errorVerification"));
    else if (code === "HOST_BLOCKED") toast.error(t("errorHostStopped"));
    else if (res.status === 429) toast.error(t("errorTooManyRequests"));
    else return false;
    return true;
  };

  // Creates the booking(s) for the cart: one house goes to /api/bookings, several
  // to /api/bookings/group. `slip` is what the server is told about payment.
  // True when the booking was created.
  /** True once placed; "taken" when the house went first after a slip passed (the guest has paid). */
  const createBookingFromCart = async (slip: BookingSlipFields): Promise<boolean | "taken"> => {
    if (!dateRange?.from || !dateRange?.to) return false;
    const checkIn = format(dateRange.from, "yyyy-MM-dd");
    const checkOut = format(dateRange.to, "yyyy-MM-dd");
    const optionsForLine = (optionIds: string[]) =>
      optionIds.map((id) => {
        const opt = roomOptions.find((o) => o.id === id);
        const price = opt?.pricing_type === "per_time" ? (opt?.price || 0) : (opt?.price || 0) * nights;
        return { id, name: opt?.name || "", price };
      });

    const handleCreateConflict = () => {
      toast.error(t("errorDatesUnavailable"));
      fetch(`/api/bookings/availability?homestay_id=${homestay.id}`)
        .then((res) => res.json())
        .then((data) => { if (data.bookedRanges) setLiveBookedRanges(data.bookedRanges); })
        .catch(() => {});
      setStep("dates");
      setIsSubmitting(false);
    };

    // 3. Create the booking(s) — 1 room → single endpoint, ≥2 rooms → group endpoint.
    const request = buildBookingRequest({
      homestayId: homestay.id,
      guest: { name: guestName, email: guestEmail, phone: guestPhone, province: guestProvince, note: guestNote },
      checkIn,
      checkOut,
      lines: cartLines,
      lineGross: computeLineGross,
      stepperGuests: (l) => stepperGuests(guestPricing.filter((g) => g.room_id === l.roomId), l.tierIds, l.numGuests),
      optionsForLine,
      totalPrice,
      paymentType,
      paymentAmount,
      promoCodeId: appliedPromo?.id,
      sessionId: uploadSessionId,
      locale,
      slip,
    });
    const res = await fetch(request.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request.body),
    });
    if (!res.ok) {
      if (res.status === 409) {
        // After a slip passed the guest has paid: never send them back to new dates (and a new QR).
        if (slip.slip_hash) return "taken";
        handleCreateConflict();
        return false;
      }
      if (slip.quick && (await explainQuickRefusal(res))) return false;
      throw new Error("Failed to create booking");
    }
    const created = await res.json();
    const createdId: string | null =
      request.url === "/api/bookings" ? created.booking.id : created.group?.id || created.bookings?.[0]?.id || null;

    setBookingId(createdId);
    setSlipVerified(slip.easyslip_verified);
    setQuickPlaced(!!slip.quick);
    trackDemand({
      homestayId: homestay.id,
      eventType: DemandEvent.BOOKING_SUBMITTED,
      checkIn: format(dateRange.from, "yyyy-MM-dd"),
      checkOut: format(dateRange.to, "yyyy-MM-dd"),
      nights,
      locale,
      ...(slip.quick ? { data: { quick: true } } : {}),
    });
    // Hold is cleaned up server-side by create_booking_atomic; clear local state
    releaseHold();
    setHoldId(null);
    setHoldExpiresAt(null);

    // No second upload here. This used to re-send the whole slip to
    // /api/slip-upload/{uploadSessionId} as a "backup", but nothing ever read
    // it: sessions/{id}/slip is consumed only by the cross-device polling
    // loop BEFORE submission, and the booking stores the pending/{uuid} path
    // that /api/verify-slip already wrote. It cost the guest a second
    // full-file upload on mobile data and left an orphan object that nothing
    // deletes.

    setShowConfirmedModal(true);
    // toast.success(t("successSubmitted"));
    return true;
  };

  const handleSubmitBooking = async () => {
    if (!slipFile) {
      toast.error(t("errorUploadSlip"));
      return;
    }

    if (!dateRange?.from || !dateRange?.to) return;

    setSlipError(null);
    setIsSubmitting(true);
    setVerifyingSlip(true);

    try {
      // 1. Prepare the slip file
      let slipToVerify: File;
      if (phoneSlipReceived && phoneSlipUrl) {
        const slipRes = await fetch(phoneSlipUrl);
        const blob = await slipRes.blob();
        // Came from the phone rather than handleSlipSelect, so it has not been
        // through prepareSlip yet.
        slipToVerify = await prepareSlip(
          new File([blob], "slip.jpg", { type: blob.type }),
        );
      } else {
        slipToVerify = slipFile;
      }

      // 2. Verify slip FIRST — no booking is created yet
      const verifyForm = new FormData();
      verifyForm.append("file", slipToVerify);
      verifyForm.append("expected_amount", paymentAmount.toString());
      verifyForm.append("expected_receiver", host.promptpay_id);
      if (host.bank_account_number) {
        verifyForm.append("expected_receiver_bank", host.bank_account_number);
      }
      // Keeps this guest's hold from running out while the slip is checked.
      verifyForm.append("session_id", uploadSessionId);
      // So a homestay that has stopped taking bookings never uses up the guest's slip.
      verifyForm.append("homestay_id", homestay.id);

      const verifyRes = await fetch("/api/verify-slip", {
        method: "POST",
        body: verifyForm,
      });

      // Defensive: a 5xx from the edge can arrive as an HTML body, and this
      // used to throw straight into the generic catch.
      let verifyData: {
        duplicate?: boolean;
        slip_pending?: boolean;
        verified?: boolean;
        reason?: string;
        message?: string;
        error?: string;
        slip_hash?: string;
        slip_trans_ref?: string | null;
        payment_slip_url?: string | null;
        easyslip_response?: unknown;
      } = {};
      try {
        verifyData = await verifyRes.json();
      } catch {
        verifyData = {};
      }

      if (verifyRes.status === 409 && verifyData.duplicate) {
        // Kept on screen: EasySlip calls any slip it has checked before a duplicate, so this may
        // be the guest's real payment for this booking, to send on to the host.
        setSlipError(t("errorDuplicateSlip"));
        setIsSubmitting(false);
        return;
      }

      // Stop here on a failed verification instead of falling through. Without
      // this, a 500 left slip_hash undefined and we posted a booking that
      // /api/bookings is guaranteed to reject with a 400 — the guest saw a
      // generic error and no booking, with no way to tell what went wrong.
      // The slip stays attached so the guest can simply retry.
      if (!verifyRes.ok || !verifyData.slip_hash) {
        // Say WHICH failure this was. "Verification failed" is the same words
        // for a 4MB photo, an unconfigured API key, a rate limit and a real
        // mismatch — so a guest retries something that cannot succeed, and a
        // broken deployment is indistinguishable from a bad screenshot.
        // 429 has no body reason: it comes from the shared rate limiter.
        const reason = verifyRes.status === 429 ? "RATE_LIMITED" : verifyData.reason;
        const key = `slipError${reason}` as Parameters<typeof t>[0];
        console.error(
          `[Slip] verification failed (HTTP ${verifyRes.status}, reason=${reason ?? "none"}):`,
          verifyData.error || verifyData.message || "no message",
        );
        setSlipError(reason && t.has(key) ? t(key) : t("errorSlipVerifyFailed"));
        setIsSubmitting(false);
        return;
      }

      // A Bangkok Bank slip stays SLIP_PENDING for minutes (EasySlip), and making the guest
      // retry ran the hold out on paid guests: it books as pending for the host, like any
      // other slip EasySlip could not read.
      const isSlipVerified = !!verifyData.verified;
      if (!isSlipVerified) {
        // The guest still gets a booking (confirmedTextPending explains the
        // manual review), but the reason is otherwise invisible — including to
        // whoever is testing why nothing ever auto-confirms.
        console.warn(
          `[Slip] not auto-verified (reason=${verifyData.reason ?? "none"}):`,
          verifyData.message || "no message",
        );
      }
      // The slip has passed, so the guest has paid. No failure from here may ask for another
      // slip (EasySlip now calls this one a duplicate) or new dates: it ends on the paid page.
      let placed: boolean | "taken" = false;
      try {
        placed = await createBookingFromCart({
          slip_hash: verifyData.slip_hash,
          slip_trans_ref: verifyData.slip_trans_ref || null,
          payment_slip_url: verifyData.payment_slip_url || null,
          easyslip_response: verifyData.easyslip_response || null,
          easyslip_verified: isSlipVerified,
        });
      } catch {
        // A server or network failure: the booking may or may not exist, and the host can tell.
      }
      if (placed !== true) setPaidNotBooked({ taken: placed === "taken", transRef: verifyData.slip_trans_ref || null });
    } catch {
      toast.error(t("errorGeneric"));
    } finally {
      setIsSubmitting(false);
      setVerifyingSlip(false);
    }
  };

  // A widget that never loads (script blocked, no network to Cloudflare) raises
  // no error event, so without this the button would stay disabled for good.
  // Cloudflare being out must never stop a guest from booking.
  useEffect(() => {
    if (!quickEnabled || !turnstileSiteKey || step !== "payment" || turnstilePassed) return;
    const timer = setTimeout(() => setTurnstileError(true), TURNSTILE_PATIENCE_MS);
    return () => clearTimeout(timer);
  }, [quickEnabled, turnstileSiteKey, step, turnstilePassed, turnstileNonce]);

  // Guest quick booking: no slip, the host checks the transfer by hand. The
  // Turnstile token is single use, so a try that did not create a booking asks
  // for a fresh one.
  const handleSubmitQuick = async () => {
    if (!dateRange?.from || !dateRange?.to) return;
    setIsSubmitting(true);
    let created = false;
    try {
      created = (await createBookingFromCart({
        easyslip_verified: false,
        quick: true,
        ...(turnstileToken ? { turnstile_token: turnstileToken } : {}),
      })) === true;
    } catch {
      toast.error(t("errorGeneric"));
    } finally {
      setIsSubmitting(false);
      if (!created) {
        setTurnstileToken(null);
        setTurnstileNonce((n) => n + 1);
      }
    }
  };


  // --- Guard against losing in-progress booking data on browser Back ---
  // The whole funnel lives in client state on a single URL. While there is unsaved
  // progress we arm a sentinel history entry; pressing Back (or mobile swipe-back)
  // fires popstate instead of leaving the page, and we show a confirmation dialog —
  // the guest stays ("Continue") or leaves ("Leave & clear"). Refresh / tab-close /
  // window-close are intentionally NOT guarded (the browser only allows its generic
  // native prompt there, which we chose to drop).
  const [showLeaveWarning, setShowLeaveWarning] = useState(false);
  const leavingRef = useRef(false);
  const stepRef = useRef(step);
  const releaseHoldRef = useRef(releaseHold);
  useEffect(() => { stepRef.current = step; }, [step]);
  useEffect(() => { releaseHoldRef.current = releaseHold; }, [releaseHold]);

  // Push a guard history entry so the next Back fires popstate WITHOUT leaving the
  // page. Pass null state and NO url: Next.js's patched pushState then just augments
  // the entry with its internal markers (__NA + router tree) and adds it. Passing a
  // url would make Next dispatch an ACTION_RESTORE navigation, which is unnecessary
  // here. Only ever call this OUTSIDE the popstate handler (arming on mount and from
  // the "Continue" button) — re-pushing during popstate makes Next reload the page.
  const armBackGuard = useCallback(() => {
    window.history.pushState(null, "");
  }, []);

  const hasProgress =
    !showConfirmedModal &&
    (step !== "dates" ||
      Boolean(dateRange?.from) ||
      selectedRoomId !== "" ||
      guestName.trim() !== "" ||
      guestEmail.trim() !== "" ||
      guestPhone.trim() !== "");

  // Browser Back / mobile swipe-back (same-document history navigation).
  useEffect(() => {
    if (!hasProgress) return;
    armBackGuard();
    const onPopState = () => {
      if (leavingRef.current) return;
      // Show the warning on ANY Back, at every step. We must NOT re-push a history
      // entry here: re-arming inside the popstate handler destabilises Next.js'
      // App Router and reloads the page (→ native "Leave site?" prompt). That is
      // exactly why step 1 worked (it never re-armed) but steps 2/3 didn't.
      // Re-arming happens only from the dialog's "Continue" button (a click).
      setShowLeaveWarning(true);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [hasProgress, armBackGuard]);

  const handleStayInBooking = () => {
    setShowLeaveWarning(false);
    armBackGuard(); // re-arm for the next Back
    // On the page, bring the houses back into view; inside the checkout the guest
    // stays where they were (scrolling the page behind it showed nothing).
    // Deferred so it runs after the dialog's exit animation releases Radix's
    // body scroll lock (~200ms).
    if (checkoutOpen) return;
    setTimeout(() => {
      document.getElementById("rooms-section")?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 250);
  };

  // Back inside the checkout: one step back, the same as its own back arrow. A
  // click, so re-arming the guard here is safe (unlike inside popstate).
  const handleStepBack = () => {
    setShowLeaveWarning(false);
    armBackGuard();
    checkoutBack?.();
  };

  const handleLeaveAndClear = () => {
    leavingRef.current = true;
    setShowLeaveWarning(false);
    if (stepRef.current === "payment") releaseHoldRef.current(); // free the room hold on exit
    // "Clear" means it: the stay kept for a refresh goes too, or the same tab would bring it back.
    forgetSavedStay(homestay.id);
    clearCart();
    setDateRange(undefined);
    window.history.back();
  };

  const roomSeasons = selectedRoom ? (seasonsByRoom[selectedRoom.id] || []) : [];
  const roomSpecials = selectedRoom ? (specialsByRoom[selectedRoom.id] || []) : [];
  const { min: priceMin, max: priceMax } = selectedRoom
    ? getPriceRange({ basePricePerNight: selectedRoom.price_per_night, seasons: roomSeasons, specialPrices: roomSpecials })
    : { min: 0, max: 0 };
  const priceLabel = selectedRoom
    ? priceMin !== priceMax
      ? `฿${priceMin.toLocaleString()}–฿${priceMax.toLocaleString()}`
      : `฿${selectedRoom.price_per_night.toLocaleString()}`
    : "";

  // Where the checkout overlay is, for its header: the back button and the four named steps.
  const checkoutView = showConfirmedModal ? "done" : paidNotBooked ? "paid" : holdExpired ? "expired" : step === "payment" ? "pay" : showConfirmModal ? "review" : "details";
  const checkoutStepIndex = { details: 0, review: 1, pay: 2, paid: 2, expired: 2, done: 3 }[checkoutView];
  const checkoutBack =
    checkoutView === "details"
      ? () => {
          setStep("dates");
          // The chosen houses live on their cards (no cart), so Back lands on the houses.
          setTimeout(() => {
            const heading = document.getElementById("rooms-heading");
            heading?.scrollIntoView({ block: "start" });
            heading?.focus({ preventScroll: true });
          }, 50);
        }
      : checkoutView === "review"
        ? () => setShowConfirmModal(false)
        : checkoutView === "pay"
          ? () => { releaseHold(); setStep("details"); setShowConfirmModal(true); }
          : null;
  const nightsLabel = `${nights} ${nights > 1 ? tc("nights") : tc("night")}`;
  // The houses in a few words, for the checkout header, the details form and the payment page: the house's name, or "2 หลัง".
  const houseLabel = cartLines.length === 1 ? (rooms.find((r) => r.id === cartLines[0].roomId)?.name ?? "") : cartLines.length > 1 ? t("roomsCount", { count: cartLines.length }) : "";
  // Dates first: a phone's one-line header cuts a long house name, never the dates.
  const stayLine = [dateRange?.from && dateRange?.to ? `${fmtStay(dateRange, nights, locale, { year: false })} · ${nightsLabel}` : "", houseLabel].filter(Boolean).join(" · ");
  // <nw> in a message keeps a Thai phrase whole, so no word is left alone on the last line.
  const nw = (chunks: React.ReactNode) => <span className="whitespace-nowrap">{chunks}</span>;
  const b = (chunks: React.ReactNode) => <b className="font-bold">{chunks}</b>;

  /** The stay (check-in → check-out) and every house in the cart. */
  const renderStaySummary = () => (
    <>
      {dateRange?.from && dateRange?.to && (
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-[10px] bg-mist px-3.5 py-3 text-[13px] text-ink-2">
          {([[homestay.check_in_time ? t("checkInTime", { time: homestay.check_in_time }) : t("checkInLabel"), dateRange.from], [homestay.check_out_time ? t("checkOutTime", { time: homestay.check_out_time }) : t("checkOutLabel"), dateRange.to]] as const).map(([label, d], i) => (
            <div key={i} className={i === 1 ? "order-3 text-right" : ""}>
              {/* A no-break space keeps "14:00 น." together when the label wraps on a phone. */}
              <p>{label.replace(/ (?=น\.)/, "\u00a0")}</p>
              <p className="text-base font-bold text-ink">{fmtDate(d, locale === "th" ? "EEE d MMM" : "EEE, MMM d", locale)}</p>
            </div>
          ))}
          <div className="order-2 text-center">
            {nightsLabel}
            <ArrowRight aria-hidden className="mx-auto size-4" />
          </div>
        </div>
      )}
      <ul className="divide-y divide-line">
        {cartLines.map((line) => {
          const room = rooms.find((r) => r.id === line.roomId);
          const guestLabel = room && lineGuestLabel(room, guestPricing.filter((g) => g.room_id === line.roomId), line, tc("guests"), locale);
          return (
            <li key={line.lineId} className="flex items-start gap-3 py-3">
              <div className="relative h-14 w-[72px] shrink-0 overflow-hidden rounded-lg bg-mist-2">
                {room?.images?.[0] && <NextImage src={room.images[0]} alt="" fill sizes="80px" className="object-cover" />}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-bold break-words text-ink">{room?.name}</p>
                <p className="text-[13px] text-ink-2">
                  {guestLabel}
                  {line.optionIds.length > 0 ? ` · ${t("optionsSelected", { count: line.optionIds.length })}` : ""}
                </p>
              </div>
              <p className="text-[15px] font-bold text-ink lining-nums tabular-nums">฿{computeLineGross(line).toLocaleString()}</p>
            </li>
          );
        })}
      </ul>
    </>
  );

  /** The whole booking in one card: beside every step from lg, on top of the review page and last on the done page below it. */
  const renderSummaryCard = (title: string) => (
    <section className={`${CO_CARD} lg:p-5`}>
      <h2 className={`mb-3 ${CO_H3}`}>{title}</h2>
      {renderStaySummary()}
      <div className="space-y-2 border-t border-line pt-3 text-[15px]">
        {appliedPromo && promoDiscount > 0 && (
          <>
            <div className="flex justify-between gap-4 text-ink-2">
              <span>{t("staySubtotal")}</span>
              <span className="font-semibold text-ink">฿{subtotalPrice.toLocaleString()}</span>
            </div>
            <div className="flex justify-between gap-4 text-pine">
              <span>{t("promoLabel")} ({appliedPromo.code})</span>
              <span className="font-semibold">−฿{promoDiscount.toLocaleString()}</span>
            </div>
          </>
        )}
        <div className="flex items-baseline justify-between gap-4 font-bold text-ink">
          <span>{tc("total")}</span>
          <span className={CO_MONEY_LG}>฿{totalPrice.toLocaleString()}</span>
        </div>
        {checkoutView === "done" && paymentOption === "deposit" && depositAvailable && (
          <>
            <div className="flex justify-between gap-4 text-ink-2">
              <span>{quickPlaced ? t("amountToTransfer") : t("amountPaid")}</span>
              <span className="font-semibold text-ink">฿{paymentAmount.toLocaleString()}</span>
            </div>
            <div className="flex justify-between gap-4 text-amber-800">
              <span>{t("balanceDue")}</span>
              <span className="font-semibold">฿{(totalPrice - paymentAmount).toLocaleString()}</span>
            </div>
          </>
        )}
      </div>
    </section>
  );
  // The expired and paid-not-booked pages are one message each, without the summary beside them.
  const hasAside = checkoutView !== "expired" && checkoutView !== "paid";

  const resetBooking = () => {
    setStep("dates");
    setHoldExpired(false);
    setPaidNotBooked(null);
    setPaymentOption("full");
    setSlipVerified(false);
    setQuickPlaced(false);
    setDateRange(undefined);
    setSelectedRoomId("");
    setNumGuests("2");
    clearCart();
    setGuestName("");
    setGuestEmail("");
    setGuestPhone("");
    setGuestProvince("");
    setGuestNote("");
    handleRemoveSlip();
    setUploadSessionId(crypto.randomUUID());
    setBookingId(null);
    setPdpaConsent(false);
    setShowOptions(false);
    setShowConfirmModal(false);
    setShowConfirmedModal(false);
    setSelectedOptionIds([]);
    setAppliedPromo(null);
    setPromoInput("");
  };

  return (
    <>
      {/* Securing the houses (step 2 → 3: one hold request per house, several seconds for a big
          cart) or checking the slip: a full card over the whole checkout, its Back button included. */}
      {((isSubmitting && step === "details") || verifyingSlip) && (
        <div
          className="fixed inset-x-0 top-0 bottom-0 z-[80] flex items-start justify-center bg-mist/95 px-4 pt-24"
          role="status"
          aria-live="polite"
          aria-busy="true"
        >
          <div className="w-full max-w-[440px] rounded-[14px] bg-white p-8 text-center shadow-soft">
            <span aria-hidden className="mx-auto mb-5 block h-12 w-12 animate-spin rounded-full border-[3px] border-pine-mist border-t-pine motion-reduce:animate-none" />
            <h3 className="text-[21px] font-bold text-ink">{verifyingSlip ? t("verifyingSlipTitle") : t("securingRoomsTitle")}</h3>
            <p className="mt-2 text-[15px] leading-relaxed text-ink-2">{verifyingSlip ? t("verifyingSlipDesc") : t("securingRoomsDesc")}</p>
            {!verifyingSlip && holdProgress && holdProgress.total > 1 && (
              <div className="mt-5">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-mist-2">
                  <div
                    className="h-full rounded-full bg-pine transition-all duration-300"
                    style={{ width: `${Math.round((holdProgress.done / holdProgress.total) * 100)}%` }}
                  />
                </div>
                <p className="mt-2 text-[13px] text-ink-2">
                  {t("securingRoomsProgress", { done: holdProgress.done, total: holdProgress.total })}
                </p>
              </div>
            )}
          </div>
        </div>
      )}
      {/* At step 1 the page shows no cart card (the cart dialog holds the cart), so with houses
          open this section is empty until checkout opens over the page. */}
      <section id="booking-section" ref={sectionRef} className={rooms.length > 0 && !bookingDisabled ? "" : "pt-5 md:pt-6"}>
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          {bookingDisabled && (
            <div className="mb-8 rounded-xl border border-amber-200 bg-amber-50 px-6 py-5 text-center">
              <Clock className="h-6 w-6 text-amber-500 mx-auto mb-2" />
              <p className="text-base font-medium text-amber-800">{t("unavailableTitle")}</p>
              <p className="text-sm text-amber-800 mt-1">{t("unavailableDesc")}</p>
            </div>
          )}
          <div className={`mx-auto max-w-5xl ${bookingDisabled ? "pointer-events-none opacity-50 select-none" : ""}`}>
            {/* ── Booking card: on the page only for the no-house state; steps 2–3 open it full screen ── */}
            <div
              ref={checkoutShellRef}
              data-checkout={checkoutOpen ? "open" : "closed"}
              role={checkoutOpen ? "dialog" : undefined}
              aria-modal={checkoutOpen ? true : undefined}
              aria-label={checkoutOpen ? t("yourBooking") : undefined}
              tabIndex={checkoutOpen ? -1 : undefined}
              className={
                checkoutOpen
                  ? "fixed inset-x-0 top-0 bottom-0 z-[45] overflow-x-hidden overflow-y-auto overscroll-contain bg-mist outline-none animate-in fade-in slide-in-from-bottom-4 duration-300 motion-reduce:animate-none"
                  : rooms.length > 0 ? "hidden" : "mx-auto max-w-[640px]"
              }
            >
            {/* The checkout's own header: back, the stay, the hold timer, and where the guest is. */}
            {checkoutOpen && (
              <div className="sticky top-0 z-10 border-b border-line bg-white">
                <div className="mx-auto flex min-h-16 max-w-[1080px] items-center gap-2 px-2">
                  {checkoutBack ? (
                    <button type="button" onClick={checkoutBack} aria-label={tc("back")} className="flex size-11 shrink-0 items-center justify-center rounded-full text-ink transition-colors hover:bg-mist focus-visible:outline-2 focus-visible:outline-pine">
                      <ArrowLeft size={20} />
                    </button>
                  ) : (
                    <span aria-hidden className="size-11 shrink-0" />
                  )}
                  <div className="min-w-0 flex-1 py-2">
                    <p className="flex items-center gap-2 leading-snug font-bold text-ink">
                      {/* Step 3 of the page's own three (BookSteps). */}
                      <span aria-hidden className="flex size-6 shrink-0 items-center justify-center rounded-full bg-pine text-[13px] text-white lining-nums">
                        {checkoutView === "done" ? <Check className="size-3.5" /> : 3}
                      </span>
                      {tb("confirmBooking")}
                    </p>
                    <p className="truncate text-[13px] text-ink-2">
                      {/* The homestay's name only from tablets up: on a phone the dates and the house need the line. */}
                      <span className="hidden md:inline">{homestay.name}{stayLine ? " · " : ""}</span>
                      {stayLine}
                    </p>
                  </div>
                  {/* How to book — opens the step-by-step guide (pulses once on first sight) */}
                  <motion.button
                    ref={helpPillRef}
                    type="button"
                    onClick={() => { setShowTutorial(true); setCookie(TUTORIAL_COOKIE, "1", 365); }}
                    animate={pulseHelp ? { scale: [1, 1.08, 1, 1.08, 1] } : { scale: 1 }}
                    transition={{ duration: 1.2, ease: "easeInOut" }}
                    className="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 text-sm font-semibold text-pine underline-offset-4 hover:text-pine-hover sm:mr-3 sm:underline"
                  >
                    {/* Icon only on phones: the header also holds the stay and, on payment, the timer. */}
                    <HelpCircle className="h-5 w-5 sm:h-4 sm:w-4" aria-hidden />
                    <span className="sr-only sm:not-sr-only">{tt("reopen")}</span>
                  </motion.button>
                  {checkoutView === "pay" && (
                    <HoldCountdown expiresAt={holdExpiresAt} onExpire={handleHoldExpired} />
                  )}
                </div>
                <ol className="mx-auto flex max-w-[1080px] gap-1.5 px-4 pb-3">
                  {[t("guestInfo"), t("stepReview"), t("stepPayment"), t("stepDone")].map((label, i) => (
                    <li
                      key={label}
                      aria-current={i === checkoutStepIndex ? "step" : undefined}
                      className={`flex-1 border-t-[3px] pt-1.5 text-xs ${i < checkoutStepIndex ? "border-pine text-ink-2" : i === checkoutStepIndex ? "border-pine font-bold text-ink" : "border-line text-ink-3"}`}
                    >
                      {label}
                    </li>
                  ))}
                </ol>
              </div>
            )}
            <div className={checkoutOpen ? `mx-auto ${hasAside ? "max-w-[1080px]" : "max-w-[640px]"} px-4 pt-4 pb-[calc(2.5rem+env(safe-area-inset-bottom))] lg:pt-7` : ""}>
            {/* No entrance: it is the task surface, visible at rest (ui-audit B6). */}
            <motion.div
              ref={cardRef}
              id="booking-card"
              className={checkoutOpen ? `relative grid scroll-mt-24 grid-cols-1 gap-3.5 ${hasAside ? "lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-6" : ""}` : `relative flex scroll-mt-24 flex-col ${CO_CARD}`}
            >
            {/* Hidden file inputs */}
            <input ref={galleryInputRef} type="file" accept="image/*" className="hidden" onChange={(e) => handleSlipSelect(e.target.files?.[0] || null)} />

            <div>
              <AnimatePresence mode="wait">
                {/* ═══ Step 1: Dates ═══ */}
                {step === "dates" && (
                  <motion.div key="step-dates" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, transition: { duration: 0 } }}>
                    <AnimatePresence mode="wait">
                      {!showOptions ? (
                        <motion.div key="dates-form" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }} aria-live="polite">
                          {rooms.length === 0 && (
                            // No house is open: nothing here can be booked, so say so and
                            // give the guest the host instead of asking for dates (B7).
                            <div className="text-center">
                              <div className={`${CO_ICON} bg-pine-mist text-pine`} aria-hidden>
                                <BedDouble size={32} />
                              </div>
                              <h2 className="mt-3.5 text-xl leading-snug font-bold text-ink">{t("noHousesTitle")}</h2>
                              <p className="mx-auto mt-1 max-w-[44ch] text-[15px] text-ink-2">{t("noHousesDesc")}</p>
                              <div className="mt-3">
                                <HostContactLinks variant="pair" messengerLabel={thc("chatOnMessenger")} facebookUrl={homestay.facebook_url} hostPhone={host.phone} />
                              </div>
                            </div>
                          )}
                        </motion.div>
                      ) : showOptions ? (
                        <motion.div key="dates-options" initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 40 }} transition={{ duration: 0.25 }} className="space-y-4">
                          <div className="flex items-center gap-3">
                            <button onClick={() => setShowOptions(false)} aria-label={tc("back")} className="-ml-1 -mr-2 flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-mist-2 text-ink-2"><ArrowLeft size={18} /></button>
                            <h3 className="text-xl font-bold text-ink">{t("options")}</h3>
                          </div>
                          <p className="text-sm text-ink-3">{t("optionsDesc")}</p>

                          <div className="space-y-2">
                            {optionsForRoom.map((option) => {
                              const isChecked = selectedOptionIds.includes(option.id);
                              return (
                                <label
                                  key={option.id}
                                  className={`flex items-center gap-3 p-3.5 rounded-xl border cursor-pointer transition-all ${isChecked ? "border-pine bg-pine/5" : "border-line hover:border-line-strong"}`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={() => {
                                      setSelectedOptionIds((prev) =>
                                        isChecked ? prev.filter((id) => id !== option.id) : [...prev, option.id]
                                      );
                                    }}
                                    className="h-4 w-4 rounded border-line-strong text-pine focus:ring-pine"
                                  />
                                  <div className="flex-1 min-w-0">
                                    <p className="text-sm font-medium text-ink">{option.name}</p>
                                  </div>
                                  <span className="text-sm font-semibold text-pine whitespace-nowrap">+฿{option.price.toLocaleString()}{option.pricing_type === "per_time" ? tc("perStay") : `/${tc("night")}`}</span>
                                </label>
                              );
                            })}
                          </div>

                          {optionsTotal > 0 && (
                            <div className="rounded-xl bg-mist px-3 py-2 flex justify-between text-sm">
                              <span className="text-ink-3">{t("optionsTotal")}</span>
                              <span className="font-bold text-ink">+฿{optionsTotal.toLocaleString()}</span>
                            </div>
                          )}

                          <button
                            onClick={() => setShowOptions(false)}
                            className={`w-full ${PILL_PRIMARY}`}
                          >
                            {tc("done")}
                          </button>
                        </motion.div>
                      ) : null}
                    </AnimatePresence>
                  </motion.div>
                )}

                {/* ═══ Step 2: Guest details (the checkout overlay's first page) ═══ */}
                {step === "details" && !showConfirmModal && (
                  <motion.div key="step-details" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="space-y-3.5">
                    {/* Below lg the summary folds into one line; from lg it is the card beside the form. */}
                    <details data-testid="details-stay" className="group rounded-[14px] bg-white px-4 py-1.5 shadow-soft lg:hidden">
                      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2.5 rounded-lg text-[15px] font-semibold text-ink outline-none focus-visible:ring-2 focus-visible:ring-pine [&::-webkit-details-marker]:hidden">
                        <span className="min-w-0 flex-1">{stayLine}</span>
                        <span className="text-[17px] font-bold text-pine lining-nums tabular-nums">
                          <span className="sr-only">{t("stayTotal")} </span>฿{totalPrice.toLocaleString()}
                        </span>
                        <ChevronDown aria-hidden className="size-[18px] shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
                      </summary>
                      <div className="pt-1.5 pb-1">{renderStaySummary()}</div>
                    </details>
                    <section className={CO_CARD}>
                      <h2 className={CO_H2}>{t("guestInfo")}</h2>
                      <p className={CO_LEAD}>{t("detailsLead")}</p>
                      <div className="mt-[18px] grid gap-4 md:grid-cols-2">
                        <div className="space-y-1.5 md:col-span-2">
                          <label htmlFor="bk-name" className={CO_LABEL}>{t("fullName")} <span className="text-destructive">*</span></label>
                          <Input ref={nameInputRef} autoComplete="name" maxLength={200} value={guestName} id="bk-name" aria-required="true" aria-invalid={!!errors.name} aria-describedby={errors.name ? "bk-name-error" : undefined} onChange={(e) => { setGuestName(e.target.value); if (errors.name) setErrors((p) => ({ ...p, name: undefined })); }} placeholder={t("fullNamePlaceholder")} className={`${CO_INPUT} ${errors.name ? CO_INPUT_ERR : ""}`} />
                          {errors.name && <p id="bk-name-error" role="alert" className={CO_ERROR}>{errors.name}</p>}
                        </div>

                        <div className="space-y-1.5">
                          <label htmlFor="bk-phone" className={CO_LABEL}>{t("phone")} <span className="text-destructive">*</span></label>
                          {/* No maxLength: it cut a pasted "081-234-5678" before the dashes were stripped; sanitizePhoneInput caps at 10 digits. */}
                          <Input ref={phoneInputRef} type="tel" autoComplete="tel" inputMode="numeric" value={guestPhone} id="bk-phone" aria-required="true" aria-invalid={!!errors.phone} aria-describedby={errors.phone ? "bk-phone-error" : undefined} onChange={(e) => { setGuestPhone(sanitizePhoneInput(e.target.value)); if (errors.phone) setErrors((p) => ({ ...p, phone: undefined })); }} placeholder={t("phonePlaceholder")} className={`${CO_INPUT} ${errors.phone ? CO_INPUT_ERR : ""}`} />
                          {errors.phone && <p id="bk-phone-error" role="alert" className={CO_ERROR}>{errors.phone}</p>}
                        </div>

                        <div className="space-y-1.5">
                          <label htmlFor="bk-email" className={CO_LABEL}>{t("email")} <span className="text-destructive">*</span></label>
                          <Input ref={emailInputRef} type="email" autoComplete="email" value={guestEmail} id="bk-email" aria-required="true" aria-invalid={!!errors.email} aria-describedby={errors.email ? "bk-email-error" : undefined} onChange={(e) => { setGuestEmail(e.target.value); if (errors.email) setErrors((p) => ({ ...p, email: undefined })); }} placeholder={t("emailPlaceholder")} className={`${CO_INPUT} ${errors.email ? CO_INPUT_ERR : ""}`} />
                          {errors.email && <p id="bk-email-error" role="alert" className={CO_ERROR}>{errors.email}</p>}
                        </div>

                        <div className="space-y-1.5 md:col-span-2">
                          <label htmlFor="bk-province" className={CO_LABEL}>{t("provinceField")}</label>
                          <Select value={guestProvince} onValueChange={setGuestProvince}>
                            <SelectTrigger id="bk-province" className={`${CO_INPUT} !w-full justify-between`}>
                              <SelectValue placeholder={t("provincePlaceholder")} />
                            </SelectTrigger>
                            <SelectContent className="max-h-60 z-70">
                              {sortProvincesForLocale(locale).map((p) => (
                                <SelectItem key={p.value} value={p.value} className="focus:bg-mist-2 focus:text-ink pointer-coarse:min-h-11">
                                  {locale === "th" ? p.labelTh : p.labelEn}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>

                        <div className="space-y-1.5 md:col-span-2">
                          <label htmlFor="bk-note" className={CO_LABEL}>{t("notes")}</label>
                          <Textarea id="bk-note" maxLength={2000} value={guestNote} onChange={(e) => setGuestNote(e.target.value)} placeholder={t("notesPlaceholder")} className={`${CO_FIELD} min-h-24 py-3`} rows={3} />
                        </div>

                        {homestay.promo_codes_enabled && (
                          <div className="space-y-1.5 md:col-span-2">
                            <label htmlFor="bk-promo" className={CO_LABEL}>{t("promoLabel")}</label>
                            {appliedPromo ? (
                              <div className="flex items-center justify-between gap-3 rounded-xl bg-pine-mist px-4 py-3">
                                <div className="flex items-center gap-2 text-[15px] text-pine-deep">
                                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                                  <span className="font-mono font-semibold">{appliedPromo.code}</span>
                                  {promoDiscount > 0 && <span>−฿{promoDiscount.toLocaleString()}</span>}
                                </div>
                                <button type="button" onClick={handleRemovePromo} className="min-h-11 text-sm font-medium text-pine underline underline-offset-4 hover:text-pine-hover">
                                  {t("promoRemove")}
                                </button>
                              </div>
                            ) : (
                              <div className="flex gap-2">
                                <Input
                                  id="bk-promo"
                                  value={promoInput}
                                  onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                                  placeholder={t("promoPlaceholder")}
                                  className={`${CO_INPUT} flex-1 font-mono uppercase placeholder:font-sans`}
                                />
                                <button
                                  type="button"
                                  disabled={promoApplying || !promoInput.trim() || subtotalPrice <= 0}
                                  onClick={() => handleApplyPromo()}
                                  className="min-h-12 shrink-0 rounded-full border border-line-strong bg-white px-5 text-[15px] font-semibold text-ink transition-colors hover:bg-mist disabled:opacity-40"
                                >
                                  {promoApplying ? <Loader2 className="h-4 w-4 animate-spin" /> : t("promoApply")}
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </section>

                    <section className={CO_CARD}>
                      <label className="flex cursor-pointer items-start gap-3">
                        <input type="checkbox" checked={pdpaConsent} onChange={(e) => setPdpaConsent(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer rounded border-line-strong accent-pine" />
                        <span className="text-[15px] text-ink-2">
                          {t.rich("pdpaConsent", {
                            privacy: (chunks) => <a href="/legal#privacy" target="_blank" rel="noopener noreferrer" className="font-semibold text-pine underline underline-offset-2">{chunks}</a>,
                            terms: (chunks) => <a href="/legal#terms" target="_blank" rel="noopener noreferrer" className="font-semibold text-pine underline underline-offset-2">{chunks}</a>,
                          })}
                        </span>
                      </label>
                      <button
                        disabled={!pdpaConsent}
                        aria-describedby={pdpaConsent ? undefined : "co-consent-why"}
                        onClick={() => {
                          const formErrors = validateGuestForm();
                          setErrors(formErrors);
                          if (Object.keys(formErrors).length > 0) { focusFirstError(formErrors); return; }
                          setShowConfirmModal(true);
                        }}
                        className={`${CO_PRIMARY} mt-5`}
                      >
                        {t("continuePayment")} <ArrowRight size={18} />
                      </button>
                      {!pdpaConsent && <p id="co-consent-why" className="mt-2 text-center text-[13px] text-ink-2">{t("consentRequired")}</p>}
                    </section>
                  </motion.div>
                )}

                {/* ═══ Review: the whole booking, the way to pay, then the hold ═══ */}
                {step === "details" && showConfirmModal && (
                  <motion.div key="step-review" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="space-y-3.5">
                    {/* From lg the summary stands beside the page, so its title is there for screen readers only. */}
                    <h2 className="sr-only max-lg:hidden">{t("confirmTitle")}</h2>
                    <div className="lg:hidden">{renderSummaryCard(t("confirmTitle"))}</div>

                    <section className={CO_CARD}>
                      <div className="flex items-center justify-between gap-4">
                        <h3 className={CO_H3}>{t("guestInfo")}</h3>
                        <button type="button" onClick={() => setShowConfirmModal(false)} className="-my-2.5 min-h-11 text-sm font-semibold text-pine underline underline-offset-4 hover:text-pine-hover">
                          {t("confirmEdit")}
                        </button>
                      </div>
                      <dl className="mt-2 text-[15px]">
                        {[
                          [t("fullName"), guestName],
                          [t("phone"), guestPhone],
                          [t("email"), guestEmail],
                          ...(guestProvince ? [[t("province"), provinceLabel(guestProvince)]] : []),
                          ...(guestNote ? [[t("notes"), guestNote]] : []),
                        ].map(([label, value]) => (
                          <div key={label} className="flex justify-between gap-4 py-1.5">
                            <dt className="shrink-0 text-ink-2">{label}</dt>
                            <dd className="min-w-0 text-right font-semibold break-words text-ink">{value}</dd>
                          </div>
                        ))}
                      </dl>
                    </section>

                    <section className={CO_CARD}>
                      <h3 id="co-pay-choice" className={CO_H3}>{t("choosePayment")}</h3>
                      {depositAvailable ? (
                        <div role="radiogroup" aria-labelledby="co-pay-choice" className="mt-3 grid gap-2.5">
                          {([
                            ["full", t("payFull"), totalPrice, t("payFullNote")],
                            ["deposit", t("payDeposit"), resolvedDeposit, t("payDepositNote", { amount: (totalPrice - resolvedDeposit).toLocaleString() })],
                          ] as const).map(([value, label, amount, note]) => (
                            <button
                              key={value}
                              type="button"
                              role="radio"
                              aria-checked={paymentOption === value}
                              onClick={() => setPaymentOption(value)}
                              className={`flex min-h-16 w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-left ring-inset transition-colors ${paymentOption === value ? "bg-pine-mist/55 ring-[1.5px] ring-pine" : "ring-1 ring-line hover:ring-line-strong"}`}
                            >
                              <span aria-hidden className={`flex size-5 shrink-0 items-center justify-center rounded-full border-[1.5px] ${paymentOption === value ? "border-pine bg-pine" : "border-line-strong bg-white"}`}>
                                {paymentOption === value && <span className="size-2 rounded-full bg-white" />}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block text-[15px] text-ink">{label}</span>
                                <span className="block text-[13px] text-ink-2">{note}</span>
                              </span>
                              <span className="text-lg font-bold text-ink lining-nums tabular-nums">฿{amount.toLocaleString()}</span>
                            </button>
                          ))}
                        </div>
                      ) : (
                        <p className="mt-3 flex items-baseline justify-between gap-4 text-[15px] text-ink-2">
                          {t("payFull")} <span className={CO_MONEY_LG}>฿{totalPrice.toLocaleString()}</span>
                        </p>
                      )}
                      {cancelNote?.kind === "free" && (
                        <p className="mt-3 text-[13px] text-pine">{t("freeCancellationUntil", { date: fmtDate(cancelNote.deadline, "d MMM yyyy", locale) })}</p>
                      )}
                      {cancelNote?.kind === "passed" && (
                        <p className="mt-3 text-[13px] leading-relaxed text-ink-2">{t("cancellationPassed", { days: cancelNote.days })}</p>
                      )}
                      {cancelNote?.kind === "none" && (
                        <p className="mt-3 text-[13px] leading-relaxed text-ink-2">{t("cancellationNone")}</p>
                      )}
                      <button disabled={isSubmitting} onClick={() => handleProceedToPayment()} className={`${CO_PRIMARY} mt-5`}>
                        {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
                        {t("confirmProceed")} ฿{paymentAmount.toLocaleString()}
                      </button>
                      <p className="mt-2 text-center text-[13px] text-ink-2">{t.rich("holdNote", { count: cartLines.length, nw })}</p>
                    </section>
                  </motion.div>
                )}

                {/* ═══ Payment: amount, how to pay, then the slip — one page ═══ */}
                {checkoutView === "pay" && (
                  <motion.div key="step-payment" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="space-y-3.5">
                    {/* The page's heading for screen readers; the amount is its visual headline. */}
                    <h2 className="sr-only">{t("stepPayment")}</h2>
                    <section className={CO_CARD}>
                      <div className="border-b border-line pb-5 text-center">
                        <p className="text-[13px] text-ink-2">
                          {t("amountToTransfer")}
                          {paymentOption === "deposit" && depositAvailable ? ` (${t("payDeposit")})` : ""}
                        </p>
                        <p className="text-[44px] leading-tight font-bold text-pine lining-nums tabular-nums">
                          ฿{paymentAmount.toLocaleString()}
                        </p>
                        {paymentOption === "deposit" && depositAvailable && (
                          <p className="mt-1 text-[13px] text-amber-800">{t("payDepositNote", { amount: (totalPrice - paymentAmount).toLocaleString() })}</p>
                        )}
                        <p data-testid="payment-stay" className="mt-1 text-[13px] text-ink-2 lg:hidden">{stayLine}</p>
                      </div>

                      {isMobile ? (
                        <div className="mt-5">
                          <PhonePaySteps
                            amount={paymentAmount}
                            promptpayId={host.promptpay_id}
                            hostName={host.name}
                            bank={payByBank ? { name: host.bank_name!, number: host.bank_account_number!, holder: host.bank_account_name! } : null}
                            lastSteps={normalEnabled ? undefined : [t("payStep3"), t("quickPayStep4")]}
                          />
                        </div>
                      ) : (
                        <div className="mt-5 grid gap-5 md:grid-cols-[1fr_250px] md:items-start">
                          {/* Step 1 (save the QR) only makes sense on a touch screen, here a tablet; hidden items don't take a number. */}
                          <ol className="space-y-3.5 text-[15px] text-ink [counter-reset:how]">
                            {[
                              ...(payByBank ? [] : [{ text: t("payStep1"), phoneOnly: true }, { text: t("payStep2") }]),
                              { text: t("payStep3") },
                              { text: normalEnabled ? t("payStep4") : t("quickPayStep4") },
                            ].map(({ text, phoneOnly }) => (
                              <li
                                key={text}
                                className={`items-start gap-3 [counter-increment:how] before:flex before:size-7 before:shrink-0 before:items-center before:justify-center before:rounded-full before:border-[1.5px] before:border-pine before:text-sm before:font-bold before:text-pine before:lining-nums before:content-[counter(how)] ${phoneOnly ? "flex pointer-fine:hidden" : "flex"}`}
                              >
                                <span className="pt-0.5">{text}</span>
                              </li>
                            ))}
                          </ol>
                          <div>
                            {payByBank ? (
                              <>
                                <p className="mb-2 text-[15px] text-ink-2">{t("bankTransferDesc")}</p>
                                <dl className="divide-y divide-line rounded-xl border border-line bg-white px-4 text-[15px]">
                                  <div className="flex justify-between gap-3 py-3"><dt className="text-ink-2">{t("bankTransferTitle")}</dt><dd className="text-right font-semibold text-ink">{host.bank_name}</dd></div>
                                  <div className="flex justify-between gap-3 py-3"><dt className="text-ink-2">{t("bankAccountNo")}</dt><dd className="font-mono font-semibold text-ink">{host.bank_account_number}</dd></div>
                                  <div className="flex justify-between gap-3 py-3"><dt className="text-ink-2">{t("bankAccountHolderName")}</dt><dd className="text-right font-semibold text-ink">{host.bank_account_name}</dd></div>
                                </dl>
                              </>
                            ) : (
                              <div className="rounded-xl border border-line bg-white p-4 text-center">
                                <span lang="en" className="relative inline-flex rounded-full bg-[#113566] px-3 py-1 text-[13px] font-semibold text-white">PromptPay</span>
                                {/* The code is 180px, as it was; the margins take back the white border the saved picture needs, which slides under the badge. */}
                                <div className="-mx-1 -mt-1.5 -mb-3.5">
                                  <PromptPayCode ref={qrRef} promptpayId={host.promptpay_id} amount={paymentAmount} width={224} />
                                </div>
                                <p className="mt-2 text-[13px] text-ink-2">{t("promptpayHost", { name: host.name })}<br />{t("promptpayId")}: {host.promptpay_id}</p>
                                <button type="button" onClick={() => savePromptPayCode(qrRef.current, paymentAmount)} className="mt-3 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-full border border-line-strong bg-white px-4 text-sm font-semibold text-ink hover:bg-mist">
                                  <Download className="h-4 w-4" />{t("saveQrImage")}
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                      {normalEnabled && (
                        <div className={CO_NOTE}>
                          <Info className="mt-0.5 size-[18px] shrink-0" aria-hidden="true" />
                          <p data-testid="bbl-slip-notice">{t.rich("bblSlipNote", { nw })}</p>
                        </div>
                      )}

                      {!normalEnabled && (
                        <div className={CO_NOTE} data-testid="quick-no-slip-notice">
                          <MessageCircle className="mt-0.5 size-[18px] shrink-0" aria-hidden="true" />
                          <div>
                            <p className="font-bold">{t("quickNoSlipTitle")}</p>
                            <p>{t("quickNoSlipDesc")}</p>
                          </div>
                        </div>
                      )}
                    </section>

                    {normalEnabled && (
                      <section ref={uploadCardRef} className={`${CO_CARD} scroll-mt-40`}>
                        <h3 className={CO_H3}>{t("waitingForSlip")}</h3>
                        {showWelcomeBack && <p className="mt-3 rounded-[10px] bg-pine-mist px-3.5 py-2.5 text-sm text-pine-deep">{t("welcomeBack")}</p>}
                        <div className="mt-4">
                          {slipPreview ? (
                            <div className="space-y-3">
                              {phoneSlipReceived && (
                                <p role="status" className="flex items-center gap-2 rounded-xl bg-pine-mist px-4 py-2.5 text-[15px] font-medium text-pine">
                                  <CheckCircle2 className="h-4 w-4 shrink-0" />{t("slipReceived")}
                                </p>
                              )}
                              <div className="flex items-center gap-3.5 rounded-xl border border-line p-3">
                                <img src={slipPreview} alt={t("slipPreview")} className="h-24 w-[72px] shrink-0 rounded-lg bg-mist object-cover" />
                                <div className="min-w-0">
                                  <p className="text-[15px] font-bold text-ink">{t("slipPreview")}</p>
                                  <p className="mt-0.5 text-[13px] text-ink-2">{t("slipVerify")}</p>
                                  <div className="mt-2 flex flex-wrap gap-x-4">
                                    <button type="button" onClick={() => galleryInputRef.current?.click()} className="min-h-11 text-sm font-semibold text-pine underline underline-offset-4 hover:text-pine-hover">{t("changeSlip")}</button>
                                    <button type="button" onClick={handleRemoveSlip} className="min-h-11 text-sm font-semibold text-red-700 underline underline-offset-4">{t("removeSlip")}</button>
                                  </div>
                                </div>
                              </div>
                            </div>
                          ) : (
                            <>
                              <button type="button" onClick={() => galleryInputRef.current?.click()}
                                className="flex w-full flex-col items-center gap-1 rounded-xl border-[1.5px] border-dashed border-line-strong bg-mist px-4 py-[26px] text-center transition-colors hover:border-pine hover:bg-pine-mist">
                                <ImageIcon className="mb-1 h-6 w-6 text-pine" />
                                <span className="text-[15px] font-semibold text-ink">{t("chooseFromGallery")}</span>
                                <span className="text-[13px] text-ink-2">{t("clickUpload")} · {t("slipVerify")}</span>
                              </button>
                              {!isMobile && (
                                <div className="mt-5">
                                  <div className="flex items-center gap-3 text-[13px] text-ink-2">
                                    <span className="h-px flex-1 bg-line" />{t("orUploadFromPhone")}<span className="h-px flex-1 bg-line" />
                                  </div>
                                  <div className="mt-4 flex items-center gap-5 rounded-xl bg-mist p-4">
                                    <div className="shrink-0 rounded-xl border border-line bg-white p-2">
                                      {/* Level L: the homestay's address made the link longer, and a denser code is harder to scan. */}
                                      <QRCodeSVG value={`${typeof window !== "undefined" ? window.location.origin : ""}${slipUploadPath(uploadSessionId, homestay.slug)}`} size={100} level="L" />
                                    </div>
                                    <div>
                                      <p className="text-[15px] font-semibold text-ink">{t("scanToUpload")}</p>
                                      <p className="mt-2 flex items-center gap-2 text-[13px] text-ink-2"><Loader2 className="h-3.5 w-3.5 animate-spin" />{t("waitingForPhoneUpload")}</p>
                                    </div>
                                  </div>
                                </div>
                              )}
                            </>
                          )}
                        </div>
                        {slipError && (
                          <p role="alert" className="mt-3 rounded-[10px] bg-red-50 px-3.5 py-3 text-sm leading-relaxed text-red-800">{slipError}</p>
                        )}
                        {slipError === t("errorDuplicateSlip") && (
                          <div className="mt-3">
                            <HostContactLinks variant="inline" lead={t("duplicateSlipContact")} facebookUrl={homestay.facebook_url} hostPhone={host.phone} />
                          </div>
                        )}
                        <button onClick={handleSubmitBooking} disabled={isSubmitting || !slipFile} className={`${CO_PRIMARY} mt-5`}>
                          {isSubmitting && verifyingSlip ? (<><Loader2 className="h-4 w-4 animate-spin" />{t("verifying")}</>) : t("submitBooking")}
                        </button>
                      </section>
                    )}

                    {quickEnabled && (
                      <section className={normalEnabled ? CO_CARD : ""}>
                        {turnstileSiteKey && !turnstilePassed && (
                          <div className="mb-4 flex justify-center">
                            <Turnstile
                              key={turnstileNonce}
                              siteKey={turnstileSiteKey}
                              onSuccess={(token) => setTurnstileToken(token)}
                              onExpire={() => setTurnstileToken(null)}
                              onError={() => {
                                setTurnstileToken(null);
                                setTurnstileError(true);
                              }}
                              options={{ theme: "light", appearance: "interaction-only" }}
                            />
                          </div>
                        )}
                        {normalEnabled ? (
                          <button type="button" onClick={handleSubmitQuick} disabled={isSubmitting || !turnstilePassed}
                            className="flex min-h-12 w-full items-center justify-center rounded-full border border-line-strong bg-white px-6 py-2.5 text-center text-[15px] font-semibold text-ink transition-colors hover:bg-mist disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine">
                            {t("quickSubmitAlt")}
                          </button>
                        ) : (
                          <button onClick={handleSubmitQuick} disabled={isSubmitting || !turnstilePassed} className={CO_PRIMARY}>
                            {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                            {t("quickSubmit")}
                          </button>
                        )}
                      </section>
                    )}

                    {/* Only promise the resume route when this host actually keeps drafts; otherwise the menu item the copy points at is not rendered. */}
                    <p className="px-2 text-center text-[13px] leading-relaxed text-pretty text-ink-2">{t(resumeEnabled ? "doNotClosePageResume" : "doNotClosePage")}</p>
                    <HostContactLinks variant="inline" facebookUrl={homestay.facebook_url} hostPhone={host.phone} />
                  </motion.div>
                )}

                {/* ═══ Done: the booking was placed ═══ */}
                {step === "payment" && showConfirmedModal && (
                  <motion.div key="step-done" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="space-y-3.5">
                    <section className={`${CO_CARD} text-center`}>
                      <div className={`${CO_ICON} ${slipVerified ? "bg-pine text-white" : "bg-amber-100 text-amber-800"}`} aria-hidden>
                        {slipVerified ? <CheckCircle2 size={32} /> : <Clock size={32} />}
                      </div>
                      <h2 className={CO_H2_BIG}>{slipVerified ? t("confirmedTitle") : quickPlaced ? t("quickPlacedTitle") : t("confirmedTitlePending")}</h2>
                      <p className={`${CO_LEAD} mx-auto max-w-md`}>{slipVerified ? t("confirmedText") : quickPlaced ? t("quickPlacedText") : t("confirmedTextPending")}</p>
                      {quickPlaced && bookingId && (
                        <QuickBookingNotice
                          code={bookingCode(bookingId)}
                          amountToTransfer={paymentAmount}
                          facebookUrl={homestay.facebook_url}
                          hostPhone={host.phone}
                        />
                      )}
                      {bookingId && !quickPlaced && (
                        <div className="mt-5">
                          <p className="text-[13px] text-ink-2">{t("bookingId")}</p>
                          {/* The first 8 characters: what the guest's email and the host's message quote. */}
                          <p lang="en" className="mt-1.5 inline-block rounded-xl border border-line-strong px-[22px] py-2 text-2xl leading-tight font-bold tracking-[0.08em] text-ink uppercase lining-nums">{bookingCode(bookingId)}</p>
                        </div>
                      )}
                      <p className="mt-3.5 text-sm text-ink-2">
                        {t("checkEmailForDetails")} <span className="font-semibold [overflow-wrap:anywhere] text-ink">{guestEmail}</span>
                      </p>
                      {/* The host checks this slip by hand: say who to ask if no email comes. */}
                      {!slipVerified && !quickPlaced && (
                        <div className="mt-4">
                          <HostContactLinks variant="inline" lead={t("pendingContactHint")} facebookUrl={homestay.facebook_url} hostPhone={host.phone} />
                        </div>
                      )}
                    </section>

                    <section className={CO_CARD}>
                      <h3 className={CO_H3}>{t("doneNextSteps")}</h3>
                      <ol className="mt-2.5 list-decimal space-y-1.5 pl-5 text-[15px] text-ink-2">
                        <li>{t("doneStepCode")}</li>
                        {homestay.check_in_time && <li>{t("checkInTime", { time: homestay.check_in_time })}{dateRange?.from && ` · ${fmtDate(dateRange.from, locale === "th" ? "EEE d MMM" : "EEE, MMM d", locale)}`}</li>}
                        {paymentOption === "deposit" && depositAvailable && (
                          <li>{t("payDepositNote", { amount: (totalPrice - paymentAmount).toLocaleString() })}</li>
                        )}
                      </ol>
                    </section>

                    <div className="grid gap-2.5">
                      {/* To the homestay's page, as it says; the stay just booked is not kept for this tab's next visit to /book. */}
                      <Link href={`/${homestay.slug}`} onClick={() => forgetSavedStay(homestay.id)} className={CO_PRIMARY}>
                        {t("backToHomestay")}
                      </Link>
                      <button type="button" onClick={() => { resetBooking(); setTimeout(() => document.getElementById("rooms-section")?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" }), 50); }}
                        className="flex min-h-12 w-full items-center justify-center rounded-full border border-line-strong bg-white px-6 text-[15px] font-semibold text-ink transition-colors hover:bg-mist">
                        {t("bookAnother")}
                      </button>
                    </div>
                  </motion.div>
                )}

                {/* ═══ The hold ran out on the payment page ═══ */}
                {step === "payment" && holdExpired && !showConfirmedModal && (
                  <motion.div key="step-expired" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                    <section className={`${CO_CARD} text-center`}>
                      <div className={`${CO_ICON} bg-amber-100 text-amber-800`} aria-hidden>
                        <Clock size={32} />
                      </div>
                      <h2 className={CO_H2_BIG}>{t("quickExpiredTitle")}</h2>
                      <p className={CO_LEAD}>{t("holdExpiredReleased")}</p>
                      <div className={CO_WARN}>
                        <AlertTriangle aria-hidden className="mt-0.5 size-[18px] shrink-0" />
                        <p>{t("quickExpiredDesc")}</p>
                      </div>
                      <div className="mt-3">
                        <HostContactLinks variant="pair" facebookUrl={homestay.facebook_url} hostPhone={host.phone} />
                      </div>
                      <button type="button" onClick={handleStartOver} className={`${CO_PRIMARY} mt-3.5`}>
                        {t("chooseDifferentDates")}
                      </button>
                    </section>
                  </motion.div>
                )}

                {/* ═══ The slip passed but no booking was saved: the guest has paid ═══ */}
                {checkoutView === "paid" && paidNotBooked && (
                  <motion.div key="step-paid" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                    <section data-testid="paid-not-booked" role="alert" className={`${CO_CARD} text-center`}>
                      <div className={`${CO_ICON} bg-amber-100 text-amber-800`} aria-hidden>
                        <AlertTriangle size={32} />
                      </div>
                      <h2 className={CO_H2_BIG}>{t("paidNotBookedTitle")}</h2>
                      <div className={CO_WARN}>
                        <Info aria-hidden className="mt-0.5 size-[18px] shrink-0" />
                        <p>{t.rich(paidNotBooked.taken ? "paidNotBookedTakenDesc" : "paidNotBookedDesc", { nw, b })}</p>
                      </div>
                      {paidNotBooked.transRef && (
                        <p className="mt-3 text-sm break-all text-ink-2">{t("transferRef", { ref: paidNotBooked.transRef })}</p>
                      )}
                      <div className="mt-3">
                        <HostContactLinks variant="pair" facebookUrl={homestay.facebook_url} hostPhone={host.phone} />
                      </div>
                    </section>
                  </motion.div>
                )}

              </AnimatePresence>
            </div>
            {checkoutOpen && hasAside && (
              <aside className={checkoutView === "done" ? "" : "hidden lg:block"}>
                <div className="lg:sticky lg:top-[132px]">{renderSummaryCard(t("yourBooking"))}</div>
              </aside>
            )}
            </motion.div>{/* end form card */}
            </div>{/* end checkout padding */}
            </div>{/* end checkout shell */}
          </div>{/* end grid */}
        </div>{/* end max-w container */}
      </section>

      <BookingTutorialDialog open={showTutorial} onOpenChange={setShowTutorial} quickOnly={!normalEnabled} />

      {/* Step 1's date field + empty state open the same picker as the sticky bar. */}
      <BookingCalendarDialog
        open={calendarOpen}
        onOpenChange={setCalendarOpen}
        onDone={() => document.getElementById("rooms-section")?.scrollIntoView({ behavior: "smooth", block: "start" })}
      />

      {/* Dates Held Modal */}
      <Dialog open={showHeldModal} onOpenChange={(o) => { if (!o) handleHeldModalClose(); }}>
        <DialogContent showCloseButton={false} className={`z-70 ${SHEET_DIALOG} sm:max-w-[460px]`} overlayClassName="z-70">
          <DialogHeader className="px-6 pt-7 text-center sm:text-center">
            <div className={`${CO_ICON} bg-amber-100 text-amber-800`} aria-hidden>
              <AlertTriangle size={32} />
            </div>
            <DialogTitle className="mt-2 text-[19px] leading-snug font-bold text-ink">{t("datesHeldTitle")}</DialogTitle>
            <DialogDescription className="text-[15px] leading-relaxed text-ink-2">{t("datesHeldDesc")}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="px-6 pt-[18px] pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
            <Button className={`w-full ${PILL_PRIMARY}`} onClick={handleHeldModalClose}>{t("chooseDifferentDates")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bangkok Bank warning: its slips stay pending at EasySlip for minutes, so the booking
          waits for the host. Slip (EasySlip) hosts only; Escape or the backdrop also acknowledge. */}
      <Dialog
        open={checkoutView === "pay" && normalEnabled && !bblAcknowledged}
        onOpenChange={(o) => { if (!o) setBblAcknowledged(true); }}
      >
        <DialogContent showCloseButton={false} className={`z-70 ${SHEET_DIALOG} sm:max-w-[460px]`} overlayClassName="z-70" aria-describedby={undefined} data-testid="bbl-ack-dialog">
          <DialogHeader className="px-6 pt-7 text-center sm:text-center">
            <div className={`${CO_ICON} bg-pine-mist text-pine`} aria-hidden>
              <Info size={32} />
            </div>
            <DialogTitle className="mt-2 text-[15px] leading-relaxed font-normal text-ink">{t.rich("bblSlipNote", { nw })}</DialogTitle>
          </DialogHeader>
          <DialogFooter className="px-6 pt-[18px] pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
            <Button className={`w-full ${PILL_PRIMARY}`} onClick={() => setBblAcknowledged(true)}>{t("bblAckButton")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Leave-booking warning — browser Back / swipe-back that would exit the site */}
      <LeaveBookingDialog
        open={showLeaveWarning}
        onContinue={handleStayInBooking}
        onLeave={handleLeaveAndClear}
        onStepBack={checkoutOpen && checkoutBack ? handleStepBack : null}
        // Going back from payment lets the held houses go: staying stays the main action there.
        stepBackReleasesHold={checkoutView === "pay"}
        stepBackLabel={
          checkoutView === "details" ? t("leaveBackToHouses") : checkoutView === "review" ? t("leaveBackToDetails") : checkoutView === "pay" ? t("leaveBackToReview") : null
        }
        roomName={
          cartLines.length === 1
            ? rooms.find((r) => r.id === cartLines[0].roomId)?.name ?? null
            : cartLines.length > 1
              ? t("roomsCount", { count: cartLines.length })
              : selectedRoom?.name ?? null
        }
        // Thai puts the day before the month ("20 พ.ย."), English the other way round.
        dateLabel={fmtStay(dateRange, nights, locale, { year: false }) || (dateRange?.from ? fmtDate(dateRange.from, locale === "th" ? "d MMM" : "MMM d", locale) : null)}
        nightsLabel={nights > 0 ? `${nights} ${nights > 1 ? tc("nights") : tc("night")}` : null}
        guestsLabel={
          cartLines.length > 0
            ? `${cartLines.reduce((sum, l) => sum + l.numGuests, 0)} ${tc("guests")}`
            : dateRange?.from
              ? `${numGuests} ${tc("guests")}`
              : null
        }
      />
    </>
  );
}
