import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signIn, signOut } from "../../../test/helpers/auth";

const mocks = vi.hoisted(() => ({
  createServerSupabaseClient: vi.fn(),
  createServiceRoleClient: vi.fn(),
  isAdmin: vi.fn(),
  redirect: vi.fn((to: string) => {
    throw new Error(`redirect ${to}`);
  }),
  getAttention: vi.fn(),
  getMonthSoFar: vi.fn(),
  getPlatformRevenue: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: mocks.createServerSupabaseClient,
  createServiceRoleClient: mocks.createServiceRoleClient,
}));
vi.mock("@/lib/admin", () => ({ isAdmin: mocks.isAdmin }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("./data", () => ({ getAttention: mocks.getAttention, getMonthSoFar: mocks.getMonthSoFar }));
vi.mock("./revenue/data", async (original) => ({ ...(await original<object>()), getPlatformRevenue: mocks.getPlatformRevenue }));

import AdminDashboardPage from "./page";

const month = (key: string, commission: number, refunds: number, fixedRate: number) => ({ month: key, commission, refunds, fixedRate, adjustments: 0, income: commission - refunds + fixedRate });
const text = async () => {
  const html = renderToStaticMarkup(await AdminDashboardPage());
  return { html, words: html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").replace(/&#x27;/g, "'") };
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-24T18:00:00Z")); // 01:00 on the 25th in Bangkok
  vi.spyOn(console, "error").mockImplementation(() => {});
  signIn(mocks);
  mocks.getAttention.mockReset().mockResolvedValue({ items: [], cron: { ok: true, lastRun: "2026-12-24T17:01:00Z", lastStatus: "success" } });
  mocks.getPlatformRevenue.mockReset().mockResolvedValue({ months: [month("2026-11", 9300, 0, 12000), month("2026-12", 7750, 270, 16000)] });
  mocks.getMonthSoFar.mockReset().mockResolvedValue({
    month: "December",
    current: { bookings: 62, value: 184500 },
    previous: { bookings: 53, value: 152300, label: "Nov 1–25" },
    pendingBookings: 6,
    newHosts: 2,
    hosts: 14,
    homestays: [{ id: "h1", name: "Baan Suan" }],
    homestayCount: 17,
    allTime: { bookings: 1284, value: 4126300 },
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Platform Dashboard", () => {
  it("shows the Bangkok date, the queue, this month's income and figures", async () => {
    const { html, words } = await text();
    expect(html).toMatch(/<h1[^>]*>Platform Dashboard<\/h1>/);
    expect(words).toContain("Friday, December 25, 2026");
    expect(words).toContain("All clear");
    expect(words).toContain("Billing ran today at 00:01");
    expect(words).toContain("฿23,480 December so far");
    expect(words).toContain("Commission ฿7,750 · Refunds −฿270 · Fixed Rate ฿16,000");
    expect(words).toContain("Gross booking value ฿184,500 Nov 1–25: ฿152,300");
    expect(words).toContain("14 hosts, 17 homestays");
    expect(words).toContain("All time: 1,284 confirmed bookings worth ฿4,126,300");
    expect(html).toContain('href="/admin/bookings?status=pending"');
  });

  it("hides the 'billing ran' line when the run is what needs attention", async () => {
    mocks.getAttention.mockResolvedValue({
      items: [{ key: "cron", count: null, label: "Billing run failed", detail: "Last tried today at 00:01", href: "/admin/logs?event_type=cron_billing_failure" }],
      cron: { ok: false, lastRun: "2026-12-24T17:01:00Z", lastStatus: "failure" },
    });
    const { words } = await text();
    expect(words).toContain("Billing run failed");
    expect(words).not.toContain("Billing ran");
    expect(words).not.toContain("All clear");
  });

  it.each([
    ["getAttention", "Couldn't load what needs attention", "All clear"],
    ["getPlatformRevenue", "Couldn't load income", "Commission"],
    ["getMonthSoFar", "Couldn't load this month's figures", "Gross booking value"],
  ] as const)("says so in its own card when %s fails, and keeps the rest", async (loader, message, gone) => {
    mocks[loader].mockRejectedValue(new Error("secret db detail"));
    const { words } = await text();
    expect(words).toContain(message);
    expect(words).not.toContain(gone);
    expect(words).not.toContain("secret db detail");
    expect(words.match(/Couldn't load/g)).toHaveLength(1);
  });

  it.each([
    ["signed out", () => signOut(mocks)],
    ["not an admin", () => void signIn(mocks, { admin: false })],
  ])("reads nothing for someone %s", async (_who, arrange) => {
    arrange();
    await expect(AdminDashboardPage()).rejects.toThrow("redirect /");
    expect(mocks.getAttention).not.toHaveBeenCalled();
    expect(mocks.getMonthSoFar).not.toHaveBeenCalled();
    expect(mocks.getPlatformRevenue).not.toHaveBeenCalled();
  });
});
