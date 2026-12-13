"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { Pause, Play } from "lucide-react";

// One homestay page captured by e2e/showcase-capture.spec.ts (peaksnature.com/view-sudkhet, 2026-12-13): the
// full-page height kept and the top of each section the screens stop at (hero, gallery, houses, reviews), in
// CSS px. Re-capturing means updating these from the spec's JSON; the last stop is the height minus one screen.
const SCREENS = {
  desktop: { src: "/showcase-desktop.webp", width: 1024, height: 4062, page: 5077, stops: [800, 2507, 4277] },
  phone: { src: "/showcase-phone.webp", width: 375, height: 5250, page: 5250, stops: [812, 2347, 4438] },
};

// translateY(%) is relative to the image's own height, so each screen reaches its own sections at the same moment.
const stopVars = ({ page, stops }: (typeof SCREENS)["desktop"]) =>
  Object.fromEntries(stops.map((top, i) => [`--s${i + 1}`, `-${((top / page) * 100).toFixed(3)}%`])) as CSSProperties;

/** Laptop and phone showing the same homestay page, scrolling section by section in step (globals.css `device-scroll`). */
export function DeviceShowcase() {
  const t = useTranslations("home.hosts");
  const ref = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false);
  const [inView, setInView] = useState(true);

  // A decorative loop stops while off screen.
  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);

  // Inline: globals.css's `animation` shorthand is unlayered, so it beats a Tailwind class and resets the play state.
  const playState: CSSProperties = paused || !inView ? { animationPlayState: "paused" } : {};

  return (
    <div ref={ref}>
      <div className="relative pb-[9%]">
        <div className="ml-[4%] w-[78%]">
          <div className="rounded-t-[14px] bg-ink p-[1.6%] pb-[2.4%]">
            <div className="aspect-[16/10] overflow-hidden rounded-[3px] bg-mist">
              <Image
                src={SCREENS.desktop.src}
                width={SCREENS.desktop.width}
                height={SCREENS.desktop.height}
                alt={t("showcaseDesktopAlt")}
                className="device-scroll block w-full"
                style={{ ...stopVars(SCREENS.desktop), ...playState }}
              />
            </div>
          </div>
          <div className="-mx-[4%] h-2.5 rounded-b-[10px] bg-line sm:h-3" />
        </div>

        <div className="absolute right-0 bottom-0 w-[27%] rounded-[22px] bg-ink p-[2.2%] ring-4 ring-white max-sm:rounded-[14px]">
          <div className="aspect-[375/812] overflow-hidden rounded-[16px] bg-mist max-sm:rounded-[9px]">
            <Image
              src={SCREENS.phone.src}
              width={SCREENS.phone.width}
              height={SCREENS.phone.height}
              alt={t("showcasePhoneAlt")}
              className="device-scroll block w-full"
              style={{ ...stopVars(SCREENS.phone), ...playState }}
            />
          </div>
        </div>
      </div>

      {/* WCAG 2.2.2: anything that moves on its own for over 5s can be paused. Nothing moves under reduced motion. */}
      <button
        type="button"
        onClick={() => setPaused((p) => !p)}
        aria-label={paused ? t("showcasePlay") : t("showcasePause")}
        className="mt-4 inline-flex size-11 items-center justify-center rounded-full border border-line-strong bg-white text-ink transition-colors hover:bg-mist outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2 motion-reduce:hidden"
      >
        {paused ? <Play size={18} aria-hidden="true" /> : <Pause size={18} aria-hidden="true" />}
      </button>
    </div>
  );
}
