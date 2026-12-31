import { describe, expect, it } from "vitest";
import { guestAiStop, guestAiUsage, walletAfterReply } from "./host-usage";

const day = (day: string, replies: number, amount: number | string, charged: number | null = null) => ({
  day, replies, amount: amount as number, charged_amount: charged, charged_at: charged === null ? null : `${day}T17:01:00Z`,
});

describe("guestAiUsage", () => {
  it("adds up this month only, each day in whole baht as the wallet is charged", () => {
    const rows = [
      day("2026-11-30", 9, "4.50"), // last month, still to be charged
      day("2026-12-01", 5, "2.50", 3),
      day("2026-12-27", 40, "20.00", 12), // the wallet held only 12: the rest was written off
      day("2026-12-28", 3, "1.50"),
      day("2026-12-29", 12, "6.00"),
    ];
    expect(guestAiUsage(rows, "2026-12-29")).toEqual({ today: 12, month: 60, monthCost: 3 + 12 + 2 + 6 });
  });

  it("is all zeros before the first reply, also on the 1st", () => {
    expect(guestAiUsage([], "2026-12-29")).toEqual({ today: 0, month: 0, monthCost: 0 });
    expect(guestAiUsage([day("2026-12-31", 9, "4.50")], "2027-01-01")).toEqual({ today: 0, month: 0, monthCost: 0 });
  });

  it("does not round a whole amount up because of how decimals are stored", () => {
    // 0.3 + 8.4 + 0.3 is 9.000000000000002 here, and exactly 9 in the database.
    expect(walletAfterReply(100, [day("2026-12-28", 1, "0.30"), day("2026-12-29", 28, "8.40")], 0.3)).toBe(91);
  });
});

describe("walletAfterReply", () => {
  it("takes off everything owed, last month's too, and the next reply; not what was already charged", () => {
    const rows = [day("2026-11-30", 9, "4.50"), day("2026-12-01", 5, "2.50", 3), day("2026-12-29", 12, "6.00")];
    expect(walletAfterReply(311, rows, 0.5)).toBe(300);
    expect(walletAfterReply(311, rows, 0.51)).toBe(299);
  });
});

describe("guestAiStop", () => {
  const RUNNING = { platformOn: true, platformCap: 1000, platformToday: 999, hostCap: 50, hostToday: 49, price: 0.5, walletAfter: 300, walletFloor: 300 };

  it("answers while every limit holds", () => {
    expect(guestAiStop(RUNNING)).toBeNull();
  });

  it.each([
    [{ platformOn: false }, "platform_off"],
    [{ platformToday: 1000 }, "platform_cap"],
    [{ hostToday: 50 }, "host_cap"],
    [{ walletAfter: 299 }, "wallet_low"],
  ])("stops on %j", (over, reason) => {
    expect(guestAiStop({ ...RUNNING, ...over })).toBe(reason);
  });

  it("names the first reason in the database's order", () => {
    const all = { platformOn: false, platformToday: 1000, hostToday: 50, walletAfter: 0 };
    expect(guestAiStop({ ...RUNNING, ...all })).toBe("platform_off");
    expect(guestAiStop({ ...RUNNING, ...all, platformOn: true })).toBe("platform_cap");
    expect(guestAiStop({ ...RUNNING, hostToday: 50, walletAfter: 0 })).toBe("host_cap");
  });

  it("never asks the wallet during the free trial", () => {
    expect(guestAiStop({ ...RUNNING, price: 0, walletAfter: -5 })).toBeNull();
  });
});
