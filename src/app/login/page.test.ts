// @vitest-environment happy-dom
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn(), query: "" }));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: h.push, refresh: h.refresh }),
  useSearchParams: () => new URLSearchParams(h.query),
}));
vi.mock("next/link", () => ({
  default: ({ children, href }: { children: unknown; href: string }) => createElement("a", { href }, children as never),
}));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@marsidev/react-turnstile", () => ({
  Turnstile: ({ onSuccess }: { onSuccess: (t: string) => void }) => {
    useEffect(() => onSuccess("token"), [onSuccess]);
    return null;
  },
}));
vi.mock("@/components/otp-modal", () => ({
  default: ({ onVerify }: { onVerify: (c: string) => void }) =>
    createElement("button", { type: "button", onClick: () => onVerify("123456") }, "verify"),
}));

import LoginPage from "./page";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

async function type(id: string, value: string) {
  const input = container.querySelector<HTMLInputElement>(`#${id}`)!;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** Signs in; `otpRequired` false goes straight in, true goes through the code. */
async function signIn(otpRequired: boolean) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => ({
      ok: true,
      status: 200,
      json: async () => (url === "/api/auth/send-otp" ? { success: true, otpRequired } : { success: true }),
    })),
  );
  await act(async () => {
    root.render(createElement(LoginPage));
  });
  await type("email", "host@example.com");
  await type("password", "secret123");
  await act(async () => {
    container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  if (otpRequired) {
    const verify = [...document.querySelectorAll("button")].find((b) => b.textContent === "verify")!;
    await act(async () => verify.click());
  }
}

beforeEach(() => {
  h.push.mockReset();
  h.refresh.mockReset();
  h.query = "";
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("host login: where it goes after signing in", () => {
  it("returns to the dashboard page the middleware recorded", async () => {
    h.query = "next=%2Fdashboard%2Fbookings";
    await signIn(false);
    expect(h.push).toHaveBeenCalledWith("/dashboard/bookings");
  });

  it("goes to the dashboard with no next", async () => {
    await signIn(true);
    expect(h.push).toHaveBeenCalledWith("/dashboard");
  });

  // Open redirect: /login?next=https://evil.example sent a host off-site after a real login.
  it.each(["https://evil.example/dashboard", "//evil.example/dashboard", "/\\evil.example", "/admin"])(
    "never follows next=%s, with or without the code step",
    async (next) => {
      h.query = `next=${encodeURIComponent(next)}`;
      await signIn(false);
      expect(h.push).toHaveBeenLastCalledWith("/dashboard");

      act(() => root.unmount());
      root = createRoot(container);
      h.push.mockReset();
      await signIn(true);
      expect(h.push).toHaveBeenLastCalledWith("/dashboard");
    },
  );
});

describe("host login: a confirmation link that did not work", () => {
  const alert = () => container.querySelector('[role="alert"]')?.textContent;
  const sendAgain = () => [...container.querySelectorAll("button")].find((b) => b.textContent === "magicLinkButton");

  /** Submits the form; send-otp answers `code`, send-magic-link answers `linkOk`. */
  async function submitRefused(code: string, linkOk = true) {
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<unknown>>(async (url) =>
      url === "/api/auth/send-otp"
        ? { ok: false, status: 401, json: async () => ({ error: code }) }
        : { ok: linkOk, status: linkOk ? 200 : 500, json: async () => ({ success: linkOk }) },
    );
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => root.render(createElement(LoginPage)));
    await type("email", "host@example.com");
    await type("password", "secret123");
    await act(async () => {
      container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    return fetchMock;
  }

  // The callback sends every dead link here; the page used to say nothing.
  it("says so when the link failed, and only then", async () => {
    await act(async () => root.render(createElement(LoginPage)));
    expect(alert()).toBeUndefined();

    act(() => root.unmount());
    root = createRoot(container);
    h.query = "error=auth_failed";
    await act(async () => root.render(createElement(LoginPage)));
    expect(alert()).toBe("errorLinkFailed");
  });

  it("offers a new link to an unconfirmed email, and says it was sent", async () => {
    const fetchMock = await submitRefused("EMAIL_NOT_CONFIRMED");
    expect(alert()).toBe("errorEmailNotConfirmed");

    await act(async () => sendAgain()!.click());

    const [url, init] = fetchMock.mock.calls.at(-1)!;
    expect(url).toBe("/api/auth/send-magic-link");
    expect(JSON.parse(init.body as string)).toEqual({ email: "host@example.com" });
    expect(container.querySelector('[role="status"]')?.textContent).toBe("magicLinkSent");
    expect(alert()).toBeUndefined();
    expect(sendAgain()).toBeUndefined();
  });

  it("keeps the offer when sending fails, so the host can try again", async () => {
    await submitRefused("EMAIL_NOT_CONFIRMED", false);
    await act(async () => sendAgain()!.click());

    expect(alert()).toBe("errorGeneric");
    expect(sendAgain()).toBeDefined();
  });

  // Offering it here would tell a stranger which emails have an account (F-19).
  it("offers nothing on a wrong email or password", async () => {
    await submitRefused("INVALID_CREDENTIALS");
    expect(alert()).toBe("errorInvalidCredentials");
    expect(sendAgain()).toBeUndefined();
  });
});
