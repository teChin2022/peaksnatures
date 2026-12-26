import { useTranslations } from "next-intl";
import { Globe, PenLine, Zap } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { bookingType, type BookingOrigin } from "./bookings";

const LOOK = {
  web: [Globe, "bg-earth-100 text-earth-800"],
  quick: [Zap, "bg-earth-800 text-white"],
  recorded: [PenLine, "bg-brand-100 text-brand-700"],
} as const;

/** How a booking came in. Filled, with an icon, so it never reads as a status. `full` says who recorded it. */
export function BookingTypeTag({ booking, full }: { booking: BookingOrigin; full?: boolean }) {
  const t = useTranslations("dashboard");
  const type = bookingType(booking);
  const [Icon, look] = LOOK[type];
  // "booking_com" → t("sourceBookingCom"): the platform a host-entered booking came from.
  const source = () =>
    t(`source${booking.booking_source!.split("_").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join("")}` as Parameters<typeof t>[0]);
  return (
    <Badge data-booking-type={type} className={cn("border-0 py-0 leading-5", look)}>
      <Icon aria-hidden />
      {type === "web" ? t("typeWebsite") : type === "quick" ? t("typeQuick") : full ? t("bookingRecordedFrom", { source: source() }) : source()}
    </Badge>
  );
}
