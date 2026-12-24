"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import Image from "next/image";
import { compressImage, PHOTO_OPTIONS } from "@/lib/compress-image";
import { format, parse } from "date-fns";
import { th as thLocale } from "date-fns/locale";
import { createClient } from "@/lib/supabase/client";
import { useTranslations, useLocale } from "next-intl";
import {
  BedDouble,
  Plus,
  Trash2,
  Upload,
  X,
  Loader2,
  Save,
  Pencil,
  Users,
  ImageIcon,
  CalendarDays,
  CalendarRange,
  ListPlus,
  Copy,
  AlertTriangle,
} from "lucide-react";
import type { RoomSeasonalPrice, RoomSpecialPrice, RoomOption, RoomGuestPricing } from "@/types/database";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { RichTextEditor } from "@/components/ui/rich-text-editor";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { toast } from "sonner";
import { logClientEvent } from "@/lib/history-log-client";
import { refreshGuestPages } from "@/lib/refresh-guest-pages";
import { composeTierLabel } from "@/lib/guest-pricing";
import { billingTodayStr } from "@/lib/billing-dates";
import { isLinkedRowError, roomDeleteVerdict } from "@/lib/room-delete";
import { getPriceRange } from "@/lib/calculate-price";
import { formatSpecialPriceRule } from "@/lib/special-price-label";
import { parseRoomPrice, unaddedSections, type RoomSubForm } from "@/lib/room-form";
import { useUnsavedChangesGuard } from "@/hooks/use-unsaved-changes-guard";
import { ErrorView } from "@/components/error-view";

interface RoomData {
  id: string;
  homestay_id: string;
  name: string;
  description: string | null;
  price_per_night: number;
  max_guests: number;
  quantity: number;
  images: string[];
  is_active: boolean;
}

interface SeasonFormData {
  id?: string;
  name: string;
  start_date: string;
  end_date: string;
  price_per_night: string;
}

interface SpecialFormData {
  id?: string;
  name: string;
  rule_type: "weekday" | "date";
  weekdays: number[];
  dates: string[];
  start_date: string;
  end_date: string;
  /** Added on top of the seasonal (or base) price, not a replacement price. */
  surcharge: string;
}

interface OptionFormData {
  id?: string;
  name: string;
  price: string;
  pricing_type: 'per_night' | 'per_time';
}

interface TierFormData {
  id?: string;
  adults: string;
  children: string;
  detail: string;
  surcharge: string;
  useDefaultPrice: boolean;
}

// The per-room pricing/service sections a host can copy onto other rooms.
type CopySection = "tiers" | "options" | "seasons" | "specials";

const COPY_TABLE: Record<CopySection, string> = {
  tiers: "room_guest_pricing",
  options: "room_options",
  seasons: "room_seasonal_prices",
  specials: "room_special_prices",
};

const COPY_TITLE_KEY: Record<CopySection, string> = {
  tiers: "copyTitleTiers",
  options: "copyTitleOptions",
  seasons: "copyTitleSeasons",
  specials: "copyTitleSpecials",
};

/** 0=Sunday … 6=Saturday, matching JS Date.getDay(). Rendered Monday-first. */
const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

/** Indexed by getDay(), so index 0 is Sunday even though the UI renders Monday-first. */
const WEEKDAY_SHORT: Record<"th" | "en", string[]> = {
  th: ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"],
  en: ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"],
};

const WEEKDAY_PRESETS = [
  { key: "specialPresetWeekend", days: [6, 0] },
  { key: "specialPresetSaturday", days: [6] },
  { key: "specialPresetSunday", days: [0] },
] as const;

const EMPTY_SPECIAL_FORM: SpecialFormData = {
  name: "",
  rule_type: "weekday",
  weekdays: [],
  dates: [],
  start_date: "",
  end_date: "",
  surcharge: "",
};

