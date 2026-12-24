"use client";

import { useState, useCallback, useRef } from "react";
import Link from "next/link";
import { CheckCircle2, ChevronRight, PenLine } from "lucide-react";
import { parseISO } from "date-fns";
import { useTranslations, useLocale } from "next-intl";
import { Turnstile, type TurnstileInstance } from "@marsidev/react-turnstile";
import { GuestLookupCard, LookupEmpty } from "@/components/booking/guest-lookup-card";
import { fmtStayArrow } from "@/components/booking/stay-text";
import { TOOL_CARD, TOOL_H2, TOOL_LINK, TOOL_OUTLINE, TOOL_PRIMARY, TOOL_RING } from "@/components/booking/tool-classes";
import { ReviewFormInline } from "@/components/reviews/review-form-inline";
import { isValidEmail, isValidPhone } from "@/lib/utils";

interface EligibleBooking {
  id: string;
  guest_name: string;
  guest_email: string;
  room_name: string;
  check_in: string;
  check_out: string;
  num_guests: number;
  total_price: number;
  created_at: string;
}

interface ReviewSubmissionProps {
  homestayId: string;
  homestayName: string;
  homestaySlug: string;
}

export function ReviewSubmission({ homestayId, homestayName, homestaySlug }: ReviewSubmissionProps) {
  const t = useTranslations("reviewsPage");
  const tc = useTranslations("common");
  const locale = useLocale();

  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const canLookup = isValidPhone(phone) && isValidEmail(email);
  const [loading, setLoading] = useState(false);
  const [bookings, setBookings] = useState<EligibleBooking[] | null>(null);
  const [selectedBooking, setSelectedBooking] = useState<EligibleBooking | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileError, setTurnstileError] = useState(false);
  const [turnstileVerified, setTurnstileVerified] = useState(false);
  const turnstileRef = useRef<TurnstileInstance>(null);

  const handleLookup = useCallback(async () => {
    if (!canLookup || loading) return;
    setLoading(true);
    setBookings(null);
    setSelectedBooking(null);

    try {
      const res = await fetch("/api/reviews/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          homestay_id: homestayId,
          phone,
          email: email.trim(),
          turnstileToken: turnstileToken || "",
        }),
      });
      const data = await res.json();
      if (res.status === 403) {
        turnstileRef.current?.reset();
        setTurnstileToken(null);
        setTurnstileVerified(false);
        setBookings([]);
        return;
      }
      setTurnstileVerified(true);
      setBookings(data.bookings || []);
    } catch {
      setBookings([]);
    } finally {
      setLoading(false);
    }
  }, [canLookup, phone, email, homestayId, loading, turnstileToken]);

  const handleSuccess = useCallback(() => {
    setSubmitted(true);
  }, []);

  const handleWriteAnother = useCallback(() => {
    setSubmitted(false);
    setSelectedBooking(null);
    setBookings(null);
    setPhone("");
    setEmail("");
    setTurnstileToken(null);
    setTurnstileVerified(false);
    turnstileRef.current?.reset();
  }, []);

  const stayOf = (booking: EligibleBooking) => fmtStayArrow(parseISO(booking.check_in), parseISO(booking.check_out), locale);

  // Success state
  if (submitted) {
    return (
      <section className={`${TOOL_CARD} py-9 text-center`}>
        <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-pine-mist">
          <CheckCircle2 aria-hidden className="size-7 text-pine" />
        </span>
        <h2 className="mt-4 text-xl font-bold text-ink">{t("thankYou")}</h2>
        <p className="mx-auto mt-2 max-w-[46ch] text-[15px] leading-relaxed text-balance text-ink-2">{t("reviewSubmittedDesc")}</p>
        <div className="mx-auto mt-6 flex max-w-xl flex-col gap-2.5 sm:flex-row-reverse">
          <Link href={`/${homestaySlug}`} className={`${TOOL_PRIMARY} py-3 leading-snug sm:flex-1`}>
            {t("backToHomestayBtn", { name: homestayName })}
          </Link>
          <button type="button" onClick={handleWriteAnother} className={`${TOOL_OUTLINE} sm:w-auto sm:whitespace-nowrap`}>
            {t("writeAnother")}
          </button>
        </div>
      </section>
    );
  }

  // Review form (booking selected)
  if (selectedBooking) {
    return (
      <>
        <section className={TOOL_CARD}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm text-ink-2">{t("reviewFor")}</p>
              <h2 className={TOOL_H2}>{selectedBooking.room_name}</h2>
              <p className="text-sm text-ink-2">{stayOf(selectedBooking)}</p>
            </div>
            <button type="button" onClick={() => setSelectedBooking(null)} className={`${TOOL_LINK} -mt-2 whitespace-nowrap`}>
              {t("changeBooking")}
            </button>
          </div>
        </section>

        <ReviewFormInline
          bookingId={selectedBooking.id}
          guestEmail={selectedBooking.guest_email}
          homestayId={homestayId}
          onSuccess={handleSuccess}
        />
      </>
    );
  }

  return (
    <>
      <GuestLookupCard
        phone={phone}
        email={email}
        onPhone={setPhone}
        onEmail={setEmail}
        onSearch={handleLookup}
        label={t("lookupButton")}
        loadingLabel={t("lookupLoading")}
        loading={loading}
        ready={canLookup && (turnstileVerified || !!turnstileToken || turnstileError)}
        found={!!bookings?.length}
        challenge={
          // Hidden once solved or verified.
          !turnstileToken && !turnstileVerified && (
            <Turnstile
              ref={turnstileRef}
              siteKey={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY!}
              onSuccess={(token) => setTurnstileToken(token)}
              onExpire={() => setTurnstileToken(null)}
              onError={() => { setTurnstileToken(null); setTurnstileError(true); }}
              options={{ theme: "light", size: "normal" }}
            />
          )
        }
      />

      {bookings !== null && bookings.length === 0 && <LookupEmpty>{t("noEligibleBookings")}</LookupEmpty>}

      {bookings !== null && bookings.length > 0 && (
        <section className={TOOL_CARD}>
          <div className="flex items-center gap-3">
            <PenLine aria-hidden className="size-6 shrink-0 text-pine" />
            <h2 className={TOOL_H2}>{t("selectBooking")}</h2>
          </div>
          <div className="mt-3 divide-y divide-line">
            {bookings.map((booking) => (
              <button
                key={booking.id}
                type="button"
                onClick={() => setSelectedBooking(booking)}
                className={`flex min-h-16 w-full cursor-pointer items-center justify-between gap-3 py-3 text-left ${TOOL_RING}`}
              >
                <span>
                  <span className="block text-[15px] font-bold text-ink">{booking.room_name}</span>
                  <span className="text-sm text-ink-2">
                    {stayOf(booking)} · {booking.num_guests} {tc(booking.num_guests > 1 ? "guests" : "guest")}
                  </span>
                </span>
                <ChevronRight aria-hidden className="size-5 shrink-0 text-pine" />
              </button>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
