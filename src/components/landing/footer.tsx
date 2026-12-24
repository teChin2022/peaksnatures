"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { ContactForm } from "@/components/contact-form";
import { MyBookingDialog } from "./my-booking-dialog";

/** Owner's comp (2026-12-19), shared with /legal and InfoPage: the brand, then four link columns, over a faint ridge line. */
export function LandingFooter() {
  const t = useTranslations("home.footer");
  const tc = useTranslations("common");
  const tm = useTranslations("home.myBooking");
  const th = useTranslations("home.hosts");
  const [contactOpen, setContactOpen] = useState(false);
  const [myBookingOpen, setMyBookingOpen] = useState(false);
  const link = "transition-colors hover:text-white";
  const heading = "mb-4 text-sm font-semibold text-white";
  return (
    <>
    {/* The base outline (ring at /50) is near invisible on this dark ground: a light one for every link and button. */}
    <footer className="relative overflow-hidden bg-pine-deep text-white [&_:focus-visible]:outline-2 [&_:focus-visible]:outline-offset-2 [&_:focus-visible]:outline-white">
      {/* Two faint ridges along the bottom edge, as in the comp; decoration only. */}
      <svg aria-hidden="true" viewBox="0 0 1440 140" preserveAspectRatio="none" className="pointer-events-none absolute inset-x-0 bottom-0 h-32 w-full">
        <path fill="rgb(255 255 255 / .035)" d="M0 140V78l120-34 110 30 130-52 140 44 100-22 150 40 130-56 140 42 120-30 140 36 160-50v122z" />
        <path fill="rgb(255 255 255 / .04)" d="M0 140v-30l160-26 140 22 170-34 150 30 140-18 160 26 150-28 180 24 190-20v54z" />
      </svg>
      <div className="relative mx-auto max-w-7xl px-4 pt-12 pb-8 sm:px-6 lg:px-8 lg:pt-16">
        <div className="grid grid-cols-2 gap-x-6 gap-y-10 lg:grid-cols-[1.3fr_1fr_1fr_1fr_1.15fr]">
          <div className="col-span-2 lg:col-span-1 lg:border-r lg:border-white/15">
            <p className="text-[1.625rem] font-bold">Peaksnature</p>
            <p className="text-sm text-fog">Stay Closer to Nature</p>
          </div>

          <div>
            <h2 className={heading}>{t("about")}</h2>
            <ul className="space-y-3 text-sm text-fog">
              <li>
                <Link href="/about" className={link}>
                  {t("aboutPeaksnature")}
                </Link>
              </li>
              <li>
                {/* From the root, so it works on /legal too. */}
                <Link href="/#unique-homestays" className={link}>
                  {t("allHomestays")}
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h2 className={heading}>{t("policies")}</h2>
            <ul className="space-y-3 text-sm text-fog">
              <li>
                <Link href="/legal#privacy" className={link}>
                  {t("privacy")}
                </Link>
              </li>
              <li>
                <Link href="/legal#terms" className={link}>
                  {t("terms")}
                </Link>
              </li>
            </ul>
          </div>

          {/* Target of old /#contact links. */}
          <div id="contact">
            <h2 className={heading}>{t("connect")}</h2>
            {/* Balanced: at 375 the narrow column split "ความน่า|เชื่อถือ". */}
            <ul className="space-y-3 text-sm text-fog text-balance">
              <li>
                <button onClick={() => setMyBookingOpen(true)} className={`cursor-pointer ${link}`}>
                  {tm("title")}
                </button>
              </li>
              <li>
                <button onClick={() => setContactOpen(true)} className={`cursor-pointer ${link}`}>
                  {t("contact")}
                </button>
              </li>
              <li>
                {/* Was a second "FAQ" button that opened the contact form; the real answers live on /trust-safety. */}
                <Link href="/trust-safety" className={link}>
                  {t("trustSafety")}
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h2 className={heading}>{th("audience")}</h2>
            <ul className="space-y-3 text-sm text-fog">
              <li>
                <Link href="/register" className={link}>
                  {tc("hostRegister")}
                </Link>
              </li>
              <li>
                <Link href="/login" className={link}>
                  {tc("hostLogin")}
                </Link>
              </li>
              <li>
                <Link href="/host-guidelines" className={link}>
                  {t("hostGuidelines")}
                </Link>
              </li>
              {/* Referrer payouts are for hosts, so they sit with the host links, not under Help. */}
              <li>
                <Link href="/recommender" className={link}>
                  {t("referrerStats")}
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-12 border-t border-white/15 pt-6 text-xs text-fog">
          <p>&copy; {new Date().getFullYear()} Peaksnature.com {t("rights")}</p>
        </div>
      </div>
    </footer>

      <MyBookingDialog open={myBookingOpen} onOpenChange={setMyBookingOpen} />
      <Dialog open={contactOpen} onOpenChange={setContactOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("contact")}</DialogTitle>
            <DialogDescription>
              {t("contactDesc")}
            </DialogDescription>
          </DialogHeader>
          <ContactForm onSuccess={() => setContactOpen(false)} />
        </DialogContent>
      </Dialog>
    </>
  );
}
