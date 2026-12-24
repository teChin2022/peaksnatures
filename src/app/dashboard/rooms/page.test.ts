// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseMock, type QueryResponse } from "../../../../test/helpers/supabase";

const h = vi.hoisted(() => ({ createClient: vi.fn(), refreshGuestPages: vi.fn() }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key, useLocale: () => "th" }));
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/rooms", useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/lib/supabase/client", () => ({ createClient: h.createClient }));
vi.mock("@/lib/history-log-client", () => ({ logClientEvent: vi.fn() }));
vi.mock("@/lib/refresh-guest-pages", () => ({ refreshGuestPages: h.refreshGuestPages }));

import Page from "./page";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

async function render(tables: Record<string, QueryResponse | QueryResponse[]>) {
  h.createClient.mockReturnValue(createSupabaseMock({ user: { id: "owner-1" }, tables: { hosts: { data: { id: "host-1", name: "Doi" } }, ...tables } }));
  await act(async () => root.render(createElement(Page)));
  await act(async () => {});
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

// A failed load used to show "no houses yet, add your first one".
describe("RoomsPage: when loading fails", () => {
  it("says the page did not load, not that there are no houses", async () => {
    await render({ homestays: { data: { id: "hs-1" } }, rooms: { error: { message: "boom" } } });
    expect(container.querySelector("[role=alert]")).not.toBeNull();
    expect(container.textContent).not.toContain("noRooms");
  });

  it("still shows the empty state when there really are no houses", async () => {
    await render({ homestays: { data: { id: "hs-1" } }, rooms: { data: [] } });
    expect(container.querySelector("[role=alert]")).toBeNull();
  });
});

// Prices are written from the browser, so the page asks the server to clear the guests' cached copy.
describe("RoomsPage: guests see a change at once", () => {
  const house = { id: "room-1", homestay_id: "hs-1", name: "Baan", price_per_night: 1500, max_guests: 2, quantity: 1, images: [], is_active: true };
  const season = { id: "season-1", room_id: "room-1", name: "High", start_date: "2026-12-01", end_date: "2026-12-31", price_per_night: 2500 };
  const list = { data: [{ ...house, room_seasonal_prices: [season], room_special_prices: [], room_options: [], room_guest_pricing: [] }] };
  const click = async (find: () => Element | null | undefined) => {
    const el = find();
    if (!el) throw new Error("control not found");
    await act(async () => (el as HTMLElement).click());
    await act(async () => {});
  };
  const labelled = (label: string) => () => document.querySelector(`[aria-label="${label}"]`);
  const button = (text: string) => () => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === text);

  it("after a house's price is saved", async () => {
    await render({ homestays: { data: { id: "hs-1" } }, rooms: [list, {}, list] });
    expect(h.refreshGuestPages).not.toHaveBeenCalled(); // only a change clears the cache, not a visit
    await click(labelled("edit Baan"));
    await click(button("saveRoom"));
    expect(h.refreshGuestPages).toHaveBeenCalledTimes(1);
  });

  it("not when the save fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await render({ homestays: { data: { id: "hs-1" } }, rooms: [list, { error: { message: "boom" } }] });
    await click(labelled("edit Baan"));
    await click(button("saveRoom"));
    expect(h.refreshGuestPages).not.toHaveBeenCalled();
  });

  it("after a season price is deleted", async () => {
    await render({ homestays: { data: { id: "hs-1" } }, rooms: list, room_seasonal_prices: {} });
    await click(labelled("edit Baan"));
    await click(labelled("delete High"));
    await click(button("delete"));
    expect(h.refreshGuestPages).toHaveBeenCalledTimes(1);
  });

  // The cheapest open house sets the "from" price.
  it("after a house is closed for booking", async () => {
    await render({ homestays: { data: { id: "hs-1" } }, rooms: [list, {}] });
    await click(labelled("openForBooking: Baan"));
    expect(h.refreshGuestPages).toHaveBeenCalledTimes(1);
  });
});

// RLS filters the host by the session, so the host read does not wait for getUser().
describe("Page: loading", () => {
  it("asks for the host without waiting for getUser()", async () => {
    const client = createSupabaseMock({ user: { id: "owner-1" } });
    client.auth.getUser.mockReturnValue(new Promise(() => {}));
    h.createClient.mockReturnValue(client);
    await act(async () => root.render(createElement(Page)));
    expect(client.from).toHaveBeenCalledWith("hosts");
  });
});
