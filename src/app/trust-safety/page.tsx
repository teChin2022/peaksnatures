import { CreditCard, Star, DoorOpen, Lock } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { CheckList, INFO_BODY, INFO_WRAP, InfoIntro, InfoPage, nw } from "@/components/landing/info-page";
import type { Metadata } from "next";
import { SITE_NAME, buildAlternates } from "@/lib/seo";

export const revalidate = 3600;

export const metadata: Metadata = {
  title: "Trust & Safety",
  description: `Learn about ${SITE_NAME}'s commitment to platform safety and trustworthiness.`,
  alternates: buildAlternates("/trust-safety"),
  openGraph: {
    title: `Trust & Safety | ${SITE_NAME}`,
    description: `Learn about ${SITE_NAME}'s commitment to platform safety and trustworthiness.`,
    url: "/trust-safety",
    type: "article",
    siteName: SITE_NAME,
  },
  twitter: {
    card: "summary_large_image",
    title: `Trust & Safety | ${SITE_NAME}`,
    description: `Learn about ${SITE_NAME}'s commitment to platform safety and trustworthiness.`,
  },
};

/** Owner-approved mock, 2026-12-24 (info.html): four topics as rows, in the look of /about. */
export default async function TrustSafetyPage() {
  const t = await getTranslations("trustSafetyPage");

  const topics = [
    { icon: CreditCard, title: "paymentTitle", intro: "paymentIntro", items: ["paymentItem1", "paymentItem2", "paymentItem3"], note: "paymentNote" },
    { icon: Star, title: "reviewTitle", intro: "reviewIntro", items: ["reviewItem1", "reviewItem2"], note: "reviewNote" },
    // Check-in / check-out on the homestay's page (no QR since 014f141); the keys keep their old names.
    { icon: DoorOpen, title: "qrTitle", intro: "qrIntro", items: ["qrItem1", "qrItem2"], note: "qrNote" },
    { icon: Lock, title: "securityTitle", intro: "securityIntro", items: ["securityItem1", "securityItem2", "securityItem3"], note: "securityNote" },
  ] as const;

  return (
    <InfoPage title={t.rich("title", { nw })}>
      <InfoIntro lead={t.rich("intro", { nw })} more={t.rich("introP2", { nw })} />
      <div className={`${INFO_WRAP} pt-10 pb-16 md:pt-14 md:pb-24`}>
        <div className="divide-y divide-line border-t border-line">
          {topics.map(({ icon: Icon, title, intro, items, note }) => (
            <section key={title} className="grid gap-2 py-7 lg:grid-cols-[1fr_1.6fr] lg:gap-16 lg:py-9">
              <h2 className="flex items-start gap-3 text-xl leading-snug font-bold text-ink md:text-2xl">
                <Icon strokeWidth={1.75} aria-hidden="true" className="mt-0.5 size-6 shrink-0 text-pine md:mt-1" />
                <span>{t.rich(title, { nw })}</span>
              </h2>
              <div className={INFO_BODY}>
                <p>{t.rich(intro, { nw })}</p>
                <CheckList items={items.map((item) => t.rich(item, { nw }))} className="mt-3" />
                <p className="mt-3">{t.rich(note, { nw })}</p>
              </div>
            </section>
          ))}
        </div>
      </div>
    </InfoPage>
  );
}
