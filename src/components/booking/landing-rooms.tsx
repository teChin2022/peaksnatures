"use client";

import { Fragment, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Banknote, CalendarX, Clock, House, Users } from "lucide-react";
import { useTranslations } from "next-intl";
import { SectionHeading, SectionMark } from "@/components/booking/section-mark";
import { ExpandableText } from "@/components/booking/expandable-text";
import { PhotoViewer } from "@/components/booking/gallery-section";

/** The fields a landing house card shows; the page sends nothing more to the browser. */
export interface LandingRoom {
  id: string;
  name: string;
  /** Sanitized rich text (getHomestayData), or null when it has no text. */
  description: string | null;
  /** The house's price tonight (cardPrice), as its card on /book shows it. */
  price: number;
  max_guests: number;
  images: string[];
  is_active: boolean;
}

interface LandingRoomsProps {
  /** Bookable houses first, then closed ones, as on the booking page. */
  rooms: LandingRoom[];
  /** The booking page. /book picks dates first and can't preselect a house, so the link says "check availability". */
  bookHref: string;
  /** The host can't take bookings: the houses show without a link. */
  bookingDisabled?: boolean;
  /** The host takes quick bookings only and confirms by hand, so the payment note can't promise automatic confirmation. */
  quickOnly?: boolean;
  /** homestays.check_in_time / check_out_time ("14:00"), shown as /book's "before you stay" shows them. */
  checkInTime?: string | null;
  checkOutTime?: string | null;
  /** hosts.cancellation_days: free cancellation up to this many days before check-in; 0 means no such promise. */
  cancellationDays?: number;
  /** The host wrote policies (the #policies section renders): the cancellation row links to them. */
  hasPolicies?: boolean;
}

