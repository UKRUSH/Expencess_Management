import "server-only";
import { type CurrentUser, identityOf } from "@/lib/auth/identity";
import { withDb } from "@/lib/db/transaction";
import { toMinor } from "@/lib/finance/mappers";
import { SELECT_TRANSACTION_SQL, toTransaction, type TransactionRow } from "@/lib/finance/transactions";
import { SELECT_TRANSFER, toTransfer, type TransferRow } from "@/lib/finance/transfers";
import {
  decodeCursor,
  encodeCursor,
  type HistoryCursor,
  type HistoryFilters,
  PAGE_SIZE,
  PAGE_SIZE_MAX,
} from "@/lib/validation/history";
import type { Activity, HistoryPage, HistoryTotals } from "@/types/domain";

/**
 * Unified history (spec §6): income, expenses and transfers of one ledger,
 * newest first by (date, created_at, id), filtered and paginated IN THE
 * DATABASE under RLS. Every value is a bound parameter; only fixed SQL
 * fragments are assembled here.
 */

/** Thrown for a malformed cursor (the API answers 400). */
export class InvalidCursorError extends Error {
  constructor() {
    super("Invalid cursor.");
  }
}

/** `%`, `_` and `\` are literal in a search, never wildcards. */
export const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

interface Built {
  sql: string;
  params: unknown[];
}

/**
 * The filtered union of both record kinds as (kind, id, d, created_at,
 * amount_minor, flow, status). `flow` is income/expense/transfer.
 */
function filteredUnion(ledgerId: string, f: HistoryFilters, params: unknown[]): string {
  const p = (value: unknown) => {
    params.push(value);
    return `$${params.length}`;
  };
  const ledger = p(ledgerId);
  const branches: string[] = [];

  const includeTransactions = f.type !== "transfer";
  const includeTransfers = (f.type === undefined || f.type === "transfer") && f.categoryId === undefined;

  if (includeTransactions) {
    const where = [`t.ledger_id = ${ledger}`];
    if (f.type) where.push(`t.type = ${p(f.type)}`);
    if (f.accountId) where.push(`t.account_id = ${p(f.accountId)}`);
    if (f.categoryId) where.push(`t.category_id = ${p(f.categoryId)}`);
    if (f.status) where.push(`t.status = ${p(f.status)}`);
    if (f.from) where.push(`t.transaction_date >= ${p(f.from)}::date`);
    if (f.to) where.push(`t.transaction_date <= ${p(f.to)}::date`);
    if (f.minMinor !== undefined) where.push(`t.amount_minor >= ${p(f.minMinor.toString())}::bigint`);
    if (f.maxMinor !== undefined) where.push(`t.amount_minor <= ${p(f.maxMinor.toString())}::bigint`);
    if (f.q) {
      const q = p(likePattern(f.q));
      where.push(`(t.title ilike ${q} escape '\\' or t.notes ilike ${q} escape '\\'
                   or t.reference ilike ${q} escape '\\' or t.category_name_snapshot ilike ${q} escape '\\')`);
    }
    branches.push(`
      select 'transaction'::text as kind, t.id, t.transaction_date as d, t.created_at,
             t.amount_minor, t.type as flow, t.status
        from public.transactions t
       where ${where.join(" and ")}`);
  }

  if (includeTransfers) {
    const where = [`x.ledger_id = ${ledger}`];
    if (f.accountId) {
      const account = p(f.accountId);
      where.push(`(x.from_account_id = ${account} or x.to_account_id = ${account})`);
    }
    if (f.status) where.push(`x.status = ${p(f.status)}`);
    if (f.from) where.push(`x.transfer_date >= ${p(f.from)}::date`);
    if (f.to) where.push(`x.transfer_date <= ${p(f.to)}::date`);
    if (f.minMinor !== undefined) where.push(`x.amount_minor >= ${p(f.minMinor.toString())}::bigint`);
    if (f.maxMinor !== undefined) where.push(`x.amount_minor <= ${p(f.maxMinor.toString())}::bigint`);
    if (f.q) where.push(`x.notes ilike ${p(likePattern(f.q))} escape '\\'`);
    branches.push(`
      select 'transfer'::text as kind, x.id, x.transfer_date as d, x.created_at,
             x.amount_minor, 'transfer'::text as flow, x.status
        from public.transfers x
       where ${where.join(" and ")}`);
  }

  // Both kinds excluded (e.g. type=transfer with a category): an empty set of the right shape.
  if (branches.length === 0) {
    return `select null::text as kind, null::uuid as id, null::date as d, null::timestamptz as created_at,
                   null::bigint as amount_minor, null::text as flow, null::text as status where false`;
  }
  return branches.join("\n union all\n");
}

function pageQuery(ledgerId: string, filters: HistoryFilters, cursor: HistoryCursor | null, limit: number): Built {
  const params: unknown[] = [];
  const union = filteredUnion(ledgerId, filters, params);
  let after = "";
  if (cursor) {
    params.push(cursor.date, cursor.createdAt, cursor.id);
    const n = params.length;
    after = `where (h.d, h.created_at, h.id) < ($${n - 2}::date, $${n - 1}::timestamptz, $${n}::uuid)`;
  }
  params.push(limit + 1);
  return {
    sql: `select h.kind, h.id, to_char(h.d, 'YYYY-MM-DD') as d,
                 to_char(h.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as created_at_exact
            from (${union}) h
            ${after}
           order by h.d desc, h.created_at desc, h.id desc
           limit $${params.length}`,
    params,
  };
}

/**
 * One page of history. Rows inserted while someone pages never shift or
 * repeat what they've seen: the cursor is the last (date, created_at, id).
 */
