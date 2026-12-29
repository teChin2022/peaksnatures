"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { ChevronRight, CircleCheck, CircleHelp, Info, Loader2 } from "lucide-react";
import { CARD, LABEL, PILL_BUTTON, PRIMARY } from "@/components/dashboard/edit-panel";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { replyIsUnsafe } from "@/lib/guest-ai/limits";
import { AI_INSTRUCTIONS_MAX } from "@/lib/host-ai";
import type { PageData } from "./data";

const TOPICS = { faq: [CircleHelp, "faqTitle"], info: [Info, "checkInInfoTitle"] } as const;

/** What the assistant answers from: the homestay's own pages, what is still empty there, and the host's note. */
export function Knowledge({ missing, children }: { missing: PageData["missing"]; children?: ReactNode }) {
  const t = useTranslations("guestAi");
  const th = useTranslations("dashboardHomestay");
  return (
    <section className="lg:col-start-1">
      <h2 id="ai-knows" tabIndex={-1} className="mb-2.5 text-base leading-[1.4] font-semibold text-earth-900 outline-none">{t("knowsTitle")}</h2>
      <div className={CARD}>
        <div className="grid grid-cols-[20px_minmax(0,1fr)] gap-3 px-4 py-[13px] text-sm lg:px-5">
          <CircleCheck className="mt-px h-[18px] w-[18px] text-brand" aria-hidden />
          <div>
            <p className="font-medium text-earth-900">{t("knowsPage")}</p>
            <p className="text-xs leading-[1.6] text-earth-700">{t("knowsPageBody")}</p>
          </div>
        </div>
        {missing.map((topic) => {
          const [Icon, name] = TOPICS[topic];
          return (
            <Link
              key={topic}
              href="/dashboard/homestay"
              className="grid min-h-[60px] grid-cols-[20px_minmax(0,1fr)_16px] items-center gap-3 border-t border-earth-100 py-2 pr-3.5 pl-4 text-sm transition-colors hover:bg-earth-50 focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none focus-visible:ring-inset lg:min-h-[49px] lg:px-5 lg:py-1"
            >
              <Icon className="h-5 w-5 text-earth-600" aria-hidden />
              <span>
                <span className="block font-medium text-earth-900">{th(name)}</span>
                <span className="block text-xs font-medium text-amber-800">{t(`missing_${topic}`)}</span>
              </span>
              <ChevronRight className="h-4 w-4 text-earth-600" aria-hidden />
            </Link>
          );
        })}
        {children}
      </div>
    </section>
  );
}

/** The host's own words to the assistant, saved with the button. */
export function NoteForm({ draft, dirty, saving, phone, onDraft, onCancel, onSave }: {
  draft: string;
  dirty: boolean;
  saving: boolean;
  phone: string | null;
  onDraft: (text: string) => void;
  onCancel: () => void;
  onSave: () => void;
}) {
  const t = useTranslations("guestAi");
  const tc = useTranslations("common");
  return (
    <form
      noValidate
      className="border-t border-earth-200 p-4 lg:px-5 lg:py-[18px]"
      onSubmit={(e) => {
        e.preventDefault();
        if (dirty && !saving) onSave();
      }}
    >
      <label htmlFor="ai-note" className={LABEL}>{t("instructionsLabel")}</label>
      <p id="ai-note-hint" className="mb-2 text-xs leading-[1.55] text-earth-700">{t("instructionsHint")}</p>
      <Textarea
        id="ai-note"
        value={draft}
        onChange={(e) => onDraft(e.target.value)}
        maxLength={AI_INSTRUCTIONS_MAX}
        placeholder={t("instructionsPlaceholder")}
        aria-describedby="ai-note-hint ai-note-unsafe ai-note-count"
        className="min-h-28 rounded-lg bg-white shadow-none md:text-base lg:min-h-[104px] lg:text-sm"
      />
      {/* The same test the guest's answer goes through, so the host hears of it before a guest does. */}
      <div id="ai-note-unsafe" aria-live="polite">
        {replyIsUnsafe(draft, phone ? [phone] : []) && <p className="mt-1.5 text-xs text-amber-800">{t("instructionsUnsafe")}</p>}
      </div>
      <div className="mt-2.5 flex min-h-11 items-center gap-2">
        <div className="min-w-0 flex-1 text-xs text-earth-700 tabular-nums">
          <p role="status" className="font-medium text-earth-800">{dirty && t("unsavedChanges")}</p>
          <p id="ai-note-count">{t("instructionsCount", { count: draft.length, max: AI_INSTRUCTIONS_MAX })}</p>
        </div>
        {dirty && <Button type="button" variant="outline" disabled={saving} onClick={onCancel} className={PILL_BUTTON}>{tc("cancel")}</Button>}
        <Button type="submit" disabled={!dirty || saving} className={PRIMARY}>
          {saving && <Loader2 className="animate-spin" aria-hidden />}
          {tc("save")}
        </Button>
      </div>
    </form>
  );
}
