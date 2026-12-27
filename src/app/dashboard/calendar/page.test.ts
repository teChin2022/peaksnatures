// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryBuilder, createSupabaseMock, type SupabaseMock } from "../../../../test/helpers/supabase";

const h = vi.hoisted(() => ({ createClient: vi.fn(), dialog: vi.fn(), fetch: vi.fn() }));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: object) => (values ? `${key} ${Object.values(values).join(" ")}` : key),
  useLocale: () => "en",
}));
vi.mock("@/lib/supabase/client", () => ({ createClient: h.createClient }));
vi.mock("@/components/dashboard/quick-booking-dialog", () => ({
  QuickBookingDialog: (props: unknown) => {
    h.dialog(props);
    return null;
  },
}));

import CalendarPage from "./page";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROOMS = [
  { id: "r1", name: "Stream", price_per_night: 1500, max_guests: 4, quantity: 1, is_active: true },
  { id: "r2", name: "Bamboo", price_per_night: 900, max_guests: 2, quantity: 2, is_active: true },
];
const stay = (id: string, over: Record<string, unknown> = {}) => ({
  id, group_id: null, room_id: "r1", guest_name: "Nok Dee", guest_phone: "0812345678", check_in: "2026-11-20", check_out: "2026-11-22",
  num_guests: 2, total_price: 3000, discount_amount: 0, amount_paid: 3000, payment_type: "full", status: "confirmed", checked_in_at: null, checked_out_at: null,
  booking_source: "guest", easyslip_verified: true, payment_slip_hash: "x", payment_slip_url: null, ...over,
});
const block = (date: string, room_id: string | null = null, reason: string | null = "repair") => ({ id: `${room_id}-${date}`, room_id, date, reason });

let container: HTMLDivElement;
let root: Root;
let client: SupabaseMock;

async function open({ stays = [] as unknown[], blocks = [] as unknown[], rooms = ROOMS as unknown[] } = {}) {
  client = createSupabaseMock({
    user: { id: "owner-1" },
    tables: { hosts: { data: { id: "host-1" } }, homestays: { data: { id: "hs-1" } }, rooms: { data: rooms }, bookings: { data: stays }, blocked_dates: { data: blocks } },
  });
  h.createClient.mockReturnValue(client);
  await act(async () => root.render(createElement(CalendarPage)));
  await act(async () => {});
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  // 00:30 in Bangkok, still the 16th in UTC.
  vi.setSystemTime(new Date("2026-11-16T17:30:00Z"));
  vi.stubGlobal("fetch", h.fetch);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const button = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button, a")].find((b) => (b.getAttribute("aria-label") ?? b.textContent ?? "").trim() === name);
const press = async (name: string) => {
  const found = button(name);
  if (!found) throw new Error(`no button "${name}"`);
  await act(async () => found.click());
};
const house = (name: string) => container.querySelector(`[role=group][aria-label="${name}"]`);
const sent = () => {
  const [url, init] = h.fetch.mock.calls.at(-1) as [string, RequestInit];
  return [init.method, url, JSON.parse(String(init.body))];
};
const answer = (status: number, body: unknown) => h.fetch.mockResolvedValue({ ok: status < 400, status, json: async () => body });

describe("CalendarPage: loading", () => {
  // RLS filters the host by the session, so the host read does not wait for getUser().
  it("asks for the host without waiting for getUser()", async () => {
    client = createSupabaseMock({ user: { id: "owner-1" } });
    client.auth.getUser.mockReturnValue(new Promise(() => {}));
    h.createClient.mockReturnValue(client);
    await act(async () => root.render(createElement(CalendarPage)));
    expect(client.from).toHaveBeenCalledWith("hosts");
  });

  it("starts on Bangkok's today and reads the week shown with one more on each side", async () => {
    await open();
    expect(container.querySelector("[aria-current=date]")?.textContent).toBe("17");
    const read = client.builderFor("bookings");
    expect(read.gt).toHaveBeenCalledWith("check_out", "2026-11-10");
    expect(read.lt).toHaveBeenCalledWith("check_in", "2026-12-01");
    expect(read.not).toHaveBeenCalledWith("status", "in", '("cancelled","rejected")');
  });

  it("shows the error page, never free nights, when the bookings cannot be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    client = createSupabaseMock({
      user: { id: "owner-1" },
      tables: { hosts: { data: { id: "host-1" } }, homestays: { data: { id: "hs-1" } }, rooms: { data: ROOMS }, bookings: { error: { message: "down" } } },
    });
    h.createClient.mockReturnValue(client);
    await act(async () => root.render(createElement(CalendarPage)));
    await act(async () => {});
    expect(container.querySelector("[role=alert]")).toBeTruthy();
    expect(button("freeNight Stream 17 Nov")).toBeUndefined();
  });

  it("offers no night of a week that has not been read yet", async () => {
    await open();
    // From here on the bookings never answer.
    const waiting = createQueryBuilder();
    waiting.then = () => new Promise(() => {});
    h.createClient.mockReturnValue({ from: () => waiting });
    await press("nextWeek");
    expect(button("freeNight Stream 24 Nov")).toBeTruthy(); // read ahead with the first week
    await press("nextWeek");
    expect(button("freeNight Stream 1 Dec")).toBeUndefined();
    expect(container.querySelector("[aria-busy=true]")).toBeTruthy();
  });

  it("asks for a house first when there is none", async () => {
    await open({ rooms: [] });
    expect(button("addRoom")?.getAttribute("href")).toBe("/dashboard/rooms");
    expect(button("quickBooking")).toBeUndefined();
  });
});

