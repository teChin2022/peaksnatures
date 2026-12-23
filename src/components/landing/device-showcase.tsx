"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { BatteryFull, Pause, Play, Signal, Wifi } from "lucide-react";

// One homestay page captured by e2e/showcase-capture.spec.ts (peaksnature.com/view-sudkhet, 2026-12-23): the
// page height kept (cut above the map, which captures as a grey box) and where the screens stop after the top
// (houses, then reviews), in CSS px. Re-capturing means updating these from the spec's JSON; the last stop is the height minus one screen.
const SCREENS = {
  desktop: { src: "/showcase-desktop.webp", width: 1024, height: 1280, page: 1600, stops: [360, 800] },
  phone: { src: "/showcase-phone.webp", width: 375, height: 2702, page: 2702, stops: [745, 1890] },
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
      <div className="relative pb-[12%]">
        <div className="ml-[4%] w-[78%]">
          <div className="relative rounded-t-[14px] bg-ink p-[1.6%] pb-[2.4%]">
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
            {/* WCAG 2.2.2: anything that moves on its own for over 5s can be paused. Nothing moves under reduced motion. */}
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              aria-label={paused ? t("showcasePlay") : t("showcasePause")}
              className="absolute bottom-[5%] left-[3%] inline-flex size-11 items-center justify-center rounded-full border border-line-strong bg-white text-ink transition-colors hover:bg-mist outline-none focus-visible:ring-2 focus-visible:ring-pine focus-visible:ring-offset-2 motion-reduce:hidden"
            >
              {paused ? <Play size={18} aria-hidden="true" /> : <Pause size={18} aria-hidden="true" />}
            </button>
          </div>
          <div className="-mx-[4%] h-2.5 rounded-b-[10px] bg-line sm:h-3" />
        </div>

        {/* iPhone-style: every size is in cqw (the phone's own width), so it looks the same at 375 and 1280. */}
        <div className="@container absolute right-0 bottom-0 w-[27%]">
          <div className="rounded-[18cqw] bg-ink-3 p-[1cqw] shadow-lg">
            <div className="rounded-[17cqw] bg-ink p-[3cqw]">
              <div className="relative overflow-hidden rounded-[14cqw] bg-mist">
                {/* Safari tints the status bar with the page's theme colour; Pine is its Mist Ridge twin. */}
                <div aria-hidden="true" className="relative flex h-[12cqw] items-center justify-between bg-pine px-[8cqw] text-white">
                  <span className="text-[4cqw] leading-none font-semibold tabular-nums">9:41</span>
                  <span className="absolute top-[2.2cqw] left-1/2 h-[7.6cqw] w-[27cqw] -translate-x-1/2 rounded-full bg-black" />
                  <span className="flex items-center gap-[1cqw]">
                    <Signal className="size-[4cqw]" strokeWidth={3} />
                    <Wifi className="size-[4cqw]" strokeWidth={3} />
                    <BatteryFull className="size-[5cqw]" strokeWidth={2.5} />
                  </span>
                </div>
                <div className="aspect-[375/812] overflow-hidden">
                  <Image
                    src={SCREENS.phone.src}
                    width={SCREENS.phone.width}
                    height={SCREENS.phone.height}
                    alt={t("showcasePhoneAlt")}
                    className="device-scroll block w-full"
                    style={{ ...stopVars(SCREENS.phone), ...playState }}
                  />
                </div>
                {/* Home indicator: difference blend keeps it visible over the photos and the light sections. */}
                <span aria-hidden="true" className="absolute bottom-[2cqw] left-1/2 h-[1.4cqw] w-[34cqw] -translate-x-1/2 rounded-full bg-white mix-blend-difference" />
              </div>
            </div>
          </div>
          {/* Side buttons: action + volume on the left, power on the right. */}
          <span aria-hidden="true" className="absolute top-[17%] right-full h-[5%] w-[max(2px,1.1cqw)] rounded-l-[1px] bg-ink-3" />
          <span aria-hidden="true" className="absolute top-[25%] right-full h-[9%] w-[max(2px,1.1cqw)] rounded-l-[1px] bg-ink-3" />
          <span aria-hidden="true" className="absolute top-[36%] right-full h-[9%] w-[max(2px,1.1cqw)] rounded-l-[1px] bg-ink-3" />
          <span aria-hidden="true" className="absolute top-[28%] left-full h-[14%] w-[max(2px,1.1cqw)] rounded-r-[1px] bg-ink-3" />
        </div>
      </div>
    </div>
  );
}
