import { describe, expect, it } from "vitest";
import { amountCell, BOM, cell, csvFilename, neutralize, toCsv } from "@/lib/export/csv";

describe("CSV formula-injection neutralization (spec §14)", () => {
  it("prefixes text starting with = + - @ tab or CR", () => {
    for (const bad of ["=SUM(A1:A9)", "+1+1", "-2+3", "@cmd", "\t=1", "\r=1", '=HYPERLINK("http://x","y")']) {
      expect(neutralize(bad).startsWith("'"), JSON.stringify(bad)).toBe(true);
    }
  });

  it("leaves ordinary text alone, including text with = inside", () => {
    for (const ok of ["Electricity bill", "a=b", "100% cash", "", " =leading space", "Ünïcödé සිංහල"]) {
      expect(neutralize(ok)).toBe(ok);
    }
  });
});

describe("CSV cells and documents (RFC 4180)", () => {
  it("quotes commas, quotes and line breaks; doubles quotes", () => {
    expect(cell('He said "hi", then left')).toBe('"He said ""hi"", then left"');
    expect(cell("line1\nline2")).toBe('"line1\nline2"');
    expect(cell("plain")).toBe("plain");
    expect(cell(null)).toBe("");
    expect(cell(undefined)).toBe("");
  });

  it("neutralizes before quoting, so a formula with commas stays inert and intact", () => {
    expect(cell("=1,2")).toBe("\"'=1,2\"");
    expect(cell("-cmd|' /C calc'!A0")).toBe("'-cmd|' /C calc'!A0");
  });

  it("writes amounts as exact plain numbers (never neutralized, never rounded)", () => {
    expect(amountCell(850000n)).toBe("8500.00");
    expect(amountCell(-850000n)).toBe("-8500.00");
    expect(amountCell(-5n)).toBe("-0.05");
    expect(amountCell(0n)).toBe("0.00");
    expect(amountCell(99_999_999_999_999n)).toBe("999999999999.99");
    expect(cell({ amountMinor: -125050n })).toBe("-1250.50");
    expect(cell({ number: 17 })).toBe("17");
  });

  it("joins rows with CRLF, ends with CRLF and starts with a BOM", () => {
    const csv = toCsv([["Date", "Amount"], ["2026-11-01", { amountMinor: 100n }]]);
    expect(csv).toBe(`${BOM}Date,Amount\r\n2026-11-01,1.00\r\n`);
  });

  it("makes safe ASCII file names", () => {
    expect(csvFilename(["clergy-ledger", "Parish", "monthly", "2026-11-01", "2026-11-30"])).toBe(
      "clergy-ledger_parish_monthly_2026-11-01_2026-11-30.csv");
    expect(csvFilename(["clergy-ledger", 'St. Mary\'s "Fund"/../x', "history"])).toBe("clergy-ledger_st-mary-s-fund-x_history.csv");
    expect(csvFilename(["", "  "])).toBe("export.csv");
  });
});
