import "server-only";
import net from "node:net";
import pg from "pg";

/**
 * Connection pool for the APPLICATION login (DATABASE_URL): a role that is a
 * member of clergy_app, so row level security always applies. Never the owner.
 */

// Node tries each resolved address for only 250 ms by default; distant
// networks (e.g. Sri Lanka -> us-east-2) need longer to connect.
net.setDefaultAutoSelectFamilyAttemptTimeout(5000);

// Calendar dates (SQL `date`, OID 1082) stay exact "YYYY-MM-DD" strings. pg's
// default converts them to JavaScript Dates in the server's time zone, which
// can shift the day (spec §15: dates are local calendar dates).
pg.types.setTypeParser(1082, (value: string) => value);
// bigint (int8, OID 20) stays a decimal string (pg default); money code
// converts it to bigint exactly. Never parse it as a float.

declare global {
  // Reuse the pool across hot reloads in development.
  var __clergyLedgerPool: pg.Pool | undefined;
}

function createPool(): pg.Pool {
  const raw = process.env.DATABASE_URL;
  if (!raw) {
    throw new Error("DATABASE_URL is not set. See .env.example.");
  }
  const url = new URL(raw);
  const local = ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
  // pg handles TLS itself; drop libpq-only parameters.
  url.searchParams.delete("sslmode");
  url.searchParams.delete("channel_binding");

  const created = new pg.Pool({
    connectionString: url.toString(),
    ssl: local ? false : { rejectUnauthorized: true },
    max: Number(process.env.DB_POOL_MAX ?? 5),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 15_000,
    application_name: "clergy-ledger",
  });
  // Neon closes idle connections when its compute suspends. Without this
  // listener an idle client's error would crash the process. The pool
  // discards the broken client and opens a fresh one on the next request.
  created.on("error", (error) => {
    console.warn("Database pool: idle connection closed:", (error as { code?: string }).code ?? error.message);
  });
  return created;
}

export function pool(): pg.Pool {
  globalThis.__clergyLedgerPool ??= createPool();
  return globalThis.__clergyLedgerPool;
}

/** Closes the pool (tests and scripts); the next pool() call creates a new one. */
export async function closePool(): Promise<void> {
  const existing = globalThis.__clergyLedgerPool;
  globalThis.__clergyLedgerPool = undefined;
  await existing?.end();
}