/** Every house with its normal price. Booking itself happens on /book. */
export function LandingRooms({
  rooms,
  bookHref,
  bookingDisabled = false,
  quickOnly = false,
  checkInTime = null,
  checkOutTime = null,
  cancellationDays = 0,
  hasPolicies = false,
}: LandingRoomsProps) {
  const t = useTranslations("rooms");
  const tb = useTranslations("booking");
  const tc = useTranslations("common");
  const ta = useTranslations("about");
  const tav = useTranslations("availability");
  const th = useTranslations("hero");
  const tg = useTranslations("gallery");
  // The house whose photos are open, and which one shows.
  const [viewer, setViewer] = useState<{ room: LandingRoom; index: number } | null>(null);

  if (rooms.length === 0) return null;

  const times = [checkInTime && tb("checkInTime", { time: checkInTime }), checkOutTime && tb("checkOutTime", { time: checkOutTime })].filter(
    (time): time is string => Boolean(time),
  );

  return (
    <section id="rooms" className="scroll-mt-20 pb-14 md:pb-20 lg:pb-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <SectionMark />
        <SectionHeading>{t("title")}</SectionHeading>
        {/* What a guest weighs before picking a house: how paying works (no deposit claim: deposits change by month),
            then the stay times and the free-cancellation window as /book's "before you stay" words them, each only
            when the host set it. */}
        {!bookingDisabled && (
          <ul className="mt-4 max-w-xl space-y-2 text-[15px] leading-relaxed text-ink-2">
            <li className="flex gap-3">
              <Banknote className="mt-[3px] size-[18px] shrink-0 text-pine" aria-hidden="true" />
              <span>
                {/* Breaks only at the copy's spaces, so a Thai phrase never splits across lines. */}
                {t(quickOnly ? "paymentNoteQuick" : "paymentNote").split(" ").map((phrase, i) => (
                  <Fragment key={i}>
                    {i > 0 && " "}
                    <span className="inline-block">{phrase}</span>
                  </Fragment>
                ))}
              </span>
            </li>
            {/* Several houses go in one booking, in both modes (/book's group booking; re-critique 2026-12-16). */}
            {rooms.length > 1 && (
              <li className="flex gap-3">
                <House className="mt-[3px] size-[18px] shrink-0 text-pine" aria-hidden="true" />
                <span>{t("severalHouses")}</span>
              </li>
            )}
            {times.length > 0 && (
              <li className="flex gap-3">
                <Clock className="mt-[3px] size-[18px] shrink-0 text-pine" aria-hidden="true" />
                <span>
                  {times.map((time, i) => (
                    <Fragment key={time}>
                      {i > 0 && " · "}
                      <span className="whitespace-nowrap">{time}</span>
                    </Fragment>
                  ))}
                </span>
              </li>
            )}
            {/* Always said (critique 2026-12-15): at 0 days the cancel API refuses guests, and the host's refund terms
                sat clamped in Policies. Checkout states the same fact. */}
            <li className="flex gap-3">
              <CalendarX className="mt-[3px] size-[18px] shrink-0 text-pine" aria-hidden="true" />
              <span>
                {cancellationDays > 0 ? tb("cancellationPolicyNote", { days: cancellationDays }) : t.rich("cancellationNone", { nw: (chunks) => <span className="whitespace-nowrap">{chunks}</span> })}
                {hasPolicies && (
                  <>
                    {" "}
                    <a
                      href="#policies"
                      className="whitespace-nowrap rounded-sm font-medium text-pine underline underline-offset-4 hover:text-pine-hover outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2"
                    >
                      {t("readPolicies")}
                    </a>
                  </>
                )}
              </span>
            </li>
          </ul>
        )}

        <div className="mt-9 grid gap-6">
          {rooms.map((room, i) => (
            // Phones stack the photo (3:2) over the details (the owner's choice, 2026-11-11, so prices line up down the page).
            // From md the photo fills one side of the card, sides alternating. Without a photo the frame stays from md so
            // the sides keep alternating, and on phones the details take the whole card.
            // 320, not 400: a short description left a 120-150px hole above the price (critique 2026-12-15).
            <article key={room.id} className="grid overflow-hidden rounded-[20px] bg-white md:min-h-[320px] md:grid-cols-[1.15fr_1fr]">
              <div
                // Unveils as it scrolls in (RevealScope); the card's own corners clip it.
                data-reveal-kind="unveil"
                className={`group relative aspect-[3/2] overflow-hidden bg-mist-2 md:aspect-auto ${i % 2 === 1 ? "md:order-last" : ""} ${
                  room.images[0] ? "" : "hidden md:block"
                }`}
              >
                {!room.images[0] && (
                  // No photo yet: a quiet mark instead of an empty half-card (critique 2026-12-15, owner).
                  <div className="flex h-full items-center justify-center">
                    <House className="size-14 text-fog" strokeWidth={1.25} aria-hidden="true" />
                  </div>
                )}
                {room.images[0] && (
                  <Image
                    src={room.images[0]}
                    alt={room.name}
                    fill
                    sizes="(min-width: 768px) 55vw, 100vw"
                    // A closed house dims its photo only, so its text stays readable.
                    className={`object-cover ${room.is_active ? "" : "opacity-60 grayscale"}`}
                  />
                )}
                {room.images.length > 1 && (
                  // The house's own photos, from its card: in the gallery they mix with every other photo, unlabelled
                  // (critique 2026-12-13). The pill is the gallery's own "show all".
                  <button
                    type="button"
                    onClick={() => setViewer({ room, index: 0 })}
                    className="absolute inset-0 outline-none focus-visible:shadow-[inset_0_0_0_3px_var(--color-pine),inset_0_0_0_6px_white]"
                  >
                    <span className="sr-only">{room.name}</span>
                    <span className="absolute right-3 bottom-3 inline-flex min-h-11 items-center rounded-full bg-white/95 px-4 text-sm font-medium text-ink">
                      {tg("showAll")} ({room.images.length})
                    </span>
                  </button>
                )}
              </div>
              <div className="flex min-w-0 flex-col gap-2.5 px-5 pt-5 pb-6 md:px-10 md:py-9">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <h3 className="font-serif text-[28px] leading-[1.3] text-ink md:text-[34px]">{room.name}</h3>
                  {!room.is_active && (
                    <span className="rounded-full bg-mist-2 px-3 py-1 text-xs font-medium text-ink-2">
                      {tav("roomClosed")}
                    </span>
                  )}
                </div>
                <p className="inline-flex items-center gap-1.5 text-sm text-ink-2">
                  <Users className="h-4 w-4" />
                  {ta("upToGuests", { count: room.max_guests })}
                </p>
                {room.description && (
                  <ExpandableText html={room.description} clampClassName="line-clamp-3 lg:line-clamp-5" fadeClassName="from-white via-white/80" />
                )}
                {/* Price over the button below lg, side by side from lg: wrapping by the price's width put the button under it on some
                    cards and beside it on others, and a 4-digit price wraps on phones anyway (critique 2026-12-15). */}
                <div className="mt-auto flex flex-col items-start gap-3 border-t border-line pt-4 lg:flex-row lg:flex-wrap lg:items-end lg:justify-between lg:gap-x-4">
                  <div>
                    <p className="text-[13px] text-ink-2">{t("priceTonight")}</p>
                    <p className="whitespace-nowrap">
                      {/* Lining figures: the serif's old-style ones read "฿100" as "฿1OO". Set here, not with .tabular-nums, which resets the feature list. */}
                      <span className="font-serif text-3xl leading-tight text-ink" style={{ fontFeatureSettings: '"lnum", "tnum"' }}>
                        ฿{room.price.toLocaleString()}
                      </span>
                      <span className="ml-1 text-sm text-ink-2">{tc("perNight")}</span>
                    </p>
                  </div>
                  {room.is_active && !bookingDisabled && (
                    // Secondary pill: the page's one filled action is the Book button.
                    // Lands on this house's card on /book (#house-<id>), which leads the list once dates are picked.
                    <Link
                      href={`${bookHref}#house-${room.id}`}
                      className="group/cta inline-flex min-h-12 items-center gap-2 rounded-full border border-line-strong px-6 text-[15px] font-medium text-ink outline-none transition-colors hover:bg-mist focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2"
                    >
                      {th("checkAvailability")}
                      <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover/cta:translate-x-[3px] motion-reduce:transition-none" />
                    </Link>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      </div>
      <PhotoViewer
        images={viewer?.room.images ?? []}
        index={viewer ? viewer.index : null}
        onIndexChange={(index) => setViewer((v) => (v && index !== null ? { ...v, index } : null))}
        title={viewer?.room.name ?? ""}
        description={viewer ? `${tg("showAll")} (${viewer.room.images.length})` : ""}
        photoAlt={(index) => tg("photoAlt", { name: viewer?.room.name ?? "", number: index + 1 })}
      />
    </section>
  );
}
