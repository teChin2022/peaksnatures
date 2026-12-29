"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { AskDialog, CARD, Nothing, PILL_BUTTON } from "@/components/dashboard/edit-panel";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useUnsavedChangesGuard } from "@/hooks/use-unsaved-changes-guard";
import { cn } from "@/lib/utils";
import { Abilities } from "./abilities";
import type { GuestAiSettings, PageData, Patch, Toggle } from "./data";
import { Knowledge, NoteForm } from "./knowledge";
import { RequestCard } from "./request-card";
import { Sample } from "./sample";
import { StatusCard } from "./status-card";

const API = "/api/host/ai-admin";
/** From lg the sample stands beside the rest. */
const COLUMNS = "mt-4 grid gap-6 lg:mt-5 lg:grid-cols-[minmax(0,1fr)_360px] lg:grid-rows-[auto_1fr] lg:items-start [&>*]:min-w-0";
const EVERYTHING = { can_answer: true, can_set_dates: true, can_suggest_houses: true, can_navigate: true };

async function fetchPage(): Promise<PageData | null> {
  try {
    const res = await fetch(API, { cache: "no-store" });
    return res.ok ? ((await res.json()) as PageData) : null;
  } catch {
    return null;
  }
}

/**
 * The host's guest AI assistant (migration 084): ask for it, then, once a platform admin approves,
 * turn it on, choose what it may do and give it notes.
 * Owner-only: the middleware sends staff logins away, and /api/host/ai-admin refuses them.
 */
export default function GuestAiPage() {
  const t = useTranslations("guestAi");
  const tc = useTranslations("common");
  const [data, setData] = useState<PageData | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loads, setLoads] = useState(0);
  const [asking, setAsking] = useState(false);
  // The note as typed; null while it is what is saved.
  const [typed, setTyped] = useState<string | null>(null);
  const [savingNote, setSavingNote] = useState(false);
  /** What the server last said is saved, and the saves on their way to it, one after another. */
  const confirmed = useRef<GuestAiSettings | null>(null);
  const saves = useRef<Promise<unknown>>(Promise.resolve());
  const askedNow = useRef(false);

  const settings = data?.settings ?? null;
  const approved = settings?.status === "approved";
  const note = settings?.instructions ?? "";
  const draft = typed ?? note;
  const dirty = approved && draft.trim() !== note;
  const leaveGuard = useUnsavedChangesGuard(dirty);

  useEffect(() => {
    let live = true;
    fetchPage().then((body) => {
      if (!live) return;
      confirmed.current = body?.settings ?? null;
      setData(body);
      setLoadFailed(!body);
    });
    return () => {
      live = false;
    };
  }, [loads]);

  useEffect(() => {
    // The button that was pressed is gone: its card's new heading says what happens next.
    if (!askedNow.current || settings?.status !== "requested") return;
    askedNow.current = false;
    document.getElementById("ai-request")?.focus();
  }, [settings]);

  const reload = () => setLoads((n) => n + 1);
  const show = (next: GuestAiSettings | null) => setData((was) => was && { ...was, settings: next });

  const ask = async () => {
    setAsking(true);
    try {
      const res = await fetch(API, { method: "POST" });
      if (res.ok) {
        confirmed.current = ((await res.json()) as { settings: GuestAiSettings }).settings;
        askedNow.current = true;
        show(confirmed.current);
        toast.success(t("requestSent"));
      } else {
        toast.error(t(res.status === 409 ? "errorChanged" : "errorSave"));
        reload();
      }
    } catch {
      toast.error(t("errorSave"));
    } finally {
      setAsking(false);
    }
  };

  const save = async (patch: Patch, failed: "errorSave" | "errorSaveNote") => {
    const job = saves.current.then(async () => {
      try {
        const res = await fetch(API, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
        if (res.ok) {
          confirmed.current = ((await res.json()) as { settings: GuestAiSettings }).settings;
          return true;
        }
        toast.error(t(res.status === 409 ? "errorChanged" : failed));
        if (res.status === 409) reload();
      } catch {
        toast.error(t(failed));
      }
      return false;
    });
    saves.current = job;
    const saved = await job;
    // Nothing more on its way: show what is saved, which puts a switch that failed back.
    if (saves.current === job) show(confirmed.current);
    return saved;
  };

  const flip = (key: Toggle, on: boolean) => {
    setData((was) => was?.settings ? { ...was, settings: { ...was.settings, [key]: on } } : was);
    void save({ [key]: on }, "errorSave");
  };

  /** The button that was pressed is off the screen or disabled now. */
  const settle = () => document.getElementById("ai-knows")?.focus({ preventScroll: true });

  const saveNote = async () => {
    setSavingNote(true);
    const saved = await save({ instructions: draft.trim() || null }, "errorSaveNote");
    setSavingNote(false);
    if (!saved) return;
    // Unless the host kept typing meanwhile.
    setTyped((now) => (now === draft ? null : now));
    toast.success(t("saved"));
    settle();
  };

  return (
    <div>
      <h1 className="text-xl leading-[1.35] font-bold text-earth-900">{t("title")}</h1>
      <p className="text-sm text-earth-700">{t("intro")}</p>

      {loadFailed ? (
        <section className={cn(CARD, "mt-4 lg:mt-5")}>
          <Nothing alert title={t("errorLoad")} hint={t("errorLoadHint")}>
            <Button variant="outline" onClick={() => { setLoadFailed(false); reload(); }} className={cn(PILL_BUTTON, "mt-4")}>{t("retry")}</Button>
          </Nothing>
        </section>
      ) : data === null ? (
        <div role="status" className="mt-4 grid gap-6 lg:mt-5 lg:grid-cols-[minmax(0,1fr)_360px]">
          <span className="sr-only">{tc("loading")}</span>
          <Skeleton className="h-[330px] rounded-[18px] lg:col-span-full lg:h-[150px]" />
          <Skeleton className="h-[380px] rounded-[18px]" />
          <Skeleton className="h-[380px] rounded-[18px] max-lg:hidden" />
        </div>
      ) : settings?.status === "approved" ? (
        <>
          <StatusCard data={data} settings={settings} onEnabled={(on) => flip("enabled", on)} />
          <div className={cn(COLUMNS, "mt-6 lg:mt-6")}>
            <Abilities settings={settings} onChange={flip} />
            <Sample can={settings} live />
            <Knowledge missing={data.missing}>
              <NoteForm
                draft={draft}
                dirty={dirty}
                saving={savingNote}
                phone={data.phone}
                onDraft={setTyped}
                onCancel={() => { setTyped(null); settle(); }}
                onSave={saveNote}
              />
            </Knowledge>
          </div>
        </>
      ) : settings?.status === "suspended" ? (
        <div className="mt-4 lg:mt-5"><RequestCard settings={settings} pricePerReply={data.pricePerReply} asking={asking} onAsk={ask} /></div>
      ) : (
        <div className={COLUMNS}>
          <RequestCard settings={settings} pricePerReply={data.pricePerReply} asking={asking} onAsk={ask} />
          {settings?.status === "requested" && data.missing.length > 0 && <Knowledge missing={data.missing} />}
          <Sample can={EVERYTHING} shown={!settings} />
        </div>
      )}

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
    </div>
  );
}
