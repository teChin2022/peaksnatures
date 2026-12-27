"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Plus, Tag, Users } from "lucide-react";
import { toast } from "sonner";
import { StatusBadge } from "@/components/admin/status-badge";
import { AskDialog, CARD, EditPanel, LABEL, PHONE_SCREEN, PRIMARY, SWITCH } from "@/components/dashboard/edit-panel";
import { ErrorView } from "@/components/error-view";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { useUnsavedChangesGuard } from "@/hooks/use-unsaved-changes-guard";
import { billingTodayStr } from "@/lib/billing-dates";
import { fmtTHB } from "@/lib/format-currency";
import { logClientEvent } from "@/lib/history-log-client";
import { readAll } from "@/lib/read-all";
import { refreshGuestPages } from "@/lib/refresh-guest-pages";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import type { PromoCode } from "@/types/database";
import { amountText, CodeDetail, ReferrerDetail, STATE_LABEL } from "./details";
import { PromoForm } from "./promo-form";
import {
  checkDraft, codeState, draftOf, feesOf, isDone, isOwed, isPayable, referrersOf, sortCodes, suggestCode, toRow, toUses, whenText,
  type Draft, type House, type Problems, type RedemptionRow, type Referrer, type Use,
} from "./promos";

const HOUSE = "id, group_id, guest_name, check_in, check_out, status";
/** Ids in one request: more would not fit its address. */
const BATCH = 100;

interface Promos {
  /** Who a change is recorded under. */
  by: string;
  staff: boolean;
  homestay: { id: string; slug: string; promo_codes_enabled: boolean } | null;
  codes: PromoCode[];
  /** Every booking made with a code, newest first. */
  uses: Use[];
}

