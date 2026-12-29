// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withIntl } from "../../../../test/helpers/intl";

const h = vi.hoisted(() => ({ fetch: vi.fn(), toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("next/link", () => ({
  default: ({ children, ...props }: { children: unknown; href: string }) => createElement("a", props, children as never),
}));
vi.mock("sonner", () => ({ toast: h.toast }));

import ExpensesPage from "./page";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const URL_ = "/api/host/expenses";
const stay = (id: string, over: Record<string, unknown> = {}) => ({
  id, guest_name: `Guest ${id}`, check_in: "2026-12-28", check_out: "2026-12-30", booking_source: "guest", total_price: 6000, amount_paid: 6000, room: { name: "บ้านริมน้ำ" }, ...over,
});
const WAGES = { id: "e1", spent_on: "2026-12-28", category: "wages", amount: 6000, note: "แม่บ้าน 2 คน" };
const WATER = { id: "e2", spent_on: "2026-12-05", category: "utilities", amount: 1240.5, note: null };
const month = (over: Record<string, unknown> = {}) => ({
  month: "2026-12", revenue: 15000, commission: 450, planFees: 0, aiFees: 12, totalExpenses: 7240.5, net: 7297.5, previousNet: -1200,
  bookings: [stay("b1", { total_price: 6000, amount_paid: 3000 }), stay("b2", { total_price: 9000, amount_paid: 9000, booking_source: "agoda", room: null })],
  expenses: [WAGES, WATER], ...over,
});
const EMPTY = month({ revenue: 0, commission: 0, aiFees: 0, totalExpenses: 0, net: 0, previousNet: 0, bookings: [], expenses: [] });

let container: HTMLDivElement;
let root: Root;
type Reply = { status?: number; body?: unknown };

/** What each read answers, in turn (the last one again), and what a write answers. */
async function open(reads: (Reply | Promise<Reply>)[] = [{ body: month() }], write: Reply | Error = { status: 200, body: { id: "e1" } }) {
  h.fetch.mockImplementation(async (_url: string, init?: RequestInit) => {
    const reply = init?.method ? write : await (reads.length > 1 ? reads.shift()! : reads[0]);
    if (reply instanceof Error) throw reply;
    const { status = 200, body } = reply;
    return { ok: status < 400, status, json: async () => body };
  });
  await act(async () => root.render(withIntl(createElement(ExpensesPage))));
  await act(async () => {});
}

const text = (el: Element | null = document.body) => el?.textContent ?? "";
const summary = () => document.querySelector("section[aria-label^=สรุป]")!;
const dialog = () => document.querySelector("[role=dialog][data-state=open]");
const named = (name: string, within: ParentNode = document) =>
  [...within.querySelectorAll<HTMLElement>("button, a")].find((el) => (el.getAttribute("aria-label") ?? text(el)).trim().startsWith(name));
const press = async (name: string, within?: ParentNode) => {
  const el = named(name, within);
  if (!el) throw new Error(`no button "${name}"`);
  await act(async () => el.click());
  await act(async () => {});
};
const openTab = async (name: string) => {
  const el = [...document.querySelectorAll<HTMLElement>("[role=tab]")].find((tab) => text(tab).startsWith(name))!;
  await act(async () => el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 })));
};
const type = async (id: string, value: string) => {
  const input = document.getElementById(id) as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const reads = () => h.fetch.mock.calls.filter(([, init]) => !init?.method).map(([url]) => url);
const writes = () => h.fetch.mock.calls.filter(([, init]) => init?.method).map(([url, init]) => [init.method, url, init.body && JSON.parse(init.body)]);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-28T18:00:00Z")); // the 29th in Bangkok
  vi.stubGlobal("fetch", h.fetch);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("the month's figures", () => {
  it("shows the profit, the month before's, and what is still unpaid", async () => {
    await open();
    expect(text(summary())).toContain("กำไรสุทธิ฿7,297.50เดือนก่อน −฿1,200");
    expect(text(summary())).toContain("2 การจอง · ค้าง ฿3,000฿15,000");
    expect(text(summary())).toContain("ค่าคอมมิชชั่น · ผู้ช่วย AI−฿462");
    expect(text(summary())).toContain("2 รายการ−฿7,240.50");
  });

  it("calls a loss a loss", async () => {
    await open([{ body: month({ net: -8436 }) }]);
    expect(text(summary())).toContain("ขาดทุน−฿8,436");
    expect(text(summary())).not.toContain("กำไรสุทธิ");
  });

  it("shows a net refund of commission as money back, never as a cost", async () => {
    await open([{ body: month({ commission: -90, aiFees: 0 }) }]);
    expect(text(summary())).toContain("คืนค่าคอมมิชชั่น+฿90");
    expect(text(document.querySelector("[role=tabpanel]"))).toContain("คืนเข้ากระเป๋าเงิน+฿90");
  });

  it("says nothing is recorded, and leaves out charges and debts there are none of", async () => {
    await open([{ body: EMPTY }]);
    expect(text(summary())).toContain("ยังไม่ได้บันทึก");
    expect(text(summary())).not.toMatch(/ค้าง ฿|ค่าคอมมิชชั่น/);
    expect(text()).toContain("ยังไม่มีค่าใช้จ่ายในเดือนนี้");
    await openTab("รายรับ");
    expect(text()).toContain("ยังไม่มีการจองที่เช็คอินเดือนนี้");
  });

  it("shows no figures when the month could not be read, and reads it again on request", async () => {
    await open([{ status: 500, body: {} }, { body: month() }]);
    expect(text(document.querySelector("[role=alert]"))).toContain("โหลดข้อมูลเดือนนี้ไม่สำเร็จ");
    expect(summary()).toBeNull();
    await press("ลองอีกครั้ง");
    expect(text(summary())).toContain("฿7,297.50");
  });
});

describe("the lists", () => {
  it("adds up money out from the platform's charges and the recorded expenses", async () => {
    await open();
    const tabs = [...document.querySelectorAll("[role=tab]")].map((tab) => text(tab));
    expect(tabs).toEqual(["รายจ่าย ฿7,702.50", "รายรับ ฿15,000"]);
    expect(named("กระเป๋าเงิน/ใบแจ้งหนี้")?.getAttribute("href")).toBe("/dashboard/wallet");
  });

  it("opens the booking behind each income row, and names what it still owes", async () => {
    await open();
    await openTab("รายรับ");
    const rows = [...document.querySelectorAll<HTMLAnchorElement>("[role=tabpanel] li a")];
    expect(rows.map((row) => row.getAttribute("href"))).toEqual(["/dashboard/bookings?booking=b1", "/dashboard/bookings?booking=b2"]);
    expect(text(rows[0])).toContain("ค้าง ฿3,000");
    expect(text(rows[1])).not.toContain("ค้าง");
    expect(text(rows[1])).toContain("จองด่วน Agoda");
  });

  it("shows ten bookings, then the rest on request, going on from the eleventh", async () => {
    await open([{ body: month({ bookings: Array.from({ length: 12 }, (_, i) => stay(`s${i + 1}`)) }) }]);
    await openTab("รายรับ");
    const rows = () => [...document.querySelectorAll<HTMLElement>("[role=tabpanel] li a")];
    expect(rows()).toHaveLength(10);
    expect(text()).toContain("แสดง 10 จาก 12 การจอง");
    await press("ดูทั้งหมด");
    expect(rows()).toHaveLength(12);
    expect(document.activeElement).toBe(rows()[10]);
  });
});

describe("the month bar", () => {
  it("lets the server name the first month, steps back, and never goes past this month", async () => {
    await open([{ body: month() }, { body: month({ month: "2026-11" }) }, { body: month() }]);
    expect(reads()).toEqual([URL_]);
    expect((named("เดือนถัดไป") as HTMLButtonElement).disabled).toBe(true);
    expect(named("เดือนนี้")).toBeUndefined();

    await press("เดือนก่อน");
    expect(text()).toContain("พฤศจิกายน 2569");
    await press("เดือนนี้");
    expect(reads()).toEqual([URL_, `${URL_}?month=2026-11`, `${URL_}?month=2026-12`]);
    expect(document.activeElement).toBe(named("ธันวาคม 2569"));
  });

  it("jumps to a month picked from the twelve, with the ones to come switched off", async () => {
    vi.setSystemTime(new Date("2026-10-15T05:00:00Z"));
    await open([{ body: month({ month: "2026-10" }) }, { body: month({ month: "2026-03" }) }]);
    await press("ตุลาคม 2569");
    expect((named("พฤศจิกายน 2569") as HTMLButtonElement).disabled).toBe(true);
    expect((named("ปีถัดไป") as HTMLButtonElement).disabled).toBe(true);
    await press("มีนาคม 2569");
    expect(reads().at(-1)).toBe(`${URL_}?month=2026-03`);
  });

  it("keeps the last month asked for when an earlier answer comes late", async () => {
    const { promise: slow, resolve: late } = Promise.withResolvers<Reply>();
    await open([{ body: month() }, slow, { body: month({ month: "2026-10", net: 10 }) }]);
    await press("เดือนก่อน");
    await press("เดือนก่อน");
    await act(async () => late({ body: month({ month: "2026-11", net: 11 }) }));
    expect(text(summary())).toContain("กำไรสุทธิ฿10เดือนก่อน");
    expect(text()).toContain("ตุลาคม 2569");
  });
});

describe("adding and correcting an expense", () => {
  it("names what is missing, and sends nothing", async () => {
    await open();
    await press("เพิ่มค่าใช้จ่าย");
    await press("บันทึก", dialog()!);
    expect(text(dialog())).toContain("เลือกหมวดก่อน");
    expect(text(dialog())).toContain("ใส่จำนวนเงิน");
    expect(text(document.activeElement)).toBe("ค่าน้ำ-ค่าไฟ");

    await press("ค่าซักรีด", dialog()!);
    expect(text(dialog())).not.toContain("เลือกหมวดก่อน");
    for (const wrong of ["0", "10,000,001", "abc", "-5"]) {
      await type("expense-amount", wrong);
      await press("บันทึก", dialog()!);
      expect(text(dialog()), wrong).toContain("ใส่ได้ 0.01 ถึง 10,000,000 บาท");
    }
    expect(document.activeElement?.id).toBe("expense-amount");
    expect(writes()).toEqual([]);
  });

  it("saves a new one for today, back on the expenses list", async () => {
    await open(undefined, { status: 201, body: { id: "e9" } });
    await openTab("รายรับ");
    await press("เพิ่มค่าใช้จ่าย");
    await press("ค่าซักรีด", dialog()!);
    await type("expense-amount", "1,350.50");
    await type("expense-note", "  ผ้าปูที่นอน ");
    await press("บันทึก", dialog()!);
    expect(writes()).toEqual([["POST", URL_, { spent_on: "2026-12-29", category: "laundry", amount: 1350.5, note: "ผ้าปูที่นอน" }]]);
    expect(dialog()).toBeNull();
    expect(h.toast.success).toHaveBeenCalledWith("บันทึกค่าใช้จ่ายแล้ว");
    expect(reads().at(-1)).toBe(`${URL_}?month=2026-12`);
    expect(text(document.querySelector("[role=tab][data-state=active]"))).toContain("รายจ่าย");
  });

  it("offers no day after today, and goes to the month of the day picked", async () => {
    await open([{ body: month() }, { body: month({ month: "2026-11" }) }], { status: 201, body: { id: "e9" } });
    await press("เพิ่มค่าใช้จ่าย");
    await press("ค่าซักรีด", dialog()!);
    await type("expense-amount", "100");
    const day = () => document.getElementById("expense-date")!;
    await act(async () => day().click());
    expect((named("30 ธันวาคม 2569", dialog()!) as HTMLButtonElement).disabled).toBe(true);
    expect((named("29 ธันวาคม 2569", dialog()!) as HTMLButtonElement).disabled).toBe(false);
    await press("เดือนก่อน", dialog()!);
    await press("20 พฤศจิกายน 2569", dialog()!);
    expect(text(day())).toBe("20 พ.ย. 2569");
    expect(document.activeElement).toBe(day());
    await press("บันทึก", dialog()!);
    expect(writes()[0][2]).toMatchObject({ spent_on: "2026-11-20", amount: 100, note: null });
    expect(reads().at(-1)).toBe(`${URL_}?month=2026-11`);
  });

  it("starts on the first of a past month", async () => {
    await open([{ body: month() }, { body: month({ month: "2026-11" }) }]);
    await press("เดือนก่อน");
    await press("เพิ่มค่าใช้จ่าย");
    expect(text(document.getElementById("expense-date"))).toBe("1 พ.ย. 2569");
  });

  it("opens a row filled in, and corrects that expense", async () => {
    await open();
    await press("แก้ไข ค่าน้ำ-ค่าไฟ 5 ธ.ค. ฿1,240.50");
    expect((document.getElementById("expense-amount") as HTMLInputElement).value).toBe("1,240.50");
    await type("expense-amount", "1300");
    await press("บันทึก", dialog()!);
    expect(writes()).toEqual([["PATCH", `${URL_}/e2`, { spent_on: "2026-12-05", category: "utilities", amount: 1300, note: null }]]);
    expect(h.toast.success).toHaveBeenCalledWith("บันทึกการแก้ไขแล้ว");
  });

  it("keeps what was typed when saving fails", async () => {
    await open(undefined, new Error("offline"));
    await press("แก้ไข ค่าแรง-แม่บ้าน");
    await type("expense-note", "3 คน");
    await press("บันทึก", dialog()!);
    expect(text(dialog()!.querySelector("[role=alert]"))).toBe("บันทึกไม่สำเร็จ ลองอีกครั้ง");
    expect((document.getElementById("expense-note") as HTMLInputElement).value).toBe("3 คน");
    expect(reads()).toHaveLength(1);
  });
});

describe("deleting an expense", () => {
  const ask = async () => {
    await press("แก้ไข ค่าแรง-แม่บ้าน");
    await press("ลบรายการนี้", dialog()!);
  };

  it("has nothing to delete while adding one", async () => {
    await open();
    await press("เพิ่มค่าใช้จ่าย");
    expect(named("ลบรายการนี้", dialog()!)).toBeUndefined();
  });

  it("asks first, and going back keeps what was typed", async () => {
    await open();
    await press("แก้ไข ค่าแรง-แม่บ้าน");
    await type("expense-note", "3 คน");
    await press("ลบรายการนี้", dialog()!);
    expect(text(dialog())).toContain("ลบค่าใช้จ่ายนี้ไหม?");
    expect(text(dialog())).toContain("ค่าแรง-แม่บ้าน · 28 ธ.ค.แม่บ้าน 2 คน฿6,000");
    await press("ไม่ลบ", dialog()!);
    expect((document.getElementById("expense-note") as HTMLInputElement).value).toBe("3 คน");
    expect(writes()).toEqual([]);
  });

  it.each([200, 404])("removes it, also when it was already gone (%i)", async (status) => {
    await open(undefined, { status, body: {} });
    await ask();
    await press("ลบ", dialog()!);
    expect(writes()).toEqual([["DELETE", `${URL_}/e1`, undefined]]);
    expect(dialog()).toBeNull();
    expect(h.toast.success).toHaveBeenCalledWith("ลบค่าใช้จ่ายแล้ว");
    expect(reads()).toHaveLength(2);
  });

  it("stays open and says so when it could not be deleted", async () => {
    await open(undefined, { status: 500, body: {} });
    await ask();
    await press("ลบ", dialog()!);
    expect(text(dialog()!.querySelector("[role=alert]"))).toBe("ลบไม่สำเร็จ ลองอีกครั้ง");
    expect(h.toast.success).not.toHaveBeenCalled();
    expect(reads()).toHaveLength(1);
  });
});
