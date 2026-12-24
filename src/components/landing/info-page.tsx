import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { useTranslations } from "next-intl";
import { RespectReducedMotion } from "@/components/respect-reduced-motion";
import { LandingFooter } from "./footer";
import { HeroBackdrop } from "./hero-backdrop";
import { LandingNavbar } from "./navbar";

export const INFO_WRAP = "mx-auto max-w-7xl px-4 sm:px-6 lg:px-8";
export const INFO_BODY = "text-base leading-relaxed text-pretty text-ink-2";

/** `<nw>` keeps a Thai compound whole where Chrome's dictionary would split it, as on `/`. */
export const nw = (chunks: ReactNode) => <span className="whitespace-nowrap">{chunks}</span>;

/** The home page's header, photo and footer around the platform's own pages: /about, /trust-safety, /host-guidelines. */
export function InfoPage({ title, tagline, children }: { title: ReactNode; tagline?: string; children: ReactNode }) {
  const t = useTranslations("common");
  return (
    <RespectReducedMotion>
      <div className="flex min-h-screen flex-col bg-mist font-sans text-ink selection:bg-pine-mist">
        {/* First tab stop: past the header to the content (WCAG 2.4.1), as on `/`. */}
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[70] focus:rounded-full focus:bg-white focus:px-5 focus:py-3 focus:text-sm focus:font-semibold focus:text-ink focus:outline-none focus:ring-2 focus:ring-pine"
        >
          {t("skipToContent")}
        </a>
        <LandingNavbar sectionBase="/" />

        <main id="main" className="flex-1">
          <section className="relative overflow-hidden bg-pine-deep">
            <HeroBackdrop alt="" />
            <div className={`relative ${INFO_WRAP} pt-28 pb-9 md:pt-36 md:pb-14`}>
              <h1 className="text-[1.75rem] leading-[1.25] font-bold text-balance text-white text-shadow-lg text-shadow-black/30 sm:text-[2.5rem] lg:text-[2.75rem] lg:leading-[1.2]">
                {title}
              </h1>
              {tagline && <p className="mt-2 text-base font-medium text-white text-shadow-lg text-shadow-black/30 md:mt-3 md:text-xl">{tagline}</p>}
            </div>
          </section>
          {children}
        </main>

        <LandingFooter />
      </div>
    </RespectReducedMotion>
  );
}

/** The opening lines of /trust-safety and /host-guidelines: the promise large, the rest beside it from lg. */
export function InfoIntro({ lead, more }: { lead: ReactNode; more: ReactNode }) {
  return (
    <section className={`${INFO_WRAP} grid gap-4 pt-10 md:pt-16 lg:grid-cols-[1.15fr_1fr] lg:gap-16`}>
      <p className="text-lg leading-[1.75] font-medium text-pretty text-ink md:text-[1.375rem] md:leading-[1.7]">{lead}</p>
      <p className={`${INFO_BODY} lg:pt-1.5`}>{more}</p>
    </section>
  );
}

export function CheckList({ items, className = "" }: { items: ReactNode[]; className?: string }) {
  return (
    <ul className={`space-y-2.5 ${className}`}>
      {items.map((item, i) => (
        <li key={i} className="flex items-start gap-2.5 text-base leading-relaxed text-ink">
          <Check strokeWidth={1.75} aria-hidden="true" className="mt-1 size-[18px] shrink-0 text-pine" />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}
