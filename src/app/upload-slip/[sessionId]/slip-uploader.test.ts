// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SlipUploader } from "./slip-uploader";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let box: HTMLDivElement;
let root: Root;
const send = vi.fn();
const SLIP = new File(["slip"], "slip.jpg", { type: "image/jpeg" });

beforeEach(() => {
  vi.stubGlobal("fetch", send);
  URL.createObjectURL = vi.fn(() => "blob:slip");
  URL.revokeObjectURL = vi.fn();
  box = document.createElement("div");
  document.body.append(box);
  root = createRoot(box);
  act(() => root.render(createElement(SlipUploader, { sessionId: "session-1" })));
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
  send.mockReset();
  vi.unstubAllGlobals();
});

const button = (label: string) => [...box.querySelectorAll("button")].find((b) => b.textContent === label);
const choose = (file: File) => {
  const input = box.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  act(() => void input.dispatchEvent(new Event("change", { bubbles: true })));
};
const press = (label: string) => act(async () => button(label)!.click());

describe("SlipUploader", () => {
  it("sends the chosen slip, then says the computer still has to confirm", async () => {
    send.mockResolvedValue({ ok: true });
    expect(button("send")).toBeUndefined();
    choose(SLIP);
    expect(box.querySelector("img")!.getAttribute("src")).toBe("blob:slip");
    await press("send");

    expect(send).toHaveBeenCalledTimes(1);
    const [url, init] = send.mock.calls[0];
    expect(url).toBe("/api/slip-upload/session-1");
    expect(init.method).toBe("POST");
    expect((init.body as FormData).get("slip")).toBeInstanceOf(File);
    expect(box.textContent).toContain("doneTitle");
    expect(box.textContent).toContain("nextTitle");
  });

  it.each([
    ["the server refuses it", () => send.mockResolvedValueOnce({ ok: false })],
    ["the phone is offline", () => send.mockRejectedValueOnce(new Error("offline"))],
  ])("keeps the slip and offers to send it again when %s", async (_why, fail) => {
    fail();
    choose(SLIP);
    await press("send");
    expect(box.querySelector('[role="alert"]')!.textContent).toBe("error");
    expect(box.querySelector("img")).not.toBeNull();

    send.mockResolvedValueOnce({ ok: true });
    await press("sendAgain");
    expect(box.textContent).toContain("doneTitle");
  });

  it("goes back to choosing when the slip is removed", async () => {
    choose(SLIP);
    await press("removeSlip");
    expect(button("chooseFromGallery")).toBeDefined();
    expect(button("send")).toBeUndefined();
  });
});
