"use client";

import { useMemo, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { format, parseISO } from "date-fns";
import { th as thLocale } from "date-fns/locale";
import { Check, Link as LinkIcon, Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { TOOL_INPUT, TOOL_OUTLINE, TOOL_PRIMARY } from "@/components/booking/tool-classes";
import { INFO_BODY, nw } from "@/components/landing/info-page";
import { ActivityRow, type PayoutStatus } from "@/components/recommender/ActivityRow";
import { PaidPending, PayoutBar } from "@/components/recommender/PayoutProgress";
import { StatsSkeleton } from "@/components/recommender/StatsSkeleton";
import { STATS_CARD, fmtTHB } from "@/components/recommender/shared";

interface CodeAggregate {
  id: string;
  code: string;
  homestay_name: string;
  homestay_slug: string | null;
  total_redemptions: number;
  total_commission: number;
  paid_commission: number;
  pending_commission: number;
}

interface RecentActivity {
  id: string;
  code: string;
  homestay_name: string;
  commission_amount: number;
  payout_status: PayoutStatus;
  created_at: string;
}

interface StatsResponse {
  ok: boolean;
  reason?: string;
  phone?: string;
  codes?: CodeAggregate[];
  recent_activity?: RecentActivity[];
}

const H2 = "text-xl font-bold text-ink md:text-2xl";
const ROWS = "divide-y divide-line border-y border-line";

export function RecommenderClient({ emptyState }: { emptyState: React.ReactNode }) {
  const t = useTranslations("recommenderStats");
  const locale = useLocale();
  const [phoneInput, setPhoneInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<StatsResponse | null>(null);
  const [copiedCodeId, setCopiedCodeId] = useState<string | null>(null);

  const monthLabel = useMemo(() => {
    return (iso: string) => {
      const d = parseISO(iso);
      if (locale === "th") {
        const m = format(d, "MMMM", { locale: thLocale });
        return `${m} ${d.getFullYear() + 543}`;
      }
      return format(d, "MMMM yyyy");
    };
  }, [locale]);

  const dayLabel = useMemo(() => {
    return (iso: string) => {
      const d = parseISO(iso);
      if (locale === "th") {
        const formatted = format(d, "d MMM", { locale: thLocale });
        return `${formatted} ${d.getFullYear() + 543}`;
      }
      return format(d, "d MMM yyyy");
    };
  }, [locale]);

  async function handleSearch(e?: React.FormEvent) {
    e?.preventDefault();
    const digits = phoneInput.replace(/\D/g, "");
    if (digits.length < 7) {
      toast.error(t("errorInvalidPhone"));
      return;
    }
    setLoading(true);
    setResult(null);
    try {
      const res = await fetch("/api/promos/recommender-stats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: digits }),
      });
      const data = (await res.json()) as StatsResponse;
      if (!res.ok || !data.ok) {
        toast.error(t(data.reason === "INVALID_PHONE" ? "errorInvalidPhone" : "errorGeneric"));
        return;
      }
      setResult(data);
    } catch {
      toast.error(t("errorGeneric"));
    } finally {
      setLoading(false);
    }
  }

  async function copyShareLink(slug: string | null, code: string, codeId: string) {
    if (!slug) return;
    const url = `${window.location.origin}/${slug}?promo=${encodeURIComponent(code)}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success(t("copyLinkDone"));
      setCopiedCodeId(codeId);
      window.setTimeout(() => setCopiedCodeId((current) => (current === codeId ? null : current)), 2000);
    } catch {
      // Silently ignore.
    }
  }

  const totals = result?.codes?.reduce(
    (acc, c) => ({
      uses: acc.uses + c.total_redemptions,
      total: acc.total + c.total_commission,
      paid: acc.paid + c.paid_commission,
      pending: acc.pending + c.pending_commission,
    }),
    { uses: 0, total: 0, paid: 0, pending: 0 },
  );

  const activityGroups = useMemo(() => {
    if (!result?.recent_activity?.length) return [] as { label: string; rows: RecentActivity[] }[];
    const groups: { label: string; rows: RecentActivity[] }[] = [];
    for (const row of result.recent_activity) {
      const label = monthLabel(row.created_at);
      const last = groups[groups.length - 1];
      if (last && last.label === label) {
        last.rows.push(row);
      } else {
        groups.push({ label, rows: [row] });
      }
    }
    return groups;
  }, [result?.recent_activity, monthLabel]);

  const hasCodes = !!(result && result.codes && result.codes.length > 0 && totals);
  const showEmptyHint = !!(result && result.codes && result.codes.length === 0);
  const showEmptyState = !loading && !result;

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] lg:gap-16">
      <div>
        <form onSubmit={handleSearch} className={`${STATS_CARD} lg:sticky lg:top-24`}>
          <label htmlFor="recommender-phone" className="block text-lg font-bold text-ink">
            {t("phoneLabel")}
          </label>
          <p id="recommender-phone-help" className={`mt-1 ${INFO_BODY}`}>
            {t.rich("subtitle", { nw })}
          </p>
          <input
            id="recommender-phone"
            name="phone"
            type="tel"
            autoComplete="tel"
            value={phoneInput}
            onChange={(e) => setPhoneInput(e.target.value)}
            placeholder={t("phonePlaceholder")}
            inputMode="numeric"
            aria-describedby="recommender-phone-help"
            className={`${TOOL_INPUT} mt-4 px-3.5 tabular-nums`}
          />
          <button type="submit" disabled={loading} className={`${TOOL_PRIMARY} mt-3`}>
            {loading ? (
              <Loader2 strokeWidth={1.75} className="size-[18px] animate-spin" aria-hidden="true" />
            ) : (
              <Search strokeWidth={1.75} className="size-[18px]" aria-hidden="true" />
            )}
            {t("search")}
          </button>
        </form>
      </div>

      <div>
        {loading && <StatsSkeleton />}

        {showEmptyHint && (
          <section className={STATS_CARD}>
            <p className="text-lg leading-relaxed font-semibold text-pretty text-ink">{t.rich("noResults", { nw })}</p>
            <p className={`mt-2 ${INFO_BODY}`}>{t.rich("faq.a5", { nw })}</p>
          </section>
        )}

        {hasCodes && totals && (
          <>
            <section className={STATS_CARD}>
              <h2 className="text-base font-semibold text-ink-2">{t("totalEarned")}</h2>
              <p className="mt-1 text-[2.5rem] leading-tight font-bold text-ink lining-nums tabular-nums">{fmtTHB(totals.total)}</p>
              <p className="mt-0.5 text-[15px] text-ink-2">
                {t("uses", { count: totals.uses })} · {t("codeCount", { count: result?.codes?.length ?? 0 })}
              </p>
              <PayoutBar paid={totals.paid} pending={totals.pending} />
              <PaidPending paid={totals.paid} pending={totals.pending} className="mt-3 gap-x-6 gap-y-1.5 text-base" />
              <p className="mt-5 border-t border-line pt-4 text-[15px] leading-relaxed text-pretty text-ink-2">
                {t.rich("payoutHint", { nw })}
              </p>
            </section>

            <section aria-labelledby="your-codes-title" className="mt-10">
              <h2 id="your-codes-title" className={H2}>
                {t("yourCodes")}
              </h2>
              <ul className={`mt-4 ${ROWS}`}>
                {result!.codes!.map((c) => {
                  const copied = copiedCodeId === c.id;
                  return (
                    <li key={c.id} className="py-5 sm:flex sm:items-center sm:justify-between sm:gap-6">
                      <div className="min-w-0">
                        <p className="text-lg font-bold break-all text-ink">{c.code}</p>
                        <p className="text-[15px] text-ink-2">{c.homestay_name}</p>
                        <p className="mt-2 text-[15px] text-ink-2">
                          {t("uses", { count: c.total_redemptions })} · {t("totalEarned")}{" "}
                          <b className="font-semibold text-ink tabular-nums">{fmtTHB(c.total_commission)}</b>
                        </p>
                        <PaidPending paid={c.paid_commission} pending={c.pending_commission} className="mt-1 gap-x-5 gap-y-1 text-[15px]" />
                      </div>
                      {c.homestay_slug && (
                        <button
                          type="button"
                          onClick={() => copyShareLink(c.homestay_slug, c.code, c.id)}
                          aria-label={`${copied ? t("copyDone") : t("copyLink")} ${c.code}`}
                          className={`${TOOL_OUTLINE} mt-4 shrink-0 sm:mt-0 sm:w-auto`}
                        >
                          {copied ? (
                            <Check strokeWidth={1.75} className="size-[18px] text-pine" aria-hidden="true" />
                          ) : (
                            <LinkIcon strokeWidth={1.75} className="size-[18px]" aria-hidden="true" />
                          )}
                          {copied ? t("copyDone") : t("copyLink")}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>

            {activityGroups.length > 0 && (
              <section aria-labelledby="activity-title" className="mt-10">
                <h2 id="activity-title" className={H2}>
                  {t("recentActivity")}
                </h2>
                {activityGroups.map((group) => (
                  <div key={group.label}>
                    <h3 className="mt-5 text-[15px] font-semibold text-ink-2">{group.label}</h3>
                    <ul className={`mt-2 ${ROWS}`}>
                      {group.rows.map((r) => (
                        <ActivityRow
                          key={r.id}
                          code={r.code}
                          homestayName={r.homestay_name}
                          dateLabel={dayLabel(r.created_at)}
                          amount={r.commission_amount}
                          status={r.payout_status}
                        />
                      ))}
                    </ul>
                  </div>
                ))}
              </section>
            )}
          </>
        )}

        {showEmptyState && emptyState}
      </div>
    </div>
  );
}
