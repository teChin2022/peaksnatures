"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Eye, EyeOff, Loader2, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import { PageHeader } from "@/components/admin/page-header";
import { LoadError, NETWORK_ERROR, actionFailed } from "@/components/admin/load-error";
import { AdminListCard } from "@/components/admin/admin-list-card";
import { SettingsSection } from "@/components/admin/settings-section";
import { StatusBadge } from "@/components/admin/status-badge";
import { PHONE_TAP } from "@/components/admin/table-classes";
import { computeFixedRateInvoice } from "@/lib/billing-calc";
import { cn } from "@/lib/utils";
import type { FixedRateTermTier } from "@/types/database";

interface BillingConfig {
  id: string;
  commission_pct: number;
  quick_commission_pct: number;
  fixed_rate_amount: number;
  fixed_rate_term_tiers: FixedRateTermTier[];
  promptpay_id: string | null;
  bank_name: string | null;
  bank_account_number: string | null;
  bank_account_name: string | null;
  payment_display: string;
}

const loadConfig = (): Promise<BillingConfig> =>
  fetch("/api/admin/billing-config").then((r) => (r.ok ? r.json() : Promise.reject(r.status)));

type SaveConfig = (patch: Partial<BillingConfig>, saved: string) => Promise<boolean>;
interface BillingFormProps {
  config: BillingConfig;
  save: SaveConfig;
  close: () => void;
}

/** The number typed, or null when it is blank or out of range (a cleared rate used to save as 0). */
function numberIn(text: string, min: number, max: number): number | null {
  const n = Number(text);
  return text.trim() !== "" && n >= min && n <= max ? n : null;
}

const baht = (n: number) => `฿${n.toLocaleString("en-US")}`;
/** What a host pays for a whole term, from the formula the invoices use (the dates it also returns are not read). */
const termPrice = (monthly: number, tier: FixedRateTermTier) =>
  computeFixedRateInvoice(
    { fixed_rate_override: null },
    { fixed_rate_amount: monthly, fixed_rate_term_tiers: [tier] },
    tier.months,
    new Date(0),
  ).amount;

/** Values first: Edit swaps them for the form; saving or cancelling swaps them back. No `view` yet means loading. */
function EditSection({
  title,
  description,
  editLabel,
  edit = "Edit",
  view,
  form,
}: {
  title: string;
  description: React.ReactNode;
  editLabel: string;
  edit?: string;
  view: React.ReactNode;
  form: (close: () => void) => React.ReactNode;
}) {
  const [open, setOpen] = useState<boolean | null>(null); // null until first pressed
  const box = useRef<HTMLDivElement>(null);
  // Keyboard focus follows the swap: into the first field, then back to Edit.
  useEffect(() => {
    if (open !== null) box.current?.querySelector<HTMLElement>(open ? "input:not([type=radio])" : "button")?.focus();
  }, [open]);

  return (
    <SettingsSection title={title} description={description}>
      <div ref={box}>
        {!view ? (
          <Skeleton className="my-3 h-20 w-full" />
        ) : open ? (
          form(() => setOpen(false))
        ) : (
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={editLabel}
              onClick={() => setOpen(true)}
              className={cn("absolute right-4 top-3 z-10 cursor-pointer border-earth-200 text-earth-800 shadow-none md:right-6 md:top-[18px]", PHONE_TAP)}
            >
              {edit}
            </Button>
            {view}
          </>
        )}
      </div>
    </SettingsSection>
  );
}

function Row({ label, badge, children }: { label: string; badge?: string; children: React.ReactNode }) {
  return (
    <div className="border-earth-100 py-3 not-first:border-t md:grid md:grid-cols-[176px_minmax(0,1fr)] md:items-baseline md:gap-4 md:py-3.5">
      <dt className="text-sm text-earth-600">
        {label}
        {badge && <StatusBadge status="active" label={badge} className="ml-2 md:hidden" />}
      </dt>
      <dd className="mt-0.5 font-medium lining-nums tabular-nums text-earth-900 wrap-anywhere md:mt-0 md:pr-22">
        {children}
        {badge && <StatusBadge status="active" label={badge} className="ml-2 max-md:hidden" />}
      </dd>
    </div>
  );
}

