// @vitest-environment happy-dom
import { act, createElement, useSyncExternalStore } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Next updates useSearchParams when the page calls the History API; so does this.
const nav = vi.hoisted(() => ({ query: "", listeners: new Set<() => void>() }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/admin/hosts",
  useSearchParams: () =>
    new URLSearchParams(useSyncExternalStore((l) => (nav.listeners.add(l), () => nav.listeners.delete(l)), () => nav.query)),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

import { WORK_DONE } from "@/components/admin/admin-shell";
import AdminHostsPage from "./page";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;
const fetchMock = vi.fn();
const replace = vi.fn();

const base = {
  email: "wang@example.com", phone: "0800000101", is_verified: false, created_at: "2026-12-25T03:00:00Z", plan_type: "commission",
  commission_pct_override: null, quick_commission_pct_override: null, fixed_rate_override: null,
};
const wang = {
  ...base, id: "host-1", name: "Wang", is_verified: true,
  homestay: { name: "Cozy Villa", location: "Mae Rim", is_active: false },
  standing: { tone: "bad", title: "Bookings blocked", note: "Wallet −฿420" },
};
const orn = { ...base, id: "host-9", name: "Orn", plan_type: "free", homestay: null, standing: { tone: "", title: "", note: "" } };

/** What the hosts route answers for each status. */
let answers: Record<string, unknown[]>;
let failing: boolean;
let decision: { ok: boolean; body: unknown };

const asked = () =>
  fetchMock.mock.calls.map(([u]) => String(u)).filter((u) => u.startsWith("/api/admin/hosts?")).map((u) => Object.fromEntries(new URL(u, "http://x").searchParams));
const writes = () => fetchMock.mock.calls.filter(([, init]) => ["PATCH", "DELETE"].includes((init as RequestInit)?.method ?? "")).map(([u, init]) => `${init.method} ${u}`);
const button = (name: string, scope: ParentNode = document.body) =>
  [...scope.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === name || b.textContent?.trim() === name);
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
  await act(async () => root.render(createElement(AdminHostsPage)));
};

beforeEach(() => {
  answers = { approved: [wang], pending: [orn], blocked: [wang] };
  failing = false;
  decision = { ok: true, body: {} };
  toast.success.mockReset();
  toast.error.mockReset();
  replace.mockReset().mockImplementation((_s: unknown, _t: string, url: string) => {
    nav.query = url.split("?")[1] ?? "";
    nav.listeners.forEach((l) => l());
  });
  vi.spyOn(window.history, "replaceState").mockImplementation(replace);
  fetchMock.mockReset().mockImplementation(async (url: string, init?: RequestInit) => {
    if (["PATCH", "DELETE"].includes(init?.method ?? "")) return { ok: decision.ok, json: async () => decision.body };
    if (url.startsWith("/api/admin/billing-config")) {
      return { ok: true, json: async () => ({ commission_pct: 5, quick_commission_pct: 5, fixed_rate_amount: 900, fixed_rate_term_tiers: [] }) };
    }
    if (failing) return { ok: false, json: async () => ({}) };
    const data = answers[new URL(url, "http://x").searchParams.get("status")!];
    return { ok: true, json: async () => ({ data, total: data.length, page: 1, totalPages: 1, counts: { pending: 1, approved: 12, blocked: 3 } }) };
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
});

describe("Admin hosts: the list", () => {
  it("shows who is waiting above the approved hosts, and how many each filter holds", async () => {
    await render();
    expect(asked()).toEqual([
      { status: "approved", page: "1", limit: "20", counts: "1" },
      { status: "pending", limit: "100" },
    ]);
    expect(container.querySelector('[aria-labelledby="to-approve"]')!.textContent).toContain("Orn");
    expect([...container.querySelectorAll('[aria-label="Show"] button')].map((b) => b.textContent)).toEqual(["All13", "To approve1", "Bookings blocked3"]);
  });

  it("each row opens the host, and says where they stand and why, with no buttons of its own", async () => {
    await render();
    const row = container.querySelector('a[href="/admin/hosts/host-1"]')!;
    for (const said of ["Wang", "Cozy Villa", "Offline", "Mae Rim", "Commission", "5%", "Bookings blocked", "Wallet −฿420"]) expect(row.textContent).toContain(said);
    expect(row.querySelector('[aria-label="Verified"]')).not.toBeNull();
    expect(row.querySelector("button")).toBeNull();
  });

  it("only page one carries the people waiting", async () => {
    await render("page=2");
    expect(asked()).toEqual([{ status: "approved", page: "2", limit: "20", counts: "1" }]);
  });
});

describe("Admin hosts: filters and search live in the URL", () => {
  // The dashboard, the sidebar and the new-host SMS link here.
  it.each([
    ["pending", "To approve", "Orn", "Cozy Villa"],
    ["blocked", "Bookings blocked", "Cozy Villa", "Orn"],
  ])("opens on ?status=%s", async (status, name, shown, hidden) => {
    await render(`status=${status}`);
    expect(asked()).toEqual([{ status, page: "1", limit: "20", counts: "1" }]);
    expect(chip(name)!.getAttribute("aria-pressed")).toBe("true");
    expect(container.textContent).toContain(shown);
    expect(container.textContent).not.toContain(hidden);
  });

  it("shows every host for a status it does not know", async () => {
    await render("status=deleted");
    expect(asked()[0].status).toBe("approved");
    expect(chip("All")!.getAttribute("aria-pressed")).toBe("true");
  });

  it("a filter keeps the search and starts at its first page", async () => {
    await render("q=nam&page=3");
    await click(chip("Bookings blocked"));
    expect(replace).toHaveBeenLastCalledWith(null, "", "/admin/hosts?status=blocked&q=nam");
    expect(asked().at(-1)).toEqual({ status: "blocked", q: "nam", page: "1", limit: "20", counts: "1" });
  });

  it("a search that finds no one says so, and clearing it empties the box too", async () => {
    answers = { approved: [], pending: [], blocked: [] };
    await render();
    await search("zebra");
    expect(replace).toHaveBeenLastCalledWith(null, "", "/admin/hosts?q=zebra");
    expect(container.textContent).toContain("Nothing matches “zebra”.");

    // The box has its own "Clear search" cross; this is the button under the message.
    await click([...container.querySelectorAll("button")].find((b) => b.textContent === "Clear search"));
    expect(replace).toHaveBeenLastCalledWith(null, "", "/admin/hosts");
    expect(container.querySelector<HTMLInputElement>('input[type="search"]')!.value).toBe("");
  });
});

describe("Admin hosts: approving and rejecting", () => {
  const counted = vi.fn();
  beforeEach(() => {
    counted.mockReset();
    window.addEventListener(WORK_DONE, counted);
    return () => window.removeEventListener(WORK_DONE, counted);
  });

  it("asks first, says what happens, and Cancel sends nothing", async () => {
    await render();
    await click(button("Reject Orn"));
    expect(document.body.textContent).toContain("Their account is deleted and we email them. This cannot be undone.");
    await click(button("Cancel"));
    expect(writes()).toEqual([]);
  });

  it("says when the 3 free months end before approving, by the Bangkok day", async () => {
    // Only the clock: 01:00 on 1 March 2026 in Bangkok, still 28 February in UTC.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-02-28T18:00:00Z") });
    try {
      await render();
      await click(button("Approve Orn"));
      expect(document.body.textContent).toContain("They start on Free until Jun 1, 2026, and we email them.");
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ["Approve Orn", "Approve", "PATCH /api/admin/hosts/host-9/approve", "Orn is approved"],
    ["Reject Orn", "Reject and delete", "DELETE /api/admin/hosts/host-9/reject", "Orn was rejected"],
  ])("%s: confirmed, it is sent, the list and the menu's count are read again", async (open, confirm, sent, said) => {
    await render();
    const before = asked().length;
    await click(button(open));
    await click(button(confirm, document.querySelector('[role="dialog"]')!));
    expect(writes()).toEqual([sent]);
    expect(toast.success).toHaveBeenCalledWith(said);
    expect(asked().length).toBe(before + 2);
    expect(counted).toHaveBeenCalledOnce();
  });

  it("says why when the server refuses, and refreshes the out-of-date list", async () => {
    decision = { ok: false, body: { error: "This host is already approved. Reload the page." } };
    await render();
    const before = asked().length;
    await click(button("Reject Orn"));
    await click(button("Reject and delete"));
    expect(toast.error).toHaveBeenCalledWith("This host is already approved. Reload the page.");
    expect(asked().length).toBe(before + 2);
  });
});

describe("Admin hosts: a list that fails to load", () => {
  it("says it could not load, not that there are no hosts, and retries", async () => {
    failing = true;
    await render();
    expect(container.textContent).toContain("Couldn't load hosts");
    expect(container.textContent).not.toContain("No hosts");

    failing = false;
    await click(button("Try again"));
    expect(container.textContent).toContain("Wang");
    expect(container.textContent).not.toContain("Couldn't load hosts");
  });
});
