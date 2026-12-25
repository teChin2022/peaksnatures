"use client";

import { useState, useRef } from "react";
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
const thumbScroll = (): ScrollBehavior =>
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
  /** mosaic: the lg+ grid under the title. carousel: the phone and tablet opening photo. thumbs: the three after it. */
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
  // Phone Back closes the viewer, not the page (re-critique 2026-12-16).
  useBackToClose(viewerIndex !== null, () => setViewerIndex(null));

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
  const step = (dir: 1 | -1) => {
    const el = trackRef.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth, behavior: thumbScroll() });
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
    // The carousel above opens on the first photo, so the row starts at the second; fewer than three would leave a gap.
    if (images.length < 4) return null;
    const left = images.length - 4;
    return (
      <div className={`grid grid-cols-3 gap-2 ${className}`}>
        {images.slice(1, 4).map((img, i) => (
          <button
            key={i}
            type="button"
            onClick={() => setViewerIndex(i + 1)}
            className="relative aspect-[3/2] overflow-hidden rounded-[10px] bg-mist-2 outline-none focus-visible:shadow-[inset_0_0_0_3px_var(--color-pine),inset_0_0_0_6px_white]"
          >
            <Image src={img} alt={photoAlt(i + 1)} fill sizes="33vw" placeholder="blur" blurDataURL={BLUR_DATA_URL} className="object-cover" />
            {i === 2 && left > 0 && (
              <span className="absolute inset-0 flex items-center justify-center bg-black/60 text-[15px] font-bold min-[360px]:text-[17px] text-white lining-nums">
                +{tl("photoCount", { count: left })}
              </span>
            )}
          </button>
        ))}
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

const VIEWER_BUTTON = "size-12 rounded-full text-white hover:bg-white/24 hover:text-white";

/**
 * The full-screen photo viewer: the gallery's, and a house's own photos on the landing and /book. Nothing sits on the
 * photo (mock photo-thumbs.html, owner 2026-12-25): the thumbnails are a strip under it, and the arrows are beside it
 * from sm, below it on phones. Phone Back is the caller's job (`useBackToClose`): on /book, closing would go through
 * booking-section's own Back guard and ask the guest to leave.
 */
export function PhotoViewer({ images, index, onIndexChange, title, description, photoAlt }: PhotoViewerProps) {
  const tr = useTranslations("rooms");
  const tc = useTranslations("common");

  const close = () => onIndexChange(null);
  const prev = () => index !== null && onIndexChange(index > 0 ? index - 1 : images.length - 1);
  const next = () => index !== null && onIndexChange(index < images.length - 1 ? index + 1 : 0);

  // The photo's area only: a swipe along the strip scrolls the strip.
  const [stageEl, setStageEl] = useState<HTMLDivElement | null>(null);
  useSwipe(stageEl, { onSwipeLeft: next, onSwipeRight: prev });

  // A Radix dialog: focus, Escape, scroll lock and stacking come with it.
  return (
    <Dialog open={index !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent
        showCloseButton={false}
        overlayClassName="bg-pine-deep"
        className="inset-0 top-0 left-0 flex h-full w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-0 bg-transparent p-0 pt-[60px] text-white shadow-none sm:max-w-none sm:pt-16"
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") prev();
          if (e.key === "ArrowRight") next();
        }}
      >
        <DialogTitle className="sr-only">{title}</DialogTitle>
        <DialogDescription className="sr-only">{description}</DialogDescription>
        {index !== null && (
          <>
            <Button variant="ghost" size="icon" aria-label={tc("close")} className={`absolute top-1.5 right-1.5 sm:top-2 sm:right-4 ${VIEWER_BUTTON}`} onClick={close}>
              <X className="size-6" />
            </Button>

            <div className="relative flex min-h-0 flex-1 flex-col">
              <div
                ref={setStageEl}
                onClick={(e) => {
                  if (e.target === e.currentTarget) close();
                }}
                className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] place-items-center sm:px-24 [@media(max-height:480px)]:pb-4"
              >
                <Image
                  key={images[index]}
                  src={images[index]}
                  alt={photoAlt(index)}
                  width={1920}
                  height={1080}
                  sizes="100vw"
                  priority
                  className="h-auto max-h-full w-auto max-w-full sm:rounded-[14px]"
                />
              </div>
              {images.length > 1 && (
                <div className="flex h-16 shrink-0 items-center justify-center gap-5 sm:contents">
                  <Button variant="ghost" size="icon" aria-label={tr("prevPhoto")} className={`bg-white/12 sm:absolute sm:top-1/2 sm:left-6 sm:-translate-y-1/2 ${VIEWER_BUTTON}`} onClick={prev}>
                    <ChevronLeft className="size-6" />
                  </Button>
                  <span className="min-w-16 text-center text-[15px] font-semibold tabular-nums lining-nums sm:absolute sm:-top-16 sm:left-6 sm:min-w-0 sm:leading-[64px]">
                    {index + 1} / {images.length}
                  </span>
                  <Button variant="ghost" size="icon" aria-label={tr("nextPhoto")} className={`bg-white/12 sm:absolute sm:top-1/2 sm:right-6 sm:-translate-y-1/2 ${VIEWER_BUTTON}`} onClick={next}>
                    <ChevronRight className="size-6" />
                  </Button>
                </div>
              )}
            </div>

            {/* A phone on its side has no height to spare: the photo takes it. */}
            {images.length > 1 && (
              <div className="flex shrink-0 gap-2.5 overflow-x-auto px-4 pt-1.5 pb-8 [scrollbar-width:none] sm:px-6 sm:py-5 [@media(max-height:480px)]:hidden [&::-webkit-scrollbar]:hidden">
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
                    // The frame and opacity ease between thumbnails as the photo changes; reduced motion swaps them instantly.
                    className={`relative h-[60px] w-20 shrink-0 overflow-hidden rounded-[10px] outline-none transition-[opacity,box-shadow] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] first:ml-auto last:mr-auto motion-reduce:transition-none sm:h-[72px] sm:w-24 ${
                      i === index
                        ? "ring-3 ring-white ring-offset-2 ring-offset-pine-deep"
                        : "opacity-60 hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-white"
                    }`}
                  >
                    <Image src={img} alt="" fill sizes="96px" className="object-cover" />
                  </button>
                ))}
              </div>
            )}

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
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
