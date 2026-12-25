// @vitest-environment happy-dom
import { act, createElement, type ComponentProps, type Ref } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PhonePaySteps } from "@/components/booking/phone-pay-steps";

/** Paying on the phone that shows the page: keep the QR or the account number, open the banking app, come back. */

const h = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock("next-intl", async () => (await import("../../../test/helpers/booking-cart")).intlKeys());
vi.mock("@/lib/save-image", () => ({ saveCanvasImage: h.save }));
vi.mock("qrcode.react", () => ({
  QRCodeCanvas: ({ ref, value, marginSize, size }: { ref: Ref<HTMLCanvasElement>; value: string; marginSize: number; size: number }) =>
    createElement("canvas", { ref, "data-qr": value, "data-margin": marginSize, "data-size": size }),
}));

let box: HTMLDivElement;
let root: Root;
beforeEach(() => {
  h.save.mockClear();
  box = document.createElement("div");
  document.body.append(box);
  root = createRoot(box);
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const BANK = { name: "KBank", number: "123-4-56789-0", holder: "Napa" };
const show = (over: Partial<ComponentProps<typeof PhonePaySteps>> = {}) =>
  act(() => root.render(createElement(PhonePaySteps, { amount: 12500, promptpayId: "0812345678", bank: null, ...over })));
const steps = () => [...box.querySelectorAll("li > p")].map((p) => p.textContent);
const copyButton = (label: string) => box.querySelector<HTMLButtonElement>(`button[aria-label$="${label}"]`)!;
const press = (el: HTMLElement) => act(async () => el.click());

describe("PhonePaySteps", () => {
  it("saves the QR on screen as a picture named after the amount, with the border a scanner needs", async () => {
    show();
    expect(steps()).toEqual(["phoneStepSave", "phoneStepOpen", "phoneStepTransfer"]);
    const canvas = box.querySelector("canvas")!;
    expect(canvas.dataset.margin).toBe("4");
    // 54 is the amount's field in a Thai QR: 08 characters, "12500.00".
    expect(canvas.dataset.qr).toContain("540812500.00");
    await press([...box.querySelectorAll("button")].find((b) => b.textContent === "saveQrImage")!);
    expect(h.save.mock.calls).toEqual([[canvas, "promptpay-12500.png"]]);
  });

  // Links like scbeasy:// opened nothing on a real phone (2026-12-25): the guest opens the app, the page says how.
  it("has no link to a banking app, and says the QR works with any bank only when there is a QR", () => {
    show();
    expect(box.querySelectorAll("a")).toHaveLength(0);
    expect(box.textContent).toContain("phoneQrAnyBank");
    show({ bank: BANK });
    expect(box.querySelectorAll("a")).toHaveLength(0);
    expect(box.textContent).not.toContain("phoneQrAnyBank");
  });

  it("copies the account number and the amount as plain digits for a host who shows a bank account", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    vi.useFakeTimers();
    show({ bank: BANK });
    expect(steps()).toEqual(["phoneStepCopy", "phoneStepPaste", "phoneStepTransfer"]);
    expect(box.querySelector("canvas")).toBeNull();
    expect(box.textContent).toContain("123-4-56789-0");

    await press(copyButton("bankAccountNo"));
    expect(box.querySelector('[role="status"]')!.textContent).toBe("phoneCopied bankAccountNo");
    await press(copyButton("phoneAmount"));
    expect(writeText.mock.calls).toEqual([["1234567890"], ["12500"]]);

    act(() => void vi.advanceTimersByTime(4000));
    expect(copyButton("bankAccountNo").textContent).toBe("phoneCopy");
  });

  it("does not claim a copy that the browser refused", async () => {
    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn(async () => { throw new Error("denied"); }) } });
    show({ bank: BANK });
    await press(copyButton("bankAccountNo"));
    expect(copyButton("bankAccountNo").textContent).toBe("phoneCopy");
    expect(box.querySelector('[role="status"]')!.textContent).toBe("");
  });

  it("puts what the caller passes under the last step only", () => {
    show({ lastSteps: ["transfer", "tap placed"], children: createElement("b", null, "slip") });
    expect(steps()).toEqual(["phoneStepSave", "phoneStepOpen", "transfer", "tap placed"]);
    const items = [...box.querySelectorAll("li")];
    expect(items.map((li) => !!li.querySelector("b"))).toEqual([false, false, false, true]);
  });
});
