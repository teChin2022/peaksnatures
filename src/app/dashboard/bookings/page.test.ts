// @vitest-environment happy-dom
import { StrictMode, act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ createClient: vi.fn(), logClientEvent: vi.fn() }));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => "th",
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/bookings", useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/lib/supabase/client", () => ({ createClient: h.createClient }));
vi.mock("@/lib/history-log-client", () => ({ logClientEvent: h.logClientEvent }));

import { createSupabaseMock } from "../../../../test/helpers/supabase";
import BookingsPage from "./page";
import { toast } from "sonner";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Call = [method: string, args: unknown[]];
type Result = { data?: unknown; count?: number };

const booking = (id: string, guest: string, status: string, createdAt: string) => ({
  id, homestay_id: "hs-1", room_id: null, group_id: null,
  guest_name: guest, guest_email: `${id}@example.com`, guest_phone: "0800000000",
  check_in: "2026-12-20", check_out: "2026-12-21", num_guests: 2,
  total_price: 1500, discount_amount: null, amount_paid: 1500, payment_type: "full",
  status, easyslip_verified: false, payment_slip_url: null, payment_slip_hash: null,
  guest_province: null, checked_in_at: null, checked_out_at: null, cancelled_by: null,
  cancel_reason: null, created_at: createdAt, selected_options: null, booking_source: null,
  guest_pricing_label: null,
});

// The 20 newest bookings are all confirmed; the ones a host must act on are older.
const RECENT = Array.from({ length: 20 }, (_, i) =>
  booking(`c-${i}`, `Recent ${i}`, "confirmed", `2026-11-${String(30 - i).padStart(2, "0")}T00:00:00Z`));
const OLD_PENDING = booking("p-old", "Old Pending Guest", "pending", "2026-10-01T00:00:00Z");
const OLD_WITH_DATE_CHANGE = booking("d-old", "Date Change Guest", "confirmed", "2026-09-01T00:00:00Z");
const ALL = [...RECENT, OLD_PENDING, OLD_WITH_DATE_CHANGE];

const DATE_CHANGE = {
  id: "dcr-1", booking_id: "d-old", old_check_in: "2026-12-20", old_check_out: "2026-12-21",
  new_check_in: "2026-12-27", new_check_out: "2026-12-28", old_total_price: 1500, new_total_price: 1500,
  price_difference: 0, status: "pending", requested_by: "guest", easyslip_verified: false,
  payment_slip_url: null, old_room_id: null, new_room_id: null,
  bookings: { homestay_id: "hs-1", status: "confirmed" },
};

const arg = (calls: Call[], method: string, column: string) =>
  calls.find(([m, a]) => m === method && a[0] === column)?.[1][1];

/** Answers a bookings query from the filters it was built with, like PostgREST would. */
function answerBookings(calls: Call[]): Result {
  const head = (calls.find(([m]) => m === "select")?.[1][1] as { head?: boolean } | undefined)?.head;
  const statusIn = arg(calls, "in", "status") as string[] | undefined;
  const statusEq = arg(calls, "eq", "status") as string | undefined;
  const ids = (arg(calls, "in", "id") ?? arg(calls, "in", "group_id")) as string[] | undefined;
  const range = calls.find(([m]) => m === "range")?.[1] as [number, number] | undefined;

  let rows = ALL;
  if (statusIn) rows = rows.filter((b) => statusIn.includes(b.status));
  if (statusEq) rows = rows.filter((b) => b.status === statusEq);
  if (ids) rows = rows.filter((b) => ids.includes(b.id) || ids.includes(String(b.group_id)));
  // The two or=(…) shapes the page sends: a name search, and the Pending tab's statuses + date-change ids.
  for (const [m, a] of calls) {
    if (m !== "or") continue;
    const name = /guest_name\.ilike\.%([^%]*)%/.exec(String(a[0]))?.[1];
    if (name) rows = rows.filter((b) => b.guest_name.toLowerCase().includes(name.toLowerCase()));
    const pending = /status\.in\.\(([^)]*)\),id\.in\.\(([^)]*)\)/.exec(String(a[0]));
    if (pending) rows = rows.filter((b) => pending[1].split(",").includes(b.status) || pending[2].split(",").includes(b.id));
  }
  if (head) return { count: rows.length };
  if (range) rows = rows.slice(range[0], range[1] + 1);
  return { data: rows, count: rows.length };
}

