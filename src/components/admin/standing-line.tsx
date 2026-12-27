import { TriangleAlert } from "lucide-react";
import type { Standing } from "@/app/admin/standing";
import { cn } from "@/lib/utils";

const TONES: Record<Standing["tone"], string> = {
  "": "font-medium text-earth-800",
  ok: "font-medium text-brand",
  warn: "font-medium text-amber-800",
  bad: "font-semibold text-red-700",
  off: "font-medium text-earth-600",
};

/** Where a host or homestay stands, in words with a colour and, for trouble, a sign: never by colour alone. */
export function StandingLine({ standing: { tone, title, note }, className, noteClassName }: { standing: Standing; className?: string; noteClassName?: string }) {
  return (
    <span className={cn("block text-sm lining-nums", className)}>
      <span className={TONES[tone]}>
        {(tone === "warn" || tone === "bad") && <TriangleAlert className="mr-[5px] inline-block size-[15px] align-[-3px]" aria-hidden />}
        {title}
      </span>
      {note && <span className={cn("block text-xs text-earth-600", noteClassName)}>{note}</span>}
    </span>
  );
}
