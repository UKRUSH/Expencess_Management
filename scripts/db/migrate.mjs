/**
 * Migration runner for Neon (or any PostgreSQL), connected as the owner.
 *
 *   npm run db:migrate          apply pending migrations
 *   npm run db:status           list applied / pending migrations
 *   npm run db:seed             load db/seed.sql. Dev databases ONLY: requires
 *                               SEED_DEV_DATABASE=yes, and refuses if data exists.
 *
 * Each migration runs in its own transaction together with its bookkeeping row
 * in private.schema_migrations, under an advisory lock (safe with concurrent
 * deploys and with Neon's transaction pooler). Applied files are checksummed:
 * editing an applied migration is an error. Add a new migration instead.
 */
import { createHash } from "node:crypto";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { connectOwner, describeTarget, ownerUrl } from "./connect.mjs";
import { MIGRATIONS_DIR, migrationFiles, readSql, SEED_FILE } from "./pglite.mjs";

const LOCK_KEY = 726_310_001; // arbitrary, constant advisory lock id

const checksum = (sql) => createHash("sha256").update(sql).digest("hex");

async function ensureBookkeeping(client) {
  await client.query(`
    create schema if not exists private;
    create table if not exists private.schema_migrations (
      version    text primary key,
      name       text not null,
      checksum   text not null,
      applied_at timestamptz not null default now()
    );`);
}

async function appliedMigrations(client) {
  const { rows } = await client.query(
    "select version, name, checksum, applied_at from private.schema_migrations order by version",
  );
  return new Map(rows.map((r) => [r.version, r]));
}

function localMigrations() {
  return migrationFiles().map((file) => {
    const sql = readSql(join(MIGRATIONS_DIR, file));
    return { version: file.slice(0, 14), name: file, sql, checksum: checksum(sql) };
  });
}

function verifyChecksums(local, applied) {
  for (const migration of local) {
    const row = applied.get(migration.version);
    if (row && row.checksum !== migration.checksum) {
      throw new Error(
        `${migration.name} was changed after it was applied. ` +
          "Never edit an applied migration. Revert it and add a new one.",
      );
    }
  }
  const known = new Set(local.map((m) => m.version));
  for (const version of applied.keys()) {
    if (!known.has(version)) throw new Error(`Database has migration ${version}, which is missing locally.`);
  }
}

async function migrate(client) {
  await ensureBookkeeping(client);
  const local = localMigrations();
  verifyChecksums(local, await appliedMigrations(client));

  let count = 0;
  for (const migration of local) {
    await client.query("begin");
    try {
      await client.query("select pg_advisory_xact_lock($1)", [LOCK_KEY]);
      const { rowCount } = await client.query(
        "select 1 from private.schema_migrations where version = $1",
        [migration.version],
      );
      if (rowCount === 0) {
        await client.query(migration.sql);
        await client.query(
          "insert into private.schema_migrations (version, name, checksum) values ($1, $2, $3)",
          [migration.version, migration.name, migration.checksum],
        );
        console.log(`  applied  ${migration.name}`);
        count += 1;
      }
      await client.query("commit");
    } catch (error) {
      await client.query("rollback");
      error.message = `${migration.name}: ${error.message}`;
      throw error;
    }
  }
  console.log(count === 0 ? "Database is up to date." : `Applied ${count} migration(s).`);
}

async function status(client) {
  await ensureBookkeeping(client);
  const local = localMigrations();
  const applied = await appliedMigrations(client);
  for (const migration of local) {
    const row = applied.get(migration.version);
    const state = !row ? "pending " : row.checksum === migration.checksum ? "applied " : "CHANGED ";
    console.log(`  ${state} ${migration.name}${row ? `  (${row.applied_at.toISOString()})` : ""}`);
  }
}

async function seed(client) {
  if (process.env.SEED_DEV_DATABASE !== "yes") {
    throw new Error(
      "Refusing to seed: db/seed.sql is synthetic DEVELOPMENT data. Use a Neon dev branch and " +
        "set SEED_DEV_DATABASE=yes. Never seed the production branch.",
    );
  }
  const { rows } = await client.query("select count(*)::int as n from public.ledgers");
  if (rows[0].n > 0) throw new Error("Refusing to seed: this database already has ledgers.");
  await client.query("begin");
  try {
    await client.query(readSql(SEED_FILE));
    await client.query("commit");
    console.log("Seeded synthetic development data.");
  } catch (error) {
    await client.query("rollback");
    throw error;
  }
}

async function main() {
  const command = process.argv[2] ?? "up";
  const commands = { up: migrate, status, seed };
  const run = commands[command];
  if (!run) throw new Error(`Unknown command "${command}". Use: up | status | seed`);

  console.log(`Target: ${describeTarget(ownerUrl())}`);
  const client = await connectOwner();
  try {
    await run(client);
  } finally {
    await client.end();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => {
    console.error(`Error: ${error.message}`);
    process.exitCode = 1;
  });
}
