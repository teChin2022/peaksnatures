"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, ExternalLink, Mail, Phone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { FilterChips } from "@/components/admin/filter-chips";
import { NETWORK_ERROR, actionFailed } from "@/components/admin/load-error";
import { StandingLine } from "@/components/admin/standing-line";
import { StatusBadge } from "@/components/admin/status-badge";
import { TABLE_CARD } from "@/components/admin/table-classes";
import { getEffectiveCommissionPct, getEffectiveFixedRate } from "@/lib/billing-calc";
import { isInvoiceBlocking } from "@/lib/billing-dates";
import { fmtNetTHB, fmtTHB } from "@/lib/format-currency";
import { fmtBangkokTime } from "@/lib/format-date";
import { getPlanExpiryInfo } from "@/lib/plan-expiry";
import { cn } from "@/lib/utils";
import type { PlatformBillingConfig } from "@/types/database";
import { dayOf, fullDay, period, shortDay, stamp, stay } from "../../dates";
import { PLAN_LABELS, termLabel } from "../../standing";
import type { AdminHost, AdminHostDetail } from "./data";
import { PlanForm, RatesForm, WalletForm, type PlanValues, type RateValues, type WalletValues } from "./forms";

type Editing = "" | "plan" | "rates" | "wallet";
type Tab = "wallet" | "invoices" | "bookings" | "activity";
/** How many rows of each list the server reads. A prop: importing the value from ./data would pull server code into the browser. */
type Limits = Record<"wallet" | "invoices" | "bookings", number>;

const FIRST_TAB: Record<string, Tab> = { commission: "wallet", fixed_rate: "invoices" };
const LINK = "underline-offset-3 hover:text-brand hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand rounded";
const BIG = "text-base font-semibold text-earth-900 lining-nums";
const SUB = "text-sm text-earth-600 lining-nums wrap-anywhere";

