"use client";

import { useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import { format, parseISO } from "date-fns";
import { th as thLocale } from "date-fns/locale";
import { CalendarDays, Loader2, Upload, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { fmtTHB } from "@/lib/format-currency";
import { fmtDate, fmtDateStr, fmtRange } from "@/lib/format-date";
import { seasonOn } from "@/lib/room-rates";
import { ADD_TILE, EDITOR, FOCUS, HINT, LABEL, NUMBER, PillChoice, RemovePhoto, TextField } from "@/components/dashboard/edit-panel";
import { Calendar } from "@/components/ui/calendar";
import { RichTextEditor } from "@/components/ui/rich-text-editor";
import { clashingSeason, pickDay, type Draft, type House, type Problems, type Target } from "./houses";

export const MAX_PHOTOS = 15;
/** Monday first; the numbers are JS Date.getDay(). */
const WEEK = [1, 2, 3, 4, 5, 6, 0] as const;

interface FormProps {
  draft: Draft;
  set: (patch: Partial<Draft>) => void;
  /** The message under a field, when it stopped a save. */
  error: (field: keyof Draft) => string | undefined;
}

function CountField({ id, label, field, draft, set, error }: FormProps & { id: string; label: string; field: "guests" | "quantity" | "adults" | "children" }) {
  return <TextField id={id} label={label} type="number" inputMode="numeric" min={0} value={draft[field]} onChange={(e) => set({ [field]: e.target.value })} error={error(field)} className={NUMBER} />;
}

function MoneyField({ label, hint, field, draft, set, error }: FormProps & { label: string; hint?: string; field: "price" | "surcharge" }) {
  return (
    <div className="max-w-60">
      <TextField
        id={`house-${field}`}
        label={label}
        prefix={field === "surcharge" ? "+฿" : "฿"}
        type="number"
        inputMode="numeric"
        min={0}
        value={draft[field]}
        onChange={(e) => set({ [field]: e.target.value })}
        placeholder="0"
        hint={hint}
        error={error(field)}
        className={cn(NUMBER, "pl-1.5")}
      />
    </div>
  );
}

/** The four things a house cannot do without: also the whole form for a new one. */
export function NewHouseFields(props: FormProps) {
  const t = useTranslations("dashboardRooms");
  return (
    <>
      <NameField {...props} label={t("roomName")} placeholder={t("roomNamePlaceholder")} />
      <MoneyField {...props} field="price" label={t("nightlyPrice")} />
      <SizeFields {...props} />
    </>
  );
}

function NameField({ draft, set, error, label, placeholder }: FormProps & { label: string; placeholder: string }) {
  return <TextField id="house-name" label={label} value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder={placeholder} error={error("name")} />;
}

function SizeFields(props: FormProps) {
  const t = useTranslations("dashboardRooms");
  return (
    <div className="grid grid-cols-2 gap-3">
      <CountField {...props} id="house-guests" field="guests" label={t("maxGuests")} />
      <CountField {...props} id="house-quantity" field="quantity" label={t("quantity")} />
    </div>
  );
}

export interface PhotoActions {
  uploading: boolean;
  onUpload: (files: File[]) => void;
  /** Asks first, then runs. */
  onRemove: (remove: () => void) => void;
}

function PhotosForm({ draft: { images }, set, uploading, onUpload, onRemove }: FormProps & PhotoActions) {
  const t = useTranslations("dashboardRooms");
  const input = useRef<HTMLInputElement>(null);
  return (
    <div>
      <p className={LABEL}>{t("photosOfMax", { count: images.length, max: MAX_PHOTOS })}</p>
      <div className="grid grid-cols-3 gap-2">
        {images.length < MAX_PHOTOS && (
          <button type="button" disabled={uploading} onClick={() => input.current?.click()} className={cn(ADD_TILE, "aspect-[4/3] rounded-[10px]")}>
            {uploading ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Upload className="h-5 w-5" aria-hidden />}
            {t("addPhoto")}
          </button>
        )}
        {images.map((src, i) => (
          <div key={src} className="relative aspect-[4/3] overflow-hidden rounded-[10px] bg-earth-100">
            <Image src={src} alt={t("photoNumber", { number: i + 1 })} fill sizes="(max-width: 1024px) 33vw, 180px" className="object-cover" />
            {i === 0 && <span className="absolute bottom-1.5 left-1.5 rounded-full bg-white px-2 text-xs leading-[22px] font-medium text-earth-900">{t("cover")}</span>}
            <RemovePhoto label={t("removePhoto", { number: i + 1 })} onClick={() => onRemove(() => set({ images: images.filter((_, j) => j !== i) }))} />
          </div>
        ))}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = ""; // the same photo can be picked again
          if (files.length > 0) onUpload(files);
        }}
      />
      <p className={HINT}>{t("coverHint")}</p>
    </div>
  );
}

