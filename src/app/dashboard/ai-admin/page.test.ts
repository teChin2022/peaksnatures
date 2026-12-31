// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withIntl } from "../../../../test/helpers/intl";

const h = vi.hoisted(() => ({ fetch: vi.fn(), push: vi.fn(), toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: h.push }) }));
vi.mock("next/link", () => ({
  default: ({ children, ...props }: { children: unknown; href: string }) => createElement("a", props, children as never),
}));
vi.mock("sonner", () => ({ toast: h.toast }));

import type { PageData } from "./data";
import GuestAiPage from "./page";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SETTINGS: NonNullable<PageData["settings"]> = {
  host_id: "host-1", status: "approved", requested_at: "2026-12-27T18:00:00Z", decided_at: null,
  enabled: true, can_answer: true, can_set_dates: true, can_suggest_houses: true, can_navigate: true,
  instructions: "จอดรถได้ 3 คัน", daily_reply_cap: 50,
};
const PAGE: PageData = {
  settings: SETTINGS, pricePerReply: 0.5, usage: { today: 12, month: 1318, monthCost: 166 },
  stop: null, walletAfter: 1840, walletFloor: 300, missing: ["faq", "info"], slug: "pine-creek", phone: "081-234-5678",
};
const page = (over: Partial<PageData> = {}, settings: Partial<typeof SETTINGS> = {}) => ({ ...PAGE, settings: { ...SETTINGS, ...settings }, ...over });

let container: HTMLDivElement;
let root: Root;
type Reply = { status?: number; body?: unknown };
const answer = ({ status = 200, body }: Reply) => ({ ok: status < 400, status, json: async () => body });

/** Opens the page on what each read answers, in turn (the last one again). Writes answer from `h.writes`. */
let writes: (Reply | Error | Promise<Reply>)[];
async function open(...reads: Reply[]) {
  h.fetch.mockImplementation(async (_url: string, init?: RequestInit) => {
    if (!init?.method) return answer(reads.length > 1 ? reads.shift()! : reads[0]);
    const reply = await writes.shift();
    if (!reply || reply instanceof Error) throw reply ?? new Error("unexpected write");
    return answer(reply);
  });
  await act(async () => root.render(withIntl(createElement(GuestAiPage))));
  await act(async () => {});
}

const text = (el: Element | null = document.body) => el?.textContent ?? "";
const named = (name: string) => [...document.querySelectorAll<HTMLElement>("button, a")].find((el) => text(el).trim() === name);
const press = async (el: HTMLElement | string | undefined) => {
  const target = typeof el === "string" ? named(el) : el;
  if (!target) throw new Error(`nothing to press: ${el}`);
  await act(async () => target.click());
  await act(async () => {});
};
const toggle = (name: string) => document.getElementById(`ai-${name}`) as HTMLButtonElement;
const isOn = (name: string) => toggle(name).getAttribute("aria-checked") === "true";
const note = () => document.getElementById("ai-note") as HTMLTextAreaElement;
const type = (value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(note(), value);
  note().dispatchEvent(new Event("input", { bubbles: true }));
});
const sent = () => h.fetch.mock.calls.filter(([, init]) => init?.method).map(([, init]) => [init.method, init.body && JSON.parse(init.body)]);
const sample = () => document.querySelector("aside")!;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-28T18:00:00Z")); // the 29th in Bangkok
  vi.stubGlobal("fetch", h.fetch);
  writes = [];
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

describe("before it is approved", () => {
  it("offers the request with what a reply costs, then shows the wait", async () => {
    await open({ body: { ...PAGE, settings: null, stop: null } });
    expect(text()).toContain("ค่าบริการ ฿0.50 ต่อคำตอบ");
    writes = [{ status: 201, body: { settings: { ...SETTINGS, status: "requested" } } }];
    await press("ขอเปิดใช้ผู้ช่วย AI");

    expect(sent()).toEqual([["POST", undefined]]);
    // Asked at 01:00 on the 28th in Bangkok, still the 27th in UTC.
    expect(text()).toContain("ส่งแล้ว 28 ธ.ค. 2569");
    expect(named("ขอเปิดใช้ผู้ช่วย AI")).toBeUndefined();
    expect(document.activeElement?.id).toBe("ai-request");
    expect(h.toast.success).toHaveBeenCalledWith("ส่งคำขอแล้ว");
  });

  it("offers a new request and an email to the team after a rejection", async () => {
    await open({ body: page({ pricePerReply: 0 }, { status: "rejected" }) });
    expect(named("ส่งคำขออีกครั้ง")).toBeDefined();
    expect(named("ติดต่อทีมงาน")?.getAttribute("href")).toMatch(/^mailto:support@peaksnature\.com\?subject=/);
    expect(text()).toContain("ช่วงทดลอง ยังไม่มีค่าบริการ");
  });

  it("reads the page again when the request was answered meanwhile", async () => {
    await open({ body: { ...PAGE, settings: null } }, { body: page() });
    writes = [{ status: 409, body: {} }];
    await press("ขอเปิดใช้ผู้ช่วย AI");
    expect(h.toast.error).toHaveBeenCalledWith("สถานะเปลี่ยนแล้ว โหลดข้อมูลใหม่ให้แล้ว");
    expect(isOn("enabled")).toBe(true);
  });

  it("only explains while suspended: no switches, no request, no sample", async () => {
    await open({ body: page({}, { status: "suspended" }) });
    expect(text()).toContain("ทีมงานระงับผู้ช่วยของคุณชั่วคราว");
    expect(document.querySelector("[role=switch], aside")).toBeNull();
    expect(named("ส่งคำขออีกครั้ง")).toBeUndefined();
    expect(named("ติดต่อทีมงาน")).toBeDefined();
  });
});

