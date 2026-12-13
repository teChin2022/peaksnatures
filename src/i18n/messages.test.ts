import { createTranslator, IntlErrorCode, type IntlError } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import th from "../../messages/th.json";

/** Every leaf message key, dotted. */
function keys(node: unknown, prefix = ""): string[] {
  if (typeof node === "string") return [prefix];
  if (node && typeof node === "object") {
    return Object.entries(node).flatMap(([k, v]) => keys(v, prefix ? `${prefix}.${k}` : k));
  }
  return [];
}

// next-intl parses each message as ICU MessageFormat. A literal "<tag>" that is
// not rich text fails with INVALID_MESSAGE and the page shows the raw key instead
// (dashboardGuide.step3Item3, 2026-11-17). Missing placeholder values are not
// checked here: only messages that cannot be parsed at all.
describe.each([
  ["th", th],
  ["en", en],
])("messages/%s.json", (locale, messages) => {
  it("parses as ICU MessageFormat", () => {
    const broken: string[] = [];
    // Keys come from the file itself, so the typed key union adds nothing here.
    const t = createTranslator({
      locale,
      messages,
      onError: (e: IntlError) => {
        if (e.code === IntlErrorCode.INVALID_MESSAGE) broken.push(e.message);
      },
    }) as unknown as (key: string) => string;
    for (const key of keys(messages)) t(key);
    expect(broken).toEqual([]);
  });
});

// Guests check in and out on /[slug]/check-in-out with phone + email (api/bookings/checkin); the dashboard's
// check-in QR card was removed in 014f141 (2026-05-09). These public pages claimed (or hinted at) QR check-in until 2026-12-13.
describe.each([
  ["th", th],
  ["en", en],
])("public pages in messages/%s.json", (_locale, messages) => {
  it("do not claim a QR check-in", () => {
    // Values only: the keys keep their old qr* names.
    const text = [messages.trustSafetyPage, messages.aboutPage, messages.hostGuidelinesPage]
      .flatMap((page) => Object.values(page))
      .join(" ");
    expect(text).not.toMatch(/QR/i);
  });
});

// One spelling of "check" in our Thai copy: เช็ค, as in 89 strings app-wide; the house card alone said เช็ก until
// 2026-12-13 (owner's pick). Host-written text is the host's own and is not in these files.
describe("messages/th.json", () => {
  it("spells check เช็ค, never เช็ก", () => {
    expect(JSON.stringify(th)).not.toContain("เช็ก");
  });
});
