"use client";

import type { KeyboardEvent, ReactNode } from "react";
import { Loader2, Mail, Phone, Search, SearchX } from "lucide-react";
import { useTranslations } from "next-intl";
import { KeepWords } from "@/components/booking/keep-words";
import { TOOL_CARD, TOOL_H2, TOOL_INPUT, TOOL_OUTLINE, TOOL_PRIMARY } from "@/components/booking/tool-classes";
import { sanitizePhoneInput } from "@/lib/utils";

const ICON = "pointer-events-none absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2 text-ink-3";

/**
 * "Find your booking": the one lookup card of check-in/out, change booking and review. Phone AND email, as the
 * lookup routes require (src/lib/guest-lookup.ts).
 */
export function GuestLookupCard({
  phone,
  email,
  onPhone,
  onEmail,
  onSearch,
  label,
  loadingLabel,
  loading,
  ready,
  fieldsDisabled = false,
  found,
  challenge,
}: {
  phone: string;
  email: string;
  onPhone: (phone: string) => void;
  onEmail: (email: string) => void;
  onSearch: () => void;
  label: string;
  loadingLabel: string;
  loading: boolean;
  /** Both fields are valid and the robot check has passed. */
  ready: boolean;
  fieldsDisabled?: boolean;
  /** A booking is on screen, so its button leads and Search steps back to an outline. */
  found: boolean;
  /** The robot check, until it has passed. */
  challenge?: ReactNode;
}) {
  const t = useTranslations("bookingSearch");
  const tr = useTranslations("reviewsPage");
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter") onSearch();
  };

  return (
    <section className={TOOL_CARD}>
      <div className="flex items-center gap-3">
        <Search aria-hidden className="size-6 shrink-0 text-pine" />
        <h2 className={TOOL_H2}>{t("title")}</h2>
      </div>
      <p id="guest-lookup-hint" className="mt-1 text-sm text-ink-2">{tr("noBookingsHint")}</p>
      <div className="mt-4 grid gap-3.5 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <label className="block">
          <span className="block text-sm font-semibold text-ink">{t("phoneLabel")}</span>
          <span className="relative mt-2 block">
            <Phone aria-hidden className={ICON} />
            <input
              type="tel"
              inputMode="numeric"
              autoComplete="tel"
              maxLength={10}
              placeholder={t("phonePlaceholder")}
              value={phone}
              onChange={(e) => onPhone(sanitizePhoneInput(e.target.value))}
              onKeyDown={onKeyDown}
              disabled={fieldsDisabled}
              aria-describedby="guest-lookup-hint"
              className={`${TOOL_INPUT} pr-3.5 pl-11`}
            />
          </span>
        </label>
        <label className="block">
          <span className="block text-sm font-semibold text-ink">{t("emailLabel")}</span>
          <span className="relative mt-2 block">
            <Mail aria-hidden className={ICON} />
            <input
              type="email"
              inputMode="email"
              enterKeyHint="search"
              autoComplete="email"
              placeholder={t("emailPlaceholder")}
              value={email}
              onChange={(e) => onEmail(e.target.value)}
              onKeyDown={onKeyDown}
              disabled={fieldsDisabled}
              aria-describedby="guest-lookup-hint"
              className={`${TOOL_INPUT} pr-3.5 pl-11`}
            />
          </span>
        </label>
        <button type="button" onClick={onSearch} disabled={loading || !ready} className={`${found ? TOOL_OUTLINE : TOOL_PRIMARY} sm:w-auto sm:whitespace-nowrap`}>
          {loading ? <Loader2 className="size-[18px] animate-spin" aria-label={loadingLabel} /> : label}
        </button>
      </div>
      {challenge && <div className="mt-4 flex sm:justify-center">{challenge}</div>}
    </section>
  );
}

/** The lookup found nothing. */
export function LookupEmpty({ children }: { children: string }) {
  return (
    <section role="status" className={`${TOOL_CARD} py-8 text-center md:py-10`}>
      <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-mist-2">
        <SearchX aria-hidden className="size-6 text-ink-2" />
      </span>
      <p className="mx-auto mt-3 max-w-[42ch] text-[15px] leading-relaxed text-balance text-ink">
        <KeepWords>{children}</KeepWords>
      </p>
    </section>
  );
}
