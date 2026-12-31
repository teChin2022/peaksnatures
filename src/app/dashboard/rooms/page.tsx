"use client";

import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { ArrowDown, ArrowLeft, ArrowUp, BedDouble, ChevronRight, Copy, ImageIcon, Loader2, Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { billingTodayStr } from "@/lib/billing-dates";
import { compressImage, PHOTO_OPTIONS } from "@/lib/compress-image";
import { fmtTHB } from "@/lib/format-currency";
import { fmtDateStr, fmtRange } from "@/lib/format-date";
import { composeTierLabel, guestTypeName, guestTypesOf, hasDefaultPriceTier } from "@/lib/guest-pricing";
import { logClientEvent } from "@/lib/history-log-client";
import { refreshGuestPages } from "@/lib/refresh-guest-pages";
import { isLinkedRowError, roomDeleteVerdict } from "@/lib/room-delete";
import { cardPrice, seasonOn } from "@/lib/room-rates";
import { createClient } from "@/lib/supabase/client";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { useUnsavedChangesGuard } from "@/hooks/use-unsaved-changes-guard";
import { AskDialog, CARD, EditPanel, FOCUS, PHONE_SCREEN, PILL_BUTTON, PRIMARY, SWITCH } from "@/components/dashboard/edit-panel";
import { ErrorView } from "@/components/error-view";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { CopyDialog } from "./copy-dialog";
import { HouseForm, MAX_PHOTOS, NewHouseFields } from "./house-forms";
import {
  BLANK, LISTS, arranged, columnsOf, copiesFor, copyKinds, countersFor, draftOf, isList, moved, nextOrder, oldPrice, problems, whenText,
  type CopyKind, type Draft, type House, type ListKind, type OrderedKind, type Problems, type Target,
} from "./houses";

const PHOTOS: Target = { kind: "photos", id: null };
const TITLES = { photos: "photos", basic: "basic", base: "normalPrice", counters: "counters" } as const;
const ADD = { season: "addSeason", special: "addSpecial", tier: "addTier", option: "addOption" } as const;
const ADD_HINT = { season: "addSeasonHint", special: "addSpecialHint", tier: "addTierHint", option: "addOptionHint" } as const;
const EDIT = { season: "editSeason", special: "editSpecial", tier: "editTier", option: "editOption" } as const;
const GROUP = { season: "groupNightly", special: "specialPricing", tier: "guestPricing", option: "roomOptions" } as const;

/** From lg a house's rows and the open one sit side by side; below it the open one takes their place. */
const isSplit = () => window.matchMedia("(min-width: 1024px)").matches;
const rowId = ({ kind, id }: Target) => `row-${kind}-${id ?? "new"}`;

const FOCUS_INSET = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand";

function Photo({ house, sizes, className }: { house: House; sizes: string; className: string }) {
  return (
    <span className={cn("relative grid shrink-0 place-items-center overflow-hidden rounded-[10px] bg-earth-100 text-earth-600", className)}>
      {house.images[0] ? <Image src={house.images[0]} alt="" fill sizes={sizes} className={cn("object-cover", !house.is_active && "opacity-60")} /> : <ImageIcon className="h-5 w-5" aria-hidden />}
    </span>
  );
}

/** Open or closed for booking. Saves at once. */
function OpenSwitch({ house, inline, onChange }: { house: House; inline?: boolean; onChange: (open: boolean) => void }) {
  const t = useTranslations("dashboardRooms");
  return (
    <label
      className={cn(
        "flex shrink-0 cursor-pointer items-center",
        inline ? "min-h-11 gap-2.5 text-sm font-medium text-earth-900" : "min-h-14 min-w-[76px] flex-col justify-center gap-0.5 text-xs text-earth-700",
      )}
    >
      <Switch
        checked={house.is_active}
        onCheckedChange={onChange}
        aria-label={`${t("openForBooking")}: ${house.name}`}
        className={SWITCH}
      />
      {t(house.is_active ? "openForBooking" : "closedForBooking")}
    </label>
  );
}

/** One line of a house: what it is, what it says now, what it costs. */
function Row({ target, current, title, note, tone, amount, onOpen }: {
  target: Target;
  current: boolean;
  title: string;
  note?: string;
  tone?: "missing" | "now" | "past";
  amount?: string;
  onOpen: () => void;
}) {
  const past = tone === "past";
  return (
    <button
      id={rowId(target)}
      type="button"
      aria-current={current ? "true" : undefined}
      onClick={onOpen}
      className={cn(
        "grid min-h-14 w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto_16px] items-center gap-3 py-2 pr-3.5 pl-4 text-left text-sm transition-colors hover:bg-earth-50 lg:min-h-[50px] lg:py-1",
        FOCUS_INSET,
        current && "lg:bg-brand-50 lg:hover:bg-brand-50",
      )}
    >
      <span className="min-w-0">
        <span className={cn("block break-words", past ? "text-earth-600" : "font-medium text-earth-900", current && "lg:text-brand")}>{title}</span>
        {note && (
          <span className={cn("block text-xs [overflow-wrap:anywhere] tabular-nums", tone === "missing" ? "font-medium text-amber-800" : tone === "now" ? "font-medium text-brand" : "text-earth-600")}>{note}</span>
        )}
      </span>
      <span className={cn("whitespace-nowrap tabular-nums", past ? "text-earth-600" : "font-semibold text-earth-900", current && "lg:text-brand")}>{amount}</span>
      <ChevronRight className="h-4 w-4 text-earth-600" aria-hidden />
    </button>
  );
}

/** Up and down for one line of a list. At an end the button stays focusable, so a keyboard host is not thrown out of the list. */
function MoveButtons({ name, first, last, onMove }: { name: string; first: boolean; last: boolean; onMove: (by: -1 | 1) => void }) {
  const t = useTranslations("dashboardRooms");
  const button = (by: -1 | 1, end: boolean) => (
    <button
      type="button"
      aria-label={`${t(by < 0 ? "moveUp" : "moveDown")}: ${name}`}
      aria-disabled={end}
      onClick={() => !end && onMove(by)}
      className={cn("grid h-11 w-10 cursor-pointer place-items-center rounded-full text-earth-700 hover:bg-earth-100 aria-disabled:cursor-not-allowed aria-disabled:opacity-40 aria-disabled:hover:bg-transparent lg:h-9 lg:w-9", FOCUS)}
    >
      {by < 0 ? <ArrowUp className="h-[18px] w-[18px]" aria-hidden /> : <ArrowDown className="h-[18px] w-[18px]" aria-hidden />}
    </button>
  );
  return (
    <span className="flex shrink-0">
      {button(-1, first)}
      {button(1, last)}
    </span>
  );
}

function AddRow({ target, current, title, note, onOpen }: { target: Target; current: boolean; title: string; note?: string; onOpen: () => void }) {
  return (
    <button
      id={rowId(target)}
      type="button"
      aria-current={current ? "true" : undefined}
      onClick={onOpen}
      className={cn(
        "grid min-h-12 w-full cursor-pointer grid-cols-[16px_minmax(0,1fr)] items-center gap-2 py-2 pr-3.5 pl-4 text-left text-sm transition-colors hover:bg-earth-50 lg:min-h-11 lg:py-1",
        FOCUS_INSET,
        current && "lg:bg-brand-50 lg:hover:bg-brand-50",
      )}
    >
      <Plus className="h-4 w-4 text-brand" aria-hidden />
      <span>
        <span className="block font-medium text-brand">{title}</span>
        {note && <span className="block text-xs text-earth-600">{note}</span>}
      </span>
    </button>
  );
}

function Group({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 lg:mb-1.5">
        <h2 className="text-sm font-semibold text-earth-800">{title}</h2>
        {note && <p className="text-xs text-earth-600">{note}</p>}
      </div>
      <div className={cn(CARD, "divide-y divide-earth-100")}>{children}</div>
    </section>
  );
}

function BackToHouses({ onClick }: { onClick: () => void }) {
  const t = useTranslations("dashboardRooms");
  return (
    <button
      type="button"
      onClick={onClick}
      className="-mt-2.5 -ml-1 inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full pr-2 pl-1 text-sm font-medium text-earth-700 hover:text-earth-900 focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none lg:-mt-2 lg:min-h-8"
    >
      <ArrowLeft className="h-5 w-5" aria-hidden />
      {t("backToHouses")}
    </button>
  );
}

/** A question over the page. */
interface Question {
  title: string;
  description: string;
  stay: string;
  go?: string;
  tone: "stay" | "go" | "delete";
  run?: () => void;
  /** The layer that Back was closing when it asked: it counts as closed meanwhile, so staying opens it again. */
  closes?: "house" | "row";
}

async function readHouses(homestayId: string, today: string): Promise<House[]> {
  const { data, error } = await createClient()
    .from("rooms")
    .select("*, room_seasonal_prices(*), room_special_prices(*), room_options(*), room_guest_pricing(*)")
    .eq("homestay_id", homestayId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return ((data ?? []) as unknown as House[]).map((house) => arranged(house, today));
}

interface Account {
  /** Who a save is signed with. */
  by: string;
  /** null until the host creates one. */
  homestayId: string | null;
}

export default function RoomsPage() {
  const t = useTranslations("dashboardRooms");
  const tc = useTranslations("common");
  const te = useTranslations("errorPage");
  const locale = useLocale();
  const [today] = useState(billingTodayStr);
  const [account, setAccount] = useState<Account | null>(null);
  const [houses, setHouses] = useState<House[]>([]);
  const [loadError, setLoadError] = useState(false);

  /** Every house, the form for a new one, or one house by its id. */
  const [view, setView] = useState<"list" | "new" | (string & {})>("list");
  const [target, setTarget] = useState<Target>(PHOTOS);
  /** Below lg: the open row covers the house. */
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(BLANK);
  const [errors, setErrors] = useState<Problems>({});
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [copying, setCopying] = useState(false);
  /** The house just added, until it is opened for booking. */
  const [freshId, setFreshId] = useState<string | null>(null);

  // The answer stays drawn while the window fades out, so what it asked is kept apart from whether it asks.
  const [question, setQuestion] = useState<Question | null>(null);
  const [asking, setAsking] = useState(false);

  // Counts the drafts: a new one gives the form a fresh start, and an upload begun for an older one is dropped.
  const [session, setSession] = useState(0);
  const sessionRef = useRef(0);
  /** The new places of moved rows, by id, until they are written. */
  const placesToSave = useRef(new Map<string, { kind: OrderedKind; sort_order: number }>());
  const savingPlaces = useRef(false);
  /** Where a row moved to, for screen readers. */
  const [movedTo, setMovedTo] = useState("");
  /** The element to focus once what was just asked for is on screen. */
  const focusNext = useRef<string | null>(null);

  const house = houses.find((h) => h.id === view) ?? null;
  const saved = house ? draftOf(house, target) : BLANK;
  const dirty = view !== "list" && JSON.stringify(draft) !== JSON.stringify(saved);

  const startDraft = (from: Draft) => {
    sessionRef.current += 1;
    setSession(sessionRef.current);
    setDraft(from);
    setErrors({});
    setUploading(false);
    // Back can close what a window was asking about: the window goes with it.
    setAsking(false);
    setCopying(false);
  };

  /** Opens one row of a house, dropping what was not saved. `cover`: on phones it takes over the screen. */
  const openRow = (at: House, to: Target, cover = true) => {
    const covers = cover && !isSplit();
    setView(at.id);
    setTarget(to);
    startDraft(draftOf(at, to));
    setPhoneOpen(covers);
    if (covers) focusNext.current = "edit-heading";
  };
  const openHouse = (at: House) => {
    openRow(at, PHOTOS, false);
    focusNext.current = "house-heading";
  };
  /** Phones: back from a row to its house. */
  const closeRow = (at: House, focus = rowId(target)) => {
    openRow(at, PHOTOS, false);
    focusNext.current = focus;
  };
  const showList = () => {
    focusNext.current = view === "new" ? "add-house" : `house-${view}`;
    setView("list");
    setPhoneOpen(false);
    startDraft(BLANK);
  };

  const ask = (next: Question) => {
    setQuestion(next);
    setAsking(true);
  };
  /** Runs at once, or after the host agrees to lose what was not saved. */
  const leave = (run: () => void, closes?: Question["closes"]) => {
    if (saving) return;
    if (!dirty && !uploading) return run();
    ask({ title: t("leaveTitle"), description: t("leaveDesc"), stay: t("leaveStay"), go: t("leaveConfirm"), tone: "stay", run, closes });
  };
  const backToList = () => leave(showList, "house");
  const backToHouse = () => { if (house) leave(() => closeRow(house), "row"); };

  useBackToClose(view !== "list" && !(asking && question?.closes === "house"), backToList);
  useBackToClose(phoneOpen && !(asking && question?.closes === "row"), backToHouse);
  // Back is caught above: nothing can be typed with no layer open.
  const leaveGuard = useUnsavedChangesGuard(dirty || uploading, false);

  useEffect(() => {
    const id = focusNext.current;
    if (!id) return;
    focusNext.current = null;
    const el = document.getElementById(id);
    if (!id.endsWith("-heading")) return el?.focus({ preventScroll: isSplit() });
    window.scrollTo(0, 0);
    el?.focus({ preventScroll: true });
  });

  /** After a write: guests see it at once, and the page shows what is stored now. Null when that could not be read. */
  const reload = async (homestayId: string) => {
    refreshGuestPages();
    try {
      const next = await readHouses(homestayId, today);
      setHouses(next);
      return next;
    } catch (error) {
      console.error("Reload houses error:", error);
      setLoadError(true);
      return null;
    }
  };

  useEffect(() => {
    const start = async () => {
      const supabase = createClient();
      // No user_id filter: RLS shows a login only its own host, or the one it is staff of (081),
      // so the host read need not wait for getUser().
      const [{ data: { user } }, { data: hostRow, error: hostError }] = await Promise.all([
        supabase.auth.getUser(),
        supabase.from("hosts").select("id, name").maybeSingle(),
      ]);
      if (!user) return;
      if (hostError) throw hostError;
      const host = hostRow as { id: string; name: string | null } | null;
      const by = host?.name || user.id;
      if (!host) return setAccount({ by, homestayId: null });

      const { data, error } = await supabase.from("homestays").select("id").eq("host_id", host.id).limit(1).maybeSingle();
      if (error) throw error;
      const homestayId = (data as { id: string } | null)?.id ?? null;
      if (homestayId) setHouses(await readHouses(homestayId, today));
      setAccount({ by, homestayId });
    };
    start().catch(() => setLoadError(true));
  }, [today]);

  const set = (patch: Partial<Draft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setErrors((prev) => Object.fromEntries(Object.entries(prev).filter(([field]) => !(field in patch))));
  };

  const upload = async (files: File[]) => {
    if (!account?.homestayId) return;
    const mine = sessionRef.current;
    const room = MAX_PHOTOS - draft.images.length;
    if (files.length > room) toast.error(t("errorImageLimit"));

    setUploading(true);
    const urls: string[] = [];
    let failed = false;
    try {
      const storage = createClient().storage.from("homestay-photos");
      for (const file of files.slice(0, room)) {
        const photo = await compressImage(file, PHOTO_OPTIONS);
        const path = `${account.homestayId}/rooms/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${photo.name.split(".").pop()}`;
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
    if (sessionRef.current !== mine) return; // the host left the photos meanwhile
    setUploading(false);
    if (urls.length > 0) {
      setDraft((prev) => ({ ...prev, images: [...prev.images, ...urls] }));
      toast.success(t("uploadSuccess"));
    }
    if (failed) toast.error(t("errorUpload"));
  };

  /** What the activity log keeps about a price, a guest group or a service: the row as saved, or as it was when deleted. */
  const logPrice = (roomId: string, data: Record<string, unknown>) =>
    logClientEvent({ homestay_id: account?.homestayId, entity_type: "room", entity_id: roomId, event_type: "PRICE_UPDATED", data });

  const create = async (homestayId: string, by: string) => {
    const columns = columnsOf(draft, null);
    const { data, error } = await createClient()
      .from("rooms")
      .insert({ ...columns, homestay_id: homestayId, created_by: by } as never)
      .select("id")
      .single();
    if (error) throw error;
    const { id } = data as { id: string };
    logClientEvent({ homestay_id: homestayId, entity_type: "room", entity_id: id, event_type: "ROOM_CREATED", data: { name: draft.name.trim(), price_per_night: parseInt(draft.price) } });
    const made = (await reload(homestayId))?.find((h) => h.id === id);
    if (!made) return;
    setFreshId(id);
    openHouse(made);
    toast.success(t("created"));
  };

  const update = async (homestayId: string, by: string, at: House) => {
    const { kind } = target;
    const columns = columnsOf(draft, kind);
    const supabase = createClient();
    let { id } = target;

    if (!isList(kind)) {
      const { error } = await supabase.from("rooms").update({ ...columns, updated_by: by } as never).eq("id", at.id);
      if (error) throw error;
      const { name, price_per_night } = { ...at, ...columns };
      logClientEvent({ homestay_id: homestayId, entity_type: "room", entity_id: at.id, event_type: "ROOM_UPDATED", data: { name, price_per_night, section: kind, ...oldPrice(at, target, columns) } });
    } else {
      const isNew = id === null;
      if (isNew) {
        const { data, error } = await supabase
          .from(LISTS[kind])
          .insert({ ...columns, ...nextOrder(at, kind), room_id: at.id, created_by: by } as never)
          .select("id")
          .single();
        if (error) throw error;
        id = (data as { id: string }).id;
      } else {
        const { error } = await supabase.from(LISTS[kind]).update({ ...columns, updated_by: by } as never).eq("id", id!);
        if (error) throw error;
      }
      logPrice(at.id, { section: kind, ...(isNew ? { action: "created" } : { [`${kind}_id`]: id }), ...columns, ...oldPrice(at, target, columns) });
    }

    const next = (await reload(homestayId))?.find((h) => h.id === at.id);
    if (!next) return;
    const now = { kind, id };
    // Phones go back to the house, where the row now reads the new value.
    if (phoneOpen) closeRow(next, rowId(now));
    else {
      openRow(next, now, false);
      focusNext.current = rowId(now);
    }
    toast.success(t("saved"));
  };

  const submit = async () => {
    if (!account?.homestayId || saving || uploading) return;
    const found = problems(draft, house && target, house);
    const first = Object.keys(found)[0];
    if (first) {
      setErrors(found);
      focusNext.current = `house-${first}`;
      return;
    }
    setSaving(true);
    try {
      if (house) await update(account.homestayId, account.by, house);
      else await create(account.homestayId, account.by);
    } catch (error) {
      console.error("Save house error:", error);
      toast.error(t("errorSave"));
    } finally {
      setSaving(false);
    }
  };

  const cancel = () => {
    if (!house) return;
    if (phoneOpen) return closeRow(house);
    // A new item is dropped with its form; a saved one goes back to what it was.
    const back = isList(target.kind) && target.id === null ? PHOTOS : target;
    openRow(house, back, false);
    focusNext.current = rowId(back);
  };

  const setOpen = async (at: House, is_active: boolean) => {
    if (!account) return;
    try {
      const { error } = await createClient().from("rooms").update({ is_active, updated_by: account.by } as never).eq("id", at.id);
      if (error) throw error;
      setHouses((prev) => prev.map((h) => (h.id === at.id ? { ...h, is_active } : h)));
      if (is_active) setFreshId(null);
      logClientEvent({ homestay_id: account.homestayId, entity_type: "room", entity_id: at.id, event_type: "ROOM_UPDATED", data: { name: at.name, is_active } });
      refreshGuestPages();
      toast.success(t(is_active ? "opened" : "closed", { name: at.name }));
    } catch (error) {
      console.error("Toggle house error:", error);
      toast.error(t("errorToggle"));
    }
  };

  const itemName = (at: House, kind: ListKind, id: string | null) => {
    if (kind !== "tier") return at[LISTS[kind]].find((row) => row.id === id)?.name ?? "";
    const tier = at.room_guest_pricing.find((row) => row.id === id);
    return tier ? composeTierLabel({ ...tier, detail: null }, locale) : "";
  };

  /** Moves a row of a list one place. Saves at once; taps made while that runs are written right after it. */
  const moveItem = async (at: House, kind: OrderedKind, id: string, by: -1 | 1) => {
    if (!account?.homestayId) return;
    const list: { id: string; sort_order: number }[] = at[LISTS[kind]];
    const before = new Map(list.map((row) => [row.id, row.sort_order]));
    const rows = moved(list, id, by);
    setHouses((prev) => prev.map((h) => (h.id === at.id ? { ...h, [LISTS[kind]]: rows } : h)));
    setMovedTo(t("movedTo", { name: itemName(at, kind, id), place: rows.findIndex((row) => row.id === id) + 1, count: rows.length }));
    for (const row of rows) if (row.sort_order !== before.get(row.id)) placesToSave.current.set(row.id, { kind, sort_order: row.sort_order });
    if (savingPlaces.current) return;

    savingPlaces.current = true;
    try {
      const supabase = createClient();
      const written = new Set<OrderedKind>();
      while (placesToSave.current.size > 0) {
        const places = [...placesToSave.current];
        placesToSave.current.clear();
        const results = await Promise.all(
          places.map(([row, { kind: of, sort_order }]) => supabase.from(LISTS[of]).update({ sort_order, updated_by: account.by } as never).eq("id", row)),
        );
        const failed = results.find((result) => result.error);
        if (failed) throw failed.error;
        places.forEach(([, place]) => written.add(place.kind));
      }
      refreshGuestPages();
      for (const of of written) {
        logClientEvent({ homestay_id: account.homestayId, entity_type: "room", entity_id: at.id, event_type: "ROOM_UPDATED", data: { name: at.name, section: `${of}s` } });
      }
    } catch (error) {
      console.error("Move item error:", error);
      placesToSave.current.clear();
      toast.error(t("errorSave"));
      await reload(account.homestayId); // some of it may be stored: show what is
    } finally {
      savingPlaces.current = false;
    }
  };

  const deleteItem = (at: House, kind: ListKind, id: string) =>
    ask({
      title: t("deleteTitle", { name: itemName(at, kind, id) }),
      description: t("deleteItemDesc"),
      stay: tc("cancel"),
      go: tc("delete"),
      tone: "delete",
      run: async () => {
        if (!account?.homestayId) return;
        setSaving(true);
        try {
          const { error } = await createClient().from(LISTS[kind]).delete().eq("id", id);
          if (error) throw error;
          logPrice(at.id, { section: kind, action: "deleted", ...columnsOf(draftOf(at, { kind, id }), kind) });
          const next = (await reload(account.homestayId))?.find((h) => h.id === at.id);
          if (!next) return;
          closeRow(next, rowId({ kind, id: null }));
          toast.success(t("deleted"));
        } catch (error) {
          console.error("Delete price error:", error);
          toast.error(t("errorDelete"));
        } finally {
          setSaving(false);
        }
      },
    });

  const deleteHouse = async (at: House) => {
    // Bookings keep their row but lose the house (ON DELETE SET NULL), so count them first.
    const supabase = createClient();
    const bookings = () => supabase.from("bookings").select("id", { count: "exact", head: true }).eq("room_id", at.id);
    const [unfinished, all] = await Promise.all([
      bookings().in("status", ["pending", "verified", "confirmed"]).gte("check_out", billingTodayStr()),
      bookings(),
    ]);
    if (unfinished.error || all.error) {
      toast.error(t("errorDelete"));
      return;
    }
    const verdict = roomDeleteVerdict({ unfinished: unfinished.count ?? 0, total: all.count ?? 0 });
    if (!verdict.allowed) {
      return ask({
        title: t("deleteBlockedTitle", { name: at.name }),
        description: t(at.is_active ? "deleteBlockedDesc" : "deleteBlockedClosedDesc", { count: verdict.unfinished }),
        stay: t("goBack"),
        ...(at.is_active ? { go: t("closeInstead"), tone: "go" as const, run: () => setOpen(at, false) } : { tone: "stay" as const }),
      });
    }
    ask({
      title: t("deleteTitle", { name: at.name }),
      description: [t("deleteHouseDesc"), verdict.past > 0 && t("deletePastBookings", { count: verdict.past })].filter(Boolean).join(" "),
      stay: tc("cancel"),
      go: tc("delete"),
      tone: "delete",
      run: async () => {
        const { error } = await supabase.from("rooms").delete().eq("id", at.id);
        if (error) {
          console.error("Delete house error:", error);
          toast.error(t(isLinkedRowError(error) ? "errorDeleteLinked" : "errorDelete"));
          return;
        }
        logClientEvent({ homestay_id: account?.homestayId, entity_type: "room", entity_id: at.id, event_type: "ROOM_DELETED", data: { name: at.name } });
        refreshGuestPages();
        setHouses((prev) => prev.filter((h) => h.id !== at.id));
        showList();
        focusNext.current = "list-heading";
        toast.success(t("deletedHouse"));
      },
    });
  };

  /** Replaces the chosen lists, or the counters, of the chosen houses with this house's. */
  const copy = async (from: House, kinds: CopyKind[], ids: string[]) => {
    if (!account?.homestayId) return;
    const supabase = createClient();
    let written = false;
    let partial = false;
    setSaving(true);
    try {
      for (const kind of kinds) {
        if (!isList(kind)) {
          // One write per house: each keeps its own maximum.
          const results = await Promise.all(
            houses.filter((h) => ids.includes(h.id)).map((h) => supabase.from("rooms").update({ ...countersFor(from, h), updated_by: account.by } as never).eq("id", h.id)),
          );
          written = true; // some may be stored even when one was refused
          const failed = results.find((result) => result.error);
          if (failed) throw failed.error;
          logClientEvent({ homestay_id: account.homestayId, entity_type: "room", entity_id: from.id, event_type: "ROOM_UPDATED", data: { copied_section: kind, target_room_ids: ids } });
          continue;
        }
        const table = LISTS[kind];
        // 1. The rows about to be replaced: a fresh read, not what this page loaded.
        const stale = await supabase.from(table).select("id").in("room_id", ids);
        if (stale.error) throw stale.error;
        // 2. Insert the copies BEFORE deleting anything. The browser client has no transaction, so a failed
        // insert after a delete would destroy the other houses' prices; this way round leaves duplicates at worst.
        const inserted = await supabase.from(table).insert(ids.flatMap((id) => copiesFor(from, kind, id).map((row) => ({ ...row, created_by: account.by }))) as never);
        if (inserted.error) throw inserted.error;
        written = true;
        // 3. Only now drop the old rows, by id.
        const old = ((stale.data ?? []) as { id: string }[]).map((row) => row.id);
        if (old.length > 0) {
          const dropped = await supabase.from(table).delete().in("id", old);
          if (dropped.error) {
            partial = true;
            console.error("Copy prices (delete old) error:", dropped.error);
          }
        }
        logClientEvent({
          homestay_id: account.homestayId, entity_type: "room", entity_id: from.id,
          event_type: kind === "option" ? "ROOM_UPDATED" : "PRICE_UPDATED",
          data: { copied_section: `${kind}s`, target_room_ids: ids },
        });
      }
      setCopying(false);
      if (partial) toast.warning(t("copyPartial"));
      else toast.success(t("copySuccess", { count: ids.length }));
    } catch (error) {
      console.error("Copy prices error:", error);
      toast.error(t("copyError")); // the window stays: copying again replaces whatever was already written
    } finally {
      if (written) await reload(account.homestayId);
      setSaving(false);
    }
  };

  // A failed load must not look like an empty account.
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
        <div className="flex items-center justify-between">
          <div className="space-y-2">
            <Skeleton className="h-6 w-28" />
            <Skeleton className="h-4 w-40" />
          </div>
          <Skeleton className="h-11 w-32 rounded-full lg:h-10" />
        </div>
        <Skeleton className="mt-4 h-[400px] w-full rounded-[18px] md:mt-5" />
      </div>
    );
  }

  const leaving = (
    <AskDialog
      open={leaveGuard.pendingHref !== null}
      title={t("leaveTitle")}
      description={t("leaveDesc")}
      stay={t("leaveStay")}
      go={t("leaveConfirm")}
      tone="stay"
      onStay={leaveGuard.stay}
      onGo={leaveGuard.leave}
    />
  );
  const dialogs = (
    <>
      {leaving}
      <AskDialog
        open={asking}
        title={question?.title ?? ""}
        description={question?.description ?? ""}
        stay={question?.stay ?? ""}
        go={question?.go}
        tone={question?.tone ?? "stay"}
        onStay={() => setAsking(false)}
        onGo={() => {
          setAsking(false);
          question?.run?.();
        }}
      />
    </>
  );
  const error = (field: keyof Draft) => (errors[field] ? t(errors[field]) : undefined);

  if (view === "new") {
    return (
      <div className="mx-auto max-w-[560px]">
        <BackToHouses onClick={backToList} />
        <h1 id="new-heading" tabIndex={-1} className="mt-1 text-xl leading-[1.35] font-bold text-earth-900 outline-none">{t("addRoom")}</h1>
        <p className="mt-1 text-sm text-earth-600">{t("newHouseHint")}</p>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className={cn(CARD, "mt-4 grid gap-5 px-4 py-5 lg:p-6")}
        >
          <div key={session} inert={saving} className="grid gap-5">
            <NewHouseFields draft={draft} set={set} error={error} />
          </div>
          <Button type="submit" disabled={saving} className={PRIMARY}>
            {saving && <Loader2 className="animate-spin" aria-hidden />}
            {t("createRoom")}
          </Button>
        </form>
        {dialogs}
      </div>
    );
  }

  const price = (h: House) => cardPrice(h.price_per_night, h.room_seasonal_prices, today);

  if (!house) {
    const units = (list: House[]) => list.reduce((sum, h) => sum + h.quantity, 0);
    const add = (
      <Button
        id="add-house"
        onClick={() => {
          setView("new");
          startDraft(BLANK);
          focusNext.current = "new-heading";
        }}
        className={cn(PRIMARY, "shrink-0")}
      >
        <Plus aria-hidden />
        {t("addRoom")}
      </Button>
    );
    const empty = (title: string, hint: string | null, action: ReactNode) => (
      <div className={cn(CARD, "mt-4 grid justify-items-center px-5 py-12 text-center")}>
        <BedDouble className="h-8 w-8 text-earth-600" aria-hidden />
        <h2 className="mt-3 text-base font-semibold text-earth-900">{title}</h2>
        {hint && <p className="mt-1 text-sm text-earth-700">{hint}</p>}
        <div className="mt-5">{action}</div>
      </div>
    );
    const heading = <h1 id="list-heading" tabIndex={-1} className="text-xl leading-[1.35] font-bold text-earth-900 outline-none">{t("title")}</h1>;

    return (
      <div>
        {!account.homestayId ? (
          <>
            {heading}
            {empty(t("noHomestay"), null, <Button asChild className={PRIMARY}><Link href="/dashboard/homestay">{t("goToHomestay")}</Link></Button>)}
          </>
        ) : houses.length === 0 ? (
          <>
            {heading}
            {empty(t("noRooms"), t("noRoomsHint"), add)}
          </>
        ) : (
          <>
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                {heading}
                <p className="mt-0.5 text-sm text-earth-600 tabular-nums">{t("openCount", { open: units(houses.filter((h) => h.is_active)), total: units(houses) })}</p>
              </div>
              {add}
            </div>
            <ul className={cn(CARD, "mt-4 divide-y divide-earth-100 md:mt-5")}>
              {houses.map((h) => {
                const season = seasonOn(h.room_seasonal_prices, today);
                return (
                  <li key={h.id} className="flex items-center pr-2 md:pr-5">
                    <button
                      id={`house-${h.id}`}
                      type="button"
                      onClick={() => openHouse(h)}
                      className={cn(
                        "grid min-w-0 flex-1 cursor-pointer grid-cols-[76px_minmax(0,1fr)] items-center gap-x-3 rounded-[14px] py-3 pr-1 pl-3 text-left transition-colors hover:bg-earth-50 md:grid-cols-[104px_minmax(0,1fr)_minmax(0,220px)] md:gap-x-5 md:pr-3 md:pl-3.5",
                        FOCUS_INSET,
                      )}
                    >
                      <Photo house={h} sizes="104px" className="row-span-2 h-[76px] w-[76px] md:row-span-1 md:h-[72px] md:w-[104px]" />
                      <span className="min-w-0 self-end md:self-center">
                        <span className="flex items-center gap-0.5 text-base leading-[1.4] font-semibold text-earth-900">
                          <span className="min-w-0 break-words">{h.name}</span>
                          <ChevronRight className="h-4 w-4 shrink-0 text-earth-600" aria-hidden />
                        </span>
                        <span className="block text-xs text-earth-600 tabular-nums">{t("guestsAndUnits", { guests: h.max_guests, units: h.quantity })}</span>
                        {h.images.length === 0 && <span className="block text-xs font-medium text-amber-800">{t("noPhotos")}</span>}
                      </span>
                      <span className="min-w-0 self-start tabular-nums md:self-center">
                        <span className="text-sm font-semibold text-earth-900 md:text-base">
                          {fmtTHB(price(h))}
                          <span className="text-xs font-normal text-earth-600">{t("perNight")}</span>
                        </span>
                        <span className="ml-1.5 text-xs text-earth-600 md:ml-0 md:block">
                          {season ? season.name : t("normalPrice")}
                          {season && <span className="max-md:hidden"> {t("seasonEnds", { date: fmtDateStr(season.end_date, "d MMM yyyy", locale) })}</span>}
                        </span>
                      </span>
                    </button>
                    <OpenSwitch house={h} onChange={(open) => setOpen(h, open)} />
                  </li>
                );
              })}
            </ul>
          </>
        )}
        {dialogs}
      </div>
    );
  }

  const season = seasonOn(house.room_seasonal_prices, today);
  const others = houses.filter((h) => h.id !== house.id);
  const canCopy = others.length > 0 && copyKinds(house).length > 0;
  const counters = guestTypesOf(house);
  const row = (to: Target) => ({
    target: to,
    current: to.kind === target.kind && to.id === target.id,
    onOpen: () => {
      if (to.kind === target.kind && to.id === target.id && isSplit()) return;
      leave(() => openRow(house, to));
    },
  });
  const addRow = (kind: ListKind) => <AddRow {...row({ kind, id: null })} title={t(ADD[kind])} note={house[LISTS[kind]].length === 0 ? t(ADD_HINT[kind]) : undefined} />;
  const { kind, id } = target;
  /** The rows of a list the host puts in order, each with its arrows when there is more than one. */
  const orderedRows = (of: OrderedKind, lines: ({ id: string } & Pick<ComponentProps<typeof Row>, "title" | "note" | "tone" | "amount">)[], movable = true) =>
    lines.map(({ id: lineId, ...line }, i) => (
      <div key={lineId} className={cn("flex items-center", lineId === id && "lg:bg-brand-50")}>
        <Row {...row({ kind: of, id: lineId })} {...line} />
        {movable && lines.length > 1 && <MoveButtons name={line.title} first={i === 0} last={i === lines.length - 1} onMove={(by) => moveItem(house, of, lineId, by)} />}
      </div>
    ));
  const heading = !isList(kind) ? t(TITLES[kind]) : t(id === null ? ADD[kind] : EDIT[kind]);

  return (
    <div className={cn(phoneOpen && PHONE_SCREEN)}>
      <div className={cn(phoneOpen && "max-lg:hidden")}>
        <BackToHouses onClick={backToList} />
        <div className="lg:mt-2 lg:flex lg:items-center lg:justify-between lg:gap-6">
          <div className="mt-1 flex min-w-0 items-center gap-3 lg:mt-0">
            <Photo house={house} sizes="64px" className="h-16 w-16" />
            <div className="min-w-0">
              <h1 id="house-heading" tabIndex={-1} className="text-xl leading-[1.35] font-bold break-words text-earth-900 outline-none lg:text-[22px]">{house.name}</h1>
              <p className="mt-0.5 text-sm text-earth-600 tabular-nums">{t(house.is_active ? "guestsSee" : "priceWhenOpen", { price: fmtTHB(price(house)) })}</p>
            </div>
          </div>
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 lg:mt-0 lg:shrink-0 lg:gap-x-5">
            <OpenSwitch house={house} inline onChange={(open) => setOpen(house, open)} />
            {canCopy && (
              <Button variant="outline" onClick={() => leave(() => { startDraft(saved); setCopying(true); })} className={PILL_BUTTON}>
                <Copy aria-hidden />
                {t("copyToOthers")}
              </Button>
            )}
          </div>
        </div>
        {freshId === house.id && !house.is_active && <p className="mt-3 rounded-xl bg-amber-50 px-3.5 py-3 text-xs leading-[1.6] text-amber-800">{t("freshNote")}</p>}
      </div>

      <div
        className={cn(
          "mt-5 lg:grid lg:grid-cols-[340px_minmax(0,1fr)] lg:items-start lg:gap-6 xl:grid-cols-[392px_minmax(0,1fr)]",
          phoneOpen && "max-lg:mt-0 max-lg:flex max-lg:flex-1 max-lg:flex-col",
        )}
      >
        <nav aria-label={t("sectionsOf", { name: house.name })} className={cn("space-y-5 lg:space-y-[18px]", phoneOpen && "max-lg:hidden")}>
          <p role="status" className="sr-only">{movedTo}</p>
          <Group title={t("groupHouse")}>
            <Row
              {...row(PHOTOS)}
              title={t("photos")}
              note={house.images.length > 0 ? t("photoCount", { count: house.images.length }) : t("noPhotos")}
              tone={house.images.length > 0 ? undefined : "missing"}
            />
            <Row
              {...row({ kind: "basic", id: null })}
              title={t("basic")}
              note={[t("basicSummary", { guests: house.max_guests, units: house.quantity }), !house.description && t("noDescription")].filter(Boolean).join(" · ")}
            />
          </Group>
          <Group title={t(GROUP.season)}>
            <Row
              {...row({ kind: "base", id: null })}
              title={t("normalPrice")}
              note={t(season ? "otherNights" : "inUseNow")}
              tone={season ? undefined : "now"}
              amount={fmtTHB(house.price_per_night)}
            />
            {house.room_seasonal_prices.map((s) => {
              const past = s.end_date < today;
              const now = s.id === season?.id;
              return (
                <Row
                  key={s.id}
                  {...row({ kind: "season", id: s.id })}
                  title={s.name}
                  note={[past ? t("ended") : now && t("inUseNow"), fmtRange(s.start_date, s.end_date, locale)].filter(Boolean).join(" · ")}
                  tone={past ? "past" : now ? "now" : undefined}
                  amount={fmtTHB(s.price_per_night)}
                />
              );
            })}
            {addRow("season")}
          </Group>
          <Group title={t(GROUP.special)} note={t("specialGroupNote")}>
            {orderedRows("special", house.room_special_prices.map((s) => ({
              id: s.id,
              title: s.name,
              note: s.rule_type === "date" && s.dates.length > 3 ? t("dayCount", { count: s.dates.length }) : whenText(s, locale),
              amount: `+${fmtTHB(s.surcharge)}`,
            })))}
            {addRow("special")}
          </Group>
          <Group
            title={t(GROUP.tier)}
            note={counters || house.room_guest_pricing.length === 0 ? undefined : t(hasDefaultPriceTier(house.room_guest_pricing) ? "tiersPickOne" : "tiersAddOn")}
          >
            <Row
              {...row({ kind: "counters", id: null })}
              title={t("counters")}
              note={counters ? t("countersOn", { types: counters.types.map(({ key }) => guestTypeName(counters, key, locale)).join(locale === "en" ? ", " : " "), count: counters.total }) : t("countersOff")}
              tone={counters ? "now" : undefined}
            />
            {orderedRows("tier", house.room_guest_pricing.map((tier) => ({
              id: tier.id,
              title: itemName(house, "tier", tier.id),
              note: counters ? t("groupKept") : (tier.detail ?? undefined),
              tone: counters ? "past" as const : undefined,
              amount: tier.surcharge === 0 ? t("normalPrice") : `+${fmtTHB(tier.surcharge)}`,
            })), !counters)}
            {!counters && addRow("tier")}
          </Group>
          <Group title={t(GROUP.option)}>
            {orderedRows("option", house.room_options.map((option) => ({
              id: option.id,
              title: option.name,
              note: t(option.pricing_type === "per_night" ? "pricingTypePerNight" : "pricingTypePerStay"),
              amount: `+${fmtTHB(option.price)}`,
            })))}
            {addRow("option")}
          </Group>
          <button
            type="button"
            onClick={() => leave(() => { startDraft(saved); deleteHouse(house); })}
            className="flex min-h-11 cursor-pointer items-center gap-2 rounded-full pr-3 pl-1 text-sm font-medium text-red-700 underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none"
          >
            <Trash2 className="h-[18px] w-[18px]" aria-hidden />
            {t("deleteHouse")}
          </button>
        </nav>

        <EditPanel
          title={heading}
          open={phoneOpen}
          session={session}
          dirty={dirty}
          saving={saving}
          uploading={uploading}
          labels={{ back: t("backToHouse"), unsaved: t("unsavedChanges"), save: tc("save"), cancel: tc("cancel") }}
          action={
            isList(kind) &&
            id !== null && (
              <button
                type="button"
                aria-label={t("deleteItem", { name: itemName(house, kind, id) })}
                disabled={saving}
                onClick={() => deleteItem(house, kind, id)}
                className="-mr-2.5 grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full text-red-700 hover:bg-red-50 focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none lg:-mr-2 lg:h-10 lg:w-10"
              >
                <Trash2 className="h-[18px] w-[18px]" aria-hidden />
              </button>
            )
          }
          onBack={backToHouse}
          onCancel={cancel}
          onSubmit={submit}
        >
          <HouseForm
            house={house}
            target={target}
            today={today}
            errors={errors}
            draft={draft}
            set={set}
            photos={{
              uploading,
              onUpload: upload,
              onRemove: (run) => ask({ title: t("confirmDeleteTitle"), description: tc("confirmRemoveImage"), stay: tc("cancel"), go: tc("delete"), tone: "delete", run }),
            }}
          />
        </EditPanel>
      </div>
      <CopyDialog open={copying} house={house} others={others} busy={saving} onCopy={(kinds, ids) => copy(house, kinds, ids)} onClose={() => setCopying(false)} />
      {dialogs}
    </div>
  );
}
