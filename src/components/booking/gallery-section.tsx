"use client";

import { useState, useCallback, useRef } from "react";
import { useSwipe } from "@/hooks/use-swipe";
import { useBackToClose } from "@/hooks/use-back-to-close";
import Image from "next/image";
import { BadgeCheck, ChevronLeft, ChevronRight, Images, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

// A flat Mist 2 frame while a photo loads.
const BLUR_DATA_URL =
  "data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMTIwMCIgaGVpZ2h0PSI4MDAiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PHJlY3Qgd2lkdGg9IjEwMCUiIGhlaWdodD0iMTAwJSIgZmlsbD0iI0U5RUNFNyIvPjwvc3ZnPg==";

/** Glide the strip to the new thumbnail, unless the visitor asked for less motion. */
export const thumbScroll = (): ScrollBehavior =>
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";

/** The desktop grid shows five photos, the phone carousel five slides; "see all" opens every photo. */
const MAX_TILES = 5;
// lg+: the first photo takes the left half over both rows, the rest fill the right (redesign 2026-12-20).
// Whole class names by photo count, so Tailwind generates every span.
const MOSAIC_SPANS: Record<number, string[]> = {
  1: ["col-span-3 row-span-2"],
  2: ["col-span-2 row-span-2", "row-span-2"],
  3: ["col-span-1 row-span-2", "col-span-2", "col-span-2"],
  4: ["row-span-2", "col-span-2", "", ""],
  5: ["row-span-2", "", "", "", ""],
};

interface LandingGalleryProps {
  images: string[];
  name: string;
  /** mosaic: the lg+ grid under the title. carousel: the phone and tablet opening photo. thumbs: the phone strip. */
  part: "mosaic" | "carousel" | "thumbs";
  /** Carousel only: the host is verified, so the badge sits on the photo. */
  verified?: boolean;
  className?: string;
}

/**
 * The landing's photos (redesign 2026-12-20). Each part has its own viewer; only one part shows at a width.
 * The first photo is the page's largest paint on every width, so it loads first in both the grid and the carousel
 * (one file: image optimization is off, so both ask for the same URL).
 */
export function LandingGallery({ images, name, part, verified = false, className = "" }: LandingGalleryProps) {
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [slide, setSlide] = useState(0);
  const trackRef = useRef<HTMLDivElement>(null);
  const t = useTranslations("gallery");
  const tr = useTranslations("rooms");
  const tl = useTranslations("landing");
  const th = useTranslations("hostCard");

  if (!images.length) return null;
  const photoAlt = (i: number) => t("photoAlt", { name, number: i + 1 });
  const viewer = (
    <PhotoViewer
      images={images}
      index={viewerIndex}
      onIndexChange={setViewerIndex}
      title={t("title")}
      description={name}
      photoAlt={photoAlt}
    />
  );
  // Scrolls the track by one page: a slide in the carousel, a third of the strip.
  const step = (dir: 1 | -1) => {
    const el = trackRef.current;
    if (el) el.scrollBy({ left: dir * (part === "thumbs" ? el.clientWidth / 3 : el.clientWidth), behavior: thumbScroll() });
  };
  const roundButton =
    "absolute flex size-11 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-white";

  if (part === "mosaic") {
    const shown = images.slice(0, MAX_TILES);
    return (
      <div className={`relative grid-cols-[2fr_1fr_1fr] grid-rows-[150px_150px] gap-1.5 overflow-hidden rounded-[14px] shadow-soft ring-3 ring-white ${className}`}>
        {shown.map((img, i) => (
          <button
            key={i}
            type="button"
            onClick={() => setViewerIndex(i)}
            className={`group relative overflow-hidden bg-mist-2 outline-none focus-visible:z-10 focus-visible:shadow-[inset_0_0_0_3px_var(--color-pine),inset_0_0_0_6px_white] ${MOSAIC_SPANS[shown.length][i]}`}
          >
            <Image
              src={img}
              alt={photoAlt(i)}
              fill
              sizes={i === 0 ? "40vw" : "20vw"}
              priority={i === 0}
              placeholder="blur"
              blurDataURL={BLUR_DATA_URL}
              className="object-cover transition-transform duration-700 ease-[cubic-bezier(0.23,1,0.32,1)] group-hover:scale-[1.03] motion-reduce:transition-none"
            />
          </button>
        ))}
        {images.length > 1 && (
          <button
            type="button"
            onClick={() => setViewerIndex(0)}
            className="absolute right-3 bottom-3 inline-flex min-h-10 items-center gap-1.5 rounded-full bg-white px-4 text-sm font-semibold text-ink shadow-soft outline-none hover:bg-mist focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2"
          >
            {t("showAllCount", { count: images.length })}
            <ChevronRight aria-hidden className="size-4" />
          </button>
        )}
        {viewer}
      </div>
    );
  }

  if (part === "thumbs") {
    if (images.length < 2) return null;
    return (
      <div className={`relative ${className}`}>
        <div ref={trackRef} className="flex snap-x snap-mandatory gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {images.map((img, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setViewerIndex(i)}
              className="relative aspect-[3/2] w-[calc((100%-16px)/3)] shrink-0 snap-start overflow-hidden rounded-[10px] bg-mist-2 outline-none focus-visible:shadow-[inset_0_0_0_3px_var(--color-pine),inset_0_0_0_6px_white]"
            >
              <Image src={img} alt={photoAlt(i)} fill sizes="33vw" placeholder="blur" blurDataURL={BLUR_DATA_URL} className="object-cover" />
            </button>
          ))}
        </div>
        {images.length > 3 && (
          <button type="button" aria-label={tr("nextPhoto")} onClick={() => step(1)} className={`${roundButton} top-1/2 right-2 -translate-y-1/2 bg-black/60 text-white`}>
            <ChevronRight aria-hidden className="size-5" />
          </button>
        )}
        {viewer}
      </div>
    );
  }

  const slides = images.slice(0, MAX_TILES);
  return (
    <div className={`relative bg-pine-deep ${className}`}>
      <div
        ref={trackRef}
        onScroll={(e) => setSlide(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}
        className="flex aspect-[16/10] snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] md:aspect-auto md:h-[400px] [&::-webkit-scrollbar]:hidden"
      >
        {slides.map((img, i) => (
          <button
            key={i}
            type="button"
            onClick={() => setViewerIndex(i)}
            className="relative h-full w-full shrink-0 snap-start outline-none focus-visible:shadow-[inset_0_0_0_3px_white]"
          >
            <Image src={img} alt={photoAlt(i)} fill sizes="100vw" priority={i === 0} className="object-cover" />
          </button>
        ))}
      </div>
      {/* Under the fixed header's 68px; both read on any photo. */}
      {verified && (
        <span className="absolute top-[76px] left-4 inline-flex items-center gap-1.5 rounded-full bg-white/95 py-1.5 pr-3 pl-2 text-[13px] font-semibold text-pine">
          <BadgeCheck aria-hidden className="size-[18px]" />
          {th("verifiedHost")}
        </span>
      )}
      <button
        type="button"
        onClick={() => setViewerIndex(0)}
        className="absolute top-[76px] right-4 inline-flex min-h-9 items-center gap-1.5 rounded-full bg-black/60 px-3 text-sm font-semibold text-white outline-none focus-visible:ring-2 focus-visible:ring-white"
      >
        <Images aria-hidden className="size-[18px]" />
        {tl("photoCount", { count: images.length })}
      </button>
      {slides.length > 1 && (
        <>
          <button type="button" aria-label={tr("prevPhoto")} onClick={() => step(-1)} className={`${roundButton} bottom-2.5 left-3 bg-white/90 text-ink shadow-md`}>
            <ChevronLeft aria-hidden className="size-5" />
          </button>
          <button type="button" aria-label={tr("nextPhoto")} onClick={() => step(1)} className={`${roundButton} right-3 bottom-2.5 bg-white/90 text-ink shadow-md`}>
            <ChevronRight aria-hidden className="size-5" />
          </button>
          {/* Where the guest is in the slides; the arrows and the viewer's count say it to screen readers. */}
          <div aria-hidden className="absolute bottom-7 left-1/2 flex -translate-x-1/2 gap-1.5">
            {slides.map((_, i) => (
              <span key={i} className={`h-[7px] rounded-full transition-[width] motion-reduce:transition-none ${i === slide ? "w-[18px] bg-white" : "w-[7px] bg-white/60"}`} />
            ))}
          </div>
        </>
      )}
      {viewer}
    </div>
  );
}

