import { describe, expect, it } from "vitest";
import type { PromoCode } from "@/types/database";
import {
  checkDraft, codeState, draftOf, feesOf, isCancelled, isOwed, isPayable, paymentsOf, referrersOf, sortCodes, suggestCode, toRow, toUses, whenText,
  type Draft, type House, type RedemptionRow, type Use,
} from "./promos";

const TODAY = "2026-12-26";

const code = (id: string, over: Partial<PromoCode> = {}): PromoCode => ({
  id, homestay_id: "hs-1", code: id.toUpperCase(), discount_type: "percentage", discount_value: 10,
  recommender_name: null, recommender_phone: null, recommender_promptpay: null, recommender_note: null, commission_type: null, commission_value: null,
  start_at: null, expires_at: null, max_uses: null, times_used: 0, one_use_per_guest: true, is_active: true,
  created_at: "2026-10-01T00:00:00Z", created_by: "x", updated_at: "", updated_by: "x", ...over,
});
const house = (id: string, over: Partial<House> = {}): House => ({ id, group_id: null, guest_name: "Nok", check_in: "2026-12-20", check_out: "2026-12-22", status: "confirmed", ...over });
const row = (id: string, over: Partial<RedemptionRow> = {}): RedemptionRow => ({
  id, promo_code_id: "a", group_id: null, discount_amount: 100, commission_amount: 50, payout_status: "pending", paid_at: null, paid_note: null,
  created_at: "2026-12-01T00:00:00Z", created_by: "Nok", booking: house(`b-${id}`), ...over,
});
const uses = (rows: RedemptionRow[], codes: PromoCode[], houses: House[] = []) => toUses(rows, houses, codes);

describe("toUses", () => {
  it("runs a cart's stay over the houses that were kept", () => {
    const [use] = uses([row("1", { booking: null, group_id: "g" })], [code("a")], [
      house("h1", { group_id: "g", check_in: "2026-12-21", check_out: "2026-12-23" }),
      house("h2", { group_id: "g", check_in: "2026-12-20", check_out: "2026-12-22" }),
      house("h3", { group_id: "g", check_in: "2026-12-18", check_out: "2027-01-05", status: "cancelled" }),
      house("other", { group_id: "g2", check_out: "2027-02-01" }),
    ]);
    expect(use.stay).toEqual({ bookingId: "h1", checkIn: "2026-12-20", checkOut: "2026-12-23", cancelled: false });
  });

  it("knows a booking whose every house was cancelled or rejected", () => {
    const [use] = uses([row("1", { booking: null, group_id: "g" })], [code("a")], [house("h1", { group_id: "g", status: "cancelled" }), house("h2", { group_id: "g", status: "rejected" })]);
    expect(use.stay).toMatchObject({ checkIn: "2026-12-20", cancelled: true });
    expect(isCancelled(use)).toBe(true);
  });

  it("keeps the guest's name when the booking can no longer be read", () => {
    expect(uses([row("1", { booking: null, created_by: "Ploy" })], [code("a")])[0]).toMatchObject({ guest: "Ploy", stay: null });
  });

  it("leaves out uses of codes that are not on this page", () => {
    expect(uses([row("1"), row("2", { promo_code_id: "elsewhere" })], [code("a")]).map((u) => u.id)).toEqual(["1"]);
  });

  it("dates a payment by Bangkok's day", () => {
    expect(uses([row("1", { payout_status: "paid", paid_at: "2026-11-29T17:30:00Z" })], [code("a")])[0].paidOn).toBe("2026-11-30");
  });
});

describe("what is owed", () => {
  const use = (over: Partial<RedemptionRow>) => uses([row("1", over)], [code("a")])[0];

  it("never counts a ฿0 fee, a paid one or a cancelled one", () => {
    expect(isOwed(use({}))).toBe(true);
    expect(isOwed(use({ commission_amount: 0 }))).toBe(false);
    expect(isOwed(use({ payout_status: "paid" }))).toBe(false);
    expect(isOwed(use({ payout_status: "cancelled" }))).toBe(false);
  });

  it("is ready to pay from the day the guest leaves", () => {
    expect(isPayable(use({ booking: house("b", { check_out: TODAY }) }), TODAY)).toBe(true);
    expect(isPayable(use({ booking: house("b", { check_out: "2026-12-27" }) }), TODAY)).toBe(false);
    expect(isPayable(use({ booking: house("b", { status: "cancelled" }) }), TODAY)).toBe(false);
    expect(isPayable(use({ booking: null }), TODAY)).toBe(false);
  });
});

