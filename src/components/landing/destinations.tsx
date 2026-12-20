"use client";

import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import { MapPin } from "lucide-react";
import { getProvinceLabel } from "@/lib/provinces";
import type { LandingHomestay } from "./landing-content";

const MAX_TILES = 4;

/**
 * Provinces with the most listed homestays, as many as `max`: homestays carry no province column, so it is read from the
 * "จ."/"จังหวัด" in the host's Thai address (page.tsx), and a homestay without one is left out. The photo is the first
 * homestay's in list order that has one: there are no photos of places, only of homestays.
 */
export function topDestinations(homestays: LandingHomestay[], max = MAX_TILES) {
  const byProvince = new Map<string, { province: string; count: number; image: string | null }>();
  for (const h of homestays) {
    if (!h.province) continue;
    const entry = byProvince.get(h.province) ?? { province: h.province, count: 0, image: null };
    entry.count += 1;
    entry.image ??= h.hero_image_url || h.gallery[0] || null;
    byProvince.set(h.province, entry);
  }
  // Stable sort: equal counts keep the order their first homestay has in the list.
  return [...byProvince.values()].sort((a, b) => b.count - a.count).slice(0, max);
}

/** Owner's comp (2026-12-19): photo tiles of the provinces; a tap searches the list for that province. */
export function Destinations({ homestays, onPick }: { homestays: LandingHomestay[]; onPick: (place: string) => void }) {
  const t = useTranslations("home.destinations");
  const locale = useLocale();
  const tiles = topDestinations(homestays);
  // One province would only repeat the list above.
  if (tiles.length < 2) return null;

  const pick = (label: string) => {
    onPick(label);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById("unique-homestays")?.scrollIntoView({ behavior: reduce ? "auto" : "smooth" });
    document.querySelector<HTMLElement>("#unique-homestays h2")?.focus({ preventScroll: true });
  };

  return (
    <section id="destinations" aria-labelledby="destinations-title" className="scroll-mt-[69px] bg-mist pb-14 md:pb-16">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <h2 id="destinations-title" className="mb-6 text-2xl leading-snug font-bold text-ink md:mb-8 md:text-3xl">
          {t("title")}
        </h2>
        <ul className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4 lg:gap-6">
          {tiles.map(({ province, count, image }) => {
            const label = getProvinceLabel(province, locale);
            return (
              <li key={province}>
                <button
                  type="button"
                  onClick={() => pick(label)}
                  className="group relative block aspect-[4/3] w-full cursor-pointer overflow-hidden rounded-xl bg-pine-deep text-left text-white shadow-soft outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-4 focus-visible:ring-offset-mist lg:aspect-[7/4]"
                >
                  {image && (
                    <Image
                      src={image}
                      alt=""
                      fill
                      sizes="(max-width: 1024px) 50vw, 25vw"
                      className="object-cover motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-[1.04]"
                    />
                  )}
                  {/* Bottom scrim: black/60 behind the white name holds 4.5:1 over a white patch of photo. */}
                  <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-3/5 bg-linear-to-t from-black/60 to-transparent" />
                  <span className="absolute inset-x-3.5 bottom-3 md:inset-x-4 md:bottom-3.5">
                    <span className="flex items-center gap-1.5 text-[17px] leading-snug font-bold md:text-xl">
                      <MapPin size={20} aria-hidden="true" className="shrink-0" />
                      {label}
                    </span>
                    <span className="mt-0.5 block pl-[26px] text-[13px]">{t("count", { count })}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
