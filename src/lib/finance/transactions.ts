import "server-only";
import { type CurrentUser, identityOf } from "@/lib/auth/identity";
import { callApi, type Db, withDb } from "@/lib/db/transaction";
import { describeChanges } from "@/lib/finance/audit";
import { toMinor } from "@/lib/finance/mappers";
import type { CreateTransactionInput, UpdateTransactionInput } from "@/lib/validation/transactions";
import type {
  AccountOption,
  AuditEntry,
  CategoryOption,
  Created,
  PaymentMethod,
  RecordStatus,
  Transaction,
  TransactionType,
} from "@/types/domain";

/**
 * Income/expense services (spec §4). Reads under RLS as the signed-in user;
 * writes through the audited api.* functions (idempotent creates, versioned
 * edits and voids). After each write the row is re-read in the SAME
 * database transaction, so the caller sees exactly what was committed.
 */

export interface TransactionRow {
  id: string;
  ledger_id: string;
  account_id: string;
  account_name: string;
  category_id: string;
  category_name_snapshot: string;
  type: string;
  amount_minor: string;
  transaction_date: string;
  title: string | null;
  notes: string | null;
  payment_method: string | null;
  reference: string | null;
  status: string;
  void_reason: string | null;
  voided_at: Date | null;
  created_at: Date;
  updated_at: Date;
  version: number;
}

export const SELECT_TRANSACTION_SQL = `
  select t.id, t.ledger_id, t.account_id, a.name as account_name, t.category_id,
         t.category_name_snapshot, t.type, t.amount_minor,
         to_char(t.transaction_date, 'YYYY-MM-DD') as transaction_date,
         t.title, t.notes, t.payment_method, t.reference, t.status, t.void_reason,
         t.voided_at, t.created_at, t.updated_at, t.version
    from public.transactions t
    join public.accounts a on a.id = t.account_id`;

export const toTransaction = (row: TransactionRow): Transaction => ({
  id: row.id,
  ledgerId: row.ledger_id,
  accountId: row.account_id,
  accountName: row.account_name,
  categoryId: row.category_id,
  categoryName: row.category_name_snapshot,
  type: row.type as TransactionType,
  amountMinor: toMinor(row.amount_minor),
  transactionDate: row.transaction_date,
  title: row.title,
  notes: row.notes,
  paymentMethod: row.payment_method as PaymentMethod | null,
  reference: row.reference,
  status: row.status as RecordStatus,
  voidReason: row.void_reason,
  voidedAt: row.voided_at?.toISOString() ?? null,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
  version: row.version,
});

async function readTransaction(db: Db, id: string): Promise<Transaction | null> {
  const rows = await db.query<TransactionRow>(`${SELECT_TRANSACTION_SQL} where t.id = $1`, [id]);
  return rows[0] ? toTransaction(rows[0]) : null;
}

// -----------------------------------------------------------------------------
// Entry form data
// -----------------------------------------------------------------------------
export interface EntryFormData {
  accounts: AccountOption[];
  categories: CategoryOption[];
  defaultAccountId: string | null;
}

/**
 * Accounts (with current balances, for the overdraft warning) and categories
 * of one type, recent ones first (spec §4). Archived ones are excluded unless
 * they are the entry's current account/category (allowed to stay on edit).
 */
export async function getEntryFormData(
  user: CurrentUser,
  ledgerId: string,
  type: TransactionType,
  keep: { accountId?: string; categoryId?: string } = {},
): Promise<EntryFormData> {
  return withDb(identityOf(user), async (db) => {
    const accounts = await db.query<{ id: string; name: string; type: string; opening_date: string; archived: boolean }>(
      `select id, name, type, to_char(opening_date, 'YYYY-MM-DD') as opening_date, archived_at is not null as archived
         from public.accounts
        where ledger_id = $1 and (archived_at is null or id = $2)
        order by lower(name)`,
      [ledgerId, keep.accountId ?? null],
    );
    const balances = await callApi<{ account_id: string; balance_minor: string }[]>(db, "account_balances", ledgerId);
    const balanceOf = new Map(balances.map((b) => [b.account_id, toMinor(b.balance_minor)]));

    const recent = await db.query<{ category_id: string }>(
      `select category_id from public.transactions
        where ledger_id = $1 and type = $2 and status = 'posted'
        group by category_id order by max(created_at) desc limit 5`,
      [ledgerId, type],
    );
    const recentIds = new Set(recent.map((r) => r.category_id));
    const categories = await db.query<{ id: string; name: string; archived: boolean }>(
      `select id, name, archived_at is not null as archived from public.categories
        where ledger_id = $1 and kind = $2 and (archived_at is null or id = $3)
        order by lower(name)`,
      [ledgerId, type, keep.categoryId ?? null],
    );

    const lastUsed = await db.query<{ account_id: string }>(
      `select t.account_id from public.transactions t
         join public.accounts a on a.id = t.account_id and a.archived_at is null
        where t.ledger_id = $1 and t.type = $2 order by t.created_at desc limit 1`,
      [ledgerId, type],
    );

    return {
      accounts: accounts.map((a) => ({
        id: a.id,
        name: a.name,
        type: a.type as AccountOption["type"],
        openingDate: a.opening_date,
        balanceMinor: balanceOf.get(a.id) ?? 0n,
        archived: a.archived,
      })),
      categories: categories.map((c) => ({ id: c.id, name: c.name, recent: recentIds.has(c.id), archived: c.archived })),
      defaultAccountId: lastUsed[0]?.account_id ?? accounts.find((a) => !a.archived)?.id ?? null,
    };
  });
}

