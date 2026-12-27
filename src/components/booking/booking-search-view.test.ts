// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BookingSearchView, type BookingSearchViewMode } from "@/components/booking/booking-search-view";

/** The change-booking and check-in/out view: what each state offers. The requests themselves are in e2e/. */

const h = vi.hoisted(() => ({ mobile: false }));
vi.mock("next-intl", async () => (await import("../../../test/helpers/booking-cart")).intlKeys());
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/use-is-mobile", () => ({ useIsMobile: () => h.mobile }));
// The code a phone would read, as text.
vi.mock("qrcode.react", () => ({
  QRCodeSVG: ({ value }: { value: string }) => createElement("svg", { "data-qr": value }),
  QRCodeCanvas: ({ value }: { value: string }) => createElement("canvas", { "data-qr": value }),
}));
vi.mock("@marsidev/react-turnstile", async () => {
  const { useEffect } = await import("react");
  return { Turnstile: ({ onSuccess }: { onSuccess: (token: string) => void }) => void useEffect(() => onSuccess("token")) };
});
vi.mock("motion/react", () => ({
  motion: { div: ({ children }: { children: ReactNode }) => createElement("div", null, children) },
  AnimatePresence: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/lib/supabase/client", async () => {
  const { createQueryBuilder } = await import("../../../test/helpers/supabase");
  return { createClient: () => ({ from: () => createQueryBuilder({ data: [] }) }) };
});

const booking = (over: Record<string, unknown> = {}) => ({
  id: "b0000000-0000-4000-8000-00000000e2e0", guest_name: "คุณนภา", guest_email: "g@example.com", guest_phone: "0898765432",
  check_in: "2026-12-26", check_out: "2026-12-27", num_guests: 2, total_price: 3000, amount_paid: 3000, payment_type: "full",
  status: "confirmed", room_id: "house-a", group_id: null, room_name: "บ้านริมธาร", checked_in_at: null, checked_out_at: null,
  created_at: "2026-12-01T00:00:00Z", selected_options: null, has_review: false, pending_date_change: null, ...over,
});
const PRICE = { preview: true, new_total_price: 4500, price_difference: 1500, additional_payment: 1500, amount_paid: 3000, deposit_available: false, new_deposit: 0, full_outstanding: 1500 };

let box: HTMLDivElement;
let root: Root;
let found: unknown[];
let preview: Record<string, unknown>;
let bookedRanges: { id: string; room_id: string; check_in: string; check_out: string }[];

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 24, 9), toFake: ["Date"] });
  vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "site-key");
  h.mobile = false;
  preview = PRICE;
  bookedRanges = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const body = url.includes("/search") ? { bookings: found, cancellation_days: 0 } : url.includes("/change-dates") ? preview : url.includes("/availability") ? { bookedRanges } : {};
    return new Response(JSON.stringify(body), { status: 200 });
  }));
  URL.createObjectURL = vi.fn(() => "blob:slip");
  Element.prototype.scrollIntoView = vi.fn();
  box = document.createElement("div");
  document.body.append(box);
  root = createRoot(box);
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const button = (label: string) => [...box.querySelectorAll("button")].find((b) => b.textContent!.trim() === label);
const press = (el: HTMLElement | undefined) => act(async () => el!.click());
const day = (iso: string) => box.querySelector<HTMLButtonElement>(`button[data-day="${iso}"]`)!;
const codes = () => [...box.querySelectorAll("[data-qr]")].map((el) => el.getAttribute("data-qr")!);
const type = (input: HTMLInputElement, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });

async function find(mode: BookingSearchViewMode, bookings: unknown[], props: Record<string, unknown> = {}) {
  found = bookings;
  act(() => root.render(createElement(BookingSearchView, { mode, homestayId: "hs-1", homestaySlug: "baan-doi", promptpayId: "0812345678", ...props })));
  const [phone, email] = box.querySelectorAll("input");
  type(phone, "0898765432");
  type(email, "g@example.com");
  await press(button("search"));
}
async function chooseNewStay() {
  await press(button("changeDates"));
  await press(day("2026-12-28"));
  await press(day("2026-12-29"));
}

describe("the booking card", () => {
  it("names the house, the guest, the booking code and what was paid", async () => {
    await find("check-in-out", [booking({ payment_type: "deposit", amount_paid: 1000 })]);
    expect(box.querySelector("section:nth-of-type(2) h2")!.textContent).toBe("บ้านริมธาร");
    const rows = [...box.querySelectorAll("dl > div")].map((row) => [...row.children].map((c) => c.textContent));
    expect(rows).toEqual([["fullName", "คุณนภา"], ["quickCodeLabel", "b0000000"], ["stayTotal", "฿3,000"], ["amountPaid", "฿1,000"], ["remainingBalance", "฿2,000"]]);
  });

  it("says so when nothing is found, and offers no booking", async () => {
    await find("check-in-out", []);
    expect(box.querySelector('[role="status"]')!.textContent).toBe("noResults");
    expect(box.querySelector("dl")).toBeNull();
  });
});

