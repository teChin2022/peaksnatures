// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DateRange } from "react-day-picker";
import { ChangeCalendar } from "@/components/booking/change-calendar";
import { makeStayDisabledMatcher } from "@/lib/booking-dates";

vi.mock("next-intl", async () => (await import("../../../test/helpers/booking-cart")).intlKeys());

let box: HTMLDivElement;
let root: Root;
const onSelect = vi.fn();
const BOOKED = new Set(["2026-12-25"]);

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 10, 9), toFake: ["Date"] });
  box = document.createElement("div");
  document.body.append(box);
  root = createRoot(box);
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
  vi.useRealTimers();
  onSelect.mockClear();
});

const show = (range?: DateRange) => {
  const pending = range?.from && !range.to ? range.from : null;
  act(() => root.render(createElement(ChangeCalendar, { range, booked: BOOKED, isDisabled: makeStayDisabledMatcher(BOOKED, pending), loading: false, onSelect })));
};
const day = (iso: string) => box.querySelector<HTMLButtonElement>(`button[data-day="${iso}"]`)!;
const says = (iso: string) => day(iso).getAttribute("aria-label");

describe("the change form's calendar", () => {
  it("shows a booked night struck through, and won't start a stay on it", () => {
    show();
    expect(day("2026-12-25").disabled).toBe(true);
    expect(day("2026-12-25").querySelector(".line-through")).not.toBeNull();
    expect(says("2026-12-25")).toContain("dayFull");
    expect(day("2026-12-24").disabled).toBe(false);
    expect(says("2026-12-24")).toContain("dayFree");
    // One house is free or booked: "some houses free" would mean nothing here.
    expect(box.innerHTML).not.toContain("dayPartly");
    expect(day("2026-12-09").disabled).toBe(true);
  });

  it("lets a stay end on a booked night, since the guest leaves that morning", () => {
    show({ from: new Date(2026, 11, 24), to: undefined });
    expect(day("2026-12-25").disabled).toBe(false);
    expect(says("2026-12-25")).toContain("dayLeaveOnly");
    expect(day("2026-12-25").querySelector(".line-through")).toBeNull();
  });

  it("hands every tap to the form, with the range and the day tapped", () => {
    show();
    act(() => day("2026-12-20").click());
    const [range, tapped] = onSelect.mock.calls[0];
    expect(range.from).toEqual(new Date(2026, 11, 20));
    expect(tapped).toEqual(new Date(2026, 11, 20));
  });

  it("names both ends of the new stay", () => {
    show({ from: new Date(2026, 11, 20), to: new Date(2026, 11, 22) });
    expect(says("2026-12-20")).toContain("checkInLabel");
    expect(says("2026-12-22")).toContain("checkOutLabel");
    expect(says("2026-12-21")).not.toContain("Label");
  });
});
