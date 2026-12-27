"use client";

import Link from "next/link";
import { X, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { LanguageSwitcherIcon } from "@/components/language-switcher-icon";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";

export interface MenuItem {
  icon: LucideIcon;
  label: string;
  /** A path, or "#id" to scroll to a section of this page. */
  href?: string;
  /** Runs on tap instead of following a link; the menu closes first. */
  onSelect?: () => void;
}

export interface MenuGroup {
  /** A small title over the group, e.g. "การจองของฉัน". */
  heading?: string;
  /** Lighter rows, for links most visitors don't need. */
  quiet?: boolean;
  items: MenuItem[];
}

interface FullScreenMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The site's or the homestay's name, on the menu's top row. */
  title: string;
  /** A line divides one group from the next. */
  groups: MenuGroup[];
  /** Radix's focus return as the menu closes; preventDefault it when handing off to a dialog. */
  onCloseAutoFocus?: (event: Event) => void;
  /** One Pine button under the list, e.g. the landing's Book: the open menu dims the page's own bar. */
  action?: { label: string; href: string };
}

const RING = "outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-pine";

/**
 * The phone and tablet menu of the public pages (owner's pick, 2026-12-27): a panel that drops over the header, as
 * tall as its list, with the page dimmed behind it. From sm it is a 400px column at the right.
 */
export function FullScreenMenu({ open, onOpenChange, title, groups, onCloseAutoFocus, action }: FullScreenMenuProps) {
  const t = useTranslations("bookingMenu");

  const renderItem = (item: MenuItem, quiet = false) => {
    const { icon: Icon, onSelect, href = "/" } = item;
    const className = `flex min-h-11 w-full cursor-pointer items-center gap-3.5 rounded-xl px-3 text-left text-base transition-colors hover:bg-mist active:bg-mist ${RING} ${quiet ? "text-ink-2" : "font-medium text-ink"}`;
    const content = (
      <>
        <Icon aria-hidden="true" strokeWidth={1.75} className={`size-5 shrink-0 ${quiet ? "" : "text-pine"}`} />
        {item.label}
      </>
    );
    if (onSelect) {
      return (
        <button
          type="button"
          className={className}
          onClick={() => {
            onOpenChange(false);
            onSelect();
          }}
        >
          {content}
        </button>
      );
    }
    if (href.startsWith("#")) {
      return (
        <a
          href={href}
          className={className}
          onClick={(e) => {
            e.preventDefault();
            onOpenChange(false);
            // Scroll once the sheet lets go of the page (as MobileBookingBar does); jump when motion is reduced.
            const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            setTimeout(() => document.querySelector(href)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" }), 150);
          }}
        >
          {content}
        </a>
      );
    }
    return (
      <Link href={href} className={className} onClick={() => onOpenChange(false)}>
        {content}
      </Link>
    );
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="top"
        showCloseButton={false}
        onCloseAutoFocus={onCloseAutoFocus}
        // A short drop with a fade, not the sheet's full-height slide; the fade alone under reduced motion.
        className="max-h-[100svh] gap-0 rounded-b-[20px] border-none bg-white ease-out data-[state=closed]:slide-out-to-top-4! data-[state=closed]:fade-out-0 data-[state=closed]:duration-150 data-[state=open]:slide-in-from-top-4! data-[state=open]:fade-in-0 data-[state=open]:duration-200 motion-reduce:data-[state=closed]:slide-out-to-top-0! motion-reduce:data-[state=open]:slide-in-from-top-0! sm:left-auto sm:w-[400px] sm:rounded-br-none"
      >
        <SheetDescription className="sr-only">{title}</SheetDescription>
        {/* The solid header's own row, so the name and "TH / EN" stay where they were and the X is where the menu button was. */}
        <div className="flex h-[68px] shrink-0 items-center justify-between gap-3 border-b border-line px-4 sm:px-6">
          <SheetTitle className="truncate text-lg font-bold text-ink">{title}</SheetTitle>
          <div className="flex items-center gap-2">
            <LanguageSwitcherIcon scrolled />
            <SheetClose
              aria-label={t("close")}
              className={`inline-flex size-11 cursor-pointer items-center justify-center rounded-full text-ink transition-colors hover:bg-mist ${RING}`}
            >
              <X size={22} strokeWidth={1.75} aria-hidden="true" />
            </SheetClose>
          </div>
        </div>
        {/* On a short phone the list scrolls and the button under it stays put. */}
        <div className="min-h-0 flex-1 divide-y divide-line overflow-y-auto">
          {groups.map(({ heading, quiet, items }) => (
            <div key={items[0].label} className="px-1 py-2 sm:px-3">
              {heading && <h3 className="px-3 pt-2 pb-1 text-sm font-semibold text-ink-2">{heading}</h3>}
              <ul>
                {items.map((item) => (
                  <li key={item.label}>{renderItem(item, quiet)}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        {action && (
          <div className="shrink-0 border-t border-line p-4 sm:px-6">
            <Link
              href={action.href}
              onClick={() => onOpenChange(false)}
              className="flex h-12 w-full items-center justify-center rounded-full bg-pine text-base font-semibold text-white transition-colors outline-none hover:bg-pine-hover focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2"
            >
              {action.label}
            </Link>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
