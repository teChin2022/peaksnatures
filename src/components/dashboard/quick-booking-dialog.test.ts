// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ toastSuccess: vi.fn(), toastError: vi.fn(), toastDismiss: vi.fn(), createClient: vi.fn(), onOpenChange: vi.fn(), push: vi.fn(), pathname: "/dashboard" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: h.push }), usePathname: () => h.pathname }));
vi.mock("next-intl", () => ({
  useTranslations: (ns?: string) => (key: string) => (ns === "hostErrors" ? `hostErrors.${key}` : key),
  useLocale: () => "th",
}));
vi.mock("sonner", () => ({ toast: { success: h.toastSuccess, error: h.toastError, dismiss: h.toastDismiss } }));
vi.mock("@/lib/supabase/client", () => ({ createClient: h.createClient }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}));

import { QuickBookingDialog } from "./quick-booking-dialog";
import { createSupabaseMock, type QueryResponse } from "../../../test/helpers/supabase";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// One house, so the dialog picks it; dates far enough ahead that none is past.
const ROOMS = [{ id: "room-a", name: "บ้านริมน้ำ", price_per_night: 1500, max_guests: 4 }];

// What the host's session reads back: room-a has 10–11 March 2027 booked and 20 March closed.
function availability(over: Record<string, QueryResponse> = {}) {
  return createSupabaseMock({
    tables: {
      bookings: { data: [{ room_id: "room-a", check_in: "2027-03-10", check_out: "2027-03-12" }] },
      blocked_dates: { data: [{ homestay_id: "hs-1", room_id: null, date: "2027-03-20" }] },
      rooms: { data: [{ id: "room-a", quantity: 1 }] },
      ...over,
    },
  });
}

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

async function render(
  dates: { checkIn?: Date; checkOut?: Date } = { checkIn: new Date(2027, 2, 1), checkOut: new Date(2027, 2, 3) },
  rooms: Parameters<typeof QuickBookingDialog>[0]["rooms"] = ROOMS,
) {
  await act(async () =>
    root.render(
      createElement(QuickBookingDialog, {
        open: true,
        onOpenChange: h.onOpenChange,
        homestayId: "hs-1",
        rooms,
        defaultCheckIn: dates.checkIn,
        defaultCheckOut: dates.checkOut,
      }),
    ),
  );
}

const createButton = () => [...document.querySelectorAll("button")].find((b) => b.textContent?.includes("createBooking"))!;
const datesError = () => document.getElementById("qb-dates-error");

async function submitAndGet(response: { status: number; body: unknown }, phone = "0812345678") {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: response.status < 400, status: response.status, json: async () => response.body }));
  await render();
  type("qb-name", "สมชาย ใจดี");
  type("qb-phone", phone);
  await act(async () => createButton().click());
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  h.toastError.mockReset();
  h.toastSuccess.mockReset();
  h.toastDismiss.mockReset();
  h.onOpenChange.mockReset();
  h.push.mockReset();
  h.pathname = "/dashboard";
  h.createClient.mockReset();
  h.createClient.mockReturnValue(availability());
  // The dialog asks /api/host/profile whether bookings are paused; by default nothing answers.
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, json: async () => ({}) }));
  // Pickers open on the current month: pin it to March 2027.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2027, 2, 1, 9));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// 2026-12-02: a host blocked for an unpaid bill filled in the whole form and got "สร้างการจองไม่สำเร็จ".
