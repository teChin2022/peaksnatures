// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { toast } from "sonner";
import AdminSettingsPage from "./page";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const config = {
  id: "cfg-1",
  commission_pct: 7,
  quick_commission_pct: 7,
  fixed_rate_amount: 100,
  fixed_rate_term_tiers: [{ months: 3, discount_pct: 0 }, { months: 12, discount_pct: 6 }],
  promptpay_id: "0812345678",
  bank_name: "KBank",
  bank_account_number: "1234567890",
  bank_account_name: "Peaksnature",
  payment_display: "qr",
};

let root: Root;
let container: HTMLDivElement;
const fetchMock = vi.fn();
const puts = () => fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === "PUT");
const putBody = () => JSON.parse(String((puts()[0][1] as RequestInit).body));

/** A field by its id, or by its aria-label (the term rows). */
const field = (name: string) =>
  (document.getElementById(name) ?? document.querySelector(`input[aria-label="${name}"]`)) as HTMLInputElement;
const type = async (name: string, value: string) => {
  const input = field(name);
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const click = async (text: string) => {
  const button = [...document.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent?.trim()) === text);
  if (!button) throw new Error(`no button "${text}"`);
  await act(async () => {
    // happy-dom does not submit a form from a submit button's click().
    if (button.type === "submit" && button.form) button.form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    else button.click();
  });
};

/** The card under a section's heading. */
const section = (title: string) => [...document.querySelectorAll("section")].find((el) => el.querySelector("h2")?.textContent === title)!;
const text = () => document.body.textContent;

beforeEach(async () => {
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
  fetchMock.mockReset().mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === "/api/admin/billing-config" && init?.method === "PUT") {
      return { ok: true, json: async () => ({ ...config, ...JSON.parse(String(init.body)) }) };
    }
    if (url === "/api/admin/billing-config") return { ok: true, json: async () => config };
    return { ok: true, json: async () => ({ data: [] }) };
  });
  vi.stubGlobal("fetch", fetchMock);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(AdminSettingsPage));
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("Admin settings: reading", () => {
  it("opens as values, with no field to change by accident", () => {
    expect(document.querySelectorAll("input")).toHaveLength(0);
    expect(section("Commission").textContent).toContain("Guest bookings7%");
    expect(section("Fixed Rate").textContent).toContain("Monthly price฿100");
  });

  it("shows what a host pays for each term", () => {
    const rows = [...section("Fixed Rate").querySelectorAll("tbody tr")].map((tr) => [...tr.children].map((td) => td.textContent));
    expect(rows).toEqual([
      ["3 months", "None", "฿300"],
      ["12 months", "6%", "฿1,128"],
    ]);
  });
});

