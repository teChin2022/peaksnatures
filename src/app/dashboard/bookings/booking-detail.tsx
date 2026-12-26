"use client";

import type { ReactNode } from "react";
import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import { differenceInCalendarDays, parseISO } from "date-fns";
import { ArrowLeft, ArrowRight, CalendarDays, ImageIcon, MessageCircle, Phone, ZoomIn } from "lucide-react";
import { cn } from "@/lib/utils";
import { billingTodayStr } from "@/lib/billing-dates";
import { cartActionTargets, cartMoney, housesDiffer } from "@/lib/booking-carts";
import { fmtTHB } from "@/lib/format-currency";
import { fmtDateStr } from "@/lib/format-date";
import { getProvinceLabel } from "@/lib/provinces";
import { bookingCode, isQuickPending } from "@/lib/quick-booking";
import { StatusBadge } from "@/components/admin/status-badge";
import { BookingAttachments } from "@/components/dashboard/booking-attachments";
import { FOCUS, PILL_BUTTON, PRIMARY } from "@/components/dashboard/edit-panel";
import { Button } from "@/components/ui/button";
import { BookingTypeTag } from "./booking-type-tag";
import { STATUS_LABEL, cartId, housePrice, stayText, type DateChangeRequestRow, type DisplayBooking } from "./bookings";

const nightsBetween = (checkIn: string, checkOut: string) => differenceInCalendarDays(parseISO(checkOut), parseISO(checkIn));

/** A tinted section runs to the panel's edges. */
const TINTED = "-mx-4 border-t border-earth-200 p-4 sm:-mx-6 sm:px-6 lg:py-[18px]";
const LINK = cn("inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full text-sm font-medium text-brand underline-offset-4 hover:underline lg:min-h-10", FOCUS);

function Section({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="border-t border-earth-200 py-4 first:border-t-0">
      {title && <h3 className="mb-2 text-sm font-semibold text-earth-900">{title}</h3>}
      {children}
    </section>
  );
}

function Line({ label, value, tone }: { label: ReactNode; value: ReactNode; tone?: "total" | "owed" | "option" }) {
  return (
    <div className={cn("flex justify-between gap-4 py-1", tone === "option" && "pt-0 text-xs", (tone === "total" || tone === "owed") && "font-semibold")}>
      <dt className={cn("min-w-0 break-words text-earth-700", tone === "total" && "text-earth-900", tone === "owed" && "text-amber-800")}>{label}</dt>
      <dd className={cn("text-right [overflow-wrap:anywhere] text-earth-900 tabular-nums", tone === "owed" && "text-amber-800")}>{value}</dd>
    </div>
  );
}

/** Two answers. The first turns the request down; the second is the one that goes ahead. */
function Answers({ no, yes, busy, onNo, onYes, className }: { no: string; yes: string; busy: boolean; onNo: () => void; onYes: () => void; className?: string }) {
  return (
    <div className={cn("grid grid-cols-2 gap-2 @md:flex", className)}>
      <Button variant="outline" disabled={busy} onClick={onNo} className={cn(PILL_BUTTON, "max-sm:px-2.5")}>{no}</Button>
      <Button disabled={busy} onClick={onYes} className={cn(PRIMARY, "max-sm:px-2.5")}>{yes}</Button>
    </div>
  );
}

/**
 * The open booking: what waits for the host first, then the stay, the money and the guest. From lg it is a card
 * beside the list; on phones it takes the list's place. A cart is one booking: its houses are lines of the stay.
 */
