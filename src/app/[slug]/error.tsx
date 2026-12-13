"use client";

import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { ErrorView } from "@/components/error-view";

/** A homestay's pages lead back to the homestay, not to the platform's home the guest never came from. */
export default function HomestayError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations("errorPage");
  const { slug } = useParams<{ slug: string }>();
  return (
    <ErrorView
      title={t("title")}
      description={t("description")}
      retryLabel={t("retry")}
      onRetry={reset}
      backHref={`/${slug}`}
      backLabel={t("home")}
    />
  );
}
