/**
 * Local development database without Neon or Docker:
 *   npm run db:local
 *
 * Starts an in-process PostgreSQL 18.7 (PGlite) on 127.0.0.1:55432 with all
 * migrations, the synthetic seed and a sign-in for the sample owner:
 *
 *   email:    owner@example.test
 *   password: local-dev-password   (LOCAL ONLY; this database is in memory)
 *
 * Point the app at it with:
 *   DATABASE_URL=postgresql://postgres@127.0.0.1:55432/postgres DB_POOL_MAX=1
 * (the app still switches to role clergy_app per transaction, so RLS applies).
 * Data is lost when the process stops.
 */
import { pathToFileURL } from "node:url";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { createMigratedDatabase } from "./pglite.mjs";

export const LOCAL_PORT = Number(process.env.DB_LOCAL_PORT ?? 55432);
export const LOCAL_OWNER_EMAIL = "owner@example.test";
export const LOCAL_OWNER_PASSWORD = "local-dev-password";

export async function startLocalDatabase({ port = LOCAL_PORT, quiet = false } = {}) {
  const db = await createMigratedDatabase({ seed: true });
  await db.query(
    "select private.set_password(id, $1) from public.app_users where email = $2",
    [LOCAL_OWNER_PASSWORD, LOCAL_OWNER_EMAIL],
  );
  const server = new PGLiteSocketServer({ db, port, host: "127.0.0.1" });
  await server.start();
  if (!quiet) {
    console.log(`Local database ready on 127.0.0.1:${port} (PostgreSQL 18.7, in memory).`);
    console.log(`  DATABASE_URL=postgresql://postgres@127.0.0.1:${port}/postgres DB_POOL_MAX=1`);
    console.log(`  Sign in: ${LOCAL_OWNER_EMAIL} / ${LOCAL_OWNER_PASSWORD}`);
  }
  return { db, server };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { db, server } = await startLocalDatabase();
  const stop = async () => {
    await server.stop();
    await db.close();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}
