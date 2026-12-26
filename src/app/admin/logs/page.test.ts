// @vitest-environment happy-dom
import { act, createElement, useSyncExternalStore } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Next updates useSearchParams when the page calls the History API; so does this.
const nav = vi.hoisted(() => ({ query: "", listeners: new Set<() => void>() }));
vi.mock("next/navigation", () => ({
  useSearchParams: () =>
    new URLSearchParams(
      useSyncExternalStore((l) => (nav.listeners.add(l), () => nav.listeners.delete(l)), () => nav.query),
    ),
}));
const toast = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

import AdminLogsPage from "./page";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HOST_ID = "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";
const BOOKING_ID = "7f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";
const log = (id: string, more: Record<string, unknown> = {}) => ({
  id, event_type: "BOOKING_CONFIRMED", subject: "Ploy", place: "Baan Suan Doi", done_by: "Guest", host_id: HOST_ID, booking_id: BOOKING_ID,
  data: { check_in: "2026-12-28", check_out: "2026-12-30", total_price: 4200 }, ip_address: "203.0.113.88", created_at: "2026-12-26T11:31:10Z", ...more,
});

let root: Root;
let container: HTMLDivElement;
let answer: { ok: boolean; body: Record<string, unknown> };
const fetchMock = vi.fn();
const push = vi.fn();
const replace = vi.fn();

