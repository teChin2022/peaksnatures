// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseMock, type QueryResponse } from "../../../../test/helpers/supabase";

const h = vi.hoisted(() => ({ createClient: vi.fn(), refreshGuestPages: vi.fn(), push: vi.fn(), toast: { success: vi.fn(), error: vi.fn() } }));
// Thai copy for the one word under test; every other key renders as itself, with its values.
vi.mock("next-intl", () => {
  const t = (key: string, values?: Record<string, unknown>) =>
    key === "deleteConfirmWord" ? "ลบบัญชี" : values ? `${key} ${Object.values(values).filter((v) => typeof v !== "function").join(" ")}` : key;
  return { useTranslations: () => Object.assign(t, { rich: t }), useLocale: () => "th" };
});
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/profile", useRouter: () => ({ push: h.push, refresh: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: h.toast }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/lib/supabase/client", () => ({ createClient: h.createClient }));
vi.mock("@/lib/history-log-client", () => ({ logClientEvent: vi.fn() }));
vi.mock("@/lib/refresh-guest-pages", () => ({ refreshGuestPages: h.refreshGuestPages }));

import ProfilePage from "./page";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const PROFILE = {
  id: "host-1", name: "Doi", avatar_url: null, hasPinSet: true, line_user_id: null, line_token_tail: null,
  notification_preference: "sms", payment_display: "qr", bank_name: null, bank_account_number: null, bank_account_name: null, require_otp: true,
  masked: { email: "d***@x.com", phone: "08x-xxx-x678", promptpay_id: "x-xxxx-xx678" },
};
const FULL = { email: "doi@x.com", phone: "0812345678", promptpay_id: "0812345678" };
const OWNER = { id: "owner-1", email: "login@x.com" };
const LINE_ID = `U${"0a".repeat(16)}`;

type Answer = { status?: number; body?: unknown; retryAfter?: number };
/** Every write the page sent, in order: "METHOD path", then the body. */
let sent: [string, unknown][];
let answers: Record<string, Answer | (() => Answer)>;

/** From lg the list and the open topic are side by side. */
const screenIs = (wide: boolean) => vi.stubGlobal("matchMedia", () => ({ matches: wide, addEventListener() {}, removeEventListener() {} }));

async function render(profile: object = {}, tables: Record<string, QueryResponse | QueryResponse[]> = {}) {
  const client = createSupabaseMock({ user: OWNER, tables });
  const auth = Object.assign(client.auth, { signInWithPassword: vi.fn().mockResolvedValue({ error: null }), updateUser: vi.fn().mockResolvedValue({ error: null }) });
  h.createClient.mockReturnValue(client);
  answers["GET /api/host/profile"] ??= { body: { ...PROFILE, ...profile } };
  await act(async () => root.render(createElement(ProfilePage)));
  await act(async () => {});
  return { client, auth };
}

