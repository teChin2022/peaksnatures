// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GUEST_TYPES } from "../../../../test/fixtures/db";
import { createSupabaseMock, type QueryResponse } from "../../../../test/helpers/supabase";

const h = vi.hoisted(() => ({
  createClient: vi.fn(), refreshGuestPages: vi.fn(), logClientEvent: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key, useLocale: () => "th" }));
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/rooms", useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("sonner", () => ({ toast: h.toast }));
vi.mock("@/lib/supabase/client", () => ({ createClient: h.createClient }));
vi.mock("@/lib/history-log-client", () => ({ logClientEvent: h.logClientEvent }));
vi.mock("@/lib/refresh-guest-pages", () => ({ refreshGuestPages: h.refreshGuestPages }));

import Page from "./page";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

/** From lg a house's rows and the open one are side by side. */
const screenIs = (wide: boolean) => vi.stubGlobal("matchMedia", () => ({ matches: wide, addEventListener() {}, removeEventListener() {} }));

async function render(tables: Record<string, QueryResponse | QueryResponse[]>) {
  const client = createSupabaseMock({ user: { id: "owner-1" }, tables: { hosts: { data: { id: "host-1", name: "Doi" } }, homestays: { data: { id: "hs-1" } }, ...tables } });
  h.createClient.mockReturnValue(client);
  await act(async () => root.render(createElement(Page)));
  await act(async () => {});
  return client;
}

const season = { id: "high", room_id: "a", name: "High", start_date: "2026-12-01", end_date: "2026-12-31", price_per_night: 2500 };
const option = (id: string, room_id: string, name: string) => ({ id, room_id, name, price: 100, pricing_type: "per_night", is_active: true, sort_order: 0 });
const house = (id: string, more = {}) => ({
  id, homestay_id: "hs-1", name: `Baan ${id}`, description: null, price_per_night: 1500, max_guests: 2, quantity: 1, images: ["1.jpg"], is_active: true,
  room_seasonal_prices: [], room_special_prices: [], room_options: [], room_guest_pricing: [], ...more,
});
const HOUSES = { data: [house("a", { room_seasonal_prices: [season], room_options: [option("tea", "a", "Tea")] }), house("b", { room_options: [option("old", "b", "Old")] })] };

/** Dialogs are drawn outside the page, so everything is looked up in the whole document. */
const el = (id: string) => document.getElementById(id) as HTMLInputElement;
const click = async (target: Element | null | undefined, what: string) => {
  if (!target) throw new Error(`no "${what}"`);
  await act(async () => (target as HTMLElement).click());
  await act(async () => {});
};
const open = (id: string) => click(el(id), id);
const press = (name: string) =>
  click([...document.querySelectorAll("button")].findLast((b) => b.textContent?.trim() === name || b.getAttribute("aria-label") === name), name);
const type = (id: string, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el(id), value);
    el(id).dispatchEvent(new Event("input", { bubbles: true }));
  });
