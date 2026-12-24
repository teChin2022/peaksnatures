import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ReviewSubmission } from "@/components/reviews/review-submission";
import { SITE_NAME, buildAlternates } from "@/lib/seo";
import { ToolPage, getToolHomestay, loadToolPage } from "../tool-page";

export const revalidate = 30;

interface PageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const homestay = (await getToolHomestay(slug))?.homestay;

  if (!homestay) return { title: "Not Found", robots: { index: false, follow: false } };

  const title = `Write a Review — ${homestay.name} | ${SITE_NAME}`;
  const description = `Share your experience at ${homestay.name}. Rate your stay and help future guests.`;
  const image = homestay.hero_image_url;

  return {
    title: { absolute: title },
    description,
    alternates: buildAlternates(`/${slug}/reviews`),
    openGraph: {
      title: `Review ${homestay.name}`,
      description,
      url: `/${slug}/reviews`,
      type: "website",
      siteName: SITE_NAME,
      images: image ? [{ url: image, alt: homestay.name }] : undefined,
    },
    twitter: {
      card: "summary_large_image",
      title: `Review ${homestay.name}`,
      description,
      images: image ? [image] : undefined,
    },
    // A write-a-review form: nothing for a searcher, so keep it out of the index.
    robots: { index: false, follow: true },
  };
}

export default async function ReviewsPage({ params }: PageProps) {
  const { slug } = await params;
  const { homestay, host } = await loadToolPage(slug, "reviews");
  const t = await getTranslations("reviewsPage");

  return (
    <ToolPage homestay={homestay} hostPhone={host?.phone} title={t("title")} crumb="Reviews">
      <ReviewSubmission homestayId={homestay.id} homestayName={homestay.name} homestaySlug={homestay.slug} />
    </ToolPage>
  );
}
