"use client";

import { useState, useCallback, useRef } from "react";
import { Star, Loader2, ThumbsUp, Minus, ThumbsDown, Quote, ChevronLeft, ChevronRight, X, ArrowRight } from "lucide-react";
import { useTranslations, useLocale } from "next-intl";
import { useSwipe } from "@/hooks/use-swipe";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { StarRating } from "@/components/reviews/star-rating";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { ProvinceLabel } from "@/components/reviews/province-label";
import { getProvinceLabel } from "@/lib/provinces";
import { fmtDateStr } from "@/lib/format-date";
import { billingTodayStr } from "@/lib/billing-dates";
import { getInitials } from "@/lib/utils";
// import { RATING_CATEGORIES } from "@/lib/review-constants";
import type { Review } from "@/types/database";

type ReviewWithProvince = Review & {
  bookings: { guest_province: string | null } | null;
};

const MODAL_PAGE_SIZE = 20;

const CATEGORY_I18N: Record<string, { label: string; sub: string }> = {
  environment: { label: "categoryEnvironment", sub: "categoryEnvironmentSub" },
  cleanliness: { label: "categoryCleanliness", sub: "categoryCleanlinessSub" },
  service: { label: "categoryService", sub: "categoryServiceSub" },
  value: { label: "categoryValue", sub: "categoryValueSub" },
};

const TAG_I18N: Record<string, string> = {
  scenic_view: "tagScenicView", fresh_air: "tagFreshAir", peaceful: "tagPeaceful",
  delicious_food: "tagDeliciousFood", very_clean: "tagVeryClean", friendly: "tagFriendly",
  close_to_nature: "tagCloseToNature", good_value: "tagGoodValue", family_friendly: "tagFamilyFriendly",
  romantic: "tagRomantic", good_wifi: "tagGoodWifi",
};

// The dialog's Retry and Load more: Mist Ridge's outline pill, like "show all reviews", not shadcn's earth outline.
const MODAL_BUTTON =
  "h-11 rounded-full border-line-strong bg-transparent px-5 text-ink shadow-none hover:bg-mist focus-visible:border-line-strong focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2";

const WOULD_RETURN_CONFIG: Record<string, { icon: typeof ThumbsUp; color: string; label: string }> = {
  yes: { icon: ThumbsUp, color: "text-pine", label: "wouldReturnYes" },
  maybe: { icon: Minus, color: "text-ink-2", label: "wouldReturnMaybe" },
  no: { icon: ThumbsDown, color: "text-ink-2", label: "wouldReturnNo" },
};

/** One guest's score for a category, in the full review. */
function RatingBar({ value, label }: { value: number; label: string }) {
  const pct = value > 0 ? (value / 5) * 100 : 0;
  return (
    <div className="flex items-center gap-2">
      <span className="w-24 shrink-0 truncate text-xs text-ink-2" title={label}>{label}</span>
      <div className="h-1 flex-1 overflow-hidden rounded-full bg-pine/15">
        {pct > 0 && (
          <div
            className="h-full rounded-full bg-pine"
            style={{ width: `${pct}%` }}
          />
        )}
      </div>
      <span className="w-6 text-right text-xs font-medium text-ink-2 lining-nums">{value}</span>
    </div>
  );
}

interface ReviewsDisplayProps {
  reviews: ReviewWithProvince[];
  averageRating: number;
  totalCount: number;
  categoryAverages: Record<string, number>;
  homestayId: string;
}

