import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseMock } from "../../test/helpers/supabase";

const h = vi.hoisted(() => ({
  createServiceRoleClient: vi.fn(),
  fetchPastDueHostIds: vi.fn(),
  unstable_cache: vi.fn((fn: () => unknown) => fn),
  localizeStrings: vi.fn(),
}));

vi.mock("next/cache", () => ({ unstable_cache: h.unstable_cache }));
vi.mock("@/lib/supabase/server", () => ({ createServiceRoleClient: h.createServiceRoleClient }));
vi.mock("@/lib/billing", () => ({ fetchPastDueHostIds: h.fetchPastDueHostIds }));
vi.mock("@/lib/translation/localize-strings", () => ({ localizeStrings: h.localizeStrings }));

import { loadLandingRows, localizeLandingHomestays } from "./landing-data";

// Recorded at import: clearMocks wipes call history before each test.
const cacheCalls = [...h.unstable_cache.mock.calls];

function mockClient(over: Record<string, { data: unknown; count?: number; error?: { message: string } }> = {}) {
  h.createServiceRoleClient.mockReturnValue(
    createSupabaseMock({
      tables: {
        homestays: { data: [{ id: "homestay-1", host_id: "host-1" }] },
        rooms: { data: [] },
        hosts: { data: [{ id: "host-1" }] },
        reviews: { data: [] },
        bookings: { data: null, count: 7 },
        ...over,
      },
    }),
  );
}

beforeEach(() => {
  h.fetchPastDueHostIds.mockResolvedValue(new Set(["host-1"]));
});

describe("landing data", () => {
  // Every page reads the locale cookie, so `revalidate` never applies; this cache is the only one.
  it("is cached for 60s", () => {
    expect(cacheCalls).toEqual([[loadLandingRows, ["landing-rows"], { revalidate: 60 }]]);
  });

  // The cache stores JSON: a Set would come back as {} and list a past-due host as payable.
  it("hands past-due hosts back as an array", async () => {
    mockClient();
    const rows = await loadLandingRows();
    expect(rows.pastDueHostIds).toEqual(["host-1"]);
    expect(rows.confirmedBookings).toBe(7);
  });

  // A failed read would otherwise be cached as an empty landing for 60s.
  it.each(["homestays", "rooms", "hosts", "reviews", "bookings"])("throws when the %s read fails", async (table) => {
    mockClient({ [table]: { data: null, error: { message: "timeout" } } });
    await expect(loadLandingRows()).rejects.toMatchObject({ message: "timeout" });
  });
});

describe("localizeLandingHomestays", () => {
  const cards = [
    { id: "a", slug: "a", name: "บ้านดอย", tagline: "วิวทะเลหมอก", location: "เชียงใหม่" },
    { id: "b", slug: "b", name: "บ้านนา", tagline: null, location: "น่าน" },
  ];

  it("leaves Thai as stored and never calls the translator", async () => {
    await expect(localizeLandingHomestays(cards, "th")).resolves.toBe(cards);
    expect(h.localizeStrings).not.toHaveBeenCalled();
  });

  // The bug: / showed the host's Thai name, tagline and location in English.
  it("puts English name, tagline and location on each card, other fields kept", async () => {
    h.localizeStrings.mockImplementation(async (ns: string) =>
      ns === "landing:homestay:a"
        ? { name: "Doi House", tagline: "Sea of mist view", location: "Chiang Mai" }
        : { name: "Rice Field House", tagline: null, location: "Nan" },
    );
    await expect(localizeLandingHomestays(cards, "en")).resolves.toEqual([
      { id: "a", slug: "a", name: "Doi House", tagline: "Sea of mist view", location: "Chiang Mai" },
      { id: "b", slug: "b", name: "Rice Field House", tagline: null, location: "Nan" },
    ]);
    expect(h.localizeStrings).toHaveBeenCalledWith(
      "landing:homestay:a",
      { name: "บ้านดอย", tagline: "วิวทะเลหมอก", location: "เชียงใหม่" },
      "en",
    );
  });

  // A null back from the model must not blank a card.
  it("keeps the Thai text for any field the translation leaves null", async () => {
    h.localizeStrings.mockResolvedValue({ name: null, tagline: null, location: null });
    const out = await localizeLandingHomestays([cards[0]], "en");
    expect(out[0]).toEqual(cards[0]);
  });
});