/** One month, in the form itself. `picked` days are solid, the ones `between` them tinted. */
function MonthCalendar({ from, today, picked, between, onPick }: {
  /** The day whose month it opens on. */
  from: string;
  today: string;
  picked: (day: string) => boolean;
  between?: (day: string) => boolean;
  onPick: (day: string) => void;
}) {
  const t = useTranslations("dashboardRooms");
  const locale = useLocale();
  const key = (d: Date) => format(d, "yyyy-MM-dd");
  const monthName = (d: Date) => fmtDate(d, "MMMM yyyy", locale);
  return (
    <Calendar
      defaultMonth={parseISO(from || today)}
      today={parseISO(today)}
      showOutsideDays={false}
      locale={locale === "th" ? thLocale : undefined}
      formatters={{ formatCaption: monthName }}
      labels={{
        labelGrid: monthName,
        labelPrevious: () => t("prevMonth"),
        labelNext: () => t("nextMonth"),
        labelDayButton: (d, modifiers) => `${fmtDate(d, "d MMMM yyyy", locale)}${modifiers.selected ? `, ${t("picked")}` : ""}`,
      }}
      modifiers={{ selected: (d) => picked(key(d)), range_middle: (d) => between?.(key(d)) ?? false }}
      onDayClick={(d) => onPick(key(d))}
      classNames={{
        today: "[&_.day-btn]:font-bold [&_.day-btn]:underline [&_.day-btn]:underline-offset-4",
        range_middle: "bg-brand-50 [&_.day-btn]:text-brand-700 [&_.day-btn]:hover:bg-brand-100",
      }}
      className="max-w-84 rounded-[14px] border border-earth-200 bg-white px-2 pt-2 pb-2.5 [&_.day-btn]:rounded-[10px] lg:[&_.day-btn]:size-[38px]"
    />
  );
}

/** Two days picked in one calendar, which opens under them. */
function RangeField({ labels, empty, today, draft, set, error }: FormProps & { labels: Record<"start" | "end", string>; empty: string; today: string }) {
  const locale = useLocale();
  const [picking, setPicking] = useState<{ field: "start" | "end"; from: string } | null>(null);
  const { start, end } = draft;
  const problem = error("start");
  return (
    <div>
      <div className="grid grid-cols-2 gap-3">
        {(["start", "end"] as const).map((field) => (
          <div key={field}>
            <p id={`house-${field}-label`} className={LABEL}>{labels[field]}</p>
            <button
              id={`house-${field}`}
              type="button"
              aria-labelledby={`house-${field}-label house-${field}`}
              aria-expanded={picking?.field === field}
              aria-describedby={problem ? "house-start-note" : undefined}
              onClick={() => setPicking(picking?.field === field ? null : { field, from: draft[field] || start })}
              className={cn(
                "flex h-11 w-full cursor-pointer items-center gap-2 rounded-lg border border-input bg-white px-3 text-left text-base whitespace-nowrap tabular-nums outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-expanded:border-brand aria-expanded:ring-[3px] aria-expanded:ring-brand/25 lg:h-10 lg:text-sm",
                problem && "border-destructive",
              )}
            >
              <CalendarDays className="h-4 w-4 shrink-0 text-earth-600" aria-hidden />
              {draft[field] ? fmtDateStr(draft[field], "d MMM yyyy", locale) : <span className="text-earth-600">{empty}</span>}
            </button>
          </div>
        ))}
      </div>
      {problem && <p id="house-start-note" className="mt-1.5 text-xs text-red-700">{problem}</p>}
      {picking && (
        <div className="mt-2.5">
          <MonthCalendar
            key={picking.from}
            from={picking.from}
            today={today}
            picked={(day) => day === start || day === end}
            between={(day) => !!start && !!end && day > start && day < end}
            onPick={(day) => {
              const { next, ...range } = pickDay(draft, day, picking.field);
              set(range);
              setPicking(next && { ...picking, field: next });
              if (!next) document.getElementById("house-end")?.focus();
            }}
          />
        </div>
      )}
    </div>
  );
}

