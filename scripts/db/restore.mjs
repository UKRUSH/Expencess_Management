/**
 * REAL restore of an encrypted backup into a NEW, EMPTY database (spec §14).
 * Part 10. Use only during an incident, following docs/runbooks/backup-restore.md.
 *
 *   BACKUP_PASSPHRASE='…' DATABASE_RESTORE_URL='postgresql://…new database…' \
 *     npm run db:restore -- <backup-file> --confirm
 *
 * Safety:
 * - The target comes ONLY from DATABASE_RESTORE_URL (never the app's or the
 *   owner's usual URL), and --confirm is required.
 * - The target must already be migrated (npm run db:migrate with
 *   DATABASE_OWNER_URL pointing at it) to the backup's migrations, and EMPTY:
 *   the loader refuses a database that holds any data.
 * - After loading, the same proof as the drill runs (checksums, balances,
 *   row level security). The app is switched over only after it passes.
 */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import pg from "pg";
import { decrypt } from "./backup.mjs";
import { loadBackup, verifyRestore } from "./restore-drill.mjs";

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const file = process.argv[2];
  const target = process.env.DATABASE_RESTORE_URL;
  if (!file || !target || !process.argv.includes("--confirm")) {
    console.error("Usage: BACKUP_PASSPHRASE=… DATABASE_RESTORE_URL=… npm run db:restore -- <backup-file> --confirm");
    process.exit(2);
  }
  const text = decrypt(readFileSync(file), process.env.BACKUP_PASSPHRASE ?? "");
  const client = new pg.Client({ connectionString: target });
  await client.connect();
  try {
    const doc = await loadBackup(client, text);
    const result = await verifyRestore(client, doc);
    if (result.problems.length) {
      console.error("RESTORED, BUT VERIFICATION FAILED. Do not switch the app to this database:");
      for (const p of result.problems) console.error("  - " + p);
      process.exitCode = 1;
    } else {
      console.log(`Restored snapshot of ${doc.snapshotAt}: ${result.tables} tables, ${result.rows} rows; checksums, balances and row level security verified.`);
    }
  } finally {
    await client.end();
  }
}
