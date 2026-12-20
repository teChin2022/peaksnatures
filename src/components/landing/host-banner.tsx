"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { ArrowRight, Leaf } from "lucide-react";
import { DeviceShowcase } from "./device-showcase";

/**
 * Owner's comp (2026-12-19): one banner for hosts in place of the feature list. The free month starts once an admin
 * approves the host (api/admin/hosts/[id]/approve); /register says so.
 */
export function HostBanner() {
  const t = useTranslations("home.hosts");

  return (
    <section id="for-hosts" aria-labelledby="for-hosts-title" className="scroll-mt-[69px] bg-mist pt-4 pb-16 md:pb-24 lg:pt-16">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="rounded-2xl bg-pine-mist px-6 pt-7 lg:flex lg:items-center lg:gap-10 lg:px-10 lg:py-9">
          <div className="flex flex-col gap-4 lg:flex-1 lg:flex-row lg:items-center lg:gap-7">
            <Leaf size={56} strokeWidth={1.5} aria-hidden="true" className="shrink-0 fill-pine/10 text-pine" />
            <div>
              <h2 id="for-hosts-title" className="text-2xl leading-snug font-bold text-ink lg:text-[1.75rem]">
                {t("audience")}
              </h2>
              <p className="mt-1.5 max-w-md text-[15px] leading-relaxed text-pretty text-ink-2">{t("bannerDesc")}</p>
            </div>
            <Link
              href="/register"
              className="inline-flex h-12 shrink-0 items-center gap-2 self-start rounded-full bg-pine px-6 text-[15px] font-semibold whitespace-nowrap text-white transition-colors outline-none hover:bg-pine-hover focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2 focus-visible:ring-offset-pine-mist lg:ml-auto lg:self-center"
            >
              {t("bannerCta")}
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
          </div>
          {/* The host's page on a laptop and a phone; from lg it rises out of the banner's top edge, as in the comp. */}
          <div className="mx-auto mt-7 w-full max-w-sm lg:-mt-20 lg:-mb-8 lg:w-[340px] lg:shrink-0">
            <DeviceShowcase />
          </div>
        </div>
      </div>
    </section>
  );
}
