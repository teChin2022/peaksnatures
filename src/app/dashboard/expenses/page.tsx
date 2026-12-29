"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { CARD, Nothing, PILL_BUTTON, PRIMARY } from "@/components/dashboard/edit-panel";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { billingTodayStr } from "@/lib/billing-dates";
import { cn } from "@/lib/utils";
import { ExpenseForm } from "./expense-form";
import type { ExpenseRow, MonthData } from "./figures";
import { Lists, type Tab } from "./lists";
import { MonthBar } from "./month-bar";
import { Summary } from "./summary";

/** One month's figures and lists (null month: this Bangkok month), or null when it could not be loaded. */
async function fetchMonth(month: string | null): Promise<MonthData | null> {
  try {
    const res = await fetch(month ? `/api/host/expenses?month=${month}` : "/api/host/expenses", { cache: "no-store" });
    return res.ok ? ((await res.json()) as MonthData) : null;
  } catch {
    return null;
  }
}

/** Owner-only: the middleware sends staff logins away, and /api/host/expenses refuses them. */
export default function ExpensesPage() {
  const t = useTranslations("expenses");
  const tc = useTranslations("common");
  const today = billingTodayStr();
  const thisMonth = today.slice(0, 7);
  // The first load names no month: the server says which one it is in Bangkok.
  const [picked, setPicked] = useState<string | null>(null);
  const month = picked ?? thisMonth;
  const [data, setData] = useState<MonthData | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [tab, setTab] = useState<Tab>("out");
  // The form, kept after it closes so it can slide away. `n` starts it clean.
  const [form, setForm] = useState<{ row?: ExpenseRow; n: number; open: boolean }>({ n: 0, open: false });
  // The row just added or corrected, tinted for a moment so the host sees where it landed.
  const [savedId, setSavedId] = useState<string | null>(null);
  // The month to load and a counter so a retry reloads it.
  const [request, setRequest] = useState<{ month: string | null; n: number }>({ month: null, n: 0 });
  // The row the focus goes back to once the form is off the screen; without one, the add button.
  const backTo = useRef<string | undefined>(undefined);

  useEffect(() => {
    // Quick ‹ › taps can answer out of order: only the latest request may fill the page.
    let live = true;
    fetchMonth(request.month).then((body) => {
      if (!live) return;
      if (body) setPicked(body.month);
      setData(body);
      setLoadFailed(!body);
    });
    return () => {
      live = false;
    };
  }, [request]);

  useEffect(() => {
    // Once the saved row is on screen: bring it into view, then let the tint fade.
    if (!savedId || !data?.expenses.some((row) => row.id === savedId)) return;
    const el = document.getElementById(`expense-${savedId}`);
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: "nearest" });
    const timer = setTimeout(() => setSavedId(null), 2500);
    return () => clearTimeout(timer);
  }, [data, savedId]);

  /** Another month: the skeleton until it arrives. */
  const goTo = (next: string) => {
    setPicked(next);
    setData(null);
    setLoadFailed(false);
    setRequest((r) => ({ month: next, n: r.n + 1 }));
  };
  /** The same month after a change: the old figures stay on screen until the new ones arrive. */
  const reload = () => setRequest((r) => ({ month, n: r.n + 1 }));

  const openForm = (row?: ExpenseRow) => {
    backTo.current = row?.id;
    setForm((was) => ({ row, n: was.n + 1, open: true }));
  };
  const closeForm = () => setForm((was) => ({ ...was, open: false }));

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl leading-[1.35] font-bold text-earth-900">{t("title")}</h1>
        <Button id="expense-add" className={cn(PRIMARY, "px-4 font-semibold has-[>svg]:px-4")} onClick={() => openForm()}>
          <Plus aria-hidden />
          {t("add")}
        </Button>
      </div>
      <MonthBar month={month} thisMonth={thisMonth} onMonth={goTo} />

      {loadFailed ? (
        <section className={CARD}>
          <Nothing alert title={t("errorLoad")} hint={t("errorLoadHint")}>
            <Button variant="outline" onClick={() => goTo(month)} className={cn(PILL_BUTTON, "mt-3.5")}>{t("retry")}</Button>
          </Nothing>
        </section>
      ) : data === null ? (
        <div role="status" className="grid gap-4 lg:gap-6">
          <span className="sr-only">{tc("loading")}</span>
          <Skeleton className="h-[330px] rounded-[18px] md:h-[232px]" />
          <Skeleton className="h-[420px] rounded-[18px]" />
        </div>
      ) : (
        <div className="grid gap-4 lg:gap-6">
          <Summary data={data} />
          <Lists data={data} tab={tab} onTab={setTab} savedId={savedId} onEdit={openForm} />
        </div>
      )}

      <ExpenseForm
        key={form.n}
        row={form.row}
        day={month === thisMonth ? today : `${month}-01`}
        today={today}
        open={form.open}
        onClose={closeForm}
        onSaved={(spentOn, id) => {
          toast.success(t(form.row ? "updated" : "saved"));
          backTo.current = id;
          closeForm();
          setTab("out");
          setSavedId(id);
          const savedMonth = spentOn.slice(0, 7);
          if (savedMonth === month) reload();
          else goTo(savedMonth);
        }}
        onRemoved={() => {
          toast.success(t("removed"));
          backTo.current = undefined;
          closeForm();
          reload();
        }}
        onClosed={() => (document.getElementById(`expense-${backTo.current}`) ?? document.getElementById("expense-add"))?.focus({ preventScroll: true })}
      />
    </div>
  );
}
