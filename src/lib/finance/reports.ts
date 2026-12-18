import "server-only";
import { type CurrentUser, identityOf } from "@/lib/auth/identity";
import { CURRENCY_CODE } from "@/lib/config/app";
import { callApi, withDb } from "@/lib/db/transaction";
import { addDays, todayLocalDate } from "@/lib/dates";
import { getLedgerBalances } from "@/lib/finance/balances";
import { toMinor } from "@/lib/finance/mappers";
import { previousPeriod, resolvePeriod, yearRange } from "@/lib/finance/period";
import { listAccounts } from "@/lib/finance/setup";
import { getLedgerSummary } from "@/lib/finance/summary";
import type {
  AccountStatement,
  AccountType,
  AnnualReport,
  BalanceSnapshot,
  CategoryReport,
  CategoryReportSide,
  CategoryTotal,
  LedgerSummary,
  MonthlyReport,
  StatementLineKind,
} from "@/types/domain";

/**
 * Reports (spec §6), computed by the database over the whole authorized
 * ledger. Every report states ledger, currency, period and generation time,
 * and keeps period totals apart from as-of balances. Voids never count;
 * transfers never count as income or expense; opening balances of accounts
 * opened inside a period are shown as opening movements, never income.
 */

type LedgerRef = { id: string; name: string };

const header = (ledger: LedgerRef) => ({
  ledger: { id: ledger.id, name: ledger.name },
  currency: CURRENCY_CODE,
  generatedAt: new Date().toISOString(),
});

