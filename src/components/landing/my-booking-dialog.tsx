"use client";

import { useTranslations } from "next-intl";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/**
 * Where a guest who already booked goes from the platform home. There is no lookup across homestays: a booking
 * is opened from the link in its confirmation email, which lands on that homestay's own page (critique 2026-12-17 F1).
 */
export function MyBookingDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useTranslations("home.myBooking");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription className="text-balance">{t("note")}</DialogDescription>
        </DialogHeader>
      </DialogContent>
    </Dialog>
  );
}
