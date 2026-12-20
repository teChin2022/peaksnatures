"use client";

import { useTranslations } from "next-intl";
import { StarRating } from "@/components/reviews/star-rating";
import { getInitials } from "@/lib/utils";

export interface ReviewQuote {
  homestayId: string;
  homestayName: string;
  /** First name only (pickReviewQuotes). */
  guestName: string;
  rating: number;
  comment: string;
}

/**
 * Owner's comp (2026-12-19): real reviews only, picked by pickReviewQuotes (4★ and up with words, one per homestay).
 * Guests have no photos, so initials, as on the homestay page. Nothing to quote, no section.
 */
export function GuestReviews({ reviews }: { reviews: ReviewQuote[] }) {
  const t = useTranslations("home.reviews");
  if (reviews.length === 0) return null;

  return (
    <section aria-labelledby="reviews-title" className="bg-mist pb-14 md:pb-16">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mb-6 md:mb-8">
          <h2 id="reviews-title" className="text-2xl leading-snug font-bold text-ink md:text-3xl">
            {t("title")}
          </h2>
          <p className="mt-1 text-[15px] text-ink-2">{t("subtitle")}</p>
        </div>
        <ul className="grid gap-4 md:grid-cols-3 md:gap-6">
          {reviews.map((r) => (
            <li key={r.homestayId} className="flex gap-4 rounded-xl bg-white p-5 shadow-soft">
              <span aria-hidden="true" className="flex size-14 shrink-0 items-center justify-center rounded-full bg-mist-2 text-lg font-semibold text-ink-2">
                {getInitials(r.guestName)}
              </span>
              <figure className="min-w-0">
                <blockquote className="line-clamp-4 text-[15px] leading-relaxed text-pretty text-ink">“{r.comment}”</blockquote>
                <div className="mt-2 flex items-center gap-2">
                  <StarRating rating={r.rating} size={15} />
                  <span className="text-sm text-ink-2" aria-hidden="true">{r.rating.toFixed(1)}</span>
                  <span className="sr-only">{t("ratingAria", { rating: r.rating })}</span>
                </div>
                <figcaption className="mt-1 text-sm font-semibold text-ink">
                  {t("guest", { name: r.guestName })} <span className="text-[13px] font-normal text-ink-2">· {r.homestayName}</span>
                </figcaption>
              </figure>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
