import "server-only";
import { APP_NAME, APP_TIMEZONE } from "@/lib/config/app";
import { formatLocalDate, formatTimestamp } from "@/lib/dates";
import { type PdfBlock, type PdfDocumentSpec, pdfFilename, renderPdf, type Tone } from "@/lib/export/pdf";
import { formatMoney } from "@/lib/money";
import type { Report, StatementLineKind } from "@/types/domain";

/**
 * Printable PDF of a report (spec §6, decision D84 follow-up). Same figures as
 * the CSV and the on-screen report: period totals separate from as-of
 * balances, voids excluded, transfers never income or expense.
 */

export interface PdfFile {
  filename: string;
  pdf: Uint8Array;
}

const SLUG = "clergy-ledger";
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const money = (minor: bigint) => formatMoney(minor);
/** Table cells: the currency is in the column header, so amounts stay compact. */
const cell = (minor: bigint) => formatMoney(minor, { showCurrency: false });
const signed = (minor: bigint) => formatMoney(minor, { signDisplay: "always", showCurrency: false });
const range = (from: string, to: string) => `${formatLocalDate(from)} - ${formatLocalDate(to)}`;
const tone = (minor: bigint): Tone | undefined => (minor > 0n ? "income" : minor < 0n ? "expense" : undefined);

const KIND_LABELS: Record<StatementLineKind, string> = {
  opening: "Opening balance",
  income: "Income",
  expense: "Expense",
  transfer_in: "Transfer in",
  transfer_out: "Transfer out",
};

const FOOTNOTE =
  `Amounts in LKR. Times in ${APP_TIMEZONE}. Voided entries are excluded and transfers are never counted as income or expense. ` +
  "Characters the PDF font can't show print as \"?\"; the CSV export keeps the exact text.";

function spec(report: Report, title: string, period: string, blocks: PdfBlock[], extra: [string, string][] = []): PdfDocumentSpec {
  return {
    appName: APP_NAME,
    title,
    meta: [
      ["Ledger", report.ledger.name],
      ["Currency", report.currency],
      ["Period", period],
      ["Generated", `${formatTimestamp(report.generatedAt)} (${APP_TIMEZONE})`],
      ...extra,
    ],
    blocks,
    footnote: FOOTNOTE,
  };
}