function builder(answer: (calls: Call[]) => Result) {
  const calls: Call[] = [];
  const b: Record<string, unknown> = {};
  for (const m of ["select", "in", "eq", "neq", "or", "not", "is", "order", "range", "limit"]) {
    b[m] = (...args: unknown[]) => {
      calls.push([m, args]);
      return b;
    };
  }
  const settle = () => {
    const r = answer(calls);
    return { data: r.data ?? null, error: null, count: r.count ?? null };
  };
  b.single = () => Promise.resolve({ ...settle(), data: (settle().data as unknown[] | null)?.[0] ?? settle().data });
  b.maybeSingle = b.single;
  b.then = (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(settle()).then(ok, bad);
  return b;
}

const TABLES: Record<string, (calls: Call[]) => Result> = {
  hosts: () => ({ data: [{ id: "host-1", name: "Doi", plan_type: "commission" }] }),
  homestays: () => ({ data: [{ id: "hs-1", name: "Doi Homestay" }] }),
  rooms: () => ({ data: [] }),
  booking_attachments: () => ({ data: [] }),
  date_change_requests: () => ({ data: [DATE_CHANGE] }),
  bookings: answerBookings,
};

let container: HTMLDivElement;
let root: Root;

/** From lg the list and the open booking are side by side. */
const screenIs = (wide: boolean) => vi.stubGlobal("matchMedia", () => ({ matches: wide, addEventListener() {}, removeEventListener() {} }));

async function render(strict = false) {
  let hostReads = 0;
  h.createClient.mockReturnValue({
    auth: { getUser: () => Promise.resolve({ data: { user: { id: "owner-1" } }, error: null }) },
    from: (table: string) => {
      const b = builder(TABLES[table] ?? (() => ({ data: [] })));
      // StrictMode's second run answers later than the first, as it does over a real network.
      if (strict && table === "hosts" && ++hostReads === 2) {
        const single = b.single as () => Promise<unknown>;
        b.single = () => new Promise((r) => setTimeout(r, 30)).then(single);
      }
      return b;
    },
  });
  // StrictMode runs the mount effect twice in dev, as `next dev` does.
  await act(async () => root.render(strict ? createElement(StrictMode, null, createElement(BookingsPage)) : createElement(BookingsPage)));
  await act(async () => {});
}

// Radix Tabs switch on mousedown, not click.
async function openTab(name: string) {
  const trigger = [...container.querySelectorAll<HTMLButtonElement>("[role=tab]")].find((el) => el.textContent?.startsWith(name));
  if (!trigger) throw new Error(`no tab ${name}`);
  await act(async () => {
    trigger.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
  });
  await act(async () => {});
}

const panelText = () => container.querySelector("[role=tabpanel][data-state=active]")?.textContent ?? "";

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ urls: {} }) }));
  screenIs(false);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("BookingsPage tabs", () => {
  it("shows a pending booking older than the newest 20 in the pending tab", async () => {
    await render();
    await openTab("allBookings");
    expect(panelText()).not.toContain("Old Pending Guest"); // all tab: newest 20 only

    await openTab("pending");
    expect(panelText()).toContain("Old Pending Guest");
  });

  it("shows an older booking with a date-change request in the pending tab", async () => {
    await render();
    await openTab("pending");
    expect(panelText()).toContain("Date Change Guest");
  });

  it("opens on the pending tab when something needs the host", async () => {
    await render();
    expect(container.querySelector("[role=tab][aria-selected=true]")?.textContent).toMatch(/^pending/);
    expect(panelText()).toContain("Old Pending Guest");
  });

  it("counts the date-change request in the pending tab's total", async () => {
    await render();
    const pendingTab = [...container.querySelectorAll("[role=tab]")].find((el) => el.textContent?.startsWith("pending"));
    expect(pendingTab?.textContent).toBe("pending2"); // 1 pending + 1 date change on a confirmed booking
  });

  it("lists confirmed bookings from the server in the confirmed tab, with load more", async () => {
    await render();
    await openTab("confirmedTab");
    expect(panelText()).toContain("Recent 0");
    const loadMore = [...container.querySelectorAll("[role=tabpanel][data-state=active] button")].find((el) => el.textContent === "loadMore");
    expect(loadMore).toBeTruthy(); // 21 confirmed, 20 per page
  });
});

