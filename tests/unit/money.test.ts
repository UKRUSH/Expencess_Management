import { describe, expect, it } from "vitest";
import {
  formatFlowAmount,
  formatMoney,
  MAX_AMOUNT_MINOR,
  minorFromJson,
  minorToDecimalString,
  minorToJson,
  parseMoneyInput,
  type MoneyParseResult,
} from "@/lib/money";

function minorOf(result: MoneyParseResult): bigint {
  if (!result.ok) throw new Error(`expected ok, got ${result.code}`);
  return result.minor;
}

function codeOf(result: MoneyParseResult): string {
  if (result.ok) throw new Error(`expected error, got ${result.minor}`);
  return result.code;
}

describe("parseMoneyInput", () => {
  it.each([
    ["1250", 125000n],
    ["1250.5", 125050n],
    ["1250.50", 125050n],
    ["1,250.50", 125050n],
    ["1,000,000", 100000000n],
    ["0.01", 1n],
    ["0.1", 10n],
    ["  80000  ", 8000000n],
    ["007.50", 750n],
    ["999999999999.99", MAX_AMOUNT_MINOR],
  ])("parses %j exactly", (input, expected) => {
    expect(minorOf(parseMoneyInput(input))).toBe(expected);
  });

  it("does not use floating point (0.1 + 0.2 style values stay exact)", () => {
    expect(minorOf(parseMoneyInput("0.29"))).toBe(29n);
    expect(minorOf(parseMoneyInput("1.15"))).toBe(115n);
    expect(minorOf(parseMoneyInput("4.35"))).toBe(435n);
    expect(minorOf(parseMoneyInput("123456789012.34"))).toBe(12345678901234n);
  });

  it.each([
    ["", "EMPTY"],
    ["   ", "EMPTY"],
    ["abc", "INVALID_FORMAT"],
    ["1e5", "INVALID_FORMAT"],
    ["1E5", "INVALID_FORMAT"],
    ["NaN", "INVALID_FORMAT"],
    ["Infinity", "INVALID_FORMAT"],
    ["0x10", "INVALID_FORMAT"],
    ["+5", "INVALID_FORMAT"],
    ["--5", "INVALID_FORMAT"],
    ["12.", "INVALID_FORMAT"],
    [".5", "INVALID_FORMAT"],
    ["1,25", "INVALID_FORMAT"],
    ["12,50.00", "INVALID_FORMAT"],
    ["1 250", "INVALID_FORMAT"],
    ["1.2.3", "INVALID_FORMAT"],
    ["١٢٣", "INVALID_FORMAT"],
    ["1.234", "TOO_MANY_DECIMALS"],
    ["0", "ZERO_NOT_ALLOWED"],
    ["0.00", "ZERO_NOT_ALLOWED"],
    ["-5", "NEGATIVE_NOT_ALLOWED"],
    ["1000000000000", "TOO_LARGE"],
    ["99999999999999999999999", "TOO_LARGE"],
  ])("rejects %j with %s", (input, code) => {
    expect(codeOf(parseMoneyInput(input))).toBe(code);
  });

  it("allows signed values and zero only when asked (opening balances)", () => {
    expect(minorOf(parseMoneyInput("-1,250.50", { allowNegative: true }))).toBe(-125050n);
    expect(minorOf(parseMoneyInput("0", { allowZero: true }))).toBe(0n);
    expect(minorOf(parseMoneyInput("-0", { allowZero: true, allowNegative: true }))).toBe(0n);
  });

  it("respects a custom maximum", () => {
    expect(codeOf(parseMoneyInput("100.01", { maxAbsMinor: 10000n }))).toBe("TOO_LARGE");
    expect(minorOf(parseMoneyInput("100", { maxAbsMinor: 10000n }))).toBe(10000n);
  });

  it("returns a plain-language message", () => {
    const result = parseMoneyInput("0");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toBe("Enter an amount greater than zero.");
  });
});

describe("formatting", () => {
  it("formats LKR per spec §15", () => {
    expect(formatMoney(125050n)).toBe("LKR 1,250.50");
    expect(formatMoney(-125050n)).toBe("-LKR 1,250.50");
    expect(formatMoney(0n)).toBe("LKR 0.00");
    expect(formatMoney(5n)).toBe("LKR 0.05");
    expect(formatMoney(4500000n)).toBe("LKR 45,000.00");
    expect(formatMoney(MAX_AMOUNT_MINOR)).toBe("LKR 999,999,999,999.99");
  });

  it("supports sign display options", () => {
    expect(formatMoney(100n, { signDisplay: "always" })).toBe("+LKR 1.00");
    expect(formatMoney(-100n, { signDisplay: "always" })).toBe("-LKR 1.00");
    expect(formatMoney(0n, { signDisplay: "always" })).toBe("LKR 0.00");
    expect(formatMoney(-100n, { signDisplay: "never" })).toBe("LKR 1.00");
    expect(formatMoney(123456n, { showCurrency: false })).toBe("1,234.56");
  });

  it("signs income and expense by direction, not stored sign", () => {
    expect(formatFlowAmount(2000000n, "income")).toBe("+LKR 20,000.00");
    expect(formatFlowAmount(850000n, "expense")).toBe("-LKR 8,500.00");
  });

  it("produces edit-form decimal text", () => {
    expect(minorToDecimalString(125050n)).toBe("1250.50");
    expect(minorToDecimalString(-5n)).toBe("-0.05");
    expect(minorToDecimalString(0n)).toBe("0.00");
  });

  it("round-trips parse -> decimal string -> parse", () => {
    for (const text of ["0.01", "1.10", "1250.50", "999999999999.99"]) {
      const minor = minorOf(parseMoneyInput(text));
      expect(minorOf(parseMoneyInput(minorToDecimalString(minor)))).toBe(minor);
    }
  });
});

describe("JSON boundary", () => {
  it("serializes as integer strings", () => {
    expect(minorToJson(850000n)).toBe("850000");
    expect(minorToJson(-1n)).toBe("-1");
  });

  it("accepts only integer strings", () => {
    expect(minorFromJson("850000")).toBe(850000n);
    expect(minorFromJson("-125050")).toBe(-125050n);
    expect(minorFromJson("-0")).toBe(0n);
    expect(minorFromJson(850000)).toBeNull();
    expect(minorFromJson("8500.00")).toBeNull();
    expect(minorFromJson("1e5")).toBeNull();
    expect(minorFromJson("")).toBeNull();
    expect(minorFromJson(null)).toBeNull();
    expect(minorFromJson("12345678901234567890")).toBeNull();
  });
});
