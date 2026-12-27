import Link from "next/link";
import { ArrowLeft, ChevronRight, ExternalLink, Mail, Phone, TriangleAlert } from "lucide-react";
import { fmtBangkokTime } from "@/lib/format-date";
import { cn } from "@/lib/utils";
import { stamp } from "@/app/admin/dates";

/** The pieces of an admin page about one thing: a host, a booking. */

export const LINK = "underline-offset-3 hover:text-brand hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand rounded";
export const BIG = "text-base font-semibold text-earth-900 lining-nums";
export const SUB = "text-sm text-earth-600 lining-nums wrap-anywhere";
/** Beside its history: what the thing is, then what happened to it. */
export const DETAIL_CARD = "gap-0 self-start divide-y divide-earth-100 border-earth-100 py-0 text-sm text-earth-800 shadow-none";

export function BackLink({ href, children }: { href: string; children: string }) {
  return (
    <Link
      href={href}
      className="-mt-2 inline-flex min-h-11 items-center gap-1.5 rounded text-sm text-earth-600 hover:text-brand focus:outline-none focus-visible:ring-2 focus-visible:ring-brand md:mt-0 md:mb-2.5 md:min-h-0"
    >
      <ArrowLeft className="size-4" aria-hidden />
      {children}
    </Link>
  );
}

/** Said before anything else on the page, with the one thing to do about it. */
export function DetailAlert({ tone, title, text, action }: { tone: "warn" | "bad"; title: string; text: string; action?: React.ReactNode }) {
  const color = tone === "bad" ? "text-red-700" : "text-amber-800";
  return (
    <div
      role="note"
      className={cn(
        "mt-3.5 grid grid-cols-[16px_minmax(0,1fr)] gap-x-2.5 gap-y-1 rounded-xl border px-4 py-3.5 text-sm text-earth-800 lining-nums md:grid-cols-[16px_minmax(0,1fr)_auto] md:items-center",
        tone === "bad" ? "border-red-200 bg-red-50" : "border-amber-200 bg-amber-50",
      )}
    >
      <TriangleAlert className={cn("mt-[3px] size-[15px] self-start", color)} aria-hidden />
      <div>
        <p className={cn("font-semibold", color)}>{title}</p>
        <p className="max-w-[70ch]">{text}</p>
      </div>
      {action}
    </div>
  );
}
/** The look of DetailAlert's `action`, on a Button asChild. */
export const ALERT_ACTION = "mt-2 h-11 border-earth-200 text-earth-800 shadow-none max-md:col-start-2 max-md:justify-self-start md:mt-0 md:h-9";

export function Section({ title, action, className, children }: { title: string; action?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <section className={cn("px-4 py-3.5 md:px-5", action && "pt-2 md:pt-2.5", className)}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xs font-medium text-earth-600">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

const CONTACT = cn(LINK, "flex min-h-8 w-fit items-center gap-2 md:min-h-[26px]");
export const PhoneLink = ({ phone }: { phone: string }) => (
  <a href={`tel:${phone}`} className={cn(CONTACT, "lining-nums")}>
    <Phone className="size-[15px] shrink-0 text-earth-600" aria-hidden />{phone}
  </a>
);
export const MailLink = ({ email }: { email: string }) => (
  <a href={`mailto:${email}`} className={cn(CONTACT, "wrap-anywhere")}>
    <Mail className="size-[15px] shrink-0 text-earth-600" aria-hidden />{email}
  </a>
);

/** The homestay's public page; its address alone while guests cannot open it. */
export function HomestayLink({ slug, isActive }: { slug: string; isActive: boolean }) {
  if (!isActive) return <p className={SUB}>/{slug}</p>;
  return (
    <a href={`/${slug}`} target="_blank" rel="noopener noreferrer" className={cn(LINK, "inline-flex min-h-8 items-center gap-1.5 wrap-anywhere md:min-h-[26px]")}>
      /{slug}
      <ExternalLink className="size-[13px] shrink-0 text-earth-600" aria-hidden />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}

// ============================================================
// History
// ============================================================

export const LEDGER_ROW = "grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 px-4 py-[11px] md:grid-cols-[104px_minmax(0,1fr)_84px_84px] md:gap-x-4 md:px-5 md:py-2.5";
/** On a phone, a small line under the row's first one. */
export const PHONE_SMALL = "text-earth-600 lining-nums tabular-nums max-md:text-xs";

export const Empty = ({ children }: { children: string }) => <p className="px-4 py-7 text-center text-earth-600">{children}</p>;
export const What = ({ title, note }: { title: string; note?: string }) => (
  <span className="min-w-0 wrap-anywhere">
    <span className="font-medium">{title}</span>
    {note && <span className="block text-xs text-earth-600 lining-nums">{note}</span>}
  </span>
);

/** What happened and who did it, newest first, with the way to the rest in Logs. */
export function ActivityList({ logs, href, more }: { logs: { id: string; title: string; done_by: string; created_at: string }[]; href: string; more: string }) {
  if (!logs.length) return <Empty>No recorded activity.</Empty>;
  return (
    <>
      <ul className="divide-y divide-earth-100">
        {logs.map((l) => (
          <li key={l.id} className={cn(LEDGER_ROW, "md:grid-cols-[104px_minmax(0,1fr)_auto]")}>
            <span className={cn(PHONE_SMALL, "max-md:order-3")} title={fmtBangkokTime(l.created_at)}>{stamp(l.created_at)}</span>
            <What title={l.title} />
            <span className="text-right text-earth-600">{l.done_by}</span>
          </li>
        ))}
      </ul>
      <Link
        href={href}
        className="flex min-h-11 items-center gap-1 border-t border-earth-100 px-4 font-medium text-brand hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand md:px-5"
      >
        {more}
        <ChevronRight className="size-4" aria-hidden />
      </Link>
    </>
  );
}
