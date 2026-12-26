"use client";

import { Fragment, useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createClient } from "@/lib/supabase/client";
import { useTranslations, useLocale } from "next-intl";
import { CalendarDays, CheckCircle2, Loader2, Plus, Search, SearchX, SlidersHorizontal, X } from "lucide-react";
import { toast } from "sonner";
import type { BookingStatus } from "@/types/database";
import { cn } from "@/lib/utils";
import { fmtTHB } from "@/lib/format-currency";
import { fmtDateStr } from "@/lib/format-date";
import { logClientEvent } from "@/lib/history-log-client";
import { countAttachmentsByBooking } from "@/lib/booking-attachments";
import { cartActionTargets, cartMoney, groupIntoCarts, mergeById } from "@/lib/booking-carts";
import { slipStoragePath } from "@/lib/slip-path";
import { billingTodayStr } from "@/lib/billing-dates";
import { hostErrorKey } from "@/lib/host-error";
import {
  DEFAULT_FILTERS,
  PENDING_STATUSES,
  SEARCH_MIN_CHARS,
  activeFilterCount,
  applyBookingFilters,
  type BookingFilters,
  type BookingTab,
  type SourceFilter,
  type StatusFilter,
  type StayFilter,
} from "@/lib/booking-filters";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { StatusBadge } from "@/components/admin/status-badge";
import { PhotoViewer } from "@/components/booking/gallery-section";
import { ChangeQuickBookingDialog } from "@/components/dashboard/change-quick-booking-dialog";
import { AskDialog, CARD, FOCUS, INPUT, LABEL, PHONE_SCREEN, PILL_BUTTON, PRIMARY } from "@/components/dashboard/edit-panel";
import { QuickBookingDialog } from "@/components/dashboard/quick-booking-dialog";
import { ErrorView } from "@/components/error-view";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { BookingDetail } from "./booking-detail";
import { cartId, countShift, isHostEntered, rowBadge, stayText, type BookingRow, type DateChangeRequestRow, type DisplayBooking } from "./bookings";

const PAGE_SIZE = 20;

const DCR_COLUMNS = "id, booking_id, old_check_in, old_check_out, new_check_in, new_check_out, old_total_price, new_total_price, price_difference, status, requested_by, easyslip_verified, payment_slip_url, old_room_id, new_room_id";

type TabKey = "pending" | "confirmed";
/** A Pending/Confirmed tab's own server-paged list. */
interface TabList {
  rows: DisplayBooking[];
  paged: number;
  lastPageFull: boolean;
  loaded: boolean;
}
const EMPTY_TAB: TabList = { rows: [], paged: 0, lastPageFull: false, loaded: false };
const EMPTY_TAB_LISTS: Record<TabKey, TabList> = { pending: EMPTY_TAB, confirmed: EMPTY_TAB };

/** /api/host/booking-slips takes at most this many ids per request. */
const SLIP_IDS_PER_REQUEST = 100;

/**
 * Fresh signed URLs for slips, by booking or request id. The server signs them
 * (/api/host/booking-slips), after checking they are this host's: the browser
 * no longer has read access to the slips bucket.
 */
async function signSlips(key: "booking_ids" | "request_ids", ids: string[]): Promise<Record<string, string>> {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += SLIP_IDS_PER_REQUEST) chunks.push(ids.slice(i, i + SLIP_IDS_PER_REQUEST));

  const urls: Record<string, string> = {};
  await Promise.all(
    chunks.map(async (chunk) => {
      try {
        const res = await fetch("/api/host/booking-slips", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ [key]: chunk }),
        });
        if (res.ok) Object.assign(urls, ((await res.json()) as { urls: Record<string, string> }).urls);
      } catch {
        // This chunk goes without.
      }
    }),
  );
  return urls;
}

/** Swaps each row's stored slip path for a signed URL. On any failure the row keeps its stored value, as before. */
async function resolveSlipUrls(rows: BookingRow[]): Promise<BookingRow[]> {
  const urls = await signSlips("booking_ids", rows.filter((r) => slipStoragePath(r.payment_slip_url) !== null).map((r) => r.id));
  return rows.map((r) => ({ ...r, payment_slip_url: urls[r.id] ?? r.payment_slip_url }));
}

/** The same for date-change requests, but the stored value came from the guest's browser: only a signed URL is ever opened. */
async function resolveRequestSlips<T extends { id: string; payment_slip_url: string | null }>(requests: T[]): Promise<T[]> {
  const urls = await signSlips("request_ids", requests.filter((r) => r.payment_slip_url).map((r) => r.id));
  return requests.map((r) => ({ ...r, payment_slip_url: urls[r.id] ?? null }));
}

/**
 * Attachment counts for a page of bookings, in one round trip.
 *
 * Only counts — the signed URLs for the grid are minted when a detail dialog
 * opens, for that one booking. Prefetching them for 20 bookings would sign up
 * to 200 URLs nobody looks at.
 */
async function fetchAttachmentCounts(
  bookingIds: string[],
  supabase: ReturnType<typeof createClient>
): Promise<Record<string, number>> {
  if (bookingIds.length === 0) return {};
  const { data } = await supabase
    .from("booking_attachments")
    .select("booking_id")
    .in("booking_id", bookingIds);
  return countAttachmentsByBooking(data as { booking_id: string }[] | null);
}

/**
 * The rest of every cart a page touches. A page of 20 rows can stop part-way
 * through a cart, and a cart card adds up all of its houses, so a missing house
 * would show the host a short total.
 */
async function withCartSiblings(
  rows: BookingRow[],
  supabase: ReturnType<typeof createClient>
): Promise<BookingRow[]> {
  const groupIds = [...new Set(rows.flatMap((r) => (r.group_id ? [r.group_id] : [])))];
  if (groupIds.length === 0) return rows;
  const { data } = await supabase.from("bookings").select("*").in("group_id", groupIds);
  return mergeById(rows, (data as unknown as BookingRow[]) || []);
}

const TABS: [BookingTab, "pending" | "confirmedTab" | "allBookings"][] = [
  ["pending", "pending"],
  ["confirmed", "confirmedTab"],
  ["all", "allBookings"],
];

/** From lg the list and the open booking sit side by side; below it the open one takes the list's place. */
const SPLIT = "(min-width: 1024px)";
const isSplit = () => window.matchMedia(SPLIT).matches;
const onSplitChange = (changed: () => void) => {
  const media = window.matchMedia(SPLIT);
  media.addEventListener("change", changed);
  return () => media.removeEventListener("change", changed);
};

const FOCUS_INSET = "focus-visible:rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand";
/** The list and the open booking, side by side from lg. */
const COLUMNS = "lg:grid lg:grid-cols-[340px_minmax(0,1fr)] lg:items-start lg:gap-6 xl:grid-cols-[392px_minmax(0,1fr)]";

/** The question under a button in the open booking: nothing is written before its answer. */
type Question =
  | { kind: "confirm" | "cancel"; cart: DisplayBooking[]; house: DisplayBooking }
  | { kind: "complete"; houses: DisplayBooking[] }
  | { kind: "approve" | "reject"; request: DateChangeRequestRow };