describe("QuickBookingDialog: a refused booking", () => {
  it("says bookings are paused for an unpaid bill, and where the owner pays it", async () => {
    await submitAndGet({ status: 403, body: { error: "Your account is temporarily blocked. Please settle billing to continue." } });
    expect(vi.mocked(fetch)).toHaveBeenCalledWith("/api/bookings/quick", expect.objectContaining({ method: "POST" }));
    expect(h.toastError).toHaveBeenCalledWith("hostErrors.blocked", { id: "qb-error" });
  });

  it("keeps the general message for a reason it can't name", async () => {
    await submitAndGet({ status: 500, body: { error: "Internal server error" } });
    expect(h.toastError).toHaveBeenCalledWith("quickBookingError", { id: "qb-error" });
  });

  // Critique 2026-12-16 F6: the toast covered the dialog's X and named no house.
  it("names the taken house under the dates, not in a toast, and reloads what is taken", async () => {
    await submitAndGet({ status: 409, body: { error: "DATES_UNAVAILABLE" } });
    expect(datesError()?.textContent).toBe("qbDatesTaken");
    expect(document.getElementById("qb-checkin")?.getAttribute("aria-describedby")).toBe("qb-dates-error");
    expect(h.toastError).not.toHaveBeenCalled();
    expect(h.createClient).toHaveBeenCalledTimes(2);
  });

  it("links closed dates to the calendar, where the host can open them", async () => {
    await submitAndGet({ status: 409, body: { error: "DATES_BLOCKED" } });
    expect(datesError()?.textContent).toContain("qbDatesClosed");
    expect(datesError()?.querySelector("a")?.getAttribute("href")).toBe("/dashboard/calendar");
  });

  it("marks a bad phone number on its field and sends nothing", async () => {
    await submitAndGet({ status: 201, body: {} }, "08123");
    expect(document.getElementById("qb-phone-error")?.textContent).toBe("qbPhoneInvalid");
    expect(document.getElementById("qb-phone")?.getAttribute("aria-invalid")).toBe("true");
    expect(vi.mocked(fetch).mock.calls.filter(([url]) => url === "/api/bookings/quick")).toEqual([]);
    expect(h.toastError).not.toHaveBeenCalled();
  });
});

// Critique 2026-12-16 F1: the host picked dates blind and learnt of a clash only on submit.
describe("QuickBookingDialog: taken nights", () => {
  async function openCheckIn() {
    await act(async () => (document.getElementById("qb-checkin") as HTMLButtonElement).click());
  }
  const day = (iso: string) => document.querySelector(`[data-day="${iso}"]`);
  // react-day-picker marks a disabled day on its cell; the button carries `disabled`.
  const isDisabled = (iso: string) =>
    day(iso)?.getAttribute("data-disabled") === "true" || !!day(iso)?.querySelector("button[disabled]");

  it("greys the house's booked and closed nights in the check-in picker", async () => {
    await render({});
    await openCheckIn();
    expect(day("2027-03-09")).not.toBeNull();
    expect(isDisabled("2027-03-09")).toBe(false);
    expect(isDisabled("2027-03-10")).toBe(true);
    expect(isDisabled("2027-03-11")).toBe(true);
    expect(isDisabled("2027-03-12")).toBe(false);
    expect(isDisabled("2027-03-20")).toBe(true);
  });

  it("says so, and holds back the booking, when the dates carried in run over a taken night", async () => {
    await render({ checkIn: new Date(2027, 2, 9), checkOut: new Date(2027, 2, 11) });
    expect(datesError()?.textContent).toBe("qbHouseNotFree");
    type("qb-name", "สมชาย ใจดี");
    type("qb-phone", "0812345678");
    expect(createButton().disabled).toBe(true);
  });

  it("still lets the host book when the taken nights could not be read", async () => {
    h.createClient.mockReturnValue(availability({ bookings: { error: { message: "boom" } } }));
    await render();
    expect(document.body.textContent).toContain("qbAvailabilityFailed");
    type("qb-name", "สมชาย ใจดี");
    type("qb-phone", "0812345678");
    expect(createButton().disabled).toBe(false);
  });
});

