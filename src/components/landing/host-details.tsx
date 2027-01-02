"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { ArrowRight, ChartNoAxesColumn, Check, CircleCheckBig, MessageCircleQuestion, ReceiptText } from "lucide-react";
import { cn } from "@/lib/utils";
import { nw } from "./info-page";

const H3 = "mt-12 text-2xl leading-snug font-bold text-ink lg:mt-20 lg:text-3xl";
const BODY = "text-[15px] leading-relaxed text-pretty text-ink-2";
const PICTURE = "w-full rounded-xl bg-white p-4 shadow-soft";
const PICTURE_TITLE = "flex items-center gap-2 text-sm font-semibold text-ink";

export function HostSignUp({ className }: { className?: string }) {
  const t = useTranslations("home.hosts");
  return (
    <Link
      href="/register"
      className={cn(
        "inline-flex h-12 shrink-0 items-center gap-2 rounded-full bg-pine px-6 text-[15px] font-semibold whitespace-nowrap text-white transition-colors outline-none hover:bg-pine-hover focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2",
        className,
      )}
    >
      {t("bannerCta")}
      <ArrowRight size={18} aria-hidden="true" />
    </Link>
  );
}

/** The slip check as api/verify-slip does it: amount, receiver, reuse. */
function SlipPicture() {
  const t = useTranslations("home.hosts");
  return (
    <div className={PICTURE}>
      <p className={PICTURE_TITLE}>
        <ReceiptText strokeWidth={1.75} className="size-4 text-pine" />
        {t("slipTitle")}
      </p>
      <ul className="mt-3 space-y-2 text-sm text-ink-2">
        {(["slipAmount", "slipAccount", "slipUnused"] as const).map((key) => (
          <li key={key} className="flex items-center gap-2">
            <Check strokeWidth={1.75} className="size-4 shrink-0 text-pine" />
            {t(key)}
          </li>
        ))}
      </ul>
      <p className="mt-3.5 flex h-9 items-center justify-center gap-1.5 rounded-full bg-pine-mist text-sm font-semibold text-pine">
        <CircleCheckBig strokeWidth={1.75} className="size-4" />
        {t("slipDone")}
      </p>
    </div>
  );
}

// A bar starts on column `from` and covers `nights`.
const STAYS = [
  { house: "calHouse1", bars: [{ by: "calWebsite", from: 1, nights: 2 }, { by: "calPhone", from: 4, nights: 2 }] },
  { house: "calHouse2", bars: [{ by: "calOtherSite", from: 2, nights: 3 }] },
  { house: "calHouse3", bars: [{ by: "calWalkIn", from: 1, nights: 2 }, { by: "calWebsite", from: 3, nights: 3 }] },
] as const;

