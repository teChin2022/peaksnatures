"use client";

import { useCallback, useState } from "react";
import Image from "next/image";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Dialog as DialogPrimitive } from "radix-ui";
import { Button } from "@/components/ui/button";
import { Dialog, DialogPortal } from "@/components/ui/dialog";
import { thumbScroll } from "@/components/booking/gallery-section";
import { useSwipe } from "@/hooks/use-swipe";

/** A house's photos full screen, opened from its details dialog on /book. */
export function RoomLightbox({ images, name, startIndex, onClose }: { images: string[]; name: string; startIndex: number; onClose: () => void }) {
  const t = useTranslations("rooms");
  const tc = useTranslations("common");
  const tg = useTranslations("gallery");
  const [index, setIndex] = useState(startIndex);
  const [containerEl, setContainerEl] = useState<HTMLDivElement | null>(null);
  const prevImage = useCallback(() => setIndex((i) => (i > 0 ? i - 1 : images.length - 1)), [images.length]);
  const nextImage = useCallback(() => setIndex((i) => (i < images.length - 1 ? i + 1 : 0)), [images.length]);
  useSwipe(containerEl, { onSwipeLeft: nextImage, onSwipeRight: prevImage });

  // A Radix dialog (B20): Esc closes it, focus stays inside, and it has a name.
  // The primitive Content, not DialogContent, keeps the full-screen look.
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogPortal>
    <DialogPrimitive.Content aria-describedby={undefined} ref={setContainerEl} className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-2xl p-4 outline-none" style={{ touchAction: "none" }}>
      <DialogPrimitive.Title className="sr-only">{name}</DialogPrimitive.Title>
      <Button
        variant="ghost"
        size="icon"
        className="absolute right-4 top-4 z-10 text-white hover:bg-white/20"
        aria-label={tc("close")} onClick={onClose}
      >
        <X className="h-6 w-6" />
      </Button>

      <Button
        variant="ghost"
        size="icon"
        className="absolute left-4 z-10 text-white hover:bg-white/20"
        aria-label={t("prevPhoto")} onClick={prevImage}
      >
        <ChevronLeft className="h-8 w-8" />
      </Button>

      <div className="flex h-[85vh] w-[90vw] max-w-5xl items-center justify-center">
        <div className="relative flex max-h-[85vh] max-w-full overflow-hidden rounded-2xl">
          <Image
            key={images[index]}
            src={images[index]}
            alt={tg("photoAlt", { name, number: index + 1 })}
            width={1920}
            height={1080}
            sizes="90vw"
            priority
            className="max-h-[85vh] max-w-full h-auto w-auto"
          />
          {/* Thumbnail strip, same as the landing gallery's viewer. */}
          {images.length > 1 && (
            <div className="absolute inset-x-0 bottom-0 flex gap-2 overflow-x-auto p-3 [scrollbar-width:none]">
              {images.map((img, i) => (
                <button
                  key={i}
                  type="button"
                  aria-label={t("goToPhoto", { number: i + 1 })}
                  aria-current={i === index}
                  onClick={() => setIndex(i)}
                  ref={(el) => {
                    if (i === index) el?.scrollIntoView?.({ inline: "center", block: "nearest", behavior: thumbScroll() });
                  }}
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
        className="absolute right-4 text-white hover:bg-white/20"
        aria-label={t("nextPhoto")} onClick={nextImage}
      >
        <ChevronRight className="h-8 w-8" />
      </Button>

      <div className="absolute bottom-6 text-sm text-white/70">
        {index + 1} / {images.length}
      </div>
    </DialogPrimitive.Content>
    </DialogPortal>
    </Dialog>
  );
}
