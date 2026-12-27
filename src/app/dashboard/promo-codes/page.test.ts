// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseMock, type QueryResponse, type SupabaseMock } from "../../../../test/helpers/supabase";

const h = vi.hoisted(() => ({ createClient: vi.fn(), fetch: vi.fn(), refreshGuestPages: vi.fn(), logClientEvent: vi.fn(), toast: { success: vi.fn(), error: vi.fn() } }));

// Keys and their values stand in for the copy: this tests what happens, not its wording.
vi.mock("next-intl", () => ({
  useTranslations: () => {
    const t = (key: string, values?: object) => (values ? `${key} ${Object.values(values).join(" ")}` : key);
    return Object.assign(t, { rich: (key: string, { b, ...values }: { b: (chunks: string) => ReactNode }) => b(t(key, values)) });
  },
  useLocale: () => "en",
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: h.createClient }));
vi.mock("@/lib/history-log-client", () => ({ logClientEvent: h.logClientEvent }));
vi.mock("@/lib/refresh-guest-pages", () => ({ refreshGuestPages: h.refreshGuestPages }));
vi.mock("sonner", () => ({ toast: h.toast }));

import PromoCodesPage from "./page";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const code = (id: string, over: Record<string, unknown> = {}) => ({
  id, homestay_id: "hs-1", code: id.toUpperCase(), discount_type: "percentage", discount_value: 10,
  recommender_name: null, recommender_phone: null, recommender_promptpay: null, recommender_note: null, commission_type: null, commission_value: null,
  start_at: null, expires_at: null, max_uses: null, times_used: 0, one_use_per_guest: true, is_active: true, created_at: "2026-10-01T00:00:00Z", ...over,
});
const ANN = code("ann", { recommender_name: "Ann", commission_type: "percentage", commission_value: 5 });
const use = (id: string, checkOut: string, over: Record<string, unknown> = {}) => ({
  id, promo_code_id: "ann", group_id: null, discount_amount: 100, commission_amount: 50, payout_status: "pending", paid_at: null, paid_note: null,
  created_at: "2026-12-01T00:00:00Z", created_by: id, booking: { id: `b-${id}`, group_id: null, guest_name: id, check_in: "2026-12-10", check_out: checkOut, status: "confirmed" }, ...over,
});

let container: HTMLDivElement;
let root: Root;
let client: SupabaseMock;

async function open(tables: Record<string, QueryResponse | QueryResponse[]> = {}, { enabled = true, user = "owner-1", wide = true } = {}) {
  vi.stubGlobal("matchMedia", () => ({ matches: wide, addEventListener() {}, removeEventListener() {} }));
  client = createSupabaseMock({
    user: { id: user },
    tables: {
      hosts: { data: { id: "host-1", user_id: "owner-1", name: "Doi" } },
      homestays: { data: { id: "hs-1", slug: "baan-suan-doi", promo_codes_enabled: enabled } },
      promo_codes: { data: [ANN] },
      promo_redemptions: { data: [] },
      ...tables,
    },
  });
  h.createClient.mockReturnValue(client);
  await act(async () => root.render(createElement(PromoCodesPage)));
  await act(async () => {});
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  // 00:30 on the 26th in Bangkok, still the 25th in UTC.
  vi.setSystemTime(new Date("2026-12-25T17:30:00Z"));
  vi.stubGlobal("fetch", h.fetch);
  vi.spyOn(console, "error").mockImplementation(() => {});
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

const el = (id: string) => document.getElementById(id) as HTMLInputElement;
const button = (name: string) => [...document.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent?.trim() === name);
const press = async (target: string | HTMLElement | null | undefined) => {
  const found = typeof target === "string" ? button(target) : target;
  if (!found) throw new Error(`no button "${target}"`);
  await act(async () => found.click());
};
const showReferrers = () => {
  const tab = [...document.querySelectorAll<HTMLElement>("[role=tab]")].find((b) => b.textContent?.startsWith("referrers"))!;
  return act(async () => void tab.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 })));
};
const type = (id: string, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el(id), value);
    el(id).dispatchEvent(new Event("input", { bubbles: true }));
  });
