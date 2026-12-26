// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { MonthBarChart } from "./month-bar-chart";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("MonthBarChart: roundTop", () => {
  const draw = async (value: number) => {
    const container = document.createElement("div");
    const months = [{ key: "2026-12", short: "Dec", full: "Dec 2026", value }];
    await act(async () => createRoot(container).render(createElement(MonthBarChart, { months, label: "Revenue", formatTick: String, axisWidth: 40, thinLabels: "", roundTop: true })));
    return [container.querySelector(".border-t:last-of-type, .border-t:nth-last-child(2)")?.textContent, container.querySelector<HTMLElement>("[data-month] > div")!.style.height];
  };
  it("ends the axis on a round figure at or above the tallest bar", async () => {
    expect(await draw(9000)).toEqual(["10000", "90%"]);
    expect(await draw(10000)).toEqual(["10000", "100%"]);
    expect(await draw(0)).toEqual(["0", "0%"]);
  });
});
