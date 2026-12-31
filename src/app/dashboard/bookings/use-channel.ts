import { useTranslations } from "next-intl";

/** Where a booking came from, in words. deductCommission's rule: anything but "guest" was entered by the host. */
export function useChannel(): (source: string | null) => string {
  const t = useTranslations("dashboard");
  return (source) => {
    if (!source || source === "guest") return t("typeWebsite");
    const key = `source${source.split("_").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join("")}` as Parameters<typeof t>[0];
    return source === "other" ? t("typeQuick") : `${t("typeQuick")} ${t.has(key) ? t(key) : source}`;
  };
}
