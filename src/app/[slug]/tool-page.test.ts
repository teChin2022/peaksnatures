import { beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryBuilder } from "../../../test/helpers/supabase";

const h = vi.hoisted(() => ({ from: vi.fn(), redirect: vi.fn(), newSlug: null as string | null, localize: vi.fn() }));

vi.mock("next/navigation", () => ({
  permanentRedirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  },
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@/lib/supabase/server", () => ({ createServiceRoleClient: () => ({ from: h.from }) }));
vi.mock("@/lib/slug-redirect", () => ({ resolveSlugRedirect: async () => h.newSlug }));
vi.mock("@/lib/translation/localize-strings", () => ({ localizeStrings: h.localize }));
vi.mock("./data", () => ({ readLocale: async () => "en" }));
vi.mock("@/components/booking/booking-header", () => ({ BookingHeader: () => null }));

import { loadToolPage } from "./tool-page";

const homestay = { id: "hs-1", slug: "baan", name: "บ้านดอย", tagline: "ริมน้ำ", location: "เชียงใหม่", host_id: "host-1" };
const host = { name: "Host", promptpay_id: "0812345678", bank_name: "ธนาคารกสิกรไทย" };
let tables: Record<string, ReturnType<typeof createQueryBuilder>>;

const seed = (rows: { homestays?: unknown; hosts?: unknown }) => {
  tables = { homestays: createQueryBuilder({ data: rows.homestays }), hosts: createQueryBuilder({ data: rows.hosts }) };
  h.from.mockImplementation((table: string) => tables[table]);
};

beforeEach(() => {
  h.newSlug = null;
  h.localize.mockReset();
  h.localize.mockImplementation(async (_ns: string, strings: Record<string, string | null>) => strings);
});

describe("loadToolPage", () => {
  it("reads an active homestay and its host by named columns, never the whole row", async () => {
    seed({ homestays: homestay, hosts: host });
    const data = await loadToolPage("baan", "change-booking");
    expect(data.homestay.name).toBe("บ้านดอย");
    expect(data.host?.promptpay_id).toBe("0812345678");
    expect(tables.homestays.eq).toHaveBeenCalledWith("is_active", true);
    // A hosts row also holds the LINE token, the PIN hash and the wallet.
    for (const table of ["homestays", "hosts"]) {
      const columns = (tables[table].select as ReturnType<typeof vi.fn>).mock.calls[0][0] as string;
      expect(columns).not.toMatch(/\*|token|pin|wallet|email/);
    }
  });

  it("shows the guest's language, and keeps the host's own words where there is no translation", async () => {
    seed({ homestays: homestay, hosts: host });
    h.localize.mockResolvedValue({ name: "Baan Doi", tagline: null, location: null, bank_name: "Kasikorn Bank" });
    const data = await loadToolPage("baan-en", "reviews");
    expect(data.homestay).toMatchObject({ name: "Baan Doi", location: "เชียงใหม่" });
    expect(data.host?.bank_name).toBe("Kasikorn Bank");
  });

  it("sends an old address to the same page at the new one, and 404s an unknown one", async () => {
    seed({});
    h.newSlug = "baan-new";
    await expect(loadToolPage("baan-old", "check-in-out")).rejects.toThrow("NEXT_REDIRECT /baan-new/check-in-out");
    h.newSlug = null;
    await expect(loadToolPage("nowhere", "check-in-out")).rejects.toThrow("NEXT_NOT_FOUND");
  });
});
