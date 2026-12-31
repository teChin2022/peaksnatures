"use client";

import { Fragment, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, BedDouble, CalendarClock, CircleCheck, House, Images, LogIn, LogOut, Users } from "lucide-react";
import { useTranslations } from "next-intl";
import { PhotoViewer } from "@/components/booking/gallery-section";
import { useBackToClose } from "@/hooks/use-back-to-close";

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
  /** Shown open houses first, the popular one leading, then the cheapest tonight. */
  rooms: LandingRoom[];
  /** The booking page; a card's button lands on its own card there (#house-<id>). */
  bookHref: string;
  /** The host can't take bookings: the houses show without a button. */
  bookingDisabled?: boolean;
  /** Two or more open houses: the subtitle says they fit one booking (re-critique 2026-12-16, F5). */
  severalHouses?: boolean;
  /** The most-booked open house (data.ts), tagged and first, as on /book. */
  popularRoomId?: string | null;
}

/**
 * Every house with tonight's price (redesign 2026-12-20): the same card on every width, one a row on phones, two on
 * tablets, three from lg. The photo sits inset and wide enough to show a landscape shot; the popular house leads as on
 * /book, then the cheapest (owner, 2026-12-22). The badge counts the houses of a kind, never "free":
 * the page knows no dates yet (owner's pick, 2026-12-20).
 */
