// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseMock, type QueryResponse } from "../../../../test/helpers/supabase";

const h = vi.hoisted(() => ({ createClient: vi.fn(), refreshGuestPages: vi.fn(), logClientEvent: vi.fn(), toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key, useLocale: () => "th" }));
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/homestay", useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: h.toast }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/lib/supabase/client", () => ({ createClient: h.createClient }));
vi.mock("@/lib/history-log-client", () => ({ logClientEvent: h.logClientEvent }));
vi.mock("@/lib/refresh-guest-pages", () => ({ refreshGuestPages: h.refreshGuestPages }));

import Page from "./page";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

/** From lg the list and the open topic are side by side. */
const screenIs = (wide: boolean) => vi.stubGlobal("matchMedia", () => ({ matches: wide, addEventListener() {}, removeEventListener() {} }));

async function render(tables: Record<string, QueryResponse | QueryResponse[]>) {
  const client = createSupabaseMock({ user: { id: "owner-1" }, tables: { hosts: { data: { id: "host-1", name: "Doi" } }, ...tables } });
  h.createClient.mockReturnValue(client);
  await act(async () => root.render(createElement(Page)));
  await act(async () => {});
  return client;
}

const HOMESTAY = { id: "hs-1", slug: "baan", name: "Baan", description: "Hills", location: "Chiang Mai", tagline: "Old" };
const input = (id: string) => container.querySelector<HTMLInputElement>(`#${id}`)!;
const type = (id: string, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input(id), value);
    input(id).dispatchEvent(new Event("input", { bubbles: true }));
  });
/** Dialogs are drawn outside the page, so buttons are looked up in the whole document. */
const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === name || b.getAttribute("aria-label") === name);
const press = async (name: string) => {
  const found = button(name);
  if (!found) throw new Error(`no button "${name}"`);
  await act(async () => found.click());
  await act(async () => {});
};
const open = (topic: string) => act(async () => input(`topic-${topic}`).click());
/** What was written, in order: the table, then the row. */
const writes = (client: Awaited<ReturnType<typeof render>>) =>
  client.calls.flatMap(({ table, builder }) =>
    (["insert", "update", "upsert"] as const).flatMap((verb) => (builder[verb] as ReturnType<typeof vi.fn>).mock.calls.map(([row]) => [`${verb} ${table}`, row])),
  );

