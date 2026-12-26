"use client";

import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { ArrowDown, ArrowUp, ChevronDown, ImageIcon, Loader2, Plus, Trash2, Upload, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { AMENITY_PRESETS, RULE_PRESETS, autoIconKey, type ListKind } from "@/lib/list-icons";
import { isMapEmbedUrl } from "@/lib/map-links";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RichTextEditor } from "@/components/ui/rich-text-editor";
import { Textarea } from "@/components/ui/textarea";
import { LIST_ICONS, ListIcon } from "@/components/booking/list-icon";
import { GuestBookingModeField } from "@/components/dashboard/guest-booking-mode-field";
import type { Fields, Topic } from "./topics";

export type FieldErrors = Partial<Record<"name" | "slug" | "location", string>>;
export type PhotoSlot = "hero" | "gallery" | "logo";
export const MAX_GALLERY = 15;

interface FormProps {
  draft: Fields;
  set: (patch: Partial<Fields>) => void;
}

const LABEL = "mb-1.5 block text-sm font-semibold text-earth-900";
const HINT = "mt-1.5 text-xs leading-[1.55] text-earth-600";
const INPUT = "h-11 rounded-lg bg-white lg:h-10";
/** Number boxes without the browser's arrows: they push the figure off centre. */
const NUMBER = "[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none";
/** The shared editor, with the page's box and finger-sized buttons. */
const EDITOR = "overflow-hidden rounded-lg bg-white [&_button]:h-10 [&_button]:w-10";
const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2";
export const PILL_BUTTON = "h-11 rounded-full border-earth-200 bg-white px-[18px] text-earth-800 shadow-none hover:bg-earth-50 lg:h-10";

const money = (value: string) => Math.max(0, parseInt(value) || 0);

function TextField({ id, label, hint, error, warning, prefix, className, ...input }: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  warning?: string;
  /** Shown inside the box, before what is typed. */
  prefix?: string;
} & Omit<ComponentProps<"input">, "prefix">) {
  const note = error ?? warning;
  const props = { id, "aria-invalid": error ? true : undefined, "aria-describedby": note ? `${id}-note` : undefined, ...input };
  return (
    <div>
      <label htmlFor={id} className={LABEL}>{label}</label>
      {prefix ? (
        <div className={cn("flex items-center rounded-lg border border-input bg-white transition-[color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50", error && "border-destructive")}>
          <span className="pl-3 text-sm whitespace-nowrap text-earth-600" aria-hidden>{prefix}</span>
          <Input {...props} className={cn(INPUT, "h-[42px] border-0 pl-0.5 shadow-none focus-visible:ring-0 lg:h-[38px]", className)} />
        </div>
      ) : (
        <Input {...props} className={cn(INPUT, className)} />
      )}
      {note && <p id={`${id}-note`} className={cn("mt-1.5 text-xs", error ? "text-red-700" : "text-amber-800")}>{note}</p>}
      {hint && <p className={HINT}>{hint}</p>}
    </div>
  );
}

export function NameField({ draft, set, errors }: FormProps & { errors: FieldErrors }) {
  const t = useTranslations("dashboardHomestay");
  return <TextField id="homestay-name" label={t("name")} value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder={t("namePlaceholder")} error={errors.name} />;
}

export function SlugField({ draft, set, errors }: FormProps & { errors: FieldErrors }) {
  const t = useTranslations("dashboardHomestay");
  return (
    <TextField
      id="homestay-slug"
      label={t("slug")}
      prefix="peaksnature.com/"
      value={draft.slug}
      onChange={(e) => set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })}
      autoCapitalize="none"
      spellCheck={false}
      error={errors.slug}
    />
  );
}

export function LocationField({ draft, set, errors }: FormProps & { errors: FieldErrors }) {
  const t = useTranslations("dashboardHomestay");
  return <TextField id="homestay-location" label={t("location")} value={draft.location} onChange={(e) => set({ location: e.target.value })} placeholder={t("locationPlaceholder")} error={errors.location} />;
}

