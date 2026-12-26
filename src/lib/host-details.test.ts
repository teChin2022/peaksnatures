import { describe, expect, it } from "vitest";
import { isBankAccount, isHostPhone, isPin, isPromptpayId } from "./host-details";

describe("host details", () => {
  it.each([["0812345678", true], ["081-234 5678", true], ["8123456789", false], ["081234567", false], ["+66812345678", false], ["", false]])("phone %j: %s", (value, ok) => {
    expect(isHostPhone(value)).toBe(ok);
  });

  it.each([["0812345678", true], ["1-2345-67890-12-3", true], ["123456789012345", true], ["1234567890", false], ["08123456789", false], ["", false]])("PromptPay %j: %s", (value, ok) => {
    expect(isPromptpayId(value)).toBe(ok);
  });

  it.each([["123-4-56789-0", true], ["123456789012345", true], ["12345", false], ["1234567890123456", false]])("bank account %j: %s", (value, ok) => {
    expect(isBankAccount(value)).toBe(ok);
  });

  it.each([["1234", true], ["123456", true], ["123", false], ["1234567", false], ["12a4", false]])("PIN %j: %s", (value, ok) => {
    expect(isPin(value)).toBe(ok);
  });
});
