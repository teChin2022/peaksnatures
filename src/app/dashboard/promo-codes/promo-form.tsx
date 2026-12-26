"use client";

import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Lock } from "lucide-react";
import { HINT, INPUT, LABEL, NUMBER, PILL_BUTTON, PillChoice, SWITCH, TextField } from "@/components/dashboard/edit-panel";
import { DateButton, MonthCalendar } from "@/components/dashboard/month-calendar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { fmtTHB } from "@/lib/format-currency";
import { computeCommissionAmount, computePromoDiscount } from "@/lib/promo-codes";
import { cn, sanitizePhoneInput } from "@/lib/utils";
import type { Draft, Problems } from "./promos";

/** The booking every example is worked out on. */
const SAMPLE = 2000;
const TYPES = ["percentage", "fixed"] as const;
const GROUP = "grid gap-5 border-t border-earth-200 pt-5 lg:pt-[22px] [&>*]:min-w-0";

export function PromoForm({ draft, set, errors, today, isNew, moving, onSuggest }: {
  draft: Draft;
  set: (patch: Partial<Draft>) => void;
  errors: Problems;
  today: string;
  isNew: boolean;
  /** Fees still owed under the saved referrer, which a new name would take with it. Null: they stay where they are. */
  moving: string | null;
  onSuggest: () => void;
}) {
  const t = useTranslations("dashboardPromoCodes");
  const error = (field: keyof Draft) => (errors[field] ? t(errors[field]) : undefined);
  const bold = (chunks: ReactNode) => <b className="font-semibold text-earth-900">{chunks}</b>;
  const optional = (label: string) => <>{label} <span className="font-normal text-earth-600">{t("optional")}</span></>;

  /** A share of the booking or a fixed amount, with what it comes to. */
  const amount = (field: "value" | "fee", label: string, hint: ReactNode) => {
    const typeField = field === "value" ? "type" : "feeType";
    return (
      <div>
        <PillChoice
          id={`promo-${typeField}`}
          label={label}
          options={TYPES}
          value={draft[typeField]}
          name={(type) => t(type)}
          // The amount goes along so its message is cleared: "no more than 100%" says nothing about baht.
          onChange={(type) => set({ [typeField]: type, [field]: draft[field] })}
        />
        <div className="mt-2.5 [&>div>div]:max-w-[200px]">
          <TextField
            id={`promo-${field}`}
            label={<span className="sr-only">{label}</span>}
            type="number"
            inputMode="decimal"
            min={0}
            placeholder="0"
            prefix={draft[typeField] === "fixed" ? "฿" : undefined}
            suffix={draft[typeField] === "percentage" ? "%" : undefined}
            value={draft[field]}
            onChange={(e) => set({ [field]: e.target.value })}
            error={error(field)}
            hint={hint}
            className={NUMBER}
          />
        </div>
      </div>
    );
  };

  const total = fmtTHB(SAMPLE);
  const discountHint = () => {
    if (draft.value === "") return t("discountHint");
    const off = computePromoDiscount({ discount_type: draft.type, discount_value: Number(draft.value) }, SAMPLE);
    return off === 0 ? t("discountZero") : t.rich("discountExample", { total, amount: fmtTHB(SAMPLE - off), b: bold });
  };
  const feeHint = () => {
    if (draft.fee === "") return t("feeHint");
    const fee = computeCommissionAmount({ recommender_name: "-", commission_type: draft.feeType, commission_value: Number(draft.fee) }, SAMPLE);
    return t.rich("feeExample", { total, amount: fmtTHB(fee), b: bold });
  };

  const switchRow = (field: "hasReferrer" | "once", label: string, big = false) => (
    <label className={cn("-my-2.5 flex min-h-11 cursor-pointer items-center justify-between gap-2.5 text-earth-900", big ? "text-base font-semibold" : "text-sm font-medium")}>
      {label}
      <Switch id={`promo-${field}`} checked={draft[field]} onCheckedChange={(on) => set({ [field]: on })} className={SWITCH} />
    </label>
  );

  return (
    <>
      {isNew ? (
        <div>
          <label htmlFor="promo-code" className={LABEL}>{t("codeLabel")}</label>
          <div className="flex gap-2">
            <Input
              id="promo-code"
              value={draft.code}
              onChange={(e) => set({ code: e.target.value })}
              placeholder={t("codePlaceholder")}
              autoComplete="off"
              autoCapitalize="characters"
              aria-invalid={errors.code ? true : undefined}
              aria-describedby={errors.code ? "promo-code-note" : undefined}
              className={cn(INPUT, "tracking-[.02em] uppercase placeholder:tracking-normal placeholder:normal-case")}
            />
            <Button type="button" variant="outline" onClick={onSuggest} className={PILL_BUTTON}>{t("suggest")}</Button>
          </div>
          {errors.code && <p id="promo-code-note" className="mt-1.5 text-xs text-red-700">{error("code")}</p>}
          <p className={HINT}>{t("codeHint")}</p>
        </div>
      ) : (
        <p className="flex items-center gap-2 text-sm text-earth-700"><Lock className="h-4 w-4 shrink-0" aria-hidden />{t("codeLocked")}</p>
      )}

      {amount("value", t("discountLabel"), discountHint())}

      <div className={GROUP}>
        {switchRow("hasReferrer", t("hasReferrer"), true)}
        {draft.hasReferrer ? (
          <>
            <TextField
              id="promo-name"
              label={t("nameLabel")}
              placeholder={t("namePlaceholder")}
              value={draft.name}
              onChange={(e) => set({ name: e.target.value })}
              error={error("name")}
              warning={moving ? t("movesToName", { amount: moving }) : undefined}
              hint={moving ? undefined : t("nameHint")}
            />
            <div className="grid gap-5 @md:grid-cols-2">
              <TextField id="promo-phone" label={optional(t("phoneLabel"))} hint={t("phoneHint")} type="tel" inputMode="numeric" value={draft.phone} onChange={(e) => set({ phone: sanitizePhoneInput(e.target.value) })} />
              <TextField id="promo-promptpay" label={optional(t("promptpayLabel"))} inputMode="numeric" value={draft.promptpay} onChange={(e) => set({ promptpay: e.target.value })} />
            </div>
            {amount("fee", t("feePerUse"), feeHint())}
            <TextField id="promo-note" label={optional(t("noteLabel"))} hint={t("noteHint")} value={draft.note} onChange={(e) => set({ note: e.target.value })} />
          </>
        ) : (
          <p className={cn("-mt-2 text-xs leading-[1.55]", moving ? "text-amber-800" : "text-earth-600")}>{moving ? t("movesToNobody", { amount: moving }) : t("hasReferrerHint")}</p>
        )}
      </div>

      <div className={GROUP}>
        <Dates draft={draft} set={set} today={today} />
        <div className="max-w-[200px]">
          <TextField id="promo-max" label={t("maxLabel")} placeholder={t("unlimited")} type="number" inputMode="numeric" min={1} value={draft.max} onChange={(e) => set({ max: e.target.value })} error={error("max")} className={NUMBER} />
        </div>
        {switchRow("once", t("onceLabel"))}
      </div>
    </>
  );
}

