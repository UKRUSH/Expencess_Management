import "server-only";
import { type CurrentUser, identityOf } from "@/lib/auth/identity";
import { callApi, withDb } from "@/lib/db/transaction";
import {
  type AccountRow,
  type CategoryRow,
  type LedgerRow,
  toAccount,
  toCategory,
  toLedger,
} from "@/lib/finance/mappers";
import type {
  ArchiveAccountInput,
  CreateAccountInput,
  CreateCategoryInput,
  RenameCategoryInput,
  UpdateAccountInput,
} from "@/lib/validation/setup";
import type { Account, Category, Created, Ledger } from "@/types/domain";

/**
 * Ledger, account and category services (spec §5). Every call runs as the
 * signed-in user through withDb: reads are filtered by RLS, writes go through
 * the audited api.* functions, which authorize again. Callers pass a user that
 * came from requireUser()/getCurrentUser(); errors propagate for
 * classifyDbError().
 */

// -----------------------------------------------------------------------------
// Ledgers
// -----------------------------------------------------------------------------
export async function listLedgers(user: CurrentUser): Promise<Ledger[]> {
  const rows = await withDb(identityOf(user), (db) =>
    db.query<LedgerRow>(
      `select id, name, kind, archived_at from public.ledgers
        order by archived_at nulls first, case kind when 'personal' then 0 else 1 end, lower(name)`,
    ),
  );
  return rows.map(toLedger);
}

/**
 * The ledger to show: the remembered one if the user may still see it,
 * otherwise their first open ledger (spec §3.2: revalidate before displaying).
 * Never a combined view.
 */
export function chooseActiveLedger(ledgers: Ledger[], preferredId: string | null | undefined): Ledger | null {
  const visible = ledgers.find((l) => l.id === preferredId);
  return visible ?? ledgers.find((l) => l.archivedAt === null) ?? ledgers[0] ?? null;
}

// -----------------------------------------------------------------------------
// Accounts
// -----------------------------------------------------------------------------
const ACCOUNT_COLUMNS = `id, ledger_id, name, type, opening_balance_minor,
  to_char(opening_date, 'YYYY-MM-DD') as opening_date, archived_at, version`;

export async function listAccounts(user: CurrentUser, ledgerId: string): Promise<Account[]> {
  const rows = await withDb(identityOf(user), (db) =>
    db.query<AccountRow>(
      `select ${ACCOUNT_COLUMNS} from public.accounts where ledger_id = $1
        order by archived_at nulls first, lower(name)`,
      [ledgerId],
    ),
  );
  return rows.map(toAccount);
}

export async function createAccount(user: CurrentUser, input: CreateAccountInput): Promise<Created<Account>> {
  const result = await withDb(identityOf(user), (db) =>
    callApi<{ record: AccountRow; replayed: boolean }>(
      db, "create_account", input.ledgerId, input.clientRequestId, input.name, input.type,
      input.openingBalanceMinor.toString(), input.openingDate,
    ),
  );
  return { record: toAccount(result.record), replayed: result.replayed };
}

export async function updateAccount(user: CurrentUser, input: UpdateAccountInput): Promise<Account> {
  const row = await withDb(identityOf(user), (db) =>
    callApi<AccountRow>(db, "update_account", input.id, input.version, input.name, input.type),
  );
  return toAccount(row);
}

export async function archiveAccount(user: CurrentUser, input: ArchiveAccountInput): Promise<Account> {
  const row = await withDb(identityOf(user), (db) =>
    callApi<AccountRow>(db, "archive_account", input.id, input.version, input.acknowledgeBalance),
  );
  return toAccount(row);
}

export async function unarchiveAccount(user: CurrentUser, input: { id: string; version: number }): Promise<Account> {
  const row = await withDb(identityOf(user), (db) =>
    callApi<AccountRow>(db, "unarchive_account", input.id, input.version),
  );
  return toAccount(row);
}

// -----------------------------------------------------------------------------
// Categories
// -----------------------------------------------------------------------------
export async function listCategories(user: CurrentUser, ledgerId: string): Promise<Category[]> {
  const rows = await withDb(identityOf(user), (db) =>
    db.query<CategoryRow>(
      `select c.id, c.ledger_id, c.name, c.kind, c.archived_at, c.version,
              count(t.id)::int as usage_count
         from public.categories c
         left join public.transactions t on t.category_id = c.id and t.ledger_id = c.ledger_id
        where c.ledger_id = $1
        group by c.id
        order by c.archived_at nulls first, lower(c.name)`,
      [ledgerId],
    ),
  );
  return rows.map(toCategory);
}

export async function createCategory(user: CurrentUser, input: CreateCategoryInput): Promise<Created<Category>> {
  const result = await withDb(identityOf(user), (db) =>
    callApi<{ record: CategoryRow; replayed: boolean }>(
      db, "create_category", input.ledgerId, input.clientRequestId, input.name, input.kind,
    ),
  );
  return { record: toCategory(result.record), replayed: result.replayed };
}

export async function renameCategory(user: CurrentUser, input: RenameCategoryInput): Promise<Category> {
  const row = await withDb(identityOf(user), (db) =>
    callApi<CategoryRow>(db, "rename_category", input.id, input.version, input.name),
  );
  return toCategory(row);
}

export async function archiveCategory(user: CurrentUser, input: { id: string; version: number }): Promise<Category> {
  const row = await withDb(identityOf(user), (db) =>
    callApi<CategoryRow>(db, "archive_category", input.id, input.version),
  );
  return toCategory(row);
}

export async function unarchiveCategory(user: CurrentUser, input: { id: string; version: number }): Promise<Category> {
  const row = await withDb(identityOf(user), (db) =>
    callApi<CategoryRow>(db, "unarchive_category", input.id, input.version),
  );
  return toCategory(row);
}