/** One choice out of a few, as pills. */
function PillChoice<T extends number>({ id, label, hint, options, value, name, onChange }: {
  id: string;
  label: string;
  hint: string;
  options: readonly T[];
  value: number;
  name: (option: T) => string;
  onChange: (option: T) => void;
}) {
  return (
    <div>
      <p id={id} className={LABEL}>{label}</p>
      <div role="group" aria-labelledby={id} className="flex flex-wrap gap-2">
        {options.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={value === option}
            onClick={() => onChange(option)}
            className={cn(
              "min-h-10 cursor-pointer rounded-full border px-4 text-sm font-medium transition-colors",
              FOCUS,
              value === option ? "border-brand bg-brand-50 text-brand" : "border-earth-300 bg-white text-earth-800 hover:border-earth-500",
            )}
          >
            {name(option)}
          </button>
        ))}
      </div>
      <p className={HINT}>{hint}</p>
    </div>
  );
}

/** The gallery's delete badge: a 26px circle in a 44px target. */
function RemovePhoto({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className="group absolute top-0 right-0 flex h-11 w-11 cursor-pointer items-start justify-end p-1.5 focus-visible:outline-none">
      <span className="grid h-[26px] w-[26px] place-items-center rounded-full bg-black/65 text-white group-focus-visible:ring-2 group-focus-visible:ring-white">
        <X className="h-3.5 w-3.5" aria-hidden />
      </span>
    </button>
  );
}

const ADD_TILE = cn(
  "flex w-full cursor-pointer flex-col items-center justify-center gap-1 border-[1.5px] border-dashed border-earth-500 bg-white text-xs font-medium text-earth-700 transition-colors hover:bg-earth-50 disabled:cursor-wait",
  FOCUS,
);

export interface PhotoActions {
  uploading: PhotoSlot | null;
  onUpload: (slot: PhotoSlot, files: File[]) => void;
  /** Asks first, then runs. */
  onRemove: (remove: () => void) => void;
}

