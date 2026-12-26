"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { AskDialog, PHONE_SCREEN } from "@/components/dashboard/edit-panel";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { useUnsavedChangesGuard } from "@/hooks/use-unsaved-changes-guard";
import { slipErrorKey, type SlipErrorKey } from "@/lib/slip-error";
import { cn } from "@/lib/utils";
import type { Bill } from "./steps";

/** On phones a step is the whole screen. */
export const STEP_SCREEN = cn(PHONE_SCREEN, "max-lg:-mx-4 max-lg:bg-white max-lg:px-4 max-lg:pt-1 max-lg:sm:-mx-6 max-lg:sm:px-6");

/** What stands in the page's place: something to choose, and the payment it leads to. */
interface Shown<Choice extends string> {
  choice?: Choice;
  bill?: Bill;
  /** Paid or changed: what is stored now is being read. */
  settling?: boolean;
}

/**
 * The steps up to a payment on the host's billing and wallet pages: the slip, the way back one step at a time,
 * and the question before a slip that was picked is lost.
 */
export function usePaySteps<Choice extends string>() {
  const t = useTranslations("billing");
  const [shown, setShown] = useState<Shown<Choice> | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [refused, setRefused] = useState<SlipErrorKey | "network" | null>(null);
  const [busy, setBusy] = useState(false);
  /** Leaving a slip that was picked but not sent. */
  const [asking, setAsking] = useState(false);

  /** On the main page: what opened the step, or what the payment changed. */
  const returnTo = useRef<string | null>(null);
  useEffect(() => {
    if (!shown && !returnTo.current) return; // the first paint
    window.scrollTo(0, 0);
    document.getElementById(shown ? "step-heading" : returnTo.current!)?.focus({ preventScroll: true });
  }, [shown]);

  const open = useCallback((next: Shown<Choice>, from: string) => {
    returnTo.current = from;
    setShown(next);
  }, []);
  const goBack = () => {
    setFile(null);
    setRefused(null);
    setShown(shown?.choice && shown.bill ? { choice: shown.choice } : null);
  };
  const back = () => (file ? setAsking(true) : goBack());

  // One history entry for a step, and one more for paying what was just chosen, so Back returns to the choice.
  const chosen = Boolean(shown?.choice && shown.bill);
  useBackToClose(shown !== null && !(asking && !chosen), back);
  useBackToClose(chosen && !asking, back);
  const leaveGuard = useUnsavedChangesGuard(file !== null, false);

  /** False: not taken, and the step says why. */
  const sendSlip = async (url: string, fields: Record<string, string>): Promise<boolean> => {
    if (!file) return false;
    setBusy(true);
    setRefused(null);
    const form = new FormData();
    form.append("file", file);
    for (const [name, value] of Object.entries(fields)) form.append(name, value);
    const answer = await fetch(url, { method: "POST", body: form })
      .then((res) => res.json())
      .catch(() => null);
    setBusy(false);
    if (answer?.success) return true;
    setRefused(answer ? slipErrorKey(answer) : "network");
    return false;
  };

  /** Paid or changed: shows what is stored now, and tells the dashboard's banner. */
  const settle = async (done: string, focusOn: string, readAgain: () => Promise<void>) => {
    setFile(null);
    setAsking(false);
    returnTo.current = focusOn;
    setShown({ settling: true });
    toast.success(done);
    window.dispatchEvent(new Event("host:plan-changed"));
    await readAgain();
    setShown(null);
  };

  const leaveDialog = (
    <AskDialog
      open={asking || leaveGuard.pendingHref !== null}
      title={t("leaveTitle")}
      description={t("leaveDesc")}
      stay={t("leaveStay")}
      go={t("leaveGo")}
      tone="stay"
      busy={busy}
      onStay={() => {
        setAsking(false);
        leaveGuard.stay();
      }}
      onGo={() => {
        if (leaveGuard.pendingHref) return leaveGuard.leave();
        setAsking(false);
        goBack();
      }}
    />
  );

  return {
    shown, setShown, open, back, busy, setBusy, sendSlip, settle, leaveDialog,
    /** What PayStep needs about the slip. */
    slip: {
      file,
      refused,
      sending: busy,
      onBack: back,
      onFile: (next: File | null) => {
        setFile(next);
        setRefused(null);
      },
    },
  };
}
