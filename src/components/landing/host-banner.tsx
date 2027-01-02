"use client";

import { useTranslations } from "next-intl";
import { Leaf } from "lucide-react";
import { DeviceShowcase } from "./device-showcase";
import { HostDetails, HostSignUp } from "./host-details";
import { nw } from "./info-page";

/**
 * The host chapter, on its own white ground: the banner from the owner's comp (2026-12-19), then the details from the
 * mock approved 2027-01-02. The free months start once an admin approves the host (api/admin/hosts/[id]/approve).
 */
export function HostBanner() {
  const t = useTranslations("home.hosts");

  return (
    <section id="for-hosts" aria-labelledby="for-hosts-title" className="scroll-mt-[69px] bg-white pt-8 pb-16 lg:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="rounded-2xl bg-pine-mist px-6 pt-8 lg:flex lg:items-center lg:gap-12 lg:px-12 lg:py-10">
          <div className="lg:flex-1">
            <p className="flex items-center gap-2 text-sm font-semibold text-pine">
              <Leaf strokeWidth={1.75} aria-hidden="true" className="size-5 fill-pine/10" />
              {t("audience")}
            </p>
            <h2 id="for-hosts-title" className="mt-2 max-w-xl text-[1.75rem] leading-snug font-bold text-balance text-ink lg:text-4xl lg:leading-snug">
              {t.rich("title", { nw })}
            </h2>
            <p className="mt-2 max-w-md text-base leading-relaxed text-pretty text-ink-2">{t.rich("bannerDesc", { nw })}</p>
            <HostSignUp className="mt-6 focus-visible:ring-offset-pine-mist" />
            <p className="mt-3 max-w-md text-sm text-pretty text-ink-2">{t.rich("ctaNote", { nw })}</p>
          </div>
          {/* The host's page on a laptop and a phone; from lg it rises out of the banner's top edge, as in the comp. */}
          <div className="mx-auto mt-8 w-full max-w-sm lg:-mt-20 lg:w-[500px] lg:max-w-none lg:shrink-0 lg:self-start">
            <DeviceShowcase />
          </div>
        </div>

        <HostDetails />
      </div>
    </section>
  );
}
