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
  return (
    <div role="group" aria-label={label} className="flex gap-1.5 py-0.5 max-sm:-mx-4 max-sm:overflow-x-auto max-sm:px-4 max-sm:[scrollbar-width:none] md:gap-2">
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
