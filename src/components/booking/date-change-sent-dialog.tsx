"use client";

import { Clock } from "lucide-react";
import { useTranslations } from "next-intl";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { HostContactLinks } from "@/components/booking/host-contact-links";
import { KeepWords } from "@/components/booking/keep-words";
import { TOOL_DIALOG, TOOL_LINK_QUIET } from "@/components/booking/tool-classes";

export interface DateChangeSent {
  checkIn: string;
  checkOut: string;
  /** Set only when the guest asked for a different house. */
  roomName: string | null;
}

/**
 * Shown once a change request is sent: the change waits for the host, so the
 * guest is asked to call or message them about it.
 */
export function DateChangeSentDialog({
  sent,
  onClose,
  facebookUrl,
  hostPhone,
}: {
  sent: DateChangeSent | null;
  onClose: () => void;
  facebookUrl: string | null | undefined;
  hostPhone: string | null | undefined;
}) {
  const t = useTranslations("bookingSearch");

  return (
    <Dialog open={sent !== null} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent showCloseButton={false} className={TOOL_DIALOG} overlayClassName="z-[70]">
        <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-pine-mist">
          <Clock aria-hidden className="size-6 text-pine" />
        </span>
        <DialogTitle className="mt-3 text-xl leading-normal font-bold text-balance text-ink">{t("dcSentTitle")}</DialogTitle>
        <DialogDescription className="mt-2 text-[15px] leading-relaxed text-balance text-ink-2">
          <KeepWords>{t("dcSentDesc")}</KeepWords>
        </DialogDescription>
        {sent && (
          <div className="mt-4 space-y-1 rounded-xl bg-mist p-3 text-[15px] font-semibold text-ink">
            <p>{t("dcSentDates", { checkIn: sent.checkIn, checkOut: sent.checkOut })}</p>
            {sent.roomName && <p>{t("dcSentRoom", { room: sent.roomName })}</p>}
          </div>
        )}
        <div className="mt-4">
          <HostContactLinks facebookUrl={facebookUrl} hostPhone={hostPhone} messengerLabel={t("dcSentChat")} />
        </div>
        <button type="button" className={`${TOOL_LINK_QUIET} mt-1`} onClick={onClose}>
          {t("dcSentClose")}
        </button>
      </DialogContent>
    </Dialog>
  );
}
