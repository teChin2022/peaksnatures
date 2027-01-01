"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Bell, KeyRound, Loader2, Lock, Phone, QrCode, ShieldCheck, Trash2, User, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { compressImage } from "@/lib/compress-image";
import { createClient } from "@/lib/supabase/client";
import { logClientEvent } from "@/lib/history-log-client";
import { refreshGuestPages } from "@/lib/refresh-guest-pages";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { useUnsavedChangesGuard } from "@/hooks/use-unsaved-changes-guard";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { AskDialog, CARD, EditPanel, PHONE_SCREEN, PILL_BUTTON, TopicRow } from "@/components/dashboard/edit-panel";
import { Avatar, NewAccount, PinStep, TopicForm, dark, type DeleteStop, type FieldErrors } from "./topic-forms";
import {
  PROTECTED, TOPIC_GROUPS, bankLabel, canBePaid, draftFrom, errorsIn, lastDigits, lineReady, newPinErrors, paidByBank,
  type Draft, type Profile, type Topic, type Unlocked,
} from "./topics";

const TOPICS = {
  who: ["topicWho", User],
  contact: ["topicContact", Phone],
  payout: ["topicPayout", QrCode],
  alerts: ["topicAlerts", Bell],
  otp: ["topicOtp", ShieldCheck],
  password: ["topicPassword", KeyRound],
  pin: ["topicPin", Lock],
  delete: ["topicDelete", Trash2],
} as const satisfies Record<Topic, readonly [string, LucideIcon]>;

/** From lg the list and the open topic sit side by side; below it a topic takes the list's place. */
const isSplit = () => window.matchMedia("(min-width: 1024px)").matches;

type T = ReturnType<typeof useTranslations<"dashboardProfile">>;

/** One line per topic: what is saved now, or what is still missing. */
function summary(topic: Topic, p: Profile, t: T): { text: string; missing?: boolean } {
  switch (topic) {
    case "who":
      return { text: p.name };
    case "contact":
      return p.masked.phone ? { text: `${p.masked.phone} · ${p.masked.email}` } : { text: t("sumNoPhone"), missing: true };
    case "payout":
      if (!canBePaid(p)) return { text: t("sumNoPayout"), missing: true };
      return { text: paidByBank(p) ? t("sumBank", { bank: bankLabel(p.bank_name!), tail: lastDigits(p.bank_account_number!) }) : `PromptPay ${p.masked.promptpay_id}` };
    case "alerts":
      if (p.notification_preference === "line") return lineReady(p) ? { text: "LINE" } : { text: t("lineMissingTitle"), missing: true };
      return p.masked.phone ? { text: t("sumSms", { phone: p.masked.phone }) } : { text: t("smsNoPhone"), missing: true };
    case "otp":
      return { text: t(p.require_otp ? "sumOtpOn" : "sumOtpOff") };
    case "password":
      return { text: t("sumPassword") };
    case "pin":
      return p.hasPinSet ? { text: t("sumPin") } : { text: t("sumNoPin"), missing: true };
    case "delete":
      return { text: t("sumDelete") };
  }
}

