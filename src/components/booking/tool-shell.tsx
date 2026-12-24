import type { ReactNode } from "react";
import Image from "next/image";
import { House } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { TOOL_CARD } from "@/components/booking/tool-classes";

/**
 * Photo header of the guest pages after booking: what the page does, over the homestay's name. `compact` is the slip
 * page; without a homestay (a host paying the platform, or an unknown link) it is a plain band.
 */
export function ToolHero({ title, name, imageUrl, compact = false }: { title: string; name?: string; imageUrl?: string | null; compact?: boolean }) {
  return (
    <section className={`relative w-full overflow-hidden bg-pine-deep ${!name ? "h-[168px]" : compact ? "h-[208px]" : "h-[216px] md:h-60"}`}>
      {name && (
        <>
          {imageUrl && <Image src={imageUrl} alt="" fill sizes="100vw" priority quality={85} className="object-cover object-[center_45%] md:object-[center_16%]" />}
          {/* Dark at the top for the header and at the bottom for the title, as on /book. */}
          <div className="absolute inset-0 bg-gradient-to-b from-[rgb(12_24_21/0.62)] via-[rgb(12_24_21/0.3)] via-[38%] to-[rgb(12_24_21/0.72)]" />
        </>
      )}
      <div className="absolute inset-x-0 bottom-[46px] text-white md:bottom-12">
        <div className="mx-auto max-w-[760px] px-4 sm:px-6">
          <h1 className="text-[26px] leading-[1.35] font-bold text-balance md:text-[36px] md:leading-tight">{title}</h1>
          {name && (
            <p className="mt-1 flex items-center gap-1.5 text-sm md:mt-2 md:text-base">
              <House aria-hidden className="size-[18px] shrink-0" />
              <span className="line-clamp-1">{name}</span>
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

/** The sheet that rises over the photo, one 760px column of cards. */
export function ToolSheet({ children }: { children: ReactNode }) {
  return (
    <div className="relative -mt-[26px] flex-1 rounded-t-[26px] bg-mist pb-14 md:pb-20">
      <div className="mx-auto max-w-[760px] space-y-3.5 px-4 pt-5 sm:px-6 md:space-y-5 md:pt-8">{children}</div>
    </div>
  );
}

/** The three lookup pages while they load. */
export function ToolLoading() {
  return (
    <div className="flex min-h-screen flex-col bg-mist">
      <div className="h-[216px] bg-pine-deep md:h-60" />
      <ToolSheet>
        <div className={TOOL_CARD}>
          <Skeleton className="h-7 w-[55%] bg-mist-2" />
          <Skeleton className="mt-1.5 h-5 w-[70%] bg-mist-2" />
          <div className="mt-4 grid gap-3.5 sm:grid-cols-[1fr_1fr_112px] sm:items-end">
            <Skeleton className="h-[76px] bg-mist-2" />
            <Skeleton className="h-[76px] bg-mist-2" />
            <Skeleton className="h-12 rounded-full bg-mist-2" />
          </div>
        </div>
      </ToolSheet>
    </div>
  );
}
