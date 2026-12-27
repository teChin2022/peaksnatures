"use client";

import { useState, useRef, useSyncExternalStore } from "react";
import Link from "next/link";
import Image from "next/image";
import { ArrowRightLeft, BedDouble, ChevronLeft, CircleQuestionMark, Info, LogIn, Menu, PenLine, ReceiptText, Star, UserRound, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FullScreenMenu, type MenuItem } from "@/components/full-screen-menu";
import { LanguageSwitcherIcon } from "@/components/language-switcher-icon";
import { ResumeBookingDialog } from "@/components/booking/resume-booking-dialog";

interface BookingHeaderProps {
  homestayName: string;
  logoUrl?: string | null;
  slug: string;
  homestayId: string;
  /**
   * False when the host has booking_draft_hours = 0, or bookings are blocked.
   * Needs BookingCartProvider, so it stays false on the landing.
   */
  resumeEnabled?: boolean;
  /** Landing mode (/[slug]): a Book button that links here. /book itself has none. */
  bookHref?: string;
  /** Landing mode: the host can't take bookings, so the Book button is left out. */
  bookingDisabled?: boolean;
  /** Landing section links, inline in the header from xl. The menus hold the booking tools, as on /book. */
  navItems?: { href: string; label: string }[];
  /** Landing only: tonight's price (homestayPrice), shown beside the scrolled Book button from lg until xl. */
  price?: { price: number; from: boolean } | null;
}

// Solid once the hero's top is scrolled past. Read from the page itself, so a
// reload mid-page or a #section link starts solid, with no scroll event needed.
const subscribeScroll = (onChange: () => void) => {
  window.addEventListener("scroll", onChange, { passive: true });
  window.addEventListener("resize", onChange);
  return () => {
    window.removeEventListener("scroll", onChange);
    window.removeEventListener("resize", onChange);
  };
};
const pastHeroTop = () => window.scrollY > window.innerHeight * 0.15;
const atTopOnServer = () => false;

// The phone menu's icon for each landing section. The page is a Server Component, so it can't pass components along.
const SECTION_ICONS: Record<string, LucideIcon> = { "#about": Info, "#rooms": BedDouble, "#host": UserRound, "#reviews": Star, "#faq": CircleQuestionMark };