/** The first and last day a code works, both of them optional. */
function Dates({ draft, set, today }: { draft: Draft; set: (patch: Partial<Draft>) => void; today: string }) {
  const t = useTranslations("dashboardPromoCodes");
  const [open, setOpen] = useState<"from" | "to" | null>(null);
  const { from, to } = draft;

  const pick = (field: "from" | "to", day: string) => {
    const next = { from, to, [field]: day };
    // The new day wins over the one it no longer fits with.
    if (next.from && next.to && next.to < next.from) next[field === "from" ? "to" : "from"] = "";
    set(next);
    setOpen(null);
    document.getElementById(`promo-${field}`)?.focus();
  };

  return (
    <div>
      <div className="grid grid-cols-2 gap-3">
        {(["from", "to"] as const).map((field) => (
          <div key={field}>
            <p id={`promo-${field}-label`} className={LABEL}>{t(field === "from" ? "fromLabel" : "toLabel")}</p>
            <DateButton
              id={`promo-${field}`}
              aria-labelledby={`promo-${field}-label promo-${field}`}
              aria-expanded={open === field}
              onClick={() => setOpen(open === field ? null : field)}
              day={draft[field]}
              empty={t(field === "from" ? "fromEmpty" : "toEmpty")}
            />
          </div>
        ))}
      </div>
      {open && (
        <div className="mt-2.5">
          <MonthCalendar
            key={open}
            from={draft[open] || from}
            today={today}
            picked={(day) => day === from || day === to}
            between={(day) => !!from && !!to && day > from && day < to}
            footer={draft[open] && (
              <button type="button" onClick={() => pick(open, "")} className="min-h-11 cursor-pointer rounded-sm px-2 text-sm font-medium text-brand underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none">
                {t(open === "from" ? "clearFrom" : "clearTo")}
              </button>
            )}
            onPick={(day) => pick(open, day)}
          />
        </div>
      )}
    </div>
  );
}