async function snapshot(user: CurrentUser, ledgerId: string, asOf: string, names: Map<string, { name: string; archived: boolean }>): Promise<BalanceSnapshot> {
  const balances = await getLedgerBalances(user, ledgerId, asOf);
  return {
    asOf: balances.asOf,
    totalMinor: balances.totalMinor,
    accounts: balances.accounts
      .map((b) => ({
        accountId: b.accountId,
        name: names.get(b.accountId)?.name ?? "Account",
        archived: names.get(b.accountId)?.archived ?? false,
        opened: b.opened,
        balanceMinor: b.balanceMinor,
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

async function accountNames(user: CurrentUser, ledgerId: string) {
  const accounts = await listAccounts(user, ledgerId);
  return new Map(accounts.map((a) => [a.id, { name: a.name, archived: a.archivedAt !== null }]));
}

/** Monthly (any period) summary: opening, opening movements, income, expense, net, closing, per account. */
export async function monthlyReport(user: CurrentUser, ledger: LedgerRef, from: string, to: string): Promise<MonthlyReport> {
  const summary = await getLedgerSummary(user, ledger.id, from, to); // validates the period first
  const names = await accountNames(user, ledger.id);
  const [opening, closing] = await Promise.all([
    snapshot(user, ledger.id, addDays(from, -1), names),
    snapshot(user, ledger.id, summary.asOf, names),
  ]);
  return {
    kind: "monthly",
    ...header(ledger),
    period: { from: summary.from, to: summary.to, asOf: summary.asOf },
    balances: { opening, closing },
    totals: {
      openingMovementsMinor: summary.openingMovementsMinor,
      incomeMinor: summary.incomeMinor,
      expenseMinor: summary.expenseMinor,
      netMinor: summary.netMinor,
    },
  };
}

function side(kind: "income" | "expense", current: LedgerSummary, previous: LedgerSummary): CategoryReportSide {
  const cur = current.categories.filter((c) => c.kind === kind);
  const prev = new Map(previous.categories.filter((c) => c.kind === kind).map((c) => [c.categoryId, c]));
  const total = kind === "income" ? current.incomeMinor : current.expenseMinor;
  const share = (value: bigint) => (total === 0n ? null : Number((value * 1000n) / total) / 10);
  const rows = cur.map((c) => ({
    categoryId: c.categoryId,
    name: c.name,
    archived: c.archived,
    currentMinor: c.totalMinor,
    previousMinor: prev.get(c.categoryId)?.totalMinor ?? 0n,
    sharePercent: share(c.totalMinor),
    count: c.count,
  }));
  // Categories used only in the previous period still appear (current 0), so the comparison is complete.
  const seen = new Set(cur.map((c) => c.categoryId));
  for (const p of prev.values() as Iterable<CategoryTotal>) {
    if (!seen.has(p.categoryId)) {
      rows.push({ categoryId: p.categoryId, name: p.name, archived: p.archived, currentMinor: 0n, previousMinor: p.totalMinor, sharePercent: share(0n), count: 0 });
    }
  }
  return { totalMinor: total, previousTotalMinor: kind === "income" ? previous.incomeMinor : previous.expenseMinor, rows };
}

/** Income and expense by category, with shares and the previous comparable period. */
export async function categoryReport(user: CurrentUser, ledger: LedgerRef, from: string, to: string): Promise<CategoryReport> {
  const prev = previousPeriod(from, to);
  const current = await getLedgerSummary(user, ledger.id, from, to);
  const previous = await getLedgerSummary(user, ledger.id, prev.from, prev.to);
  return {
    kind: "category",
    ...header(ledger),
    period: { from: current.from, to: current.to },
    previous: prev,
    income: side("income", current, previous),
    expense: side("expense", current, previous),
  };
}

interface StatementJson {
  account: { id: string; ledger_id: string; name: string; type: string; opening_date: string; archived: boolean };
  from: string;
  to: string;
  as_of: string;
  starting_balance_minor: string;
  ending_balance_minor: string;
  totals: { opening_minor: string; income_minor: string; expense_minor: string; transfers_in_minor: string; transfers_out_minor: string };
  lines: {
    kind: StatementLineKind;
    id: string | null;
    date: string;
    description: string;
    category: string | null;
    counterparty: string | null;
    reference: string | null;
    amount_minor: string;
    balance_minor: string;
  }[];
}

/** Account statement: starting/ending balance and every posted line with a running balance. */
export async function accountStatement(user: CurrentUser, ledgers: LedgerRef[], accountId: string, from: string, to: string): Promise<AccountStatement> {
  const s = await withDb(identityOf(user), (db) => callApi<StatementJson>(db, "account_statement", accountId, from, to));
  const ledger = ledgers.find((l) => l.id === s.account.ledger_id) ?? { id: s.account.ledger_id, name: "Ledger" };
  return {
    kind: "account",
    ...header(ledger),
    account: {
      id: s.account.id,
      name: s.account.name,
      type: s.account.type as AccountType,
      openingDate: s.account.opening_date,
      archived: s.account.archived,
    },
    period: { from: s.from, to: s.to, asOf: s.as_of },
    startingBalanceMinor: toMinor(s.starting_balance_minor),
    endingBalanceMinor: toMinor(s.ending_balance_minor),
    totals: {
      openingMinor: toMinor(s.totals.opening_minor),
      incomeMinor: toMinor(s.totals.income_minor),
      expenseMinor: toMinor(s.totals.expense_minor),
      transfersInMinor: toMinor(s.totals.transfers_in_minor),
      transfersOutMinor: toMinor(s.totals.transfers_out_minor),
    },
    lines: s.lines.map((l) => ({
      kind: l.kind,
      id: l.id,
      date: l.date,
      description: l.description,
      category: l.category,
      counterparty: l.counterparty,
      reference: l.reference,
      amountMinor: toMinor(l.amount_minor),
      balanceMinor: toMinor(l.balance_minor),
    })),
  };
}

/** A calendar year: monthly totals, annual net, year opening and closing balance. */
export async function annualReport(user: CurrentUser, ledger: LedgerRef, year: number): Promise<AnnualReport> {
  const { from, to } = yearRange(year);
  const summary = await getLedgerSummary(user, ledger.id, from, to); // refuses future years
  const byMonth = new Map(summary.trend.map((p) => [p.bucket.slice(0, 7), p]));
  const thisMonth = todayLocalDate().slice(0, 7);
  const months = Array.from({ length: 12 }, (_, i) => {
    const month = `${year}-${String(i + 1).padStart(2, "0")}`;
    const point = byMonth.get(month);
    const incomeMinor = point?.incomeMinor ?? 0n;
    const expenseMinor = point?.expenseMinor ?? 0n;
    return { month, incomeMinor, expenseMinor, netMinor: incomeMinor - expenseMinor, future: month > thisMonth };
  });
  return {
    kind: "annual",
    ...header(ledger),
    year,
    period: { from, to, asOf: summary.asOf },
    openingBalanceMinor: summary.openingBalanceMinor,
    closingBalanceMinor: summary.closingBalanceMinor,
    openingMovementsMinor: summary.openingMovementsMinor,
    incomeMinor: summary.incomeMinor,
    expenseMinor: summary.expenseMinor,
    netMinor: summary.netMinor,
    months,
  };
}

/** Thrown when a report names a ledger or account the user can't see (answered as 404). */
export class ReportNotFoundError extends Error {
  constructor() {
    super("Not found.");
  }
}

export interface ReportRequest {
  ledgerId: string;
  kind: "monthly" | "category" | "account" | "annual";
  range?: "this-month" | "last-month" | "this-year";
  from?: string;
  to?: string;
  accountId?: string;
  year?: number;
}

/**
 * Run one report for a visible ledger. The period is explicit (from + to) or
 * a preset (default: last month, the usual reconciliation period). Annual
 * defaults to the current year. A statement's account must belong to the ledger.
 */
export async function runReport(user: CurrentUser, ledgers: LedgerRef[], request: ReportRequest) {
  const ledger = ledgers.find((l) => l.id === request.ledgerId);
  if (!ledger) throw new ReportNotFoundError();
  const today = todayLocalDate();
  const period = request.from && request.to
    ? { from: request.from, to: request.to }
    : resolvePeriod({ range: request.range ?? "last-month" }, today);

  switch (request.kind) {
    case "monthly":
      return monthlyReport(user, ledger, period.from, period.to);
    case "category":
      return categoryReport(user, ledger, period.from, period.to);
    case "annual":
      return annualReport(user, ledger, request.year ?? Number(today.slice(0, 4)));
    case "account": {
      if (!request.accountId) throw new ReportNotFoundError();
      const statement = await accountStatement(user, ledgers, request.accountId, period.from, period.to);
      if (statement.ledger.id !== ledger.id) throw new ReportNotFoundError();
      return statement;
    }
  }
}
