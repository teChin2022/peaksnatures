"use client";

import { useTranslations } from "next-intl";
import type { GuestBookingMode } from "@/types/database";
import { GUEST_BOOKING_MODES, hostContactLink } from "@/lib/quick-booking";

const LABEL_KEY = {
  normal: "guestBookingModeNormal",
  quick: "guestBookingModeQuick",
} as const;

const DESC_KEY = {
  normal: "guestBookingModeNormalDesc",
  quick: "guestBookingModeQuickDesc",
} as const;

/**
 * Which booking flows this host opens to guests (hosts.guest_booking_mode). A
 * controlled field: the homestay page owns the value and saves it with the
 * booking-mode topic. `facebookUrl` is the saved Facebook link: it decides what a
 * guest sees after a quick booking.
 */
export function GuestBookingModeField({
  value,
  onChange,
  facebookUrl,
}: {
  value: GuestBookingMode;
  onChange: (mode: GuestBookingMode) => void;
  facebookUrl: string;
}) {
  const t = useTranslations("dashboardHomestay");
  const contact = hostContactLink(facebookUrl);
  const contactKey =
    contact?.kind === "messenger"
      ? "guestBookingModeContactMessenger"
      : contact?.kind === "page"
        ? "guestBookingModeContactPage"
        : "guestBookingModeContactNone";

  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-semibold text-earth-900">{t("guestBookingMode")}</legend>

      <div className="space-y-2">
        {GUEST_BOOKING_MODES.map((mode) => {
          const selected = value === mode;
          return (
            <label
              key={mode}
              className={`flex cursor-pointer items-start gap-3 rounded-[14px] border p-3.5 transition-colors ${
                selected ? "border-brand bg-brand-50" : "border-earth-300 hover:border-earth-500"
              }`}
            >
              <input
                type="radio"
                name="guest-booking-mode"
                value={mode}
                checked={selected}
                onChange={() => onChange(mode)}
                className="mt-px h-5 w-5 shrink-0 cursor-pointer appearance-none rounded-full border border-earth-500 bg-white checked:border-[6px] checked:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              />
              <span className="space-y-0.5">
                <span className="block text-sm font-semibold text-earth-900">{t(LABEL_KEY[mode])}</span>
                <span className="block text-xs leading-[1.55] text-earth-700">{t(DESC_KEY[mode])}</span>
              </span>
            </label>
          );
        })}
      </div>

      {value !== "normal" && (
        <div className="mt-5 space-y-1.5 rounded-xl bg-amber-50 px-3.5 py-3 text-xs leading-[1.6] text-amber-800" data-testid="quick-mode-notes">
          <p>{t("guestBookingModeQuickNote")}</p>
          <p>{t(contactKey)}</p>
        </div>
      )}
    </fieldset>
  );
}