// Critique 2026-12-16 round 2: what the dialog sends.
describe("QuickBookingDialog: what is recorded", () => {
  const sent = () => JSON.parse((vi.mocked(fetch).mock.calls[0][1] as { body: string }).body);
  const button = (text: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === text)!;
  async function fill(phone = "0812345678") {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, status: 201, json: async () => ({}) }));
    type("qb-name", "Jane Doe");
    type("qb-phone", phone);
  }

  it("takes a foreign phone number as typed, + included (F2)", async () => {
    await render();
    await fill("+44 7700-900123");
    await act(async () => createButton().click());
    expect(sent().guest_phone).toBe("+447700900123");
  });

  it("files the booking under the chosen house's own homestay (F4)", async () => {
    await render(undefined, [{ id: "room-a", name: "บ้านริมน้ำ", price_per_night: 1500, max_guests: 4, homestay_id: "hs-2" }]);
    await fill();
    await act(async () => createButton().click());
    expect(sent().homestay_id).toBe("hs-2");
  });

  it("does not grey a house for another homestay's closed day (F4)", async () => {
    await render({}, [{ id: "room-a", name: "บ้านริมน้ำ", price_per_night: 1500, max_guests: 4, homestay_id: "hs-2" }]);
    await act(async () => (document.getElementById("qb-checkin") as HTMLButtonElement).click());
    const cell = document.querySelector('[data-day="2027-03-20"]');
    expect(cell).not.toBeNull();
    expect(cell?.querySelector("button[disabled]")).toBeNull();
  });

  it("sends 2 guests unless changed, refuses fewer than 1, and only warns above the house's maximum (F16)", async () => {
    await render();
    await fill();
    expect(document.getElementById("qb-guests-hint")?.textContent).toBe("qbGuestsMax");
    type("qb-guests", "0");
    expect(document.getElementById("qb-guests-hint")?.textContent).toBe("qbGuestsMin");
    expect(createButton().disabled).toBe(true);
    type("qb-guests", "6");
    expect(document.getElementById("qb-guests-hint")?.textContent).toBe("qbGuestsOver");
    expect(createButton().disabled).toBe(false);
    type("qb-guests", "2");
    await act(async () => createButton().click());
    expect(sent().num_guests).toBe(2);
  });

  it("fills the agreed price from the house's usual rate in one tap, and says a blank price is ฿0 (F17)", async () => {
    await render();
    await fill();
    expect(document.body.textContent).toContain("qbBlankPriceZero");
    await act(async () => button("qbUseBasePrice").click());
    expect((document.getElementById("qb-agreed") as HTMLInputElement).value).toBe("3000");
    expect(document.body.textContent).not.toContain("qbBlankPriceZero");
    await act(async () => createButton().click());
    expect(sent()).toMatchObject({ total_price: 3000, amount_paid: 3000 });
  });

  it("records the platform tapped, and อื่นๆ once it is tapped off again (F20)", async () => {
    await render();
    await fill();
    await act(async () => button("sourceAgoda").click());
    expect(button("sourceAgoda").getAttribute("aria-pressed")).toBe("true");
    await act(async () => createButton().click());
    expect(sent().booking_source).toBe("agoda");

    vi.mocked(fetch).mockClear();
    await act(async () => button("sourceAgoda").click());
    expect(button("sourceAgoda").getAttribute("aria-pressed")).toBe("false");
    await act(async () => createButton().click());
    expect(sent().booking_source).toBe("other");
  });
});

