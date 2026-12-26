// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseMock, type SupabaseMock } from "../../../../test/helpers/supabase";

const h = vi.hoisted(() => ({ createClient: vi.fn(), completeStay: vi.fn(), toastSuccess: vi.fn(), fetch: vi.fn() }));

// Keys and their values stand in for the copy: this tests what is shown, not its wording.
vi.mock("next-intl", () => ({
  useTranslations: () => {
    const t = (key: string, values?: object) => (values ? `${key} ${Object.values(values).join(" ")}` : key);
    return Object.assign(t, { rich: (key: string, { b, ...values }: { b: (chunks: string) => ReactNode }) => b(t(key, values)) });
  },
  useLocale: () => "en",
}));
vi.mock("@/lib/supabase/client", () => ({ createClient: h.createClient }));
vi.mock("@/lib/complete-stay", () => ({ completeStay: h.completeStay }));
vi.mock("sonner", () => ({ toast: { success: h.toastSuccess } }));

import CheckinsPage from "./page";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const row = (id: string, over: Record<string, unknown> = {}) => ({
  id, homestay_id: "hs-1", group_id: null, room_id: "r1", guest_name: "Nok Suwan", guest_phone: "0898765432",
  check_in: "2026-11-15", check_out: "2026-11-17", num_guests: 2, total_price: 3000, amount_paid: 1000, status: "confirmed",
  checked_in_at: null, checked_out_at: null, booking_source: "guest", easyslip_verified: true, payment_slip_hash: "x", payment_slip_url: null,
  selected_options: null, notes: null, ...over,
});
const leaving = (id: string, over: Record<string, unknown> = {}) =>
  row(id, { guest_name: "Ploy Leaving", guest_phone: "0811111111", check_in: "2026-11-13", check_out: "2026-11-15", amount_paid: 3000, checked_in_at: "2026-11-13T08:00:00Z", ...over });
/** One guest, two houses. */
const cart = (over: Record<string, unknown> = {}) => [row("b1", { group_id: "g1", ...over }), row("b2", { group_id: "g1", room_id: "r2", total_price: 1500, amount_paid: 500, ...over })];

let container: HTMLDivElement;
let root: Root;
let client: SupabaseMock;

async function open(bookings: unknown[], images: string[] = []) {
  client = createSupabaseMock({
    user: { id: "user-1" },
    tables: {
      hosts: { data: { id: "host-1", name: "Suan Doi" } },
      homestays: { data: [{ id: "hs-1" }] },
      bookings: { data: bookings },
      rooms: { data: [{ id: "r1", name: "Stream" }, { id: "r2", name: "Bamboo" }] },
      booking_attachments: { data: images.map((booking_id) => ({ booking_id })) },
    },
  });
  h.createClient.mockReturnValue(client);
  await act(async () => root.render(createElement(CheckinsPage)));
  await act(async () => {});
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  // 00:30 on the 15th in Bangkok, still the 14th in UTC.
  vi.setSystemTime(new Date("2026-11-14T17:30:00Z"));
  vi.stubGlobal("fetch", h.fetch);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.location.hash = "";
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

const button = (name: string) => [...document.querySelectorAll<HTMLElement>("button, a")].find((b) => (b.getAttribute("aria-label") ?? b.textContent ?? "").trim() === name);
const press = async (name: string) => {
  const found = button(name);
  if (!found) throw new Error(`no button "${name}"`);
  await act(async () => found.click());
};
const list = (id: "checkins" | "checkouts") => container.querySelector(`#${id}`)!;
const entries = (id: "checkins" | "checkouts") => [...list(id).querySelectorAll("ul.divide-y > li")];
const dialog = () => document.querySelector("[role=dialog]");
const answer = (status: number, body: unknown) => h.fetch.mockResolvedValueOnce({ ok: status < 400, status, json: async () => body });
const sent = () => h.fetch.mock.calls.map(([url, init]) => [url, JSON.parse(init.body).booking_id]);

describe("CheckinsPage: loading", () => {
  // RLS filters the host by the session, so the host read does not wait for getUser().
  it("asks for the host without waiting for getUser()", async () => {
    client = createSupabaseMock({ user: { id: "owner-1" } });
    client.auth.getUser.mockReturnValue(new Promise(() => {}));
    h.createClient.mockReturnValue(client);
    await act(async () => root.render(createElement(CheckinsPage)));
    expect(client.from).toHaveBeenCalledWith("hosts");
  });

  it("reads Bangkok's today, and keeps who has already left", async () => {
    await open([]);
    const read = client.builderFor("bookings");
    expect(read.or).toHaveBeenCalledWith("check_in.eq.2026-11-15,check_out.eq.2026-11-15");
    expect(read.in).toHaveBeenCalledWith("status", ["confirmed", "completed"]);
    expect(container.textContent).toContain("Sunday, 15 November");
  });

  it("says when nobody comes or leaves", async () => {
    await open([]);
    expect(list("checkins").textContent).toContain("noCheckins");
    expect(list("checkouts").textContent).toContain("noCheckouts");
    expect(button("nextDays")?.getAttribute("href")).toBe("/dashboard/calendar");
  });

  it("shows the error page, not an empty day, when the bookings cannot be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    client = createSupabaseMock({
      user: { id: "user-1" },
      tables: { hosts: { data: { id: "host-1", name: null } }, homestays: { data: [{ id: "hs-1" }] }, bookings: { error: { message: "down" } } },
    });
    h.createClient.mockReturnValue(client);
    await act(async () => root.render(createElement(CheckinsPage)));
    await act(async () => {});
    expect(container.querySelector("[role=alert]")).toBeTruthy();
    expect(container.textContent).not.toContain("noCheckins");
  });

  // Phones show one list at a time; the overview's check-outs land on #checkouts.
  it("opens on the check-outs from the overview's link", async () => {
    window.location.hash = "#checkouts";
    await open([leaving("b9")]);
    expect(list("checkouts").className).not.toContain("hidden");
    expect(list("checkins").className).toContain("max-xl:hidden");
  });
});

