// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemandPanel } from "./demand-panel";

// Keys stand in for the copy: this tests which rows show, not their wording.
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key, useLocale: () => "th" }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

async function render(response: { ok: boolean; json?: () => Promise<unknown> }) {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));
  await act(async () => root.render(createElement(DemandPanel, { endpoint: "/api/host/demand" })));
  await act(async () => {});
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

// A failed request used to read "no demand yet", the same as a quiet month.
describe("DemandPanel", () => {
  it("says the data did not load when the request fails", async () => {
    await render({ ok: false });
    expect(container.querySelector("[role=alert]")?.textContent).toBe("demandError");
    expect(container.textContent).not.toContain("demandEmpty");
  });

  it("says there is no demand yet when the request works but is empty", async () => {
    await render({ ok: true, json: async () => ({ funnel: [], topDates: [] }) });
    expect(container.textContent).toContain("demandEmpty");
    expect(container.querySelector("[role=alert]")).toBeNull();
  });
});

describe("DemandPanel: range buttons", () => {
  it("expose which range is chosen", async () => {
    await render({ ok: true, json: async () => ({ funnel: [], topDates: [] }) });
    const pressed = [...container.querySelectorAll("button[aria-pressed=true]")].map((b) => b.textContent);
    expect(pressed).toEqual(["demandRange30"]);
  });
});

// Quick booking uploads no slip on the page, so the slip row is not a step every booking passes.
describe("DemandPanel: slip and quick bookings", () => {
  const funnel = (quickConversions: number | null) => ({
    funnel: [
      ["page_view", 100], ["calendar_view", 80], ["dates_selected", 60], ["step_dates", 40],
      ["step_details", 20], ["step_payment", 20], ["slip_uploaded", 5], ["booking_submitted", 15],
    ].map(([stage, sessions]) => ({ stage, sessions })),
    topDates: [],
    totals: { sessions: 100, conversions: 15, lostDemand: 0, conversionPct: 15, quickConversions },
  });
  const row = (label: string) =>
    [...container.querySelectorAll("span")].find((s) => s.textContent === label)?.parentElement?.textContent;

  it("compares bookings with the payment page, and gives the slip row no drop-off", async () => {
    await render({ ok: true, json: async () => funnel(10) });
    expect(row("demandStageDone")).toBe("demandStageDone15−25%");
    expect(row("demandStageSlip")).toBe("demandStageSlip5");
  });

  it("splits bookings into standard and quick", async () => {
    await render({ ok: true, json: async () => funnel(10) });
    expect(row("demandBookedStandard")).toBe("demandBookedStandard5");
    expect(row("demandBookedQuick")).toBe("demandBookedQuick10");
  });

  it("shows no split when there were no quick bookings, or the count is unknown", async () => {
    for (const quick of [0, null]) {
      await render({ ok: true, json: async () => funnel(quick) });
      expect(row("demandBookedQuick")).toBeUndefined();
      expect(row("demandBookedStandard")).toBeUndefined();
    }
  });
});

// Amber is demand the host had no house for: the share, and how many.
describe("DemandPanel: requested dates", () => {
  it("shows how much of a date's demand found no house", async () => {
    await render({
      ok: true,
      json: async () => ({
        funnel: [{ stage: "page_view", sessions: 100 }],
        topDates: [{ date: "2026-12-31", requested: 20, unavailable: 5 }, { date: "2027-01-01", requested: 10, unavailable: 0 }],
        totals: { sessions: 100, conversions: 0, lostDemand: 5, conversionPct: 0, quickConversions: 0 },
      }),
    });
    const row = (label: string) => [...container.querySelectorAll("span")].find((s) => s.textContent === label)!.parentElement!;
    expect(row("31 ธ.ค.").textContent).toBe("31 ธ.ค.205 demandSoldOut");
    expect(row("31 ธ.ค.").querySelector<HTMLElement>(".bg-amber-600")?.style.width).toBe("25%");
    expect(row("1 ม.ค.").textContent).toBe("1 ม.ค.10");
    expect(row("1 ม.ค.").querySelector(".bg-amber-600")).toBeNull();
  });
});
