# Clergy Ledger

A private, simple finance ledger for a Catholic priest: personal and parish money kept separate,
fast income/expense entry on a phone, and trustworthy reports.

- **Specification:** [docs/SPECIFICATION.md](docs/SPECIFICATION.md). Requirements, the platform
  decision (Neon + Auth.js), the full folder structure (§19) and the 10-part plan (§20).
- **Giving someone access:** [docs/runbooks/owner-provisioning.md](docs/runbooks/owner-provisioning.md)
- **Theme and accessibility notes:** [docs/THEME.md](docs/THEME.md)
- **Decisions and open questions:** [docs/DECISIONS.md](docs/DECISIONS.md)

## Status

| Part | Scope | Status |
|---|---|---|
| 1 | Foundation, design system and app shell | ✅ Complete |
| 2 | Database schema and migrations | ✅ Complete |
| 3 | Database security (RLS) and audited writes | ✅ Complete (applied to Neon) |
| 4 | Authentication (Auth.js) and protected routing | ✅ Complete (applied to Neon) |
| 5 | API foundation, ledgers, accounts, categories | ✅ Complete |
| 6 | Income and expense transactions | ✅ Complete |
| 7 | Transfers and balance engine | ✅ Complete (applied to Neon) |
| 8 | Dashboard, history and search | ✅ Complete (applied to Neon) |
| 9 | Reports and CSV export | ✅ Complete (applied to Neon) |
| 10 | Mobile/PWA, hardening, testing and launch | ✅ Complete (real phone check + owner acceptance pending) |

> All 10 parts are built and tested: ledgers, accounts and categories; income, expenses and
> transfers with audit; balances, dashboard, searchable History; reports with CSV export; an
> installable PWA with an offline notice; security headers, rate limits and encrypted backups.
> **Before real records:** start from a clean database (D61), deploy over HTTPS, schedule backups,
> try it on the Father's real phone, and get his acceptance ([deployment runbook](docs/runbooks/deployment.md)).

## Stack

Next.js 16 (App Router, Cache Components, Turbopack) · React 19 · TypeScript (strict) ·
Tailwind CSS 4 with the supplied OKLCH theme · Lucide icons · Neon PostgreSQL 18 ·
Auth.js (next-auth v5, Credentials) with passwords hashed and verified inside PostgreSQL ·
Vitest with PGlite (in-process PostgreSQL 18.7).
Planned: Zod, React Hook Form, Recharts, Playwright.

## Getting started

Requirements: Node.js 20.9 or newer (developed on Node 24), npm.

```bash
npm install
cp .env.example .env.local   # then set AUTH_SECRET: openssl rand -base64 32
```

**Option A: local in-memory database (no Neon needed).** In a second terminal:

```bash
npm run db:local             # prints DATABASE_URL and a dev sign-in
```

Then start the app pointing at it:

```bash
DATABASE_URL=postgresql://postgres@127.0.0.1:55432/postgres DB_POOL_MAX=1 npm run dev
```

**Option B: Neon.** Set `DATABASE_OWNER_URL` in `.env.local`, then:

```bash
npm run db:migrate           # apply migrations
npm run db:app-login         # create the app login; writes DATABASE_URL
npm run db:invite -- you@example.com "Your Name" --with-ledgers
npm run dev                  # http://localhost:3000
```

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build / serve it |
| `npm run typecheck` | Generate route types, then `tsc --noEmit` |
| `npm run lint` | ESLint (Next.js core-web-vitals + TypeScript rules) |
| `npm test` | All tests: unit + database (Vitest, database on in-process PostgreSQL 18.7) |
| `npm run test:unit` / `npm run test:db` | Only unit tests / only database tests |
| `npm run db:migrate` / `db:status` | Apply / list migrations on the database in `DATABASE_OWNER_URL` |
| `npm run db:verify` | Security and auth checks on that database, in a transaction that is rolled back |
| `npm run db:app-login` | Create (or `-- --rotate`) the limited app login and write `DATABASE_URL` |
| `npm run db:invite` | Invite a user and print their one-time link (see the runbook) |
| `npm run db:local` | In-memory PostgreSQL 18.7 on :55432 with sample data and a dev sign-in |
| `npm run db:seed` | Synthetic sample data. **Dev branch only**: needs `SEED_DEV_DATABASE=yes` |
| `npm run db:types` | Regenerate `src/types/database.ts` from the migrations |
| `npm run check` | Typecheck, lint, all tests, build: the gate each part must pass |
| `npm run test:e2e` | Playwright browser tests on the production build (run `npm run build` first; needs Google Chrome) |
| `npm run db:backup` | Encrypted backup of the database in `DATABASE_OWNER_URL` (needs `BACKUP_PASSPHRASE`) |
| `npm run db:restore-drill -- <file>` | Restore a backup into a throwaway PostgreSQL and prove it matches |
| `npm run db:restore -- <file> --confirm` | Real restore into a new empty database (`DATABASE_RESTORE_URL`); see the runbook |

