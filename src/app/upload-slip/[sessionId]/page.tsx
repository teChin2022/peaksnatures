import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { getLocalizedToolHomestay } from "@/app/[slug]/tool-page";
import { ToolHero, ToolSheet } from "@/components/booking/tool-shell";
import { LanguageSwitcherIcon } from "@/components/language-switcher-icon";
import { SlipUploader } from "./slip-uploader";

interface PageProps {
  params: Promise<{ sessionId: string }>;
  searchParams: Promise<{ h?: string | string[] }>;
}

/** The shape /dashboard/homestay accepts for a homestay's address. */
const slugSchema = z.string().max(100).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

/**
 * Opened on a phone from the QR beside a slip upload. A guest's link carries the homestay's address (`?h=`), so the
 * page shows whose slip it is. The name and photo come from that homestay's row, never from the link, and a host's own
 * payment to the platform has none: then the page is the same without them.
 */
export default async function UploadSlipPage({ params, searchParams }: PageProps) {
  const [{ sessionId }, { h }, t] = await Promise.all([params, searchParams, getTranslations("slipUpload")]);
  const slug = slugSchema.safeParse(h);
  const homestay = slug.success ? (await getLocalizedToolHomestay(slug.data))?.homestay : undefined;

  return (
    <div className="relative flex min-h-screen flex-col bg-mist">
      <div className="absolute inset-x-0 top-0 z-10 flex justify-end px-4 py-2.5">
        <LanguageSwitcherIcon scrolled={false} />
      </div>
      <main className="flex flex-1 flex-col">
        <ToolHero title={t("title")} name={homestay?.name} imageUrl={homestay?.hero_image_url} compact />
        <ToolSheet>
          <SlipUploader sessionId={sessionId} />
        </ToolSheet>
      </main>
    </div>
  );
}
