// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({ useTranslations: (ns: string) => (key: string) => `${ns}.${key}` }));
vi.mock("next/navigation", () => ({ useParams: () => ({ slug: "baan" }) }));
// next/font only works inside a Next build.
vi.mock("@/app/fonts", () => ({ anuphan: { variable: "font-anuphan" } }));

import { ErrorView } from "@/components/error-view";
import DashboardError from "@/app/dashboard/error";
import RootError from "@/app/error";
import GlobalError from "@/app/global-error";
import HomestayError from "@/app/[slug]/error";
import { GuestErrorView } from "@/components/guest-error-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const error = Object.assign(new Error("secret db detail"), { digest: "d1" });

describe.each([
  ["ErrorView", ErrorView],
  ["GuestErrorView", GuestErrorView],
])("%s", (_name, View) => {
  it("shows a generic message, retries, and links back", () => {
    const reset = vi.fn();
    act(() =>
      root.render(createElement(View, { title: "T", description: "D", retryLabel: "Retry", onRetry: reset, backHref: "/x", backLabel: "Back" })),
    );
    expect(container.querySelector("h1")?.textContent).toBe("T");
    act(() => (container.querySelector("button") as HTMLButtonElement).click());
    expect(reset).toHaveBeenCalledTimes(1);
    expect(container.querySelector("a")?.getAttribute("href")).toBe("/x");
  });
});

describe("error boundaries", () => {
  it("never show the error's own message", () => {
    act(() => root.render(createElement(RootError, { error, reset: () => {} })));
    expect(container.textContent).toContain("errorPage.title");
    expect(container.textContent).not.toContain("secret db detail");
    expect(container.querySelector("a")?.getAttribute("href")).toBe("/");
  });

  // Critique 2026-12-13: an error on a homestay's page sent its guest to the platform's home, a site they never visited.
  it("send a guest back to the homestay's own page", () => {
    act(() => root.render(createElement(HomestayError, { error, reset: () => {} })));
    expect(container.querySelector("a")?.getAttribute("href")).toBe("/baan");
    expect(container.textContent).not.toContain("secret db detail");
  });

  // Renders outside the intl provider, so it carries both languages itself.
  it("say it in Thai and English when the whole site fails", () => {
    const html = renderToStaticMarkup(createElement(GlobalError, { error, reset: () => {} }));
    for (const line of ["หน้านี้โหลดไม่สำเร็จ", "This page couldn&#x27;t load", "ลองอีกครั้ง · ", "Try again"]) expect(html).toContain(line);
    expect(html).toContain('href="/"');
    // The root layout sets the font, and it is gone here.
    expect(html).toMatch(/<body class="font-anuphan /);
    expect(html).not.toContain("secret db detail");
  });

  it("send a host back to the dashboard", () => {
    act(() => root.render(createElement(DashboardError, { error, reset: () => {} })));
    expect(container.querySelector("a")?.getAttribute("href")).toBe("/dashboard");
    expect(container.textContent).toContain("errorPage.dashboard");
  });
});
