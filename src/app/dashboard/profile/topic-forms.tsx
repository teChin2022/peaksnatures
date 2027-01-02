"use client";

import { useRef, useState, type ComponentProps, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ChevronDown, Eye, EyeOff, ImageUp, Loader2 } from "lucide-react";
import { fmtTHB } from "@/lib/format-currency";
import { formatThaiPhone } from "@/lib/format-phone";
import { digitsOf } from "@/lib/host-details";
import { cn, getInitials } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { HINT, INPUT, LABEL, PILL_BUTTON, PRIMARY, RadioCard, SWITCH, TextField } from "@/components/dashboard/edit-panel";
import { bankLabel, canBePaid, lineReady, type Draft, type Profile, type Topic } from "./topics";

/** As saved in hosts.bank_name, with the code an English reader knows the bank by. */
const BANKS = [
  ["กรุงเทพ", "BBL"], ["กสิกรไทย", "KBANK"], ["ไทยพาณิชย์", "SCB"], ["กรุงไทย", "KTB"], ["กรุงศรีอยุธยา", "BAY"], ["ทหารไทยธนชาต", "TTB"],
  ["ออมสิน", "GSB"], ["ธ.ก.ส.", "BAAC"], ["เกียรตินาคินภัทร", "KKP"], ["ซีไอเอ็มบี", "CIMB"], ["ยูโอบี", "UOB"], ["แลนด์แอนด์เฮ้าส์", "LHFG"],
] as const;

const LINK = "font-medium text-brand underline underline-offset-4";
export const dark = (text: ReactNode) => <span className="text-earth-700">{text}</span>;

type T = ReturnType<typeof useTranslations<"dashboardProfile">>;
export type ErrorKey = Parameters<T>[0];
export type FieldErrors = Partial<Record<keyof Draft, ErrorKey>>;

export interface FormProps {
  profile: Profile;
  draft: Draft;
  set: (patch: Partial<Draft>) => void;
  errors: FieldErrors;
}

export function Avatar({ name, url, large = false }: { name: string; url: string | null; large?: boolean }) {
  const size = large ? 88 : 56;
  return (
    <div style={{ width: size, height: size }} className={cn("grid shrink-0 place-items-center overflow-hidden rounded-full bg-earth-200 font-semibold text-earth-900", large ? "text-[26px]" : "text-lg")}>
      {url ? <Image src={url} alt="" width={size} height={size} className="size-full object-cover" /> : getInitials(name)}
    </div>
  );
}

/** Something is missing, or in the way. */
export function Notice({ tone, title, children }: { tone: "amber" | "red"; title: string; children: ReactNode }) {
  return (
    <div role={tone === "red" ? "alert" : undefined} className={cn("rounded-xl px-3.5 py-3 text-sm leading-[1.55] text-earth-800", tone === "red" ? "bg-red-50" : "bg-amber-50")}>
      <p className={cn("font-semibold", tone === "red" ? "text-red-700" : "text-amber-800")}>{title}</p>
      <p>{children}</p>
    </div>
  );
}

