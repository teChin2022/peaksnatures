// @vitest-environment happy-dom
import { act, createElement, useSyncExternalStore } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Next updates useSearchParams when the page calls the History API; so does this.
const nav = vi.hoisted(() => ({ query: "", listeners: new Set<() => void>() }));
vi.mock("next/navigation", () => ({
  useSearchParams: () =>
    new URLSearchParams(useSyncExternalStore((l) => (nav.listeners.add(l), () => nav.listeners.delete(l)), () => nav.query)),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

import AdminBookingsPage from "./page";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;
const fetchMock = vi.fn();

const anan = {
  id: "b-1", guest_name: "Anan", guest_phone: "0800000204", check_in: "2027-01-01", check_out: "2027-01-03", num_guests: 4,
  homestay_name: "Mork Mai", house_name: "Cabin 1", grouped: true, status: "confirmed", total_price: 3000, amount_paid: 1500,
  standing: { tone: "warn", title: "Date change waiting", note: "Asked Dec 24" },
};
const hold = { id: "x-1", check_in: "2026-12-31", check_out: "2027-01-02", guest_phone: null, house_name: "Hill House", homestay_name: "Baan Suan Doi", minutes_left: 7 };

let rows: unknown[];
let holds: unknown[];
let served: { page: number; totalPages: number };
let failing: boolean;
let released: boolean;

const asked = () =>
  fetchMock.mock.calls.map(([u]) => String(u)).filter((u) => u.startsWith("/api/admin/bookings?")).map((u) => Object.fromEntries(new URL(u, "http://x").searchParams));
const holdReads = () => fetchMock.mock.calls.filter(([u, init]) => u === "/api/admin/booking-holds" && init?.method !== "DELETE").length;
const writes = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "DELETE").map(([u, init]) => [u, init.body]);
const button = (name: string) => [...document.body.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === name || b.textContent?.trim() === name);
const chip = (name: string) => [...container.querySelectorAll('[aria-label="Show"] button')].find((b) => b.textContent?.startsWith(name));
const click = (el: Element | undefined | null) => {
  if (!el) throw new Error("nothing to click");
  return act(async () => (el as HTMLElement).click());
};
const search = (term: string) =>
  act(async () => {
    const input = container.querySelector<HTMLInputElement>('input[type="search"]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, term);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
const render = async (query = "") => {
  nav.query = query;
  await act(async () => root.render(createElement(AdminBookingsPage)));
};

beforeEach(() => {
  rows = [anan];
  holds = [hold];
  served = { page: 1, totalPages: 1 };
  failing = false;
  released = true;
  toast.success.mockReset();
  toast.error.mockReset();
  vi.spyOn(window.history, "replaceState").mockImplementation((_s, _t, url) => {
    nav.query = String(url).split("?")[1] ?? "";
    nav.listeners.forEach((l) => l());
  });
  fetchMock.mockReset().mockImplementation(async (url: string, init?: RequestInit) => {
    if (init?.method === "DELETE") return { ok: released, json: async () => ({}) };
    if (failing) return { ok: false, json: async () => ({}) };
    if (url === "/api/admin/booking-holds") return { ok: true, json: async () => ({ data: holds }) };
    return { ok: true, json: async () => ({ data: rows, ...served, counts: { pending: 3, checkout: 2 } }) };
  });
  vi.stubGlobal("fetch", fetchMock);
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

describe("Admin bookings: the list", () => {
  it("each row opens the booking and says where it stands, with no buttons of its own", async () => {
    await render();
    const row = container.querySelector('a[href="/admin/bookings/b-1"]')!;
    for (const text of ["Anan", "0800000204", "2 nights, 4 guests", "Mork Mai", "Cabin 1", "Group", "฿3,000", "฿1,500 paid", "Date change waiting", "Asked Dec 24"]) {
      expect(row.textContent).toContain(text);
    }
    expect(row.querySelector("button")).toBeNull();
  });

  // The dashboard's "Pending bookings" total links here.
  it("starts on the filter in the URL, and ignores one it does not know", async () => {
    await render("status=pending");
    expect(asked().at(-1)).toEqual({ status: "pending", page: "1", limit: "20", counts: "1" });
    expect(chip("Waiting for host")!.getAttribute("aria-pressed")).toBe("true");
    expect(container.textContent).toContain("Longest wait first");

    await act(async () => { nav.query = "status=paid"; nav.listeners.forEach((l) => l()); });
    expect(asked().at(-1)).not.toHaveProperty("status");
  });

  it("counts only what needs watching, and keeps filter, search and page in the URL", async () => {
    served = { page: 1, totalPages: 65 };
    await render();
    expect([...container.querySelectorAll('[aria-label="Show"] button')].map((b) => b.textContent)).toEqual([
      "All", "Waiting for host3", "Confirmed", "Completed", "Cancelled", "At checkout2",
    ]);
    await click(button("Next"));
    expect(nav.query).toBe("page=2");
    await click(chip("Confirmed"));
    await search("0812345678");
    expect(nav.query).toBe("status=confirmed&q=0812345678");
    expect(asked().at(-1)).toMatchObject({ status: "confirmed", q: "0812345678", page: "1" });
  });

  // Hosts answer while the list is open, so the page asked for may be gone.
  it("shows the page the server answered with", async () => {
    served = { page: 2, totalPages: 2 };
    await render("page=5");
    expect(container.textContent).toContain("Page 2 of 2");
  });

  it("tells an empty list, a search that found nothing and a failed read apart", async () => {
    rows = [];
    await render("status=pending");
    expect(container.textContent).toContain("No booking is waiting");
    await search("zebra");
    expect(container.textContent).toContain("Nothing matches “zebra”.");
    failing = true;
    await click(chip("Completed"));
    expect(container.textContent).toContain("Couldn't load bookings");
    expect(container.textContent).not.toContain("No bookings found");
    failing = false;
    rows = [anan];
    await click(button("Try again"));
    expect(container.querySelector('a[href="/admin/bookings/b-1"]')).not.toBeNull();
  });
});

describe("Admin bookings: at checkout", () => {
  it("lists the dates being paid for, and asks before releasing them", async () => {
    await render("status=checkout");
    const list = container.querySelector('[aria-label="At checkout"]')!;
    for (const text of ["Baan Suan Doi", "Hill House", "No phone yet", "7 minutes"]) expect(list.textContent).toContain(text);
    expect(chip("At checkout")!.textContent).toBe("At checkout1");

    await click(list.querySelector("button"));
    expect(document.body.textContent).toContain("A guest may be paying for it right now");
    expect(writes()).toEqual([]);
    await click(button("Keep it"));
    expect(writes()).toEqual([]);

    await click(list.querySelector("button"));
    holds = [];
    await click(button("Release dates"));
    expect(writes()).toEqual([["/api/admin/booking-holds", JSON.stringify({ id: "x-1" })]]);
    expect(toast.success).toHaveBeenCalledWith("Hill House is free to book again");
    expect(container.textContent).toContain("No one is at checkout");
  });

  it("says so when the release is refused, and keeps the row", async () => {
    released = false;
    await render("status=checkout");
    await click(container.querySelector('[aria-label="At checkout"] button'));
    await click(button("Release dates"));
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith("Couldn't release these dates. Reload the page and try again.");
    expect(container.textContent).toContain("Hill House");
  });

  it("reads the list again as time runs out, only while it is open", async () => {
    vi.useFakeTimers();
    await render("status=checkout");
    expect(holdReads()).toBe(1);
    const wait = () => act(async () => { await vi.advanceTimersByTimeAsync(30_500); });
    await wait();
    await wait();
    expect(holdReads()).toBe(3);
    await click(chip("All"));
    const before = fetchMock.mock.calls.length;
    await wait();
    expect(fetchMock.mock.calls.length).toBe(before);
  });

  it("a search leaves it for the bookings", async () => {
    await render("status=checkout");
    await search("Anan");
    expect(nav.query).toBe("q=Anan");
    await click(chip("At checkout"));
    expect(nav.query).toBe("status=checkout");
  });
});
