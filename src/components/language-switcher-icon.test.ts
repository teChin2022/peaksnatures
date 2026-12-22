// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageSwitcherIcon } from "@/components/language-switcher-icon";

const intl = vi.hoisted(() => ({ locale: "th" }));
const refresh = vi.hoisted(() => vi.fn());
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key, useLocale: () => intl.locale }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  intl.locale = "th";
  refresh.mockClear();
  document.cookie = "locale=;path=/;max-age=0";
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const render = (scrolled = true) => act(() => root.render(createElement(LanguageSwitcherIcon, { scrolled })));
const button = () => container.querySelector("button")!;
const bold = () => [...button().querySelectorAll("span")].filter((s) => s.className.includes("font-semibold")).map((s) => s.textContent);

// Critique 2026-12-15 (F19): flag emoji named countries, not languages, and drew as letters on Windows. Owner: a
// "TH / EN" text button on every guest page, one tap to switch.
describe("LanguageSwitcherIcon", () => {
  it("reads TH / EN, the current language in full weight, and says what it does", () => {
    render();
    expect(button().textContent).toBe("languageAria TH / EN");
    expect(bold()).toEqual(["TH"]);
    expect(button().querySelector(".sr-only")!.textContent).toBe("languageAria ");
    expect(container.textContent).not.toMatch(/\u{1F1F9}|\u{1F1FA}/u);
  });

  it("over the hero photo shows the other language in full white: white/80 fell to 3.7:1 on a light photo (critique 2026-12-16, F33)", () => {
    render(false);
    const en = [...button().querySelectorAll("span")].find((s) => s.textContent === "EN")!;
    expect(en.className).toMatch(/(^|\s)text-white(\s|$)/);
    expect(en.className).not.toContain("text-white/");
  });

  it("switches to the other language in one tap, no menu", () => {
    render();
    act(() => button().click());
    expect(document.cookie).toContain("locale=en");
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[role="menu"]')).toBeNull();
  });

  it("goes back to Thai from English", () => {
    intl.locale = "en";
    render();
    expect(bold()).toEqual(["EN"]);
    act(() => button().click());
    expect(document.cookie).toContain("locale=th");
  });

  it("uses Mist Ridge colours on the solid header and white over the hero photo", () => {
    render(true);
    expect(button().className).toContain("text-ink");
    expect(button().className).not.toMatch(/earth|brand/);
    render(false);
    expect(button().className).toContain("text-white");
  });

  // Redesign 2026-12-20: the landing's top is a photo below lg and light Mist from lg, so its switcher turns ink there.
  it("turns ink from lg over the landing's light top, and stays white below it", () => {
    act(() => root.render(createElement(LanguageSwitcherIcon, { scrolled: false, inkFromLg: true })));
    expect(button().className).toMatch(/(^|\s)text-white(\s|$)/);
    expect(button().className).toContain("lg:text-ink");
    const en = [...button().querySelectorAll("span")].find((s) => s.textContent === "EN")!;
    expect(en.className).toContain("lg:text-ink-2");
    render(false);
    expect(button().className).not.toContain("lg:text-ink");
  });
});
