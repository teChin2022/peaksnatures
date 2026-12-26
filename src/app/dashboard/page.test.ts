// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseMock } from "../../../test/helpers/supabase";

const h = vi.hoisted(() => ({ createClient: vi.fn() }));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key, useLocale: () => "th" }));
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard", useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("next/link", () => ({
  default: ({ children, href }: { children: unknown; href: string }) => createElement("a", { href }, children as never),
}));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/lib/supabase/client", () => ({ createClient: h.createClient }));
vi.mock("@/lib/history-log-client", () => ({ logClientEvent: vi.fn() }));

import DashboardHome from "./page";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PROFILE = { id: "host-1", role: "owner", hasPhone: true, hasPromptpay: true, hasPinSet: true };

let container: HTMLDivElement;
let root: Root;

async function render(opts: { profileOk?: boolean; homestay?: unknown; homestayError?: unknown; bookingsError?: unknown }) {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: opts.profileOk ?? true, json: async () => PROFILE }));
  h.createClient.mockReturnValue(
    createSupabaseMock({
      user: { id: "owner-1" },
      tables: {
        homestays: { data: opts.homestay ?? null, error: opts.homestayError ?? null },
        rooms: { data: [] },
        bookings: { data: null, error: opts.bookingsError ?? null },
      },
    }),
  );
  await act(async () => root.render(createElement(DashboardHome)));
  await act(async () => {});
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
  vi.unstubAllGlobals();
});

