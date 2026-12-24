"use client";

import { useState, useEffect, useRef } from "react";
import Image from "next/image";
import { compressImage, PHOTO_OPTIONS } from "@/lib/compress-image";
import { createClient } from "@/lib/supabase/client";
import { useTranslations } from "next-intl";
import {
  Home,
  MapPin,
  Globe,
  FileText,
  Tag,
  Loader2,
  Save,
  Upload,
  X,
  ImageIcon,
  Plus,
  Clock,
  ShieldAlert,
  AlertTriangle,
  Share2,
  Calendar,
  CreditCard,
  Info,
  Shield,
  HelpCircle,
  ArrowUp,
  ArrowDown,
  Trash2,
  History,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";
import { RichTextEditor } from "@/components/ui/rich-text-editor";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { logClientEvent } from "@/lib/history-log-client";
import { refreshGuestPages } from "@/lib/refresh-guest-pages";
import { AMENITY_PRESETS, RULE_PRESETS, autoIconKey, type ListKind } from "@/lib/list-icons";
import { LIST_ICONS, ListIcon } from "@/components/booking/list-icon";
import { GuestBookingModeField } from "@/components/dashboard/guest-booking-mode-field";
import { guestBookingModeOf } from "@/lib/quick-booking";
import { isMapEmbedUrl } from "@/lib/map-links";
import { useUnsavedChangesGuard } from "@/hooks/use-unsaved-changes-guard";
import { ErrorView } from "@/components/error-view";
import type { GuestBookingMode } from "@/types/database";

interface HomestayData {
  id: string;
  host_id: string;
  slug: string;
  name: string;
  description: string;
  tagline: string | null;
  location: string;
  map_embed_url: string | null;
  max_guests: number;
  amenities: string[];
  prohibitions: string[];
  amenity_icons: Record<string, string> | null;
  prohibition_icons: Record<string, string> | null;
  check_in_time: string | null;
  check_out_time: string | null;
  hero_image_url: string | null;
  logo_url: string | null;
  gallery: string[];
  theme_color: string;
  is_active: boolean;
  facebook_url: string | null;
  tiktok_url: string | null;
  instagram_url: string | null;
  line_id: string | null;
  check_in_info: string | null;
  policies: string | null;
  faq: { question: string; answer: string }[];
}

/** Icon button on a selected amenity/rule chip; opens the grid of icons to pick from. */
function IconPicker({ value, kind, label, onChange }: { value: string; kind: ListKind; label: string; onChange: (key: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={label}
          className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/20 hover:bg-white/35"
        >
          <ListIcon name={value} kind={kind} className="h-3.5 w-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-2">
        <div className="grid grid-cols-8 gap-1">
          {Object.keys(LIST_ICONS).map((key) => (
            <button
              key={key}
              type="button"
              aria-label={key}
              aria-pressed={key === value}
              onClick={() => {
                onChange(key);
                setOpen(false);
              }}
              className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors hover:bg-earth-100 ${
                key === value ? "bg-brand/10 text-brand ring-1 ring-brand/30" : "text-earth-700"
              }`}
            >
              <ListIcon name={key} kind={kind} className="h-4 w-4" />
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Only the icons a host picked for items still in the list — the rest are auto-picked on render. */
function pickedIcons(labels: string[], icons: Record<string, string>): Record<string, string> {
  return Object.fromEntries(labels.filter((label) => icons[label]).map((label) => [label, icons[label]]));
}

const MONTH_KEYS = ["1","2","3","4","5","6","7","8","9","10","11","12"] as const;
/** The page's cards, in order, for the jump row (each Card carries id="hs-<key>"). */
const SECTION_KEYS = [
  "basicInfo", "locationInfo", "checkInOutTimes", "amenities", "prohibitions", "checkInInfoTitle",
  "policiesTitle", "faqTitle", "depositSettings", "socialMedia", "images",
] as const;

export default function HomestayPage() {
  const t = useTranslations("dashboardHomestay");
  const tc = useTranslations("common");
  const te = useTranslations("errorPage");
  const [homestay, setHomestay] = useState<HomestayData | null>(null);
  const [hostId, setHostId] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [hostName, setHostName] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [isNew, setIsNew] = useState(false);

  // Confirm delete dialog state
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmMessage, setConfirmMessage] = useState("");
  const confirmCallbackRef = useRef<(() => void) | null>(null);

  const showConfirm = (message: string, onConfirm: () => void) => {
    setConfirmMessage(message);
    confirmCallbackRef.current = onConfirm;
    setConfirmOpen(true);
  };

  // Form state
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [tagline, setTagline] = useState("");
  const [location, setLocation] = useState("");
  const [mapEmbedUrl, setMapEmbedUrl] = useState("");
  const mapNotEmbed = mapEmbedUrl.trim() !== "" && !isMapEmbedUrl(mapEmbedUrl);
  const [amenities, setAmenities] = useState<string[]>([]);
  const [customAmenity, setCustomAmenity] = useState("");
  const [prohibitions, setProhibitions] = useState<string[]>([]);
  const [customProhibition, setCustomProhibition] = useState("");
  // Hand-picked icons by label; anything absent gets autoIconKey's choice.
  const [amenityIcons, setAmenityIcons] = useState<Record<string, string>>({});
  const [prohibitionIcons, setProhibitionIcons] = useState<Record<string, string>>({});
  const [checkInTime, setCheckInTime] = useState("14:00");
  const [checkOutTime, setCheckOutTime] = useState("11:00");
  const [heroImageUrl, setHeroImageUrl] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [gallery, setGallery] = useState<string[]>([]);
  const [uploadingHero, setUploadingHero] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingGallery, setUploadingGallery] = useState(false);
  const [facebookUrl, setFacebookUrl] = useState("");
  const [tiktokUrl, setTiktokUrl] = useState("");
  const [instagramUrl, setInstagramUrl] = useState("");
  const [lineId, setLineId] = useState("");
  const [checkInInfo, setCheckInInfo] = useState("");
  const [policies, setPolicies] = useState("");
  const [faq, setFaq] = useState<{ question: string; answer: string }[]>([]);
  const [showSlugWarning, setShowSlugWarning] = useState(false);
  const [depositAmount, setDepositAmount] = useState(0);
  const [depositByMonth, setDepositByMonth] = useState<Record<string, number>>({});
  const [cancellationDays, setCancellationDays] = useState(0);
  const [bookingDraftHours, setBookingDraftHours] = useState(1);
  const [guestBookingMode, setGuestBookingMode] = useState<GuestBookingMode>("normal");
  const heroInputRef = useRef<HTMLInputElement>(null);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  // Everything handleSave writes. Equal to savedSnapshot = nothing to lose.
  const snapshot = JSON.stringify([
    name, slug, description, tagline, location, mapEmbedUrl, amenities, prohibitions,
    amenityIcons, prohibitionIcons, checkInTime, checkOutTime, heroImageUrl, logoUrl, gallery,
    facebookUrl, tiktokUrl, instagramUrl, lineId, checkInInfo, policies, faq,
    depositAmount, depositByMonth, cancellationDays, bookingDraftHours, guestBookingMode,
  ]);
  const [savedSnapshot, setSavedSnapshot] = useState<string | null>(null);
  // Baseline = the form as first loaded (set during render, React's "adjust state on change" pattern).
  if (!loading && savedSnapshot === null) setSavedSnapshot(snapshot);
  const dirty = savedSnapshot !== null && snapshot !== savedSnapshot;
  const leaveGuard = useUnsavedChangesGuard(dirty);

  useEffect(() => {
    const fetch = async () => {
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
        supabase
          .from("hosts")
          .select("id, name, deposit_amount, deposit_by_month, cancellation_days, booking_draft_hours, guest_booking_mode")
          .single(),
      ]);
      if (!user) return;
      setUserId(user.id);

      if (hostError) { setLoadError(true); setLoading(false); return; }

      const host = hostRow as { id: string; name: string; deposit_amount: number; deposit_by_month: Record<string, number> | null; cancellation_days: number; booking_draft_hours: number | null; guest_booking_mode: string | null } | null;
      if (!host) {
        setLoading(false);
        return;
      }

      setHostId(host.id);
      setHostName(host.name);
      setDepositAmount(host.deposit_amount || 0);
      setDepositByMonth(host.deposit_by_month || {});
      setCancellationDays(host.cancellation_days || 0);
      // `??`, not `||`: 0 is a real setting here (feature off), so `||`
      // would silently turn it back into the default on every save.
      setBookingDraftHours(host.booking_draft_hours ?? 1);
      setGuestBookingMode(guestBookingModeOf(host));

      // maybeSingle: no row is a new host (create form), an error is not.
      const { data, error: homestayError } = await supabase
        .from("homestays")
        .select("*")
        .eq("host_id", host.id)
        .limit(1)
        .maybeSingle();
      if (homestayError) { setLoadError(true); setLoading(false); return; }

      if (data) {
        const h = data as unknown as HomestayData;
        setHomestay(h);
        setName(h.name);
        setSlug(h.slug);
        setDescription(h.description);
        setTagline(h.tagline || "");
        setLocation(h.location);
        setMapEmbedUrl(h.map_embed_url || "");
        setAmenities(h.amenities || []);
        setProhibitions(h.prohibitions || []);
        setAmenityIcons(h.amenity_icons || {});
        setProhibitionIcons(h.prohibition_icons || {});
        setCheckInTime(h.check_in_time || "14:00");
        setCheckOutTime(h.check_out_time || "11:00");
        setHeroImageUrl(h.hero_image_url || "");
        setLogoUrl(h.logo_url || "");
        setGallery(h.gallery || []);
        setFacebookUrl(h.facebook_url || "");
        setTiktokUrl(h.tiktok_url || "");
        setInstagramUrl(h.instagram_url || "");
        setLineId(h.line_id || "");
        setCheckInInfo(h.check_in_info || "");
        setPolicies(h.policies || "");
        setFaq(Array.isArray(h.faq) ? h.faq : []);
      } else {
        setIsNew(true);
      }

      setLoading(false);
    };
    fetch();
  }, []);

  const generateSlug = (n: string) => {
    return n
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
  };

  const toggleAmenity = (amenity: string) => {
    setAmenities((prev) =>
      prev.includes(amenity) ? prev.filter((a) => a !== amenity) : [...prev, amenity]
    );
  };

  const addCustomAmenity = () => {
    const value = customAmenity.trim();
    if (!value) return;
    if (amenities.includes(value)) {
      setCustomAmenity("");
      return;
    }
    setAmenities((prev) => [...prev, value]);
    setCustomAmenity("");
  };

  const removeAmenity = (amenity: string) => {
    setAmenities((prev) => prev.filter((a) => a !== amenity));
  };

  const toggleProhibition = (item: string) => {
    setProhibitions((prev) =>
      prev.includes(item) ? prev.filter((p) => p !== item) : [...prev, item]
    );
  };

  const addCustomProhibition = () => {
    const value = customProhibition.trim();
    if (!value) return;
    if (prohibitions.includes(value)) {
      setCustomProhibition("");
      return;
    }
    setProhibitions((prev) => [...prev, value]);
    setCustomProhibition("");
  };

  const removeProhibition = (item: string) => {
    setProhibitions((prev) => prev.filter((p) => p !== item));
  };

  const addFaqItem = () => {
    setFaq((prev) => [...prev, { question: "", answer: "" }]);
  };

  const removeFaqItem = (index: number) => {
    setFaq((prev) => prev.filter((_, i) => i !== index));
  };

  const updateFaqItem = (index: number, field: "question" | "answer", value: string) => {
    setFaq((prev) => prev.map((it, i) => (i === index ? { ...it, [field]: value } : it)));
  };

  const moveFaqItem = (index: number, delta: -1 | 1) => {
    setFaq((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const uploadFile = async (file: File, folder: string): Promise<string | null> => {
    const supabase = createClient();
    const ext = file.name.split(".").pop();
    const path = `${hostId}/${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

    const { error } = await supabase.storage
      .from("homestay-photos")
      .upload(path, file);

    if (error) {
      console.error("Upload error:", error);
      return null;
    }

    const { data: { publicUrl } } = supabase.storage
      .from("homestay-photos")
      .getPublicUrl(path);

    return publicUrl;
  };

  const handleHeroUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !hostId) return;

    setUploadingHero(true);
    try {
      const compressed = await compressImage(file, PHOTO_OPTIONS);
      const url = await uploadFile(compressed, "hero");
      if (url) {
        setHeroImageUrl(url);
        toast.success(t("uploadSuccess"));
      } else {
        toast.error(t("errorUpload"));
      }
    } catch {
      toast.error(t("errorUpload"));
    } finally {
      setUploadingHero(false);
      if (heroInputRef.current) heroInputRef.current.value = "";
    }
  };

  const handleGalleryUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || !hostId) return;

    // Check if already at limit
    if (gallery.length >= 15) {
      toast.error(t("errorImageLimitReached"));
      if (galleryInputRef.current) galleryInputRef.current.value = "";
      return;
    }

    // Calculate remaining slots
    const remainingSlots = 15 - gallery.length;
    const filesToUpload = Array.from(files).slice(0, remainingSlots);

    // Show warning if trying to upload more than allowed
    if (files.length > remainingSlots) {
      toast.error(t("errorImageLimit"));
    }

    setUploadingGallery(true);
    try {
      const urls: string[] = [];
      for (const file of filesToUpload) {
        const compressed = await compressImage(file, PHOTO_OPTIONS);
        const url = await uploadFile(compressed, "gallery");
        if (url) urls.push(url);
      }
      if (urls.length > 0) {
        setGallery((prev) => [...prev, ...urls]);
        toast.success(t("uploadSuccess"));
      }
      if (urls.length < filesToUpload.length) {
        toast.error(t("errorUpload"));
      }
    } catch {
      toast.error(t("errorUpload"));
    } finally {
      setUploadingGallery(false);
      if (galleryInputRef.current) galleryInputRef.current.value = "";
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !hostId) return;

    setUploadingLogo(true);
    try {
      const compressed = await compressImage(file, { maxDimension: 512 });
      const url = await uploadFile(compressed, "logo");
      if (url) {
        setLogoUrl(url);
        toast.success(t("uploadSuccess"));
      } else {
        toast.error(t("errorUpload"));
      }
    } catch {
      toast.error(t("errorUpload"));
    } finally {
      setUploadingLogo(false);
      if (logoInputRef.current) logoInputRef.current.value = "";
    }
  };

  const removeHeroImage = () => {
    showConfirm(tc("confirmRemoveImage"), () => {
      setHeroImageUrl("");
    });
  };

  const removeLogoImage = () => {
    showConfirm(tc("confirmRemoveImage"), () => {
      setLogoUrl("");
    });
  };

  const removeGalleryImage = (index: number) => {
    showConfirm(tc("confirmRemoveImage"), () => {
      setGallery((prev) => prev.filter((_, i) => i !== index));
    });
  };

  const slugHasChanged = !isNew && homestay && slug.trim() !== homestay.slug;

  const handleSave = async () => {
    if (!hostId) return;
    if (!name.trim() || !slug.trim() || !location.trim()) {
      toast.error(t("errorRequired"));
      return;
    }

    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug.trim())) {
      toast.error(t("errorSlugFormat"));
      return;
    }

    // Check for duplicate slug and name
    setSaving(true);
    try {
      const supabase = createClient();
      const currentId = isNew ? null : homestay?.id;

      const [{ data: slugMatch }, { data: nameMatch }] = await Promise.all([
        supabase
          .from("homestays")
          .select("id")
          .eq("slug", slug.trim())
          .limit(1)
          .maybeSingle(),
        supabase
          .from("homestays")
          .select("id")
          .eq("name", name.trim())
          .limit(1)
          .maybeSingle(),
      ]);

      if (slugMatch && (slugMatch as { id: string }).id !== currentId) {
        toast.error(t("errorSlugDuplicate"));
        setSaving(false);
        return;
      }
      if (nameMatch && (nameMatch as { id: string }).id !== currentId) {
        toast.error(t("errorNameDuplicate"));
        setSaving(false);
        return;
      }
    } catch {
      toast.error(t("errorSave"));
      setSaving(false);
      return;
    }

    // If slug changed on an existing homestay, show confirmation first
    if (slugHasChanged && !showSlugWarning) {
      setSaving(false);
      setShowSlugWarning(true);
      return;
    }

    setShowSlugWarning(false);
    try {
      const supabase = createClient();
      const payload = {
        host_id: hostId,
        slug: slug.trim(),
        name: name.trim(),
        description: description.trim(),
        tagline: tagline.trim() || null,
        location: location.trim(),
        map_embed_url: mapEmbedUrl.trim() || null,
        amenities,
        prohibitions,
        amenity_icons: pickedIcons(amenities, amenityIcons),
        prohibition_icons: pickedIcons(prohibitions, prohibitionIcons),
        check_in_time: checkInTime || "14:00",
        check_out_time: checkOutTime || "11:00",
        hero_image_url: heroImageUrl.trim() || null,
        logo_url: logoUrl.trim() || null,
        gallery,
        facebook_url: facebookUrl.trim() || null,
        tiktok_url: tiktokUrl.trim() || null,
        instagram_url: instagramUrl.trim() || null,
        line_id: lineId.trim() || null,
        check_in_info: checkInInfo.trim() || null,
        policies: policies.trim() || null,
        faq: faq
          .map((item) => ({
            question: item.question.trim(),
            answer: item.answer.trim(),
          }))
          .filter((item) => item.question.length > 0 || item.answer.length > 0),
      };

      const wasNew = isNew;
      if (isNew) {
        const { data, error } = await supabase
          .from("homestays")
          .insert({ ...payload, created_by: hostName || userId } as never)
          .select()
          .single();
        if (error) {
          toast.error(t("errorSave"));
          console.error("Insert homestay error:", error);
          return;
        }
        setHomestay(data as unknown as HomestayData);
        setIsNew(false);
        logClientEvent({ homestay_id: (data as unknown as { id: string }).id, entity_type: "homestay", entity_id: (data as unknown as { id: string }).id, event_type: "PROPERTY_CREATED", data: { name: name.trim(), slug: slug.trim() } });
      } else if (homestay) {
        // Save old slug to redirects table before updating
        if (slug.trim() !== homestay.slug) {
          await supabase
            .from("homestay_slug_redirects" as never)
            .upsert({ homestay_id: homestay.id, old_slug: homestay.slug, created_by: hostName || userId } as never, { onConflict: "old_slug" });
        }

        const { error } = await supabase
          .from("homestays")
          .update({ ...payload, updated_by: hostName || userId } as never)
          .eq("id", homestay.id);
        if (error) {
          toast.error(t("errorSave"));
          console.error("Update homestay error:", error);
          return;
        }
        logClientEvent({ homestay_id: homestay.id, entity_type: "homestay", entity_id: homestay.id, event_type: "PROPERTY_UPDATED", data: { name: name.trim(), slug: slug.trim() } });
        setHomestay({ ...homestay, ...payload } as HomestayData);
      }

      // Save host-level deposit/cancellation settings
      const { error: hostError } = await supabase
        .from("hosts")
        .update({
          deposit_amount: depositAmount,
          deposit_by_month: Object.keys(depositByMonth).length > 0 ? depositByMonth : null,
          cancellation_days: cancellationDays,
          booking_draft_hours: bookingDraftHours,
          guest_booking_mode: guestBookingMode,
          updated_by: hostName || userId,
        } as never)
        .eq("id", hostId);

      // Before the error check: the homestay row above is already written.
      refreshGuestPages();

      if (hostError) {
        toast.error(t("errorSave"));
        console.error("Update host deposit/cancellation error:", hostError);
        return;
      }

      setSavedSnapshot(snapshot); // this render's values are what was just written
      toast.success(wasNew ? t("created") : t("saved"));
    } catch {
      toast.error(t("errorSave"));
    } finally {
      setSaving(false);
    }
  };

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
        <Skeleton className="h-7 w-48 mb-6" />
        <div className="space-y-6">
          {/* Basic Info skeleton */}
          <Card>
            <CardHeader><Skeleton className="h-5 w-32" /></CardHeader>
            <CardContent className="space-y-4">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="space-y-2">
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-10 w-full rounded-md" />
                </div>
              ))}
            </CardContent>
          </Card>
          {/* Location skeleton */}
          <Card>
            <CardHeader><Skeleton className="h-5 w-36" /></CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-10 w-full rounded-md" />
              </div>
              <div className="space-y-2">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-10 w-full rounded-md" />
              </div>
            </CardContent>
          </Card>
          {/* Amenities skeleton */}
          <Card>
            <CardHeader><Skeleton className="h-5 w-28" /></CardHeader>
            <CardContent>
              <div className="flex flex-wrap gap-2">
                {[1, 2, 3, 4, 5, 6].map((i) => (
                  <Skeleton key={i} className="h-7 w-20 rounded-full" />
                ))}
              </div>
            </CardContent>
          </Card>
          {/* Images skeleton */}
          <Card>
            <CardHeader><Skeleton className="h-5 w-24" /></CardHeader>
            <CardContent className="space-y-4">
              <Skeleton className="h-20 w-20 rounded-lg" />
              <Skeleton className="h-48 w-full rounded-lg" />
            </CardContent>
          </Card>
          <Skeleton className="h-11 w-full rounded-md" />
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-xl font-bold text-earth-900 mb-4">
        {isNew ? t("createTitle") : t("editTitle")}
      </h1>

      {/* A long form on a phone: jump straight to a section. Sticks under the phone top bar. */}
      <nav
        aria-label={t("sections")}
        className="sticky top-14 z-10 -mx-4 mb-6 border-b border-earth-200 bg-earth-50 px-4 py-2 sm:mx-0 sm:px-0 lg:top-0"
      >
        <ul className="flex gap-2 overflow-x-auto">
          {SECTION_KEYS.map((key) => (
            <li key={key} className="shrink-0">
              <a
                href={`#hs-${key}`}
                className="inline-flex min-h-9 items-center rounded-full border border-earth-300 bg-white px-3 text-sm text-earth-800 hover:border-earth-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              >
                {t(key)}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <div className="space-y-6">
        {/* Basic Info */}
        <Card id="hs-basicInfo" className="scroll-mt-28 lg:scroll-mt-16">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Home className="h-4 w-4" />
              {t("basicInfo")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="homestay-name">{t("name")}</Label>
              <Input id="homestay-name"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (isNew) setSlug(generateSlug(e.target.value));
                }}
                placeholder={t("namePlaceholder")}
              />
            </div>

            <div className="space-y-2">
              <Label className="flex items-center gap-2">
                <Globe className="h-3.5 w-3.5" />
                {t("slug")}
              </Label>
              <Input
                value={slug}
                onChange={(e) => {
                  const v = e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "");
                  setSlug(v);
                }}
                placeholder="my-homestay"
              />
              <p className="text-xs text-earth-600">
                {t("slugHint")}: peaksnature.com/{slug || "my-homestay"}
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="homestay-tagline">{t("tagline")}</Label>
              <Input id="homestay-tagline"
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
                placeholder={t("taglinePlaceholder")}
              />
            </div>

            <div className="space-y-2">
              <Label id="hs-description-label" className="flex items-center gap-2">
                <FileText className="h-3.5 w-3.5" />
                {t("description")}
              </Label>
              <RichTextEditor
                ariaLabelledBy="hs-description-label"
                value={description}
                onChange={setDescription}
                placeholder={t("descriptionPlaceholder")}
              />
            </div>
          </CardContent>
        </Card>

        {/* Location & Map */}
        <Card id="hs-locationInfo" className="scroll-mt-28 lg:scroll-mt-16">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <MapPin className="h-4 w-4" />
              {t("locationInfo")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="homestay-location">{t("location")}</Label>
              <Input id="homestay-location"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder={t("locationPlaceholder")}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="homestay-mapEmbedUrl">{t("mapEmbedUrl")}</Label>
              <Input id="homestay-mapEmbedUrl"
                value={mapEmbedUrl}
                onChange={(e) => setMapEmbedUrl(e.target.value)}
                placeholder={t("mapEmbedUrlPlaceholder")}
                aria-describedby={mapNotEmbed ? "homestay-mapEmbedUrl-warning" : undefined}
              />
              <p className="text-xs text-earth-600">
                {t("mapEmbedUrlHint")}
              </p>
              {/* The homestay page shows only an embed link; a share link would be no map at all (re-critique 2026-12-16). */}
              {mapNotEmbed && (
                <p id="homestay-mapEmbedUrl-warning" className="text-xs text-amber-800">
                  {t("mapEmbedUrlNotEmbed")}
                </p>
              )}
            </div>

            {isMapEmbedUrl(mapEmbedUrl) && (
              <div className="overflow-hidden rounded-lg border">
                <iframe
                  src={mapEmbedUrl}
                  className="h-56 w-full"
                  loading="lazy"
                  allowFullScreen
                  referrerPolicy="no-referrer-when-downgrade"
                  title={t("mapEmbedUrl")}
                />
              </div>
            )}
          </CardContent>
        </Card>

        {/* Check-in / Check-out Times */}
        <Card id="hs-checkInOutTimes" className="scroll-mt-28 lg:scroll-mt-16">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Clock className="h-4 w-4" />
              {t("checkInOutTimes")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="homestay-checkInTime">{t("checkInTime")}</Label>
                <Input id="homestay-checkInTime"
                  type="time"
                  value={checkInTime}
                  onChange={(e) => setCheckInTime(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="homestay-checkOutTime">{t("checkOutTime")}</Label>
                <Input id="homestay-checkOutTime"
                  type="time"
                  value={checkOutTime}
                  onChange={(e) => setCheckOutTime(e.target.value)}
                />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Amenities */}
        <Card id="hs-amenities" className="scroll-mt-28 lg:scroll-mt-16">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Tag className="h-4 w-4" />
              {t("amenities")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Selected amenities */}
            {amenities.length > 0 && (
              <div>
                <Label className="mb-2 block text-sm text-earth-600">{t("selectedAmenities")}</Label>
                <div className="flex flex-wrap gap-2">
                  {amenities.map((a) => (
                    <Badge
                      key={a}
                      className="cursor-pointer pl-1 pr-1 hover:brightness-90 bg-brand max-w-full whitespace-normal text-left shrink"
                    >
                      <IconPicker
                        value={amenityIcons[a] || autoIconKey(a, "amenity")}
                        kind="amenity"
                        label={t("changeIcon")}
                        onChange={(key) => setAmenityIcons((prev) => ({ ...prev, [a]: key }))}
                      />
                      {a}
                      <button
                        type="button"
                        className="-my-1 ml-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full hover:brightness-75"
                        aria-label={`${t("remove")} ${a}`} onClick={() => removeAmenity(a)}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </Badge>
                  ))}
                </div>
              </div>
            )}

            {/* Add custom amenity */}
            <div>
              <Label htmlFor="homestay-addCustomAmenity" className="mb-2 block text-sm text-earth-600">{t("addCustomAmenity")}</Label>
              <div className="flex gap-2">
                <Input id="homestay-addCustomAmenity"
                  value={customAmenity}
                  onChange={(e) => setCustomAmenity(e.target.value)}
                  placeholder={t("customAmenityPlaceholder")}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addCustomAmenity();
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label={t("addCustomAmenity")} onClick={addCustomAmenity}
                  disabled={!customAmenity.trim()}
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            </div>

            {/* Common amenities quick-add */}
            <div>
              <Label className="mb-2 block text-sm text-earth-600">{t("commonAmenities")}</Label>
              <div className="flex flex-wrap gap-2">
                {AMENITY_PRESETS.filter((a) => !amenities.includes(a)).map((a) => (
                  <Badge key={a} variant="outline" asChild className="min-h-8 max-w-full shrink cursor-pointer justify-start whitespace-normal text-left hover:bg-earth-100 [&>svg]:shrink-0">
                    {/* A real button (keyboard). Classes sit on Badge so cn() beats its whitespace-nowrap: Slot only concatenates. */}
                    <button
                      type="button"
                      onClick={() => toggleAmenity(a)}
                    >
                      <Plus className="mr-0.5 h-3 w-3" />
                      <ListIcon name={autoIconKey(a, "amenity")} kind="amenity" className="text-earth-600" />
                      <span className="min-w-0">{a}</span>
                    </button>
                  </Badge>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Prohibitions / House Rules */}
        <Card id="hs-prohibitions" className="scroll-mt-28 lg:scroll-mt-16">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldAlert className="h-4 w-4" />
              {t("prohibitions")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Selected prohibitions */}
            {prohibitions.length > 0 && (
              <div>
                <Label className="mb-2 block text-sm text-earth-600">{t("selectedProhibitions")}</Label>
                <div className="flex flex-wrap gap-2">
                  {prohibitions.map((p) => (
                    <Badge
                      key={p}
                      className="cursor-pointer pl-1 pr-1 hover:brightness-90 bg-brand max-w-full whitespace-normal text-left shrink"
                    >
                      <IconPicker
                        value={prohibitionIcons[p] || autoIconKey(p, "rule")}
                        kind="rule"
                        label={t("changeIcon")}
                        onChange={(key) => setProhibitionIcons((prev) => ({ ...prev, [p]: key }))}
                      />
                      {p}
                      <button
                        type="button"
                        className="-my-1 ml-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full hover:brightness-75"
                        aria-label={`${t("remove")} ${p}`} onClick={() => removeProhibition(p)}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </Badge>
                  ))}
                </div>
              </div>
            )}

            {/* Add custom prohibition */}
            <div>
              <Label htmlFor="homestay-addCustomProhibition" className="mb-2 block text-sm text-earth-600">{t("addCustomProhibition")}</Label>
              <div className="flex gap-2">
                <Input id="homestay-addCustomProhibition"
                  value={customProhibition}
                  onChange={(e) => setCustomProhibition(e.target.value)}
                  placeholder={t("customProhibitionPlaceholder")}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addCustomProhibition();
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label={t("addCustomProhibition")} onClick={addCustomProhibition}
                  disabled={!customProhibition.trim()}
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            </div>

            {/* Common prohibitions quick-add */}
            <div>
              <Label className="mb-2 block text-sm text-earth-600">{t("commonProhibitions")}</Label>
              <div className="flex flex-wrap gap-2">
                {RULE_PRESETS.filter((p) => !prohibitions.includes(p)).map((p) => (
                  <Badge key={p} variant="outline" asChild className="min-h-8 max-w-full shrink cursor-pointer justify-start whitespace-normal text-left hover:bg-earth-100 [&>svg]:shrink-0">
                    {/* A real button (keyboard). Classes sit on Badge so cn() beats its whitespace-nowrap: Slot only concatenates. */}
                    <button
                      type="button"
                      onClick={() => toggleProhibition(p)}
                    >
                      <Plus className="mr-0.5 h-3 w-3" />
                      <ListIcon name={autoIconKey(p, "rule")} kind="rule" className="text-earth-600" />
                      <span className="min-w-0">{p}</span>
                    </button>
                  </Badge>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Check-in Information */}
        <Card id="hs-checkInInfoTitle" className="scroll-mt-28 lg:scroll-mt-16">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Info className="h-4 w-4" />
              {t("checkInInfoTitle")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <Label id="hs-checkin-info-label" className="text-sm text-earth-600">{t("checkInInfoHint")}</Label>
            <RichTextEditor
              ariaLabelledBy="hs-checkin-info-label"
              value={checkInInfo}
              onChange={setCheckInInfo}
              placeholder={t("checkInInfoPlaceholder")}
            />
          </CardContent>
        </Card>

        {/* Policies */}
        <Card id="hs-policiesTitle" className="scroll-mt-28 lg:scroll-mt-16">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Shield className="h-4 w-4" />
              {t("policiesTitle")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <Label id="hs-policies-label" className="text-sm text-earth-600">{t("policiesHint")}</Label>
            <RichTextEditor
              ariaLabelledBy="hs-policies-label"
              value={policies}
              onChange={setPolicies}
              placeholder={t("policiesPlaceholder")}
            />
          </CardContent>
        </Card>

        {/* FAQ */}
        <Card id="hs-faqTitle" className="scroll-mt-28 lg:scroll-mt-16">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <HelpCircle className="h-4 w-4" />
              {t("faqTitle")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-earth-600">{t("faqHint")}</p>
            {faq.length === 0 ? (
              <p className="rounded-lg border border-dashed border-earth-300 px-3 py-6 text-center text-sm text-earth-600">
                {t("faqEmpty")}
              </p>
            ) : (
              <div className="space-y-3">
                {faq.map((item, i) => (
                  <div
                    key={i}
                    className="rounded-lg border border-earth-200 bg-earth-50/50 p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-earth-600">#{i + 1}</span>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          disabled={i === 0}
                          onClick={() => moveFaqItem(i, -1)}
                          aria-label={t("faqMoveUp")}
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          disabled={i === faq.length - 1}
                          onClick={() => moveFaqItem(i, 1)}
                          aria-label={t("faqMoveDown")}
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-red-600 hover:text-red-700"
                          onClick={() => removeFaqItem(i)}
                          aria-label={t("faqRemove")}
                        >
                          <X className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor={`faq-question-${i}`} className="text-xs text-earth-600">{t("faqQuestion")}</Label>
                      <Input
                        id={`faq-question-${i}`}
                        value={item.question}
                        onChange={(e) => updateFaqItem(i, "question", e.target.value)}
                        placeholder={t("faqQuestionPlaceholder")}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor={`faq-answer-${i}`} className="text-xs text-earth-600">{t("faqAnswer")}</Label>
                      <Textarea
                        id={`faq-answer-${i}`}
                        value={item.answer}
                        rows={3}
                        onChange={(e) => updateFaqItem(i, "answer", e.target.value)}
                        placeholder={t("faqAnswerPlaceholder")}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
            <Button type="button" variant="outline" onClick={addFaqItem}>
              <Plus className="mr-2 h-4 w-4" />
              {t("faqAdd")}
            </Button>
          </CardContent>
        </Card>

        {/* Deposit & Cancellation */}
        <Card id="hs-depositSettings" className="scroll-mt-28 lg:scroll-mt-16">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Calendar className="h-4 w-4" />
              {t("depositSettings")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="space-y-2">
              <Label htmlFor="host-deposit" className="flex items-center gap-2">
                <CreditCard className="h-3.5 w-3.5" />
                {t("defaultDeposit")}
              </Label>
              <Input
                id="host-deposit"
                type="number"
                min={0}
                value={depositAmount || ""}
                onChange={(e) => setDepositAmount(parseInt(e.target.value) || 0)}
                placeholder={t("depositPlaceholder")}
              />
              <p className="text-xs text-earth-600">{t("defaultDepositHint")}</p>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-sm">{t("monthlyDeposit")}</Label>
                <button
                  type="button"
                  className="text-xs font-medium hover:opacity-80 transition-opacity text-brand"
                  onClick={() => {
                    const filled: Record<string, number> = {};
                    MONTH_KEYS.forEach((m) => { filled[m] = depositAmount; });
                    setDepositByMonth(filled);
                  }}
                >
                  {t("applyToAll")}
                </button>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {MONTH_KEYS.map((m) => (
                  <div key={m} className="space-y-1">
                    <label className="text-xs text-earth-600 block text-center">
                      {t(`month${m}`)}
                    </label>
                    <Input
                      type="number"
                      min={0}
                      className="h-10 text-center px-1"
                      value={depositByMonth[m] ?? ""}
                      onChange={(e) => {
                        const val = parseInt(e.target.value) || 0;
                        setDepositByMonth((prev) => {
                          const next = { ...prev };
                          if (val > 0) {
                            next[m] = val;
                          } else {
                            delete next[m];
                          }
                          return next;
                        });
                      }}
                      placeholder={depositAmount > 0 ? String(depositAmount) : "0"}
                    />
                  </div>
                ))}
              </div>
              <p className="text-xs text-earth-600">{t("monthlyDepositHint")}</p>
            </div>

            <div className="border-t pt-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-medium">
                <AlertTriangle className="h-4 w-4 text-brand" />
                {t("cancellationPolicy")}
              </div>
              <div className="space-y-2">
                <Label className="text-sm">{t("cancellationDays")}</Label>
                <div className="flex flex-wrap gap-2">
                  {[0, 3, 7, 15, 30].map((days) => (
                    <button
                      key={days}
                      type="button"
                      aria-pressed={cancellationDays === days}
                      className={`min-h-9 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${
                        cancellationDays === days ? "border-brand bg-brand text-white" : "border-earth-300 text-earth-800 hover:border-earth-400"
                      }`}
                      onClick={() => setCancellationDays(days)}
                    >
                      {days === 0 ? t("cancellationDisabled") : t("cancellationDaysLabel", { days })}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-earth-600">{t("cancellationDaysHint")}</p>
              </div>
            </div>

            <div className="border-t pt-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-medium">
                <History className="h-4 w-4 text-brand" />
                {t("resumeDrafts")}
              </div>
              <div className="space-y-2">
                <Label className="text-sm">{t("resumeDraftHours")}</Label>
                <div className="flex flex-wrap gap-2">
                  {[0, 1, 3, 6, 24, 72, 168].map((hours) => (
                    <button
                      key={hours}
                      type="button"
                      aria-pressed={bookingDraftHours === hours}
                      className={`min-h-9 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${
                        bookingDraftHours === hours ? "border-brand bg-brand text-white" : "border-earth-300 text-earth-800 hover:border-earth-400"
                      }`}
                      onClick={() => setBookingDraftHours(hours)}
                    >
                      {hours === 0
                        ? t("resumeDraftDisabled")
                        : hours < 24
                          ? t("resumeDraftHoursLabel", { hours })
                          : t("resumeDraftDaysLabel", { days: hours / 24 })}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-earth-600">{t("resumeDraftHoursHint")}</p>
              </div>
            </div>

            <GuestBookingModeField
              value={guestBookingMode}
              onChange={setGuestBookingMode}
              facebookUrl={facebookUrl}
            />
          </CardContent>
        </Card>

        {/* Social Media */}
        <Card id="hs-socialMedia" className="scroll-mt-28 lg:scroll-mt-16">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Share2 className="h-4 w-4" />
              {t("socialMedia")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-xs text-earth-600">{t("socialMediaHint")}</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="homestay-facebookUrl">{t("facebookUrl")}</Label>
                <Input id="homestay-facebookUrl"
                  value={facebookUrl}
                  onChange={(e) => setFacebookUrl(e.target.value)}
                  placeholder={t("facebookPlaceholder")}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="homestay-instagramUrl">{t("instagramUrl")}</Label>
                <Input id="homestay-instagramUrl"
                  value={instagramUrl}
                  onChange={(e) => setInstagramUrl(e.target.value)}
                  placeholder={t("instagramPlaceholder")}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="homestay-tiktokUrl">{t("tiktokUrl")}</Label>
                <Input id="homestay-tiktokUrl"
                  value={tiktokUrl}
                  onChange={(e) => setTiktokUrl(e.target.value)}
                  placeholder={t("tiktokPlaceholder")}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="homestay-lineId">{t("lineId")}</Label>
                <Input id="homestay-lineId"
                  value={lineId}
                  onChange={(e) => setLineId(e.target.value)}
                  placeholder={t("lineIdPlaceholder")}
                />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Images */}
        <Card id="hs-images" className="scroll-mt-28 lg:scroll-mt-16">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ImageIcon className="h-4 w-4" />
              {t("images")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            {/* Logo upload */}
            <div className="space-y-2">
              <Label>{t("logo")}</Label>
              {logoUrl ? (
                <div className="group relative inline-block overflow-hidden rounded-lg border">
                  <button
                    type="button"
                    className="block"
                    onClick={() => logoInputRef.current?.click()}
                  >
                    <Image
                      src={logoUrl}
                      alt="Logo preview"
                      width={80}
                      height={80}
                      className="h-20 w-20 object-cover"
                    />
                    <span className="sr-only">{t("replace")}</span>
                  </button>
                  <div className="pointer-events-none absolute inset-0 hidden items-center justify-center bg-black/40 opacity-0 transition-opacity group-hover:opacity-100 pointer-fine:flex">
                    <Upload className="h-5 w-5 text-white" />
                  </div>
                  <button
                    type="button"
                    onClick={removeLogoImage}
                    className="absolute right-1 top-1 rounded-full bg-black/60 p-1.5 text-white opacity-100 transition-opacity pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100"
                  >
                    <X className="h-3 w-3" />
                    <span className="sr-only">{t("remove")}</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  aria-label={t("logo")}
                  disabled={uploadingLogo}
                  className="flex h-20 w-20 cursor-pointer items-center justify-center rounded-lg border-2 border-dashed border-earth-200 transition-colors hover:border-brand/40 hover:bg-brand/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 disabled:cursor-wait"
                  onClick={() => logoInputRef.current?.click()}
                >
                  {uploadingLogo ? (
                    <Loader2 className="h-6 w-6 animate-spin text-earth-600" />
                  ) : (
                    <Upload className="h-6 w-6 text-earth-600" />
                  )}
                </button>
              )}
              <p className="text-xs text-earth-600">{t("logoHint")}</p>
              <input
                ref={logoInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleLogoUpload}
              />
            </div>

            {/* Hero image upload */}
            <div className="space-y-2">
              <Label>{t("heroImage")}</Label>
              {heroImageUrl ? (
                <div className="group relative overflow-hidden rounded-lg border">
                  <button
                    type="button"
                    className="block w-full"
                    onClick={() => heroInputRef.current?.click()}
                  >
                    <Image
                      src={heroImageUrl}
                      alt="Hero preview"
                      width={800}
                      height={192}
                      className="h-48 w-full object-cover"
                    />
                    <span className="sr-only">{t("replace")}</span>
                  </button>
                  <div className="pointer-events-none absolute inset-0 hidden items-center justify-center gap-1.5 bg-black/40 opacity-0 transition-opacity group-hover:opacity-100 pointer-fine:flex">
                    <Upload className="h-4 w-4 text-white" />
                    <span className="text-sm font-medium text-white">{t("replace")}</span>
                  </div>
                  <button
                    type="button"
                    onClick={removeHeroImage}
                    className="absolute right-1 top-1 rounded-full bg-black/60 p-1.5 text-white opacity-100 transition-opacity pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100"
                  >
                    <X className="h-3 w-3" />
                    <span className="sr-only">{t("remove")}</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={uploadingHero}
                  className="flex w-full cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-earth-200 py-10 transition-colors hover:border-brand/40 hover:bg-brand/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 disabled:cursor-wait"
                  onClick={() => heroInputRef.current?.click()}
                >
                  {uploadingHero ? (
                    <Loader2 className="h-8 w-8 animate-spin text-earth-600" />
                  ) : (
                    <>
                      <Upload className="h-8 w-8 text-earth-600" />
                      <span className="mt-2 block text-sm font-medium text-earth-700">{t("clickUploadHero")}</span>
                      <span className="mt-1 block text-xs text-earth-600">{t("imageHint")}</span>
                    </>
                  )}
                </button>
              )}
              <input
                ref={heroInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleHeroUpload}
              />
            </div>

            {/* Gallery upload */}
            <div className="space-y-2">
              <Label>{t("gallery")}</Label>
              <button
                type="button"
                disabled={uploadingGallery}
                className="flex w-full cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-earth-200 py-8 transition-colors hover:border-brand/40 hover:bg-brand/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 disabled:cursor-wait"
                onClick={() => galleryInputRef.current?.click()}
              >
                {uploadingGallery ? (
                  <Loader2 className="h-6 w-6 animate-spin text-earth-600" />
                ) : (
                  <>
                    <Upload className="h-6 w-6 text-earth-600" />
                    <span className="mt-2 block text-sm font-medium text-earth-700">{t("clickUploadGallery")}</span>
                    <span className="mt-1 block text-xs text-earth-600">{t("imageHintMulti")}</span>
                  </>
                )}
              </button>
              <input
                ref={galleryInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={handleGalleryUpload}
              />
              {gallery.length > 0 && (
                <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {gallery.map((img, i) => (
                    <div key={i} className="group relative aspect-[4/3] overflow-hidden rounded-lg border">
                      <Image
                        src={img}
                        alt={`${t("gallery")} ${i + 1}`}
                        fill
                        sizes="(max-width: 640px) 33vw, 25vw"
                        className="h-full w-full object-cover"
                      />
                      <button
                        aria-label={tc("removeImage")} onClick={() => removeGalleryImage(i)}
                        className="absolute right-1 top-1 rounded-full bg-black/60 p-1.5 text-white opacity-100 transition-opacity pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Save: pinned to the bottom of the screen while there are unsaved edits */}
        <div
          className={
            dirty
              ? "sticky bottom-0 z-20 -mx-4 flex items-center gap-3 border-t border-earth-200 bg-white px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:mx-0 sm:rounded-t-xl sm:border-x"
              : undefined
          }
        >
          {dirty && (
            <p role="status" className="min-w-0 flex-1 text-sm font-medium text-earth-800">
              {t("unsavedChanges")}
            </p>
          )}
          <Button
            onClick={handleSave}
            disabled={saving}
            className={dirty ? "shrink-0 hover:brightness-90 bg-brand" : "w-full hover:brightness-90 bg-brand"}
            size="lg"
          >
            {saving ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Save className="mr-2 h-4 w-4" />
            )}
            {isNew ? t("create") : t("save")}
          </Button>
        </div>
      </div>

      {/* Leave with unsaved edits */}
      <Dialog open={leaveGuard.pendingHref !== null} onOpenChange={(open) => !open && leaveGuard.stay()}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("leaveTitle")}</DialogTitle>
            <DialogDescription className="text-sm text-earth-700">{t("leaveDesc")}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex gap-2 sm:justify-end">
            <Button variant="outline" onClick={leaveGuard.leave}>
              {t("leaveConfirm")}
            </Button>
            <Button onClick={leaveGuard.stay} className="hover:brightness-90 bg-brand">
              {t("leaveStay")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Slug Change Confirmation Dialog */}
      <Dialog open={showSlugWarning} onOpenChange={setShowSlugWarning}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-500" />
              {t("slugChangeTitle")}
            </DialogTitle>
            <DialogDescription>{t("slugChangeWarning")}</DialogDescription>
          </DialogHeader>
          <div className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">
            <p><strong>{homestay?.slug}</strong> → <strong>{slug.trim()}</strong></p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowSlugWarning(false)}>
              {tc("cancel")}
            </Button>
            <Button
              onClick={handleSave}
              className="text-white hover:brightness-90 bg-brand"
            >
              {t("slugChangeConfirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirm Delete Dialog */}
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Trash2 className="h-4 w-4 text-red-500" />
              {t("confirmDeleteTitle")}
            </DialogTitle>
            <DialogDescription className="text-sm text-earth-700">
              {confirmMessage}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex gap-2 sm:justify-end">
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>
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
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