/** What was written, in order: the table, then the row (or the ids, for a delete). */
const writes = (client: Awaited<ReturnType<typeof render>>) =>
  client.calls.flatMap(({ table, builder }) =>
    (["insert", "update", "delete"] as const).flatMap((verb) =>
      (builder[verb] as ReturnType<typeof vi.fn>).mock.calls.map(([row]) => [`${verb} ${table}`, row ?? (builder.eq as ReturnType<typeof vi.fn>).mock.calls[0]?.[1] ?? (builder.in as ReturnType<typeof vi.fn>).mock.calls[0]?.[1]]),
    ),
  );

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-26T03:00:00Z") });
  vi.stubGlobal("scrollTo", vi.fn());
  screenIs(true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

// A failed load used to show "no houses yet, add your first one".
describe("RoomsPage: when loading fails", () => {
  it("says the page did not load, not that there are no houses", async () => {
    await render({ rooms: { error: { message: "boom" } } });
    expect(container.querySelector("[role=alert]")).not.toBeNull();
    expect(container.textContent).not.toContain("noRooms");
  });

  it("still shows the empty state when there really are no houses", async () => {
    await render({ rooms: { data: [] } });
    expect(container.querySelector("[role=alert]")).toBeNull();
    expect(container.textContent).toContain("noRoomsHint");
  });

  it("sends a host without a homestay to create it first", async () => {
    await render({ homestays: { data: null } });
    expect(container.textContent).toContain("noHomestay");
    expect(container.querySelector("a")?.getAttribute("href")).toBe("/dashboard/homestay");
  });
});

// RLS filters the host by the session, so the host read does not wait for getUser().
it("asks for the host without waiting for getUser()", async () => {
  const client = createSupabaseMock({ user: { id: "owner-1" } });
  client.auth.getUser.mockReturnValue(new Promise(() => {}));
  h.createClient.mockReturnValue(client);
  await act(async () => root.render(createElement(Page)));
  expect(client.from).toHaveBeenCalledWith("hosts");
});

describe("RoomsPage: the list", () => {
  it("shows the price guests see tonight, not the normal one", async () => {
    await render({ rooms: HOUSES });
    expect(el("house-a").textContent).toContain("฿2,500");
    expect(el("house-b").textContent).toContain("฿1,500");
  });

  // The cheapest open house sets the "from" price.
  it("closes a house at once, and guests see it at once", async () => {
    const client = await render({ rooms: HOUSES });
    expect(h.refreshGuestPages).not.toHaveBeenCalled(); // only a change clears the cache, not a visit
    await press("openForBooking: Baan a");
    expect(writes(client)).toEqual([["update rooms", { is_active: false, updated_by: "Doi" }]]);
    expect(h.refreshGuestPages).toHaveBeenCalledTimes(1);
    expect(h.logClientEvent).toHaveBeenCalledWith({
      homestay_id: "hs-1", entity_type: "room", entity_id: "a", event_type: "ROOM_UPDATED", data: { name: "Baan a", is_active: false },
    });
  });
});

describe("RoomsPage: a new house", () => {
  it("is created closed, and its page says so", async () => {
    const client = await render({ rooms: [{ data: [] }, { data: { id: "n" } }, { data: [house("n", { is_active: false, images: [] })] }] });
    await press("addRoom");
    await type("house-name", " Baan n ");
    await type("house-price", "1200");
    await press("createRoom");
    expect(writes(client)).toEqual([
      ["insert rooms", { homestay_id: "hs-1", name: "Baan n", price_per_night: 1200, max_guests: 2, quantity: 1, images: [], is_active: false, created_by: "Doi" }],
    ]);
    expect(el("house-heading").textContent).toBe("Baan n");
    expect(container.textContent).toContain("freshNote");
  });

  it("is not written without a price", async () => {
    const client = await render({ rooms: { data: [] } });
    await press("addRoom");
    await type("house-name", "Baan");
    await press("createRoom");
    expect(container.textContent).toContain("errorPrice");
    expect(document.activeElement?.id).toBe("house-price");
    expect(writes(client)).toEqual([]);
  });
});

describe("RoomsPage: saving one row", () => {
  it("writes that row's columns only, then has guests see it at once", async () => {
    const client = await render({ rooms: HOUSES });
    await open("house-a");
    await open("row-base-new");
    await type("house-price", "1600");
    await press("save");
    expect(writes(client)).toEqual([["update rooms", { price_per_night: 1600, updated_by: "Doi" }]]);
    expect(h.refreshGuestPages).toHaveBeenCalledTimes(1);
    expect(h.toast.success).toHaveBeenCalledWith("saved");
  });

  it("keeps what was typed when the save fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await render({ rooms: [HOUSES, { error: { message: "boom" } }] });
    await open("house-a");
    await open("row-base-new");
    await type("house-price", "1600");
    await press("save");
    expect(h.toast.error).toHaveBeenCalledWith("errorSave");
    expect(el("house-price").value).toBe("1600");
    expect(h.refreshGuestPages).not.toHaveBeenCalled();
  });

  it("puts a new service after the last one", async () => {
    const client = await render({ rooms: HOUSES, room_options: { data: { id: "bbq" } } });
    await open("house-a");
    await open("row-option-new");
    await type("house-name", "BBQ");
    await type("house-price", "0");
    await press("save");
    expect(writes(client)).toEqual([["insert room_options", { name: "BBQ", price: 0, pricing_type: "per_night", sort_order: 1, room_id: "a", created_by: "Doi" }]]);
  });

  it("logs a season under the names the admin's log already uses", async () => {
    await render({ rooms: HOUSES });
    await open("house-a");
    await open("row-season-high");
    await type("house-price", "2600");
    await press("save");
    expect(h.logClientEvent).toHaveBeenCalledWith({
      homestay_id: "hs-1", entity_type: "room", entity_id: "a", event_type: "PRICE_UPDATED",
      data: { section: "season", season_id: "high", name: "High", start_date: "2026-12-01", end_date: "2026-12-31", price_per_night: 2600, old_price_per_night: 2500 },
    });
  });

  it("logs the price a house had before, and which part of it changed", async () => {
    await render({ rooms: HOUSES });
    await open("house-a");
    await open("row-base-new");
    await type("house-price", "1600");
    await press("save");
    expect(h.logClientEvent.mock.calls.map(([e]) => [e.event_type, e.data])).toEqual([
      ["ROOM_UPDATED", { name: "Baan a", price_per_night: 1600, section: "base", old_price_per_night: 1500 }],
    ]);
  });

  it("logs a new service", async () => {
    await render({ rooms: HOUSES, room_options: { data: { id: "bbq" } } });
    await open("house-a");
    await open("row-option-new");
    await type("house-name", "BBQ");
    await type("house-price", "300");
    await press("save");
    expect(h.logClientEvent.mock.calls.map(([e]) => [e.event_type, e.data])).toEqual([
      ["PRICE_UPDATED", { section: "option", action: "created", name: "BBQ", price: 300, pricing_type: "per_night" }],
    ]);
  });

  it("logs a deleted season as it was, and nothing when the delete fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await render({ rooms: HOUSES, room_seasonal_prices: [{ error: { message: "boom" } }, {}] });
    await open("house-a");
    await open("row-season-high");
    await press("deleteItem");
    await press("delete");
    expect(h.logClientEvent).not.toHaveBeenCalled();
    await press("deleteItem");
    await press("delete");
    expect(h.logClientEvent.mock.calls.map(([e]) => [e.event_type, e.data])).toEqual([
      ["PRICE_UPDATED", { section: "season", action: "deleted", name: "High", start_date: "2026-12-01", end_date: "2026-12-31", price_per_night: 2500 }],
    ]);
  });
});

