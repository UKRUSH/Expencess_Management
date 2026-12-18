/**
 * A real, multi-connection PostgreSQL 18.7 server for tests that need true
 * concurrency (PGlite has a single connection). Uses the `embedded-postgres`
 * binaries: no Docker, no install, nothing touches Neon.
 *
 * startEmbeddedPostgres() creates a throwaway cluster in the OS temp folder on
 * a free port, applies db/migrations as the owner, and returns a stop()
 * function that shuts it down and deletes the data directory.
 */
import { randomBytes } from "node:crypto";
import { rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";
import { MIGRATIONS_DIR, migrationFiles, readSql } from "./pglite.mjs";

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

/**
 * @returns {Promise<{ url: string, stop: () => Promise<void> }>}
 */
export async function startEmbeddedPostgres() {
  const port = await freePort();
  const password = randomBytes(16).toString("hex");
  const databaseDir = join(tmpdir(), `clergy-ledger-pg-${process.pid}-${port}`);
  const server = new EmbeddedPostgres({
    databaseDir,
    port,
    user: "postgres",
    password,
    // We delete the folder ourselves in stop(): the library's own delete has no
    // retry and fails on Windows while files are still briefly locked (EBUSY).
    persistent: true,
    // UTF-8 like Neon. Without this, initdb on Windows picks the system code page (WIN1252).
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    onLog: () => undefined,
    onError: () => undefined,
  });
  await server.initialise();
  await server.start();

  const url = `postgresql://postgres:${password}@127.0.0.1:${port}/postgres`;
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    for (const file of migrationFiles()) {
      await client.query("begin");
      try {
        await client.query(readSql(join(MIGRATIONS_DIR, file)));
        await client.query("commit");
      } catch (error) {
        await client.query("rollback");
        error.message = `${file}: ${error.message}`;
        throw error;
      }
    }
  } finally {
    await client.end();
  }

  return {
    url,
    async stop() {
      await server.stop();
      // Windows may hold the data files briefly after shutdown (EBUSY): retry,
      // and never fail a test run over deleting a temp folder.
      try {
        rmSync(databaseDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
      } catch (error) {
        console.warn(`Could not remove temporary database folder ${databaseDir}: ${error.code ?? error.message}`);
      }
    },
  };
}