## Security model (short)

- **The app can't bypass the rules.** It connects as `clergy_app_login`, a member of
  `clergy_app`: no RLS bypass, read-only tables, writes only through audited `api.*`
  functions. Each request runs in one transaction with the verified user id and session
  version; RLS shows only that user's ledgers. The owner connection (`DATABASE_OWNER_URL`,
  `neondb_owner`, which bypasses RLS) is for migrations and provisioning only.
- **Invite-only.** There is no sign-up. An administrator runs `npm run db:invite` and sends the
  one-time link privately.
- **Passwords never leave the database.** They are bcrypt-hashed and checked inside
  PostgreSQL; the app role cannot read hashes. Login and reset requests are throttled there too.
- **Sessions end everywhere at once** on a password change, "sign out on all devices" or when a
  user is disabled: the database checks a session version on every request.

## Trying the app with the sample data on Neon

The current Neon database holds the synthetic sample data (decision D61): Personal and Parish
ledgers with accounts, categories and Oct–Dec 2026 entries. To sign in as the sample owner:

```bash
npm run db:invite -- --reissue owner@example.test   # prints a one-time link (7 days)
npm run dev                                         # uses DATABASE_URL from .env.local (Neon)
```

Open the link, choose a password, then sign in as `owner@example.test`. **Before real use**, start
from a clean database; never mix real records with the sample data.

## Database workflow

- Migrations live in `db/migrations`, synthetic seed data in `db/seed.sql`.
- Tests need no server: `npm run test:db` builds a fresh in-process database per test file.
- After changing a migration, run `npm run db:types` and commit `src/types/database.ts`. A
  test fails if you forget.
- Never edit an applied migration (`db:migrate` refuses). Add a new timestamped file instead.
- Use a Neon **dev branch** for development data. Never seed the production branch.
- Slow or distant networks: database connections allow 5 s per attempt. Node's 250 ms default
  times out against Neon's us-east-2 region from Sri Lanka.

## Project layout (short)

```text
src/app/            (auth) sign-in screens, (protected) app pages, api/auth (Auth.js)
src/components/     ui/ primitives, layout/ shell + account menu, forms/, feedback/, finance/
src/lib/            auth/ (Auth.js, session), db/ (pool, transactions, errors), mail/,
                    money/ (exact bigint amounts), dates/ (Asia/Colombo), config/, theme/
src/types/          database.ts (generated), next-auth.d.ts
db/                 migrations/, seed.sql
scripts/db/         migrate, verify, app-login, invite, local server, type generator
tests/unit/         money, dates, navigation, theme contrast, auth helpers, validation + API
tests/integration/  database: schema, seed, security (RLS), write API, auth, types (PGlite);
                    real PostgreSQL 18.7 server (embedded-postgres): concurrency races, services
docs/               specification, runbooks, theme notes, decisions
```

The full annotated tree is in [SPECIFICATION.md §19](docs/SPECIFICATION.md#19-folder-structure-full-annotated).

## Ground rules (from the specification)

- Money is always integer minor units (`bigint`); never floating point.
- Ledgers are never combined. Every read and write is authorized on the server and in the database.
- No private financial data in browser storage or caches. Only display preferences (theme,
  sidebar state) are stored on the device.
- Never present an unfinished feature as working.