describe("codeState", () => {
  it("says why guests cannot use a code, on the first and last day too", () => {
    expect(codeState(code("a"), TODAY)).toBeNull();
    expect(codeState(code("a", { is_active: false }), TODAY)).toBe("INACTIVE");
    expect(codeState(code("a", { expires_at: TODAY }), TODAY)).toBeNull();
    expect(codeState(code("a", { expires_at: "2026-12-25" }), TODAY)).toBe("EXPIRED");
    expect(codeState(code("a", { start_at: TODAY }), TODAY)).toBeNull();
    expect(codeState(code("a", { start_at: "2026-12-27" }), TODAY)).toBe("NOT_STARTED");
    expect(codeState(code("a", { max_uses: 3, times_used: 3 }), TODAY)).toBe("MAX_USES");
  });

  it("puts finished codes last, and leaves the rest in order", () => {
    const list = [code("off", { is_active: false }), code("soon", { start_at: "2027-01-01" }), code("old", { expires_at: "2026-01-01" }), code("on")];
    expect(sortCodes(list, TODAY).map((c) => c.id)).toEqual(["soon", "on", "off", "old"]);
  });
});

describe("referrersOf", () => {
  const ann = { recommender_name: "Ann ", commission_type: "percentage", commission_value: 5 } as const;

  it("adds up one person's codes, and puts who is owed most first", () => {
    const codes = [code("a", { ...ann, recommender_phone: "0811111111" }), code("b", { ...ann, recommender_name: "Ann", recommender_promptpay: "123" }), code("c", { ...ann, recommender_name: "Cafe" })];
    const list = referrersOf(codes, uses([
      row("1"), row("2", { promo_code_id: "b", payout_status: "paid" }), row("3", { promo_code_id: "b", payout_status: "cancelled" }), row("4", { promo_code_id: "c", commission_amount: 200 }),
    ], codes));
    expect(list.map((r) => [r.name, r.count, feesOf(r.owed), feesOf(r.paid)])).toEqual([["Cafe", 1, 200, 0], ["Ann", 2, 50, 50]]);
    expect(list[1]).toMatchObject({ phone: "0811111111", promptpay: "123" });
  });

  it("lists a referrer nobody has used yet, and one who works for ฿0", () => {
    const codes = [code("a", ann), code("b", { ...ann, recommender_name: "Zero" })];
    const list = referrersOf(codes, uses([row("1", { promo_code_id: "b", commission_amount: 0 })], codes));
    expect(list.map((r) => [r.name, r.count, r.owed.length])).toEqual([["Ann", 0, 0], ["Zero", 1, 0]]);
  });

  it("keeps fees in sight when the referrer was taken off the code", () => {
    const codes = [code("a"), code("b")];
    const list = referrersOf(codes, uses([row("1"), row("2", { promo_code_id: "b", commission_amount: 0 })], codes));
    expect(list.map((r) => [r.name, r.codes.length, feesOf(r.owed)])).toEqual([["", 1, 50]]);
  });
});

it("paymentsOf: one entry for each day and note, newest first", () => {
  const paid = (id: string, paidOn: string, note: string) => ({ id, paidOn, note }) as Use;
  const groups = paymentsOf([paid("1", "2026-10-31", ""), paid("2", "2026-11-30", "x"), paid("3", "2026-11-30", "y"), paid("4", "2026-11-30", "x")]);
  expect(groups.map((g) => g.map((u) => u.id))).toEqual([["2", "4"], ["3"], ["1"]]);
});

