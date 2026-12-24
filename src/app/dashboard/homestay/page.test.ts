// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseMock, type QueryResponse } from "../../../../test/helpers/supabase";

const h = vi.hoisted(() => ({ createClient: vi.fn(), refreshGuestPages: vi.fn() }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key, useLocale: () => "th" }));
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/homestay", useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/lib/supabase/client", () => ({ createClient: h.createClient }));
vi.mock("@/lib/history-log-client", () => ({ logClientEvent: vi.fn() }));
vi.mock("@/lib/refresh-guest-pages", () => ({ refreshGuestPages: h.refreshGuestPages }));

import Page from "./page";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

async function render(tables: Record<string, QueryResponse | QueryResponse[]>) {
  h.createClient.mockReturnValue(createSupabaseMock({ user: { id: "owner-1" }, tables: { hosts: { data: { id: "host-1", name: "Doi" } }, ...tables } }));
  await act(async () => root.render(createElement(Page)));
  await act(async () => {});
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

// Re-critique 2026-12-16 (F2): the guest page now shows no map for a link that isn't a Maps embed; the host is told why.
describe("HomestayPage: the map link", () => {
  const field = () => container.querySelector<HTMLInputElement>("#homestay-mapEmbedUrl")!;
  const embed = "https://www.google.com/maps/embed?pb=!1m18!1m12!2d98.88!3d19.12";

  it("warns that a share link won't show a map, and previews no blank frame", async () => {
    await render({ homestays: { data: { id: "hs-1", slug: "baan", name: "Baan", map_embed_url: "https://maps.app.goo.gl/AbCdEf123" } } });
    expect(field().value).toBe("https://maps.app.goo.gl/AbCdEf123");
    expect(container.textContent).toContain("mapEmbedUrlNotEmbed");
    expect(container.querySelector("iframe")).toBeNull();
  });

  it("previews an embed link without a warning", async () => {
    await render({ homestays: { data: { id: "hs-1", slug: "baan", name: "Baan", map_embed_url: embed } } });
    expect(container.textContent).not.toContain("mapEmbedUrlNotEmbed");
    expect(container.querySelector("iframe")?.getAttribute("src")).toBe(embed);
  });
});

// A failed load used to open an empty "create homestay" form: saving it would make a second homestay.
describe("HomestayPage: when loading fails", () => {
  it("says the page did not load instead of offering to create a homestay", async () => {
    await render({ homestays: { error: { message: "boom" } } });
    expect(container.querySelector("[role=alert]")).not.toBeNull();
    expect(container.textContent).not.toContain("createTitle");
  });

  it("offers to create one only when the host really has none", async () => {
    await render({ homestays: { data: null } });
    expect(container.querySelector("[role=alert]")).toBeNull();
    expect(container.textContent).toContain("createTitle");
  });
});

// The deposit is what a guest pays now. It is written from the browser, so the page asks the server to clear the guests' cached copy.
describe("HomestayPage: guests see a change at once", () => {
  const homestays = { data: { id: "hs-1", slug: "baan", name: "Baan", description: "Hills", location: "Chiang Mai" } };
  const save = async () => {
    const tagline = container.querySelector<HTMLInputElement>("#homestay-tagline")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(tagline, "New");
      tagline.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const button = [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "save");
    if (!button) throw new Error("save button not found");
    await act(async () => button.click());
    await act(async () => {});
  };

  it("after the settings are saved", async () => {
    await render({ homestays });
    expect(h.refreshGuestPages).not.toHaveBeenCalled();
    await save();
    expect(h.refreshGuestPages).toHaveBeenCalledTimes(1);
  });

  it("even when the deposit half of the save fails, since the homestay half is written", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await render({ homestays, hosts: [{ data: { id: "host-1", name: "Doi" } }, { error: { message: "boom" } }] });
    await save();
    expect(h.refreshGuestPages).toHaveBeenCalledTimes(1);
  });
});

// RLS filters the host by the session, so the host read does not wait for getUser().
describe("Page: loading", () => {
  it("asks for the host without waiting for getUser()", async () => {
    const client = createSupabaseMock({ user: { id: "owner-1" } });
    client.auth.getUser.mockReturnValue(new Promise(() => {}));
    h.createClient.mockReturnValue(client);
    await act(async () => root.render(createElement(Page)));
    expect(client.from).toHaveBeenCalledWith("hosts");
  });
});