// -----------------------------------------------------------------------------
// Reads
// -----------------------------------------------------------------------------
export async function listRecentTransactions(user: CurrentUser, ledgerId: string, limit = 20): Promise<Transaction[]> {
  const rows = await withDb(identityOf(user), (db) =>
    db.query<TransactionRow>(
      `${SELECT_TRANSACTION_SQL} where t.ledger_id = $1
        order by t.transaction_date desc, t.created_at desc, t.id desc limit $2`,
      [ledgerId, Math.min(Math.max(limit, 1), 100)],
    ),
  );
  return rows.map(toTransaction);
}

export interface TransactionDetail {
  transaction: Transaction;
  audit: AuditEntry[];
}

/** One entry with its audit trail, or null if it doesn't exist OR isn't visible (RLS). */
export async function getTransactionDetail(user: CurrentUser, id: string): Promise<TransactionDetail | null> {
  return withDb(identityOf(user), async (db) => {
    const transaction = await readTransaction(db, id);
    if (!transaction) return null;

    const accounts = await db.query<{ id: string; name: string }>(
      "select id, name from public.accounts where ledger_id = $1",
      [transaction.ledgerId],
    );
    const names = new Map(accounts.map((a) => [a.id, a.name]));
    const rows = await db.query<{
      id: string;
      action: string;
      actor_id: string | null;
      reason: string | null;
      before_data: Record<string, unknown> | null;
      after_data: Record<string, unknown> | null;
      created_at: Date;
    }>(
      // Sort by the numeric a.id, not the text alias ("10" < "9" as text).
      `select a.id::text as id, a.action, a.actor_id, a.reason, a.before_data, a.after_data, a.created_at
         from public.audit_logs a
        where a.entity_type = 'transaction' and a.entity_id = $1
        order by a.id`,
      [id],
    );
    const audit: AuditEntry[] = rows.map((row) => ({
      id: row.id,
      action: row.action,
      createdAt: row.created_at.toISOString(),
      actor: row.actor_id === null ? "administrator" : row.actor_id === user.id ? "you" : "another user",
      reason: row.reason,
      changes: row.action === "update" ? describeChanges(row.before_data, row.after_data, names) : [],
    }));
    return { transaction, audit };
  });
}

// -----------------------------------------------------------------------------
// Writes (audited, in the database)
// -----------------------------------------------------------------------------
export async function createTransaction(user: CurrentUser, input: CreateTransactionInput): Promise<Created<Transaction>> {
  return withDb(identityOf(user), async (db) => {
    const result = await callApi<{ record: { id: string }; replayed: boolean }>(
      db, "create_transaction",
      input.ledgerId, input.clientRequestId, input.type, input.accountId, input.categoryId,
      input.amountMinor.toString(), input.transactionDate,
      input.title, input.notes, input.paymentMethod, input.reference,
    );
    const record = await readTransaction(db, result.record.id);
    if (!record) throw new Error("Created entry is not readable");
    return { record, replayed: result.replayed };
  });
}

export async function updateTransaction(user: CurrentUser, input: UpdateTransactionInput): Promise<Transaction> {
  return withDb(identityOf(user), async (db) => {
    await callApi(
      db, "update_transaction",
      input.id, input.version, input.accountId, input.categoryId, input.amountMinor.toString(),
      input.transactionDate, input.title, input.notes, input.paymentMethod, input.reference,
    );
    const record = await readTransaction(db, input.id);
    if (!record) throw new Error("Updated entry is not readable");
    return record;
  });
}

export async function voidTransaction(
  user: CurrentUser,
  input: { id: string; version: number; reason: string },
): Promise<Transaction> {
  return withDb(identityOf(user), async (db) => {
    await callApi(db, "void_transaction", input.id, input.version, input.reason);
    const record = await readTransaction(db, input.id);
    if (!record) throw new Error("Voided entry is not readable");
    return record;
  });
}
