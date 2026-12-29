"use client";

import { useRef, type ComponentProps, type ReactNode } from "react";
import { ArrowLeft, ChevronRight, Loader2, X, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

// What the host's list-and-edit pages (โฮมสเตย์, บ้านพัก) are built from.

export const LABEL = "mb-1.5 block text-sm font-semibold text-earth-900";
export const HINT = "mt-1.5 text-xs leading-[1.55] text-earth-600";
export const INPUT = "h-11 rounded-lg bg-white lg:h-10";
/** Number boxes without the browser's arrows: they push the figure off centre. */
export const NUMBER = "[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none";
/** The shared editor, with the page's box and finger-sized buttons. */
export const EDITOR = "overflow-hidden rounded-lg bg-white [&_button]:h-10 [&_button]:w-10";
export const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2";
export const PILL_BUTTON = "h-11 rounded-full border-earth-200 bg-white px-[18px] text-earth-800 shadow-none hover:bg-earth-50 lg:h-10";
export const PRIMARY = "h-11 rounded-full bg-brand px-[18px] text-white hover:bg-brand-hover hover:text-white lg:h-10";
export const CARD = "overflow-hidden rounded-[18px] border border-earth-200 bg-white";
/** The switch at finger size: 44 × 26, with a grey that shows on white when it is off. */
export const SWITCH = "cursor-pointer px-0.5 data-[size=default]:h-[26px] data-[size=default]:w-11 data-[state=unchecked]:bg-earth-500 [&>span]:size-5! [&>span]:data-[state=checked]:translate-x-[18px]!";
/** A phone's edit screen fills what is under the top bar (56px), so its save bar sits at the bottom. */
export const PHONE_SCREEN = "max-lg:-mt-4 max-lg:-mb-4 max-lg:flex max-lg:min-h-[calc(100dvh-56px)] max-lg:flex-col max-lg:sm:-mt-6 max-lg:sm:-mb-6";

export function TextField({ id, label, hint, error, warning, prefix, suffix, className, ...input }: {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  error?: string;
  warning?: string;
  /** Shown inside the box, before what is typed. */
  prefix?: string;
  /** The same, after it. */
  suffix?: string;
} & Omit<ComponentProps<"input">, "prefix">) {
  const note = error ?? warning;
  const props = { id, "aria-invalid": error ? true : undefined, "aria-describedby": note ? `${id}-note` : undefined, ...input };
  return (
    <div>
      <label htmlFor={id} className={LABEL}>{label}</label>
      {prefix || suffix ? (
        <div className={cn("flex items-center rounded-lg border border-input bg-white transition-[color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50", error && "border-destructive")}>
          {prefix && <span className="pl-3 text-sm whitespace-nowrap text-earth-600" aria-hidden>{prefix}</span>}
          <Input {...props} className={cn(INPUT, "h-[42px] border-0 shadow-none focus-visible:ring-0 lg:h-[38px]", prefix && "pl-0.5", className)} />
          {suffix && <span className="pr-3 text-sm text-earth-600" aria-hidden>{suffix}</span>}
        </div>
      ) : (
        <Input {...props} className={cn(INPUT, className)} />
      )}
      {note && <p id={`${id}-note`} className={cn("mt-1.5 text-xs", error ? "text-red-700" : "text-amber-800")}>{note}</p>}
      {hint && <p className={HINT}>{hint}</p>}
    </div>
  );
}

/** What a list says when it has no rows to show. */
export const Nothing = ({ title, hint, alert, children }: { title: string; hint?: string; alert?: boolean; children?: ReactNode }) => (
  <div role={alert ? "alert" : undefined} className="px-4 pt-10 pb-11 text-center text-sm text-balance text-earth-700">
    <p className="text-base font-semibold text-earth-900">{title}</p>
    {hint && <p className="mt-0.5">{hint}</p>}
    {children}
  </div>
);

/** One choice out of a few, as pills. */
export function PillChoice<T extends number | string>({ id, label, hint, error, options, value, name, onChange }: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  options: readonly T[];
  /** "" when nothing is picked yet. */
  value: T | "";
  name: (option: T) => string;
  onChange: (option: T) => void;
}) {
  return (
    <div>
      <p id={id} className={LABEL}>{label}</p>
      <div role="group" aria-labelledby={id} aria-describedby={error ? `${id}-note` : undefined} className="flex flex-wrap gap-2">
        {options.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={value === option}
            onClick={() => onChange(option)}
            className={cn(
              "min-h-10 cursor-pointer rounded-full border px-4 text-sm font-medium transition-colors",
              FOCUS,
              value === option ? "border-brand bg-brand-50 text-brand" : "border-earth-300 bg-white text-earth-800 hover:border-earth-500",
              error && "border-destructive hover:border-destructive",
            )}
          >
            {name(option)}
          </button>
        ))}
      </div>
      {error && <p id={`${id}-note`} className="mt-1.5 text-xs text-red-700">{error}</p>}
      {hint && <p className={HINT}>{hint}</p>}
    </div>
  );
}