describe("RoomsPage: adults and children apart", () => {
  const group = { id: "g", room_id: "a", adults: 3, children: 0, detail: "bed", surcharge: 300, is_active: true, sort_order: 0 };
  const off = { guest_types_enabled: false, included_guests: null, adult_max: null, adult_extra_price: null, child_max: null, child_max_age: null, child_extra_price: null, infant_max: null, infant_max_age: null, infant_extra_price: null };
  const one = (more = {}) => ({ data: [house("a", { ...off, max_guests: 4, room_guest_pricing: [group], ...more })] });
  const row = () => el("row-counters-new").textContent;

  it("is off until the host turns it on, prices it and saves", async () => {
    const client = await render({ rooms: [one(), {}, one(GUEST_TYPES)] });
    await open("house-a");
    expect(row()).toContain("countersOff");
    expect(el("row-tier-g").textContent).toContain("bed");
    await open("row-counters-new");
    expect(document.body.textContent).toContain("seenAdd");
    expect(el("house-guests")).toBeNull();

    await open("house-counted");
    expect(document.body.textContent).toContain("groupsKept");
    await press("save");
    expect(writes(client)).toEqual([]); // the extra prices are still missing
    expect(document.activeElement?.id).toBe("house-adultPrice");
    expect(el("house-adultPrice").getAttribute("aria-describedby")).toBe("house-adultPrice-note");
    expect(el("house-adultPrice-note").textContent).toBe("errorExtraPrice");

    await type("house-adultPrice", "300");
    await type("house-childPrice", "0");
    await press("save");
    expect(writes(client)).toEqual([["update rooms", {
      guest_types_enabled: true, max_guests: 4, included_guests: 2, adult_max: 4, adult_extra_price: 300,
      child_max: 3, child_max_age: 12, child_extra_price: 0, infant_max: null, infant_max_age: null, infant_extra_price: null, updated_by: "Doi",
    }]]);
    expect(h.refreshGuestPages).toHaveBeenCalledTimes(1);
    expect(h.logClientEvent).toHaveBeenCalledWith(expect.objectContaining({ event_type: "ROOM_UPDATED", data: { name: "Baan a", price_per_night: 1500, section: "counters" } }));
    // The groups stay, marked as hidden, and no new one can be added.
    expect(row()).toContain("countersOn");
    expect(el("row-tier-g").textContent).toContain("groupKept");
    expect(el("row-tier-new")).toBeNull();
  });

  it("switching off keeps the numbers and brings the groups back", async () => {
    const client = await render({ rooms: [one(GUEST_TYPES), {}, one({ ...GUEST_TYPES, guest_types_enabled: false })] });
    await open("house-a");
    await open("row-counters-new");
    await open("house-counted");
    await press("save");
    expect(writes(client)).toEqual([["update rooms", { guest_types_enabled: false, updated_by: "Doi" }]]);
    expect(row()).toContain("countersOff");
    expect(el("row-tier-new")).not.toBeNull();
  });

  it("asks for an extra price only when the house's price does not cover everyone", async () => {
    await render({ rooms: one(GUEST_TYPES) });
    await open("house-a");
    await open("row-counters-new");
    expect(el("house-infantPrice").value).toBe("0");
    await type("house-included", "6");
    expect(el("house-infantPrice")).toBeNull();
    expect(document.body.textContent).toContain("allIncluded");
  });
});

