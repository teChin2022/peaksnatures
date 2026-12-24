import type { ReactNode } from "react";
import Link from "next/link";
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

/** Shared with NotFoundPage, whose photo fills the page. */
const H1 =
  "text-[1.75rem] leading-[1.25] font-bold text-balance text-white text-shadow-lg text-shadow-black/30 sm:text-[2.5rem] lg:text-[2.75rem] lg:leading-[1.2]";

function Shell({ mainClassName, children }: { mainClassName: string; children: ReactNode }) {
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

        <main id="main" className={mainClassName}>
          {children}
        </main>

        <LandingFooter />
      </div>
    </RespectReducedMotion>
  );
}

/** The home page's header, photo and footer around the platform's own pages: /about, /legal, /recommender and the like. */
export function InfoPage({ title, tagline, children }: { title: ReactNode; tagline?: string; children: ReactNode }) {
  return (
    <Shell mainClassName="flex-1">
      <section className="relative overflow-hidden bg-pine-deep">
        <HeroBackdrop alt="" />
        <div className={`relative ${INFO_WRAP} pt-28 pb-9 md:pt-36 md:pb-14`}>
          <h1 className={H1}>{title}</h1>
          {tagline && <p className="mt-2 text-base font-medium text-white text-shadow-lg text-shadow-black/30 md:mt-3 md:text-xl">{tagline}</p>}
        </div>
      </section>
      {children}
    </Shell>
  );
}

const PHOTO_BTN =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-7 text-[15px] font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-pine-deep";

/** A wrong address: the same header, photo and footer, so there is always a way on. The first link is the main one. */
export function NotFoundPage({ title, description, links }: { title: ReactNode; description: ReactNode; links: { href: string; label: string }[] }) {
  return (
    <Shell mainClassName="flex flex-1 flex-col">
      <section className="relative flex min-h-[34rem] flex-1 items-center overflow-hidden bg-pine-deep md:min-h-[38rem]">
        <HeroBackdrop alt="" />
        <div className={`relative w-full ${INFO_WRAP} pt-28 pb-16`}>
          <h1 className={H1}>{title}</h1>
          <p className="mt-3 max-w-[34rem] text-lg leading-relaxed text-pretty text-white text-shadow-lg text-shadow-black/30">{description}</p>
          <div className="mt-7 grid gap-3 sm:flex">
            {links.map(({ href, label }, i) => (
              <Link
                key={href}
                href={href}
                className={`${PHOTO_BTN} ${i === 0 ? "bg-white text-pine-deep hover:bg-pine-mist" : "border border-white/70 bg-black/20 text-white hover:bg-black/35"}`}
              >
                {label}
              </Link>
            ))}
          </div>
        </div>
      </section>
    </Shell>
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