const input = (id: string) => document.querySelector<HTMLInputElement>(`#${id}`)!;
const type = (field: string, value: string) =>
  act(async () => {
    const el = input(`profile-${field}`);
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
/** Dialogs are drawn outside the page, so buttons are looked up in the whole document. */
const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === name || b.getAttribute("aria-label") === name) as HTMLButtonElement;
const press = async (name: string) => {
  if (!button(name)) throw new Error(`no button "${name}"`);
  await act(async () => button(name).click());
  await act(async () => {});
};
const pick = (value: string) => act(async () => document.querySelector<HTMLInputElement>(`input[type=radio][value=${value}]`)!.click());
const open = (topic: string) => act(async () => input(`topic-${topic}`).click());
const unlock = async (pin = "1234") => {
  await type("pin", pin);
  await press("unlock");
};
const rowText = (topic: string) => input(`topic-${topic}`).textContent;
const note = (field: string) => document.getElementById(`profile-${field}-note`)?.textContent;
const hostWrites = (client: Awaited<ReturnType<typeof render>>["client"]) =>
  client.calls.filter((c) => c.table === "hosts").flatMap(({ builder }) => (builder.update as ReturnType<typeof vi.fn>).mock.calls.map(([row]) => row));

beforeEach(() => {
  vi.clearAllMocks();
  screenIs(true);
  sent = [];
  answers = { "POST /api/host/reveal-sensitive": { body: FULL } };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    const key = `${init.method ?? "GET"} ${url}`;
    if (init.method) sent.push([key, JSON.parse(init.body as string)]);
    const answer = answers[key];
    if (!answer) throw new Error(`no answer for ${key}`);
    const { status = 200, body = {}, retryAfter } = typeof answer === "function" ? answer() : answer;
    return new Response(JSON.stringify(body), { status, headers: retryAfter ? { "Retry-After": String(retryAfter) } : {} });
  }));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("ProfilePage: loading", () => {
  // The profile route checks the session itself, so it does not wait for getUser().
  it("asks for the profile without waiting for getUser()", async () => {
    const client = createSupabaseMock({ user: { id: "owner-1" } });
    client.auth.getUser.mockReturnValue(new Promise(() => {}));
    h.createClient.mockReturnValue(client);
    await act(async () => root.render(createElement(ProfilePage)));
    expect(fetch).toHaveBeenCalledWith("/api/host/profile");
  });

  it("says the page did not load when the read fails", async () => {
    answers["GET /api/host/profile"] = { status: 500 };
    await render();
    expect(container.querySelector("[role=alert]")?.textContent).toContain("loadFailedTitle");
    expect(container.querySelector("nav")).toBeNull();
  });
});

describe("ProfilePage: what the list says", () => {
  it("reads what is saved, with nothing protected in full", async () => {
    await render();
    expect(rowText("contact")).toContain("08x-xxx-x678 · d***@x.com");
    expect(rowText("payout")).toContain("PromptPay x-xxxx-xx678");
    expect(rowText("alerts")).toContain("sumSms 08x-xxx-x678");
    expect(rowText("otp")).toContain("sumOtpOn");
  });

  it("names what is missing", async () => {
    await render({ hasPinSet: false, notification_preference: "line", line_user_id: LINE_ID, masked: { email: "d***@x.com", phone: "", promptpay_id: "" } });
    expect(rowText("contact")).toContain("sumNoPhone");
    expect(rowText("payout")).toContain("sumNoPayout");
    expect(rowText("alerts")).toContain("lineMissingTitle");
    expect(rowText("pin")).toContain("sumNoPin");
  });

  // The booking page falls back to the PromptPay code unless all three bank fields are there.
  it("counts a half-filled bank account as no account", async () => {
    const half = { payment_display: "bank", bank_name: "กสิกรไทย", bank_account_number: "1234567890", masked: { ...PROFILE.masked, promptpay_id: "" } };
    await render(half);
    expect(rowText("payout")).toContain("sumNoPayout");
  });

  it("shows the bank and the last three digits once it is complete", async () => {
    await render({ payment_display: "bank", bank_name: "กสิกรไทย", bank_account_number: "123-4-56789-0", bank_account_name: "Doi" });
    expect(rowText("payout")).toContain("sumBank ธ.กสิกรไทย 890");
  });
});

