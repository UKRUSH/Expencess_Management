import type { PGlite } from "@electric-sql/pglite";
import { expect } from "vitest";

/** PostgreSQL SQLSTATE codes used by the schema. */
export const SQLSTATE = {
  checkViolation: "23514",
  foreignKeyViolation: "23503",
  uniqueViolation: "23505",
  notNullViolation: "23502",
  restrictViolation: "23001",
} as const;

/**
 * ON DELETE RESTRICT failures: PostgreSQL 17 reports 23503 foreign_key_violation,
 * while later majors may report 23001 restrict_violation. Either means the delete
 * was blocked, so tests accept both and survive PostgreSQL upgrades on Neon.
 */
export const RESTRICTED_DELETE = [SQLSTATE.foreignKeyViolation, SQLSTATE.restrictViolation];

interface ExpectedError {
  /** One SQLSTATE, or any of several. */
  code: string | readonly string[];
  /** Constraint or index name reported by PostgreSQL. */
  constraint?: string;
  message?: RegExp;
}

interface PgError {
  code?: string;
  constraint?: string;
  message: string;
}

/** Run `fn` inside a transaction that is always rolled back. */
export async function inRollback<T>(db: PGlite, fn: () => Promise<T>): Promise<T> {
  await db.exec("begin");
  try {
    return await fn();
  } finally {
    await db.exec("rollback");
  }
}

/** Assert a statement fails with the expected SQLSTATE (and constraint). Never commits. */
export async function expectDbError(
  db: PGlite,
  sql: string,
  params: unknown[] = [],
  expected: ExpectedError,
): Promise<void> {
  await inRollback(db, async () => {
    let caught: PgError | undefined;
    try {
      await db.query(sql, params);
    } catch (error) {
      caught = error as PgError;
    }
    expect(caught, `expected SQLSTATE ${expected.code} from: ${sql}`).toBeDefined();
    const codes: readonly string[] = typeof expected.code === "string" ? [expected.code] : expected.code;
    expect(codes).toContain(caught?.code);
    if (expected.constraint) expect(caught?.constraint).toBe(expected.constraint);
    if (expected.message) expect(caught?.message).toMatch(expected.message);
  });
}

/** Assert a statement succeeds. Never commits. */
export async function expectDbOk(db: PGlite, sql: string, params: unknown[] = []): Promise<void> {
  await inRollback(db, async () => {
    await db.query(sql, params);
  });
}

/** Single numeric value from `select <expr> as v`. Cast sums to ::bigint. */
export async function scalar(db: PGlite, sql: string, params: unknown[] = []): Promise<number> {
  const result = await db.query<{ v: number }>(sql, params);
  const value = result.rows[0]?.v;
  if (typeof value !== "number") throw new Error(`Expected a number from: ${sql}`);
  return value;
}