describe("RoomsPage: the order of a list", () => {
  const group = (id: string, adults: number, surcharge: number, sort_order: number) => ({ id, room_id: "a", adults, children: 0, detail: null, surcharge, is_active: true, sort_order });
  const GROUPS = [group("two", 2, 0, 0), group("three", 3, 300, 1), group("four", 4, 600, 2)];
  const rooms = (more: object = {}, groups = GROUPS) => ({ data: [house("a", { max_guests: 4, guest_types_enabled: false, room_guest_pricing: groups, ...more })] });
  const shown = () => [...document.querySelectorAll("[id^=row-tier-]:not(#row-tier-new)")].map((row) => row.id.replace("row-tier-", ""));
  const arrow = (name: string) => [...document.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === name)!;
  /** Which group was given which place, in the order it was written. */
  const places = (client: Awaited<ReturnType<typeof render>>) =>
    client.calls.filter(({ table }) => table === "room_guest_pricing").map(({ builder }) => [
      (builder.eq as ReturnType<typeof vi.fn>).mock.calls[0][1], (builder.update as ReturnType<typeof vi.fn>).mock.calls[0][0],
    ]);

  it("moves a group up at once, writes only the two that changed place, and guests see it at once", async () => {
    const client = await render({ rooms: rooms() });
    await open("house-a");
    arrow("moveUp: ผู้ใหญ่ 4").focus();
    await press("moveUp: ผู้ใหญ่ 4");
    expect(shown()).toEqual(["two", "four", "three"]);
    expect(document.activeElement).toBe(arrow("moveUp: ผู้ใหญ่ 4")); // ready to move it again
    expect(document.querySelector("[role=status]")?.textContent).toBe("movedTo");
    expect(places(client)).toEqual([["four", { sort_order: 1, updated_by: "Doi" }], ["three", { sort_order: 2, updated_by: "Doi" }]]);
    expect(h.refreshGuestPages).toHaveBeenCalledTimes(1);
    expect(h.logClientEvent).toHaveBeenCalledWith({ homestay_id: "hs-1", entity_type: "room", entity_id: "a", event_type: "ROOM_UPDATED", data: { name: "Baan a", section: "tiers" } });
  });

  it.each([
    ["special", "room_special_prices", "specials"],
    ["option", "room_options", "options"],
  ])("moves a %s the same way, in its own table", async (kind, table, section) => {
    const item = (id: string, sort_order: number) => ({ ...option(id, "a", id), rule_type: "weekday", weekdays: [6], dates: [], start_date: null, end_date: null, surcharge: 100, sort_order });
    const client = await render({ rooms: { data: [house("a", { room_guest_pricing: GROUPS, [table]: [item("first", 0), item("second", 1)] })] } });
    await open("house-a");
    await press("moveDown: first");
    expect([...document.querySelectorAll(`[id^=row-${kind}-]`)].map((row) => row.id)).toEqual([`row-${kind}-second`, `row-${kind}-first`, `row-${kind}-new`]);
    expect(writes(client)).toEqual([[`update ${table}`, { sort_order: 0, updated_by: "Doi" }], [`update ${table}`, { sort_order: 1, updated_by: "Doi" }]]);
    expect(h.logClientEvent).toHaveBeenCalledWith(expect.objectContaining({ event_type: "ROOM_UPDATED", data: { name: "Baan a", section } }));
    expect(shown()).toEqual(["two", "three", "four"]); // the other lists stay as they were
  });

  it("offers no arrows for seasons: they go by their dates", async () => {
    await render({ rooms: { data: [house("a", { room_seasonal_prices: [season, { ...season, id: "next", name: "Next", start_date: "2027-01-01", end_date: "2027-01-31" }] })] } });
    await open("house-a");
    expect(document.querySelectorAll("[id^=row-season-]")).toHaveLength(3);
    expect(document.querySelector("[aria-label^=moveUp]")).toBeNull();
  });

  it("stops at both ends", async () => {
    const client = await render({ rooms: rooms() });
    await open("house-a");
    expect(arrow("moveUp: ผู้ใหญ่ 2").getAttribute("aria-disabled")).toBe("true");
    await press("moveUp: ผู้ใหญ่ 2");
    await press("moveDown: ผู้ใหญ่ 4");
    expect(shown()).toEqual(["two", "three", "four"]);
    expect(writes(client)).toEqual([]);
  });

  it("keeps a second tap made while the first is still saving, and writes it after", async () => {
    const client = await render({ rooms: rooms() });
    await open("house-a");
    let finish = () => {};
    const slow = new Promise<void>((done) => { finish = done; });
    const from = client.from.getMockImplementation() as (table: string) => Record<"then", unknown>;
    client.from.mockImplementation((table: string) => {
      const builder = from(table);
      builder.then = (done: (v: unknown) => unknown) => slow.then(() => done({ data: null, error: null }));
      return builder;
    });
    await press("moveUp: ผู้ใหญ่ 4");
    await press("moveUp: ผู้ใหญ่ 4");
    expect(shown()).toEqual(["four", "two", "three"]);
    expect(places(client).map(([id]) => id)).toEqual(["four", "three"]); // the second tap waits
    await act(async () => finish());
    expect(places(client).slice(2).map(([id, row]) => [id, (row as { sort_order: number }).sort_order])).toEqual([["four", 0], ["two", 1]]);
    expect(h.logClientEvent).toHaveBeenCalledTimes(1);
  });

  it("says so when it was not saved, and shows the order that is stored", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await render({ rooms: rooms(), room_guest_pricing: { error: { message: "boom" } } });
    await open("house-a");
    await press("moveUp: ผู้ใหญ่ 4");
    expect(h.toast.error).toHaveBeenCalledWith("errorSave");
    expect(shown()).toEqual(["two", "three", "four"]);
    expect(h.logClientEvent).not.toHaveBeenCalled();
  });

  it("keeps what is being typed in the form beside it", async () => {
    await render({ rooms: rooms() });
    await open("house-a");
    await open("row-base-new");
    await type("house-price", "1600");
    await press("moveUp: ผู้ใหญ่ 4");
    expect(document.querySelector("[role=dialog]")).toBeNull();
    expect(el("house-price").value).toBe("1600");
  });

  it("offers no arrows for a single group, or while guests do not see the groups", async () => {
    await render({ rooms: rooms({}, [GROUPS[0]]) });
    await open("house-a");
    expect(document.querySelector("[aria-label^=moveUp]")).toBeNull();
    await act(async () => root.unmount());
    root = createRoot(container);
    await render({ rooms: rooms({ ...GUEST_TYPES }) });
    await open("house-a");
    expect(shown()).toHaveLength(3);
    expect(document.querySelector("[aria-label^=moveUp]")).toBeNull();
  });

  it("writes moves in two lists made close together to their own tables, and logs both", async () => {
    const client = await render({ rooms: rooms({ room_options: [option("tea", "a", "Tea"), { ...option("bbq", "a", "BBQ"), sort_order: 1 }] }) });
    await open("house-a");
    let finish = () => {};
    const slow = new Promise<void>((done) => { finish = done; });
    const from = client.from.getMockImplementation() as (table: string) => Record<"then", unknown>;
    client.from.mockImplementation((table: string) => {
      const builder = from(table);
      builder.then = (done: (v: unknown) => unknown) => slow.then(() => done({ data: null, error: null }));
      return builder;
    });
    await press("moveUp: ผู้ใหญ่ 4");
    await press("moveUp: BBQ");
    await act(async () => finish());
    expect(writes(client).map(([what]) => what)).toEqual(["update room_guest_pricing", "update room_guest_pricing", "update room_options", "update room_options"]);
    expect(h.logClientEvent.mock.calls.map(([event]) => event.data.section)).toEqual(["tiers", "options"]);
  });
});