describe("ProfilePage: the PIN", () => {
  it("opens every protected topic once, and Lock closes them again", async () => {
    await render();
    await open("contact");
    expect(input("profile-phone")).toBeNull();
    await unlock();
    expect(input("profile-phone").value).toBe("0812345678");
    await open("payout");
    expect(input("profile-promptpay").value).toBe("0812345678");
    expect(sent).toEqual([["POST /api/host/reveal-sensitive", { pin: "1234" }]]);

    await press("lock");
    expect(input("profile-promptpay")).toBeNull();
    await open("contact");
    expect(input("profile-phone")).toBeNull();
  });

  it("keeps the topic shut on a wrong PIN, and says so at the field", async () => {
    answers["POST /api/host/reveal-sensitive"] = { status: 403 };
    await render();
    await open("contact");
    await press("unlock");
    expect(note("pin")).toBe("errorPinRequired");
    expect(sent).toEqual([]);
    await unlock("9999");
    expect(note("pin")).toBe("errorPinWrong");
    expect(document.activeElement).toBe(input("profile-pin"));
    expect(input("profile-phone")).toBeNull();
  });

  it("after too many wrong ones, says how long to wait and stops asking", async () => {
    answers["POST /api/host/reveal-sensitive"] = { status: 429, retryAfter: 601 };
    await render();
    await open("contact");
    await unlock("9999");
    expect(container.textContent).toContain("tooManyText 11");
    expect(button("unlock").disabled).toBe(true);
    expect(input("profile-pin").disabled).toBe(true);
    expect(input("profile-pin").value).toBe("");
  });

  it("a host without one sets it here, and the topic opens with it", async () => {
    answers["POST /api/host/security-pin"] = {};
    await render({ hasPinSet: false });
    await open("contact");
    await type("next", "123");
    await type("again", "1234");
    await press("setPin");
    expect([note("next"), note("again")]).toEqual(["errorNewPin", "errorPinMismatch"]);
    expect(sent).toEqual([]);

    await type("next", "1234");
    await press("setPin");
    expect(sent).toEqual([["POST /api/host/security-pin", { pin: "1234" }], ["POST /api/host/reveal-sensitive", { pin: "1234" }]]);
    expect(input("profile-phone").value).toBe("0812345678");
    expect(rowText("pin")).toContain("sumPin");
  });

  it("changing it keeps the page open, and later saves send the new one", async () => {
    answers["PUT /api/host/security-pin"] = {};
    answers["POST /api/host/update-sensitive"] = { body: { masked: {} } };
    await render();
    await open("contact");
    await unlock();
    await open("pin");
    await type("current", "1234");
    await type("next", "567890");
    await type("again", "567890");
    await press("savePin");
    expect(sent.at(-1)).toEqual(["PUT /api/host/security-pin", { currentPin: "1234", newPin: "567890" }]);
    await open("otp");
    await act(async () => document.querySelector<HTMLElement>("[role=switch]")!.click());
    await press("save");
    expect(sent.at(-1)).toEqual(["POST /api/host/update-sensitive", { pin: "567890", require_otp: false }]);
    expect(rowText("otp")).toContain("sumOtpOff");
  });
});

