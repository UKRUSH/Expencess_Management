import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { pdfFilename, renderPdf } from "@/lib/export/pdf";
import { reportPdf } from "@/lib/finance/report-pdf";
import type { AccountStatement, AnnualReport, CategoryReport, MonthlyReport } from "@/types/domain";

const header = { ledger: { id: "l1", name: "Parish" }, currency: "LKR" as const, generatedAt: "2026-12-18T08:30:00.000Z" };

async function pages(bytes: Uint8Array) {
  expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
  return (await PDFDocument.load(bytes)).getPageCount();
}

describe("PDF report documents", () => {
  it("renders a valid one-page document with summary, table and note", async () => {
    const bytes = await renderPdf({
      appName: "Clergy Ledger",
      title: "Monthly summary",
      meta: [["Ledger", "Parish"], ["Currency", "LKR"]],
      blocks: [
        { type: "summary", title: "Summary", rows: [{ label: "Income", value: "+LKR 1,000.00", tone: "income" }, { label: "Closing", value: "LKR 5.00", emphasis: true }] },
        { type: "table", title: "Accounts", columns: [{ header: "Account", width: 2 }, { header: "Balance", width: 1, align: "right" }], rows: [{ cells: ["Cash", "5.00"] }] },
        { type: "note", text: "Voids excluded." },
      ],
    });
    expect(await pages(bytes)).toBe(1);
  });

  it("breaks long tables across pages (header repeats) instead of overflowing", async () => {
    const rows = Array.from({ length: 200 }, (_, i) => ({ cells: [`Entry ${i} with a fairly long description that wraps onto a second line`, "1,000.00"] }));
    const bytes = await renderPdf({
      appName: "Clergy Ledger",
      title: "Account statement",
      meta: [["Ledger", "Parish"]],
      blocks: [{ type: "table", title: "Entries", columns: [{ header: "Description", width: 3 }, { header: "Amount", width: 1, align: "right" }], rows }],
    });
    expect(await pages(bytes)).toBeGreaterThan(3);
  });

  it("prints text the standard font can't encode (Sinhala, emoji) instead of failing", async () => {
    const bytes = await renderPdf({
      appName: "Clergy Ledger",
      title: "Category breakdown",
      meta: [["Ledger", "පල්ලිය 🙏"]],
      blocks: [{ type: "table", columns: [{ header: "Category", width: 1 }], rows: [{ cells: ["දානය − offering – “quoted” …"] }] }],
    });
    expect(await pages(bytes)).toBe(1);
  });

  it("names files like the CSV export, ending in .pdf", () => {
    expect(pdfFilename(["clergy-ledger", "Parish", "monthly", "2026-11-01", "2026-11-30"])).toBe("clergy-ledger_parish_monthly_2026-11-01_2026-11-30.pdf");
  });
});

describe("reportPdf for every report kind", () => {
  const snapshot = (asOf: string, totalMinor: bigint) => ({
    asOf,
    totalMinor,
    accounts: [{ accountId: "a1", name: "Cash", archived: false, opened: true, balanceMinor: totalMinor }],
  });

  it("monthly", async () => {
    const report: MonthlyReport = {
      ...header, kind: "monthly", period: { from: "2026-11-01", to: "2026-11-30", asOf: "2026-11-30" },
      balances: { opening: snapshot("2026-10-31", 100_000n), closing: snapshot("2026-11-30", 150_000n) },
      totals: { openingMovementsMinor: 0n, incomeMinor: 80_000n, expenseMinor: 30_000n, netMinor: 50_000n },
    };
    const file = await reportPdf(report);
    expect(file.filename).toBe("clergy-ledger_parish_monthly_2026-11-01_2026-11-30.pdf");
    expect(await pages(file.pdf)).toBe(1);
  });

  it("category", async () => {
    const side = { totalMinor: 10_000n, previousTotalMinor: 5_000n, rows: [{ categoryId: "c1", name: "Offerings", archived: false, currentMinor: 10_000n, previousMinor: 5_000n, sharePercent: 100, count: 3 }] };
    const report: CategoryReport = {
      ...header, kind: "category", period: { from: "2026-11-01", to: "2026-11-30" }, previous: { from: "2026-10-01", to: "2026-10-31" },
      income: side, expense: { totalMinor: 0n, previousTotalMinor: 0n, rows: [] },
    };
    expect(await pages((await reportPdf(report)).pdf)).toBe(1);
  });

  it("account statement", async () => {
    const report: AccountStatement = {
      ...header, kind: "account",
      account: { id: "a1", name: "Bank", type: "bank", openingDate: "2026-01-01", archived: false },
      period: { from: "2026-11-01", to: "2026-11-30", asOf: "2026-11-30" },
      startingBalanceMinor: 0n, endingBalanceMinor: -2_500n,
      totals: { openingMinor: 0n, incomeMinor: 0n, expenseMinor: 2_500n, transfersInMinor: 0n, transfersOutMinor: 0n },
      lines: [{ kind: "expense", id: "t1", date: "2026-11-05", description: "Electricity", category: "Utilities", counterparty: null, reference: "INV-9", amountMinor: -2_500n, balanceMinor: -2_500n }],
    };
    const file = await reportPdf(report);
    expect(file.filename).toBe("clergy-ledger_parish_bank_statement_2026-11-01_2026-11-30.pdf");
    expect(await pages(file.pdf)).toBe(1);
  });

  it("annual", async () => {
    const months = Array.from({ length: 12 }, (_, i) => ({
      month: `2026-${String(i + 1).padStart(2, "0")}`, incomeMinor: 1_000n, expenseMinor: 500n, netMinor: 500n, future: i === 11,
    }));
    const report: AnnualReport = {
      ...header, kind: "annual", year: 2026, period: { from: "2026-01-01", to: "2026-12-31", asOf: "2026-12-18" },
      openingBalanceMinor: 0n, closingBalanceMinor: 5_500n, openingMovementsMinor: 0n, incomeMinor: 11_000n, expenseMinor: 5_500n, netMinor: 5_500n, months,
    };
    expect(await pages((await reportPdf(report)).pdf)).toBe(1);
  });
});