const dialog = () => document.querySelector("[role=dialog]");
/** What was written, in order: how, to which table, and the row. */
const writes = () =>
  client.calls.flatMap(({ table, builder }) =>
    (["insert", "update"] as const).flatMap((how) => (builder[how] as ReturnType<typeof vi.fn>).mock.calls.map(([row]) => [how, table, row] as const)),
  );
/** What was logged: which event, about what, and its details. */
const logged = () => h.logClientEvent.mock.calls.map(([e]) => [e.homestay_id, e.event_type, e.entity_id, e.data]);
const ticks = () => [...document.querySelectorAll<HTMLInputElement>("input[type=checkbox]")];
const answer = (status: number, body: unknown = {}) => h.fetch.mockResolvedValueOnce({ ok: status < 400, status, json: async () => body });

describe("PromoCodesPage: loading", () => {
  // RLS filters the host by the session, so the host read does not wait for getUser().
  it("asks for the host without waiting for getUser()", async () => {
    client = createSupabaseMock({ user: { id: "owner-1" } });
    client.auth.getUser.mockReturnValue(new Promise(() => {}));
    h.createClient.mockReturnValue(client);
    await act(async () => root.render(createElement(PromoCodesPage)));
    expect(client.from).toHaveBeenCalledWith("hosts");
  });

  it.each(["promo_codes", "promo_redemptions"])("shows the error page, not 'no codes yet', when %s cannot be read", async (table) => {
    await open({ [table]: { error: { message: "down" } } });
    expect(container.querySelector("[role=alert]")).not.toBeNull();
    expect(container.textContent).not.toContain("noCodes");
  });

  // The page used to stop at the newest 200 uses, so older fees were owed without a word.
  it("reads every use, and the houses of a cart", async () => {
    const page = Array.from({ length: 1000 }, (_, i) => use(`u${i}`, "2026-12-12"));
    await open({
      promo_redemptions: [{ data: page }, { data: [use("last", "2026-12-12", { booking: null, group_id: "g1", commission_amount: 77 })] }],
      bookings: { data: [{ id: "h1", group_id: "g1", guest_name: "Cart", check_in: "2026-12-10", check_out: "2026-12-12", status: "confirmed" }] },
    });
    expect(client.builderFor("bookings").in).toHaveBeenCalledWith("group_id", ["g1"]);
    await showReferrers();
    expect(container.textContent).toContain("owedTotal ฿50,077");
    expect(container.textContent).toContain("Cart");
  });

  it("asks a host with no homestay to set it up first", async () => {
    await open({ homestays: { data: null } });
    expect(container.textContent).toContain("noHomestay");
    expect(el("promo-new")).toBeNull();
  });
});

// One tap on the master switch used to turn every code off at once.
describe("PromoCodesPage: the switch for every code", () => {
  it("asks before turning all codes off, and writes nothing on cancel", async () => {
    await open();
    await press(el("promo-master"));
    expect(dialog()?.textContent).toContain("offAllTitle");
    await press("goBack");
    expect(writes()).toEqual([]);
  });

  it("turns them off once confirmed, on guest pages too", async () => {
    await open();
    await press(el("promo-master"));
    await press("offAllGo");
    expect(writes()).toEqual([["update", "homestays", { promo_codes_enabled: false, updated_by: "Doi" }]]);
    expect(h.refreshGuestPages).toHaveBeenCalledOnce();
    expect(logged()).toEqual([["hs-1", "PROPERTY_UPDATED", "hs-1", { promo_codes_enabled: false }]]);
  });

  it("turns them on without asking", async () => {
    await open({}, { enabled: false });
    await press("allowCodes");
    expect(dialog()).toBeNull();
    expect(writes()).toEqual([["update", "homestays", { promo_codes_enabled: true, updated_by: "Doi" }]]);
  });

  it("says so when it could not be saved, and leaves guest pages alone", async () => {
    const homestay = { data: { id: "hs-1", slug: "s", promo_codes_enabled: false } };
    await open({ homestays: [homestay, { error: { message: "down" } }] }, { enabled: false });
    await press("allowCodes");
    expect(h.toast.error).toHaveBeenCalledWith("saveFailed");
    expect(h.refreshGuestPages).not.toHaveBeenCalled();
    expect(logged()).toEqual([]);
  });
});

