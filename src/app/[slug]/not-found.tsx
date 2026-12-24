import { getTranslations } from "next-intl/server";
import { NotFoundPage, nw } from "@/components/landing/info-page";

export default async function NotFound() {
  const t = await getTranslations("notFound");
  return (
    <NotFoundPage
      title={t.rich("title", { nw })}
      description={t.rich("description", { nw })}
      links={[{ href: "/#unique-homestays", label: t("browseAll") }]}
    />
  );
}
