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

export function LandingFooter() {
  const t = useTranslations("home.footer");
  const tc = useTranslations("common");
  const tm = useTranslations("home.myBooking");
  const [contactOpen, setContactOpen] = useState(false);
  const [myBookingOpen, setMyBookingOpen] = useState(false);
  return (
    <>
    {/* The base outline (ring at /50) is near invisible on this dark ground: a light one for every link and button. */}
    <footer className="bg-pine-deep text-white pt-16 md:pt-24 pb-12 [&_:focus-visible]:outline-2 [&_:focus-visible]:outline-offset-2 [&_:focus-visible]:outline-white">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid md:grid-cols-4 gap-12 mb-16">
          <div className="col-span-2">
            <p className="text-3xl font-serif mb-2 text-white">
              Peaksnature
            </p>
            <p className="text-xs uppercase tracking-[0.2em] text-fog mb-6">
              Discover Nature. Stay Local.
            </p>
            <p className="text-fog max-w-sm mb-8">
              {t("tagline")}
            </p>
          </div>

          <div>
            <h2 className="text-sm font-semibold text-white mb-6">
              {t("discover")}
            </h2>
            <ul className="space-y-4 text-sm text-fog">
              <li>
                <a href="#unique-homestays" className="hover:text-white transition-colors">
                  {t("allHomestays")}
                </a>
              </li>
              <li>
                <Link href="/register" className="hover:text-white transition-colors">
                  {tc("hostRegister")}
                </Link>
              </li>
              <li>
                <Link href="/login" className="hover:text-white transition-colors">
                  {tc("hostLogin")}
                </Link>
              </li>
              {/* Referrer payouts are for hosts, so they sit with the host links, not under Help. */}
              <li>
                <Link href="/recommender" className="hover:text-white transition-colors">
                  {t("referrerStats")}
                </Link>
              </li>
            </ul>
          </div>

          {/* Target of the /#contact link in PlatformFooter (/about, /trust-safety, /host-guidelines). */}
          <div id="contact">
            <h2 className="text-sm font-semibold text-white mb-6">
              {t("connect")}
            </h2>
            {/* Balanced: at 375 the narrow column split "ความน่า|เชื่อถือ". */}
            <ul className="space-y-4 text-sm text-fog text-balance">
              <li>
                <button
                  onClick={() => setMyBookingOpen(true)}
                  className="hover:text-white cursor-pointer transition-colors"
                >
                  {tm("title")}
                </button>
              </li>
              <li>
                <button
                  onClick={() => setContactOpen(true)}
                  className="hover:text-white cursor-pointer transition-colors"
                >
                  {t("contact")}
                </button>
              </li>
              <li>
                {/* Was a second "FAQ" button that opened the contact form; the real answers live on /trust-safety. */}
                <Link href="/trust-safety" className="hover:text-white transition-colors">
                  {t("trustSafety")}
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="pt-12 border-t border-white/15 flex flex-col md:flex-row justify-between items-center gap-6 text-xs text-fog">
          <p>&copy; {new Date().getFullYear()} Peaksnature.com {t("rights")}</p>
          <div className="flex gap-8">
            <Link href="/legal#privacy" className="hover:text-white transition-colors">
              {t("privacy")}
            </Link>
            <Link href="/legal#terms" className="hover:text-white transition-colors">
              {t("terms")}
            </Link>
          </div>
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
