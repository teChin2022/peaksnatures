"use client";

import { useTranslations } from "next-intl";
import { Ban } from "lucide-react";
import { CARD } from "@/components/dashboard/edit-panel";
import { cn } from "@/lib/utils";
import type { Ability, GuestAiSettings } from "./data";
import { SwitchRow } from "./switch-row";

const ABILITIES = [
  ["can_answer", "canAnswer", "canAnswerDesc"],
  ["can_set_dates", "canSetDates", "canSetDatesDesc"],
  ["can_suggest_houses", "canSuggestHouses", "canSuggestHousesDesc"],
  ["can_navigate", "canNavigate", "canNavigateDesc"],
] as const satisfies [Ability, string, string][];

/** What the assistant may do. Each switch saves at once. */
export function Abilities({ settings, onChange }: { settings: GuestAiSettings; onChange: (key: Ability, on: boolean) => void }) {
  const t = useTranslations("guestAi");
  return (
    <section>
      <h2 className="mb-2.5 text-base leading-[1.4] font-semibold text-earth-900">{t("permissionsTitle")}</h2>
      <div className={cn(CARD, "divide-y divide-earth-100")}>
        {ABILITIES.map(([key, label, text]) => (
          <SwitchRow key={key} id={`ai-${key}`} label={t(label)} text={t(text)} checked={settings[key]} onChange={(on) => onChange(key, on)} />
        ))}
        <p className="flex gap-2.5 border-t border-t-earth-200 bg-earth-50 px-4 pt-3 pb-3.5 text-xs leading-[1.6] text-earth-700 lg:px-5">
          <Ban className="mt-px h-4 w-4 shrink-0 text-earth-600" aria-hidden />
          <span>{t.rich("never", { b: (text) => <b className="font-semibold text-earth-800">{text}</b> })}</span>
        </p>
      </div>
      {settings.enabled && !ABILITIES.some(([key]) => settings[key]) && (
        <div role="status" className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm text-amber-800">
          <p className="font-semibold">{t("allOffTitle")}</p>
          <p>{t("allOffBody")}</p>
        </div>
      )}
    </section>
  );
}