interface PhotoViewerProps {
  images: string[];
  /** The photo shown, or null while closed. */
  index: number | null;
  onIndexChange: (index: number | null) => void;
  title: string;
  description: string;
  photoAlt: (index: number) => string;
}

/** The full-screen photo viewer: the gallery's, and a house's own photos on the landing. */
export function PhotoViewer({ images, index, onIndexChange, title, description, photoAlt }: PhotoViewerProps) {
  const tr = useTranslations("rooms");
  const tc = useTranslations("common");

  const close = useCallback(() => onIndexChange(null), [onIndexChange]);
  // Phone Back closes the viewer, not the page (re-critique 2026-12-16).
  useBackToClose(index !== null, close);
  const prev = useCallback(
    () => index !== null && onIndexChange(index > 0 ? index - 1 : images.length - 1),
    [index, images.length, onIndexChange]
  );
  const next = useCallback(
    () => index !== null && onIndexChange(index < images.length - 1 ? index + 1 : 0),
    [index, images.length, onIndexChange]
  );

  const [viewerEl, setViewerEl] = useState<HTMLDivElement | null>(null);
  useSwipe(viewerEl, { onSwipeLeft: next, onSwipeRight: prev });

  // A Radix dialog: focus, Escape, scroll lock and stacking come with it.
  return (
    <Dialog open={index !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent
        ref={setViewerEl}
        showCloseButton={false}
        overlayClassName="bg-black/60 backdrop-blur-2xl"
        className="inset-0 top-0 left-0 flex h-full w-full max-w-none translate-x-0 translate-y-0 items-center justify-center rounded-none border-0 bg-transparent p-4 shadow-none sm:max-w-none"
        onClick={(e) => {
          if (e.target === e.currentTarget) close();
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") prev();
          if (e.key === "ArrowRight") next();
        }}
      >
        <DialogTitle className="sr-only">{title}</DialogTitle>
        <DialogDescription className="sr-only">{description}</DialogDescription>
        {index !== null && (
          <>
            <Button
              variant="ghost"
              size="icon"
              aria-label={tc("close")}
              className="absolute right-4 top-4 z-10 size-11 rounded-full text-white hover:bg-white/20"
              onClick={close}
            >
              <X className="h-6 w-6" />
            </Button>

            <Button
              variant="ghost"
              size="icon"
              aria-label={tr("prevPhoto")}
              className="absolute left-2 z-10 size-12 rounded-full bg-white/20 text-white hover:bg-white/30 sm:left-4"
              onClick={prev}
            >
              <ChevronLeft className="h-8 w-8" />
            </Button>

            <div className="relative flex max-h-[80svh] max-w-[90vw] overflow-hidden rounded-2xl">
              <Image
                key={images[index]}
                src={images[index]}
                alt={photoAlt(index)}
                width={1920}
                height={1080}
                sizes="90vw"
                priority
                className="max-h-[80svh] max-w-full h-auto w-auto"
              />
              {images.length > 1 && (
                <div className="absolute inset-x-0 bottom-0 flex gap-2 overflow-x-auto p-3 [scrollbar-width:none]">
                  {images.map((img, i) => (
                    <button
                      key={i}
                      type="button"
                      aria-label={photoAlt(i)}
                      aria-current={i === index}
                      onClick={() => onIndexChange(i)}
                      ref={(el) => {
                        if (i === index)
                          el?.scrollIntoView?.({ inline: "center", block: "nearest", behavior: thumbScroll() });
                      }}
                      // The ring, opacity and size ease between thumbnails as the photo changes; reduced motion swaps them instantly.
                      className={`relative h-12 w-16 shrink-0 overflow-hidden rounded-md outline-none ring-2 transition-[opacity,transform,box-shadow] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] focus-visible:ring-white motion-reduce:transition-none sm:h-14 sm:w-20 ${
                        i === index ? "scale-100 ring-white" : "scale-90 opacity-70 ring-transparent hover:opacity-100"
                      }`}
                    >
                      <Image src={img} alt="" fill sizes="80px" className="object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Preload adjacent images */}
            {images.length > 1 && (
              <div className="hidden">
                {index > 0 && (
                  <Image src={images[index - 1]} alt="" width={32} height={32} />
                )}
                {index < images.length - 1 && (
                  <Image src={images[index + 1]} alt="" width={32} height={32} />
                )}
              </div>
            )}

            <Button
              variant="ghost"
              size="icon"
              aria-label={tr("nextPhoto")}
              className="absolute right-2 z-10 size-12 rounded-full bg-white/20 text-white hover:bg-white/30 sm:right-4"
              onClick={next}
            >
              <ChevronRight className="h-8 w-8" />
            </Button>

            <div className="absolute bottom-4 text-sm font-medium text-white/80">
              {index + 1} / {images.length}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
