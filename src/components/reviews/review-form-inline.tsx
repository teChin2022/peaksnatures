"use client";

import { useState, useCallback, useRef } from "react";
import { Check, Star, ImagePlus, X, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { TOOL_CARD, TOOL_INPUT, TOOL_PRIMARY, TOOL_RING, TOOL_TEXTAREA } from "@/components/booking/tool-classes";
import { createClient } from "@/lib/supabase/client";
import { compressImage } from "@/lib/compress-image";
import {
  IMPRESSION_TAGS,
  RATING_CATEGORIES,
  WOULD_RETURN_OPTIONS,
  MAX_REVIEW_PHOTOS,
} from "@/lib/review-constants";

const TAG_I18N_MAP: Record<string, string> = {
  scenic_view: "tagScenicView",
  fresh_air: "tagFreshAir",
  peaceful: "tagPeaceful",
  delicious_food: "tagDeliciousFood",
  very_clean: "tagVeryClean",
  friendly: "tagFriendly",
  close_to_nature: "tagCloseToNature",
  good_value: "tagGoodValue",
  family_friendly: "tagFamilyFriendly",
  romantic: "tagRomantic",
  good_wifi: "tagGoodWifi",
};

const CATEGORY_I18N_MAP: Record<string, { label: string; sub: string }> = {
  environment: { label: "categoryEnvironment", sub: "categoryEnvironmentSub" },
  cleanliness: { label: "categoryCleanliness", sub: "categoryCleanlinessSub" },
  service: { label: "categoryService", sub: "categoryServiceSub" },
  value: { label: "categoryValue", sub: "categoryValueSub" },
};

const WOULD_RETURN_I18N: Record<string, string> = {
  yes: "wouldReturnYes",
  maybe: "wouldReturnMaybe",
  no: "wouldReturnNo",
};

const LABEL = "text-[15px] font-semibold text-ink";
const HINT = "text-[13px] text-ink-2";

function InteractiveStars({
  label,
  value,
  hover,
  onSelect,
  onHover,
  onLeave,
  large = false,
}: {
  /** What is being rated, for a screen reader. */
  label: string;
  value: number;
  hover: number;
  onSelect: (v: number) => void;
  onHover: (v: number) => void;
  onLeave: () => void;
  large?: boolean;
}) {
  const t = useTranslations("reviews");
  return (
    <div role="group" aria-label={label} className="flex">
      {[1, 2, 3, 4, 5].map((star) => (
        <button
          key={star}
          type="button"
          className={`inline-flex size-11 cursor-pointer items-center justify-center rounded-full ${TOOL_RING}`}
          onClick={() => onSelect(star)}
          aria-label={t("starLabel", { count: star })}
          aria-pressed={star === value}
          onMouseEnter={() => onHover(star)}
          onMouseLeave={onLeave}
        >
          <Star aria-hidden className={`${large ? "size-8" : "size-6"} ${star <= (hover || value) ? "fill-star text-star" : "text-line-strong"}`} />
        </button>
      ))}
    </div>
  );
}

interface ReviewFormInlineProps {
  bookingId: string;
  guestEmail: string;
  homestayId: string;
  onSuccess: () => void;
}

export function ReviewFormInline({
  bookingId,
  guestEmail,
  homestayId,
  onSuccess,
}: ReviewFormInlineProps) {
  const t = useTranslations("reviews");
  const tc = useTranslations("common");

  const [overallRating, setOverallRating] = useState(0);
  const [overallHover, setOverallHover] = useState(0);
  const [categoryRatings, setCategoryRatings] = useState<Record<string, number>>({
    environment: 0, cleanliness: 0, service: 0, value: 0,
  });
  const [categoryHovers, setCategoryHovers] = useState<Record<string, number>>({
    environment: 0, cleanliness: 0, service: 0, value: 0,
  });
  const [comment, setComment] = useState("");
  const [photos, setPhotos] = useState<{ file: File; preview: string }[]>([]);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [wouldReturn, setWouldReturn] = useState<string | null>(null);
  const [stayHighlight, setStayHighlight] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [uploadingPhotos, setUploadingPhotos] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handlePhotoSelect = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    const remaining = MAX_REVIEW_PHOTOS - photos.length;
    const toAdd = files.slice(0, remaining);
    const newPhotos = await Promise.all(
      toAdd.map(async (file) => {
        const compressed = await compressImage(file, { maxDimension: 1920 });
        return { file: compressed, preview: URL.createObjectURL(compressed) };
      })
    );
    setPhotos((prev) => [...prev, ...newPhotos]);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }, [photos.length]);

  const removePhoto = useCallback((index: number) => {
    setPhotos((prev) => {
      URL.revokeObjectURL(prev[index].preview);
      return prev.filter((_, i) => i !== index);
    });
  }, []);

  const toggleTag = useCallback((tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  }, []);

  const isValid =
    overallRating > 0 &&
    Object.values(categoryRatings).every((v) => v > 0) &&
    comment.trim().length > 0;

  const handleSubmit = async () => {
    if (!isValid || submitting) return;
    setSubmitting(true);
    try {
      let photoUrls: string[] = [];
      if (photos.length > 0) {
        setUploadingPhotos(true);
        const supabase = createClient();
        photoUrls = await Promise.all(
          photos.map(async (photo) => {
            const ts = Date.now();
            const rand = Math.random().toString(36).slice(2, 8);
            const path = `reviews/${homestayId}/${ts}-${rand}.webp`;
            await supabase.storage.from("review-photos").upload(path, photo.file, { contentType: "image/webp" });
            const { data: { publicUrl } } = supabase.storage.from("review-photos").getPublicUrl(path);
            return publicUrl;
          })
        );
        setUploadingPhotos(false);
      }

      const res = await fetch("/api/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          booking_id: bookingId,
          guest_email: guestEmail,
          rating: overallRating,
          rating_environment: categoryRatings.environment,
          rating_cleanliness: categoryRatings.cleanliness,
          rating_service: categoryRatings.service,
          rating_value: categoryRatings.value,
          comment: comment.trim(),
          photos: photoUrls,
          impression_tags: selectedTags,
          would_return: wouldReturn,
          stay_highlight: stayHighlight.trim() || null,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        if (data.error === "ALREADY_REVIEWED") toast.error(t("errorAlreadyReviewed"));
        else if (data.error === "BOOKING_NOT_COMPLETED") toast.error(t("errorBookingNotCompleted"));
        else toast.error(t("errorSubmit"));
        return;
      }

      toast.success(t("reviewSubmitted"));
      onSuccess();
    } catch {
      toast.error(t("errorSubmit"));
    } finally {
      setSubmitting(false);
      setUploadingPhotos(false);
    }
  };

  return (
    <section className={`${TOOL_CARD} space-y-6`}>
      <div>
        <p className={LABEL}>{t("ratingLabel")}</p>
        {/* Pulled left by the first star's empty tap area, so the stars line up with the label. */}
        <div className="mt-1 -ml-1.5">
          <InteractiveStars label={t("ratingLabel")} value={overallRating} hover={overallHover} onSelect={setOverallRating} onHover={setOverallHover} onLeave={() => setOverallHover(0)} large />
        </div>
        {overallRating === 0 && <p className={HINT}>{t("tapToRate")}</p>}
      </div>

      <div className="grid gap-x-8 border-t border-line pt-4 md:grid-cols-2">
        {RATING_CATEGORIES.map((cat) => {
          const label = t(CATEGORY_I18N_MAP[cat.key].label);
          return (
            <div key={cat.key} className="flex flex-wrap items-center justify-between">
              <span className="text-[15px] text-ink">{label}</span>
              <InteractiveStars
                label={label}
                value={categoryRatings[cat.key]}
                hover={categoryHovers[cat.key]}
                onSelect={(v) => setCategoryRatings((prev) => ({ ...prev, [cat.key]: v }))}
                onHover={(v) => setCategoryHovers((prev) => ({ ...prev, [cat.key]: v }))}
                onLeave={() => setCategoryHovers((prev) => ({ ...prev, [cat.key]: 0 }))}
              />
            </div>
          );
        })}
      </div>

      <label className="block">
        <span className={`block ${LABEL}`}>{t("commentLabel")}</span>
        <textarea
          placeholder={t("commentPlaceholder")}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          rows={3}
          maxLength={1000}
          className={`${TOOL_TEXTAREA} mt-2 block`}
        />
      </label>

      <div>
        <p className={LABEL}>{t("photosLabel")}</p>
        <p className={HINT}>{t("photosHint")}</p>
        <div className="mt-2 flex flex-wrap gap-2.5">
          {photos.map((photo, i) => (
            <div key={i} className="relative size-20 overflow-hidden rounded-xl">
              <img src={photo.preview} alt="" aria-hidden="true" className="size-full object-cover" />
              {/* A 44px tap area around the 24px badge. */}
              <button type="button" aria-label={tc("removeImage")} onClick={() => removePhoto(i)} className="group absolute top-0 right-0 flex size-11 cursor-pointer items-start justify-end p-1 outline-none">
                <span className="flex size-6 items-center justify-center rounded-full bg-ink/70 text-white transition-colors group-hover:bg-ink group-focus-visible:ring-2 group-focus-visible:ring-white">
                  <X aria-hidden className="size-3.5" />
                </span>
              </button>
            </div>
          ))}
          {photos.length < MAX_REVIEW_PHOTOS && (
            <button
              type="button"
              aria-label={t("addPhoto")}
              onClick={() => fileInputRef.current?.click()}
              className={`flex size-20 cursor-pointer items-center justify-center rounded-xl border-[1.5px] border-dashed border-line-strong bg-mist text-pine transition-colors hover:bg-mist-2 ${TOOL_RING}`}
            >
              <ImagePlus aria-hidden className="size-6" />
            </button>
          )}
        </div>
        <input ref={fileInputRef} type="file" accept="image/*" multiple className="hidden" onChange={handlePhotoSelect} />
      </div>

      <div>
        <p className={LABEL}>{t("impressionTagsLabel")}</p>
        <p className={HINT}>{t("impressionTagsHint")}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {IMPRESSION_TAGS.map((tag) => {
            const selected = selectedTags.includes(tag);
            return (
              <button
                key={tag}
                type="button"
                aria-pressed={selected}
                onClick={() => toggleTag(tag)}
                className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full px-4 text-sm font-medium transition-colors ${selected ? "bg-pine text-white hover:bg-pine-hover" : "bg-mist-2 text-ink hover:bg-line"} ${TOOL_RING}`}
              >
                {selected && <Check aria-hidden className="size-4" />}
                {t(TAG_I18N_MAP[tag])}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <p className={LABEL}>{t("wouldReturnLabel")}</p>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {WOULD_RETURN_OPTIONS.map((option) => {
            const selected = wouldReturn === option;
            return (
              <button
                key={option}
                type="button"
                aria-pressed={selected}
                onClick={() => setWouldReturn(selected ? null : option)}
                className={`min-h-12 cursor-pointer rounded-xl border px-2 text-[15px] font-semibold transition-colors ${selected ? "border-pine bg-pine-mist text-pine" : "border-line-strong bg-white text-ink hover:bg-mist"} ${TOOL_RING}`}
              >
                {t(WOULD_RETURN_I18N[option])}
              </button>
            );
          })}
        </div>
      </div>

      <label className="block">
        <span className={`block ${LABEL}`}>{t("stayHighlightLabel")}</span>
        <input
          placeholder={t("stayHighlightPlaceholder")}
          value={stayHighlight}
          onChange={(e) => setStayHighlight(e.target.value)}
          maxLength={200}
          className={`${TOOL_INPUT} mt-2 px-3.5`}
        />
      </label>

      <button type="button" className={TOOL_PRIMARY} disabled={!isValid || submitting} onClick={handleSubmit}>
        {submitting ? (
          <>
            <Loader2 aria-hidden className="size-[18px] shrink-0 animate-spin" />
            {uploadingPhotos ? t("photosLabel") : t("submitting")}
          </>
        ) : (
          t("submitReview")
        )}
      </button>
    </section>
  );
}
