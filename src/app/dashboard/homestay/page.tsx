"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  ArrowLeft, CalendarX, ChevronRight, CircleHelp, Clock, CreditCard, ExternalLink, Home, ImageIcon, Info,
  Loader2, MapPin, Share2, ShieldAlert, Tag, Zap, type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { compressImage, PHOTO_OPTIONS } from "@/lib/compress-image";
import { createClient } from "@/lib/supabase/client";
import { fmtTHB } from "@/lib/format-currency";
import { logClientEvent } from "@/lib/history-log-client";
import { isMapEmbedUrl } from "@/lib/map-links";
import { refreshGuestPages } from "@/lib/refresh-guest-pages";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { useUnsavedChangesGuard } from "@/hooks/use-unsaved-changes-guard";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorView } from "@/components/error-view";
import { LocationField, MAX_GALLERY, NameField, PILL_BUTTON, SlugField, TopicForm, type FieldErrors, type PhotoSlot } from "./topic-forms";
import { TOPIC_GROUPS, cleaned, columnsFor, fieldsFrom, isSlug, newHomestayColumns, slugFrom, type Fields, type Topic } from "./topics";

const TOPICS = {
  images: ["images", ImageIcon],
  basic: ["basicInfo", Home],
  location: ["locationInfo", MapPin],
  amenities: ["amenities", Tag],
  social: ["socialMedia", Share2],
  times: ["checkInOutTimes", Clock],
  rules: ["prohibitions", ShieldAlert],
  info: ["checkInInfoTitle", Info],
  faq: ["faqTitle", CircleHelp],
  deposit: ["depositTopic", CreditCard],
  cancellation: ["cancellationTopic", CalendarX],
  mode: ["modeTopic", Zap],
} as const satisfies Record<Topic, readonly [string, LucideIcon]>;

const PRIMARY = "h-11 rounded-full bg-brand px-[18px] text-white hover:bg-brand-hover lg:h-10";
const CARD = "overflow-hidden rounded-[18px] border border-earth-200 bg-white";

/** From lg the list and the open topic sit side by side; below it a topic takes the list's place. */
const isSplit = () => window.matchMedia("(min-width: 1024px)").matches;

type T = ReturnType<typeof useTranslations<"dashboardHomestay">>;

/** One line per topic: what is saved now, or what is still missing. */
function summary(topic: Topic, f: Fields, t: T): { text: string; missing?: boolean } {
  const orMissing = (text: string) => (text ? { text } : { text: t("sumNotSet"), missing: true });
  switch (topic) {
    case "images":
      return f.hero_image_url
        ? { text: t("sumImages", { logo: f.logo_url ? "yes" : "no", count: f.gallery.length }) }
        : { text: t("sumNoHero"), missing: true };
    case "basic":
      return { text: [f.name, f.tagline].filter(Boolean).join(" · ") };
    case "location":
      if (!f.map_embed_url) return { text: t("sumNoMap"), missing: true };
      return isMapEmbedUrl(f.map_embed_url) ? { text: f.location } : { text: t("sumBadMap"), missing: true };
    case "amenities":
      return orMissing(f.amenities.length ? t("sumAmenities", { count: f.amenities.length }) : "");
    case "social":
      return orMissing([f.facebook_url && "Facebook", f.instagram_url && "Instagram", f.tiktok_url && "TikTok", f.line_id && "LINE"].filter(Boolean).join(", "));
    case "times":
      // The database hands back 14:00:00.
      return { text: t("sumTimes", { checkIn: f.check_in_time.slice(0, 5), checkOut: f.check_out_time.slice(0, 5) }) };
    case "rules":
      return orMissing(f.prohibitions.length ? t("sumRules", { count: f.prohibitions.length }) : "");
    case "info":
      return orMissing(f.check_in_info.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim());
    case "faq":
      return orMissing(f.faq.length ? t("sumFaq", { count: f.faq.length }) : "");
    case "deposit": {
      const own = Object.values(f.deposit_by_month).filter((amount) => amount !== f.deposit_amount).length;
      const base = f.deposit_amount > 0 ? fmtTHB(f.deposit_amount) : t("sumNoDeposit");
      return { text: own > 0 ? `${base} · ${t("sumDepositMonths", { count: own })}` : base };
    }
    case "cancellation":
      return { text: f.cancellation_days > 0 ? t("sumCancel", { days: f.cancellation_days }) : t("sumNoCancel") };
    case "mode": {
      const names = { normal: [t("guestBookingModeNormal")], quick: [t("guestBookingModeQuick")], both: [t("guestBookingModeNormal"), t("guestBookingModeQuick")] };
      const hours = f.booking_draft_hours;
      const time = hours < 24 ? t("resumeDraftHoursLabel", { hours }) : t("resumeDraftDaysLabel", { days: hours / 24 });
      return { text: `${names[f.guest_booking_mode].join(" / ")} · ${hours === 0 ? t("sumNoDrafts") : t("sumDrafts", { time })}` };
    }
  }
}

