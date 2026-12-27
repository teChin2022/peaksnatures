"use client";

import { useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PHONE_TAP } from "@/components/admin/table-classes";
import { cn } from "@/lib/utils";

export interface Question {
  title: string;
  body: string;
  /** The button that does it. */
  action: string;
  /** Takes something away: the button is red. */
  danger?: boolean;
  /** The button that leaves things alone, when "Cancel" could be read as cancelling the thing itself. */
  keep?: string;
  run: () => void;
}

/** Asked before something guests or a host will notice. Closes when `question` goes back to null. */
export function ConfirmDialog({ question, busy, onCancel }: { question: Question | null; busy: boolean; onCancel: () => void }) {
  // The words stay while the dialog fades out.
  const [shown, setShown] = useState(question);
  if (question && question !== shown) setShown(question);
  // Opened by state, not a DialogTrigger, so the focus has to be sent back by hand.
  const opener = useRef<Element | null>(null);

  return (
    <Dialog open={!!question} onOpenChange={(open) => { if (!open && !busy) onCancel(); }}>
      <DialogContent
        className="rounded-xl sm:max-w-[400px]"
        onOpenAutoFocus={() => { opener.current = document.activeElement; }}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          if (opener.current instanceof HTMLElement) opener.current.focus();
        }}
      >
        <DialogHeader className="pr-6 text-left">
          <DialogTitle className="font-serif text-xl leading-[1.3] font-normal text-balance">{shown?.title}</DialogTitle>
          <DialogDescription className="text-earth-700">{shown?.body}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="grid grid-cols-2 sm:flex">
          <Button variant="outline" className={cn("cursor-pointer border-earth-200 text-earth-800 shadow-none", PHONE_TAP)} onClick={onCancel} disabled={busy}>
            {shown?.keep ?? "Cancel"}
          </Button>
          <Button
            variant={shown?.danger ? "destructive" : "default"}
            className={cn("cursor-pointer", !shown?.danger && "hover:bg-brand-hover", PHONE_TAP)}
            onClick={() => question?.run()}
            disabled={busy}
          >
            {busy && <Loader2 className="size-4 animate-spin" />}
            {shown?.action}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
