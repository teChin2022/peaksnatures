"use client";

import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import Link from "next/link";
import { useTranslations, useLocale } from "next-intl";
import { slipErrorKey, type SlipErrorKey } from "@/lib/slip-error";
import { LOW_WALLET_THRESHOLD, walletStatus } from "@/lib/wallet-thresholds";
import { motion, AnimatePresence } from "motion/react";
import { toast } from "sonner";
import { fmtDate, fmtDateStr } from "@/lib/format-date";
import { walletBlockFrom } from "@/lib/plan-expiry";
import { QRCodeSVG } from "qrcode.react";
import {
  ArrowUpCircle,
  ArrowDownCircle,
  RotateCcw,
  SlidersHorizontal,
  MessageCircleQuestion,
  AlertTriangle,
  Loader2,
  Upload,
  Receipt,
  ChevronDown,
  ChevronRight,
  TrendingUp,
  TrendingDown,
  Banknote,
  ImageIcon,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { InvoicePayDialog } from "@/components/dashboard/invoice-pay-dialog";
import { InvoiceSummary, invoiceStatus, type InvoiceRow } from "@/components/dashboard/invoice-summary";
import { PromptPayQr } from "@/components/dashboard/promptpay-qr";
import { ErrorView } from "@/components/error-view";
import { TOPUP_AMOUNTS } from "@/lib/topup-amounts";

/* ─── Types ─── */

interface BillingData {
  plan_type: string;
  wallet_balance: number;
  /** When the balance went negative (null when it is not). */
  wallet_negative_since?: string | null;
  effective_commission_pct: number | null;
  effective_quick_commission_pct: number | null;
  platform_payment: {
    promptpay_id: string | null;
    bank_name: string | null;
    bank_account_number: string | null;
    bank_account_name: string | null;
    payment_display: string;
  } | null;
}

interface Transaction {
  id: string;
  type: string;
  amount: number;
  balance_after: number;
  description: string | null;
  reference_id: string | null;
  created_at: string;
  status: string;
  /** Set on commission and refund rows whose booking still exists. */
  booking: {
    guest_name: string;
    check_in: string;
    check_out: string;
    booking_source: string | null;
    room: { name: string } | null;
  } | null;
}

/* ─── Constants ─── */

const TXN_TYPE_FILTERS = ["all", "topup", "commission", "refund", "adjustment", "ai_usage"] as const;
const INVOICE_STATUS_FILTERS = ["all", "pending", "paid", "overdue"] as const;

const TXN_TYPE_CONFIG: Record<string, { icon: typeof ArrowUpCircle; color: string; bg: string }> = {
  topup:      { icon: ArrowUpCircle,     color: "text-brand", bg: "bg-brand-50 border-brand/20" },
  commission: { icon: ArrowDownCircle,   color: "text-amber-800",   bg: "bg-amber-50 border-amber-200" },
  refund:     { icon: RotateCcw,         color: "text-earth-700",    bg: "bg-earth-50 border-earth-200" },
  adjustment: { icon: SlidersHorizontal, color: "text-earth-700",    bg: "bg-earth-50 border-earth-200" },
  ai_usage:   { icon: MessageCircleQuestion, color: "text-amber-800", bg: "bg-amber-50 border-amber-200" },
};

/* ─── Page ─── */

export default function WalletPage() {
  const t = useTranslations("walletPage");
  const te = useTranslations("errorPage");
  const td = useTranslations("dashboard");
  const ts = useTranslations("slipErrors");
  const locale = useLocale();

  const getTxLabel = (tx: Transaction): string => {
    const ref = tx.reference_id ? tx.reference_id.slice(0, 8) : "";
    const desc = tx.description || "";
    const guest = tx.booking?.guest_name;

    if (tx.type === "commission") {
      const pctMatch = desc.match(/(\d+(?:\.\d+)?)\s*%/);
      if (pctMatch && guest) return t("txCommissionFor", { pct: pctMatch[1], guest });
      if (pctMatch && ref) return t("txCommission", { pct: pctMatch[1], ref });
      return t("txCommissionGeneric");
    }
    if (tx.type === "refund") {
      if (guest) return t("txRefundFor", { guest });
      if (ref) return t("txRefund", { ref });
      return t("txRefundGeneric");
    }
    if (tx.type === "topup") return t("txTopup");
    if (tx.type === "adjustment") return desc || t("txAdjustment");
    // 086: one row per Bangkok day of guest AI replies (its date shows on the row).
    if (tx.type === "ai_usage") return t("txGuestAi");
    return desc || tx.type;
  };

  // House · stay dates · channel — enough to recognise the booking at a glance.
  const getBookingDetail = (b: NonNullable<Transaction["booking"]>): string => {
    const source = b.booking_source;
    // Same rule deductCommission charges by: anything but "guest" is a quick booking.
    let channel = t("channelGuest");
    if (source && source !== "guest") {
      const key = `source${source.split("_").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join("")}` as Parameters<typeof td>[0];
      channel = source === "other" ? t("channelQuick") : `${t("channelQuick")} (${td.has(key) ? td(key) : source})`;
    }
    return [
      b.room?.name,
      `${fmtDateStr(b.check_in, "d MMM", locale)} – ${fmtDateStr(b.check_out, "d MMM yyyy", locale)}`,
      channel,
    ].filter(Boolean).join(" · ");
  };

  // ── Billing data ──
  const [billing, setBilling] = useState<BillingData | null>(null);
  const [loading, setLoading] = useState(true);

  // ── Transactions ──
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [txnTotal, setTxnTotal] = useState(0);
  const [txnPage, setTxnPage] = useState(1);
  const [txnLoading, setTxnLoading] = useState(false);
  const [txnFilter, setTxnFilter] = useState<string>("all");

  // ── Invoices ──
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [invoiceLoading, setInvoiceLoading] = useState(false);
  const [invoiceFilter, setInvoiceFilter] = useState<string>("all");

  // ── Active tab ──
  const [pickedTab, setActiveTab] = useState<"transactions" | "invoices" | null>(null);
  // ?tab=invoices: the Billing page's "see all". Not read into the first state: after a click in the app, the
  // address changes only once the page has first drawn. The tabs are drawn after loading, when it is right.
  const linkedTab = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("tab") === "invoices" ? "invoices" : "transactions";
  const activeTab = pickedTab ?? linkedTab;

  // ── Top-up ──
  const [topupAmount, setTopupAmount] = useState("");
  const [topupFile, setTopupFileRaw] = useState<File | null>(null);
  const [topupPreview, setTopupPreview] = useState<string | null>(null);
  const [topupLoading, setTopupLoading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Shown in place, above the button, in Thai (a toast with the server's English vanished).
  const [topupError, setTopupError] = useState<SlipErrorKey | "network" | null>(null);
  const setTopupFile = useCallback((file: File | null) => {
    setTopupError(null);
    if (topupPreview) URL.revokeObjectURL(topupPreview);
    setTopupFileRaw(file);
    setTopupPreview(file ? URL.createObjectURL(file) : null);
  }, [topupPreview]);

  // ── Invoice pay ──
  const [payInvoiceId, setPayInvoiceId] = useState<string | null>(null);

  // ── Mobile detection ──
  const [isMobile, setIsMobile] = useState(false);

  // ── Session IDs for phone upload ──
  const [topupSessionId] = useState(() => crypto.randomUUID());
  const topupPollingRef = useRef<ReturnType<typeof setInterval> | null>(null);

  /* ─── Mobile detection ─── */

  useEffect(() => {
    setIsMobile(/iPhone|iPad|iPod|Android/i.test(navigator.userAgent));
  }, []);

  /* ─── Upload links ─── */

  const topupUploadLink = useMemo(() => {
    if (typeof window === "undefined") return "";
    return `${window.location.origin}/upload-slip/${topupSessionId}`;
  }, [topupSessionId]);

  /* ─── Poll for phone uploads (top-up) ─── */

  useEffect(() => {
    if (isMobile || !topupAmount || topupFile) return;

    topupPollingRef.current = setInterval(async () => {
      try {
        const res = await fetch(`/api/slip-upload/${topupSessionId}`);
        const data = await res.json();
        if (data.uploaded && data.url) {
          const slipRes = await fetch(data.url);
          const blob = await slipRes.blob();
          setTopupFile(new File([blob], data.filename || "slip.jpg", { type: blob.type }));
          if (topupPollingRef.current) clearInterval(topupPollingRef.current);
          toast.success(t("phoneSlipReceived"));
        }
      } catch { /* ignore */ }
    }, 3000);

    return () => {
      if (topupPollingRef.current) {
        clearInterval(topupPollingRef.current);
        topupPollingRef.current = null;
      }
    };
  }, [isMobile, topupAmount, topupFile, topupSessionId, t]);

  /* ─── Fetchers ─── */

  const fetchBilling = useCallback(async () => {
    try {
      const res = await fetch("/api/host/billing");
      if (res.ok) {
        const data = await res.json();
        setBilling(data);
      }
    } catch {
      console.error("Failed to fetch billing");
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchTransactions = useCallback(async (page: number, append = false) => {
    setTxnLoading(true);
    try {
      const res = await fetch(`/api/host/wallet/transactions?page=${page}&limit=15`);
      if (res.ok) {
        const data = await res.json();
        setTransactions((prev) => append ? [...prev, ...data.transactions] : data.transactions);
        setTxnTotal(data.total);
        setTxnPage(page);
      }
    } catch {
      console.error("Failed to fetch transactions");
    } finally {
      setTxnLoading(false);
    }
  }, []);

  const fetchInvoices = useCallback(async () => {
    setInvoiceLoading(true);
    try {
      const res = await fetch("/api/host/invoices");
      if (res.ok) {
        const data = await res.json();
        setInvoices(data.invoices || []);
      }
    } catch {
      console.error("Failed to fetch invoices");
    } finally {
      setInvoiceLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchBilling();
    fetchTransactions(1);
    fetchInvoices();
  }, [fetchBilling, fetchTransactions, fetchInvoices]);

  /* ─── Monthly stats ─── */

  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const monthlyIncome = transactions
    .filter((tx) => tx.amount > 0 && new Date(tx.created_at) >= monthStart)
    .reduce((sum, tx) => sum + tx.amount, 0);
  const monthlyDeductions = transactions
    .filter((tx) => tx.amount < 0 && new Date(tx.created_at) >= monthStart)
    .reduce((sum, tx) => sum + Math.abs(tx.amount), 0);

  /* ─── Filtered data ─── */

  const filteredTxns = txnFilter === "all"
    ? transactions
    : transactions.filter((tx) => tx.type === txnFilter);

  const filteredInvoices = invoiceFilter === "all"
    ? invoices
    : invoices.filter((inv) => invoiceStatus(inv) === invoiceFilter);

  /* ─── Top-up ─── */

  const handleTopup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topupFile || !topupAmount) return;
    setTopupLoading(true);
    setTopupError(null);
    try {
      const form = new FormData();
      form.append("file", topupFile);
      form.append("amount", topupAmount);
      const res = await fetch("/api/host/wallet/topup", { method: "POST", body: form });
      const d = await res.json();
      if (d.success) {
        toast.success(t("topupSuccess", { balance: d.new_balance.toLocaleString() }));
        setTopupFile(null);
        setTopupAmount("");
        fetchBilling();
        fetchTransactions(1);
        // The dashboard shell re-checks its "bookings paused" banner on this; it stayed up until a reload.
        window.dispatchEvent(new Event("host:plan-changed"));
      } else {
        setTopupError(slipErrorKey(d));
      }
    } catch {
      setTopupError("network");
    } finally {
      setTopupLoading(false);
    }
  };

  /* ─── Loading state ─── */

  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-48" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Skeleton className="h-40 rounded-2xl md:col-span-2" />
          <Skeleton className="h-40 rounded-2xl" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
          <Skeleton className="h-56 rounded-2xl md:col-span-2" />
          <Skeleton className="h-56 rounded-2xl md:col-span-3" />
        </div>
        <Skeleton className="h-10 w-64" />
        <div className="space-y-3">
          {[1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-16 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  if (!billing) {
    // A failed read, in the dashboard's error view (was an English line with no retry).
    return (
      <ErrorView
        title={te("title")}
        description={te("description")}
        retryLabel={te("retry")}
        onRetry={() => window.location.reload()}
        backHref="/dashboard"
        backLabel={te("dashboard")}
      />
    );
  }

  const isNegative = billing.wallet_balance < 0;

  return (
    <div className="space-y-8">
      {/* ── Page title ── */}
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
        <h1 className="text-xl font-bold text-earth-900">{t("title")}</h1>
      </motion.div>

      {/* ── Negative balance alert ── */}
      <AnimatePresence>
        {isNegative && (
          <motion.div
            key="neg-alert"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center gap-3">
              <div className="rounded-lg bg-red-100 p-2 shrink-0">
                <AlertTriangle className="h-4 w-4 text-red-600" />
              </div>
              <p className="text-sm font-medium text-red-800">{t("negativeBalanceWarning")}</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ══════════════════════════════════════════════
          BALANCE + STATS + TOP-UP
      ══════════════════════════════════════════════ */}
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, delay: 0.1 }}
      >
          <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
            {/* ── Balance + Income/Deductions Card ── */}
            <Card className="md:col-span-2 overflow-hidden">
              <div className={`relative p-6 h-full ${
                isNegative
                  ? "bg-red-50"
                  : "bg-white"
              }`}>

                <div className="relative">
                  <p className="text-xs font-semibold text-earth-600 mb-1">
                    {t("balance")}
                  </p>
                  <motion.div
                    key={billing.wallet_balance}
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ duration: 0.4, type: "spring" }}
                  >
                    <span className={`text-5xl sm:text-6xl font-serif lining-nums tabular-nums tracking-tight leading-none ${
                      isNegative ? "text-red-600" : "text-earth-900"
                    }`}>
                      {isNegative ? "-" : ""}฿{Math.abs(billing.wallet_balance).toLocaleString()}
                    </span>
                  </motion.div>

                  {/* Where ฿300 sits: hosts used to meet the rule only when refused. */}
                  {(() => {
                    const st = walletStatus(billing.plan_type, billing.wallet_balance);
                    const values = { min: LOW_WALLET_THRESHOLD.toLocaleString(), short: "short" in st ? st.short.toLocaleString() : "" };
                    const warn = st.kind === "low" || st.kind === "negative";
                    return (
                      <p className={`mt-2 text-sm ${warn ? "font-medium text-amber-800" : "text-earth-700"}`}>
                        {t(`threshold_${st.kind}`, values)}
                        {"short" in st && st.short > TOPUP_AMOUNTS[TOPUP_AMOUNTS.length - 1] && (
                          <> {t("threshold_multiple", { max: TOPUP_AMOUNTS[TOPUP_AMOUNTS.length - 1].toLocaleString() })}</>
                        )}
                        {/* "Too long" used to have no date: the same moment isHostBlocked uses. */}
                        {st.kind === "negative" && billing.wallet_negative_since && (() => {
                          const blockAt = walletBlockFrom(billing.wallet_negative_since);
                          const date = fmtDate(blockAt, "d MMM yyyy HH:mm", locale);
                          // Once the date has passed, "may close from" read as still to come.
                          const passed = blockAt.getTime() <= new Date().getTime();
                          return (
                            <span className="mt-1 block text-red-700">
                              {passed ? t("blockedSince", { date }) : t("blockFrom", { date })}
                            </span>
                          );
                        })()}
                      </p>
                    );
                  })()}

                  {billing.plan_type === "commission" && billing.effective_commission_pct != null && (
                    <p className="text-xs text-earth-600 mt-2">
                      {`${locale === "th" ? "คอมมิชชั่น" : "Commission"}: ${t("channelGuest")} ${billing.effective_commission_pct}% · ${t("channelQuick")} ${billing.effective_quick_commission_pct}%`}
                    </p>
                  )}

                  <div className="grid grid-cols-2 gap-3 mt-6">
                    <div className="flex items-center gap-3">
                      <div className="h-9 w-9 rounded-xl bg-brand-50 border border-brand/20 flex items-center justify-center shrink-0">
                        <TrendingUp className="h-4 w-4 text-brand" />
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-earth-600">{t("income")}</p>
                        <p className="text-lg font-serif lining-nums tabular-nums text-earth-900 leading-tight">
                          ฿{monthlyIncome.toLocaleString()}
                        </p>
                        <p className="text-xs text-earth-600">{t("thisMonth")}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="h-9 w-9 rounded-xl bg-amber-50 border border-amber-100 flex items-center justify-center shrink-0">
                        <TrendingDown className="h-4 w-4 text-amber-600" />
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-earth-600">{t("deductions")}</p>
                        <p className="text-lg font-serif lining-nums tabular-nums text-earth-900 leading-tight">
                          ฿{monthlyDeductions.toLocaleString()}
                        </p>
                        <p className="text-xs text-earth-600">{t("thisMonth")}</p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </Card>

            {/* ── Top-Up Form Card ── */}
            <Card className="md:col-span-3 overflow-hidden border-0 shadow-md">
              <CardContent className="p-6">
                <div className="flex items-center gap-2 mb-5">
                  <div className="h-8 w-8 rounded-lg bg-brand-50 border border-brand/20 flex items-center justify-center shrink-0">
                    <ArrowUpCircle className="h-4 w-4 text-brand" />
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-earth-900">{t("topUp")}</h2>
                    <p className="text-xs text-earth-600">{t("topUpInlineDesc")}</p>
                  </div>
                </div>

                {/* Amount selection */}
                <div className="space-y-3 mb-5">
                  <Label className="text-sm text-earth-800">{t("amount")} (THB)</Label>
                  <div className="grid grid-cols-3 gap-2">
                    {TOPUP_AMOUNTS.map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setTopupAmount(String(amt))}
                        aria-pressed={topupAmount === String(amt)}
                        className={`min-h-11 rounded-xl border py-2.5 text-sm font-medium transition-all ${
                          topupAmount === String(amt)
                            ? "border-brand/30 bg-brand-50 text-brand ring-1 ring-brand/20"
                            : "border-earth-200 text-earth-700 hover:bg-earth-50 hover:border-earth-300"
                        }`}
                      >
                        ฿{amt.toLocaleString()}
                      </button>
                    ))}
                  </div>
                </div>

                {/* PromptPay QR: after the amount, and only with it (a QR for ฿0 invited a hand-typed amount the upload then refused) */}
                {billing.platform_payment?.promptpay_id && Number(topupAmount) > 0 && (
                  <div className="mb-5">
                    <div className="flex flex-col items-center p-4 bg-earth-50 rounded-2xl border border-earth-100">
                      <p className="text-xs font-medium text-earth-600 mb-3">
                        {t("scanToPay")}
                      </p>
                      <PromptPayQr
                        promptpayId={billing.platform_payment.promptpay_id}
                        amount={Number(topupAmount) > 0 ? Number(topupAmount) : 0}
                      />
                      {topupAmount && Number(topupAmount) > 0 && (
                        <p className="text-lg font-mono font-bold text-earth-900 mt-2">
                          ฿{Number(topupAmount).toLocaleString()}
                        </p>
                      )}
                      {/* The top-up route refuses a slip older than an hour; say so before the transfer. */}
                      {topupAmount && Number(topupAmount) > 0 && (
                        <p className="mt-1 text-center text-xs text-earth-600">{t("slipWithinHour")}</p>
                      )}
                      {billing.platform_payment.bank_account_name && (
                        <p className="text-sm font-medium text-earth-700 mt-2">{billing.platform_payment.bank_account_name}</p>
                      )}
                      <p className="text-xs text-earth-600">
                        {locale === "th" ? "พร้อมเพย์" : "PromptPay"}: {billing.platform_payment.promptpay_id}
                      </p>
                    </div>
                  </div>
                )}

                {/* Upload slip — shown when amount is set */}
                <AnimatePresence>
                  {topupAmount && Number(topupAmount) > 0 && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      className="overflow-hidden"
                    >
                      <form onSubmit={handleTopup} className="space-y-4">
                        <Label className="text-sm text-earth-800">{t("paymentSlip")}</Label>

                        {topupFile ? (
                          <div className="rounded-2xl border bg-earth-50 p-3">
                            <p className="mb-2 text-center text-xs font-medium text-earth-600">{t("slipPreview")}</p>
                            {topupPreview && (
                              <img src={topupPreview} alt={t("slipPreview")} className="mx-auto max-h-52 rounded-xl object-contain" />
                            )}
                            <div className="mt-3 flex justify-center">
                              <Button type="button" variant="outline" size="sm" onClick={() => fileInputRef.current?.click()} className="rounded-full">
                                <ImageIcon className="mr-1.5 h-3.5 w-3.5" />{t("changeSlip")}
                              </Button>
                            </div>
                            <input
                              ref={fileInputRef}
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => setTopupFile(e.target.files?.[0] || null)}
                            />
                          </div>
                        ) : (
                          <div className="space-y-3">
                            <button type="button" onClick={() => fileInputRef.current?.click()}
                              className="flex w-full items-center gap-4 rounded-2xl border-2 border-dashed border-earth-300 p-4 text-left transition-colors hover:border-earth-400 hover:bg-earth-50">
                              <div className="rounded-xl bg-earth-100 p-2.5"><ImageIcon className="h-5 w-5 text-earth-500" /></div>
                              <div>
                                <p className="text-sm font-medium text-earth-700">{t("chooseFromGallery")}</p>
                                <p className="text-xs text-earth-600">{t("clickUpload")}</p>
                              </div>
                            </button>
                            <input
                              ref={fileInputRef}
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => setTopupFile(e.target.files?.[0] || null)}
                            />
                            {!isMobile && (
                              <>
                                <div className="relative flex items-center gap-3 py-1">
                                  <div className="flex-1 border-t border-earth-200" />
                                  <span className="text-xs font-medium text-earth-600">{t("orUploadFromPhone")}</span>
                                  <div className="flex-1 border-t border-earth-200" />
                                </div>
                                <div className="rounded-2xl border bg-earth-50 p-4 text-center">
                                  <p className="mb-3 text-xs text-earth-600">{t("scanToUploadSlip")}</p>
                                  <div className="mx-auto flex h-32 w-32 items-center justify-center rounded-xl border bg-white p-2">
                                    <QRCodeSVG value={topupUploadLink} size={100} level="M" />
                                  </div>
                                  <div className="mt-3 flex items-center justify-center gap-2 text-xs text-earth-600">
                                    <Loader2 className="h-3 w-3 animate-spin" />{t("waitingForPhoneUpload")}
                                  </div>
                                </div>
                              </>
                            )}
                          </div>
                        )}

                        {topupError && (
                          <p role="alert" className="text-sm text-red-700">
                            {ts(topupError)}
                          </p>
                        )}

                        <Button
                          type="submit"
                          disabled={topupLoading || !topupFile || !topupAmount}
                          className="w-full bg-brand hover:bg-brand-hover text-white rounded-xl h-11 shadow-md shadow-brand/10"
                        >
                          {topupLoading ? (
                            <Loader2 className="h-4 w-4 animate-spin mr-2" />
                          ) : (
                            <Upload className="h-4 w-4 mr-2" />
                          )}
                          {t("verifyAndTopUp")}
                        </Button>
                      </form>
                    </motion.div>
                  )}
                </AnimatePresence>
              </CardContent>
            </Card>
          </div>
      </motion.div>

      {/* ══════════════════════════════════════════════
          TAB SWITCHER
      ══════════════════════════════════════════════ */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.4, delay: 0.35 }}
      >
        <div className="flex items-center border-b border-earth-100">
          {(["transactions", "invoices"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={`relative px-5 py-3 text-sm font-medium transition-colors ${
                activeTab === tab
                  ? "text-brand"
                  : "text-earth-600 hover:text-earth-800"
              }`}
            >
              {t(tab)}
              {activeTab === tab && (
                <motion.div
                  layoutId="tab-underline"
                  className="absolute bottom-0 left-0 right-0 h-0.5 bg-brand rounded-full"
                  transition={{ type: "spring", stiffness: 400, damping: 30 }}
                />
              )}
            </button>
          ))}
        </div>
      </motion.div>

      {/* ══════════════════════════════════════════════
          TRANSACTIONS TAB
      ══════════════════════════════════════════════ */}
      {activeTab === "transactions" && (
        <motion.div
          key="txns"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className="space-y-4"
        >
          {/* Filter chips */}
          <div className="flex flex-wrap gap-2">
            {/* The guest AI chip only for hosts it has charged (086). */}
            {TXN_TYPE_FILTERS.filter((f) => f !== "ai_usage" || transactions.some((tx) => tx.type === "ai_usage")).map((f) => {
              const isActive = txnFilter === f;
              const labelKey = f === "all" ? "all"
                : f === "topup" ? "topups"
                : f === "commission" ? "commissions"
                : f === "refund" ? "refunds"
                : f === "ai_usage" ? "txGuestAi"
                : "adjustments";
              return (
                <button
                  key={f}
                  type="button"
                  onClick={() => setTxnFilter(f)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-all ${
                    isActive
                      ? "bg-brand text-white shadow-sm"
                      : "bg-earth-50 text-earth-600 hover:bg-earth-100 hover:text-earth-700"
                  }`}
                >
                  {t(labelKey)}
                </button>
              );
            })}
          </div>

          {/* Transaction list */}
          <Card className="overflow-hidden border-0 shadow-md">
            <CardContent className="p-0">
              {txnLoading && transactions.length === 0 ? (
                <div className="p-6 space-y-4">
                  {[1, 2, 3, 4, 5].map((i) => (
                    <div key={i} className="flex items-center gap-4">
                      <Skeleton className="h-9 w-9 rounded-xl" />
                      <div className="flex-1 space-y-1.5">
                        <Skeleton className="h-4 w-40" />
                        <Skeleton className="h-3 w-24" />
                      </div>
                      <Skeleton className="h-5 w-20" />
                    </div>
                  ))}
                </div>
              ) : filteredTxns.length === 0 ? (
                <div className="py-16 text-center">
                  <div className="mx-auto h-12 w-12 rounded-2xl bg-earth-50 flex items-center justify-center mb-3">
                    <Banknote className="h-5 w-5 text-earth-500" />
                  </div>
                  <p className="text-sm text-earth-600">{t("noTransactions")}</p>
                </div>
              ) : (
                <div className="divide-y divide-earth-50">
                  {filteredTxns.map((tx, i) => {
                    const config = TXN_TYPE_CONFIG[tx.type] || TXN_TYPE_CONFIG.adjustment;
                    const Icon = config.icon;
                    const isPositive = tx.amount > 0;
                    // Opens the booking's own detail dialog (bookings page ?booking=).
                    const href = tx.booking && tx.reference_id
                      ? `/dashboard/bookings?booking=${tx.reference_id}`
                      : null;
                    const rowClass = "flex items-center gap-4 px-5 py-4 hover:bg-earth-50/50 transition-colors";

                    const content = (
                      <>
                        {/* Type icon */}
                        <div className={`h-9 w-9 rounded-xl border flex items-center justify-center shrink-0 ${config.bg}`}>
                          <Icon className={`h-4 w-4 ${config.color}`} />
                        </div>

                        {/* Description */}
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-earth-900 truncate">
                            {getTxLabel(tx)}
                          </p>
                          {tx.booking && (
                            <p className="text-xs text-earth-600 truncate mt-0.5">
                              {getBookingDetail(tx.booking)}
                            </p>
                          )}
                          <p className="text-xs text-earth-600 tabular-nums mt-0.5">
                            {fmtDateStr(tx.created_at, "d MMM yyyy, HH:mm", locale)}
                          </p>
                        </div>

                        {/* Amount + balance */}
                        <div className="text-right shrink-0">
                          <p className={`text-sm font-semibold font-mono tabular-nums ${
                            isPositive ? "text-brand" : "text-red-700"
                          }`}>
                            {isPositive ? "+" : ""}฿{Math.abs(tx.amount).toLocaleString()}
                          </p>
                          <p className="text-xs text-earth-600 tabular-nums mt-0.5">
                            {t("balanceAfter")} ฿{tx.balance_after.toLocaleString()}
                          </p>
                        </div>

                        {/* Spacer on plain rows keeps every amount in one column */}
                        {href
                          ? <ChevronRight className="h-4 w-4 text-earth-500 shrink-0" />
                          : <span className="w-4 shrink-0" aria-hidden />}
                      </>
                    );

                    return (
                      <motion.div
                        key={tx.id}
                        initial={{ opacity: 0, x: -8 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: i * 0.03, duration: 0.25 }}
                      >
                        {href
                          ? <Link href={href} className={rowClass}>{content}</Link>
                          : <div className={rowClass}>{content}</div>}
                      </motion.div>
                    );
                  })}
                </div>
              )}

              {/* Load more */}
              {transactions.length < txnTotal && (
                <div className="border-t border-earth-50 p-4 text-center">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-xs text-earth-600 hover:text-brand"
                    onClick={() => fetchTransactions(txnPage + 1, true)}
                    disabled={txnLoading}
                  >
                    {txnLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 mr-1.5" />
                    )}
                    {t("loadMore")}
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </motion.div>
      )}

      {/* ══════════════════════════════════════════════
          INVOICES TAB
      ══════════════════════════════════════════════ */}
      {activeTab === "invoices" && (
        <motion.div
          key="invoices"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className="space-y-4"
        >
          {/* Filter chips */}
          <div className="flex flex-wrap gap-2">
            {INVOICE_STATUS_FILTERS.map((f) => {
              const isActive = invoiceFilter === f;
              return (
                <button
                  key={f}
                  type="button"
                  onClick={() => setInvoiceFilter(f)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-all ${
                    isActive
                      ? "bg-brand text-white shadow-sm"
                      : "bg-earth-50 text-earth-600 hover:bg-earth-100 hover:text-earth-700"
                  }`}
                >
                  {t(f)}
                </button>
              );
            })}
          </div>

          {/* Invoice list */}
          {invoiceLoading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-28 rounded-2xl" />
              ))}
            </div>
          ) : filteredInvoices.length === 0 ? (
            <Card className="border-0 shadow-md">
              <CardContent className="py-16 text-center">
                <div className="mx-auto h-12 w-12 rounded-2xl bg-earth-50 flex items-center justify-center mb-3">
                  <Receipt className="h-5 w-5 text-earth-500" />
                </div>
                <p className="text-sm text-earth-600">{t("noInvoices")}</p>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {filteredInvoices.map((inv, i) => {
                return (
                  <motion.div
                    key={inv.id}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: i * 0.06, duration: 0.3 }}
                  >
                    <Card className={`overflow-hidden border-0 shadow-md transition-shadow hover:shadow-lg ${
                      invoiceStatus(inv) === "overdue" ? "ring-1 ring-red-200" : ""
                    }`}>
                      <CardContent className="p-5">
                        <InvoiceSummary invoice={inv} planType={billing.plan_type} onPay={() => setPayInvoiceId(inv.id)} />
                      </CardContent>
                    </Card>
                  </motion.div>
                );
              })}
            </div>
          )}
        </motion.div>
      )}

      {/* Invoice pay dialog (shared with the Billing page) */}
      <InvoicePayDialog
        open={!!payInvoiceId}
        onOpenChange={(o) => { if (!o) setPayInvoiceId(null); }}
        invoiceId={payInvoiceId}
        amount={invoices.find((i) => i.id === payInvoiceId)?.amount ?? 0}
        platformPayment={billing.platform_payment}
        onPaid={fetchInvoices}
      />
    </div>
  );
}