describe("on or off, and what it did", () => {
  it("shows today against the limit, the month and its cost", async () => {
    await open({ body: page() });
    expect(text(document.querySelector("dl"))).toBe("วันนี้ตอบแล้ว12 จาก 50 ครั้งเดือนนี้ตอบแล้ว1,318 ครั้งค่าบริการเดือนนี้฿166฿0.50 ต่อคำตอบ");
    expect(text()).toContain("เปิดอยู่");
    expect(named("ลองถามเอง")?.getAttribute("href")).toBe("/pine-creek/book");
  });

  it("is free during the trial, with nothing about the wallet", async () => {
    await open({ body: page({ pricePerReply: 0 }) });
    expect(text(document.querySelector("dl"))).toContain("ค่าบริการฟรีช่วงทดลอง");
    expect(named("ดูในกระเป๋าเงิน")).toBeUndefined();
  });

  it("still off: what it would do and cost, and no link to try it", async () => {
    await open({ body: page({ usage: { today: 0, month: 0, monthCost: 0 }, stop: "wallet_low" }, { enabled: false }) });
    expect(text(document.querySelector("dl"))).toBe("ตอบได้วันละ50 ครั้งทีมงานเป็นผู้กำหนดค่าบริการ฿0.50ต่อคำตอบ");
    expect(named("ลองถามเอง")).toBeUndefined();
    // Nothing has stopped: the host has not turned it on.
    expect(text()).not.toContain("หยุดชั่วคราว");
    expect(text()).not.toContain("เงินในกระเป๋าไม่พอ");
  });

  it.each([
    [{ stop: "host_cap" }, "วันนี้ตอบครบ 50 ครั้งแล้ว", "ขอเพิ่มจำนวนต่อวัน", "mailto:"],
    [{ stop: "platform_cap" }, "วันนี้ผู้ช่วยของทุกที่พักตอบครบจำนวนแล้ว", null, ""],
    [{ stop: "wallet_low", walletAfter: 284 }, "ถ้าตอบอีกครั้งจะเหลือ ฿284 แพลนค่าคอมมิชชั่นต้องเหลืออย่างน้อย ฿300", "เติมเงิน", "/dashboard/wallet?topup=1"],
    [{ stop: "wallet_low", walletAfter: -1, walletFloor: 0 }, "เงินที่เหลือไม่พอสำหรับคำตอบถัดไป", "เติมเงิน", "/dashboard/wallet?topup=1"],
    [{ stop: "platform_off" }, "ทีมงานหยุดผู้ช่วยทุกที่พักชั่วคราว", null, ""],
  ] as [Partial<PageData>, string, string | null, string][])("says why it stopped and what to do: %j", async (over, why, action, href) => {
    await open({ body: page(over) });
    expect(text()).toContain("หยุดชั่วคราว");
    expect(text()).toContain(why);
    expect(named("ลองถามเอง")).toBeUndefined();
    if (action) expect(named(action)?.getAttribute("href")).toContain(href);
  });
});