const render = async (query = "") => {
  nav.query = query;
  await act(async () => root.render(createElement(AdminLogsPage)));
};
const answerWith = (data: unknown[], more: Record<string, unknown> = {}) => {
  answer = { ok: true, body: { data, nextCursor: null, ...more } };
};
/** What was asked of the logs route, newest last. */
const asked = () => fetchMock.mock.calls.map(([u]) => String(u)).filter((u) => u.startsWith("/api/admin/logs")).map((u) => new URL(u, "http://x").searchParams);
const button = (name: string) => [...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === name);
const click = async (target: Element | null | undefined) => {
  if (!target) throw new Error("nothing to click");
  await act(async () => (target as HTMLElement).click());
};
const choose = (id: string, value: string) =>
  act(async () => {
    const field = container.querySelector<HTMLSelectElement | HTMLInputElement>(`#${id}`)!;
    const proto = field instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(field, value);
    field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
const rows = () => [...container.querySelectorAll<HTMLButtonElement>("li > button")];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-26T14:00:00Z") });
  answerWith([]);
  toast.error.mockReset();
  fetchMock.mockReset().mockImplementation(async (url: string) =>
    url.startsWith("/api/admin/hosts")
      ? { ok: true, json: async () => ({ data: [{ id: HOST_ID, name: "Nok", homestay: { name: "Baan Suan Doi" } }] }) }
      : { ok: answer.ok, json: async () => answer.body },
  );
  vi.stubGlobal("fetch", fetchMock);
  for (const [name, spy] of [["pushState", push], ["replaceState", replace]] as const) {
    spy.mockReset().mockImplementation((_s: unknown, _t: string, url: string) => {
      nav.query = url.split("?")[1] ?? "";
      nav.listeners.forEach((l) => l());
    });
    vi.spyOn(window.history, name).mockImplementation(spy);
  }
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("Admin logs: the list", () => {
  it("groups entries by Bangkok day and says each in one line", async () => {
    answerWith([
      log("a"),
      // 17:30 UTC on the 25th is already the 26th in Bangkok.
      log("b", { event_type: "HOST_LOGIN", created_at: "2026-12-25T17:30:00Z", data: { email: "nok@example.com" } }),
      log("c", { created_at: "2026-12-25T10:00:00Z" }),
      log("d", { created_at: "2026-12-24T10:00:00Z" }),
      log("e", { created_at: "2025-12-24T10:00:00Z" }),
    ]);
    await render();
    expect([...container.querySelectorAll("h2")].map((x) => x.textContent)).toEqual([
      "Today, December 26", "Yesterday, December 25", "Thursday, December 24", "Wednesday, December 24, 2025",
    ]);
    const first = rows()[0].textContent;
    for (const part of ["18:31", "Booking confirmed", "Ploy · Dec 28–30 · ฿4,200", "Baan Suan Doi", "Guest"]) expect(first).toContain(part);
    expect(rows()[1].textContent).toContain("00:30");
  });

  it("opens an entry in place, with what changed and where to go next", async () => {
    answerWith([log("a", { event_type: "BOOKING_DATE_CHANGE_APPROVED", data: { old_check_in: "2027-01-02", new_check_in: "2027-01-09", price_difference: 600 } })]);
    await render();
    expect(container.querySelector("#log-a")).toBeNull();
    await click(rows()[0]);

    expect(rows()[0].getAttribute("aria-expanded")).toBe("true");
    const cells = [...container.querySelectorAll("#log-a tbody td")].map((c) => c.textContent);
    expect(cells).toEqual(["Check-in", "Jan 2, 2027", "Jan 9, 2027"]);
    const text = container.querySelector("#log-a")!.textContent;
    expect(text).toContain("203.0.113.88");
    expect(text).toContain("Dec 26, 2026, 18:31:10");
    expect(container.querySelector(`#log-a a[href="/admin/hosts/${HOST_ID}"]`)).not.toBeNull();

    await click(rows()[0]);
    expect(container.querySelector("#log-a")).toBeNull();
  });

  it("sends a refused payment to where it is settled", async () => {
    answerWith([log("a", { event_type: "PLATFORM_PAYMENT_REJECTED", booking_id: null, data: { reason: "amount_mismatch", slip_amount: 1500, expected_amount: 2000 } })]);
    await render();
    await click(rows()[0]);
    expect(container.querySelector('#log-a a[href="/admin/billing/rejected"]')).not.toBeNull();
    expect(button("Everything about this booking")).toBeUndefined();
  });

  it("adds older entries under the ones shown, with the same filters", async () => {
    answerWith([log("a")], { nextCursor: "2026-12-26T11:31:10Z" });
    await render("topic=bookings");
    answerWith([log("b", { created_at: "2026-12-20T10:00:00Z" })]);
    await click(button("Show older"));

    expect(asked().at(-1)!.get("before")).toBe("2026-12-26T11:31:10Z");
    expect(asked().at(-1)!.get("topic")).toBe("bookings");
    expect(rows()).toHaveLength(2);
    expect(button("Show older")).toBeUndefined();
  });

  it("keeps the entries shown when the older ones fail to load", async () => {
    answerWith([log("a")], { nextCursor: "2026-12-26T11:31:10Z" });
    await render();
    answer = { ok: false, body: {} };
    await click(button("Show older"));
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(rows()).toHaveLength(1);
  });

  it("says when the logs could not be loaded, and tries again", async () => {
    answer = { ok: false, body: {} };
    await render();
    expect(container.textContent).toContain("Couldn't load logs");
    answerWith([log("a")]);
    await click(button("Try again"));
    expect(rows()).toHaveLength(1);
  });

  it("takes the old entries away while a new filter loads", async () => {
    answerWith([log("a")]);
    await render();
    fetchMock.mockImplementation(() => new Promise(() => {}));
    await click(button("Money"));
    expect(rows()).toHaveLength(0);
    expect(container.querySelector('[aria-label="Loading logs"]')).not.toBeNull();
  });

  it("never shows a slow answer under a newer filter", async () => {
    let late: (v: unknown) => void = () => {};
    fetchMock.mockImplementationOnce(async () => ({ ok: true, json: async () => ({ data: [] }) })); // the hosts list
    fetchMock.mockImplementationOnce(() => new Promise((r) => { late = r; }));
    await render();
    answerWith([log("new")]);
    await click(button("Money"));
    await act(async () => late({ ok: true, json: async () => ({ data: [log("old1"), log("old2")], nextCursor: null }) }));
    expect(rows()).toHaveLength(1);
  });
});

describe("Admin logs: filters", () => {
  it("reads its filters from the link it was opened with", async () => {
    await render(`event_type=PLATFORM_PAYMENT_REJECTED&actor_type=host&host_id=${HOST_ID}&topic=money`);
    expect(Object.fromEntries(asked().at(-1)!)).toEqual({ limit: "50", topic: "money", event_type: "PLATFORM_PAYMENT_REJECTED", host_id: HOST_ID, actor_type: "host" });
    expect(container.querySelector<HTMLSelectElement>("#log-event")!.value).toBe("PLATFORM_PAYMENT_REJECTED");
    expect(container.querySelector<HTMLSelectElement>("#log-host")!.value).toBe(HOST_ID);
    expect(button("Money")!.getAttribute("aria-pressed")).toBe("true");
  });

  it("ignores values the route would refuse", async () => {
    await render("host_id=wang&topic=x&actor_type=robot&until=soon&booking_id=1&event_type=NOPE");
    expect(Object.fromEntries(asked().at(-1)!)).toEqual({ limit: "50" });
  });

  it("puts a topic in the URL, drops an event of another topic, and offers only its events", async () => {
    await render("event_type=HOST_LOGIN");
    await click(button("Money"));
    expect(replace).toHaveBeenLastCalledWith(null, "", "/admin/logs?topic=money");
    expect(asked().at(-1)!.get("topic")).toBe("money");
    const offered = [...container.querySelectorAll<HTMLOptionElement>("#log-event option")].map((o) => o.textContent);
    expect(offered).toContain("Billing run failed");
    expect(offered).not.toContain("Host login");
  });

  it("asks for a day and everything older, by the Bangkok day", async () => {
    await render();
    await choose("log-until", "2026-12-24");
    expect(asked().at(-1)!.get("before")).toBe("2026-12-24T17:00:00.000Z");
  });

  // Typing 2026 passes through 0002, 0020 and 0202, each a valid date.
  it("waits for the whole year while a day is being typed", async () => {
    await render();
    const before = asked().length;
    await choose("log-until", "0202-12-24");
    expect(asked()).toHaveLength(before);
    expect(container.querySelector<HTMLInputElement>("#log-until")!.value).toBe("0202-12-24");
  });

  it("clears the filters but keeps the topic, and empties the day field", async () => {
    await render("topic=money&actor_type=admin&until=2026-12-24");
    await click(button("Clear filters"));
    expect(replace).toHaveBeenLastCalledWith(null, "", "/admin/logs?topic=money");
    expect(container.querySelector<HTMLInputElement>("#log-until")!.value).toBe("");
    expect(document.activeElement?.id).toBe("log-event");
  });

  it("names a chosen host the list does not hold", async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url.startsWith("/api/admin/hosts") ? { ok: false } : { ok: true, json: async () => ({ data: [], nextCursor: null, host: { name: "Wang" } }) },
    );
    await render(`host_id=${HOST_ID}`);
    expect(container.querySelector<HTMLSelectElement>("#log-host")!.selectedOptions[0].textContent).toBe("Wang");
  });
});

describe("Admin logs: one booking's story", () => {
  it("opens as a step Back can undo, alone, and returns to the same filters", async () => {
    answerWith([log("a")]);
    await render("topic=bookings&actor_type=guest");
    await click(rows()[0]);
    answerWith([log("a"), log("b")], { booking: { guest: "Ploy" } });
    await click(button("Everything about this booking"));

    expect(push).toHaveBeenCalledWith(null, "", `/admin/logs?topic=bookings&actor_type=guest&booking_id=${BOOKING_ID}`);
    // The story is the whole booking, whatever the list was filtered by.
    expect(Object.fromEntries(asked().at(-1)!)).toEqual({ limit: "50", booking_id: BOOKING_ID });
    expect(container.textContent).toContain("Everything about the booking of Ploy");
    expect(container.querySelector("#log-event")).toBeNull();

    await click(button("Show all logs"));
    expect(nav.query).toBe("topic=bookings&actor_type=guest");
    expect(asked().at(-1)!.get("actor_type")).toBe("guest");
  });
});
