"use client";

import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { PILL_PRIMARY, PILL_SECONDARY, SHEET_DIALOG } from "@/components/booking/pill-classes";

const PRIMARY = `w-full ${PILL_PRIMARY}`;
const SECONDARY = `w-full ${PILL_SECONDARY}`;

interface LeaveBookingDialogProps {
  open: boolean;
  /** Keep the guest in the funnel (also fires on overlay click / Escape). */
  onContinue: () => void;
  /** Leave the site and discard the in-progress booking. */
  onLeave: () => void;
  roomName?: string | null;
  /** Pre-formatted, locale-aware, e.g. "Jun 26 – Jun 28". */
  dateLabel?: string | null;
  /** Pre-formatted, e.g. "2 nights". */
  nightsLabel?: string | null;
  /** Pre-formatted, e.g. "2 guests". */
  guestsLabel?: string | null;
  /** Inside the checkout: go back one step, which is what Back usually means there. */
  onStepBack?: (() => void) | null;
  /** Names where that step lands, e.g. "Back to guest details". */
  stepBackLabel?: string | null;
  /** The step back lets the held houses go (from payment): it becomes the second choice, and says so. */
  stepBackReleasesHold?: boolean;
}

export function LeaveBookingDialog({
  open,
  onContinue,
  onLeave,
  roomName,
  dateLabel,
  nightsLabel,
  guestsLabel,
  onStepBack,
  stepBackLabel,
  stepBackReleasesHold = false,
}: LeaveBookingDialogProps) {
  const t = useTranslations("booking");

  const stepBack = Boolean(onStepBack && stepBackLabel);

  // Compact meta line — only the parts the guest has actually chosen.
  const meta = [dateLabel, nightsLabel, guestsLabel].filter(Boolean).join(" · ");
  const hasSummary = Boolean(roomName || meta);

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onContinue(); }}>
      <DialogContent showCloseButton={false} className={`z-70 ${SHEET_DIALOG} sm:max-w-[460px]`} overlayClassName="z-70">
        <div className="min-h-0 overflow-y-auto px-5 pt-6">
          <DialogHeader className="gap-1.5 text-left">
            <DialogTitle className="text-[19px] leading-snug font-bold text-ink">{t("leaveTitle")}</DialogTitle>
            <DialogDescription className="text-[15px] leading-relaxed text-ink-2">{t("leaveBody")}</DialogDescription>
          </DialogHeader>
          {hasSummary && (
            <div className="mt-3.5 rounded-[10px] bg-mist px-3.5 py-3">
              <p className="sr-only">{t("leaveSummaryTitle")}</p>
              {roomName && <p className="text-base font-bold break-words text-ink">{roomName}</p>}
              {meta && <p className="text-[13px] text-ink-2">{meta}</p>}
            </div>
          )}
        </div>

        <DialogFooter className="flex-col gap-2.5 px-5 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:flex-col">
          {stepBack && !stepBackReleasesHold && (
            <Button onClick={onStepBack!} className={PRIMARY}>
              {stepBackLabel}
            </Button>
          )}
          <Button onClick={onContinue} variant={stepBack && !stepBackReleasesHold ? "outline" : "default"} className={stepBack && !stepBackReleasesHold ? SECONDARY : PRIMARY}>
            {t("leaveStay")}
          </Button>
          {stepBack && stepBackReleasesHold && (
            <div className="w-full">
              <Button onClick={onStepBack!} variant="outline" className={SECONDARY}>
                {stepBackLabel}
              </Button>
              <p className="mt-1.5 text-center text-[13px] text-ink-2">{t("leaveStepBackReleasesHold")}</p>
            </div>
          )}
          <Button
            onClick={onLeave}
            variant="ghost"
            className="mx-auto h-11 cursor-pointer rounded-full text-sm font-semibold text-red-700 underline underline-offset-4 hover:bg-red-50 hover:text-red-700"
          >
            {t("leaveConfirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