describe("switches", () => {
  it("moves at once, saves only itself, and changes the guest's sample", async () => {
    await open({ body: page() });
    expect(text(sample())).toContain("เลือกวันให้แล้ว: ส. 9 ม.ค. – อา. 10 ม.ค.");
    let finish!: (reply: Reply) => void;
    writes = [new Promise<Reply>((resolve) => (finish = resolve))];
    await press(toggle("can_set_dates"));
    expect(isOn("can_set_dates")).toBe(false);
    expect(text(sample())).not.toContain("เลือกวันให้แล้ว");

    await act(async () => finish({ body: { settings: { ...SETTINGS, can_set_dates: false } } }));
    expect(isOn("can_set_dates")).toBe(false);
    expect(sent()).toEqual([["PATCH", { can_set_dates: false }]]);
  });

  it("goes back when the save fails, without losing another that worked", async () => {
    await open({ body: page() });
    writes = [{ body: { settings: { ...SETTINGS, can_navigate: false } } }, { status: 500 }];
    // Both before either is answered: they are saved one after the other.
    await act(async () => {
      toggle("can_navigate").click();
      toggle("can_answer").click();
    });
    await act(async () => {});
    expect(sent()).toEqual([["PATCH", { can_navigate: false }], ["PATCH", { can_answer: false }]]);
    expect([isOn("can_navigate"), isOn("can_answer")]).toEqual([false, true]);
    expect(h.toast.error).toHaveBeenCalledWith("บันทึกไม่สำเร็จ ลองอีกครั้ง");
  });

  it("points to the main switch once every ability is off", async () => {
    await open({ body: page({}, { can_answer: false, can_set_dates: false, can_suggest_houses: false, can_navigate: false }) });
    expect(text()).toContain("ปิดครบทุกข้อแล้ว");
    expect(text(sample())).toContain("ผู้ช่วยไม่มีอะไรให้ตอบ");
  });
});

describe("what it answers from", () => {
  it("links to the empty homestay topics, and to none when they are filled in", async () => {
    await open({ body: page({ missing: ["info"] }) });
    const rows = [...document.querySelectorAll('a[href="/dashboard/homestay"]')].map(text);
    expect(rows).toEqual(["ข้อมูลสำคัญก่อนเข้าพักยังไม่มี เช่น วิธีเดินทาง และของที่ควรเตรียม"]);
  });

  it("saves the note trimmed, and only once it changed", async () => {
    await open({ body: page() });
    const save = named("บันทึก") as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    await type("  รับสุนัขตัวเล็ก  ");
    expect(text()).toContain("มีการแก้ไขที่ยังไม่บันทึก");
    writes = [{ body: { settings: { ...SETTINGS, instructions: "รับสุนัขตัวเล็ก" } } }];
    await press(save);
    expect(sent()).toEqual([["PATCH", { instructions: "รับสุนัขตัวเล็ก" }]]);
    expect(note().value).toBe("รับสุนัขตัวเล็ก");
    expect(text()).not.toContain("มีการแก้ไขที่ยังไม่บันทึก");
    expect(h.toast.success).toHaveBeenCalledWith("บันทึกแล้ว ผู้ช่วยใช้ข้อความนี้ทันที");
  });

  it("keeps what was typed when the save fails, and drops it on cancel", async () => {
    await open({ body: page() });
    await type("รับสุนัขตัวเล็ก");
    writes = [new Error("offline")];
    await press("บันทึก");
    expect(h.toast.error).toHaveBeenCalledWith("บันทึกไม่สำเร็จ ข้อความยังอยู่ ลองอีกครั้ง");
    expect(note().value).toBe("รับสุนัขตัวเล็ก");
    await press("ยกเลิก");
    expect(note().value).toBe("จอดรถได้ 3 คัน");
  });

  it("warns about a link or a long number, but not the host's own phone", async () => {
    await open({ body: page() });
    const warning = () => text(document.getElementById("ai-note-unsafe"));
    expect(warning()).toBe("");
    await type("แผนที่ maps.app/abc");
    expect(warning()).toContain("มีลิงก์หรือตัวเลขยาว");
    await type("โทรร้าน 053-123-4567");
    expect(warning()).toContain("มีลิงก์หรือตัวเลขยาว");
    await type("โทรหาเรา 0812345678 พักได้ 6 ท่าน 3,800 บาท");
    expect(warning()).toBe("");
  });

  it("asks before leaving with a note that is not saved", async () => {
    await open({ body: page() });
    const away = () => document.querySelector<HTMLElement>('a[href="/dashboard/wallet"]')!;
    await type("รับสุนัขตัวเล็ก");
    await press(away());
    expect(text(document.querySelector("[role=dialog]"))).toContain("ข้อความถึงผู้ช่วยที่แก้ไว้จะหายไป");
    await press("อยู่ต่อ");
    expect(h.push).not.toHaveBeenCalled();
    expect(note().value).toBe("รับสุนัขตัวเล็ก");
    await press(away());
    await press("ออกโดยไม่บันทึก");
    expect(h.push).toHaveBeenCalledWith("/dashboard/wallet");
  });
});

it("offers a retry when the page cannot load", async () => {
  await open({ status: 500 }, { body: page() });
  expect(text(document.querySelector("[role=alert]"))).toContain("โหลดข้อมูลผู้ช่วย AI ไม่สำเร็จ");
  await press("ลองอีกครั้ง");
  expect(isOn("enabled")).toBe(true);
});
