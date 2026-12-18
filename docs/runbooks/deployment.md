# Runbook: deploying Clergy Ledger

For whoever deploys and maintains the app. Spec §17 and Part 10. Hosting is not chosen yet
(an open decision). These steps work for any Node.js host (for example Vercel or a small VM).

## Environments

| Environment | Database | App | Purpose |
|---|---|---|---|
| **dev** | A Neon branch `dev`, or `npm run db:local` (in memory) | `npm run dev` on your computer | Building and trying changes |
| **staging** | A Neon branch `staging` made from production | A preview deployment with its own URL | Rehearsing a release, smoke tests |
| **production** | The Neon `main` branch (clean, no sample data, see D61) | The real address, HTTPS only | The Father's records |

Never point dev or staging at the production branch. A Neon branch copies production data,
so treat staging as just as private as production.

## Settings per environment

| Variable | Where | Value |
|---|---|---|
| `DATABASE_URL` | App runtime | The **app login** (`clergy_app_login`, made by `npm run db:app-login`). It can't bypass row level security. |
| `DATABASE_OWNER_URL` | **Only** the migration step, on a trusted computer or CI job | The Neon owner. Never give this to the running app. |
| `AUTH_SECRET` | App runtime | 32+ random bytes (`npx auth secret`). Different in every environment. Changing it signs everyone out. |
| `NEXT_PUBLIC_APP_URL` | App runtime **and build** | The exact public origin, e.g. `https://ledger.example.org`. It is used in invitation and reset links. An `https://` value also turns on HSTS and `upgrade-insecure-requests`. |
| `AUTH_URL` or `AUTH_TRUST_HOST=true` | App runtime (only outside Vercel) | The same origin as above. Use `AUTH_TRUST_HOST` only behind a trusted reverse proxy. |
| `RESEND_API_KEY`, `MAIL_FROM` | App runtime (optional) | For password-reset email. Without them, use `npm run db:invite -- --reissue` (owner runbook). |

**Redirect safety.** Sign-in redirects only accept same-site relative paths (`/dashboard`), never
another domain. That holds whatever the settings. `NEXT_PUBLIC_APP_URL` must still be the real
origin, or invitation links will point to the wrong place.

**Region.** Host the app in the same region as the Neon database (currently `us-east-2`), or move
the database closer to Sri Lanka. Every page makes several database round trips (open decision).

## Releasing a new version

1. **Check the code** on a clean checkout:
   ```bash
   npm ci
   npm run check          # typecheck, lint, all unit/database tests, production build
   npm run test:e2e       # browser tests against the production build (needs Google Chrome)
   ```
2. **Back up production first** (backup runbook): `npm run db:backup`.
3. **Migrate the database** from a trusted computer with `DATABASE_OWNER_URL` set to the
   target branch. Do staging first, then production:
   ```bash
   npm run db:status      # what is applied, what is pending
   npm run db:migrate     # applies pending migrations in order, each in its own transaction
   npm run db:verify      # 14 security checks, rolled back afterwards
   ```
   Migrations only move **forward** and are written so the previous app version keeps working
   with them: new functions and tables, and `create or replace` for changed functions. So you can
   migrate before switching the app.
4. **Deploy the app** (build with the environment's `NEXT_PUBLIC_APP_URL`).
5. **Smoke test** (below) on staging, then on production.

## Smoke test after every deployment (5 minutes)

- `curl -sI https://<site>/login` shows `content-security-policy`, `strict-transport-security`,
  `x-frame-options: DENY` and `x-content-type-options: nosniff`. There is no `x-powered-by`.
- `https://<site>/manifest.webmanifest` and `/sw.js` load. `/sw.js` has `cache-control: no-cache, no-store`.
- Signing in works. The dashboard shows the expected ledger and today's balance.
- Accounts, History, Reports and Settings open without errors.
- A private page or API response has `cache-control` containing `no-store` or `private`, never `public`.
- On **staging only**: record, edit and void an entry, make a transfer, and download a CSV.
  Production holds real records; don't create test entries there.

## Rolling back

- **App problem:** redeploy the previous build. The database stays as it is, because migrations
  are backward compatible.
- **Migration problem:** never edit or "down-migrate" an applied migration. Write a new migration
  that fixes it, test it on staging, and apply it.
- **Data loss or damage:** follow the backup and restore runbook. Restore into a **new** database
  and switch the app only after the restore is verified.

## Launch checklist (first production use)

- [ ] A clean production database: a new Neon branch or database, `npm run db:migrate`, and
      **no** `db:seed` (D61).
- [ ] App login made: `npm run db:app-login`. Its URL is in the app's `DATABASE_URL`.
- [ ] The Father invited with his ledgers (owner-provisioning runbook).
- [ ] Hosting, domain and HTTPS ready. The smoke test passes.
- [ ] Backups scheduled and one restore drill passed (backup runbook).
- [ ] Installed and tested on the Father's **real** Android phone or iPhone: install, open from
      the home screen, sign in, record an entry, rotate, dark mode, offline banner, sign out.
- [ ] Open business decisions settled or accepted (DECISIONS.md): name and logo, overdraft policy,
      email provider, region.
- [ ] Owner acceptance: the Father has tried the daily and monthly flows (spec §2) and agrees.