describe("CalendarPage: what a night shows", () => {
  it("keeps the check-out day free, and past nights closed", async () => {
    await open({ stays: [stay("b1", { check_in: "2026-11-20", check_out: "2026-11-22" })] });
    expect(button("freeNight Stream 21 Nov")).toBeUndefined();
    expect(button("freeNight Stream 22 Nov")).toBeTruthy();
    await press("prevWeek");
    expect(button("freeNight Stream 16 Nov")).toBeUndefined();
  });

  it("gives a house of two units a line each, and counts what is left", async () => {
    const both = ["b1", "b2"].map((id) => stay(id, { room_id: "r2", check_in: "2026-11-18", check_out: "2026-11-19" }));
    await open({ stays: [both[0]] });
    expect(house("Bamboo")?.querySelectorAll('[aria-label="freeNight Bamboo 18 Nov"]')).toHaveLength(1);
    expect(container.textContent).toContain("18freeUnits 2");
    await act(async () => root.unmount());
    root = createRoot(container);
    await open({ stays: [...both, stay("b3", { check_in: "2026-11-18", check_out: "2026-11-19" })] });
    expect(button("freeNight Bamboo 18 Nov")).toBeUndefined();
    expect(container.textContent).toContain("18full");
  });

  it("frees the nights after a guest left early, so the next booking does not look like a double one", async () => {
    const early = stay("b1", { check_in: "2026-11-10", check_out: "2026-11-20", status: "completed", checked_in_at: "2026-11-10T07:00:00Z", checked_out_at: "2026-11-12T04:00:00Z" });
    await open({ stays: [early] });
    expect(button("freeNight Stream 17 Nov")).toBeTruthy();
    expect(client.builderFor("bookings").select).toHaveBeenCalledWith(expect.stringContaining("checked_out_at"));
    await act(async () => root.unmount());
    root = createRoot(container);

    await open({ stays: [early, stay("b2", { guest_name: "Ek Chai", check_in: "2026-11-13", check_out: "2026-11-15" })] });
    await press("prevWeek");
    // One line for the house: the two stays follow each other.
    expect(new Set([...house("Stream")!.querySelectorAll<HTMLElement>("button[id^=stay-]")].map((bar) => bar.style.gridRow)).size).toBe(1);
    expect(house("Stream")!.querySelectorAll("button[id^=stay-]")).toHaveLength(2);
  });

  it("still shows a booking whose house is gone", async () => {
    await open({ stays: [stay("b1", { room_id: null })] });
    expect(house("noHouse")?.textContent).toContain("Nok Dee");
  });
});

