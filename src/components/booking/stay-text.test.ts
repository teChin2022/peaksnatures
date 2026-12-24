import { describe, expect, it } from "vitest";
import { fmtStay, fmtStayArrow } from "@/components/booking/stay-text";

describe("fmtStay", () => {
  const stay = (from: [number, number], to: [number, number]) => ({ from: new Date(2026, from[0] - 1, from[1]), to: new Date(2026, to[0] - 1, to[1]) });

  it("says the month once within a month, and both across two", () => {
    expect(fmtStay(stay([12, 24], [12, 26]), 2, "th")).toBe("24 – 26 ธ.ค. 2569");
    expect(fmtStay(stay([1, 31], [2, 2]), 2, "th")).toBe("31 ม.ค. – 2 ก.พ. 2569");
    expect(fmtStay(stay([12, 24], [12, 26]), 2, "en")).toBe("Dec 24 – 26, 2026");
    expect(fmtStay(stay([1, 31], [2, 2]), 2, "en")).toBe("Jan 31 – Feb 2, 2026");
  });

  it("drops the year for the checkout's one-line header", () => {
    expect(fmtStay(stay([12, 24], [12, 26]), 2, "th", { year: false })).toBe("24 – 26 ธ.ค.");
    expect(fmtStay(stay([1, 31], [2, 2]), 2, "en", { year: false })).toBe("Jan 31 – Feb 2");
  });

  it("is empty until both dates are picked", () => {
    expect(fmtStay(undefined, 0, "th")).toBe("");
    expect(fmtStay({ from: new Date(2026, 11, 24), to: undefined }, 0, "th")).toBe("");
  });
});

describe("fmtStayArrow", () => {
  it("says the month once within a month, and both across two", () => {
    expect(fmtStayArrow(new Date(2026, 11, 26), new Date(2026, 11, 27), "th")).toBe("26 → 27 ธ.ค. 2569");
    expect(fmtStayArrow(new Date(2026, 10, 30), new Date(2026, 11, 1), "th")).toBe("30 พ.ย. → 1 ธ.ค. 2569");
    expect(fmtStayArrow(new Date(2026, 11, 26), new Date(2026, 11, 27), "en")).toBe("26 → 27 Dec 2026");
  });

  it("drops the year", () => {
    expect(fmtStayArrow(new Date(2026, 11, 31), new Date(2027, 0, 1), "th", { year: false })).toBe("31 ธ.ค. → 1 ม.ค.");
  });

  // Two Decembers read as one month if only the month number were compared.
  it("keeps both months when only the year differs", () => {
    expect(fmtStayArrow(new Date(2026, 11, 26), new Date(2027, 11, 27), "th")).toBe("26 ธ.ค. → 27 ธ.ค. 2570");
  });
});
