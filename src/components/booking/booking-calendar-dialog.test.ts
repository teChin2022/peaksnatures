// @vitest-environment happy-dom
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BookingCalendarDialog } from "@/components/booking/booking-calendar-dialog";
import { house, mountInCart } from "../../../test/helpers/booking-cart";

vi.mock("next-intl", async () => (await import("../../../test/helpers/booking-cart")).intlKeys());

let page: ReturnType<typeof mountInCart>;
beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 10, 9), toFake: ["Date"] });
  page = mountInCart();
});
afterEach(() => {
  page.unmount();
  vi.useRealTimers();
});

const calls: string[] = [];
const show = () => {
  calls.length = 0;
  page.render(
    { rooms: [house("a")] },
    createElement(BookingCalendarDialog, { open: true, onOpenChange: (open: boolean) => calls.push(`open:${open}`), onDone: () => calls.push("done") }),
  );
};
const tap = (iso: string) => page.click(document.body.querySelector(`[role=dialog] button[data-day="${iso}"]`));

describe("BookingCalendarDialog", () => {
  it("lets the guest go on only with a full stay, then closes and hands over", () => {
    show();
    expect(page.button("pickBothDays")!.disabled).toBe(true);
    tap("2026-12-20");
    expect(page.button("pickBothDays")!.disabled).toBe(true);
    tap("2026-12-22");
    page.click(page.button("seeFreeHouses:2"));
    expect(calls).toEqual(["open:false", "done"]);
  });

  it("clears the picked days, and offers that only when there are some", () => {
    show();
    expect(page.button("clearDates")).toBeUndefined();
    tap("2026-12-20");
    page.click(page.button("clearDates"));
    expect(page.cart.dateRange).toBeUndefined();
  });
});
