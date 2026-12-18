import "server-only";
import type { CurrentUser } from "@/lib/auth/identity";
import { APP_NAME, CURRENCY_CODE } from "@/lib/config/app";
import { formatTimestamp } from "@/lib/dates";
import { type Cell, csvFilename, toCsv } from "@/lib/export/csv";
import { PAYMENT_METHOD_LABELS } from "@/lib/finance/audit";
import { listHistoryForExport } from "@/lib/finance/history";
import type { Activity, Report } from "@/types/domain";
import type { HistoryFilters } from "@/lib/validation/history";

/**
 * CSV exports (spec §6). Every file starts with clearly labelled metadata
 * (application, report, ledger, currency, period, filters, generation time,
 * record count and totals), then a blank line, then the table. Amounts are
 * exact plain numbers; user text is neutralized against formula injection.
 */

export interface CsvFile {
  filename: string;
  csv: string;
}

const amount = (minor: bigint): Cell => ({ amountMinor: minor });
const generated = (iso: string) => `${formatTimestamp(iso)} Asia/Colombo (${iso})`;
const SLUG = "clergy-ledger";

function metadata(rows: [string, Cell][]): Cell[][] {
  return [[`${APP_NAME} export`], ...rows.map(([key, value]) => [key, value]), []];
}

// -----------------------------------------------------------------------------
// History
// -----------------------------------------------------------------------------
const HISTORY_HEADER: Cell[] = [
  "Date", "Kind", "Status", "Title", "Category", "Account", "From account", "To account",
  "Amount", "Currency", "Payment method", "Reference", "Notes", "Void reason", "Record ID", "Created (UTC)",
];

function historyRow(a: Activity): Cell[] {
  const status = a.item.status === "void" ? "Void" : "Posted";
  if (a.kind === "transfer") {
    const x = a.item;
    return [x.transferDate, "Transfer", status, null, null, null, x.fromAccountName, x.toAccountName,
      amount(x.amountMinor), CURRENCY_CODE, null, null, x.notes, x.voidReason, x.id, x.createdAt];
  }
  const t = a.item;
  return [t.transactionDate, t.type === "income" ? "Income" : "Expense", status, t.title, t.categoryName, t.accountName, null, null,
    amount(t.type === "income" ? t.amountMinor : -t.amountMinor), CURRENCY_CODE,
    t.paymentMethod ? PAYMENT_METHOD_LABELS[t.paymentMethod] : null, t.reference, t.notes, t.voidReason, t.id, t.createdAt];
}

/**
 * The entire filtered history, oldest first. Amount is signed for entries
 * (income +, expense -) and positive for transfers (direction in the From/To
 * columns). Voids are included and marked; the totals exclude them.
 */
export async function historyCsv(
  user: CurrentUser,
  ledger: { id: string; name: string },
  filters: HistoryFilters,
  filterDescription: string,
): Promise<CsvFile> {
  const items = await listHistoryForExport(user, ledger.id, filters);
  const posted = items.filter((a) => a.item.status === "posted");
  const sum = (pick: (a: Activity) => boolean) => posted.filter(pick).reduce((s, a) => s + a.item.amountMinor, 0n);
  const generatedAt = new Date().toISOString();
  const rows: Cell[][] = [
    ...metadata([
      ["Report", "History"],
      ["Ledger", ledger.name],
      ["Currency", CURRENCY_CODE],
      ["Period", filters.from || filters.to ? `${filters.from ?? "start"} to ${filters.to ?? "today"}` : "All dates"],
      ["Filters", filterDescription || "None"],
      ["Generated", generated(generatedAt)],
      ["Records", { number: items.length }],
      ["Posted income", amount(sum((a) => a.kind === "transaction" && a.item.type === "income"))],
      ["Posted expenses", amount(sum((a) => a.kind === "transaction" && a.item.type === "expense"))],
      ["Posted transfers", amount(sum((a) => a.kind === "transfer"))],
    ]),
    HISTORY_HEADER,
    ...items.map(historyRow),
  ];
  return {
    filename: csvFilename([SLUG, ledger.name, "history", filters.from ?? "", filters.to ?? "", generatedAt.slice(0, 10)]),
    csv: toCsv(rows),
  };
}

