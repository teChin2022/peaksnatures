"use client";

import { MessageCircle, Phone } from "lucide-react";
import { useTranslations } from "next-intl";
import { hostContactLink } from "@/lib/quick-booking";

/**
 * How a guest reaches the host after a quick booking: the homestay's Facebook
 * page (Messenger when the address allows it) and the host's phone. Whatever
 * the host has is shown, so the guest always has a way to send the slip; only
 * when neither exists does it say the host will call.
 */
export function HostContactLinks({
  facebookUrl,
  hostPhone,
  messengerLabel,
  lead,
  variant = "buttons",
}: {
  facebookUrl: string | null | undefined;
  hostPhone: string | null | undefined;
  /** Replaces the default "send your slip" wording on the Messenger button. */
  messengerLabel?: string;
  /** Replaces the inline line's default "questions? contact the host". */
  lead?: string;
  /**
   * "inline": one quiet line of text links, for a page whose main action is elsewhere (the payment step).
   * "pair": two outlined buttons side by side from sm, on /book (redesign 2026-12-22).
   */
  variant?: "buttons" | "inline" | "pair";
}) {
  const t = useTranslations("booking");
  const contact = hostContactLink(facebookUrl);
  const phone = hostPhone?.trim() || null;

  if (variant === "inline") {
    // Nothing to offer: say nothing, rather than the quick flow's "the host will call you".
    if (!contact && !phone) return null;
    const link =
      "-my-3 inline-flex min-h-11 items-center rounded-sm font-medium text-pine underline underline-offset-4 hover:text-pine-hover outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2";
    return (
      <p className="px-2 text-center text-[13px] leading-relaxed text-ink-2">
        {lead ?? t("hostContactQuestion")}{" "}
        {contact && (
          <a href={contact.href} target="_blank" rel="noopener noreferrer" className={link}>
            {contact.kind === "messenger" ? t("hostContactMessengerShort") : t("hostContactPageShort")}
          </a>
        )}
        {contact && phone && <span aria-hidden="true"> · </span>}
        {phone && (
          <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} className={link}>
            {t("hostContactCall", { phone })}
          </a>
        )}
      </p>
    );
  }

  if (!contact && !phone) {
    return <p className="text-sm text-earth-600">{t("hostContactNone")}</p>;
  }

  if (variant === "pair") {
    const pill =
      "inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-full border border-line-strong bg-white px-4 text-sm font-semibold text-ink transition-colors hover:bg-mist outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2";
    return (
      <div className="flex w-full flex-col gap-2 sm:flex-row">
        {contact && (
          <a href={contact.href} target="_blank" rel="noopener noreferrer" className={pill}>
            <MessageCircle size={18} aria-hidden="true" />
            {contact.kind === "messenger" ? (messengerLabel ?? t("hostContactMessenger")) : t("hostContactPage")}
          </a>
        )}
        {phone && (
          <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} className={pill}>
            <Phone size={18} aria-hidden="true" />
            {t("hostContactCall", { phone })}
          </a>
        )}
      </div>
    );
  }

  const focus =
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

  return (
    <div className="flex w-full flex-col gap-2">
      {contact && (
        <a
          href={contact.href}
          target="_blank"
          rel="noopener noreferrer"
          className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-brand px-6 text-sm font-bold text-white transition-colors hover:bg-brand-hover ${focus}`}
        >
          <MessageCircle size={18} aria-hidden="true" />
          {contact.kind === "messenger" ? (messengerLabel ?? t("hostContactMessenger")) : t("hostContactPage")}
        </a>
      )}
      {phone && (
        <a
          href={`tel:${phone.replace(/[^\d+]/g, "")}`}
          className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-earth-200 bg-white px-6 text-sm font-medium text-earth-800 transition-colors hover:bg-earth-50 ${focus}`}
        >
          <Phone size={18} aria-hidden="true" />
          {t("hostContactCall", { phone })}
        </a>
      )}
    </div>
  );
}