/** 44px fields on phones. */
const FIELD = "bg-white lining-nums tabular-nums max-md:h-11";

function Field({
  id,
  label,
  error,
  unit,
  className,
  ...input
}: { id: string; label: string; error?: string; unit?: string } & React.ComponentProps<typeof Input>) {
  return (
    <div>
      <Label htmlFor={id} className="mb-2">{label}</Label>
      <div className="relative">
        <Input
          id={id}
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-error` : undefined}
          className={cn(FIELD, className)}
          {...input}
        />
        {unit && (
          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-earth-600">{unit}</span>
        )}
      </div>
      {error && <p id={`${id}-error`} className="mt-1.5 text-sm text-red-700">{error}</p>}
    </div>
  );
}

function FormActions({ label, saving, close }: { label: string; saving: boolean; close: () => void }) {
  return (
    <div className="grid grid-cols-2 gap-2 border-t border-earth-100 pb-2 pt-4 md:flex md:justify-end">
      <Button
        type="button"
        variant="outline"
        className={cn("cursor-pointer border-earth-200 text-earth-800 shadow-none", PHONE_TAP)}
        onClick={close}
        disabled={saving}
      >
        Cancel
      </Button>
      <Button type="submit" className={cn("cursor-pointer hover:bg-brand-hover", PHONE_TAP)} disabled={saving}>
        {saving && <Loader2 className="h-4 w-4 animate-spin" />}
        {label}
      </Button>
    </div>
  );
}

const COMMISSION_FIELDS = [
  ["commission_pct", "Guest bookings"],
  ["quick_commission_pct", "Quick bookings"],
] as const;

function CommissionForm({ config, save, close }: BillingFormProps) {
  const [draft, setDraft] = useState({
    commission_pct: String(config.commission_pct),
    quick_commission_pct: String(config.quick_commission_pct),
  });
  const [checked, setChecked] = useState(false);
  const [saving, setSaving] = useState(false);
  const invalid = (key: keyof typeof draft) => numberIn(draft[key], 0, 100) === null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const firstBad = COMMISSION_FIELDS.find(([key]) => invalid(key));
    if (firstBad) {
      setChecked(true);
      document.getElementById(firstBad[0])?.focus();
      return;
    }
    setSaving(true);
    const ok = await save(
      { commission_pct: Number(draft.commission_pct), quick_commission_pct: Number(draft.quick_commission_pct) },
      "Commission saved",
    );
    if (ok) close();
    else setSaving(false);
  };

  return (
    <form onSubmit={submit} noValidate>
      <div className="grid gap-4 pb-4 pt-3 md:grid-cols-2">
        {COMMISSION_FIELDS.map(([key, label]) => (
          <Field
            key={key}
            id={key}
            label={label}
            unit="%"
            className="pr-9"
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0"
            max="100"
            value={draft[key]}
            onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))}
            error={checked && invalid(key) ? "Enter a number from 0 to 100." : undefined}
          />
        ))}
      </div>
      <FormActions label="Save commission" saving={saving} close={close} />
    </form>
  );
}

const NO_TERMS = "No terms: hosts can't choose Fixed Rate, and those already on it are billed month by month.";

function FixedRateView({ config }: { config: BillingConfig }) {
  const tiers = config.fixed_rate_term_tiers ?? [];
  return (
    <>
      <dl>
        <Row label="Monthly price">{baht(config.fixed_rate_amount)}</Row>
      </dl>
      <div className="border-t border-earth-100 pb-1 pt-2">
        {tiers.length === 0 ? (
          <p className="py-2 text-sm text-earth-600">{NO_TERMS}</p>
        ) : (
          <table className="w-full text-sm lining-nums tabular-nums">
            <thead className="text-left text-xs text-earth-600">
              <tr>
                <th className="py-1 font-medium">Term</th>
                <th className="py-1 font-medium">Discount</th>
                <th className="py-1 text-right font-medium">Host pays</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-earth-100 text-earth-800">
              {tiers.map((t) => (
                <tr key={t.months}>
                  <td className="py-[9px]">{t.months} {t.months === 1 ? "month" : "months"}</td>
                  <td className="py-[9px]">{t.discount_pct > 0 ? `${t.discount_pct}%` : "None"}</td>
                  <td className="py-[9px] text-right font-medium text-earth-900">{baht(termPrice(config.fixed_rate_amount, t))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

const TERM_COLUMNS =
  "grid grid-cols-[84px_84px_minmax(0,1fr)_44px] items-center gap-2 md:grid-cols-[repeat(3,minmax(0,1fr))_36px] md:gap-4";

function FixedRateForm({ config, save, close }: BillingFormProps) {
  const [price, setPrice] = useState(String(config.fixed_rate_amount));
  const [terms, setTerms] = useState(() =>
    (config.fixed_rate_term_tiers ?? []).map((t) => ({ months: String(t.months), discount_pct: String(t.discount_pct) })),
  );
  const [priceError, setPriceError] = useState<string>();
  const [termsError, setTermsError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);

  const parsePrice = () => {
    const n = numberIn(price, 0, Infinity);
    return n !== null && Number.isInteger(n) ? n : null;
  };
  const parseTerm = (t: { months: string; discount_pct: string }) => {
    const months = numberIn(t.months, 1, 60);
    return {
      months: months !== null && Number.isInteger(months) ? months : null,
      discount_pct: numberIn(t.discount_pct, 0, 100),
    };
  };
  const total = (t: (typeof terms)[number]) => {
    const { months, discount_pct } = parseTerm(t);
    const monthly = parsePrice();
    return monthly === null || months === null || discount_pct === null ? "–" : baht(termPrice(monthly, { months, discount_pct }));
  };
  const updateTerm = (i: number, key: "months" | "discount_pct", value: string) => {
    setTermsError(undefined);
    setTerms((prev) => prev.map((t, j) => (j === i ? { ...t, [key]: value } : t)));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const monthly = parsePrice();
    const tiers: FixedRateTermTier[] = [];
    let problem: string | undefined;
    for (const { months, discount_pct } of terms.map(parseTerm)) {
      if (months === null) problem = "Months must be a whole number from 1 to 60.";
      else if (discount_pct === null) problem = "Discount must be from 0 to 100.";
      else if (tiers.some((t) => t.months === months)) problem = `Two terms are both ${months} months.`;
      else tiers.push({ months, discount_pct });
      if (problem) break;
    }
    setPriceError(monthly === null ? "Enter a whole number of baht." : undefined);
    setTermsError(problem);
    if (monthly === null) document.getElementById("fixed_rate_amount")?.focus();
    if (monthly === null || problem) return;

    setSaving(true);
    tiers.sort((a, b) => a.months - b.months);
    if (await save({ fixed_rate_amount: monthly, fixed_rate_term_tiers: tiers }, "Fixed Rate saved")) close();
    else setSaving(false);
  };

  return (
    <form onSubmit={submit} noValidate>
      <div className="grid pb-4 pt-3 md:grid-cols-[repeat(3,minmax(0,1fr))_36px] md:gap-4">
        <Field
          id="fixed_rate_amount"
          label="Monthly price"
          unit="฿ / month"
          className="pr-22"
          type="number"
          inputMode="numeric"
          min="0"
          value={price}
          onChange={(e) => {
            setPriceError(undefined);
            setPrice(e.target.value);
          }}
          error={priceError}
        />
      </div>
      {terms.length === 0 ? (
        <p className="text-sm text-earth-600">{NO_TERMS}</p>
      ) : (
        <div className="space-y-2 text-sm lining-nums tabular-nums">
          {/* Every field names itself, so the header row is for the eye only. */}
          <div className={cn(TERM_COLUMNS, "text-xs font-medium text-earth-600")} aria-hidden>
            <span>Months</span>
            <span>Discount %</span>
            <span className="text-right">Host pays</span>
          </div>
          {terms.map((t, i) => (
            <div key={i} className={TERM_COLUMNS}>
              <Input
                aria-label={`Months, term ${i + 1}`}
                type="number"
                inputMode="numeric"
                min="1"
                max="60"
                autoFocus={t.months === ""}
                className={FIELD}
                value={t.months}
                onChange={(e) => updateTerm(i, "months", e.target.value)}
              />
              <Input
                aria-label={`Discount %, term ${i + 1}`}
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                max="100"
                className={FIELD}
                value={t.discount_pct}
                onChange={(e) => updateTerm(i, "discount_pct", e.target.value)}
              />
              <span className="text-right font-medium text-earth-900">{total(t)}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="cursor-pointer text-earth-600 hover:bg-red-50 hover:text-red-700 max-md:size-11"
                aria-label={t.months ? `Remove the ${t.months}-month term` : "Remove the new term"}
                onClick={() => {
                  setTermsError(undefined);
                  setTerms((prev) => prev.filter((_, j) => j !== i));
                  addButton.current?.focus();
                }}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
        </div>
      )}
      {termsError && <p role="alert" className="mt-1.5 text-sm text-red-700">{termsError}</p>}
      <Button
        ref={addButton}
        type="button"
        variant="outline"
        className={cn("my-3 cursor-pointer border-earth-200 text-earth-800 shadow-none", PHONE_TAP)}
        onClick={() => {
          setTermsError(undefined);
          setTerms((prev) => [...prev, { months: "", discount_pct: "" }]);
        }}
      >
        <Plus className="h-4 w-4" />
        Add term
      </Button>
      <p className="pb-4 text-sm text-earth-600">A host whose term you remove renews on the shortest one left.</p>
      <FormActions label="Save Fixed Rate" saving={saving} close={close} />
    </form>
  );
}

const PAY_WAYS = { qr: "PromptPay QR", bank: "Bank transfer" } as const;
type PayWay = keyof typeof PAY_WAYS;
const PAYOUT_FIELDS = [
  ["promptpay_id", "PromptPay ID"],
  ["bank_name", "Bank"],
  ["bank_account_number", "Account number"],
  ["bank_account_name", "Account name"],
] as const;
type PayoutKey = (typeof PAYOUT_FIELDS)[number][0];

function PayoutView({ config }: { config: BillingConfig }) {
  // The same fallback as payMethod (platform-payment.ts): hosts get the QR while the bank details are incomplete.
  const bankShown = config.payment_display === "bank" && !!config.bank_name && !!config.bank_account_number;
  const bankLine = [config.bank_name, config.bank_account_name].filter(Boolean).join(" · ");
  return (
    <dl>
      <Row label={PAY_WAYS.qr} badge={!bankShown && config.promptpay_id ? "Hosts see this" : undefined}>
        {config.promptpay_id || "Not set"}
      </Row>
      <Row label={PAY_WAYS.bank} badge={bankShown ? "Hosts see this" : undefined}>
        {config.bank_account_number || "Not set"}
        {bankLine && <span className="block text-sm font-normal text-earth-600">{bankLine}</span>}
      </Row>
    </dl>
  );
}

function PayoutForm({ config, save, close }: BillingFormProps) {
  const [way, setWay] = useState<PayWay>(config.payment_display === "bank" ? "bank" : "qr");
  const [draft, setDraft] = useState<Record<PayoutKey, string>>({
    promptpay_id: config.promptpay_id ?? "",
    bank_name: config.bank_name ?? "",
    bank_account_number: config.bank_account_number ?? "",
    bank_account_name: config.bank_account_name ?? "",
  });
  const [checked, setChecked] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);

  // Without these, hosts would see the other account, or none at all.
  const needed: readonly PayoutKey[] = way === "qr" ? ["promptpay_id"] : ["bank_name", "bank_account_number"];
  const missing = needed.filter((key) => !draft[key].trim());
  const changes = [
    { label: "Hosts see", from: PAY_WAYS[config.payment_display === "bank" ? "bank" : "qr"] as string, to: PAY_WAYS[way] as string },
    ...PAYOUT_FIELDS.map(([key, label]) => ({ label, from: config[key] || "(empty)", to: draft[key] || "(empty)" })),
  ].filter((c) => c.from !== c.to);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (missing.length > 0) {
      setChecked(true);
      document.getElementById(missing[0])?.focus();
    } else if (changes.length === 0) {
      close();
    } else {
      // Hosts pay into these: a typo sends real money to the wrong place, so confirm first.
      setConfirming(true);
    }
  };
  const confirm = async () => {
    setConfirming(false);
    setSaving(true);
    const ok = await save(
      {
        payment_display: way,
        promptpay_id: draft.promptpay_id || null,
        bank_name: draft.bank_name || null,
        bank_account_number: draft.bank_account_number || null,
        bank_account_name: draft.bank_account_name || null,
      },
      "Payment account saved",
    );
    if (ok) close();
    else setSaving(false);
  };

  const field = (key: PayoutKey, input?: React.ComponentProps<typeof Input>) => (
    <Field
      key={key}
      id={key}
      label={PAYOUT_FIELDS.find(([k]) => k === key)![1]}
      value={draft[key]}
      onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))}
      error={checked && missing.includes(key) ? `Hosts need this to pay by ${way === "qr" ? "PromptPay" : "bank transfer"}.` : undefined}
      {...input}
    />
  );
  const option = (value: PayWay) => (
    <label className="flex min-h-11 w-fit cursor-pointer items-center gap-2.5 font-medium text-earth-900 md:text-sm">
      <input
        type="radio"
        name="payment_display"
        value={value}
        checked={way === value}
        onChange={() => setWay(value)}
        className="size-5 shrink-0 cursor-pointer appearance-none rounded-full border border-input bg-white checked:border-[6px] checked:border-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      />
      {PAY_WAYS[value]}
    </label>
  );

  return (
    <>
      <form onSubmit={submit} noValidate>
        <fieldset>
          <legend className="pt-3 text-sm text-earth-600">Choose the one hosts see.</legend>
          <div className="pb-4 pt-1">
            {option("qr")}
            <div className="mt-1 grid gap-4 md:grid-cols-2 md:pl-[30px]">
              {field("promptpay_id", { placeholder: "Phone number or citizen ID" })}
            </div>
          </div>
          <div className="border-t border-earth-100 pb-4 pt-2">
            {option("bank")}
            <div className="mt-1 grid gap-4 md:grid-cols-2 md:pl-[30px]">
              {field("bank_name", { placeholder: "e.g. Bangkok Bank" })}
              {field("bank_account_number")}
              {field("bank_account_name")}
            </div>
          </div>
        </fieldset>
        <FormActions label="Save account" saving={saving} close={close} />
      </form>

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Change where hosts pay?</DialogTitle>
            <DialogDescription>
              Hosts see this for wallet top-ups and bills. Check it against the bank before saving.
            </DialogDescription>
          </DialogHeader>
          <dl className="space-y-2.5 text-sm">
            {changes.map((c) => (
              <div key={c.label}>
                <dt className="text-xs text-earth-600">{c.label}</dt>
                <dd className="break-all text-earth-800">
                  <span className="text-earth-600 line-through">{c.from}</span> → <span className="font-semibold">{c.to}</span>
                </dd>
              </div>
            ))}
          </dl>
          <DialogFooter className="max-sm:grid max-sm:grid-cols-2">
            <Button
              variant="outline"
              className={cn("cursor-pointer border-earth-200 text-earth-800 shadow-none", PHONE_TAP)}
              onClick={() => setConfirming(false)}
            >
              Go back
            </Button>
            <Button className={cn("cursor-pointer hover:bg-brand-hover", PHONE_TAP)} onClick={confirm}>
              Save new details
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function PasswordField({ id, label, hint, ...input }: { id: string; label: string; hint?: string } & React.ComponentProps<typeof Input>) {
  const [shown, setShown] = useState(false);
  const Icon = shown ? EyeOff : Eye;
  return (
    <div>
      <Label htmlFor={id} className="mb-2">{label}</Label>
      <div className="relative">
        <Input id={id} type={shown ? "text" : "password"} required className={cn(FIELD, "pr-12")} {...input} />
        {/* Reachable by keyboard, 36px (44px on phones) inside the field's right edge. */}
        <button
          type="button"
          aria-label={shown ? "Hide password" : "Show password"}
          onClick={() => setShown(!shown)}
          className="absolute right-0 top-0 flex size-9 cursor-pointer items-center justify-center rounded-md text-earth-600 hover:text-brand focus:outline-none focus-visible:ring-2 focus-visible:ring-brand max-md:size-11"
        >
          <Icon className="h-4 w-4" />
        </button>
      </div>
      {hint && <p className="mt-1.5 text-sm text-earth-600">{hint}</p>}
    </div>
  );
}

function PasswordForm({ close }: { close: () => void }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (newPassword.length < 8) {
      toast.error("New password must be at least 8 characters");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("New passwords do not match");
      return;
    }
    if (currentPassword === newPassword) {
      toast.error("New password must be different from current password");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/admin/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json();
      if (res.ok) {
        toast.success("Password changed");
        close();
        return;
      }
      toast.error(data.error || actionFailed("change the password"));
    } catch {
      toast.error(NETWORK_ERROR);
    }
    setSaving(false);
  };

  return (
    <form onSubmit={submit}>
      <div className="grid gap-4 pb-4 pt-3 md:grid-cols-2">
        <PasswordField
          id="current"
          label="Current password"
          autoComplete="current-password"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
        />
        <PasswordField
          id="new"
          label="New password"
          hint="At least 8 characters"
          minLength={8}
          autoComplete="new-password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
        />
        <PasswordField
          id="confirm"
          label="Confirm new password"
          minLength={8}
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
        />
      </div>
      <FormActions label="Change password" saving={saving} close={close} />
    </form>
  );
}

export default function AdminSettingsPage() {
  const [config, setConfig] = useState<BillingConfig | null>(null);
  // Never show a form over blank defaults: saving it would overwrite the real config.
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    loadConfig().then(setConfig, () => setFailed(true));
  }, []);

  /** Sends only the section's own fields: the route leaves the rest as they are. */
  const save: SaveConfig = async (patch, saved) => {
    try {
      const res = await fetch("/api/admin/billing-config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || actionFailed("save the settings"));
        return false;
      }
      setConfig(data);
      toast.success(saved);
      return true;
    } catch {
      toast.error(NETWORK_ERROR);
      return false;
    }
  };

  return (
    <div className="max-w-5xl">
      <PageHeader title="Settings" className="mb-0" />

      {failed ? (
        <div className="pt-7">
          <LoadError
            what="the billing settings"
            onRetry={() => {
              setFailed(false);
              loadConfig().then(setConfig, () => setFailed(true));
            }}
          />
        </div>
      ) : (
        <>
          <EditSection
            title="Commission"
            description={
              <>
                Taken from the host&apos;s wallet when a booking is confirmed. A host with their own rate, set on{" "}
                <Link href="/admin/hosts" className="text-brand underline underline-offset-3 hover:text-brand-hover">Hosts</Link>, keeps it.
              </>
            }
            editLabel="Edit commission"
            view={
              config && (
                <dl>
                  {COMMISSION_FIELDS.map(([key, label]) => (
                    <Row key={key} label={label}>{config[key]}%</Row>
                  ))}
                </dl>
              )
            }
            form={(close) => config && <CommissionForm config={config} save={save} close={close} />}
          />
          <EditSection
            title="Fixed Rate"
            description="Hosts pay for a whole term upfront. A new price applies from their next bill."
            editLabel="Edit Fixed Rate"
            view={config && <FixedRateView config={config} />}
            form={(close) => config && <FixedRateForm config={config} save={save} close={close} />}
          />
          <EditSection
            title="Where hosts pay"
            description="The account hosts transfer to for wallet top-ups and Fixed Rate bills."
            editLabel="Edit where hosts pay"
            view={config && <PayoutView config={config} />}
            form={(close) => config && <PayoutForm config={config} save={save} close={close} />}
          />
        </>
      )}

      <AdminListCard />

      <EditSection
        title="Your password"
        description="For your own admin login."
        editLabel="Change your password"
        edit="Change"
        view={
          <dl>
            <Row label="Password">
              <span aria-hidden>••••••••</span>
              <span className="sr-only">Hidden</span>
            </Row>
          </dl>
        }
        form={(close) => <PasswordForm close={close} />}
      />
    </div>
  );
}