/** The host calendar: a row per house, a column per night, bookings from every channel. */
function CalendarPicture() {
  const t = useTranslations("home.hosts");
  return (
    <div className={cn(PICTURE, "px-3")}>
      <div className="grid grid-cols-[3.75rem_repeat(5,minmax(0,1fr))] items-center gap-y-1.5">
        <span />
        {/* Written out, not formatted: Chrome has no short Thai weekdays, so Intl differs from the server (React #418). */}
        {t("calDays").split(" ").map((day, i) => (
          <span key={day} className="text-center text-xs leading-4 text-ink-2">
            {day}
            <b className="block text-sm font-semibold text-ink">{8 + i}</b>
          </span>
        ))}
        {STAYS.map(({ house, bars }) => (
          <div key={house} className="contents">
            <span className="truncate pr-1 text-[13px] font-medium text-ink">{t(house)}</span>
            <div className="col-span-5 grid h-9 grid-cols-5 items-center border-t border-line">
              {bars.map(({ by, from, nights }) => (
                <span
                  key={from}
                  style={{ gridColumn: `${from} / span ${nights}`, gridRow: 1 }}
                  className={cn(
                    "mx-0.5 truncate rounded-md px-1.5 text-xs leading-7 font-medium",
                    by === "calWebsite" ? "bg-pine text-white" : "bg-mist-2 text-ink",
                  )}
                >
                  {t(by)}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Bars without amounts: no figure here is real. Income less costs is the profit. */
function MonthPicture() {
  const t = useTranslations("home.hosts");
  const bars = [
    { key: "monthIncome", width: "w-full", color: "bg-pine/45" },
    { key: "monthCosts", width: "w-[36%]", color: "bg-line-strong/50" },
    { key: "monthProfit", width: "w-[64%]", color: "bg-pine" },
  ] as const;
  return (
    <div className={PICTURE}>
      <p className={PICTURE_TITLE}>
        <ChartNoAxesColumn strokeWidth={1.75} className="size-4 text-pine" />
        {t("monthTitle")}
      </p>
      <div className="mt-3 space-y-3">
        {bars.map(({ key, width, color }) => (
          <div key={key}>
            <p className={cn("text-[13px] leading-5", key === "monthProfit" ? "font-semibold text-ink" : "text-ink-2")}>{t(key)}</p>
            <div className={cn("mt-1 h-3 rounded-full", width, color)} />
          </div>
        ))}
      </div>
    </div>
  );
}

const GROUPS = [
  { title: "bookedTitle", Picture: SlipPicture, points: [["pageTitle", "pageDesc"], ["riskTitle", "riskDesc"]] },
  { title: "dailyTitle", Picture: CalendarPicture, points: [["calendarTitle", "calendarDesc"], ["dayTitle", "dayDesc"]] },
  { title: "moneyTitle", Picture: MonthPicture, points: [["pricingTitle", "pricingDesc"], ["numbersTitle", "numbersDesc"]] },
] as const;

// `free`: the trial runs from the approval (freeTrialEndsAt in lib/plan-expiry.ts) until a plan is due.
const STEPS = [
  { title: "signUpTitle", desc: "signUpDesc", free: false },
  { title: "approvedTitle", desc: "approvedDesc", free: true },
  { title: "setUpTitle", desc: "setUpDesc", free: true },
  { title: "pickPlanTitle", desc: "pickPlanDesc", free: false },
] as const;

const PLANS = [["commissionTitle", "commissionDesc"], ["monthlyTitle", "monthlyDesc"]] as const;

/** Under the host banner (owner's approved mock, 2027-01-02): what a host gets, how to start, what comes after the trial. No prices, by the owner's choice. */
export function HostDetails() {
  const t = useTranslations("home.hosts");

  return (
    <>
      <h3 className={H3}>{t("getTitle")}</h3>
      <p className="mt-1 text-sm text-ink-2">{t("sampleNote")}</p>
      <div className="mt-5 grid gap-10 lg:mt-8 lg:grid-cols-3 lg:gap-8">
        {GROUPS.map(({ title, Picture, points }) => (
          <div key={title}>
            {/* Drawn examples; the points under them say the same in words. */}
            <div aria-hidden="true" className="flex items-center rounded-2xl bg-mist p-4 lg:h-[232px] lg:p-5">
              <Picture />
            </div>
            <h4 className="mt-5 text-lg font-bold text-pine">{t(title)}</h4>
            <dl className="mt-3 space-y-4">
              {points.map(([point, desc]) => (
                <div key={point}>
                  <dt className="text-base font-semibold text-ink">{t(point)}</dt>
                  <dd className={cn("mt-1", BODY)}>{t.rich(desc, { nw })}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
      <div className="mt-10 flex items-start gap-3 border-t border-line pt-6 lg:items-center">
        <MessageCircleQuestion strokeWidth={1.75} aria-hidden="true" className="mt-0.5 size-6 shrink-0 text-pine lg:mt-0" />
        <p className={BODY}>
          <strong className="font-semibold text-ink">{t("aiTitle")}</strong>{" "}
          <span className="block lg:ml-1 lg:inline">{t.rich("aiDesc", { nw })}</span>
        </p>
      </div>

      <h3 className={H3}>{t("startTitle")}</h3>
      {/* From lg the trial is a bar over steps 2 and 3; on phones it is the thick line beside them. */}
      <div aria-hidden="true" className="mt-8 hidden grid-cols-4 items-center lg:grid">
        <span className="h-0.5 bg-line" />
        <span className="col-span-2 flex h-10 items-center rounded-full bg-pine px-5 text-[15px] font-semibold text-white">{t("freeBar")}</span>
        <span className="h-0.5 bg-line" />
      </div>
      <ol className="mt-6 lg:mt-5 lg:grid lg:grid-cols-4">
        {STEPS.map(({ title, desc, free }, i) => (
          <li key={title} className="relative pb-7 pl-12 last:pb-0 lg:pr-6 lg:pb-0 lg:pl-0">
            {i < STEPS.length - 1 && (
              <span
                aria-hidden="true"
                className={cn("absolute top-4 bottom-[-1rem] lg:hidden", free ? "left-[13px] w-1.5 bg-pine" : "left-[15px] w-0.5 bg-line")}
              />
            )}
            {/* The list is ordered for screen readers already; the number is for the eye. */}
            <span
              aria-hidden="true"
              className={cn(
                "absolute top-0 left-0 flex size-8 items-center justify-center rounded-full text-sm font-bold lg:static lg:size-7 lg:text-[13px]",
                free ? "bg-pine text-white" : "bg-pine-mist text-pine",
              )}
            >
              {i + 1}
            </span>
            {title === "approvedTitle" && (
              <span className="mb-1.5 inline-flex h-7 items-center rounded-full bg-pine px-3 text-[13px] font-semibold text-white lg:hidden">{t("freeBar")}</span>
            )}
            <h4 className={cn("text-base font-semibold text-ink lg:mt-2.5", title !== "approvedTitle" && "pt-1 lg:pt-0")}>{t(title)}</h4>
            <p className={cn("mt-0.5 max-w-[15rem]", BODY)}>{t.rich(desc, { nw })}</p>
          </li>
        ))}
      </ol>

      <div className="mt-12 border-t border-line pt-8 lg:grid lg:grid-cols-4">
        <h3 className="text-lg font-bold text-ink">{t("afterTitle")}</h3>
        <dl className="mt-4 grid gap-5 lg:col-span-3 lg:mt-0 lg:grid-cols-2 lg:gap-8">
          {PLANS.map(([plan, desc]) => (
            <div key={plan}>
              <dt className="text-base font-semibold text-ink">{t(plan)}</dt>
              <dd className={cn("mt-1", BODY)}>{t.rich(desc, { nw })}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-6 lg:col-span-3 lg:col-start-2 lg:mt-7 lg:flex lg:items-center lg:justify-between lg:gap-8">
          <p className="max-w-md text-sm leading-relaxed text-pretty text-ink-2">{t.rich("afterNote", { nw })}</p>
          <HostSignUp className="mt-5 lg:mt-0" />
        </div>
      </div>
    </>
  );
}