/** A password or PIN box, with a button to look at what was typed. */
function SecretField({ id, label, hint, error, pin = false, ...input }: { id: string; label: string; hint?: string; error?: string; pin?: boolean } & ComponentProps<"input">) {
  const t = useTranslations("dashboardProfile");
  const [shown, setShown] = useState(false);
  return (
    <div>
      <label htmlFor={id} className={LABEL}>{label}</label>
      <div className={cn("relative", pin && "lg:max-w-[220px]")}>
        <Input
          id={id}
          type={shown ? "text" : "password"}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-note` : undefined}
          {...(pin && { inputMode: "numeric", maxLength: 6, autoComplete: "off" })}
          {...input}
          className={cn(INPUT, "pr-12", pin && "tracking-[.3em]")}
        />
        <button
          type="button"
          aria-label={t(shown ? "hideField" : "showField", { field: label })}
          onClick={() => setShown(!shown)}
          className="absolute top-0 right-0 grid h-11 w-11 cursor-pointer place-items-center rounded-lg text-earth-700 focus-visible:outline-2 focus-visible:outline-brand lg:h-10 lg:w-10"
        >
          {shown ? <EyeOff className="h-[18px] w-[18px]" aria-hidden /> : <Eye className="h-[18px] w-[18px]" aria-hidden />}
        </button>
      </div>
      {error && <p id={`${id}-note`} className="mt-1.5 text-xs text-red-700">{error}</p>}
      {hint && <p className={cn(HINT, "text-earth-700")}>{hint}</p>}
    </div>
  );
}

function ForgotPin() {
  const t = useTranslations("dashboardProfile");
  const email = useTranslations("home")("contactEmailValue");
  return (
    <p className="text-sm text-earth-700">
      {t.rich("forgotPin", { mail: (chunks) => <a href={`mailto:${email}`} className={LINK}>{chunks}</a> })}
    </p>
  );
}

/** Too many wrong PINs: every place that asks for one says so. */
function Wait({ minutes }: { minutes: number }) {
  const t = useTranslations("dashboardProfile");
  return minutes > 0 ? <Notice tone="amber" title={t("tooManyTitle")}>{t("tooManyText", { minutes })}</Notice> : null;
}

/** Stands in for a protected topic until the PIN is in. A host without one sets it here. */
export function PinStep({ hasPin, draft, set, errors, wait, busy }: Omit<FormProps, "profile"> & { hasPin: boolean; wait: number; busy: boolean }) {
  const t = useTranslations("dashboardProfile");
  const secret = fieldProps({ draft, set, errors, t });
  return (
    <div className="grid gap-4">
      <p className="text-sm text-earth-700">{t(hasPin ? "unlockText" : "setPinText")}</p>
      {hasPin ? (
        <>
          <Wait minutes={wait} />
          <SecretField {...secret("pin", "pin")} pin disabled={wait > 0} />
        </>
      ) : (
        <>
          <SecretField {...secret("next", "newPin")} pin hint={t("pinHint")} />
          <SecretField {...secret("again", "newPinAgain")} pin />
        </>
      )}
      <Button type="submit" disabled={busy || (hasPin && wait > 0)} className={cn(PRIMARY, "lg:justify-self-start")}>
        {busy && <Loader2 className="animate-spin" aria-hidden />}
        {t(hasPin ? "unlock" : "setPin")}
      </Button>
      {hasPin && <ForgotPin />}
    </div>
  );
}

/** Everything a plain text box needs, by the name of its field. */
const fieldProps = ({ draft, set, errors, t }: Omit<FormProps, "profile"> & { t: T }) =>
  (field: keyof Draft, label: ErrorKey) => ({
    id: `profile-${field}`,
    label: t(label),
    value: draft[field] as string,
    error: errors[field] && t(errors[field]),
    onChange: (e: { target: { value: string } }) => set({ [field]: e.target.value }),
  });

function WhoForm({ draft, set, errors, uploading, onUpload }: FormProps & { uploading: boolean; onUpload: (file: File) => void }) {
  const t = useTranslations("dashboardProfile");
  const file = useRef<HTMLInputElement>(null);
  return (
    <>
      <div className="flex items-center gap-4">
        <Avatar name={draft.name} url={draft.avatar} large />
        <div>
          <input
            ref={file}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const picked = e.target.files?.[0];
              e.target.value = ""; // the same photo can be picked again
              if (picked) onUpload(picked);
            }}
          />
          <Button type="button" variant="outline" disabled={uploading} onClick={() => file.current?.click()} className={PILL_BUTTON}>
            {uploading ? <Loader2 className="animate-spin" aria-hidden /> : <ImageUp aria-hidden />}
            {t(draft.avatar ? "changePhoto" : "uploadPhoto")}
          </Button>
          <p className={cn(HINT, "text-earth-700")}>{t("photoHint")}</p>
        </div>
      </div>
      <TextField {...fieldProps({ draft, set, errors, t })("name", "name")} hint={dark(t("nameHint"))} autoComplete="name" />
    </>
  );
}

function ContactForm({ draft, set, errors, loginEmail }: FormProps & { loginEmail: string }) {
  const t = useTranslations("dashboardProfile");
  const field = fieldProps({ draft, set, errors, t });
  return (
    <>
      <TextField {...field("phone", "phone")} type="tel" autoComplete="tel" hint={dark(t("phoneHint"))} />
      <TextField {...field("email", "email")} type="email" autoComplete="email" hint={<span className="[overflow-wrap:anywhere] text-earth-700">{t("emailHint", { email: loginEmail })}</span>} />
    </>
  );
}

function PayoutForm({ profile, draft, set, errors }: FormProps) {
  const t = useTranslations("dashboardProfile");
  const english = useLocale() === "en";
  const field = fieldProps({ draft, set, errors, t });
  return (
    <>
      {!canBePaid(profile) && <Notice tone="amber" title={t("noPayoutTitle")}>{t("noPayoutText")}</Notice>}
      <Choice label={t("payoutQuestion")} name="way" value={draft.way} onPick={(way) => set({ way })} options={[["qr", t("payQr"), t("payQrText")], ["bank", t("payBank"), t("payBankText")]]} />
      {draft.way === "qr" ? (
        <TextField {...field("promptpay", "promptpay")} inputMode="numeric" hint={dark(t("promptpayHint"))} />
      ) : (
        <>
          <div>
            <label htmlFor="profile-bank" className={LABEL}>{t("bank")}</label>
            <div className="relative">
              <select
                id="profile-bank"
                value={draft.bank}
                aria-invalid={errors.bank ? true : undefined}
                aria-describedby={errors.bank ? "profile-bank-note" : undefined}
                onChange={(e) => set({ bank: e.target.value })}
                className={cn(INPUT, "w-full cursor-pointer appearance-none border border-input px-3 pr-10 text-base outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive md:text-sm")}
              >
                <option value="">{t("pickBank")}</option>
                {BANKS.map(([bank, code]) => <option key={bank} value={bank}>{english ? `${bankLabel(bank)} (${code})` : bankLabel(bank)}</option>)}
              </select>
              <ChevronDown className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-earth-700" aria-hidden />
            </div>
            {errors.bank && <p id="profile-bank-note" className="mt-1.5 text-xs text-red-700">{t(errors.bank)}</p>}
          </div>
          <div className="grid gap-5 @lg:grid-cols-2">
            <TextField {...field("account", "account")} inputMode="numeric" />
            <TextField {...field("holder", "holder")} />
          </div>
        </>
      )}
    </>
  );
}

/** One of two ways, each with a line on what it does. */
function Choice<V extends string>({ label, name, value, options, onPick }: { label: string; name: string; value: V; options: [V, string, string][]; onPick: (value: V) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid gap-2">
      {options.map(([option, title, text]) => (
        <RadioCard key={option} name={name} value={option} checked={option === value} onPick={() => onPick(option)}>
          <span className="block text-sm font-semibold text-earth-900">{title}</span>
          <span className="mt-0.5 block text-xs leading-[1.55] text-earth-700">{text}</span>
        </RadioCard>
      ))}
    </div>
  );
}

function AlertsForm({ profile, draft, set, errors }: FormProps) {
  const t = useTranslations("dashboardProfile");
  const field = fieldProps({ draft, set, errors, t });
  const [replacing, setReplacing] = useState(false);
  return (
    <>
      {profile.notification_preference === "line" && !lineReady(profile) && <Notice tone="amber" title={t("lineMissingTitle")}>{t("lineMissingText")}</Notice>}
      <Choice
        label={t("alertsQuestion")}
        name="channel"
        value={draft.channel}
        onPick={(channel) => set({ channel })}
        options={[["sms", "SMS", profile.masked.phone ? t("smsText", { phone: profile.masked.phone }) : t("smsNoPhone")], ["line", "LINE", t("lineText")]]}
      />
      {draft.channel === "line" && (
        <>
          <TextField {...field("lineId", "lineId")} autoComplete="off" spellCheck={false} hint={dark(t("lineIdHint"))} />
          {profile.line_token_tail && !replacing ? (
            <div>
              <p className={LABEL}>{t("lineToken")}</p>
              <div className="flex min-h-11 items-center justify-between gap-3 rounded-lg border border-earth-200 bg-earth-50 pr-1 pl-3 text-sm lg:min-h-10">
                <span>{t("lineTokenSet", { tail: profile.line_token_tail })}</span>
                <button type="button" onClick={() => setReplacing(true)} className="min-h-11 cursor-pointer rounded-full px-2.5 font-medium text-brand focus-visible:outline-2 focus-visible:outline-brand lg:min-h-10">{t("change")}</button>
              </div>
            </div>
          ) : (
            <TextField {...field("token", "lineToken")} autoFocus={replacing} autoComplete="off" spellCheck={false} placeholder={replacing ? t("lineTokenNew") : undefined} hint={dark(t("lineTokenHint"))} />
          )}
        </>
      )}
      <p className="text-xs leading-[1.55] text-earth-700">{t("alertsFallback")}</p>
    </>
  );
}

function OtpForm({ draft, set, loginEmail }: FormProps & { loginEmail: string }) {
  const t = useTranslations("dashboardProfile");
  return (
    <div>
      <label className="flex min-h-14 cursor-pointer items-center justify-between gap-4 rounded-[14px] border border-earth-200 px-3.5 py-2 text-sm font-semibold text-earth-900">
        {t("otpLabel")}
        <Switch checked={draft.otp} onCheckedChange={(otp) => set({ otp })} aria-describedby="profile-otp-note" className={SWITCH} />
      </label>
      <p id="profile-otp-note" className={cn(HINT, "[overflow-wrap:anywhere]", draft.otp ? "text-earth-700" : "text-amber-800")}>{draft.otp ? t("otpOnText", { email: loginEmail }) : t("otpOffText")}</p>
    </div>
  );
}

function PasswordForm({ draft, set, errors }: FormProps) {
  const t = useTranslations("dashboardProfile");
  const secret = fieldProps({ draft, set, errors, t });
  return (
    <>
      <SecretField {...secret("current", "currentPassword")} autoComplete="current-password" />
      <SecretField {...secret("next", "newPassword")} autoComplete="new-password" hint={t("passwordHint")} />
      <SecretField {...secret("again", "newPasswordAgain")} autoComplete="new-password" />
    </>
  );
}

function PinForm({ draft, set, errors, wait }: FormProps & { wait: number }) {
  const t = useTranslations("dashboardProfile");
  const secret = fieldProps({ draft, set, errors, t });
  return (
    <>
      <Wait minutes={wait} />
      <SecretField {...secret("current", "currentPin")} pin />
      <SecretField {...secret("next", "newPin")} pin hint={t("pinHint")} />
      <SecretField {...secret("again", "newPinAgain")} pin />
      <ForgotPin />
    </>
  );
}

/** Why the server would not delete the account: OWES_MONEY with the amount, or bookings still open. */
export interface DeleteStop {
  error: string;
  count?: number;
  amount?: number;
}

function DeleteForm({ draft, set, errors, wait, stopped }: FormProps & { wait: number; stopped: DeleteStop | null }) {
  const t = useTranslations("dashboardProfile");
  const field = fieldProps({ draft, set, errors, t });
  return (
    <>
      {stopped && (
        <Notice tone="red" title={t("deleteStoppedTitle")}>
          {stopped.error === "OWES_MONEY"
            ? t.rich("deleteOwesText", { amount: fmtTHB(stopped.amount ?? 0), link: (chunks) => <Link href="/dashboard/wallet" className={LINK}>{chunks}</Link> })
            : t.rich("deleteStoppedText", { count: stopped.count ?? 1, link: (chunks) => <Link href="/dashboard/bookings" className={LINK}>{chunks}</Link> })}
        </Notice>
      )}
      <Wait minutes={wait} />
      <div className="text-sm">
        <p className="text-earth-700">{t("deleteText")}</p>
        <ul className="list-disc pl-[18px] leading-[1.7] text-earth-800">
          {(["deleteHomestay", "deleteBookings", "deleteWallet", "deleteLogin"] as const).map((key) => <li key={key}>{t(key)}</li>)}
        </ul>
      </div>
      <TextField {...field("word", "deleteWord")} autoComplete="off" />
      <SecretField {...field("pin", "pin")} pin />
    </>
  );
}

export function TopicForm({ topic, loginEmail, uploading, onUpload, wait, stopped, ...form }: FormProps & {
  topic: Topic;
  loginEmail: string;
  uploading: boolean;
  onUpload: (file: File) => void;
  /** Minutes until a PIN can be tried again; 0 when it can. */
  wait: number;
  stopped: DeleteStop | null;
}) {
  switch (topic) {
    case "who": return <WhoForm {...form} uploading={uploading} onUpload={onUpload} />;
    case "contact": return <ContactForm {...form} loginEmail={loginEmail} />;
    case "payout": return <PayoutForm {...form} />;
    case "alerts": return <AlertsForm {...form} />;
    case "otp": return <OtpForm {...form} loginEmail={loginEmail} />;
    case "password": return <PasswordForm {...form} />;
    case "pin": return <PinForm {...form} wait={wait} />;
    case "delete": return <DeleteForm {...form} wait={wait} stopped={stopped} />;
  }
}

/** The account guests are about to pay into, as the question before saving shows it. */
export function NewAccount({ draft }: { draft: Draft }) {
  const byBank = draft.way === "bank";
  return (
    <div>
      <p className="text-xs [overflow-wrap:anywhere] text-earth-700">{byBank ? `${bankLabel(draft.bank)} · ${draft.holder.trim()}` : "PromptPay"}</p>
      <p className="text-lg leading-[1.45] font-semibold [overflow-wrap:anywhere] tabular-nums">{byBank ? draft.account.trim() : formatThaiPhone(digitsOf(draft.promptpay))}</p>
    </div>
  );
}