// Failures used to look like data: a host could read "0 needs action" while
// their slips simply had not loaded.
describe("DashboardHome: when loading fails", () => {
  it("says the page did not load, instead of showing zeros, when the profile request fails", async () => {
    await render({ profileOk: false });
    expect(container.querySelector("[role=alert]")?.textContent).toContain("title");
    expect(container.textContent).not.toContain("todayWork");
  });

  it("says the page did not load when the bookings query fails", async () => {
    await render({ homestay: { id: "hs-1", name: "Doi", slug: "doi" }, bookingsError: { message: "boom" } });
    expect(container.querySelector("[role=alert]")).not.toBeNull();
    expect(container.textContent).not.toContain("todayWork");
  });

  it("does not tell a host their homestay is missing when reading it failed", async () => {
    await render({ homestayError: { message: "boom" } });
    expect(container.querySelector("[role=alert]")).not.toBeNull();
    expect(container.textContent).not.toContain("noHomestayTitle");
  });

  it("points a host without a homestay to setting one up", async () => {
    await render({ homestay: null });
    expect(container.textContent).toContain("noHomestayTitle");
    expect([...container.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toContain("/dashboard/homestay");
  });
});

// The profile route checks the session itself, so it does not wait for getUser().
describe("DashboardHome: loading", () => {
  it("asks for the profile without waiting for getUser()", async () => {
    const fetchMock = vi.fn(() => new Promise(() => {}));
    vi.stubGlobal("fetch", fetchMock);
    const client = createSupabaseMock({ user: { id: "owner-1" } });
    client.auth.getUser.mockReturnValue(new Promise(() => {}));
    h.createClient.mockReturnValue(client);
    await act(async () => root.render(createElement(DashboardHome)));
    expect(fetchMock).toHaveBeenCalledWith("/api/host/profile", expect.anything());
  });
});

// 26 Dec 2026, 09:00 in Bangkok.
const NOW = new Date("2026-12-26T02:00:00Z");
const guest = (id: string, over: Record<string, unknown> = {}) => ({
  id, guest_name: `Guest ${id}`, status: "confirmed", check_in: "2026-12-26", check_out: "2026-12-28", num_guests: 2, room_id: "r1", ...over,
});
/** The page's booking reads, in the order it makes them. */
const [STATS, TODAY, RECENT, PENDING] = [0, 1, 2, 3];

describe("DashboardHome: with a homestay", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  async function renderWith(reads: { stats?: unknown[]; today?: unknown[]; recent?: unknown[]; pending?: { data: unknown[]; count: number }; changes?: { data: unknown[]; count: number }; failed?: number }) {
    const demand = { funnel: [], topDates: [] };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => ({ ok: true, json: async () => (url.includes("/demand") ? demand : PROFILE) })));
    const bookings = [
      { data: reads.stats ?? [] }, { data: reads.today ?? [] }, { data: reads.recent ?? [] }, reads.pending ?? { data: [], count: 0 },
    ].map((r, i) => (i === reads.failed ? { error: { message: "boom" } } : r));
    const client = createSupabaseMock({
      user: { id: "owner-1" },
      tables: {
        homestays: { data: { id: "hs-1", name: "Doi" } },
        rooms: { data: [
          { id: "r1", name: "Stream house", quantity: 1, price_per_night: 1800, max_guests: 2, is_active: true },
          { id: "r2", name: "Closed house", quantity: 1, price_per_night: 1800, max_guests: 2, is_active: false },
        ] },
        bookings,
        date_change_requests: reads.changes ?? { data: [], count: 0 },
      },
    });
    h.createClient.mockReturnValue(client);
    await act(async () => root.render(createElement(DashboardHome)));
    await act(async () => {});
    await act(async () => {});
    return client;
  }
  /** One of today's groups: its heading link, then the rows under it. */
  const group = (href: string) => container.querySelector(`a[href="${href}"]`)!.parentElement!;
  const rows = (el: Element) => [...el.querySelectorAll<HTMLAnchorElement>("li a")].map((a) => a.textContent);

  // Owner, 2026-11-20: the stats cover this month and the 11 before it (plus any ahead).
  // 30 Nov 18:00 UTC is already 1 Dec in Bangkok, so the window starts 1 Jan 2026, not 1 Dec 2025.
  it("reads only the last 12 months of check-ins, newest first", async () => {
    vi.setSystemTime(new Date("2026-11-30T18:00:00Z"));
    const stats = (await renderWith({})).builderFor("bookings", STATS);
    expect(stats.gte).toHaveBeenCalledWith("check_in", "2026-01-01");
    expect(stats.order).toHaveBeenCalledWith("check_in", { ascending: false });
  });

  // It must match the bookings page's Pending tab, which has no date window.
  it("counts every pending booking and date change for Needs action, at any date", async () => {
    const client = await renderWith({
      pending: { data: [guest("late", { status: "pending", check_in: "2026-12-31", check_out: "2027-01-02" })], count: 4 },
      changes: { data: [{ id: "d1", bookings: guest("mover", { check_in: "2026-12-28", check_out: "2026-12-30", room_id: "r2" }) }], count: 1 },
    });
    const read = client.builderFor("bookings", PENDING);
    expect(read.in).toHaveBeenCalledWith("status", ["pending", "verified"]);
    expect(read.gte).not.toHaveBeenCalled();

    const waiting = group("/dashboard/bookings?tab=pending");
    expect(waiting.querySelector("a")?.textContent).toBe("needsAction5");
    // Soonest first, a date change among them; a closed house keeps its name; the rest are said, not dropped.
    expect(rows(waiting)).toEqual([
      "Guest mover28–30 ธ.ค.Closed house · askedDateChange",
      "Guest late31 ธ.ค.–2 ม.ค.Stream house · statusPending",
      "moreRows",
    ]);
  });

  it("names who arrives and who leaves today, each opening that booking", async () => {
    const client = await renderWith({
      today: [guest("in"), guest("out", { check_in: "2026-12-24", check_out: "2026-12-26" }), guest("left", { status: "completed", check_in: "2026-12-24", check_out: "2026-12-26" })],
    });
    expect(client.builderFor("bookings", TODAY).or).toHaveBeenCalledWith("check_in.eq.2026-12-26,check_out.eq.2026-12-26");
    expect(rows(group("/dashboard/checkins"))).toEqual(["Guest inpeopleCountStream house · nightsCount"]);
    expect(rows(group("/dashboard/checkins#checkouts"))).toEqual(["Guest outStream house"]);
    expect(container.querySelector('a[href="/dashboard/bookings?booking=in"]')).not.toBeNull();
  });

  it("says so in words when nothing is due", async () => {
    await renderWith({});
    for (const words of ["noNeedsAction", "noCheckinsToday", "noCheckoutsToday", "noRecentBookings"]) expect(container.textContent).toContain(words);
  });

  it("shows this month's revenue, and dashes instead of zeros before the first booking", async () => {
    const stat = { ...guest("s"), total_price: 3600, guest_province: null, booking_source: "guest" };
    await renderWith({ stats: [stat] });
    expect(container.textContent).toContain("฿3,600");
    act(() => root.unmount());
    root = createRoot(container);
    await renderWith({});
    expect([...container.querySelectorAll("dl dd")].filter((d) => d.textContent === "–")).toHaveLength(6);
  });

  it("lists the latest bookings with house and dates, never the guest's email", async () => {
    const client = await renderWith({ recent: [{ ...guest("new"), total_price: 3600 }] });
    expect(client.builderFor("bookings", RECENT).select).toHaveBeenCalledWith(expect.not.stringContaining("email"));
    const row = container.querySelector('a[href="/dashboard/bookings?booking=new"]');
    expect(row?.textContent).toBe("Guest new฿3,600Stream house · 26–28 ธ.ค.statusConfirmed");
  });

  it.each([STATS, TODAY, RECENT, PENDING])("shows the error page when booking read %d fails", async (failed) => {
    await renderWith({ failed });
    expect(container.querySelector("[role=alert]")).not.toBeNull();
    expect(container.textContent).not.toContain("todayWork");
  });

  it("keeps the analysis behind a button on phones", async () => {
    await renderWith({});
    const fold = [...container.querySelectorAll("button")].find((b) => b.textContent === "last12Months")!;
    const body = document.getElementById(fold.getAttribute("aria-controls")!)!;
    expect([fold.getAttribute("aria-expanded"), body.className.includes("max-md:hidden")]).toEqual(["false", true]);
    act(() => fold.click());
    expect([fold.getAttribute("aria-expanded"), body.className.includes("max-md:hidden")]).toEqual(["true", false]);
  });
});