function SpecialForm({ house, target, today, ...props }: FormProps & { house: House; target: Target; today: string }) {
  const t = useTranslations("dashboardRooms");
  const locale = useLocale();
  const { draft, set, error } = props;
  const toggle = <T,>(list: T[], item: T) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item].sort());

  // What a guest pays once the surcharge is on: a normal night, then a night of the season running now.
  const add = parseInt(draft.surcharge);
  const season = seasonOn(house.room_seasonal_prices, today);
  const sums = [
    { name: t("normalNight"), price: house.price_per_night },
    ...(season ? [{ name: t("seasonNight", { name: season.name }), price: season.price_per_night }] : []),
  ];
  const problem = error(draft.rule === "weekday" ? "weekdays" : "dates");
  const group = (field: string) => ({
    id: field,
    role: "group",
    tabIndex: -1,
    "aria-labelledby": `${field}-label`,
    "aria-describedby": problem ? `${field}-note` : undefined,
  });
  const note = (field: string) => problem && <p id={`${field}-note`} className="mt-1.5 text-xs text-red-700">{problem}</p>;

  return (
    <>
      <NameField {...props} label={t("specialName")} placeholder={t("specialNamePlaceholder")} />
      <PillChoice
        id="house-rule"
        label={t("specialRuleType")}
        options={["weekday", "date"] as const}
        value={draft.rule}
        name={(rule) => t(rule === "weekday" ? "specialRuleWeekday" : "specialRuleDate")}
        onChange={(rule) => set({ rule })}
      />
      {draft.rule === "weekday" ? (
        <>
          <div>
            <p id="house-weekdays-label" className={LABEL}>{t("specialWeekdays")}</p>
            <div {...group("house-weekdays")} className="grid max-w-[400px] grid-cols-7 gap-1.5 outline-none">
              {WEEK.map((day) => (
                <button
                  key={day}
                  type="button"
                  aria-label={t(`weekday${day}`)}
                  aria-pressed={draft.weekdays.includes(day)}
                  onClick={() => set({ weekdays: toggle(draft.weekdays, day) })}
                  className={cn(
                    "h-11 cursor-pointer rounded-full border text-sm font-medium transition-colors",
                    FOCUS,
                    draft.weekdays.includes(day) ? "border-brand bg-brand-50 text-brand" : "border-earth-300 bg-white text-earth-800 hover:border-earth-500",
                  )}
                >
                  {t(`weekdayShort${day}`)}
                </button>
              ))}
            </div>
            {note("house-weekdays")}
          </div>
          <PillChoice
            id="house-window"
            label={t("specialWindow")}
            options={["all", "some"] as const}
            value={draft.windowed ? "some" : "all"}
            name={(window) => t(window === "all" ? "specialAllYear" : "specialSomeDates")}
            onChange={(window) => set({ windowed: window === "some" })}
          />
          {draft.windowed && <RangeField {...props} labels={{ start: t("windowStart"), end: t("windowEnd") }} empty={t("windowOpen")} today={today} />}
        </>
      ) : (
        <div>
          <p id="house-dates-label" className={LABEL}>
            {t("specialDates")} <span className="font-normal text-earth-600">{t("specialDatesCount", { count: draft.dates.length })}</span>
          </p>
          <div {...group("house-dates")} className="outline-none">
            <MonthCalendar from={draft.dates[0] ?? ""} today={today} picked={(day) => draft.dates.includes(day)} onPick={(day) => set({ dates: toggle(draft.dates, day) })} />
          </div>
          {note("house-dates")}
          {draft.dates.length > 0 && (
            <ul className="mt-2.5 flex flex-wrap gap-2">
              {draft.dates.map((day) => (
                <li key={day} className="inline-flex min-h-10 items-center rounded-[20px] border border-brand bg-brand-50 pl-3 text-sm text-brand-700 tabular-nums">
                  {fmtDateStr(day, "d MMM yyyy", locale)}
                  <button
                    type="button"
                    aria-label={t("removeDate", { date: fmtDateStr(day, "d MMM yyyy", locale) })}
                    onClick={() => set({ dates: toggle(draft.dates, day) })}
                    className={cn("grid h-9 w-9 cursor-pointer place-items-center rounded-full text-brand", FOCUS)}
                  >
                    <X className="h-3.5 w-3.5" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div>
        <MoneyField {...props} field="surcharge" label={t("addPerNight")} />
        {add > 0 ? (
          <ul className={cn(HINT, "tabular-nums")}>
            {sums.map(({ name, price }) => (
              <li key={name}>
                {name} {fmtTHB(price)} + {fmtTHB(add)} = <b className="font-semibold text-earth-900">{fmtTHB(price + add)}</b>
              </li>
            ))}
          </ul>
        ) : (
          <p className={HINT}>{t("specialSurchargeHint")}</p>
        )}
      </div>
      {house.room_special_prices.some((s) => s.id !== target.id) && <p className="text-xs leading-[1.55] text-earth-600">{t("specialPrecedenceHint")}</p>}
    </>
  );
}

/** The form of one row. Every one edits `draft`; the page saves it. */
export function HouseForm({ house, target, today, errors, photos, draft, set }: {
  house: House;
  target: Target;
  today: string;
  errors: Problems;
  photos: PhotoActions;
} & Pick<FormProps, "draft" | "set">): ReactNode {
  const t = useTranslations("dashboardRooms");
  const locale = useLocale();
  const error = (field: keyof Draft) => {
    const key = errors[field];
    if (!key) return undefined;
    const clash = key === "errorOverlap" && clashingSeason(house, draft, target.id);
    return clash ? t(key, { name: clash.name, dates: fmtRange(clash.start_date, clash.end_date, locale) }) : t(key);
  };
  const props = { draft, set, error };

  switch (target.kind) {
    case "photos":
      return <PhotosForm {...props} {...photos} />;
    case "basic":
      return (
        <>
          <NameField {...props} label={t("roomName")} placeholder={t("roomNamePlaceholder")} />
          <SizeFields {...props} />
          <div>
            <p id="house-description" className={LABEL}>{t("roomDescription")}</p>
            <RichTextEditor className={EDITOR} ariaLabelledBy="house-description" value={draft.description} onChange={(description) => set({ description })} placeholder={t("roomDescPlaceholder")} />
          </div>
        </>
      );
    case "base":
      return <MoneyField {...props} field="price" label={t("nightlyPrice")} hint={t("basePriceHint")} />;
    case "season":
      return (
        <>
          <NameField {...props} label={t("seasonName")} placeholder={t("seasonNamePlaceholder")} />
          <RangeField {...props} labels={{ start: t("firstDay"), end: t("lastDay") }} empty={t("pickDate")} today={today} />
          <MoneyField {...props} field="price" label={t("seasonPrice")} hint={t("seasonPriceHint", { price: fmtTHB(house.price_per_night) })} />
        </>
      );
    case "special":
      return <SpecialForm {...props} house={house} target={target} today={today} />;
    case "tier":
      return (
        <>
          <div className="grid grid-cols-2 gap-3">
            <CountField {...props} id="house-adults" field="adults" label={t("tierAdults")} />
            <CountField {...props} id="house-children" field="children" label={t("tierChildren")} />
          </div>
          <TextField
            id="house-detail"
            label={<>{t("tierDetail")} <span className="font-normal text-earth-600">{t("optional")}</span></>}
            value={draft.detail}
            onChange={(e) => set({ detail: e.target.value })}
            placeholder={t("tierDetailPlaceholder")}
          />
          <PillChoice
            id="house-tier-price"
            label={t("tierPrice")}
            options={["base", "add"] as const}
            value={draft.atBase ? "base" : "add"}
            name={(price) => t(price === "base" ? "normalPrice" : "tierAdds")}
            onChange={(price) => set({ atBase: price === "base" })}
          />
          {draft.atBase ? <p className="text-xs leading-[1.55] text-earth-600">{t("tierAtBaseHint")}</p> : <MoneyField {...props} field="surcharge" label={t("addPerNight")} />}
        </>
      );
    case "option":
      return (
        <>
          <NameField {...props} label={t("optionName")} placeholder={t("optionNamePlaceholder")} />
          <MoneyField {...props} field="price" label={t("optionPrice")} />
          <PillChoice
            id="house-per"
            label={t("pricingType")}
            options={["per_night", "per_time"] as const}
            value={draft.per}
            name={(per) => t(per === "per_night" ? "pricingTypePerNight" : "pricingTypePerStay")}
            onChange={(per) => set({ per })}
          />
        </>
      );
  }
}