export default function BookingsPage() {
  const t = useTranslations("dashboard");
  // "booking_com" → t("sourceBookingCom"): the platform a host-entered booking came from.
  const sourceLabel = (source: string) =>
    t(`source${source.split("_").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join("")}` as Parameters<typeof t>[0]);
  const th = useTranslations("hostErrors");
  const te = useTranslations("errorPage");
  const tc = useTranslations("common");
  const tn = useTranslations("dashboardNav");
  const locale = useLocale();
  // A route's refusal in Thai when it is one we know; otherwise the caller's message.
  const refusal = (data: { error?: unknown; message?: unknown } | null, fallback: string) => {
    const key = hostErrorKey(data);
    return key ? th(key) : fallback;
  };
  const [bookings, setBookings] = useState<DisplayBooking[]>([]);
  const [loading, setLoading] = useState(true);
  // A failed first read must not look like "no bookings".
  const [loadError, setLoadError] = useState(false);
  // Every card named the homestay; only worth it when the host has more than one.
  const [multiHomestay, setMultiHomestay] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  const [totalPendingCount, setTotalPendingCount] = useState(0);
  const [totalConfirmedCount, setTotalConfirmedCount] = useState(0);
  // Declared up here with the other list state: every fetcher below writes it.
  const [attachmentCounts, setAttachmentCounts] = useState<Record<string, number>>({});
  // Rows paged from the server, per list. Not the list's length: each page also
  // pulls in the rest of every cart it touches, and those are not part of paging.
  const [pagedCount, setPagedCount] = useState(0);
  const [pagedFilteredCount, setPagedFilteredCount] = useState(0);
  const split = useSyncExternalStore(onSplitChange, isSplit, () => false);
  // The booking the host opened, every house of it; a single booking is a cart of one. From lg the first one
  // of the list shows until they do.
  const [selected, setSelected] = useState<DisplayBooking[] | null>(null);
  // Runs once the next screen is there: opening, closing and answering each move the focus.
  const focusNext = useRef<(() => void) | null>(null);

  useEffect(() => {
    const focus = focusNext.current;
    focusNext.current = null;
    focus?.();
  });

  const openBooking = (cart: DisplayBooking[]) => {
    setSelected(cart);
    if (isSplit()) return;
    focusNext.current = () => {
      window.scrollTo(0, 0);
      document.getElementById("booking-heading")?.focus({ preventScroll: true });
    };
  };

  // Kept in step by the attachments panel itself, so adding or deleting one
  // updates the count in the list without refetching the page.
  const handleAttachmentCountChange = useCallback((bookingId: string, count: number) => {
    setAttachmentCounts((prev) => ({ ...prev, [bookingId]: count }));
  }, []);

  // Store lookup maps so loadMore can reuse them
  const homestayMapRef = useRef<Record<string, string>>({});
  const roomMapRef = useRef<Record<string, string>>({});
  const homestayIdsRef = useRef<string[]>([]);
  // fetchBookings also runs after a quick booking is created, and ?booking= is
  // still in the URL then — without this that booking would open again in place
  // of the one the host just made.
  const deepLinkHandledRef = useRef(false);
  // Only the newest fetchBookings writes the lists. In dev StrictMode runs the
  // mount effect twice; the slower run used to reset the tab the first one had
  // just opened from ?tab=, leaving its skeleton up for good.
  const fetchRunRef = useRef(0);

  const toDisplay = useCallback(
    (rows: BookingRow[]): DisplayBooking[] =>
      rows.map((b) => ({
        ...b,
        homestay_name: homestayMapRef.current[b.homestay_id] || "—",
        room_name: b.room_id ? roomMapRef.current[b.room_id] || "—" : "—",
      })),
    []
  );

  const [userId, setUserId] = useState<string | null>(null);
  const [hostName, setHostName] = useState<string | null>(null);
  const [hostPlanType, setHostPlanType] = useState<string | null>(null);
  const [quickBookingOpen, setQuickBookingOpen] = useState(false);
  const [changeTarget, setChangeTarget] = useState<DisplayBooking | null>(null);
  const [quickBookingRooms, setQuickBookingRooms] = useState<{ id: string; homestay_id: string; name: string; price_per_night: number; max_guests: number }[]>([]);
  const [firstHomestayId, setFirstHomestayId] = useState<string | null>(null);

  // Pending and Confirmed page their own status from the server. Filtering the All
  // tab's newest 20 hid older bookings that still needed the host.
  const [activeTab, setActiveTab] = useState<"all" | TabKey>("all");
  const [tabLists, setTabLists] = useState<Record<TabKey, TabList>>(EMPTY_TAB_LISTS);
  // Every waiting date-change request, by booking id.
  const [dateChangeRequests, setDateChangeRequests] = useState<Record<string, DateChangeRequestRow>>({});
  // Booking status behind every pending date-change request of this host, loaded or not.
  const [dcrBookingStatus, setDcrBookingStatus] = useState<Record<string, BookingStatus>>({});

  // Search and filters run on the server, within the open tab (src/lib/booking-filters.ts).
  // `filters.search` is the debounced copy of `searchInput`.
  const [searchInput, setSearchInput] = useState("");
  const [filters, setFilters] = useState<BookingFilters>(DEFAULT_FILTERS);
  const [filterView, setFilterView] = useState<"panel" | "sheet" | null>(null);
  // The button counts what its panel holds, so not the search.
  const filterCount = activeFilterCount({ ...filters, search: "" }, activeTab);
  // Sorting by check-in also needs the server list: the unfiltered ones are newest first.
  const filtersActive = activeFilterCount(filters, activeTab) > 0 || filters.sort !== "created";
  const showSearchHint =
    searchInput.trim().length > 0 && searchInput.trim().length < SEARCH_MIN_CHARS;
  const setFilter = <K extends keyof BookingFilters>(key: K, value: BookingFilters[K]) =>
    setFilters((prev) => ({ ...prev, [key]: value }));

  // The open tab's filtered list, and every tab's filtered total.
  const [filteredBookings, setFilteredBookings] = useState<DisplayBooking[]>([]);
  const [filteredLoaded, setFilteredLoaded] = useState(false);
  const [filteredCounts, setFilteredCounts] = useState<Record<BookingTab, number>>({ all: 0, pending: 0, confirmed: 0 });
  const [hasMoreFiltered, setHasMoreFiltered] = useState(false);
  // Drops a response that a newer filter change has overtaken.
  const filterRequestRef = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => setFilters((prev) => (prev.search === searchInput ? prev : { ...prev, search: searchInput })), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const loadTab = async (tab: TabKey, from = 0, dcrStatus = dcrBookingStatus) => {
    if (homestayIdsRef.current.length === 0) return;
    setLoadingMore(true);
    const supabase = createClient();
    const base = supabase.from("bookings").select("*").in("homestay_id", homestayIdsRef.current);
    const { data } = await (tab === "pending" ? base.in("status", PENDING_STATUSES) : base.eq("status", "confirmed"))
      .order("created_at", { ascending: false })
      .range(from, from + PAGE_SIZE - 1);
    const pageRows = (data as unknown as BookingRow[]) || [];

    // A date-change request can sit on a booking of any status: the first page brings those in.
    const dcrIds = tab === "pending" && from === 0
      ? Object.keys(dcrStatus).filter((id) => !PENDING_STATUSES.includes(dcrStatus[id]))
      : [];
    const { data: dcrRows } = dcrIds.length > 0
      ? await supabase.from("bookings").select("*").in("id", dcrIds)
      : { data: null };

    const rawRows = await withCartSiblings(mergeById(pageRows, (dcrRows as unknown as BookingRow[]) || []), supabase);
    const [rows, counts] = await Promise.all([
      resolveSlipUrls(rawRows),
      fetchAttachmentCounts(rawRows.map((b) => b.id), supabase),
    ]);
    setAttachmentCounts((prev) => ({ ...prev, ...counts }));
    const shown = toDisplay(rows);
    setTabLists((prev) => ({
      ...prev,
      [tab]: {
        rows: from === 0 ? shown : mergeById(prev[tab].rows, shown),
        paged: from + pageRows.length,
        lastPageFull: pageRows.length === PAGE_SIZE,
        loaded: true,
      },
    }));
    setLoadingMore(false);
  };

  const fetchBookings = async () => {
    const run = ++fetchRunRef.current;
    const supabase = createClient();
    // No user_id filter: RLS shows a login only its own host, or the one it is staff of (081),
    // so the host read need not wait for getUser().
    const [
      {
        data: { user },
      },
      { data: hostRow, error: hostError },
    ] = await Promise.all([
      supabase.auth.getUser(),
      supabase.from("hosts").select("id, name, plan_type").single(),
    ]);
    if (!user) return;
    setUserId(user.id);
    // PGRST116 is "no row": a new account, not a failed read.
    const readFailed = (e: { code?: string } | null) => !!e && e.code !== "PGRST116";
    if (readFailed(hostError)) {
      setLoadError(true);
      setLoading(false);
      return;
    }

    const host = hostRow as { id: string; name: string; plan_type: string } | null;
    if (!host) {
      setLoading(false);
      return;
    }
    setHostName(host.name);
    setHostPlanType(host.plan_type);

    // Get homestays for this host
    const { data: homestayRows, error: homestayError } = await supabase
      .from("homestays")
      .select("id, name")
      .eq("host_id", host.id);
    if (readFailed(homestayError)) {
      setLoadError(true);
      setLoading(false);
      return;
    }
    const homestays = (homestayRows as { id: string; name: string }[]) || [];
    setMultiHomestay(homestays.length > 1);
    if (homestays.length === 0) {
      setLoading(false);
      return;
    }

    const homestayIds = homestays.map((h) => h.id);
    const homestayMap = Object.fromEntries(homestays.map((h) => [h.id, h.name]));
    homestayIdsRef.current = homestayIds;
    homestayMapRef.current = homestayMap;

    // Parallel: rooms + counts + first page of bookings (all depend only on homestayIds)
    const [
      { data: roomRows },
      { count: total },
      { count: pendingCnt },
      { count: confirmedCnt },
      { data: bookingRows, error: bookingsError },
      dcrResult,
    ] = await Promise.all([
      supabase.from("rooms").select("id, homestay_id, name, price_per_night, max_guests").in("homestay_id", homestayIds),
      supabase.from("bookings").select("id", { count: "exact", head: true }).in("homestay_id", homestayIds),
      supabase.from("bookings").select("id", { count: "exact", head: true }).in("homestay_id", homestayIds).in("status", ["pending", "verified"]),
      supabase.from("bookings").select("id", { count: "exact", head: true }).in("homestay_id", homestayIds).eq("status", "confirmed"),
      supabase.from("bookings").select("*").in("homestay_id", homestayIds).order("created_at", { ascending: false }).range(0, PAGE_SIZE - 1),
      // Every pending date-change request of this host, not only those on the first page.
      supabase.from("date_change_requests").select(`${DCR_COLUMNS}, bookings!inner(homestay_id, status)`).in("bookings.homestay_id", homestayIds).eq("status", "pending"),
    ]);

    const typedRooms = (roomRows as { id: string; homestay_id: string; name: string; price_per_night: number; max_guests: number }[]) || [];
    const roomMap = Object.fromEntries(typedRooms.map((r) => [r.id, r.name]));
    roomMapRef.current = roomMap;
    setQuickBookingRooms(typedRooms);
    if (homestayIds.length > 0) setFirstHomestayId(homestayIds[0]);
    if (bookingsError) {
      setLoadError(true);
      setLoading(false);
      return;
    }

    setTotalCount(total || 0);
    setTotalPendingCount(pendingCnt || 0);
    setTotalConfirmedCount(confirmedCnt || 0);

    const pageRows = (bookingRows as unknown as BookingRow[]) || [];
    const rawRows = await withCartSiblings(pageRows, supabase);

    const bookingIds = rawRows.map((b) => b.id);
    const [rows, counts, requests] = await Promise.all([
      resolveSlipUrls(rawRows),
      fetchAttachmentCounts(bookingIds, supabase),
      dcrResult.data && resolveRequestSlips(dcrResult.data as unknown as (DateChangeRequestRow & { bookings: { status: BookingStatus } })[]),
    ]);
    if (run !== fetchRunRef.current) return;

    const displayed = toDisplay(rows);
    setBookings(displayed);
    setAttachmentCounts(counts);
    setPagedCount(pageRows.length);
    setHasMore(pageRows.length === PAGE_SIZE && pageRows.length < (total || 0));

    const statusMap: Record<string, BookingStatus> = {};
    if (requests) {
      const map: Record<string, DateChangeRequestRow> = {};
      for (const { bookings: joined, ...row } of requests) {
        map[row.booking_id] = {
          ...row,
          old_room_name: row.old_room_id ? roomMapRef.current[row.old_room_id] || null : null,
          new_room_name: row.new_room_id ? roomMapRef.current[row.new_room_id] || null : null,
        };
        statusMap[row.booking_id] = joined.status;
      }
      setDateChangeRequests(map);
    }
    setDcrBookingStatus(statusMap);

    setLoading(false);

    // A refetch (e.g. after a quick booking) refreshes the open tab too.
    setTabLists(EMPTY_TAB_LISTS);
    if (activeTab !== "all") void loadTab(activeTab, 0, statusMap);

    /**
     * ?booking=<id> opens that booking — the landing spot for the attachment
     * badge on /dashboard/checkins, which has no details of its own. Handled
     * here rather than in its own effect so the open happens after this
     * function's awaits, alongside every other setState it makes.
     *
     * Read off window.location rather than useSearchParams(): that hook forces
     * a <Suspense> boundary at build time, which is a lot of machinery for a
     * value read exactly once on mount.
     */
    if (deepLinkHandledRef.current) return;
    deepLinkHandledRef.current = true;
    const params = new URLSearchParams(window.location.search);
    // ?tab= opens a tab: the home page's "today's work" tiles land here.
    const wanted = params.get("booking");
    // Without one, open on Pending when something needs the host (same count as its tab).
    const needsAction =
      (pendingCnt || 0) + Object.values(statusMap).filter((st) => !PENDING_STATUSES.includes(st)).length;
    const wantedTab = params.get("tab") ?? (!wanted && needsAction > 0 ? "pending" : null);
    if (wantedTab === "pending" || wantedTab === "confirmed") {
      setActiveTab(wantedTab);
      void loadTab(wantedTab, 0, statusMap);
    }
    if (!wanted) return;

    const loaded = groupIntoCarts(displayed).find((cart) => cart.some((b) => b.id === wanted));
    // Older than the first page of 20: fetch it rather than paging forward until it appears.
    const cart = loaded ?? (await fetchCart(wanted));
    if (cart) openBooking(cart);
  };

  /** One booking, with the rest of its cart, as stored now. */
  const fetchCart = async (id: string): Promise<DisplayBooking[] | null> => {
    const supabase = createClient();
    const { data: single } = await supabase.from("bookings").select("*").eq("id", id).single();
    if (!single) return null;
    const cartRows = await withCartSiblings([single as unknown as BookingRow], supabase);
    const [rows, counts] = await Promise.all([
      resolveSlipUrls(cartRows),
      fetchAttachmentCounts(cartRows.map((b) => b.id), supabase),
    ]);
    setAttachmentCounts((prev) => ({ ...prev, ...counts }));
    return groupIntoCarts(toDisplay(rows))[0];
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async data fetch; setState calls occur after await boundaries
    fetchBookings();
  }, []);


  // Refetch the filtered list when the filters or the tab change (skips the run before bootstrap)
  const bootstrappedRef = useRef(false);
  useEffect(() => {
    if (loading) return;
    if (!bootstrappedRef.current) {
      bootstrappedRef.current = true;
      // If user already changed filters before bootstrap finished, apply now.
      if (filtersActive) fetchFilteredBookings(filters, activeTab);
      return;
    }
    fetchFilteredBookings(filters, activeTab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters, activeTab, loading]);

  /** The open tab's bookings under the filters, in the chosen order. */
  const filteredQuery = (supabase: ReturnType<typeof createClient>, f: BookingFilters, tab: BookingTab) => {
    let query = applyBookingFilters(
      supabase.from("bookings").select("*").in("homestay_id", homestayIdsRef.current),
      f, tab, billingTodayStr(), Object.keys(dcrBookingStatus),
    );
    if (f.sort === "check_in") query = query.order("check_in", { ascending: true });
    return query.order("created_at", { ascending: false });
  };

  const fetchFilteredBookings = async (f: BookingFilters, tab: BookingTab) => {
    if (homestayIdsRef.current.length === 0) return;
    const request = ++filterRequestRef.current;
    if (activeFilterCount(f, tab) === 0 && f.sort === "created") {
      setFilteredBookings([]);
      setFilteredLoaded(false);
      setFilteredCounts({ all: 0, pending: 0, confirmed: 0 });
      setPagedFilteredCount(0);
      setHasMoreFiltered(false);
      setLoadingMore(false);
      return;
    }
    setLoadingMore(true);
    const supabase = createClient();
    const countFor = (t: BookingTab) =>
      applyBookingFilters(
        supabase.from("bookings").select("id", { count: "exact", head: true }).in("homestay_id", homestayIdsRef.current),
        f, t, billingTodayStr(), Object.keys(dcrBookingStatus),
      );

    const [{ data }, allCount, pendingCount, confirmedCount] = await Promise.all([
      filteredQuery(supabase, f, tab).range(0, PAGE_SIZE - 1),
      countFor("all"),
      countFor("pending"),
      countFor("confirmed"),
    ]);
    if (request !== filterRequestRef.current) return;
    const counts = { all: allCount.count || 0, pending: pendingCount.count || 0, confirmed: confirmedCount.count || 0 };
    const count = counts[tab];

    const pageRows = (data as unknown as BookingRow[]) || [];
    const rows = await resolveSlipUrls(await withCartSiblings(pageRows, supabase));

    const bookingIds = rows.map((b) => b.id);
    const dcrResult = bookingIds.length > 0
      ? await supabase.from("date_change_requests").select("id, booking_id, old_check_in, old_check_out, new_check_in, new_check_out, old_total_price, new_total_price, price_difference, status, requested_by, easyslip_verified, payment_slip_url, old_room_id, new_room_id").in("booking_id", bookingIds).eq("status", "pending")
      : { data: null };

    // Merge, not replace: the unfiltered list stays mounted behind the filter,
    // and its badges are read from this same map.
    const [attachments, requests] = await Promise.all([
      fetchAttachmentCounts(bookingIds, supabase),
      dcrResult.data && resolveRequestSlips(dcrResult.data as unknown as DateChangeRequestRow[]),
    ]);
    if (request !== filterRequestRef.current) return;
    setAttachmentCounts((prev) => ({ ...prev, ...attachments }));

    setFilteredBookings(toDisplay(rows));
    setFilteredLoaded(true);
    // Beside the list, a booking the filters leave out gives way to the first one they found.
    setSelected((prev) => (prev && isSplit() && !prev.some((b) => rows.some((r) => r.id === b.id)) ? null : prev));
    setFilteredCounts(counts);
    setPagedFilteredCount(pageRows.length);
    setHasMoreFiltered(pageRows.length === PAGE_SIZE && pageRows.length < count);

    if (requests) {
      setDateChangeRequests((prev) => {
        const next = { ...prev };
        for (const row of requests) {
          next[row.booking_id] = {
            ...row,
            old_room_name: row.old_room_id ? roomMapRef.current[row.old_room_id] || null : null,
            new_room_name: row.new_room_id ? roomMapRef.current[row.new_room_id] || null : null,
          };
        }
        return next;
      });
    }

    setLoadingMore(false);
  };

  const loadMore = async () => {
    if (loadingMore) return;
    if (filtersActive ? !hasMoreFiltered : !hasMore) return;
    setLoadingMore(true);
    const supabase = createClient();
    const from = filtersActive ? pagedFilteredCount : pagedCount;
    const to = from + PAGE_SIZE - 1;
    const request = filterRequestRef.current;

    const { data: bookingRows } = await (filtersActive
      ? filteredQuery(supabase, filters, activeTab)
      : supabase.from("bookings").select("*").in("homestay_id", homestayIdsRef.current).order("created_at", { ascending: false })
    ).range(from, to);

    const pageRows = (bookingRows as unknown as BookingRow[]) || [];
    const rawRows = await withCartSiblings(pageRows, supabase);
    const counts = await fetchAttachmentCounts(rawRows.map((b) => b.id), supabase);

    const rows = await resolveSlipUrls(rawRows);
    // The filters changed while this page loaded: its rows belong to the old list.
    if (filtersActive && request !== filterRequestRef.current) return;
    // Merge: the earlier pages are still on screen and still need their badges.
    setAttachmentCounts((prev) => ({
      ...prev,
      ...counts,
    }));
    const newBookings = toDisplay(rows);
    const end = from + pageRows.length;
    // mergeById: a house pulled in with an earlier page's cart comes back on its own page too.
    if (filtersActive) {
      setFilteredBookings((prev) => mergeById(prev, newBookings));
      setPagedFilteredCount(end);
      setHasMoreFiltered(pageRows.length === PAGE_SIZE && end < filteredCounts[activeTab]);
    } else {
      setBookings((prev) => mergeById(prev, newBookings));
      setPagedCount(end);
      setHasMore(pageRows.length === PAGE_SIZE && end < totalCount);
    }
    setLoadingMore(false);
  };

  const getTabTotal = (tab: BookingTab) => {
    if (tab === "all") return totalCount;
    if (tab === "pending") return totalPendingCount;
    return totalConfirmedCount;
  };

  // The slip open in the viewer, and the button that opened it.
  const [slip, setSlip] = useState<{ url: string; button: string } | null>(null);
  // The question stays set while its dialog fades out, so the words do not vanish first.
  const [question, setQuestion] = useState<Question | null>(null);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const opener = useRef<HTMLElement | null>(null);

  /** Changes bookings wherever they are loaded: every list, and the open one. */
  const patchRows = (update: (rows: DisplayBooking[]) => DisplayBooking[]) => {
    setBookings(update);
    setFilteredBookings(update);
    setSelected((prev) => prev && update(prev));
    setTabLists((prev) => ({
      pending: { ...prev.pending, rows: update(prev.pending.rows) },
      confirmed: { ...prev.confirmed, rows: update(prev.confirmed.rows) },
    }));
  };

  // A booking on screen may come from any list (All, a filter, or a tab's own page), or from a link.
  const findLoaded = (id: string) =>
    [...(selected ?? []), ...bookings, ...filteredBookings, ...tabLists.pending.rows, ...tabLists.confirmed.rows].find((b) => b.id === id);

  // A cart is confirmed or cancelled as one (the API cascades to every room and
  // returns their ids), so apply the result to each of them, and to the tabs' totals.
  const applyStatus = (ids: string[], status: BookingStatus, cancelledBy: string | null = null) => {
    const shift = countShift(ids.flatMap((id) => findLoaded(id)?.status ?? []), status);
    setTotalPendingCount((n) => n + shift.pending);
    setTotalConfirmedCount((n) => n + shift.confirmed);
    setFilteredCounts((prev) => ({ ...prev, pending: prev.pending + shift.pending, confirmed: prev.confirmed + shift.confirmed }));
    // Bookings that left a tab's query move its next page up by as many.
    const left = { pending: Math.min(0, shift.pending), confirmed: Math.min(0, shift.confirmed) };
    setTabLists((prev) => ({
      pending: { ...prev.pending, paged: prev.pending.paged + left.pending },
      confirmed: { ...prev.confirmed, paged: prev.confirmed.paged + left.confirmed },
    }));
    if (activeTab !== "all") setPagedFilteredCount((n) => n + left[activeTab]);
    patchRows((rows) => rows.map((b) => (ids.includes(b.id) ? { ...b, status, cancelled_by: cancelledBy } : b)));
  };

  /** A move changes the house, the dates, the price and what was paid: read what is stored now. */
  const reloadCart = async (id: string) => {
    const fresh = await fetchCart(id);
    if (fresh) patchRows((rows) => rows.map((b) => fresh.find((f) => f.id === b.id) ?? b));
  };

  const dropRequests = (bookingIds: string[]) =>
    setDateChangeRequests((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => !bookingIds.includes(id))));

  /** Confirms or cancels through the route, which covers the whole cart and returns its ids. Null when refused: the host was told why. */
  const postStatus = async (house: DisplayBooking, body: { status: "confirmed" | "cancelled"; reason?: string }): Promise<string[] | null> => {
    try {
      const res = await fetch("/api/bookings/update-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ booking_id: house.id, ...body, locale }),
      });
      const data = await res.json();
      if (res.ok) return data.member_ids ?? [house.id];
      toast.error(refusal(data, t("errorUpdate")));
    } catch {
      toast.error(t("errorUpdate"));
    }
    return null;
  };

  /** Several houses when a cart's are completed together. */
  const completeStay = async (houses: DisplayBooking[]) => {
    const supabase = createClient();
    const ids = houses.map((b) => b.id);
    const { error } = await supabase
      .from("bookings")
      .update({ status: "completed", updated_by: hostName || userId } as never)
      .in("id", ids);
    if (error) {
      toast.error(t("errorUpdate"));
      console.error("Update booking error:", error);
      return false;
    }
    for (const house of houses) {
      logClientEvent({
        homestay_id: house.homestay_id,
        entity_type: "booking",
        entity_id: house.id,
        event_type: "CHECKOUT",
        data: { previous_status: house.status, new_status: "completed" },
      });
    }
    applyStatus(ids, "completed");
    return true;
  };

  const approveDateChange = async (dcr: DateChangeRequestRow) => {
    try {
      const res = await fetch("/api/bookings/change-dates/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ request_id: dcr.id }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.error === "DATES_UNAVAILABLE") {
          toast.error(t("dateChangeDatesUnavailable"));
        } else if (data.error === "DATES_BLOCKED") {
          toast.error(t("dateChangeDatesBlocked"));
        } else {
          toast.error(refusal(data, t("dateChangeApproveFailed")));
        }
        return false;
      }
    } catch {
      toast.error(t("dateChangeApproveFailed"));
      return false;
    }
    patchRows((rows) =>
      rows.map((b) => (b.id === dcr.booking_id ? { ...b, check_in: dcr.new_check_in, check_out: dcr.new_check_out, total_price: dcr.new_total_price } : b)),
    );
    dropRequests([dcr.booking_id]);
    logClientEvent({
      homestay_id: findLoaded(dcr.booking_id)?.homestay_id,
      entity_type: "booking",
      entity_id: dcr.booking_id,
      event_type: "BOOKING_DATE_CHANGE_APPROVED",
      data: { request_id: dcr.id },
    });
    void reloadCart(dcr.booking_id);
    return true;
  };

  const rejectDateChange = async (dcr: DateChangeRequestRow, why?: string) => {
    try {
      const res = await fetch("/api/bookings/change-dates/reject", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ request_id: dcr.id, reason: why }),
      });
      if (!res.ok) {
        toast.error(t("dateChangeRejectFailed"));
        return false;
      }
    } catch {
      toast.error(t("dateChangeRejectFailed"));
      return false;
    }
    dropRequests([dcr.booking_id]);
    logClientEvent({
      homestay_id: findLoaded(dcr.booking_id)?.homestay_id,
      entity_type: "booking",
      entity_id: dcr.booking_id,
      event_type: "BOOKING_DATE_CHANGE_REJECTED",
      data: { request_id: dcr.id, reason: why },
    });
    return true;
  };

  /** Goes ahead with the question's answer. What to tell the host, or null when it did not go through. */
  const carryOut = async (q: Question): Promise<string | null> => {
    const why = reason.trim() || undefined;
    switch (q.kind) {
      case "confirm": {
        const ids = await postStatus(q.house, { status: "confirmed" });
        if (!ids) return null;
        applyStatus(ids, "confirmed");
        return ids.length > 1 ? t("groupConfirmed", { count: ids.length }) : t("confirmBookingDone");
      }
      case "cancel": {
        const ids = await postStatus(q.house, { status: "cancelled", reason: why });
        if (!ids) return null;
        applyStatus(ids, "cancelled", hostName || "host");
        dropRequests(ids); // the route turned them down too
        return ids.length > 1 ? t("groupCancelled", { count: ids.length }) : t("cancelBookingDone");
      }
      case "complete":
        return (await completeStay(q.houses)) ? t("completeBookingDone") : null;
      case "approve":
        return (await approveDateChange(q.request)) ? t("dateChangeApproved") : null;
      case "reject":
        return (await rejectDateChange(q.request, why)) ? t("dateChangeRejected") : null;
    }
  };

  /** Phones: the list again, on the booking just left when it is still there. */
  const backToList = () => {
    const row = selected && `booking-${cartId(selected)}`;
    setSelected(null);
    focusNext.current = () => ((row && document.getElementById(row)) || document.getElementById("bookings-heading"))?.focus();
  };

  // Decided: phones go back to the list for the next one; beside the list the booking stays, with its new status.
  const goAhead = async () => {
    if (!question) return;
    setBusy(true);
    const done = await carryOut(question);
    setBusy(false);
    if (!done) return;
    setAsking(false);
    toast.success(done);
    if (isSplit()) focusNext.current = () => document.getElementById("booking-heading")?.focus({ preventScroll: true });
    else backToList();
  };

  // Host-entered bookings often have no guest email, so the host moves them, house by house (the route checks the same).
  const isChangeable = (b: DisplayBooking) =>
    isHostEntered(b) && b.status === "confirmed" && !b.checked_in_at && !dateChangeRequests[b.id];

  // Filter choices. Host-entered sources are the quick booking dialog's platforms.
  const sourceOptions: [SourceFilter, string][] = [
    ["all", t("filterAllSources")],
    ["web", t("sourceWeb")],
    ["quick", t("filterSourceQuick")],
    ["walk_in", t("sourceWalkIn")],
    ["booking_com", t("sourceBookingCom")],
    ["agoda", t("sourceAgoda")],
    ["airbnb", t("sourceAirbnb")],
    ["trip_com", t("sourceTripCom")],
    ["phone", t("sourcePhone")],
    ["other", t("sourceOther")],
  ];
  const statusOptions: [StatusFilter, string][] = [
    ["all", t("filterAllStatuses")],
    ["needs_action", t("pending")],
    ["quick_pending", t("quickPendingBadge")],
    ["pending", t("statusPending")],
    ["verified", t("statusVerified")],
    ["confirmed", t("statusConfirmed")],
    ["completed", t("statusCompleted")],
    ["cancelled", t("statusCancelled")],
    ["rejected", t("statusRejected")],
  ];
  const stayOptions: [StayFilter, string][] = [
    ["all", t("filterStayAll")],
    ["today", t("filterStayToday")],
    ["next7", t("filterStayNext7")],
    ["this_month", t("filterStayThisMonth")],
    ["custom", t("filterStayCustom")],
  ];
  const optionLabel = <V extends string>(options: [V, string][], value: V) => options.find(([v]) => v === value)?.[1] ?? value;
  // Pending also holds the date-change requests on bookings of other statuses.
  const pendingTabTotal =
    totalPendingCount + Object.keys(dateChangeRequests).filter((id) => dcrBookingStatus[id] && !PENDING_STATUSES.includes(dcrBookingStatus[id])).length;
  const tabTotal = (tab: BookingTab) => (filtersActive && filteredLoaded ? filteredCounts[tab] : tab === "pending" ? pendingTabTotal : getTabTotal(tab));
  const resultCount = tabTotal(activeTab);

  const filterChips: { key: string; label: string; clear: () => void }[] = [];
  if (filters.stay !== "all" && (filters.stay !== "custom" || filters.stayFrom || filters.stayTo))
    filterChips.push({
      key: "stay",
      label:
        filters.stay === "custom"
          ? `${filters.stayFrom ? fmtDateStr(filters.stayFrom, "d MMM", locale) : "…"} – ${filters.stayTo ? fmtDateStr(filters.stayTo, "d MMM", locale) : "…"}`
          : optionLabel(stayOptions, filters.stay),
      clear: () => setFilters((prev) => ({ ...prev, stay: "all", stayFrom: "", stayTo: "" })),
    });
  if (filters.roomId !== "all")
    filterChips.push({
      key: "room",
      label: quickBookingRooms.find((r) => r.id === filters.roomId)?.name ?? "—",
      clear: () => setFilter("roomId", "all"),
    });
  if (filters.source !== "all")
    filterChips.push({ key: "source", label: optionLabel(sourceOptions, filters.source), clear: () => setFilter("source", "all") });
  if (activeTab === "all" && filters.status !== "all")
    filterChips.push({ key: "status", label: optionLabel(statusOptions, filters.status), clear: () => setFilter("status", "all") });
  if (filters.sort !== "created")
    filterChips.push({ key: "sort", label: t("sortedByCheckIn"), clear: () => setFilter("sort", "created") });

  const focusFilters = () => document.getElementById("booking-filters")?.focus();

  const field = <V extends string>(key: "stay" | "roomId" | "source" | "status" | "sort", label: string, options: [V, string][]) => (
    <div>
      <label htmlFor={`bf-${key}`} className={LABEL}>{label}</label>
      <Select value={filters[key]} onValueChange={(v) => setFilter(key, v as BookingFilters[typeof key])}>
        <SelectTrigger id={`bf-${key}`} className="w-full rounded-lg bg-white data-[size=default]:h-11 lg:data-[size=default]:h-10">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map(([value, name]) => (
            <Fragment key={value}>
              {/* A line between "every other channel" and the single platforms. */}
              {value === "walk_in" && <SelectSeparator />}
              <SelectItem value={value}>{name}</SelectItem>
            </Fragment>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
  const dateField = (key: "stayFrom" | "stayTo", label: string, limit: { min?: string; max?: string }) => (
    <div>
      <label htmlFor={`bf-${key}`} className={LABEL}>{label}</label>
      <Input id={`bf-${key}`} type="date" value={filters[key]} {...limit} onChange={(e) => setFilter(key, e.target.value)} className={INPUT} />
    </div>
  );

  /** The filters, under the search from lg and in a bottom sheet below it. They apply as they are picked. */
  const filterPanel = (title: ReactNode) => (
    <>
      <div className="-mr-3 flex items-center justify-between">
        {title}
        <button
          type="button"
          aria-label={tc("close")}
          onClick={() => setFilterView(null)}
          className="grid h-11 w-11 cursor-pointer place-items-center rounded-full text-earth-700 hover:bg-earth-100 focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none"
        >
          <X className="h-[18px] w-[18px]" aria-hidden />
        </button>
      </div>
      <div className="grid gap-4">
        {field("stay", t("filterStayLabel"), stayOptions)}
        {filters.stay === "custom" && (
          <div className="grid grid-cols-2 gap-3">
            {dateField("stayFrom", t("filterStayFrom"), { max: filters.stayTo || undefined })}
            {dateField("stayTo", t("filterStayTo"), { min: filters.stayFrom || undefined })}
          </div>
        )}
        {quickBookingRooms.length > 1 &&
          field("roomId", t("filterHouseLabel"), [["all", t("filterAllHouses")], ...quickBookingRooms.map((room): [string, string] => [room.id, room.name])])}
        {field("source", t("filterSourceLabel"), sourceOptions)}
        {/* Pending and Confirmed already are a status. */}
        {activeTab === "all" && field("status", t("filterStatus"), statusOptions)}
        {field("sort", t("sortLabel"), [["created", t("sortCreated")], ["check_in", t("sortCheckIn")]])}
      </div>
      <div className="mt-5 grid grid-cols-2 gap-2">
        <Button
          variant="outline"
          disabled={filterCount === 0 && filters.sort === "created"}
          onClick={() => setFilters((prev) => ({ ...DEFAULT_FILTERS, search: prev.search }))}
          className={cn(PILL_BUTTON, "px-2.5")}
        >
          {t("clearFilters")}
        </Button>
        <Button onClick={() => setFilterView(null)} className={cn(PRIMARY, "px-2.5")}>{t("filtersShowResults", { count: resultCount })}</Button>
      </div>
    </>
  );

  // The open tab's list. A cart shows in a tab when any of its houses belongs there, and always whole.
  const rows = filtersActive ? filteredBookings : activeTab === "all" ? bookings : tabLists[activeTab].rows;
  const listLoading = filtersActive ? !filteredLoaded : activeTab !== "all" && !tabLists[activeTab].loaded;
  const listHasMore = filtersActive
    ? hasMoreFiltered
    : activeTab === "all"
      ? hasMore
      : tabLists[activeTab].lastPageFull && tabLists[activeTab].paged < getTabTotal(activeTab);
  const carts = groupIntoCarts(rows).filter((cart) =>
    cart.some(
      (b) => activeTab === "all" || b.status === activeTab || (activeTab === "pending" && (b.status === "verified" || dateChangeRequests[b.id])),
    ),
  );
  const shown = selected ?? (split && !listLoading ? (carts[0] ?? null) : null);
  const phoneOpen = !split && selected !== null;

  // Phone Back closes the slip first, then the booking with whatever is open over it.
  useBackToClose(phoneOpen, () => {
    if (!busy) setAsking(false);
    setChangeTarget(null);
    backToList();
  });
  const closeSlip = () => {
    if (!slip) return;
    setSlip(null);
    focusNext.current = () => document.getElementById(slip.button)?.focus();
  };
  useBackToClose(slip !== null, closeSlip);

  const ask = (next: Question) => {
    opener.current = document.activeElement as HTMLElement | null;
    setSelected(shown); // the one beside the list stays open once it is answered
    setReason("");
    setQuestion(next);
    setAsking(true);
  };
  const askStatus = (kind: "confirm" | "cancel") => {
    if (!shown) return;
    const { pending, confirmed } = cartActionTargets(shown, new Date());
    // The route covers every house of the cart, so one eligible house is enough.
    const house = pending ?? (kind === "cancel" ? confirmed : null);
    if (house) ask({ kind, cart: shown, house });
  };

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
      <div aria-hidden>
        <div className="flex items-center justify-between gap-3">
          <Skeleton className="h-7 w-24" />
          <Skeleton className="h-11 w-36 rounded-full lg:h-10" />
        </div>
        <div className={cn("mt-4 lg:mt-5", COLUMNS)}>
          <div className="space-y-3">
            <Skeleton className="h-11 rounded-full lg:h-9" />
            <Skeleton className="h-11 rounded-full lg:h-10" />
            <Skeleton className="h-[420px] rounded-[18px]" />
          </div>
          <Skeleton className="hidden h-[520px] rounded-[18px] lg:block" />
        </div>
      </div>
    );
  }

  const canRecord = firstHomestayId !== null && quickBookingRooms.length > 0;
  const today = billingTodayStr();
  const now = new Date();
  const shownId = shown && cartId(shown);

  const empty = (icon: ReactNode, title: string, more?: ReactNode) => (
    <div className={cn(CARD, "grid justify-items-center px-5 py-12 text-center [&>svg]:h-8 [&>svg]:w-8 [&>svg]:text-earth-600")}>
      {icon}
      <h2 className="mt-3 text-base font-semibold text-earth-900">{title}</h2>
      {more}
    </div>
  );
  const EMPTY_HINT = "mt-1 text-sm text-earth-700";

  const row = (cart: DisplayBooking[]) => {
    const booking = cart[0];
    const id = cartId(cart);
    const money = cartMoney(cart);
    const badge = rowBadge(cart, activeTab, cart.some((b) => !!dateChangeRequests[b.id]), now);
    const dropped = cart.every((b) => b.status === "cancelled" || b.status === "rejected");
    const sameDates = cart.every((b) => b.check_in === booking.check_in && b.check_out === booking.check_out);
    const chatImages = cart.reduce((n, b) => n + (attachmentCounts[b.id] ?? 0), 0);
    const more = [
      multiHomestay && booking.homestay_name,
      isHostEntered(booking) && sourceLabel(booking.booking_source!),
      chatImages > 0 && t("chatImageCount", { count: chatImages }),
    ].filter(Boolean).join(" · ");
    const owes = money.paid < money.total && cart.some((b) => b.status === "confirmed");
    return (
      <li key={id}>
        <button
          id={`booking-${id}`}
          type="button"
          aria-current={id === shownId || undefined}
          onClick={() => openBooking(cart)}
          className={cn(
            "grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 px-4 py-[11px] text-left text-sm transition-colors lg:py-2.5",
            id === shownId ? "bg-brand-50" : "hover:bg-earth-50",
            FOCUS_INSET,
          )}
        >
          <span className={cn("truncate", dropped ? "text-earth-600" : "font-medium text-earth-900")}>{booking.guest_name}</span>
          <span className={cn("text-right tabular-nums", dropped ? "text-earth-600" : "font-medium text-earth-900")}>{fmtTHB(money.total)}</span>
          <span className="flex min-w-0 text-xs text-earth-700">
            <span className="truncate">{cart.map((b) => b.room_name).join(", ")}</span>
            <span className="shrink-0 whitespace-pre tabular-nums">
              {" · "}
              {sameDates ? stayText(booking.check_in, booking.check_out, today, locale) : t("housesDatesDiffer", { count: cart.length })}
            </span>
          </span>
          {badge ? <StatusBadge status={badge.status} tone={badge.tone} label={t(badge.label)} className="justify-self-end" /> : <span />}
          {(owes || more) && (
            <span className="col-span-2 text-xs text-earth-600 tabular-nums">
              {owes && <span className="font-medium text-amber-800">{t("owesAmount", { amount: fmtTHB(money.total - money.paid) })}</span>}
              {owes && more && " · "}
              {more}
            </span>
          )}
        </button>
      </li>
    );
  };

  const list = listLoading ? (
    <Skeleton className="h-[420px] rounded-[18px]" />
  ) : carts.length === 0 ? (
    filtersActive ? (
      empty(
        <SearchX aria-hidden />,
        t("noFilterResults"),
        <Button
          variant="outline"
          onClick={() => {
            setSearchInput("");
            setFilters(DEFAULT_FILTERS);
            focusNext.current = focusFilters;
          }}
          className={cn(PILL_BUTTON, "mt-4")}
        >
          {t("clearFilters")}
        </Button>,
      )
    ) : activeTab === "pending" ? (
      empty(<CheckCircle2 aria-hidden />, t("noNeedsAction"), <p className={EMPTY_HINT}>{t("noNeedsActionHint")}</p>)
    ) : (
      empty(<CalendarDays aria-hidden />, t("noBookings"))
    )
  ) : (
    <>
      <ul className={cn(CARD, "divide-y divide-earth-100")}>{carts.map(row)}</ul>
      {listHasMore && (
        <div className="grid justify-items-center gap-2 py-4">
          <p className="text-xs text-earth-600 tabular-nums">
            {t("showingCount", {
              count: filtersActive ? pagedFilteredCount : activeTab === "all" ? pagedCount : tabLists[activeTab].paged,
              total: filtersActive ? filteredCounts[activeTab] : getTabTotal(activeTab),
            })}
          </p>
          <Button
            variant="outline"
            onClick={filtersActive || activeTab === "all" ? loadMore : () => loadTab(activeTab, tabLists[activeTab].paged)}
            disabled={loadingMore}
            className={PILL_BUTTON}
          >
            {loadingMore && <Loader2 className="animate-spin" aria-hidden />}
            {t(loadingMore ? "loadingMore" : "loadMore")}
          </Button>
        </div>
      )}
    </>
  );

  // Without a booking beside it, the list's own controls keep their width.
  const alone = !shown && !listLoading;
  const controls = alone && "lg:max-w-[392px]";

  const reasonField = (placeholder: string, hint?: string) => (
    <div>
      <label htmlFor="decision-reason" className={LABEL}>
        {t("reasonLabel")} <span className="font-normal text-earth-600">{t("optional")}</span>
      </label>
      <Textarea id="decision-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={placeholder} className="min-h-[88px] rounded-lg bg-white" />
      {hint && <p className="mt-1.5 text-xs text-earth-600">{hint}</p>}
    </div>
  );

  /** The words of each question. Only the last button of a dialog writes anything. */
  const wording = (q: Question) => {
    switch (q.kind) {
      case "confirm":
        return {
          title: t("confirmBookingTitle", { guest: q.cart[0].guest_name }),
          description: (
            <>
              <span className="mt-2 mb-3 flex items-baseline justify-between gap-3 rounded-xl border border-earth-200 px-4 py-3">
                {t("confirmBookingAmount")}
                <b className="text-xl font-semibold text-earth-900 tabular-nums">{fmtTHB(cartMoney(q.cart).paid)}</b>
              </span>
              <span className="block text-pretty">{t("confirmBookingEffects")}</span>
              {hostPlanType === "commission" && <span className="mt-1.5 block text-pretty text-amber-800">{t("confirmBookingCommission")}</span>}
            </>
          ),
          stay: t("confirmBookingKeep"),
          go: t("confirmBookingButton"),
          tone: "go" as const,
        };
      case "cancel": {
        const houses = q.cart.filter((b) => b.status !== "cancelled" && b.status !== "rejected").length;
        return {
          title: t("cancelConfirmTitle", { guest: q.cart[0].guest_name }),
          description: houses > 1 ? t("groupCancelNote", { count: houses }) : t("cancelConfirmDesc"),
          note: hostPlanType === "commission" && q.house.status === "confirmed" && t("cancelCommissionNotice"),
          children: reasonField(t("cancelReasonPlaceholder"), q.house.guest_email ? t("cancelReasonHint") : undefined),
          stay: t("cancelKeep"),
          go: t("cancelConfirmButton"),
          tone: "delete" as const,
        };
      }
      case "complete":
        return {
          title: t("completeConfirmTitle"),
          description: t("completeConfirmDesc", { guest: q.houses[0].guest_name }),
          stay: t("goBack"),
          go: t("completeConfirmButton"),
          tone: "go" as const,
        };
      case "approve":
        return {
          title: t("dateChangeApproveTitle"),
          description: t("dateChangeApproveDesc", { dates: stayText(q.request.new_check_in, q.request.new_check_out, today, locale) }),
          stay: t("dateChangeApproveKeep"),
          go: t("dateChangeApprove"),
          tone: "go" as const,
        };
      case "reject":
        return {
          title: t("dateChangeRejectTitle"),
          description: t("dateChangeRejectDesc", { dates: stayText(q.request.old_check_in, q.request.old_check_out, today, locale) }),
          children: reasonField(t("dateChangeRejectReasonPlaceholder")),
          stay: t("goBack"),
          go: t("dateChangeReject"),
          tone: "delete" as const,
        };
    }
  };

  return (
    <div className={cn(phoneOpen && cn(PHONE_SCREEN, "-mx-4 bg-white px-4 sm:-mx-6 sm:px-6"))}>
      <div className={cn("flex items-center justify-between gap-3", phoneOpen && "hidden")}>
        <h1 id="bookings-heading" tabIndex={-1} className="text-xl leading-[1.35] font-bold text-earth-900 outline-none">{tn("bookings")}</h1>
        {canRecord && (
          <Button onClick={() => setQuickBookingOpen(true)} className={cn(PRIMARY, "shrink-0 has-[>svg]:px-[18px]")}>
            <Plus aria-hidden />
            {t("quickBooking")}
          </Button>
        )}
      </div>

      {totalCount === 0 && bookings.length === 0 && !shown ? (
        <div className="mt-4 lg:mt-5">
          {empty(
            <CalendarDays aria-hidden />,
            t("noBookingsYet"),
            <p className={EMPTY_HINT}>
              {t("noBookingsYetHint")}
              {canRecord && <><br />{t("noBookingsYetRecord")}</>}
            </p>,
          )}
        </div>
      ) : (
        <Tabs
          value={activeTab}
          onValueChange={(v) => {
            const tab = v as BookingTab;
            setActiveTab(tab);
            setSelected(null);
            if (tab !== "all") void loadTab(tab); // fresh each visit: slips arrive while the page is open
          }}
          className={cn("block", phoneOpen ? "flex flex-1 flex-col gap-0" : "mt-4 lg:mt-5", !alone && COLUMNS)}
        >
          <div className={cn("min-w-0", phoneOpen && "hidden")}>
            <TabsList aria-label={t("bookingTabs")} className={cn("w-full rounded-full bg-earth-100 p-0.5 group-data-[orientation=horizontal]/tabs:h-auto", controls)}>
              {TABS.map(([tab, label]) => (
                <TabsTrigger
                  key={tab}
                  value={tab}
                  className="h-10 gap-1 rounded-full border-0 px-1.5 text-earth-600 after:hidden hover:text-earth-800 focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none data-[state=active]:bg-white data-[state=active]:text-earth-900 lg:h-8"
                >
                  {t(label)}
                  <span className="font-normal tabular-nums">{tabTotal(tab)}</span>
                </TabsTrigger>
              ))}
            </TabsList>

            <Popover open={filterView === "panel"} onOpenChange={(open) => setFilterView(!open ? null : isSplit() ? "panel" : "sheet")}>
              <PopoverAnchor asChild>
                <div className={cn("mt-3 flex gap-2", controls)}>
                  <div className="relative min-w-0 flex-1">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-earth-600" aria-hidden />
                    <Input
                      id="booking-search"
                      type="search"
                      aria-label={t("searchLabel")}
                      placeholder={t("searchGuestPlaceholder")}
                      value={searchInput}
                      onChange={(e) => setSearchInput(e.target.value)}
                      aria-describedby={showSearchHint ? "booking-search-hint" : undefined}
                      className={cn(INPUT, "rounded-full pl-[38px] text-ellipsis")}
                    />
                  </div>
                  <PopoverTrigger asChild>
                    <Button
                      id="booking-filters"
                      variant="outline"
                      className={cn(PILL_BUTTON, "has-[>svg]:px-3.5", filterCount > 0 && "border-brand bg-brand-50 text-brand hover:bg-brand-50 hover:text-brand")}
                    >
                      <SlidersHorizontal aria-hidden />
                      {t("filtersButton")}
                      {filterCount > 0 && <span className="tabular-nums">{filterCount}</span>}
                    </Button>
                  </PopoverTrigger>
                </div>
              </PopoverAnchor>
              <PopoverContent
                align="start"
                sideOffset={8}
                aria-labelledby="booking-filters-title"
                className="max-h-(--radix-popover-content-available-height) w-(--radix-popover-trigger-width) overflow-y-auto rounded-[18px] border-earth-200 bg-white px-5 pt-2 pb-5 shadow-[0_10px_30px_#0000002e]"
              >
                {filterPanel(<h2 id="booking-filters-title" className="text-base font-semibold text-earth-900">{t("filtersButton")}</h2>)}
              </PopoverContent>
            </Popover>
            <Sheet open={filterView === "sheet"} onOpenChange={(open) => !open && setFilterView(null)}>
              <SheetContent
                side="bottom"
                showCloseButton={false}
                aria-describedby={undefined}
                onCloseAutoFocus={(e) => {
                  e.preventDefault();
                  focusFilters();
                }}
                className="block max-h-[85dvh] overflow-y-auto rounded-t-[18px] bg-white px-4 pt-2 pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
              >
                {filterPanel(<SheetTitle className="text-base text-earth-900">{t("filtersButton")}</SheetTitle>)}
              </SheetContent>
            </Sheet>

            {showSearchHint && <p id="booking-search-hint" className="mt-3 ml-3.5 text-xs text-earth-600">{t("searchMinCharsHint")}</p>}
            {filtersActive && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <p role="status" className="mr-1 text-sm font-medium text-earth-900 tabular-nums">{filteredLoaded && t("filterResultCount", { count: resultCount })}</p>
                {filterChips.map((chip) => (
                  <button
                    key={chip.key}
                    type="button"
                    aria-label={t("removeFilter", { name: chip.label })}
                    onClick={() => {
                      chip.clear();
                      focusNext.current = focusFilters;
                    }}
                    className={cn(
                      "inline-flex min-h-10 max-w-full cursor-pointer items-center gap-1.5 rounded-[20px] border border-earth-300 bg-white px-3 py-1 text-left text-sm leading-[1.35] text-earth-800 hover:border-earth-500 hover:bg-earth-50",
                      FOCUS,
                    )}
                  >
                    {chip.label}
                    <X className="h-3.5 w-3.5 shrink-0 text-earth-600" aria-hidden />
                  </button>
                ))}
              </div>
            )}

            {TABS.map(([tab]) => (
              <TabsContent key={tab} value={tab} className="mt-3">
                {tab === activeTab && list}
              </TabsContent>
            ))}
          </div>

          {shown ? (
            <BookingDetail
              key={shownId}
              cart={shown}
              requests={dateChangeRequests}
              multiHomestay={multiHomestay}
              busy={busy}
              sourceLabel={sourceLabel}
              isChangeable={isChangeable}
              onBack={backToList}
              onSlip={(url, button) => setSlip({ url, button })}
              onConfirm={() => askStatus("confirm")}
              onCancel={() => askStatus("cancel")}
              onComplete={(houses) => ask({ kind: "complete", houses })}
              onApprove={(request) => ask({ kind: "approve", request })}
              onReject={(request) => ask({ kind: "reject", request })}
              onMove={(house) => {
                setSelected(shown);
                setChangeTarget(house);
              }}
              onAttachmentCount={handleAttachmentCountChange}
            />
          ) : (
            listLoading && <Skeleton className="hidden h-[520px] rounded-[18px] lg:block" />
          )}
        </Tabs>
      )}

      {firstHomestayId && (
        <QuickBookingDialog
          open={quickBookingOpen}
          onOpenChange={setQuickBookingOpen}
          homestayId={firstHomestayId}
          rooms={quickBookingRooms}
          onSuccess={() => fetchBookings()}
        />
      )}

      {changeTarget && (
        <ChangeQuickBookingDialog
          key={changeTarget.id}
          booking={changeTarget}
          rooms={quickBookingRooms.filter((r) => r.homestay_id === changeTarget.homestay_id)}
          open
          onOpenChange={(open) => {
            if (!open) setChangeTarget(null);
          }}
          onSuccess={() => {
            void reloadCart(changeTarget.id);
            fetchBookings();
          }}
        />
      )}

      {shown && (
        <PhotoViewer
          images={slip ? [slip.url] : []}
          index={slip ? 0 : null}
          onIndexChange={closeSlip}
          title={t("paymentSlip")}
          description={shown[0].guest_name}
          photoAlt={() => t("paymentSlip")}
        />
      )}

      {question && (
        <AskDialog
          open={asking}
          busy={busy}
          onStay={() => {
            setAsking(false);
            focusNext.current = () => opener.current?.focus();
          }}
          onGo={goAhead}
          {...wording(question)}
        />
      )}
    </div>
  );
}
