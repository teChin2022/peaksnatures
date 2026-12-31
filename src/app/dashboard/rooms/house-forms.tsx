"use client";

import { useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import { Loader2, Upload, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { fmtTHB } from "@/lib/format-currency";
import { fmtDateStr, fmtRange } from "@/lib/format-date";
import { guestAges, guestTypeName, hasDefaultPriceTier } from "@/lib/guest-pricing";
import { seasonOn } from "@/lib/room-rates";
import { ADD_TILE, EDITOR, FOCUS, HINT, LABEL, NUMBER, PillChoice, RemovePhoto, SWITCH, TextField } from "@/components/dashboard/edit-panel";
import { DateButton, MonthCalendar } from "@/components/dashboard/month-calendar";
import { Input } from "@/components/ui/input";
import { RichTextEditor } from "@/components/ui/rich-text-editor";
import { Switch } from "@/components/ui/switch";
import { clashingSeason, exampleParties, pickDay, typedCounters, typesHold, typesIn, type Draft, type House, type Problems, type Target } from "./houses";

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

/** Two days picked in one calendar, which opens under them. */
function RangeField({ labels, empty, today, draft, set, error }: FormProps & { labels: Record<"start" | "end", string>; empty: string; today: string }) {
  const [picking, setPicking] = useState<{ field: "start" | "end"; from: string } | null>(null);
  const { start, end } = draft;
  const problem = error("start");
  return (
    <div>
      <div className="grid grid-cols-2 gap-3">
        {(["start", "end"] as const).map((field) => (
          <div key={field}>
            <p id={`house-${field}-label`} className={LABEL}>{labels[field]}</p>
            <DateButton
              id={`house-${field}`}
              aria-labelledby={`house-${field}-label house-${field}`}
              aria-expanded={picking?.field === field}
              aria-describedby={problem ? "house-start-note" : undefined}
              onClick={() => setPicking(picking?.field === field ? null : { field, from: draft[field] || start })}
              day={draft[field]}
              empty={empty}
              invalid={!!problem}
            />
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

/** Lets guests pick adults and children apart, instead of the house's groups: limits, extra prices and ages (docs/guest-types-plan.md). */
function CountersForm({ house, draft, set, error }: FormProps & { house: House }) {
  const t = useTranslations("dashboardRooms");
  const ta = useTranslations("guestTypes");
  const locale = useLocale();
  const groups = house.room_guest_pricing;
  const typed = typedCounters(draft);
  const types = typesIn(draft);
  const included = parseInt(draft.included);
  const total = parseInt(draft.guests);
  const charges = included < total;
  const childAge = parseInt(draft.childAge);
  const infantAge = parseInt(draft.infantAge);
  const agesReady = draft.kids === "one" ? childAge > 0 : infantAge > 0 && childAge > infantAge;
  const examples = included > 0 && total > 0 ? exampleParties(typed, locale) : [];

  type Field = "guests" | "included" | `${(typeof types)[number]}${"Max" | "Price" | "Age"}` & keyof Draft;
  const cell = (field: Field, label: string, prefix?: string, suffix?: string) => (
    <div>
      <label htmlFor={`house-${field}`} className="mb-1 block text-xs text-earth-700">{label}</label>
      <div className={cn("flex items-center rounded-lg border border-input bg-white transition-[color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50", error(field) && "border-destructive")}>
        {prefix && <span className="pl-2.5 text-sm whitespace-nowrap text-earth-600" aria-hidden>{prefix}</span>}
        <Input
          id={`house-${field}`}
          type="number"
          inputMode="numeric"
          min={0}
          value={draft[field]}
          onChange={(e) => set({ [field]: e.target.value })}
          aria-invalid={error(field) ? true : undefined}
          aria-describedby={error(field) ? `house-${field}-note` : undefined}
          className={cn(NUMBER, "h-[42px] min-w-0 rounded-lg border-0 bg-white pr-1 pl-2.5 shadow-none focus-visible:ring-0 lg:h-[38px]", prefix && "pl-1")}
        />
        {suffix && <span className="pr-2.5 text-sm text-earth-600" aria-hidden>{suffix}</span>}
      </div>
    </div>
  );
  /** Under the whole row: a message does not fit under one narrow box. */
  const notes = (fields: Field[]) =>
    fields.map((field) => error(field) && <p key={field} id={`house-${field}-note`} className="mt-1.5 text-xs text-red-700">{error(field)}</p>);

  const today = groups.length === 0 ? "seenOne" : hasDefaultPriceTier(groups) ? "seenPick" : "seenAdd";
  return (
    <>
      <div className="max-w-[440px]">
        <label className="flex min-h-[52px] cursor-pointer items-center justify-between gap-4 rounded-[14px] border border-earth-200 bg-white px-3.5 py-1 text-sm font-semibold text-earth-900">
          {t("countersSwitch")}
          <Switch id="house-counted" checked={draft.counted} onCheckedChange={(counted) => set({ counted })} className={SWITCH} />
        </label>
        {!draft.counted && <p className={HINT}>{t(today, { count: groups.length })}</p>}
      </div>
      {draft.counted && (
        <>
          {groups.length > 0 && !house.guest_types_enabled && (
            <p className="max-w-[440px] rounded-xl bg-amber-50 px-3.5 py-3 text-xs leading-[1.6] text-amber-800">{t("groupsKept", { count: groups.length })}</p>
          )}
          <fieldset className="max-w-[440px]">
            <legend className={LABEL}>{t("wholeHouse")}</legend>
            <div className="grid grid-cols-2 gap-2.5">
              {cell("guests", t("holdsUpTo"), undefined, t("people"))}
              {cell("included", t("priceIncludes"), undefined, t("people"))}
            </div>
            {notes(["guests", "included"])}
            {included > 0 && <p className={HINT}>{charges ? t("extraFrom", { from: included + 1, types: types.length }) : t("allIncluded")}</p>}
          </fieldset>
          <PillChoice
            id="house-kids"
            label={t("takesChildren")}
            options={["none", "one", "two"] as const}
            value={draft.kids}
            name={(kids) => t({ none: "kidsNone", one: "kidsOne", two: "kidsTwo" }[kids])}
            onChange={(kids) => set({ kids })}
          />
          <fieldset className="max-w-[440px]">
            <legend className={LABEL}>{t("eachType")}</legend>
            <div className="divide-y divide-earth-200 rounded-[14px] border border-earth-200 bg-white">
              {types.map((type, i) => {
                const name = guestTypeName(typed, typed.types[i].key, locale);
                const fields: Field[] = [`${type}Max`, `${type}Price`, ...(type === "adult" ? [] : [`${type}Age` as const])];
                return (
                  <div key={type} role="group" aria-label={name} className="px-3.5 pt-3 pb-3.5">
                    <h3 className="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold text-earth-900">
                      {name}
                      {agesReady && <span className="text-xs font-normal text-earth-600 tabular-nums">{guestAges(typed.types[i], ta)}</span>}
                    </h3>
                    <div className="mt-2 grid grid-cols-3 gap-2.5">
                      {cell(`${type}Max`, t("typeMax"), undefined, t("people"))}
                      {charges && cell(`${type}Price`, t("typePrice"), "+฿")}
                      {type !== "adult" && cell(`${type}Age`, t("typeAge"), undefined, t("years"))}
                    </div>
                    {notes(fields)}
                  </div>
                );
              })}
            </div>
            {charges && <p className={HINT}>{t("typePriceHint")}</p>}
          </fieldset>
          {examples.length > 0 && (
            <div className="max-w-[440px] rounded-xl bg-brand-50 px-3.5 py-3 tabular-nums">
              <p className="text-xs font-semibold text-brand-700">{t("guestsPayExtra")}</p>
              <dl className="text-sm text-earth-800">
                {examples.map(({ label, surchargePerNight }) => (
                  <div key={label} className="flex justify-between gap-3 pt-1.5">
                    <dt>{label}</dt>
                    <dd className="font-semibold whitespace-nowrap text-earth-900">{surchargePerNight > 0 ? `+${fmtTHB(surchargePerNight)}` : t("nothingExtra")}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
        </>
      )}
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
    return clash
      ? t(key, { name: clash.name, dates: fmtRange(clash.start_date, clash.end_date, locale) })
      : t(key, { total: draft.guests, hold: typesHold(draft), age: draft.childAge }); // what the counters' messages say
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
    case "counters":
      return <CountersForm {...props} house={house} />;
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