describe("BookingsPage ?tab=", () => {
  afterEach(() => window.history.replaceState(null, "", "/"));

  it("opens the pending tab from the home page's link", async () => {
    window.history.replaceState(null, "", "/dashboard/bookings?tab=pending");
    await render();
    await act(async () => {});
    const selected = container.querySelector("[role=tab][aria-selected=true]");
    expect(selected?.textContent).toMatch(/^pending/);
    expect(panelText()).toContain("Old Pending Guest");
  });

  it("loads the pending tab when StrictMode runs the first fetch twice", async () => {
    window.history.replaceState(null, "", "/dashboard/bookings?tab=pending");
    await render(true);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 80)); // both runs done
    });
    expect(container.querySelector("[role=tab][aria-selected=true]")?.textContent).toMatch(/^pending/);
    expect(panelText()).toContain("Old Pending Guest");
  });
});

const tabText = (name: string) =>
  [...container.querySelectorAll("[role=tab]")].find((el) => el.textContent?.startsWith(name))?.textContent ?? "";

async function search(text: string) {
  const input = container.querySelector<HTMLInputElement>("#booking-search");
  if (!input) throw new Error("no search box");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 350)); // the 300ms debounce
  });
  await act(async () => {});
}

describe("BookingsPage search", () => {
  it("searches inside the open tab, keeping date-change bookings in Pending", async () => {
    await render(); // opens on Pending
    await search("Date Change");
    expect(panelText()).toContain("Date Change Guest");
    expect(panelText()).not.toContain("Old Pending Guest");
  });

  it("counts every tab under the search", async () => {
    await render();
    await search("Old Pending");
    expect(tabText("allBookings")).toBe("allBookings1");
    expect(tabText("pending")).toBe("pending1");
    expect(tabText("confirmedTab")).toBe("confirmedTab0");
  });
});

// RLS filters the host by the session, so the host read does not wait for getUser().
describe("BookingsPage: loading", () => {
  it("asks for the host without waiting for getUser()", async () => {
    const client = createSupabaseMock({ user: { id: "owner-1" } });
    client.auth.getUser.mockReturnValue(new Promise(() => {}));
    h.createClient.mockReturnValue(client);
    await act(async () => root.render(createElement(BookingsPage)));
    expect(client.from).toHaveBeenCalledWith("hosts");
  });
});

// 2026-12-25: a quick booking can hold several houses; the host moves one without touching the rest.
// The address is guest input: one that could not be decoded left the page on its loading screen for good.
describe("BookingsPage: a malformed slip address on one booking", () => {
  const saved = TABLES.bookings;
  afterEach(() => void (TABLES.bookings = saved));

  it("still shows every booking", async () => {
    TABLES.bookings = (calls) => {
      const answer = answerBookings(calls);
      return { ...answer, data: (answer.data as typeof ALL | undefined)?.map((b) => (b.id === "c-0" ? { ...b, payment_slip_url: "https://x.test/payment-slips/%" } : b)) };
    };
    await render();
    await openTab("allBookings");
    expect(panelText()).toContain("Recent 0");
    expect(panelText()).toContain("Recent 19");
  });
});