export async function listHistory(
  user: CurrentUser,
  ledgerId: string,
  filters: HistoryFilters = {},
  options: { cursor?: string | null; limit?: number } = {},
): Promise<HistoryPage> {
  const limit = Math.min(Math.max(Math.trunc(options.limit ?? PAGE_SIZE), 1), PAGE_SIZE_MAX);
  const cursor = options.cursor ? decodeCursor(options.cursor) : null;
  if (options.cursor && !cursor) throw new InvalidCursorError();

  return withDb(identityOf(user), async (db) => {
    const { sql, params } = pageQuery(ledgerId, filters, cursor, limit);
    const keys = await db.query<{ kind: "transaction" | "transfer"; id: string; d: string; created_at_exact: string }>(sql, params);
    const page = keys.slice(0, limit);
    const last = page.at(-1);
    const nextCursor = keys.length > limit && last ? encodeCursor({ date: last.d, createdAt: last.created_at_exact, id: last.id }) : null;

    const transactionIds = page.filter((k) => k.kind === "transaction").map((k) => k.id);
    const transferIds = page.filter((k) => k.kind === "transfer").map((k) => k.id);
    const [transactions, transfers] = [
      transactionIds.length
        ? await db.query<TransactionRow>(`${SELECT_TRANSACTION_SQL} where t.id = any($1::uuid[])`, [transactionIds])
        : [],
      transferIds.length
        ? await db.query<TransferRow>(`${SELECT_TRANSFER} where x.id = any($1::uuid[])`, [transferIds])
        : [],
    ];
    const byId = new Map<string, Activity>([
      ...transactions.map((row): [string, Activity] => [row.id, { kind: "transaction", item: toTransaction(row) }]),
      ...transfers.map((row): [string, Activity] => [row.id, { kind: "transfer", item: toTransfer(row) }]),
    ]);
    return { items: page.map((k) => byId.get(k.id)).filter((a): a is Activity => a !== undefined), nextCursor };
  });
}

/** Count and posted totals over the whole filtered history (spec §6: never just the visible page). */
export async function historyTotals(user: CurrentUser, ledgerId: string, filters: HistoryFilters = {}): Promise<HistoryTotals> {
  const params: unknown[] = [];
  const union = filteredUnion(ledgerId, filters, params);
  const [row] = await withDb(identityOf(user), (db) =>
    db.query<{ count: number; income: string; expense: string; transfer: string }>(
      `select count(*)::int as count,
              coalesce(sum(amount_minor) filter (where status = 'posted' and flow = 'income'), 0)::text as income,
              coalesce(sum(amount_minor) filter (where status = 'posted' and flow = 'expense'), 0)::text as expense,
              coalesce(sum(amount_minor) filter (where status = 'posted' and flow = 'transfer'), 0)::text as transfer
         from (${union}) h`,
      params,
    ),
  );
  return {
    count: row?.count ?? 0,
    incomeMinor: toMinor(row?.income ?? "0"),
    expenseMinor: toMinor(row?.expense ?? "0"),
    transferMinor: toMinor(row?.transfer ?? "0"),
  };
}

/** Most rows one CSV export may hold (spec §6: bounded export size). */
export const EXPORT_MAX_ROWS = 20_000;

/** Thrown when a filtered export would exceed the limit (the API answers 422). */
export class ExportTooLargeError extends Error {
  constructor(readonly count: number, readonly max: number = EXPORT_MAX_ROWS) {
    super(`This export has ${count.toLocaleString("en-US")} records; the limit is ${max.toLocaleString("en-US")}. Narrow the filters or period.`);
  }
}

/**
 * The ENTIRE filtered history for an export, oldest first (date, created_at,
 * id), never just a page. Refuses (rather than truncates) above the limit.
 */
export async function listHistoryForExport(
  user: CurrentUser,
  ledgerId: string,
  filters: HistoryFilters = {},
  max = EXPORT_MAX_ROWS,
): Promise<Activity[]> {
  return withDb(identityOf(user), async (db) => {
    const params: unknown[] = [];
    const union = filteredUnion(ledgerId, filters, params);
    const limitParam = `$${params.length + 1}`;
    const keys = await db.query<{ kind: "transaction" | "transfer"; id: string }>(
      `select h.kind, h.id from (${union}) h
        order by h.d asc, h.created_at asc, h.id asc
        limit ${limitParam}`,
      [...params, max + 1],
    );
    if (keys.length > max) {
      const counted = await db.query<{ n: number }>(`select count(*)::int as n from (${union}) h`, params);
      throw new ExportTooLargeError(counted[0]?.n ?? keys.length, max);
    }
    const transactionIds = keys.filter((k) => k.kind === "transaction").map((k) => k.id);
    const transferIds = keys.filter((k) => k.kind === "transfer").map((k) => k.id);
    const transactions = transactionIds.length
      ? await db.query<TransactionRow>(`${SELECT_TRANSACTION_SQL} where t.id = any($1::uuid[])`, [transactionIds])
      : [];
    const transfers = transferIds.length
      ? await db.query<TransferRow>(`${SELECT_TRANSFER} where x.id = any($1::uuid[])`, [transferIds])
      : [];
    const byId = new Map<string, Activity>([
      ...transactions.map((row): [string, Activity] => [row.id, { kind: "transaction", item: toTransaction(row) }]),
      ...transfers.map((row): [string, Activity] => [row.id, { kind: "transfer", item: toTransfer(row) }]),
    ]);
    return keys.map((k) => byId.get(k.id)).filter((a): a is Activity => a !== undefined);
  });
}
