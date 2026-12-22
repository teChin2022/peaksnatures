import Image from "next/image";
import { CalendarDays, CheckCircle2, LogIn, LogOut, MessageCircle, ReceiptText, Wallet } from "lucide-react";
import { getTranslations } from "next-intl/server";

interface HowToBookBandProps {
  /** A photo of the homestay beside the text; the band goes without one when there is none. */
  imageUrl: string | null;
  checkInTime: string | null;
  checkOutTime: string | null;
  /** hosts.cancellation_days: free cancellation up to this many days before check-in; 0 means no such promise. */
  cancellationDays: number;
  /** The host takes quick bookings only and confirms by hand, so nothing here may promise an automatic check. */
  quickOnly: boolean;
}

/**
 * The end of /book (redesign 2026-12-22): booking in three steps, worded for the host's booking mode, and what a guest
 * checks last: the stay times when the host set them, and how cancelling works. With no window (0 days) it says to
 * contact the host and promises nothing, as the homestay page does (owner, 2026-12-16).
 */
export async function HowToBookBand({ imageUrl, checkInTime, checkOutTime, cancellationDays, quickOnly }: HowToBookBandProps) {
  const t = await getTranslations("bookPage");
  const tb = await getTranslations("booking");
  const tr = await getTranslations("rooms");
  const steps = [
    { Icon: CalendarDays, title: t("how1"), body: t("how1Body") },
    { Icon: Wallet, title: t("how2"), body: t("how2Body") },
    quickOnly ? { Icon: MessageCircle, title: t("how3Quick"), body: tr("paymentStepHostConfirms") } : { Icon: ReceiptText, title: t("how3"), body: tr("paymentStepAutoConfirm") },
  ];
  const facts = [
    ...(checkInTime ? [{ Icon: LogIn, text: tb("checkInTime", { time: checkInTime }) }] : []),
    ...(checkOutTime ? [{ Icon: LogOut, text: tb("checkOutTime", { time: checkOutTime }) }] : []),
    {
      Icon: CheckCircle2,
      text: cancellationDays > 0 ? tb("cancellationPolicyNote", { days: cancellationDays }) : tr.rich("cancellationNone", { nw: (chunks) => <span className="whitespace-nowrap">{chunks}</span> }),
    },
  ];

  return (
    <section aria-labelledby="before-you-stay" className={`mt-6 overflow-hidden rounded-[18px] bg-white shadow-soft ${imageUrl ? "lg:grid lg:grid-cols-[34%_1fr]" : ""}`}>
      {imageUrl && (
        <div className="relative h-40 bg-mist-2 lg:h-auto">
          <Image src={imageUrl} alt="" fill sizes="(min-width: 1024px) 420px, 100vw" className="object-cover" />
        </div>
      )}
      <div className="px-4 py-5 md:p-6 lg:px-8 lg:py-7">
        <h2 id="before-you-stay" className="text-lg font-bold text-ink lg:text-[22px]">
          {t("howTitle")}
        </h2>
        <ol className="mt-4 grid gap-3.5 lg:grid-cols-3 lg:gap-5">
          {steps.map(({ Icon, title, body }, i) => (
            <li key={title} className="flex items-start gap-3 text-sm leading-normal">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-pine text-white">
                <Icon aria-hidden className="size-5" />
              </span>
              <p className="min-w-0 text-ink-2">
                <b className="block text-[15px] font-bold text-ink">
                  {i + 1} {title}
                </b>
                {body}
              </p>
            </li>
          ))}
        </ol>
        <ul className="mt-[18px] grid gap-2.5 border-t border-line pt-4 text-sm text-ink lg:flex lg:flex-wrap lg:gap-x-8">
          {facts.map(({ Icon, text }, i) => (
            <li key={i} className="flex items-center gap-2.5">
              <Icon aria-hidden className="size-[18px] shrink-0 text-pine" />
              <span>{text}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
