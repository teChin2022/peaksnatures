import { Skeleton } from "@/components/ui/skeleton";

export default function HomestayBookingLoading() {
  const card = "rounded-[14px] bg-white p-4 shadow-soft md:p-6";
  return (
    <div className="min-h-screen bg-mist">
      <div className="h-[248px] bg-pine-deep md:h-64" />
      <div className="relative -mt-[26px] rounded-t-[26px] bg-mist">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex justify-center gap-6 pt-4 pb-3.5 md:gap-16 md:py-[18px]">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-[52px] w-[84px] bg-mist-2 md:h-8 md:w-36" />
            ))}
          </div>
          <div className="grid gap-3.5 lg:grid-cols-[minmax(0,1.18fr)_minmax(0,1fr)] lg:gap-5">
            <div className={card}>
              <Skeleton className="h-7 w-[45%] bg-mist-2" />
              <Skeleton className="mt-3.5 h-[46px] w-full bg-mist-2" />
              <Skeleton className="mt-4 hidden h-[330px] w-full bg-mist-2 md:block" />
            </div>
            <div className={card}>
              <Skeleton className="h-7 w-2/5 bg-mist-2" />
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="mt-3 h-[104px] w-full bg-mist-2" />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