describe("RoomsPage: unsaved edits", () => {
  it("asks before another row drops them, and staying keeps them", async () => {
    await render({ rooms: HOUSES });
    await open("house-a");
    await open("row-base-new");
    await type("house-price", "1600");
    await open("row-basic-new");
    expect(document.querySelector("[role=dialog]")?.textContent).toContain("leaveTitle");
    await press("leaveStay");
    expect(el("house-price").value).toBe("1600");
    await open("row-basic-new");
    await press("leaveConfirm");
    expect(el("house-name").value).toBe("Baan a");
    await open("row-base-new");
    expect(el("house-price").value).toBe("1500");
  });

  it("on a phone, Back closes the row, then the house", async () => {
    screenIs(false);
    await render({ rooms: HOUSES });
    await open("house-a");
    await open("row-base-new");
    expect(document.activeElement?.id).toBe("edit-heading");
    const back = () => act(async () => { window.dispatchEvent(new PopStateEvent("popstate")); });
    await back();
    expect(document.activeElement?.id).toBe("row-base-new");
    await back();
    expect(document.activeElement?.id).toBe("house-a");
  });
});

describe("RoomsPage: deleting", () => {
  it("deletes one price after asking", async () => {
    const client = await render({ rooms: HOUSES });
    await open("house-a");
    await open("row-season-high");
    await press("deleteItem");
    expect(writes(client)).toEqual([]);
    await press("delete");
    expect(writes(client)).toEqual([["delete room_seasonal_prices", "high"]]);
    expect(h.refreshGuestPages).toHaveBeenCalledTimes(1);
  });

  it("drops the question when Back leaves the house", async () => {
    const client = await render({ rooms: HOUSES, bookings: { count: 0 } });
    await open("house-a");
    await press("deleteHouse");
    expect(document.querySelector("[role=dialog]")).not.toBeNull();
    await act(async () => { window.dispatchEvent(new PopStateEvent("popstate")); });
    expect(el("house-a")).not.toBeNull();
    expect(document.querySelector("[role=dialog][data-state=open]")).toBeNull();
    expect(writes(client)).toEqual([]);
  });

  it("refuses a house with bookings still to come, and offers to close it instead", async () => {
    const client = await render({ rooms: HOUSES, bookings: { count: 2 } });
    await open("house-a");
    await press("deleteHouse");
    expect(document.querySelector("[role=dialog]")?.textContent).toContain("deleteBlockedDesc");
    expect(writes(client)).toEqual([]);
    await press("closeInstead");
    expect(writes(client)).toEqual([["update rooms", { is_active: false, updated_by: "Doi" }]]);
  });

  it("does not delete a house when its bookings could not be counted", async () => {
    const client = await render({ rooms: HOUSES, bookings: { error: { message: "boom" } } });
    await open("house-a");
    await press("deleteHouse");
    expect(document.querySelector("[role=dialog]")).toBeNull();
    expect(h.toast.error).toHaveBeenCalledWith("errorDelete");
    expect(writes(client)).toEqual([]);
  });

  it("deletes a house with no bookings ahead after asking", async () => {
    const client = await render({ rooms: HOUSES, bookings: { count: 0 } });
    await open("house-a");
    await press("deleteHouse");
    await press("delete");
    expect(writes(client)).toEqual([["delete rooms", "a"]]);
    // The row is gone, so the log is the only place left that knows which house it was.
    expect(h.logClientEvent).toHaveBeenCalledWith(expect.objectContaining({ event_type: "ROOM_DELETED", entity_id: "a", data: { name: "Baan a" } }));
    expect(el("house-a")).toBeNull();
    expect(el("house-b")).not.toBeNull();
  });
});

