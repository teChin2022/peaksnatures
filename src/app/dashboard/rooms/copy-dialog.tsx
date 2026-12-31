"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { LABEL, PILL_BUTTON, PRIMARY } from "@/components/dashboard/edit-panel";
import { LISTS, copyKinds, isList, type CopyKind, type House } from "./houses";

export const LIST_NAMES = { season: "seasonalPricing", special: "specialPricing", tier: "guestPricing", option: "roomOptions", counters: "counters" } as const satisfies Record<CopyKind, string>;

interface CopyProps {
  house: House;
  /** Every other house. */
  others: House[];
  busy: boolean;
  onCopy: (kinds: CopyKind[], houseIds: string[]) => void;
  onClose: () => void;
}

/** Copies whole lists, or the counters, from one house over the same ones of others. */
export function CopyDialog({ open, ...props }: CopyProps & { open: boolean }) {
  const t = useTranslations("dashboardRooms");
  return (
    <Dialog open={open} onOpenChange={(next) => !next && !props.busy && props.onClose()}>
      <DialogContent showCloseButton={false} className="flex max-h-[calc(100dvh-2rem)] flex-col gap-3 rounded-[18px] px-0 py-5 sm:max-w-[440px]">
        <DialogHeader className="px-5 text-left">
          <DialogTitle className="leading-[1.4]">{t("copyTitle", { name: props.house.name })}</DialogTitle>
          <DialogDescription className="sr-only">{t("copyReplaceWarning")}</DialogDescription>
        </DialogHeader>
        {/* Mounted with the window, so the ticks start over each time. */}
        <CopyForm {...props} />
      </DialogContent>
    </Dialog>
  );
}

function CopyForm({ house, others, busy, onCopy, onClose }: CopyProps) {
  const t = useTranslations("dashboardRooms");
  const tc = useTranslations("common");
  // Nothing is ticked to begin with: a copy replaces what the other houses have.
  const [kinds, setKinds] = useState<CopyKind[]>([]);
  const [ids, setIds] = useState(() => others.map((h) => h.id));
  const flip = <T,>(list: T[], item: T) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
  // Counters switched off keep their numbers, so they count as something to replace too.
  const replaced = (h: House) => kinds.reduce((sum, kind) => sum + (isList(kind) ? h[LISTS[kind]].length : h.adult_max ? 1 : 0), 0);
  /** Groups guests stop seeing once the counters are on. */
  const hidden = others.reduce((sum, h) => sum + (ids.includes(h.id) && !h.guest_types_enabled ? h.room_guest_pricing.length : 0), 0);

  return (
    <>
      <div inert={busy} className="min-h-0 overflow-y-auto px-5">
        <p id="copy-what" className={LABEL}>{t("copyWhat")}</p>
        <div role="group" aria-labelledby="copy-what" className="divide-y divide-earth-100">
          {/* An empty list is not offered: copying it would only wipe the others. */}
          {copyKinds(house).map((kind) => (
            <Tick key={kind} checked={kinds.includes(kind)} onChange={() => setKinds(flip(kinds, kind))} label={t(LIST_NAMES[kind])} note={isList(kind) ? t("itemCount", { count: house[LISTS[kind]].length }) : undefined} />
          ))}
        </div>
        <p id="copy-where" className={`${LABEL} mt-4`}>{t("copyWhere")}</p>
        <div role="group" aria-labelledby="copy-where" className="divide-y divide-earth-100">
          {others.length > 1 && <Tick checked={ids.length === others.length} onChange={() => setIds(ids.length === others.length ? [] : others.map((h) => h.id))} label={t("copySelectAll")} />}
          {others.map((h) => (
            <Tick
              key={h.id}
              checked={ids.includes(h.id)}
              onChange={() => setIds(flip(ids, h.id))}
              label={h.name}
              note={kinds.length === 0 ? undefined : replaced(h) > 0 ? t("copyTargetHas", { count: replaced(h) }) : t("copyTargetEmpty")}
            />
          ))}
        </div>
        {others.some((h) => ids.includes(h.id) && replaced(h) > 0) && (
          <p className="mt-3 rounded-xl bg-amber-50 px-3.5 py-3 text-xs leading-[1.6] text-amber-800">{t("copyReplaceWarning")}</p>
        )}
        {kinds.includes("counters") && ids.length > 0 && (
          <p className="mt-3 rounded-xl bg-amber-50 px-3.5 py-3 text-xs leading-[1.6] text-amber-800">{t("copyCounters", { groups: hidden })}</p>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2 px-5 pt-1">
        <Button type="button" variant="outline" disabled={busy} onClick={onClose} className={PILL_BUTTON}>{tc("cancel")}</Button>
        <Button type="button" disabled={busy || kinds.length === 0 || ids.length === 0} onClick={() => onCopy(kinds, ids)} className={PRIMARY}>
          {busy && <Loader2 className="animate-spin" aria-hidden />}
          {t("copyAction")}
        </Button>
      </div>
    </>
  );
}

function Tick({ checked, onChange, label, note }: { checked: boolean; onChange: () => void; label: string; note?: string }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm text-earth-900">
      <input type="checkbox" checked={checked} onChange={onChange} className="size-5 shrink-0 cursor-pointer rounded accent-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:outline-none" />
      <span className="min-w-0 flex-1 break-words">{label}</span>
      {note && <span className="text-xs text-earth-600 tabular-nums">{note}</span>}
    </label>
  );
}
