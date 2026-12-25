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

  const title = `Change House / Dates — ${data.homestay.name} | ${SITE_NAME}`;
  return {
    title: { absolute: title },
    description: `Change your house or dates at ${data.homestay.name}.`,
    alternates: buildAlternates(`/${slug}/change-booking`),
    robots: { index: false, follow: false },
  };
}

export default async function ChangeBookingPage({ params }: PageProps) {
  const { slug } = await params;
  const { homestay, host } = await loadToolPage(slug, "change-booking");
  const t = await getTranslations("changeBookingPage");

  return (
    <ToolPage homestay={homestay} hostPhone={host?.phone} title={t("title")} crumb="Change Booking">
      <BookingSearchView
        mode="change-booking"
        homestayId={homestay.id}
        homestaySlug={homestay.slug}
        promptpayId={host?.promptpay_id}
        hostName={host?.name}
        cancellationDays={host?.cancellation_days}
        paymentDisplay={host?.payment_display}
        bankName={host?.bank_name}
        bankAccountNumber={host?.bank_account_number}
        bankAccountName={host?.bank_account_name}
        facebookUrl={homestay.facebook_url}
        hostPhone={host?.phone}
      />
    </ToolPage>
  );
}
