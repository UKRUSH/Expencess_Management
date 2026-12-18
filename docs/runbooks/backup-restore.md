# Runbook: backups and restore

For whoever administers the database. Spec §14 and Part 10. The proposed targets are **RPO 24 h**
(lose at most one day) and **RTO 24 h** (working again within a day). Both are still subject to
the owner's approval.

## Two layers of backup

1. **Neon's own restore window (point-in-time).** Neon keeps the database's change history for a
   retention period that depends on the plan. It can restore the database to any moment inside
   that window, as a new branch. Check the period in the Neon console (project settings, history
   retention). The 24 h target needs at least 1 day; 7 days is a sensible minimum.
2. **A daily encrypted logical backup, kept outside Neon.** It protects against losing the Neon
   account or project, or deleting a branch by mistake.
   ```bash
   BACKUP_PASSPHRASE='…' npm run db:backup            # writes backups/clergy-ledger-<time>.clbk
   ```
   - It is one consistent snapshot of every table, with balances and checksums recorded inside.
   - It is compressed and encrypted (AES-256-GCM, key from the passphrase).
   - It contains every financial record and the password **hashes**. Store it privately, for
     example in a personal cloud drive. Never put it in git or email it.
   - Keep the passphrase in a password manager, **separately** from the backups. Without it the
     backups can't be read. Nobody can recover a lost passphrase.
   - Run it daily with the computer's scheduler (Windows Task Scheduler or cron) or a private CI job
     that has `DATABASE_OWNER_URL`. Keep at least 30 daily and 12 monthly copies.

Receipts (P1) will be stored as files outside the database, so they will need their own backup.
Plan it when receipts are built.

## Prove the backups work: restore drill (monthly, and after any big change)

```bash
BACKUP_PASSPHRASE='…' npm run db:restore-drill -- backups/clergy-ledger-<time>.clbk
```

This restores into a **throwaway** PostgreSQL 18.7 on your computer (the same version as Neon),
never into a real database, and checks:

1. The backup's migrations match the code's migrations.
2. Every table's row count and SHA-256 checksum match the backup.
3. Every account's balance equals the balance recorded at backup time.
4. Row level security still works: each user sees exactly their own ledgers.

Then it deletes the throwaway database. Write the result in the log below.

| Date | Backup file | Result | Duration | By |
|---|---|---|---|---|
| 2026-12-18 | Neon `main` snapshot (sample data, D61) | PASS: 12 tables, 59 rows, 4 accounts, 1 user | 8.4 s restore | Part 10 build |

## Restoring after an incident

Never restore **over** the live database. Restore next to it, check it, then switch over.

### A. Recent mistake, inside Neon's window (fastest)

1. In the Neon console, restore the project to a time just before the problem, **as a new branch**.
2. Check the new branch: `DATABASE_OWNER_URL=<new branch> npm run db:verify`. Then look at the
   balances with the owner on a staging deployment.
3. Point production at it: create the app login on the new branch (`npm run db:app-login`),
   update the app's `DATABASE_URL` and redeploy. Keep the old branch until the owner agrees all is
   well.

### B. From the encrypted logical backup

1. Create a **new, empty** Neon database or branch, then migrate it to the backup's migrations:
   `DATABASE_OWNER_URL=<new database> npm run db:migrate`.
2. Load the backup. This refuses any database that already holds data, and verifies everything
   afterwards:
   ```bash
   BACKUP_PASSPHRASE='…' DATABASE_RESTORE_URL='<new database owner URL>' \
     npm run db:restore -- backups/clergy-ledger-<time>.clbk --confirm
   ```
3. Create the app login there (`npm run db:app-login`), switch the app's `DATABASE_URL`, redeploy
   and run the smoke test (deployment runbook).
4. Everyone signs in again with their usual password (hashes are restored). Anything recorded after
   the backup's time must be re-entered: tell the owner the backup time.

## Incident response, briefly

- **A lost or stolen phone, or a suspected leaked password:** in Settings, "Sign out on all
  devices", then change the password. An administrator can also disable the user (owner runbook).
- **Leaked `DATABASE_URL` or `AUTH_SECRET`:** rotate the app login's password (`npm run db:app-login -- --rotate`)
  and `AUTH_SECRET`, then redeploy. Rotating the secret signs everyone out.
- **Leaked `DATABASE_OWNER_URL`:** reset the owner password in the Neon console at once, then
  review `public.audit_logs` for changes you didn't make.
