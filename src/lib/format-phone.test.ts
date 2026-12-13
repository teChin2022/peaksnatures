import { describe, expect, it } from "vitest";
import { formatThaiPhone } from "@/lib/format-phone";

describe("formatThaiPhone", () => {
  // The /[slug] footer wrote 062-206-6259 while the host card above it wrote 0622066259 (critique 2026-12-13).
  it("groups a 10-digit mobile number 3-3-4", () => {
    expect(formatThaiPhone("0622066259")).toBe("062-206-6259");
  });

  it("leaves any other number as the host typed it", () => {
    expect(formatThaiPhone("021234567")).toBe("021234567");
    expect(formatThaiPhone("+66 62 206 6259")).toBe("+66 62 206 6259");
  });
});