describe("whenText", () => {
  const words = { from: (d: string) => `from ${d}`, until: (d: string) => `until ${d}`, always: "always" };
  const text = (start_at: string | null, expires_at: string | null) => whenText({ start_at, expires_at }, TODAY, "en", words);

  it("names the year only when it is not this one", () => {
    expect(text(null, null)).toBe("always");
    expect(text(null, "2026-12-31")).toBe("until 31 Dec");
    expect(text(null, "2027-02-28")).toBe("until 28 Feb 2027");
    expect(text("2027-04-01", null)).toBe("from 1 Apr 2027");
    expect(text("2027-04-01", "2027-04-20")).toBe("1–20 Apr 2027");
    expect(text("2027-04-01", "2027-04-01")).toBe("1 Apr 2027");
    // Without the first year this read as two days.
    expect(text("2026-12-30", "2027-12-31")).toBe("30 Dec 2026 – 31 Dec 2027");
  });
});

describe("checkDraft", () => {
  const draft = (over: Partial<Draft> = {}): Draft => ({ ...draftOf(null), code: "new1", value: "10", ...over });
  const withReferrer = { hasReferrer: true, name: "Ann", fee: "5" };

  it("passes a plain code", () => {
    expect(checkDraft(draft(), [])).toEqual({});
  });

  it("refuses a blank or taken code, whatever its case, and skips it while editing", () => {
    expect(checkDraft(draft({ code: "  " }), [])).toEqual({ code: "codeRequired" });
    expect(checkDraft(draft({ code: " a " }), [code("a")])).toEqual({ code: "codeTaken" });
    expect(checkDraft(draft({ code: "" }), null)).toEqual({});
  });

  // Number("") is 0: a blank box used to save a code that takes nothing off.
  it("refuses a blank discount but takes 0", () => {
    expect(checkDraft(draft({ value: "" }), [])).toEqual({ value: "valueRequired" });
    expect(checkDraft(draft({ value: "-1" }), [])).toEqual({ value: "valueRequired" });
    expect(checkDraft(draft({ value: "0" }), [])).toEqual({});
  });

  it("stops a percentage at 100, not an amount", () => {
    expect(checkDraft(draft({ value: "101" }), [])).toEqual({ value: "percentMax" });
    expect(checkDraft(draft({ value: "300", type: "fixed" }), [])).toEqual({});
  });

  it("asks for the referrer's name and fee only when there is one", () => {
    expect(checkDraft(draft({ hasReferrer: true }), [])).toEqual({ name: "nameRequired", fee: "feeRequired" });
    expect(checkDraft(draft({ ...withReferrer, fee: "101" }), [])).toEqual({ fee: "percentMax" });
    expect(checkDraft(draft({ ...withReferrer, fee: "0" }), [])).toEqual({});
  });

  it("takes whole uses from 1, or none given", () => {
    for (const max of ["0", "1.5", "-2"]) expect(checkDraft(draft({ max }), [])).toEqual({ max: "maxInvalid" });
    expect(checkDraft(draft({ max: "1" }), [])).toEqual({});
  });
});

describe("toRow", () => {
  it("writes back what a code already holds, without its name", () => {
    const saved = code("a", { recommender_name: "Ann", recommender_phone: "0811111111", commission_type: "fixed", commission_value: 200, start_at: "2026-01-01", max_uses: 5 });
    const written = toRow(draftOf(saved), false);
    expect(written).not.toHaveProperty("code");
    expect(saved).toMatchObject(written);
  });

  it("cleans the code, and clears everything about a referrer who was switched off", () => {
    const written = toRow({ ...draftOf(null), code: " summer25 ", value: "10", name: "Ann", phone: "081", promptpay: "1", note: "n", fee: "5" }, true);
    expect(written).toMatchObject({ code: "SUMMER25", recommender_name: null, recommender_phone: null, recommender_promptpay: null, recommender_note: null, commission_type: null, commission_value: null });
  });
});

describe("suggestCode", () => {
  it("is the initials of the address and three digits", () => {
    expect(suggestCode("baan-suan-doi", [], () => 0.17)).toBe("BSD253");
    expect(suggestCode("moncham", [], () => 0)).toBe("MON100");
    expect(suggestCode("", [], () => 0)).toBe("PN100");
  });

  it("never repeats a code there is", () => {
    expect(suggestCode("baan-suan-doi", [{ code: "BSD100" }], () => 0)).toBe("BSD101");
  });
});