describe("ProfilePage: saving a topic", () => {
  it("writes the name and photo only, and has guests see them at once", async () => {
    const { client } = await render();
    expect(button("save").disabled).toBe(true);
    await type("name", " Doi Suthep ");
    expect(container.textContent).toContain("unsavedChanges");
    await press("save");
    expect(hostWrites(client)).toEqual([{ name: "Doi Suthep", avatar_url: null, updated_by: "Doi" }]);
    expect(h.refreshGuestPages).toHaveBeenCalledTimes(1);
    expect(h.toast.success).toHaveBeenCalledWith("saved");
    expect(rowText("who")).toContain("Doi Suthep");
    expect(container.textContent).not.toContain("unsavedChanges");
  });

  it("keeps the edit when the save fails, and says so", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await render({}, { hosts: { error: { message: "boom" } } });
    await type("name", "New");
    await press("save");
    expect(h.toast.error).toHaveBeenCalledWith("errorSave");
    expect(h.refreshGuestPages).not.toHaveBeenCalled();
    expect(input("profile-name").value).toBe("New");
    expect(container.textContent).toContain("unsavedChanges");
  });

  // Until 2026-12-26 the page went on showing the old number once it was locked again.
  it("shows the new phone, masked by the server, after saving and locking", async () => {
    answers["POST /api/host/update-sensitive"] = { body: { masked: { phone: "09x-xxx-x999", email: "n***@x.com" } } };
    await render();
    await open("contact");
    await unlock();
    await type("phone", "12345");
    await type("email", "doi@");
    await press("save");
    expect([note("phone"), note("email")]).toEqual(["errorPhone", "errorEmail"]);
    await type("phone", "0999999999");
    await type("email", "new@x.com");
    await press("save");
    expect(sent.at(-1)).toEqual(["POST /api/host/update-sensitive", { pin: "1234", phone: "0999999999", email: "new@x.com" }]);
    expect(input("profile-phone").value).toBe("0999999999");
    await press("lock");
    expect(rowText("contact")).toContain("09x-xxx-x999 · n***@x.com");
  });

  it("asks before guests start paying into another account", async () => {
    answers["POST /api/host/update-sensitive"] = { body: { masked: {} } };
    await render();
    await open("payout");
    await unlock();
    await pick("bank");
    await press("save");
    expect([note("bank"), note("account"), note("holder")]).toEqual(["errorBank", "errorAccount", "errorHolder"]);
    await type("bank", "กสิกรไทย");
    await type("account", "123-4-56789-0");
    await type("holder", "Doi");
    await press("save");
    expect(document.querySelector("[role=dialog]")?.textContent).toContain("123-4-56789-0");
    expect(sent).toHaveLength(1); // the PIN only
    await press("payoutConfirmBack");
    expect(sent).toHaveLength(1);

    await press("save");
    await press("payoutConfirmGo");
    // The saved PromptPay number is left alone.
    expect(sent.at(-1)).toEqual(["POST /api/host/update-sensitive", { pin: "1234", payment_display: "bank", bank_name: "กสิกรไทย", bank_account_number: "123-4-56789-0", bank_account_name: "Doi" }]);
    expect(rowText("payout")).toContain("890");
  });

  // One key pressed in the old box, which held "••••9xQ=", saved those dots as the token.
  it("keeps the saved LINE token unless a new one is pasted", async () => {
    const { client } = await render({ line_user_id: LINE_ID, line_token_tail: "9xQ=" });
    await open("alerts");
    await pick("line");
    expect(input("profile-token")).toBeNull();
    await press("save");
    expect(hostWrites(client)).toEqual([{ notification_preference: "line", line_user_id: LINE_ID, updated_by: "Doi" }]);

    await press("change");
    expect(input("profile-token").value).toBe("");
    await type("token", " new-token-abcd ");
    await press("save");
    expect(hostWrites(client).at(-1)).toMatchObject({ line_channel_access_token: "new-token-abcd" });
    expect(container.textContent).toContain("lineTokenSet abcd");
  });

  it("refuses the LINE ID friends add you by, and a first set-up without a token", async () => {
    const { client } = await render();
    await open("alerts");
    await pick("line");
    await type("lineId", "@doi");
    await press("save");
    expect([note("lineId"), note("token")]).toEqual(["errorLineId", "errorLineToken"]);
    expect(hostWrites(client)).toEqual([]);
  });

  it("changes the password only after the current one is right", async () => {
    const { auth } = await render();
    await open("password");
    await type("current", "Old_1234");
    await type("next", "weak");
    await type("again", "other");
    await press("savePassword");
    expect([note("next"), note("again")]).toEqual(["errorPasswordRule", "errorPasswordMismatch"]);
    expect(auth.signInWithPassword).not.toHaveBeenCalled();

    await type("next", "New_1234");
    await type("again", "New_1234");
    auth.signInWithPassword.mockResolvedValueOnce({ error: { status: 400 } });
    await press("savePassword");
    expect(note("current")).toBe("errorPasswordWrong");
    expect(auth.updateUser).not.toHaveBeenCalled();

    await press("savePassword");
    expect(auth.signInWithPassword).toHaveBeenLastCalledWith({ email: "login@x.com", password: "Old_1234" });
    expect(auth.updateUser).toHaveBeenCalledWith({ password: "New_1234" });
    expect(input("profile-current").value).toBe("");
  });

  it("does not call the password wrong when the check itself failed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { auth } = await render();
    auth.signInWithPassword.mockResolvedValue({ error: { status: 429 } });
    await open("password");
    await type("current", "Old_1234");
    await type("next", "New_1234");
    await type("again", "New_1234");
    await press("savePassword");
    expect(note("current")).toBeUndefined();
    expect(h.toast.error).toHaveBeenCalledWith("errorSave");
    expect(auth.updateUser).not.toHaveBeenCalled();
  });
});

