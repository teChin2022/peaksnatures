import { describe, expect, it } from "vitest";
import { fmtBangkokTime, fmtDate, fmtDateStr, fmtRange, fmtStay } from "@/lib/format-date";

const FEB_15 = new Date(2026, 1, 15); // a Sunday

describe("fmtDate", () => {
  it("formats English dates with no year conversion", () => {
    expect(fmtDate(FEB_15, "d MMM yyyy", "en")).toBe("15 Feb 2026");
    expect(fmtDate(FEB_15, "d MMMM yyyy", "en")).toBe("15 February 2026");
    expect(fmtDate(FEB_15, "dd/MM/yyyy", "en")).toBe("15/02/2026");
  });

  it("uses Thai month names and the Buddhist Era year", () => {
    expect(fmtDate(FEB_15, "d MMM yyyy", "th")).toBe("15 ก.พ. 2569");
    expect(fmtDate(FEB_15, "d MMMM yyyy", "th")).toBe("15 กุมภาพันธ์ 2569");
    expect(fmtDate(FEB_15, "dd/MM/yyyy", "th")).toBe("15/02/2569");
  });

  it("adds exactly 543 to the year", () => {
    expect(fmtDate(FEB_15, "yyyy", "th")).toBe("2569");
    expect(fmtDate(new Date(2000, 0, 1), "yyyy", "th")).toBe("2543");
  });

  it("localises weekday names in Thai", () => {
    expect(fmtDate(FEB_15, "EEEE d MMM yyyy", "th")).toBe("อาทิตย์ 15 ก.พ. 2569");
    expect(fmtDate(FEB_15, "EEEE d MMM yyyy", "en")).toBe("Sunday 15 Feb 2026");
  });

  it("treats any locale other than th as English", () => {
    expect(fmtDate(FEB_15, "d MMM yyyy", "de")).toBe("15 Feb 2026");
  });

  // KNOWN GAP: the BE conversion is a plain replace of the four-digit year, so a
  // two-digit-year pattern has nothing to match and silently keeps the CE year.
  // Pinned deliberately — flagged for review rather than assumed correct.
  it("silently leaves a two-digit year in CE under a th locale", () => {
    expect(fmtDate(FEB_15, "dd/MM/yy", "th")).toBe("15/02/26"); // not 15/02/69
  });
});

describe("fmtDateStr", () => {
  it("parses an ISO date string and formats it", () => {
    expect(fmtDateStr("2026-12-24", "d MMM yyyy", "en")).toBe("24 Dec 2026");
    expect(fmtDateStr("2026-11-01", "d MMM yyyy", "th")).toBe("1 พ.ย. 2569");
  });

  it("reads the date in local time, not UTC, so the day never slips", () => {
    expect(fmtDateStr("2026-01-01", "yyyy-MM-dd", "en")).toBe("2026-01-01");
    expect(fmtDateStr("2026-12-31", "yyyy-MM-dd", "en")).toBe("2026-12-31");
  });
});

describe("fmtBangkokTime", () => {
  // The server runs in UTC: 02:40 UTC must read as 09:40 in Bangkok.
  it("shows Bangkok wall time whatever the process time zone", () => {
    expect(fmtBangkokTime("2026-11-18T02:40:00Z")).toBe("Nov 18, 2026, 09:40");
  });

  it("rolls the date over at Bangkok midnight", () => {
    expect(fmtBangkokTime("2026-11-18T17:30:00Z")).toBe("Nov 19, 2026, 00:30");
  });
});

describe("fmtStay", () => {
  it("names the month once, or twice when the stay crosses into the next", () => {
    expect(fmtStay("2026-12-28", "2026-12-30", "th")).toBe("28–30 ธ.ค.");
    expect(fmtStay("2026-12-31", "2027-01-02", "th")).toBe("31 ธ.ค.–2 ม.ค.");
    expect(fmtStay("2026-12-28", "2026-12-30", "en")).toBe("28–30 Dec");
  });
});

describe("fmtRange", () => {
  it("names the month and year once when both ends share them", () => {
    expect(fmtRange("2026-11-01", "2027-02-28", "th")).toBe("1 พ.ย. 2569 – 28 ก.พ. 2570");
    expect(fmtRange("2027-06-01", "2027-09-30", "th")).toBe("1 มิ.ย. – 30 ก.ย. 2570");
    expect(fmtRange("2027-04-10", "2027-04-16", "en")).toBe("10 – 16 Apr 2027");
  });
});
