// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { axisTicks } from "@/components/month-bar-chart";
import { IncomeChart, type IncomeBar } from "./income-chart";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
const bar = (short: string, commission: number, refunds: number, fixedRate: number): IncomeBar => ({ short, full: `${short} 2026`, commission, refunds, fixedRate, income: commission - refunds + fixedRate });
const chart = () => container.querySelector<HTMLElement>("[role=group]")!;
const render = (months: IncomeBar[]) => act(async () => root.render(createElement(IncomeChart, { months })));
const press = (key: string) => act(async () => void chart().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })));
const height = (month: string) => container.querySelector<HTMLElement>(`[data-month="${month}"] > div`)!.style.height;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("axisTicks", () => {
  it.each([
    [23480, [0, 10000, 20000]],
    [10000, [0, 5000, 10000]],
    [39800, [0, 10000, 20000, 30000]],
    [3, [0, 1, 2, 3]],
    [1, [0]],
    [0, [0]],
  ])("for a tallest bar of %d", (max, ticks) => expect(axisTicks(max)).toEqual(ticks));
});

describe("IncomeChart", () => {
  it("scales bars to the tallest month, and draws none for a month below zero", async () => {
    await render([bar("Oct", 10, 60, 0), bar("Nov", 50, 0, 50), bar("Dec", 100, 0, 100)]);
    expect([height("Oct 2026"), height("Nov 2026"), height("Dec 2026")]).toEqual(["0%", "50%", "100%"]);
  });

  it("reads each month from the keyboard, starting at this one", async () => {
    await render([bar("Oct", 10, 60, 0), bar("Nov", 50, 0, 50), bar("Dec", 100, 0, 100)]);
    await press("ArrowLeft");
    expect(chart().textContent).toContain("Dec 2026 so far: ฿200");
    await press("ArrowLeft");
    expect(chart().textContent).toContain("Nov 2026: ฿100");
    expect(chart().textContent).not.toContain("Refunds");
    await press("ArrowLeft");
    await press("ArrowLeft");
    expect(chart().textContent).toContain("Oct 2026: −฿50");
    expect(chart().textContent).toContain("Refunds −฿60");
  });

  it("draws an empty plot for a platform with no income yet", async () => {
    await render([bar("Nov", 0, 0, 0), bar("Dec", 0, 0, 0)]);
    expect([height("Nov 2026"), height("Dec 2026")]).toEqual(["0%", "0%"]);
  });
});