/** One host, everything editable in place, beside the history those edits are judged by. */
export function HostScreen({ detail, config, limits }: { detail: AdminHostDetail; config: PlatformBillingConfig | null; limits: Limits }) {
  const { host } = detail;
  const router = useRouter();
  const [editing, setEditing] = useState<Editing>("");
  const [tab, setTab] = useState<Tab>(FIRST_TAB[host.plan_type] ?? "bookings");
  const [asking, setAsking] = useState(false);
  const [sending, setSending] = useState(false);
  // The form stays until the new figures are in, so the old ones never flash back.
  const [refreshing, startRefresh] = useTransition();
  const saving = sending || refreshing;

  /** The route's answer, or null when it refused (said in a toast; the form stays as it was typed). */
  const send = async <T,>(path: string, method: string, what: string, values?: object): Promise<T | null> => {
    setSending(true);
    try {
      const r = await fetch(`/api/admin/hosts/${host.id}/${path}`, {
        method,
        ...(values && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(values) }),
      });
      if (r.ok) return (await r.json()) as T;
      toast.error((await r.json().catch(() => null))?.error || actionFailed(what));
    } catch {
      toast.error(NETWORK_ERROR);
    } finally {
      setSending(false);
    }
    return null;
  };
  const done = (message: string, show?: Tab) => {
    toast.success(message);
    startRefresh(() => {
      router.refresh();
      setEditing("");
      if (show) setTab(show);
    });
  };

  const savePlan = async (values: PlanValues) => {
    const r = await send<{ invoice_created: boolean; amount: number | null }>("plan", "PATCH", "save the plan", values);
    if (!r) return;
    if (r.invoice_created) done(`Plan saved. ${fmtTHB(r.amount ?? 0)} recorded as paid.`, "invoices");
    else done("Plan saved");
  };
  const saveRates = async (values: RateValues) => {
    if (await send("rate-override", "PATCH", "save the rates", values)) done("Rates saved");
  };
  const saveWallet = async (values: WalletValues) => {
    const r = await send<{ new_balance: number }>("wallet", "POST", "adjust the wallet", values);
    if (r) done(`Wallet is now ${fmtNetTHB(r.new_balance)}`, "wallet");
  };
  const toggleVerified = async () => {
    const r = await send<{ is_verified: boolean }>("verify", "PATCH", "change the verified badge");
    setAsking(false);
    if (r) done(r.is_verified ? "Verified badge added" : "Verified badge removed");
  };

  // Keyboard focus follows the swap: into the form, then back to the button that opened it.
  const box = useRef<HTMLDivElement>(null);
  const opened = useRef<Editing>("");
  useEffect(() => {
    const find = (selector: string) => box.current?.querySelector<HTMLElement>(selector);
    if (editing) (find("form input:checked") ?? find("form input"))?.focus();
    else if (opened.current) find(`[data-edit=${opened.current}]`)?.focus();
    opened.current = editing;
  }, [editing]);

  const edit = (what: Editing, label: string, name: string) =>
    editing === what ? null : <SectionButton data-edit={what} aria-label={name} disabled={saving} onClick={() => setEditing(what)}>{label}</SectionButton>;
  const form = { host, config, saving, onCancel: () => setEditing("") };
  // Someone still waiting has no plan, rates or wallet to change yet.
  const approved = host.status === "approved";

  return (
    <div className="mt-4 grid gap-6 md:mt-5 md:grid-cols-[320px_minmax(0,1fr)]">
      <Card ref={box} className="gap-0 self-start divide-y divide-earth-100 border-earth-100 py-0 text-sm text-earth-800 shadow-none">
        <Section title="Contact">
          {host.phone && (
            <a href={`tel:${host.phone}`} className={cn(LINK, "flex min-h-8 w-fit items-center gap-2 lining-nums md:min-h-[26px]")}>
              <Phone className="size-[15px] shrink-0 text-earth-600" aria-hidden />{host.phone}
            </a>
          )}
          <a href={`mailto:${host.email}`} className={cn(LINK, "flex min-h-8 w-fit items-center gap-2 wrap-anywhere md:min-h-[26px]")}>
            <Mail className="size-[15px] shrink-0 text-earth-600" aria-hidden />{host.email}
          </a>
          <p className={SUB}>Joined {fullDay(dayOf(host.created_at))}</p>
        </Section>

        <Section title={detail.homestays.length > 1 ? "Homestays" : "Homestay"}>
          {detail.homestays.length === 0 && <p className={SUB}>Not set up yet.</p>}
          {detail.homestays.map((h, i) => (
            <div key={h.id} className={cn(i > 0 && "mt-3")}>
              <p className={BIG}>{h.name}</p>
              <StandingLine standing={h.guests} />
              {h.is_active ? (
                <a href={`/${h.slug}`} target="_blank" rel="noopener noreferrer" className={cn(LINK, "inline-flex min-h-8 items-center gap-1.5 wrap-anywhere md:min-h-[26px]")}>
                  /{h.slug}
                  <ExternalLink className="size-[13px] shrink-0 text-earth-600" aria-hidden />
                  <span className="sr-only">(opens in a new tab)</span>
                </a>
              ) : (
                <p className={SUB}>/{h.slug}</p>
              )}
            </div>
          ))}
        </Section>

        {approved && (
          <>
            <Section title="Plan" action={edit("plan", "Change", "Change plan")}>
              {editing === "plan" ? (
                <PlanForm {...form} onSave={savePlan} />
              ) : (
                <>
                  <p className={BIG}>{PLAN_LABELS[host.plan_type] ?? host.plan_type}</p>
                  <p className={SUB}>{planNote(host)}</p>
                  {host.plan_type === "fixed_rate" && detail.standing.tone === "warn" && <StandingLine standing={detail.standing} className="mt-1" />}
                </>
              )}
            </Section>
            <Section title="Rates" action={edit("rates", "Edit", "Edit rates")}>
              {editing === "rates" ? <RatesForm {...form} onSave={saveRates} /> : <Rates host={host} config={config} />}
            </Section>
            {(host.plan_type === "commission" || !!host.wallet_balance) && (
              <Section title="Wallet" action={host.plan_type === "commission" && edit("wallet", "Adjust", "Adjust wallet")}>
                {editing === "wallet" ? (
                  <WalletForm {...form} onSave={saveWallet} />
                ) : (
                  <>
                    <p className={cn(BIG, (host.wallet_balance ?? 0) < 0 && "text-red-700")}>{fmtNetTHB(host.wallet_balance ?? 0)}</p>
                    {host.plan_type !== "commission" ? (
                      <p className={SUB}>Not used on {PLAN_LABELS[host.plan_type] ?? host.plan_type}</p>
                    ) : (
                      detail.standing.tone === "warn" && <p className={SUB}>{detail.standing.note}</p>
                    )}
                  </>
                )}
              </Section>
            )}
            <Section
              title="Verified badge"
              action={
                // Removing what guests see is asked first; giving it is one press.
                <SectionButton
                  aria-label={host.is_verified ? "Remove verified badge" : "Add verified badge"}
                  disabled={saving}
                  onClick={() => (host.is_verified ? setAsking(true) : toggleVerified())}
                >
                  {host.is_verified ? "Remove" : "Add"}
                </SectionButton>
              }
            >
              <p className={SUB}>{host.is_verified ? "Guests see it on the homestay’s page." : "Guests do not see one."}</p>
            </Section>
          </>
        )}

        <Section title="Staff logins">
          {detail.staff.length === 0 && <p className={SUB}>None.</p>}
          {detail.staff.map((s, i) => (
            <div key={s.id} className={cn(i > 0 && "mt-2")}>
              <p>{s.name}</p>
              <p className={SUB}>{s.email}</p>
            </div>
          ))}
        </Section>
      </Card>

      <section aria-label="History" className="min-w-0">
        <FilterChips
          label="History"
          value={tab}
          onChange={setTab}
          options={[
            { value: "wallet", label: "Wallet" },
            { value: "invoices", label: "Invoices" },
            { value: "bookings", label: "Bookings" },
            { value: "activity", label: "Activity" },
          ]}
        />
        <Card className={cn(TABLE_CARD, "mt-3 text-sm text-earth-800 shadow-none")}>
          <History detail={detail} tab={tab} />
        </Card>
        {tab !== "activity" && detail[tab].length >= limits[tab] && <p className={cn(SUB, "mt-2 px-4 md:px-5")}>Only the latest {limits[tab]} are shown.</p>}
      </section>

      <ConfirmDialog
        question={
          asking
            ? {
                title: `Remove ${host.name}’s verified badge?`,
                body: "Guests stop seeing it on the homestay’s page. You can add it again later.",
                action: "Remove badge",
                danger: true,
                run: toggleVerified,
              }
            : null
        }
        busy={sending}
        onCancel={() => setAsking(false)}
      />
    </div>
  );
}

