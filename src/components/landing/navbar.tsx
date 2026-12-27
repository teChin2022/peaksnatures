"use client";

import { useState, useEffect, useRef, useSyncExternalStore } from "react";
import Link from "next/link";
import { CalendarCheck, ChevronDown, House, HousePlus, LogIn, MapPin, Menu } from "lucide-react";
import { useTranslations } from "next-intl";
import { AnimatePresence, motion } from "motion/react";
import { FullScreenMenu } from "@/components/full-screen-menu";
import { LanguageSwitcherIcon } from "@/components/language-switcher-icon";
import { MyBookingDialog } from "./my-booking-dialog";

// Read from the page, not only on scroll events: a page can open part-way down (/legal#terms), as in the /[slug] header.
const pastHeroTop = () => window.scrollY > window.innerHeight * 0.15;
function onScroll(notify: () => void) {
  window.addEventListener("scroll", notify, { passive: true });
  return () => window.removeEventListener("scroll", notify);
}

/**
 * `hasDestinations`: the province tiles show (two provinces or more), so the header may link to them.
 * `sectionBase`: "/" on any page but the home page (InfoPage), whose sections the links open.
 */
export function LandingNavbar({ hasDestinations = false, sectionBase = "" }: { hasDestinations?: boolean; sectionBase?: "" | "/" }) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const scrolled = useSyncExternalStore(onScroll, pastHeroTop, () => false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [myBookingOpen, setMyBookingOpen] = useState(false);
  const t = useTranslations("common");
  const th = useTranslations("home");

  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isMenuOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsMenuOpen(false);
      }
    };
    // Esc closes the menu and hands focus back to the button that opened it.
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [isMenuOpen]);

  // Owner's comp (2026-12-19): the page's sections as words beside the logo, from lg.
  const sectionLinks = [
    { icon: House, label: th("nav.homestays"), href: `${sectionBase}#unique-homestays` },
    ...(hasDestinations ? [{ icon: MapPin, label: th("nav.destinations"), href: `${sectionBase}#destinations` }] : []),
  ];
  const textButton = `inline-flex h-11 items-center gap-1.5 rounded-full px-4 text-[15px] font-medium transition-colors cursor-pointer outline-none focus-visible:ring-2 ${
    scrolled ? "text-ink hover:bg-mist focus-visible:ring-pine" : "text-white hover:bg-white/10 focus-visible:ring-white"
  }`;

  const iconButton = `p-3 rounded-full transition-colors cursor-pointer outline-none focus-visible:ring-2 ${
    scrolled ? "text-ink hover:bg-mist focus-visible:ring-pine" : "text-white hover:bg-white/10 focus-visible:ring-white"
  }`;

  return (
    <nav
      // Solid once scrolled, like the /[slug] header (DESIGN.md: no glass, no shadow on bars).
      className={`fixed top-0 left-0 right-0 z-50 border-b transition-colors duration-300 ${
        scrolled ? "border-line bg-white py-3" : "border-transparent bg-transparent py-6"
      }`}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between">
        <div className="flex items-center gap-8">
          <Link
            href="/"
            className={`rounded-sm text-[1.375rem] font-bold outline-none focus-visible:ring-2 ${
              scrolled ? "text-ink focus-visible:ring-pine" : "text-white focus-visible:ring-white"
            }`}
          >
            Peaksnature
          </Link>
          <ul className="hidden items-center gap-1 lg:flex">
            {sectionLinks.map((link) => (
              <li key={link.href}>
                <a href={link.href} className={textButton}>
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex items-center gap-1 lg:gap-2">
          <LanguageSwitcherIcon scrolled={scrolled} />
          <button
            type="button"
            aria-label={t("menu")}
            onClick={() => setMobileMenuOpen(true)}
            className={`lg:hidden ${iconButton}`}
          >
            <Menu size={20} aria-hidden="true" />
          </button>

          <div className="relative hidden lg:block" ref={menuRef}>
            {/* Visible words, like Booking.com's "List your property": a bare User glyph read as a guest login. */}
            <button
              ref={menuButtonRef}
              type="button"
              // A disclosure, not role="menu": two plain links that Tab reaches.
              aria-expanded={isMenuOpen}
              aria-controls="landing-host-menu"
              onClick={() => setIsMenuOpen(!isMenuOpen)}
              className={textButton}
            >
              {th("hosts.audience")}
              <ChevronDown size={16} aria-hidden="true" className={isMenuOpen ? "rotate-180" : ""} />
            </button>

            <AnimatePresence>
              {isMenuOpen && (
                <motion.div
                  id="landing-host-menu"
                  initial={{ opacity: 0, y: 10, scale: 0.95 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 10, scale: 0.95 }}
                  transition={{ duration: 0.2 }}
                  className="absolute right-0 mt-2 w-56 bg-white rounded-md shadow-md border border-line overflow-hidden py-1"
                >
                  <Link
                    href="/register"
                    className="block px-4 py-3 text-sm font-medium text-ink hover:bg-mist outline-none focus-visible:bg-mist focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-pine transition-colors"
                  >
                    {t("hostRegister")}
                  </Link>
                  <Link
                    href="/login"
                    className="block px-4 py-3 text-sm font-medium text-ink hover:bg-mist outline-none focus-visible:bg-mist focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-pine transition-colors"
                  >
                    {t("hostLogin")}
                  </Link>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
      {/* Below lg: the page's sections, then the host links. */}
      <FullScreenMenu
        open={mobileMenuOpen}
        onOpenChange={setMobileMenuOpen}
        title="Peaksnature"
        // The dialog takes focus; the menu must not pull it back to its button as it closes.
        onCloseAutoFocus={(e) => {
          if (myBookingOpen) e.preventDefault();
        }}
        groups={[
          { items: [...sectionLinks, { icon: CalendarCheck, label: th("myBooking.title"), onSelect: () => setMyBookingOpen(true) }] },
          {
            quiet: true,
            items: [
              { icon: HousePlus, label: t("hostRegister"), href: "/register" },
              { icon: LogIn, label: t("hostLogin"), href: "/login" },
            ],
          },
        ]}
      />
      <MyBookingDialog open={myBookingOpen} onOpenChange={setMyBookingOpen} />
    </nav>
  );
}