/** One of a few choices. */
export function RadioCard({ name, value, checked, onPick, children }: { name: string; value: string | number; checked: boolean; onPick: () => void; children: ReactNode }) {
  return (
    <label className={cn("flex cursor-pointer items-start gap-3 rounded-[14px] border p-3.5 transition-colors", checked ? "border-brand bg-brand-50" : "border-earth-300 hover:border-earth-500")}>
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={onPick}
        className="mt-px h-5 w-5 shrink-0 cursor-pointer appearance-none rounded-full border border-earth-500 bg-white checked:border-[6px] checked:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      />
      <span className="min-w-0 flex-1 tabular-nums">{children}</span>
    </label>
  );
}

/** The gallery's delete badge: a 26px circle in a 44px target. */
export function RemovePhoto({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className="group absolute top-0 right-0 flex h-11 w-11 cursor-pointer items-start justify-end p-1.5 focus-visible:outline-none">
      <span className="grid h-[26px] w-[26px] place-items-center rounded-full bg-black/65 text-white group-focus-visible:ring-2 group-focus-visible:ring-white">
        <X className="h-3.5 w-3.5" aria-hidden />
      </span>
    </button>
  );
}

export const ADD_TILE = cn(
  "flex w-full cursor-pointer flex-col items-center justify-center gap-1 border-[1.5px] border-dashed border-earth-500 bg-white text-xs font-medium text-earth-700 transition-colors hover:bg-earth-50 disabled:cursor-wait",
  FOCUS,
);

