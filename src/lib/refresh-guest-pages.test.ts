import { afterEach, describe, expect, it, vi } from "vitest";
import { refreshGuestPages } from "@/lib/refresh-guest-pages";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("refreshGuestPages", () => {
  it("asks the server, in a request that outlives the page", () => {
    const fetchMock = vi.fn(() => Promise.resolve({ ok: true } as Response));
    vi.stubGlobal("fetch", fetchMock);
    refreshGuestPages();
    expect(fetchMock).toHaveBeenCalledWith("/api/host/refresh-guest-pages", { method: "POST", keepalive: true });
  });

  // An unhandled rejection here would fail the run.
  it("stays silent when the request fails, so a saved price never looks unsaved", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("offline"))));
    expect(() => refreshGuestPages()).not.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
});