describe("BookingsPage: a booking with several houses", () => {
  const HOUSES = [
    { id: "room-a", name: "บ้านริมน้ำ", price_per_night: 1500, max_guests: 4, homestay_id: "hs-1" },
    { id: "room-b", name: "บ้านสน", price_per_night: 1200, max_guests: 2, homestay_id: "hs-1" },
  ];
  const buttons = (text: string) =>
    [...document.querySelectorAll<HTMLButtonElement>("button")].filter((b) => b.textContent === text);

  async function openGroup(over: Record<string, unknown>, second: Record<string, unknown> = {}) {
    const house = (id: string, room_id: string) =>
      ({ ...booking(id, "Group Guest", "confirmed", "2026-11-01T00:00:00Z"), room_id, group_id: "grp-1", ...over });
    const rows = [house("g-1", "room-a"), { ...house("g-2", "room-b"), ...second }];
    const saved = { ...TABLES };
    Object.assign(TABLES, {
      rooms: () => ({ data: HOUSES }),
      date_change_requests: () => ({ data: [] }),
      bookings: (calls: Call[]) =>
        (calls.find(([m]) => m === "select")?.[1][1] as { head?: boolean } | undefined)?.head
          ? { count: 0 }
          : { data: rows, count: rows.length },
    });
    try {
      await render();
      await act(async () => container.querySelector<HTMLButtonElement>("#booking-grp-1")!.click());
    } finally {
      Object.assign(TABLES, saved);
    }
  }

  it("offers to move each house of one the host recorded, and opens the change for that house", async () => {
    await openGroup({ booking_source: "agoda" }, { total_price: 1234 });
    const move = buttons("changeBookingButton");
    expect(move.map((b) => b.getAttribute("aria-label"))).toEqual([
      "changeBookingButton: บ้านริมน้ำ",
      "changeBookingButton: บ้านสน",
    ]);
    await act(async () => move[1].click());
    expect([...document.querySelectorAll("input")].map((i) => i.value)).toContain("1234");
  });

  it("offers it only for the houses still to arrive", async () => {
    await openGroup({ booking_source: "agoda" }, { checked_in_at: "2026-12-20T08:00:00Z" });
    expect(buttons("changeBookingButton").map((b) => b.getAttribute("aria-label"))).toEqual(["changeBookingButton: บ้านริมน้ำ"]);
  });

  it("leaves a guest's own cart to the guest", async () => {
    await openGroup({ booking_source: "guest" });
    expect(buttons("changeBookingButton")).toEqual([]);
  });

  it.each([
    ["promises no email when the host entered none", "", ["groupCancelNote"], ["cancelReasonHint"]],
    ["says the guest is emailed when there is an address", "a@example.com", ["groupCancelNote", "cancelReasonHint"], []],
  ])("cancelling %s", async (_label, guest_email, shown, hidden) => {
    await openGroup({ booking_source: "agoda", guest_email });
    await act(async () => buttons("cancelBooking")[0].click());
    const lines = [...document.querySelectorAll("[role=dialog] p")].map((p) => p.textContent);
    expect(lines).toEqual(expect.arrayContaining(shown));
    for (const key of hidden) expect(lines).not.toContain(key);
  });
});