describe("Admin settings: commission", () => {
  it("saves only its own fields, then shows the new value with focus back on Edit", async () => {
    await click("Edit commission");
    expect(document.activeElement).toBe(field("commission_pct"));
    await type("commission_pct", "8");
    await click("Save commission");

    expect(puts()).toHaveLength(1);
    expect(putBody()).toEqual({ commission_pct: 8, quick_commission_pct: 7 });
    expect(field("commission_pct")).toBeNull();
    expect(section("Commission").textContent).toContain("Guest bookings8%");
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Edit commission");
  });

  // A cleared field used to be saved as 0%: every host without their own rate stopped paying.
  it.each(["", "101", "-1"])("refuses the rate %j and saves nothing", async (value) => {
    await click("Edit commission");
    await type("quick_commission_pct", value);
    await click("Save commission");

    expect(puts()).toHaveLength(0);
    expect(text()).toContain("Enter a number from 0 to 100.");
    expect(field("quick_commission_pct").getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(field("quick_commission_pct"));
  });

  it("saves a 0 that was typed", async () => {
    await click("Edit commission");
    await type("commission_pct", "0");
    await click("Save commission");
    expect(putBody().commission_pct).toBe(0);
  });

  it("forgets what was typed on Cancel", async () => {
    await click("Edit commission");
    await type("commission_pct", "50");
    await click("Cancel");
    expect(section("Commission").textContent).toContain("Guest bookings7%");

    await click("Edit commission");
    expect(field("commission_pct").value).toBe("7");
    expect(puts()).toHaveLength(0);
  });

  it("keeps the form and what was typed when the save fails", async () => {
    await click("Edit commission");
    await type("commission_pct", "8");
    fetchMock.mockImplementation(async () => ({ ok: false, json: async () => ({ error: "Failed to update billing config" }) }));
    await click("Save commission");

    expect(toast.error).toHaveBeenCalledWith("Failed to update billing config");
    expect(toast.success).not.toHaveBeenCalled();
    expect(field("commission_pct").value).toBe("8");
  });
});

describe("Admin settings: Fixed Rate", () => {
  it("prices every term as the monthly price is typed", async () => {
    await click("Edit Fixed Rate");
    await type("fixed_rate_amount", "990");
    expect(section("Fixed Rate").textContent).toContain("฿2,970");
    expect(section("Fixed Rate").textContent).toContain("฿11,167"); // 990 × 12 less 6%, rounded
  });

  it("saves the price and the terms, shortest first, and nothing else", async () => {
    await click("Edit Fixed Rate");
    await click("Remove the 3-month term");
    await click("Add term");
    await type("Months, term 2", "6");
    await type("Discount %, term 2", "2");
    await click("Save Fixed Rate");

    expect(putBody()).toEqual({
      fixed_rate_amount: 100,
      fixed_rate_term_tiers: [{ months: 6, discount_pct: 2 }, { months: 12, discount_pct: 6 }],
    });
  });

  it("puts a removed term back on Cancel", async () => {
    await click("Edit Fixed Rate");
    await click("Remove the 3-month term");
    await click("Cancel");
    expect(section("Fixed Rate").textContent).toContain("3 months");
    expect(puts()).toHaveLength(0);
  });

  it.each([
    ["fixed_rate_amount", "", "Enter a whole number of baht."],
    ["fixed_rate_amount", "99.5", "Enter a whole number of baht."],
    ["Months, term 1", "0", "Months must be a whole number from 1 to 60."],
    ["Months, term 1", "12", "Two terms are both 12 months."],
    ["Discount %, term 1", "", "Discount must be from 0 to 100."],
  ])("refuses %s = %j", async (name, value, message) => {
    await click("Edit Fixed Rate");
    await type(name, value);
    await click("Save Fixed Rate");
    expect(text()).toContain(message);
    expect(puts()).toHaveLength(0);
  });
});

// Hosts transfer to these details: a typo sends real money to the wrong place.
describe("Admin settings: where hosts pay", () => {
  const choose = async (value: string) => {
    await act(async () => (document.querySelector(`input[type=radio][value=${value}]`) as HTMLInputElement).click());
  };
  const showing = async (saved: Partial<typeof config>) => {
    fetchMock.mockImplementation(async () => ({ ok: true, json: async () => ({ ...config, ...saved, data: [] }) }));
    act(() => root.unmount());
    root = createRoot(container);
    await act(async () => {
      root.render(createElement(AdminSettingsPage));
    });
    const row = [...section("Where hosts pay").querySelectorAll("dl > div")].find((r) => r.textContent?.includes("Hosts see this"));
    return row?.querySelector("dt")?.firstChild?.textContent;
  };

  it("asks before changing the account, showing old and new", async () => {
    await click("Edit where hosts pay");
    await type("promptpay_id", "0899999999");
    await click("Save account");

    expect(text()).toContain("Change where hosts pay?");
    expect(text()).toContain("0812345678 → 0899999999");
    expect(puts()).toHaveLength(0);

    await click("Save new details");
    expect(putBody()).toEqual({
      payment_display: "qr",
      promptpay_id: "0899999999",
      bank_name: "KBank",
      bank_account_number: "1234567890",
      bank_account_name: "Peaksnature",
    });
  });

  it("asks before switching hosts from the QR to the bank account", async () => {
    await click("Edit where hosts pay");
    await choose("bank");
    await click("Save account");
    expect(text()).toContain("PromptPay QR → Bank transfer");
    expect(puts()).toHaveLength(0);
  });

  it("goes back to the form with what was typed, saving nothing", async () => {
    await click("Edit where hosts pay");
    await type("bank_account_number", "999");
    await click("Save account");
    await click("Go back");
    expect(field("bank_account_number").value).toBe("999");
    expect(puts()).toHaveLength(0);
  });

  it("refuses the way hosts pay without its account", async () => {
    await click("Edit where hosts pay");
    await choose("bank");
    await type("bank_account_number", " ");
    await click("Save account");
    expect(text()).toContain("Hosts need this to pay by bank transfer.");
    expect(text()).not.toContain("Change where hosts pay?");
  });

  // The hosts' payment dialog (SlipPaymentFields) falls back to the QR while the bank details are incomplete.
  it("marks the account hosts really see", async () => {
    expect(await showing({})).toBe("PromptPay QR");
    expect(await showing({ payment_display: "bank" })).toBe("Bank transfer");
    expect(await showing({ payment_display: "bank", bank_account_number: "" })).toBe("PromptPay QR");
    expect(await showing({ promptpay_id: "" })).toBeUndefined();
  });
});

describe("Admin settings: billing settings that fail to load", () => {
  // Blank defaults under a Save button would overwrite the real commission and payout account.
  it("shows the error and nothing to edit, then the values on retry", async () => {
    fetchMock.mockImplementation(async () => ({ ok: false, json: async () => ({ error: "Failed" }) }));
    act(() => root.unmount());
    root = createRoot(container);
    await act(async () => {
      root.render(createElement(AdminSettingsPage));
    });

    expect(text()).toContain("Couldn't load the billing settings");
    expect(section("Commission")).toBeUndefined();
    expect(section("Your password")).toBeDefined();

    fetchMock.mockImplementation(async (url: string) =>
      url === "/api/admin/billing-config" ? { ok: true, json: async () => config } : { ok: true, json: async () => ({ data: [] }) },
    );
    await click("Try again");
    expect(section("Commission").textContent).toContain("Guest bookings7%");
    expect(puts()).toHaveLength(0);
  });
});

describe("Admin settings: password", () => {
  const posts = () => fetchMock.mock.calls.filter(([url]) => url === "/api/admin/change-password");
  const fill = async (current: string, next: string, again: string) => {
    await click("Change your password");
    await type("current", current);
    await type("new", next);
    await type("confirm", again);
    await click("Change password");
  };

  it("sends the current and new password, then closes the form", async () => {
    await fill("old-secret", "new-secret", "new-secret");
    expect(JSON.parse(String((posts()[0][1] as RequestInit).body))).toEqual({ currentPassword: "old-secret", newPassword: "new-secret" });
    expect(toast.success).toHaveBeenCalledWith("Password changed");
    expect(field("current")).toBeNull();
  });

  it.each([
    ["old-secret", "short", "short", "New password must be at least 8 characters"],
    ["old-secret", "new-secret", "new-secreT", "New passwords do not match"],
    ["old-secret", "old-secret", "old-secret", "New password must be different from current password"],
  ])("refuses %s / %s / %s", async (current, next, again, message) => {
    await fill(current, next, again);
    expect(toast.error).toHaveBeenCalledWith(message);
    expect(posts()).toHaveLength(0);
  });
});