describe("CheckinsPage: a guest", () => {
  it("shows houses booked together once, with their people, balance, extras, note and chat images", async () => {
    await open(cart({ notes: "Arrives at 8 pm", selected_options: [{ name: "Extra bed", price: 300 }] }), ["b1", "b2", "b2"]);
    expect(entries("checkins")).toHaveLength(1);
    const text = entries("checkins")[0].textContent!;
    expect(text).toContain("Bamboo, Stream · peopleCount 4 · stayUntil 2 Tue 17 Nov");
    expect(text).toContain("owes ฿3,000 ฿4,500");
    expect(text).toContain("Bamboo: Extra bed");
    expect(text).toContain("Stream: Extra bed");
    expect(text.match(/Arrives at 8 pm/g)).toHaveLength(1);
    expect(text).toContain("chatImages 3");
    expect(button("call Nok Suwan 0898765432")?.getAttribute("href")).toBe("tel:0898765432");
    expect(button("openBooking Nok Suwan")?.getAttribute("href")).toBe("/dashboard/bookings?booking=b2");
  });

  it("does not let one house's overpayment hide what another owes", async () => {
    await open([row("b1", { group_id: "g1", total_price: 1000, amount_paid: 1500 }), row("b2", { group_id: "g1", total_price: 1000, amount_paid: 700 })]);
    expect(entries("checkins")[0].textContent).toContain("owes ฿300 ฿2,000");
  });

  it("puts who still waits first, and counts who is in", async () => {
    await open([row("b1", { guest_name: "Anan", checked_in_at: "2026-11-15T07:10:00Z" }), row("b2", { guest_name: "Boon" })]);
    expect(entries("checkins").map((e) => e.querySelector("h3 a")!.textContent)).toEqual(["Boon", "Anan"]);
    expect(entries("checkins")[1].textContent).toContain("checkedInAt 14:10");
    expect(list("checkins").textContent).toContain("arrivedCount 1 2");
  });
});

