// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ toastSuccess: vi.fn(), toastError: vi.fn(), createClient: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/dashboard/bookings" }));
vi.mock("@/lib/supabase/client", () => ({ createClient: h.createClient }));
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${Object.values(values).join(",")}` : key,
  useLocale: () => "th",
}));
vi.mock("sonner", () => ({ toast: { success: h.toastSuccess, error: h.toastError } }));

import { ChangeQuickBookingDialog } from "./change-quick-booking-dialog";
import { createSupabaseMock, type QueryResponse } from "../../../test/helpers/supabase";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Far enough ahead that no day is disabled as past.
const BOOKING = {
  id: "bk-1",
  homestay_id: "hs-1",
  room_id: "room-a",
  check_in: "2027-03-01",
  check_out: "2027-03-03",
  total_price: 3000,
  amount_paid: 3000,
};
const ROOMS = [
  { id: "room-a", name: "บ้านริมน้ำ", price_per_night: 1500 },
  { id: "room-b", name: "บ้านบนเขา", price_per_night: 2000 },
];

// What the host's session reads back: this booking's own nights, 10–11 March in the same house,
// 1 March in the other one, and 20 March closed for the whole homestay.
const taken = (over: Record<string, QueryResponse> = {}) =>
  createSupabaseMock({
    tables: {
      bookings: {
        data: [
          { id: "bk-1", room_id: "room-a", check_in: "2027-03-01", check_out: "2027-03-03" },
          { id: "bk-2", room_id: "room-a", check_in: "2027-03-10", check_out: "2027-03-12" },
          { id: "bk-3", room_id: "room-b", check_in: "2027-03-01", check_out: "2027-03-02" },
        ],
      },
      blocked_dates: { data: [{ homestay_id: "hs-1", room_id: null, date: "2027-03-20" }] },
      rooms: { data: [{ id: "room-a", quantity: 1 }, { id: "room-b", quantity: 1 }] },
      ...over,
    },
  });

let container: HTMLDivElement;
let root: Root;
const onOpenChange = vi.fn();
const onSuccess = vi.fn();

const button = (text: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === text)!;
const save = () => button("changeBookingSave");
const priceInput = () => document.getElementById("cb-price") as HTMLInputElement;
const hint = () => document.getElementById("cb-price-hint")!.textContent;

function typePrice(value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(priceInput(), value);
    priceInput().dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function pickCheckOut(iso: string) {
  await act(async () => (document.getElementById("cb-checkout") as HTMLButtonElement).click());
  const day = document.querySelector(`td[data-day="${iso}"] button`) as HTMLButtonElement;
  await act(async () => day.click());
}

const openPicker = (id: string) => act(async () => (document.getElementById(id) as HTMLButtonElement).click());
const closedDays = (...days: string[]) =>
  days.filter((d) => (document.querySelector(`td[data-day="2027-03-${d}"] button`) as HTMLButtonElement).disabled);
const clash = () => document.getElementById("cb-dates-error");

async function render(booking = BOOKING) {
  await act(async () =>
    root.render(
      createElement(ChangeQuickBookingDialog, { booking, rooms: ROOMS, open: true, onOpenChange, onSuccess }),
    ),
  );
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  h.toastSuccess.mockReset();
  h.toastError.mockReset();
  onOpenChange.mockReset();
  onSuccess.mockReset();
  h.createClient.mockReset();
  h.createClient.mockReturnValue(taken());
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("ChangeQuickBookingDialog", () => {
  it("starts from the booking and saves nothing until the house or dates change", async () => {
    await render();
    expect(priceInput().value).toBe("3000");
    expect(document.body.textContent).toContain("nightsCount:2");
    expect(hint()).toContain("paymentFull");
    expect(save().disabled).toBe(true);

    // A new price alone is not a house/date change, and the dialog says so (critique F18).
    expect(document.body.textContent).not.toContain("changeBookingPriceOnly");
    typePrice("4500");
    expect(save().disabled).toBe(true);
    expect(document.body.textContent).toContain("changeBookingPriceOnly");
  });

  it("shows what the guest still owes at a higher price, and posts the change", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
    vi.stubGlobal("fetch", fetchMock);
    await render();

    await pickCheckOut("2027-03-05");
    expect(document.body.textContent).toContain("nightsCount:4");
    typePrice("6000");
    expect(hint()).toContain("balanceDue:3,000");
    expect(save().disabled).toBe(false);

    await act(async () => save().click());
    expect(fetchMock).toHaveBeenCalledWith("/api/bookings/change-dates/host", expect.objectContaining({ method: "POST" }));
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      booking_id: "bk-1",
      new_room_id: "room-a",
      new_check_in: "2027-03-01",
      new_check_out: "2027-03-05",
      total_price: 6000,
    });
    expect(h.toastSuccess).toHaveBeenCalledWith("changeBookingSuccess");
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onSuccess).toHaveBeenCalled();
  });

  it.each([
    ["DATES_HELD", "datesHeld"],
    ["PENDING_EXISTS", "changeBookingPendingExists"],
    ["HOST_BLOCKED", "blocked"],
    ["Failed to change booking", "changeBookingFailed"],
  ])("says why a %s refusal failed and stays open", async (error, message) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, json: async () => ({ error }) }));
    await render();
    await pickCheckOut("2027-03-04");
    await act(async () => save().click());

    expect(h.toastError).toHaveBeenCalledWith(message);
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(save().disabled).toBe(false);
  });

  // 2026-12-27: every night looked free here, and a taken one was refused only after saving.
  it("closes the nights that are booked or blocked, but not the booking's own", async () => {
    await render();
    await openPicker("cb-checkin");
    expect(closedDays("01", "02", "03", "09", "10", "11", "12", "20", "21")).toEqual(["10", "11", "20"]);
    expect(document.body.textContent).toContain("qbLegendTaken");
  });

  it("lets the guest leave on the morning the next one arrives, not later", async () => {
    await render();
    await openPicker("cb-checkout");
    expect(closedDays("09", "10", "11")).toEqual(["11"]);
  });

  it("drops the check-out when an earlier check-in would run across a taken night", async () => {
    await render({ ...BOOKING, check_in: "2027-03-15", check_out: "2027-03-17" });
    const checkOut = () => document.getElementById("cb-checkout")!.getAttribute("aria-label");
    const pickCheckIn = async (iso: string) => {
      await openPicker("cb-checkin");
      await act(async () => (document.querySelector(`td[data-day="${iso}"] button`) as HTMLButtonElement).click());
    };
    await pickCheckIn("2027-03-12");
    expect(checkOut()).not.toContain("qbNotChosen");
    await pickCheckIn("2027-03-09");
    expect(checkOut()).toContain("qbNotChosen");
  });

  it("names the night when the stay runs into another booking, and won't save it", async () => {
    // Taken since the form was opened, or a duplicate from before migration 088.
    h.createClient.mockReturnValue(taken({ bookings: { data: [{ id: "bk-2", room_id: "room-a", check_in: "2027-03-02", check_out: "2027-03-04" }] } }));
    await render();
    expect(clash()!.textContent).toBe("qbHouseNotFree:บ้านริมน้ำ,2 มี.ค. 2570");
    expect(document.getElementById("cb-checkin")!.getAttribute("aria-describedby")).toBe("cb-dates-error");
    expect(save().disabled).toBe(true);
  });

  it("still works when the taken nights can't be read: the server checks on save", async () => {
    h.createClient.mockReturnValue(taken({ bookings: { data: null, error: { message: "down" } } }));
    await render();
    expect(document.body.textContent).toContain("qbAvailabilityFailed");
    await pickCheckOut("2027-03-04");
    expect(save().disabled).toBe(false);
  });

  it("reads the taken nights again after a refusal", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, json: async () => ({ error: "DATES_UNAVAILABLE" }) }));
    await render();
    await pickCheckOut("2027-03-04");
    expect(h.createClient).toHaveBeenCalledTimes(1);
    await act(async () => save().click());
    expect(h.createClient).toHaveBeenCalledTimes(2);
  });

  it("refuses a blank price", async () => {
    await render();
    await pickCheckOut("2027-03-04");
    typePrice("");
    expect(save().disabled).toBe(true);
  });
});