export function BookingHeader({ homestayName, logoUrl, slug, homestayId, resumeEnabled = false, bookHref, bookingDisabled = false, navItems = [], price = null }: BookingHeaderProps) {
  const past = useSyncExternalStore(subscribeScroll, pastHeroTop, atTopOnServer);
  // The landing (redesign 2026-12-20) has no full-screen hero: at the top its header sits over the phone carousel below
  // lg and over the page's light top from lg, so it is white below lg and ink from lg until it turns solid. Whole class
  // strings below, so Tailwind sees every one.
  const landing = Boolean(bookHref);
  // /book (redesign 2026-12-22): the header stays on the photo and scrolls away with it, so it never turns solid.
  const scrolled = landing && past;
  // The landing's section links need xl: at lg they wrap to two lines and crowd the Book button.
  const inlineNav = navItems.length > 0;
  // The booking menu is named in words on the landing's xl row and on /book.
  const named = inlineNav || !landing;
  const [resumeOpen, setResumeOpen] = useState(false);
  // Set while the resume item is handing off to its dialog, read once by
  // keepFocusForResume below. A ref, not state: it must be readable in the same
  // interaction, and it must not re-render the nav.
  const openingResumeRef = useRef(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const t = useTranslations("bookingMenu");
  const tb = useTranslations("booking");
  const tc = useTranslations("common");
  const tl = useTranslations("landing");
  const tr = useTranslations("reviews");
  const tp = useTranslations("home");
  const tbp = useTranslations("bookPage");
  // Forest on the solid header, white over the hero photo.
  const focusRing = scrolled
    ? "outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2"
    : landing
      ? "outline-none focus-visible:ring-2 focus-visible:ring-white lg:focus-visible:ring-pine lg:focus-visible:ring-offset-2"
      : "outline-none focus-visible:ring-2 focus-visible:ring-white";
  const iconButton = scrolled
    ? "text-ink hover:bg-mist"
    : landing
      ? "text-white hover:bg-white/10 lg:text-ink lg:hover:bg-mist"
      : "text-white hover:bg-white/10";

  const openResume = () => {
    openingResumeRef.current = true;
    setResumeOpen(true);
  };
  // Radix hands focus back to the trigger as a menu closes. When the close is
  // the one opening the resume dialog, that focus return fights the dialog's
  // focus trap — survivable on desktop, it traps the field on iOS Safari.
  // Suppressing it here is what lets either menu close normally; their link
  // items still get the focus return they want.
  const keepFocusForResume = (e: Event) => {
    if (!openingResumeRef.current) return;
    openingResumeRef.current = false;
    e.preventDefault();
  };

  // Phones and tablets: the booking tools (owner, 2026-11-15). On the landing its section links
  // lead and the tools follow under "การจองของฉัน" (owner, 2026-12-15: a 10k px phone page had no
  // way to jump). "ทำรายการจองต่อ" needs the booking page (resumeEnabled is false on the landing);
  // /book also links back to the homestay's page.
  const toolItems: MenuItem[] = [
    { icon: LogIn, label: t("checkInOut"), href: `/${slug}/check-in-out` },
    { icon: ArrowRightLeft, label: t("changeBooking"), href: `/${slug}/change-booking` },
    ...(resumeEnabled ? [{ icon: ReceiptText, label: t("resumeBooking"), onSelect: openResume }] : []),
    { icon: PenLine, label: tr("writeReview"), href: `/${slug}/reviews` },
  ];
  const pageItems: MenuItem[] = landing
    ? navItems.map((item) => ({ ...item, icon: SECTION_ICONS[item.href] ?? Info }))
    : [{ icon: Info, label: tl("viewDetails"), href: `/${slug}` }];

  return (
    <nav
      // /book's checkout hides this while it is open (booking-section): its links would leave mid-payment.
      data-site-header=""
      // Solid once scrolled (DESIGN.md: no glass, no shadow); the 1px border is there in both states so only its colour changes.
      className={`${landing ? "fixed" : "absolute"} top-0 left-0 right-0 z-50 border-b transition-colors duration-300 ${
        scrolled
          ? "border-line bg-white py-3"
          : landing
            ? // A shade over the carousel's top so white reads on any photo (at /45 "TH / EN" fell to 4.3:1); none over
              // the light top from lg. no-repeat: it started again, at its darkest, under the 1px border (a black line).
              "border-transparent bg-gradient-to-b from-black/60 to-transparent bg-no-repeat py-3 lg:bg-none"
            : "border-transparent bg-transparent py-2.5 md:py-3.5"
      }`}
    >
      {/* The name, the section links and the buttons never touch; the name truncates first. 12px on phones, where a
          wider gap cut a long Thai name beside "TH / EN". */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3 md:gap-6">
        {landing ? (
          <Link href={`/${slug}`} className={`flex items-center gap-3 min-w-0 rounded-full py-2 -my-2 ${focusRing}`}>
            {logoUrl ? (
              <Image
                src={logoUrl}
                alt={homestayName}
                width={32}
                height={32}
                className="h-8 w-8 rounded-full object-cover shadow-sm shrink-0"
              />
            ) : (
              <div />
            )}
            <span
              // No hero name to repeat any more: the header names the place from the first paint.
              className={`truncate text-lg font-bold transition-colors duration-300 ${scrolled ? "text-ink" : "text-white lg:text-pine"}`}
            >
              {homestayName}
            </span>
          </Link>
        ) : (
          // The photo below names the homestay, so the way back says where it goes.
          <Link href={`/${slug}`} className={`-ml-1.5 inline-flex min-h-11 items-center gap-1.5 rounded-full pr-2 text-[15px] font-semibold whitespace-nowrap text-white ${focusRing}`}>
            <ChevronLeft aria-hidden className="size-5 shrink-0" />
            {tbp("backToStay")}
          </Link>
        )}
        {inlineNav && (
          // gap-5 so the Thai row (the longest) fits the 1280px cap beside the named booking menu.
          <div className="hidden xl:flex items-center gap-5">
            {navItems.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className={`whitespace-nowrap rounded-sm text-sm font-medium transition-colors ${focusRing} ${
                  // xl only, so the landing's light top: ink there too.
                  scrolled || landing ? "text-ink-2 hover:text-ink" : "text-white underline-offset-4 hover:underline"
                }`}
              >
                {item.label}
              </a>
            ))}
          </div>
        )}
        <div className="flex items-center gap-2">
          {/* The phone bar's price, beside Book once scrolled (owner, re-critique 2026-12-16). Not from xl: there the
              section links leave the row about 5px. Invisible over the hero, so it isn't read or reached there. */}
          {price && bookHref && !bookingDisabled && (
            <p
              className={`hidden lg:block xl:hidden mr-2 text-right leading-tight transition-[opacity,visibility] duration-300 ${
                scrolled ? "visible opacity-100" : "invisible opacity-0"
              }`}
            >
              <span className="block text-[13px] text-ink-2">{tp(price.from ? "card.from" : "card.price")}</span>
              <span className="whitespace-nowrap">
                <span className="font-serif text-xl text-ink lining-nums">฿{price.price.toLocaleString()}</span>
                <span className="ml-1 text-sm text-ink-2">{tc("perNight")}</span>
              </span>
            </p>
          )}
          {bookHref && !bookingDisabled && (
            <Link
              href={bookHref}
              // From lg, once scrolled: below lg the bottom bar books, and at the top the booking card sits beside the
              // photos (redesign 2026-12-20). 44px for touch screens.
              className={`h-11 items-center whitespace-nowrap rounded-full bg-pine px-5 text-[15px] font-medium text-white transition-colors hover:bg-pine-hover outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2 ${
                scrolled ? "hidden lg:inline-flex" : "hidden"
              }`}
            >
              {tb("bookHouse")}
            </Link>
          )}
          <LanguageSwitcherIcon scrolled={scrolled} inkFromLg={landing} />
          <button
            type="button"
            // The booking tools (toolItems); on the landing, its section links first (the xl row holds them from xl).
            aria-label={bookHref ? tc("menu") : t("aria")}
            onClick={() => setMenuOpen(true)}
            className={`${!landing ? "md:hidden" : inlineNav ? "xl:hidden" : "lg:hidden"} inline-flex h-11 w-11 items-center justify-center rounded-full transition-colors cursor-pointer ${focusRing} ${iconButton}`}
          >
            <Menu size={20} />
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              {/* Named in words on the landing's xl row: beside six section links an icon read as "more links"
                  (critique 2026-12-15). On /book too, from md (redesign 2026-12-22). */}
              <button
                type="button"
                aria-label={named ? undefined : t("aria")}
                className={`hidden ${inlineNav ? "xl:inline-flex gap-2 whitespace-nowrap border border-line-strong bg-white px-4 text-sm font-medium text-ink hover:bg-mist" : !landing ? "md:inline-flex gap-2 whitespace-nowrap bg-white px-[18px] text-sm font-semibold text-ink hover:bg-mist" : `lg:inline-flex w-11 justify-center ${iconButton}`} h-11 items-center rounded-full transition-colors cursor-pointer ${focusRing}`}
              >
                <Menu size={named ? 18 : 20} aria-hidden="true" />
                {named && t("myBooking")}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="w-56"
              onCloseAutoFocus={keepFocusForResume}
            >
              <DropdownMenuItem asChild>
                <Link href={`/${slug}/check-in-out`} className="cursor-pointer">
                  <LogIn className="mr-2 h-4 w-4" />
                  {t("checkInOut")}
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href={`/${slug}/change-booking`} className="cursor-pointer">
                  <ArrowRightLeft className="mr-2 h-4 w-4" />
                  {t("changeBooking")}
                </Link>
              </DropdownMenuItem>
              {resumeEnabled && (
                <DropdownMenuItem
                  className="cursor-pointer"
                  // No preventDefault: that kept the menu open behind the
                  // dialog and left it open afterwards. Let Radix close it and
                  // neutralise the focus return in onCloseAutoFocus instead.
                  onSelect={openResume}
                >
                  <ReceiptText className="mr-2 h-4 w-4" />
                  {t("resumeBooking")}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem asChild>
                <Link href={`/${slug}/reviews`} className="cursor-pointer">
                  <PenLine className="mr-2 h-4 w-4" />
                  {tr("writeReview")}
                </Link>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {/* Sibling of the menu on purpose: rendered inside DropdownMenuContent it
          would unmount the moment the menu closes. */}
      {resumeEnabled && (
        <ResumeBookingDialog open={resumeOpen} onOpenChange={setResumeOpen} homestayId={homestayId} />
      )}
      {/* Below lg (xl on the landing), where the inline section links and the dropdown are hidden. */}
      <FullScreenMenu
        open={menuOpen}
        onOpenChange={setMenuOpen}
        title={homestayName}
        groups={[...(pageItems.length > 0 ? [{ items: pageItems }] : []), { heading: t("myBooking"), items: toolItems }]}
        onCloseAutoFocus={keepFocusForResume}
        // The open menu dims the landing's sticky Book bar, so it offers Book itself.
        action={bookHref && !bookingDisabled ? { label: tb("bookHouse"), href: bookHref } : undefined}
      />
    </nav>
  );
}