describe("PromoCodesPage: paying a referrer", () => {
  const owed = { promo_redemptions: { data: [use("left", "2026-12-26"), use("staying", "2026-12-27"), use("dropped", "2026-12-12", { booking: { ...use("x", "2026-12-12").booking, status: "cancelled" } })] } };

  // The whole page used to lock when codes were off, with money still owed.
  it("works while codes are turned off", async () => {
    await open(owed, { enabled: false });
    await showReferrers();
    expect(button("recordPaid ฿50")).toBeDefined();
  });

  it("ticks only guests who have left, and records just those", async () => {
    await open(owed);
    await showReferrers();
    expect(ticks().map((x) => x.checked)).toEqual([true, false, false]);
    await press("recordPaid ฿50");
    expect(dialog()?.textContent).not.toContain("payEarly");
    answer(200);
    await press("payGo");
    expect(h.fetch.mock.calls.map(([url, init]) => [url, init.method, init.body])).toEqual([["/api/host/promo-redemptions/left/mark-paid", "POST", '{"paid_note":null}']]);
    expect(h.toast.success).toHaveBeenCalledWith("paidDone");
  });

  it("warns when a ticked guest is still to leave, or has cancelled", async () => {
    await open(owed);
    await showReferrers();
    await act(async () => ticks()[1].click());
    await act(async () => ticks()[2].click());
    await press("recordPaid ฿150");
    expect(dialog()?.textContent).toContain("payEarly 1");
    expect(dialog()?.textContent).toContain("payCancelled 1");
    expect(h.fetch).not.toHaveBeenCalled();
  });

  it("says how many did not go through", async () => {
    await open({ promo_redemptions: { data: [use("one", "2026-12-20"), use("two", "2026-12-21")] } });
    await showReferrers();
    await press("recordPaid ฿100");
    answer(200);
    answer(500);
    await press("payGo");
    expect(h.toast.error).toHaveBeenCalledWith("paidPartly 1 1");
    expect(h.toast.success).not.toHaveBeenCalled();
  });

  it("is the owner's alone", async () => {
    await open(owed, { user: "staff-1" });
    await showReferrers();
    expect(container.textContent).toContain("ownerOnly");
    expect(ticks()).toEqual([]);
    expect(el("promo-pay")).toBeNull();
  });
});

describe("PromoCodesPage: creating and editing", () => {
  const submit = () => act(async () => void document.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));

  // A blank discount was saved as 0 without a word.
  it("refuses a blank discount, and takes 0", async () => {
    await open();
    await press("create");
    await type("promo-code", "free1");
    await submit();
    expect(container.textContent).toContain("valueRequired");
    expect(document.activeElement).toBe(el("promo-value"));
    expect(writes()).toEqual([]);

    await type("promo-value", "0");
    await submit();
    expect(writes()).toMatchObject([["insert", "promo_codes", { code: "FREE1", discount_value: 0, homestay_id: "hs-1", created_by: "Doi" }]]);
  });

  it("keeps what was typed when the code was taken meanwhile", async () => {
    await open({ promo_codes: [{ data: [ANN] }, { error: { code: "23505" } }] });
    await press("create");
    await type("promo-code", "new1");
    await type("promo-value", "10");
    await submit();
    expect(container.textContent).toContain("codeTaken");
    expect(el("promo-code").value).toBe("new1");
    expect(document.activeElement).toBe(el("promo-code"));
    expect(logged()).toEqual([]);
  });

  it("opens the code it just made", async () => {
    await open({ promo_codes: [{ data: [ANN] }, { data: { id: "new1" } }, { data: [code("new1"), ANN] }] });
    await press("create");
    await type("promo-code", "new1");
    await type("promo-value", "10");
    await submit();
    expect(el("promo-heading").textContent).toBe("NEW1");
    expect(h.toast.success).toHaveBeenCalledWith("created");
    expect(logged()).toEqual([["hs-1", "PROMO_CODE_CREATED", "new1", { code: "NEW1", discount_type: "percentage", discount_value: 10 }]]);
  });

  it("suggests a short code", async () => {
    await open();
    await press("create");
    await press("suggest");
    expect(el("promo-code").value).toMatch(/^BSD\d{3}$/);
  });

  it("never sends the code's name when it is edited, and warns that a new name takes the fees along", async () => {
    await open({ promo_redemptions: { data: [use("left", "2026-12-20")] } });
    await press("edit");
    expect(el("promo-code")).toBeNull();
    await type("promo-name", "Bee");
    expect(container.textContent).toContain("movesToName ฿50");
    await submit();
    const [[, , row]] = writes();
    expect(row).toMatchObject({ recommender_name: "Bee" });
    expect(row).not.toHaveProperty("code");
    expect(logged()).toMatchObject([["hs-1", "PROMO_CODE_UPDATED", "ann", { code: "ANN" }]]);
  });

  it("asks before dropping what was typed", async () => {
    await open();
    await press("edit");
    await type("promo-value", "15");
    await press("cancel");
    expect(dialog()?.textContent).toContain("leaveTitle");
    await press("leaveGo");
    expect(document.querySelector("form")).toBeNull();
    expect(writes()).toEqual([]);
  });
});