// Critique 2026-12-16 round 3.
describe("QuickBookingDialog: round 3", () => {
  const press = (key: string) =>
    act(() => {
      document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    });

  it("names the fields still empty under the greyed button (F7)", async () => {
    await render();
    const missing = () => document.getElementById("qb-missing")?.textContent;
    expect(missing()).toBe("qbMissing guestNameLabel · guestPhoneLabel");
    expect(createButton().getAttribute("aria-describedby")).toBe("qb-missing");
    type("qb-name", "Jane Doe");
    type("qb-phone", "0812345678");
    expect(missing()).toBeUndefined();
    expect(createButton().disabled).toBe(false);
  });

  it("asks before Esc throws typed details away, and closes at once when nothing was typed (F9)", async () => {
    await render();
    press("Escape");
    expect(h.onOpenChange).toHaveBeenCalledWith(false);

    h.onOpenChange.mockReset();
    type("qb-name", "Jane Doe");
    press("Escape");
    expect(h.onOpenChange).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("qbDiscardTitle");
    const discard = [...document.querySelectorAll("button")].find((b) => b.textContent === "qbDiscardConfirm")!;
    await act(async () => discard.click());
    expect(h.onOpenChange).toHaveBeenCalledWith(false);
  });

  it("names the saved booking, links to it, and clears an earlier error (F11)", async () => {
    await render();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, status: 201, json: async () => ({ booking: { id: "bk-9" } }) }));
    type("qb-name", "Jane Doe");
    type("qb-phone", "0812345678");
    await act(async () => createButton().click());
    expect(h.toastDismiss).toHaveBeenCalledWith("qb-error");
    const [message, options] = h.toastSuccess.mock.calls[0];
    expect(message).toBe("qbSaved");
    expect(options.action.label).toBe("qbViewBooking");
    options.action.onClick();
    expect(h.push).toHaveBeenCalledWith("/dashboard/bookings?booking=bk-9");
    expect(h.onOpenChange).toHaveBeenCalledWith(false);
  });

  it("offers no link from the bookings page itself, where the list already shows it", async () => {
    h.pathname = "/dashboard/bookings";
    await render();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, status: 201, json: async () => ({ booking: { id: "bk-9" } }) }));
    type("qb-name", "Jane Doe");
    type("qb-phone", "0812345678");
    await act(async () => createButton().click());
    expect(h.toastSuccess.mock.calls[0][1].action).toBeUndefined();
  });

  it("opens the check-out picker on the check-in's month (F21)", async () => {
    await render({ checkIn: new Date(2027, 4, 10) });
    await act(async () => (document.getElementById("qb-checkout") as HTMLButtonElement).click());
    expect(document.querySelector('[data-day="2027-05-11"]')).not.toBeNull();
  });

  it("asks for the platform before the guest, as an OTA confirmation reads (F12)", async () => {
    await render();
    const platform = document.querySelector('[aria-labelledby="qb-source-label"]')!;
    const name = document.getElementById("qb-name")!;
    expect(platform.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

// Critique 2026-12-16 P3.
describe("QuickBookingDialog: P3", () => {
  it("cannot be closed while the booking is being saved (F28)", async () => {
    await render();
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    type("qb-name", "Jane Doe");
    type("qb-phone", "0812345678");
    await act(async () => createButton().click());
    act(() => {
      document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(h.onOpenChange).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain("qbDiscardTitle");
  });

  it("announces a paid amount above the agreed price (F23)", async () => {
    await render();
    type("qb-agreed", "1000");
    type("qb-paid", "1500");
    const hint = document.getElementById("qb-paid-hint")!;
    expect(hint.getAttribute("role")).toBe("alert");
    expect(hint.textContent).toBe("errorPaidExceedsAgreed");
  });

  it("says a house the host no longer has is not in the account (F29)", async () => {
    await submitAndGet({ status: 404, body: { error: "ROOM_NOT_FOUND" } });
    expect(h.toastError).toHaveBeenCalledWith("hostErrors.houseNotFound", { id: "qb-error" });
  });

  it("names the chosen date on each date button (F30)", async () => {
    await render({ checkIn: new Date(2027, 2, 1) });
    expect(document.getElementById("qb-checkin")!.getAttribute("aria-label")).toMatch(/^checkInLabel: \S/);
    expect(document.getElementById("qb-checkout")!.getAttribute("aria-label")).toBe("checkOutLabel: qbNotChosen");
  });
});

// Critique 2026-12-16 F31: a blocked host learns it on opening, not after filling the form.
describe("QuickBookingDialog: blocked host", () => {
  const profile = (body: unknown) =>
    vi.fn((url: string) =>
      Promise.resolve(url === "/api/host/profile" ? { ok: true, json: async () => body } : { ok: false, json: async () => ({}) }),
    );

  it("says why in place of the form when bookings are paused", async () => {
    vi.stubGlobal("fetch", profile({ id: "host-1", role: "owner", bookingBlocked: true }));
    await render();
    expect(document.getElementById("qb-blocked")?.textContent).toContain("hostErrors.blocked");
    expect(document.getElementById("qb-name")).toBeNull();
    expect(createButton()).toBeUndefined();
  });

  it("shows the form when the host is not blocked, or the check fails", async () => {
    vi.stubGlobal("fetch", profile({ id: "host-1", role: "owner", bookingBlocked: false }));
    await render();
    expect(document.getElementById("qb-blocked")).toBeNull();
    expect(document.getElementById("qb-name")).not.toBeNull();

    act(() => root.unmount());
    root = createRoot(container);
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    await render();
    expect(document.getElementById("qb-name")).not.toBeNull();
  });
});
