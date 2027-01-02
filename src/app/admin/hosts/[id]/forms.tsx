"use client";

import { useId, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PHONE_TAP } from "@/components/admin/table-classes";
import { computeImmediateFixedRateInvoice, fixedRateStartDate } from "@/lib/billing-calc";
import { billingToday } from "@/lib/billing-dates";
import { fmtNetTHB, fmtTHB } from "@/lib/format-currency";
import { cn } from "@/lib/utils";
import type { PlatformBillingConfig } from "@/types/database";
import { dayOf, fullDay, period, stay } from "../../dates";
import { PLAN_LABELS, hasActiveTerm, termLabel } from "../../standing";
import { walletAdjustment, type WalletDirection } from "../wallet-adjust";
import type { AdminHost } from "./data";

export interface FormProps<Values> {
  host: AdminHost;
  config: PlatformBillingConfig | null;
  saving: boolean;
  onSave: (values: Values) => void;
  onCancel: () => void;
}

const HINT = "text-sm text-earth-600 lining-nums";
const RADIO =
  "size-5 shrink-0 cursor-pointer appearance-none rounded-full border border-input bg-white checked:border-[6px] checked:border-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

function Actions({ label, saving, disabled, onCancel }: { label: string; saving: boolean; disabled?: boolean; onCancel: () => void }) {
  return (
    <div className="mt-3.5 grid grid-cols-[auto_1fr] gap-2">
      <Button type="button" variant="outline" className={cn("cursor-pointer border-earth-200 text-earth-800 shadow-none", PHONE_TAP)} onClick={onCancel} disabled={saving}>
        Cancel
      </Button>
      <Button type="submit" className={cn("cursor-pointer hover:bg-brand-hover", PHONE_TAP)} disabled={saving || disabled}>
        {saving && <Loader2 className="size-4 animate-spin" />}
        {label}
      </Button>
    </div>
  );
}

function Field({
  label,
  unit,
  error,
  hint,
  ...input
}: { label: string; unit?: string; error?: string; hint?: React.ReactNode } & React.ComponentProps<typeof Input>) {
  const id = useId();
  return (
    <div>
      <Label htmlFor={id} className="mb-1.5">{label}</Label>
      <div className="relative">
        <Input
          id={id}
          aria-invalid={!!error}
          aria-describedby={error || hint ? `${id}-note` : undefined}
          className={cn("bg-white lining-nums tabular-nums shadow-none max-md:h-11", unit && (unit.length > 1 ? "pr-[84px]" : "pr-8"))}
          {...input}
        />
        {unit && <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-earth-600">{unit}</span>}
      </div>
      {(error || hint) && (
        <p id={`${id}-note`} aria-live="polite" className={cn("mt-1.5", error ? "text-sm text-red-700" : HINT)}>{error || hint}</p>
      )}
    </div>
  );
}

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-[3px] lining-nums tabular-nums last:not-first:mt-1 last:not-first:border-t last:not-first:border-earth-200 last:not-first:pt-[7px]">
      <dt className="text-earth-600">{label}</dt>
      <dd className="text-right font-medium">{children}</dd>
    </div>
  );
}

// ============================================================
// Plan
// ============================================================

export interface PlanValues {
  plan_type: string;
  plan_free_expires_at: string | null;
  term_months?: number;
}

