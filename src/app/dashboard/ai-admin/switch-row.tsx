import type { ReactNode } from "react";
import { SWITCH } from "@/components/dashboard/edit-panel";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

/** The whole row is the label, so the tap target is the row, not the switch. */
export function SwitchRow({ id, label, badge, text, checked, main, onChange }: {
  id: string;
  label: string;
  badge?: ReactNode;
  text: string;
  checked: boolean;
  /** The page's own switch, larger than the ones under it. */
  main?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label htmlFor={id} className={cn("flex cursor-pointer items-center justify-between gap-4 px-4", main ? "min-h-[76px] py-3.5" : "min-h-16 py-[11px] lg:px-5")}>
      <span className="min-w-0">
        <span className={cn("font-semibold text-earth-900", main ? "text-base leading-[1.4]" : "text-sm")}>
          <span id={`${id}-name`}>{label}</span> {badge}
        </span>
        <span id={`${id}-text`} className="mt-px block text-xs leading-[1.6] text-earth-700">{text}</span>
      </span>
      <Switch id={id} checked={checked} onCheckedChange={onChange} aria-labelledby={`${id}-name`} aria-describedby={`${id}-text`} className={SWITCH} />
    </label>
  );
}
