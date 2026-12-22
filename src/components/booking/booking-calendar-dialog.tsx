"use client";

import { useTranslations } from "next-intl";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useBookingCart } from "@/components/booking/booking-cart-context";
import { StayCalendar } from "@/components/booking/stay-calendar";
import { PILL_PRIMARY, PILL_SECONDARY, SHEET_DIALOG } from "@/components/booking/pill-classes";

/**
 * The booking calendar in a dialog: a bottom sheet on phones (the date card's field), a centred dialog from sm (the
 * checkout and the resume dialog). It writes the shared cart dates as the guest taps; `onDone` fires when they confirm
 * a full stay.
 */
export function BookingCalendarDialog({
  open,
  onOpenChange,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone?: () => void;
}) {
  const { dateRange, setDates, nights } = useBookingCart();
  const t = useTranslations("bookPage");
  const tb = useTranslations("booking");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={undefined} className={`${SHEET_DIALOG} sm:max-w-[460px]`}>
        <DialogTitle className="px-5 pt-[18px] pb-3 text-[19px] leading-snug font-bold text-ink">{t("datesTitle")}</DialogTitle>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">
          <StayCalendar />
        </div>
        <div className="flex gap-3 border-t border-line px-5 pt-3.5 pb-[calc(1.125rem+env(safe-area-inset-bottom))]">
          {dateRange?.from && (
            <button type="button" className={PILL_SECONDARY} onClick={() => setDates(undefined)}>
              {tb("clearDates")}
            </button>
          )}
          <button
            type="button"
            disabled={nights < 1}
            className={`flex-1 ${PILL_PRIMARY}`}
            onClick={() => {
              onOpenChange(false);
              onDone?.();
            }}
          >
            {nights < 1 ? t("pickBothDays") : t("seeFreeHouses", { nights })}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
