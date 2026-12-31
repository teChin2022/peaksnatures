// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Room, RoomSeasonalPrice, RoomSpecialPrice } from "@/types/database";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key, useLocale: () => "th" }));
vi.mock("@/lib/special-price-label", () => ({ formatSpecialPriceRule: () => "rule" }));

import { RoomRateTable } from "@/components/booking/room-rate-table";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const room = { id: "r1", price_per_night: 1500 } as Room;
const season = (id: string, start: string, price: number) =>
  ({ id, name: id, start_date: start, end_date: start, price_per_night: price }) as RoomSeasonalPrice;

describe("RoomRateTable", () => {
  // Seasons are listed only until they end, so "today" is pinned (01:00 on 1 Mar 2026 in Bangkok).
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-02-28T18:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("lists special days in the host's order, without touching the list prices are worked out from", () => {
    const special = (id: string, sort_order: number) => ({ id, name: id, surcharge: 100, sort_order }) as RoomSpecialPrice;
    const specialPrices = [special("songkran", 1), special("weekend", 0)];
    act(() => root.render(createElement(RoomRateTable, { room, seasonalPrices: [], specialPrices })));
    expect(container.textContent!.indexOf("weekend")).toBeLessThan(container.textContent!.indexOf("songkran"));
    expect(specialPrices.map((s) => s.id)).toEqual(["songkran", "weekend"]);
  });

  it("leaves out a season that has already ended, and keeps one ending today", () => {
    act(() =>
      root.render(
        createElement(RoomRateTable, {
          room,
          seasonalPrices: [season("ended", "2026-02-28", 900), season("today", "2026-03-01", 2000)],
          specialPrices: [],
        }),
      ),
    );
    expect(container.textContent).not.toContain("ended");
    expect(container.textContent).not.toContain("฿900");
    expect(container.textContent).toContain("today");
  });

  it("lists the base price, the special surcharges and the seasons in date order", () => {
    act(() =>
      root.render(
        createElement(RoomRateTable, {
          room,
          seasonalPrices: [season("late", "2026-12-20", 2500), season("early", "2026-04-10", 2000)],
          specialPrices: [{ id: "s1", name: "Weekend", surcharge: 300 } as RoomSpecialPrice],
        }),
      ),
    );
    const text = container.textContent ?? "";
    expect(text).toContain("฿1,500");
    expect(text).toContain("+฿300");
    expect(text.indexOf("early")).toBeLessThan(text.indexOf("late"));
  });

  it("names the base row the standard rate and tags only the season in effect today, the one the house card prices by", () => {
    const span = (id: string, start: string, end: string, price: number) => ({ ...season(id, start, price), end_date: end });
    act(() =>
      root.render(
        createElement(RoomRateTable, {
          room,
          seasonalPrices: [span("high", "2026-02-15", "2026-03-10", 2000), span("later", "2026-04-01", "2026-04-30", 2500)],
          specialPrices: [],
        }),
      ),
    );
    expect(container.textContent).toContain("ratePrice");
    const tags = [...container.querySelectorAll("li")].filter((li) => li.textContent?.includes("seasonNow"));
    expect(tags).toHaveLength(1);
    expect(tags[0].textContent).toContain("high");
  });

  it("tags no season when none covers today", () => {
    act(() => root.render(createElement(RoomRateTable, { room, seasonalPrices: [season("later", "2026-04-01", 2500)], specialPrices: [] })));
    expect(container.textContent).not.toContain("seasonNow");
  });

  it("sets every price in bold sans with lining figures, as the house row does (redesign 2026-12-22)", () => {
    act(() => root.render(createElement(RoomRateTable, { room, seasonalPrices: [season("s1", "2026-03-01", 1800)], specialPrices: [] })));
    const prices = [...container.querySelectorAll("span")].filter((s) => /^\+?฿/.test(s.textContent ?? ""));
    expect(prices).toHaveLength(2);
    for (const p of prices) {
      expect(p.className).toMatch(/\bfont-bold\b/);
      expect(p.className).not.toMatch(/font-serif/);
      expect(p.className).toMatch(/\blining-nums\b/);
      expect(p.className).toMatch(/\btabular-nums\b/);
    }
  });

  it("shows only the base price when there are no other rates", () => {
    act(() => root.render(createElement(RoomRateTable, { room, seasonalPrices: [], specialPrices: [] })));
    expect(container.textContent).not.toContain("seasonalRates");
    expect(container.textContent).not.toContain("specialRates");
  });
});
