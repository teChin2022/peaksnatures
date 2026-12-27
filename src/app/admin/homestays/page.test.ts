// @vitest-environment happy-dom
import { act, createElement, useSyncExternalStore } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ query: "", listeners: new Set<() => void>() }));
vi.mock("next/navigation", () => ({
  useSearchParams: () =>
    new URLSearchParams(useSyncExternalStore((l) => (nav.listeners.add(l), () => nav.listeners.delete(l)), () => nav.query)),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

import AdminHomestaysPage from "./page";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;
let online: boolean;
let saves: boolean;
const fetchMock = vi.fn();
const replace = vi.fn();

const homestay = () => ({
  id: "hs-1", host_id: "host-1", name: "Cozy Villa", slug: "cozy-villa", location: "Chiang Mai", is_active: online, host: { name: "Wang" },
  guests: online ? { tone: "warn", title: "Nothing to book", note: "All 3 houses are closed" } : { tone: "off", title: "Offline", note: "Guests cannot open the page" },
});
const patches = () => fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === "PATCH").map(([u]) => String(u));
const lists = () => fetchMock.mock.calls.map(([u]) => String(u)).filter((u) => u.startsWith("/api/admin/homestays?"));
const switchEl = () => container.querySelector<HTMLButtonElement>('[role="switch"]')!;
const bodyButton = (text: string) => [...document.body.querySelectorAll("button")].find((b) => b.textContent?.trim() === text);
const click = (el: Element | undefined | null) => {
  if (!el) throw new Error("nothing to click");
  return act(async () => (el as HTMLElement).click());
};
const render = async (query = "") => {
  nav.query = query;
  await act(async () => root.render(createElement(AdminHomestaysPage)));
};

beforeEach(() => {
  online = true;
  saves = true;
  toast.success.mockReset();
  toast.error.mockReset();
  replace.mockReset().mockImplementation((_s: unknown, _t: string, url: string) => {
    nav.query = url.split("?")[1] ?? "";
    nav.listeners.forEach((l) => l());
  });
  vi.spyOn(window.history, "replaceState").mockImplementation(replace);
  fetchMock.mockReset().mockImplementation(async (_url: string, init?: RequestInit) => {
    if (init?.method === "PATCH") {
      if (saves) online = !online;
      return { ok: saves, json: async () => (saves ? { is_active: online } : { error: "Failed to update" }) };
    }
    return { ok: true, json: async () => ({ data: [homestay()], total: 1, totalPages: 1, counts: { all: 9, open: 5, not: 3, offline: 1 } }) };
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

describe("Admin homestays: the list", () => {
  it("says what guests meet, and links to the page and the host", async () => {
    await render();
    expect(container.textContent).toContain("Nothing to book");
    expect(container.textContent).toContain("All 3 houses are closed");
    expect(container.querySelector('a[href="/cozy-villa"]')!.getAttribute("target")).toBe("_blank");
    expect(container.querySelector('a[href="/admin/hosts/host-1"]')!.textContent).toBe("Wang");
  });

  it("does not link to a page guests cannot open", async () => {
    online = false;
    await render();
    expect(container.textContent).toContain("/cozy-villa");
    expect(container.querySelector('a[href="/cozy-villa"]')).toBeNull();
  });

  it("filters by what guests meet, in the URL, with each filter's count", async () => {
    await render("q=mai");
    const chips = [...container.querySelectorAll('[aria-label="Show"] button')];
    expect(chips.map((b) => b.textContent)).toEqual(["All9", "Open5", "Not bookable3", "Offline1"]);

    await click(chips[2]);
    expect(replace).toHaveBeenLastCalledWith(null, "", "/admin/homestays?state=not&q=mai");
    expect(lists().at(-1)).toBe("/api/admin/homestays?page=1&limit=20&state=not&q=mai");
  });
});

describe("Admin homestays: the online switch", () => {
  it("names the switch for screen readers", async () => {
    await render();
    expect(switchEl().getAttribute("aria-label")).toBe("Cozy Villa online");
  });

  it("asks before taking a live homestay offline, then reads the list again", async () => {
    await render();
    await click(switchEl());
    expect(patches()).toEqual([]);
    expect(document.body.textContent).toContain("Take Cozy Villa offline?");
    expect(document.body.textContent).toContain("The host gets no message about it.");

    await click(bodyButton("Take offline"));
    expect(patches()).toEqual(["/api/admin/homestays/hs-1/toggle"]);
    expect(toast.success).toHaveBeenCalledWith("Cozy Villa is offline");
    expect(lists()).toHaveLength(2);
    expect(switchEl().getAttribute("aria-checked")).toBe("false");
    expect(container.textContent).toContain("Guests cannot open the page");
  });

  it("does nothing when the admin cancels", async () => {
    await render();
    await click(switchEl());
    await click(bodyButton("Cancel"));
    expect(patches()).toEqual([]);
  });

  it("puts an offline homestay back online in one press", async () => {
    online = false;
    await render();
    await click(switchEl());
    expect(patches()).toHaveLength(1);
    expect(toast.success).toHaveBeenCalledWith("Cozy Villa is online");
  });

  it("says so when the route fails, instead of failing silently", async () => {
    online = false;
    saves = false;
    await render();
    await click(switchEl());
    expect(toast.error).toHaveBeenCalledWith("Couldn't change the homestay. Reload the page and try again.");
    expect(switchEl().getAttribute("aria-checked")).toBe("false");
  });
});
