// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => {
  const t = (key: string) => key;
  return { useTranslations: () => t };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));

import { useSlipFromPhone } from "./use-slip-file";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
const onFile = vi.fn();
const sent = vi.fn();
/** Given the address in the QR on every render. */
const onLink = vi.fn();
function Probe({ waiting }: { waiting: boolean }) {
  onLink(useSlipFromPhone(waiting, onFile));
  return null;
}
const render = (waiting: boolean) => act(async () => root.render(createElement(Probe, { waiting })));
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

beforeEach(() => {
  vi.useFakeTimers();
  root = createRoot(document.createElement("div"));
  sent.mockReturnValue({ uploaded: false });
  vi.stubGlobal("fetch", vi.fn(async (url: string) =>
    url.startsWith("/api/slip-upload/") ? { json: async () => sent() } : { blob: async () => new Blob(["x"], { type: "image/png" }) },
  ));
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("useSlipFromPhone", () => {
  it("asks nothing until it is waiting, nor after", async () => {
    await render(false);
    await wait(9000);
    expect(fetch).not.toHaveBeenCalled();
    await render(true);
    await wait(3000);
    expect(fetch).toHaveBeenCalledTimes(1);
    await render(false);
    await wait(9000);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("hands over the picture sent from the address in the QR, once", async () => {
    await render(true);
    await wait(3000);
    expect(onFile).not.toHaveBeenCalled();
    sent.mockReturnValue({ uploaded: true, url: "https://files.test/slip", filename: "from-phone.png" });
    await wait(9000);
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe(new URL(onLink.mock.lastCall![0]).pathname.replace("/upload-slip/", "/api/slip-upload/"));
    expect(onFile).toHaveBeenCalledOnce();
    expect(onFile.mock.calls[0][0]).toMatchObject({ name: "from-phone.png", type: "image/png" });
  });
});
