"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

/** An address to show the picked file from, for as long as it is the picked one. */
export function useFilePreview(file: File | null) {
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return file ? preview : null;
}

/**
 * "Upload the slip from your phone": the address for the QR. While `waiting`, asks every 3 seconds
 * whether the phone has sent a picture, and hands it over.
 */
export function useSlipFromPhone(waiting: boolean, onFile: (file: File) => void) {
  const t = useTranslations("invoicePay");
  const [sessionId] = useState(() => crypto.randomUUID());
  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!waiting) return;

    pollingRef.current = setInterval(async () => {
      try {
        const res = await fetch(`/api/slip-upload/${sessionId}`);
        const data = await res.json();
        if (data.uploaded && data.url) {
          const slipRes = await fetch(data.url);
          const blob = await slipRes.blob();
          onFile(new File([blob], data.filename || "slip.jpg", { type: blob.type }));
          if (pollingRef.current) clearInterval(pollingRef.current);
          toast.success(t("phoneSlipReceived"));
        }
      } catch {
        /* ignore */
      }
    }, 3000);

    return () => {
      if (pollingRef.current) {
        clearInterval(pollingRef.current);
        pollingRef.current = null;
      }
    };
  }, [waiting, sessionId, t, onFile]);

  return useMemo(() => {
    if (typeof window === "undefined") return "";
    return `${window.location.origin}/upload-slip/${sessionId}`;
  }, [sessionId]);
}
