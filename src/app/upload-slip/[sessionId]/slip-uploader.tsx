"use client";

import { useRef, useState } from "react";
import { CheckCircle2, CircleAlert, Loader2, Monitor, Upload } from "lucide-react";
import { useTranslations } from "next-intl";
import { KeepWords } from "@/components/booking/keep-words";
import { SlipDrop, SlipPreview } from "@/components/booking/slip-picker";
import { TOOL_CARD, TOOL_PRIMARY } from "@/components/booking/tool-classes";

/** Sends one slip from the phone to the payment page waiting on the computer, which then still has to be confirmed. */
export function SlipUploader({ sessionId }: { sessionId: string }) {
  const t = useTranslations("slipUpload");
  const tb = useTranslations("booking");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [done, setDone] = useState(false);
  const [failed, setFailed] = useState(false);
  const galleryRef = useRef<HTMLInputElement>(null);

  const choose = (f: File | null) => {
    if (preview) URL.revokeObjectURL(preview);
    setFile(f);
    setPreview(f ? URL.createObjectURL(f) : null);
    setFailed(false);
  };

  /** Emptied first, so picking the same file again still counts as a change. */
  const openGallery = () => {
    if (!galleryRef.current) return;
    galleryRef.current.value = "";
    galleryRef.current.click();
  };

  const upload = async () => {
    if (!file) return;
    setUploading(true);
    setFailed(false);
    try {
      const formData = new FormData();
      formData.append("slip", file);
      const res = await fetch(`/api/slip-upload/${sessionId}`, { method: "POST", body: formData });
      if (!res.ok) throw new Error("Upload failed");
      setDone(true);
    } catch {
      setFailed(true);
    } finally {
      setUploading(false);
    }
  };

  if (done) {
    return (
      <section role="status" className={`${TOOL_CARD} py-8 text-center`}>
        <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-pine-mist">
          <CheckCircle2 aria-hidden className="size-7 text-pine" />
        </span>
        <h2 className="mt-4 text-xl font-bold text-ink">{t("doneTitle")}</h2>
        <div className="mt-5 flex items-start gap-3 rounded-xl bg-amber-50 p-4 text-left text-[15px] leading-relaxed text-amber-900">
          <Monitor aria-hidden className="mt-0.5 size-6 shrink-0 text-amber-800" />
          <div>
            <p className="font-bold">{t("nextTitle")}</p>
            <p><KeepWords>{t("nextDesc")}</KeepWords></p>
          </div>
        </div>
        <p className="mt-4 text-sm text-ink-2">{t("close")}</p>
      </section>
    );
  }

  return (
    <section className={TOOL_CARD}>
      <input ref={galleryRef} type="file" accept="image/*" className="hidden" onChange={(e) => choose(e.target.files?.[0] || null)} />
      {preview ? (
        <>
          {failed && (
            <p role="alert" className="mb-4 flex items-start gap-2.5 rounded-xl bg-red-50 px-3.5 py-3 text-sm leading-relaxed text-red-800">
              <CircleAlert aria-hidden className="mt-0.5 size-[18px] shrink-0" />
              {t("error")}
            </p>
          )}
          <SlipPreview src={preview} size="lg" onChange={openGallery} onRemove={() => choose(null)} disabled={uploading} />
          <button type="button" className={`${TOOL_PRIMARY} mt-2`} onClick={upload} disabled={uploading}>
            {uploading ? <Loader2 aria-hidden className="size-[18px] shrink-0 animate-spin" /> : <Upload aria-hidden className="size-[18px] shrink-0" />}
            {t(uploading ? "sending" : failed ? "sendAgain" : "send")}
          </button>
        </>
      ) : (
        <SlipDrop label={tb("chooseFromGallery")} onClick={openGallery} />
      )}
    </section>
  );
}
