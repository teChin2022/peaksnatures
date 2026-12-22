import Image from "next/image";
import { MapPin } from "lucide-react";

interface HeroSectionProps {
  name: string;
  location: string | null;
  heroImageUrl: string | null;
}

/** Photo header of /[slug]/book: the name and the address, left-aligned with the page (redesign 2026-12-22). */
export function HeroSection({ name, location, heroImageUrl }: HeroSectionProps) {
  return (
    <section className="relative h-[248px] w-full overflow-hidden bg-pine-deep md:h-64">
      {heroImageUrl && <Image src={heroImageUrl} alt="" fill sizes="100vw" priority quality={85} className="object-cover object-[center_45%]" />}
      {/* Dark at the top for the header and at the bottom for the name. */}
      <div className="absolute inset-0 bg-gradient-to-b from-[rgb(12_24_21/0.62)] via-[rgb(12_24_21/0.3)] via-[38%] to-[rgb(12_24_21/0.72)]" />
      <div className="absolute inset-x-0 bottom-[46px] text-white md:bottom-12">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <h1 className="line-clamp-2 text-[26px] leading-[1.35] font-bold text-balance md:text-[40px] md:leading-tight">{name}</h1>
          {location && (
            <p className="mt-1 flex items-start gap-1.5 text-sm md:mt-2 md:text-base">
              <MapPin aria-hidden className="mt-0.5 size-[18px] shrink-0" />
              <span className="line-clamp-2">{location}</span>
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
