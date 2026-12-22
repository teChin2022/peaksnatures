// @vitest-environment happy-dom
import { act, createElement, Fragment, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HostCard, LocationCard } from "@/components/booking/host-location-section";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key, useLocale: () => "en" }));

// Tells React this is a test renderer, so act() flushes effects without warning.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  // Mocks Date only; no fake timers.
  vi.setSystemTime(new Date("2026-11-05T05:00:00Z"));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

type Props = ComponentProps<typeof HostCard> & ComponentProps<typeof LocationCard>;
// Both cards, as the page renders them (the host in the row of four, the map full width under it).
const render = (props: Partial<Props>) => {
  const { homestayName = "Baan Mon Mok", location = "Chiang Mai", mapEmbedUrl = null, ...host } = props;
  act(() =>
    root.render(
      createElement(
        Fragment,
        null,
        createElement(HostCard, {
          hostName: "Somchai Jaidee",
          hostPhone: null,
          facebookUrl: null,
          hostAvatarUrl: null,
          isVerified: true,
          hostCreatedAt: "2024-01-01T00:00:00Z",
          totalBookings: 12,
          ...host,
        }),
        createElement(LocationCard, { homestayName, location, mapEmbedUrl }),
      ),
    ),
  );
};

// Re-critique 2026-12-16 (F2): a share link (maps.app.goo.gl) became an iframe Google and the CSP refuse: a blank box.
describe("LocationCard", () => {
  const embed = "https://www.google.com/maps/embed?pb=!1m18!2d98.88!3d19.12";

  it("embeds a Google Maps embed link, with the address and directions under it", () => {
    render({ mapEmbedUrl: embed });
    expect(container.querySelector("iframe")?.getAttribute("src")).toBe(embed);
    expect(container.querySelector("#location")?.textContent).toContain("Chiang Mai");
  });

  // Owner, 2026-12-21: the map got a topic like the cards above it, the homestay's name under it.
  it("heads the map with where you'll be and the homestay's name", () => {
    render({ mapEmbedUrl: embed });
    const heading = container.querySelector("#location h2")!;
    expect(heading.textContent).toBe("whereYoullBe");
    expect(heading.nextElementSibling?.textContent).toBe("Baan Mon Mok");
    expect(container.querySelectorAll("#location h2")).toHaveLength(1);
  });

  it("shows no map card for a link that isn't a Maps embed, as for a host without a map", () => {
    render({ mapEmbedUrl: "https://maps.app.goo.gl/AbCdEf123" });
    expect(container.querySelector("iframe")).toBeNull();
    expect(container.querySelector("#location")).toBeNull();
  });
});

