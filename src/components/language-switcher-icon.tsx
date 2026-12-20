"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";

interface Props {
  scrolled: boolean;
  /** The landing's top: white over the phone carousel, ink from lg over the light page (redesign 2026-12-20). */
  inkFromLg?: boolean;
}

type Locale = "en" | "th";

/**
 * "TH / EN" on the guest pages' headers: the current language in full weight, and one tap switches to the other.
 * Two languages need no menu, and flag emoji named countries rather than languages and drew as letters on Windows
 * (critique 2026-12-15, owner's pick for every guest page).
 */
export function LanguageSwitcherIcon({ scrolled, inkFromLg = false }: Props) {
  const locale = useLocale();
  const t = useTranslations("bookingMenu");
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const current: Locale = locale === "en" ? "en" : "th";

  const switchLocale = () => {
    if (isPending) return;
    document.cookie = `locale=${current === "en" ? "th" : "en"};path=/;max-age=${60 * 60 * 24 * 365};samesite=lax`;
    startTransition(() => {
      router.refresh();
    });
  };

  const code = (lang: Locale) => (
    <span className={lang === current ? "font-semibold" : scrolled ? "text-ink-2" : inkFromLg ? "text-white lg:text-ink-2" : "text-white"}>{lang.toUpperCase()}</span>
  );

  // Focus: Pine on the solid header, white over the hero photo. The name keeps the visible letters, for voice control,
  // and the slash stays in it: without it a screen reader joined the codes into "THEN".
  return (
    <button
      type="button"
      onClick={switchLocale}
      title={t("languageAria")}
      className={`inline-flex h-11 shrink-0 cursor-pointer items-center whitespace-nowrap rounded-full px-2.5 text-sm leading-none transition-colors outline-none focus-visible:ring-2 ${
        scrolled
          ? "text-ink hover:bg-mist focus-visible:ring-pine focus-visible:ring-offset-2"
          : inkFromLg
            ? "text-white hover:bg-white/10 focus-visible:ring-white lg:text-ink lg:hover:bg-mist lg:focus-visible:ring-pine lg:focus-visible:ring-offset-2"
            : "text-white hover:bg-white/10 focus-visible:ring-white"
      } ${isPending ? "opacity-60" : ""}`}
    >
      <span className="sr-only">{t("languageAria")} </span>
      <span>
        {code("th")} <span className={scrolled ? "text-line-strong" : inkFromLg ? "text-white/60 lg:text-line-strong" : "text-white/60"}>/</span> {code("en")}
      </span>
    </button>
  );
}