beforeEach(() => {
  vi.clearAllMocks();
  screenIs(true);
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
    await open("location");
    expect(field().value).toBe("https://maps.app.goo.gl/AbCdEf123");
    expect(container.textContent).toContain("mapEmbedUrlNotEmbed");
    expect(container.querySelector("iframe")).toBeNull();
  });

  it("previews an embed link without a warning", async () => {
    await render({ homestays: { data: { id: "hs-1", slug: "baan", name: "Baan", map_embed_url: embed } } });
    await open("location");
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

describe("HomestayPage: saving a topic", () => {
  it("writes that topic's columns only, and has guests see it at once", async () => {
    const client = await render({ homestays: { data: HOMESTAY } });
    await open("basic");
    expect((button("save") as HTMLButtonElement).disabled).toBe(true);
    await type("homestay-tagline", " New ");
    expect(container.textContent).toContain("unsavedChanges");
    await press("save");

    expect(writes(client)).toEqual([
      ["update homestays", { name: "Baan", slug: "baan", tagline: "New", description: "Hills", updated_by: "Doi" }],
    ]);
    expect(h.refreshGuestPages).toHaveBeenCalledTimes(1);
    expect(h.toast.success).toHaveBeenCalledWith("saved");
    expect(container.textContent).not.toContain("unsavedChanges");
    // The list shows what is saved now.
    expect(input("topic-basic").textContent).toContain("Baan · New");
  });

  it("saves the deposit to the host's settings and leaves the homestay row alone", async () => {
    const client = await render({ homestays: { data: HOMESTAY } });
    await open("deposit");
    await type("host-deposit", "-1000");
    await press("save");
    expect(h.refreshGuestPages).not.toHaveBeenCalled(); // clamped to 0: nothing changed

    await type("host-deposit", "1000");
    await press("save");
    expect(writes(client)).toEqual([["update hosts", { deposit_amount: 1000, deposit_by_month: null, updated_by: "Doi" }]]);
    expect(h.logClientEvent).toHaveBeenLastCalledWith(expect.objectContaining({ event_type: "PROPERTY_UPDATED", data: expect.objectContaining({ topic: "deposit" }) }));
  });

  // The cancellation topic is the one that writes both tables.
  it("when the second of two writes fails: says so, keeps the edit, and still refreshes the guest pages", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const client = await render({ homestays: { data: HOMESTAY }, hosts: [{ data: { id: "host-1", name: "Doi" } }, { error: { message: "boom" } }] });
    await open("cancellation");
    await press("cancellationDaysLabel");
    await press("save");
    expect(writes(client).map(([what]) => what)).toEqual(["update homestays", "update hosts"]);
    expect(h.refreshGuestPages).toHaveBeenCalledTimes(1);
    expect(h.toast.error).toHaveBeenCalledWith("errorSave");
    expect(container.textContent).toContain("unsavedChanges");
  });

  it("refuses an empty name or a taken link beside the field, and writes nothing", async () => {
    const client = await render({ homestays: [{ data: HOMESTAY }, { data: { id: "someone-else" } }, { data: null }] });
    await open("basic");
    await type("homestay-name", " ");
    await press("save");
    expect(document.activeElement).toBe(input("homestay-name"));
    expect(document.getElementById("homestay-name-note")?.textContent).toBe("errorNameRequired");

    await type("homestay-name", "Baan");
    await type("homestay-slug", "Taken!");
    expect(input("homestay-slug").value).toBe("taken");
    await press("save");
    expect(document.activeElement).toBe(input("homestay-slug"));
    expect(document.getElementById("homestay-slug-note")?.textContent).toBe("errorSlugDuplicate");
    expect(writes(client)).toEqual([]);
  });

  it("asks before changing the page link, and keeps the old one as a redirect", async () => {
    const client = await render({ homestays: [{ data: HOMESTAY }, { data: null }, { data: { id: "hs-1" } }, { data: null }, { data: { id: "hs-1" } }, {}] });
    await open("basic");
    await type("homestay-slug", "baan-suan");
    await press("save");
    expect(document.querySelector("[role=dialog]")?.textContent).toContain("baan → baan-suan");
    expect(writes(client)).toEqual([]);

    await press("slugChangeConfirm");
    expect(writes(client)).toEqual([
      ["upsert homestay_slug_redirects", { homestay_id: "hs-1", old_slug: "baan", created_by: "Doi" }],
      ["update homestays", expect.objectContaining({ slug: "baan-suan" })],
    ]);
    expect(container.querySelector('a[href="/baan-suan"]')).not.toBeNull();
  });
});

describe("HomestayPage: moving between topics", () => {
  it("asks before dropping an edit; staying keeps it, leaving opens the other topic", async () => {
    await render({ homestays: { data: HOMESTAY } });
    await open("basic");
    await type("homestay-tagline", "Half done");
    await open("times");
    expect(document.querySelector("[role=dialog]")?.textContent).toContain("leaveTitle");
    await press("leaveStay");
    expect(input("homestay-tagline").value).toBe("Half done");

    await open("times");
    await press("leaveConfirm");
    expect(input("homestay-checkInTime").value).toBe("14:00");
    await open("basic");
    expect(input("homestay-tagline").value).toBe("Old");
  });

  it("puts the saved values back on cancel", async () => {
    await render({ homestays: { data: HOMESTAY } });
    await open("basic");
    await type("homestay-tagline", "Oops");
    await press("cancel");
    expect(input("homestay-tagline").value).toBe("Old");
    expect(container.textContent).not.toContain("unsavedChanges");
  });

  it("on a phone, opens a topic over the list, and a save or Back returns to its row", async () => {
    screenIs(false);
    await render({ homestays: { data: HOMESTAY } });
    const listHidden = () => container.querySelector("nav")!.className.includes("max-lg:hidden");
    expect(listHidden()).toBe(false);
    await open("basic");
    expect(listHidden()).toBe(true);
    expect(document.activeElement?.textContent).toBe("basicInfo");
    await type("homestay-tagline", "New");
    await press("save");
    expect(listHidden()).toBe(false);
    expect(document.activeElement).toBe(input("topic-basic"));

    await open("times");
    await press("backToSections");
    expect(listHidden()).toBe(false);
    expect(document.activeElement).toBe(input("topic-times"));
  });
});

describe("HomestayPage: a new host", () => {
  it("creates the homestay from a name, a link and a location, with the defaults for the rest", async () => {
    const client = await render({ homestays: [{ data: null }, { data: null }, { data: null }, { data: { id: "hs-new" } }] });
    await type("homestay-name", "Mountain View");
    expect(input("homestay-slug").value).toBe("mountain-view");
    await press("create");
    expect(document.activeElement).toBe(input("homestay-location"));
    expect(writes(client)).toEqual([]);

    await type("homestay-location", "Chiang Mai");
    await press("create");
    expect(writes(client)).toEqual([
      ["insert homestays", expect.objectContaining({
        host_id: "host-1", created_by: "Doi", name: "Mountain View", slug: "mountain-view", location: "Chiang Mai",
        description: "", check_in_time: "14:00", check_out_time: "11:00", amenities: [], gallery: [], tagline: null,
      })],
    ]);
    expect(h.toast.success).toHaveBeenCalledWith("created");
    expect(container.querySelector("nav")).not.toBeNull();
  });

  it("stops following the name once the host writes their own link", async () => {
    await render({ homestays: { data: null } });
    await type("homestay-name", "Mountain");
    await type("homestay-slug", "my-place");
    await type("homestay-name", "Mountain View");
    expect(input("homestay-slug").value).toBe("my-place");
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
