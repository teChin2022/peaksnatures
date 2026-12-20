import { Skeleton } from "@/components/ui/skeleton";

/** The landing's top as it lands (redesign 2026-12-20): the phone photo, then from lg the title, photos and booking card. */
export default function HomestayLandingLoading() {
  return (
    <div className="min-h-screen bg-mist">
      {/* Below lg: the carousel's frame, dark like the photo frame itself, so loading doesn't flash light to dark */}
      <div className="aspect-[16/10] bg-pine-deep md:aspect-auto md:h-[400px] lg:hidden" />

      <div className="mx-auto max-w-7xl px-4 pt-5 sm:px-6 lg:px-8 lg:pt-[76px]">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-7">
          <div className="flex flex-col gap-4 lg:gap-[18px]">
            <Skeleton className="hidden h-4 w-40 bg-mist-2 lg:block" />
            <Skeleton className="h-9 w-3/4 bg-mist-2 lg:h-12 lg:w-1/2" />
            <Skeleton className="h-4 w-2/3 bg-mist-2" />
            <Skeleton className="hidden h-[278px] w-full rounded-[14px] bg-mist-2 lg:block" />
            <Skeleton className="h-20 w-full rounded-[14px] bg-mist-2" />
          </div>
          <Skeleton className="hidden h-[340px] rounded-[14px] bg-white lg:mt-[84px] lg:block" />
        </div>
      </div>
    </div>
  );
}
