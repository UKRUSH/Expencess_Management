import "server-only";
import type { PoolClient, QueryResultRow } from "pg";
import { pool } from "@/lib/db/client";

/** Verified identity of the signed-in user, as carried by the session cookie. */
export interface DbIdentity {
  userId: string;
  sessionVersion: number;
}

export interface Db {
  query<R extends QueryResultRow = QueryResultRow>(sql: string, params?: unknown[]): Promise<R[]>;
}

/** Errors meaning the connection itself was dead, not that SQL failed. */
const CONNECTION_ERRORS = new Set(["ECONNRESET", "EPIPE", "ETIMEDOUT", "57P01", "57P02", "57P03"]);

function isConnectionError(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  return (code !== undefined && CONNECTION_ERRORS.has(code)) || /Connection terminated/i.test(String(error));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * One round trip that opens the transaction, switches to the application
 * role and sets the identity (instead of three). The id and version are
 * strictly validated first, so only a canonical UUID and an integer ever
 * reach the SQL text.
 */
export function transactionPrologue(identity: DbIdentity | null): string {
  let userId = "";
  let version = "";
  if (identity) {
    if (!UUID.test(identity.userId)) throw new Error("Invalid user id for database identity");
    if (!Number.isSafeInteger(identity.sessionVersion) || identity.sessionVersion < 1) {
      throw new Error("Invalid session version for database identity");
    }
    userId = identity.userId.toLowerCase();
    version = String(identity.sessionVersion);
  }
  return (
    "begin; set local role clergy_app; " +
    `select set_config('app.user_id', '${userId}', true), set_config('app.session_version', '${version}', true)`
  );
}

/** Checks out a client and opens the transaction, retrying ONCE on a dead pooled connection. */
async function beginTransaction(identity: DbIdentity | null): Promise<PoolClient> {
  const prologue = transactionPrologue(identity);
  for (let attempt = 1; ; attempt++) {
    const client = await pool().connect();
    try {
      await client.query(prologue);
      return client;
    } catch (error) {
      client.release(true); // destroy, never reuse
      // Safe to retry: nothing has run yet in this transaction.
      if (attempt === 1 && isConnectionError(error)) continue;
      throw error;
    }
  }
}

/**
 * Runs `fn` in ONE transaction as the application role (spec §7, §10.3):
 *   set local role clergy_app      -> row level security applies
 *   app.user_id / app.session_version (transaction-local, pooler-safe)
 * The database accepts the identity only for an active user whose current
 * session_version matches, so a revoked or stale session reads nothing.
 * Pass `null` for signed-out operations (sign-in, password reset).
 */
export async function withDb<T>(identity: DbIdentity | null, fn: (db: Db) => Promise<T>): Promise<T> {
  const client = await beginTransaction(identity);
  let broken = false;
  try {
    const db: Db = {
      async query(sql, params = []) {
        const result = await client.query(sql, params);
        return result.rows;
      },
    };
    const result = await fn(db);
    await client.query("commit");
    return result;
  } catch (error) {
    broken = isConnectionError(error);
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release(broken);
  }
}

/** Call api.<name>(...) and return its jsonb result. */
export async function callApi<T>(db: Db, name: string, ...args: unknown[]): Promise<T> {
  if (!/^[a-z_]+$/.test(name)) throw new Error(`Invalid api function name: ${name}`);
  const placeholders = args.map((_, i) => `$${i + 1}`).join(", ");
  const rows = await db.query<{ result: T }>(`select api.${name}(${placeholders}) as result`, args);
  return rows[0]!.result;
}
