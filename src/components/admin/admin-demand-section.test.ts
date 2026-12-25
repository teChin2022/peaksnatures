// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminDemandSection } from "./admin-demand-section";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HOMESTAYS = [{ id: "h1", name: "Baan Suan" }];
const stats = {
  funnel: [
    ["page_view", 100], ["calendar_view", 80], ["dates_selected", 60], ["step_dates", 40],
    ["step_details", 20], ["step_payment", 20], ["slip_uploaded", 5], ["booking_submitted", 15],
  ].map(([stage, sessions]) => ({ stage, sessions })),
  topDates: [
    { date: "2026-12-31", requested: 8, unavailable: 2 },
    { date: "2027-01-01", requested: 3, unavailable: 3 },
  ],
  totals: { sessions: 100, conversions: 15, lostDemand: 5, conversionPct: 15, quickConversions: 10 },
};

let container: HTMLDivElement;
let root: Root;
const fetchMock = vi.fn();

const render = async (response: unknown) => {
  fetchMock.mockResolvedValue(response);
  await act(async () => root.render(createElement(AdminDemandSection, { homestays: HOMESTAYS })));
  await act(async () => {});
};
const row = (label: string) => [...container.querySelectorAll("span")].find((s) => s.textContent === label)!.parentElement!;
const lastUrl = () => new URL(String(fetchMock.mock.lastCall![0]));

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("AdminDemandSection", () => {
  it("lists the funnel with its losses, and the dates with what was sold out", async () => {
    await render({ ok: true, json: async () => stats });
    expect(row("Selected dates").textContent).toBe("Selected dates60−25%");
    expect(row("Uploaded slip (standard)").textContent).toBe("Uploaded slip (standard)5");
    expect(row("Booked").textContent).toBe("Booked15−25%");
    expect(row("Quick booking").textContent).toBe("Quick booking10");
    expect(row("31 Dec").textContent).toBe("31 Dec82 sold out");
    // Nothing was free on 1 Jan: one amber bar, no Forest sliver.
    expect(row("1 Jan").querySelector(".bg-brand")).toBeNull();
    expect(row("1 Jan").querySelector(".bg-amber-600")).not.toBeNull();
  });

  it("asks again for one homestay and for another period", async () => {
    await render({ ok: true, json: async () => stats });
    expect(lastUrl().search).toBe("?days=30");
    const select = container.querySelector("select")!;
    await act(async () => {
      select.value = "h1";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => [...container.querySelectorAll("button")].find((b) => b.textContent === "7d")!.click());
    expect(lastUrl().pathname).toBe("/api/admin/demand");
    expect(Object.fromEntries(lastUrl().searchParams)).toEqual({ homestay_id: "h1", days: "7" });
  });

  it("tells a failed request apart from a quiet period", async () => {
    await render({ ok: false, status: 500 });
    expect(container.querySelector("[role=alert]")?.textContent).toContain("Couldn't load demand data");
    await act(async () => root.unmount());
    root = createRoot(container);
    await render({ ok: true, json: async () => ({ ...stats, funnel: stats.funnel.map((f) => ({ ...f, sessions: 0 })), topDates: [] }) });
    expect(container.querySelector("[role=alert]")).toBeNull();
    expect(container.textContent).toContain("No demand data for this period yet.");
  });
});
