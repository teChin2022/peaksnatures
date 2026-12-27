import Link from "next/link";
import { ChevronRight, Phone } from "lucide-react";
import { housePrice, isHostEntered } from "@/app/dashboard/bookings/bookings";
import {
  ALERT_ACTION, ActivityList, BIG, BackLink, DETAIL_CARD, DetailAlert, HomestayLink, LINK, MailLink, PhoneLink, SUB, Section,
} from "@/components/admin/detail";
import { StandingLine } from "@/components/admin/standing-line";
import { TABLE_CARD } from "@/components/admin/table-classes";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { fmtNetTHB, fmtTHB } from "@/lib/format-currency";
import { fmtDateStr } from "@/lib/format-date";
import { bookingCode } from "@/lib/quick-booking";
import { cn } from "@/lib/utils";
import { sinceWhen } from "../../dates";
import { bookingAlert, bookingOrigin, bookingStanding, isOff, isWaiting, nightsOf, plural } from "../standing";
import type { AdminBookingDetail } from "./data";

const NAME_LINK = cn(LINK, "flex min-h-11 w-fit items-center gap-1 font-medium text-earth-900 md:min-h-[26px]");

function Line({ label, value, tone }: { label: string; value: string; tone?: "total" | "owed" }) {
  return (
    <div className={cn("flex justify-between gap-3 py-[3px]", tone === "total" && "mt-1 border-t border-earth-200 pt-2 font-semibold")}>
      <dt className={cn("min-w-0 text-earth-600 wrap-anywhere", tone === "total" && "font-medium text-earth-900", tone === "owed" && "text-amber-800")}>{label}</dt>
      <dd className={cn("font-medium", tone === "total" && "font-semibold text-earth-900", tone === "owed" && "text-amber-800")}>{value}</dd>
    </div>
  );
}

/** A line under the stay: the guest's note, the houses booked with this one. */
function Aside({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-3 border-t border-earth-100 pt-3">
      <h3 className="text-xs font-medium text-earth-600">{title}</h3>
      {children}
    </div>
  );
}

