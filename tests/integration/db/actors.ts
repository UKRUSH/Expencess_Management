/**
 * Helpers for acting as the application (role clergy_app + app.user_id) or as
 * the owner inside ONE transaction that the test rolls back at the end.
 * Expected failures run under a savepoint so the transaction stays usable.
 */
import type { PGlite } from "@electric-sql/pglite";
import { expect } from "vitest";

export interface PgError {
  code?: string;
  column?: string;
  constraint?: string;
  detail?: string;
  message: string;
}

/** Begin, run, always roll back. */
export async function scenario(db: PGlite, fn: () => Promise<void>): Promise<void> {
  await db.exec("begin");
  try {
    await fn();
  } finally {
    await db.exec("rollback");
  }
}

/**
 * Act as the application for `userId` (null = no signed-in user), exactly as
 * src/lib/db does: role clergy_app plus the session's user id and version.
 * Fixture users start at session_version 1.
 */
export async function actAs(db: PGlite, userId: string | null, sessionVersion = 1): Promise<void> {
  await db.exec("set local role clergy_app");
  await db.query("select set_config('app.user_id', $1, true)", [userId ?? ""]);
  await db.query("select set_config('app.session_version', $1, true)", [userId ? String(sessionVersion) : ""]);
}

/** Back to the owner (migrations/provisioning identity). */
export async function actAsOwner(db: PGlite): Promise<void> {
  await db.exec("reset role");
  await db.query("select set_config('app.user_id', '', true)");
  await db.query("select set_config('app.session_version', '', true)");
}

/** Call api.<name>(args...) and return its jsonb result. */
export async function call<T = Record<string, unknown>>(
  db: PGlite,
  name: string,
  ...args: unknown[]
): Promise<T> {
  const placeholders = args.map((_, i) => `$${i + 1}`).join(", ");
  const result = await db.query<{ r: T }>(`select api.${name}(${placeholders}) as r`, args);
  return result.rows[0]!.r;
}

/** Run a statement that must fail; returns the error. Transaction stays usable. */
export async function failure(db: PGlite, sql: string, params: unknown[] = []): Promise<PgError> {
  await db.exec("savepoint expected_failure");
  try {
    await db.query(sql, params);
  } catch (error) {
    await db.exec("rollback to savepoint expected_failure");
    return error as PgError;
  }
  await db.exec("release savepoint expected_failure");
  throw new Error(`Expected failure, but it succeeded: ${sql}`);
}

/** api.<name>(...) must fail with `code` (and optionally the field in `column`). */
export async function expectApiError(
  db: PGlite,
  expected: { code: string; column?: string; constraint?: string },
  name: string,
  ...args: unknown[]
): Promise<PgError> {
  const placeholders = args.map((_, i) => `$${i + 1}`).join(", ");
  const error = await failure(db, `select api.${name}(${placeholders})`, args);
  expect(error.code, error.message).toBe(expected.code);
  if (expected.column) expect(error.column).toBe(expected.column);
  if (expected.constraint) expect(error.constraint).toBe(expected.constraint);
  return error;
}

export async function count(db: PGlite, sql: string, params: unknown[] = []): Promise<number> {
  const result = await db.query<{ n: number }>(sql, params);
  return result.rows[0]!.n;
}

/**
 * Calendar date offset from Asia/Colombo "today" (same rule as
 * private.local_today(), which the application role may not call directly).
 */
export async function dayOffset(db: PGlite, days: number): Promise<string> {
  const result = await db.query<{ d: string }>(
    "select to_char((now() at time zone 'Asia/Colombo')::date + $1::int, 'YYYY-MM-DD') as d",
    [days],
  );
  return result.rows[0]!.d;
}

export const id = () => crypto.randomUUID();

/** Committed fixture: users, ledgers, accounts and categories (as owner). */
export interface Fixture {
  userA: string;
  userB: string;
  userDisabled: string;
  ledgerA: string;
  ledgerB: string;
  ledgerArchived: string;
  cashA: string;
  bankA: string;
  archivedAccountA: string;
  cashB: string;
  incomeA: string;
  expenseA: string;
  archivedExpenseA: string;
  expenseB: string;
  openingDate: string;
}

export async function createFixture(db: PGlite): Promise<Fixture> {
  const f: Fixture = {
    userA: id(),
    userB: id(),
    userDisabled: id(),
    ledgerA: id(),
    ledgerB: id(),
    ledgerArchived: id(),
    cashA: id(),
    bankA: id(),
    archivedAccountA: id(),
    cashB: id(),
    incomeA: id(),
    expenseA: id(),
    archivedExpenseA: id(),
    expenseB: id(),
    openingDate: await dayOffset(db, -90),
  };
  await db.query("select private.provision_user($1, 'owner-a@example.test', 'Owner A')", [f.userA]);
  await db.query("select private.provision_user($1, 'owner-b@example.test', 'Owner B')", [f.userB]);
  await db.query("select private.provision_user($1, 'former@example.test', 'Former')", [f.userDisabled]);
  await db.query(
    `insert into public.ledgers (id, name, kind, archived_at) values
       ($1, 'Parish A', 'parish', null), ($2, 'Personal B', 'personal', null),
       ($3, 'Closed A', 'parish', now())`,
    [f.ledgerA, f.ledgerB, f.ledgerArchived],
  );
  await db.query("select private.grant_ledger_role($1, $2, 'owner')", [f.ledgerA, f.userA]);
  await db.query("select private.grant_ledger_role($1, $2, 'owner')", [f.ledgerArchived, f.userA]);
  await db.query("select private.grant_ledger_role($1, $2, 'owner')", [f.ledgerB, f.userB]);
  // The disabled user still has membership: disabling alone must cut access.
  await db.query("select private.grant_ledger_role($1, $2, 'owner')", [f.ledgerA, f.userDisabled]);
  await db.query("select private.set_user_disabled($1, true)", [f.userDisabled]);
  await db.query(
    `insert into public.accounts (id, ledger_id, name, type, opening_balance_minor, opening_date, archived_at) values
       ($1, $4, 'Cash', 'cash', 1000000, $6, null),
       ($2, $4, 'Bank', 'bank', 0, $6, null),
       ($3, $4, 'Old cash box', 'cash', 0, $6, now()),
       ($5, $7, 'Cash', 'cash', 0, $6, null)`,
    [f.cashA, f.bankA, f.archivedAccountA, f.ledgerA, f.cashB, f.openingDate, f.ledgerB],
  );
  await db.query(
    `insert into public.categories (id, ledger_id, name, kind, archived_at) values
       ($1, $5, 'Donations', 'income', null),
       ($2, $5, 'Utilities', 'expense', null),
       ($3, $5, 'Printing (old)', 'expense', now()),
       ($4, $6, 'Food', 'expense', null)`,
    [f.incomeA, f.expenseA, f.archivedExpenseA, f.expenseB, f.ledgerA, f.ledgerB],
  );
  return f;
}