describe("CheckinsPage: checking in", () => {
  it("checks in every house of the guest at once", async () => {
    await open(cart());
    answer(200, { checked_in_at: "2026-11-15T08:20:00Z" });
    answer(200, { checked_in_at: "2026-11-15T08:20:01Z" });
    await press("checkInGuest Nok Suwan");
    expect(sent()).toEqual([["/api/bookings/host-checkin", "b2"], ["/api/bookings/host-checkin", "b1"]]);
    expect(entries("checkins")[0].textContent).toContain("checkedInAt 15:20");
    expect(list("checkins").textContent).toContain("allArrived 1 1");
    expect(document.activeElement?.id).toBe("in-g1-done");
  });

  it("keeps the house that went through, says why the other did not, and sends only that one again", async () => {
    await open(cart());
    answer(200, { checked_in_at: "2026-11-15T08:20:00Z" });
    answer(403, { error: "HOST_BLOCKED" });
    await press("checkInGuest Nok Suwan");
    expect(entries("checkins")[0].querySelector("[role=alert]")?.textContent).toBe("blocked");
    expect(entries("checkins")[0].textContent).toContain("someCheckedIn Bamboo");
    expect(h.toastSuccess).not.toHaveBeenCalled();
    answer(200, { checked_in_at: "2026-11-15T08:21:00Z" });
    await press("checkInGuest Nok Suwan");
    expect(sent().at(-1)).toEqual(["/api/bookings/host-checkin", "b1"]);
    expect(h.fetch).toHaveBeenCalledTimes(3);
    expect(entries("checkins")[0].querySelector("[role=alert]")).toBeNull();
  });

  it("takes a guest who checked in by themselves as checked in", async () => {
    await open([row("b1")]);
    answer(409, { error: "ALREADY_CHECKED_IN", checked_in_at: "2026-11-15T07:00:00Z" });
    await press("checkInGuest Nok Suwan");
    expect(entries("checkins")[0].textContent).toContain("checkedInAt 14:00");
  });

  it("offers the check-in again when the network fails", async () => {
    await open([row("b1")]);
    h.fetch.mockRejectedValueOnce(new Error("offline"));
    await press("checkInGuest Nok Suwan");
    expect(entries("checkins")[0].querySelector("[role=alert]")?.textContent).toBe("checkInError");
    expect((button("checkInGuest Nok Suwan") as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("CheckinsPage: taking cash", () => {
  it("offers it only where something is owed", async () => {
    await open([row("b1", { amount_paid: 3000 }), leaving("b2")]);
    expect(button("cashGuest Nok Suwan")).toBeUndefined();
    expect(button("cashGuest Ploy Leaving")).toBeUndefined();
  });

  it("asks once more before recording, because the record has no undo", async () => {
    await open([row("b1")]);
    await press("cashGuest Nok Suwan");
    expect(dialog()?.textContent).toContain("cashTitle ฿2,000");
    expect(dialog()?.textContent).toContain("cashNoUndo");
    await press("goBack");
    expect(dialog()).toBeNull();
    expect(h.fetch).not.toHaveBeenCalled();
    expect(button("cashGuest Nok Suwan")).toBeTruthy();
  });

  it("records it for each house that owes, then shows the guest paid in full", async () => {
    await open([...cart(), row("b3", { group_id: "g1", total_price: 800, amount_paid: 800 })]);
    await press("cashGuest Nok Suwan");
    answer(200, { amount_paid: 1500 });
    answer(200, { amount_paid: 3000 });
    await press("cashGo");
    expect(sent()).toEqual([["/api/bookings/host-cash-balance", "b2"], ["/api/bookings/host-cash-balance", "b1"]]);
    expect(entries("checkins")[0].textContent).toContain("paidInFull ฿5,300");
    expect(button("cashGuest Nok Suwan")).toBeUndefined();
    expect(document.activeElement?.id).toBe("in-g1-go");
  });

  it("keeps the question open with the reason, and the balance, when the server refuses", async () => {
    await open([row("b1")]);
    await press("cashGuest Nok Suwan");
    answer(403, { error: "Forbidden" });
    await press("cashGo");
    // hostErrors.forbidden, never the route's English.
    expect(dialog()?.querySelector("[role=alert]")?.textContent).toBe("forbidden");
    expect(entries("checkins")[0].textContent).toContain("owes ฿2,000 ฿3,000");
    expect(h.toastSuccess).not.toHaveBeenCalled();
  });

  // It used to be offered on the arrival day only: a guest who paid when leaving could not be recorded.
  it("is offered to a guest who leaves today and still owes", async () => {
    await open([leaving("b9", { amount_paid: 1000 })]);
    await press("cashGuest Ploy Leaving");
    answer(200, { amount_paid: 3000 });
    await press("cashGo");
    expect(sent()).toEqual([["/api/bookings/host-cash-balance", "b9"]]);
    expect(entries("checkouts")[0].textContent).toContain("paidInFull ฿3,000");
  });

  it("is not offered once the stay is completed: the server takes no more cash for it", async () => {
    await open([leaving("b9", { amount_paid: 1000, status: "completed" })]);
    expect(entries("checkouts")[0].textContent).toContain("owes ฿2,000 ฿3,000");
    expect(button("cashGuest Ploy Leaving")).toBeUndefined();
  });
});

describe("CheckinsPage: checking out", () => {
  it("asks first, then completes every house and keeps the guest in the list", async () => {
    await open([leaving("b8", { group_id: "g2" }), leaving("b9", { group_id: "g2", room_id: "r2" })]);
    await press("checkOutGuest Ploy Leaving");
    expect(dialog()?.textContent).toContain("checkOutDesc");
    expect(h.completeStay).not.toHaveBeenCalled();
    h.completeStay.mockResolvedValue(true);
    await press("checkOut");
    expect(h.completeStay.mock.calls[0][0].map((b: { id: string }) => b.id)).toEqual(["b9", "b8"]);
    expect(h.completeStay.mock.calls[0][1]).toBe("Suan Doi");
    expect(entries("checkouts")[0].textContent).toContain("checkedOut");
    expect(list("checkouts").textContent).toContain("allLeft 1 1");
  });

  it("warns that cash can no longer be recorded when the guest still owes", async () => {
    await open([leaving("b9", { amount_paid: 1000 })]);
    await press("checkOutGuest Ploy Leaving");
    expect(dialog()?.textContent).toContain("owesTitle ฿2,000");
    expect(dialog()?.textContent).toContain("owesDesc");
  });

  it("keeps the guest as staying when the save fails", async () => {
    await open([leaving("b9")]);
    await press("checkOutGuest Ploy Leaving");
    h.completeStay.mockResolvedValue(false);
    await press("checkOut");
    expect(dialog()?.querySelector("[role=alert]")?.textContent).toBe("checkOutError");
    expect(list("checkouts").textContent).toContain("leftCount 0 1");
  });

  it("shows when a guest checked themselves out", async () => {
    await open([leaving("b9", { status: "completed", checked_out_at: "2026-11-15T03:45:00Z" })]);
    expect(entries("checkouts")[0].textContent).toContain("checkedOutAt 10:45");
    expect(button("checkOutGuest Ploy Leaving")).toBeUndefined();
  });
});
