"use client";

import { useTranslations } from "next-intl";
import { KeepWords } from "@/components/booking/keep-words";
import { GuestErrorView } from "@/components/guest-error-view";

export default function RootError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations("errorPage");
  return (
    <GuestErrorView
      title={t("title")}
      description={<KeepWords>{t("description")}</KeepWords>}
      retryLabel={t("retry")}
      onRetry={reset}
      backHref="/"
      backLabel={t("home")}
    />
  );
}
