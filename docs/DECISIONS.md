# Decisions and assumptions log

Implementation decisions taken while building, and the open business decisions from
specification §18 that still need the owner. Add a row whenever a part makes a choice
the specification leaves open.

## Technical decisions

| # | Part | Decision | Why | Revisit if |
|---|---|---|---|---|
| D1 | 1 | Application code lives in `src/`; `@/*` maps to `src/*`. | Matches spec §12/§19; keeps config files separate. | — |
| D2 | 1 | Next.js 16.5 with Cache Components + Partial Prefetching (as scaffolded). | Project default. Requires `<Suspense>` around `usePathname` users on routes with request-time params, so the nav is already wrapped. | — |
| D3 | 1 | Own ~40-line theme hook (inline script + `useSyncExternalStore`) instead of `next-themes`. | Spec allows "next-themes or equivalent". Follows the installed Next.js docs' no-flash pattern and avoids a dependency on React 19.3/Next 16.5 internals. | Theme must sync to the server profile (Part 4 adds this on top). |
| D4 | 1 | Money = `bigint` minor units; strict string parser; JSON as integer strings. | Spec §10/§15: no floating point. | — |
| D5 | 1 | Single-amount upper bound LKR 999,999,999,999.99 (`MAX_AMOUNT_MINOR`). | Spec asks for "a reasonable configured upper bound". Far below bigint limits, so sums are safe. | Owner wants a lower practical cap. |
| D6 | 1 | Amount input accepts `1250`, `1250.5`, `1,250.50`. Rejects `12.`, `.5`, `+5`, wrong grouping, exponent and non-ASCII digits. | Unambiguous input; plain-language errors. | Sinhala localisation (Part 10+) needs locale digits. |
| D7 | 1 | Display dates as `15 Dec 2026`, formatted without `Intl`. | Identical on server and browser, so no hydration mismatch. | Localisation. |
| D8 | 1 | "This month" and other presets cover the full calendar month/year, not "to today". | Reports are period-based; future-dated posted entries are rejected anyway. | Owner prefers month-to-date. |
| D9 | 1 | Additive accessible colour tokens plus one documented dark override (docs/THEME.md). | Supplied primary fails AA with white text (2.94:1). | Owner approves a brand colour change. |
| D10 | 1 | Unbuilt screens show a labelled "Coming in Part N" card with no actions. | Spec forbids presenting placeholders as working features, and the shell must still be navigable and testable. | Removed as each part lands. |
| D11 | 1 | Baseline security headers now; full nonce-based CSP in Part 10. | The pre-paint theme script needs a nonce under a strict CSP. | — |
| D12 | 1 | Mobile bottom nav hides while any form field has focus (CSS `:has`). | Spec §8/§13: keep the nav clear of the on-screen keyboard. Unsupported browsers just keep the nav visible. | — |
| D13 | 1 | Extra route `/more` for the mobile "More" tab. | Spec §3.2 puts Accounts, Categories, Settings and Sign out under More. | — |
| D14 | 2 | ~~Superseded by D24/D31.~~ Verify the database on PGlite pinned to 0.3.16 (= PostgreSQL 17.5) behind `scripts/db/supabase-shim.sql`, instead of pgTAP on the Docker stack. | No Docker/CLI binary/psql on the dev machine. PGlite is real PostgreSQL with the same major as Supabase (17). | Docker installed: also run `npm run db:reset`. Never upgrade PGlite past the Supabase major. |
| D15 | 2 | Allowed values via named `CHECK` constraints on `text`, not PostgreSQL enums. | Enums are awkward to change in migrations. Named checks map cleanly to API errors. | — |
| D16 | 2 | RLS enabled on every table in Part 2 with zero policies (deny-all). | The schema is safe even if deployed before Part 3. (Part 3 added the policies.) | — |
| D17 | 2 | Cross-row and "today" rules (posting before account opening, future dates, archived objects) are enforced in Part 3 write functions, not Part 2 constraints. | Spec §10.2 assigns dynamic checks to the authorized write routine; opening-date corrections need the same logic. | — |
| D18 | 2 | Idempotency key is `(ledger_id, actor_id, request_id)` across all operations, plus `unique (ledger_id, client_request_id)` on transactions and transfers. | Spec §10.1 "unique key for replay across mutation types". Double protection at row level. | — |
| D19 | 2 | Names are stored canonical (trimmed, single spaces). Active-name uniqueness is case-insensitive, for accounts too. | Spec §5 normalization for categories. Duplicate active account names would confuse entry. | Owner wants duplicate account names. |
| D20 | 2 | ~~Superseded by D30.~~ `bigint` money columns are typed `number` in `src/types/database.ts` (what the Data API returns) and capped below 2^53. Services convert to `bigint`; aggregates come from SQL as text. | Keeps supabase-js types honest without precision loss. | — |
| D21 | 2 | Audit `id` is a `bigint` identity, not a UUID. | Natural insertion order for the trail; never exposed as a lookup key. | — |
| D22 | 2 | Accounts and categories also carry `version`. | Optimistic concurrency for renames, archives and opening corrections, as for transactions. | — |
| D23 | 2 | ~~Superseded by D29.~~ Seed creates a local owner `owner@example.test` with a dev-only password. | Lets Part 4 sign in locally. `seed.sql` never runs on production (`db push` does not seed). | — |
| D24 | 3 | **Platform: Neon PostgreSQL replaces Supabase.** (Neon Auth part superseded by D37.) | Owner decision, 2026-12-15. | — |
| D25 | 3 | `public.app_users` is the invite-only user table; all user references point to it. (The "id = Neon Auth id" part is superseded by D37: ids are generated here.) | Access requires provisioning. Users are disabled, never deleted. | — |
| D26 | 3 | Server-side access only: the app runs as `clergy_app` (no BYPASSRLS) and sets `app.user_id` (+ `app.session_version`, D39) per transaction; RLS policies derive the user from it. No browser or Data API database access. | Matches spec §7/§9 (central server-side authorization, RLS as defence in depth). Works with Neon's pooler. | Database-verified JWTs would change only `private.current_user_id()`. |
| D27 | 3 | `clergy_app` has SELECT only (plus 4 profile preference columns); every financial write goes through SECURITY DEFINER `api.*` functions that authorize explicitly. | One audited path per change: row and audit commit together, and direct table writes are impossible for the app. | — |
| D28 | 3 | P0 reads and writes require the `owner` role; reserved roles grant nothing. Enabled later by changing `private.can_read_ledger` / `can_write_ledger` only. | Spec §2: assistant/auditor are P2. | P2 roles approved. |
| D29 | 3 | No passwords in seed or migrations. `db:seed` runs only with `SEED_DEV_DATABASE=yes` and on an empty database. (`db:local` sets a dev-only password in its in-memory database.) | Spec §17: never seed production. | — |
| D30 | 3 | Generated `int8` types are `string` (what pg/Neon drivers return). `api.*` jsonb results carry amounts as JSON numbers, exact because amounts are capped below 2^53. | Lossless; `minorFromJson` parses strings. | Part 5 may return amounts as strings from `api.*` for uniformity. |
| D31 | 3 | Tests run on PGlite 0.5.17 = PostgreSQL 18.7, the same version as Neon. | Production parity with no server. | Neon major upgrade: move PGlite in step. |
| D32 | 3 | Hand-written migration runner (`scripts/db/migrate.mjs`): per-file transaction, SHA-256 checksums (CRLF-normalized), advisory lock, `private.schema_migrations`. | Plain SQL files and no extra framework. Refuses edited migrations. | A migration tool becomes necessary (e.g. branching workflows). |
| D33 | 3 | Error contract: `CLA01` 401, `CLA04` 404 (missing and forbidden look identical), `CLC01`/`CLC02`/`CLS01` 409, `CLV01` 422 with the field in `column`. | Spec §11 status codes, and no existence leaks. | — |
| D34 | 3 | Transaction `type` is immutable after creation (void and re-enter instead). Unchanged archived account/category references may be kept on edit. | Keeps audit simple; spec §15 archive rule. | Owner wants type correction in place. |
| D35 | 3 | Archiving an account with a non-zero balance needs `acknowledge_balance = true`; it is recorded in the audit reason, and the account keeps counting in totals. | Spec §5: warning, no silent write-off. | — |
| D36 | 3 | DB scripts and the app pool raise Node's per-address connect timeout to 5 s. | Node's 250 ms default fails from Sri Lanka to us-east-2 (diagnosed). | Database moved to a nearer region (e.g. ap-southeast-1). |
| D37 | 4 | **Sign-in: Auth.js (`next-auth@5.0.0-beta.32`, Credentials) replaces Neon Auth.** v5 is labelled beta but is the maintained line for Next.js 16 (peer `next ^16`). | Owner decision, 2026-12-16. | A stable v5 is released: upgrade. |
| D38 | 4 | Passwords are bcrypt (pgcrypto, cost 12) hashed **and verified inside PostgreSQL**; hashes live in `private.user_passwords`, which the app role cannot read. Unknown emails do equal bcrypt work. Max 72 bytes (bcrypt limit), min 12 characters. | The application never handles a hash; one place for policy. ~250 ms per check on Neon. | Hardware gets faster: raise the cost. |
| D39 | 4 | `app_users.session_version` is checked by the database on every request; password change/reset, "sign out on all devices" and disabling bump it. The JWT's version is set only at sign-in (Auth.js client "update" requests ignored), so these actions sign the current session out too. | JWT cookies can't be revoked individually. Accepting a client-supplied version would let a stolen cookie survive a password change. | — |
| D40 | 4 | Throttling in the database: login 5 failures/15 min per email, 20 per client; resets 3/hour per email, 10 per client (silent); wrong current password 5/15 min per user. Keys are SHA-256 hashed. | Works across serverless instances; no raw emails/IPs stored. Same behaviour for unknown emails (no enumeration). | Abuse patterns change. |
| D41 | 4 | Invites and resets use 256-bit random tokens stored as SHA-256 hashes; invite 7 days, reset 30 minutes; single use; a newer token retires older ones of the same purpose. | Standard single-use link design; DB leak doesn't expose usable links. | — |
| D42 | 4 | Sessions last 7 days (JWT, refreshed daily on use). | Phone use by one priest; revocation is immediate anyway (D39). | Owner wants shorter. |
| D43 | 4 | Reset email via Resend's HTTP API when `RESEND_API_KEY`/`MAIL_FROM` are set; dev prints the link; production never logs links. Until a provider is chosen, the admin uses `db:invite --reissue` as the recovery path. | No provider chosen yet; avoids leaking credentials into logs. | Provider chosen (could be SMTP instead). |
| D44 | 4 | The protected layout holds all page content behind the DB-verified session (`await io()` first); chrome is static. No `use cache: private` for identity. | Fully private app; revocation must be immediate. | — |
| D45 | 4 | Time zone and language selectors are not shown. | Posting rules use Asia/Colombo (spec §15); Sinhala is Part 10. A selector would be a non-working control. | Localization (Part 10). |
| D46 | 4 | `db:local` runs PGlite behind `@electric-sql/pglite-socket@0.2.20` (single connection, `DB_POOL_MAX=1`) for local dev and E2E. | Full-stack local testing without touching Neon. | — |
| D48 | 5 | Screens write through Server Actions; `/api/v1` exists in parallel for a future native app. Both share the same services and Zod schemas. | One set of rules; Server Actions get Next.js's built-in origin check, and the API adds its own (`isSameOrigin`). | — |
| D49 | 5 | The active ledger is remembered per device in an HttpOnly cookie holding only an id, re-checked against RLS-visible ledgers on every request (forged or revoked ids fall back). | Spec §3.2 "persist per user/device; revalidate before displaying". Nothing sensitive in the cookie. | — |
| D50 | 5 | PATCH endpoints take an explicit `action` (`update`/`rename`/`archive`/`unarchive`) plus `version`. | Each maps to exactly one audited `api.*` function; no ambiguous partial updates. | — |
| D51 | 5 | Category usage counts include voided entries. | Those entries still reference the category in history; archive, not delete, is the rule either way. | Owner prefers posted-only counts. |
| D52 | 5 | Categories open on the **Expenses** tab; search filters the already-loaded list in the browser. | Expenses are recorded most often. Category lists are small (spec's "no client-side filtering" rule targets transaction history, Part 8). | — |
| D53 | 5 | Accounts show opening balance/date, not current balance, until Part 7. | Current balance needs the balance engine (Part 7); showing a wrong number would mislead. | — |
| D54 | 5 | pg's `date` parser returns the raw `YYYY-MM-DD` string. | The default (JS `Date` in server time zone) can shift calendar dates. | — |
| D55 | 5 | Services depend on `lib/auth/identity.ts` (framework-free), never on Auth.js. | Clean layering; services are testable in plain Node against real PostgreSQL. | — |
| D56 | 6 | Overdraft = **warn and allow** (spec §4 proposal). The warning uses current balances from `api.account_balances` (added in Part 6, ahead of the Part 7 balance engine). | Reflects real bookkeeping; the owner confirmation of this policy is still pending (open decision). | Owner wants overdrafts blocked. |
| D57 | 6 | The request id is generated on the first submit (not on page load) and kept until the entry is saved. | Exactly "one id per intended create, reused on retry" (spec §4). Avoids random values during prerender. | — |
| D58 | 6 | Save goes to the entry's details page; Save & add another stays and keeps account, **category** and date. | Confirms what was saved; batch entry (e.g. several offerings) without re-picking, which also prevents mis-filing. | — |
| D59 | 6 | History shows the latest 20 entries now; search/filters/paging arrive with Part 8 (stated on the page). | Edit/void need a way to reach existing entries before Part 8. | — |
| D60 | 6 | Change history shows actors as "you" / "administrator" / "another user". | RLS hides other users' profiles; P0 has one owner per ledger anyway. | P2 multi-user. |
| D61 | 6 | **Owner decision (2026-12-16):** the synthetic sample data (`db/seed.sql`) was loaded into the current Neon database (`neondb` on the main branch), knowing it can't be cleanly removed (audit is append-only). Sign-in: `owner@example.test` via `npm run db:invite -- --reissue owner@example.test`. | The owner wants to try the app online with data. The database had no real data yet. | **Before real use:** start from a clean database (new Neon branch/database + `npm run db:migrate`, or reset), never mix real records with sample data. |
| D62 | 6 | `withDb` opens each transaction in one round trip (`begin; set local role clergy_app; select set_config(...)`), with the user id strictly validated as a UUID and the version as a positive integer before being inlined. | Saves 2 round trips per database call (~600 ms from Sri Lanka to us-east-2); measured ledger switch 7.3 s → 5.8 s. | — |
| D47 | 3 | True-concurrency tests run on a throwaway real PostgreSQL 18.7 server (`embedded-postgres@18.7.0-beta.19`, dev-only) in the OS temp folder, part of `npm test`. Races are made deterministic by waiting for the second connection to block on a lock (`pg_stat_activity`). | PGlite has one connection; production data must not hold test rows; no Docker on the dev machine. Same version as Neon. | Neon major upgrade: move the package in step. |

## Open business decisions (spec §18), still pending owner approval

| Topic | Current working assumption | Needed by |
|---|---|---|
| Product name and logo | "Clergy Ledger", neutral book glyph (`src/lib/config/app.ts`, `components/layout/brand.tsx`) | Part 10 (launch) |
| Interface language | English only; Sinhala planned | Part 10 |
| Ledger ownership and parish reporting rules | One owner; Personal + Parish ledgers | Part 2 (seed) / Part 9 (report format) |
| Initial categories, accounts, opening balances | Spec §5 suggestions, as synthetic seed only (done in Part 2; real values entered by the owner after launch) | Part 10 |
| Neon dev branch | Not created yet. Needed for dev data, seeding and a live sign-in test without touching production (the concurrency test no longer needs it, D47) | Part 5 |
| Email provider for password resets | Resend supported if configured; none chosen. Recovery meanwhile via `db:invite --reissue` | Before launch (Part 10) |
| Receipt file storage (P1) | Supabase Storage no longer applies; pick a private store with signed URLs (e.g. Vercel Blob, Cloudflare R2, AWS S3) | Before P1 receipts |
| Neon region | us-east-2 (far from Sri Lanka; adds latency to every request; ~6 s for a ledger switch when the app runs locally in Sri Lanka). Host the app in the same region as the database, or move the database nearer (e.g. ap-southeast-1) | Before launch (Part 10) |
| Clean production database | The current Neon database holds sample data (D61); real use needs a clean one | Before launch |
| Negative balance policy | Warn and allow (built in Part 6, D56); owner to confirm | Before launch |
| Restricted funds / cross-ledger transfers | Not supported in P0 | Part 7 |
| Receipt retention | Not stored (P1) | after Part 10 |
| Backup retention and budget, hosting, domain | Undecided | Part 10 |
| Native app vs PWA-only | PWA first | after Part 10 |
