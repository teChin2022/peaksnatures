"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { ArrowUpRight, ChevronRight } from "lucide-react";
import { StatusBadge } from "@/components/admin/status-badge";
import { LINK, TOP_UP } from "@/app/dashboard/billing/plan-cards";
import { CARD, PRIMARY } from "@/components/dashboard/edit-panel";
import { Button } from "@/components/ui/button";
import { fmtNetTHB, fmtTHB } from "@/lib/format-currency";
import { cn } from "@/lib/utils";
import type { GuestAiSettings, PageData } from "./data";
import { MailTeam } from "./mail-team";
import { SwitchRow } from "./switch-row";

const GO = cn(LINK, "inline-flex min-h-11 items-center gap-1 lg:min-h-9");
const BIG = "text-xl leading-[1.45] font-semibold text-earth-900 lg:text-[22px]";

function Figure({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("border-earth-100 px-4 pt-3 pb-3.5 text-xs text-earth-700 lg:px-5 lg:pt-[22px] lg:pb-[18px]", className)}>
      <dt>{label}</dt>
      <dd className="tabular-nums [&>small]:block [&>small]:text-xs">{children}</dd>
    </div>
  );
}

/** Why guests get no answer although it is on, and what the host can do about it. */
function Stopped({ data, cap }: { data: PageData; cap: number }) {
  const t = useTranslations("guestAi");
  if (!data.stop) return null;
  const [title, body, action] = {
    host_cap: [t("stopHostCap", { cap }), t("stopCapBody"), <MailTeam key="more" label={t("askMore")} />],
    platform_cap: [t("stopPlatformCap"), t("stopCapBody"), null],
    wallet_low: [
      t("stopWallet"),
      data.walletFloor > 0 ? t("stopWalletFloor", { left: fmtNetTHB(data.walletAfter), floor: fmtTHB(data.walletFloor) }) : t("stopWalletBody"),
      <Button key="top-up" asChild className={PRIMARY}><Link href={TOP_UP}>{t("topUp")}</Link></Button>,
    ],
    platform_off: [t("stopPlatform"), t("stopPlatformBody"), null],
  }[data.stop];
  return (
    <div role="status" className="mx-4 mb-4 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm text-amber-800 lg:col-span-full lg:row-start-2 lg:mx-6 lg:mb-[18px] lg:flex lg:items-center lg:justify-between lg:gap-4">
      <div>
        <p className="font-semibold">{title}</p>
        <p>{body}</p>
      </div>
      {action && <div className="mt-2.5 shrink-0 lg:mt-0">{action}</div>}
    </div>
  );
}

/** On or off, why it stopped, and what it has done and cost. */
export function StatusCard({ data, settings, onEnabled }: { data: PageData; settings: GuestAiSettings; onEnabled: (on: boolean) => void }) {
  const t = useTranslations("guestAi");
  const { usage, pricePerReply: price } = data;
  const cap = settings.daily_reply_cap;
  const on = settings.enabled;
  const stop = on ? data.stop : null;
  const used = on || usage.month > 0;
  const big = { b: (text: ReactNode) => <b className={BIG}>{text}</b> };
  return (
    <section className={cn(CARD, "mt-4 lg:mt-5 lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]")}>
      <div className="flex flex-col justify-center lg:p-2">
        <SwitchRow
          id="ai-enabled"
          main
          label={t("enabledLabel")}
          badge={<StatusBadge status="" tone={!on ? "muted" : stop ? "amber" : "brand"} label={t(!on ? "badgeOff" : stop ? "badgePaused" : "badgeOn")} className="align-[1px]" />}
          text={t(!on ? "enabledOff" : stop === "platform_off" ? "enabledHidden" : "enabledOn")}
          checked={on}
          onChange={onEnabled}
        />
        {on && !stop && data.slug && (
          <p className="-mt-1.5 flex flex-wrap items-center gap-x-2.5 px-4 pb-2 text-xs text-earth-700 lg:-mt-2">
            <a href={`/${data.slug}/book`} target="_blank" rel="noopener noreferrer" className={GO}>{t("tryIt")}<ArrowUpRight className="h-4 w-4" aria-hidden /></a>
            <span>{t("tryNote")}</span>
          </p>
        )}
      </div>
      {stop && <Stopped data={data} cap={cap} />}
      <dl className={cn("grid grid-cols-2 border-t border-earth-200 lg:border-t-0 lg:border-l", used && "lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_minmax(0,1.15fr)]")}>
        <Figure label={t(on ? "today" : "cap")} className={used ? "max-lg:col-span-full max-lg:border-b" : undefined}>
          {on ? t.rich("todayCount", { count: usage.today, cap, b: (text) => <b className={cn(BIG, "text-[28px] leading-[1.3] lg:leading-[1.45]")}>{text}</b> }) : t.rich("capCount", { cap, ...big })}
          {on ? (
            <span aria-hidden className="mt-1.5 block h-2 overflow-hidden rounded-full bg-earth-100">
              {usage.today > 0 && <span className={cn("block h-full min-w-1 rounded-full", usage.today >= cap ? "bg-amber-600" : "bg-brand")} style={{ width: `${Math.min(usage.today / cap, 1) * 100}%` }} />}
            </span>
          ) : <small>{t("capNote")}</small>}
        </Figure>
        {used && <Figure label={t("month")} className="lg:border-l">{t.rich("monthCount", { count: usage.month, ...big })}</Figure>}
        <Figure label={t(price > 0 && used ? "monthCost" : "cost")} className="border-l">
          <b className={BIG}>{price <= 0 ? t("free") : used ? fmtTHB(usage.monthCost) : `฿${price.toFixed(2)}`}</b>
          <small>{price <= 0 ? t("trial") : used ? t("priceEach", { price: price.toFixed(2) }) : t("perReply")}</small>
        </Figure>
      </dl>
      {price > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 border-t border-earth-200 px-4 pt-2.5 pb-0.5 text-xs text-earth-700 lg:col-span-full lg:px-6 lg:py-1">
          <span>{t("chargeNote")}</span>
          <Link href="/dashboard/wallet" className={cn(GO, "text-xs")}>{t("seeWallet")}<ChevronRight className="h-4 w-4" aria-hidden /></Link>
        </div>
      )}
    </section>
  );
}