export default function RoomsPage() {
  const t = useTranslations("dashboardRooms");
  const tc = useTranslations("common");
  const te = useTranslations("errorPage");
  const locale = useLocale();
  const [rooms, setRooms] = useState<RoomData[]>([]);
  const [homestayId, setHomestayId] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [hostName, setHostName] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState<RoomData | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Form state
  const [roomName, setRoomName] = useState("");
  const [roomDesc, setRoomDesc] = useState("");
  const [roomPrice, setRoomPrice] = useState("");
  const [roomMaxGuests, setRoomMaxGuests] = useState("2");
  const [roomQuantity, setRoomQuantity] = useState("1");
  const [roomImages, setRoomImages] = useState<string[]>([]);

  // Seasonal pricing state
  const [seasonalPrices, setSeasonalPrices] = useState<Record<string, RoomSeasonalPrice[]>>({});
  const [seasonForm, setSeasonForm] = useState<SeasonFormData>({ name: "", start_date: "", end_date: "", price_per_night: "" });
  const [editingSeason, setEditingSeason] = useState<RoomSeasonalPrice | null>(null);
  const [savingSeason, setSavingSeason] = useState(false);
  const [pendingSeasons, setPendingSeasons] = useState<Omit<RoomSeasonalPrice, "id" | "room_id" | "created_at" | "created_by" | "updated_at" | "updated_by">[]>([]);

  // Special date pricing state (weekday + specific-date rules)
  const [specialPrices, setSpecialPrices] = useState<Record<string, RoomSpecialPrice[]>>({});
  const [specialForm, setSpecialForm] = useState<SpecialFormData>(EMPTY_SPECIAL_FORM);
  const [editingSpecial, setEditingSpecial] = useState<RoomSpecialPrice | null>(null);
  const [savingSpecial, setSavingSpecial] = useState(false);
  const [pendingSpecials, setPendingSpecials] = useState<Omit<RoomSpecialPrice, "id" | "room_id" | "created_at" | "created_by" | "updated_at" | "updated_by">[]>([]);

  // Room options state
  const [roomOptions, setRoomOptions] = useState<Record<string, RoomOption[]>>({});
  const [optionForm, setOptionForm] = useState<OptionFormData>({ name: "", price: "", pricing_type: "per_night" });
  const [editingOption, setEditingOption] = useState<RoomOption | null>(null);
  const [savingOption, setSavingOption] = useState(false);
  const [pendingOptions, setPendingOptions] = useState<Omit<RoomOption, "id" | "room_id" | "created_at" | "created_by" | "updated_at" | "updated_by">[]>([]);

  // Guest pricing (composition tiers) state
  const [guestTiers, setGuestTiers] = useState<Record<string, RoomGuestPricing[]>>({});
  const [tierForm, setTierForm] = useState<TierFormData>({ adults: "2", children: "0", detail: "", surcharge: "", useDefaultPrice: false });
  const [editingTier, setEditingTier] = useState<RoomGuestPricing | null>(null);
  const [savingTier, setSavingTier] = useState(false);
  const [pendingTiers, setPendingTiers] = useState<Omit<RoomGuestPricing, "id" | "room_id" | "created_at" | "created_by" | "updated_at" | "updated_by">[]>([]);

  const [priceError, setPriceError] = useState(false);
  // Sub-forms holding input never added with their own "เพิ่ม": Save would drop it.
  const [unadded, setUnadded] = useState<RoomSubForm[]>([]);
  const priceInputRef = useRef<HTMLInputElement>(null);

  // Unsaved edits in the house dialog. Seasons/options/tiers/specials of an existing
  // house save on their own; image removal too, so images keep their own baseline.
  const dialogSnapshot = JSON.stringify([
    roomName, roomDesc, roomPrice, roomMaxGuests, roomQuantity,
    pendingSeasons, pendingSpecials, pendingOptions, pendingTiers,
    seasonForm, specialForm, optionForm, tierForm,
  ]);
  const [dialogBaseline, setDialogBaseline] = useState<string | null>(null);
  const [savedImages, setSavedImages] = useState<string[]>([]);
  // Baseline taken on the first render with the dialog open (React's "adjust state on change" pattern).
  if (dialogOpen && dialogBaseline === null) {
    setDialogBaseline(dialogSnapshot);
    setSavedImages(roomImages);
  }
  if (!dialogOpen && dialogBaseline !== null) setDialogBaseline(null);
  const dialogDirty =
    dialogBaseline !== null &&
    (dialogSnapshot !== dialogBaseline || JSON.stringify(roomImages) !== JSON.stringify(savedImages));
  const [discardOpen, setDiscardOpen] = useState(false);
  // Reload/close and browser Back; the modal already blocks in-app links.
  const leaveGuard = useUnsavedChangesGuard(dialogDirty);

  const requestCloseDialog = () => {
    if (dialogDirty && !saving) setDiscardOpen(true);
    else setDialogOpen(false);
  };

  // Copy-to-other-rooms state (null section = dialog closed)
  const [copySection, setCopySection] = useState<CopySection | null>(null);
  const [copyTargets, setCopyTargets] = useState<Set<string>>(new Set());
  const [copying, setCopying] = useState(false);

  // Format date with Thai BE year when locale is Thai
  const fmtDate = (dateStr: string) => {
    const d = parse(dateStr, "yyyy-MM-dd", new Date());
    if (locale === "th") {
      const formatted = format(d, "d MMM", { locale: thLocale });
      const beYear = d.getFullYear() + 543;
      return `${formatted} ${beYear}`;
    }
    return format(d, "d MMM yyyy");
  };

  // Confirm delete dialog state
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmMessage, setConfirmMessage] = useState("");
  const confirmCallbackRef = useRef<(() => void) | null>(null);
  // Set when the house still has bookings to honour: the dialog explains instead of deleting.
  const [deleteBlocked, setDeleteBlocked] = useState(false);

  const showConfirm = (message: string, onConfirm: () => void) => {
    setDeleteBlocked(false);
    setConfirmMessage(message);
    confirmCallbackRef.current = onConfirm;
    setConfirmOpen(true);
  };

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    const supabase = createClient();
    // No user_id filter: RLS shows a login only its own host, or the one it is staff of (081),
    // so the host read need not wait for getUser().
    const [
      {
        data: { user },
      },
      { data: hostRow, error: hostError },
    ] = await Promise.all([supabase.auth.getUser(), supabase.from("hosts").select("id, name").maybeSingle()]);
    if (!user) return;
    setUserId(user.id);

    if (hostError) { setLoadError(true); setLoading(false); return; }

    const host = hostRow as { id: string; name: string } | null;
    if (!host) {
      setLoading(false);
      return;
    }
    setHostName(host.name);

    const { data: homestayRow, error: homestayError } = await supabase
      .from("homestays")
      .select("id")
      .eq("host_id", host.id)
      .limit(1)
      .maybeSingle();
    if (homestayError) { setLoadError(true); setLoading(false); return; }

    const homestay = homestayRow as { id: string } | null;
    if (!homestay) {
      setLoading(false);
      return;
    }

    setHomestayId(homestay.id);

    // Fetch rooms with seasonal + special prices + options + guest pricing in one joined query
    const { data: roomRows, error: roomsError } = await supabase
      .from("rooms")
      .select("*, room_seasonal_prices(*), room_special_prices(*), room_options(*), room_guest_pricing(*)")
      .eq("homestay_id", homestay.id)
      .order("created_at", { ascending: true });
    if (roomsError) { setLoadError(true); setLoading(false); return; }

    if (roomRows) {
      const roomsWithJoins = roomRows as unknown as (RoomData & { room_seasonal_prices: RoomSeasonalPrice[]; room_special_prices: RoomSpecialPrice[]; room_options: RoomOption[]; room_guest_pricing: RoomGuestPricing[] })[];
      setRooms(roomsWithJoins.map(({ room_seasonal_prices: _, room_special_prices: _sp, room_options: _o, room_guest_pricing: _g, ...room }) => room as unknown as RoomData));

      const grouped: Record<string, RoomSeasonalPrice[]> = {};
      const specialGrouped: Record<string, RoomSpecialPrice[]> = {};
      const optGrouped: Record<string, RoomOption[]> = {};
      const tierGrouped: Record<string, RoomGuestPricing[]> = {};
      for (const r of roomsWithJoins) {
        if (r.room_seasonal_prices?.length) {
          grouped[r.id] = r.room_seasonal_prices;
        }
        if (r.room_special_prices?.length) {
          specialGrouped[r.id] = r.room_special_prices.sort((a, b) => a.sort_order - b.sort_order);
        }
        if (r.room_options?.length) {
          optGrouped[r.id] = r.room_options.sort((a, b) => a.sort_order - b.sort_order);
        }
        if (r.room_guest_pricing?.length) {
          tierGrouped[r.id] = r.room_guest_pricing.sort((a, b) => a.sort_order - b.sort_order);
        }
      }
      setSeasonalPrices(grouped);
      setSpecialPrices(specialGrouped);
      setRoomOptions(optGrouped);
      setGuestTiers(tierGrouped);
    }
    setLoading(false);
  };

  const reloadAfterSave = () => {
    refreshGuestPages();
    return fetchData();
  };

  const resetForm = () => {
    setRoomName("");
    setRoomDesc("");
    setRoomPrice("");
    setRoomMaxGuests("2");
    setRoomQuantity("1");
    setRoomImages([]);
    setPriceError(false);
    setUnadded([]);
    setEditingRoom(null);
    setPendingSeasons([]);
    setPendingSpecials([]);
    setPendingOptions([]);
    setPendingTiers([]);
    resetSeasonForm();
    resetSpecialForm();
    resetOptionForm();
    resetTierForm();
  };

  const openCreateDialog = () => {
    resetForm();
    setDialogOpen(true);
  };

  const openEditDialog = (room: RoomData) => {
    setEditingRoom(room);
    setRoomName(room.name);
    setRoomDesc(room.description || "");
    setRoomPrice(room.price_per_night.toString());
    setRoomMaxGuests(room.max_guests.toString());
    setRoomQuantity(room.quantity.toString());
    setRoomImages(room.images || []);
    setPriceError(false);
    setUnadded([]);
    setDialogOpen(true);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || !homestayId) return;

    // Check if already at limit
    if (roomImages.length >= 15) {
      toast.error(t("errorImageLimitReached"));
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    // Calculate remaining slots
    const remainingSlots = 15 - roomImages.length;
    const filesToUpload = Array.from(files).slice(0, remainingSlots);

    // Show warning if trying to upload more than allowed
    if (files.length > remainingSlots) {
      toast.error(t("errorImageLimit"));
    }

    setUploading(true);
    const supabase = createClient();

    try {
      let uploadedCount = 0;
      for (const file of filesToUpload) {
        const compressed = await compressImage(file, PHOTO_OPTIONS);
        const ext = compressed.name.split(".").pop();
        const path = `${homestayId}/rooms/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

        const { error } = await supabase.storage
          .from("homestay-photos")
          .upload(path, compressed);

        if (error) {
          console.error("Upload error:", error);
          toast.error(t("errorUpload"));
          continue;
        }

        const {
          data: { publicUrl },
        } = supabase.storage.from("homestay-photos").getPublicUrl(path);

        setRoomImages((prev) => [...prev, publicUrl]);
        uploadedCount++;
      }
      if (uploadedCount > 0) {
        toast.success(t("uploadSuccess"));
      }
    } catch {
      toast.error(t("errorUpload"));
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const removeImage = (index: number) => {
    showConfirm(tc("confirmRemoveImage"), async () => {
      const prevImages = roomImages;
      const next = prevImages.filter((_, i) => i !== index);
      setRoomImages(next);

      // When editing an existing room, persist immediately so the change is not
      // lost if the dialog is closed before "Save Room" — consistent with how
      // seasons/options/tiers delete in this dialog. For a new room (no row yet)
      // it stays staged and is saved on create.
      if (!editingRoom) return;
      try {
        const supabase = createClient();
        const { error } = await supabase
          .from("rooms")
          .update({ images: next, updated_by: hostName || userId } as never)
          .eq("id", editingRoom.id);
        if (error) {
          toast.error(t("errorSave"));
          console.error("Remove room image error:", error);
          setRoomImages(prevImages); // revert on failure
          return;
        }
        setRooms((prev) =>
          prev.map((r) => (r.id === editingRoom.id ? { ...r, images: next } : r))
        );
        setSavedImages(next); // already written: not an unsaved edit
      } catch {
        toast.error(t("errorSave"));
        setRoomImages(prevImages); // revert on failure
      }
    });
  };

  const handleSaveRoom = async () => {
    if (!homestayId) return;
    if (!roomName.trim()) {
      toast.error(t("errorName"));
      return;
    }
    const price = parseRoomPrice(roomPrice);
    if (price === null) {
      setPriceError(true);
      priceInputRef.current?.focus();
      return;
    }
    const pending = unaddedSections({
      tier: tierForm,
      option: optionForm,
      season: seasonForm,
      special: specialForm,
      editing: { tier: !!editingTier, option: !!editingOption, season: !!editingSeason, special: !!editingSpecial },
    });
    setUnadded(pending);
    if (pending.length > 0) {
      document.getElementById(`room-section-${pending[0]}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }

    setSaving(true);
    try {
      const supabase = createClient();
      const payload = {
        homestay_id: homestayId,
        name: roomName.trim(),
        description: roomDesc.trim() || null,
        price_per_night: price,
        max_guests: parseInt(roomMaxGuests) || 2,
        quantity: parseInt(roomQuantity) || 1,
        images: roomImages,
      };

      if (editingRoom) {
        const { error } = await supabase
          .from("rooms")
          .update({ ...payload, updated_by: hostName || userId } as never)
          .eq("id", editingRoom.id);
        if (error) {
          toast.error(t("errorSave"));
          console.error("Update room error:", error);
          return;
        }
        logClientEvent({ homestay_id: homestayId, entity_type: "room", entity_id: editingRoom.id, event_type: "ROOM_UPDATED", data: { name: payload.name, price_per_night: payload.price_per_night } });
        toast.success(t("updated"));
      } else {
        const { data: newRoom, error } = await supabase
          .from("rooms")
          .insert({ ...payload, created_by: hostName || userId } as never)
          .select("id")
          .single();
        if (error || !newRoom) {
          toast.error(t("errorSave"));
          console.error("Insert room error:", error);
          return;
        }

        // Save pending seasonal prices for the new room
        if (pendingSeasons.length > 0) {
          const seasonPayloads = pendingSeasons.map((s) => ({
            room_id: (newRoom as { id: string }).id,
            name: s.name,
            start_date: s.start_date,
            end_date: s.end_date,
            price_per_night: s.price_per_night,
            created_by: hostName || userId,
          }));
          const { error: seasonError } = await supabase
            .from("room_seasonal_prices")
            .insert(seasonPayloads as never);
          if (seasonError) {
            console.error("Insert seasons error:", seasonError);
          }
        }

        // Save pending special date prices for the new room
        if (pendingSpecials.length > 0) {
          const specialPayloads = pendingSpecials.map((s, idx) => ({
            room_id: (newRoom as { id: string }).id,
            name: s.name,
            rule_type: s.rule_type,
            weekdays: s.weekdays,
            dates: s.dates,
            start_date: s.start_date,
            end_date: s.end_date,
            surcharge: s.surcharge,
            sort_order: idx,
            created_by: hostName || userId,
          }));
          const { error: specialError } = await supabase
            .from("room_special_prices")
            .insert(specialPayloads as never);
          if (specialError) {
            console.error("Insert special prices error:", specialError);
          }
        }

        // Save pending options for the new room
        if (pendingOptions.length > 0) {
          const optionPayloads = pendingOptions.map((o, idx) => ({
            room_id: (newRoom as { id: string }).id,
            name: o.name,
            price: o.price,
            pricing_type: o.pricing_type,
            sort_order: idx,
            created_by: hostName || userId,
          }));
          const { error: optionError } = await supabase
            .from("room_options")
            .insert(optionPayloads as never);
          if (optionError) {
            console.error("Insert options error:", optionError);
          }
        }

        // Save pending guest pricing tiers for the new room
        if (pendingTiers.length > 0) {
          const tierPayloads = pendingTiers.map((tier, idx) => ({
            room_id: (newRoom as { id: string }).id,
            adults: tier.adults,
            children: tier.children,
            detail: tier.detail,
            surcharge: tier.surcharge,
            sort_order: idx,
            created_by: hostName || userId,
          }));
          const { error: tierError } = await supabase
            .from("room_guest_pricing")
            .insert(tierPayloads as never);
          if (tierError) {
            console.error("Insert guest pricing error:", tierError);
          }
        }

        logClientEvent({ homestay_id: homestayId, entity_type: "room", entity_id: (newRoom as { id: string }).id, event_type: "ROOM_CREATED", data: { name: payload.name, price_per_night: payload.price_per_night } });
        toast.success(t("created"));
      }

      setDialogOpen(false);
      resetForm();
      await reloadAfterSave();
    } catch {
      toast.error(t("errorSave"));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (roomId: string, isActive: boolean) => {
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from("rooms")
        .update({ is_active: isActive, updated_by: hostName || userId } as never)
        .eq("id", roomId);
      if (error) {
        toast.error(t("errorToggle"));
        console.error("Toggle room error:", error);
        return;
      }
      setRooms((prev) =>
        prev.map((r) => (r.id === roomId ? { ...r, is_active: isActive } : r))
      );
      refreshGuestPages();
      toast.success(isActive ? t("activated") : t("deactivated"));
    } catch {
      toast.error(t("errorToggle"));
    }
  };

  const handleDeleteRoom = async (roomId: string) => {
    // Bookings keep their row but lose the house (ON DELETE SET NULL), so count them first.
    const supabase = createClient();
    const [unfinished, all] = await Promise.all([
      supabase.from("bookings").select("id", { count: "exact", head: true }).eq("room_id", roomId)
        .in("status", ["pending", "verified", "confirmed"]).gte("check_out", billingTodayStr()),
      supabase.from("bookings").select("id", { count: "exact", head: true }).eq("room_id", roomId),
    ]);
    if (unfinished.error || all.error) {
      toast.error(t("errorDelete"));
      return;
    }
    const verdict = roomDeleteVerdict({ unfinished: unfinished.count ?? 0, total: all.count ?? 0 });
    if (!verdict.allowed) {
      setDeleteBlocked(true);
      setConfirmMessage(t("deleteBlockedDesc", { count: verdict.unfinished }));
      confirmCallbackRef.current = null;
      setConfirmOpen(true);
      return;
    }
    const pastNote = verdict.past > 0 ? ` ${t("deletePastBookings", { count: verdict.past })}` : "";
    showConfirm(t("confirmDelete") + pastNote, async () => {
      try {
        const { error } = await supabase.from("rooms").delete().eq("id", roomId);
        if (error) {
          toast.error(isLinkedRowError(error) ? t("errorDeleteLinked") : t("errorDelete"));
          console.error("Delete room error:", error);
          return;
        }
        logClientEvent({ homestay_id: homestayId, entity_type: "room", entity_id: roomId, event_type: "ROOM_DELETED", data: {} });
        refreshGuestPages();
        setRooms((prev) => prev.filter((r) => r.id !== roomId));
        toast.success(t("deleted"));
      } catch {
        toast.error(t("errorDelete"));
      }
    });
  };

  // --- Seasonal pricing handlers ---
  const resetSeasonForm = () => {
    setSeasonForm({ name: "", start_date: "", end_date: "", price_per_night: "" });
    setEditingSeason(null);
  };

  const startEditSeason = (season: RoomSeasonalPrice) => {
    setEditingSeason(season);
    setSeasonForm({
      id: season.id,
      name: season.name,
      start_date: season.start_date,
      end_date: season.end_date,
      price_per_night: season.price_per_night.toString(),
    });
  };

  const handleSaveSeason = async () => {
    if (!seasonForm.name.trim()) { toast.error(t("errorSeasonName")); return; }
    if (!seasonForm.start_date || !seasonForm.end_date || seasonForm.end_date < seasonForm.start_date) {
      toast.error(t("errorSeasonDates")); return;
    }
    const price = parseInt(seasonForm.price_per_night);
    if (!price || price <= 0) { toast.error(t("errorSeasonPrice")); return; }

    // For new rooms — store pending seasons locally
    if (!editingRoom) {
      const hasOverlap = pendingSeasons.some((s) =>
        seasonForm.start_date <= s.end_date && seasonForm.end_date >= s.start_date
      );
      if (hasOverlap) { toast.error(t("errorOverlap")); return; }

      setPendingSeasons((prev) => [
        ...prev,
        {
          name: seasonForm.name.trim(),
          start_date: seasonForm.start_date,
          end_date: seasonForm.end_date,
          price_per_night: price,
        },
      ]);
      toast.success(t("seasonCreated"));
      resetSeasonForm();
      return;
    }

    // For existing rooms — save to DB
    const existing = seasonalPrices[editingRoom.id] || [];
    const hasOverlap = existing.some((s) => {
      if (editingSeason && s.id === editingSeason.id) return false;
      return seasonForm.start_date <= s.end_date && seasonForm.end_date >= s.start_date;
    });
    if (hasOverlap) { toast.error(t("errorOverlap")); return; }

    setSavingSeason(true);
    try {
      const supabase = createClient();
      const payload = {
        room_id: editingRoom.id,
        name: seasonForm.name.trim(),
        start_date: seasonForm.start_date,
        end_date: seasonForm.end_date,
        price_per_night: price,
      };

      if (editingSeason) {
        const { error } = await supabase
          .from("room_seasonal_prices")
          .update({ ...payload, updated_by: hostName || userId } as never)
          .eq("id", editingSeason.id);
        if (error) { toast.error(t("errorSeasonSave")); console.error(error); return; }
        logClientEvent({ homestay_id: homestayId, entity_type: "room", entity_id: editingRoom.id, event_type: "PRICE_UPDATED", data: { season_id: editingSeason.id, name: payload.name, price_per_night: payload.price_per_night, start_date: payload.start_date, end_date: payload.end_date } });
        toast.success(t("seasonUpdated"));
      } else {
        const { error } = await supabase
          .from("room_seasonal_prices")
          .insert({ ...payload, created_by: hostName || userId } as never);
        if (error) { toast.error(t("errorSeasonSave")); console.error(error); return; }
        logClientEvent({ homestay_id: homestayId, entity_type: "room", entity_id: editingRoom.id, event_type: "PRICE_UPDATED", data: { action: "created", name: payload.name, price_per_night: payload.price_per_night, start_date: payload.start_date, end_date: payload.end_date } });
        toast.success(t("seasonCreated"));
      }

      resetSeasonForm();
      await reloadAfterSave();
    } catch {
      toast.error(t("errorSeasonSave"));
    } finally {
      setSavingSeason(false);
    }
  };

  const handleDeleteSeason = (seasonId: string) => {
    showConfirm(t("confirmDeleteSeason"), async () => {
      try {
        const supabase = createClient();
        const { error } = await supabase.from("room_seasonal_prices").delete().eq("id", seasonId);
        if (error) { toast.error(t("errorSeasonDelete")); console.error(error); return; }
        toast.success(t("seasonDeleted"));
        await reloadAfterSave();
      } catch {
        toast.error(t("errorSeasonDelete"));
      }
    });
  };

  // --- Special date pricing handlers ---
  const resetSpecialForm = () => {
    setSpecialForm(EMPTY_SPECIAL_FORM);
    setEditingSpecial(null);
  };

  const startEditSpecial = (special: RoomSpecialPrice) => {
    setEditingSpecial(special);
    setSpecialForm({
      id: special.id,
      name: special.name,
      rule_type: special.rule_type,
      weekdays: special.weekdays ?? [],
      dates: special.dates ?? [],
      start_date: special.start_date ?? "",
      end_date: special.end_date ?? "",
      surcharge: special.surcharge.toString(),
    });
  };

  const toggleSpecialWeekday = (day: number) => {
    setSpecialForm((f) => ({
      ...f,
      weekdays: f.weekdays.includes(day)
        ? f.weekdays.filter((d) => d !== day)
        : [...f.weekdays, day],
    }));
  };

  const toggleSpecialDate = (dateStr: string) => {
    setSpecialForm((f) => ({
      ...f,
      dates: f.dates.includes(dateStr)
        ? f.dates.filter((d) => d !== dateStr)
        : [...f.dates, dateStr].sort(),
    }));
  };

  const handleSaveSpecial = async () => {
    if (!specialForm.name.trim()) { toast.error(t("errorSpecialName")); return; }
    if (specialForm.rule_type === "weekday" && specialForm.weekdays.length === 0) {
      toast.error(t("errorSpecialWeekdays")); return;
    }
    if (specialForm.rule_type === "date" && specialForm.dates.length === 0) {
      toast.error(t("errorSpecialDates")); return;
    }
    if (
      specialForm.rule_type === "weekday" &&
      specialForm.start_date && specialForm.end_date &&
      specialForm.end_date < specialForm.start_date
    ) {
      toast.error(t("errorSpecialWindow")); return;
    }
    const surcharge = parseInt(specialForm.surcharge);
    if (!surcharge || surcharge <= 0) { toast.error(t("errorSpecialPrice")); return; }

    // Weekday rules keep no dates and vice versa, so a host switching rule type
    // mid-edit can't leave a stale payload behind that still matches nights.
    const isWeekday = specialForm.rule_type === "weekday";
    const rule = {
      name: specialForm.name.trim(),
      rule_type: specialForm.rule_type,
      weekdays: isWeekday ? specialForm.weekdays : [],
      dates: isWeekday ? [] : specialForm.dates,
      start_date: isWeekday && specialForm.start_date ? specialForm.start_date : null,
      end_date: isWeekday && specialForm.end_date ? specialForm.end_date : null,
      surcharge,
    };

    // For new rooms — stage locally until the room row exists.
    // Overlapping rules are legitimate here (precedence resolves them), so unlike
    // seasons there is no overlap check.
    if (!editingRoom) {
      setPendingSpecials((prev) => [...prev, { ...rule, is_active: true, sort_order: prev.length }]);
      toast.success(t("specialCreated"));
      resetSpecialForm();
      return;
    }

    setSavingSpecial(true);
    try {
      const supabase = createClient();

      if (editingSpecial) {
        const { error } = await supabase
          .from("room_special_prices")
          .update({ ...rule, room_id: editingRoom.id, updated_by: hostName || userId } as never)
          .eq("id", editingSpecial.id);
        if (error) { toast.error(t("errorSpecialSave")); console.error(error); return; }
        logClientEvent({ homestay_id: homestayId, entity_type: "room", entity_id: editingRoom.id, event_type: "PRICE_UPDATED", data: { special_id: editingSpecial.id, name: rule.name, surcharge: rule.surcharge, rule_type: rule.rule_type } });
        toast.success(t("specialUpdated"));
      } else {
        // One house at a time. Rolling a rule out to the rest is the shared
        // "copy to other houses" flow, same as seasonal pricing.
        const { error } = await supabase
          .from("room_special_prices")
          .insert({
            ...rule,
            room_id: editingRoom.id,
            sort_order: (specialPrices[editingRoom.id] || []).length,
            created_by: hostName || userId,
          } as never);
        if (error) { toast.error(t("errorSpecialSave")); console.error(error); return; }
        logClientEvent({ homestay_id: homestayId, entity_type: "room", entity_id: editingRoom.id, event_type: "PRICE_UPDATED", data: { action: "created", name: rule.name, surcharge: rule.surcharge, rule_type: rule.rule_type } });
        toast.success(t("specialCreated"));
      }

      resetSpecialForm();
      await reloadAfterSave();
    } catch {
      toast.error(t("errorSpecialSave"));
    } finally {
      setSavingSpecial(false);
    }
  };

  const handleDeleteSpecial = (specialId: string) => {
    showConfirm(t("confirmDeleteSpecial"), async () => {
      try {
        const supabase = createClient();
        const { error } = await supabase.from("room_special_prices").delete().eq("id", specialId);
        if (error) { toast.error(t("errorSpecialDelete")); console.error(error); return; }
        toast.success(t("specialDeleted"));
        await reloadAfterSave();
      } catch {
        toast.error(t("errorSpecialDelete"));
      }
    });
  };

  // --- Room options handlers ---
  const resetOptionForm = () => {
    setOptionForm({ name: "", price: "", pricing_type: "per_night" });
    setEditingOption(null);
  };

  const startEditOption = (option: RoomOption) => {
    setEditingOption(option);
    setOptionForm({ id: option.id, name: option.name, price: option.price.toString(), pricing_type: option.pricing_type });
  };

  const handleSaveOption = async () => {
    if (!optionForm.name.trim()) { toast.error(t("errorOptionName")); return; }
    const price = parseInt(optionForm.price);
    if (isNaN(price) || price < 0) { toast.error(t("errorOptionPrice")); return; }

    // For new rooms — store pending options locally
    if (!editingRoom) {
      setPendingOptions((prev) => [
        ...prev,
        { name: optionForm.name.trim(), price, pricing_type: optionForm.pricing_type, sort_order: prev.length, is_active: true },
      ]);
      toast.success(t("optionCreated"));
      resetOptionForm();
      return;
    }

    // For existing rooms — save to DB
    setSavingOption(true);
    try {
      const supabase = createClient();
      const payload = {
        room_id: editingRoom.id,
        name: optionForm.name.trim(),
        price,
        pricing_type: optionForm.pricing_type,
        sort_order: (roomOptions[editingRoom.id] || []).length,
      };

      if (editingOption) {
        const { error } = await supabase
          .from("room_options")
          .update({ ...payload, updated_by: hostName || userId } as never)
          .eq("id", editingOption.id);
        if (error) { toast.error(t("errorOptionSave")); console.error(error); return; }
        toast.success(t("optionUpdated"));
      } else {
        const { error } = await supabase
          .from("room_options")
          .insert({ ...payload, created_by: hostName || userId } as never);
        if (error) { toast.error(t("errorOptionSave")); console.error(error); return; }
        toast.success(t("optionCreated"));
      }

      resetOptionForm();
      await reloadAfterSave();
    } catch {
      toast.error(t("errorOptionSave"));
    } finally {
      setSavingOption(false);
    }
  };

  const handleDeleteOption = (optionId: string) => {
    showConfirm(t("confirmDeleteOption"), async () => {
      try {
        const supabase = createClient();
        const { error } = await supabase.from("room_options").delete().eq("id", optionId);
        if (error) { toast.error(t("errorOptionDelete")); console.error(error); return; }
        toast.success(t("optionDeleted"));
        await reloadAfterSave();
      } catch {
        toast.error(t("errorOptionDelete"));
      }
    });
  };

  // --- Guest pricing (composition tiers) handlers ---
  const resetTierForm = () => {
    setTierForm({ adults: "2", children: "0", detail: "", surcharge: "", useDefaultPrice: false });
    setEditingTier(null);
  };

  const startEditTier = (tier: RoomGuestPricing) => {
    setEditingTier(tier);
    setTierForm({ id: tier.id, adults: tier.adults.toString(), children: tier.children.toString(), detail: tier.detail || "", surcharge: tier.surcharge.toString(), useDefaultPrice: tier.surcharge === 0 });
  };

  const handleSaveTier = async () => {
    const adults = parseInt(tierForm.adults);
    if (isNaN(adults) || adults < 1) { toast.error(t("errorTierAdults")); return; }
    const children = isNaN(parseInt(tierForm.children)) ? 0 : parseInt(tierForm.children);
    if (children < 0) { toast.error(t("errorTierChildren")); return; }
    // "Use default price" means this composition charges the room's base price (no surcharge).
    let surcharge = 0;
    if (!tierForm.useDefaultPrice) {
      surcharge = parseInt(tierForm.surcharge);
      if (isNaN(surcharge) || surcharge < 0) { toast.error(t("errorTierSurcharge")); return; }
    }
    const detail = tierForm.detail.trim() || null;

    // For new rooms — store pending tiers locally
    if (!editingRoom) {
      setPendingTiers((prev) => [
        ...prev,
        { adults, children, detail, surcharge, sort_order: prev.length, is_active: true },
      ]);
      toast.success(t("tierCreated"));
      resetTierForm();
      return;
    }

    // For existing rooms — save to DB
    setSavingTier(true);
    try {
      const supabase = createClient();
      const payload = {
        room_id: editingRoom.id,
        adults,
        children,
        detail,
        surcharge,
        sort_order: editingTier ? editingTier.sort_order : (guestTiers[editingRoom.id] || []).length,
      };

      if (editingTier) {
        const { error } = await supabase
          .from("room_guest_pricing")
          .update({ ...payload, updated_by: hostName || userId } as never)
          .eq("id", editingTier.id);
        if (error) { toast.error(t("errorTierSave")); console.error(error); return; }
        toast.success(t("tierUpdated"));
      } else {
        const { error } = await supabase
          .from("room_guest_pricing")
          .insert({ ...payload, created_by: hostName || userId } as never);
        if (error) { toast.error(t("errorTierSave")); console.error(error); return; }
        toast.success(t("tierCreated"));
      }

      resetTierForm();
      await reloadAfterSave();
    } catch {
      toast.error(t("errorTierSave"));
    } finally {
      setSavingTier(false);
    }
  };

  const handleDeleteTier = (tierId: string) => {
    showConfirm(t("confirmDeleteTier"), async () => {
      try {
        const supabase = createClient();
        const { error } = await supabase.from("room_guest_pricing").delete().eq("id", tierId);
        if (error) { toast.error(t("errorTierDelete")); console.error(error); return; }
        toast.success(t("tierDeleted"));
        await reloadAfterSave();
      } catch {
        toast.error(t("errorTierDelete"));
      }
    });
  };

  // --- Copy a section to other rooms ---
  const sectionRows = (section: CopySection, roomId: string) => {
    if (section === "tiers") return guestTiers[roomId] || [];
    if (section === "options") return roomOptions[roomId] || [];
    if (section === "specials") return specialPrices[roomId] || [];
    return seasonalPrices[roomId] || [];
  };

  // Build the insert payload for one target room: drop id/room_id/audit columns,
  // re-index sort_order, and stamp the new owner.
  const copyPayload = (section: CopySection, targetRoomId: string): Record<string, unknown>[] => {
    if (!editingRoom) return [];
    const created_by = hostName || userId;
    if (section === "tiers") {
      return (guestTiers[editingRoom.id] || []).map((tier, idx) => ({
        room_id: targetRoomId,
        adults: tier.adults,
        children: tier.children,
        detail: tier.detail,
        surcharge: tier.surcharge,
        sort_order: idx,
        is_active: tier.is_active,
        created_by,
      }));
    }
    if (section === "options") {
      return (roomOptions[editingRoom.id] || []).map((option, idx) => ({
        room_id: targetRoomId,
        name: option.name,
        price: option.price,
        pricing_type: option.pricing_type,
        sort_order: idx,
        is_active: option.is_active,
        created_by,
      }));
    }
    if (section === "specials") {
      return (specialPrices[editingRoom.id] || []).map((special, idx) => ({
        room_id: targetRoomId,
        name: special.name,
        rule_type: special.rule_type,
        weekdays: special.weekdays,
        dates: special.dates,
        start_date: special.start_date,
        end_date: special.end_date,
        surcharge: special.surcharge,
        sort_order: idx,
        is_active: special.is_active,
        created_by,
      }));
    }
    return (seasonalPrices[editingRoom.id] || []).map((season) => ({
      room_id: targetRoomId,
      name: season.name,
      start_date: season.start_date,
      end_date: season.end_date,
      price_per_night: season.price_per_night,
      created_by,
    }));
  };

  // Only offer the copy button on a saved room (a new one has no id yet, its rows are
  // still pending), when another room exists, and when there is something to copy —
  // copying an empty section would silently wipe the targets.
  const canCopy = (section: CopySection) =>
    !!editingRoom && rooms.length > 1 && sectionRows(section, editingRoom.id).length > 0;

  const openCopyDialog = (section: CopySection) => {
    if (!editingRoom) return;
    setCopyTargets(new Set(rooms.filter((r) => r.id !== editingRoom.id).map((r) => r.id)));
    setCopySection(section);
  };

  const toggleCopyTarget = (roomId: string) => {
    setCopyTargets((prev) => {
      const next = new Set(prev);
      if (next.has(roomId)) next.delete(roomId);
      else next.add(roomId);
      return next;
    });
  };

  const handleCopySection = async () => {
    if (!copySection || !editingRoom) return;
    const targetIds = [...copyTargets];
    if (targetIds.length === 0) {
      toast.error(t("copyErrorNoTarget"));
      return;
    }

    setCopying(true);
    try {
      const supabase = createClient();
      const table = COPY_TABLE[copySection];

      // 1. Capture the rows about to be replaced (fresh read, not local state).
      const { data: stale, error: staleError } = await supabase
        .from(table)
        .select("id")
        .in("room_id", targetIds);
      if (staleError) {
        toast.error(t("copyError"));
        console.error("Copy section (read existing) error:", staleError);
        return;
      }
      const staleIds = (stale as { id: string }[] | null)?.map((r) => r.id) || [];

      // 2. Insert the copies BEFORE deleting anything. The browser client has no
      // transaction, so a failed insert after a delete would destroy the targets'
      // data. This ordering degrades to visible duplicates instead, which the host
      // can fix by hand.
      const payloads = targetIds.flatMap((roomId) => copyPayload(copySection, roomId));
      const { error: insertError } = await supabase.from(table).insert(payloads as never);
      if (insertError) {
        toast.error(t("copyError"));
        console.error("Copy section (insert) error:", insertError);
        return;
      }

      // 3. Only now drop the old rows, by explicit id.
      let partial = false;
      if (staleIds.length > 0) {
        const { error: deleteError } = await supabase.from(table).delete().in("id", staleIds);
        if (deleteError) {
          partial = true;
          console.error("Copy section (delete stale) error:", deleteError);
        }
      }

      logClientEvent({
        homestay_id: homestayId,
        entity_type: "room",
        entity_id: editingRoom.id,
        event_type: copySection === "options" ? "ROOM_UPDATED" : "PRICE_UPDATED",
        data: { copied_section: copySection, target_room_ids: targetIds },
      });

      if (partial) toast.warning(t("copyPartial"));
      else toast.success(t("copySuccess", { count: targetIds.length }));

      setCopySection(null);
      await reloadAfterSave();
    } catch {
      toast.error(t("copyError"));
    } finally {
      setCopying(false);
    }
  };

  // "Use default price" tiers charge the room's normal nightly rate. With no date context here,
  // show a range when seasonal or special rules exist, else the base price (getPriceRange
  // handles both).
  const defaultTierPriceLabel = useMemo(() => {
    const base = parseInt(roomPrice) || 0;
    const seasons = editingRoom ? (seasonalPrices[editingRoom.id] || []) : pendingSeasons;
    const specials = editingRoom ? (specialPrices[editingRoom.id] || []) : pendingSpecials;
    const { min, max } = getPriceRange({ basePricePerNight: base, seasons, specialPrices: specials });
    return min !== max
      ? `฿${min.toLocaleString()}–฿${max.toLocaleString()}`
      : `฿${base.toLocaleString()}`;
  }, [roomPrice, editingRoom, seasonalPrices, pendingSeasons, specialPrices, pendingSpecials]);

  // Worked example under the surcharge field: base + surcharge = what a normal
  // night becomes. Null until both numbers are present, so the field falls back
  // to the static hint rather than showing "฿0 + ฿0".
  const specialSurchargePreview = useMemo(() => {
    const base = parseInt(roomPrice);
    const add = parseInt(specialForm.surcharge);
    if (!base || !add || add <= 0) return null;
    return t("specialSurchargePreview", {
      base: base.toLocaleString(),
      add: add.toLocaleString(),
      total: (base + add).toLocaleString(),
    });
  }, [roomPrice, specialForm.surcharge, t]);

  // Derived values for the copy dialog
  const otherRooms = editingRoom ? rooms.filter((r) => r.id !== editingRoom.id) : [];
  const copySourceCount =
    copySection && editingRoom ? sectionRows(copySection, editingRoom.id).length : 0;
  const copyWillOverwrite = copySection
    ? otherRooms.some((r) => copyTargets.has(r.id) && sectionRows(copySection, r.id).length > 0)
    : false;
  const allTargetsSelected =
    otherRooms.length > 0 && otherRooms.every((r) => copyTargets.has(r.id));

  // A failed load must not look like an empty account (rooms: "add your first house";
  // homestay: an empty create form that could make a second homestay).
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
      <div className="mx-auto max-w-3xl">
        <div className="mb-6 flex items-center justify-between">
          <Skeleton className="h-7 w-32" />
          <Skeleton className="h-10 w-28 rounded-md" />
        </div>
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <Card key={i}>
              <CardContent className="p-4">
                <div className="flex gap-4">
                  <Skeleton className="h-24 w-32 shrink-0 rounded-lg" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-5 w-40" />
                    <Skeleton className="h-4 w-full" />
                    <div className="flex gap-4">
                      <Skeleton className="h-4 w-20" />
                      <Skeleton className="h-4 w-12" />
                      <Skeleton className="h-4 w-16" />
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    );
  }

  if (!homestayId) {
    return (
      <div className="py-20 text-center text-sm text-earth-600">
        {t("noHomestay")}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-xl font-bold text-earth-900">{t("title")}</h1>
        <Button
          onClick={openCreateDialog}
          className="hover:brightness-90 bg-brand"
        >
          <Plus className="mr-2 h-4 w-4" />
          {t("addRoom")}
        </Button>
      </div>

      {rooms.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-earth-200 py-16 text-center">
          <BedDouble className="h-10 w-10 text-earth-500" />
          <p className="mt-3 text-sm font-medium text-earth-600">{t("noRooms")}</p>
          <Button
            variant="outline"
            className="mt-4"
            onClick={openCreateDialog}
          >
            <Plus className="mr-2 h-4 w-4" />
            {t("addFirst")}
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          {rooms.map((room) => (
            <Card key={room.id} className="overflow-hidden py-0 gap-0">
              <div className="flex">
                {/* A switched-off house dims its photo only: dimmed text failed contrast. */}
                <div className={`relative w-24 shrink-0 sm:w-40 ${room.is_active ? "" : "opacity-60"}`}>
                  {room.images[0] ? (
                    <Image
                      src={room.images[0]}
                      alt={room.name}
                      fill
                      sizes="160px"
                      className="object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-earth-100">
                      <ImageIcon className="h-8 w-8 text-earth-500" />
                    </div>
                  )}
                </div>
                <div className="flex-1 min-w-0 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-semibold text-earth-900">{room.name}</h2>
                    {!room.is_active && (
                      <span className="inline-flex items-center rounded-full bg-earth-100 px-2 py-0.5 text-xs font-medium text-earth-700">
                        {t("inactive")}
                      </span>
                    )}
                  </div>
                  {room.description && (
                    <p className="mt-0.5 text-sm text-earth-600 line-clamp-1">
                      {room.description.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()}
                    </p>
                  )}
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-earth-600">
                    <span className="whitespace-nowrap font-medium text-brand">
                      ฿{room.price_per_night.toLocaleString()}{tc("perNight")}
                    </span>
                    <span className="flex items-center gap-1 whitespace-nowrap">
                      <Users className="h-3.5 w-3.5" />
                      {room.max_guests}
                    </span>
                    <span className="whitespace-nowrap">
                      {t("unitCount", { count: room.quantity })}
                    </span>
                    <span className="flex items-center gap-1 whitespace-nowrap">
                      <ImageIcon className="h-3.5 w-3.5" />
                      {room.images.length}
                    </span>
                  </div>
                </div>
              </div>
              {/* Full card width: beside the photo the label wrapped onto three lines at 375px. */}
              <div className="flex items-center justify-between gap-3 border-t border-earth-100 px-4 py-2">
                <div className="flex items-center gap-2">
                  <Switch
                    id={`room-active-${room.id}`}
                    checked={room.is_active}
                    onCheckedChange={(checked) => handleToggleActive(room.id, checked)}
                    aria-label={`${t("openForBooking")}: ${room.name}`}
                  />
                  <Label htmlFor={`room-active-${room.id}`} className="whitespace-nowrap text-sm font-normal text-earth-800">
                    {t("openForBooking")}
                  </Label>
                </div>
                {/* 44px on phones; delete kept apart from edit. */}
                <div className="flex items-center gap-3">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-11 sm:h-9"
                    aria-label={`${tc("edit")} ${room.name}`}
                    onClick={() => openEditDialog(room)}
                  >
                    <Pencil className="mr-1 h-3.5 w-3.5" />
                    {tc("edit")}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-11 w-11 text-red-600 hover:text-red-700 sm:h-9 sm:w-9"
                    aria-label={`${tc("delete")} ${room.name}`}
                    onClick={() => handleDeleteRoom(room.id)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Create/Edit Dialog */}
      <Dialog open={dialogOpen} onOpenChange={(open) => (open ? setDialogOpen(true) : requestCloseDialog())}>
        <DialogContent
          className="max-h-[90dvh] overflow-y-auto sm:max-w-lg"
          // Keep this dialog open when interacting with the nested confirm
          // dialog (delete image/season/option/tier). On touch devices the
          // confirm dialog's closing tap would otherwise be treated as an
          // outside-interaction and dismiss this edit dialog. Close it via the
          // X button or Save/Cancel instead.
          onPointerDownOutside={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
          // Don't auto-focus the first field (room name) on open — avoids
          // popping the mobile keyboard immediately.
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          <DialogHeader>
            <DialogTitle>
              {editingRoom ? t("editRoom") : t("addRoom")}
            </DialogTitle>
            {/* Two save models while editing: say which is which instead of leaving hosts to guess. */}
            {editingRoom && <DialogDescription className="text-sm text-earth-700">{t("saveModelEdit")}</DialogDescription>}
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="rooms-roomName">{t("roomName")}</Label>
              <Input id="rooms-roomName"
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                placeholder={t("roomNamePlaceholder")}
              />
            </div>

            <div className="space-y-2">
              <Label id="room-description-label">{t("roomDescription")}</Label>
              <RichTextEditor
                ariaLabelledBy="room-description-label"
                value={roomDesc}
                onChange={setRoomDesc}
                placeholder={t("roomDescPlaceholder")}
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-2">
                <Label htmlFor="room-price">{t("price")}</Label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-earth-600">
                    ฿
                  </span>
                  <Input
                    id="room-price"
                    ref={priceInputRef}
                    type="number"
                    inputMode="numeric"
                    min="1"
                    className="pl-7"
                    value={roomPrice}
                    aria-invalid={priceError || undefined}
                    aria-describedby={priceError ? "room-price-error" : undefined}
                    onChange={(e) => {
                      setRoomPrice(e.target.value);
                      setPriceError(false);
                    }}
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="rooms-maxGuests">{t("maxGuests")}</Label>
                <Input id="rooms-maxGuests"
                  type="number"
                  min="1"
                  value={roomMaxGuests}
                  onChange={(e) => setRoomMaxGuests(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="rooms-quantity">{t("quantity")}</Label>
                <Input id="rooms-quantity"
                  type="number"
                  min="1"
                  value={roomQuantity}
                  onChange={(e) => setRoomQuantity(e.target.value)}
                />
              </div>
              {priceError && (
                <p id="room-price-error" className="col-span-3 -mt-1 text-sm text-destructive">
                  {t("errorPrice")}
                </p>
              )}
            </div>

            {/* Guest Pricing (composition tiers) Section */}
            <div className="space-y-3 rounded-lg border p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-brand" />
                  <h3 id="room-section-tier" className="scroll-mt-4 text-sm font-semibold text-earth-900">{t("guestPricing")}</h3>
                </div>
                {canCopy("tiers") && (
                  <button
                    type="button"
                    onClick={() => openCopyDialog("tiers")}
                    className="shrink-0 text-xs font-medium text-brand transition-opacity hover:opacity-80"
                  >
                    {t("copyToOthers")}
                  </button>
                )}
              </div>
              <p className="text-xs text-earth-600">{t("guestPricingDesc")}</p>

              {/* Tiers list — DB tiers for existing rooms, pending for new */}
              {editingRoom ? (
                (guestTiers[editingRoom.id] || []).length > 0 ? (
                  <div className="space-y-2">
                    {(guestTiers[editingRoom.id] || []).map((tier) => (
                      <div
                        key={tier.id}
                        className="flex items-center justify-between rounded-md border bg-earth-50 px-3 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-earth-900">{composeTierLabel(tier, locale)}</p>
                          <p className="text-xs text-earth-600">
                            {tier.surcharge > 0 ? (
                              <><span className="font-medium text-brand">+฿{tier.surcharge.toLocaleString()}</span>{tc("perNight")}</>
                            ) : (
                              <><span className="font-medium text-brand">{defaultTierPriceLabel}</span>{tc("perNight")}<span className="text-earth-600"> · {t("defaultPrice")}</span></>
                            )}
                          </p>
                        </div>
                        <div className="flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            aria-label={`${tc("edit")} ${composeTierLabel(tier, locale)}`} onClick={() => startEditTier(tier)}
                          >
                            <Pencil className="h-3 w-3" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-red-500 hover:text-red-700"
                            aria-label={`${tc("delete")} ${composeTierLabel(tier, locale)}`} onClick={() => handleDeleteTier(tier.id)}
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs italic text-earth-600">{t("noTiers")}</p>
                )
              ) : (
                pendingTiers.length > 0 ? (
                  <div className="space-y-2">
                    {pendingTiers.map((tier, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between rounded-md border bg-earth-50 px-3 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-earth-900">{composeTierLabel(tier, locale)}</p>
                          <p className="text-xs text-earth-600">
                            {tier.surcharge > 0 ? (
                              <><span className="font-medium text-brand">+฿{tier.surcharge.toLocaleString()}</span>{tc("perNight")}</>
                            ) : (
                              <><span className="font-medium text-brand">{defaultTierPriceLabel}</span>{tc("perNight")}<span className="text-earth-600"> · {t("defaultPrice")}</span></>
                            )}
                          </p>
                        </div>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-red-500 hover:text-red-700"
                          aria-label={`${tc("delete")} ${composeTierLabel(tier, locale)}`} onClick={() => setPendingTiers((prev) => prev.filter((_, i) => i !== idx))}
                        >
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs italic text-earth-600">{t("noTiers")}</p>
                )
              )}

              {/* Tier add/edit form */}
              <div className="space-y-2 rounded-md border bg-white p-3">
                <p className="text-xs font-medium text-earth-800">
                  {editingTier ? t("editTier") : t("addTier")}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label htmlFor="rooms-tierAdults" className="text-xs">{t("tierAdults")}</Label>
                    <Input id="rooms-tierAdults"
                      type="number"
                      min="1"
                      value={tierForm.adults}
                      onChange={(e) => setTierForm((f) => ({ ...f, adults: e.target.value }))}
                    />
                  </div>
                  <div>
                    <Label htmlFor="rooms-tierChildren" className="text-xs">{t("tierChildren")}</Label>
                    <Input id="rooms-tierChildren"
                      type="number"
                      min="0"
                      value={tierForm.children}
                      onChange={(e) => setTierForm((f) => ({ ...f, children: e.target.value }))}
                    />
                  </div>
                </div>
                <div>
                  <Label htmlFor="rooms-tierDetail" className="text-xs">{t("tierDetail")}</Label>
                  <Input id="rooms-tierDetail"
                    placeholder={t("tierDetailPlaceholder")}
                    value={tierForm.detail}
                    onChange={(e) => setTierForm((f) => ({ ...f, detail: e.target.value }))}
                  />
                </div>
                <div className="flex items-center justify-between rounded-md border bg-earth-50 px-3 py-2">
                  <Label htmlFor="rooms-useDefaultPrice" className="text-xs font-medium text-earth-800">{t("useDefaultPrice")}</Label>
                  <Switch
                    id="rooms-useDefaultPrice"
                    checked={tierForm.useDefaultPrice}
                    onCheckedChange={(checked) => setTierForm((f) => ({ ...f, useDefaultPrice: checked }))}
                    className="data-[state=checked]:bg-brand"
                  />
                </div>
                {!tierForm.useDefaultPrice && (
                  <div>
                    <Label htmlFor="rooms-tierSurcharge" className="text-xs">{t("tierSurcharge")}</Label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-earth-600">฿</span>
                      <Input id="rooms-tierSurcharge"
                        type="number"
                        min="0"
                        className="pl-7"
                        value={tierForm.surcharge}
                        onChange={(e) => setTierForm((f) => ({ ...f, surcharge: e.target.value }))}
                      />
                    </div>
                  </div>
                )}
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    onClick={handleSaveTier}
                    disabled={savingTier}
                    className="hover:brightness-90 bg-brand"
                  >
                    {savingTier ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <Plus className="mr-1 h-3 w-3" />}
                    {editingTier ? t("saveTier") : t("addTier")}
                  </Button>
                  {editingTier && (
                    <Button size="sm" variant="outline" onClick={resetTierForm}>
                      <X className="mr-1 h-3 w-3" />
                      {tc("cancel")}
                    </Button>
                  )}
                </div>
              </div>
            </div>

            {/* Room Options Section */}
            <div className="space-y-3 rounded-lg border p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ListPlus className="h-4 w-4 text-brand" />
                  <h3 id="room-section-option" className="scroll-mt-4 text-sm font-semibold text-earth-900">{t("roomOptions")}</h3>
                </div>
                {canCopy("options") && (
                  <button
                    type="button"
                    onClick={() => openCopyDialog("options")}
                    className="shrink-0 text-xs font-medium text-brand transition-opacity hover:opacity-80"
                  >
                    {t("copyToOthers")}
                  </button>
                )}
              </div>
              <p className="text-xs text-earth-600">{t("roomOptionsDesc")}</p>

              {/* Options list — DB options for existing rooms, pending for new */}
              {editingRoom ? (
                (roomOptions[editingRoom.id] || []).length > 0 ? (
                  <div className="space-y-2">
                    {(roomOptions[editingRoom.id] || []).map((option) => (
                      <div
                        key={option.id}
                        className="flex items-center justify-between rounded-md border bg-earth-50 px-3 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-earth-900">{option.name}</p>
                          <p className="text-xs text-earth-600">
                            <span className="font-medium text-brand">+฿{option.price.toLocaleString()}{option.pricing_type === "per_time" ? tc("perStay") : tc("perNight")}</span>
                          </p>
                        </div>
                        <div className="flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            aria-label={`${tc("edit")} ${option.name}`} onClick={() => startEditOption(option)}
                          >
                            <Pencil className="h-3 w-3" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-red-500 hover:text-red-700"
                            aria-label={`${tc("delete")} ${option.name}`} onClick={() => handleDeleteOption(option.id)}
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs italic text-earth-600">{t("noOptions")}</p>
                )
              ) : (
                pendingOptions.length > 0 ? (
                  <div className="space-y-2">
                    {pendingOptions.map((option, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between rounded-md border bg-earth-50 px-3 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-earth-900">{option.name}</p>
                          <p className="text-xs text-earth-600">
                            <span className="font-medium text-brand">+฿{option.price.toLocaleString()}{option.pricing_type === "per_time" ? tc("perStay") : tc("perNight")}</span>
                          </p>
                        </div>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-red-500 hover:text-red-700"
                          aria-label={`${tc("delete")} ${option.name}`} onClick={() => setPendingOptions((prev) => prev.filter((_, i) => i !== idx))}
                        >
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs italic text-earth-600">{t("noOptions")}</p>
                )
              )}

              {/* Option add/edit form */}
              <div className="space-y-2 rounded-md border bg-white p-3">
                <p className="text-xs font-medium text-earth-800">
                  {editingOption ? t("editOption") : t("addOption")}
                </p>
                <Input
                  placeholder={t("optionNamePlaceholder")}
                  value={optionForm.name}
                  onChange={(e) => setOptionForm((f) => ({ ...f, name: e.target.value }))}
                />
                <div>
                  <Label htmlFor="rooms-optionPrice" className="text-xs">{t("optionPrice")}</Label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-earth-600">฿</span>
                    <Input id="rooms-optionPrice"
                      type="number"
                      className="pl-7"
                      value={optionForm.price}
                      onChange={(e) => setOptionForm((f) => ({ ...f, price: e.target.value }))}
                    />
                  </div>
                </div>
                <div>
                  <Label className="text-xs">{t("pricingType")}</Label>
                  <div className="mt-1 inline-flex rounded-md border bg-earth-50 p-0.5">
                    <button
                      type="button"
                      onClick={() => setOptionForm((f) => ({ ...f, pricing_type: "per_night" }))}
                      className={`rounded px-3 py-1 text-xs font-medium transition-colors ${optionForm.pricing_type === "per_night" ? "bg-white text-brand shadow-sm" : "text-earth-700 hover:text-earth-900"}`}
                    >
                      {t("pricingTypePerNight")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setOptionForm((f) => ({ ...f, pricing_type: "per_time" }))}
                      className={`rounded px-3 py-1 text-xs font-medium transition-colors ${optionForm.pricing_type === "per_time" ? "bg-white text-brand shadow-sm" : "text-earth-700 hover:text-earth-900"}`}
                    >
                      {t("pricingTypePerStay")}
                    </button>
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    onClick={handleSaveOption}
                    disabled={savingOption}
                    className="hover:brightness-90 bg-brand"
                  >
                    {savingOption ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <Plus className="mr-1 h-3 w-3" />}
                    {editingOption ? t("saveOption") : t("addOption")}
                  </Button>
                  {editingOption && (
                    <Button size="sm" variant="outline" onClick={resetOptionForm}>
                      <X className="mr-1 h-3 w-3" />
                      {tc("cancel")}
                    </Button>
                  )}
                </div>
              </div>
            </div>

            {/* Seasonal Pricing Section */}
              <div className="space-y-3 rounded-lg border p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CalendarDays className="h-4 w-4 text-brand" />
                    <h3 id="room-section-season" className="scroll-mt-4 text-sm font-semibold text-earth-900">{t("seasonalPricing")}</h3>
                  </div>
                  {canCopy("seasons") && (
                    <button
                      type="button"
                      onClick={() => openCopyDialog("seasons")}
                      className="shrink-0 text-xs font-medium text-brand transition-opacity hover:opacity-80"
                    >
                      {t("copyToOthers")}
                    </button>
                  )}
                </div>
                <p className="text-xs text-earth-600">{t("seasonalPricingDesc")}</p>

                {/* Seasons list — DB seasons for existing rooms, pending for new */}
                {editingRoom ? (
                  (seasonalPrices[editingRoom.id] || []).length > 0 ? (
                    <div className="space-y-2">
                      {(seasonalPrices[editingRoom.id] || []).map((season) => (
                        <div
                          key={season.id}
                          className="flex items-center justify-between rounded-md border bg-earth-50 px-3 py-2"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-earth-900">{season.name}</p>
                            <p className="text-xs text-earth-600">
                              {fmtDate(season.start_date)} → {fmtDate(season.end_date)} · <span className="font-medium text-brand">฿{season.price_per_night.toLocaleString()}</span>{tc("perNight")}
                            </p>
                          </div>
                          <div className="flex items-center gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              aria-label={`${tc("edit")} ${season.name}`} onClick={() => startEditSeason(season)}
                            >
                              <Pencil className="h-3 w-3" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-red-500 hover:text-red-700"
                              aria-label={`${tc("delete")} ${season.name}`} onClick={() => handleDeleteSeason(season.id)}
                            >
                              <Trash2 className="h-3 w-3" />
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs italic text-earth-600">{t("noSeasons")}</p>
                  )
                ) : (
                  pendingSeasons.length > 0 ? (
                    <div className="space-y-2">
                      {pendingSeasons.map((season, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between rounded-md border bg-earth-50 px-3 py-2"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-earth-900">{season.name}</p>
                            <p className="text-xs text-earth-600">
                              {fmtDate(season.start_date)} → {fmtDate(season.end_date)} · <span className="font-medium text-brand">฿{season.price_per_night.toLocaleString()}</span>{tc("perNight")}
                            </p>
                          </div>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-red-500 hover:text-red-700"
                            aria-label={`${tc("delete")} ${season.name}`} onClick={() => setPendingSeasons((prev) => prev.filter((_, i) => i !== idx))}
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs italic text-earth-600">{t("noSeasons")}</p>
                  )
                )}

                {/* Season add/edit form */}
                <div className="space-y-2 rounded-md border bg-white p-3">
                  <p className="text-xs font-medium text-earth-800">
                    {editingSeason ? t("editSeason") : t("addSeason")}
                  </p>
                  <Input
                    placeholder={t("seasonNamePlaceholder")}
                    value={seasonForm.name}
                    onChange={(e) => setSeasonForm((f) => ({ ...f, name: e.target.value }))}
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <Label className="text-xs">{t("startDate")}</Label>
                      <Popover>
                        <PopoverTrigger asChild>
                          <Button
                            variant="outline"
                            className="w-full justify-start text-left text-sm font-normal"
                          >
                            <CalendarDays className="mr-2 h-3.5 w-3.5 text-earth-600" />
                            {seasonForm.start_date
                              ? fmtDate(seasonForm.start_date)
                              : <span className="text-earth-600">{t("startDate")}</span>}
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-auto p-0" align="start">
                          <Calendar
                            mode="single"
                            selected={seasonForm.start_date ? parse(seasonForm.start_date, "yyyy-MM-dd", new Date()) : undefined}
                            onSelect={(date) => {
                              if (date) setSeasonForm((f) => ({ ...f, start_date: format(date, "yyyy-MM-dd") }));
                            }}
                            locale={locale === "th" ? thLocale : undefined}
                            formatters={locale === "th" ? {
                              formatCaption: (date) => {
                                const month = date.toLocaleDateString("th-TH", { month: "long" });
                                const beYear = date.getFullYear() + 543;
                                return `${month} ${beYear}`;
                              },
                            } : undefined}
                          />
                        </PopoverContent>
                      </Popover>
                    </div>
                    <div>
                      <Label className="text-xs">{t("endDate")}</Label>
                      <Popover>
                        <PopoverTrigger asChild>
                          <Button
                            variant="outline"
                            className="w-full justify-start text-left text-sm font-normal"
                          >
                            <CalendarDays className="mr-2 h-3.5 w-3.5 text-earth-600" />
                            {seasonForm.end_date
                              ? fmtDate(seasonForm.end_date)
                              : <span className="text-earth-600">{t("endDate")}</span>}
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-auto p-0" align="start">
                          <Calendar
                            mode="single"
                            selected={seasonForm.end_date ? parse(seasonForm.end_date, "yyyy-MM-dd", new Date()) : undefined}
                            onSelect={(date) => {
                              if (date) setSeasonForm((f) => ({ ...f, end_date: format(date, "yyyy-MM-dd") }));
                            }}
                            locale={locale === "th" ? thLocale : undefined}
                            formatters={locale === "th" ? {
                              formatCaption: (date) => {
                                const month = date.toLocaleDateString("th-TH", { month: "long" });
                                const beYear = date.getFullYear() + 543;
                                return `${month} ${beYear}`;
                              },
                            } : undefined}
                          />
                        </PopoverContent>
                      </Popover>
                    </div>
                  </div>
                  <div>
                    <Label htmlFor="rooms-seasonPrice" className="text-xs">{t("seasonPrice")}</Label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-earth-600">฿</span>
                      <Input id="rooms-seasonPrice"
                        type="number"
                        className="pl-7"
                        value={seasonForm.price_per_night}
                        onChange={(e) => setSeasonForm((f) => ({ ...f, price_per_night: e.target.value }))}
                      />
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      onClick={handleSaveSeason}
                      disabled={savingSeason}
                      className="hover:brightness-90 bg-brand"
                    >
                      {savingSeason ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <Plus className="mr-1 h-3 w-3" />}
                      {editingSeason ? t("saveSeason") : t("addSeason")}
                    </Button>
                    {editingSeason && (
                      <Button size="sm" variant="outline" onClick={resetSeasonForm}>
                        <X className="mr-1 h-3 w-3" />
                        {tc("cancel")}
                      </Button>
                    )}
                  </div>
                </div>
              </div>

            {/* Special Date Pricing Section */}
              <div className="space-y-3 rounded-lg border p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CalendarRange className="h-4 w-4 text-brand" />
                    <h3 id="room-section-special" className="scroll-mt-4 text-sm font-semibold text-earth-900">{t("specialPricing")}</h3>
                  </div>
                  {canCopy("specials") && (
                    <button
                      type="button"
                      onClick={() => openCopyDialog("specials")}
                      className="shrink-0 text-xs font-medium text-brand transition-opacity hover:opacity-80"
                    >
                      {t("copyToOthers")}
                    </button>
                  )}
                </div>
                <p className="text-xs text-earth-600">{t("specialPricingDesc")}</p>

                {/* Rules list — DB rules for existing rooms, pending for new */}
                {editingRoom ? (
                  (specialPrices[editingRoom.id] || []).length > 0 ? (
                    <div className="space-y-2">
                      {(specialPrices[editingRoom.id] || []).map((special) => (
                        <div
                          key={special.id}
                          className="flex items-center justify-between rounded-md border bg-earth-50 px-3 py-2"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-earth-900">{special.name}</p>
                            <p className="text-xs text-earth-600">
                              {formatSpecialPriceRule(special, locale)} · <span className="font-medium text-brand">+฿{special.surcharge.toLocaleString()}</span>{tc("perNight")}
                            </p>
                          </div>
                          <div className="flex items-center gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              aria-label={`${tc("edit")} ${special.name}`} onClick={() => startEditSpecial(special)}
                            >
                              <Pencil className="h-3 w-3" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-red-500 hover:text-red-700"
                              aria-label={`${tc("delete")} ${special.name}`} onClick={() => handleDeleteSpecial(special.id)}
                            >
                              <Trash2 className="h-3 w-3" />
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs italic text-earth-600">{t("noSpecials")}</p>
                  )
                ) : (
                  pendingSpecials.length > 0 ? (
                    <div className="space-y-2">
                      {pendingSpecials.map((special, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between rounded-md border bg-earth-50 px-3 py-2"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-earth-900">{special.name}</p>
                            <p className="text-xs text-earth-600">
                              {formatSpecialPriceRule(special, locale)} · <span className="font-medium text-brand">+฿{special.surcharge.toLocaleString()}</span>{tc("perNight")}
                            </p>
                          </div>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-red-500 hover:text-red-700"
                            aria-label={`${tc("delete")} ${special.name}`} onClick={() => setPendingSpecials((prev) => prev.filter((_, i) => i !== idx))}
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs italic text-earth-600">{t("noSpecials")}</p>
                  )
                )}

                {/* Special price add/edit form */}
                <div className="space-y-3 rounded-md border bg-white p-3">
                  <div>
                    <Label htmlFor="rooms-specialName" className="text-xs">{t("specialName")}</Label>
                    <Input id="rooms-specialName"
                      placeholder={t("specialNamePlaceholder")}
                      value={specialForm.name}
                      onChange={(e) => setSpecialForm((f) => ({ ...f, name: e.target.value }))}
                      className="mt-1"
                    />
                  </div>

                  {/* Rule type */}
                  <div>
                    <Label className="text-xs">{t("specialRuleType")}</Label>
                    <div className="mt-1 inline-flex rounded-md border bg-earth-50 p-0.5">
                      <button
                        type="button"
                        onClick={() => setSpecialForm((f) => ({ ...f, rule_type: "weekday" }))}
                        className={`rounded px-3 py-1 text-xs font-medium transition-colors ${specialForm.rule_type === "weekday" ? "bg-white text-brand shadow-sm" : "text-earth-700 hover:text-earth-900"}`}
                      >
                        {t("specialRuleWeekday")}
                      </button>
                      <button
                        type="button"
                        onClick={() => setSpecialForm((f) => ({ ...f, rule_type: "date" }))}
                        className={`rounded px-3 py-1 text-xs font-medium transition-colors ${specialForm.rule_type === "date" ? "bg-white text-brand shadow-sm" : "text-earth-700 hover:text-earth-900"}`}
                      >
                        {t("specialRuleDate")}
                      </button>
                    </div>
                  </div>

                  {specialForm.rule_type === "weekday" ? (
                    <>
                      {/* Presets */}
                      <div>
                        <Label className="text-xs">{t("specialWeekdays")}</Label>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          {WEEKDAY_PRESETS.map((preset) => (
                            <button
                              key={preset.key}
                              type="button"
                              onClick={() => setSpecialForm((f) => ({ ...f, weekdays: [...preset.days] }))}
                              className="rounded-full border px-2.5 py-1 text-xs font-medium text-earth-700 transition-colors hover:border-brand hover:text-brand"
                            >
                              {t(preset.key)}
                            </button>
                          ))}
                        </div>
                        {/* Individual day toggles */}
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {WEEKDAY_ORDER.map((day) => {
                            const on = specialForm.weekdays.includes(day);
                            return (
                              <button
                                key={day}
                                type="button"
                                onClick={() => toggleSpecialWeekday(day)}
                                aria-pressed={on}
                                className={`h-8 min-w-9 rounded-md border px-2 text-xs font-medium transition-colors ${on ? "border-brand bg-brand text-white" : "bg-white text-earth-700 hover:border-brand hover:text-brand"}`}
                              >
                                {WEEKDAY_SHORT[locale === "th" ? "th" : "en"][day]}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Optional window */}
                      <div>
                        <Label className="text-xs">{t("specialWindow")}</Label>
                        <p className="mb-1 text-xs text-earth-600">{t("specialWindowHint")}</p>
                        <div className="grid grid-cols-2 gap-2">
                          <Popover>
                            <PopoverTrigger asChild>
                              <Button variant="outline" className="w-full justify-start text-left text-sm font-normal">
                                <CalendarDays className="mr-2 h-3.5 w-3.5 text-earth-600" />
                                {specialForm.start_date
                                  ? fmtDate(specialForm.start_date)
                                  : <span className="text-earth-600">{t("startDate")}</span>}
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-auto p-0" align="start">
                              <Calendar
                                mode="single"
                                selected={specialForm.start_date ? parse(specialForm.start_date, "yyyy-MM-dd", new Date()) : undefined}
                                onSelect={(date) => {
                                  if (date) setSpecialForm((f) => ({ ...f, start_date: format(date, "yyyy-MM-dd") }));
                                }}
                                locale={locale === "th" ? thLocale : undefined}
                                formatters={locale === "th" ? {
                                  formatCaption: (date) => {
                                    const month = date.toLocaleDateString("th-TH", { month: "long" });
                                    const beYear = date.getFullYear() + 543;
                                    return `${month} ${beYear}`;
                                  },
                                } : undefined}
                              />
                            </PopoverContent>
                          </Popover>
                          <Popover>
                            <PopoverTrigger asChild>
                              <Button variant="outline" className="w-full justify-start text-left text-sm font-normal">
                                <CalendarDays className="mr-2 h-3.5 w-3.5 text-earth-600" />
                                {specialForm.end_date
                                  ? fmtDate(specialForm.end_date)
                                  : <span className="text-earth-600">{t("endDate")}</span>}
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-auto p-0" align="start">
                              <Calendar
                                mode="single"
                                selected={specialForm.end_date ? parse(specialForm.end_date, "yyyy-MM-dd", new Date()) : undefined}
                                onSelect={(date) => {
                                  if (date) setSpecialForm((f) => ({ ...f, end_date: format(date, "yyyy-MM-dd") }));
                                }}
                                locale={locale === "th" ? thLocale : undefined}
                                formatters={locale === "th" ? {
                                  formatCaption: (date) => {
                                    const month = date.toLocaleDateString("th-TH", { month: "long" });
                                    const beYear = date.getFullYear() + 543;
                                    return `${month} ${beYear}`;
                                  },
                                } : undefined}
                              />
                            </PopoverContent>
                          </Popover>
                        </div>
                        {(specialForm.start_date || specialForm.end_date) && (
                          <button
                            type="button"
                            onClick={() => setSpecialForm((f) => ({ ...f, start_date: "", end_date: "" }))}
                            className="mt-1.5 text-xs font-medium text-earth-600 transition-colors hover:text-brand"
                          >
                            {t("specialWindowClear")}
                          </button>
                        )}
                      </div>
                    </>
                  ) : (
                    /* Specific dates */
                    <div>
                      <Label className="text-xs">{t("specialDates")}</Label>
                      <Popover>
                        <PopoverTrigger asChild>
                          <Button variant="outline" className="mt-1 w-full justify-start text-left text-sm font-normal">
                            <CalendarDays className="mr-2 h-3.5 w-3.5 text-earth-600" />
                            {specialForm.dates.length > 0
                              ? t("specialDatesCount", { count: specialForm.dates.length })
                              : <span className="text-earth-600">{t("specialDatesPick")}</span>}
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-auto p-0" align="start">
                          <Calendar
                            mode="multiple"
                            selected={specialForm.dates.map((d) => parse(d, "yyyy-MM-dd", new Date()))}
                            onSelect={(dates) =>
                              setSpecialForm((f) => ({
                                ...f,
                                dates: (dates ?? []).map((d) => format(d, "yyyy-MM-dd")).sort(),
                              }))
                            }
                            locale={locale === "th" ? thLocale : undefined}
                            formatters={locale === "th" ? {
                              formatCaption: (date) => {
                                const month = date.toLocaleDateString("th-TH", { month: "long" });
                                const beYear = date.getFullYear() + 543;
                                return `${month} ${beYear}`;
                              },
                            } : undefined}
                          />
                        </PopoverContent>
                      </Popover>
                      {specialForm.dates.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {specialForm.dates.map((d) => (
                            <span
                              key={d}
                              className="inline-flex items-center gap-1 rounded-full border bg-earth-50 py-1 pl-2.5 pr-1 text-xs text-earth-800"
                            >
                              {fmtDate(d)}
                              <button
                                type="button"
                                onClick={() => toggleSpecialDate(d)}
                                aria-label={tc("delete")}
                                className="rounded-full p-0.5 text-earth-600 transition-colors hover:bg-earth-200 hover:text-red-600"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  <div>
                    <Label htmlFor="rooms-specialSurcharge" className="text-xs">{t("specialSurcharge")}</Label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-earth-600">+฿</span>
                      <Input id="rooms-specialSurcharge"
                        type="number"
                        className="pl-9"
                        value={specialForm.surcharge}
                        onChange={(e) => setSpecialForm((f) => ({ ...f, surcharge: e.target.value }))}
                      />
                    </div>
                    {/* Spell the arithmetic out. The whole point of this tier is that the
                        number ADDS to whatever sits under the night, and a bare number in
                        a box is exactly what got read as a replacement price before. */}
                    <p className="mt-1 text-xs text-earth-600">
                      {specialSurchargePreview ?? t("specialSurchargeHint")}
                    </p>
                  </div>

                  <p className="text-xs text-earth-600">{t("specialPrecedenceHint")}</p>

                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      onClick={handleSaveSpecial}
                      disabled={savingSpecial}
                      className="hover:brightness-90 bg-brand"
                    >
                      {savingSpecial ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <Plus className="mr-1 h-3 w-3" />}
                      {editingSpecial ? t("saveSpecial") : t("addSpecial")}
                    </Button>
                    {editingSpecial && (
                      <Button size="sm" variant="outline" onClick={resetSpecialForm}>
                        <X className="mr-1 h-3 w-3" />
                        {tc("cancel")}
                      </Button>
                    )}
                  </div>
                </div>
              </div>

            {/* Image upload */}
            <div className="space-y-2">
              <Label>{t("roomImages")}</Label>
              <button
                type="button"
                disabled={uploading}
                className="flex w-full cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-earth-200 p-6 transition-colors hover:border-brand/40 hover:bg-brand/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 disabled:cursor-wait"
                onClick={() => fileInputRef.current?.click()}
              >
                {uploading ? (
                  <Loader2 className="h-6 w-6 animate-spin text-earth-600" />
                ) : (
                  <>
                    <Upload className="h-6 w-6 text-earth-600" />
                    <span className="mt-2 block text-sm text-earth-700">{t("clickUpload")}</span>
                  </>
                )}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={handleImageUpload}
              />

              {roomImages.length > 0 && (
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {roomImages.map((img, i) => (
                    <div
                      key={i}
                      className="group relative overflow-hidden rounded-lg border"
                    >
                      <Image
                        src={img}
                        alt={`Room image ${i + 1}`}
                        width={200}
                        height={80}
                        className="h-20 w-full object-cover"
                      />
                      <button
                        aria-label={tc("removeImage")} onClick={() => removeImage(i)}
                        className="absolute right-1 top-1 rounded-full bg-black/60 p-1.5 text-white opacity-100 transition-opacity pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Save stays in reach at the bottom of the scrolling dialog */}
            <div className="sticky -bottom-6 z-10 -mx-6 -mb-6 border-t border-earth-200 bg-white px-6 pt-3 pb-4">
              {unadded.length > 0 && (
                <p role="alert" className="mb-2 text-sm text-red-700">
                  {t("unaddedItems", {
                    sections: unadded
                      .map((k) => t(({ tier: "guestPricing", option: "roomOptions", season: "seasonalPricing", special: "specialPricing" } as const)[k]))
                      .join(", "),
                  })}
                </p>
              )}
              <Button
                onClick={handleSaveRoom}
                disabled={saving}
                className="w-full hover:brightness-90 bg-brand"
              >
                {saving ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Save className="mr-2 h-4 w-4" />
                )}
                {editingRoom ? t("saveRoom") : t("createRoom")}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Close the house dialog with unsaved edits */}
      <Dialog
        open={discardOpen || leaveGuard.pendingHref !== null}
        onOpenChange={(open) => {
          if (open) return;
          setDiscardOpen(false);
          leaveGuard.stay();
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("discardTitle")}</DialogTitle>
            <DialogDescription className="text-sm text-earth-700">{editingRoom ? t("discardDescEdit") : t("discardDesc")}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex gap-2 sm:justify-end">
            <Button
              variant="outline"
              onClick={() => {
                setDiscardOpen(false);
                setDialogOpen(false);
                if (leaveGuard.pendingHref !== null) leaveGuard.leave(); // Back: carry on going back
              }}
            >
              {t("discardConfirm")}
            </Button>
            <Button
              onClick={() => {
                setDiscardOpen(false);
                leaveGuard.stay();
              }}
              className="hover:brightness-90 bg-brand"
            >
              {t("discardKeep")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirm Delete Dialog */}
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {!deleteBlocked && <Trash2 className="h-4 w-4 text-red-500" />}
              {deleteBlocked ? t("deleteBlockedTitle") : t("confirmDeleteTitle")}
            </DialogTitle>
            <DialogDescription className="text-sm text-earth-700">
              {confirmMessage}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex gap-2 sm:justify-end">
            {deleteBlocked ? (
              <Button variant="outline" onClick={() => setConfirmOpen(false)}>
                {tc("close")}
              </Button>
            ) : (
              <>
                <Button
                  variant="outline"
                  onClick={() => setConfirmOpen(false)}
                >
                  {tc("cancel")}
                </Button>
                <Button
                  variant="destructive"
                  onClick={() => {
                    setConfirmOpen(false);
                    confirmCallbackRef.current?.();
                  }}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  {tc("delete")}
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Copy a section to other rooms */}
      <Dialog
        open={copySection !== null}
        onOpenChange={(open) => {
          if (!open) setCopySection(null);
        }}
      >
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-sm">
          {copySection && editingRoom && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <Copy className="h-4 w-4 text-brand" />
                  {t(COPY_TITLE_KEY[copySection])}
                </DialogTitle>
                <DialogDescription className="text-sm text-earth-700">
                  {t("copyDesc", { count: copySourceCount, room: editingRoom.name })}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-2">
                <label className="flex cursor-pointer items-center gap-3 rounded-md px-1 py-1.5">
                  <input
                    type="checkbox"
                    checked={allTargetsSelected}
                    onChange={() =>
                      setCopyTargets(
                        allTargetsSelected ? new Set() : new Set(otherRooms.map((r) => r.id))
                      )
                    }
                    className="h-4 w-4 rounded border-earth-300 text-brand focus:ring-brand"
                  />
                  <span className="text-sm font-medium text-earth-900">
                    {t("copySelectAll", { count: otherRooms.length })}
                  </span>
                </label>

                <div className="space-y-1.5 border-t pt-2">
                  {otherRooms.map((room) => {
                    const existing = sectionRows(copySection, room.id).length;
                    const checked = copyTargets.has(room.id);
                    return (
                      <label
                        key={room.id}
                        className={`flex cursor-pointer items-center gap-3 rounded-md border px-3 py-2 transition-colors ${
                          checked ? "border-brand bg-brand/5" : "border-earth-200 bg-earth-50"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleCopyTarget(room.id)}
                          className="h-4 w-4 rounded border-earth-300 text-brand focus:ring-brand"
                        />
                        <span className="min-w-0 flex-1 truncate text-sm font-medium text-earth-900">
                          {room.name}
                        </span>
                        <span className="shrink-0 text-xs text-earth-600">
                          {existing > 0
                            ? t("copyTargetCount", { count: existing })
                            : t("copyTargetEmpty")}
                        </span>
                      </label>
                    );
                  })}
                </div>

                {copyWillOverwrite && (
                  <p className="flex items-start gap-1.5 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-700">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    {t("copyReplaceWarning")}
                  </p>
                )}
              </div>

              <DialogFooter className="flex gap-2 sm:justify-end">
                <Button variant="outline" onClick={() => setCopySection(null)} disabled={copying}>
                  {tc("cancel")}
                </Button>
                <Button
                  onClick={handleCopySection}
                  disabled={copying || copyTargets.size === 0}
                  className="hover:brightness-90 bg-brand"
                >
                  {copying ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Copy className="mr-2 h-4 w-4" />
                  )}
                  {t("copyAction")}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
