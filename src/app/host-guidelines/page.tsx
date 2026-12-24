import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { CheckList, INFO_BODY, INFO_WRAP, InfoIntro, InfoPage, nw } from "@/components/landing/info-page";
import type { Metadata } from "next";
import { SITE_NAME, buildAlternates } from "@/lib/seo";

export const revalidate = 3600;

export const metadata: Metadata = {
  title: "Host Guidelines",
  description: `Guidelines for hosts on ${SITE_NAME} to provide quality service.`,
  alternates: buildAlternates("/host-guidelines"),
  openGraph: {
    title: `Host Guidelines | ${SITE_NAME}`,
    description: `Guidelines for hosts on ${SITE_NAME} to provide quality service.`,
    url: "/host-guidelines",
    type: "article",
    siteName: SITE_NAME,
  },
  twitter: {
    card: "summary_large_image",
    title: `Host Guidelines | ${SITE_NAME}`,
    description: `Guidelines for hosts on ${SITE_NAME} to provide quality service.`,
  },
};

/** Owner-approved mock, 2026-12-24 (info.html): ten numbered guidelines, two columns from lg, in the look of /about. */
export default async function HostGuidelinesPage() {
  const t = await getTranslations("hostGuidelinesPage");
  const tc = await getTranslations("common");

  const guidelines = [
    { titleKey: "g1Title" as const, introKey: "g1Intro" as const, items: ["g1Item1", "g1Item2", "g1Item3", "g1Item4"] as const, extra: "g1Photo" as const, noteKey: "g1Note" as const },
    { titleKey: "g2Title" as const, introKey: "g2Intro" as const, items: ["g2Item1", "g2Item2", "g2Item3"] as const, noteKey: "g2Note" as const },
    { titleKey: "g3Title" as const, introKey: "g3Intro" as const, items: ["g3Item1", "g3Item2"] as const, noteKey: "g3Note" as const },
    { titleKey: "g4Title" as const, introKey: "g4Intro" as const, items: ["g4Item1", "g4Item2", "g4Item3"] as const, noteKey: "g4Note" as const },
    { titleKey: "g5Title" as const, introKey: "g5Intro" as const, items: ["g5Item1", "g5Item2", "g5Item3"] as const, noteKey: "g5Note" as const },
    { titleKey: "g6Title" as const, introKey: "g6Intro" as const, items: ["g6Item1", "g6Item2", "g6Item3"] as const, noteKey: "g6Note" as const },
    { titleKey: "g7Title" as const, introKey: "g7Intro" as const, items: ["g7Item1", "g7Item2"] as const, noteKey: "g7Note" as const },
    { titleKey: "g8Title" as const, introKey: "g8Intro" as const, items: ["g8Item1", "g8Item2"] as const, noteKey: "g8Note" as const },
    { titleKey: "g9Title" as const, introKey: "g9Intro" as const, items: ["g9Item1", "g9Item2", "g9Item3"] as const, noteKey: "g9Note" as const },
    { titleKey: "g10Title" as const, introKey: "g10Intro" as const, items: ["g10Item1", "g10Item2"] as const, noteKey: "g10Note" as const },
  ];

  return (
    <InfoPage title={t.rich("title", { nw })}>
      <InfoIntro lead={t.rich("intro", { nw })} more={t.rich("introP2", { nw })} />
      <div className={`${INFO_WRAP} pt-10 pb-16 md:pt-14 md:pb-24`}>
        <ol className="grid lg:grid-cols-2 lg:gap-x-16">
          {guidelines.map((g, i) => (
            <li key={g.titleKey} className="border-t border-line py-7 lg:py-9">
              <h2 className="flex items-start gap-3 text-xl leading-snug font-bold text-ink">
                {/* The list is ordered for screen readers already; the number is for the eye. */}
                <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-full bg-pine-mist text-[15px] font-bold text-pine tabular-nums">
                  {i + 1}
                </span>
                <span className="pt-0.5">{t.rich(g.titleKey, { nw })}</span>
              </h2>
              <div className={`mt-3 lg:pl-11 ${INFO_BODY}`}>
                <p>{t.rich(g.introKey, { nw })}</p>
                <CheckList items={g.items.map((itemKey) => t.rich(itemKey, { nw }))} className="mt-3" />
                {"extra" in g && g.extra && <p className="mt-3">{t.rich(g.extra, { nw })}</p>}
                <p className="mt-3">{t.rich(g.noteKey, { nw })}</p>
              </div>
            </li>
          ))}
        </ol>

        <section className="mt-5 rounded-[20px] bg-pine-deep px-6 py-8 md:mt-7 md:p-10 lg:flex lg:items-center lg:gap-16">
          <div className="lg:flex-1">
            <h2 className="text-2xl leading-snug font-bold text-white md:text-3xl">{t.rich("ctaTitle", { nw })}</h2>
            <p className="mt-3 max-w-[68ch] text-base leading-relaxed text-pretty text-fog">{t.rich("ctaDesc", { nw })}</p>
          </div>
          <div className="mt-6 grid sm:block lg:mt-0 lg:shrink-0">
            <Link
              href="/register"
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-white px-6 text-[15px] font-semibold text-pine-deep transition-colors outline-none hover:bg-pine-mist focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-pine-deep"
            >
              {tc("hostRegister")}
              <ArrowRight strokeWidth={1.75} aria-hidden="true" className="size-[18px]" />
            </Link>
          </div>
        </section>
      </div>
    </InfoPage>
  );
}
