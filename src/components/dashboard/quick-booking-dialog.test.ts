// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ toastSuccess: vi.fn(), toastError: vi.fn() }));
vi.mock("next-intl", () => ({
  useTranslations: (ns?: string) => (key: string) => (ns === "hostErrors" ? `hostErrors.${key}` : key),
  useLocale: () => "th",
}));
vi.mock("sonner", () => ({ toast: { success: h.toastSuccess, error: h.toastError } }));

import { QuickBookingDialog } from "./quick-booking-dialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// One house, so the dialog picks it; dates far enough ahead that none is past.
const ROOMS = [{ id: "room-a", name: "บ้านริมน้ำ", price_per_night: 1500, max_guests: 4 }];

let container: HTMLDivElement;
let root: Root;

function type(id: string, value: string) {
  const input = document.getElementById(id) as HTMLInputElement;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function submitAndGet(response: { status: number; body: unknown }) {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: response.status < 400, status: response.status, json: async () => response.body }));
  await act(async () =>
    root.render(
      createElement(QuickBookingDialog, {
        open: true,
        onOpenChange: vi.fn(),
        homestayId: "hs-1",
        rooms: ROOMS,
        defaultCheckIn: new Date(2027, 2, 1),
        defaultCheckOut: new Date(2027, 2, 3),
      }),
    ),
  );
  type("qb-name", "สมชาย ใจดี");
  type("qb-phone", "0812345678");
  const create = [...document.querySelectorAll("button")].find((b) => b.textContent?.includes("createBooking"))!;
  await act(async () => create.click());
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  h.toastError.mockReset();
  h.toastSuccess.mockReset();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

// 2026-12-02: a host blocked for an unpaid bill filled in the whole form and got "สร้างการจองไม่สำเร็จ".
describe("QuickBookingDialog: a refused booking", () => {
  it("says bookings are paused for an unpaid bill, and where the owner pays it", async () => {
    await submitAndGet({ status: 403, body: { error: "Your account is temporarily blocked. Please settle billing to continue." } });
    expect(vi.mocked(fetch)).toHaveBeenCalledWith("/api/bookings/quick", expect.objectContaining({ method: "POST" }));
    expect(h.toastError).toHaveBeenCalledWith("hostErrors.blocked");
  });

  it("keeps the general message for a reason it can't name", async () => {
    await submitAndGet({ status: 500, body: { error: "Internal server error" } });
    expect(h.toastError).toHaveBeenCalledWith("quickBookingError");
  });

  it("still names taken dates", async () => {
    await submitAndGet({ status: 409, body: { error: "DATES_UNAVAILABLE" } });
    expect(h.toastError).toHaveBeenCalledWith("datesUnavailable");
  });
});