describe("ProfilePage: moving between topics", () => {
  it("asks before dropping an edit; staying keeps it, leaving opens the other topic", async () => {
    await render();
    await type("name", "Half done");
    await open("password");
    expect(document.querySelector("[role=dialog]")?.textContent).toContain("leaveTitle");
    await press("leaveStay");
    expect(input("profile-name").value).toBe("Half done");
    await open("password");
    await press("leaveConfirm");
    await open("who");
    expect(input("profile-name").value).toBe("Doi");
  });

  it("on a phone, opens a topic over the list, and a save returns to its row", async () => {
    screenIs(false);
    await render();
    const listHidden = () => container.querySelector("nav")!.className.includes("max-lg:hidden");
    expect(listHidden()).toBe(false);
    await open("who");
    expect(listHidden()).toBe(true);
    expect(document.activeElement?.textContent).toBe("topicWho");
    await type("name", "New");
    await press("save");
    expect(listHidden()).toBe(false);
    expect(document.activeElement).toBe(input("topic-who"));
  });
});

describe("ProfilePage: deleting the account", () => {
  const fill = async (word: string, pin: string) => {
    await open("delete");
    await type("word", word);
    await type("pin", pin);
  };

  // Typing Latin "DELETE" on a Thai keyboard was the hurdle; the word is in the host's language.
  it("needs the confirm word in the host's language and the PIN", async () => {
    answers["DELETE /api/auth/delete-account"] = { body: { success: true } };
    await render();
    await fill("DELETE", "1234");
    expect(button("deleteButton").disabled).toBe(true);
    await type("word", "ลบบัญชี");
    await type("pin", "");
    expect(button("deleteButton").disabled).toBe(true);
    await type("pin", "1234");
    await press("deleteButton");
    expect(sent).toEqual([["DELETE /api/auth/delete-account", { pin: "1234" }]]);
    expect(h.push).toHaveBeenCalledWith("/login");
  });

  it("stays on the page when bookings are still open, and says how many", async () => {
    answers["DELETE /api/auth/delete-account"] = { status: 409, body: { error: "UPCOMING_BOOKINGS", count: 2 } };
    await render();
    await fill("ลบบัญชี", "1234");
    await press("deleteButton");
    expect(container.querySelector("[role=alert]")?.textContent).toContain("deleteStoppedText 2");
    expect(h.push).not.toHaveBeenCalled();
  });

  it("stays on the page when money is owed, and says how much", async () => {
    answers["DELETE /api/auth/delete-account"] = { status: 409, body: { error: "OWES_MONEY", amount: 3250 } };
    await render();
    await fill("ลบบัญชี", "1234");
    await press("deleteButton");
    expect(container.querySelector("[role=alert]")?.textContent).toContain("deleteOwesText ฿3,250");
    expect(h.push).not.toHaveBeenCalled();
  });

  it("stays on the page when the PIN is wrong", async () => {
    answers["DELETE /api/auth/delete-account"] = { status: 403 };
    await render();
    await fill("ลบบัญชี", "9999");
    await press("deleteButton");
    expect(note("pin")).toBe("errorPinWrong");
    expect(h.push).not.toHaveBeenCalled();
  });
});