/** Null: nobody is signed in. */
async function readPromos(): Promise<Promos | null> {
  const supabase = createClient();
  // No user_id filter: RLS shows a login only its own host, or the one it is staff of (081),
  // so the host read need not wait for getUser().
  const [{ data: { user } }, { data: hostRow, error: hostError }] = await Promise.all([
    supabase.auth.getUser(),
    supabase.from("hosts").select("id, user_id, name").maybeSingle(),
  ]);
  if (!user) return null;
  if (hostError) throw hostError;
  const host = hostRow as { id: string; user_id: string; name: string | null } | null;
  const promos: Promos = { by: host?.name || "host", staff: !!host && host.user_id !== user.id, homestay: null, codes: [], uses: [] };
  if (!host) return promos;

  const { data: homestayRow, error: homestayError } = await supabase.from("homestays").select("id, slug, promo_codes_enabled").eq("host_id", host.id).limit(1).maybeSingle();
  if (homestayError) throw homestayError;
  const homestay = homestayRow as Promos["homestay"];
  if (!homestay) return promos;

  const [{ data: codeRows, error: codeError }, rows] = await Promise.all([
    supabase.from("promo_codes").select("*").eq("homestay_id", homestay.id).order("created_at", { ascending: false }),
    readAll<RedemptionRow>((from, to) =>
      supabase
        .from("promo_redemptions")
        .select(`id, promo_code_id, group_id, discount_amount, commission_amount, payout_status, paid_at, paid_note, created_at, created_by, booking:bookings(${HOUSE})`)
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
  ]);
  if (codeError) throw codeError;
  const codes = (codeRows as unknown as PromoCode[] | null) ?? [];

  // A cart's use hangs on the cart, not on one of its houses.
  const carts = rows.flatMap((r) => (r.group_id ? [r.group_id] : []));
  const batches = Array.from({ length: Math.ceil(carts.length / BATCH) }, (_, i) => carts.slice(i * BATCH, (i + 1) * BATCH));
  const cartHouses = await Promise.all(
    batches.map((ids) => readAll<House>((from, to) => supabase.from("bookings").select(HOUSE).in("group_id", ids).order("id").range(from, to))),
  );
  return { ...promos, homestay, codes, uses: toUses(rows, cartHouses.flat(), codes) };
}

/** From lg the list and what is open sit side by side; below it the open one takes the list's place. */
const SPLIT = "(min-width: 1024px)";
const isSplit = () => window.matchMedia(SPLIT).matches;
const onSplitChange = (changed: () => void) => {
  const media = window.matchMedia(SPLIT);
  media.addEventListener("change", changed);
  return () => media.removeEventListener("change", changed);
};
const COLUMNS = "lg:grid lg:grid-cols-[340px_minmax(0,1fr)] lg:items-start lg:gap-6 xl:grid-cols-[392px_minmax(0,1fr)]";
const FOCUS_INSET = "focus-visible:rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand";

/** Nothing below is done before its answer. */
type Question =
  | { kind: "off" }
  | { kind: "leave"; run: () => void }
  | { kind: "pay"; name: string; uses: Use[] }
  | { kind: "delete"; code: PromoCode; count: number; owed: number };

const codeRowId = (code: PromoCode) => `promo-row-${code.id}`;
const personRowId = (referrer: Referrer) => `referrer-row-${referrer.codes[0].id}`;

export default function PromoCodesPage() {
  const t = useTranslations("dashboardPromoCodes");
  const te = useTranslations("errorPage");
  const locale = useLocale();
  const today = billingTodayStr();
  const split = useSyncExternalStore(onSplitChange, isSplit, () => false);

  const [promos, setPromos] = useState<Promos | null>(null);
  // A failed read must not look like "no codes yet".
  const [loadError, setLoadError] = useState(false);
  const [tab, setTab] = useState<"codes" | "referrers">("codes");
  /** What the host opened: a code's id, or a referrer's name. From lg the first of the list shows until they do. */
  const [picked, setPicked] = useState<string | null>(null);
  /** The code being edited, or `code: null` for a new one. */
  const [form, setForm] = useState<{ code: PromoCode | null } | null>(null);
  const [draft, setDraft] = useState<Draft>(() => draftOf(null));
  const [errors, setErrors] = useState<Problems>({});
  const [session, setSession] = useState(0);
  const [busy, setBusy] = useState(false);
  // The question stays drawn while its window fades out, so it is kept apart from whether it asks.
  const [question, setQuestion] = useState<Question | null>(null);
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");

  /** The element to focus once the next screen is there. */
  const focusNext = useRef<string | HTMLElement | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const next = focusNext.current;
    if (!next) return;
    focusNext.current = null;
    const el = typeof next === "string" ? document.getElementById(next) : next;
    const top = typeof next === "string" && next.endsWith("-heading");
    if (top && !isSplit()) window.scrollTo(0, 0);
    el?.focus({ preventScroll: top || isSplit() });
  });

  useEffect(() => {
    readPromos().then(setPromos, (error) => {
      console.error("Promo codes load error:", error);
      setLoadError(true);
    });
  }, []);

  const codes = sortCodes(promos?.codes ?? [], today);
  const uses = promos?.uses ?? [];
  const referrers = referrersOf(promos?.codes ?? [], uses);
  const usesOf = (code: PromoCode) => uses.filter((u) => u.codeId === code.id);
  const enabled = !!promos?.homestay?.promo_codes_enabled;

  const openCode = tab === "codes" ? (codes.find((c) => c.id === picked) ?? (split ? codes[0] : undefined)) : undefined;
  const openReferrer = tab === "referrers" ? (referrers.find((r) => r.name === picked) ?? (split ? referrers[0] : undefined)) : undefined;
  const phoneOpen = !split && !!(form || openCode || openReferrer);
  const dirty = form !== null && JSON.stringify(draft) !== JSON.stringify(draftOf(form.code));

  const ask = (next: Question) => {
    opener.current = document.activeElement as HTMLElement | null;
    setNote("");
    setQuestion(next);
    setAsking(true);
  };
  const stay = () => {
    focusNext.current = opener.current;
    setAsking(false);
  };
  /** Runs at once, or after the host agrees to lose what was not saved. */
  const leave = (run: () => void) => {
    if (busy) return;
    if (dirty) ask({ kind: "leave", run });
    else run();
  };

  const open = (key: string, focus: string) => {
    setForm(null);
    setPicked(key);
    focusNext.current = isSplit() ? focus : "promo-heading";
  };
  const closeDetail = () => {
    if (openCode) focusNext.current = codeRowId(openCode);
    if (openReferrer) focusNext.current = personRowId(openReferrer);
    setPicked(null);
  };
  const startForm = (code: PromoCode | null) => {
    setForm({ code });
    setDraft(draftOf(code));
    setErrors({});
    setSession((n) => n + 1);
    if (code) setPicked(code.id);
    focusNext.current = code ? "edit-heading" : "promo-code";
    if (!isSplit()) window.scrollTo(0, 0);
  };
  const change = (patch: Partial<Draft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setErrors((prev) => Object.fromEntries(Object.entries(prev).filter(([field]) => !(field in patch))));
  };
  const closeForm = () => {
    focusNext.current = form?.code ? "promo-edit" : "promo-new";
    setForm(null);
  };

  useBackToClose(!split && picked !== null, () => {
    if (!busy) setAsking(false);
    closeDetail();
  });
  useBackToClose(form !== null && !(asking && question?.kind === "leave"), () => leave(closeForm));
  // Back is caught above: nothing can be typed with no form open.
  const leaveGuard = useUnsavedChangesGuard(dirty, false);

  /** Sends a change, then shows what is stored now. Returns why it was refused, or null once it is saved. */
  const save = async (send: () => PromiseLike<{ error: { code?: string } | null }>) => {
    setBusy(true);
    const { error } = await send();
    if (error) console.error("Promo codes save error:", error);
    else await reload();
    setBusy(false);
    return error;
  };
  const reload = async () => {
    try {
      const next = await readPromos();
      setPromos(next);
      return next;
    } catch (error) {
      console.error("Promo codes reload error:", error);
      setLoadError(true);
      return null;
    }
  };
  /** Says how it went, and moves on when it went through. */
  const settle = (error: unknown, done: string, focus: string) => {
    if (error) return toast.error(t("saveFailed"));
    focusNext.current = focus;
    setAsking(false);
    toast.success(done);
  };

  const setMaster = async (on: boolean, focus = "promo-master") => {
    const { homestay, by } = promos!;
    const error = await save(() => createClient().from("homestays").update({ promo_codes_enabled: on, updated_by: by } as never).eq("id", homestay!.id));
    // Guest pages keep a copy of this.
    if (!error) {
      refreshGuestPages();
      logClientEvent({ homestay_id: homestay!.id, entity_type: "homestay", entity_id: homestay!.id, event_type: "PROPERTY_UPDATED", data: { promo_codes_enabled: on } });
    }
    settle(error, t(on ? "masterOnDone" : "masterOffDone"), focus);
  };
  const log = (event_type: string, id: string, data: Record<string, unknown>) =>
    logClientEvent({ homestay_id: promos!.homestay!.id, entity_type: "promo_code", entity_id: id, event_type, data });
  const setActive = async (code: PromoCode, on: boolean) => {
    const error = await save(() => createClient().from("promo_codes").update({ is_active: on, updated_by: promos!.by } as never).eq("id", code.id));
    if (!error) log("PROMO_CODE_UPDATED", code.id, { code: code.code, enabled: on });
    settle(error, t(on ? "turnedOn" : "turnedOff", { code: code.code }), "promo-flip");
  };

  const submit = async () => {
    const { homestay, by, codes: all } = promos!;
    const code = form!.code;
    const problems = checkDraft(draft, code ? null : all);
    // On the page in this order: the first one gets the focus.
    const [first] = (["code", "value", "name", "fee", "max"] as const).filter((field) => problems[field]);
    setErrors(problems);
    if (first) {
      document.getElementById(`promo-${first}`)?.focus();
      return;
    }
    const row = { ...toRow(draft, !code), updated_by: by };
    let id = code?.id ?? "";
    const error = await save(async () => {
      const table = createClient().from("promo_codes");
      if (code) return table.update(row as never).eq("id", code.id);
      const { data, error } = await table.insert({ ...row, homestay_id: homestay!.id, created_by: by } as never).select("id").single();
      id = (data as { id: string } | null)?.id ?? "";
      return { error };
    });
    if (error?.code === "23505") {
      setErrors({ code: "codeTaken" });
      focusNext.current = "promo-code";
      return;
    }
    if (!error) {
      log(code ? "PROMO_CODE_UPDATED" : "PROMO_CODE_CREATED", id, { code: code?.code ?? row.code, discount_type: row.discount_type, discount_value: row.discount_value });
      setTab("codes");
      setForm(null);
      setPicked(id);
    }
    settle(error, t(code ? "saved" : "created"), code ? "promo-edit" : "promo-heading");
  };

  const askDelete = (code: PromoCode, all: Use[]) => {
    const own = all.filter((u) => u.codeId === code.id);
    return { kind: "delete", code, count: own.length, owed: feesOf(own.filter(isOwed)) } as const;
  };
  const remove = async (code: PromoCode) => {
    setBusy(true);
    const res = await fetch(`/api/host/promo-codes/${code.id}`, { method: "DELETE" }).catch(() => null);
    // A booking came in since this was asked: the window now says what is owed.
    const next = res?.ok || res?.status === 409 ? await reload() : null;
    setBusy(false);
    if (res?.status === 409 && next) return setQuestion(askDelete(code, next.uses));
    if (!res?.ok) return toast.error(t("deleteFailed"));
    setPicked(null);
    settle(null, t("deleted", { code: code.code }), "promo-new");
  };

  const pay = async (paid: Use[]) => {
    setBusy(true);
    const sent = await Promise.allSettled(
      paid.map(async ({ id }) => {
        const res = await fetch(`/api/host/promo-redemptions/${id}/mark-paid`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ paid_note: note.trim() || null }),
        });
        if (!res.ok) throw new Error(String(res.status));
      }),
    );
    const failed = sent.filter((s) => s.status === "rejected").length;
    if (failed < paid.length) await reload();
    setBusy(false);
    if (failed === 0 || failed === paid.length) return settle(failed, t("paidDone"), "promo-heading");
    // What did not go through is still owed, so it is on the list to try again.
    focusNext.current = "promo-heading";
    setAsking(false);
    toast.error(t("paidPartly", { paid: paid.length - failed, failed }));
  };

  const copy = async (text: string, what: "link" | "code" | "promptpay") => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t(`${what}Copied`));
    } catch {
      toast.error(t("copyFailed"));
    }
  };

  const title = <h1 className="mr-auto text-xl leading-[1.35] font-bold text-earth-900">{t("title")}</h1>;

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

  if (!promos) {
    return (
      <div aria-hidden>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <Skeleton className="h-7 w-32" />
          <Skeleton className="h-11 w-32 rounded-full lg:h-10" />
        </div>
        <div className={cn("mt-4 lg:mt-5", COLUMNS)}>
          <div className="space-y-3">
            <Skeleton className="h-11 rounded-full lg:h-9" />
            <Skeleton className="h-[420px] rounded-[18px]" />
          </div>
          <Skeleton className="hidden h-[520px] rounded-[18px] lg:block" />
        </div>
      </div>
    );
  }

  const empty = (icon: ReactNode, heading: string, hint?: string, action?: ReactNode) => (
    <div className={cn(CARD, "mt-3 grid justify-items-center px-5 py-12 text-center [&>svg]:h-8 [&>svg]:w-8 [&>svg]:text-earth-600")}>
      {icon}
      <h2 className="mt-3 text-base font-semibold text-earth-900">{heading}</h2>
      {hint && <p className="mt-1 text-sm whitespace-pre-line text-earth-700">{hint}</p>}
      {action}
    </div>
  );
  const newButton = (
    <Button id="promo-new" disabled={busy} onClick={() => leave(() => startForm(null))} className={cn(PRIMARY, "shrink-0 has-[>svg]:px-[18px]")}>
      <Plus aria-hidden />
      {t("create")}
    </Button>
  );

  if (!promos.homestay) {
    return (
      <div>
        {title}
        {empty(<Tag aria-hidden />, t("noHomestay"))}
      </div>
    );
  }
  const { slug } = promos.homestay;

  const row = ({ id, key, name, spaced, dim, amount, owes, line, badge, more }: {
    id: string;
    key: string;
    name: string;
    spaced?: boolean;
    dim?: boolean;
    amount: string;
    owes?: boolean;
    line: string;
    badge?: ReactNode;
    more?: string;
  }) => {
    const current = !(form && !form.code) && key === (openCode?.id ?? openReferrer?.name);
    return (
      <li key={id}>
        <button
          id={id}
          type="button"
          aria-current={current || undefined}
          onClick={() => leave(() => open(key, id))}
          className={cn(
            "grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 px-4 py-[11px] text-left text-sm transition-colors lg:py-2.5",
            current ? "bg-brand-50" : "hover:bg-earth-50",
            FOCUS_INSET,
          )}
        >
          <span className={cn("truncate", spaced && "tracking-[.02em]", dim ? "text-earth-600" : cn("text-earth-900", spaced ? "font-semibold" : "font-medium"))}>{name}</span>
          <span className={cn("text-right tabular-nums", dim ? "text-earth-600" : cn("font-medium", owes ? "text-amber-800" : "text-earth-900"))}>{amount}</span>
          <span className="truncate text-xs text-earth-700 tabular-nums">{line}</span>
          {badge || <span />}
          {more && <span className="col-span-2 text-xs text-earth-600 tabular-nums">{more}</span>}
        </button>
      </li>
    );
  };

  const codeRow = (code: PromoCode) => {
    const state = codeState(code, today);
    const used = code.max_uses != null ? t("usedOf", { count: code.times_used, max: code.max_uses }) : t("used", { count: code.times_used });
    return row({
      id: codeRowId(code),
      key: code.id,
      name: code.code,
      spaced: true,
      dim: isDone(state),
      amount: Number(code.discount_value) > 0 ? t("off", { amount: amountText(code.discount_type, code.discount_value) }) : t("noDiscount"),
      line: `${used} · ${whenText(code, today, locale, { from: (date) => t("from", { date }), until: (date) => t("until", { date }), always: t("noExpiry") })}`,
      badge: state && <StatusBadge status="muted" label={t(STATE_LABEL[state])} className="justify-self-end" />,
      more: code.recommender_name ? t("referrerGets", { name: code.recommender_name, amount: amountText(code.commission_type, code.commission_value) }) : undefined,
    });
  };
  const referrerRow = (referrer: Referrer) => {
    const owed = feesOf(referrer.owed);
    return row({
      id: personRowId(referrer),
      key: referrer.name,
      name: referrer.name || t("noName"),
      amount: owed > 0 ? fmtTHB(owed) : "",
      owes: true,
      line: `${referrer.codes.map((c) => c.code).join(", ")} · ${t("referredCount", { count: referrer.count })}`,
      badge: owed > 0
        ? <StatusBadge status="owed" tone="amber" label={t("owed")} className="justify-self-end" />
        : referrer.paid.length > 0 && <StatusBadge status="muted" label={t("allPaid")} className="justify-self-end" />,
    });
  };

  const list = () => {
    if (tab === "codes") return <ul className={cn(CARD, "mt-3 divide-y divide-earth-100")}>{codes.map(codeRow)}</ul>;
    if (referrers.length === 0) return empty(<Users aria-hidden />, t("noReferrers"), t("noReferrersHint"));
    const owed = feesOf(referrers.flatMap((r) => r.owed));
    const paid = t("paidSoFar", { amount: fmtTHB(feesOf(referrers.flatMap((r) => r.paid))) });
    return (
      <>
        <p className="mx-0.5 mt-3 text-sm text-earth-700 tabular-nums">
          {owed > 0 ? t.rich("owedTotal", { amount: fmtTHB(owed), b: (chunks) => <b className="font-semibold text-amber-800">{chunks}</b> }) : t("nothingOwed")}
          {" · "}
          {paid}
        </p>
        <ul className={cn(CARD, "mt-3 divide-y divide-earth-100")}>{referrers.map(referrerRow)}</ul>
      </>
    );
  };

  const moving = () => {
    if (!form?.code || (draft.hasReferrer && draft.name.trim() === form.code.recommender_name?.trim())) return null;
    const owed = feesOf(usesOf(form.code).filter(isOwed));
    return owed > 0 ? fmtTHB(owed) : null;
  };

  const panel = form ? (
    <EditPanel
      title={form.code ? t("editTitle", { code: form.code.code }) : t("create")}
      open
      session={session}
      dirty={dirty}
      saving={busy}
      uploading={false}
      labels={{ back: t("back"), unsaved: form.code ? t("unsaved") : "", save: t(form.code ? "save" : "create"), cancel: t("cancel") }}
      closable
      onBack={() => leave(closeForm)}
      onCancel={() => leave(closeForm)}
      onSubmit={submit}
    >
      <PromoForm
        draft={draft}
        set={change}
        errors={errors}
        today={today}
        isNew={!form.code}
        moving={moving()}
        onSuggest={() => {
          change({ code: suggestCode(slug, promos.codes) });
          focusNext.current = "promo-code";
        }}
      />
    </EditPanel>
  ) : openCode ? (
    <CodeDetail
      key={openCode.id}
      code={openCode}
      uses={usesOf(openCode)}
      enabled={enabled}
      url={`${window.location.origin}/${slug}?promo=${encodeURIComponent(openCode.code)}`}
      today={today}
      busy={busy}
      onBack={closeDetail}
      onCopy={copy}
      onEdit={() => startForm(openCode)}
      onFlip={() => setActive(openCode, !openCode.is_active)}
      onDelete={() => ask(askDelete(openCode, uses))}
      onAllow={() => setMaster(true, "promo-copy")}
      onReferrer={(name) => {
        setTab("referrers");
        open(name, "promo-heading");
      }}
    />
  ) : openReferrer && (
    <ReferrerDetail
      // A payment changes what is owed: the ticks start over.
      key={`${openReferrer.name}-${openReferrer.paid.length}`}
      referrer={openReferrer}
      staff={promos.staff}
      today={today}
      busy={busy}
      onBack={closeDetail}
      onCopy={copy}
      onPay={(uses) => ask({ kind: "pay", name: openReferrer.name || t("referrer"), uses })}
    />
  );

  const dialog = () => {
    if (!question) return null;
    const common = { open: asking, busy, onStay: stay };
    if (question.kind === "off") {
      return <AskDialog {...common} title={t("offAllTitle")} description={t("offAllDesc")} stay={t("goBack")} go={t("offAllGo")} tone="go" onGo={() => setMaster(false)} />;
    }
    if (question.kind === "leave") {
      return (
        <AskDialog
          {...common}
          title={t("leaveTitle")}
          description={t("leaveDesc")}
          stay={t("leaveStay")}
          go={t("leaveGo")}
          tone="stay"
          onGo={() => {
            setAsking(false);
            question.run();
          }}
        />
      );
    }
    if (question.kind === "pay") {
      const cancelled = question.uses.filter((u) => u.stay?.cancelled).length;
      const early = question.uses.filter((u) => !isPayable(u, today)).length - cancelled;
      return (
        <AskDialog
          {...common}
          title={t("payTitle", { amount: fmtTHB(feesOf(question.uses)), name: question.name })}
          description={
            <>
              {t("payDesc", { count: question.uses.length })}
              {early > 0 && <span className="block text-amber-800">{t("payEarly", { count: early })}</span>}
              {cancelled > 0 && <span className="block text-amber-800">{t("payCancelled", { count: cancelled })}</span>}
            </>
          }
          stay={t("goBack")}
          go={t("payGo")}
          tone="go"
          onGo={() => pay(question.uses)}
        >
          <div>
            <label htmlFor="promo-paid-note" className={LABEL}>{t("payNote")} <span className="font-normal text-earth-600">{t("optional")}</span></label>
            <Textarea id="promo-paid-note" value={note} disabled={busy} onChange={(e) => setNote(e.target.value)} placeholder={t("payNotePlaceholder")} className="rounded-lg bg-white" />
          </div>
        </AskDialog>
      );
    }
    const { code, count, owed } = question;
    if (owed > 0) {
      const amounts = { amount: fmtTHB(owed), name: code.recommender_name || t("referrer") };
      return (
        <AskDialog
          {...common}
          title={t("cannotDeleteTitle", { code: code.code })}
          description={t(code.is_active ? "cannotDeleteDesc" : "cannotDeleteOffDesc", amounts)}
          stay={t("goBack")}
          go={code.is_active ? t("turnOff") : undefined}
          tone="go"
          onGo={() => setActive(code, false)}
        />
      );
    }
    return (
      <AskDialog
        {...common}
        title={t("deleteTitle", { code: code.code })}
        description={count === 0 ? t("noUndo") : t(code.recommender_name ? "deleteDescFees" : "deleteDesc", { count })}
        stay={t("goBack")}
        go={t("deleteCode")}
        tone="delete"
        onGo={() => remove(code)}
      />
    );
  };

  const none = codes.length === 0;
  return (
    <div className={cn(phoneOpen && cn(PHONE_SCREEN, "-mx-4 bg-white px-4 sm:-mx-6 sm:px-6"))}>
      <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 md:flex-nowrap", phoneOpen && "hidden")}>
        {title}
        {!none && (
          <>
            <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-medium text-earth-900 max-md:order-last max-md:basis-full md:mr-2">
              <Switch
                id="promo-master"
                checked={enabled}
                disabled={busy}
                onCheckedChange={(on) => (on ? setMaster(true) : ask({ kind: "off" }))}
                aria-label={t("masterLabel")}
                className={SWITCH}
              />
              {t(enabled ? "masterOn" : "masterOff")}
            </label>
            {newButton}
          </>
        )}
      </div>

      {none && !form ? (
        empty(<Tag aria-hidden />, t("noCodes"), t("noCodesHint"), <div className="mt-4">{newButton}</div>)
      ) : none ? (
        <div className={cn("max-w-[560px]", phoneOpen ? "flex flex-1 flex-col" : "mt-4 lg:mt-5")}>{panel}</div>
      ) : (
        <Tabs
          value={tab}
          onValueChange={(value) =>
            leave(() => {
              setForm(null);
              setPicked(null);
              setTab(value as typeof tab);
            })
          }
          className={cn("block", phoneOpen ? "flex flex-1 flex-col gap-0" : "mt-3 lg:mt-5", panel && COLUMNS)}
        >
          <div className={cn("min-w-0", phoneOpen && "hidden")}>
            <TabsList aria-label={t("tabsLabel")} className="w-full rounded-full bg-earth-100 p-0.5 group-data-[orientation=horizontal]/tabs:h-auto">
              {([["codes", codes.length], ["referrers", referrers.length]] as const).map(([value, count]) => (
                <TabsTrigger
                  key={value}
                  value={value}
                  className="h-10 gap-1 rounded-full border-0 px-1.5 text-earth-600 after:hidden hover:text-earth-800 focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none data-[state=active]:bg-white data-[state=active]:text-earth-900 lg:h-8"
                >
                  {t(value)}
                  <span className="font-normal tabular-nums">{count}</span>
                </TabsTrigger>
              ))}
            </TabsList>
            <TabsContent value={tab}>{list()}</TabsContent>
          </div>
          {panel}
        </Tabs>
      )}

      {dialog()}
      <AskDialog
        open={leaveGuard.pendingHref !== null}
        title={t("leaveTitle")}
        description={t("leaveDesc")}
        stay={t("leaveStay")}
        go={t("leaveGo")}
        tone="stay"
        onStay={leaveGuard.stay}
        onGo={leaveGuard.leave}
      />
    </div>
  );
}
