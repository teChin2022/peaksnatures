import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

/** One choice from a few, as pills: a list's filters (with how many each holds) or a page's lists. */
export function FilterChips<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string; count?: number }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  const counted = options.some((o) => o.count != null);
  // Phones scroll the row sideways: a filter opened by a link or Back must not
  // sit off-screen. Again when the counts arrive and widen the chips.
  useEffect(() => {
    const box = row.current?.getBoundingClientRect();
    const chip = row.current?.querySelector('[aria-pressed="true"]')?.getBoundingClientRect();
    if (!row.current || !box || !chip) return;
    row.current.scrollLeft += Math.max(0, chip.right + 16 - box.right) || Math.min(0, chip.left - 16 - box.left);
  }, [value, counted]);

  return (
    <div ref={row} role="group" aria-label={label} className="flex gap-1.5 py-0.5 max-sm:-mx-4 max-sm:overflow-x-auto max-sm:px-4 max-sm:[scrollbar-width:none] md:gap-2">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "h-11 shrink-0 cursor-pointer rounded-full border px-3 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-1 md:h-9",
            value === o.value ? "border-brand bg-brand text-white" : "border-earth-200 bg-white text-earth-700 hover:bg-earth-50",
          )}
        >
          {o.label}
          {o.count != null && <span className={cn("ml-1.5 font-normal lining-nums", value !== o.value && "text-earth-600")}>{o.count}</span>}
        </button>
      ))}
    </div>
  );
}
