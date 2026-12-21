"use client";

import { Fragment, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Banknote, BedDouble, CalendarClock, CircleCheck, House, LogIn, LogOut, Users } from "lucide-react";
import { useTranslations } from "next-intl";
import { PhotoViewer } from "@/components/booking/gallery-section";

/** The fields a landing house card shows; the page sends nothing more to the browser. */
export interface LandingRoom {
  id: string;
  name: string;
  /** The house's price tonight (cardPrice), as its card on /book shows it. */
  price: number;
  max_guests: number;
  /** rooms.quantity: how many houses of this kind there are. */
  quantity: number;
  images: string[];
  is_active: boolean;
}

interface LandingRoomsProps {
  /** Bookable houses first, then closed ones, as on the booking page. */
  rooms: LandingRoom[];
  /** The booking page; a card's button lands on its own card there (#house-<id>). */
  bookHref: string;
  /** The host can't take bookings: the houses show without a button. */
  bookingDisabled?: boolean;
}

/**
 * Every house with tonight's price (redesign 2026-12-20, owner's crop): the same card on every width, one a row on
 * phones, two on tablets, three from lg. The badge counts the houses of a kind, never "free": the page knows no dates
 * yet (owner's pick, 2026-12-20).
 */
export function LandingRooms({ rooms, bookHref, bookingDisabled = false }: LandingRoomsProps) {
  const t = useTranslations("rooms");
  const tc = useTranslations("common");
  const tav = useTranslations("availability");
  const tg = useTranslations("gallery");
  const th = useTranslations("home.hero");
  // The house whose photos are open, and which one shows.
  const [viewer, setViewer] = useState<{ room: LandingRoom; index: number } | null>(null);

  if (rooms.length === 0) return null;

  return (
    <section id="rooms" className="mx-auto max-w-7xl scroll-mt-20 px-4 pt-10 sm:px-6 lg:px-8 lg:pt-12">
      <div className="mb-[18px] flex items-center gap-3.5">
        <BedDouble aria-hidden className="size-9 shrink-0 text-pine" strokeWidth={1.75} />
        <div className="min-w-0">
          <h2 className="text-[22px] leading-snug font-bold text-ink">{t("chooseTitle")}</h2>
          <p className="text-sm text-ink-2">{t("chooseSubtitle")}</p>
        </div>
        {!bookingDisabled && (
          <Link
            href={bookHref}
            className="ml-auto hidden shrink-0 items-center gap-1 self-end rounded-sm text-sm font-semibold text-pine hover:text-pine-hover outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2 lg:inline-flex"
          >
            {t("viewAllDates")}
            <ArrowRight aria-hidden className="size-4" />
          </Link>
        )}
      </div>

      <ul className="grid gap-3.5 md:grid-cols-2 lg:grid-cols-3 lg:gap-5">
        {rooms.map((room) => {
          const bookable = room.is_active && !bookingDisabled;
          return (
            <li key={room.id} className="grid min-h-28 grid-cols-[30%_1fr] overflow-hidden rounded-[14px] bg-white shadow-soft max-[389px]:grid-cols-[28%_1fr]">
              <div className="relative bg-mist-2">
                {room.images[0] ? (
                  <Image
                    src={room.images[0]}
                    alt={room.name}
                    fill
                    sizes="(min-width: 1024px) 120px, 30vw"
                    // A closed house dims its photo only, so its text stays readable.
                    className={`object-cover ${room.is_active ? "" : "opacity-60 grayscale"}`}
                  />
                ) : (
                  // No photo yet: a quiet mark instead of an empty frame (critique 2026-12-15, owner).
                  <div className="flex h-full items-center justify-center">
                    <House aria-hidden className="size-9 text-fog" strokeWidth={1.25} />
                  </div>
                )}
                {room.images.length > 1 && (
                  // The house's own photos: in the gallery they mix with every other photo, unlabelled (critique 2026-12-13).
                  <button
                    type="button"
                    onClick={() => setViewer({ room, index: 0 })}
                    className="absolute inset-0 outline-none focus-visible:shadow-[inset_0_0_0_3px_var(--color-pine),inset_0_0_0_6px_white]"
                  >
                    <span className="sr-only">{`${room.name}: ${tg("showAllCount", { count: room.images.length })}`}</span>
                  </button>
                )}
              </div>
              <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 p-3 [grid-template-areas:'name_badge'_'meta_go'_'price_go']">
                <h3 className="min-w-0 text-lg leading-snug font-bold break-words text-ink [grid-area:name]">{room.name}</h3>
                <span
                  className={`inline-flex h-[26px] items-center justify-self-end rounded-full px-2.5 text-xs font-semibold whitespace-nowrap [grid-area:badge] ${
                    room.is_active ? "bg-pine-mist text-pine" : "bg-mist-2 text-ink-2"
                  }`}
                >
                  {room.is_active ? t("unitCount", { count: room.quantity }) : tav("roomClosed")}
                </span>
                <p className="mt-0.5 inline-flex items-center gap-1.5 text-[13px] whitespace-nowrap text-ink-2 [grid-area:meta]">
                  <Users aria-hidden className="size-3.5" />
                  {th("guestsCount", { count: room.max_guests })}
                </p>
                <p className="mt-0.5 text-[13px] whitespace-nowrap text-ink-2 [grid-area:price]">
                  <span className="text-[19px] font-bold text-pine lining-nums tabular-nums">฿{room.price.toLocaleString()}</span>{" "}
                  {tc("perNight")}
                </p>
                {bookable && (
                  // Lands on this house's card on /book (#house-<id>), which leads the list once dates are picked.
                  <Link
                    href={`${bookHref}#house-${room.id}`}
                    className="group/cta inline-flex h-11 items-center gap-1.5 self-end justify-self-end rounded-full bg-pine py-0 pr-3.5 pl-4 text-sm font-semibold whitespace-nowrap text-white transition-colors [grid-area:go] hover:bg-pine-hover outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2 max-[389px]:px-3 max-[389px]:text-[13px]"
                  >
                    {t("chooseHouse")}
                    <ArrowRight aria-hidden className="size-4 transition-transform duration-200 group-hover/cta:translate-x-[3px] motion-reduce:transition-none" />
                  </Link>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      <PhotoViewer
        images={viewer?.room.images ?? []}
        index={viewer ? viewer.index : null}
        onIndexChange={(index) => setViewer((v) => (v && index !== null ? { ...v, index } : null))}
        title={viewer?.room.name ?? ""}
        description={viewer ? tg("showAllCount", { count: viewer.room.images.length }) : ""}
        photoAlt={(index) => tg("photoAlt", { name: viewer?.room.name ?? "", number: index + 1 })}
      />
    </section>
  );
}

interface BeforeStayCardProps {
  /** homestays.check_in_time / check_out_time ("14:00"), shown as /book's "before you stay" shows them. */
  checkInTime?: string | null;
  checkOutTime?: string | null;
  /** hosts.cancellation_days: free cancellation up to this many days before check-in; 0 means no such promise. */
  cancellationDays?: number;
  /** The host takes quick bookings only and confirms by hand, so the payment line can't promise automatic confirmation. */
  quickOnly?: boolean;
  /** Two or more open houses: several fit one booking (/book's group booking, both modes). */
  severalHouses?: boolean;
  /** The host wrote policies (the #policies card renders): the card links to them. */
  hasPolicies?: boolean;
  /** The host can't take bookings: how paying and cancelling work no longer applies. */
  bookingDisabled?: boolean;
}

/**
 * "ข้อมูลสำคัญก่อนเข้าพัก" (redesign 2026-12-20): the stay times, the cancellation window and how paying works, each
 * worded as /book's "before you stay" words it. They sat in a list above the houses before.
 */
export function BeforeStayCard({
  checkInTime = null,
  checkOutTime = null,
  cancellationDays = 0,
  quickOnly = false,
  severalHouses = false,
  hasPolicies = false,
  bookingDisabled = false,
}: BeforeStayCardProps) {
  const t = useTranslations("rooms");
  const tb = useTranslations("booking");
  const tl = useTranslations("landing");
  if (!checkInTime && !checkOutTime && bookingDisabled && !hasPolicies) return null;
  // The time and what follows it in bold, as the comp sets "เช็คอินหลัง **14:00 น.**".
  const boldTime = (text: string, time: string) => {
    const at = text.indexOf(time);
    return at < 0 ? text : <>{text.slice(0, at)}<b className="font-semibold">{text.slice(at)}</b></>;
  };

  return (
    <article id="before-stay" className="flex flex-col rounded-[14px] bg-white p-5 shadow-soft">
      <h2 className="mb-4 flex items-center gap-2.5 text-base font-bold text-ink">
        <CalendarClock aria-hidden className="size-[18px] text-pine" />
        {tl("beforeStay")}
      </h2>
      {(checkInTime || checkOutTime) && (
        <ul className="grid gap-2.5 text-sm text-ink">
          {checkInTime && (
            <li className="flex items-center gap-3">
              <LogIn aria-hidden className="size-[18px] text-ink-2" />
              <span>{boldTime(tb("checkInTime", { time: checkInTime }), checkInTime)}</span>
            </li>
          )}
          {checkOutTime && (
            <li className="flex items-center gap-3">
              <LogOut aria-hidden className="size-[18px] text-ink-2" />
              <span>{boldTime(tb("checkOutTime", { time: checkOutTime }), checkOutTime)}</span>
            </li>
          )}
        </ul>
      )}
      {!bookingDisabled && (
        <>
          {/* Always said (critique 2026-12-15): at 0 days the cancel API refuses guests. Checkout states the same fact. */}
          <p className="mt-3.5 flex items-start gap-2 rounded-[10px] bg-pine-mist px-3 py-2.5 text-[13px] leading-normal font-semibold text-pine">
            <CircleCheck aria-hidden className="mt-px size-[18px] shrink-0" />
            <span>
              {cancellationDays > 0
                ? tb("cancellationPolicyNote", { days: cancellationDays })
                : t.rich("cancellationNone", { nw: (chunks) => <span className="whitespace-nowrap">{chunks}</span> })}
            </span>
          </p>
          <p className="mt-2.5 flex gap-2 text-[13px] leading-normal text-ink-2">
            <Banknote aria-hidden className="mt-px size-4 shrink-0" />
            <span>
              {/* Breaks only at the copy's spaces, so a Thai phrase never splits across lines. */}
              {t(quickOnly ? "paymentNoteQuick" : "paymentNote").split(" ").map((phrase, i) => (
                <Fragment key={i}>
                  {i > 0 && " "}
                  <span className="inline-block">{phrase}</span>
                </Fragment>
              ))}
            </span>
          </p>
          {severalHouses && (
            <p className="mt-2 flex gap-2 text-[13px] leading-normal text-ink-2">
              <House aria-hidden className="mt-px size-4 shrink-0" />
              {t("severalHouses")}
            </p>
          )}
        </>
      )}
      {hasPolicies && (
        <p className="mt-auto pt-3.5">
          <a
            href="#policies"
            className="inline-flex min-h-11 items-center gap-1 rounded-sm text-sm font-semibold text-pine hover:text-pine-hover outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2"
          >
            {t("readPolicies")}
            <ArrowRight aria-hidden className="size-4" />
          </a>
        </p>
      )}
    </article>
  );
}
