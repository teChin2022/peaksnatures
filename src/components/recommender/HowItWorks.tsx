import { getTranslations } from "next-intl/server";
import { INFO_BODY, nw } from "@/components/landing/info-page";

const STEPS = [
  { title: "step1Title", body: "step1Body" },
  { title: "step2Title", body: "step2Body" },
  { title: "step3Title", body: "step3Body" },
] as const;

export async function HowItWorks() {
  const t = await getTranslations("recommenderStats.howItWorks");

  return (
    <section aria-labelledby="how-it-works-title">
      <h2 id="how-it-works-title" className="text-xl font-bold text-ink md:text-2xl">
        {t("title")}
      </h2>
      <ol className="mt-4 divide-y divide-line border-y border-line">
        {STEPS.map(({ title, body }, i) => (
          <li key={title} className="flex gap-3 py-5">
            <span
              aria-hidden="true"
              className="flex size-8 shrink-0 items-center justify-center rounded-full bg-pine-mist text-[15px] font-bold text-pine tabular-nums"
            >
              {i + 1}
            </span>
            <div className="pt-0.5">
              <h3 className="text-lg leading-snug font-bold text-ink">{t.rich(title, { nw })}</h3>
              <p className={`mt-1 ${INFO_BODY}`}>{t.rich(body, { nw })}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
