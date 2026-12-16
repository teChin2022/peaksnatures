"use client";

import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import {
  format,
  startOfMonth,
  endOfMonth,
  eachDayOfInterval,
  addMonths,
  subMonths,
  isSameMonth,
  isToday,
  startOfWeek,
  endOfWeek,
  parseISO,
  isBefore,
  startOfDay,
  addDays,
} from "date-fns";
import Image from "next/image";
import { createClient } from "@/lib/supabase/client";
import { fmtDate, fmtDateStr } from "@/lib/format-date";
import { getProvinceLabel } from "@/lib/provinces";
import { useTranslations } from "next-intl";
import {
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  Ban,
  Unlock,
  Loader2,
  Info,
  Zap,
  Wallet,
  User,
  Mail,
  Phone,
  MapPin,
  CreditCard,
  ImageIcon,
  ShieldCheck,
  ShieldAlert,
  StickyNote,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import type { BookingStatus } from "@/types/database";
import { QuickBookingDialog } from "@/components/dashboard/quick-booking-dialog";
import { BookingAttachments } from "@/components/dashboard/booking-attachments";
import { statusToneClass } from "@/components/admin/status-badge";
import { slipStoragePath } from "@/lib/slip-path";
import { ErrorView } from "@/components/error-view";
import { calendarGridRange, dayOrder } from "./range";

interface BookingRow {
  id: string;
  homestay_id: string;
  room_id: string | null;
  guest_name: string;
  check_in: string;
  check_out: string;
  num_guests: number;
  total_price: number;
  amount_paid: number;
  payment_type: string;
  status: BookingStatus;
}

interface FullBookingRow extends BookingRow {
  guest_email: string;
  guest_phone: string;
  notes?: string | null;
  guest_province: string | null;
  easyslip_verified: boolean;
  payment_slip_url: string | null;
  discount_amount: number | null;
  selected_options: { name: string; price: number }[] | null;
  checked_in_at: string | null;
  checked_out_at: string | null;
  cancelled_by: string | null;
  cancel_reason: string | null;
  created_at: string;
  booking_source: string | null;
}

/**
 * The server signs the slip (/api/host/booking-slips) after checking the
 * booking is this host's; the browser has no read access to the bucket.
 */
async function resolveSingleSlipUrl(row: FullBookingRow): Promise<FullBookingRow> {
  if (!slipStoragePath(row.payment_slip_url)) return row;
  try {
    const res = await fetch("/api/host/booking-slips", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ booking_ids: [row.id] }),
    });
    if (!res.ok) return row;
    const signed = ((await res.json()) as { urls: Record<string, string> }).urls[row.id];
    return signed ? { ...row, payment_slip_url: signed } : row;
  } catch {
    return row;
  }
}

const STATUS_BADGE: Record<BookingStatus, string> = {
  pending: statusToneClass("pending"),
  verified: statusToneClass("verified"),
  confirmed: statusToneClass("confirmed"),
  rejected: statusToneClass("rejected"),
  cancelled: statusToneClass("cancelled"),
  completed: statusToneClass("completed"),
};

/** The bookings page's status words, so the calendar never shows a raw enum. */
const STATUS_LABEL_KEY: Record<BookingStatus, "statusPending" | "statusVerified" | "statusConfirmed" | "statusRejected" | "statusCancelled" | "statusCompleted"> = {
  pending: "statusPending",
  verified: "statusVerified",
  confirmed: "statusConfirmed",
  rejected: "statusRejected",
  cancelled: "statusCancelled",
  completed: "statusCompleted",
};

interface BlockedDateRow {
  id: string;
  homestay_id: string;
  date: string;
  reason: string | null;
  room_id: string | null;
}

type BookingPosition = "start" | "middle" | "end" | "single";

interface DayBookingInfo {
  booking: BookingRow;
  position: BookingPosition;
}

interface DayInfo {
  date: Date;
  dateStr: string;
  isCurrentMonth: boolean;
  isToday: boolean;
  isPast: boolean;
  isBlocked: boolean;
  blockedReason: string | null;
  blockedRoomName: string | null;
  bookings: DayBookingInfo[];
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEKDAYS_TH = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];

