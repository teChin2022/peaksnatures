"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { useTranslations } from "next-intl";
import { HostContactLinks } from "@/components/booking/host-contact-links";

/**
 * What a guest sees right after placing a quick booking: the code to quote in
 * chat, what to transfer, and how to reach the host. Nothing has been paid or
 * checked yet, so it says what to do next rather than that the booking is done.
 */
export function QuickBookingNotice({
  code,
  amountToTransfer,
  facebookUrl,
  hostPhone,
}: {
  code: string;
  amountToTransfer: number;
  facebookUrl: string | null | undefined;
  hostPhone: string | null | undefined;
}) {
  const t = useTranslations("booking");
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      // No clipboard (insecure context, permission): the code is on screen to read.
    }
  };

  return (
    <div className="mt-4 w-full space-y-4 text-left">
      <div className="text-center">
        <p className="text-[13px] text-ink-2">
          {t("quickCodeLabel")} · {t("amountToTransfer")} <b className="font-bold text-ink lining-nums tabular-nums">฿{amountToTransfer.toLocaleString()}</b>
        </p>
        <p lang="en" className="mt-1.5 inline-block rounded-xl border border-line-strong px-[22px] py-2 text-2xl leading-tight font-bold tracking-[0.08em] text-ink uppercase lining-nums">
          {code}
        </p>
        <button
          type="button"
          onClick={copy}
          className="mx-auto flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-full px-4 text-sm font-semibold text-pine underline underline-offset-4 hover:text-pine-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
        >
          {copied && <Check size={16} aria-hidden="true" />}
          {copied ? t("quickCodeCopied") : t("quickCodeCopy")}
        </button>
        <span className="sr-only" role="status">
          {copied ? t("quickCodeCopied") : ""}
        </span>
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-ink">{t("quickNextTitle")}</h3>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-ink-2 marker:font-semibold">
          <li>{t("quickNextStep1")}</li>
          <li>{t("quickNextStep2")}</li>
        </ol>
      </div>

      <HostContactLinks variant="pair" facebookUrl={facebookUrl} hostPhone={hostPhone} />
    </div>
  );
}