function build(report: Report): { spec: PdfDocumentSpec; name: string[] } {
  switch (report.kind) {
    case "monthly": {
      const { period, balances, totals } = report;
      return {
        name: [SLUG, report.ledger.name, "monthly", period.from, period.to],
        spec: spec(report, "Monthly summary", range(period.from, period.to), [
          {
            type: "summary",
            title: "Summary",
            rows: [
              { label: `Opening balance (as of ${formatLocalDate(balances.opening.asOf)})`, value: money(balances.opening.totalMinor) },
              { label: "New account opening balances (not income)", value: money(totals.openingMovementsMinor) },
              { label: "Income", value: formatMoney(totals.incomeMinor, { signDisplay: "always" }), tone: "income" },
              { label: "Expenses", value: formatMoney(-totals.expenseMinor, { signDisplay: "always" }), tone: "expense" },
              { label: "Net cash flow", value: formatMoney(totals.netMinor, { signDisplay: "always" }), tone: tone(totals.netMinor) },
              { label: `Closing balance (as of ${formatLocalDate(balances.closing.asOf)})`, value: money(balances.closing.totalMinor), emphasis: true },
            ],
          },
          {
            type: "table",
            title: "Accounts",
            columns: [
              { header: "Account", width: 3.2 },
              { header: "Opening (LKR)", width: 1.6, align: "right" },
              { header: "Closing (LKR)", width: 1.6, align: "right" },
              { header: "Change (LKR)", width: 1.6, align: "right" },
            ],
            rows: [
              ...balances.closing.accounts.map((c) => {
                const opening = balances.opening.accounts.find((a) => a.accountId === c.accountId)?.balanceMinor ?? 0n;
                return { cells: [c.name + (c.archived ? " (archived)" : ""), cell(opening), cell(c.balanceMinor), signed(c.balanceMinor - opening)] };
              }),
              {
                emphasis: true,
                cells: ["Total", cell(balances.opening.totalMinor), cell(balances.closing.totalMinor), signed(balances.closing.totalMinor - balances.opening.totalMinor)],
              },
            ],
            empty: "No accounts in this ledger yet.",
          },
        ]),
      };
    }

    case "category": {
      const side = (title: string, s: typeof report.income): PdfBlock => ({
        type: "table",
        title,
        columns: [
          { header: "Category", width: 3 },
          { header: "This period", width: 1.5, align: "right" },
          { header: "Share", width: 0.8, align: "right" },
          { header: "Previous", width: 1.5, align: "right" },
          { header: "Change", width: 1.5, align: "right" },
          { header: "Records", width: 0.9, align: "right" },
        ],
        rows: [
          ...s.rows.map((r) => ({
            cells: [
              r.name + (r.archived ? " (archived)" : ""),
              cell(r.currentMinor),
              r.sharePercent === null ? "-" : `${r.sharePercent.toFixed(1)}%`,
              cell(r.previousMinor),
              signed(r.currentMinor - r.previousMinor),
              String(r.count),
            ],
          })),
          ...(s.rows.length
            ? [{ emphasis: true, cells: ["Total", cell(s.totalMinor), s.totalMinor === 0n ? "-" : "100%", cell(s.previousTotalMinor), signed(s.totalMinor - s.previousTotalMinor), ""] }]
            : []),
        ],
        empty: "No entries in this period.",
      });
      return {
        name: [SLUG, report.ledger.name, "categories", report.period.from, report.period.to],
        spec: spec(
          report,
          "Category breakdown",
          range(report.period.from, report.period.to),
          [
            {
              type: "summary",
              title: "Summary",
              rows: [
                { label: "Income", value: money(report.income.totalMinor), tone: "income" },
                { label: "Expenses", value: money(report.expense.totalMinor), tone: "expense" },
                { label: "Net", value: formatMoney(report.income.totalMinor - report.expense.totalMinor, { signDisplay: "always" }), emphasis: true },
              ],
            },
            side("Income by category (LKR)", report.income),
            side("Expenses by category (LKR)", report.expense),
          ],
          [["Compared with", range(report.previous.from, report.previous.to)]],
        ),
      };
    }

    case "account": {
      const { account, period, totals } = report;
      return {
        name: [SLUG, report.ledger.name, account.name, "statement", period.from, period.to],
        spec: spec(
          report,
          "Account statement",
          range(period.from, period.to),
          [
            {
              type: "summary",
              title: "Summary",
              rows: [
                { label: `Starting balance (${formatLocalDate(period.from)})`, value: money(report.startingBalanceMinor) },
                ...(totals.openingMinor ? [{ label: "Opening balance in period", value: money(totals.openingMinor) }] : []),
                { label: "Income", value: formatMoney(totals.incomeMinor, { signDisplay: "always" }), tone: "income" as const },
                { label: "Expenses", value: formatMoney(-totals.expenseMinor, { signDisplay: "always" }), tone: "expense" as const },
                { label: "Transfers in", value: formatMoney(totals.transfersInMinor, { signDisplay: "always" }) },
                { label: "Transfers out", value: formatMoney(-totals.transfersOutMinor, { signDisplay: "always" }) },
                { label: `Ending balance (as of ${formatLocalDate(period.asOf)})`, value: money(report.endingBalanceMinor), emphasis: true },
              ],
            },
            {
              type: "table",
              title: "Entries (LKR)",
              columns: [
                { header: "Date", width: 1.25 },
                { header: "Kind", width: 1.15 },
                { header: "Description", width: 2.6 },
                { header: "Category / account", width: 1.9 },
                { header: "Amount", width: 1.4, align: "right" },
                { header: "Balance", width: 1.4, align: "right" },
              ],
              rows: [
                { muted: true, cells: [formatLocalDate(period.from), "Starting balance", "", "", "", cell(report.startingBalanceMinor)] },
                ...report.lines.map((l) => ({
                  cells: [
                    formatLocalDate(l.date),
                    KIND_LABELS[l.kind],
                    [l.description, l.reference ? `Ref ${l.reference}` : ""].filter(Boolean).join(" · "),
                    l.category ?? l.counterparty ?? "",
                    signed(l.amountMinor),
                    cell(l.balanceMinor),
                  ],
                })),
                { emphasis: true, cells: [formatLocalDate(period.asOf), "Ending balance", "", "", "", cell(report.endingBalanceMinor)] },
              ],
            },
          ],
          [["Account", account.name + (account.archived ? " (archived)" : "")]],
        ),
      };
    }

    case "annual": {
      return {
        name: [SLUG, report.ledger.name, "annual", String(report.year)],
        spec: spec(report, "Annual report", `Year ${report.year} (to ${formatLocalDate(report.period.asOf)})`, [
          {
            type: "summary",
            title: "Summary",
            rows: [
              { label: `Opening balance (end of ${report.year - 1})`, value: money(report.openingBalanceMinor) },
              { label: "New account opening balances (not income)", value: money(report.openingMovementsMinor) },
              { label: "Income", value: formatMoney(report.incomeMinor, { signDisplay: "always" }), tone: "income" },
              { label: "Expenses", value: formatMoney(-report.expenseMinor, { signDisplay: "always" }), tone: "expense" },
              { label: "Net cash flow", value: formatMoney(report.netMinor, { signDisplay: "always" }), tone: tone(report.netMinor) },
              { label: `Closing balance (as of ${formatLocalDate(report.period.asOf)})`, value: money(report.closingBalanceMinor), emphasis: true },
            ],
          },
          {
            type: "table",
            title: "Month by month (LKR)",
            columns: [
              { header: "Month", width: 2.2 },
              { header: "Income", width: 1.6, align: "right" },
              { header: "Expenses", width: 1.6, align: "right" },
              { header: "Net cash flow", width: 1.6, align: "right" },
            ],
            rows: [
              ...report.months.map((m) => ({
                muted: m.future,
                cells: [
                  `${MONTHS[Number(m.month.slice(5)) - 1]} ${report.year}`,
                  m.future ? "-" : cell(m.incomeMinor),
                  m.future ? "-" : cell(-m.expenseMinor),
                  m.future ? "-" : signed(m.netMinor),
                ],
              })),
              { emphasis: true, cells: ["Year total", cell(report.incomeMinor), cell(-report.expenseMinor), signed(report.netMinor)] },
            ],
          },
        ]),
      };
    }
  }
}

export async function reportPdf(report: Report): Promise<PdfFile> {
  const { spec: doc, name } = build(report);
  return { filename: pdfFilename(name), pdf: await renderPdf(doc) };
}