// Redesign 2026-12-26: the list only lists. Every decision is made in the open booking, and nothing is written before its question is answered.
describe("BookingsPage: the open booking", () => {
  const button = (text: string) => {
    const found = [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === text);
    if (!found) throw new Error(`no button ${text}`);
    return found;
  };
  const press = async (text: string) => {
    await act(async () => button(text).click());
    await act(async () => {});
  };
  const openRow = async (id: string) => act(async () => container.querySelector<HTMLButtonElement>(`#booking-${id}`)!.click());
  const heading = () => container.querySelector("#booking-heading")?.textContent ?? null;
  const posts = (path: string) => vi.mocked(fetch).mock.calls.filter(([url]) => url === path).map(([, init]) => JSON.parse(String(init?.body)));
  const STATUS = "/api/bookings/update-status";

  /** The route's answer; signing slips always answers. */
  const answerWith = (ok: boolean, body: unknown) =>
    vi.stubGlobal("fetch", vi.fn(async (url: string) => ({ ok: url.includes("booking-slips") || ok, json: async () => (url.includes("booking-slips") ? { urls: {} } : body) })));

  it.each([
    ["booked on the site", { booking_source: "guest", payment_slip_hash: "hash" }, "typeWebsite", "typeWebsite"],
    ["quick booked by the guest", { booking_source: "guest" }, "typeQuick", "typeQuick"],
    ["recorded by the host", { booking_source: "booking_com", easyslip_verified: true }, "sourceBookingCom", "bookingRecordedFrom"],
  ])("tags one %s, on its row and once opened", async (_type, over, onRow, opened) => {
    const saved = TABLES.bookings;
    TABLES.bookings = (calls) => {
      const answer = saved(calls);
      return { ...answer, data: (answer.data as object[] | undefined)?.map((b) => ({ ...b, ...over })) };
    };
    try {
      await render();
      const tag = (el: Element | null) => el?.querySelector("[data-booking-type]")?.textContent;
      expect(tag(container.querySelector("#booking-p-old"))).toBe(onRow);
      await openRow("p-old");
      expect(tag(container.querySelector("article"))).toBe(opened);
    } finally {
      TABLES.bookings = saved;
    }
  });

  it("keeps every decision out of the list", async () => {
    await render();
    expect(panelText()).toContain("Old Pending Guest");
    for (const word of ["confirmBooking", "cancelBooking", "dateChangeApprove", "markCompleted"]) expect(container.textContent).not.toContain(word);
  });

  it("from lg opens the first booking beside the list, and the one that is tapped", async () => {
    screenIs(true);
    await render();
    expect(heading()).toBe("Old Pending Guest");
    await openRow("d-old");
    expect(heading()).toBe("Date Change Guest");
    expect(container.querySelector("#booking-d-old")?.getAttribute("aria-current")).toBe("true");
    expect(panelText()).toContain("Old Pending Guest"); // the list stays
  });

  it("on phones opens nothing until a booking is tapped, and Back returns to its row", async () => {
    await render();
    expect(heading()).toBeNull();
    await openRow("p-old");
    expect(heading()).toBe("Old Pending Guest");
    expect(document.activeElement?.id).toBe("booking-heading");
    await act(async () => container.querySelector<HTMLButtonElement>("[aria-label=backToBookings]")!.click());
    expect(heading()).toBeNull();
    expect(document.activeElement?.id).toBe("booking-p-old");
  });

  it("asks before confirming, starts on the safe answer, then confirms and moves the totals", async () => {
    screenIs(true);
    answerWith(true, { member_ids: ["p-old"] });
    await render();
    await press("confirmBooking");
    expect(document.activeElement?.textContent).toBe("confirmBookingKeep");
    expect(document.querySelector("[role=dialog]")?.textContent).toContain("฿1,500");
    expect(posts(STATUS)).toEqual([]);

    await press("confirmBookingButton");
    expect(posts(STATUS)).toEqual([{ booking_id: "p-old", status: "confirmed", locale: "th" }]);
    expect(panelText()).not.toContain("Old Pending Guest"); // out of Pending
    expect(heading()).toBe("Old Pending Guest"); // still open, to show the result
    expect(container.querySelector("article")?.textContent).toContain("statusConfirmed");
    expect(tabText("pending")).toBe("pending1");
    expect(tabText("confirmedTab")).toBe("confirmedTab22");
  });

  it("keeps the question open when the route refuses, and changes nothing", async () => {
    screenIs(true);
    answerWith(false, { error: "INVALID_STATUS" });
    await render();
    await press("confirmBooking");
    await press("confirmBookingButton");
    expect(document.querySelector("[role=dialog]")?.textContent).toContain("confirmBookingTitle");
    expect(tabText("pending")).toBe("pending2");
    expect(panelText()).toContain("Old Pending Guest");
  });

  it("on phones goes back to the list once a booking is decided, with the reason sent along", async () => {
    answerWith(true, { member_ids: ["p-old"] });
    await render();
    await openRow("p-old");
    await press("cancelBooking");
    const why = document.querySelector<HTMLTextAreaElement>("#decision-reason")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(why, " wrong amount ");
      why.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await press("cancelConfirmButton");
    expect(posts(STATUS)).toEqual([{ booking_id: "p-old", status: "cancelled", reason: "wrong amount", locale: "th" }]);
    expect(heading()).toBeNull();
    expect(panelText()).not.toContain("Old Pending Guest");
  });

  // Both routes log the decision themselves; logging it here too showed it twice in the admin Logs.
  it("approves a date change through its route, which logs it", async () => {
    screenIs(true);
    answerWith(true, { success: true });
    await render();
    await openRow("d-old");
    await press("dateChangeApprove");
    await act(async () => [...document.querySelectorAll<HTMLButtonElement>("[role=dialog] button")].find((b) => b.textContent === "dateChangeApprove")!.click());
    expect(posts("/api/bookings/change-dates/approve")).toEqual([{ request_id: "dcr-1" }]);
    expect(h.logClientEvent).not.toHaveBeenCalled();
    expect(tabText("pending")).toBe("pending1");
  });

  it("says another guest is paying for the dates, and keeps the request waiting", async () => {
    screenIs(true);
    answerWith(false, { error: "DATES_HELD" });
    const error = vi.spyOn(toast, "error");
    await render();
    await openRow("d-old");
    await press("dateChangeApprove");
    await act(async () => [...document.querySelectorAll<HTMLButtonElement>("[role=dialog] button")].find((b) => b.textContent === "dateChangeApprove")!.click());
    expect(error).toHaveBeenCalledWith("dateChangeDatesHeld");
    expect(tabText("pending")).toBe("pending2");
  });

  it("rejects a date change with no reason when none was typed", async () => {
    screenIs(true);
    answerWith(true, { success: true });
    await render();
    await openRow("d-old");
    await press("dateChangeReject");
    await act(async () => [...document.querySelectorAll<HTMLButtonElement>("[role=dialog] button")].find((b) => b.textContent === "dateChangeReject")!.click());
    expect(posts("/api/bookings/change-dates/reject")).toEqual([{ request_id: "dcr-1" }]);
    expect(h.logClientEvent).not.toHaveBeenCalled();
    expect(container.querySelector("article")?.textContent).not.toContain("dateChangeRequest");
  });

  it("calls money unchecked while the booking waits, and paid once it is confirmed", async () => {
    screenIs(true);
    await render();
    const open = () => container.querySelector("article")?.textContent ?? "";
    expect(open()).toContain("paidUnchecked");
    expect(open()).not.toContain("paidSoFar");
    await openRow("d-old");
    expect(open()).toContain("paidSoFar");
  });

  it("welcomes a host with no booking yet, and offers no tabs or filters", async () => {
    const saved = TABLES.bookings;
    TABLES.bookings = () => ({ data: [], count: 0 });
    try {
      await render();
    } finally {
      TABLES.bookings = saved;
    }
    expect(container.textContent).toContain("noBookingsYet");
    expect(container.querySelector("[role=tab]")).toBeNull();
    expect(container.querySelector("#booking-search")).toBeNull();
  });

  it("phone Back closes the slip, keeps the booking, and gives the focus back to the slip", async () => {
    const saved = TABLES.bookings;
    TABLES.bookings = () => ({ data: [{ ...booking("s-1", "Slip Guest", "pending", "2026-08-01"), payment_slip_url: "https://slips.test/a.jpg" }], count: 1 });
    try {
      await render();
    } finally {
      TABLES.bookings = saved;
    }
    await openRow("s-1");
    await act(async () => container.querySelector<HTMLButtonElement>("#slip-button")!.click());
    expect(document.querySelector("[role=dialog]")).not.toBeNull();
    await act(async () => void window.dispatchEvent(new PopStateEvent("popstate")));
    expect(document.querySelector("[role=dialog]")).toBeNull();
    expect(heading()).toBe("Slip Guest");
    expect(document.activeElement?.id).toBe("slip-button");
  });

  // The stored value comes from the guest's browser, so only a link the server signed may be opened.
  describe("the slip sent with a date change", () => {
    const LINK = "#slip-dcr-1";
    const withStored = async (payment_slip_url: string, urls: Record<string, string>) => {
      const saved = TABLES.date_change_requests;
      TABLES.date_change_requests = () => ({ data: [{ ...DATE_CHANGE, payment_slip_url }] });
      vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ urls }) })));
      try {
        await render();
      } finally {
        TABLES.date_change_requests = saved;
      }
      await openRow("d-old");
    };

    it("opens from the request, and gives the focus back", async () => {
      await withStored("pending/x/slip.jpg", { "dcr-1": "https://signed.test/a.jpg" });
      expect(posts("/api/host/booking-slips")).toEqual([{ request_ids: ["dcr-1"] }]);
      await act(async () => container.querySelector<HTMLButtonElement>(LINK)!.click());
      expect(document.querySelector("[role=dialog]")?.textContent).toContain("paymentSlip");
      await act(async () => void window.dispatchEvent(new PopStateEvent("popstate")));
      expect(document.querySelector("[role=dialog]")).toBeNull();
      expect(document.activeElement?.id).toBe("slip-dcr-1");
    });

    it("offers no link when the server signs nothing, whatever is stored", async () => {
      await withStored("https://evil.test/a.jpg", {});
      expect(container.querySelector("article")?.textContent).toContain("dateChangeRequest");
      expect(container.querySelector(LINK)).toBeNull();
    });
  });
});
