"use client";

import { useRef, useState, type ReactNode, type RefObject } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useBackToClose } from "@/hooks/use-back-to-close";

/**
 * The landing's "read more" and "show all" (owner, 2026-12-22): from lg the rest opens in a dialog, because opening in
 * place stretched the cards beside it and pushed the page down; below lg, one column, it still opens in place.
 */
export function useReadMore() {
  const [expanded, setExpanded] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const toggle = () => {
    // Already open in place (a tablet turned to landscape): the button closes it there.
    if (!expanded && window.matchMedia("(min-width: 1024px)").matches) setDialogOpen(true);
    else setExpanded((open) => !open);
  };
  return { expanded, dialogOpen, toggle, closeDialog: () => setDialogOpen(false) };
}

interface ReadMoreDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  note?: string;
  /** The button that opened it: focus goes back there. */
  buttonRef: RefObject<HTMLButtonElement | null>;
  children: ReactNode;
}

export function ReadMoreDialog({ open, onClose, title, note, buttonRef, children }: ReadMoreDialogProps) {
  const bodyRef = useRef<HTMLDivElement>(null);
  useBackToClose(open, onClose);

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        className="flex max-h-[85svh] flex-col sm:max-w-2xl"
        {...(note ? {} : { "aria-describedby": undefined })}
        // The text, not the X: arrow keys and Space scroll it straight away.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          bodyRef.current?.focus();
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          buttonRef.current?.focus();
        }}
      >
        <DialogHeader className="gap-1 pr-8 text-left">
          <DialogTitle className="text-lg leading-snug font-bold text-ink">{title}</DialogTitle>
          {note && <DialogDescription className="text-[13px] text-ink-2">{note}</DialogDescription>}
        </DialogHeader>
        <div ref={bodyRef} tabIndex={0} className="-mx-2 min-h-0 overflow-y-auto rounded-sm px-2 outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-inset">
          {children}
        </div>
      </DialogContent>
    </Dialog>
  );
}
