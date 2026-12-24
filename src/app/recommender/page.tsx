import { getTranslations } from "next-intl/server";
import { INFO_WRAP, InfoPage, nw } from "@/components/landing/info-page";
import { FaqAccordion } from "@/components/recommender/FaqAccordion";
import { HowItWorks } from "@/components/recommender/HowItWorks";
import { RecommenderClient } from "./RecommenderClient";

/** Owner-approved mock, 2026-12-24 (rest.html): the phone search, then how it works or the results in the same place. */
export default async function RecommenderStatsPage() {
  const t = await getTranslations("recommenderStats");

  return (
    <InfoPage title={t.rich("title", { nw })}>
      <div className={`${INFO_WRAP} pt-8 pb-16 md:pt-14 md:pb-24`}>
        <RecommenderClient
          emptyState={
            <>
              <HowItWorks />
              <FaqAccordion />
            </>
          }
        />
      </div>
    </InfoPage>
  );
}
