import Link from "next/link";
import { CalendarDays, CircleCheck, Clock, Info, Search, Wallet } from "lucide-react";
import { getTranslations } from "next-intl/server";

type Price = { price: number; from: boolean } | null;

/*
 * The landing's two ways on to /book (redesign 2026-12-20, owner's comp): the booking card beside the photos from lg,
 * and the floating bar at the foot of phones and tablets. /book reads no dates from a link, so the date fields open its
 * date panel and the guest picks the stay there (owner's pick, 2026-12-20). Neither carries a guest count: nothing on
 * /book could take it.
 */

type T = Awaited<ReturnType<typeof getTranslations>>;

/** "From" only when the houses cost different amounts tonight: then it is the cheapest one, not what every house costs. */
function PriceLine({ price, tone, th, tc }: { price: Price; tone: "card" | "bar"; th: T; tc: T }) {
  if (!price) return null;
  const label = th(price.from ? "card.from" : "card.price");
  if (tone === "bar") {
    return (
      <p className="shrink-0 leading-tight">
        <span className="block text-xs text-fog">{label}</span>
        <span className="text-xl font-bold text-white lining-nums">฿{price.price.toLocaleString()}</span>
        <span className="ml-1 text-xs text-fog">{tc("perNight")}</span>
      </p>
    );
  }
  return (
    <div>
      <p className="text-[15px] font-semibold text-pine">{label}</p>
      <p className="mt-0.5 text-[15px] text-ink-2">
        <span className="text-[34px] leading-tight font-bold text-pine lining-nums tabular-nums">฿{price.price.toLocaleString()}</span>{" "}
        {tc("perNight")}
      </p>
    </div>
  );
}

/**
 * Bookings are off (a blocked host, or no open house): the button keeps its place, disabled, and says why (owner,
 * 2026-12-22; a notice in place of the whole card looked broken). Flat colours, not the usual 50% fade, which left the
 * words at 2.2:1.
 */
function UnavailableButton({ tb, className }: { tb: T; className: string }) {
  return (
    <button type="button" disabled className={`flex cursor-not-allowed items-center justify-center gap-2 font-semibold ${className}`}>
      <Clock aria-hidden className="size-[18px] shrink-0" />
      {tb("unavailableTitle")}
    </button>
  );
}

interface LandingBookCardProps {
  bookHref: string;
  price: Price;
  bookingDisabled?: boolean;
  /** The host takes quick bookings only and confirms by hand, so the card can't promise automatic confirmation. */
  quickOnly?: boolean;
}

/** From lg, beside the photos: tonight's price, the two date fields and "check availability", all on to /book. */
export async function LandingBookCard({ bookHref, price, bookingDisabled = false, quickOnly = false }: LandingBookCardProps) {
  const t = await getTranslations("landing.bookCard");
  const th = await getTranslations("hero");
  const tb = await getTranslations("booking");
  const tc = await getTranslations("common");
  const tp = await getTranslations("home");
  const tr = await getTranslations("rooms");
  const datesHref = `${bookHref}#date-panel`;
  const field = "flex min-h-[60px] w-full items-center gap-3 rounded-xl border border-line px-3.5 py-2 text-left";

  return (
    <aside className="hidden self-start rounded-[14px] bg-white p-6 shadow-soft lg:mt-[78px] lg:block">
      <PriceLine price={price} tone="card" th={tp} tc={tc} />
      <div className="mt-[18px] flex flex-col gap-2.5 first:mt-0">
        {(["checkIn", "checkOut"] as const).map((key) => {
          const content = (
            <>
              <CalendarDays aria-hidden className="size-6 shrink-0 text-ink-2" />
              <span className="flex flex-col text-[13px] text-ink-2">
                {t(key)}
                <span className="text-[15px] font-medium text-ink-3">{t(key === "checkIn" ? "pickCheckIn" : "pickCheckOut")}</span>
              </span>
            </>
          );
          return bookingDisabled ? (
            <button key={key} type="button" disabled className={`${field} cursor-not-allowed opacity-50`}>
              {content}
            </button>
          ) : (
            <Link
              key={key}
              href={datesHref}
              className={`${field} transition-colors hover:border-line-strong outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2`}
            >
              {content}
            </Link>
          );
        })}
      </div>
      {bookingDisabled ? (
        <UnavailableButton tb={tb} className="mt-4 h-[52px] w-full rounded-full bg-mist-2 text-base text-ink-2" />
      ) : (
        <Link
          href={datesHref}
          className="mt-4 flex h-[52px] w-full items-center justify-center gap-2.5 rounded-full bg-pine text-base font-semibold text-white transition-colors hover:bg-pine-hover outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2"
        >
          <Search aria-hidden className="size-5" />
          {th("checkAvailability")}
        </Link>
      )}
      <p className="mt-3 flex gap-2 text-[13px] leading-normal text-ink-2">
        <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
        {bookingDisabled ? tb("unavailableDesc") : t("note")}
      </p>
      {/* Who gets the money and who confirms, before the guest commits to dates (owner, 2026-12-22). Below lg the
          before-stay card says both. */}
      <ul className="mt-[18px] grid gap-2.5 border-t border-line pt-4 text-sm text-ink">
        <li className="flex gap-2.5">
          <Wallet aria-hidden className="mt-px size-[18px] shrink-0 text-pine" />
          {t("payDirect")}
        </li>
        <li className="flex gap-2.5">
          <CircleCheck aria-hidden className="mt-px size-[18px] shrink-0 text-pine" />
          {tr(quickOnly ? "paymentStepHostConfirms" : "paymentStepAutoConfirm")}
        </li>
      </ul>
    </aside>
  );
}

/**
 * Below lg, floating at the foot of the screen: tonight's price, the dates (on to /book's date panel) and จองเลย.
 * The page renders it right after the header, so screen readers meet it early, and puts its spacer after the footer.
 * 80px tall with its margin: cookie-consent.tsx lifts its notice by 5rem over a [data-bottom-bar].
 */
export async function LandingBookBar({ bookHref, price, bookingDisabled = false }: { bookHref: string; price: Price; bookingDisabled?: boolean }) {
  const t = await getTranslations("landing.bookCard");
  const tc = await getTranslations("common");
  const tb = await getTranslations("booking");
  const tp = await getTranslations("home");

  return (
    <div data-bottom-bar className="fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-40 lg:hidden">
      <div className="flex min-h-[68px] items-center gap-2.5 rounded-[18px] bg-pine-deep py-2.5 pr-2.5 pl-4 text-white shadow-[0_8px_24px_rgb(0_0_0/0.25)]">
        <PriceLine price={price} tone="bar" th={tp} tc={tc} />
        {bookingDisabled ? (
          <UnavailableButton tb={tb} className="min-h-12 min-w-0 flex-1 rounded-xl bg-white/15 px-3 text-sm leading-tight text-white" />
        ) : (
          <>
            <Link
              href={`${bookHref}#date-panel`}
              className="flex h-12 min-w-0 flex-1 items-center gap-2 border-l border-white/20 pl-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <CalendarDays aria-hidden className="size-5 shrink-0" />
              <span className="flex min-w-0 flex-col text-xs leading-tight text-fog">
                {t("checkIn")}
                <span className="truncate text-sm font-semibold text-white">{t("pickDates")}</span>
              </span>
            </Link>
            <Link
              href={bookHref}
              className="inline-flex h-12 shrink-0 items-center rounded-xl bg-white px-[18px] text-base font-bold text-pine-deep transition-colors hover:bg-pine-mist outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-pine-deep"
            >
              {tc("bookNow")}
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
