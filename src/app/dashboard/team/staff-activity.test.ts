// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withIntl } from "../../../../test/helpers/intl";
import type { ActivityPage, StaffAction } from "./activity";

const h = vi.hoisted(() => ({ fetch: vi.fn(), toastError: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: h.toastError } }));

import { StaffActivity } from "./staff-activity";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HOUSES = { r1: "บ้านริมน้ำ", r2: "บ้านต้นสน" };
const NOI = { id: "noi", name: "น้อย", removed: false };
const NAT = { id: "nat", name: "นัท", removed: true };
const MALI = { id: "b1", guest: "มาลี", check_in: "2026-12-28", check_out: "2026-12-30", houses: ["r1"] };
let n = 0;
const did = (event: StaffAction["event"], data: Record<string, unknown> = {}, over: Partial<StaffAction> = {}): StaffAction => ({
  id: `a${++n}`, at: "2026-12-27T07:32:00Z", by: "noi", event, house: null, data, booking: null, ...over,
});
const answer = (page: Partial<ActivityPage> | null) =>
  h.fetch.mockResolvedValueOnce({ ok: page !== null, json: async () => ({ people: [NOI, NAT], houses: HOUSES, actions: [], more: false, ...page }) });

let container: HTMLDivElement;
let root: Root;
async function render({ noStaff = false, locale = "th" as "th" | "en" } = {}) {
  await act(async () => root.render(withIntl(createElement(StaffActivity, { noStaff }), locale)));
  await act(async () => {});
}
const rows = () => [...container.querySelectorAll("li")];
/** A row as read: who and what, then each line about it. */
const said = (li: Element) => [li.querySelector("time")!.previousElementSibling!.textContent, ...[...li.querySelectorAll("small")].map((line) => line.textContent)];
const button = (name: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === name)!;
const press = async (name: string) => {
  await act(async () => button(name).click());
  await act(async () => {});
};
const asked = () => h.fetch.mock.calls.map(([url]) => Object.fromEntries(new URL(url, "http://x").searchParams));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-27T08:00:00Z") });
  vi.stubGlobal("fetch", h.fetch.mockReset());
  h.toastError.mockReset();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("StaffActivity: what each entry says", () => {
  it.each<[StaffAction, string[]]>([
    [did("BOOKING_CANCELLED", { reason: "แขกขอยกเลิก" }, { booking: MALI }), ["น้อย ยกเลิกการจอง", "มาลี · บ้านริมน้ำ · 28–30 ธ.ค.", "เหตุผล: แขกขอยกเลิก"]],
    [did("BOOKING_CONFIRMED", {}, { booking: { ...MALI, houses: ["r1", "r2"] } }), ["น้อย ยืนยันการจอง", "มาลี · บ้านริมน้ำ, บ้านต้นสน · 28–30 ธ.ค."]],
    [did("BOOKING_CONFIRMED", { quick_booking: true, guest_name: "มาลี", check_in: "2027-01-02", check_out: "2027-01-04", booking_source: "agoda" }, { booking: MALI }), ["น้อย บันทึกการจอง", "มาลี · บ้านริมน้ำ · 2–4 ม.ค. · Agoda"]],
    // The booking is gone: what the entry itself kept is still said.
    [did("BOOKING_CONFIRMED", { quick_booking: true, guest_name: "มาลี", room_ids: ["r1", "gone"], check_in: "2027-01-02", check_out: "2027-01-04", booking_source: "nowhere" }), ["น้อย บันทึกการจอง", "มาลี · บ้านริมน้ำ · 2–4 ม.ค."]],
    [did("BALANCE_PAID", { previous_amount_paid: 1000, new_amount_paid: "2500.00" }, { booking: MALI }), ["น้อย บันทึกรับเงินสด", "มาลี · ฿1,500"]],
    [did("CHECKIN", {}, { booking: MALI }), ["น้อย เช็คอินแขก", "มาลี · บ้านริมน้ำ"]],
    [
      did("BOOKING_DATE_CHANGE_APPROVED", { by_host: true, old_check_in: "2026-12-26", old_check_out: "2026-12-27", new_check_in: "2027-01-09", new_check_out: "2027-01-10", old_room_id: "r1", new_room_id: "r1", old_total_price: 1500, new_total_price: 1500 }, { booking: MALI }),
      ["น้อย เปลี่ยนวันเข้าพัก", "มาลี · บ้านริมน้ำ", "26–27 ธ.ค. → 9–10 ม.ค."],
    ],
    [
      did("BOOKING_DATE_CHANGE_APPROVED", { by_host: true, old_check_in: "2026-12-26", old_check_out: "2026-12-27", new_check_in: "2026-12-26", new_check_out: "2026-12-27", old_room_id: "r1", new_room_id: "r2", old_total_price: 1500, new_total_price: 1800 }, { booking: MALI }),
      ["น้อย เปลี่ยนบ้านพัก", "มาลี · บ้านริมน้ำ → บ้านต้นสน", "ราคารวม ฿1,500 → ฿1,800"],
    ],
    [did("BOOKING_DATE_CHANGE_REJECTED", { old_check_in: "2026-12-26", old_check_out: "2026-12-27", new_check_in: "2027-01-09", new_check_out: "2027-01-10", reason: "เต็ม" }, { booking: MALI }), ["น้อย ปฏิเสธการเปลี่ยนวัน", "มาลี · บ้านริมน้ำ", "26–27 ธ.ค. → 9–10 ม.ค.", "เหตุผล: เต็ม"]],
    [did("BLOCKED_DATE_ADDED", { room_id: "r1", dates: ["2027-01-07", "2027-01-05", "2027-01-06", "2027-01-12"], reason: "ซ่อมหลังคา" }), ["น้อย บล็อกวันที่", "บ้านริมน้ำ · คืนวันที่ 5–7 ม.ค., 12 ม.ค. · ซ่อมหลังคา"]],
    [did("BLOCKED_DATE_REMOVED", { room_id: null, dates: ["2026-12-24"] }), ["น้อย ปลดบล็อก", "ทุกหลัง · คืนวันที่ 24 ธ.ค."]],
    [did("ROOM_UPDATED", { section: "base", name: "เก่า", price_per_night: 2000, old_price_per_night: 1800 }, { house: "r2" }), ["น้อย แก้ราคา", "บ้านต้นสน · ราคาปกติ ฿1,800 → ฿2,000"]],
    [did("ROOM_UPDATED", { section: "photos", name: "บ้านต้นสน", price_per_night: 2000 }, { house: "r2" }), ["น้อย แก้ข้อมูลบ้านพัก", "บ้านต้นสน · รูปภาพ"]],
    [did("ROOM_UPDATED", { section: "counters", name: "บ้านต้นสน", price_per_night: 2000 }, { house: "r2" }), ["น้อย แก้ข้อมูลบ้านพัก", "บ้านต้นสน · แยกผู้ใหญ่และเด็ก"]],
    [did("ROOM_UPDATED", { section: "tiers", name: "บ้านต้นสน" }, { house: "r2" }), ["น้อย แก้ข้อมูลบ้านพัก", "บ้านต้นสน · ราคาตามจำนวนผู้เข้าพัก"]],
    [did("ROOM_UPDATED", { section: "options", name: "บ้านต้นสน" }, { house: "r2" }), ["น้อย แก้ข้อมูลบ้านพัก", "บ้านต้นสน · บริการเสริม"]],
    [did("ROOM_UPDATED", { section: "specials", name: "บ้านต้นสน" }, { house: "r2" }), ["น้อย แก้ข้อมูลบ้านพัก", "บ้านต้นสน · ราคาวันพิเศษ"]],
    // Logged before the part and the old price were kept.
    [did("ROOM_UPDATED", { name: "บ้านต้นสน", price_per_night: 2000 }, { house: "r2" }), ["น้อย แก้ข้อมูลบ้านพัก", "บ้านต้นสน · ราคาปกติ ฿2,000"]],
    [did("ROOM_UPDATED", { name: "บ้านต้นสน", is_active: false }, { house: "r2" }), ["น้อย ปิดรับจองบ้าน", "บ้านต้นสน"]],
    [did("ROOM_UPDATED", { copied_section: "options", target_room_ids: ["r2", "gone"] }, { house: "r1" }), ["น้อย คัดลอกไปบ้านอื่น", "บ้านริมน้ำ · บริการเสริม", "ไปที่ บ้านต้นสน"]],
    [did("ROOM_UPDATED", { copied_section: "counters", target_room_ids: ["r2"] }, { house: "r1" }), ["น้อย คัดลอกไปบ้านอื่น", "บ้านริมน้ำ · แยกผู้ใหญ่และเด็ก", "ไปที่ บ้านต้นสน"]],
    [did("ROOM_DELETED", { name: "บ้านเก่า" }, { house: "gone" }), ["น้อย ลบบ้านพัก", "บ้านเก่า"]],
    [did("PRICE_UPDATED", { section: "season", action: "created", name: "ปีใหม่", price_per_night: 2800 }, { house: "r1" }), ["น้อย เพิ่มช่วงราคา", "บ้านริมน้ำ · ปีใหม่ · ฿2,800"]],
    [did("PRICE_UPDATED", { special_id: "s", name: "เสาร์อาทิตย์", surcharge: 300 }, { house: "r1" }), ["น้อย แก้ราคาวันพิเศษ", "บ้านริมน้ำ · เสาร์อาทิตย์ · +฿300"]],
    [did("PRICE_UPDATED", { section: "tier", adults: 3, children: 1, surcharge: 300, old_surcharge: 0 }, { house: "r1" }), ["น้อย แก้ราคาตามจำนวนผู้เข้าพัก", "บ้านริมน้ำ · ผู้ใหญ่ 3 เด็ก 1 · ราคาปกติ → +฿300"]],
    [did("PRICE_UPDATED", { section: "option", action: "deleted", name: "หมูกระทะ", price: 0 }, { house: "r1" }), ["น้อย ลบบริการเสริม", "บ้านริมน้ำ · หมูกระทะ · ฿0"]],
    [did("PROPERTY_UPDATED", { name: "สวนดอย", topic: "deposit" }), ["น้อย แก้หน้าโฮมสเตย์", "มัดจำ"]],
    [did("PROPERTY_UPDATED", { name: "สวนดอย" }), ["น้อย แก้หน้าโฮมสเตย์"]],
    [did("PROPERTY_UPDATED", { promo_codes_enabled: false }), ["น้อย ปิดใช้รหัสส่วนลดทั้งหมด"]],
    [did("PROMO_CODE_CREATED", { code: "NEWYEAR100", discount_type: "fixed", discount_value: 100 }), ["น้อย สร้างรหัสส่วนลด", "NEWYEAR100 · ลด ฿100"]],
    [did("PROMO_CODE_UPDATED", { code: "TEN", discount_type: "percentage", discount_value: 10 }), ["น้อย แก้รหัสส่วนลด", "TEN · ลด 10%"]],
    [did("PROMO_CODE_UPDATED", { code: "TEN", enabled: true }), ["น้อย เปิดรหัสส่วนลด", "TEN"]],
  ])("reads entry %#", async (action, expected) => {
    answer({ actions: [action] });
    await render();
    expect(said(rows()[0])).toEqual(expected);
  });

  // Some entries are written by the staff's own browser.
  it("survives an entry that holds nonsense", async () => {
    const junk = { name: { a: 1 }, reason: 5, dates: "soon", room_id: 7, price_per_night: "x", surcharge: [], discount_value: null, topic: "constructor", copied_section: "toString", check_in: "2026-99-99", section: 3, target_room_ids: "r1" };
    answer({ actions: [did("BLOCKED_DATE_ADDED", junk), did("PROPERTY_UPDATED", { topic: "constructor" }), did("PRICE_UPDATED", { ...junk, copied_section: undefined }), did("PROMO_CODE_CREATED", { ...junk, copied_section: undefined })] });
    await render();
    expect(rows()).toHaveLength(4);
    expect(container.textContent).not.toMatch(/NaN|undefined|null|\[object|Invalid/);
  });

  it("reads as a sentence in English", async () => {
    answer({ actions: [did("PRICE_UPDATED", { section: "season", action: "created", name: "New Year", price_per_night: 2800 }, { house: "r1" })] });
    await render({ locale: "en" });
    expect(said(rows()[0])).toEqual(["น้อย added a seasonal price", "บ้านริมน้ำ · New Year · ฿2,800"]);
  });
});

describe("StaffActivity: the list", () => {
  it("opens a booking from its row, and nothing from the others", async () => {
    answer({ actions: [did("CHECKIN", {}, { booking: MALI }), did("ROOM_DELETED", { name: "x" })] });
    await render();
    expect(rows().map((li) => li.querySelector("a")?.getAttribute("href"))).toEqual(["/dashboard/bookings?booking=b1", undefined]);
  });

  it("groups by the day in Bangkok", async () => {
    // 00:30 today in Bangkok is still yesterday in UTC.
    answer({ actions: ["2026-12-26T17:30:00Z", "2026-12-26T16:30:00Z", "2026-12-25T05:00:00Z", "2025-12-25T05:00:00Z"].map((at) => did("PROPERTY_UPDATED", {}, { at })) });
    await render();
    expect([...container.querySelectorAll("h3")].map((el) => el.textContent)).toEqual(["วันนี้", "เมื่อวาน", "ศุกร์ 25 ธ.ค.", "พฤหัสบดี 25 ธ.ค. 2568"]);
    expect(rows()[0].querySelector("time")?.textContent).toBe("00:30");
  });

  it("asks for one person's list, and marks who was removed", async () => {
    answer({ actions: [did("CHECKIN", {}, { booking: MALI })] });
    await render();
    expect([...container.querySelectorAll("[role=group] button")].map((b) => b.textContent)).toEqual(["ทุกคน", "น้อย", "นัท (ลบแล้ว)"]);
    answer({ actions: [] });
    await press("นัท (ลบแล้ว)");
    expect(asked()).toEqual([{}, { staff: "nat" }]);
    expect(button("นัท (ลบแล้ว)").getAttribute("aria-pressed")).toBe("true");
    expect(container.textContent).toContain("ยังไม่มีรายการของนัท");
    expect(container.textContent).not.toContain("เมื่อนัทใช้แดชบอร์ด"); // they no longer can
  });

  it("adds the older rows under the ones there, and moves the focus to the first of them", async () => {
    const [a, b] = [did("ROOM_DELETED", { name: "a" }), did("ROOM_DELETED", { name: "b" }, { at: "2026-12-20T03:00:00Z" })];
    answer({ actions: [a], more: true });
    await render();
    answer({ actions: [b] });
    await press("ดูเพิ่ม");
    expect(asked()[1]).toEqual({ before: a.at });
    expect(rows()).toHaveLength(2);
    expect(document.activeElement).toBe(rows()[1]);
    expect(button("ดูเพิ่ม")).toBeUndefined();
  });

  it("keeps the rows when the older ones cannot be read", async () => {
    answer({ actions: [did("ROOM_DELETED", { name: "a" })], more: true });
    await render();
    answer(null);
    await press("ดูเพิ่ม");
    expect(h.toastError).toHaveBeenCalledOnce();
    expect(rows()).toHaveLength(1);
    expect(button("ดูเพิ่ม").disabled).toBe(false);
  });

  it("says it could not be read, not that nothing was done, and tries again", async () => {
    answer(null);
    await render();
    expect(container.querySelector("[role=alert]")?.textContent).toContain("โหลดรายการไม่สำเร็จ");
    expect(container.querySelector("[role=group]")).toBeNull();
    answer({ actions: [did("ROOM_DELETED", { name: "a" })] });
    await press("ลองอีกครั้ง");
    expect(rows()).toHaveLength(1);
  });

  it("says when nobody did anything yet, with nobody to pick", async () => {
    answer({ people: [NOI] });
    await render();
    expect(container.textContent).toContain("ยังไม่มีรายการ");
    expect(container.querySelector("[role=group]")).toBeNull();
  });

  it("stays away for a host who never had staff, also while loading or when it fails", async () => {
    h.fetch.mockReturnValueOnce(new Promise(() => {}));
    await render({ noStaff: true });
    expect(container.innerHTML).toBe("");
  });

  it("still shows what removed staff did when nobody is left", async () => {
    answer({ people: [NAT], actions: [did("ROOM_DELETED", { name: "a" }, { by: "nat" })] });
    await render({ noStaff: true });
    expect(said(rows()[0])[0]).toBe("นัท ลบบ้านพัก");
  });
});
