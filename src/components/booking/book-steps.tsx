"use client";

import { Check } from "lucide-react";
import { useTranslations } from "next-intl";
import { useBookingCartOptional } from "@/components/booking/booking-cart-context";
import { cn } from "@/lib/utils";

/** Where the guest is on /book: dates, house, confirm. The checkout carries on with step 3. */
export function BookSteps() {
  const t = useTranslations("bookPage");
  const cart = useBookingCartOptional();
  const at = !cart || cart.nights < 1 ? 1 : cart.lines.length === 0 ? 2 : 3;
  const steps = [
    [t("datesTitle"), t("stepDates")],
    [t("housesTitle"), t("stepHouse")],
    [t("confirmBooking"), t("stepConfirm")],
  ];
  return (
    <ol aria-label={t("stepsLabel")} className="flex items-start justify-center pt-4 pb-3.5 md:items-center md:py-[18px]">
      {steps.map(([full, short], i) => {
        const n = i + 1;
        return (
          <li
            key={full}
            aria-current={n === at ? "step" : undefined}
            className={cn(
              "relative flex w-[84px] flex-col items-center gap-1 text-center text-[13px] md:w-auto md:flex-row md:gap-3 md:text-base",
              n === at ? "font-bold text-pine" : n < at ? "text-ink" : "text-ink-3",
              // The line from the step before.
              n > 1 &&
                "ml-6 before:absolute before:top-3.5 before:right-[calc(50%+24px)] before:h-px before:w-[60px] md:ml-5 md:before:static md:before:mr-2 md:before:w-24",
              n > 1 && (n <= at ? "before:bg-pine" : "before:bg-line-strong/50"),
            )}
          >
            <span
              className={cn(
                "flex size-7 shrink-0 items-center justify-center rounded-full border-[1.5px] text-sm font-bold lining-nums md:size-8 md:text-[15px]",
                n <= at ? "border-pine bg-pine text-white" : "border-line-strong bg-white text-ink-3",
              )}
            >
              {n < at ? <Check aria-hidden className="size-4" /> : n}
            </span>
            <span className="md:hidden">{short}</span>
            <span className="hidden md:inline">{full}</span>
          </li>
        );
      })}
    </ol>
  );
}
