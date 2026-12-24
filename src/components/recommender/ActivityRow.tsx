"use client";

import { useTranslations } from "next-intl";
import { fmtTHB } from "./shared";

export type PayoutStatus = "pending" | "paid" | "cancelled";

interface ActivityRowProps {
  code: string;
  homestayName: string;
  dateLabel: string;
  amount: number;
  status: PayoutStatus;
}

const STATUS = {
  paid: { label: "statusPaid", tone: "bg-pine-mist text-pine" },
  pending: { label: "statusPending", tone: "bg-amber-50 text-amber-800" },
  cancelled: { label: "statusCancelled", tone: "bg-mist-2 text-ink-2" },
} as const;

export function ActivityRow({ code, homestayName, dateLabel, amount, status }: ActivityRowProps) {
  const t = useTranslations("recommenderStats");
  const isCancelled = status === "cancelled";
  // Nothing was earned, so there is nothing to be paid or pending.
  const isZero = amount === 0 && !isCancelled;
  const { label, tone } = STATUS[status];

  return (
    <li className="flex items-center justify-between gap-4 py-3.5">
      <div className="min-w-0">
        <p className="truncate text-base font-semibold text-ink">{code}</p>
        <p className="text-sm leading-relaxed text-ink-2">
          {homestayName} · {dateLabel}
        </p>
      </div>
      <div className="shrink-0 text-right">
        <p className={`text-base font-semibold tabular-nums ${isCancelled ? "text-ink-2 line-through" : isZero ? "text-ink-2" : "text-ink"}`}>
          {fmtTHB(amount)}
        </p>
        {!isZero && (
          <p className="mt-0.5">
            <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${tone}`}>{t(label)}</span>
          </p>
        )}
      </div>
    </li>
  );
}