export default function CalendarPage() {
  const t = useTranslations("dashboardCalendar");
  const tDash = useTranslations("dashboard");
  const te = useTranslations("errorPage");

  const [loading, setLoading] = useState(true);
  // A failed read must not draw a calendar where every day looks free.
  const [loadError, setLoadError] = useState(false);
  // Every pending booking, any month (its own count: the bookings read is per month).
  const [pendingTotal, setPendingTotal] = useState(0);
  const [currentMonth, setCurrentMonth] = useState(startOfMonth(new Date()));
  const [homestayId, setHomestayId] = useState<string | null>(null);
  const [bookings, setBookings] = useState<BookingRow[]>([]);
  const [blockedDates, setBlockedDates] = useState<BlockedDateRow[]>([]);
  const [selectedDates, setSelectedDates] = useState<Set<string>>(new Set());
  const [blockReason, setBlockReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [roomMap, setRoomMap] = useState<Record<string, string>>({});
  const [rooms, setRooms] = useState<{ id: string; name: string }[]>([]);
  const [roomsFull, setRoomsFull] = useState<{ id: string; name: string; price_per_night: number; max_guests: number }[]>([]);
  const [locale, setLocale] = useState("en");
  const [detailDay, setDetailDay] = useState<DayInfo | null>(null);
  const [selectedRoomFilter, setSelectedRoomFilter] = useState<string>("all");
  const [actionModalOpen, setActionModalOpen] = useState(false);
  const [quickBookingOpen, setQuickBookingOpen] = useState(false);
  // Dates and house carried into the quick-booking dialog from a calendar selection.
  const [quickDefaults, setQuickDefaults] = useState<{ checkIn: Date; checkOut: Date; roomId?: string } | null>(null);

  // Slide-in detail pane state
  const [detailView, setDetailView] = useState<"list" | "detail">("list");
  const [activeBookingId, setActiveBookingId] = useState<string | null>(null);
  const [fullBookingCache, setFullBookingCache] = useState<Record<string, FullBookingRow>>({});
  const [loadingDetail, setLoadingDetail] = useState(false);

  const loadBookingDetails = useCallback(
    async (id: string) => {
      setActiveBookingId(id);
      setDetailView("detail");
      if (fullBookingCache[id]) return;
      setLoadingDetail(true);
      try {
        const supabase = createClient();
        const { data } = await supabase
          .from("bookings")
          .select(
            "id, homestay_id, room_id, guest_name, guest_email, guest_phone, guest_province, check_in, check_out, num_guests, total_price, discount_amount, amount_paid, payment_type, status, easyslip_verified, payment_slip_url, selected_options, checked_in_at, checked_out_at, cancelled_by, cancel_reason, created_at, booking_source, notes"
          )
          .eq("id", id)
          .single();
        if (data) {
          const resolved = await resolveSingleSlipUrl(data as unknown as FullBookingRow);
          setFullBookingCache((prev) => ({ ...prev, [id]: resolved }));
        }
      } finally {
        setLoadingDetail(false);
      }
    },
    [fullBookingCache]
  );

  // Detect locale
  useEffect(() => {
    const html = document.documentElement.lang;
    if (html === "th") setLocale("th");
  }, []);

  // The month on screen, for loaders that outlive a render (fetchData runs once).
  const monthRef = useRef(currentMonth);
  // Only the bookings that overlap the weeks on screen, not every booking ever:
  // a growing history used to push this month's bookings past the row cap.
  const monthRun = useRef(0);
  const fetchMonthBookings = useCallback(async (hsId: string, month: Date) => {
    const run = ++monthRun.current;
    const { from, to } = calendarGridRange(month);
    try {
      const { data, error } = await createClient()
        .from("bookings")
        .select("id, homestay_id, room_id, guest_name, check_in, check_out, num_guests, total_price, amount_paid, payment_type, status")
        .eq("homestay_id", hsId)
        .not("status", "in", '("cancelled","rejected")')
        .lte("check_in", to)
        .gte("check_out", from)
        .order("check_in", { ascending: true });
      if (run !== monthRun.current) return; // a later month replaced this read
      if (error) throw error;
      setBookings((data as unknown as BookingRow[]) || []);
      setLoading(false);
    } catch (error) {
      if (run !== monthRun.current) return;
      console.error("Calendar bookings load error:", error);
      setLoadError(true);
      setLoading(false);
    }
  }, []);

  // Fetch what does not depend on the month shown: rooms, blocks, the pending count.
  // Blocks stay whole: a selection can span months and unblocking reads them.
  const fetchData = useCallback(async () => {
    try {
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
      if (!host) {
        setLoading(false);
        return;
      }

      const { data: homestayRow, error: homestayError } = await supabase
        .from("homestays")
        .select("id")
        .eq("host_id", host.id)
        .limit(1)
        .single();
      if (homestayError && homestayError.code !== "PGRST116") throw homestayError;
      const homestay = homestayRow as { id: string } | null;
      if (!homestay) {
        setLoading(false);
        return;
      }

      const [{ data: roomRows, error: roomError }, { data: blockedRows, error: blockedError }, { count: pendingCnt, error: pendingError }] = await Promise.all([
        supabase.from("rooms").select("id, name, price_per_night, max_guests").eq("homestay_id", homestay.id).order("created_at", { ascending: true }),
        supabase.from("blocked_dates").select("*").eq("homestay_id", homestay.id),
        supabase.from("bookings").select("id", { count: "exact", head: true }).eq("homestay_id", homestay.id).eq("status", "pending"),
      ]);
      if (roomError || blockedError || pendingError) throw roomError ?? blockedError ?? pendingError;

      const roomList = (roomRows as { id: string; name: string; price_per_night: number; max_guests: number }[]) || [];
      const rMap = Object.fromEntries(roomList.map((r) => [r.id, r.name]));
      setRoomMap(rMap);
      setRooms(roomList);
      setRoomsFull(roomList);
      setBlockedDates((blockedRows as unknown as BlockedDateRow[]) || []);
      setPendingTotal(pendingCnt ?? 0);
      setHomestayId(homestay.id);
      // Loading ends when the shown month's bookings arrive.
      await fetchMonthBookings(homestay.id, monthRef.current);
    } catch (error) {
      console.error("Calendar load error:", error);
      setLoadError(true);
      setLoading(false);
    }
  }, [fetchMonthBookings]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // After a quick booking: the month's bars and the pending count both change.
  const refreshAfterBooking = () => {
    fetchData();
  };

  // Build blocked date set (filtered by selected room)
  const blockedDateMap = useMemo(() => {
    const map = new Map<string, BlockedDateRow>();
    blockedDates.forEach((bd) => {
      if (selectedRoomFilter === "all") {
        // Show all blocks: homestay-wide + any room-specific
        // If multiple blocks exist for the same date, homestay-wide takes priority
        const existing = map.get(bd.date);
        if (!existing || bd.room_id === null) {
          map.set(bd.date, bd);
        }
      } else {
        // Show blocks that apply to the selected room:
        // homestay-wide (room_id=null) OR matching room_id
        if (bd.room_id === null || bd.room_id === selectedRoomFilter) {
          const existing = map.get(bd.date);
          if (!existing || bd.room_id === null) {
            map.set(bd.date, bd);
          }
        }
      }
    });
    return map;
  }, [blockedDates, selectedRoomFilter]);

  // Build booking date map (date string -> bookings with position info)
  const bookingDateMap = useMemo(() => {
    const map = new Map<string, DayBookingInfo[]>();
    bookings.forEach((b) => {
      try {
        const start = parseISO(b.check_in);
        const end = parseISO(b.check_out);
        const days = eachDayOfInterval({ start, end });
        const lastIdx = days.length - 1;
        days.forEach((d, idx) => {
          const key = format(d, "yyyy-MM-dd");
          const existing = map.get(key) || [];
          let position: BookingPosition;
          if (lastIdx === 0) position = "single";
          else if (idx === 0) position = "start";
          else if (idx === lastIdx) position = "end";
          else position = "middle";
          existing.push({ booking: b, position });
          map.set(key, existing);
        });
      } catch {
        // Skip malformed dates
      }
    });
    // Arrivals first: a cell shows two bars, and today's departures used to hide them.
    for (const list of map.values()) list.sort((a, b) => dayOrder(a.position) - dayOrder(b.position));
    return map;
  }, [bookings]);

  // Build calendar grid
  const calendarDays = useMemo(() => {
    const monthStart = startOfMonth(currentMonth);
    const monthEnd = endOfMonth(currentMonth);
    const calStart = startOfWeek(monthStart);
    const calEnd = endOfWeek(monthEnd);
    const today = startOfDay(new Date());

    const days = eachDayOfInterval({ start: calStart, end: calEnd });
    return days.map((date): DayInfo => {
      const dateStr = format(date, "yyyy-MM-dd");
      const blocked = blockedDateMap.get(dateStr);
      return {
        date,
        dateStr,
        isCurrentMonth: isSameMonth(date, currentMonth),
        isToday: isToday(date),
        isPast: isBefore(date, today),
        isBlocked: !!blocked,
        blockedReason: blocked?.reason || null,
        blockedRoomName: blocked?.room_id ? (roomMap[blocked.room_id] || null) : null,
        bookings: bookingDateMap.get(dateStr) || [],
      };
    });
  }, [currentMonth, blockedDateMap, bookingDateMap, roomMap]);

  // Stats for current month
  const monthStats = useMemo(() => {
    const monthStart = startOfMonth(currentMonth);
    const monthEnd = endOfMonth(currentMonth);
    const daysInMonth = eachDayOfInterval({ start: monthStart, end: monthEnd });
    let booked = 0;
    let blocked = 0;
    daysInMonth.forEach((d) => {
      const key = format(d, "yyyy-MM-dd");
      if (blockedDateMap.has(key)) blocked++;
      // A night is taken by a stay that has not ended: the check-out morning is free to sell.
      else if (bookingDateMap.get(key)?.some((bi) => bi.position !== "end")) booked++;
    });
    const total = daysInMonth.length;
    const available = total - booked - blocked;
    const pct = Math.round((available / total) * 100);
    return { booked, blocked, available, total, pct };
  }, [currentMonth, blockedDateMap, bookingDateMap]);

  // Total revenue for the displayed month (confirmed + completed, by check-in date)
  const monthlyRevenue = useMemo(() => {
    const monthKey = format(currentMonth, "yyyy-MM");
    return bookings
      .filter(
        (b) =>
          (b.status === "confirmed" || b.status === "completed") &&
          b.check_in.startsWith(monthKey)
      )
      .reduce((sum, b) => sum + b.total_price, 0);
  }, [bookings, currentMonth]);

  // Bookings per room for the displayed month (confirmed + completed, by check-in date)
  const roomBookings = useMemo(() => {
    const monthKey = format(currentMonth, "yyyy-MM");
    const counts: Record<string, number> = {};
    bookings.forEach((b) => {
      if (
        (b.status === "confirmed" || b.status === "completed") &&
        b.check_in.startsWith(monthKey) &&
        b.room_id
      ) {
        counts[b.room_id] = (counts[b.room_id] || 0) + 1;
      }
    });
    return rooms
      .map((r) => ({ id: r.id, name: r.name, count: counts[r.id] || 0 }))
      .sort((a, b) => b.count - a.count);
  }, [bookings, currentMonth, rooms]);

  const maxRoomCount = Math.max(1, ...roomBookings.map((r) => r.count));

  // Long press detection for selecting blocked dates
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isLongPress = useRef(false);

  const handlePointerDown = useCallback((dayInfo: DayInfo) => {
    if (!dayInfo.isCurrentMonth) return;
    isLongPress.current = false;
    longPressTimer.current = setTimeout(() => {
      isLongPress.current = true;
      // Toggle selection on long press
      if (dayInfo.isPast && !dayInfo.isBlocked) return;
      setSelectedDates((prev) => {
        const next = new Set(prev);
        if (next.has(dayInfo.dateStr)) next.delete(dayInfo.dateStr);
        else next.add(dayInfo.dateStr);
        return next;
      });
    }, 500);
  }, []);

  const handlePointerUp = useCallback(() => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  }, []);

  // Selection handling
  const toggleDateSelection = (dateStr: string, dayInfo: DayInfo) => {
    // If long press already handled selection, skip click
    if (isLongPress.current) {
      isLongPress.current = false;
      return;
    }

    // Dates with bookings or blocked: show detail modal
    if (dayInfo.isCurrentMonth && (dayInfo.bookings.length > 0 || dayInfo.isBlocked)) {
      setDetailDay(dayInfo);
      return;
    }

    if (dayInfo.isPast) return;

    // Available dates: toggle selection on click
    setSelectedDates((prev) => {
      const next = new Set(prev);
      if (next.has(dateStr)) {
        next.delete(dateStr);
      } else {
        next.add(dateStr);
      }
      return next;
    });
  };

  const clearSelection = () => { setSelectedDates(new Set()); setActionModalOpen(false); };

  // Selected nights that form one stay from today on: they can become a booking.
  const selectedStay = useMemo(() => {
    const nights = Array.from(selectedDates).sort();
    if (nights.length === 0 || isBefore(parseISO(nights[0]), startOfDay(new Date()))) return null;
    for (let i = 1; i < nights.length; i++) {
      if (format(addDays(parseISO(nights[i - 1]), 1), "yyyy-MM-dd") !== nights[i]) return null;
    }
    return { checkIn: parseISO(nights[0]), checkOut: addDays(parseISO(nights[nights.length - 1]), 1) };
  }, [selectedDates]);

  // Determine if selection is all blocked, all unblocked, or mixed
  const selectionType = useMemo(() => {
    if (selectedDates.size === 0) return "none";
    let hasBlocked = false;
    let hasUnblocked = false;
    selectedDates.forEach((d) => {
      if (blockedDateMap.has(d)) hasBlocked = true;
      else hasUnblocked = true;
    });
    if (hasBlocked && hasUnblocked) return "mixed";
    if (hasBlocked) return "blocked";
    return "unblocked";
  }, [selectedDates, blockedDateMap]);

  // Block dates
  const handleBlockDates = async () => {
    if (!homestayId || selectedDates.size === 0) return;
    setSaving(true);

    // Only block dates that aren't already blocked
    const datesToBlock = Array.from(selectedDates).filter(
      (d) => !blockedDateMap.has(d)
    );

    if (datesToBlock.length === 0) {
      setSaving(false);
      setActionModalOpen(false);
      return;
    }

    const roomId = selectedRoomFilter === "all" ? null : selectedRoomFilter;

    try {
      const res = await fetch("/api/blocked-dates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          homestay_id: homestayId,
          dates: datesToBlock,
          reason: blockReason || undefined,
          room_id: roomId,
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        if (errData?.error === "DATES_HELD") {
          toast.error(t("errorDatesHeld"));
          setSaving(false);
          return;
        }
        if (errData?.error === "DATES_BOOKED") {
          toast.error(t("errorDatesBooked"));
          setSaving(false);
          return;
        }
        throw new Error("Failed to block dates");
      }

      const { blocked } = await res.json();
      setBlockedDates((prev) => [...prev, ...(blocked as BlockedDateRow[])]);
      toast.success(t("blockSuccess"));
      clearSelection();
      setBlockReason("");
      setActionModalOpen(false);
    } catch {
      toast.error(t("errorBlock"));
    } finally {
      setSaving(false);
    }
  };

  // Unblock dates
  const handleUnblockDates = async () => {
    if (!homestayId || selectedDates.size === 0) return;
    setSaving(true);

    const datesToUnblock = Array.from(selectedDates).filter((d) =>
      blockedDateMap.has(d)
    );

    if (datesToUnblock.length === 0) {
      setSaving(false);
      setActionModalOpen(false);
      return;
    }

    // Group dates by the actual room_id from their blocked entries
    // (not the filter value, which may not match the stored room_id)
    const groupedByRoomId = new Map<string | null, string[]>();
    const idsToRemove = new Set<string>();
    datesToUnblock.forEach((d) => {
      const bd = blockedDateMap.get(d)!;
      idsToRemove.add(bd.id);
      const key = bd.room_id ?? null;
      const group = groupedByRoomId.get(key) || [];
      group.push(d);
      groupedByRoomId.set(key, group);
    });

    try {
      // Send one delete request per room_id group
      const promises = Array.from(groupedByRoomId.entries()).map(
        ([roomId, dates]) =>
          fetch("/api/blocked-dates", {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              homestay_id: homestayId,
              dates,
              room_id: roomId,
            }),
          })
      );

      const results = await Promise.all(promises);
      if (results.some((r) => !r.ok)) throw new Error("Failed to unblock dates");

      // Remove the exact entries that were unblocked (by ID)
      setBlockedDates((prev) => prev.filter((bd) => !idsToRemove.has(bd.id)));
      toast.success(t("unblockSuccess"));
      clearSelection();
      setActionModalOpen(false);
    } catch {
      toast.error(t("errorBlock"));
    } finally {
      setSaving(false);
    }
  };

  // Navigation
  // Changing month reads that month's bookings (the grid's weeks only).
  const showMonth = (month: Date) => {
    monthRef.current = month;
    setCurrentMonth(month);
    if (homestayId) fetchMonthBookings(homestayId, month);
  };
  const goToPrevMonth = () => showMonth(subMonths(currentMonth, 1));
  const goToNextMonth = () => showMonth(addMonths(currentMonth, 1));
  const goToToday = () => showMonth(startOfMonth(new Date()));

  const weekdayLabels = locale === "th" ? WEEKDAYS_TH : WEEKDAYS;
  const pendingCount = pendingTotal;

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

  if (loading) {
    return (
      <div>
        <Skeleton className="h-7 w-48 mb-6" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 mb-6">
          {[1, 2, 3].map((i) => (
            <Card key={i}>
              <CardContent className="p-4">
                <Skeleton className="h-4 w-20 mb-2" />
                <Skeleton className="h-7 w-12" />
              </CardContent>
            </Card>
          ))}
        </div>
        <Card>
          <CardContent className="p-6">
            <Skeleton className="h-8 w-48 mx-auto mb-6" />
            <div className="grid grid-cols-7 gap-1">
              {Array.from({ length: 35 }).map((_, i) => (
                <Skeleton key={i} className="h-16 w-full rounded-lg" />
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!homestayId) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-earth-200 py-16 text-center">
        <CalendarDays className="h-10 w-10 text-earth-500" />
        <p className="mt-3 text-sm font-medium text-earth-600">{t("noHomestay")}</p>
      </div>
    );
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-xl font-bold text-earth-900">{t("title")}</h1>
        {homestayId && roomsFull.length > 0 && (
          <Button
            size="sm"
            className="h-11 rounded-full bg-brand text-white hover:brightness-90 sm:h-10"
            onClick={() => {
              setQuickDefaults(null);
              setQuickBookingOpen(true);
            }}
          >
            <Zap className="mr-1.5 h-4 w-4" />
            {t("quickBooking")}
          </Button>
        )}
      </div>

      {homestayId && (
        <QuickBookingDialog
          open={quickBookingOpen}
          onOpenChange={setQuickBookingOpen}
          homestayId={homestayId}
          rooms={roomsFull}
          defaultCheckIn={quickDefaults?.checkIn}
          defaultCheckOut={quickDefaults?.checkOut}
          defaultRoomId={quickDefaults?.roomId}
          onSuccess={() => {
            if (quickDefaults) clearSelection();
            refreshAfterBooking();
          }}
        />
      )}

      {/* Selection action modal — single modal for block/unblock */}
      <Dialog open={actionModalOpen} onOpenChange={setActionModalOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CalendarDays className="h-5 w-5 text-brand" />
              {selectedDates.size} {t("datesSelected")}
            </DialogTitle>
            <DialogDescription>
              {selectionType === "blocked"
                ? t("confirmUnblockDesc", { count: Array.from(selectedDates).filter((d) => blockedDateMap.has(d)).length })
                : t("confirmBlockDesc", { count: Array.from(selectedDates).filter((d) => !blockedDateMap.has(d)).length })}
            </DialogDescription>
          </DialogHeader>

          {/* Selected date badges */}
          <div className="flex flex-wrap gap-1">
            {Array.from(selectedDates).sort().map((d) => (
              <Badge key={d} variant="secondary" className={`text-xs ${blockedDateMap.has(d) ? "bg-red-50 text-red-700" : ""}`}>
                {fmtDateStr(d, "d MMM yyyy", locale)}
              </Badge>
            ))}
          </div>

          {/* Room filter */}
          {rooms.length > 0 && (
            <div>
              <Label className="text-xs text-earth-600 mb-1.5 block">{t("allRooms")}</Label>
              <Select value={selectedRoomFilter} onValueChange={setSelectedRoomFilter}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("allRooms")}</SelectItem>
                  {rooms.map((r) => (
                    <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {/* Reason input — only for blocking */}
          {(selectionType === "unblocked" || selectionType === "mixed") && (
            <div>
              <Label htmlFor="reason">{t("reason")}</Label>
              <Input
                id="reason"
                value={blockReason}
                onChange={(e) => setBlockReason(e.target.value)}
                placeholder={t("reasonPlaceholder")}
                className="mt-1"
              />
            </div>
          )}

          <DialogFooter className="flex-col gap-2 sm:flex-col">
            {(selectionType === "unblocked" || selectionType === "mixed") && (
              <Button
                variant="destructive"
                className="w-full"
                onClick={handleBlockDates}
                disabled={saving}
              >
                {saving ? (
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                ) : (
                  <Ban className="mr-1.5 h-4 w-4" />
                )}
                {t("confirmBlock")}
              </Button>
            )}
            {(selectionType === "blocked" || selectionType === "mixed") && (
              <Button
                variant="outline"
                className="w-full"
                onClick={handleUnblockDates}
                disabled={saving}
              >
                {saving ? (
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                ) : (
                  <Unlock className="mr-1.5 h-4 w-4" />
                )}
                {t("confirmUnblock")}
              </Button>
            )}
            <Button variant="ghost" className="w-full" onClick={clearSelection}>
              {t("clearSelection")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Calendar */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <Button variant="ghost" size="icon" aria-label={t("prevMonth")} onClick={goToPrevMonth}>
              <ChevronLeft className="h-5 w-5" />
            </Button>
            <div className="flex items-center gap-3">
              <CardTitle className="text-lg">
                {fmtDate(currentMonth, "MMMM yyyy", locale)}
              </CardTitle>
              <Button variant="outline" size="sm" onClick={goToToday}>
                {t("today")}
              </Button>
            </div>
            <Button variant="ghost" size="icon" aria-label={t("nextMonth")} onClick={goToNextMonth}>
              <ChevronRight className="h-5 w-5" />
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-3 sm:p-6">
          {/* Weekday headers */}
          <div className="grid grid-cols-7 gap-1 mb-1">
            {weekdayLabels.map((day) => (
              <div
                key={day}
                className="py-2 text-center text-xs font-medium text-earth-600"
              >
                {day}
              </div>
            ))}
          </div>

          {/* Days grid */}
          <div className="grid grid-cols-7 gap-1">
            {calendarDays.map((dayInfo) => {
              const isSelected = selectedDates.has(dayInfo.dateStr);
              const hasBookings = dayInfo.bookings.length > 0;
              // Departures alone do not make a day booked: the house is free that night.
              const nights = dayInfo.bookings.filter((bi) => bi.position !== "end");
              const hasConfirmed = nights.some(
                (bi) => bi.booking.status === "confirmed" || bi.booking.status === "completed" || bi.booking.status === "verified"
              );
              const hasPending = nights.some(
                (bi) => bi.booking.status === "pending"
              );

              let bgClass = "bg-white hover:bg-earth-50";
              let textClass = "text-earth-900";

              if (!dayInfo.isCurrentMonth) {
                bgClass = "bg-earth-50/50";
                textClass = "text-earth-600";
              } else if (dayInfo.isPast && !dayInfo.isBlocked) {
                bgClass = "bg-earth-50";
                textClass = "text-earth-600";
              } else if (dayInfo.isBlocked) {
                bgClass = "bg-red-50 hover:bg-red-100";
                textClass = "text-red-700";
              }

              if (isSelected) {
                bgClass += " ring-2 ring-brand ring-offset-1";
              }

              // Range bar style helper
              const getRangeBarClass = (pos: BookingPosition) => {
                switch (pos) {
                  case "start": return "rounded-l-full rounded-r-none ml-0 mr-[-2px]";
                  case "middle": return "rounded-none mx-[-2px]";
                  case "end": return "rounded-r-full rounded-l-none mr-0 ml-[-2px]";
                  case "single": return "rounded-full";
                }
              };

              const blockedTitle = dayInfo.isBlocked
                ? [dayInfo.blockedRoomName, dayInfo.blockedReason].filter(Boolean).join(" — ") || t("blocked")
                : undefined;

              const dayContent = (
                <button
                  type="button"
                  onClick={() => toggleDateSelection(dayInfo.dateStr, dayInfo)}
                  onPointerDown={() => handlePointerDown(dayInfo)}
                  onPointerUp={handlePointerUp}
                  onPointerLeave={handlePointerUp}
                  onContextMenu={(e) => { if (dayInfo.isBlocked || dayInfo.bookings.length > 0) e.preventDefault(); }}
                  disabled={!dayInfo.isCurrentMonth}
                  title={blockedTitle}
                  aria-pressed={dayInfo.isCurrentMonth ? isSelected : undefined}
                  aria-label={[
                    fmtDate(dayInfo.date, "d MMMM yyyy", locale),
                    hasBookings ? t("dayBookings", { count: dayInfo.bookings.length }) : null,
                    dayInfo.isBlocked ? blockedTitle : null,
                  ].filter(Boolean).join(", ")}
                  className={`
                    relative flex h-14 sm:h-24 w-full flex-col items-start rounded-lg border p-1 sm:p-1.5 text-left transition-all overflow-hidden
                    ${bgClass} ${textClass}
                    ${dayInfo.isCurrentMonth ? "cursor-pointer" : "cursor-default opacity-40"}
                    ${dayInfo.isBlocked && dayInfo.isCurrentMonth ? "border-red-200" : ""}
                    ${hasConfirmed && dayInfo.isCurrentMonth && !dayInfo.isBlocked ? "border-2 border-brand" : ""}
                    ${hasPending && !hasConfirmed && dayInfo.isCurrentMonth && !dayInfo.isBlocked ? "border-amber-300 border-2" : ""}
                  `}
                >
                  <span
                    className={`text-xs font-medium sm:text-sm ${
                      dayInfo.isToday
                        ? "flex h-5 w-5 sm:h-6 sm:w-6 items-center justify-center rounded-full bg-brand text-white"
                        : ""
                    }`}
                  >
                    {format(dayInfo.date, "d")}
                  </span>

                  {/* Booking range bars */}
                  {dayInfo.isCurrentMonth && hasBookings && (
                    <div className="mt-auto flex w-full flex-col gap-0.5">
                      {dayInfo.bookings.slice(0, 2).map((bi) => {
                        const isPending = bi.booking.status === "pending";
                        // Phones: a plain bar (its rounded ends mark arrival and departure); the
                        // day's aria-label and detail dialog carry the words. sm+: guest name.
                        return (
                          <div
                            key={bi.booking.id + bi.position}
                            className={`flex items-center h-1.5 sm:h-5 sm:px-1 sm:text-xs font-medium leading-none truncate ${
                              isPending ? "bg-amber-300 sm:bg-amber-100 text-amber-900" : "bg-brand/70 sm:bg-brand/10 text-brand"
                            } ${getRangeBarClass(bi.position)}`}
                            title={`${bi.booking.guest_name} (${bi.booking.check_in} → ${bi.booking.check_out})`}
                          >
                            {(bi.position === "start" || bi.position === "single") && (
                              <span className="hidden truncate sm:inline">{bi.booking.guest_name}</span>
                            )}
                            {bi.position === "end" && (
                              <span className="hidden truncate sm:inline">{t("checkOut")}</span>
                            )}
                          </div>
                        );
                      })}
                      {dayInfo.bookings.length > 2 && (
                        <p className="text-xs leading-none text-earth-700 pl-0.5">+{dayInfo.bookings.length - 2}</p>
                      )}
                    </div>
                  )}

                  {/* Blocked indicator */}
                  {dayInfo.isCurrentMonth && dayInfo.isBlocked && !hasBookings && (
                    <div className="mt-auto w-full">
                      {(dayInfo.blockedRoomName || dayInfo.blockedReason) ? (
                        <>
                          <span className="inline-block h-1.5 w-1.5 rounded-full bg-red-400 sm:hidden" />
                          <div className="hidden text-xs leading-tight text-red-700 sm:block" title={[dayInfo.blockedRoomName, dayInfo.blockedReason].filter(Boolean).join(" — ")}>
                            {dayInfo.blockedRoomName && <span className="block truncate font-medium">{dayInfo.blockedRoomName}</span>}
                            {dayInfo.blockedReason && <span className="block truncate">{dayInfo.blockedReason}</span>}
                          </div>
                        </>
                      ) : (
                        <span className="inline-block h-1.5 w-1.5 rounded-full bg-red-400" title={t("blocked")} />
                      )}
                    </div>
                  )}
                </button>
              );

              return <div key={dayInfo.dateStr}>{dayContent}</div>;
            })}
          </div>

          {/* Legend */}
          <div className="mt-4 flex flex-wrap items-center gap-4 border-t pt-4 text-xs text-earth-600">
            <div className="flex items-center gap-1.5">
              <span
                className="inline-block h-3 w-3 rounded-full bg-brand"
              />
              {t("legendBooked")}
            </div>
            <div className="flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-full bg-amber-300" />
              {t("legendPending")}
            </div>
            <div className="flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-full bg-red-400" />
              {t("legendBlocked")}
            </div>
            <div className="flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-full border border-earth-300 bg-white" />
              {t("legendAvailable")}
            </div>
            <div className="ml-auto flex items-center gap-1 text-earth-600">
              <Info className="h-3.5 w-3.5" />
              {t("clickToSelect")}
            </div>
          </div>

          {/* Floating action bar — visible while selecting dates */}
          {selectedDates.size > 0 && (
            <div className="sticky bottom-4 z-10 mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-white p-3 shadow-lg">
              <Badge variant="secondary">
                {selectedDates.size} {t("datesSelected")}
              </Badge>
              <div className="flex gap-2">
                <Button size="sm" variant="ghost" onClick={clearSelection}>
                  {t("clearSelection")}
                </Button>
                {selectedStay && selectionType !== "blocked" && homestayId && roomsFull.length > 0 && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setQuickDefaults({
                        ...selectedStay,
                        roomId: selectedRoomFilter === "all" ? undefined : selectedRoomFilter,
                      });
                      setQuickBookingOpen(true);
                    }}
                  >
                    <Zap className="mr-1.5 h-3.5 w-3.5" />
                    {t("recordStay")}
                  </Button>
                )}
                <Button size="sm" variant={selectionType === "blocked" ? "outline" : "destructive"} onClick={() => setActionModalOpen(true)}>
                  <Ban className="mr-1.5 h-3.5 w-3.5" />
                  {selectionType === "blocked" ? t("unblockDate") : t("blockDate")}
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>


      {/* The month in numbers: after the grid, which is what hosts come here for. */}
      <div className="mt-6">
      {/* Monthly revenue + bookings per room */}
      <div className="mb-3 grid gap-3 sm:grid-cols-2">
        <Card className="overflow-hidden border-brand/15 bg-brand-50">
          <CardContent className="flex items-center gap-4 p-4 sm:p-5">
            <div
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand"
              aria-hidden="true"
            >
              <Wallet className="h-6 w-6" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-earth-600">
                {t("monthlyRevenue")} · {fmtDate(currentMonth, "MMMM yyyy", locale)}
              </p>
              <p className="mt-0.5 text-3xl font-bold tracking-tight text-brand tabular-nums">
                <span className="mr-0.5 text-xl font-semibold text-brand/60">฿</span>
                {monthlyRevenue.toLocaleString()}
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 sm:p-5">
            <p className="text-xs font-medium text-earth-600">
              {tDash("bookingsByRoom")} · {fmtDate(currentMonth, "MMMM yyyy", locale)}
            </p>
            {roomBookings.length > 0 ? (
              <ul className="mt-3 space-y-2">
                {roomBookings.map((r) => (
                  <li key={r.id} className="flex items-center gap-3">
                    <span className="w-24 shrink-0 truncate text-sm text-earth-800">{r.name}</span>
                    <div className="h-2 flex-1 rounded-full bg-earth-100" aria-hidden="true">
                      <div
                        className="h-full rounded-full bg-brand transition-all"
                        style={{ width: `${(r.count / maxRoomCount) * 100}%` }}
                      />
                    </div>
                    <span className="w-6 shrink-0 text-right text-sm font-semibold tabular-nums text-earth-900">
                      {r.count}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-6 text-center text-sm text-earth-600">{tDash("noChartData")}</p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 mb-6">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-earth-600">{t("available")}</p>
            <p className="text-2xl font-bold text-brand">
              {monthStats.available}
            </p>
            <p className="text-xs text-earth-600">{monthStats.pct}%</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-earth-600">{t("booked")}</p>
            <p className="text-2xl font-bold text-brand">{monthStats.booked}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-earth-600">{t("blocked")}</p>
            <p className={`text-2xl font-bold ${monthStats.blocked > 0 ? "text-red-700" : "text-earth-900"}`}>{monthStats.blocked}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-earth-600">{t("pending")}</p>
            <p className={`text-2xl font-bold ${pendingCount > 0 ? "text-amber-700" : "text-earth-900"}`}>
              {pendingCount}
            </p>
          </CardContent>
        </Card>
      </div>
      </div>

      {/* Booking Detail Modal */}
      <Dialog
        open={!!detailDay}
        onOpenChange={(open) => {
          if (!open) {
            setDetailDay(null);
            setDetailView("list");
            setActiveBookingId(null);
          }
        }}
      >
        <DialogContent className="max-w-lg overflow-hidden">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {detailView === "detail" ? (
                <>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 -ml-1"
                    onClick={() => setDetailView("list")}
                    aria-label={t("back")}
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <span className="truncate">
                    {(activeBookingId && fullBookingCache[activeBookingId]?.guest_name) ||
                      tDash("bookingDetails")}
                  </span>
                </>
              ) : (
                <>
                  <CalendarDays className="h-5 w-5 text-brand" />
                  {detailDay && fmtDate(detailDay.date, "EEE, d MMM yyyy", locale)}
                </>
              )}
            </DialogTitle>
            <DialogDescription>
              {detailView === "list" && detailDay && detailDay.bookings.length > 0
                ? t("bookingDetailDesc", { count: detailDay.bookings.length })
                : ""}
            </DialogDescription>
          </DialogHeader>

          <div className="relative w-full overflow-hidden" style={{ minHeight: 320 }}>
            <div
              className="flex w-[200%] transition-transform duration-300 ease-out"
              style={{ transform: detailView === "list" ? "translateX(0)" : "translateX(-50%)" }}
            >
              {/* PANE A — list */}
              <div className="w-1/2 shrink-0 pr-1 space-y-3">
                {detailDay && detailDay.isBlocked && (
                  <div className="flex items-center gap-2 rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">
                    <Ban className="h-4 w-4 shrink-0" />
                    <div>
                      <span className="font-medium">{t("blocked")}</span>
                      {detailDay.blockedRoomName && (
                        <span className="text-red-500"> — {detailDay.blockedRoomName}</span>
                      )}
                      {detailDay.blockedReason && (
                        <span className="text-red-500"> — {detailDay.blockedReason}</span>
                      )}
                    </div>
                  </div>
                )}

                {detailDay && detailDay.bookings.length > 0 && (
                  <div className="max-h-[60vh] overflow-y-auto space-y-3 pr-1">
                    {detailDay.bookings.map((bi) => (
                      <div
                        key={bi.booking.id}
                        className="rounded-lg border p-3 text-sm"
                      >
                        <div className="flex items-center justify-between mb-2">
                          <span className="font-semibold text-earth-900">
                            {bi.booking.guest_name}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <Badge
                              variant="outline"
                              className={`text-xs px-1.5 py-0 ${
                                bi.position === "start"
                                  ? "border-brand/30 text-brand bg-brand-50"
                                  : bi.position === "end"
                                  ? "border-amber-300 text-amber-800 bg-amber-50"
                                  : "border-earth-200 text-earth-800 bg-earth-50"
                              }`}
                            >
                              {bi.position === "start" ? t("checkIn") : bi.position === "end" ? t("checkOut") : t("staying")}
                            </Badge>
                            <Badge
                              variant="secondary"
                              className={`text-xs px-1.5 py-0 ${STATUS_BADGE[bi.booking.status]}`}
                            >
                              {tDash(STATUS_LABEL_KEY[bi.booking.status])}
                            </Badge>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-xs">
                          <div className="rounded-md bg-brand-50 px-2.5 py-1.5">
                            <p className="text-brand font-medium mb-0.5">{t("checkIn")}</p>
                            <p className="text-earth-900 font-semibold">{fmtDateStr(bi.booking.check_in, "d MMM yyyy", locale)}</p>
                          </div>
                          <div className="rounded-md bg-amber-50 px-2.5 py-1.5">
                            <p className="text-amber-800 font-medium mb-0.5">{t("checkOut")}</p>
                            <p className="text-earth-900 font-semibold">{fmtDateStr(bi.booking.check_out, "d MMM yyyy", locale)}</p>
                          </div>
                        </div>
                        <div className="flex items-center justify-between mt-2 text-xs text-earth-600">
                          <span>
                            {bi.booking.room_id ? roomMap[bi.booking.room_id] || "—" : "—"} · {bi.booking.num_guests} {t("guests")}
                          </span>
                          <div className="text-right">
                            <span className="font-semibold text-sm text-brand">
                              ฿{bi.booking.total_price.toLocaleString()}
                            </span>
                            {bi.booking.payment_type === "deposit" && bi.booking.amount_paid < bi.booking.total_price && (
                              <span className="ml-1.5 text-xs font-medium text-amber-800">
                                (มัดจำ ฿{bi.booking.amount_paid.toLocaleString()})
                              </span>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => loadBookingDetails(bi.booking.id)}
                          className="mt-2 w-full text-right text-xs font-medium text-brand hover:underline"
                        >
                          {tDash("bookingDetails")} →
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* PANE B — read-only detail */}
              <div className="w-1/2 shrink-0 pl-1">
                {loadingDetail || !activeBookingId || !fullBookingCache[activeBookingId] ? (
                  <div
                    className="space-y-4 pr-1"
                    role="status"
                    aria-label={t("loadingDetails")}
                  >
                    <Skeleton className="h-5 w-20 rounded-full" />
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <Skeleton className="h-4 w-28" />
                        <Skeleton className="h-5 w-24 rounded-full" />
                      </div>
                      <Skeleton className="h-56 w-full rounded-lg" />
                    </div>
                    <div className="rounded-lg border bg-earth-50 p-4 space-y-3">
                      <div className="flex items-center gap-2">
                        <Skeleton className="h-4 w-4 rounded-full" />
                        <Skeleton className="h-4 w-32" />
                      </div>
                      <div className="flex items-center gap-2">
                        <Skeleton className="h-4 w-4 rounded-full" />
                        <Skeleton className="h-4 w-44" />
                      </div>
                      <div className="flex items-center gap-2">
                        <Skeleton className="h-4 w-4 rounded-full" />
                        <Skeleton className="h-4 w-28" />
                      </div>
                      <div className="border-t border-earth-200 pt-3 space-y-2">
                        <div className="flex justify-between">
                          <Skeleton className="h-4 w-16" />
                          <Skeleton className="h-4 w-24" />
                        </div>
                        <div className="flex justify-between">
                          <Skeleton className="h-4 w-16" />
                          <Skeleton className="h-4 w-40" />
                        </div>
                        <div className="flex justify-between">
                          <Skeleton className="h-4 w-16" />
                          <Skeleton className="h-4 w-12" />
                        </div>
                        <div className="flex justify-between">
                          <Skeleton className="h-4 w-12" />
                          <Skeleton className="h-4 w-20" />
                        </div>
                        <div className="flex justify-between">
                          <Skeleton className="h-4 w-20" />
                          <Skeleton className="h-4 w-20" />
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  (() => {
                    const fb = fullBookingCache[activeBookingId];
                    const balance = fb.total_price - fb.amount_paid;
                    return (
                      <div className="max-h-[70vh] overflow-y-auto space-y-4 pr-1">
                        <div className="flex items-center gap-2">
                          <Badge variant="secondary" className={STATUS_BADGE[fb.status]}>
                            {tDash(STATUS_LABEL_KEY[fb.status])}
                          </Badge>
                        </div>

                        {fb.payment_slip_url ? (
                          <div className="space-y-2">
                            <div className="flex items-center justify-between">
                              <h4 className="text-sm font-medium text-earth-800 flex items-center gap-1.5">
                                <CreditCard className="h-4 w-4" />
                                {tDash("paymentSlip")}
                              </h4>
                              {fb.easyslip_verified ? (
                                <Badge variant="secondary" className="bg-brand/5 text-brand">
                                  <ShieldCheck className="mr-1 h-3 w-3" />
                                  {tDash("paymentVerified")}
                                </Badge>
                              ) : (
                                <Badge variant="secondary" className="bg-amber-50 text-amber-700">
                                  <ShieldAlert className="mr-1 h-3 w-3" />
                                  {tDash("paymentPending")}
                                </Badge>
                              )}
                            </div>
                            <div className="rounded-lg border bg-earth-50 p-2">
                              <Image
                                src={fb.payment_slip_url}
                                alt={tDash("paymentSlip")}
                                width={400}
                                height={320}
                                className="mx-auto max-h-72 rounded-lg object-contain"
                                unoptimized
                              />
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2 rounded-lg border border-dashed border-earth-200 p-4 text-sm text-earth-600">
                            <ImageIcon className="h-5 w-5" />
                            {tDash("noSlip")}
                          </div>
                        )}

                        {/* Same panel as the bookings page, one slot lower than
                            the slip for the same reason. Keyed because both panes
                            stay mounted here: tapping back and opening another
                            booking only changes the prop, and without a fresh
                            instance the grid shows the previous guest's images
                            until the fetch effect runs. */}
                        <BookingAttachments key={activeBookingId} bookingId={activeBookingId} />

                        <div className="rounded-lg border bg-earth-50 p-4 space-y-2 text-sm">
                          <div className="flex items-center gap-2">
                            <User className="h-4 w-4 text-earth-600" />
                            <span className="font-medium text-earth-900">{fb.guest_name}</span>
                          </div>
                          {fb.guest_email && (
                            <div className="flex items-center gap-2">
                              <Mail className="h-4 w-4 text-earth-600" />
                              <span className="text-earth-700 break-all">{fb.guest_email}</span>
                            </div>
                          )}
                          <div className="flex items-center gap-2">
                            <Phone className="h-4 w-4 text-earth-600" />
                            <span className="text-earth-700">{fb.guest_phone}</span>
                          </div>
                          {fb.guest_province && (
                            <div className="flex items-center gap-2">
                              <MapPin className="h-4 w-4 text-earth-600" />
                              <span className="text-earth-700">{getProvinceLabel(fb.guest_province, locale)}</span>
                            </div>
                          )}
                          {fb.notes && (
                            <div className="flex items-start gap-2">
                              <StickyNote className="mt-0.5 h-4 w-4 shrink-0 text-earth-600" aria-hidden />
                              <span className="sr-only">{tDash("bookingNotes")}:</span>
                              <span className="whitespace-pre-wrap break-words text-earth-700">{fb.notes}</span>
                            </div>
                          )}

                          <div className="border-t border-earth-200 pt-2 mt-2 space-y-1">
                            <div className="flex justify-between">
                              <span className="text-earth-600">{tDash("room")}</span>
                              <span className="font-medium">
                                {fb.room_id ? roomMap[fb.room_id] || "—" : "—"}
                              </span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-earth-600">{tDash("dates")}</span>
                              <span>
                                {fmtDateStr(fb.check_in, "d MMM yyyy", locale)} → {fmtDateStr(fb.check_out, "d MMM yyyy", locale)}
                              </span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-earth-600">{tDash("guests")}</span>
                              <span>{fb.num_guests}</span>
                            </div>
                            {fb.selected_options && fb.selected_options.length > 0 && (
                              <div>
                                <span className="text-earth-600">{tDash("options")}</span>
                                <div className="mt-1 space-y-0.5">
                                  {fb.selected_options.map((o, i) => (
                                    <div key={i} className="flex justify-between text-xs">
                                      <span className="text-earth-700">{o.name}</span>
                                      <span className="font-medium text-brand">+฿{o.price.toLocaleString()}</span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                            {(fb.discount_amount ?? 0) > 0 && (
                              <>
                                <div className="flex justify-between text-sm">
                                  <span className="text-earth-600">{tDash("subtotal")}</span>
                                  <span className="font-medium text-earth-900">
                                    ฿{(fb.total_price + (fb.discount_amount ?? 0)).toLocaleString()}
                                  </span>
                                </div>
                                <div className="flex justify-between text-sm">
                                  <span className="text-brand">{tDash("promoDiscount")}</span>
                                  <span className="font-medium text-brand">
                                    −฿{(fb.discount_amount ?? 0).toLocaleString()}
                                  </span>
                                </div>
                              </>
                            )}
                            <div className="flex justify-between">
                              <span className="text-earth-600">{tDash("total")}</span>
                              <span className="font-bold text-brand">฿{fb.total_price.toLocaleString()}</span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-earth-600">{tDash("amountPaid")}</span>
                              <span className="font-medium text-earth-900">฿{fb.amount_paid.toLocaleString()}</span>
                            </div>
                            {balance > 0 && (
                              <div className="flex justify-between">
                                <span className="text-amber-800">
                                  {tDash("balanceDue", { amount: "" }).replace(/[:\s฿]+$/, "")}
                                </span>
                                <span className="font-medium text-amber-800">฿{balance.toLocaleString()}</span>
                              </div>
                            )}
                          </div>
                          <p className="text-xs text-earth-600 pt-1">ID: {fb.id}</p>
                        </div>
                      </div>
                    );
                  })()
                )}
              </div>
            </div>
          </div>

          {detailView === "list" && (
            <DialogFooter>
              {/* The visible, keyboard-reachable way to unblock (long-press stays as a shortcut). */}
              {detailDay?.isBlocked && (
                <Button
                  variant="outline"
                  onClick={() => {
                    setSelectedDates(new Set([detailDay.dateStr]));
                    setDetailDay(null);
                    setActionModalOpen(true);
                  }}
                >
                  {t("unblockDate")}
                </Button>
              )}
              <Button variant="outline" onClick={() => setDetailDay(null)}>
                {t("closeAction")}
              </Button>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>

    </div>
  );
}
