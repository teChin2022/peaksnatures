// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ toastSuccess: vi.fn(), createClient: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/dashboard/bookings" }));
vi.mock("@/lib/supabase/client", () => ({ createClient: h.createClient }));
vi.mock("next-intl", () => ({
  useTranslations: () => {
    const plain = (values: Record<string, unknown>) => Object.values(values).filter((v) => typeof v !== "function").join(",");
    const t = (key: string, values?: Record<string, unknown>) => (values ? `${key}:${plain(values)}` : key);
    return Object.assign(t, { rich: t });
  },
  useLocale: () => "th",
}));
vi.mock("sonner", () => ({ toast: { success: h.toastSuccess } }));

import { ChangeQuickBookingDialog } from "./change-quick-booking-dialog";
import { createSupabaseMock, type QueryResponse } from "../../../test/helpers/supabase";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Far enough ahead that no day is disabled as past.
const BOOKING = {
  id: "bk-1",
  homestay_id: "hs-1",
  room_id: "room-a",
  room_name: "บ้านริมน้ำ",
  guest_name: "สมชาย ใจดี",
  num_guests: 3,
  check_in: "2027-03-01",
  check_out: "2027-03-03",
  total_price: 3000,
  amount_paid: 3000,
};
const ROOMS = [
  { id: "room-a", name: "บ้านริมน้ำ", price_per_night: 1500, max_guests: 4 },
  { id: "room-b", name: "บ้านบนเขา", price_per_night: 2000, max_guests: 2 },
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

const dayButton = (iso: string) => document.querySelector(`td[data-day="${iso}"] button`) as HTMLButtonElement;
const click = (el: HTMLElement) => act(async () => el.click());
const field = (side: "in" | "out") => document.getElementById(`cb-check${side}`) as HTMLButtonElement;
/** Opens the calendar for one date and picks a day; after a check-in it stays open for the check-out. */
async function pick(side: "in" | "out", iso: string) {
  if (field(side).getAttribute("aria-expanded") !== "true") await click(field(side));
  await click(dayButton(iso));
}
const closedDays = (...days: string[]) => days.filter((d) => dayButton(`2027-03-${d}`).disabled);
const house = (id: string) => document.querySelector(`[data-house="${id}"]`) as HTMLElement;
const radio = (id: string) => house(id).querySelector("input")!;
const note = () => document.getElementById("cb-note")!.textContent;
/** The before and after lines above the save button. */
const lines = () => [...document.querySelectorAll('[role="dialog"] dl > div')].map((l) => l.textContent);

async function render(booking = BOOKING, props: { rooms?: typeof ROOMS; otherHouses?: number } = {}) {
  await act(async () =>
    root.render(createElement(ChangeQuickBookingDialog, { booking, rooms: ROOMS, open: true, onOpenChange, onSuccess, ...props })),
  );
}

beforeEach(() => {
  // The stay lines leave out the current year, and past days are disabled: both follow today's date.
  vi.useFakeTimers({ now: new Date("2026-12-28T05:00:00Z"), toFake: ["Date"] });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  h.toastSuccess.mockReset();
  onOpenChange.mockReset();
  onSuccess.mockReset();
  h.createClient.mockReset();
  h.createClient.mockReturnValue(taken());
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("ChangeQuickBookingDialog", () => {
  it("starts from the booking and saves nothing until the house or dates change", async () => {
    await render();
    expect(document.body.textContent).toContain("สมชาย ใจดี · qbGuestCount:3");
    expect(priceInput().value).toBe("3000");
    expect(document.body.textContent).toContain("nightsCount:2");
    expect(hint()).toContain("paymentFull");
    expect(lines()).toEqual(["changeBookingNowบ้านริมน้ำ·1–3 มี.ค. 2570฿3,000"]);
    expect(save().disabled).toBe(true);
    expect(note()).toBe("changeBookingNothingNew");

    // A new price alone is not a house/date change, and the dialog says so (critique F18).
    typePrice("4500");
    expect(save().disabled).toBe(true);
    expect(note()).toBe("changeBookingPriceOnly");
  });

  it("shows what the guest still owes at a higher price, and posts the change", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
    vi.stubGlobal("fetch", fetchMock);
    await render();

    await pick("out", "2027-03-05");
    expect(document.body.textContent).toContain("nightsCount:4");
    expect(document.body.textContent).toContain("changeBookingNightsMore:2");
    typePrice("6000");
    expect(hint()).toContain("owesAmount:฿3,000");
    expect(note()).toBe("changeBookingGuestNote");
    expect(lines()[1]).toBe("changeBookingAfterบ้านริมน้ำ·1–5 มี.ค. 2570฿6,000");
    expect(save().disabled).toBe(false);

    await click(save());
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

  it("moves a stay with one tap: a new check-in keeps the number of nights", async () => {
    await render();
    await pick("in", "2027-03-15");
    expect(field("in").textContent).toContain("15 มี.ค. 2570");
    expect(field("out").textContent).toContain("17 มี.ค. 2570");
    // It goes on to the check-out, which closes the calendar.
    expect(field("out").getAttribute("aria-expanded")).toBe("true");
    await click(dayButton("2027-03-16"));
    expect(field("out").textContent).toContain("16 มี.ค. 2570");
    expect(document.getElementById("cb-calendar")!.childElementCount).toBe(0);
    expect(document.activeElement).toBe(field("out"));
  });

  it("Escape closes the calendar first, not the form", async () => {
    await render();
    await click(field("in"));
    const escape = () => act(async () => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    await escape();
    expect(document.getElementById("cb-calendar")!.childElementCount).toBe(0);
    expect(onOpenChange).not.toHaveBeenCalled();
    await escape();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it.each([
    ["PENDING_EXISTS", "changeBookingPendingExists"],
    ["HOST_BLOCKED", "blocked"],
    ["Failed to change booking", "changeBookingFailed"],
  ])("says by the save button why a %s refusal failed, and stays open", async (error, message) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, json: async () => ({ error }) }));
    await render();
    await pick("out", "2027-03-04");
    await click(save());

    expect(note()).toBe(message);
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(save().disabled).toBe(false);
  });

  it("says so when the save never got an answer", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    await render();
    await pick("out", "2027-03-04");
    await click(save());
    expect(note()).toBe("changeBookingFailed");
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("marks the house a guest is booking right now, and can be saved again once that hold is over", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, json: async () => ({ error: "DATES_HELD" }) }));
    await render();
    await pick("out", "2027-03-04");
    await click(save());
    expect(house("room-a").textContent).toContain("datesHeld");
    expect(document.getElementById("cb-refused")!.textContent).toBe("changeBookingNotSavedHeld");
    expect(save().disabled).toBe(false);
    // Another date is another question.
    await pick("out", "2027-03-05");
    expect(document.getElementById("cb-refused")).toBeNull();
  });

  // 2026-12-27: every night looked free here, and a taken one was refused only after saving.
  it("closes only the nights no house is free, and marks the ones this house can't take", async () => {
    // Both houses are booked on the 10th; the 11th is taken in this one alone.
    h.createClient.mockReturnValue(
      taken({
        bookings: {
          data: [
            { id: "bk-1", room_id: "room-a", check_in: "2027-03-01", check_out: "2027-03-03" },
            { id: "bk-2", room_id: "room-a", check_in: "2027-03-10", check_out: "2027-03-12" },
            { id: "bk-3", room_id: "room-b", check_in: "2027-03-10", check_out: "2027-03-11" },
          ],
        },
      }),
    );
    await render();
    await click(field("in"));
    expect(closedDays("01", "02", "03", "09", "10", "11", "12", "20", "21")).toEqual(["10", "20"]);
    expect(dayButton("2027-03-10").getAttribute("aria-label")).toContain("changeBookingAllTaken");
    expect(dayButton("2027-03-11").getAttribute("aria-label")).toContain("changeBookingHouseTaken:บ้านริมน้ำ");
    // The booking's own nights are the ones moving.
    expect(dayButton("2027-03-02").getAttribute("aria-label")).not.toContain("changeBooking");
  });

  it("lets the guest leave on the morning every house closes, not later", async () => {
    await render({ ...BOOKING, check_in: "2027-03-17", check_out: "2027-03-19" });
    await click(field("out"));
    expect(closedDays("17", "18", "19", "20", "21")).toEqual(["17", "21"]);
  });

  it("shows which nights each house is taken, and saves once a free one is picked", async () => {
    await render();
    expect(house("room-b").textContent).toContain("changeBookingNotFree:1 มี.ค.");
    expect(radio("room-b").disabled).toBe(true);

    await pick("in", "2027-03-10");
    // The dates were free to pick; the house is what has to change.
    expect(house("room-a").textContent).toContain("changeBookingNotFree:changeBookingTwoNights:10,11 มี.ค.");
    expect(save().disabled).toBe(true);
    expect(note()).toBe("changeBookingPickFreeHouse");

    await click(radio("room-b"));
    expect(house("room-b").textContent).toContain("changeBookingTooSmall:2"); // three guests, said but allowed
    expect(save().disabled).toBe(false);
    expect(lines()[1]).toBe("changeBookingAfterบ้านบนเขา·10–12 มี.ค. 2570฿3,000");
  });

  it("lists nights that are apart one by one", async () => {
    h.createClient.mockReturnValue(
      taken({
        bookings: {
          data: [
            { id: "bk-2", room_id: "room-b", check_in: "2027-03-02", check_out: "2027-03-03" },
            { id: "bk-3", room_id: "room-b", check_in: "2027-03-04", check_out: "2027-03-07" },
          ],
        },
      }),
    );
    await render({ ...BOOKING, check_out: "2027-03-08" });
    expect(house("room-b").textContent).toContain("changeBookingNotFree:2 มี.ค., 4–6 มี.ค.");
  });

  it("says when no house is free for the whole stay", async () => {
    await render({ ...BOOKING, check_in: "2027-03-17", check_out: "2027-03-19" });
    await pick("in", "2027-03-19");
    expect(document.body.textContent).toContain("changeBookingNoneFree:2");
    expect(note()).toBe("changeBookingPickFreeDates");
    expect(save().disabled).toBe(true);
  });

  it("warns when the nights change and the price does not, and fills in the usual price", async () => {
    await render();
    await pick("out", "2027-03-04");
    expect(note()).toBe("changeBookingSamePriceMore:1");
    expect(save().disabled).toBe(false);

    await click(button("changeBookingUsualPrice:3,฿4,500"));
    expect(priceInput().value).toBe("4500");
    expect(note()).toBe("changeBookingGuestNote");
    // It follows the nights until the host types a price.
    await pick("out", "2027-03-05");
    expect(priceInput().value).toBe("6000");
    await click(button("changeBookingOldPrice:฿3,000"));
    expect(priceInput().value).toBe("3000");
  });

  it("says what to refund when the guest has paid more than the new price", async () => {
    await render();
    await pick("out", "2027-03-02");
    await click(button("changeBookingUsualPrice:1,฿1,500"));
    // The save records no more paid than the price (approve_date_change_atomic).
    expect(hint()).toBe("changeBookingOverpaid:฿3,000,฿1,500,฿1,500");
    expect(note()).toBe("changeBookingRefund:฿1,500");
    expect(save().disabled).toBe(false);
  });

  it("asks for no refund while the booking stays as it is, even one recorded as paid over its price", async () => {
    await render({ ...BOOKING, amount_paid: 3500 });
    expect(hint()).toContain("paymentFull");
    await pick("out", "2027-03-04");
    expect(note()).toBe("changeBookingRefund:฿500");
  });

  it("says that a cart's other houses stay, and whose price this is", async () => {
    await render(BOOKING, { otherHouses: 1 });
    expect(document.body.textContent).toContain("changeBookingMoveOne:บ้านริมน้ำ,1");
    expect(document.body.textContent).toContain("changeBookingHousePrice");
  });

  it("still works when the taken nights can't be read: the server checks on save", async () => {
    h.createClient.mockReturnValue(taken({ bookings: { data: null, error: { message: "down" } } }));
    await render();
    expect(document.body.textContent).toContain("qbAvailabilityFailed");
    await pick("out", "2027-03-04");
    expect(save().disabled).toBe(false);
  });

  it("reads the taken nights again after a refusal, and closes the house if they are gone", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, json: async () => ({ error: "DATES_UNAVAILABLE" }) }));
    await render();
    await pick("out", "2027-03-04");
    expect(h.createClient).toHaveBeenCalledTimes(1);
    h.createClient.mockReturnValue(taken({ bookings: { data: [{ id: "bk-9", room_id: "room-a", check_in: "2027-03-03", check_out: "2027-03-05" }] } }));
    await click(save());
    expect(h.createClient).toHaveBeenCalledTimes(2);
    expect(house("room-a").textContent).toContain("changeBookingNotFree:3 มี.ค.");
    expect(document.getElementById("cb-refused")!.textContent).toBe("changeBookingNotSaved");
    expect(save().disabled).toBe(true);
  });

  it("refuses a blank price", async () => {
    await render();
    await pick("out", "2027-03-04");
    typePrice("");
    expect(save().disabled).toBe(true);
    expect(note()).toBe("changeBookingPriceMissing");
  });
});