function ImagesForm({ draft, set, uploading, onUpload, onRemove }: FormProps & PhotoActions) {
  const t = useTranslations("dashboardHomestay");
  const inputs = useRef<Partial<Record<PhotoSlot, HTMLInputElement | null>>>({});
  const pick = (slot: PhotoSlot) => inputs.current[slot]?.click();
  const file = (slot: PhotoSlot) => (
    <input
      ref={(el) => { inputs.current[slot] = el; }}
      type="file"
      accept="image/*"
      multiple={slot === "gallery"}
      className="hidden"
      data-slot-name={slot}
      onChange={(e) => {
        const files = Array.from(e.target.files ?? []);
        e.target.value = ""; // the same photo can be picked again
        if (files.length > 0) onUpload(slot, files);
      }}
    />
  );
  const icon = (slot: PhotoSlot) => (uploading === slot ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Upload className="h-5 w-5" aria-hidden />);

  return (
    <>
      <div>
        <p className={LABEL}>{t("heroImage")}</p>
        {draft.hero_image_url ? (
          <div className="relative aspect-video max-w-[480px] overflow-hidden rounded-xl bg-earth-100">
            <Image src={draft.hero_image_url} alt={t("heroImage")} fill sizes="480px" className="object-cover" />
            <Button type="button" variant="outline" disabled={uploading !== null} onClick={() => pick("hero")} className="absolute bottom-2 left-2 h-10 rounded-full border-transparent bg-white px-3.5 text-earth-800 hover:bg-earth-50">
              {uploading === "hero" && <Loader2 className="animate-spin" aria-hidden />}
              {t("changePhoto")}
            </Button>
            <RemovePhoto label={t("removeHero")} onClick={() => onRemove(() => set({ hero_image_url: "" }))} />
          </div>
        ) : (
          <button type="button" disabled={uploading !== null} onClick={() => pick("hero")} className={cn(ADD_TILE, "aspect-video max-w-[480px] rounded-xl")}>
            {icon("hero")}
            {t("addHero")}
          </button>
        )}
        {file("hero")}
        <p className={HINT}>{t("imageHint")}</p>
      </div>

      <div>
        <p className={LABEL}>
          {t("gallery")} <span className="font-normal text-earth-600">{t("galleryCount", { count: draft.gallery.length, max: MAX_GALLERY })}</span>
        </p>
        <div className="grid grid-cols-3 gap-2 @lg:grid-cols-4">
          {draft.gallery.length < MAX_GALLERY && (
            <button type="button" disabled={uploading !== null} onClick={() => pick("gallery")} className={cn(ADD_TILE, "aspect-[4/3] rounded-[10px]")}>
              {icon("gallery")}
              {t("addPhoto")}
            </button>
          )}
          {draft.gallery.map((src, i) => (
            <div key={src} className="relative aspect-[4/3] overflow-hidden rounded-[10px] bg-earth-100">
              <Image src={src} alt={`${t("gallery")} ${i + 1}`} fill sizes="(max-width: 1024px) 33vw, 160px" className="object-cover" />
              <RemovePhoto label={t("removePhoto", { number: i + 1 })} onClick={() => onRemove(() => set({ gallery: draft.gallery.filter((_, j) => j !== i) }))} />
            </div>
          ))}
        </div>
        {file("gallery")}
      </div>

      <div>
        <p className={LABEL}>{t("logo")}</p>
        <div className="flex items-center gap-3">
          <div className="relative grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-xl bg-brand-50 text-brand">
            {draft.logo_url ? (
              <>
                <Image src={draft.logo_url} alt={t("logo")} fill sizes="80px" className="object-cover" />
                <RemovePhoto label={t("removeLogo")} onClick={() => onRemove(() => set({ logo_url: "" }))} />
              </>
            ) : (
              <ImageIcon className="h-5 w-5" aria-hidden />
            )}
          </div>
          <div>
            <Button type="button" variant="outline" disabled={uploading !== null} onClick={() => pick("logo")} className={PILL_BUTTON}>
              {uploading === "logo" && <Loader2 className="animate-spin" aria-hidden />}
              {draft.logo_url ? t("changeLogo") : t("addLogo")}
            </Button>
            <p className={HINT}>{t("logoHint")}</p>
          </div>
          {file("logo")}
        </div>
      </div>
    </>
  );
}