// -----------------------------------------------------------------------------
// Reports
// -----------------------------------------------------------------------------
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function reportCsv(report: Report): CsvFile {
  const base: [string, Cell][] = [["Ledger", report.ledger.name], ["Currency", report.currency]];
  const when: [string, Cell] = ["Generated", generated(report.generatedAt)];

  switch (report.kind) {
    case "monthly": {
      const { period, balances, totals } = report;
      const rows: Cell[][] = [
        ...metadata([["Report", "Monthly summary"], ...base, ["Period", `${period.from} to ${period.to}`],
          ["Balances as of", `${balances.opening.asOf} (opening) and ${balances.closing.asOf} (closing)`], when]),
        ["Line", "Amount"],
        ["Opening balance (as of " + balances.opening.asOf + ")", amount(balances.opening.totalMinor)],
        ["New account opening balances (not income)", amount(totals.openingMovementsMinor)],
        ["Income", amount(totals.incomeMinor)],
        ["Expenses", amount(-totals.expenseMinor)],
        ["Net cash flow", amount(totals.netMinor)],
        ["Closing balance (as of " + balances.closing.asOf + ")", amount(balances.closing.totalMinor)],
        [],
        ["Account", "Opening balance", "Closing balance", "Change", "Archived"],
        ...balances.closing.accounts.map((c) => {
          const o = balances.opening.accounts.find((a) => a.accountId === c.accountId);
          const opening = o?.balanceMinor ?? 0n;
          return [c.name, amount(opening), amount(c.balanceMinor), amount(c.balanceMinor - opening), c.archived ? "Yes" : "No"];
        }),
      ];
      return { filename: csvFilename([SLUG, report.ledger.name, "monthly", period.from, period.to]), csv: toCsv(rows) };
    }
    case "category": {
      const section = (title: string, s: typeof report.income): Cell[][] => [
        [title, "This period", "Share %", "Previous period", "Change", "Records"],
        ...s.rows.map((r) => [r.name + (r.archived ? " (archived)" : ""), amount(r.currentMinor),
          r.sharePercent === null ? null : { number: r.sharePercent }, amount(r.previousMinor), amount(r.currentMinor - r.previousMinor), { number: r.count }]),
        ["Total", amount(s.totalMinor), s.totalMinor === 0n ? null : { number: 100 }, amount(s.previousTotalMinor), amount(s.totalMinor - s.previousTotalMinor), null],
        [],
      ];
      const rows: Cell[][] = [
        ...metadata([["Report", "Category breakdown"], ...base, ["Period", `${report.period.from} to ${report.period.to}`],
          ["Compared with", `${report.previous.from} to ${report.previous.to}`], ["Excludes", "Voided entries and transfers"], when]),
        ...section("Income category", report.income),
        ...section("Expense category", report.expense),
      ];
      return { filename: csvFilename([SLUG, report.ledger.name, "categories", report.period.from, report.period.to]), csv: toCsv(rows) };
    }
    case "account": {
      const { account, period, totals } = report;
      const rows: Cell[][] = [
        ...metadata([["Report", "Account statement"], ...base, ["Account", account.name + (account.archived ? " (archived)" : "")],
          ["Period", `${period.from} to ${period.to}`], ["Balances as of", period.asOf], when,
          ["Starting balance", amount(report.startingBalanceMinor)],
          ["Opening balance in period", amount(totals.openingMinor)],
          ["Income", amount(totals.incomeMinor)],
          ["Expenses", amount(-totals.expenseMinor)],
          ["Transfers in", amount(totals.transfersInMinor)],
          ["Transfers out", amount(-totals.transfersOutMinor)],
          ["Ending balance", amount(report.endingBalanceMinor)]]),
        ["Date", "Kind", "Description", "Category", "Other account", "Reference", "Amount", "Balance", "Record ID"],
        [period.from, "Starting balance", null, null, null, null, null, amount(report.startingBalanceMinor), null],
        ...report.lines.map((l) => [l.date, { opening: "Opening balance", income: "Income", expense: "Expense", transfer_in: "Transfer in", transfer_out: "Transfer out" }[l.kind],
          l.description, l.category, l.counterparty, l.reference, amount(l.amountMinor), amount(l.balanceMinor), l.id]),
        [period.asOf, "Ending balance", null, null, null, null, null, amount(report.endingBalanceMinor), null],
      ];
      return { filename: csvFilename([SLUG, report.ledger.name, account.name, "statement", period.from, period.to]), csv: toCsv(rows) };
    }
    case "annual": {
      const rows: Cell[][] = [
        ...metadata([["Report", "Annual report"], ...base, ["Year", { number: report.year }], ["Balances as of", report.period.asOf], when]),
        ["Month", "Income", "Expenses", "Net cash flow"],
        ...report.months.map((m) => [`${MONTH_NAMES[Number(m.month.slice(5)) - 1]} ${report.year}`,
          m.future ? null : amount(m.incomeMinor), m.future ? null : amount(-m.expenseMinor), m.future ? null : amount(m.netMinor)]),
        ["Year total", amount(report.incomeMinor), amount(-report.expenseMinor), amount(report.netMinor)],
        [],
        ["Line", "Amount"],
        [`Opening balance (end of ${report.year - 1})`, amount(report.openingBalanceMinor)],
        ["New account opening balances (not income)", amount(report.openingMovementsMinor)],
        ["Net cash flow", amount(report.netMinor)],
        [`Closing balance (as of ${report.period.asOf})`, amount(report.closingBalanceMinor)],
      ];
      return { filename: csvFilename([SLUG, report.ledger.name, "annual", String(report.year)]), csv: toCsv(rows) };
    }
  }
}