const DAY_MS = 86_400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** What the plan route will charge for each term, from the same function it bills with. */
function TermPicker({ host, config, term, onTerm }: { host: AdminHost; config: PlatformBillingConfig | null; term: number | null; onTerm: (months: number) => void }) {
  const tiers = config?.fixed_rate_term_tiers ?? [];
  if (!config || !tiers.length) {
    return (
      <p className="mt-3 text-sm text-red-700">
        {config ? "No terms are set up yet. Add one in Settings first." : "Couldn't load the terms. Reload the page and try again."}
      </p>
    );
  }
  const quote = (months: number) => computeImmediateFixedRateInvoice(host, config, months, fixedRateStartDate(host, billingToday()));
  const chosen = term ? quote(term) : null;
  // The part month ends with its month; the whole months start the day after.
  const partEnd = chosen && isoDay(Date.UTC(+chosen.period_start.slice(0, 4), +chosen.period_start.slice(5, 7), 0));

  return (
    <>
      <fieldset className="mt-3">
        <legend className="mb-0.5 text-sm font-medium text-earth-600">Term</legend>
        {tiers.map(({ months, discount_pct }) => {
          const q = quote(months);
          return (
            <label key={months} className="flex min-h-11 cursor-pointer items-center gap-2.5 py-1">
              <input type="radio" name="term" value={months} checked={term === months} onChange={() => onTerm(months)} className={RADIO} />
              <span>
                <span className="font-medium">{months === 1 ? "Monthly" : `${months} months`}</span>
                <span className="block text-xs text-earth-600 lining-nums">To {fullDay(q.period_end)}{discount_pct > 0 && `, ${discount_pct}% off`}</span>
              </span>
              <span className="ml-auto font-semibold lining-nums tabular-nums">{fmtTHB(q.amount)}</span>
            </label>
          );
        })}
      </fieldset>
      {chosen && partEnd && (
        <>
          <dl className="mt-2 rounded-[10px] bg-earth-50 px-3 py-2">
            {chosen.stub_amount > 0 && (
              <Line label={`${stay(chosen.period_start, partEnd)}, ${chosen.prorated_days} of ${chosen.days_in_month} days`}>{fmtTHB(chosen.stub_amount)}</Line>
            )}
            {chosen.term_amount > 0 && (
              <Line label={period(chosen.stub_amount > 0 ? isoDay(Date.parse(partEnd) + DAY_MS) : chosen.period_start, chosen.period_end)}>{fmtTHB(chosen.term_amount)}</Line>
            )}
            <Line label="Recorded as paid"><b className="font-semibold">{fmtTHB(chosen.amount)}</b></Line>
          </dl>
          <p className={cn("mt-1.5", HINT)}>The host gets no bill for this term. Any older unpaid invoice stays open.</p>
        </>
      )}
    </>
  );
}

export function PlanForm({ host, config, saving, onSave, onCancel }: FormProps<PlanValues>) {
  const [plan, setPlan] = useState(host.plan_type);
  const [until, setUntil] = useState(host.plan_type === "free" && host.plan_free_expires_at ? dayOf(host.plan_free_expires_at) : "");
  const [term, setTerm] = useState<number | null>(null);
  const midTerm = hasActiveTerm(host);
  const buysTerm = plan === "fixed_rate" && !midTerm;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave({
          plan_type: plan,
          plan_free_expires_at: plan === "free" && until ? new Date(until).toISOString() : null,
          ...(buysTerm && term ? { term_months: term } : {}),
        });
      }}
      className="pt-1.5"
    >
      <fieldset>
        <legend className="sr-only">Plan</legend>
        {Object.entries(PLAN_LABELS).map(([value, label]) => (
          <label key={value} className="flex min-h-11 cursor-pointer items-center gap-2.5 font-medium md:min-h-9">
            <input type="radio" name="plan" value={value} checked={plan === value} onChange={() => setPlan(value)} className={RADIO} />
            {label}
          </label>
        ))}
      </fieldset>
      {plan === "free" && (
        <div className="mt-2">
          <Field label="Free until" type="date" value={until} onChange={(e) => setUntil(e.target.value)} hint="Leave it empty for no end date." />
        </div>
      )}
      {plan === "commission" && (
        <p className={cn("mt-1.5", HINT)}>Each booking takes its rate from the wallet, which holds {fmtNetTHB(host.wallet_balance ?? 0)} now.</p>
      )}
      {plan === "commission" && host.plan_type !== "commission" && (host.wallet_balance ?? 0) <= -(host.wallet_credit_limit ?? 0) && (
        <p className="mt-2.5 rounded-[10px] border border-amber-200 bg-amber-50 px-3 py-2.5 text-amber-800 lining-nums">
          Guests can book today and tomorrow. After that bookings stop, unless the wallet is topped up first.
        </p>
      )}
      {plan === "fixed_rate" && midTerm && (
        <p className={cn("mt-1.5", HINT)}>
          The {host.fixed_rate_term_months === 1 ? "monthly term" : termLabel(host.fixed_rate_term_months)} keeps running to {fullDay(host.fixed_rate_term_ends_at!)}. Nothing is billed.
        </p>
      )}
      {buysTerm && <TermPicker host={host} config={config} term={term} onTerm={setTerm} />}
      {midTerm && plan !== "fixed_rate" && (
        <p className="mt-2.5 rounded-[10px] border border-amber-200 bg-amber-50 px-3 py-2.5 text-amber-800 lining-nums">
          The rest of the term, to {fullDay(host.fixed_rate_term_ends_at!)}, is lost with no refund.
        </p>
      )}
      {/* Without a term the route would fall back to one month. */}
      <Actions label="Save plan" saving={saving} disabled={buysTerm && !term} onCancel={onCancel} />
    </form>
  );
}

// ============================================================
// Rates
// ============================================================