describe("CalendarPage: a booking", () => {
  it("adds up a cart's houses, marks each, and opens the booking on the bookings page", async () => {
    await open({
      stays: [
        stay("b1", { group_id: "g1", total_price: 3000, amount_paid: 1500 }),
        stay("b2", { group_id: "g1", room_id: "r2", total_price: 1800, amount_paid: 900 }),
      ],
    });
    await press("Nok Dee Bamboo 20–22 Nov statusConfirmed");
    const tray = container.querySelector("section")!;
    expect(tray.textContent).toContain("Bamboo, Stream · 20–22 Nov · guestCount 4");
    expect(tray.textContent).toContain("฿4,800 · owesAmount ฿2,400");
    expect(container.querySelectorAll('[id^="stay-"][aria-pressed=true]')).toHaveLength(2);
    expect(button("openBooking")?.getAttribute("href")).toBe("/dashboard/bookings?booking=b2");
    expect(button("0812345678")?.getAttribute("href")).toBe("tel:0812345678");
  });

  it("says a pending booking's transfer is not checked yet, not that it is paid", async () => {
    await open({ stays: [stay("b1", { status: "pending" })] });
    await press("Nok Dee Stream 20–22 Nov statusPending");
    expect(container.querySelector("section")?.textContent).toContain("฿3,000 · claimedPaid ฿3,000");
    expect(container.querySelector("section")?.textContent).not.toContain(" · paid");
  });
});

describe("CalendarPage: free nights", () => {
  it("carries the picked nights and house into the booking form", async () => {
    await open();
    await press("freeNight Stream 18 Nov");
    await press("freeNight Stream 20 Nov");
    await act(async () => [...container.querySelectorAll<HTMLButtonElement>("section button")].find((b) => b.textContent === "quickBooking")!.click());
    const props = h.dialog.mock.calls.at(-1)![0] as { open: boolean; defaultCheckIn: Date; defaultCheckOut: Date; defaultRoomId: string };
    expect(props).toMatchObject({ open: true, defaultRoomId: "r1", defaultCheckIn: new Date(2026, 10, 18), defaultCheckOut: new Date(2026, 10, 21) });
  });

  it("starts over instead of stretching a stay across weeks it has not read", async () => {
    await open();
    await press("freeNight Stream 18 Nov");
    for (let week = 0; week < 3; week++) await press("nextWeek");
    await press("freeNight Stream 8 Dec");
    expect(container.querySelector("section")?.textContent).toContain("nightsCount 1");
  });

  it("blocks them for the tapped house, with the reason", async () => {
    await open();
    await press("freeNight Stream 18 Nov");
    await press("freeNight Stream 19 Nov");
    await press("blockDate");
    const field = document.querySelector<HTMLInputElement>("#block-reason")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, " roof ");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    answer(201, { blocked: [block("2026-11-18", "r1", "roof"), block("2026-11-19", "r1", "roof")] });
    await press("blockNights 2");
    expect(sent()).toEqual(["POST", "/api/blocked-dates", { homestay_id: "hs-1", dates: ["2026-11-18", "2026-11-19"], reason: "roof", room_id: "r1" }]);
    expect(button("blockedNight Stream 18 Nov roof")).toBeTruthy();
    expect(button("freeNight Bamboo 18 Nov")).toBeTruthy();
  });

  it("blocks every house only when none is booked on those nights", async () => {
    await open({ stays: [stay("b1", { room_id: "r2" })] });
    const everyHouse = () => [...document.querySelectorAll<HTMLInputElement>("input[type=radio]")][1];
    await press("freeNight Stream 20 Nov");
    await press("blockDate");
    expect(everyHouse().disabled).toBe(true);
    await press("cancel");
    await press("freeNight Stream 20 Nov"); // lets it go
    await press("freeNight Stream 23 Nov");
    await press("blockDate");
    await act(async () => everyHouse().click());
    answer(201, { blocked: [block("2026-11-23")] });
    await press("blockNights 1");
    expect(sent()[2]).toMatchObject({ dates: ["2026-11-23"], room_id: null });
    expect(button("blockedNight Bamboo 23 Nov repair")).toBeTruthy();
  });

  it("keeps the question open with the reason when a guest is booking those nights", async () => {
    await open();
    await press("freeNight Stream 18 Nov");
    await press("blockDate");
    answer(409, { error: "DATES_HELD" });
    await press("blockNights 1");
    expect(document.querySelector("[role=dialog] [role=alert]")?.textContent).toBe("errorDatesHeld");
    expect(button("freeNight Stream 18 Nov")).toBeTruthy();
  });

  it("does not offer to block a house with a booking on another of its units", async () => {
    await open({ stays: [stay("b1", { room_id: "r2" })] });
    await press("freeNight Bamboo 20 Nov");
    expect(button("blockDate")?.disabled).toBe(true);
    expect(container.textContent).toContain("houseBooked");
  });
});