describe("RoomsPage: copying to other houses", () => {
  const tick = (label: string) => click([...document.querySelectorAll("label")].find((l) => l.textContent?.startsWith(label))?.querySelector("input"), label);

  it("writes the copies before it removes what was there", async () => {
    const client = await render({ rooms: HOUSES, room_options: [{ data: [{ id: "old" }] }, {}, {}] });
    await open("house-a");
    await press("copyToOthers");
    const go = () => [...document.querySelectorAll("button")].find((b) => b.textContent === "copyAction")!;
    expect(go().disabled).toBe(true); // nothing is ticked to begin with
    await tick("roomOptions");
    await press("copyAction");
    expect(writes(client)).toEqual([
      ["insert room_options", [{ name: "Tea", price: 100, pricing_type: "per_night", is_active: true, sort_order: 0, room_id: "b", created_by: "Doi" }]],
      ["delete room_options", ["old"]],
    ]);
    expect(h.toast.success).toHaveBeenCalledWith("copySuccess");
    expect(h.logClientEvent).toHaveBeenCalledWith(expect.objectContaining({ event_type: "ROOM_UPDATED", data: { copied_section: "options", target_room_ids: ["b"] } }));
  });

  it("removes nothing when the copies were not written", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const client = await render({ rooms: HOUSES, room_options: [{ data: [{ id: "old" }] }, { error: { message: "boom" } }] });
    await open("house-a");
    await press("copyToOthers");
    await tick("roomOptions");
    await press("copyAction");
    expect(writes(client).map(([what]) => what)).toEqual(["insert room_options"]);
    expect(h.toast.error).toHaveBeenCalledWith("copyError");
  });

  const group = { id: "g", room_id: "b", adults: 3, children: 0, detail: null, surcharge: 300, is_active: true, sort_order: 0 };
  const { max_guests, ...counted } = GUEST_TYPES;
  const COUNTED = { data: [house("a", { max_guests, ...counted }), house("b", { max_guests: 3, room_guest_pricing: [group] }), house("c", { max_guests: 8 })] };

  it("turns the counters on in the other houses, each with its own maximum, and leaves their groups alone", async () => {
    const client = await render({ rooms: COUNTED });
    await open("house-a");
    await press("copyToOthers");
    expect(document.querySelector("[role=dialog]")?.textContent).not.toContain("copyCounters");
    await tick("counters");
    expect(document.querySelector("[role=dialog]")?.textContent).toContain("copyCounters");
    await press("copyAction");
    expect(writes(client)).toEqual([
      ["update rooms", { ...counted, adult_max: 3, updated_by: "Doi" }],
      ["update rooms", { ...counted, updated_by: "Doi" }],
    ]);
    expect(client.calls.filter(({ table }) => table === "rooms").flatMap(({ builder }) => (builder.eq as ReturnType<typeof vi.fn>).mock.calls.filter(([column]) => column === "id"))).toEqual([["id", "b"], ["id", "c"]]);
    expect(h.toast.success).toHaveBeenCalledWith("copySuccess");
    expect(h.refreshGuestPages).toHaveBeenCalledTimes(1);
    expect(h.logClientEvent).toHaveBeenCalledWith(expect.objectContaining({ event_type: "ROOM_UPDATED", data: { copied_section: "counters", target_room_ids: ["b", "c"] } }));
  });

  // One house may be stored and the next refused: the page and the guests must show what is there.
  it("says so when a house did not take the counters, and reads the houses again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const client = await render({ rooms: [COUNTED, {}, { error: { message: "boom" } }, COUNTED] });
    await open("house-a");
    await press("copyToOthers");
    await tick("counters");
    await press("copyAction");
    expect(h.toast.error).toHaveBeenCalledWith("copyError");
    expect(h.toast.success).not.toHaveBeenCalled();
    expect(h.logClientEvent).not.toHaveBeenCalled();
    expect(client.calls.filter(({ table }) => table === "rooms")).toHaveLength(4);
    expect(h.refreshGuestPages).toHaveBeenCalledTimes(1);
  });
});
