"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { CloudOff } from "lucide-react";
import { TOOL_OUTLINE, TOOL_PRIMARY } from "@/components/booking/tool-classes";

/**
 * The error page outside the dashboard and admin, which keep ErrorView (owner-approved mock, 2026-12-24, rest.html). No
 * header, photo or footer: whatever failed may be in them, and a homestay's guest never came from the platform's pages.
 * It shows a generic message only, never the error itself.
 */
export function GuestErrorView({
  title,
  description,
  retryLabel,
  onRetry,
  backHref,
  backLabel,
}: {
  title: ReactNode;
  description: ReactNode;
  retryLabel: ReactNode;
  onRetry: () => void;
  backHref: string;
  backLabel: ReactNode;
}) {
  return (
    <main role="alert" className="flex min-h-screen flex-col items-center justify-center bg-mist px-4 py-16">
      <div className="w-full max-w-md rounded-[18px] bg-white px-6 py-9 text-center shadow-soft md:px-9">
        <span aria-hidden="true" className="mx-auto flex size-14 items-center justify-center rounded-full bg-amber-100 text-amber-800">
          <CloudOff strokeWidth={1.75} className="size-7" />
        </span>
        <h1 className="mt-3.5 text-[23px] leading-snug font-bold text-balance text-ink">{title}</h1>
        <p className="mt-2 text-base leading-relaxed text-pretty text-ink-2">{description}</p>
        <div className="mt-6 grid gap-3">
          <button type="button" onClick={onRetry} className={TOOL_PRIMARY}>
            {retryLabel}
          </button>
          <Link href={backHref} className={TOOL_OUTLINE}>
            {backLabel}
          </Link>
        </div>
      </div>
    </main>
  );
}
