import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronRight, CircleCheck, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { isAdmin } from "@/lib/admin";
import { BILLING_TIME_ZONE } from "@/lib/billing-dates";
import { fmtNetTHB, fmtTHB } from "@/lib/format-currency";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { Card } from "@/components/ui/card";
import { AdminDemandSection } from "@/components/admin/admin-demand-section";
import { SectionLoadError } from "@/components/admin/load-error";
import { PageHeader } from "@/components/admin/page-header";
import { runTime } from "./attention";
import { getAttention, getMonthSoFar, type MonthSoFar } from "./data";
import { IncomeChart } from "./income-chart";
import { getPlatformRevenue, monthLabel, type RevenueMonth } from "./revenue/data";

const H2 = "font-serif text-xl leading-[1.3] text-earth-900";
const CARD = "gap-0 overflow-hidden border-earth-100 bg-white py-0 shadow-none";
const ROW_LINK =
  "transition-colors hover:bg-earth-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand";

/** Each section stands alone: one failed read says so in its own card and never shows as a zero. */
async function load<T>(what: string, read: Promise<T>): Promise<T | null> {
  try {
    return await read;
  } catch (error) {
    console.error(`[Admin Dashboard] ${what} failed:`, error);
    return null;
  }
}

function Attention({ items, cron }: Awaited<ReturnType<typeof getAttention>>) {
  return (
    <>
      {items.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center px-4 py-7 text-center">
          <p className="flex items-center gap-2 font-semibold text-earth-900">
            <CircleCheck className="h-5 w-5 text-brand" aria-hidden />
            All clear
          </p>
          <p className="mt-1 max-w-[34ch] text-sm text-balance text-earth-600">
            No hosts to approve, no payments to settle, no overdue invoices.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-earth-100">
          {items.map((item) => (
            <li key={item.key}>
              <Link href={item.href} className={cn(ROW_LINK, "grid min-h-12 grid-cols-[28px_minmax(0,1fr)_16px] items-center gap-3 px-4 py-2 text-sm text-earth-800 md:min-h-[46px]")}>
                {item.count === null ? (
                  <TriangleAlert className="h-5 w-5 text-red-700" aria-hidden />
                ) : (
                  <span className="text-lg leading-none font-semibold text-earth-900">{item.count}</span>
                )}
                <span className={cn(item.count === null && "font-semibold text-red-700")}>
                  {item.label}
                  {item.detail && <span className="block text-xs font-normal text-earth-600">{item.detail}</span>}
                </span>
                <ChevronRight className="h-4 w-4 text-earth-600" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {cron.ok && cron.lastRun && (
        <p className="mt-auto flex items-center gap-2 border-t border-earth-100 px-4 py-3 text-xs text-earth-600">
          <CircleCheck className="h-4 w-4 shrink-0 text-brand" aria-hidden />
          Billing ran {runTime(cron.lastRun)}
        </p>
      )}
    </>
  );
}

function Income({ months }: { months: RevenueMonth[] }) {
  const current = months[months.length - 1];
  return (
    <div className="flex flex-1 flex-col p-4 md:px-5 md:pt-[18px]">
      <p className="text-[32px] leading-[1.15] font-semibold text-earth-900">
        {fmtNetTHB(current.income)}
        <span className="ml-2 text-sm font-normal text-earth-600">{monthLabel(current.month, "long")} so far</span>
      </p>
      <p className="mt-1 text-sm text-earth-600">
        Commission {fmtTHB(current.commission)}
        {current.refunds > 0 && ` · Refunds −${fmtTHB(current.refunds)}`} · Fixed Rate {fmtTHB(current.fixedRate)}
      </p>
      <IncomeChart
        months={months.map((m) => ({
          short: monthLabel(m.month, "short"),
          full: monthLabel(m.month),
          income: m.income,
          commission: m.commission,
          refunds: m.refunds,
          fixedRate: m.fixedRate,
        }))}
      />
    </div>
  );
}

function MonthFigures({ month }: { month: MonthSoFar }) {
  const figures: { label: string; value: string; note: string; href?: string }[] = [
    // Guests' booking value before promo discounts (get_admin_revenue_total), not platform income.
    { label: "Gross booking value", value: fmtTHB(month.current.value), note: `${month.previous.label}: ${fmtTHB(month.previous.value)}` },
    {
      label: "Confirmed bookings",
      value: month.current.bookings.toLocaleString(),
      note: `${month.previous.label}: ${month.previous.bookings.toLocaleString()}`,
    },
    { label: "Pending bookings", value: month.pendingBookings.toLocaleString(), note: "Waiting now", href: "/admin/bookings?status=pending" },
    {
      label: "New hosts",
      value: month.newHosts.toLocaleString(),
      note: `${month.hosts.toLocaleString()} ${month.hosts === 1 ? "host" : "hosts"}, ${month.homestayCount.toLocaleString()} ${month.homestayCount === 1 ? "homestay" : "homestays"}`,
      href: "/admin/hosts",
    },
  ];
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4">
      {figures.map((f, i) => {
        const cell = cn(
          "block border-earth-100 px-4 py-3.5 lg:px-5 lg:py-4",
          i % 2 === 1 && "border-l",
          i >= 2 && "border-t lg:border-t-0",
          i === 2 && "lg:border-l",
        );
        const body = (
          <>
            <span className="flex items-center gap-0.5 text-xs text-earth-600">
              {f.label}
              {f.href && <ChevronRight className="h-3.5 w-3.5 text-brand" aria-hidden />}
            </span>
            <span className="mt-0.5 block text-[22px] leading-[1.3] font-semibold text-earth-900 lg:text-2xl lg:leading-[1.3]">{f.value}</span>
            <span className="block text-xs text-earth-600">{f.note}</span>
          </>
        );
        return f.href ? (
          <Link key={f.label} href={f.href} className={cn(cell, ROW_LINK)}>
            {body}
          </Link>
        ) : (
          <div key={f.label} className={cell}>
            {body}
          </div>
        );
      })}
    </div>
  );
}

export default async function AdminDashboardPage() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !(await isAdmin(user.id))) redirect("/");

  const now = new Date();
  const [attention, revenue, month] = await Promise.all([
    load("attention", getAttention()),
    load("income", getPlatformRevenue(now)),
    load("month figures", getMonthSoFar(now)),
  ]);

  return (
    <div>
      <PageHeader
        title="Platform Dashboard"
        subtitle={now.toLocaleDateString("en-US", { dateStyle: "full", timeZone: BILLING_TIME_ZONE })}
        className="mb-7"
      />

      <div className="grid gap-7 md:grid-cols-2 md:gap-6">
        <section aria-labelledby="attention-heading" className="flex flex-col">
          <h2 id="attention-heading" className={cn(H2, "mb-3")}>
            Needs attention
          </h2>
          <Card className={cn(CARD, "flex-1")}>
            {attention ? <Attention {...attention} /> : <SectionLoadError what="what needs attention" />}
          </Card>
        </section>

        <section aria-labelledby="income-heading" className="flex flex-col">
          <div className="mb-3 flex items-center justify-between gap-4">
            <h2 id="income-heading" className={H2}>
              Platform income
            </h2>
            {/* The padding is tap area; the negative margin keeps the heading row as tall as its neighbour's. */}
            <Link
              href="/admin/revenue"
              className="-my-3 flex items-center gap-0.5 rounded py-3 text-sm font-medium text-brand hover:text-brand-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              Revenue
              <ChevronRight className="h-4 w-4" aria-hidden />
            </Link>
          </div>
          {/* overflow-visible: a tall bar's tooltip rises past the card's edge. */}
          <Card className={cn(CARD, "flex-1 overflow-visible")}>
            {revenue ? <Income months={revenue.months} /> : <SectionLoadError what="income" />}
          </Card>
        </section>
      </div>

      <section aria-labelledby="month-heading" className="mt-7">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
          <h2 id="month-heading" className={H2}>
            {month ? `${month.month} so far` : "This month so far"}
          </h2>
          {month && (
            <p className="text-sm text-earth-600">
              All time: {month.allTime.bookings.toLocaleString()} confirmed {month.allTime.bookings === 1 ? "booking" : "bookings"} worth{" "}
              {fmtTHB(month.allTime.value)}
            </p>
          )}
        </div>
        <Card className={CARD}>{month ? <MonthFigures month={month} /> : <SectionLoadError what="this month's figures" />}</Card>
      </section>

      {/* Guest demand, platform-wide: the hosts' own figures, unscoped and filterable. */}
      <div className="mt-7">
        <AdminDemandSection homestays={month?.homestays ?? []} />
      </div>
    </div>
  );
}
