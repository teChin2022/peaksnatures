// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { House } from "lucide-react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FullScreenMenu, type MenuGroup } from "@/components/full-screen-menu";
import { withIntl } from "../../test/helpers/intl";

// LanguageSwitcherIcon refreshes through the App Router, which a test renderer has no instance of.
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

// Tells React this is a test renderer, so act() flushes effects without warning.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
const scrollIntoView = vi.fn();

function mockReducedMotion(reduce: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: reduce && query.includes("prefers-reduced-motion"),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia;
}

beforeEach(() => {
  vi.useFakeTimers();
  Element.prototype.scrollIntoView = scrollIntoView;
  scrollIntoView.mockClear();
  const section = document.createElement("section");
  section.id = "houses";
  document.body.append(section);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.getElementById("houses")?.remove();
  vi.useRealTimers();
});

const openMenu = (groups: MenuGroup[], action?: { label: string; href: string }) =>
  act(() => root.render(withIntl(createElement(FullScreenMenu, { open: true, onOpenChange: () => {}, title: "Baan", groups, action }))));

async function tapSectionLink() {
  openMenu([{ items: [{ icon: House, label: "Houses", href: "#houses" }] }]);
  const link = document.body.querySelector<HTMLAnchorElement>('a[href="#houses"]')!;
  await act(async () => link.click());
  await act(async () => vi.advanceTimersByTime(200));
}

describe("FullScreenMenu section links", () => {
  it("scroll smoothly by default", async () => {
    mockReducedMotion(false);
    await tapSectionLink();
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "start" });
  });

  // design-direction §7: reduced motion everywhere. Used by / and /[slug].
  it("jump without animation when the visitor asks for reduced motion", async () => {
    mockReducedMotion(true);
    await tapSectionLink();
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "auto", block: "start" });
  });
});

// Redesign 2026-12-27 (owner's pick): a panel with the name, the language switch and grouped rows.
describe("FullScreenMenu panel", () => {
  const row = (label: string) => ({ icon: House, label, href: `/${label}` });

  it("shows the name and the language switch on its top row, then each group under its heading, and the button last", () => {
    openMenu([{ items: [row("details")] }, { heading: "My booking", items: [row("check-in"), row("review")] }], { label: "Book", href: "/book" });
    const dialog = document.body.querySelector('[role="dialog"]')!;
    expect(dialog.querySelector("h2")!.textContent).toBe("Baan");
    expect(dialog.querySelector('button[title="เปลี่ยนภาษา"]')).not.toBeNull();
    const heading = dialog.querySelector("h3")!;
    expect(heading.textContent).toBe("My booking");
    expect([...heading.parentElement!.querySelectorAll("a")].map((a) => a.textContent)).toEqual(["check-in", "review"]);
    expect([...dialog.querySelectorAll("a")].at(-1)!.textContent).toBe("Book");
  });

  it("is only as tall as its list, never the whole screen", () => {
    openMenu([{ items: [row("details")] }]);
    const cls = document.body.querySelector('[role="dialog"]')!.className;
    expect(cls).toMatch(/(^| )h-auto( |$)/);
    expect(cls).toContain("max-h-[100svh]");
  });
});
