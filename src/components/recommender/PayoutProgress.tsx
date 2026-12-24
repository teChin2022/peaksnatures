"use client";

import { useTranslations } from "next-intl";
import { fmtTHB } from "./shared";

interface Props {
  paid: number;
  pending: number;
}

/** Paid against pending at a glance; PaidPending under it says the same in words, so this is decoration to a screen reader. */
export function PayoutBar({ paid, pending }: Props) {
  if (paid + pending === 0) return null;
  return (
    <div aria-hidden="true" className="mt-4 flex h-2.5 gap-0.5 overflow-hidden rounded-full">
      {paid > 0 && <span className="min-w-1 basis-0 bg-pine" style={{ flexGrow: paid }} />}
      {pending > 0 && <span className="min-w-1 basis-0 bg-amber-500" style={{ flexGrow: pending }} />}
    </div>
  );
}

export function PaidPending({ paid, pending, className }: Props & { className: string }) {
  const t = useTranslations("recommenderStats");
  if (paid + pending === 0) return null;
  const amount = "font-semibold text-ink tabular-nums";
  return (
    <p className={`flex flex-wrap text-ink-2 ${className}`}>
      {paid > 0 && (
        <span className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-pine" />
          {t("paid")} <b className={amount}>{fmtTHB(paid)}</b>
        </span>
      )}
      {pending > 0 && (
        <span className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-amber-500" />
          {t("pending")} <b className={amount}>{fmtTHB(pending)}</b>
        </span>
      )}
    </p>
  );
}
