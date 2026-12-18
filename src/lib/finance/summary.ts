import "server-only";
import { type CurrentUser, identityOf } from "@/lib/auth/identity";
import { callApi, withDb } from "@/lib/db/transaction";
import { toMinor } from "@/lib/finance/mappers";
import type { LedgerSummary, TransactionType } from "@/types/domain";

interface SummaryJson {
  from: string;
  to: string;
  as_of: string;
  granularity: "day" | "month";
  opening_balance_minor: string;
  opening_movements_minor: string;
  income_minor: string;
  expense_minor: string;
  net_minor: string;
  closing_balance_minor: string;
  trend: { bucket: string; income_minor: string; expense_minor: string }[];
  categories: { category_id: string; name: string; kind: string; archived: boolean; total_minor: string; count: number }[];
}

/**
 * Period summary for the dashboard (spec §3.2), computed by the database over
 * the whole authorized ledger (api.ledger_summary). Closing balance =
 * opening + opening movements + income - expense.
 */
export async function getLedgerSummary(user: CurrentUser, ledgerId: string, from: string, to: string): Promise<LedgerSummary> {
  const s = await withDb(identityOf(user), (db) => callApi<SummaryJson>(db, "ledger_summary", ledgerId, from, to));
  return {
    from: s.from,
    to: s.to,
    asOf: s.as_of,
    granularity: s.granularity,
    openingBalanceMinor: toMinor(s.opening_balance_minor),
    openingMovementsMinor: toMinor(s.opening_movements_minor),
    incomeMinor: toMinor(s.income_minor),
    expenseMinor: toMinor(s.expense_minor),
    netMinor: toMinor(s.net_minor),
    closingBalanceMinor: toMinor(s.closing_balance_minor),
    trend: s.trend.map((p) => ({ bucket: p.bucket, incomeMinor: toMinor(p.income_minor), expenseMinor: toMinor(p.expense_minor) })),
    categories: s.categories.map((c) => ({
      categoryId: c.category_id,
      name: c.name,
      kind: c.kind as TransactionType,
      archived: c.archived,
      totalMinor: toMinor(c.total_minor),
      count: c.count,
    })),
  };
}