describe("PromoCodesPage: deleting", () => {
  it("is refused while a fee is owed, and turns the code off instead", async () => {
    await open({ promo_redemptions: { data: [use("left", "2026-12-20")] } });
    await press("deleteCode");
    expect(dialog()?.textContent).toContain("cannotDeleteTitle ANN");
    await press([...dialog()!.querySelectorAll<HTMLElement>("button")].at(-1));
    expect(h.fetch).not.toHaveBeenCalled();
    expect(writes()).toEqual([["update", "promo_codes", { is_active: false, updated_by: "Doi" }]]);
    expect(logged()).toEqual([["hs-1", "PROMO_CODE_UPDATED", "ann", { code: "ANN", enabled: false }]]);
  });

  it("goes through when nothing is owed", async () => {
    await open({ promo_redemptions: { data: [use("zero", "2026-12-20", { commission_amount: 0 })] } });
    await press("deleteCode");
    expect(dialog()?.textContent).toContain("deleteDescFees 1");
    answer(200);
    await press([...dialog()!.querySelectorAll<HTMLElement>("button")].at(-1));
    expect(h.fetch).toHaveBeenCalledWith("/api/host/promo-codes/ann", { method: "DELETE" });
    expect(h.toast.success).toHaveBeenCalledWith("deleted ANN");
  });

  it("turns into the refusal when a booking came in since it was asked", async () => {
    await open({ promo_redemptions: [{ data: [] }, { data: [use("new", "2026-12-30")] }] });
    await press("deleteCode");
    answer(409, { error: "PENDING_PAYOUT", pendingCount: 1, pendingAmount: 50 });
    await press([...dialog()!.querySelectorAll<HTMLElement>("button")].at(-1));
    expect(dialog()?.textContent).toContain("cannotDeleteTitle ANN");
    expect(h.toast.success).not.toHaveBeenCalled();
  });
});

it("PromoCodesPage: says so when a delete does not go through, and keeps the question open", async () => {
  await open();
  await press("deleteCode");
  h.fetch.mockRejectedValueOnce(new Error("offline"));
  await press([...dialog()!.querySelectorAll<HTMLElement>("button")].at(-1));
  expect(h.toast.error).toHaveBeenCalledWith("deleteFailed");
  expect(dialog()?.textContent).toContain("deleteTitle ANN");
});

describe("PromoCodesPage: on a phone", () => {
  it("shows the list until a code is opened, and its row again after going back", async () => {
    await open({}, { wide: false });
    expect(el("promo-heading")).toBeNull();
    await press(el("promo-row-ann"));
    expect(document.activeElement).toBe(el("promo-heading"));
    await press(container.querySelector<HTMLElement>("[aria-label=backToList]"));
    expect(el("promo-heading")).toBeNull();
    expect(document.activeElement).toBe(el("promo-row-ann"));
  });
});