describe("HostCard", () => {
  // The footer below wrote 062-206-6259 while this card wrote 0622066259 (critique 2026-12-13).
  it("shows the phone as the footer does, 062-206-6259, and calls the number as stored", () => {
    render({ hostPhone: "0622066259" });
    const call = container.querySelector('a[href^="tel:"]')!;
    expect(call.textContent).toBe("062-206-6259");
    expect(call.getAttribute("href")).toBe("tel:0622066259");
  });

  // Critique 2026-12-15 (F2): a filled Pine phone button sat on screen with the Pine Book bar. Layout A (owner,
  // 2026-12-21): the phone and the chat are rows alike, their icons on Pine Mist.
  it("keeps Pine for booking: the phone is a row like the chat, its icon on Pine Mist", () => {
    render({ hostPhone: "0622066259", facebookUrl: "https://www.facebook.com/baanmonmok" });
    const call = container.querySelector('a[href^="tel:"]')!;
    const chat = container.querySelector('a[href="https://m.me/baanmonmok"]')!;
    expect(call.className).not.toMatch(/\bbg-pine\b/);
    expect(call.className).toBe(chat.className);
    expect(call.querySelector("span")!.className).toMatch(/\bbg-pine-mist\b/);
    expect(call.querySelector('[class*="bg-pine "], [class$="bg-pine"]')).toBeNull();
  });

  it("offers a Messenger chat beside the phone, opening outside the page, and no LINE button", () => {
    render({ hostPhone: "0812345678", facebookUrl: "https://www.facebook.com/baanmonmok", lineId: "@baanmonmok" });
    const chat = container.querySelector<HTMLAnchorElement>('a[href="https://m.me/baanmonmok"]');
    expect(chat?.textContent).toContain("chatOnMessenger");
    expect(chat?.target).toBe("_blank");
    expect(chat?.rel).toBe("noopener noreferrer");
    expect(container.querySelector('a[href^="https://line.me"]')).toBeNull();
  });

  it("opens the Facebook page when its address can't become a Messenger link", () => {
    render({ facebookUrl: "https://www.facebook.com/pages/Baan-Mon-Mok/123456789" });
    const chat = [...container.querySelectorAll<HTMLAnchorElement>("a")].find((a) => a.textContent?.includes("openFacebookPage"));
    expect(chat?.href).toContain("facebook.com");
  });

  // Critique 2026-12-15 (F29): a host with LINE but no Facebook page had no chat in the card (LINE was a footer
  // icon only since 2026-11-14). Owner: LINE stands in only when there is no usable Facebook page.
  it("falls back to a LINE chat when the host has no usable Facebook page", () => {
    render({ hostPhone: "0812345678", lineId: "@baanmonmok" });
    const line = container.querySelector<HTMLAnchorElement>('a[href="https://line.me/R/ti/p/%40baanmonmok"]');
    expect(line?.textContent).toContain("chatOnLine");
    expect(line?.target).toBe("_blank");
    expect(line?.rel).toBe("noopener noreferrer");
    render({ facebookUrl: "javascript:alert(1)", lineId: "baanmonmok" });
    expect(container.querySelector('a[href="https://line.me/ti/p/~baanmonmok"]')?.textContent).toContain("chatOnLine");
  });

  it("shows no LINE chat for an address that isn't LINE", () => {
    render({ lineId: "https://example.com/line" });
    expect(container.textContent).not.toContain("chatOnLine");
    render({ lineId: "   " });
    expect(container.textContent).not.toContain("chatOnLine");
  });

  it("shows no chat button without a Facebook page, nor for an address that isn't Facebook", () => {
    render({ hostPhone: "0812345678" });
    expect(container.textContent).not.toContain("chatOnMessenger");
    render({ hostPhone: "0812345678", facebookUrl: "javascript:alert(1)" });
    expect(container.textContent).not.toContain("chatOnMessenger");
    expect(container.textContent).not.toContain("openFacebookPage");
  });

  it("shows the verified badge for a verified host", () => {
    render({ isVerified: true });
    expect(container.textContent).toContain("verifiedHost");
  });

  it("shows no badge at all for an unverified host, as the hero does", () => {
    render({ isVerified: false });
    expect(container.textContent).not.toContain("verifiedHost");
    expect(container.textContent).not.toContain("unverifiedHost");
  });

  // Re-critique 2026-12-16 (F21, F22): filled Pine is the booking action only (§9), yet the avatar fallback and the
  // last-booking dot were filled Pine.
  it("shows a host without a photo as ink initials on Mist 2, as the review cards do", () => {
    render({ hostAvatarUrl: null });
    const initials = [...container.querySelectorAll("div")].find((d) => d.textContent === "SJ" && d.children.length === 0)!;
    const circle = initials.parentElement!;
    expect(circle.className).toMatch(/\bbg-mist-2\b/);
    expect(circle.className).not.toMatch(/\bbg-pine\b/);
    expect(initials.className).toMatch(/\btext-ink\b/);
  });

  // The comp has no "last booking" line (owner, 2026-12-21): the card is the host, their record and their contact.
  it("shows no last-booking line", () => {
    render({});
    expect(container.textContent).not.toContain("lastBooking");
  });

  // Owner, 2026-12-21: the record as two figures filled the card that sat half empty; it had wrapped mid-line.
  const stats = () => [...container.querySelectorAll("#host .bg-mist > p")].map((p) => [...p.children].map((c) => c.textContent));
  it("gives the time hosting and the bookings each as a number over its label", () => {
    render({ hostCreatedAt: "2026-01-01T00:00:00Z", totalBookings: 1234 });
    expect(stats()).toEqual([["10", "monthsHosting"], [(1234).toLocaleString(), "totalBookings"]]);
    render({ hostCreatedAt: "2024-01-01T00:00:00Z" });
    expect(stats()[0]).toEqual(["2", "yearsHosting"]);
  });

  it("says a host new this month in words, and leaves out zero bookings", () => {
    render({ hostCreatedAt: "2026-11-01T00:00:00Z", totalBookings: 0 });
    expect(stats()).toEqual([["monthsHosting"]]);
  });
});