/** Two equal buttons under one question. The first keeps things as they are, and has the focus. */
export function AskDialog({ open, title, description, note, children, stay, go, tone, busy = false, onStay, onGo, onClosed }: {
  open: boolean;
  title: string;
  description: ReactNode;
  note?: ReactNode;
  /** What the answer needs, such as a reason. */
  children?: ReactNode;
  stay: string;
  /** Left out when there is nothing to go ahead with. */
  go?: string;
  /** Which answer stands out: staying, going ahead, or a delete. */
  tone: "stay" | "go" | "delete";
  /** Going ahead is on its way: no second tap, and no closing. */
  busy?: boolean;
  onStay: () => void;
  onGo?: () => void;
  /** Off the screen: where the focus goes next is the caller's. */
  onClosed?: () => void;
}) {
  const stayRef = useRef<HTMLButtonElement>(null);
  return (
    <Dialog open={open} onOpenChange={(next) => !next && !busy && onStay()}>
      <DialogContent
        showCloseButton={false}
        className="max-h-[90dvh] overflow-y-auto rounded-[18px] sm:max-w-[400px]"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          stayRef.current?.focus();
        }}
        onCloseAutoFocus={onClosed}
      >
        <DialogHeader className="text-left">
          <DialogTitle className="leading-[1.4]">{title}</DialogTitle>
          <DialogDescription className="text-sm text-earth-700">{description}</DialogDescription>
        </DialogHeader>
        {note && <p className="rounded-[10px] bg-amber-50 px-3 py-2.5 text-sm [overflow-wrap:anywhere] text-amber-800">{note}</p>}
        {children}
        <DialogFooter className={cn("grid gap-2", go && "grid-cols-2")}>
          <Button ref={stayRef} variant="outline" disabled={busy} onClick={onStay} className={tone === "stay" ? PRIMARY : PILL_BUTTON}>{stay}</Button>
          {go && (
            <Button variant="outline" disabled={busy} onClick={onGo} className={tone === "go" ? PRIMARY : cn(PILL_BUTTON, tone === "delete" && "border-transparent bg-red-700 text-white hover:bg-red-800 hover:text-white")}>
              {busy && <Loader2 className="animate-spin" aria-hidden />}
              {go}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** One line of the topic list: what it is, and what is set now. `missing` turns the second line amber. */
export function TopicRow({ id, icon: Icon, label, text, missing, current, trailing: Trailing = ChevronRight, className, onOpen }: {
  id: string;
  icon: LucideIcon;
  label: string;
  text: ReactNode;
  missing?: boolean;
  current: boolean;
  trailing?: LucideIcon;
  className?: string;
  onOpen: () => void;
}) {
  return (
    <button
      id={id}
      type="button"
      aria-current={current ? "true" : undefined}
      onClick={onOpen}
      className={cn(
        "grid min-h-[60px] w-full cursor-pointer grid-cols-[20px_minmax(0,1fr)_16px] items-center gap-3 py-2 pr-3.5 pl-4 text-left text-sm transition-colors hover:bg-earth-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand lg:min-h-[49px] lg:py-1",
        current && "lg:bg-brand-50 lg:hover:bg-brand-50",
        className,
      )}
    >
      <Icon className={cn("h-[18px] w-[18px] text-earth-600", current && "lg:text-brand")} aria-hidden />
      <span className="min-w-0">
        <span className={cn("block font-medium text-earth-900", current && "lg:text-brand")}>{label}</span>
        <span className={cn("block truncate text-xs", missing ? "font-medium text-amber-800" : "text-earth-600")}>{text}</span>
      </span>
      <Trailing className="h-4 w-4 text-earth-600" aria-hidden />
    </button>
  );
}

/**
 * The open topic, with the one save bar the host's edit pages share. From lg it is a card beside the list;
 * on phones it takes the list's place while `open`, and the page around it hides the rest.
 */
export function EditPanel({ title, open, session, dirty, saving, uploading, labels, closable = false, action, bar, onBack, onCancel, onSubmit, children }: {
  title: string;
  /** Phones: this panel is what the screen shows. */
  open: boolean;
  /** Changes with every fresh draft, so the form starts clean. */
  session: number;
  dirty: boolean;
  saving: boolean;
  uploading: boolean;
  labels: { back: string; unsaved: string; save: string; cancel: string };
  /** Cancel closes the form, so it is there before anything is typed. */
  closable?: boolean;
  /** Beside the title: deleting the item, where it can be. */
  action?: ReactNode;
  /** In place of the save bar's buttons; null for no bar at all. */
  bar?: ReactNode;
  onBack: () => void;
  onCancel: () => void;
  onSubmit: () => void;
  children: ReactNode;
}) {
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
      className={cn(
        "flex min-w-0 flex-col max-lg:flex-1 lg:sticky lg:top-8 lg:max-h-[calc(100dvh-140px)] lg:min-h-[320px] lg:overflow-hidden lg:rounded-[18px] lg:border lg:border-earth-200 lg:bg-white",
        !open && "max-lg:hidden",
      )}
    >
      <div className="flex items-center gap-1 max-lg:pt-1 lg:min-h-[50px] lg:px-6 lg:pt-2.5">
        <button
          type="button"
          aria-label={labels.back}
          onClick={onBack}
          className="-ml-3 grid h-11 w-11 cursor-pointer place-items-center rounded-full text-earth-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:hidden"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden />
        </button>
        <h2 id="edit-heading" tabIndex={-1} className="min-w-0 flex-1 text-base font-semibold text-earth-900 outline-none">{title}</h2>
        {action}
      </div>
      {/* Nothing typed while a save is on its way can be lost to it. */}
      <div key={session} inert={saving} className="@container pt-3 pb-6 lg:overflow-y-auto lg:px-6 lg:pt-1.5 lg:pb-7">
        <div className="grid gap-5 [&>*]:min-w-0">{children}</div>
      </div>
      {bar !== null && (
        <div className="sticky bottom-0 z-10 mt-auto flex items-center justify-end gap-2 border-t border-earth-200 bg-white py-3 max-lg:-mx-4 max-lg:px-4 max-lg:pb-[calc(0.75rem+env(safe-area-inset-bottom))] max-lg:sm:-mx-6 max-lg:sm:px-6 lg:px-6">
          {bar ?? (
            <>
              <p role="status" className="min-w-0 flex-1 text-xs leading-[1.4] font-medium text-earth-800 lg:text-sm">{dirty && labels.unsaved}</p>
              {(dirty || closable) && (
                <Button type="button" variant="outline" disabled={saving || uploading} onClick={onCancel} className={PILL_BUTTON}>{labels.cancel}</Button>
              )}
              <Button type="submit" disabled={!dirty || saving || uploading} className={PRIMARY}>
                {saving && <Loader2 className="animate-spin" aria-hidden />}
                {labels.save}
              </Button>
            </>
          )}
        </div>
      )}
    </form>
  );
}
