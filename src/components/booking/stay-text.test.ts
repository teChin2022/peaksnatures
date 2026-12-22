import { describe, expect, it } from "vitest";
import { fmtStay } from "@/components/booking/stay-text";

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