export function LandingRooms({ rooms, bookHref, bookingDisabled = false, severalHouses = false, popularRoomId = null }: LandingRoomsProps) {
  const t = useTranslations("rooms");
  const tc = useTranslations("common");
  const tav = useTranslations("availability");
  const tg = useTranslations("gallery");
  const th = useTranslations("home.hero");
  // The house whose photos are open, and which one shows.
  const [viewer, setViewer] = useState<{ room: LandingRoom; index: number } | null>(null);
  // Phone Back closes the viewer, not the page (re-critique 2026-12-16).
  useBackToClose(viewer !== null, () => setViewer(null));

  if (rooms.length === 0) return null;
  const sorted = [...rooms].sort(
    (a, b) =>
      Number(b.is_active) - Number(a.is_active) ||
      Number(b.id === popularRoomId) - Number(a.id === popularRoomId) ||
      a.price - b.price,
  );

  return (
    <section id="rooms" className="mx-auto max-w-7xl scroll-mt-20 px-4 pt-10 sm:px-6 lg:px-8 lg:pt-12">
      <div className="mb-[18px] flex items-center gap-3.5">
        <BedDouble aria-hidden className="size-9 shrink-0 text-pine" strokeWidth={1.75} />
        <div className="min-w-0">
          <h2 className="text-[22px] leading-snug font-bold text-ink">{t("chooseTitle")}</h2>
          {/* Beside the houses, not in the before-stay card, where it made the row's tallest card taller (owner, 2026-12-21). */}
          <p className="text-sm text-ink-2">{t(severalHouses && !bookingDisabled ? "severalHouses" : "chooseSubtitle")}</p>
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
        {sorted.map((room) => {
          const bookable = room.is_active && !bookingDisabled;
          return (
            <li key={room.id} className="grid min-h-[136px] grid-cols-[33%_1fr] rounded-[14px] bg-white p-1.5 shadow-soft xl:grid-cols-[40%_1fr]">
              <div className="relative overflow-hidden rounded-[10px] bg-mist-2">
                {room.images[0] ? (
                  <Image
                    src={room.images[0]}
                    alt={room.name}
                    fill
                    sizes="(min-width: 768px) 160px, 33vw"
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
                    {/* The same chip as on /book's house rows (house-row.tsx). */}
                    <span aria-hidden className="absolute bottom-[5px] left-[5px] inline-flex items-center gap-[3px] rounded-full bg-black/65 px-1.5 py-px text-xs text-white">
                      <Images className="size-3.5" />
                      {room.images.length}
                    </span>
                  </button>
                )}
              </div>
              <div className="flex min-w-0 flex-col justify-between gap-1 py-2 pr-1.5 pl-3 xl:pr-2 xl:pl-3.5">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="min-w-0 text-lg leading-snug font-bold break-words text-ink">{room.name}</h3>
                  <span
                    className={`inline-flex h-[26px] shrink-0 items-center rounded-full px-2.5 text-xs font-semibold whitespace-nowrap ${
                      room.is_active ? "bg-pine-mist text-pine" : "bg-mist-2 text-ink-2"
                    }`}
                  >
                    {room.is_active ? t("unitCount", { count: room.quantity }) : tav("roomClosed")}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <p className="inline-flex items-center gap-1.5 text-[13px] whitespace-nowrap text-ink-2">
                    <Users aria-hidden className="size-3.5" />
                    {th("guestsCount", { count: room.max_guests })}
                  </p>
                  {/* /book's tag, on this line: beside the name it wrapped and made the card taller than its row. */}
                  {room.id === popularRoomId && (
                    <span className="rounded-full bg-amber-100 px-2 py-px text-xs font-semibold whitespace-nowrap text-amber-800">{t("popular")}</span>
                  )}
                </div>
                {/* A long price, or a narrow card, puts the button on its own line instead of over the price. */}
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1.5">
                  <p className="text-[13px] whitespace-nowrap text-ink-2">
                    <span className="text-[19px] font-bold text-pine lining-nums tabular-nums xl:text-xl">฿{room.price.toLocaleString()}</span>{" "}
                    {tc("perNight")}
                  </p>
                  {bookable && (
                    // Lands on this house's card on /book (#house-<id>), which leads the list once dates are picked.
                    <Link
                      href={`${bookHref}#house-${room.id}`}
                      className="ml-auto inline-flex h-11 items-center rounded-full bg-pine px-3.5 text-sm font-semibold whitespace-nowrap text-white transition-colors hover:bg-pine-hover outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2 max-[389px]:px-3 max-[389px]:text-[13px] xl:h-10"
                    >
                      {t("chooseHouse")}
                    </Link>
                  )}
                </div>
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
  /** The host wrote policies (the #policies card renders): the card links to them. */
  hasPolicies?: boolean;
  /** The host can't take bookings: how paying and cancelling work no longer applies. */
  bookingDisabled?: boolean;
}

/** Breaks only at the copy's spaces, so a Thai phrase never splits across lines. */
function Phrases({ text }: { text: string }) {
  return text.split(" ").map((phrase, i) => (
    <Fragment key={i}>
      {i > 0 && " "}
      <span className="inline-block">{phrase}</span>
    </Fragment>
  ));
}

const PAYMENT_STEPS = ["paymentStepTransfer", "paymentStepUploadSlip", "paymentStepAutoConfirm"] as const;
const PAYMENT_STEPS_QUICK = ["paymentStepTransfer", "paymentStepSendSlip", "paymentStepHostConfirms"] as const;

/**
 * "ข้อมูลสำคัญก่อนเข้าพัก" (redesign 2026-12-20; layout A of the four-card mock, owner 2026-12-21): the stay times, the
 * cancellation window and how paying works in three steps, the times worded as /book's "before you stay" words them.
 */
export function BeforeStayCard({
  checkInTime = null,
  checkOutTime = null,
  cancellationDays = 0,
  quickOnly = false,
  hasPolicies = false,
  bookingDisabled = false,
}: BeforeStayCardProps) {
  const t = useTranslations("rooms");
  const tb = useTranslations("booking");
  const tl = useTranslations("landing");
  if (!checkInTime && !checkOutTime && bookingDisabled && !hasPolicies) return null;
  // "เช็คอินหลัง 14:00 น." as its words, then the time in bold with what follows it ("น.") a size down.
  const times = [
    { time: checkInTime, text: checkInTime && tb("checkInTime", { time: checkInTime }), Icon: LogIn },
    { time: checkOutTime, text: checkOutTime && tb("checkOutTime", { time: checkOutTime }), Icon: LogOut },
  ].flatMap(({ time, text, Icon }) => {
    if (!time || !text) return [];
    const at = text.indexOf(time);
    return [at < 0 ? { Icon, label: text, time: "", rest: "" } : { Icon, label: text.slice(0, at), time, rest: text.slice(at + time.length) }];
  });

  return (
    <article id="before-stay" className="@container flex flex-col rounded-[14px] bg-white p-5 shadow-soft">
      <h2 className="mb-4 flex items-center gap-2.5 text-base font-bold text-ink">
        <CalendarClock aria-hidden className="size-[18px] text-pine" />
        {tl("beforeStay")}
      </h2>
      {/* A narrow card (the row of four, phones) lists the two times in one box; from 360px wide they stand as tiles. */}
      {times.length > 0 && (
        <ul className="grid divide-y divide-line rounded-[10px] border border-line text-sm @min-[360px]:grid-cols-2 @min-[360px]:gap-2.5 @min-[360px]:border-0">
          {times.map(({ Icon, label, time, rest }) => (
            <li
              key={label}
              className="flex items-center justify-between gap-2 px-3.5 py-2.5 @min-[360px]:block @min-[360px]:rounded-[10px] @min-[360px]:border @min-[360px]:border-line @min-[360px]:py-3"
            >
              <span className="flex items-center gap-1.5 text-ink-2 @min-[360px]:text-[13px]">
                <Icon aria-hidden className="size-4 shrink-0" />
                {label}
              </span>
              {time && (
                <b className="text-lg leading-tight font-bold whitespace-nowrap text-ink tabular-nums lining-nums @min-[360px]:mt-1 @min-[360px]:block @min-[360px]:text-[22px]">
                  {time}
                  <span className="text-sm font-semibold">{rest}</span>
                </b>
              )}
            </li>
          ))}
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
          {/* How paying works, in order. A quick-only host confirms by hand, so "confirmed automatically" would be false
              there (critique 2026-12-13). */}
          <p className="mt-4 text-[13px] font-semibold text-ink-2">{t("paymentHow")}</p>
          <ol className="mt-2">
            {(quickOnly ? PAYMENT_STEPS_QUICK : PAYMENT_STEPS).map((key, i, steps) => (
              <li key={key} className="relative flex gap-3 pb-3 text-[13px] leading-normal text-ink last:pb-0">
                {/* The line from this step's number down to the next one's. */}
                {i < steps.length - 1 && <span aria-hidden className="absolute top-6 bottom-0 left-[11.5px] w-px bg-line" />}
                <span aria-hidden className="flex size-6 shrink-0 items-center justify-center rounded-full border border-line-strong bg-white text-xs font-semibold lining-nums">
                  {i + 1}
                </span>
                <span className="pt-0.5"><Phrases text={t(key)} /></span>
              </li>
            ))}
          </ol>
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