function SectionButton(props: React.ComponentProps<typeof Button>) {
  return <Button variant="outline" size="sm" className="h-11 cursor-pointer border-earth-200 px-3.5 text-earth-800 shadow-none md:h-8 md:px-3" {...props} />;
}

function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className={cn("px-4 py-3.5 md:px-5", action && "pt-2 md:pt-2.5")}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xs font-medium text-earth-600">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function planNote(h: AdminHost): string {
  if (h.plan_type === "commission") return "A share of each booking, from the wallet";
  if (h.plan_type === "fixed_rate") {
    return h.fixed_rate_term_ends_at ? `${termLabel(h.fixed_rate_term_months)}, to ${fullDay(h.fixed_rate_term_ends_at)}` : "No term yet";
  }
  if (!h.plan_free_expires_at) return "No end date";
  const active = getPlanExpiryInfo("free", h.plan_free_expires_at).phase === "active";
  return `${active ? "Free until" : "Free ended"} ${fullDay(dayOf(h.plan_free_expires_at))}`;
}

/** What this host is really charged, from the functions billing uses. */
function Rates({ host, config }: { host: AdminHost; config: PlatformBillingConfig | null }) {
  const rows = [
    { label: "Guest bookings", own: host.commission_pct_override, value: config && `${getEffectiveCommissionPct(host, config)}%` },
    { label: "Quick bookings", own: host.quick_commission_pct_override, value: config && `${getEffectiveCommissionPct(host, config, true)}%` },
    { label: "Fixed Rate", own: host.fixed_rate_override, value: config && `${fmtTHB(getEffectiveFixedRate(host, config))} a month` },
  ];
  if (!config) return <p className="text-red-700">Couldn&apos;t load the platform rates. Reload the page to see them.</p>;
  return (
    <dl>
      {rows.map((r) => (
        <div key={r.label} className="flex items-baseline justify-between gap-3 py-[3px] lining-nums tabular-nums">
          <dt className="text-earth-600">{r.label}</dt>
          <dd className="flex items-center gap-2 text-right font-medium">
            {!!r.own && <StatusBadge status="active" label="Own rate" />}
            {r.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

// ============================================================
// History
// ============================================================

const LEDGER_ROW = "grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 px-4 py-[11px] md:grid-cols-[104px_minmax(0,1fr)_84px_84px] md:gap-x-4 md:px-5 md:py-2.5";
const PAID_ROW = "grid grid-cols-[minmax(0,1fr)_auto_64px] items-center gap-x-3 px-4 py-[11px] md:grid-cols-[minmax(0,1fr)_92px_84px] md:gap-x-4 md:px-5 md:py-2.5";
const MONEY = "text-right font-medium lining-nums tabular-nums";
/** On a phone, a small line under the row's first one. */
const PHONE_SMALL = "text-earth-600 lining-nums tabular-nums max-md:text-xs";

const Empty = ({ children }: { children: string }) => <p className="px-4 py-7 text-center text-earth-600">{children}</p>;
const What = ({ title, note }: { title: string; note?: string }) => (
  <span className="min-w-0 wrap-anywhere">
    <span className="font-medium">{title}</span>
    {note && <span className="block text-xs text-earth-600 lining-nums">{note}</span>}
  </span>
);

function History({ detail, tab }: { detail: AdminHostDetail; tab: Tab }) {
  if (tab === "wallet") {
    if (!detail.wallet.length) return <Empty>No wallet activity.</Empty>;
    return (
      <>
        <div aria-hidden className={cn(LEDGER_ROW, "border-b border-earth-200 text-xs font-medium text-earth-600 max-md:hidden md:py-[9px]")}>
          <span>Date</span><span>What</span><span className="text-right">Amount</span><span className="text-right">Balance</span>
        </div>
        <ul className="divide-y divide-earth-100">
          {detail.wallet.map((t) => (
            <li key={t.id} className={LEDGER_ROW}>
              <span className={cn(PHONE_SMALL, "max-md:order-3")} title={fmtBangkokTime(t.created_at)}>{stamp(t.created_at)}</span>
              <span className="min-w-0">
                <What title={t.title} note={t.note} />
                {t.status !== "verified" && <StatusBadge status={t.status} className="mt-1" />}
              </span>
              <span className={cn(MONEY, t.amount >= 0 && "text-brand")}>{t.amount < 0 ? "−" : "+"}{fmtTHB(Math.abs(t.amount))}</span>
              <span className={cn(PHONE_SMALL, "text-right max-md:order-4")}><span className="md:hidden">Balance </span>{fmtNetTHB(t.balance_after)}</span>
            </li>
          ))}
        </ul>
      </>
    );
  }

  if (tab === "invoices") {
    if (!detail.invoices.length) return <Empty>No invoices.</Empty>;
    return (
      <ul className="divide-y divide-earth-100">
        {detail.invoices.map((i) => (
          <li key={i.id} className={PAID_ROW}>
            <What title={period(i.period_start, i.period_end)} note={i.status === "paid" && i.paid_at ? `Paid ${shortDay(dayOf(i.paid_at))}` : `Due ${shortDay(i.due_date)}`} />
            <StatusBadge status={isInvoiceBlocking(i) ? "overdue" : i.status} className="justify-self-start" />
            <span className={MONEY}>{fmtTHB(i.amount)}</span>
          </li>
        ))}
      </ul>
    );
  }

  if (tab === "bookings") {
    if (!detail.bookings.length) return <Empty>No bookings.</Empty>;
    return (
      <ul className="divide-y divide-earth-100">
        {detail.bookings.map((b) => (
          <li key={b.id} className={PAID_ROW}>
            <What title={b.guest_name} note={stay(b.check_in, b.check_out)} />
            <StatusBadge status={b.status} className="justify-self-start" />
            <span className={MONEY}>{fmtTHB(b.total_price)}</span>
          </li>
        ))}
      </ul>
    );
  }

  if (!detail.logs.length) return <Empty>No recorded activity.</Empty>;
  return (
    <>
      <ul className="divide-y divide-earth-100">
        {detail.logs.map((l) => (
          <li key={l.id} className={cn(LEDGER_ROW, "md:grid-cols-[104px_minmax(0,1fr)_auto]")}>
            <span className={cn(PHONE_SMALL, "max-md:order-3")} title={fmtBangkokTime(l.created_at)}>{stamp(l.created_at)}</span>
            <What title={l.title} />
            <span className="text-right text-earth-600">{l.done_by}</span>
          </li>
        ))}
      </ul>
      <Link
        href={`/admin/logs?host_id=${detail.host.id}`}
        className="flex min-h-11 items-center gap-1 border-t border-earth-100 px-4 font-medium text-brand hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand md:px-5"
      >
        All activity in Logs
        <ChevronRight className="size-4" aria-hidden />
      </Link>
    </>
  );
}