export function BookingDetail({ cart, requests, multiHomestay, busy, isChangeable, onBack, onSlip, onConfirm, onCancel, onComplete, onApprove, onReject, onMove, onAttachmentCount }: {
  cart: DisplayBooking[];
  /** Waiting date-change requests, by booking id. */
  requests: Record<string, DateChangeRequestRow>;
  multiHomestay: boolean;
  busy: boolean;
  isChangeable: (house: DisplayBooking) => boolean;
  onBack: () => void;
  /** The slip to open, and the id of its button, which gets the focus back. */
  onSlip: (url: string, button: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
  onComplete: (houses: DisplayBooking[]) => void;
  onApprove: (request: DateChangeRequestRow) => void;
  onReject: (request: DateChangeRequestRow) => void;
  onMove: (house: DisplayBooking) => void;
  onAttachmentCount: (bookingId: string, count: number) => void;
}) {
  const t = useTranslations("dashboard");
  const locale = useLocale();
  const today = billingTodayStr();

  // The first house carries what a cart's houses share: guest, slip, homestay, source.
  const booking = cart[0];
  const isGroup = cart.length > 1;
  const perHouse = housesDiffer(cart);
  const money = cartMoney(cart);
  const owed = money.total - money.paid;
  const { pending, confirmed, completable } = cartActionTargets(cart, new Date());
  const dropped = cart.every((b) => b.status === "cancelled" || b.status === "rejected");
  const nights = (checkIn: string, checkOut: string) => t("nightsCount", { count: nightsBetween(checkIn, checkOut) });
  const day = (date: string) => fmtDateStr(date, "EEE d MMM yyyy", locale);
  const cancelledBy = (b: DisplayBooking) => b.status === "cancelled" && b.cancelled_by && t(b.cancelled_by === b.guest_name ? "cancelledByGuest" : "cancelledByHost");

  const dropReason = !perHouse && cancelledBy(booking);
  const asked = cart.filter((b) => requests[b.id]);
  const tinted = pending || asked.length > 0 || completable.length > 0 || dropReason;

  const status = (b: DisplayBooking) =>
    b.status === "confirmed" && b.checked_in_at
      ? <StatusBadge status={b.status} label={t("guestCheckedIn")} />
      : <StatusBadge status={b.status} label={t(STATUS_LABEL[b.status])} />;

  const moveButton = (b: DisplayBooking) => (
    <button type="button" aria-label={`${t("changeBookingButton")}: ${b.room_name}`} onClick={() => onMove(b)} className={LINK}>
      <CalendarDays className="h-4 w-4" aria-hidden />
      {t("changeBookingButton")}
    </button>
  );

  return (
    <article aria-labelledby="booking-heading" className="flex min-w-0 flex-col max-lg:flex-1 lg:sticky lg:top-8 lg:max-h-[calc(100dvh-140px)] lg:min-h-[320px] lg:overflow-hidden lg:rounded-[18px] lg:border lg:border-earth-200 lg:bg-white">
      <div className="flex items-center gap-1 max-lg:pt-1 lg:gap-3 lg:px-6 lg:pt-[18px]">
        <button
          type="button"
          aria-label={t("backToBookings")}
          onClick={onBack}
          className="-ml-3 grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full text-earth-700 focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none lg:hidden"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden />
        </button>
        <h2 id="booking-heading" tabIndex={-1} className="min-w-0 flex-1 text-lg leading-[1.4] font-semibold break-words text-earth-900 outline-none">{booking.guest_name}</h2>
        {!perHouse && status(booking)}
      </div>

      <div className="@container lg:overflow-y-auto lg:px-6 lg:pt-0.5">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 pb-4">
          <div className="flex min-w-0 flex-[1_1_200px] flex-wrap items-center gap-x-2 gap-y-1.5">
            <BookingTypeTag booking={booking} full />
            <p className="text-xs text-earth-600 tabular-nums">
              {[
                t("bookingCode", { code: bookingCode(cartId(cart)) }),
                t("bookedOn", { date: fmtDateStr(booking.created_at, "d MMM yyyy", locale) }),
                multiHomestay && booking.homestay_name,
              ].filter(Boolean).join(" · ")}
            </p>
          </div>
          {booking.guest_phone && (
            <Button asChild variant="outline" className={cn(PILL_BUTTON, "has-[>svg]:px-[18px] [&_svg]:text-brand")}>
              <a href={`tel:${booking.guest_phone}`}>
                <Phone aria-hidden />
                <span className="tabular-nums">{booking.guest_phone}</span>
              </a>
            </Button>
          )}
        </div>

        {pending && (
          <section className={cn(TINTED, "bg-amber-50")}>
            <h3 className="mb-3 text-sm font-semibold text-amber-800">{t("checkPaymentFirst")}</h3>
            <div className="grid grid-cols-[116px_minmax(0,1fr)] items-start gap-4 @md:grid-cols-[148px_minmax(0,1fr)] @md:grid-rows-[1fr_auto] @md:gap-x-5">
              {booking.payment_slip_url ? (
                <button
                  id="slip-button"
                  type="button"
                  aria-label={t("enlargeSlip")}
                  onClick={() => onSlip(booking.payment_slip_url!, "slip-button")}
                  className={cn("relative block aspect-[30/43] w-full cursor-zoom-in overflow-hidden rounded-[10px] border border-earth-200 bg-white @md:row-span-2", FOCUS)}
                >
                  <Image src={booking.payment_slip_url} alt={t("paymentSlip")} fill sizes="148px" className="object-cover object-top" />
                  <span className="absolute right-1.5 bottom-1.5 grid h-8 w-8 place-items-center rounded-full bg-black/65 text-white">
                    <ZoomIn className="h-4 w-4" aria-hidden />
                  </span>
                </button>
              ) : (
                <div className="grid min-h-[166px] place-content-center justify-items-center gap-2 rounded-[10px] border border-dashed border-earth-500 bg-white px-2.5 py-3 text-center text-xs leading-[1.55] text-earth-700 @md:row-span-2 @md:min-h-[190px]">
                  {isQuickPending(booking) ? <MessageCircle className="h-6 w-6 text-earth-600" aria-hidden /> : <ImageIcon className="h-6 w-6 text-earth-600" aria-hidden />}
                  {t(isQuickPending(booking) ? "slipInChatNote" : "noSlip")}
                </div>
              )}
              <div>
                <p className="text-sm text-earth-700">{t("confirmBookingAmount")}</p>
                <p className="text-[32px] leading-tight font-semibold text-earth-900 tabular-nums">{fmtTHB(money.paid)}</p>
                <p className="text-sm text-earth-700 tabular-nums">{owed > 0 ? t("depositOf", { amount: fmtTHB(money.total) }) : t("paidInFull")}</p>
                <p className="mt-2.5 text-sm leading-[1.55] text-pretty text-earth-800">{t("confirmBookingCheck")}</p>
              </div>
              <Answers className="col-span-2 @md:col-span-1" no={t("cancelBooking")} yes={t("confirmBooking")} busy={busy} onNo={onCancel} onYes={onConfirm} />
            </div>
          </section>
        )}

        {/* Requests are per house, so a cart shows each one, named. */}
        {asked.map((b) => {
          const request = requests[b.id];
          const roomChange = request.old_room_id && request.new_room_id && request.old_room_id !== request.new_room_id;
          const side = (label: string, checkIn: string, checkOut: string, price: number, room: string | null) => (
            <div className="min-w-0">
              <dt className="text-xs text-earth-700">{label}</dt>
              <dd className="font-semibold text-earth-900">{stayText(checkIn, checkOut, today, locale)}</dd>
              {roomChange && <dd className="text-sm break-words text-earth-900">{room ?? "—"}</dd>}
              <dd className="text-sm text-earth-700">{nights(checkIn, checkOut)} · {fmtTHB(price)}</dd>
            </div>
          );
          const { price_difference: difference } = request;
          return (
            <section key={request.id} className={cn(TINTED, "bg-amber-50")}>
              <h3 className="mb-3 text-sm font-semibold text-amber-800">
                {t("dateChangeRequest")}
                {isGroup && ` · ${b.room_name}`}
              </h3>
              <dl className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 tabular-nums">
                {side(t("dateChangeFrom"), request.old_check_in, request.old_check_out, request.old_total_price, request.old_room_name)}
                <ArrowRight className="h-[18px] w-[18px] text-amber-800" aria-hidden />
                {side(t("dateChangeTo"), request.new_check_in, request.new_check_out, request.new_total_price, request.new_room_name)}
              </dl>
              {(difference !== 0 || request.easyslip_verified || request.payment_slip_url) && (
                <div className="mt-2 flex items-center justify-between gap-4 text-sm text-earth-800 tabular-nums">
                  <p>
                    {difference !== 0 && <>{t("dateChangePriceDiff")} <b className="font-semibold">{difference > 0 ? "+" : "−"}{fmtTHB(Math.abs(difference))}</b> </>}
                    {request.easyslip_verified && t("dateChangeSlipVerified")}
                  </p>
                  {request.payment_slip_url && (
                    <button
                      id={`slip-${request.id}`}
                      type="button"
                      aria-label={`${t("viewSlip")}: ${t("dateChangeRequest")}`}
                      onClick={() => onSlip(request.payment_slip_url!, `slip-${request.id}`)}
                      className={cn(LINK, "shrink-0")}
                    >
                      {t("viewSlip")}
                    </button>
                  )}
                </div>
              )}
              <Answers className="mt-4 @md:justify-end" no={t("dateChangeReject")} yes={t("dateChangeApprove")} busy={busy} onNo={() => onReject(request)} onYes={() => onApprove(request)} />
            </section>
          );
        })}

        {completable.length > 0 && (
          <section className={cn(TINTED, "flex flex-wrap items-center justify-between gap-x-4 gap-y-3 bg-earth-100")}>
            <div className="flex-[1_1_220px]">
              <h3 className="text-sm font-semibold text-earth-900">
                {t("stayOver")}
                {completable.length < cart.length && ` · ${completable.map((b) => b.room_name).join(", ")}`}
              </h3>
              <p className="text-sm text-pretty text-earth-700">{t("stayOverHint")}</p>
            </div>
            <Button disabled={busy} onClick={() => onComplete(completable)} className={PRIMARY}>{t("markCompleted")}</Button>
          </section>
        )}

        {dropReason && <p className={cn(TINTED, "bg-earth-100 text-sm text-earth-700")}>{dropReason}</p>}

        <div className={cn(!tinted && "border-t border-earth-200")}>
          <Section title={t("staySection")}>
            {!perHouse && (
              <dl className="mb-2 grid grid-cols-[1fr_1fr_auto] gap-x-4 tabular-nums @md:grid-cols-[auto_auto_auto] @md:justify-start @md:gap-x-10">
                {[
                  [t("stayCheckIn"), day(booking.check_in)],
                  [t("stayCheckOut"), day(booking.check_out)],
                  [t("stayLength"), nights(booking.check_in, booking.check_out)],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-xs text-earth-600">{label}</dt>
                    <dd className="text-sm font-semibold text-earth-900">{value}</dd>
                  </div>
                ))}
              </dl>
            )}
            <div className="divide-y divide-earth-100 text-sm">
              {cart.map((b) => (
                <div key={b.id} className="py-1 first:pt-0 last:pb-0">
                  <dl>
                    <Line
                      label={
                        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                          <span className="font-medium break-words text-earth-900">{b.room_name}</span>
                          {/* Headcount always leads: in stepper mode the label names only the
                              EXTRA guests, so showing it alone would hide the real party size. */}
                          <span>{t("peopleCount", { count: b.num_guests })}{b.guest_pricing_label && ` (${b.guest_pricing_label})`}</span>
                          {perHouse && status(b)}
                        </span>
                      }
                      value={fmtTHB(housePrice(b))}
                    />
                    {b.selected_options?.map((o, i) => <Line key={i} tone="option" label={o.name} value={`+${fmtTHB(o.price)}`} />)}
                  </dl>
                  {perHouse && (
                    <p className="pb-1 text-xs text-earth-600 tabular-nums">
                      {[stayText(b.check_in, b.check_out, today, locale), nights(b.check_in, b.check_out), cancelledBy(b)].filter(Boolean).join(" · ")}
                    </p>
                  )}
                  {isGroup && isChangeable(b) && moveButton(b)}
                </div>
              ))}
            </div>
          </Section>

          {/* Cart totals: a cart's deposit is split across its houses by price, so one house's share means nothing. */}
          <Section title={t("moneySection")}>
            <dl className="text-sm">
              {money.discount > 0 && (
                <>
                  <Line label={t("subtotal")} value={fmtTHB(money.total + money.discount)} />
                  <Line label={t("promoDiscount")} value={`−${fmtTHB(money.discount)}`} />
                </>
              )}
              <Line tone="total" label={t("total")} value={fmtTHB(money.total)} />
              <Line label={t(pending ? "paidUnchecked" : "paidSoFar")} value={fmtTHB(money.paid)} />
              {owed > 0 && !dropped && <Line tone={pending ? undefined : "owed"} label={t(pending ? "balanceLater" : "balanceOwed")} value={fmtTHB(owed)} />}
            </dl>
            {booking.payment_slip_url && !pending && (
              <button id="slip-button" type="button" onClick={() => onSlip(booking.payment_slip_url!, "slip-button")} className={cn(LINK, "-mb-3")}>
                <ImageIcon className="h-4 w-4" aria-hidden />
                {t("viewSlip")}
              </button>
            )}
          </Section>

          {(booking.guest_email || booking.guest_province || booking.notes) && (
            <Section title={t("guestSection")}>
              <dl className="text-sm">
                {booking.guest_email && <Line label={t("emailLabel")} value={booking.guest_email} />}
                {booking.guest_province && <Line label={t("provinceLabel")} value={getProvinceLabel(booking.guest_province, locale)} />}
              </dl>
              {booking.notes && (
                <p className="mt-1 text-sm break-words whitespace-pre-line text-earth-900">
                  <span className="block text-earth-700">{t("bookingNotes")}</span>
                  {booking.notes}
                </p>
              )}
            </Section>
          )}

          {cart.map((b) => (
            <Section key={b.id}>
              <BookingAttachments bookingId={b.id} house={isGroup ? b.room_name : undefined} onCountChange={onAttachmentCount} />
            </Section>
          ))}

          {confirmed && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-earth-200 pt-4 pb-6 lg:py-3.5">
              {!isGroup && isChangeable(booking) && (
                <Button variant="outline" onClick={() => onMove(booking)} className={cn(PILL_BUTTON, "has-[>svg]:px-[18px]")}>
                  <CalendarDays aria-hidden />
                  {t("changeBookingButton")}
                </Button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={onCancel}
                className={cn("min-h-11 cursor-pointer rounded-full px-1 text-sm font-medium text-red-700 underline-offset-4 hover:underline disabled:opacity-50", FOCUS)}
              >
                {t("cancelBooking")}
              </button>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
