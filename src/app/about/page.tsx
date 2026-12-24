import Link from "next/link";
import { ArrowRight, House, ShieldCheck, TreePine } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { CheckList, INFO_BODY as BODY, INFO_WRAP as WRAP, InfoPage, nw } from "@/components/landing/info-page";
import type { Metadata } from "next";
import { SITE_NAME, buildAlternates } from "@/lib/seo";

export const revalidate = 3600;

export const metadata: Metadata = {
  title: "About",
  description: `Learn about ${SITE_NAME} — a platform for discovering and booking nature homestays in Thailand.`,
  alternates: buildAlternates("/about"),
  openGraph: {
    title: `About ${SITE_NAME}`,
    description: `Learn about ${SITE_NAME} — a platform for discovering and booking nature homestays in Thailand.`,
    url: "/about",
    type: "website",
    siteName: SITE_NAME,
  },
  twitter: {
    card: "summary_large_image",
    title: `About ${SITE_NAME}`,
    description: `Learn about ${SITE_NAME} — a platform for discovering and booking nature homestays in Thailand.`,
  },
};

const H2 = "text-2xl leading-snug font-bold text-balance text-ink md:text-3xl";
const BUTTON =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-6 text-[15px] font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2";

/** Owner-approved mock, 2026-12-24 (about.html): the home page's header, photo and footer around the About text. */
export default async function AboutPage() {
  const t = await getTranslations("aboutPage");

  const differences = [
    { icon: TreePine, title: t.rich("diff1Title", { nw }), desc: t.rich("diff1Desc", { nw }) },
    { icon: House, title: t.rich("diff2Title", { nw }), desc: t.rich("diff2Desc", { nw }) },
    {
      icon: ShieldCheck,
      title: t.rich("diff3Title", { nw }),
      desc: t.rich("diff3Desc", { nw }),
      items: [t.rich("diff3Item1", { nw }), t.rich("diff3Item2", { nw }), t.rich("diff3Item3", { nw })],
      after: t.rich("diff3P", { nw }),
    },
  ];
  const audiences = [
    {
      title: t("travelersTitle"),
      intro: t.rich("travelersIntro", { nw }),
      items: [t.rich("travelersItem1", { nw }), t.rich("travelersItem2", { nw }), t.rich("travelersItem3", { nw }), t.rich("travelersItem4", { nw })],
      after: t.rich("travelersP", { nw }),
      href: "/#unique-homestays",
      cta: t("exploreTitle"),
      button: "bg-pine text-white hover:bg-pine-hover",
    },
    {
      title: t("hostsTitle"),
      intro: t.rich("hostsIntro", { nw }),
      items: [t.rich("hostsItem1", { nw }), t.rich("hostsItem2", { nw }), t.rich("hostsItem3", { nw }), t.rich("hostsItem4", { nw })],
      after: t.rich("hostsP", { nw }),
      href: "/register",
      cta: t("becomeHostTitle"),
      button: "border border-line-strong bg-white text-ink hover:bg-mist",
    },
  ];

  return (
    <InfoPage title={t("title")} tagline={t("tagline")}>
      <section className={`${WRAP} grid gap-6 pt-10 md:pt-16 lg:grid-cols-[1.15fr_1fr] lg:gap-16`}>
        <p className="text-lg leading-[1.75] font-medium text-pretty text-ink md:text-[1.375rem] md:leading-[1.7]">{t.rich("intro", { nw })}</p>
        <div className={`space-y-4 ${BODY}`}>
          <p>{t.rich("belief", { nw })}</p>
          <p>{t.rich("focus", { nw })}</p>
        </div>
      </section>

      <section className={`${WRAP} grid gap-10 pt-14 md:pt-20 lg:grid-cols-[1.15fr_1fr] lg:gap-16`}>
        <div>
          <h2 className={H2}>{t("storyTitle")}</h2>
          <div className={`mt-4 space-y-4 ${BODY}`}>
            <p>{t.rich("storyP1", { nw })}</p>
            <p>{t.rich("storyP2", { nw })}</p>
            <p>{t.rich("storyP3", { nw })}</p>
            <CheckList items={[t.rich("storyItem1", { nw }), t.rich("storyItem2", { nw })]} />
            <p>{t.rich("storyP4", { nw })}</p>
          </div>
        </div>
        <div className="flex flex-col justify-center rounded-[20px] bg-pine-deep px-6 py-8 md:p-10">
          <h2 className="text-2xl leading-snug font-bold text-white md:text-3xl">{t("missionTitle")}</h2>
          <p className="mt-3 text-lg leading-[1.7] font-medium text-pretty text-white md:mt-4 md:text-xl md:leading-[1.65]">
            {t.rich("mission", { nw })}
          </p>
          <p className="mt-4 text-base leading-relaxed text-pretty text-fog">{t.rich("missionP2", { nw })}</p>
        </div>
      </section>

      <section className={`${WRAP} pt-14 md:pt-20`}>
        <h2 className={H2}>{t.rich("diffTitle", { nw })}</h2>
        <dl className="mt-5 divide-y divide-line border-y border-line md:mt-7">
          {differences.map(({ icon: Icon, title, desc, items, after }, i) => (
            <div key={i} className="grid gap-2 py-6 lg:grid-cols-[1fr_1.6fr] lg:gap-16 lg:py-8">
              <dt className="flex items-start gap-3 text-lg leading-snug font-bold text-ink md:text-xl">
                <Icon strokeWidth={1.75} aria-hidden="true" className="size-6 shrink-0 text-pine" />
                <span>{title}</span>
              </dt>
              <dd className={BODY}>
                <p>{desc}</p>
                {items && <CheckList items={items} className="mt-3" />}
                {after && <p className="mt-3">{after}</p>}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section className={`${WRAP} pt-14 pb-16 md:pt-20 md:pb-24`}>
        <h2 className={H2}>{t("joinTitle")}</h2>
        <p className={`mt-3 max-w-[68ch] ${BODY}`}>{t.rich("joinP", { nw })}</p>
        <div className="mt-6 grid gap-4 md:mt-8 md:grid-cols-2 md:gap-6">
          {audiences.map(({ title, intro, items, after, href, cta, button }) => (
            <div key={href} className="flex flex-col rounded-[20px] bg-white p-5 shadow-soft md:p-8">
              <h3 className="text-xl font-bold text-ink md:text-2xl">{title}</h3>
              <p className={`mt-2 ${BODY}`}>{intro}</p>
              <CheckList items={items} className="mt-3" />
              <p className={`mt-4 mb-6 ${BODY}`}>{after}</p>
              <div className="mt-auto grid sm:block">
                <Link href={href} className={`${BUTTON} ${button}`}>
                  {cta}
                  <ArrowRight strokeWidth={1.75} aria-hidden="true" className="size-[18px]" />
                </Link>
              </div>
            </div>
          ))}
        </div>
      </section>
    </InfoPage>
  );
}