describe("paying the balance", () => {
  const due = () => booking({ payment_type: "deposit", amount_paid: 1000, checked_in_at: "2026-12-24T05:00:00Z" });

  it("asks how, shows where to pay, then takes the slip in its place", async () => {
    await find("check-in-out", [due()]);
    await press(button("payRemaining:2,000"));
    await press(button("payViaTransfer"));
    expect(codes()).toHaveLength(1);
    expect(button("payRemaining:2,000")).toBeUndefined();

    const input = box.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, "files", { value: [new File(["x"], "slip.jpg", { type: "image/jpeg" })], configurable: true });
    act(() => void input.dispatchEvent(new Event("change", { bubbles: true })));
    expect(box.querySelector("img")!.getAttribute("src")).toBe("blob:slip");
    expect(codes()).toHaveLength(0);
    expect(button("payRemaining:2,000")!.disabled).toBe(false);
    expect(button("checkOut")!.disabled).toBe(true);

    await press(button("removeSlip"));
    expect(codes()).toHaveLength(1);
  });

  it("on a phone, saves the code and takes the slip under the last step", async () => {
    h.mobile = true;
    await find("check-in-out", [due()], { hostName: "Napa" });
    await press(button("payRemaining:2,000"));
    await press(button("payViaTransfer"));
    // The balance, not the whole stay: "2000.00" in the amount's field.
    expect(codes()).toEqual([expect.stringContaining("54072000.00")]);
    expect(button("saveQrImage")).toBeDefined();
    expect(box.textContent).toContain("promptpayHost:Napa");
    expect([...box.querySelectorAll("li")].at(-1)!.textContent).toBe("phoneStepTransferuploadSlip");
  });

  it("keeps the phone's steps off a computer", async () => {
    await find("check-in-out", [due()]);
    await press(button("payRemaining:2,000"));
    await press(button("payViaTransfer"));
    expect(box.textContent).not.toContain("phoneStep");
    expect(button("saveQrImage")).toBeUndefined();
  });

  it("shows the bank account when the host takes transfers that way", async () => {
    await find("check-in-out", [due()], { paymentDisplay: "bank", bankName: "KBank", bankAccountNumber: "123-4", bankAccountName: "Napa" });
    await press(button("payRemaining:2,000"));
    await press(button("payViaTransfer"));
    expect(codes()).toHaveLength(0);
    expect(box.textContent).toContain("123-4");
  });
});

describe("changing the dates", () => {
  it("offers nothing to send until the new stay has both days", async () => {
    await find("change-booking", [booking()]);
    await press(button("changeDates"));
    await press(day("2026-12-28"));
    expect(button("submitDateChange")).toBeUndefined();
    await press(day("2026-12-29"));
    expect(button("dcConfirmPaySubmit:1,500")!.disabled).toBe(true);
  });

  // 2026-12-27: the guest's own booking closed its nights, so a stay could not be extended or shifted by one.
  it("keeps the guest's own nights open, and everybody else's closed", async () => {
    const own = booking();
    bookedRanges = [
      { id: own.id, room_id: "house-a", check_in: "2026-12-26", check_out: "2026-12-27" },
      { id: "somebody-else", room_id: "house-a", check_in: "2026-12-29", check_out: "2026-12-30" },
    ];
    await find("change-booking", [own]);
    await press(button("changeDates"));
    expect(day("2026-12-26").disabled).toBe(false);
    expect(day("2026-12-29").disabled).toBe(true);

    // One night longer.
    await press(day("2026-12-26"));
    await press(day("2026-12-28"));
    expect(button("dcConfirmPaySubmit:1,500")).toBeDefined();
  });

  it("says so when the guest picks the stay they already have, and asks the server nothing", async () => {
    await find("change-booking", [booking()]);
    await press(button("changeDates"));
    await press(day("2026-12-26"));
    await press(day("2026-12-27"));
    expect(box.textContent).toContain("dcSameStay");
    expect(button("submitDateChange")!.disabled).toBe(true);
    expect(vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes("/change-dates"))).toEqual([]);

    await press(day("2026-12-28"));
    await press(day("2026-12-29"));
    expect(box.textContent).not.toContain("dcSameStay");
    expect(button("dcConfirmPaySubmit:1,500")).toBeDefined();
  });

  it("puts the homestay's address in the phone's slip link", async () => {
    await find("change-booking", [booking()]);
    await chooseNewStay();
    const link = codes().find((c) => c.includes("/upload-slip/"))!;
    expect(new URL(link).pathname).toMatch(/^\/upload-slip\/[0-9a-f-]{36}$/);
    expect(new URL(link).searchParams.get("h")).toBe("baan-doi");
  });

  it("has no phone link on a phone, only the payment code to save", async () => {
    h.mobile = true;
    await find("change-booking", [booking()]);
    await chooseNewStay();
    expect(codes()).toHaveLength(1);
    expect(codes()[0]).not.toContain("/upload-slip/");
    expect(button("saveQrImage")).toBeDefined();
  });

  it("writes a cheaper stay's difference with a minus, and waits for the guest to accept no refund", async () => {
    preview = { ...PRICE, new_total_price: 2400, price_difference: -600, additional_payment: 0, full_outstanding: 0 };
    await find("change-booking", [booking()]);
    await chooseNewStay();
    expect(box.textContent).toContain("−฿600");
    expect(button("submitDateChange")!.disabled).toBe(true);
    await press(box.querySelector<HTMLInputElement>('input[type="checkbox"]')!);
    expect(button("submitDateChange")!.disabled).toBe(false);
  });
});
