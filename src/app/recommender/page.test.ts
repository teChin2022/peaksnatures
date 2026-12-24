// @vitest-environment happy-dom
import { act } from "react";
import { createTranslator } from "next-intl";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import th from "../../../messages/th.json";
import { withIntl } from "../../../test/helpers/intl";

const mocks = vi.hoisted(() => ({ locale: "th" as "th" | "en", error: vi.fn(), success: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: "recommenderStats" | "recommenderStats.faq" | "recommenderStats.howItWorks") =>
    createTranslator({ locale: mocks.locale, messages: mocks.locale === "th" ? th : en, namespace }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { error: mocks.error, success: mocks.success } }));

import { FaqAccordion } from "@/components/recommender/FaqAccordion";
import { HowItWorks } from "@/components/recommender/HowItWorks";
import { createElement } from "react";
import { RecommenderClient } from "./RecommenderClient";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let box: HTMLDivElement;
let root: Root;
const fetchMock = vi.fn();
const writeText = vi.fn();

beforeEach(() => {
  mocks.locale = "th";
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(navigator, "clipboard", "get").mockReturnValue({ writeText } as unknown as Clipboard);
  writeText.mockResolvedValue(undefined);
  box = document.createElement("div");
  document.body.append(box);
  root = createRoot(box);
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
  vi.unstubAllGlobals();
});

const show = (locale: "th" | "en" = "th") =>
  act(() => root.render(withIntl(createElement(RecommenderClient, { emptyState: createElement("p", { id: "how" }, "how") }), locale)));
const answer = (body: unknown, ok = true) => fetchMock.mockResolvedValue({ ok, json: async () => body });
async function search(phone: string) {
  const input = box.querySelector("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, phone);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => {
    box.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}
const flat = (el: Element | null) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

const code = (over: object) => ({ id: "a", code: "NOKTRIP", homestay_name: "Baan A", homestay_slug: "baan-a", total_redemptions: 6, total_commission: 1800, paid_commission: 1200, pending_commission: 600, ...over });
const use = (over: object) => ({ id: "1", code: "NOKTRIP", homestay_name: "Baan A", commission_amount: 300, payout_status: "pending", created_at: "2026-12-18T10:00:00+07:00", ...over });

describe("/recommender search", () => {
  it("shows the totals, each code and each use, with paid and pending named in words", async () => {
    answer({
      ok: true,
      codes: [code({}), code({ id: "b", code: "NOK10", homestay_name: "Baan B", homestay_slug: null, total_redemptions: 1, total_commission: 500, paid_commission: 500, pending_commission: 0 })],
      recent_activity: [use({}), use({ id: "2", payout_status: "cancelled", created_at: "2026-11-09T10:00:00+07:00" }), use({ id: "3", commission_amount: 0, created_at: "2026-11-08T10:00:00+07:00" })],
    });
    show();
    await search("081-234-5678");

    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ phone: "0812345678" });
    expect(box.querySelector("#how")).toBeNull();
    const [total, codes, activity] = box.querySelectorAll("section");
    expect(flat(total)).toContain("฿2,300ใช้ไป 7 ครั้ง · 2 รหัสจ่ายแล้ว ฿1,700รอจ่าย ฿600");
    const [first, second] = codes.querySelectorAll("li");
    expect(flat(first)).toContain("ใช้ไป 6 ครั้ง · ยอดรวมที่ได้ ฿1,800จ่ายแล้ว ฿1,200รอจ่าย ฿600");
    // Fully paid: nothing pending to mention; and a homestay without a page has no link to copy.
    expect(flat(second)).toContain("จ่ายแล้ว ฿500");
    expect(flat(second)).not.toContain("รอจ่าย");
    expect(second.querySelector("button")).toBeNull();
    expect([...activity.querySelectorAll("h3")].map(flat)).toEqual(["ธันวาคม 2569", "พฤศจิกายน 2569"]);
    // A use that earned nothing has no payout status.
    expect([...activity.querySelectorAll("li")].map((li) => flat(li.lastElementChild))).toEqual(["฿300รอจ่าย", "฿300ยกเลิก", "฿0"]);
  });

  it("draws no bar and no paid or pending line for a code nobody has used", async () => {
    answer({ ok: true, codes: [code({ total_redemptions: 0, total_commission: 0, paid_commission: 0, pending_commission: 0 })], recent_activity: [] });
    show("en");
    await search("0812345678");
    const [total, codes] = box.querySelectorAll("section");
    expect(flat(total)).toContain("Used 0 times · 1 code");
    expect(total.querySelector("[aria-hidden]")).toBeNull();
    expect(flat(codes)).not.toMatch(/Paid|Pending/);
    expect(box.querySelectorAll("section")).toHaveLength(2);
  });

  it("copies the homestay's link with the code in it", async () => {
    answer({ ok: true, codes: [code({ code: "A&B" })], recent_activity: [] });
    show();
    await search("0812345678");
    const button = box.querySelector<HTMLButtonElement>("li button")!;
    expect(button.getAttribute("aria-label")).toBe("คัดลอกลิงก์แนะนำ A&B");
    await act(async () => button.click());
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/baan-a?promo=A%26B`);
    expect(flat(button)).toBe(th.recommenderStats.copyDone);
  });

  it("says what to check when the number has no code", async () => {
    answer({ ok: true, codes: [], recent_activity: [] });
    show("en");
    await search("0812345678");
    expect(flat(box.querySelector("section"))).toBe(en.recommenderStats.noResults + en.recommenderStats.faq.a5);
  });

  it.each([
    ["a number that is too short", "12345", undefined, "errorInvalidPhone", 0],
    ["a number the server refuses", "0812345678", { ok: false, reason: "INVALID_PHONE" }, "errorInvalidPhone", 1],
    ["a failed lookup", "0812345678", { ok: false, reason: "INTERNAL" }, "errorGeneric", 1],
  ] as const)("reports %s and keeps the page", async (_name, phone, body, key, calls) => {
    if (body) answer(body, false);
    show();
    await search(phone);
    expect(fetchMock).toHaveBeenCalledTimes(calls);
    expect(mocks.error).toHaveBeenCalledWith(th.recommenderStats[key]);
    expect(box.querySelector("#how")).not.toBeNull();
    expect(box.querySelector<HTMLButtonElement>("form button")!.disabled).toBe(false);
  });
});

describe("/recommender before a search", () => {
  it.each(["th", "en"] as const)("explains the steps and opens the first question (%s)", async (locale) => {
    mocks.locale = locale;
    const html = renderToStaticMarkup(withIntl([await HowItWorks(), await FaqAccordion()].map((el, i) => createElement("div", { key: i }, el)), locale));
    box.innerHTML = html;
    const { howItWorks, faq } = (locale === "th" ? th : en).recommenderStats;
    const plain = (s: string) => s.replace(/<[^>]*>/g, "");
    for (const line of [...Object.values(howItWorks), faq.q1, faq.q2, faq.q3, faq.q4, faq.q5, faq.a1]) expect(flat(box)).toContain(plain(line));
    expect([...box.querySelectorAll("button")].map((b) => b.getAttribute("aria-expanded"))).toEqual(["true", "false", "false", "false", "false"]);
    expect(html).not.toMatch(/recommenderStats|&lt;/);
  });
});
