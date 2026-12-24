import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NotFoundPage, nw } from "@/components/landing/info-page";
import { buildAlternates } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Page not found",
  description:
    "The page you are looking for doesn't exist. Browse our nature homestays in Thailand instead.",
  robots: { index: false, follow: true },
  alternates: buildAlternates("/404"),
};

export default async function NotFound() {
  const t = await getTranslations("pageNotFound");
  const tn = await getTranslations("notFound");
  const te = await getTranslations("errorPage");
  return (
    <NotFoundPage
      title={t.rich("title", { nw })}
      description={t.rich("description", { nw })}
      links={[
        { href: "/#unique-homestays", label: tn("browseAll") },
        { href: "/", label: te("home") },
      ]}
    />
  );
}
