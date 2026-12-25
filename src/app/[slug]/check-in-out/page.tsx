import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { BookingSearchView } from "@/components/booking/booking-search-view";
import { SITE_NAME, buildAlternates } from "@/lib/seo";
import { ToolPage, getToolHomestay, loadToolPage } from "../tool-page";

export const revalidate = 30;

interface PageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const data = await getToolHomestay(slug);
  if (!data) return { title: "Not Found", robots: { index: false, follow: false } };

  const title = `Check-in / Check-out — ${data.homestay.name} | ${SITE_NAME}`;
  return {
    title: { absolute: title },
    description: `Manage your check-in and check-out at ${data.homestay.name}.`,
    alternates: buildAlternates(`/${slug}/check-in-out`),
    robots: { index: false, follow: false },
  };
}

export default async function CheckInOutPage({ params }: PageProps) {
  const { slug } = await params;
  const { homestay, host } = await loadToolPage(slug, "check-in-out");
  const t = await getTranslations("checkInOutPage");

  return (
    <ToolPage homestay={homestay} hostPhone={host?.phone} title={t("title")} crumb="Check-in / Check-out">
      <BookingSearchView
        mode="check-in-out"
        homestayId={homestay.id}
        homestaySlug={homestay.slug}
        promptpayId={host?.promptpay_id}
        hostName={host?.name}
        cancellationDays={host?.cancellation_days}
        paymentDisplay={host?.payment_display}
        bankName={host?.bank_name}
        bankAccountNumber={host?.bank_account_number}
        bankAccountName={host?.bank_account_name}
      />
    </ToolPage>
  );
}