/** A Radix dialog of its own, so it layers over the review dialog it can be opened from. */
function PhotoLightbox({
  photos,
  index,
  name,
  onClose,
}: {
  photos: string[];
  index: number;
  /** The reviewer, for the photo's alt text. */
  name: string;
  onClose: () => void;
}) {
  const t = useTranslations("reviews");
  const tg = useTranslations("gallery");
  const tr = useTranslations("rooms");
  const tc = useTranslations("common");
  const [current, setCurrent] = useState(index);
  const prev = useCallback(() => setCurrent((i) => (i > 0 ? i - 1 : photos.length - 1)), [photos.length]);
  const next = useCallback(() => setCurrent((i) => (i < photos.length - 1 ? i + 1 : 0)), [photos.length]);

  const [el, setEl] = useState<HTMLDivElement | null>(null);
  useSwipe(el, { onSwipeLeft: next, onSwipeRight: prev });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        ref={setEl}
        showCloseButton={false}
        aria-describedby={undefined}
        overlayClassName="bg-black/70 backdrop-blur-2xl"
        className="inset-0 top-0 left-0 flex h-full w-full max-w-none translate-x-0 translate-y-0 items-center justify-center rounded-none border-0 bg-transparent p-4 shadow-none sm:max-w-none"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") prev();
          if (e.key === "ArrowRight") next();
        }}
      >
        <DialogTitle className="sr-only">{t("title")}</DialogTitle>
        <Button
          variant="ghost"
          size="icon"
          aria-label={tc("close")}
          className="absolute right-4 top-4 z-10 size-11 rounded-full text-white hover:bg-white/20"
          onClick={onClose}
        >
          <X className="h-6 w-6" />
        </Button>

        {photos.length > 1 && (
          <Button
            variant="ghost"
            size="icon"
            aria-label={tr("prevPhoto")}
            className="absolute left-2 z-10 size-11 rounded-full text-white hover:bg-white/20 sm:left-4"
            onClick={prev}
          >
            <ChevronLeft className="h-8 w-8" />
          </Button>
        )}

        <div className="flex h-[80svh] w-[90vw] max-w-4xl items-center justify-center">
          <img
            key={photos[current]}
            src={photos[current]}
            alt={tg("photoAlt", { name, number: current + 1 })}
            className="max-h-[80svh] max-w-full h-auto w-auto rounded-2xl object-contain"
          />
        </div>

        {photos.length > 1 && (
          <>
            <Button
              variant="ghost"
              size="icon"
              aria-label={tr("nextPhoto")}
              className="absolute right-2 z-10 size-11 rounded-full text-white hover:bg-white/20 sm:right-4"
              onClick={next}
            >
              <ChevronRight className="h-8 w-8" />
            </Button>

            <div className="absolute bottom-6 rounded-full bg-black/50 px-4 py-1.5 text-sm font-medium text-white/90 backdrop-blur-sm">
              {current + 1} / {photos.length}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Avatar, name, where from and when, and the overall score. No Pine here: it is the booking colour, and a Pine score
 * pill and initials disc on every card put twelve Pine shapes on a desktop screen (critique 2026-12-15).
 */
function ReviewHeader({ review, locale }: { review: ReviewWithProvince; locale: string }) {
  const t = useTranslations("reviews");
  return (
    <div className="flex items-start gap-3">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-mist-2 font-serif text-sm text-ink">
        {getInitials(review.guest_name)}
      </div>
      <div className="min-w-0 flex-1">
        <span className="text-sm font-semibold text-ink truncate block">{review.guest_name}</span>
        {/* Wraps as whole pieces: in the phone swipe row a long province pushed the date onto three lines. */}
        <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5">
          <ProvinceLabel province={review.bookings?.guest_province} locale={locale} />
          <span className="whitespace-nowrap text-xs text-ink-2">
            {/* The Bangkok day of the instant: the UTC day was a day early before 07:00 (critique 2026-12-15). */}
            {fmtDateStr(billingTodayStr(new Date(review.created_at)), "d MMM yyyy", locale)}
          </span>
        </div>
      </div>
      {/* relative: holds the sr-only score inside the card; in the phone swipe row it widened the page to 1,787px. */}
      <div className="relative flex shrink-0 items-center gap-1">
        <Star className="h-3.5 w-3.5 fill-star text-star" aria-hidden="true" />
        <span aria-hidden="true" className="text-sm font-semibold text-ink">{review.rating}</span>
        <span className="sr-only">{t("ratingOutOf5", { score: review.rating })}</span>
      </div>
    </div>
  );
}

/** Impression tags and the stay highlight, when the guest picked any. */
function ReviewExtras({ review, t }: { review: ReviewWithProvince; t: ReturnType<typeof useTranslations> }) {
  return (
    <>
      {review.impression_tags && review.impression_tags.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1">
          {review.impression_tags.map((tag) => (
            // Plain text: a sparkle on every chip was decoration (critique 2026-12-15).
            <span key={tag} className="rounded-full bg-mist px-3 py-[5px] text-[13px] text-ink-2">
              {TAG_I18N[tag] ? t(TAG_I18N[tag]) : tag}
            </span>
          ))}
        </div>
      )}

      {/* No italic: most highlights are Thai, which has no italic face. */}
      {review.stay_highlight && (
        <div className="mt-2.5 rounded-xl bg-mist px-3 py-2">
          <span className="inline-flex items-start gap-1.5 text-sm text-ink-2 leading-relaxed">
            <Quote className="mt-1 h-3 w-3 shrink-0 text-ink-3" />
            {review.stay_highlight}
          </span>
        </div>
      )}
    </>
  );
}

/** Only what the guest filled in: the categories they rated, and their would-return answer. */
function ReviewRatings({ review, t }: { review: ReviewWithProvince; t: ReturnType<typeof useTranslations> }) {
  const rated = [
    { key: "environment", val: review.rating_environment },
    { key: "cleanliness", val: review.rating_cleanliness },
    { key: "service", val: review.rating_service },
    { key: "value", val: review.rating_value },
  ].filter((c): c is { key: string; val: number } => c.val != null);
  const wouldReturn = review.would_return ? WOULD_RETURN_CONFIG[review.would_return] : undefined;
  if (rated.length === 0 && !wouldReturn) return null;
  const Icon = wouldReturn?.icon;

  return (
    <>
      <div className="my-3 h-px bg-line" />
      {rated.length > 0 && (
        <div className="space-y-1.5">
          {rated.map((c) => (
            <RatingBar key={c.key} value={c.val} label={t(CATEGORY_I18N[c.key].label)} />
          ))}
        </div>
      )}
      {wouldReturn && Icon && (
        <div className="mt-2 flex items-center justify-between gap-2 text-xs">
          <span className="text-ink-2">{t("wouldReturnDisplay")}</span>
          <span className={`inline-flex items-center gap-1 font-medium ${wouldReturn.color}`}>
            <Icon className="h-3 w-3" />
            {t(wouldReturn.label as "wouldReturnYes")}
          </span>
        </div>
      )}
    </>
  );
}

function ModalReviewCard({ review, locale, t, onPhotoClick }: { review: ReviewWithProvince; locale: string; t: ReturnType<typeof useTranslations>; onPhotoClick: (photos: string[], index: number, name: string) => void }) {
  const tg = useTranslations("gallery");
  return (
    <div className="rounded-[20px] bg-white p-[22px]">
      <ReviewHeader review={review} locale={locale} />

      {/* Comment — full text */}
      {review.comment && (
        <p className="mt-3 text-base leading-relaxed text-pretty text-ink whitespace-pre-wrap">{review.comment}</p>
      )}

      {/* Photos — larger */}
      {review.photos && review.photos.length > 0 && (
        <div className="mt-3 flex gap-2 overflow-x-auto">
          {review.photos.map((url, i) => (
            <button key={i} type="button" onClick={() => onPhotoClick(review.photos!, i, review.guest_name)} className="h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-line transition-transform hover:scale-105 outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2">
              <img src={url} alt={tg("photoAlt", { name: review.guest_name, number: i + 1 })} className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}

      <ReviewExtras review={review} t={t} />
      <ReviewRatings review={review} t={t} />
    </div>
  );
}

export function ReviewsDisplay({
  reviews: initialReviews,
  averageRating,
  totalCount,
  categoryAverages,
  homestayId,
}: ReviewsDisplayProps) {
  const t = useTranslations("reviews");
  const tg = useTranslations("gallery");
  const locale = useLocale();

  const [selectedReview, setSelectedReview] = useState<ReviewWithProvince | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalReviews, setModalReviews] = useState<ReviewWithProvince[]>([]);
  const [modalLoading, setModalLoading] = useState(false);
  const [modalError, setModalError] = useState(false);
  const [modalTotal, setModalTotal] = useState(totalCount);
  const modalOffsetRef = useRef(0);
  const [lightbox, setLightbox] = useState<{ photos: string[]; index: number; name: string } | null>(null);

  // Phone Back closes the top layer (a photo over a review first), not the page (re-critique 2026-12-16).
  useBackToClose(modalOpen, () => setModalOpen(false));
  useBackToClose(selectedReview !== null, () => setSelectedReview(null));
  useBackToClose(lightbox !== null, () => setLightbox(null));

  const openLightbox = useCallback((photos: string[], index: number, name: string) => {
    setLightbox({ photos, index, name });
  }, []);

  // The latest review with words, quoted beside the score: the guest's own words say more than the number.
  const quoted = initialReviews.find((r) => r.comment?.trim());
  const quotedPhotos = quoted?.photos ?? [];
  // The guests' average per category, for the ones any guest rated (owner, 2026-12-21: the card sat half empty).
  const categories = Object.entries(categoryAverages).filter(([key, value]) => value > 0 && CATEGORY_I18N[key]);
  const hasMoreInModal = modalReviews.length < modalTotal;

  const fetchMoreModal = useCallback(async (reset: boolean) => {
    setModalLoading(true);
    setModalError(false);
    const from = reset ? 0 : modalOffsetRef.current;
    try {
      // The server route reads each guest's province; the browser client can't (RLS on bookings).
      const res = await fetch(
        `/api/reviews?homestay_id=${encodeURIComponent(homestayId)}&page=${Math.floor(from / MODAL_PAGE_SIZE) + 1}&limit=${MODAL_PAGE_SIZE}`,
      );
      if (!res.ok) throw new Error(`reviews ${res.status}`);
      const body: { reviews?: ReviewWithProvince[]; totalCount?: number } = await res.json();
      const rows = body.reviews ?? [];
      if (reset) setModalReviews(rows);
      else setModalReviews((prev) => [...prev, ...rows]);
      modalOffsetRef.current = from + rows.length;
      if (typeof body.totalCount === "number") setModalTotal(body.totalCount);
    } catch {
      // Offline or the route failed: keep what the modal already shows and say so, with a retry
      // (it once showed "0 of 10" and a load-more button, and nothing else).
      setModalError(true);
    } finally {
      setModalLoading(false);
    }
  }, [homestayId]);

  const openModal = useCallback(() => {
    setModalOpen(true);
    modalOffsetRef.current = 0;
    fetchMoreModal(true);
  }, [fetchMoreModal]);

  return (
    <>
      {/* "รีวิวจากผู้เข้าพัก" as a card in the row under the houses (redesign 2026-12-20; layout A of the four-card mock,
          owner 2026-12-21): the score, the guests' averages, the latest guest's words, and every review in the dialog.
          The page renders it only with reviews. */}
      <article id="reviews" className="flex scroll-mt-20 flex-col rounded-[14px] bg-white p-5 shadow-soft">
        <h2 className="mb-4 flex items-center gap-2.5 text-base font-bold text-ink">
          <Star aria-hidden className="size-[18px] fill-star text-star" />
          {t("fromGuests")}
        </h2>
        <div className="flex items-center gap-3.5">
          {/* Screen readers hear the score with its scale (re-critique 2026-12-16). */}
          <p aria-hidden="true" className="text-[40px] leading-none font-bold text-pine lining-nums">
            {averageRating.toFixed(1)}
          </p>
          <span className="sr-only">{t("averageOutOf5", { score: averageRating })}</span>
          <div>
            <StarRating rating={averageRating} size={16} />
            <p className="mt-1 text-[13px] whitespace-nowrap text-ink-2">
              {totalCount} {totalCount === 1 ? t("review") : t("reviewPlural")}
            </p>
          </div>
        </div>
        {/* The guests' average per category, one decimal; in the star colour, as filled Pine is the booking action (§9). */}
        {categories.length > 0 && (
          <ul className="mt-4 grid gap-2">
            {categories.map(([key, value]) => {
              const label = t(CATEGORY_I18N[key].label);
              return (
                <li key={key} className="grid grid-cols-[84px_1fr_26px] items-center gap-2.5 text-[13px] text-ink-2">
                  <span className="truncate" title={label}>{label}</span>
                  <span className="h-1.5 overflow-hidden rounded-full bg-star/15">
                    <span className="block h-full rounded-full bg-star" style={{ width: `${(value / 5) * 100}%` }} />
                  </span>
                  <span className="text-right font-semibold text-ink lining-nums">{value.toFixed(1)}</span>
                </li>
              );
            })}
          </ul>
        )}
        {quoted && (
          <figure className="mt-4 rounded-[10px] bg-mist px-4 py-3.5">
            {/* The whole review (photos, ratings) opens from its words. */}
            <button
              type="button"
              onClick={() => setSelectedReview(quoted)}
              className="block w-full rounded-sm text-left text-[15px] leading-[1.55] text-pretty text-ink hover:text-ink-2 outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2"
            >
              <span className="line-clamp-3">
                <q>{quoted.comment}</q>
              </span>
              <span className="sr-only">{t("readMore")}</span>
            </button>
            {/* What the guest saw, one row of four; the viewer holds the rest (owner, 2026-12-22). */}
            {quotedPhotos.length > 0 && (
              <div className="mt-3 grid grid-cols-4 gap-1.5">
                {quotedPhotos.slice(0, 4).map((url, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => openLightbox(quotedPhotos, i, quoted.guest_name)}
                    className="aspect-square overflow-hidden rounded-lg bg-mist-2 outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2"
                  >
                    <img src={url} alt={tg("photoAlt", { name: quoted.guest_name, number: i + 1 })} loading="lazy" className="h-full w-full object-cover" />
                  </button>
                ))}
              </div>
            )}
            <figcaption className="mt-3 flex items-center gap-2.5 text-[13px] text-ink-2">
              <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-full bg-white font-semibold text-ink">
                {getInitials(quoted.guest_name)}
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-ink">{quoted.guest_name}</span>
                {quoted.bookings?.guest_province && <>{getProvinceLabel(quoted.bookings.guest_province, locale)} · </>}
                {/* The Bangkok day of the instant: the UTC day was a day early before 07:00 (critique 2026-12-15). */}
                <span className="whitespace-nowrap">{fmtDateStr(billingTodayStr(new Date(quoted.created_at)), "d MMM yyyy", locale)}</span>
              </span>
            </figcaption>
          </figure>
        )}
        <p className="mt-auto pt-3">
          <button
            type="button"
            onClick={openModal}
            className="inline-flex min-h-11 items-center gap-1 rounded-sm text-sm font-semibold text-pine hover:text-pine-hover outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2"
          >
            {t("seeAllReviews", { count: totalCount })}
            <ArrowRight aria-hidden className="size-4" />
          </button>
        </p>
      </article>

      {/* View All Modal */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="sm:max-w-3xl max-h-[85svh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Star className="h-5 w-5 text-ink-2" />
              {t("viewAllTitle")}
              <span className="text-sm font-normal text-ink-2">
                ({modalTotal} {modalTotal === 1 ? t("review") : t("reviewPlural")})
              </span>
            </DialogTitle>
          </DialogHeader>
          <div className="flex-1 overflow-y-auto pr-1">
            {modalReviews.length === 0 && modalLoading ? (
              <div className="flex items-center justify-center py-16">
                <Loader2 className="h-6 w-6 animate-spin text-ink-3" />
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {modalReviews.map((review) => (
                    <ModalReviewCard key={review.id} review={review} locale={locale} t={t} onPhotoClick={openLightbox} />
                  ))}
                </div>
                <div className="flex flex-col items-center gap-2 pt-4">
                  {modalError ? (
                    <>
                      <p role="alert" className="text-sm text-ink">{t("loadError")}</p>
                      <Button variant="outline" className={MODAL_BUTTON} onClick={() => fetchMoreModal(modalOffsetRef.current === 0)}>
                        {t("retry")}
                      </Button>
                    </>
                  ) : (
                    <p className="text-xs text-ink-2">
                      {t("showingCount", { count: modalReviews.length, total: modalTotal })}
                    </p>
                  )}
                  {!modalError && hasMoreInModal && (
                    <Button variant="outline" className={MODAL_BUTTON} disabled={modalLoading} onClick={() => fetchMoreModal(false)}>
                      {modalLoading ? (
                        <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{t("loadingMore")}</>
                      ) : (
                        t("loadMore")
                      )}
                    </Button>
                  )}
                </div>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Read More — single review detail */}
      <Dialog open={!!selectedReview} onOpenChange={(o) => { if (!o) setSelectedReview(null); }}>
        {/* svh scroll cap: a long review with photos ran past the bottom of a phone screen. */}
        <DialogContent className="sm:max-w-md max-h-[85svh] overflow-y-auto" aria-describedby={undefined}>
          <DialogTitle className="sr-only">{selectedReview?.guest_name}</DialogTitle>
          {selectedReview && (
            <ModalReviewCard review={selectedReview} locale={locale} t={t} onPhotoClick={openLightbox} />
          )}
        </DialogContent>
      </Dialog>

      {/* Photo Lightbox */}
      {lightbox && (
        <PhotoLightbox
          photos={lightbox.photos}
          index={lightbox.index}
          name={lightbox.name}
          onClose={() => setLightbox(null)}
        />
      )}
    </>
  );
}