/** Two equal buttons under one question. The first keeps things as they are. */
function AskDialog({ open, title, description, note, stay, go, tone, onStay, onGo }: {
  open: boolean;
  title: string;
  description: string;
  note?: ReactNode;
  stay: string;
  go: string;
  /** Which answer stands out: staying, going ahead, or a delete. */
  tone: "stay" | "go" | "delete";
  onStay: () => void;
  onGo: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onStay()}>
      <DialogContent showCloseButton={false} className="rounded-[18px] sm:max-w-[400px]">
        <DialogHeader className="text-left">
          <DialogTitle className="leading-[1.4]">{title}</DialogTitle>
          <DialogDescription className="text-sm text-earth-700">{description}</DialogDescription>
        </DialogHeader>
        {note && <p className="rounded-[10px] bg-amber-50 px-3 py-2.5 text-sm [overflow-wrap:anywhere] text-amber-800">{note}</p>}
        <DialogFooter className="grid grid-cols-2 gap-2">
          <Button variant="outline" onClick={onStay} className={tone === "stay" ? PRIMARY : PILL_BUTTON}>{stay}</Button>
          <Button variant="outline" onClick={onGo} className={tone === "go" ? PRIMARY : cn(PILL_BUTTON, tone === "delete" && "border-transparent bg-red-700 text-white hover:bg-red-800 hover:text-white")}>{go}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface Account {
  hostId: string;
  /** Who a save is signed with. */
  by: string;
  /** null until the host creates one. */
  homestay: { id: string; slug: string } | null;
}

export default function HomestayPage() {
  const t = useTranslations("dashboardHomestay");
  const tc = useTranslations("common");
  const te = useTranslations("errorPage");
  const [account, setAccount] = useState<Account | null>(null);
  const [loadError, setLoadError] = useState(false);

  // Only the open topic's fields ever differ: opening another one starts from `saved` again.
  const [saved, setSaved] = useState<Fields>(() => fieldsFrom({}, null));
  const [draft, setDraft] = useState(saved);
  const [topic, setTopic] = useState<Topic>("images");
  /** Below lg: the topic is open in place of the list. */
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<PhotoSlot | null>(null);

  const [leavingTo, setLeavingTo] = useState<{ topic: Topic | null } | null>(null);
  const [confirmSlug, setConfirmSlug] = useState(false);
  const [removing, setRemoving] = useState<{ run: () => void } | null>(null);

  // Counts the drafts: a new one gives the form a fresh start, and an upload begun for an older one is dropped.
  const [session, setSession] = useState(0);
  const sessionRef = useRef(0);
  const focusNext = useRef<"heading" | "row" | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  /** The first refused field: focused once the form is unlocked again. */
  const refusedField = useRef<string | null>(null);

  const isNew = account !== null && account.homestay === null;
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);

  const startDraft = (from: Fields) => {
    sessionRef.current += 1;
    setSession(sessionRef.current);
    setDraft(from);
    setErrors({});
    setUploading(null);
  };

  /** Opens a topic, or the list (phones) with null, dropping what was not saved. */
  const show = (to: Topic | null, from = saved) => {
    startDraft(from);
    if (to) setTopic(to);
    const phone = !isSplit();
    setPhoneOpen(to !== null && phone);
    focusNext.current = !phone ? null : to ? "heading" : "row";
  };
  const go = (to: Topic | null) => {
    if (saving) return;
    if (to === topic && (phoneOpen || isSplit())) return;
    if (dirty || uploading) setLeavingTo({ topic: to });
    else show(to);
  };

  // Phone Back returns to the list, asking first. While it asks the layer counts as closed,
  // so staying opens it again and the next Back is caught too.
  useBackToClose(phoneOpen && !leavingTo, () => go(null));
  const leaveGuard = useUnsavedChangesGuard(dirty || uploading !== null, !phoneOpen);

  useEffect(() => {
    const next = focusNext.current;
    focusNext.current = null;
    if (next === "heading") {
      if (phoneOpen) window.scrollTo(0, 0);
      headingRef.current?.focus({ preventScroll: true });
    } else if (next === "row") {
      document.getElementById(`topic-${topic}`)?.focus();
    }
  }, [session, phoneOpen, topic]);

  useEffect(() => {
    if (saving || !refusedField.current) return;
    document.getElementById(`homestay-${refusedField.current}`)?.focus();
    refusedField.current = null;
  }, [errors, saving]);

  useEffect(() => {
    const load = async () => {
      const supabase = createClient();
      // No user_id filter: RLS shows a login only its own host, or the one it is staff of (081),
      // so the host read need not wait for getUser().
      const [{ data: { user } }, { data: hostRow, error: hostError }] = await Promise.all([
        supabase.auth.getUser(),
        supabase
          .from("hosts")
          .select("id, name, deposit_amount, deposit_by_month, cancellation_days, booking_draft_hours, guest_booking_mode")
          .single(),
      ]);
      if (!user) return;
      const host = hostRow as ({ id: string; name: string | null } & Record<string, unknown>) | null;
      if (hostError || !host) { setLoadError(true); return; }

      // maybeSingle: no row is a new host (create form), an error is not.
      const { data, error } = await supabase.from("homestays").select("*").eq("host_id", host.id).limit(1).maybeSingle();
      if (error) { setLoadError(true); return; }

      const homestay = data as { id: string; slug: string } | null;
      const fields = fieldsFrom(host, homestay);
      setSaved(fields);
      setDraft(fields);
      setAccount({ hostId: host.id, by: host.name || user.id, homestay });
    };
    load().catch(() => setLoadError(true));
  }, []);

  const set = (patch: Partial<Fields>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setErrors((prev) => Object.fromEntries(Object.entries(prev).filter(([field]) => !(field in patch))));
  };

  const upload = async (slot: PhotoSlot, files: File[]) => {
    if (!account) return;
    const mine = sessionRef.current;
    const room = slot === "gallery" ? MAX_GALLERY - draft.gallery.length : 1;
    if (files.length > room) toast.error(t("errorImageLimit"));

    setUploading(slot);
    const urls: string[] = [];
    let failed = false;
    try {
      const storage = createClient().storage.from("homestay-photos");
      for (const file of files.slice(0, room)) {
        const photo = await compressImage(file, slot === "logo" ? { maxDimension: 512 } : PHOTO_OPTIONS);
        const path = `${account.hostId}/${slot}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${photo.name.split(".").pop()}`;
        const { error } = await storage.upload(path, photo);
        if (error) {
          console.error("Upload error:", error);
          failed = true;
        } else {
          urls.push(storage.getPublicUrl(path).data.publicUrl);
        }
      }
    } catch {
      failed = true;
    }
    if (sessionRef.current !== mine) return; // the host left this topic meanwhile
    setUploading(null);
    if (urls.length > 0) {
      setDraft((prev) =>
        slot === "gallery" ? { ...prev, gallery: [...prev.gallery, ...urls] } : { ...prev, [slot === "hero" ? "hero_image_url" : "logo_url"]: urls[0] },
      );
      toast.success(t("uploadSuccess"));
    }
    if (failed) toast.error(t("errorUpload"));
  };

  const refuse = (found: FieldErrors) => {
    refusedField.current = (["name", "slug", "location"] as const).find((field) => found[field]) ?? null;
    setErrors(found);
  };

  const save = async (slugConfirmed = false) => {
    if (!account || saving || uploading) return;
    const { hostId, by, homestay } = account;
    const next = cleaned(draft);
    const naming = isNew || topic === "basic";

    const found: FieldErrors = {};
    if (naming && !next.name) found.name = t("errorNameRequired");
    if (naming && !next.slug) found.slug = t("errorSlugRequired");
    else if (naming && !isSlug(next.slug)) found.slug = t("errorSlugFormat");
    if ((isNew || topic === "location") && !next.location) found.location = t("errorLocationRequired");
    if (Object.keys(found).length > 0) return refuse(found);

    setSaving(true);
    try {
      const supabase = createClient();
      if (naming) {
        const taken = async (column: "slug" | "name") => {
          const { data, error } = await supabase.from("homestays").select("id").eq(column, next[column]).limit(1).maybeSingle();
          if (error) throw error;
          return data !== null && (data as { id: string }).id !== homestay?.id;
        };
        const [slugTaken, nameTaken] = await Promise.all([taken("slug"), taken("name")]);
        if (slugTaken) found.slug = t("errorSlugDuplicate");
        if (nameTaken) found.name = t("errorNameDuplicate");
        if (slugTaken || nameTaken) return refuse(found);
        if (homestay && next.slug !== homestay.slug && !slugConfirmed) { setConfirmSlug(true); return; }
      }

      const event = { entity_type: "homestay", data: { name: next.name, slug: next.slug } };
      if (!homestay) {
        const { data, error } = await supabase
          .from("homestays")
          .insert({ ...newHomestayColumns(next), host_id: hostId, created_by: by } as never)
          .select("id")
          .single();
        if (error) throw error;
        const { id } = data as { id: string };
        logClientEvent({ ...event, homestay_id: id, entity_id: id, event_type: "PROPERTY_CREATED" });
        setAccount({ ...account, homestay: { id, slug: next.slug } });
      } else {
        const columns = columnsFor(next, topic);
        if (columns.homestay) {
          // Keep the old address before giving it up: it redirects to the new one.
          if (next.slug !== homestay.slug) {
            await supabase
              .from("homestay_slug_redirects" as never)
              .upsert({ homestay_id: homestay.id, old_slug: homestay.slug, created_by: by } as never, { onConflict: "old_slug" });
          }
          const { error } = await supabase.from("homestays").update({ ...columns.homestay, updated_by: by } as never).eq("id", homestay.id);
          if (error) throw error;
          setAccount({ ...account, homestay: { id: homestay.id, slug: next.slug } });
          // Written, whatever happens to the hosts half below.
          setSaved((prev) => ({ ...prev, ...Object.fromEntries(Object.keys(columns.homestay!).map((key) => [key, next[key as keyof Fields]])) }));
        }
        if (columns.host) {
          const { error } = await supabase.from("hosts").update({ ...columns.host, updated_by: by } as never).eq("id", hostId);
          if (error) {
            if (columns.homestay) refreshGuestPages();
            throw error;
          }
        }
        logClientEvent({ ...event, homestay_id: homestay.id, entity_id: homestay.id, event_type: "PROPERTY_UPDATED" });
      }

      refreshGuestPages();
      setSaved(next);
      // Phones go back to the list, where the row now reads the new value.
      if (isNew || phoneOpen) show(isSplit() ? "images" : null, next);
      else {
        setDraft(next);
        setErrors({});
      }
      toast.success(isNew ? t("created") : t("saved"));
    } catch (error) {
      console.error("Save homestay error:", error);
      toast.error(t("errorSave"));
    } finally {
      setSaving(false);
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (dirty || isNew) save();
  };

  // A failed load must not look like an empty account: an empty create form could make a second homestay.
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

  if (!account) {
    return (
      <div>
        <div className="flex items-center gap-3">
          <Skeleton className="h-[54px] w-[72px] rounded-[10px]" />
          <div className="space-y-2">
            <Skeleton className="h-6 w-44" />
            <Skeleton className="h-4 w-56" />
          </div>
        </div>
        <div className="mt-5 grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
          <div className="space-y-5">
            {[5, 4, 3].map((rows) => <Skeleton key={rows} className="w-full rounded-[18px]" style={{ height: rows * 49 }} />)}
          </div>
          <Skeleton className="h-[560px] w-full rounded-[18px] max-lg:hidden" />
        </div>
      </div>
    );
  }

  const spinner = saving && <Loader2 className="animate-spin" aria-hidden />;
  const dialogs = (
    <>
      <AskDialog
        open={leavingTo !== null || leaveGuard.pendingHref !== null}
        title={t("leaveTitle")}
        description={t("leaveDesc")}
        stay={t("leaveStay")}
        go={t("leaveConfirm")}
        tone="stay"
        onStay={() => { setLeavingTo(null); leaveGuard.stay(); }}
        onGo={() => {
          if (leavingTo) {
            setLeavingTo(null);
            show(leavingTo.topic);
          } else {
            leaveGuard.leave();
          }
        }}
      />
      <AskDialog
        open={confirmSlug}
        title={t("slugChangeTitle")}
        description={t("slugChangeWarning")}
        note={`${account.homestay?.slug} → ${draft.slug}`}
        stay={tc("cancel")}
        go={t("slugChangeConfirm")}
        tone="go"
        onStay={() => setConfirmSlug(false)}
        onGo={() => { setConfirmSlug(false); save(true); }}
      />
      <AskDialog
        open={removing !== null}
        title={t("confirmDeleteTitle")}
        description={tc("confirmRemoveImage")}
        stay={tc("cancel")}
        go={tc("delete")}
        tone="delete"
        onStay={() => setRemoving(null)}
        onGo={() => { removing?.run(); setRemoving(null); }}
      />
    </>
  );

  if (isNew) {
    return (
      <div className="mx-auto max-w-[560px]">
        <h1 className="text-xl leading-[1.35] font-bold text-earth-900">{t("createTitle")}</h1>
        <p className="mt-1 text-sm text-earth-600">{t("createHint")}</p>
        <form noValidate onSubmit={submit} className={cn(CARD, "mt-4 grid gap-5 px-4 py-5 lg:p-6")}>
          <div inert={saving} className="grid gap-5">
            <NameField
              draft={draft}
              // The link follows the name until the host writes their own.
              set={(patch) => set(patch.name !== undefined && draft.slug === slugFrom(draft.name) ? { ...patch, slug: slugFrom(patch.name) } : patch)}
              errors={errors}
            />
            <SlugField draft={draft} set={set} errors={errors} />
            <LocationField draft={draft} set={set} errors={errors} />
          </div>
          <Button type="submit" disabled={saving} className={PRIMARY}>
            {spinner}
            {t("create")}
          </Button>
        </form>
        {dialogs}
      </div>
    );
  }

  return (
    // Phones: an open topic fills the screen under the top bar (56px), so its save bar sits at the bottom.
    <div className={cn(phoneOpen && "max-lg:-mt-4 max-lg:-mb-4 max-lg:flex max-lg:min-h-[calc(100dvh-56px)] max-lg:flex-col max-lg:sm:-mt-6 max-lg:sm:-mb-6")}>
      <div className={cn("flex items-center gap-3", phoneOpen && "max-lg:hidden")}>
        <div className="relative grid h-[54px] w-[72px] shrink-0 place-items-center overflow-hidden rounded-[10px] bg-earth-100 text-earth-600">
          {saved.hero_image_url ? <Image src={saved.hero_image_url} alt="" fill sizes="72px" className="object-cover" /> : <ImageIcon className="h-5 w-5" aria-hidden />}
        </div>
        <div className="min-w-0">
          <h1 className="text-xl leading-[1.35] font-bold break-words text-earth-900">{saved.name}</h1>
          <a
            href={`/${saved.slug}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-7 max-w-full items-center gap-1.5 rounded-sm text-sm font-medium text-brand underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            <span className="truncate">peaksnature.com/{saved.slug}</span>
            <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden />
          </a>
        </div>
      </div>

      <div className={cn("lg:mt-5 lg:grid lg:grid-cols-[280px_minmax(0,1fr)] lg:items-start lg:gap-6 xl:grid-cols-[320px_minmax(0,1fr)]", phoneOpen && "max-lg:flex max-lg:flex-1 max-lg:flex-col")}>
        <nav aria-label={t("sections")} className={cn("space-y-5 max-lg:mt-5 lg:space-y-3.5", phoneOpen && "max-lg:hidden")}>
          {TOPIC_GROUPS.map((group) => (
            <div key={group.label}>
              <h2 className="mb-2 text-sm font-semibold text-earth-700 lg:mb-1.5">{t(group.label)}</h2>
              <ul className={cn(CARD, "divide-y divide-earth-100")}>
                {group.topics.map((key) => {
                  const [label, Icon] = TOPICS[key];
                  const { text, missing } = summary(key, saved, t);
                  const current = key === topic;
                  return (
                    <li key={key}>
                      <button
                        id={`topic-${key}`}
                        type="button"
                        aria-current={current ? "true" : undefined}
                        onClick={() => go(key)}
                        className={cn(
                          "grid min-h-[60px] w-full cursor-pointer grid-cols-[20px_minmax(0,1fr)_16px] items-center gap-3 py-2 pr-3.5 pl-4 text-left text-sm transition-colors hover:bg-earth-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand lg:min-h-[49px] lg:py-1",
                          current && "lg:bg-brand-50 lg:hover:bg-brand-50",
                        )}
                      >
                        <Icon className={cn("h-[18px] w-[18px] text-earth-600", current && "lg:text-brand")} aria-hidden />
                        <span className="min-w-0">
                          <span className={cn("block font-medium text-earth-900", current && "lg:text-brand")}>{t(label)}</span>
                          <span className={cn("block truncate text-xs", missing ? "font-medium text-amber-800" : "text-earth-600")}>{text}</span>
                        </span>
                        <ChevronRight className="h-4 w-4 text-earth-600" aria-hidden />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <form
          noValidate
          onSubmit={submit}
          className={cn(
            "flex min-w-0 flex-col max-lg:flex-1 lg:sticky lg:top-8 lg:max-h-[calc(100dvh-140px)] lg:min-h-[320px] lg:overflow-hidden lg:rounded-[18px] lg:border lg:border-earth-200 lg:bg-white",
            !phoneOpen && "max-lg:hidden",
          )}
        >
          <div className="flex items-center gap-1 max-lg:pt-1 lg:px-6 lg:pt-[18px]">
            <button
              type="button"
              aria-label={t("backToSections")}
              onClick={() => go(null)}
              className="-ml-3 grid h-11 w-11 cursor-pointer place-items-center rounded-full text-earth-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:hidden"
            >
              <ArrowLeft className="h-5 w-5" aria-hidden />
            </button>
            <h2 ref={headingRef} tabIndex={-1} className="text-base font-semibold text-earth-900 outline-none">{t(TOPICS[topic][0])}</h2>
          </div>
          {/* Nothing typed while a save is on its way can be lost to it. */}
          <div key={session} inert={saving} className="@container pt-3 pb-6 lg:overflow-y-auto lg:px-6 lg:pt-3.5 lg:pb-7">
            <div className="grid gap-5 [&>*]:min-w-0">
              <TopicForm topic={topic} draft={draft} set={set} errors={errors} photos={{ uploading, onUpload: upload, onRemove: (run) => setRemoving({ run }) }} />
            </div>
          </div>
          <div className="sticky bottom-0 z-10 mt-auto flex items-center justify-end gap-2 border-t border-earth-200 bg-white py-3 max-lg:-mx-4 max-lg:px-4 max-lg:pb-[calc(0.75rem+env(safe-area-inset-bottom))] max-lg:sm:-mx-6 max-lg:sm:px-6 lg:px-6">
            <p role="status" className="min-w-0 flex-1 text-xs leading-[1.4] font-medium text-earth-800 lg:text-sm">{dirty && t("unsavedChanges")}</p>
            {dirty && (
              <Button
                type="button"
                variant="outline"
                disabled={saving || uploading !== null}
                onClick={() => {
                  startDraft(saved);
                  focusNext.current = "heading";
                }}
                className={PILL_BUTTON}
              >
                {tc("cancel")}
              </Button>
            )}
            <Button type="submit" disabled={!dirty || saving || uploading !== null} className={PRIMARY}>
              {spinner}
              {t("save")}
            </Button>
          </div>
        </form>
      </div>
      {dialogs}
    </div>
  );
}
