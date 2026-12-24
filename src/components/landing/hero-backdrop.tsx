import Image from "next/image";

/** The mountain photo and its scrims behind the white words on `/` and `/about`; the parent is `relative overflow-hidden`. */
export function HeroBackdrop({ alt }: { alt: string }) {
  return (
    <>
      <div className="absolute inset-0">
        {/* images.unoptimized (settled) means no generated srcSet, so phones get their own file: the
            portrait crop object-cover shows there, 800×1200 and 179 KB instead of 1920px and 527 KB.
            Eager + high priority instead of `priority`, whose preload would fetch the big file on phones too.
            Sea of fog at sunrise, the owner's pick from the comp's mock (2026-12-19); the portrait is cut at the
            same 60% framing. shortcut: both files are cut from this one photo; re-cut the portrait if it changes. */}
        {/* Positioned, so the fill image's parent check passes (Next warns on a static parent). */}
        <picture className="absolute inset-0">
          <source media="(max-width: 767px)" srcSet="/hero-mountain-portrait.jpg" />
          <Image
            src="/hero-mountain.jpg"
            alt={alt}
            fill
            loading="eager"
            fetchPriority="high"
            className="object-cover object-[60%_40%]"
          />
        </picture>
      </div>
      {/* Photo Scrim Rule, where the words are: phones flat black/55 (4.75:1 for white over a white patch); from md the
          copy sits in the left 65%, which keeps black/55 or more, and the photo clears to the right as in the owner's
          comp. A top band keeps the transparent header's white links readable over a bright sky. */}
      <div className="absolute inset-0 bg-black/55 md:bg-transparent md:bg-linear-to-r md:from-black/60 md:via-black/55 md:via-65% md:to-black/15" />
      <div className="absolute inset-x-0 top-0 hidden h-32 bg-linear-to-b from-black/45 to-transparent md:block" />
    </>
  );
}