const send = (url: string, method: string, body: object) =>
  fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export default function ProfilePage() {
  const t = useTranslations("dashboardProfile");
  const tc = useTranslations("common");
  const router = useRouter();
  const [account, setAccount] = useState<{ profile: Profile; loginEmail: string } | null>(null);
  const [loadError, setLoadError] = useState(false);
  /** The PIN, asked once, and what it opened. Gone when the host leaves the page. */
  const [unlocked, setUnlocked] = useState<Unlocked | null>(null);
  /** Minutes until the PIN can be tried again. */
  const [wait, setWait] = useState(0);
  const [stopped, setStopped] = useState<DeleteStop | null>(null);

  // Only the open topic's fields ever differ: opening another one starts from what is saved again.
  const [draft, setDraft] = useState<Draft | null>(null);
  const [topic, setTopic] = useState<Topic>("who");
  /** Below lg: the topic is open in place of the list. */
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [leaving, setLeaving] = useState<{ run: () => void } | null>(null);
  const [confirmPayout, setConfirmPayout] = useState(false);

  // Counts the drafts: a new one gives the form a fresh start, and an upload begun for an older one is dropped.
  const [session, setSession] = useState(0);
  const sessionRef = useRef(0);
  const focusNext = useRef<"heading" | "row" | null>(null);
  /** The first refused field: focused once the form is unlocked again. */
  const refusedField = useRef<string | null>(null);

  const profile = account?.profile;
  const shut = !!profile && ((PROTECTED.includes(topic) && !unlocked) || (!profile.hasPinSet && (topic === "pin" || topic === "delete")));
  const dirty = !!profile && !!draft && !shut && topic !== "delete" && JSON.stringify(draft) !== JSON.stringify(draftFrom(profile, unlocked));

  const startDraft = (from: Profile, open: Unlocked | null) => {
    sessionRef.current += 1;
    setSession(sessionRef.current);
    setDraft(draftFrom(from, open));
    setErrors({});
    setUploading(false);
    setStopped(null);
  };

  /** Opens a topic, or the list (phones) with null, dropping what was not saved. */
  const show = (to: Topic | null, from = profile, open = unlocked) => {
    if (!from) return;
    startDraft(from, open);
    if (to) setTopic(to);
    const phone = !isSplit();
    setPhoneOpen(to !== null && phone);
    focusNext.current = !phone ? null : to ? "heading" : "row";
  };
  /** Runs it now, or after asking about what was not saved. */
  const leave = (run: () => void) => {
    if (saving) return;
    if (dirty || uploading) setLeaving({ run });
    else run();
  };
  const go = (to: Topic | null) => {
    if (to === topic && (phoneOpen || isSplit())) return;
    leave(() => show(to));
  };

  // Phone Back returns to the list, asking first. While it asks the layer counts as closed,
  // so staying opens it again and the next Back is caught too.
  useBackToClose(phoneOpen && !leaving, () => go(null));
  const leaveGuard = useUnsavedChangesGuard(dirty || uploading, !phoneOpen);

  useEffect(() => {
    const next = focusNext.current;
    focusNext.current = null;
    if (next === "heading") {
      if (phoneOpen) window.scrollTo(0, 0);
      document.getElementById("edit-heading")?.focus({ preventScroll: true });
    } else if (next === "row") {
      document.getElementById(`topic-${topic}`)?.focus();
    }
  }, [session, phoneOpen, topic]);

  useEffect(() => {
    if (saving || !refusedField.current) return;
    document.getElementById(refusedField.current)?.focus();
    refusedField.current = null;
  }, [errors, stopped, saving]);

  useEffect(() => {
    if (!wait) return;
    const timer = setTimeout(() => setWait(0), wait * 60_000);
    return () => clearTimeout(timer);
  }, [wait]);

  useEffect(() => {
    const load = async () => {
      // The profile route checks the session itself, so it need not wait for getUser().
      const [{ data: { user } }, res] = await Promise.all([createClient().auth.getUser(), fetch("/api/host/profile")]);
      if (!user || !res.ok) return setLoadError(true);
      const loaded = (await res.json()) as Profile;
      setDraft(draftFrom(loaded, null));
      setAccount({ profile: loaded, loginEmail: user.email ?? "" });
    };
    load().catch(() => setLoadError(true));
  }, []);

  if (loadError) {
    return (
      <>
        <h1 className="text-xl leading-[1.35] font-bold text-earth-900">{t("title")}</h1>
        <div role="alert" className={cn(CARD, "mt-4 px-4 pt-10 pb-11 text-center text-sm text-earth-700 lg:mt-5")}>
          <p className="mb-0.5 text-base font-semibold text-earth-900">{t("loadFailedTitle")}</p>
          <p>{t("loadFailedText")}</p>
          <Button variant="outline" onClick={() => window.location.reload()} className={cn(PILL_BUTTON, "mt-4")}>{t("retry")}</Button>
        </div>
      </>
    );
  }

  if (!account || !profile || !draft) {
    return (
      <div>
        <div className="flex items-center gap-3">
          <Skeleton className="h-14 w-14 rounded-full" />
          <div className="space-y-2">
            <Skeleton className="h-6 w-36" />
            <Skeleton className="h-4 w-52" />
          </div>
        </div>
        <div className="mt-5 grid gap-6 lg:grid-cols-[280px_minmax(0,1fr)] xl:grid-cols-[320px_minmax(0,1fr)]">
          <div className="space-y-5">
            {[3, 4, 1].map((rows) => <Skeleton key={rows} className="w-full rounded-[18px]" style={{ height: rows * 54 }} />)}
          </div>
          <Skeleton className="h-[335px] w-full rounded-[18px] max-lg:hidden" />
        </div>
      </div>
    );
  }

  const set = (patch: Partial<Draft>) => {
    setDraft((prev) => prev && { ...prev, ...patch });
    setErrors((prev) => Object.fromEntries(Object.entries(prev).filter(([field]) => !(field in patch))));
  };

  const refuse = (found: FieldErrors) => {
    refusedField.current = `profile-${Object.keys(found)[0]}`;
    setErrors(found);
  };

  /** Runs one save at a time. Whatever goes wrong on the way, the host hears of it and keeps what was typed. */
  const run = async (task: () => Promise<void>) => {
    setSaving(true);
    try {
      await task();
    } catch (error) {
      console.error("Profile error:", error);
      toast.error(t("errorSave"));
    } finally {
      setSaving(false);
    }
  };

  /** A route that checks the PIN said no. True when the answer was about the PIN, which is then shown at `field`. */
  const pinRefused = (res: Response, field: "pin" | "current") => {
    if (res.status === 429) {
      set({ [field]: "" });
      setWait(Math.max(1, Math.ceil(Number(res.headers.get("Retry-After") ?? 900) / 60)));
      return true;
    }
    if (res.status !== 403) return false;
    refuse({ [field]: "errorPinWrong" });
    return true;
  };

  /** Saved: phones go back to the list, where the row now reads the new value. */
  const saved = (message: "saved" | "savedPayout" | "savedPassword" | "savedPin" | "savedOtpOn" | "savedOtpOff", patch: Partial<Profile> = {}, open = unlocked) => {
    const next = { ...profile, ...patch };
    setAccount({ ...account, profile: next });
    setUnlocked(open);
    if (phoneOpen) show(null, next, open);
    else startDraft(next, open);
    toast.success(t(message));
  };

  const openWith = async (pin: string, from = profile) => {
    const res = await send("/api/host/reveal-sensitive", "POST", { pin });
    if (!res.ok) {
      if (!pinRefused(res, "pin")) throw new Error(`reveal-sensitive ${res.status}`);
      return;
    }
    const full = (await res.json()) as { email: string; phone: string | null; promptpay_id: string | null };
    const open = { pin, email: full.email, phone: full.phone ?? "", promptpay_id: full.promptpay_id ?? "" };
    setUnlocked(open);
    setWait(0);
    startDraft(from, open);
    focusNext.current = "heading";
  };

  const setFirstPin = async () => {
    const res = await send("/api/host/security-pin", "POST", { pin: draft.next });
    if (!res.ok) throw new Error(`security-pin ${res.status}`);
    const next = { ...profile, hasPinSet: true };
    setAccount({ ...account, profile: next });
    toast.success(t("savedFirstPin"));
    if (PROTECTED.includes(topic)) return openWith(draft.next, next);
    startDraft(next, unlocked);
    focusNext.current = "heading";
  };

  /** Fields behind the PIN go through the server, which checks it again. */
  const saveProtected = async (body: object) => {
    const res = await send("/api/host/update-sensitive", "POST", { pin: unlocked!.pin, ...body });
    if (res.ok) return ((await res.json()) as { masked: Partial<Profile["masked"]> }).masked;
    if (res.status === 429) toast.error(t("tooManyTitle"));
    // The PIN was changed somewhere else since it was typed here.
    else if (res.status === 403) toast.error(t("errorPinChanged"));
    else throw new Error(`update-sensitive ${res.status}`);
    return null;
  };

  /** Fields the browser may write itself (grant in migration 069). */
  const saveOwn = async (columns: Record<string, string | null>) => {
    const { error } = await createClient().from("hosts").update({ ...columns, updated_by: profile.name } as never).eq("id", profile.id);
    if (error) throw error;
    logClientEvent({ entity_type: "host", entity_id: profile.id, event_type: "PROFILE_UPDATED", data: { fields_updated: Object.keys(columns), sensitive: false } });
  };

  const save = async () => {
    const text = (field: "name" | "phone" | "email" | "promptpay" | "bank" | "account" | "holder" | "lineId" | "token") => draft[field].trim();
    switch (topic) {
      case "who": {
        const columns = { name: text("name"), avatar_url: draft.avatar };
        await saveOwn(columns);
        refreshGuestPages(); // guests read both from the cached homestay page
        return saved("saved", columns);
      }
      case "contact": {
        const masked = await saveProtected({ phone: text("phone"), email: text("email") });
        return masked && saved("saved", { masked: { ...profile.masked, ...masked } }, { ...unlocked!, phone: text("phone"), email: text("email") });
      }
      case "payout": {
        if (draft.way === "qr") {
          const masked = await saveProtected({ payment_display: "qr", promptpay_id: text("promptpay") });
          return masked && saved("savedPayout", { payment_display: "qr", masked: { ...profile.masked, ...masked } }, { ...unlocked!, promptpay_id: text("promptpay") });
        }
        const bank = { payment_display: "bank" as const, bank_name: draft.bank, bank_account_number: text("account"), bank_account_name: text("holder") };
        return (await saveProtected(bank)) && saved("savedPayout", bank);
      }
      case "alerts": {
        const token = text("token");
        const line = draft.channel === "line";
        const columns = { notification_preference: draft.channel, ...(line && { line_user_id: text("lineId") }) };
        await saveOwn({ ...columns, ...(line && token && { line_channel_access_token: token }) });
        return saved("saved", { ...columns, ...(line && token && { line_token_tail: token.slice(-4) }) });
      }
      case "otp":
        return (await saveProtected({ require_otp: draft.otp })) && saved(draft.otp ? "savedOtpOn" : "savedOtpOff", { require_otp: draft.otp });
      case "password": {
        const { auth } = createClient();
        const { error: wrong } = await auth.signInWithPassword({ email: account.loginEmail, password: draft.current });
        // Anything but a refusal (no connection, too many tries) says nothing about the password.
        if (wrong && wrong.status !== 400) throw wrong;
        if (wrong) return refuse({ current: "errorPasswordWrong" });
        const { error } = await auth.updateUser({ password: draft.next });
        if (error) throw error;
        return saved("savedPassword");
      }
      case "pin": {
        const res = await send("/api/host/security-pin", "PUT", { currentPin: draft.current, newPin: draft.next });
        if (!res.ok) {
          if (!pinRefused(res, "current")) throw new Error(`security-pin ${res.status}`);
          return;
        }
        return saved("savedPin", {}, unlocked && { ...unlocked, pin: draft.next });
      }
    }
  };

  const removeAccount = async () => {
    const res = await send("/api/auth/delete-account", "DELETE", { pin: draft.pin });
    if (res.status === 409) {
      setStopped((await res.json()) as DeleteStop);
      refusedField.current = "edit-heading"; // the reason is above the form
      return;
    }
    if (!res.ok) {
      if (!pinRefused(res, "pin")) throw new Error(`delete-account ${res.status}`);
      return;
    }
    toast.success(t("deleted"));
    router.push("/login");
    router.refresh();
  };

  const wordTyped = draft.word.trim() === t("deleteConfirmWord");

  const submit = () => {
    if (saving || uploading) return;
    if (shut) {
      if (profile.hasPinSet) {
        if (wait) return;
        return draft.pin ? void run(() => openWith(draft.pin)) : refuse({ pin: "errorPinRequired" });
      }
      const found = newPinErrors(draft);
      return Object.keys(found).length > 0 ? refuse(found) : void run(setFirstPin);
    }
    if (topic === "delete") return wordTyped && draft.pin ? void run(removeAccount) : undefined;
    if (!dirty) return;
    const found: FieldErrors = errorsIn(topic, draft, profile);
    if (Object.keys(found).length > 0) return refuse(found);
    if (topic === "payout") return setConfirmPayout(true);
    void run(async () => { await save(); });
  };

  return (
    <div className={cn(phoneOpen && PHONE_SCREEN)}>
      <div className={cn("flex items-center gap-3", phoneOpen && "max-lg:hidden")}>
        <Avatar name={profile.name} url={profile.avatar_url} />
        <div className="min-w-0">
          <h1 className="text-xl leading-[1.35] font-bold text-earth-900">{t("title")}</h1>
          <p className="text-xs leading-normal [overflow-wrap:anywhere] text-earth-700">{t("signedInAs", { email: account.loginEmail })}</p>
        </div>
      </div>

      <div className={cn("lg:mt-5 lg:grid lg:grid-cols-[280px_minmax(0,1fr)] lg:items-start lg:gap-6 xl:grid-cols-[320px_minmax(0,1fr)]", phoneOpen && "max-lg:flex max-lg:flex-1 max-lg:flex-col")}>
        <nav aria-label={t("sections")} className={cn("space-y-5 max-lg:mt-5 lg:space-y-3.5", phoneOpen && "max-lg:hidden")}>
          {TOPIC_GROUPS.map((group) => (
            <div key={group.topics[0]}>
              {group.label && <h2 className="mb-2 text-sm font-semibold text-earth-700 lg:mb-1.5">{t(group.label)}</h2>}
              <ul className={cn(CARD, "divide-y divide-earth-100")}>
                {group.topics.map((key) => {
                  const [label, Icon] = TOPICS[key];
                  const { text, missing } = summary(key, profile, t);
                  return (
                    <li key={key}>
                      <TopicRow
                        id={`topic-${key}`}
                        icon={Icon}
                        label={t(label)}
                        text={missing ? text : dark(text)}
                        missing={missing}
                        current={key === topic}
                        trailing={PROTECTED.includes(key) && profile.hasPinSet && !unlocked ? Lock : undefined}
                        className="lg:min-h-[54px]"
                        onOpen={() => go(key)}
                      />
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <EditPanel
          title={t(TOPICS[topic][0])}
          open={phoneOpen}
          session={session}
          dirty={dirty}
          saving={saving}
          uploading={uploading}
          labels={{ back: t("backToSections"), unsaved: t("unsavedChanges"), save: t(topic === "password" ? "savePassword" : topic === "pin" ? "savePin" : "save"), cancel: tc("cancel") }}
          action={PROTECTED.includes(topic) && unlocked && (
            <button
              type="button"
              onClick={() => leave(() => { setUnlocked(null); startDraft(profile, null); focusNext.current = "heading"; })}
              className="-mr-1 inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full px-1 text-sm font-medium text-brand focus-visible:outline-2 focus-visible:outline-brand lg:min-h-9"
            >
              <Lock className="h-4 w-4" aria-hidden />
              {t("lock")}
            </button>
          )}
          bar={shut ? null : topic === "delete" ? (
            <Button type="submit" variant="outline" disabled={!wordTyped || !draft.pin || saving || wait > 0} className={cn(PILL_BUTTON, "border-transparent bg-red-700 text-white hover:bg-red-800 hover:text-white")}>
              {saving && <Loader2 className="animate-spin" aria-hidden />}
              {t("deleteButton")}
            </Button>
          ) : undefined}
          onBack={() => go(null)}
          onCancel={() => {
            startDraft(profile, unlocked);
            focusNext.current = "heading";
          }}
          onSubmit={submit}
        >
          {shut ? (
            <PinStep hasPin={profile.hasPinSet} draft={draft} set={set} errors={errors} wait={wait} busy={saving} />
          ) : (
            <TopicForm
              topic={topic}
              profile={profile}
              draft={draft}
              set={set}
              errors={errors}
              loginEmail={account.loginEmail}
              uploading={uploading}
              onUpload={async (file) => {
                const mine = sessionRef.current;
                setUploading(true);
                try {
                  const photo = await compressImage(file, { maxDimension: 512 });
                  const storage = createClient().storage.from("homestay-photos");
                  const path = `${profile.id}/avatar/${Date.now()}.${photo.name.split(".").pop()}`;
                  const { error } = await storage.upload(path, photo);
                  if (error) throw error;
                  if (sessionRef.current === mine) set({ avatar: storage.getPublicUrl(path).data.publicUrl });
                } catch (error) {
                  console.error("Avatar upload error:", error);
                  if (sessionRef.current === mine) toast.error(t("errorUpload"));
                } finally {
                  if (sessionRef.current === mine) setUploading(false);
                }
              }}
              wait={wait}
              stopped={stopped}
            />
          )}
        </EditPanel>
      </div>

      <AskDialog
        open={leaving !== null || leaveGuard.pendingHref !== null}
        title={t("leaveTitle")}
        description={t("leaveDesc")}
        stay={t("leaveStay")}
        go={t("leaveConfirm")}
        tone="stay"
        onStay={() => { setLeaving(null); leaveGuard.stay(); }}
        onGo={() => {
          if (leaving) {
            setLeaving(null);
            leaving.run();
          } else {
            leaveGuard.leave();
          }
        }}
      />
      <AskDialog
        open={confirmPayout}
        title={t("payoutConfirmTitle")}
        description={t("payoutConfirmText")}
        stay={t("payoutConfirmBack")}
        go={t("payoutConfirmGo")}
        tone="go"
        onStay={() => setConfirmPayout(false)}
        onGo={() => { setConfirmPayout(false); void run(async () => { await save(); }); }}
      >
        <NewAccount draft={draft} />
      </AskDialog>
    </div>
  );
}