// Unblocking used to need a 500 ms long-press: no keyboard or screen-reader way in.
describe("CalendarPage: blocked nights", () => {
  const nights = ["2026-11-18", "2026-11-19", "2026-11-20"];

  it("opens one night of a run again, leaving the rest", async () => {
    await open({ blocks: nights.map((d) => block(d, "r1")) });
    await press("blockedNight Stream 19 Nov repair");
    answer(200, {});
    await press("unblockOne 19 Nov");
    expect(sent()).toEqual(["DELETE", "/api/blocked-dates", { homestay_id: "hs-1", dates: ["2026-11-19"], room_id: "r1" }]);
    expect(button("freeNight Stream 19 Nov")).toBeTruthy();
    expect(button("blockedNight Stream 18 Nov repair")).toBeTruthy();
  });

  it("opens the whole run for every house when the homestay was closed, and says so first", async () => {
    await open({ blocks: nights.map((d) => block(d)) });
    await press("blockedNight Bamboo 18 Nov repair");
    expect(container.querySelector("section")?.textContent).toContain("unblockAllNote");
    expect(button("blockedNight Stream 19 Nov repair")?.getAttribute("aria-pressed")).toBe("true"); // every house's row shows it
    answer(200, {});
    await press("unblockRun 3");
    expect(sent()[2]).toMatchObject({ dates: nights, room_id: null });
    expect(button("freeNight Stream 18 Nov")).toBeTruthy();
    expect(button("freeNight Bamboo 20 Nov")).toBeTruthy();
  });

  it("keeps the nights blocked when the save fails", async () => {
    await open({ blocks: [block("2026-11-18", "r1")] });
    await press("blockedNight Stream 18 Nov repair");
    answer(500, { error: "Failed to unblock dates" });
    await press("unblock");
    expect(button("blockedNight Stream 18 Nov repair")).toBeTruthy();
  });
});

// Seven nights in every house would be a long way to Tab.
describe("CalendarPage: keyboard", () => {
  it("has one Tab stop per house, arrows along its nights in date order, and Escape to let go", async () => {
    await open({ stays: [stay("b1", { check_in: "2026-11-18", check_out: "2026-11-20" })] });
    const row = house("Stream")!;
    const stops = [...row.querySelectorAll<HTMLButtonElement>("button")];
    expect(stops.map((b) => b.getAttribute("aria-label")).slice(0, 3)).toEqual(["freeNight Stream 17 Nov", "Nok Dee Stream 18–20 Nov statusConfirmed", "freeNight Stream 20 Nov"]);
    expect(stops.filter((b) => b.tabIndex === 0)).toEqual([stops[0]]);

    stops[0].focus();
    const key = (name: string) => act(async () => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true })));
    await key("ArrowRight");
    expect(document.activeElement).toBe(stops[1]);
    await act(async () => stops[1].click());
    expect(row.querySelectorAll('[tabindex="0"]')).toHaveLength(1);
    expect(stops[1].tabIndex).toBe(0);
    await key("Escape");
    expect(container.querySelector("section")).toBeNull();
    expect(document.activeElement).toBe(stops[1]);
  });
});

describe("CalendarPage: the month", () => {
  it("counts a cart once and leaves out what is not confirmed, then goes to the day tapped", async () => {
    await open({
      stays: [
        stay("b1", { group_id: "g1", total_price: 3000 }),
        stay("b2", { group_id: "g1", room_id: "r2", total_price: 1800 }),
        stay("b3", { room_id: "r2", status: "pending", total_price: 900, check_in: "2026-11-25", check_out: "2026-11-26" }),
      ],
    });
    await press("17–23 Nov 2026 chooseDate");
    await act(async () => {});
    const panel = document.querySelector('[role=dialog][aria-label="chooseDate"]')!;
    expect(panel.textContent).toContain("monthConfirmed 1฿4,800");
    await act(async () => [...panel.querySelectorAll("button")].find((b) => b.textContent?.startsWith("25"))!.click());
    expect(button("25 Nov–1 Dec 2026 chooseDate")).toBeTruthy();
    expect(button("today")).toBeTruthy();
  });
});
