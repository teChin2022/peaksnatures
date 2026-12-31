"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Loader2, X } from "lucide-react";
import { ICON_BUTTON } from "@/app/dashboard/calendar/month-picker";
import { AskDialog, FOCUS, LABEL, PillChoice, PRIMARY, TextField } from "@/components/dashboard/edit-panel";
import { DateButton, MonthCalendar } from "@/components/dashboard/month-calendar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fmtDateStr } from "@/lib/format-date";
import { EXPENSE_CATEGORIES, type ExpenseCategory } from "@/lib/host-finance";
import { cn } from "@/lib/utils";
import { baht, type ExpenseRow } from "./figures";

const MAX_AMOUNT = 10_000_000;

const focusOn = (id: string) => document.getElementById(id)?.focus();

/** Adds an expense, or corrects `row`; deleting it is in here too, and asks first. */
export function ExpenseForm({ row, day, today, open, onClose, onSaved, onRemoved, onClosed }: {
  row?: ExpenseRow;
  /** The day a new one starts on. */
  day: string;
  today: string;
  open: boolean;
  onClose: () => void;
  onSaved: (spentOn: string, id: string) => void;
  onRemoved: () => void;
  /** Off the screen: the page takes the focus back. */
  onClosed: () => void;
}) {
  const t = useTranslations("expenses");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [category, setCategory] = useState<ExpenseCategory | "">(row?.category ?? "");
  const [amount, setAmount] = useState(row ? baht(row.amount).slice(1) : "");
  const [date, setDate] = useState(row?.spent_on ?? day);
  const [note, setNote] = useState(row?.note ?? "");
  const [errors, setErrors] = useState<{ category?: string; amount?: string }>({});
  const [picking, setPicking] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const asked = useRef(false);
  const calendarRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // A short phone opens it below the fold.
    if (picking) calendarRef.current?.scrollIntoView({ block: "nearest" });
  }, [picking]);

  const closeCalendar = () => {
    setPicking(false);
    focusOn("expense-date");
  };

  const save = async () => {
    const value = Number(amount.replace(/,/g, "").trim());
    const invalid = {
      category: category ? undefined : t("errorCategory"),
      amount: !amount.trim() ? t("errorAmountRequired") : value >= 0.01 && value <= MAX_AMOUNT ? undefined : t("errorAmount"),
    };
    setErrors(invalid);
    setFailed(null);
    if (invalid.category) return document.querySelector<HTMLElement>("[aria-labelledby=expense-category] button")?.focus();
    if (invalid.amount) return focusOn("expense-amount");

    setBusy(true);
    try {
      const res = await fetch(row ? `/api/host/expenses/${row.id}` : "/api/host/expenses", {
        method: row ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ spent_on: date, category, amount: value, note: note.trim() || null }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const { id } = (await res.json()) as { id: string };
      onSaved(date, id);
    } catch {
      setFailed(t("errorSave"));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!row) return;
    setBusy(true);
    setFailed(null);
    try {
      const res = await fetch(`/api/host/expenses/${row.id}`, { method: "DELETE" });
      // 404: already gone (deleted in another tab), which is what the host wanted.
      if (!res.ok && res.status !== 404) throw new Error(String(res.status));
      onRemoved();
    } catch {
      setFailed(t("errorRemove"));
    } finally {
      setBusy(false);
    }
  };

  const ask = (next: boolean) => {
    asked.current = !next;
    setFailed(null);
    setAsking(next);
  };

  const problem = failed && <p role="alert" className="mb-2.5 text-sm text-red-700">{failed}</p>;
  return (
    <>
      <Dialog open={open && !asking} onOpenChange={(next) => !next && !busy && onClose()}>
        <DialogContent
          showCloseButton={false}
          aria-describedby={undefined}
          // Phones: a sheet at the thumb, the width of the screen.
          className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden rounded-[18px] border-0 p-0 max-sm:top-auto max-sm:bottom-0 max-sm:max-h-[94dvh] max-sm:max-w-none max-sm:translate-y-0 max-sm:rounded-b-none max-sm:data-[state=closed]:slide-out-to-bottom max-sm:data-[state=closed]:zoom-out-100 max-sm:data-[state=open]:slide-in-from-bottom max-sm:data-[state=open]:zoom-in-100 sm:max-w-md"
          onOpenAutoFocus={(e) => {
            // The title, so no keyboard covers the form on a phone; back from the question, the button that asked it.
            e.preventDefault();
            if (asked.current) focusOn("expense-remove");
            else titleRef.current?.focus();
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            if (!asking) onClosed();
          }}
          onEscapeKeyDown={(e) => {
            if (!picking) return;
            e.preventDefault();
            closeCalendar();
          }}
        >
          <DialogHeader className="flex-row items-center justify-between pt-2.5 pr-1.5 pb-1 pl-4 text-left sm:pt-3.5 sm:pr-3 sm:pb-1.5 sm:pl-6">
            <DialogTitle ref={titleRef} tabIndex={-1} className="leading-[1.4] text-earth-900 outline-none">{t(row ? "editTitle" : "addTitle")}</DialogTitle>
            <DialogClose aria-label={tc("close")} disabled={busy} className={ICON_BUTTON}><X className="h-5 w-5" aria-hidden /></DialogClose>
          </DialogHeader>
          <form
            noValidate
            className="flex min-h-0 flex-1 flex-col"
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy) save();
            }}
          >
            <div inert={busy} className="grid min-h-0 flex-1 content-start gap-5 overflow-y-auto px-4 pt-1 pb-5 sm:px-6 [&>*]:min-w-0">
              <div className="[&_button]:min-h-11 [&_button]:px-3.5 lg:[&_button]:min-h-10">
                <PillChoice
                  id="expense-category"
                  label={t("category")}
                  error={errors.category}
                  options={EXPENSE_CATEGORIES}
                  value={category}
                  name={(option) => t(`categories.${option}`)}
                  onChange={(option) => {
                    setCategory(option);
                    setErrors((was) => ({ ...was, category: undefined }));
                  }}
                />
              </div>
              <div className="grid grid-cols-2 items-start gap-3">
                <TextField
                  id="expense-amount"
                  label={t("amount")}
                  prefix="฿"
                  error={errors.amount}
                  inputMode="decimal"
                  autoComplete="off"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="pl-1.5 tabular-nums"
                />
                <div>
                  <p id="expense-date-label" className={LABEL}>{t("date")}</p>
                  <DateButton
                    id="expense-date"
                    aria-labelledby="expense-date-label expense-date"
                    aria-expanded={picking}
                    onClick={() => setPicking(!picking)}
                    day={date}
                    empty=""
                  />
                </div>
              </div>
              {picking && (
                <div ref={calendarRef} className="-mt-2 scroll-mb-3 [&_[data-slot=calendar]]:max-w-none">
                  <MonthCalendar
                    from={date}
                    today={today}
                    last={today}
                    picked={(option) => option === date}
                    onPick={(option) => {
                      setDate(option);
                      closeCalendar();
                    }}
                  />
                </div>
              )}
              <TextField
                id="expense-note"
                label={<>{t("note")} <span className="font-normal text-earth-600">{t("optional")}</span></>}
                maxLength={200}
                autoComplete="off"
                placeholder={t("notePlaceholder")}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
            <div className="border-t border-earth-200 px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:px-6 sm:pb-4">
              {!asking && problem}
              <div className="flex items-center gap-2">
                {row && (
                  <button id="expense-remove" type="button" disabled={busy} onClick={() => ask(true)} className={cn("min-h-12 cursor-pointer rounded-full pr-4 pl-1 text-sm font-medium whitespace-nowrap text-red-700 underline-offset-4 hover:underline", FOCUS)}>
                    {t("remove")}
                  </button>
                )}
                <Button type="submit" disabled={busy} className={cn(PRIMARY, "h-12 flex-1 font-semibold lg:h-12")}>
                  {busy && <Loader2 className="animate-spin" aria-hidden />}
                  {t("save")}
                </Button>
              </div>
            </div>
          </form>
        </DialogContent>
      </Dialog>
      {row && (
        <AskDialog
          open={open && asking}
          title={t("removeTitle")}
          description={t("removeDesc")}
          stay={t("keep")}
          go={t("removeGo")}
          tone="delete"
          busy={busy}
          onStay={() => ask(false)}
          onGo={remove}
          onClosed={() => !open && onClosed()}
        >
          <div>
            {problem}
            <p className="flex justify-between gap-3 rounded-[10px] bg-earth-50 px-3 py-2.5 text-sm text-earth-900 tabular-nums">
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {t(`categories.${row.category}`)} · {fmtDateStr(row.spent_on, "d MMM", locale)}
                {row.note && <span className="block">{row.note}</span>}
              </span>
              <b className="font-semibold whitespace-nowrap">{baht(row.amount)}</b>
            </p>
          </div>
        </AskDialog>
      )}
    </>
  );
}
