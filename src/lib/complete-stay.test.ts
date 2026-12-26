import { afterEach, describe, expect, it, vi } from "vitest";
import { createSupabaseMock } from "../../test/helpers/supabase";

const h = vi.hoisted(() => ({ createClient: vi.fn(), log: vi.fn() }));
vi.mock("@/lib/supabase/client", () => ({ createClient: h.createClient }));
vi.mock("@/lib/history-log-client", () => ({ logClientEvent: h.log }));

import { completeStay } from "./complete-stay";

const HOUSES = ["b1", "b2"].map((id) => ({ id, homestay_id: "hs-1", status: "confirmed" }));

afterEach(() => vi.clearAllMocks());

describe("completeStay", () => {
  it("changes only the status and who changed it, for every house, and logs each", async () => {
    const client = createSupabaseMock({ tables: { bookings: { data: null } } });
    h.createClient.mockReturnValue(client);
    expect(await completeStay(HOUSES, "Suan Doi")).toBe(true);
    // Staff may write nothing else on a booking (081).
    expect(client.builderFor("bookings").update).toHaveBeenCalledWith({ status: "completed", updated_by: "Suan Doi" });
    expect(client.builderFor("bookings").in).toHaveBeenCalledWith("id", ["b1", "b2"]);
    expect(h.log.mock.calls.map(([e]) => [e.entity_id, e.event_type, e.data.previous_status])).toEqual([
      ["b1", "CHECKOUT", "confirmed"],
      ["b2", "CHECKOUT", "confirmed"],
    ]);
  });

  it("logs nothing when the save fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.createClient.mockReturnValue(createSupabaseMock({ tables: { bookings: { error: { message: "down" } } } }));
    expect(await completeStay(HOUSES, "Suan Doi")).toBe(false);
    expect(h.log).not.toHaveBeenCalled();
  });
});
