"use client";

import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { KeepWords } from "@/components/booking/keep-words";
import { GuestErrorView } from "@/components/guest-error-view";

/** A homestay's pages lead back to the homestay, not to the platform's home the guest never came from. */
export default function HomestayError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations("errorPage");
  const { slug } = useParams<{ slug: string }>();
  return (
    <GuestErrorView
      title={t("title")}
      description={<KeepWords>{t("description")}</KeepWords>}
      retryLabel={t("retry")}
      onRetry={reset}
      backHref={`/${slug}`}
      backLabel={t("home")}
    />
  );
}