export interface RateValues {
  commission_pct_override: number | null;
  quick_commission_pct_override: number | null;
  fixed_rate_override: number | null;
}

const RATES = [
  { key: "commission_pct_override", label: "Guest bookings", unit: "%", platform: "commission_pct" },
  { key: "quick_commission_pct_override", label: "Quick bookings", unit: "%", platform: "quick_commission_pct" },
  { key: "fixed_rate_override", label: "Fixed Rate price", unit: "฿ a month", platform: "fixed_rate_amount" },
] as const;

/** Null is the platform rate. Billing reads a 0 as "not set", so 0 cannot be a rate of its own. */
function readRate(key: keyof RateValues, text: string): { value: number | null; error?: string } {
  const entry = text.trim();
  if (!entry) return { value: null };
  const n = Number(entry);
  if (key === "fixed_rate_override") return /^\d+$/.test(entry) && n > 0 ? { value: n } : { value: null, error: "Enter whole baht above 0." };
  return n > 0 && n <= 100 ? { value: n } : { value: null, error: "Enter a number above 0, up to 100." };
}

export function RatesForm({ host, config, saving, onSave, onCancel }: FormProps<RateValues>) {
  const [draft, setDraft] = useState(() => Object.fromEntries(RATES.map(({ key }) => [key, host[key] ? String(host[key]) : ""])) as Record<keyof RateValues, string>);
  const [errors, setErrors] = useState<Partial<Record<keyof RateValues, string>>>({});

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const read = RATES.map(({ key }) => [key, readRate(key, draft[key])] as const);
        const found = Object.fromEntries(read.flatMap(([key, r]) => (r.error ? [[key, r.error]] : [])));
        setErrors(found);
        const bad = Object.keys(found)[0];
        if (bad) e.currentTarget.querySelector<HTMLInputElement>(`[name=${bad}]`)?.focus();
        else onSave(Object.fromEntries(read.map(([key, r]) => [key, r.value])) as unknown as RateValues);
      }}
      className="grid gap-3.5 pt-1.5"
    >
      {RATES.map(({ key, label, unit, platform }) => (
        <Field
          key={key}
          name={key}
          label={label}
          unit={unit}
          inputMode={unit === "%" ? "decimal" : "numeric"}
          value={draft[key]}
          onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
          placeholder={`Platform ${unit === "%" ? "rate" : "price"}${config ? `, ${config[platform]}` : ""}`}
          error={errors[key]}
        />
      ))}
      <div>
        <p className={HINT}>Leave a field empty to use the platform rate.</p>
        <Actions label="Save rates" saving={saving} onCancel={onCancel} />
      </div>
    </form>
  );
}

// ============================================================
// Wallet
// ============================================================

export interface WalletValues {
  amount: number;
  reason: string;
}

export function WalletForm({ host, saving, onSave, onCancel }: FormProps<WalletValues>) {
  const [direction, setDirection] = useState<WalletDirection>("add");
  const [entry, setEntry] = useState("");
  const [reason, setReason] = useState("");
  const balance = host.wallet_balance ?? 0;
  const change = walletAdjustment(balance, entry, direction);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (change && reason.trim()) onSave({ amount: change.amount, reason: reason.trim() });
      }}
      className="grid gap-3.5 pt-1.5"
    >
      <div role="group" aria-label="Direction" className="grid grid-cols-2 rounded-full bg-earth-100 p-0.5">
        {([["add", "Add credit"], ["deduct", "Deduct"]] as const).map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={direction === value}
            onClick={() => setDirection(value)}
            className={cn(
              "h-11 cursor-pointer rounded-full text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-brand md:h-8",
              direction === value ? "bg-white text-earth-900 shadow-xs" : "text-earth-600 hover:text-earth-900",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <Field
        name="amount"
        label="Amount"
        unit="฿"
        inputMode="numeric"
        autoComplete="off"
        value={entry}
        onChange={(e) => setEntry(e.target.value)}
        error={entry.trim() && !change ? "Enter whole baht above 0." : undefined}
        hint={
          <>
            Balance {fmtNetTHB(balance)}
            {change && <> → <b className={cn("font-semibold", change.after < 0 ? "text-red-700" : "text-earth-900")}>{fmtNetTHB(change.after)}</b></>}
          </>
        }
      />
      <div>
        <Field name="reason" label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} hint="Kept in the wallet history." />
        <Actions label={direction === "add" ? "Add to wallet" : "Deduct from wallet"} saving={saving} disabled={!change || !reason.trim()} onCancel={onCancel} />
      </div>
    </form>
  );
}