/** One booking: what waits on the host, the stay and its money, who to call, and what happened. Admins only read here. */
export function BookingScreen({ detail }: { detail: AdminBookingDetail }) {
  const { booking: b, house, homestay, host, others, change, commission } = detail;

  const waiting = isWaiting(b);
  const recorded = isHostEntered(b);
  const { how, slip } = bookingOrigin(b);
  const booked = sinceWhen(b.created_at);
  const standing = bookingStanding(b, change?.created_at);
  const together = [b, ...others].reduce((sum, h) => sum + h.amount_paid, 0);
  const alert = bookingAlert(b, { host: host?.name ?? "The host", claimed: together, change });
  const owed = b.total_price - b.amount_paid;
  const day = (d: string, pattern: string) => fmtDateStr(d, pattern, "en");

  return (
    <div>
      <BackLink href="/admin/bookings">Bookings</BackLink>
      <h1 className="font-serif text-2xl leading-tight wrap-anywhere text-earth-900">{b.guest_name}</h1>
      <p className="mt-1 text-xs text-earth-600 lining-nums">{how}, {booked}</p>

      {alert && (
        <DetailAlert
          {...alert}
          action={host?.phone && (
            <Button asChild variant="outline" className={ALERT_ACTION}>
              <a href={`tel:${host.phone}`}><Phone className="size-[15px] text-earth-600" aria-hidden />Call {host.name}</a>
            </Button>
          )}
        />
      )}

      {/* Phones read the stay first, then who to call; from md the people stand beside it. */}
      <div className="mt-4 grid gap-4 md:mt-5 md:grid-cols-[320px_minmax(0,1fr)] md:grid-rows-[auto_1fr] md:gap-6">
        <Card className={cn(DETAIL_CARD, "self-stretch xl:grid xl:grid-cols-2 xl:divide-x xl:divide-y-0 md:col-start-2 md:row-start-1")}>
          <Section title="Stay">
            <p className={BIG}>{day(b.check_in, "EEE, MMM d")} – {day(b.check_out, "EEE, MMM d, yyyy")}</p>
            <p className={SUB}>{plural(nightsOf(b.check_in, b.check_out), "night")}, {plural(b.num_guests, "guest")}</p>
            {/* The line under the name already says when it was booked. */}
            <StandingLine
              standing={standing.note.includes(booked) ? { ...standing, note: "" } : standing}
              className="mt-2.5"
              noteClassName="ml-1.5 inline-block"
            />
            {isOff(b) && b.cancel_reason && <p className={SUB}>“{b.cancel_reason}”</p>}
            {b.notes && <Aside title={recorded ? "Note from the host" : "Note from the guest"}><p className="wrap-anywhere whitespace-pre-line">{b.notes}</p></Aside>}
            {others.length > 0 && (
              <Aside title="Booked together">
                {others.map((o) => (
                  <Link key={o.id} href={`/admin/bookings/${o.id}`} className={NAME_LINK}>
                    {o.house ?? "House"}, {fmtTHB(o.total_price)}{isOff(o) && ", cancelled"}
                    <ChevronRight className="size-4 text-earth-600" aria-hidden />
                  </Link>
                ))}
                <p className={SUB}>
                  {waiting ? "Guest says " : ""}{fmtTHB(together)} paid for {others.length === 1 ? "both" : `all ${others.length + 1} houses`}
                </p>
              </Aside>
            )}
          </Section>
          <Section title="Money">
            <dl className="lining-nums tabular-nums">
              <Line label={house ?? "House"} value={fmtTHB(housePrice(b))} />
              {(b.selected_options ?? []).map((o, i) => <Line key={i} label={o.name} value={fmtTHB(o.price)} />)}
              {!!b.discount_amount && <Line label="Promo code" value={fmtNetTHB(-b.discount_amount)} />}
              <Line label="Total" value={fmtTHB(b.total_price)} tone="total" />
              <Line label={waiting ? "Guest says paid" : "Paid"} value={fmtTHB(b.amount_paid)} />
              {owed > 0 && !isOff(b) && <Line label="Still to pay" value={fmtTHB(owed)} tone="owed" />}
              {commission && <Line label={`Our commission${commission.pct ? `, ${commission.pct}` : ""}`} value={fmtNetTHB(commission.amount)} />}
            </dl>
            {slip && <p className={cn(SUB, "mt-2")}>{slip}</p>}
          </Section>
        </Card>

        <Card className={cn(DETAIL_CARD, "md:col-start-1 md:row-span-2 md:row-start-1")}>
          <Section title="Guest">
            {b.guest_phone && <PhoneLink phone={b.guest_phone} />}
            {b.guest_email && <MailLink email={b.guest_email} />}
          </Section>
          {homestay && (
            <Section title="Homestay">
              <p className={BIG}>{homestay.name}</p>
              <p className={SUB}>{house}</p>
              <HomestayLink slug={homestay.slug} isActive={homestay.is_active} />
            </Section>
          )}
          {host && (
            <Section title="Host">
              <Link href={`/admin/hosts/${host.id}`} className={NAME_LINK}>
                {host.name}
                <ChevronRight className="size-4 text-earth-600" aria-hidden />
              </Link>
              {host.phone && <PhoneLink phone={host.phone} />}
            </Section>
          )}
          <Section title="Booking code">
            <p className={BIG}>{bookingCode(b.group_id ?? b.id)}</p>
            {!recorded && <p className={SUB}>In the guest’s and host’s messages</p>}
          </Section>
        </Card>

        <section aria-labelledby="activity" className="min-w-0 max-md:mt-2 md:col-start-2 md:row-start-2">
          <h2 id="activity" className="text-sm font-medium text-earth-900">Activity</h2>
          <Card className={cn(TABLE_CARD, "mt-2 text-sm text-earth-800 shadow-none")}>
            <ActivityList logs={detail.logs} href={`/admin/logs?booking_id=${b.id}`} more="Details in Logs" />
          </Card>
        </section>
      </div>
    </div>
  );
}
