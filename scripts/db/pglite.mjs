/**
 * In-process PostgreSQL for tests and type generation (no server needed).
 *
 * PGlite is real PostgreSQL compiled to WebAssembly. Pinned to 0.5.17 =
 * PostgreSQL 18.7, the same version as the Neon database. Keep them on the
 * same major version when either is upgraded.
 *
 * createMigratedDatabase() applies db/migrations in filename order (exactly as
 * scripts/db/migrate.mjs does on Neon), optionally followed by db/seed.sql.
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

const here = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(here, "..", "..");
export const MIGRATIONS_DIR = join(ROOT, "db", "migrations");
export const SEED_FILE = join(ROOT, "db", "seed.sql");

/** Migration file pattern: <14-digit UTC timestamp>_<snake_case_name>.sql */
const MIGRATION_PATTERN = /^(\d{14})_[a-z0-9_]+\.sql$/;

/** Migration filenames in apply order. Throws on names that break the convention. */
export function migrationFiles() {
  const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql"));
  for (const file of files) {
    if (!MIGRATION_PATTERN.test(file)) {
      throw new Error(`Invalid migration filename: ${file}`);
    }
  }
  return files.sort();
}

/** File contents with Windows line endings normalized (stable checksums). */
export function readSql(path) {
  return readFileSync(path, "utf8").replace(/\r\n/g, "\n");
}

async function execFile(db, label, sql) {
  try {
    await db.exec(sql);
  } catch (error) {
    error.message = `${label}: ${error.message}`;
    throw error;
  }
}

/**
 * Fresh database with every migration applied.
 * @param {{ seed?: boolean }} [options]
 * @returns {Promise<PGlite>}
 */
export async function createMigratedDatabase({ seed = false } = {}) {
  // pgcrypto must be loaded up front; migration 8 then runs `create extension`.
  const db = await PGlite.create({ extensions: { pgcrypto } });
  for (const file of migrationFiles()) {
    await execFile(db, file, readSql(join(MIGRATIONS_DIR, file)));
  }
  if (seed) {
    await execFile(db, "seed.sql", readSql(SEED_FILE));
  }
  return db;
}
