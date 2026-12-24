"use client";

import { Image as ImageIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { TOOL_LINK, TOOL_LINK_DANGER, TOOL_RING } from "@/components/booking/tool-classes";

/** The dashed box that opens the phone's gallery or the computer's files. */
export function SlipDrop({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full cursor-pointer flex-col items-center gap-1 rounded-xl border-[1.5px] border-dashed border-line-strong bg-mist px-4 py-[26px] text-center transition-colors hover:bg-mist-2 ${TOOL_RING}`}
    >
      <ImageIcon aria-hidden className="mb-1 size-6 text-pine" />
      <span className="text-[15px] font-semibold text-ink">{label}</span>
    </button>
  );
}

/** The chosen slip, with change and remove under it. `src` is null for the moment a phone's slip is still arriving. */
export function SlipPreview({ src, size, onChange, onRemove, disabled }: { src: string | null; size: "md" | "lg"; onChange: () => void; onRemove: () => void; disabled?: boolean }) {
  const t = useTranslations("bookingSearch");
  return (
    <div className="flex flex-col items-center">
      {src && (
        /* eslint-disable-next-line @next/next/no-img-element -- a blob or a signed storage address, which next/image can't fetch */
        <img src={src} alt={t("slipPreview")} className={`w-auto max-w-full rounded-xl border border-line bg-white object-contain ${size === "lg" ? "h-[300px]" : "h-[200px]"}`} />
      )}
      <div className="mt-1 flex justify-center gap-6">
        <button type="button" onClick={onChange} disabled={disabled} className={TOOL_LINK}>{t("changeSlip")}</button>
        <button type="button" onClick={onRemove} disabled={disabled} className={TOOL_LINK_DANGER}>{t("removeSlip")}</button>
      </div>
    </div>
  );
}