/** Amenities and house rules: what is chosen, an own item, and the ready-made ones. */
function ChipList({ kind, items, icons, presets, onChange, copy }: {
  kind: ListKind;
  items: string[];
  icons: Record<string, string>;
  presets: readonly string[];
  onChange: (items: string[], icons: Record<string, string>) => void;
  copy: { selected: string; own: string; placeholder: string; common: string };
}) {
  const t = useTranslations("dashboardHomestay");
  const [own, setOwn] = useState("");
  /** The chosen item whose icon is being changed. */
  const [picking, setPicking] = useState<string | null>(null);
  const ownId = `homestay-own-${kind}`;
  const iconOf = (item: string) => icons[item] || autoIconKey(item, kind);

  const addOwn = () => {
    const value = own.trim();
    if (value && !items.includes(value)) onChange([...items, value], icons);
    setOwn("");
  };

  return (
    <>
      <div>
        <p className={LABEL}>
          {copy.selected} <span className="font-normal text-earth-600">{items.length}</span>
        </p>
        {items.length === 0 ? (
          <p className="text-sm text-earth-600">{t("noneSelected")}</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {items.map((item) => (
              <li key={item} className="inline-flex min-h-10 max-w-full items-center rounded-[20px] border border-brand bg-brand-50 pl-0.5 text-sm leading-[1.35] text-brand-700">
                <button
                  type="button"
                  aria-label={`${t("changeIcon")} ${item}`}
                  aria-expanded={picking === item}
                  onClick={() => setPicking(picking === item ? null : item)}
                  className={cn("grid h-9 w-8 shrink-0 cursor-pointer place-items-center rounded-full text-brand", FOCUS)}
                >
                  <ListIcon name={iconOf(item)} kind={kind} className="h-4 w-4" />
                </button>
                <span className="min-w-0 py-1 break-words">{item}</span>
                <button
                  type="button"
                  aria-label={`${t("remove")} ${item}`}
                  onClick={() => {
                    onChange(items.filter((x) => x !== item), icons);
                    setPicking(null);
                  }}
                  className={cn("grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-full text-brand", FOCUS)}
                >
                  <X className="h-3.5 w-3.5" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
        {picking && (
          <div className="mt-2.5 rounded-xl border border-earth-200 bg-white p-2.5">
            <p className="mb-1 text-xs text-earth-600">{t("iconOf", { item: picking })}</p>
            <div className="grid grid-cols-[repeat(auto-fill,40px)] gap-0.5">
              {Object.keys(LIST_ICONS).map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-label={key}
                  aria-pressed={key === iconOf(picking)}
                  onClick={() => {
                    onChange(items, { ...icons, [picking]: key });
                    setPicking(null);
                  }}
                  className={cn(
                    "grid h-10 cursor-pointer place-items-center rounded-lg border",
                    FOCUS,
                    key === iconOf(picking) ? "border-brand bg-brand-50 text-brand" : "border-transparent text-earth-700 hover:bg-earth-100",
                  )}
                >
                  <ListIcon name={key} kind={kind} className="h-4 w-4" />
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div>
        <label htmlFor={ownId} className={LABEL}>{copy.own}</label>
        <div className="flex gap-2">
          <Input
            id={ownId}
            value={own}
            onChange={(e) => setOwn(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault(); // Enter adds the item; it must not save the topic
              addOwn();
            }}
            placeholder={copy.placeholder}
            className={INPUT}
          />
          <Button type="button" variant="outline" onClick={addOwn} disabled={!own.trim()} className={PILL_BUTTON}>
            <Plus aria-hidden />
            {t("add")}
          </Button>
        </div>
      </div>

      <div>
        <p className={LABEL}>{copy.common}</p>
        <div className="flex flex-wrap gap-2">
          {presets.filter((item) => !items.includes(item)).map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => onChange([...items, item], icons)}
              className={cn("inline-flex min-h-10 max-w-full cursor-pointer items-center gap-1.5 rounded-[20px] border border-earth-300 bg-white py-1 pr-3.5 pl-2.5 text-left text-sm leading-[1.35] text-earth-800 transition-colors hover:border-earth-500 hover:bg-earth-50", FOCUS)}
            >
              <Plus className="h-4 w-4 shrink-0 text-earth-600" aria-hidden />
              <ListIcon name={autoIconKey(item, kind)} kind={kind} className="h-4 w-4 shrink-0 text-earth-600" />
              <span className="min-w-0">{item}</span>
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

function FaqForm({ draft: { faq }, set }: FormProps) {
  const t = useTranslations("dashboardHomestay");
  const [open, setOpen] = useState(-1);
  // Adding or moving a question redraws the row: put the focus back where the host is working.
  const focusId = useRef<string | null>(null);
  useEffect(() => {
    if (focusId.current) document.getElementById(focusId.current)?.focus();
    focusId.current = null;
  });

  const update = (patch: Partial<Fields["faq"][number]>) => set({ faq: faq.map((f, i) => (i === open ? { ...f, ...patch } : f)) });
  const move = (delta: -1 | 1) => {
    const next = [...faq];
    [next[open], next[open + delta]] = [next[open + delta], next[open]];
    set({ faq: next });
    setOpen(open + delta);
    focusId.current = `faq-${open + delta}`;
  };
  const iconButton = cn("grid h-11 w-11 cursor-pointer place-items-center rounded-full text-earth-700 hover:bg-earth-100 disabled:cursor-not-allowed disabled:opacity-40 [&_svg]:h-[18px] [&_svg]:w-[18px]", FOCUS);

  return (
    <>
      {faq.length === 0 ? (
        <p className="text-sm text-earth-600">{t("faqHint")}</p>
      ) : (
        <ul className="divide-y divide-earth-200 overflow-hidden rounded-xl border border-earth-200">
          {faq.map((item, i) => (
            <li key={i}>
              <button
                id={`faq-${i}`}
                type="button"
                aria-expanded={open === i}
                onClick={() => setOpen(open === i ? -1 : i)}
                className="flex min-h-[52px] w-full cursor-pointer items-center gap-2 bg-white px-3.5 py-2 text-left text-sm font-medium text-earth-900 hover:bg-earth-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand"
              >
                <span className="min-w-0 flex-1 break-words">{item.question || t("faqNew")}</span>
                <ChevronDown className={cn("h-4 w-4 shrink-0 text-earth-600 transition-transform duration-200 motion-reduce:transition-none", open === i && "rotate-180")} aria-hidden />
              </button>
              {open === i && (
                <div className="grid gap-3.5 px-3.5 pt-1 pb-3.5">
                  <TextField id="faq-question" label={t("faqQuestion")} value={item.question} onChange={(e) => update({ question: e.target.value })} placeholder={t("faqQuestionPlaceholder")} />
                  <div>
                    <label htmlFor="faq-answer" className={LABEL}>{t("faqAnswer")}</label>
                    <Textarea id="faq-answer" rows={3} value={item.answer} onChange={(e) => update({ answer: e.target.value })} placeholder={t("faqAnswerPlaceholder")} className="rounded-lg bg-white" />
                  </div>
                  <div className="flex justify-end gap-1">
                    <button type="button" className={iconButton} disabled={i === 0} onClick={() => move(-1)} aria-label={t("faqMoveUp")}><ArrowUp aria-hidden /></button>
                    <button type="button" className={iconButton} disabled={i === faq.length - 1} onClick={() => move(1)} aria-label={t("faqMoveDown")}><ArrowDown aria-hidden /></button>
                    <button
                      type="button"
                      className={cn(iconButton, "text-red-700")}
                      onClick={() => {
                        set({ faq: faq.filter((_, j) => j !== i) });
                        setOpen(-1);
                        focusId.current = "faq-add";
                      }}
                      aria-label={t("faqRemove")}
                    >
                      <Trash2 aria-hidden />
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <div>
        <Button
          id="faq-add"
          type="button"
          variant="outline"
          className={PILL_BUTTON}
          onClick={() => {
            set({ faq: [...faq, { question: "", answer: "" }] });
            setOpen(faq.length);
            focusId.current = "faq-question";
          }}
        >
          <Plus aria-hidden />
          {t("faqAdd")}
        </Button>
      </div>
    </>
  );
}

const MONTHS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"] as const;

function DepositForm({ draft, set }: FormProps) {
  const t = useTranslations("dashboardHomestay");
  const { deposit_amount: base, deposit_by_month: months } = draft;
  return (
    <>
      <div className="max-w-60">
        <TextField
          id="host-deposit"
          label={t("defaultDeposit")}
          prefix="฿"
          type="number"
          inputMode="numeric"
          min={0}
          value={base || ""}
          onChange={(e) => set({ deposit_amount: money(e.target.value) })}
          placeholder="0"
          hint={t("defaultDepositHint")}
          className={cn(NUMBER, "pl-1.5")}
        />
      </div>
      <div role="group" aria-labelledby="monthly-deposit">
        <div className="flex items-center justify-between gap-2">
          <p id="monthly-deposit" className="text-sm font-semibold text-earth-900">{t("monthlyDeposit")}</p>
          <button
            type="button"
            onClick={() => set({ deposit_by_month: base > 0 ? Object.fromEntries(MONTHS.map((m) => [m, base])) : {} })}
            className={cn("min-h-10 cursor-pointer rounded-sm text-sm font-medium text-brand underline-offset-4 hover:underline", FOCUS)}
          >
            {t("applyToAll")}
          </button>
        </div>
        <p className="mb-3 text-xs text-earth-600">{t("monthlyDepositHint")}</p>
        <div className="grid grid-cols-3 gap-x-2 gap-y-3 @lg:grid-cols-6">
          {MONTHS.map((m) => (
            <label key={m} className="block text-xs text-earth-700">
              {t(`month${m}`)}
              <Input
                type="number"
                inputMode="numeric"
                min={0}
                value={months[m] ?? ""}
                onChange={(e) => {
                  const next = { ...months, [m]: money(e.target.value) };
                  if (next[m] === 0) delete next[m]; // blank: the default applies
                  set({ deposit_by_month: next });
                }}
                placeholder={String(base)}
                className={cn(INPUT, NUMBER, "mt-1 px-1 text-center tabular-nums", months[m] > 0 && "border-brand bg-brand-50 font-medium")}
              />
            </label>
          ))}
        </div>
      </div>
    </>
  );
}

/** The form of one topic. Every one edits `draft`; the page saves it. */
export function TopicForm({ topic, draft, set, errors, photos }: FormProps & { topic: Topic; errors: FieldErrors; photos: PhotoActions }): ReactNode {
  const t = useTranslations("dashboardHomestay");
  const props = { draft, set };
  switch (topic) {
    case "images":
      return <ImagesForm {...props} {...photos} />;
    case "basic":
      return (
        <>
          <NameField {...props} errors={errors} />
          <SlugField {...props} errors={errors} />
          <TextField id="homestay-tagline" label={t("tagline")} value={draft.tagline} onChange={(e) => set({ tagline: e.target.value })} placeholder={t("taglinePlaceholder")} />
          <div>
            <p id="homestay-description" className={LABEL}>{t("description")}</p>
            <RichTextEditor className={EDITOR} ariaLabelledBy="homestay-description" value={draft.description} onChange={(description) => set({ description })} placeholder={t("descriptionPlaceholder")} />
          </div>
        </>
      );
    case "location": {
      const isMap = isMapEmbedUrl(draft.map_embed_url);
      return (
        <>
          <LocationField {...props} errors={errors} />
          <TextField
            id="homestay-mapEmbedUrl"
            label={t("mapEmbedUrl")}
            value={draft.map_embed_url}
            onChange={(e) => set({ map_embed_url: e.target.value })}
            placeholder={t("mapEmbedUrlPlaceholder")}
            hint={t("mapEmbedUrlHint")}
            // The homestay page shows only an embed link; a share link would be no map at all (re-critique 2026-12-16).
            warning={draft.map_embed_url.trim() && !isMap ? t("mapEmbedUrlNotEmbed") : undefined}
          />
          {isMap && (
            <iframe
              src={draft.map_embed_url}
              className="h-56 w-full rounded-xl border border-earth-200"
              loading="lazy"
              allowFullScreen
              referrerPolicy="no-referrer-when-downgrade"
              title={t("mapEmbedUrl")}
            />
          )}
        </>
      );
    }
    case "amenities":
      return (
        <ChipList
          kind="amenity"
          items={draft.amenities}
          icons={draft.amenity_icons}
          presets={AMENITY_PRESETS}
          onChange={(amenities, amenity_icons) => set({ amenities, amenity_icons })}
          copy={{ selected: t("selectedAmenities"), own: t("addCustomAmenity"), placeholder: t("customAmenityPlaceholder"), common: t("commonAmenities") }}
        />
      );
    case "rules":
      return (
        <ChipList
          kind="rule"
          items={draft.prohibitions}
          icons={draft.prohibition_icons}
          presets={RULE_PRESETS}
          onChange={(prohibitions, prohibition_icons) => set({ prohibitions, prohibition_icons })}
          copy={{ selected: t("selectedProhibitions"), own: t("addCustomProhibition"), placeholder: t("customProhibitionPlaceholder"), common: t("commonProhibitions") }}
        />
      );
    case "social":
      return (
        <>
          <p className="text-sm text-earth-600">{t("socialMediaHint")}</p>
          <div className="grid gap-5 @lg:grid-cols-2">
            <TextField id="homestay-facebookUrl" label={t("facebookUrl")} value={draft.facebook_url} onChange={(e) => set({ facebook_url: e.target.value })} placeholder={t("facebookPlaceholder")} />
            <TextField id="homestay-instagramUrl" label={t("instagramUrl")} value={draft.instagram_url} onChange={(e) => set({ instagram_url: e.target.value })} placeholder={t("instagramPlaceholder")} />
            <TextField id="homestay-tiktokUrl" label={t("tiktokUrl")} value={draft.tiktok_url} onChange={(e) => set({ tiktok_url: e.target.value })} placeholder={t("tiktokPlaceholder")} />
            <TextField id="homestay-lineId" label={t("lineId")} value={draft.line_id} onChange={(e) => set({ line_id: e.target.value })} placeholder={t("lineIdPlaceholder")} />
          </div>
        </>
      );
    case "times":
      return (
        <div className="grid grid-cols-2 gap-5">
          <TextField id="homestay-checkInTime" label={t("checkInTime")} type="time" value={draft.check_in_time} onChange={(e) => set({ check_in_time: e.target.value })} />
          <TextField id="homestay-checkOutTime" label={t("checkOutTime")} type="time" value={draft.check_out_time} onChange={(e) => set({ check_out_time: e.target.value })} />
        </div>
      );
    case "info":
      return (
        <>
          <p id="homestay-info" className="text-sm text-earth-600">{t("checkInInfoHint")}</p>
          <RichTextEditor className={EDITOR} ariaLabelledBy="homestay-info" value={draft.check_in_info} onChange={(check_in_info) => set({ check_in_info })} placeholder={t("checkInInfoPlaceholder")} />
        </>
      );
    case "faq":
      return <FaqForm {...props} />;
    case "deposit":
      return <DepositForm {...props} />;
    case "cancellation":
      return (
        <>
          <PillChoice
            id="cancellation-days"
            label={t("cancellationDays")}
            hint={t("cancellationDaysHint")}
            options={[0, 3, 7, 15, 30]}
            value={draft.cancellation_days}
            name={(days) => (days === 0 ? t("cancellationDisabled") : t("cancellationDaysLabel", { days }))}
            onChange={(cancellation_days) => set({ cancellation_days })}
          />
          <div>
            <p id="homestay-policies" className={LABEL}>{t("policiesTitle")}</p>
            <RichTextEditor className={EDITOR} ariaLabelledBy="homestay-policies" value={draft.policies} onChange={(policies) => set({ policies })} placeholder={t("policiesPlaceholder")} />
          </div>
        </>
      );
    case "mode":
      return (
        <>
          <GuestBookingModeField value={draft.guest_booking_mode} onChange={(guest_booking_mode) => set({ guest_booking_mode })} facebookUrl={draft.facebook_url} />
          <PillChoice
            id="draft-hours"
            label={t("resumeDraftHours")}
            hint={t("resumeDraftHoursHint")}
            options={[0, 1, 3, 6, 24, 72, 168]}
            value={draft.booking_draft_hours}
            name={(hours) => (hours === 0 ? t("resumeDraftDisabled") : hours < 24 ? t("resumeDraftHoursLabel", { hours }) : t("resumeDraftDaysLabel", { days: hours / 24 }))}
            onChange={(booking_draft_hours) => set({ booking_draft_hours })}
          />
        </>
      );
  }
}
