# Clergy Ledger — Complete Project Specification

**Catholic Priest Finance Management System**  
Version: 2.1 | Date: 2026-12-18 | Status: proposed development specification, Parts 1–10 of 10 implemented (real-device PWA check and owner acceptance pending); platform: **Neon + Auth.js** (see "Platform decision")  
Target: Next.js web application, responsive mobile browser experience and installable PWA.

> Build a private, simple financial ledger that a Catholic priest can use as easily as a notebook. Keep personal and parish money separate, make adding income and expenses fast, and make finding old records and preparing reports effortless.

This document is a standalone implementation brief for a human developer or AI coding agent. It expands the original 15-page PDF and includes the supplied Tailwind CSS theme in Appendix A. English is used for technical requirements; Sinhala localization is planned. All sample amounts and labels are illustrative. The working name, Supabase, LKR, PWA-first delivery and optional features are proposed decisions, not confirmed business requirements.

**Changes in v1.2:** added §19 (full annotated folder structure, matching the repository) and §20 (the build split into 10 implementation parts, each with scope, files and exit criteria). §12's short repository tree now points to §19. Short "v1.2" notes were added in §12, §13, §17 and the appendices. All requirements are unchanged from v1.1. Implementation status is tracked in §20.2.

**Changes in v1.3:** Part 2 delivered. §19 now shows the real database layout (Supabase CLI 3 `config.jsonc`, timestamped migration names, the `scripts/db` PGlite harness). §20.3 Part 2 has its verification record, and Part 3 lists what it inherits.

**Changes in v1.4:** the owner chose **Neon** as the database and **Neon Auth (Managed Better Auth)** for sign-in, replacing Supabase (2026-12-15). Part 2's migrations were adapted before they were ever applied to a persistent database, and Part 3 is delivered on Neon. See "Platform decision" below. §19 and §20 are updated.

**Changes in v1.5:** the owner replaced Neon Auth with **Auth.js** (next-auth v5, Credentials provider) on 2026-12-16, before any Neon Auth code existed. Part 4 is delivered: migration 8 adds database-side passwords, invite/reset tokens, throttling and session versions. The platform table below and §19–§20 are updated.

### Platform decision (v1.4, auth updated in v1.5): Neon + Auth.js replace Supabase

The requirements in §1–§18 are unchanged. Wherever they name a Supabase feature, read the equivalent below.

| Spec says (Supabase) | Implemented as |
|---|---|
| Supabase PostgreSQL | Neon PostgreSQL 18 (production branch). Development uses a separate Neon branch or `npm run db:local`. Tests use PGlite 0.5.17 = PostgreSQL 18.7. |
| Supabase Auth, invite-only email/password, password recovery | **Auth.js** (`next-auth@5.0.0-beta.32`, Credentials provider, encrypted JWT cookie with `AUTH_SECRET`). No sign-up exists. Passwords are **bcrypt (cost 12) hashed and verified inside PostgreSQL** (pgcrypto; the app role can never read a hash). Invitations and resets use single-use 256-bit tokens stored as SHA-256 hashes. Login and reset requests are throttled in the database. |
| `auth.users`, `auth.uid()` | `public.app_users`, the app's own invite-only user table (ids generated in the database). Identity in SQL: `private.current_app_user_id()`, which requires the user to be active **and** the cookie's `session_version` to be current. |
| RLS for `anon` / `authenticated` via the Data API | No browser database access. The server verifies the session, then queries as the limited role **`clergy_app`** with `set_config('app.user_id', <verified id>, true)` per transaction. RLS policies read that id. The owner role (`neondb_owner`, BYPASSRLS) is used only for migrations and provisioning. |
| Supabase SSR cookie/session patterns | Auth.js session cookie (HttpOnly, SameSite=Lax, Secure on HTTPS), 7-day lifetime. Every request re-verifies in the database; password change/reset, "sign out on all devices" and disabling bump `session_version`, which ends all older sessions at once. |
| `supabase db reset`, CLI migrations, `seed.sql` | `db/migrations` applied by `npm run db:migrate` (checksummed, advisory-locked). `db/seed.sql` only on dev branches (`npm run db:seed`, guarded). |
| Supabase private Storage (receipts, P1) | **Open decision** before P1 receipts: a private object store with short-lived signed URLs (for example Vercel Blob private, Cloudflare R2 or AWS S3). Same requirements as §4 "Receipts". |
| Supabase backups / restore drill | Neon point-in-time restore and branches. The restore drill (Part 10) restores to a new branch and verifies it. |
| Supabase env keys (§12) | `.env.example`: `DATABASE_OWNER_URL` (owner, scripts only), `DATABASE_URL` (`clergy_app_login`), `AUTH_SECRET`, `NEXT_PUBLIC_APP_URL`, optional `RESEND_API_KEY` / `MAIL_FROM` |
| Supabase invite emails | Administrator runs `npm run db:invite` and sends the printed one-time link privately (`docs/runbooks/owner-provisioning.md`). |

## Contents

1. Product scope and priorities
2. User roles and workflows
3. Navigation and screen specifications
4. Income and expense management
5. Ledgers, accounts, transfers and categories
6. History, search and reports
7. Authentication and authorization
8. Mobile/PWA and future native app
9. Technical architecture
10. Database model and integrity
11. API contract
12. Repository and implementation patterns
13. UI/UX and accessibility
14. Security, backups and privacy
15. Validation and business rules
16. Testing and acceptance criteria
17. Delivery roadmap and deployment
18. Open decisions and references
19. **Folder structure (full, annotated)** — new in v1.2
20. **Implementation plan: 10 parts** — new in v1.2
21. Appendix A: Full supplied theme
22. Appendix B: AI coding agent implementation brief

## 1. Product scope and priorities

### 1.1 Goals

- Replace scattered notebooks, receipts and spreadsheets with one searchable private ledger.
- Make income and expense recording possible in a few taps, including on a small phone.
- Keep personal and parish finances separate, with explicit account selection and no accidental cross-ledger reporting.
- Show accurate balances, monthly/yearly totals and category breakdowns.
- Retrieve a transaction by date, amount, category, account, description or reference.
- Provide secure login, password recovery, data export, audit history and recoverable backups.
- Use the supplied Tailwind CSS v4 OKLCH light/dark theme as the design source of truth.

### 1.2 Release priorities

| Priority | Scope |
|---|---|
| P0 — core MVP | Invite-only login, personal/parish ledgers, cash/bank accounts, income/expense/transfer records, categories, dashboard, history/search, monthly/yearly reports, CSV export, responsive UI, audit and backups. |
| P1 — enhanced release | Receipt image/PDF uploads, printable reports, installable PWA, recurring entry templates, bill reminders, budgets, optional restricted-fund tags, Sinhala/English localization. |
| P2 — future | Invited assistant/auditor, multi-parish support, native Android/iOS client, controlled offline financial entry, bank import, approval workflow. |

Mobile web responsiveness is P0; PWA installation is P1 and should be included before a full mobile-ready launch. Native apps are not required for the initial release. Promote receipt uploads or printed reports to P0 only after agreement.

### 1.3 Out of scope

Not a full double-entry general ledger, payroll, tax filing, donation processing, online banking, public church website, or certified diocesan accounting solution. Confirm official parish reporting and restricted-fund requirements before adopting the application as the sole financial record. No payment processing or connection to a bank is assumed.

### 1.4 Success criteria

- After selecting a ledger and type, a normal entry requires only amount, category and account; date defaults to today.
- The owner can independently add, edit, find, export and void records from a phone.
- Monthly totals reconcile to underlying records, including opening balances and transfers.
- All private data is protected even if an unauthorized person knows a record ID.
- No horizontal scrolling for ordinary phone tasks at 320 CSS pixels or wider.

## 2. User roles and workflows

| Role | Permissions | Release |
|---|---|---|
| Father / owner | View and manage assigned ledgers, accounts, categories and entries; void entries; export reports; manage personal settings. | P0 |
| Trusted provisioning administrator | Invite or recover accounts and assign membership through controlled administrative processes. No automatic access to the owner's finances. | P0 operational role |
| Finance assistant | Enter records in explicitly assigned ledgers; further edit/export rights only if granted. | P2 |
| Auditor | Read-only access to specifically assigned ledgers and allowed reports. | P2 |

No public registration. One owner may belong to multiple ledgers. Role and ledger membership are validated server-side and in database policies; hiding navigation items is not an access-control mechanism.

### Daily flow

1. Open browser or installed PWA; sign in if needed.
2. Choose Personal or Parish ledger.
3. Review balance or tap Add Income / Add Expense.
4. Choose account and category, enter amount, optionally add a title, note or receipt.
5. Save; show committed success and refresh the dashboard and history.
6. Search previous entries or open reports whenever needed.

### Monthly flow

Select ledger and month, reconcile cash count and bank balances, review unusual or uncategorized records, record authorized corrections with explanations, verify closing balance, and export the report. Do not silently adjust balances to match a statement.

## 3. Navigation and screen specifications

### 3.1 Route map

| Route | Content |
|---|---|
| `/` | Redirect to dashboard if authenticated; otherwise login. |
| `/login` | Email, password, show/hide password, sign-in button, password recovery. |
| `/forgot-password` | Email input and neutral confirmation message. |
| `/reset-password` | Valid recovery session, new password, confirmation. |
| `/dashboard` | Ledger selector, balance, totals, quick actions, charts, recent activity. |
| `/transactions` | Search, filters, paginated history, export and add action. |
| `/transactions/new?type=income` | Quick-add income; expense via `type=expense`. |
| `/transactions/[id]` | Full transaction details, receipt indicator, edit/void actions, audit information. |
| `/transactions/[id]/edit` | Validated editing form with existing values. |
| `/transfers/new` | Same-ledger account transfer form. |
| `/accounts` | Balances, account creation/edit/archive, transfer shortcut. |
| `/categories` | Income/expense categories, create/rename/archive. |
| `/reports` | Date presets, report types, summaries and CSV; print in P1. |
| `/settings` | Profile, language, theme, security, backup/export information and sign out. |
| `/offline` | Public offline notice without private information. |

Use route groups `(auth)` and `(protected)` without changing the public paths. Direct URLs must receive the same authorization checks as navigation.

### 3.2 Dashboard

Top bar: greeting (e.g., Good morning, Father), current ledger selector, date range selector, account/profile menu. Desktop uses a collapsible sidebar. Mobile uses bottom navigation Home / History / Reports / More, with Accounts, Categories, Settings and Sign out under More. Keep both quick-add actions visible near the top of Home.

Dashboard elements:

- Current ledger balance (as of today unless a historical as-of date is explicitly selected).
- Selected-period income, expenses and net cash flow.
- Date presets This month / Last month / This year / Custom.
- Income versus expense trend; expense breakdown by category, with numeric table alternative.
- Five newest transactions (title/category, date, account, signed amount and type).
- Account balances and optional quick links to reports.
- Clicking a metric or category opens the corresponding filtered history.
- Persist the last authorized ledger per user/device; revalidate before displaying it. No combined balance by default.

Illustrative desktop layout:

```text
+----------------+------------------------------------------------------+
| Clergy Ledger  | Good morning, Father    [Parish v] [This month v]   |
| Dashboard      | [+ Add income] [+ Add expense]                      |
| Transactions   | [Balance 45,000] [Income 80,000] [Expense 35,000]   |
| Accounts       | [Income vs expense chart] [Spending breakdown]       |
| Categories     | Recent transactions                                 |
| Reports        | Donation       +20,000                              |
| Settings       | Electricity     -8,500                              |
| Sign out       | Transport       -1,500                              |
+----------------+------------------------------------------------------+
```

Illustrative phone layout:

```text
Clergy Ledger           [Profile]
[Parish v]        [This month v]
+------------------------------+
| Current balance              |
| LKR 45,000.00                |
+------------------------------+
[+ Income]       [+ Expense]
[Income 80k]     [Expenses 35k]
Recent activity
Donation              +20,000
Electricity            -8,500
Transport              -1,500
[Home] [History] [Reports] [More]
```

The mockup assumes zero opening balance and is independent of the report example later in this document.

### 3.3 Other screens

- **History:** desktop table; mobile cards grouped by day. Explicit active filters, Reset filters, empty state and pagination/load more. Add actions accessible without scrolling to page end.
- **Entry form:** single-column layout on mobile; amount prominent; account/category selection; expandable optional details; sticky save area where appropriate; Cancel, Save, Save & add another.
- **Details:** ledger, account, category, amount, date, notes, method, reference, status, receipt, created/updated time and audit trail. Void requires explicit confirmation and a reason.
- **Accounts:** list cash/bank accounts and balances; create, rename and archive; opening balance/effective date; archived accounts remain visible in historical reports.
- **Categories:** separated Income/Expense tabs, search, active/archived views; show usage before archive; do not delete categories referenced by entries.
- **Reports:** summary cards, breakdown charts and accessible tables, date range, account/category filters where meaningful, export and print controls.
- **Settings:** display name, locale, timezone, theme System/Light/Dark, password/security controls, sign out. Currency fixed to LKR in MVP; no silent currency conversion.

All data screens need loading, empty, error, offline and permission-denied states. Skeletons should not expose stale data from another ledger. Confirm unsaved changes before navigating away from a dirty form.

## 4. Income and expense management

| Field | Validation and behavior |
|---|---|
| Type | Required; income or expense, preset by quick action. |
| Ledger | Required, authorized and active. Display prominently. |
| Account | Required, active, same ledger. |
| Amount | Positive LKR, maximum two decimal places; use decimal input mode. |
| Category | Required, active, same ledger and matching transaction type; recent categories first. |
| Date | Required local calendar date, defaults to today in Asia/Colombo; cannot precede account opening or be future-dated for posted entries. |
| Title | Optional; display category name when blank. Proposed max 120 characters. |
| Notes | Optional; proposed max 2,000 characters. |
| Payment method | Optional: cash, bank transfer, cheque, other. |
| Reference | Optional; proposed max 120 characters. |
| Receipt | P1 optional photo, image or PDF; show upload status and removal/replacement controls. |

### Save, edit and void

- Use React Hook Form + Zod or equivalent; validate again on the server. Retain inputs when save fails.
- Generate a unique client request ID per intended create operation; reuse it on retries. Disable duplicate clicks while saving. On identical retry, return original record. Reject reuse with a different payload.
- Only show success after database commit. Update the current ledger totals/history; support Save & add another with a fresh request ID.
- Edit permitted fields; prevent moving a record between ledgers. Preserve historical audit records. Use optimistic concurrency (version or updated_at precondition) to avoid overwriting another edit.
- Void rather than physically delete posted financial records; require reason, confirmation and server authorization. Exclude void records from balance/report calculations by default. Allow viewing void history.
- Reject negative or zero transaction amounts. Represent direction by type, not a negative stored amount.
- Expense exceeding available balance: show a clear warning; proposed MVP permits negative balance to reflect actual bookkeeping, subject to owner confirmation.

### Receipts (P1)

Allow camera/gallery/file selection on supported phones. Proposed 10 MB per file, JPEG/PNG/WebP/PDF allowlist, validate size/content and sanitize filename. Use a private bucket and randomized ledger-scoped paths. Upload/finalization must check authorization and transaction status; handle abandoned uploads and failed association. Do not discard a valid financial entry if its optional receipt upload fails; clearly show the failure and allow retry. Signed URLs are short-lived; never expose permanent public receipt links.

## 5. Ledgers, accounts, transfers and categories

### Ledger separation

Personal ledger contains the Father's own finances. Parish ledger contains authorized church finances. Create default ledgers only when provisioning is confirmed. No implicit sharing or aggregation between ledgers. Do not treat a restricted donation as spendable general cash; design restricted fund tags/controls after confirming policy. Cross-ledger transfers are not ordinary account transfers: disallow in P0, then design an approved linked-entry workflow if needed.

### Suggested starting accounts

| Personal | Parish |
|---|---|
| Personal cash wallet | Parish cash fund |
| Personal bank account | Parish bank account |

Account fields: name, ledger, type (cash/bank/other), signed opening balance, opening date, archive status. Include archived accounts with residual balances in historical and current ledger totals. Archived accounts cannot be selected for new entries. Archive with a residual balance requires a warning; no silent write-off. Changing opening balance/date after posting requires an authorized audited correction and recalculation.

### Suggested categories

| Income | Expenses |
|---|---|
| Donations | Church maintenance |
| Offerings | Utilities (electricity/water) |
| Stipend / allowance | Transport / fuel |
| Mass intentions (where applicable) | Pastoral activities |
| Reimbursements | Charity / outreach |
| Other income | Church supplies |
| | Food / groceries |
| | Medical |
| | Personal |
| | Other expenses |

Seed categories per ledger only where appropriate. These are examples, not official accounting categories or an assertion that a priest receives a particular kind of income. Category names are unique among active categories of the same type within one ledger; normalize whitespace/case for uniqueness. Archive rather than delete used categories; preserve historical labels (e.g., snapshot label or versioned category name).

### Transfers

Same-ledger transfer: from account, to account, positive amount, local date, optional notes. Require distinct active accounts within one authorized ledger and dates not before either opening date. Create a single transfer row atomically with audit; debit source and credit destination in derived balances. Transfers do not count as income or expense. Display both accounts and transfer direction; support audited correction/void. Warn on insufficient balance according to agreed policy.

### Calculation formulas

```text
Account balance(as_of) = opening balance effective by as_of
                       + posted income through as_of
                       - posted expenses through as_of
                       + posted transfers in through as_of
                       - posted transfers out through as_of
Ledger balance(as_of) = sum of all account balances in selected ledger
Period net cash flow = posted period income - posted period expenses
Period closing balance = period opening balance
                       + period net cash flow
                       + opening balances introduced during period
```

For a ledger, same-ledger transfers cancel out. For individual account statements, include net transfers in the closing formula. Opening balances introduced during a reporting period must be explicitly displayed as opening-balance movements, not income. Account opening dates after the as-of date contribute zero. Report opening balance is the balance immediately before the start date. All dates inclusive unless an API explicitly uses an exclusive upper bound.

## 6. History, search and reports

History fields: date, title/category, account, signed amount, type, reference, receipt indicator, status. Sort newest first by transaction date, then creation timestamp, then ID for deterministic pagination. Include transfers in a unified history view, but distinguish them from income/expense. Search title, notes and reference. Filters combine ledger, date range, type, category, account, minimum/maximum amount, status and optional receipt presence. Filter changes reset pagination. Search should be debounced and bounded. Do not retrieve all records to the browser for filtering.

| Report | Contents |
|---|---|
| Monthly summary | Ledger, currency, period, opening balance, new opening-balance movements, income, expense, net cash flow, closing balance. |
| Category breakdown | Income/expense totals by category, expense share, previous-period comparison where data exists. |
| Account statement | Starting/ending balance, chronological entries, transfer direction, running balance. |
| Annual report | Monthly totals, annual net cash flow, year opening/closing balance. |
| CSV export (P0) | Filtered data and clearly identified summary/metadata; exact currency amounts, dates, escaped text. |
| Printable/PDF report (P1) | Clean print layout with ledger name, currency, period, generated time, totals, table and page breaks. |

Example (LKR): opening balance 10,000.00; period income 80,000.00; expenses 35,000.00; net cash flow 45,000.00; closing balance 55,000.00. No new account opening balances in this example.

Reporting must aggregate the entire authorized filtered dataset, not just the visible page. Exclude voids and exclude transfers from income/expense totals. Group by local transaction dates. Never mix ledgers. Include applied filters and generation time in exports. Escape CSV formula-injection characters in user-controlled strings; preserve signed numeric amounts as numeric values. Protect report and export endpoints with the same authorization as history. Do not email reports automatically without an approved feature and recipient controls.

## 7. Authentication and authorization

Use Supabase Auth email/password with controlled invitations and no public registration. First owner provisioned through a trusted administrator. Login includes email/password, visibility toggle, Forgot password, neutral error messages and rate limiting. Use provider-supported recovery links with allowlisted redirects; prevent open redirects and account enumeration. Support secure sign-out, session expiry and reauthentication. Recommend MFA, especially for privileged operations.

- Validate the server-side session on protected pages and every API/server action. Derive actor ID from verified identity, not request JSON.
- Centralize authorization in a server-only data access/service layer. Check membership, role and resource ledger for reads, writes, reports, exports and storage.
- Enable RLS for every exposed financial/profile/membership table; least-privilege grants and policies for each operation. Test both parent and child records and direct database API calls.
- Treat middleware/proxy route checks as a convenience, not the only protection.
- Use supported Supabase SSR cookie/session patterns over HTTPS; set secure attributes as supported, avoid custom insecure token handling. Native clients later require secure platform token storage.
- Cookie-authenticated mutations need CSRF/origin controls; never perform writes with GET. Rate-limit login and expensive operations.
- No public sign-up endpoint or self-assigned roles. Membership and role changes are restricted to trusted provisioning workflows.

## 8. Mobile/PWA and future native app

Use one responsive Next.js codebase first. PWA is installable on supported Android/iOS browsers; installation behavior varies. No automatic App Store/Play Store distribution or full offline financial access is implied.

- `app/manifest.ts`: name, short_name, start_url, scope, standalone display, theme/background color, 192x192 and 512x512 icons including maskable icon.
- HTTPS and service worker. Cache only explicitly allowlisted public static assets/offline notice; network-only for authenticated pages, APIs, auth endpoints, receipts and reports. No private financial records in service-worker Cache Storage or persistent browser storage.
- Provide a visible offline message and prevent false success on offline save. Keep unsaved form input in memory while the screen remains open; do not promise persistence after app closure.
- Use safe-area insets, responsive stacking, sticky bottom navigation, readable 16px form text and at least 44px touch-target design goal.
- Android: install/Add to Home Screen on supported browsers. iOS: Safari share menu > Add to Home Screen when supported. Provide manual instructions; show install prompt only when supported.
- Test Android Chrome and iPhone Safari, browser and standalone modes, keyboard opening, rotation, dark mode, sign-out, session expiry and offline behavior.
- Future native Expo/React Native app can consume versioned API with shared validation/types and bearer-token authentication. Define token refresh, secure storage, API authorization and platform release requirements separately.

## 9. Technical architecture

| Layer | Proposed technology |
|---|---|
| Framework | Next.js App Router, React, TypeScript strict mode |
| Styling | Tailwind CSS v4, supplied `globals.css`, shadcn/ui-compatible components |
| Icons and type | Lucide, Open Sans, Georgia, Menlo |
| Forms | React Hook Form + Zod |
| Charts | Recharts or equivalent with accessible tables |
| API | Next.js Route Handlers `/api/v1`, server-only finance services |
| Data/Auth/Storage | Supabase PostgreSQL, Auth, private Storage |
| Tests | Unit tests (e.g., Vitest), Playwright E2E, database/RLS integration |
| Hosting | Vercel or compatible Next.js host, separate Supabase projects/environments |

Pin compatible package versions at implementation time and commit lockfile. This spec does not claim a specific latest package version. Use Server Components for authorized initial reads; Client Components for interactive forms, charts and filters. Reuse the same validation and business rules in route handlers and any Server Actions. Keep financial aggregation and persistence on the server/database.

```mermaid
flowchart TD
  U[Browser or installed PWA] --> N[Next.js UI and API v1]
  N --> A[Verified session and authorization]
  A --> S[Finance service and validation]
  S --> D[(PostgreSQL with RLS)]
  S --> R[Private receipt storage]
  D --> L[Audit records]
  A --> I[Supabase Auth]
```

Use database transactions or a suitably authorized atomic RPC for financial mutation plus audit. Avoid using service-role credentials for ordinary user requests. Separate development, staging and production; use only synthetic data in non-production.

## 10. Database model and integrity

Use UUID primary keys, foreign keys, constraints, SQL migrations and timestamptz for system timestamps. Calendar posting/opening dates are PostgreSQL DATE. Store all LKR money as exact integer minor units (`bigint`), e.g. 1,250.50 LKR = 125050. Serialize amounts as decimal strings across JSON boundaries to avoid JavaScript precision errors. Signed opening balances may be negative; transaction/transfer amounts must be positive.

### 10.1 Tables

| Table | Fields and constraints |
|---|---|
| `profiles` | `id` UUID PK referencing auth.users, `display_name`, `timezone` (default Asia/Colombo), `language` (en), `theme` (system/light/dark), `created_at`, `updated_at`. Own profile access only. |
| `ledgers` | `id`, `name`, `kind` (personal/parish), `currency` (LKR), `created_at`, `archived_at`. |
| `ledger_members` | `ledger_id`, `user_id`, `role` (owner; assistant/auditor reserved), `created_at`; composite PK `(ledger_id,user_id)`. |
| `accounts` | `id`, `ledger_id`, `name`, `type` (cash/bank/other), `opening_balance_minor`, `opening_date`, `archived_at`, timestamps; unique `(ledger_id,id)`. |
| `categories` | `id`, `ledger_id`, `name`, `kind` (income/expense), `archived_at`, timestamps; unique `(ledger_id,id,kind)`; partial unique normalized active name by ledger/type. |
| `transactions` | `id`, `ledger_id`, `account_id`, `category_id`, `type` (income/expense), `amount_minor`, `transaction_date`, `title`, `notes`, `payment_method`, `reference`, `category_name_snapshot`, `status` (posted/void), `void_reason`, `voided_at`, `voided_by`, `created_by`, `created_at`, `updated_at`, `version`, `client_request_id`. |
| `transfers` | `id`, `ledger_id`, `from_account_id`, `to_account_id`, `amount_minor`, `transfer_date`, `notes`, `status`, void fields, `created_by`, timestamps, `version`, `client_request_id`. |
| `receipts` (P1) | `id`, `ledger_id`, `transaction_id`, `object_path` unique, `filename`, `mime_type`, `size_bytes`, `uploaded_by`, `created_at`; same-ledger FK to transaction. |
| `audit_logs` | `id`, `ledger_id`, `actor_id`, `entity_type`, `entity_id`, `action`, `before_data` JSONB, `after_data` JSONB, `created_at`; append-only to ordinary users. |
| `idempotency_requests` | `ledger_id`, `actor_id`, `request_id`, `operation`, `payload_hash`, `resource_id`, `created_at`; unique key for replay across mutation types. |

P1 optional tables: `budgets` (ledger, category, period, amount_minor); `recurring_templates` (ledger, type, account, category, amount_minor, interval, next date, active); `reminders` (ledger, user, due date, status); `funds` (ledger, name, restriction metadata). Add only after requirements approval; recurring templates propose entries, not silently post expenses unless explicitly approved.

### 10.2 Relational constraints

- Composite FK `(ledger_id, account_id)` references accounts; category composite FK includes type. Transfer account FKs both include ledger ID; from/to must differ.
- Receipt composite FK references `(ledger_id, id)` on transactions. Add unique constraints on referenced composite keys.
- CHECK constraints for amount > 0, allowed kinds/status and valid void metadata; enforce dynamic current date/opening-date/active-state checks in authorized write service or DB routine.
- Index membership by `(user_id,ledger_id)`, transactions by `(ledger_id,transaction_date DESC,created_at DESC,id)`, `(ledger_id,account_id,transaction_date)`, `(ledger_id,category_id,transaction_date)`, and equivalent transfer date/source/destination indexes. Add text search index when query performance warrants.
- Restrict hard deletes of referenced records. Financial write and audit row must commit together. Make idempotency atomic under concurrent requests. Record payload hash and return the committed resource on identical retry.
- Use explicit version increment or equivalent compare-and-swap for edit/void; conflict returns HTTP 409.
- Derive balances from records, not a mutable manually edited balance field. If aggregates are materialized later, reconcile them against authoritative records.

### 10.3 RLS implementation requirements

For every ledger-scoped table, a read requires membership of the authenticated user and the relevant permission; writes require owner role in P0. Apply both `USING` and `WITH CHECK` as appropriate. Membership checks must avoid recursive RLS; if using a security-definer helper, restrict execute grants, set safe search_path, qualify identifiers and review privileges. Block unauthorized direct table updates that could bypass audit/validation by using restricted grants and audited mutation functions, or equivalent enforced database triggers. Test anonymous, owner A, owner B, revoked member and forged ledger ID. Service-role access is limited to controlled operational tasks. This section specifies requirements, not a ready-to-run audited SQL migration.

## 11. API contract

Base path `/api/v1`. All finance endpoints require verified identity, authorized ledger and validated input. `ledgerId` is explicit on collection queries/mutations; for ID routes derive actual ledger from resource and authorize it. Do not trust actor ID supplied by client. Prefer stable machine-readable errors. Return `Cache-Control: private, no-store` for sensitive responses.

| Method and endpoint | Purpose |
|---|---|
| GET `/ledgers` | List authorized ledgers. |
| GET `/summary?ledgerId=&from=&to=` | Totals, as-of balances, charts, recent entries. |
| GET `/transactions?ledgerId=&from=&to=&type=&q=&cursor=` | Paginated unified history; also account/category/status/amount filters. |
| POST `/transactions` | Create income/expense with request ID. |
| GET `/transactions/:id` | Detail and permitted audit metadata. |
| PATCH `/transactions/:id` | Edit with expected version. |
| POST `/transactions/:id/void` | Void with reason and version. |
| POST `/transfers` | Create same-ledger transfer. |
| GET/PATCH `/transfers/:id` | Transfer detail/correction. |
| POST `/transfers/:id/void` | Audited void. |
| GET/POST `/accounts` | List/create account. |
| PATCH `/accounts/:id` | Rename or archive; separately controlled opening correction. |
| GET/POST `/categories` | List/create category. |
| PATCH `/categories/:id` | Rename/archive. |
| GET `/reports?ledgerId=&kind=&from=&to=` | Server-computed report. |
| GET `/exports?ledgerId=&format=csv\|pdf&...` | Authorized filtered CSV; printable PDF for reports (D93). |
| POST `/receipts` | P1 authenticated upload/registration workflow. |
| GET/DELETE `/receipts/:id` | P1 short-lived authorized access or removal per retention rules. |
| GET/PATCH `/profile` | Read/update own preferences. |

Example create request (UUIDs illustrative):

```json
{
  "ledgerId": "11111111-1111-4111-8111-111111111111",
  "accountId": "22222222-2222-4222-8222-222222222222",
  "categoryId": "33333333-3333-4333-8333-333333333333",
  "type": "expense",
  "amountMinor": "850000",
  "transactionDate": "2026-12-15",
  "title": "Electricity bill",
  "notes": "December payment",
  "paymentMethod": "bank_transfer",
  "clientRequestId": "44444444-4444-4444-8444-444444444444"
}
```

Example committed response (HTTP 201):

```json
{
  "data": {
    "id": "55555555-5555-4555-8555-555555555555",
    "type": "expense",
    "amountMinor": "850000",
    "currency": "LKR",
    "transactionDate": "2026-12-15",
    "status": "posted",
    "version": 1
  }
}
```

Example validation response (HTTP 422):

```json
{
  "error": {
    "code": "INVALID_AMOUNT",
    "message": "Enter an amount greater than zero.",
    "fieldErrors": { "amountMinor": "Amount must be positive." }
  }
}
```

Status codes: 200 successful read/update/replay; 201 creation; 400 malformed request; 401 unauthenticated; 403 forbidden (or 404 for inaccessible individual resources to avoid revealing existence); 404 missing; 409 conflict or idempotency mismatch; 422 validation; 429 rate limit; 500 unexpected error. Never reveal raw SQL errors or secrets. Define bounded page size (e.g., 25 default/100 max), stable cursor and `nextCursor` response. Validate dates, IDs, sort keys and export limits. Use an explicit report schema that distinguishes period totals from as-of balances.

## 12. Repository and implementation patterns

> **v1.2:** the short repository tree that was here is superseded by the full, annotated tree in **§19**, which matches the actual repository and shows which implementation part (§20) creates each file. Key differences from v1.1: Next.js 16 uses `src/proxy.ts` (the `middleware` file convention is deprecated and renamed to `proxy`), there is a mobile-only `/more` route for the bottom-nav "More" tab, and the auth callback lives at `src/app/auth/confirm/route.ts`.

Choose the supported Next.js middleware/proxy convention for the installed version. Route handlers, server-side services and database functions are authoritative; shared client validation is for usability only.

Suggested reusable components: `AppSidebar`, `MobileBottomNav`, `LedgerSelector`, `DateRangePicker`, `BalanceCard`, `IncomeExpenseChart`, `CategoryBreakdown`, `TransactionForm`, `TransactionList`, `TransactionFilters`, `AccountSelector`, `CategorySelector`, `ReceiptUploader`, `ConfirmVoidDialog`, `EmptyState`, `ErrorState`, `OfflineBanner`, `ThemeToggle`.

Environment example (placeholders only):

```dotenv
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
NEXT_PUBLIC_APP_URL=http://localhost:3000
# Set server-only operational secrets only if required by an approved workflow.
# SUPABASE_SERVICE_ROLE_KEY=
```

Use the auth/SSR environment key names appropriate to the chosen Supabase SDK. Never commit real `.env.local` or expose service-role secrets via `NEXT_PUBLIC_`. Build/lint/typecheck/test scripts should run in CI; apply reviewed migrations in a controlled deployment step.

## 13. UI/UX and accessibility

The exact supplied CSS is Appendix A. Use semantic tokens (`bg-background`, `text-foreground`, `bg-card`, `text-card-foreground`, `border-border`, `bg-primary`, `ring-ring`, `bg-sidebar`) rather than hardcoded colors. Preserve light/dark theme, chart palette, rounded radius and near-flat shadows. Brand should be calm, professional and uncluttered, not decorative religious imagery or a dense accounting console. Optional branding/logo can be approved later.

- Open Sans body; readable 16px forms, strong headings, tabular financial figures and obvious currency labels. Georgia/Menlo remain available.
- Consistent rounded cards and spacing; border-based separation rather than heavy shadows. Use the supplied 1.3rem radius and 0.25rem spacing base.
- Main action blue; income/expense green/red only with labels and signs. Verify contrast rather than assuming white text on blue passes. Where needed derive accessible component shades or text colors and document changes without silently replacing the source theme.
- Use clear terms such as Add income, Add expense, Balance, History, Reports. Icons supplement text, not replace it.
- WCAG AA design target: contrast 4.5:1 ordinary text, 3:1 large text, visible focus, semantic landmarks, keyboard navigation, descriptive labels, accessible error messages and reduced motion.
- Charts need numeric alternatives and must not rely on color alone. Test screen readers and keyboard focus order. Dialogs restore focus when closed.
- Theme selector System/Light/Dark via `next-themes` or equivalent; class on root element. Avoid initial theme flash and hydration mismatch. Verify font loading and adjust self-referencing Tailwind font/shadow token mappings only if required by the actual compiler; retain original values and document changes.
- Responsive targets: 320–639 phone, 640–1023 tablet, 1024+ desktop as proposed design breakpoints. Test actual content rather than just screen width. Keep bottom nav clear of safe area and on-screen keyboard.

> **v1.2 implementation note:** contrast was measured in Part 1. The supplied light `--primary` gives 2.94:1 with white text, so filled buttons use additive accessible tokens. All deviations, with measured ratios, are listed in `docs/THEME.md` and enforced by `tests/unit/theme-contrast.test.ts`.

## 14. Security, backups and privacy

Financial and donation-related records are sensitive. Collect only necessary information; avoid storing unnecessary donor identity or pastoral details in notes. Do not log passwords, session tokens, receipt contents, full financial payloads or sensitive notes in telemetry.

- HTTPS in production; secure headers/CSP suited to Next.js; XSS prevention and safe rendering of user content. CSRF controls for cookie-authenticated writes.
- Private authenticated pages and API responses must not be publicly cached. Verify CDN, Next.js caching and service worker behavior; clear in-memory state after logout or ledger switch. Use `no-store` where appropriate.
- Least-privilege database grants, RLS, private storage, scoped signed URLs, input validation, rate limits and dependency updates.
- Append-only audit records for create/edit/void/account opening correction/category archive/membership changes; actor ID, entity type/ID, timestamp, before/after values, reason where applicable. Restrict audit access and define retention.
- Daily database backup target; confirm provider plan supports required schedule/retention. Include separate receipt-object backup strategy because database backups alone may not restore files. Document restore, verify backup integrity and conduct restore drills in an isolated environment. Proposed targets RPO 24h and RTO 24h, subject to approval and actual testing.
- Document incident response, account revocation and restore procedures; ensure revoked users cannot continue accessing new signed URLs. Existing signed URLs expire according to configured TTL.
- Define owner-approved retention and removal policy, especially for receipts and audit records; do not assume a legal retention period.

## 15. Validation and business rules

| Rule | Expected behavior |
|---|---|
| Amount | Exact decimal input, positive, at most 2 decimals, reasonable configured upper bound; reject NaN, infinity, scientific notation or unsafe overflow. Convert via string arithmetic, not floating-point multiplication. |
| Date | Valid YYYY-MM-DD local date; no future posted entries; account opening constraints. |
| Identity | Verified session, role and membership for all operations. |
| Ledger consistency | Account, category, transaction, transfer and receipt belong to the same authorized ledger. |
| Category type | Income uses income category, expense uses expense category. |
| Archive | No new records using archived objects; historical reports remain intact. Existing record corrections may retain original archived reference if unchanged, according to audited policy. |
| Transfer | Distinct accounts; same ledger; no income/expense inflation. |
| Void | Reason required; audit; posted record excluded from financial totals; no physical deletion. |
| Idempotency | Identical retry creates one record, mismatch rejected. |
| Concurrency | Stale edit/void returns conflict; user can reload and retry intentionally. |
| Reports | Exact minor-unit aggregation; dates/filters applied server-side; include opening movements separately. |

Proposed currency display: `LKR 1,250.50`; negative `-LKR 1,250.50`. In transaction lists use plus/minus for income/expense and a transfer label. Do not round away cents. Locale formatting can use Intl with safe exact-money conversion and tested bounds. All time-based default dates use Asia/Colombo, independent of server UTC.

## 16. Testing and acceptance criteria

| Test | Expected result |
|---|---|
| Login with valid invitation credentials | Owner reaches dashboard; correct authorized ledger list. |
| Unauthenticated direct page/API | Login redirect for page; 401 for API. |
| Forged ledger ID or another owner's record | No read/write/export/receipt access, even through direct database client. |
| Password reset | Approved redirect, valid token required, clear success/error. |
| Add income 80,000 and expense 35,000, opening 10,000 | Closing balance 55,000; net flow 45,000. |
| New account opens mid-month at 5,000 | Closing includes 5,000 opening movement, not income. |
| Transfer 5,000 between cash and bank | Source decreases, destination increases, ledger cash flow unchanged. |
| Void expense | Expense excluded; balance recalculated; audit preserved. |
| Duplicate submission or network retry | Exactly one transaction; original result returned. |
| Stale edit | Conflict; no silent overwrite. |
| Invalid decimal, future date, wrong category/ledger | Rejected on server and database where applicable. |
| Archived account/category | Not available for new entries; old reports remain correct. |
| Search and combined filters | Accurate result set and stable pagination; report includes all matches. |
| CSV with text beginning `=`, `+`, `-`, `@` | User-controlled text neutralized against formula execution. |
| Receipt access (P1) | Private, scoped, short-lived, MIME/size checked. |
| Phone 320px, tablet, desktop | No ordinary horizontal overflow, accessible forms/nav. |
| Light/dark/keyboard/screen reader | Readable contrast, focus, labels, chart alternatives. |
| Offline and sign-out | No private cached pages/records; no false save success. |
| Backup restore | Records, membership and receipt files verified in isolated restore drill. |

Unit tests: minor-unit parsing, report/date boundaries, leap days, opening dates, balances, transfer cancellation, status filtering, CSV escaping and validation. Integration tests: actual PostgreSQL constraints, atomic audit, idempotency concurrency, RLS, storage policies. E2E: invited owner login, create/edit/void, search, export, mobile viewport, theme, expired session and recovery. Use synthetic financial data. Release requires documented test results, not just screenshots or a successful build.

## 17. Delivery roadmap and deployment

| Phase | Deliverables / exit gate |
|---|---|
| 1 — foundation | Initialize Next.js/TypeScript/Tailwind, integrate exact theme, create environments/migrations, seed synthetic data, auth and RLS tests. |
| 2 — core ledger | Provision owner, protected routes, account/category/ledger setup, transaction and transfer workflows, audit/idempotency. |
| 3 — dashboard/reports | Summary cards, charts, searchable history, monthly/annual/account reports and CSV. Reconcile sample data. |
| 4 — mobile/hardening | Responsive verification, PWA installation/offline notice, accessibility, rate limits, privacy/cache tests, backup/restore drill. |
| 5 — enhancement | Receipt capture, print reports, recurring templates, reminders, budgets, localization and approved fund tracking. |
| 6 — future native | Only after approval: Expo client, mobile token/session design, device/store testing, API compatibility. |

> **v1.2:** phases 1–4 above (the P0 MVP) are broken down into the ten smaller, independently verifiable implementation parts in **§20**. Phases 5–6 remain post-MVP.

Deployment procedure: provision dev/staging/prod services; configure auth redirect allowlist and domains; apply reviewed migrations and RLS policies; configure storage; inject secrets; run CI and staging smoke tests; establish backups; deploy HTTPS; invite owner; verify actual-device workflow; document support/rollback. Database rollback must be planned for migrations; avoid destructive down migrations against real financial data. Never seed real passwords or demo records into production.

Definition of done: Father can independently record and find income/expenses, distinguish personal and parish balances, retrieve a trustworthy report and use the web application on a phone without exposing private financial data. PWA install must be verified before claiming installable support. Final acceptance also requires a documented backup/restore procedure and owner approval.

## 18. Open decisions and references

Confirm before production launch: actual product name and logo; preferred interface language (English/Sinhala); exact ledger ownership and parish reporting rules; initial categories/accounts/opening balances; permission to retain receipts; restricted funds and cross-ledger handling; negative-balance policy; backup retention and budget; hosting and domain; native app vs PWA-only long-term plan. Proposed max lengths, file limits and release priorities may be adjusted after owner feedback. No live credentials or real financial data were supplied.

Reference links carried forward from the original PDF (verify current documentation during implementation):

- [Next.js App Router](https://nextjs.org/docs/app)
- [Next.js authentication](https://nextjs.org/docs/app/guides/authentication)
- [Next.js PWA](https://nextjs.org/docs/app/guides/progressive-web-apps)
- [Next.js backend for frontend](https://nextjs.org/docs/app/guides/backend-for-frontend)
- [Supabase Next.js quickstart](https://supabase.com/docs/guides/getting-started/quickstarts/nextjs)
- [Supabase server-side authentication](https://supabase.com/docs/guides/auth/server-side)
- [Supabase storage access control](https://supabase.com/docs/guides/storage/security/access-control)
- [Tailwind CSS](https://tailwindcss.com/docs)

## 19. Folder structure (full, annotated)

The repository root is the project folder (`expencess_management/`, package name `clergy-ledger`). Every planned file is listed with the implementation part (§20) that creates it. `✅` marks files that exist now (end of Part 1). Unmarked entries are planned. Later parts may add small helper files, but they keep this layout.

### 19.1 Tree

```text
clergy-ledger/                          (repo root)
├── AGENTS.md                           ✅ Next.js agent rules (regenerated by `next dev`)
├── README.md                           ✅ P1  setup, scripts, structure, part status
├── package.json / package-lock.json    ✅ P1  exact-pinned dependencies, scripts
├── next.config.ts                      ✅ P10 Cache Components, useOffline, CSP/HSTS/security headers, sw.js headers
├── tsconfig.json                       ✅ P1  strict, noUncheckedIndexedAccess, @/* -> src/*
├── eslint.config.mjs                   ✅ P1  next core-web-vitals + typescript
├── vitest.config.mts                   ✅ P1  unit test runner (tests/unit)
├── playwright.config.ts                ✅ P10 E2E runner: production build + throwaway PostgreSQL, installed Chrome
├── .env.example                        ✅ P1  placeholders only (real values in .env.local, git-ignored)
├── .gitignore                          ✅ P1
│
├── docs/
│   ├── SPECIFICATION.md                ✅ P1  this document
│   ├── THEME.md                        ✅ P1  contrast measurements and documented token additions
│   ├── DECISIONS.md                    ✅ P1  assumptions and open-decision log
│   └── runbooks/
│       ├── owner-provisioning.md       ✅ P4  invite, reissue, disable, audit check
│       ├── deployment.md               ✅ P10 environments, settings, release, smoke test, rollback, launch checklist
│       └── backup-restore.md           ✅ P10 Neon restore window + encrypted daily backup, drill log, incident steps
│       ├── deployment.md                  P10 environments, migrations, smoke tests, rollback
│       └── backup-restore.md              P10 backup schedule, restore drill, receipt objects
│
├── public/
│   ├── icons/                          ✅ P10 icon-192.png, icon-512.png, icon-maskable-512.png (generated)
│   ├── offline.html                    ✅ P10 self-contained offline page (no private data)
│   └── sw.js                           ✅ P10 service worker: static allowlist + offline page only; never caches pages/APIs
│
├── scripts/
│   ├── db/                                owner-side tooling; never imported by src/
│   │   ├── pglite.mjs                  ✅ P2  in-process PostgreSQL 18.7: createMigratedDatabase()
│   │   ├── connect.mjs                 ✅ P3  owner connection from DATABASE_OWNER_URL (.env.local)
│   │   ├── migrate.mjs                 ✅ P3  db:migrate / db:status / db:seed (checksums, advisory lock)
│   │   ├── verify.mjs                  ✅ P3  db:verify: security + auth checks on Neon, always rolled back
│   │   ├── app-login.mjs               ✅ P4  db:app-login: create/rotate clergy_app_login, write DATABASE_URL
│   │   ├── invite.mjs                  ✅ P4  db:invite: invite user (+ ledgers) / reissue, prints one-time link
│   │   ├── local-server.mjs            ✅ P4  db:local: in-process PostgreSQL on :55432 with seed + dev login
│   │   ├── embedded.mjs                ✅ P3  real multi-connection PostgreSQL 18.7 for concurrency tests
│   │   ├── env-file.mjs                ✅ P4  edits .env.local without printing secrets
│   │   ├── generate-types.mjs          ✅ P2  writes src/types/database.ts (`npm run db:types`)
│   │   ├── backup.mjs                  ✅ P10 db:backup: consistent snapshot, checksums, balances; AES-256-GCM
│   │   ├── restore-drill.mjs           ✅ P10 db:restore-drill: restore into throwaway PostgreSQL 18.7 and prove it
│   │   └── restore.mjs                 ✅ P10 db:restore: guarded real restore into a NEW empty database
│   └── pwa/generate-icons.mjs          ✅ P10 icons from one SVG master (headless Chrome)
│
├── db/
│   ├── migrations/                        <14-digit UTC timestamp>_<name>.sql, filename order
│   │   ├── 20261215000001_foundation.sql     ✅ P2  private schema; updated_at, ledger-immutability
│   │   │                                            and append-only audit trigger functions
│   │   ├── 20261215000002_core_tables.sql    ✅ P2  app_users (invite allowlist), profiles, ledgers,
│   │   │                                            ledger_members, accounts, categories
│   │   ├── 20261215000003_money_tables.sql   ✅ P2  transactions, transfers, audit_logs, idempotency_requests
│   │   ├── 20261215000004_indexes.sql        ✅ P2  membership, history, account/category/date, FK indexes
│   │   ├── 20261215000005_access_control.sql ✅ P3  clergy_app role, identity helpers, grants, RLS policies
│   │   ├── 20261215000006_write_api.sql      ✅ P3  api.* audited writes (15 functions), idempotency, versions
│   │   ├── 20261215000007_provisioning.sql   ✅ P3  owner-only invite/disable, create ledger, grant/revoke
│   │   ├── 20261216000001_credentials_auth.sql ✅ P4  pgcrypto bcrypt passwords, invite/reset tokens,
│   │   │                                            throttling, session_version, auth api.*, invite_user
│   │   ├── 20261216000002_account_balances.sql ✅ P6  api.account_balances(ledger): current balances (overdraft warning)
│   │   ├── 20261216000003_ledger_balances.sql ✅ P7  api.ledger_balances(ledger, as_of): balances + total on a date
│   │   ├── 20261216000004_ledger_summary.sql ✅ P8  api.ledger_summary(ledger, from, to): dashboard period summary
│   │   ├── 20261216000005_account_statement.sql ✅ P9  api.account_statement(account, from, to): lines + running balance
│   │   └── 20261216000006_rate_limits.sql ✅ P10 api.consume_rate_limit: per-user fixed window (429)
│   └── seed.sql                        ✅ P2  synthetic dev data reproducing the §6 and §16 examples
│
├── src/
│   ├── proxy.ts                        ✅ P10 cookie-presence redirects; /api/* 401 JSON; public PWA files (convenience, not security)
│   │
│   ├── app/
│   │   ├── layout.tsx                  ✅ P10 root: Open Sans, metadata/viewport (+ apple web app), theme script, PwaClient
│   │   ├── globals.css                 ✅ P1  Appendix A verbatim + documented accessibility additions
│   │   ├── page.tsx                    ✅ P1  "/" fallback redirect (proxy routes it by session)
│   │   ├── not-found.tsx               ✅ P1
│   │   ├── global-error.tsx            ✅ P1
│   │   ├── icon.svg, apple-icon.png    ✅ P10 favicon + iOS home-screen icon (file conventions)
│   │   ├── manifest.ts                 ✅ P10 PWA manifest (standalone, start /dashboard, any + maskable icons)
│   │   ├── api/auth/[...nextauth]/route.ts ✅ P4  Auth.js endpoints (CSRF, credentials callback, sign-out)
│   │   │
│   │   ├── (auth)/                     ✅ P4  signed-out screens, centred layout
│   │   │   ├── layout.tsx              ✅ P4
│   │   │   ├── actions.ts              ✅ P4  login, forgot-password (neutral), set password from token
│   │   │   ├── token-page.tsx          ✅ P4  shared invite/reset token check + form
│   │   │   ├── login/page.tsx, login-form.tsx                      ✅ P4
│   │   │   ├── forgot-password/page.tsx, forgot-password-form.tsx  ✅ P4
│   │   │   ├── reset-password/page.tsx ✅ P4
│   │   │   └── accept-invite/page.tsx  ✅ P4
│   │   │
│   │   ├── (protected)/
│   │   │   ├── layout.tsx              ✅ P4  AppShell; all content behind verified session; account menu
│   │   │   ├── account-actions.ts      ✅ P4  sign out, sign out everywhere, display name, change password
│   │   │   ├── loading.tsx             ✅ P1  skeleton
│   │   │   ├── error.tsx               ✅ P1  safe error state with retry()
│   │   │   ├── dashboard/page.tsx      ✅ P8  greeting, period presets/custom, balance, metrics → History, charts, recent, balances
│   │   │   ├── transactions/
│   │   │   │   ├── page.tsx            ✅ P8  unified history: search, filters, chips, totals, table/day cards, load more
│   │   │   │   ├── history-actions.ts  ✅ P8  load more (cursor) Server Action
│   │   │   │   ├── actions.ts          ✅ P6  create (save / save & add another), update, void
│   │   │   │   ├── new/page.tsx        ✅ P6  income/expense form (type switch, ?type=)
│   │   │   │   └── [id]/
│   │   │   │       ├── page.tsx        ✅ P6  details, change history, Edit, Void (404 if missing/not allowed)
│   │   │   │       └── edit/page.tsx   ✅ P6  edit with expected version; conflict -> reload
│   │   │   ├── transfers/
│   │   │   │   ├── actions.ts          ✅ P7  create, correct, void (same rules as entries)
│   │   │   │   ├── new/page.tsx        ✅ P7  transfer form (?from= preselects the source account)
│   │   │   │   └── [id]/
│   │   │   │       ├── page.tsx        ✅ P7  details, change history, Edit, Void (404 if missing/not allowed)
│   │   │   │       └── edit/page.tsx   ✅ P7  audited correction with expected version
│   │   │   ├── setup-actions.ts        ✅ P5  Server Actions: ledger switch, account/category writes (+ opening correction, P7)
│   │   │   ├── accounts/page.tsx, accounts-manager.tsx     ✅ P7  balances (as of a date), ledger total, transfer shortcut,
│   │   │   │                                                  add, edit, opening correction, archive, restore
│   │   │   ├── categories/page.tsx, categories-manager.tsx ✅ P5  tabs, search, usage, add, rename, archive, restore
│   │   │   ├── reports/page.tsx        ✅ P9  monthly summary, categories (vs previous), account statement, annual; CSV
│   │   │   ├── settings/page.tsx, account-forms.tsx ✅ P4  name, password, sign out (all devices), theme
│   │   │   └── more/page.tsx           ✅ P4  mobile "More" tab incl. Sign out
│   │   │
│   │   └── api/v1/                        all: verified session, authorization, no-store
│   │       ├── profile/route.ts           P5  GET/PATCH own profile (P4 uses server actions)
│   │       ├── ledgers/route.ts        ✅ P5  GET authorized ledgers
│   │       ├── accounts/route.ts       ✅ P5  GET ?ledgerId= / POST (idempotent; 201 new, 200 replay)
│   │       ├── accounts/[id]/route.ts  ✅ P7  PATCH {action: update|archive|unarchive|correct_opening}
│   │       ├── categories/route.ts     ✅ P5  GET ?ledgerId=&kind= (usage counts) / POST
│   │       ├── categories/[id]/route.ts ✅ P5  PATCH {action: rename|archive|unarchive}
│   │       ├── transactions/route.ts   ✅ P8  GET unified history (filters, cursor, totals) / POST create (P6)
│   │       ├── transactions/[id]/route.ts ✅ P6  GET (with audit) / PATCH (expected version)
│   │       ├── transactions/[id]/void/route.ts ✅ P6  POST {version, reason}
│   │       ├── transfers/route.ts      ✅ P7  POST (idempotent; 201 new, 200 replay, 409 mismatch)
│   │       ├── transfers/[id]/route.ts ✅ P7  GET (with audit) / PATCH (expected version)
│   │       ├── transfers/[id]/void/route.ts ✅ P7  POST {version, reason}
│   │       ├── balances/route.ts       ✅ P7  GET ?ledgerId=&asOf= account balances + ledger total
│   │       ├── summary/route.ts        ✅ P8  GET dashboard data (summary, balances, recent five)
│   │       ├── reports/route.ts        ✅ P9  GET monthly|category|account|annual (period totals vs as-of balances)
│   │       └── exports/route.ts        ✅ P9  GET CSV: whole filtered history or any report (≤ 20,000 rows)
│   │
│   ├── components/
│   │   ├── ui/                            shadcn-compatible primitives on semantic tokens
│   │   │   ├── button.tsx              ✅ P1  cva variants, 44px default, buttonVariants for links
│   │   │   ├── card.tsx                ✅ P1
│   │   │   ├── input.tsx               ✅ P1
│   │   │   ├── label.tsx               ✅ P1
│   │   │   ├── badge.tsx               ✅ P1
│   │   │   ├── alert.tsx               ✅ P1
│   │   │   ├── skeleton.tsx            ✅ P1
│   │   │   ├── dialog.tsx              ✅ P5  native <dialog>: focus trap, Esc, focus restore
│   │   │   ├── select.tsx              ✅ P5  native select (phone picker)
│   │   │   ├── segmented-links.tsx     ✅ P5  link-based tabs (Income/Expense), aria-current
│   │   │   ├── auto-submit-select.tsx  ✅ P9  select that submits its GET form on change
│   │   │   ├── textarea.tsx            ✅ P6
│   │   │   └── table.tsx                  P8
│   │   ├── layout/
│   │   │   ├── app-shell.tsx           ✅ P1  sidebar + top bar + main + bottom nav, skip link
│   │   │   ├── app-sidebar.tsx         ✅ P1  desktop, collapsible
│   │   │   ├── mobile-bottom-nav.tsx   ✅ P1  Home / History / Reports / More, safe-area aware
│   │   │   ├── nav-links.tsx           ✅ P1  presentational link lists
│   │   │   ├── active-nav.tsx          ✅ P1  client active-state (usePathname, inside Suspense)
│   │   │   ├── top-bar.tsx             ✅ P4  theme toggle + account slot; ledger/date slots later
│   │   │   ├── page-header.tsx         ✅ P1
│   │   │   ├── brand.tsx               ✅ P1
│   │   │   ├── theme-toggle.tsx        ✅ P1  ThemeToggle (compact) + ThemeSelector (radios)
│   │   │   ├── sidebar-collapse-button.tsx ✅ P1
│   │   │   ├── user-menu.tsx           ✅ P4  account menu: name, email, Settings, Sign out (Esc/outside close)
│   │   │   ├── ledger-selector.tsx     ✅ P5  Personal/Parish switch (inline desktop, own row on phones)
│   │   │   ├── date-range-picker.tsx      P8
│   │   │   └── sign-out-form.tsx       ✅ P10 sign out, then a full page load (clears in-memory pages)
│   │   ├── pwa/
│   │   │   ├── pwa-client.tsx          ✅ P10 registers sw.js; offline banner (next/offline useOffline)
│   │   │   └── install-card.tsx        ✅ P10 install button where supported + Android/iPhone steps
│   │   ├── feedback/
│   │   │   ├── empty-state.tsx         ✅ P1
│   │   │   ├── error-state.tsx         ✅ P1
│   │   │   ├── permission-denied.tsx   ✅ P1
│   │   │   ├── page-skeleton.tsx       ✅ P1
│   │   │   └── planned-feature.tsx     ✅ P1  temporary "coming in Part N" notice (removed as parts land)
│   │   ├── finance/
│   │   │   ├── money.tsx               ✅ P1  exact LKR display, tabular figures
│   │   │   ├── transaction-form.tsx    ✅ P6  entry form: request id, overdraft warning, unsaved guard
│   │   │   ├── transaction-row.tsx     ✅ P6  list row: signed amount, void badge
│   │   │   ├── void-entry-button.tsx   ✅ P6  confirm dialog with required reason (entry or transfer, P7)
│   │   │   ├── quick-add-buttons.tsx   ✅ P7  Add income / Add expense / Transfer
│   │   │   ├── transfer-form.tsx       ✅ P7  from/to with balances, swap, overdraft warning, date bounds
│   │   │   ├── activity-row.tsx        ✅ P7  history row: entry or transfer ("From → To", unsigned, labelled)
│   │   │   ├── audit-trail.tsx         ✅ P7  shared change history (entries and transfers)
│   │   │   ├── history-list.tsx        ✅ P8  table (desktop) / day-grouped cards (phone), load more
│   │   │   ├── history-filters.tsx     ✅ P8  URL filters (debounced search), chips, clear all
│   │   │   └── period-picker.tsx       ✅ P9  presets + custom range (dashboard and reports)
│   │   ├── forms/
│   │   │   ├── password-input.tsx      ✅ P4  show/hide toggle
│   │   │   ├── submit-button.tsx       ✅ P4  disabled while pending (no double submit)
│   │   │   ├── form-message.tsx        ✅ P4  role=alert/status messages, field errors
│   │   │   ├── auth-card.tsx           ✅ P4
│   │   │   ├── set-password-form.tsx   ✅ P4  invite/reset password form
│   │   │   ├── amount-input.tsx        ✅ P5  decimal keyboard, exact parsing on blur, LKR prefix
│   │   │   └── transfer-form.tsx          P7
│   │   └── charts/                     validated colour-blind-safe series tokens (--chart-income/-expense)
│   │       ├── trend-chart.tsx         ✅ P8  income vs expenses columns, hover/focus readout, table view
│   │       └── category-bars.tsx       ✅ P8  ranked expense bars (top 6 + Other) linking to History
│   │
│   ├── lib/
│   │   ├── utils.ts                    ✅ P1  cn()
│   │   ├── config/
│   │   │   ├── app.ts                  ✅ P1  name, LKR, Asia/Colombo, storage keys
│   │   │   └── navigation.ts           ✅ P1  nav model + active-route logic
│   │   ├── money/index.ts              ✅ P1  bigint minor units: parse, format, JSON boundary
│   │   ├── dates/index.ts              ✅ P1  local dates, Colombo "today", presets, boundaries
│   │   ├── theme/
│   │   │   ├── preferences.ts          ✅ P1  theme/sidebar types + pre-paint script
│   │   │   └── use-preferences.ts      ✅ P1  client hooks (useSyncExternalStore)
│   │   ├── db/
│   │   │   ├── client.ts               ✅ P4  pg pool for DATABASE_URL (TLS verify, idle-error handler)
│   │   │   ├── transaction.ts          ✅ P4  withDb(identity): role clergy_app + user/session version
│   │   │   └── errors.ts               ✅ P4  CL*/23xxx SQLSTATE -> HTTP status, field, safe message
│   │   ├── auth/
│   │   │   ├── auth.ts                 ✅ P4  Auth.js config (Credentials -> api.authenticate)
│   │   │   ├── session.ts              ✅ P4  getCurrentUser() (DB-verified), requireUser()
│   │   │   ├── redirects.ts            ✅ P4  safeRedirectPath (open-redirect protection)
│   │   │   ├── client-key.ts           ✅ P4  client key for throttling
│   │   │   └── password-policy.ts      ✅ P4  mirror of the database password rules
│   │   ├── mail/index.ts               ✅ P4  reset email (Resend if configured; dev console)
│   │   ├── hooks/use-unsaved-changes.ts ✅ P6  confirm before leaving a dirty form (links + reload)
│   │   ├── hooks/use-field.ts          ✅ P7  controlled field: keeps input when an action returns an error
│   │   ├── auth/identity.ts            ✅ P5  framework-free CurrentUser + identityOf (services depend on this)
│   │   ├── api/
│   │   │   ├── handler.ts              ✅ P5  apiRoute(): session 401, same-origin 403, error mapping, parseBody
│   │   │   ├── respond.ts              ✅ P5  JSON with Cache-Control: private, no-store; bigint -> string
│   │   │   └── guard.ts                ✅ P5  isSameOrigin (CSRF), JSON body size/content-type limits
│   │   ├── validation/                    zod schemas shared by forms and API
│   │   │   ├── common.ts               ✅ P5  uuid, version, name, localDate, moneyText, minorString, flag
│   │   │   ├── setup.ts                ✅ P5  ledger/account/category schemas (form + API shapes)
│   │   │   ├── transactions.ts         ✅ P6  entry form/API schemas (optional details nullish)
│   │   │   ├── transfers.ts            ✅ P7  transfer + opening-correction schemas (distinct accounts)
│   │   │   ├── history.ts              ✅ P8  history filters (page + API), lenient link parsing, opaque cursor
│   │   │   └── reports.ts              ✅ P9  report/export query (kind, period or year, account)
│   │   ├── finance/                       server-only services (authorize → validate → DB)
│   │   │   ├── setup.ts                ✅ P5  ledgers, accounts, categories (reads via RLS, writes via api.*)
│   │   │   ├── ledger-context.ts       ✅ P5  active ledger per request (cookie, re-checked every time)
│   │   │   ├── mappers.ts              ✅ P5  row/jsonb -> domain (bigint money, exact dates)
│   │   │   ├── transactions.ts         ✅ P6  entries: form data (balances, recent), read, detail+audit, create/update/void
│   │   │   ├── audit.ts                ✅ P6  readable change lines for the audit trail
│   │   │   ├── transfers.ts            ✅ P7  transfers: form data, detail+audit, create/update/void
│   │   │   ├── balances.ts             ✅ P7  ledger balances as of a date (SQL), audited opening correction
│   │   │   ├── balance-engine.ts       ✅ P7  pure §5 formulas (account, ledger, period summary); SQL is checked against it
│   │   │   ├── activity.ts             ✅ P7  newest entries and transfers merged
│   │   │   ├── history.ts              ✅ P8  filtered union + keyset cursor (date, created_at, id), totals
│   │   │   ├── history-query.ts        ✅ P8  canonical filter query string (server + client)
│   │   │   ├── summary.ts              ✅ P8  period summary (api.ledger_summary)
│   │   │   ├── period.ts               ✅ P8  presets/custom period, Colombo greeting, axis ticks, Other fold, previous period (P9)
│   │   │   ├── reports.ts              ✅ P9  monthly, category (+ previous period), statement, annual; dispatcher
│   │   │   └── exports.ts              ✅ P9  CSV builders: history (whole filtered set) and every report
│   │   ├── export/csv.ts               ✅ P9  RFC 4180 CSV, BOM, exact amounts, formula-injection neutralization
│   │   └── api/rate-limit.ts           ✅ P10 per-user limits (exports, reports, summary, history) via the database
│   │
│   └── types/
│       ├── database.ts                 ✅ P2  GENERATED from migrations (do not edit; drift-tested)
│       ├── next-auth.d.ts              ✅ P4  session/JWT fields (user id, session version)
│       └── domain.ts                   ✅ P7  Ledger, Account, Category, Transaction, Transfer, Activity, balances (bigint)
│
└── tests/
    ├── unit/                           ✅ P1  Vitest
    │   ├── money.test.ts               ✅ P1
    │   ├── dates.test.ts               ✅ P1
    │   ├── navigation.test.ts          ✅ P1
    │   ├── theme-contrast.test.ts      ✅ P1  WCAG ratios read from globals.css
    │   ├── auth-helpers.test.ts        ✅ P4  open redirects, client key, password policy, error mapping
    │   ├── validation-api.test.ts      ✅ P5  setup schemas, API responses, origin and body guards
    │   ├── transactions.test.ts        ✅ P6  entry schemas, change descriptions
    │   ├── balance-engine.test.ts      ✅ P7  §5/§16 formulas: transfers, mid-period openings, voids, overdrafts
    │   ├── transfers.test.ts           ✅ P7  transfer/void/opening schemas, transfer change descriptions
    │   ├── period.test.ts              ✅ P8  periods, greeting (Colombo hour), ticks, axis labels, Other fold
    │   ├── history.test.ts             ✅ P8  filter parsing, lenient links, API query, cursor
    │   ├── csv.test.ts                 ✅ P9  neutralization, quoting, exact amounts, BOM/CRLF, file names
    │   └── reports.test.ts             ✅ P9  report query validation
    ├── integration/
    │   └── db/                         ✅ P2  PGlite (PostgreSQL 18.7)
    │       ├── helpers.ts              ✅ P2  rollback-isolated assertions, SQLSTATE codes
    │       ├── actors.ts               ✅ P3  act as clergy_app + user id / as owner; shared fixture
    │       ├── schema.test.ts          ✅ P2  tables, RLS on, indexes, every CHECK/FK/unique rule
    │       ├── seed.test.ts            ✅ P2  §6 and §16 reconciliation with the §5 formulas
    │       ├── security.test.ts        ✅ P3  grants, no user, owner A/B, forged ids, disabled, revoked
    │       ├── write-api.test.ts       ✅ P3  idempotency, versions, dates, archive, void, audit, provisioning
    │       ├── auth.test.ts            ✅ P4  invites, bcrypt sign-in, throttling, reset, session versions
    │       └── types.test.ts           ✅ P2  src/types/database.ts is current
    │   └── postgres/                   ✅ P3  real PostgreSQL 18.7 server (embedded-postgres)
    │       ├── concurrency.test.ts     ✅ P3  racing idempotent creates, version conflicts, locks, throttling
    │       ├── setup-services.test.ts  ✅ P5  ledger/account/category services via a real app login
    │       ├── transactions.test.ts    ✅ P6  entry services via a real app login
    │       ├── transfers.test.ts       ✅ P7  transfers, balances, opening correction + SQL-vs-TS property test
    │       ├── history.test.ts         ✅ P8  seed reconciliation, summary = TS engine, pagination, filters, search
    │       └── reports.test.ts         ✅ P9  every report on the seed, statements = TS engine, totals = records, CSV
    └── e2e/                            ✅ P10 Playwright (24): auth, records, mobile, tablet, PWA/security, a11y (axe)
```

### 19.2 Layering rules

| Layer | Folder | May import | Rule |
|---|---|---|---|
| Routes and pages | `src/app` | everything | Pages are thin: they call `lib/finance` services and render components. |
| API handlers | `src/app/api/v1` | `lib/api`, `lib/finance`, `lib/validation` | Never touch the DB directly; always go through a service. |
| Services | `src/lib/finance` | `lib/supabase/server`, `lib/authz`, `lib/validation`, `lib/money`, `lib/dates` | `import "server-only"`. Authorize, then validate, then call the DB/RPC. |
| Pure utilities | `src/lib/money`, `src/lib/dates`, `src/lib/config` | nothing app-specific | No I/O; fully unit-tested; safe on server and client. |
| Components | `src/components` | `lib/*` pure utilities, `components/ui` | No database access; receive data as props. |
| Database | `supabase/` | — | The final authority: constraints, RLS, audited functions. |
| Database tooling | `scripts/db` | `db/` files | Owner-side only (migrations, provisioning, verification). Never imported by `src/`. |

## 20. Implementation plan: 10 parts

The P0 MVP (§17 phases 1–4) is split into ten parts. Each part is small enough to build, review and verify on its own, and leaves the app building, linting and passing tests. Parts are sequential: each depends on the parts before it unless noted. P1/P2 features (receipts, print, PWA install prompts beyond the basics, budgets and so on) come after Part 10.

### 20.1 Overview

| Part | Name | Main outcome | Depends on |
|---|---|---|---|
| 1 | Foundation, design system and app shell | Project structure, theme, exact money/date utilities, responsive shell | — |
| 2 | Database schema and migrations | All P0 tables, constraints and indexes; synthetic seed | 1 |
| 3 | Database security and audited writes | `clergy_app` role, RLS, grants, audited `api.*` functions, idempotency, provisioning; applied to Neon | 2 |
| 4 | Authentication and protected routing | Auth.js invite-only login, DB-side passwords, invite/reset, verified sessions, `clergy_app` connection, proxy, settings, sign out | 3 |
| 5 | API foundation, ledgers, accounts and categories | `/api/v1` conventions, ledger selector, account and category management | 4 |
| 6 | Income and expense transactions | Create/edit/void, details, audit trail, duplicate-safe save | 5 |
| 7 | Transfers and the balance engine | Same-ledger transfers; account/ledger balances per §5 formulas | 6 |
| 8 | Dashboard, history and search | Real dashboard aggregates and charts; history with filters and cursor pagination | 7 |
| 9 | Reports and CSV export | Monthly, category, account statement and annual reports; secure CSV | 8 |
| 10 | Mobile/PWA, hardening, testing and launch | Manifest/service worker/offline, CSP, rate limits, E2E, runbooks, deployment | 9 |

### 20.2 Status

| Part | Status | Verified |
|---|---|---|
| 1 | **Complete** (2026-12-15) | typecheck ✔, lint ✔, 138 unit tests ✔, production build ✔ (11 static routes), HTTP smoke test ✔, device-emulated screenshots ✔ — details in §20.3 Part 1 "Verification record" |
| 2 | **Complete** (2026-12-15; adapted to Neon in v1.4) | Schema, constraints, indexes, seed. Details in §20.3 Part 2. |
| 3 | **Complete, no open items** (2026-12-15; concurrency closed 2026-12-16) | 7 migrations applied to Neon (PostgreSQL 18.7); `db:verify` on Neon (rolled back); security, write-API and true-concurrency tests (real PostgreSQL 18.7) all pass. Details in §20.3 Part 3. |
| 4 | **Complete** (2026-12-16) | Migration 8 applied to Neon; `db:verify` 14/14 on Neon; app login verified non-bypassing; browser E2E 15/15 (local PostgreSQL 18.7); 335 tests ✔ (177 unit + 158 database); typecheck ✔, lint ✔, build ✔. Details in §20.3 Part 4. |
| 5 | **Complete** (2026-12-16) | Services verified on real PostgreSQL 18.7 through a real app login (9/9); browser E2E 13/13 (+ Part 4 regression 15/15); 364 tests ✔; typecheck ✔, lint ✔, build ✔. No new migration. Details in §20.3 Part 5. |
| 6 | **Complete** (2026-12-16) | Migration 9 applied to Neon (`db:verify` 14/14); services on real PostgreSQL 18.7 (9/9); browser E2E 14/14 (+ regressions 15/15, 13/13); 382 tests ✔; typecheck ✔, lint ✔, build ✔. Details in §20.3 Part 6. |
| 7 | **Complete** (2026-12-16) | Migration 10 applied to Neon (`db:verify` 14/14; Neon balances match the seed); services on real PostgreSQL 18.7 (14/14, incl. a 20-ledger property test SQL = TypeScript); browser E2E 15/15 (+ regressions 15/15, 13/13, 14/14); 413 tests ✔; typecheck ✔, lint ✔, build ✔. Details in §20.3 Part 7. |
| 8 | **Complete** (2026-12-16) | Migration 11 applied to Neon (`db:verify` 14/14; Neon summary = seed); history/summary on real PostgreSQL 18.7 (10/10 incl. property tests); browser E2E 16/16 (+ regressions 15/15, 13/13, 14/14, 15/15); 440 tests ✔; typecheck ✔, lint ✔, build ✔. Details in §20.3 Part 8. |
| 9 | **Complete** (2026-12-16) | Migration 12 applied to Neon (`db:verify` 14/14; Neon statements = seed); reports and export on real PostgreSQL 18.7 (13/13 incl. a statement property test); browser E2E 11/11 (+ regressions 15/15, 13/13, 14/14, 15/15, 16/16); 465 tests ✔; typecheck ✔, lint ✔, build ✔. Details in §20.3 Part 9. |
| 10 | **Complete, pending real-device and owner checks** (2026-12-18) | Migration 13 on Neon (`db:verify` 14/14); Playwright 24/24 on the production build; real backup + restore drill of Neon PASS; 469 tests ✔; typecheck ✔, lint ✔, build ✔. Real Android/iPhone install and owner acceptance still to do. Details in §20.3 Part 10. |

### 20.3 Part details

#### Part 1 — Foundation, design system and app shell ✅

**Goal:** a correctly structured, verified Next.js project the other nine parts build on, with the exact supplied theme, accessible primitives, the responsive app frame and the exact-money/date foundations. No database or authentication yet, and no fake financial data.

**Scope delivered**

1. Project layout moved to `src/` (Next.js `src` folder convention); `@/*` alias points to `src/*`.
2. TypeScript strict plus `noUncheckedIndexedAccess`, `noFallthroughCasesInSwitch`; target ES2020 (bigint literals).
3. Scripts: `dev`, `build`, `start`, `lint`, `typecheck` (`next typegen && tsc --noEmit`), `test`, `test:watch`, `check` (all four gates).
4. Exact-pinned dependencies: `lucide-react`, `clsx`, `tailwind-merge`, `class-variance-authority`; dev `vitest`. `@types/node` aligned to Node 24.
5. `globals.css`: Appendix A **verbatim**, followed by a separate, documented section of accessible additive tokens (`primary-solid`, `primary-text`, `destructive-solid/text`, `income`, `expense`, `focus-ring`), one documented dark `--muted-foreground` override, Open Sans wiring, visible focus, 16px form text, reduced motion, and bottom-nav hiding while a field has focus.
6. Fonts: Open Sans via `next/font/google` (self-hosted at build), prepended to the supplied `Open Sans, sans-serif` stack.
7. Theme System/Light/Dark without flash: inline `<head>` script sets `.dark` before paint; `useSyncExternalStore` hooks keep React in sync; follows OS changes in System mode. Desktop sidebar collapse state persisted the same way. Only display preferences are stored in the browser.
8. UI primitives: Button (`buttonVariants` for links), Card, Input, Label, Badge, Alert, Skeleton.
9. Feedback states: EmptyState, ErrorState, PermissionDenied, PageSkeleton, PlannedFeature.
10. App shell: collapsible desktop sidebar, sticky top bar with slots for later parts, phone/tablet bottom nav (Home / History / Reports / More), skip link, safe-area insets. Active-link components sit inside `<Suspense>`, as Cache Components requires on routes with request-time params.
11. Routes: `/` redirect, `(protected)` group with layout, loading, error (`retry()`), and pages for dashboard, transactions, transactions/new, transfers/new, accounts, categories, reports, settings (working theme selector) and more. Pages not yet built show a clearly labelled "Coming in Part N" notice with no actions.
12. `lib/money`: bigint minor units; strict string parser (rejects exponent, NaN, Infinity, hex, >2 decimals, bad grouping, non-ASCII digits, overflow); `LKR 1,250.50` / `-LKR 1,250.50` formatting; JSON integer-string boundary.
13. `lib/dates`: strict `YYYY-MM-DD` validation, Asia/Colombo "today", leap-safe arithmetic, month/year bounds, presets (this month, last month, this year), deterministic display.
14. Baseline security headers (`nosniff`, `Referrer-Policy`, `X-Frame-Options: DENY`, `Permissions-Policy`), `poweredByHeader: false`, `robots: noindex`.
15. `.env.example` (placeholders, tracked), docs (`THEME.md`, `DECISIONS.md`), README.

**Exit criteria and verification record**

| Check | Result |
|---|---|
| `npm run typecheck` | Pass |
| `npm run lint` | Pass, 0 problems |
| `npm test` | 138 passed: money 44, dates 26, navigation 14, theme contrast 54 (light and dark) |
| `npm run build` | Pass; 11 routes prerendered static |
| HTTP smoke (`next start`) | `/` → 307 `/dashboard`; all 9 shell routes 200; unknown route 404; security headers present; theme script in `<head>`; `noindex` |
| Device emulation (Chrome DevTools protocol) | No horizontal overflow at 320, 375, 768, 1280px; Open Sans applied; light/dark follow OS in System mode; stored Dark overrides OS Light; collapsed sidebar = 80px, persisted |
| Compiled CSS | Appendix A's self-referencing `--font-sans: var(--font-sans)` lands in `@layer theme` and is overridden by the unlayered `:root` values, so no change to the supplied mapping was needed |

#### Part 2 — Database schema and migrations ✅

**Goal:** the complete P0 data model as reviewed SQL migrations, runnable on a local Supabase stack.

**Environment note.** This machine has no Docker, Supabase CLI binary or `psql`, so `supabase start` / `db reset` cannot run yet. Migrations are standard Supabase CLI files and run unchanged there. Until then they are verified on **PGlite pinned to PostgreSQL 17.5**, the same major as Supabase (`config.jsonc db.major_version = 17`), behind a minimal Supabase stand-in (`scripts/db/supabase-shim.sql`). These replace the pgTAP `supabase/tests` planned in v1.2, because pgTAP needs the Docker stack.

**Scope delivered**

1. Supabase CLI 3.6.0 as a dev dependency. `supabase init` produced `supabase/config.jsonc` (CLI 3 format). Changes made: `project_id = clergy-ledger` and **`auth.enable_signup = false`** (invite-only, spec §2/§7). The CLI's experimental local stack was not enabled (it rewrites the config; owner decision).
2. `20261215000001_foundation.sql`: `private` schema (not API-exposed) with trigger functions `set_updated_at`, `prevent_ledger_change` and `prevent_audit_change`, all with `search_path = ''` and execute revoked from `public`.
3. `20261215000002_core_tables.sql`: `profiles`, `ledgers` (LKR only, personal/parish), `ledger_members` (PK `(ledger_id,user_id)`, roles owner/assistant/auditor), `accounts` (signed opening balance, `unique (ledger_id,id)`, active-name unique index), `categories` (`unique (ledger_id,id,kind)`, active-name unique index per kind).
4. `20261215000003_money_tables.sql`: `transactions` (composite FKs force same-ledger account **and** same-ledger, same-kind category; positive capped amount; length limits from §4; void-metadata consistency; `unique (ledger_id, client_request_id)`; category name snapshot; version), `transfers` (both accounts same-ledger, distinct), `audit_logs` (identity PK, append-only via triggers that block UPDATE, DELETE and TRUNCATE), `idempotency_requests` (PK `(ledger_id, actor_id, request_id)`, so a request id can't be reused across operation types; SHA-256 hex hash).
5. `20261215000004_indexes.sql`: every §10.2 index plus indexes on user FKs.
6. **RLS enabled on all 9 tables at creation, with no policies yet**, so the Data API roles get nothing until Part 3. This keeps the schema safe even if deployed between parts.
7. Records never move between ledgers (trigger on accounts, categories, transactions, transfers). `ON DELETE RESTRICT` on all referenced financial rows.
8. All money columns are `bigint` with a cap of ±99,999,999,999,999 (= `MAX_AMOUNT_MINOR`), below 2^53, so values the Data API returns as JSON numbers are exact.
9. `seed.sql`: synthetic local owner `owner@example.test` (dev-only password), Personal and Parish ledgers, the §5 starting accounts and categories, one archived category, October–December 2026 entries, a voided duplicate, and a cash→bank transfer. It reproduces spec §6 exactly (Parish November: 10,000 + 80,000 − 35,000 = 55,000) and §16's mid-month account opening (Personal: opening movement 5,000, not income).
10. `src/types/database.ts`, generated by `npm run db:types` in the `supabase gen types` shape (Row/Insert/Update/Relationships), with a test that fails when it is stale.
11. Scripts: `test:unit`, `test:db`, `db:types`, `db:start`, `db:stop`, `db:reset`.

**Exit criteria and verification record**

| Check | Result |
|---|---|
| Migrations + seed from zero on PostgreSQL 17.5 (PGlite 0.3.16) | Pass |
| `schema.test.ts` | 9 tables, RLS on, 0 policies, required indexes, bigint/date column types; rejects: non-LKR, bad kind/role/name/theme/timezone, out-of-range or zero/negative amounts, over-long title/notes/reference, wrong-ledger account, wrong-ledger or wrong-kind category, incomplete/stray void metadata, duplicate request id, same-account and cross-ledger transfers, ledger move, audit UPDATE/DELETE/TRUNCATE, request-id reuse across operations, and deletes of referenced ledgers/accounts/categories |
| `seed.test.ts` | Parish Nov: opening 10,000 · income 80,000 · expenses 35,000 · net 45,000 · closing 55,000 (cash 18,500 + bank 36,500); transfer ledger-neutral; void excluded. Personal Nov: bank excluded before opening; opening movement 5,000; closing 31,500 |
| `types.test.ts` | Generated types match migrations |
| Totals | 203 tests pass (138 unit + 65 database); typecheck ✔; lint ✔ |
| Docker `supabase db reset` | Superseded in v1.4: the platform is Neon. Migrations now apply to Neon PostgreSQL 18 (Part 3 record) |

> **v1.4 adaptation (before any persistent apply):** `auth.users` references became `public.app_users` (invite allowlist; id = Neon Auth user id); audit entity `app_user` and actions `disable`/`enable` added; `supabase/` became `db/`; the Supabase stand-in was removed (migrations run on plain PostgreSQL); PGlite moved to 0.5.17 = PostgreSQL 18.7 to match Neon; generated `int8` types are `string` (what the Neon/pg drivers return).

#### Part 3 — Database security and audited writes ✅

**Goal:** the database is the final authority. No user can read or change data outside their ledgers, even with a direct client.

**Scope delivered**

1. **`clergy_app` runtime role** (NOLOGIN, NOBYPASSRLS, owns nothing). The deployment LOGIN role becomes a member of it in Part 4. The owner (`neondb_owner`, BYPASSRLS) is never used by the app.
2. **Identity:** the server sets `app.user_id` per transaction (`set_config(..., true)`, safe with Neon's pooler). `private.current_app_user_id()` returns it only for an active row in `app_users`. Unprovisioned (e.g. self-signed-up) and disabled users get nothing. A malformed id fails closed. This single function is the place to switch to database-verified JWTs (`pg_session_jwt`) later.
3. **Permissions:** `private.can_read_ledger` / `can_write_ledger` (SECURITY DEFINER, `search_path=''`, no RLS recursion). P0 = owner only. Reserved roles grant nothing until these two functions change.
4. **Grants:** everything revoked from `public` (and from Neon Data API roles, if they ever exist). `clergy_app` gets `SELECT` on the readable tables, `UPDATE` on only 4 profile preference columns, and `EXECUTE` on `api.*` plus 3 policy helpers. No direct `INSERT/UPDATE/DELETE` on any financial table. No access at all to `idempotency_requests` or provisioning. Default privileges lock future functions too.
5. **RLS policies (10):** own `app_users`/`profiles` row; member ledgers, memberships, accounts, categories, transactions, transfers; audit for ledger members or own user events.
6. **Audited write API (`api.*`, 15 functions):** `create/update/void_transaction`, `create/update/void_transfer`, `create/update/archive/unarchive_account`, `correct_account_opening`, `create/rename/archive/unarchive_category`. Each one authorizes; "not found" and "no access" are indistinguishable (`CLA04`). Creates are idempotent: same request id + same payload replays the original, otherwise `CLC02`. Concurrent identical requests serialize on the claim key. Edits and voids need the expected version (`CLC01`). Dynamic rules: Asia/Colombo "today" (no future postings), not before account opening (transfers: both accounts), archived account/category not usable for new or changed references but kept when unchanged, category type must match, transaction type immutable, void needs a reason, a non-zero balance must be acknowledged to archive (no silent write-off), and an opening correction may not orphan earlier entries. Row and audit entry commit together. Unchanged saves create no version or audit noise.
7. **Error contract for the API layer (Part 5):** `CLA01`→401, `CLA04`→404, `CLC01`/`CLC02`/`CLS01`→409, `CLV01`→422 with the field in the error's `column`; constraint violations keep their constraint names.
8. **Owner-only provisioning, audited with actor null:** `provision_user`, `set_user_disabled`, `create_ledger`, `grant_ledger_role`, `revoke_ledger_role`.
9. **Tooling:** `npm run db:migrate | db:status` (checksummed; editing an applied migration is an error; advisory lock), `db:seed` (refuses without `SEED_DEV_DATABASE=yes` or when data exists), `db:verify` (rolled-back security checks on the real server).

**Exit criteria and verification record**

| Check | Result |
|---|---|
| Migrations 1–7 on Neon | Applied 2026-12-15 (`db:status` all applied). No data written. |
| `db:verify` on Neon (one transaction, rolled back; counts confirmed 0 afterwards) | 11/11: PG 18; role attributes; RLS on every table; create via `api.*`; idempotent replay; stale edit `CLC01` + audited void; future date rejected on a UTC server; direct writes/provisioning `42501`; owner B isolated (`CLA04`); no user sees nothing (`CLA01`); disabled user loses access |
| `security.test.ts` (36) | 13 denied statements for the app role; 9 tables invisible with no user; malformed id fails closed; A/B isolation; forged ledger id = missing ledger; another owner's record can't be edited, voided or probed; cross-ledger account/category/transfer rejected; disabled, unprovisioned and revoked users; reserved roles grant nothing; own-profile edits only; audit visibility |
| `write-api.test.ts` (33) | Replay (one row, one audit), payload and operation mismatch, failed create leaves no claim, text cleaning, today/future/before-opening, archived and wrong-type references, constraint names surface, archived ledger, versioned edits with before/after audit, no-op saves, snapshot on category change, void excluded from balance, transfer ledger-neutral, account archive acknowledgement, opening-correction guard, category rename/archive/unarchive, provisioning audit, duplicate email |
| Totals | 271 tests pass (138 unit + 133 database on PostgreSQL 18.7); typecheck ✔; lint ✔; build ✔ |
| Truly concurrent requests (closed 2026-12-16) | **Pass, 7/7** on a real multi-connection **PostgreSQL 18.7** server (`embedded-postgres`, same version as Neon, nothing written to Neon), `tests/integration/postgres/concurrency.test.ts`. Each race is proven to overlap (the second connection is observed waiting on a lock in `pg_stat_activity` before the first finishes): identical racing request waits then replays (1 row, 1 audit); first rolls back so the waiter creates; burst of 8 identical → 1 row; same id + different payload → `CLC02`; same-version edits → first wins, second `CLC01`, no lost update; archive vs post on the same account can't interleave (`CLV01`); 6 parallel wrong passwords all counted and the account locks. |

#### Part 4 — Authentication and protected routing (Auth.js) ✅

**Goal:** invite-only sign-in with verified server sessions everywhere.

**Scope delivered**

1. **Migration 8 (`20261216000001_credentials_auth.sql`), applied to Neon:**
   - pgcrypto in schema `extensions`.
   - `app_users.session_version`.
   - Private tables, no grants and RLS on: `user_passwords` (bcrypt cost 12, format-checked), `auth_tokens` (SHA-256 of 256-bit tokens; invite 7 days, reset 30 min; single use; a newer token retires older ones), `auth_throttle` (hashed keys only).
   - `private.current_app_user_id()` now also requires `app.session_version` to equal the user's current version. The ledger permission helpers build on it.
2. **Auth API (`api.*`) for clergy_app:**
   - `authenticate`: constant bcrypt work for unknown emails; 5 failures per email or 20 per client in 15 min lock for 15 min (`CLR01`) for real and unknown emails alike; failures are returned, not raised, so the counts commit.
   - `request_password_reset`: neutral; 3 per hour per email, 10 per hour per client, silently.
   - `check_auth_token`, `complete_password_token`: policy is 12+ characters, ≤72 bytes, not the email. Setting a password ends all sessions.
   - `change_password` (wrong current password throttled per user), `sign_out_everywhere`.
   - Owner-only: `private.invite_user`, `reissue_invite`; `set_user_disabled` now also ends sessions.
3. **App database layer (`lib/db`):** a pg pool for `DATABASE_URL` (TLS certificate verification; idle-error handler so a Neon suspend can't crash the server; one retry on a dead pooled connection before any statement). `withDb(identity)` runs each request in one transaction as `set local role clergy_app` with `app.user_id` and `app.session_version`. `classifyDbError` implements the D33 error contract (+ `CLR01` → 429) without ever exposing raw database text.
4. **Auth.js** (`next-auth@5.0.0-beta.32`): the Credentials provider calls `api.authenticate`; 7-day JWT cookie (HttpOnly, SameSite=Lax). The session version is set only at sign-in (client "update" requests are ignored), so a password change or sign-out-everywhere signs the current session out too. Expected credential failures are not logged with stack traces, and credentials are never logged.
5. **Session check:** `getCurrentUser()` / `requireUser()` call `await io()` (request-time under Cache Components), then confirm in the database that the user is active and the session current. Cached per request only, so revocation is immediate.
6. **Pages:**
   - `/login`: show/hide password, one message for unknown email and wrong password, rate-limit message, safe `next` redirect.
   - `/forgot-password`: always the same neutral answer.
   - `/reset-password` and `/accept-invite`: token checked server-side, `referrer: no-referrer`.
   - The protected layout holds all content behind the verified session; the static chrome loads instantly.
   - Account menu (Esc and outside-click close it).
   - Settings: name, change password, sign out, sign out on all devices, theme.
   - Sign out on the More screen.
   - `src/proxy.ts`: cookie-presence redirects and `401` JSON for `/api/*` (convenience only).
7. **Email:** reset email through Resend when configured; development prints the link; production never logs links. `NEXT_PUBLIC_APP_URL` builds links (never the Host header).
8. **Operator tooling:** `db:app-login` (creates or rotates `clergy_app_login` and writes `DATABASE_URL` without printing it), `db:invite` (with `--with-ledgers` and `--reissue`), `db:local` (in-process PostgreSQL 18.7 with seed and a dev sign-in), and the `docs/runbooks/owner-provisioning.md` runbook.
9. **Not built, deliberately:** time zone and language selectors. The app's posting rules use Asia/Colombo by spec, and Sinhala comes in Part 10, so a selector would be a non-working control. Theme stays per device and isn't synced to the profile.

**Exit criteria and verification record**

| Check | Result |
|---|---|
| Migration 8 on Neon | Applied 2026-12-16 |
| `db:verify` on Neon (rolled back) | 14/14, including invite → set password → bcrypt sign-in, hashes unreadable, stale session version sees nothing, disabled user, app login non-bypassing |
| App login on Neon | `clergy_app_login`: BYPASSRLS false; 0 rows without identity; `42501` for hashes, `set role neondb_owner` and direct table writes |
| `auth.test.ts` (25) | Invite single-use, purpose-bound and policy-checked; case-insensitive email; wrong vs unknown both null; disabled user; per-email and per-client locks (same for unknown emails); success clears count; throttle keys hashed; reset tokens hash-only, retire older ones, expire; reset ends sessions; 3/hour reset limit; change password (throttled, needs current, ends sessions); sign out everywhere; app role cannot read secrets or call internals; audit never holds hashes or tokens |
| `auth-helpers.test.ts` (39) | Open-redirect cases (scheme, `//`, `/\`, CRLF, auth/API paths), client key, password policy (bytes), error mapping (no raw DB text) |
| Browser E2E (Chrome via DevTools, production build, local PostgreSQL 18.7) | 15/15: signed-out → `/login?next`; neutral wrong/unknown messages; sign-in → requested page; HttpOnly + Lax cookie; `/login` while signed in redirects; Settings name save; stale session rejected at once; sign out from More; open redirect falls back to `/dashboard`; neutral forgot-password; reset link sets new password, link single-use, old password rejected; change password signs out; 5 failures lock; 320px no overflow (light/dark) |
| Totals | 335 tests (177 unit + 158 database); typecheck ✔; lint ✔; build ✔ (protected routes are partial prerenders). With the Part 3 concurrency suite added on 2026-12-16: 342. |
| Live sign-in against Neon | **Not run on purpose:** it needs a real user in the production database. Do it with the first real invite (runbook), or on a Neon dev branch. |

#### Part 5 — API foundation, ledgers, accounts and categories ✅

**Goal:** the shared API conventions plus the setup screens the Father needs before recording money.

**Scope delivered** (no new migration: Part 3's `api.*` functions and RLS do the authorization)

1. **Services (`lib/finance/setup.ts`):** `listLedgers`, `chooseActiveLedger`, and account and category list/create/update/archive/unarchive. Reads run as `clergy_app` under RLS; writes call the audited `api.*` functions. Services depend on the framework-free `lib/auth/identity.ts`, not on Auth.js. Rows map to domain objects with **bigint** money and exact `YYYY-MM-DD` dates (the pg `date` parser was changed so the server time zone can't shift a day).
2. **Active ledger (`lib/finance/ledger-context.ts`):** remembered per device in an HttpOnly cookie holding only an id. It is re-checked against the user's RLS-visible ledgers on every request, and a forged or revoked id falls back to the first open ledger. Never a combined view. The **LedgerSelector** sits in the top bar (inline on desktop, its own row on phones, per the §3.2 phone layout). With one ledger it shows the ledger's name instead of a selector.
3. **Validation (`lib/validation`, Zod 4.6.7):** shared by Server Actions and `/api/v1`. Names are canonicalized to 1–80 characters. Money comes as decimal text from people (`"1,250.50"`) or integer minor strings from the API (`"125050"`), both parsed exactly. Versions are coerced, and form checkboxes and JSON booleans both work.
4. **API foundation (`lib/api`):** `apiRoute()` gives 401 without a DB-verified session and 403 for cross-site non-GET requests (Origin or `Sec-Fetch-Site`). Bodies must be JSON with a 16 KB limit. Errors use the stable shape `{ error: { code, message, fieldErrors?, detail? } }`, raw DB text is never shown, and `Retry-After` is sent on 429. Every response sends `Cache-Control: private, no-store`, and bigint goes out as a string.
5. **Endpoints:** `GET /api/v1/ledgers`; `GET|POST /api/v1/accounts`; `PATCH /api/v1/accounts/:id` (`update`/`archive`/`unarchive`); `GET|POST /api/v1/categories`; `PATCH /api/v1/categories/:id` (`rename`/`archive`/`unarchive`). Creates return 201, or 200 for a replay. A ledger outside the user's access returns 404.
6. **Accounts screen:** list with type icon, opening balance and date; archived accounts in a collapsible section. Add (name, type, signed opening balance with `AmountInput`, opening date defaulting to Asia/Colombo today and never in the future), edit (name and type), and restore. Archive asks for confirmation; with money left, a second step shows the exact remaining amount and says nothing is written off. Each create dialog gets a fresh request id, so a double submit can't duplicate. Archived ledgers are read-only. "No ledger yet" has its own empty state.
7. **Categories screen:** Expenses/Income link-tabs with counts, instant search, and "Used by N entries" (posted and voided). Add, rename (past entries keep their snapshot label), archive (the dialog shows the usage), restore.
8. **UI primitives:** native `<dialog>` (focus trap, Escape, focus returned to the opener), native `Select`, `SegmentedLinks`, `AmountInput`.
9. **Not built, deliberately:** current account balances (Part 7's balance engine) and the opening-balance correction screen (Part 7; the audited DB function already exists). Textarea comes with Part 6.

**Exit criteria and verification record**

| Check | Result |
|---|---|
| `setup-services.test.ts` (9) on **real PostgreSQL 18.7**, via a real `clergy_app_login` + `src/lib/db` | Own ledgers only; a forged or remembered foreign ledger falls back; stale session reads nothing; idempotent create with exact bigint and date; stale edit → 409; archive with money → confirmation carrying the balance (`detail`); duplicate name → `name` field; another user can't list or change (404); category usage counts, rename, archive |
| `validation-api.test.ts` (13) | Name canonicalization; exact money from text and minor strings; JS numbers, decimals and out-of-range values refused at the API; plain field errors; non-UUID ids refused; bigint → string; `no-store`; error shape and `Retry-After`; same-origin vs cross-site; body content-type and size limits |
| Browser E2E (production build, local PostgreSQL 18.7) | 13/13: ledger order and switching; forged ledger cookie falls back; add account (`LKR 1,500.50` stored as `150050`); duplicate-name field error; rename; archive-with-money confirmation; restore with confirmation; category tabs, usage and search; add/rename/archive/restore category; API GET/POST, replay 200, cross-site POST 403, foreign ledger 404, amounts as strings; 320px no overflow on both screens in light and dark |
| Regression | Part 4 sign-in E2E 15/15; app logs clean |
| Bug found and fixed | Restore buttons lived in rows that unmount on success, so the confirmation never showed. Restore state moved to the list component; covered by E2E |
| Totals | 364 tests (190 unit + 158 PGlite + 16 real PostgreSQL); typecheck ✔; lint ✔; build ✔ |

#### Part 6 — Income and expense transactions ✅

**Goal:** the core daily task, recording money in, is fast and duplicate-safe.

**Scope delivered**

1. **Migration 9 (`api.account_balances(ledger)`), applied to Neon:** current balance of every account in one readable ledger, using the §5 formula over posted records (voids excluded). It's authorized (`CLA01`/`CLA04`), amounts come back as integer strings, and it's read-only. Part 7 adds as-of dates, ledger totals and statements.
2. **Entry form (`/transactions/new?type=…`):**
   - Expense/Income switch preset by the quick-add buttons; amount first and autofocused (decimal keyboard, exact parsing).
   - Account shows "Balance now" and defaults to the one last used for that type. Categories list "Recently used" first. The date defaults to Asia/Colombo today and is limited to opening date … today.
   - Optional title, payment method, reference and notes are folded away; the notes hint warns against sensitive donor or parishioner details (spec §14).
   - **Overdraft warning:** an expense above the account's balance warns but still saves (spec §4; for an edit on the same account, the entry's own amount is counted).
   - **Duplicate-safe:** one request id is created on the first submit and reused on retries until saved, and buttons disable while saving. A reused id with a changed payload shows "may already have been saved — check History".
   - **Save & add another:** keeps account, category and date, clears the rest, starts a new request id, and confirms "Saved … · View it".
   - **Unsaved-changes guard:** confirms before leaving via any link or a page reload.
3. **Details (`/transactions/[id]`):** signed amount (−/+ with colour, never colour alone), status, all fields, ledger, and the change history ("Recorded / Edited / Voided by you", with readable changes such as "Amount: LKR 2,500.00 → LKR 2,750.00" and the void reason). Edit and Void appear only for posted entries in open ledgers. Missing, malformed or not-allowed ids get the same 404.
4. **Edit (`/transactions/[id]/edit`):** full replacement with the expected version. The type is fixed (void and re-enter instead, D34). An unchanged archived account or category stays selectable. A stale version shows "changed elsewhere" with a reload link, and nothing is overwritten.
5. **Void:** confirmation dialog with a required reason (≤500 characters). The entry is kept, struck through and marked Void, and excluded from balances.
6. **History (`/transactions`):** latest 20 entries plus quick add. Search, filters, transfers and paging come in Part 8, and the page says so. **Dashboard:** Add income / Add expense plus the 5 most recent entries; totals and charts come in Part 8.
7. **API:** `POST /api/v1/transactions` (201, 200 for a replay, 409 for a payload mismatch), `GET /api/v1/transactions/:id` (with audit), `PATCH /api/v1/transactions/:id` (expected version), `POST /api/v1/transactions/:id/void`.
8. **Services and validation:** `lib/finance/transactions.ts` re-reads each written row in the same database transaction. `lib/validation/transactions.ts` keeps optional details `nullish` (Zod 4 needs this for optional keys). `lib/finance/audit.ts` turns snapshots into readable change lines.

**Exit criteria and verification record**

| Check | Result |
|---|---|
| Migration 9 on Neon | Applied 2026-12-16; `db:verify` 14/14 |
| `transactions.test.ts` (9) on **real PostgreSQL 18.7** via a real app login | Idempotent create and replay; same id + different amount → conflict on the request id; archived account/category, wrong-type category and future date rejected on the right fields; other user can't record or see; form data (balances, recent first, default account, archived kept on edit); edit with readable audit changes and stale → 409; void needs the current version, keeps the entry, restores the balance; other user gets nothing (404); balances only for readable ledgers |
| `tests/unit/transactions.test.ts` (8) | Exact amounts, optional details null, trimming, payment methods, invalid amounts/dates/types/methods, length limits (120/2,000/120), API minor strings, edit/void inputs, change descriptions |
| Browser E2E (production build, local PostgreSQL 18.7) | 14/14: quick add and recent activity; preset type, balance shown, amount focused; overdraft warning appears and clears; leave-page confirmation keeps the form; save with details → details page (`250000` stored, snapshot "Church supplies"); edit shows "Amount: LKR 2,500.00 → LKR 2,750.00"; stale edit refused with reload, nothing overwritten; void needs a reason and removes Edit; Save & add another twice (category kept, two rows); rapid double click → exactly one row; History lists new entries; random/malformed ids → 404; API create 201/replay 200/read with audit/void; 320px no overflow on form, details, History and Dashboard |
| Bugs found and fixed | (1) Optional detail fields were required keys under Zod 4: fixed with `.nullish()`. (2) Audit trail sorted by a text alias ("10" before "9"): now sorted by the numeric id. (3) Save & add another reset the category, risking mis-filed entries: the category is now kept |
| Regression | Part 4 E2E 15/15, Part 5 E2E 13/13; all app logs clean |
| Totals | 382 tests; typecheck ✔; lint ✔; build ✔ |

#### Part 7 — Transfers and the balance engine ✅

**Goal:** money moves between accounts correctly, and every balance follows the §5 formulas.

**Scope delivered**

1. **Migration 10 (`api.ledger_balances(ledger, as_of)`), applied to Neon:** every account's balance and the ledger total at the end of a day (default today, Asia/Colombo), from posted records only, using the §5 formula: opening balance (once the opening date is reached) + income − expense + transfers in − transfers out. An account opened after the date returns `opened: false` and contributes zero, archived accounts keep counting, and a future date is refused (`CLV01`, field `as_of`). It's authorized (`CLA04` for a ledger you can't read) and read-only. Amounts come back as integer strings.
2. **Balance engine (`lib/finance/balance-engine.ts`):** the same formulas as pure TypeScript (`accountBalance`, `ledgerBalance`, `periodSummary`, which reports opening balances of accounts opened in the period as *opening movements*, never income). SQL stays the source of truth for screens; a seeded property test proves they agree (D63).
3. **Transfers:**
   - `/transfers/new`: amount first, From/To with "Balance now", a swap button, an inline "Choose two different accounts" guard (Save disabled), the overdraft warning on the source account (warn and allow), a date limited to the later opening date … today, notes, and the "not income or expense" note. It uses the same duplicate-safe request id and unsaved-changes guard as entries. `?from=<account>` preselects the source.
   - `/transfers/[id]`: amount, From → To, status, notes and change history; Edit and Void transfer only while posted in an open ledger; 404 for missing, malformed or not-allowed ids.
   - `/transfers/[id]/edit`: audited correction of every field with the expected version; a stale version shows a reload link and nothing is overwritten. Accounts archived since stay selectable.
   - **Void:** required reason; the record is kept and marked Void, and both balances are restored.
4. **Accounts page:** the ledger balance card ("now" or "at the end of D"), with an as-of date picker (`?asOf=`, future or invalid dates fall back to today). Each account shows its derived balance (overdrawn ones are flagged in text, not just colour), or "Not open yet on D". There's a **Transfer** shortcut per account and **Edit → Correct opening balance…**: a dialog for balance (may be zero or negative), date and a required reason. It's audited as `correct_opening`, and the database refuses a date after the account's first posted entry or transfer.
5. **History and Dashboard:** entries and transfers merged newest first (`lib/finance/activity.ts`). Transfer rows read "From → To", unsigned, with a ⇄ icon and a Transfer badge. The quick actions now include **Transfer**.
6. **API:**
   - `POST /api/v1/transfers` (201 / 200 replay / 409 mismatch / 422 same account).
   - `GET|PATCH /api/v1/transfers/:id` (audit; expected version → 409 if stale).
   - `POST /api/v1/transfers/:id/void`.
   - `GET /api/v1/balances?ledgerId=&asOf=` (404 hidden ledger, 422 future date).
   - `PATCH /api/v1/accounts/:id {action: "correct_opening", version, openingBalanceMinor, openingDate, reason}`.
7. **Shared pieces:** `AuditTrail` (entries and transfers), `formatTimestamp` (Asia/Colombo), a void button for either kind, and `useField` (D69).

**Exit criteria and verification record**

| Check | Result |
|---|---|
| §16 scenarios (`tests/unit/balance-engine.test.ts`, 7) | Opening 10,000 + income 80,000 − expense 35,000 = closing 55,000 (net 45,000); a 5,000 cash → bank transfer moves accounts but not the ledger total or flow; a new account opened mid-month at 5,000 is an opening movement, not income; voided entries and transfers excluded; negative openings and overdrafts exact; inclusive dates incl. leap days; period opening = end of the previous day across a year end |
| `transfers.test.ts` (14) on **real PostgreSQL 18.7** via a real app login | Idempotent create/replay, ledger total unchanged, both sides move; reused id + different payload → conflict on the request id; same account, archived account (either side), another ledger's account, future date, before the later opening date, zero amount → rejected on the right field; other user can't create, read, void or see balances (404); form data with live balances; audited correction with readable changes ("To: Bank → Late"), stale → 409; void restores balances exactly, can't repeat or edit; as-of past date, not-yet-opened account, future date refused; archived accounts count; opening correction audited with reason, refused without a reason, when stale, with a date after the first entry, or for another user; merged activity ordering |
| **Property test** (same file) | 20 seeded random ledgers (1–4 accounts with negative/positive openings over 90 days, archived accounts, up to 25 entries and 10 transfers, ~15 % voided, amounts up to 10¹³ minor units), each checked at today, two past dates and every opening date: `api.ledger_balances` = TypeScript engine for every account, the total and `opened` |
| `tests/unit/transfers.test.ts` (8) | Exact amounts, blank notes → null, distinct accounts on the To field, invalid amounts/dates/notes length, API minor strings and versions, void reasons, signed opening corrections, transfer change descriptions |
| Migration 10 on Neon | Applied 2026-12-16; `db:verify` 14/14; through the app login on Neon: Parish now 5,980,000 (cash 3,250,000, bank 2,730,000), end of 30 Nov 5,500,000, end of 31 Oct 1,000,000; Personal end of 30 Nov 3,150,000, matching the seed |
| Browser E2E (production build, local PostgreSQL 18.7) | 15/15: Transfer quick action; Accounts total LKR 59,800.00 and per-account balances; as of 30 Nov (55,000.00), 15 Oct (6,000.00), future → today; Transfer shortcut preselects the account and focuses the amount; swap, same-account guard (Save disabled), overdraft warning appears and clears; save → details with audit, balances move, total unchanged; edit shows "Amount: LKR 5,000.00 → LKR 6,000.00"; stale edit refused, nothing overwritten; void needs a reason, restores balances, removes Edit; rapid double click → one transfer; opening correction needs a reason, refuses a date after the first entry **while keeping the typed reason**, then saves and audits; History shows transfers beside entries; 404s; API (create 201 / replay 200 / same account 422 / read / stale 409 / void / balances / future 422 / hidden 404 / correct_opening); 320 px no overflow on Accounts, as-of, transfer form, details, History and Dashboard |
| Bugs found and fixed | (1) Native dialog: closing one dialog to open another (Edit → Correct opening) fired `onClose` and cancelled the new one; the dialog now reports only user-initiated closes. (2) React 19 resets `<form action>` after every action, clearing typed reasons, notes and names when the server returned an error; those fields are now controlled across the app (D69). (3) `SubmitButton` let a caller's `disabled={false}` override the pending lock (double-submit risk); pending now always wins. (4) Embedded-PostgreSQL cleanup failed on Windows (EBUSY) inside the library; we now own the delete, with retries |
| Regression | Part 4 E2E 15/15, Part 5 E2E 13/13, Part 6 E2E 14/14 (all re-run after the form and dialog fixes); app logs clean |
| Totals | 413 tests; typecheck ✔; lint ✔; build ✔ |

#### Part 8 — Dashboard, history and search ✅

**Goal:** see where things stand and find any record.

**Scope delivered**

1. **Migration 11 (`api.ledger_summary(ledger, from, to)`), applied to Neon:** one call computes the whole period in the database, over the entire authorized ledger:
   - opening balance (end of the day before `from`);
   - opening movements (accounts opened inside the period, never income);
   - posted income and expense (voids and transfers excluded);
   - closing balance as of min(`to`, today), which equals opening + movements + net;
   - a trend per day (periods ≤ 62 days) or calendar month;
   - totals per category.

   Periods must start today or earlier, end on or after their start and last at most ten years (`CLV01` on `from`/`to`). Amounts are integer strings.
2. **Unified history service (`lib/finance/history.ts`):** one filtered `union all` of entries and transfers in SQL under RLS, with every value as a bound parameter.
   - **Filters:** date range, type (income/expense/transfer), account (either side of a transfer), category (entries only), min/max amount, status and search.
   - **Search:** title, notes, reference and category for entries; notes for transfers. It is case-insensitive, `%`/`_` are literal, and it allows at most 100 characters.
   - **Paging:** keyset pagination on `(date, created_at, id)` with an opaque cursor that keeps exact microseconds. Rows added while someone pages never repeat or shift. Page size is 25 (max 100).
   - **Totals** cover the whole filtered set: a count plus posted income, expense and transfers.
3. **Dashboard (`/dashboard`):**
   - **Greeting:** "Good morning/afternoon/evening, {name}" by the Asia/Colombo clock, rendered on the server only, so there's no hydration mismatch.
   - **Period:** presets (This month / Last month / This year) plus a custom range, all in the URL. An invalid custom range falls back to this month with a notice.
   - **Figures:** the current balance as the single hero figure. Income, Expenses and Net cash flow cards each open the matching filtered History. A line shows opening balance · new account opening balances (not income) · closing balance.
   - **Charts:** "Income vs expenses" and "Spending by category" (below).
   - **Lists:** the five newest records, and account balances that each open the account's history.
4. **Charts** (method from the dataviz guidance):
   - **Colours:** `--chart-income`/`--chart-expense` (blue/orange), validated with the palette checker against the card surface in both modes (D72).
   - **Trend:** grouped columns ≤ 24 px with 4 px rounded tops, a hairline grid, clean ticks and one label style per axis (full under 10,000, compact above). The legend carries the period totals. A hover/focus readout covers each bucket (the keyboard works like hover), and "Show as table" lists every value.
   - **Category:** ranked single-hue bars, largest first, the top 6 plus "Other". Each row writes out its amount and share and links to that category's history.
5. **History (`/transactions`):**
   - **Filters:** search (debounced 400 ms) and type always visible; account, category, status, dates and amounts under "More filters". Everything is in the URL, so any view can be shared or bookmarked.
   - **Chips:** removable chips for active filters, plus "Clear all". An invalid link keeps the valid filters and names the ignored ones.
   - **Totals:** a line for the whole filtered set.
   - **Layout:** a table on wide screens (date, description, account, type and void badges, reference, signed amount; transfers unsigned "From → To"), and cards grouped by day on phones.
   - **Load more:** fetches the next page by cursor through a Server Action, with "That's everything" at the end.
   - **Ledger safety:** the list remounts for every ledger/filter change, so it never shows another ledger's or filter's rows. Old results stay visible, dimmed, while new ones load.
6. **API:**
   - `GET /api/v1/transactions?ledgerId=&q=&type=&accountId=&categoryId=&status=&from=&to=&min=&max=&cursor=&limit=`: amounts filter as minor strings; `{data, nextCursor, totals}` with totals on the first page; 404 hidden ledger, 400 bad cursor, 422 invalid filter.
   - `GET /api/v1/summary?ledgerId=&range=` or `&from=&to=`: `{summary, balances, recent}`; 404 / 422.

**Exit criteria and verification record**

| Check | Result |
|---|---|
| Dashboard reproduces §6/§16 (`history.test.ts`, real PostgreSQL 18.7, seed loaded) | Parish Nov 2026: opening 10,000 + income 80,000 − expenses 35,000 = closing 55,000, no movements; trend has 30 daily buckets summing to the totals; category totals sum to income/expense. Personal Nov 2026: the bank account's 5,000 is an opening movement, income 25,000, net 16,500, closing 31,500. A year groups by month (Nov = 80,000 / 35,000). Bad periods are refused on the right field; another user gets 404 |
| **Property test:** summary = TypeScript engine | 12 seeded random ledgers (negative/positive openings over 400 days, voids, transfers), 4 random periods each, including open-ended and multi-month: opening, movements, income, expense, net and closing equal `periodSummary`; trend sums equal totals; closing = opening + movements + net |
| **Pagination stability** | 90 records with many exact ties on (date, created_at): paging at sizes 1, 7, 25 and 100 returns exactly the full ordered list with no gaps or repeats; a record inserted mid-paging doesn't repeat or shift already-seen pages |
| **Filter combinations** | 40 seeded random combinations of type, account, category, status, dates, amounts and search, paged at 9: same ids and order as a reference filter, and totals (count, posted income, expense, transfers) equal the reference over the whole set |
| Search, access, cursor | `%`/`_` literal; another user sees nothing and zero totals; malformed or forged cursors are refused |
| Unit tests (`period.test.ts` 10, `history.test.ts` 7) | Presets incl. a year boundary, custom range validation and fallback, Colombo hour (UTC+05:30 at the day boundary), greeting, bucket labels, clean ticks, one label style per axis, Other fold, history links; filter normalization, rejections, lenient link parsing, API minor-string amounts and capped limit, cursor round-trip and malformed cursors |
| Migration 11 on Neon | Applied 2026-12-16; `db:verify` 14/14; on Neon through the app login: Parish Nov = 1,000,000 / 8,000,000 / 3,500,000 / closing 5,500,000; Personal Nov movements 500,000, closing 3,150,000 |
| Browser E2E (production build, local PostgreSQL 18.7) | 16/16: greeting and this month's figures (from SQL); last month = 80,000 / 35,000 / +45,000 with opening 10,000 and closing 55,000; custom range form and invalid-range fallback; Personal last month shows the +5,000 movement and no Parish accounts; this year by month with table view; keyboard focus shows the bucket readout; Income card → filtered History with matching totals; a category bar → its history with the same total; debounced case-insensitive server search, chip removal, `%` literal; type + account + status with exact totals; 60 records paged 25 → 50 → 60 with no repeats and an end marker; phone day groups; invalid link keeps valid filters; ledger switch shows no other-ledger rows; API (paging without overlap, totals, 400, 404, amount filter, summary, 422); 320 px no overflow on dashboard and History |
| Bugs found and fixed | (1) The History page called a helper from a `"use client"` module on the server and failed to render; the query helpers moved to a shared module (`history-query.ts`). (2) The hero balance wrapped in a quarter-width card on desktop; it now has its own row |
| Regression | Part 4 E2E 15/15, Part 5 13/13, Part 6 14/14, Part 7 15/15 on the final build (two old checks updated for intended text changes: the dashboard title is now the greeting, and History shows a record count instead of "Latest entries"); app logs clean |
| Totals | 440 tests; typecheck ✔; lint ✔; build ✔ |

#### Part 9 — Reports and CSV export ✅

**Goal:** trustworthy reports for monthly reconciliation and the parish.

**Scope delivered**

1. **Migration 12 (`api.account_statement(account, from, to)`), applied to Neon:**
   - **Balances:** the starting balance (end of the day before `from`) and the ending balance (end of min(`to`, today)).
   - **Lines:** every posted income (+), expense (−), transfer in (+) and out (−), plus the account's opening balance as a line when the account opens inside the period. Lines are chronological (date, opening first, created_at, id), each with a running balance; the ending balance = starting + all lines.
   - **Totals:** per kind.
   - **Limits:** at most 5,000 lines; a longer period is refused, never cut short. It is authorized through the account's ledger, and the same period rules as the summary apply.
2. **Reports (`lib/finance/reports.ts`).** Every report states ledger, currency, period and generation time, and keeps **period totals** (flows inside the period) apart from **as-of balances** (snapshots at a date).
   - **Monthly summary (any period):** opening balance → new account opening balances (not income) → income → expenses → closing balance, plus each account's opening, closing and change.
   - **Category breakdown:** income and expense per category with share, the previous comparable period and change. Whole months compare with the same number of whole months (March 2024 → February 2024 with its leap day; a year → the previous year); other ranges with the same number of days just before. Categories used only in the previous period are listed too.
   - **Account statement:** starting balance, chronological lines with running balance, ending balance, money in and out.
   - **Annual:** 12 months (future months marked, not zero-filled in exports), year totals, opening balance (end of the previous year), closing balance.
3. **Reports page (`/reports`):**
   - **Navigation:** report tabs, then period presets plus a custom range (default **last month**, the usual reconciliation period), an account picker for statements, and year links for the annual report.
   - **Content:** summary cards and accessible tables. The category report adds ranked expense bars linking to History; the annual report adds a month trend chart with a table.
   - **Statement layout:** on phones, statement lines stack (signed amount and running balance) instead of a wide table.
   - **Download CSV** for every report and period. Errors (e.g. future year) show inline.
4. **CSV export (`lib/export/csv.ts`, `lib/finance/exports.ts`):**
   - **Format:** RFC 4180 (CRLF, quoting) with a UTF-8 BOM so spreadsheets read non-ASCII names.
   - **Metadata header:** application, report, ledger, currency, period, filters in words, generation time (Asia/Colombo and UTC), record count and posted totals. A blank line separates it from the table.
   - **Amounts:** exact plain numbers (`-8500.00`).
   - **Formula injection:** user text starting with `=`, `+`, `-`, `@`, tab or CR is prefixed with an apostrophe.
   - **History export:** the **entire** filtered set, oldest first, voids included and marked. The totals exclude voids, and the export holds at most 20,000 records (refused above that, not truncated).
   - **File names:** safe ASCII (`clergy-ledger_parish_monthly_2026-11-01_2026-11-30.csv`).
   - **History page:** a "Download CSV of these results" link with exactly the on-screen filters.
5. **API:**
   - `GET /api/v1/reports?ledgerId=&kind=&range=|from=&to=&accountId=&year=`: 404 for a hidden ledger or another ledger's account; 422 for an invalid period, future year or missing account.
   - `GET /api/v1/exports?ledgerId=&format=csv|pdf&kind=history|monthly|category|account|annual&…` (`pdf` for report kinds only, D93): `text/csv` or `application/pdf`, `Content-Disposition: attachment`, `no-store`, `nosniff`; 404 / 422 as above.

**Exit criteria and verification record**

| Check | Result |
|---|---|
| Report boundaries (unit, `period.test.ts`) | Previous period for month ends, year end (Jan → Dec), leap day (Mar 2024 → Feb 2024 with 29 days; Feb 2024 → Jan; Mar 2025 → Feb with 28), multi-month, a year, and equal-length ranges including a single leap day |
| CSV escaping (unit, `csv.test.ts`, 7) | `=`, `+`, `-`, `@`, tab, CR neutralized (incl. `=HYPERLINK`); ordinary text untouched; quotes/commas/newlines quoted after neutralizing; exact amounts (negative, cents, max value); BOM and CRLF; safe file names |
| Reports on the §6/§16 seed (`reports.test.ts`, real PostgreSQL 18.7) | Monthly Parish Nov: opening 10,000 + 80,000 − 35,000 = closing 55,000, cash 18,500 / bank 36,500, accounts sum to the total. Personal Nov: 5,000 opening movement (bank not yet open at the start). Categories: totals and previous totals equal SQL sums of the underlying records, rows sum to totals, shares ≈ 100 %. Annual: 12 months summing to the year, Nov 80,000 / 35,000, future months marked, future year refused. Statement Parish cash Nov: running balance holds on every line, transfer out −15,000 to the bank on 18 Nov, the void absent, ending 18,500; Personal bank: starts at 0 with the 5,000 opening line, ends at 30,000. Other users / other ledgers → 404 |
| **Property test:** statements = TypeScript engine | 8 seeded random ledgers (negative/positive openings, ~20 % voids, transfers), every account over a random period: starting and ending balance equal `accountBalance`, starting + lines = ending, line count equals posted records plus an in-period opening |
| **Report totals = underlying records** | History export count and totals equal `historyTotals` over the whole filtered set; category and annual totals equal direct SQL sums; CSV row count equals the record count |
| CSV end to end | A title `=HYPERLINK(…)` and notes `+cmd` are exported as `'=HYPERLINK(…)` / `'+cmd`; an export above the limit is refused with the real count; report CSVs carry the reconciliation lines and period metadata |
| Migration 12 on Neon | Applied 2026-12-16; `db:verify` 14/14; through the app login: Parish cash Nov 10,000 → 18,500 (5 lines), Personal bank 0 → 30,000 with the opening line first |
| Browser E2E (production build, local PostgreSQL 18.7) | 11/11: last month's summary (all figures, by account, footer); its CSV (attachment name, `no-store`, BOM bytes, reconciliation lines); categories (totals, 100 %, previous October total from SQL); statement (account switch, running balance ends at the ending balance, line links); in-period opening line; annual (Nov row, CSV row); custom period keeps the report kind (Oct–Nov compares with Aug–Sep), invalid period notice; History CSV = on-screen filters (record count, filters line, only expenses); a typed `=1+2` title exported as `'=1+2`; API (JSON, 404 ×2, 422 ×3); 320 px no page overflow on all four reports |
| Fixed during the part | The statement table on phones needed sideways scrolling; it now stacks lines. Account names in the by-account table wrapped to three lines; the name column has a minimum width |
| Regression | On the final build: Part 4 E2E 15/15, Part 5 13/13, Part 6 14/14, Part 7 15/15, Part 8 16/16; all app logs clean |
| Totals | 465 tests; typecheck ✔; lint ✔; build ✔ |

#### Part 10 — Mobile/PWA, hardening, testing and launch readiness ✅ (real-device and owner checks pending)

**Goal:** safe to put on the Father's phone and into production.

**Scope delivered**

1. **PWA (spec §8):**
   - **Manifest:** `app/manifest.ts` (standalone, starts on `/dashboard`, brand blue), with 192/512 "any" and 512 maskable icons, the iOS `apple-icon.png` and `icon.svg`. The icons are generated from one SVG master by `scripts/pwa/generate-icons.mjs`. There is also iOS web-app metadata.
   - **Service worker (`public/sw.js`):** it precaches **only** a public allowlist (offline page, icons, manifest). Page loads always go to the network, and only a failed one gets the self-contained `offline.html`. Every other request (pages' data, Server Actions, `/api`, auth, reports, exports) is untouched and never cached. It is served `no-store` with its own CSP, and registered only in production on secure origins.
   - **Offline:** `experimental.useOffline` keeps navigations and Server Actions pending while offline and retries them once the connection returns. Buttons keep showing "Saving…", so nothing looks saved before it is: creates are idempotent and edits are versioned, so a retry can't duplicate. An offline banner (`useOffline`) tells the user.
   - **Settings → Install on your phone:** a real install button where the browser supports it, plus manual Android (Chrome) and iPhone (Safari) steps, and an honest note that records are never stored on the device.
   - The proxy lets the public PWA files through without a session.
2. **Security (spec §14):**
   - **Headers on every response:** Content-Security-Policy (`default-src 'self'`, same-origin scripts, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`, plus `upgrade-insecure-requests` on HTTPS), HSTS on HTTPS deployments, COOP, nosniff, `X-Frame-Options: DENY`, Referrer-Policy and Permissions-Policy. There is no `X-Powered-By`.
   - **CSP and nonces:** nonce-based CSP is **incompatible with Partial Prerendering** (Next.js CSP guide), so inline scripts are allowed while every other vector stays closed (D85).
   - **Rate limits:** per-user limits in the database (migration 13, `api.consume_rate_limit`) on exports (10/min), reports (30/min), summary (60/min) and history (120/min). Over the limit gives 429 with `Retry-After`.
   - **Sign-out:** it now ends with a **full page load** (also after a password change), so the client router's in-memory copies of private pages are gone. Back can't show them.
   - **Caching:** private pages and APIs are verified `no-store`/`private`, never `public`.
3. **Accessibility pass (spec §13):** axe-core (WCAG 2.0/2.1/2.2 A and AA) on 13 main screens plus sign-in, in light **and** dark. It found two real issues, both fixed:
   - Scrollable tables weren't keyboard-reachable; they are now focusable, labelled regions.
   - The amount field's "LKR" prefix lacked contrast in dark mode.

   The test also checks that dialogs return focus to their opener.
4. **Playwright E2E (`tests/e2e`, 24 tests):** they run on the **production build** against a throwaway real PostgreSQL 18.7 with migrations and seed, using the installed Chrome. Command: `npm run build && npm run test:e2e`.
5. **Backups:**
   - `npm run db:backup` takes one consistent snapshot of every application table: exact PostgreSQL JSON (no float conversion), with checksums and balances, gzip and AES-256-GCM.
   - `npm run db:restore-drill` restores into a throwaway PostgreSQL 18.7 and proves table checksums, balances and row level security.
   - `npm run db:restore` is a guarded real restore: only into a new **empty** database, explicit target URL and `--confirm`, verified afterwards.
   - The loader inserts in foreign-key order with all constraints active, so it works for Neon's non-superuser owner.
6. **Runbooks:** `docs/runbooks/deployment.md` (environments, settings, release, smoke test, rollback, launch checklist) and `docs/runbooks/backup-restore.md` (Neon restore window plus daily encrypted backups, monthly drill with log, restore paths, incident steps).

**§16 acceptance (P0) and verification record**

| §16 item | Evidence |
|---|---|
| Login with valid invitation credentials | E2E `auth`: invite link → set password → dashboard with the invited name; the link works once. Parts 4–5 E2E: correct ledger list |
| Unauthenticated page/API | E2E: a revoked session redirects to sign-in and the API gives 401 (`no-store`); proxy and API tests (Part 4) |
| Forged ledger id / another owner's record | Database security tests (Part 3), service tests in every part (404, empty), statement/report/export 404 for another ledger |
| Password reset | E2E `auth`: reset link sets a new password, the old one stops working; one generic wrong-password message |
| 10,000 + 80,000 − 35,000 = 55,000 (net 45,000) | Unit, database, seed, dashboard, report tests; E2E `records` (report + CSV) |
| New account mid-month at 5,000 | Opening movement, not income: engine unit test, summary and report tests on the seed |
| Transfer between cash and bank | Accounts move, ledger total unchanged: Part 7 tests; E2E `records` |
| Void expense | Excluded, balance recalculated, audit kept: Parts 6–7 tests; E2E `records` |
| Duplicate submission / network retry | Exactly one row: idempotency and concurrency tests, double-click E2Es; **offline save retried once after reconnect** (E2E `pwa-security`, one row) |
| Stale edit | 409, nothing overwritten: Parts 6–7 tests and E2Es |
| Invalid decimal / future date / wrong category or ledger | Rejected on the right field by schemas and the database (Parts 5–7) |
| Archived account/category | Not offered for new entries; reports keep them (Parts 5, 7, 9) |
| Search and combined filters | 40 random combinations = reference, stable pagination with ties and concurrent inserts, exports = the whole filtered set (Parts 8–9); E2E search and History CSV |
| CSV with `=`, `+`, `-`, `@` | Unit tests plus end to end (`'=HYPERLINK`, `'+cmd`, typed `=1+2`) |
| Receipt access | P1, not built |
| Phone 320px, tablet, desktop | E2E `mobile` (Pixel 7; bottom nav, ≥ 44 px targets, 10 screens no overflow), `tablet` (768 and 1024 wide), part E2Es at 320 px |
| Light/dark/keyboard/screen reader | E2E `a11y`: axe, no serious or critical issues, light and dark; focus restore; chart table views; contrast tests (Part 1) |
| Offline and sign-out | E2E: offline banner, save waits with no false success, offline page from the worker, the worker never caches private pages; sign-out full reload, Back shows no private page; `no-store` on private pages |
| Backup restore | `backup.test.ts` (two real servers: exact round trip incl. the max amount and Sinhala text, password hashes verify, wrong passphrase and tampering refused, refuses non-empty target, detects a differing restore). **Real drill of Neon on 2026-12-18: PASS** (12 tables, 59 rows, 4 accounts, row level security) |

| Check | Result |
|---|---|
| Migration 13 on Neon | Applied 2026-12-18; `db:verify` 14/14 |
| Playwright E2E (production build) | **24/24**: a11y 4, auth 5, PWA/security 6, records 5, mobile 3, tablet 1 |
| Earlier browser suites on the final build | Recorded below |
| Bugs found and fixed | (1) Embedded PostgreSQL test clusters were created in the Windows code page (WIN1252), not UTF-8 like Neon, so Sinhala text failed; all clusters are now UTF-8, and every database test passes on UTF-8. (2) Backup ordering depended on collation; now byte-wise (`C`). (3) Scrollable tables weren't keyboard-reachable (axe). (4) "LKR" prefix contrast in dark mode (axe). (5) A soft-navigation sign-out left private pages in memory; it is now a full reload |
| Totals | 469 tests (unit + database) ✔; 24 E2E ✔; typecheck ✔; lint ✔; build ✔ |

**Still required before claiming launch readiness** (cannot be done from this machine):
- Install and use on the Father's **real Android phone and iPhone**: install, home-screen start, sign-in, entry, rotation, dark mode, offline banner, sign-out.
- **Owner acceptance** of the daily and monthly flows.
- A **clean production database** (D61), hosting, domain and HTTPS, with backups scheduled (runbooks).

## Appendix A — Full supplied Tailwind CSS v4 theme

Place the following user-supplied theme in `src/app/globals.css`. Formatting is normalized but original values and semantic mappings are retained. Validate compilation and contrast during implementation.

> **v1.2:** done in Part 1. This block appears verbatim as Section 1 of `src/app/globals.css`. Documented additions follow it in Section 2 (see `docs/THEME.md`).

```css
@import "tailwindcss";

@custom-variant dark (&:is(.dark *));

:root {
  --background: oklch(1.0000 0 0);
  --foreground: oklch(0.1884 0.0128 248.5103);
  --card: oklch(0.9784 0.0011 197.1387);
  --card-foreground: oklch(0.1884 0.0128 248.5103);
  --popover: oklch(1.0000 0 0);
  --popover-foreground: oklch(0.1884 0.0128 248.5103);
  --primary: oklch(0.6723 0.1606 244.9955);
  --primary-foreground: oklch(1.0000 0 0);
  --secondary: oklch(0.1884 0.0128 248.5103);
  --secondary-foreground: oklch(1.0000 0 0);
  --muted: oklch(0.9222 0.0013 286.3737);
  --muted-foreground: oklch(0.1884 0.0128 248.5103);
  --accent: oklch(0.9392 0.0166 250.8453);
  --accent-foreground: oklch(0.6723 0.1606 244.9955);
  --destructive: oklch(0.6188 0.2376 25.7658);
  --destructive-foreground: oklch(1.0000 0 0);
  --border: oklch(0.9317 0.0118 231.6594);
  --input: oklch(0.9809 0.0025 228.7836);
  --ring: oklch(0.6818 0.1584 243.3540);
  --chart-1: oklch(0.6723 0.1606 244.9955);
  --chart-2: oklch(0.6907 0.1554 160.3454);
  --chart-3: oklch(0.8214 0.1600 82.5337);
  --chart-4: oklch(0.7064 0.1822 151.7125);
  --chart-5: oklch(0.5919 0.2186 10.5826);
  --sidebar: oklch(0.9784 0.0011 197.1387);
  --sidebar-foreground: oklch(0.1884 0.0128 248.5103);
  --sidebar-primary: oklch(0.6723 0.1606 244.9955);
  --sidebar-primary-foreground: oklch(1.0000 0 0);
  --sidebar-accent: oklch(0.9392 0.0166 250.8453);
  --sidebar-accent-foreground: oklch(0.6723 0.1606 244.9955);
  --sidebar-border: oklch(0.9271 0.0101 238.5177);
  --sidebar-ring: oklch(0.6818 0.1584 243.3540);
  --font-sans: Open Sans, sans-serif;
  --font-serif: Georgia, serif;
  --font-mono: Menlo, monospace;
  --radius: 1.3rem;
  --shadow-x: 0px;
  --shadow-y: 2px;
  --shadow-blur: 0px;
  --shadow-spread: 0px;
  --shadow-opacity: 0;
  --shadow-color: rgba(29,161,242,0.15);
  --shadow-2xs: 0px 2px 0px 0px hsl(202.8169 89.1213% 53.1373% / 0.00);
  --shadow-xs: 0px 2px 0px 0px hsl(202.8169 89.1213% 53.1373% / 0.00);
  --shadow-sm: 0px 2px 0px 0px hsl(202.8169 89.1213% 53.1373% / 0.00), 0px 1px 2px -1px hsl(202.8169 89.1213% 53.1373% / 0.00);
  --shadow: 0px 2px 0px 0px hsl(202.8169 89.1213% 53.1373% / 0.00), 0px 1px 2px -1px hsl(202.8169 89.1213% 53.1373% / 0.00);
  --shadow-md: 0px 2px 0px 0px hsl(202.8169 89.1213% 53.1373% / 0.00), 0px 2px 4px -1px hsl(202.8169 89.1213% 53.1373% / 0.00);
  --shadow-lg: 0px 2px 0px 0px hsl(202.8169 89.1213% 53.1373% / 0.00), 0px 4px 6px -1px hsl(202.8169 89.1213% 53.1373% / 0.00);
  --shadow-xl: 0px 2px 0px 0px hsl(202.8169 89.1213% 53.1373% / 0.00), 0px 8px 10px -1px hsl(202.8169 89.1213% 53.1373% / 0.00);
  --shadow-2xl: 0px 2px 0px 0px hsl(202.8169 89.1213% 53.1373% / 0.00);
  --tracking-normal: 0em;
  --spacing: 0.25rem;
}

.dark {
  --background: oklch(0 0 0);
  --foreground: oklch(0.9328 0.0025 228.7857);
  --card: oklch(0.2097 0.0080 274.5332);
  --card-foreground: oklch(0.8853 0 0);
  --popover: oklch(0 0 0);
  --popover-foreground: oklch(0.9328 0.0025 228.7857);
  --primary: oklch(0.6692 0.1607 245.0110);
  --primary-foreground: oklch(1.0000 0 0);
  --secondary: oklch(0.9622 0.0035 219.5331);
  --secondary-foreground: oklch(0.1884 0.0128 248.5103);
  --muted: oklch(0.2090 0 0);
  --muted-foreground: oklch(0.5637 0.0078 247.9662);
  --accent: oklch(0.1928 0.0331 242.5459);
  --accent-foreground: oklch(0.6692 0.1607 245.0110);
  --destructive: oklch(0.6188 0.2376 25.7658);
  --destructive-foreground: oklch(1.0000 0 0);
  --border: oklch(0.2674 0.0047 248.0045);
  --input: oklch(0.3020 0.0288 244.8244);
  --ring: oklch(0.6818 0.1584 243.3540);
  --chart-1: oklch(0.6723 0.1606 244.9955);
  --chart-2: oklch(0.6907 0.1554 160.3454);
  --chart-3: oklch(0.8214 0.1600 82.5337);
  --chart-4: oklch(0.7064 0.1822 151.7125);
  --chart-5: oklch(0.5919 0.2186 10.5826);
  --sidebar: oklch(0.2097 0.0080 274.5332);
  --sidebar-foreground: oklch(0.8853 0 0);
  --sidebar-primary: oklch(0.6818 0.1584 243.3540);
  --sidebar-primary-foreground: oklch(0.1884 0.0128 248.5103);
  --sidebar-accent: oklch(0.1928 0.0331 242.5459);
  --sidebar-accent-foreground: oklch(0.6692 0.1607 245.0110);
  --sidebar-border: oklch(0.3795 0.0220 240.5943);
  --sidebar-ring: oklch(0.6818 0.1584 243.3540);
  --font-sans: Open Sans, sans-serif;
  --font-serif: Georgia, serif;
  --font-mono: Menlo, monospace;
  --radius: 1.3rem;
  --shadow-x: 0px;
  --shadow-y: 2px;
  --shadow-blur: 0px;
  --shadow-spread: 0px;
  --shadow-opacity: 0;
  --shadow-color: rgba(29,161,242,0.25);
  --shadow-2xs: 0px 2px 0px 0px hsl(202.8169 89.1213% 53.1373% / 0.00);
  --shadow-xs: 0px 2px 0px 0px hsl(202.8169 89.1213% 53.1373% / 0.00);
  --shadow-sm: 0px 2px 0px 0px hsl(202.8169 89.1213% 53.1373% / 0.00), 0px 1px 2px -1px hsl(202.8169 89.1213% 53.1373% / 0.00);
  --shadow: 0px 2px 0px 0px hsl(202.8169 89.1213% 53.1373% / 0.00), 0px 1px 2px -1px hsl(202.8169 89.1213% 53.1373% / 0.00);
  --shadow-md: 0px 2px 0px 0px hsl(202.8169 89.1213% 53.1373% / 0.00), 0px 2px 4px -1px hsl(202.8169 89.1213% 53.1373% / 0.00);
  --shadow-lg: 0px 2px 0px 0px hsl(202.8169 89.1213% 53.1373% / 0.00), 0px 4px 6px -1px hsl(202.8169 89.1213% 53.1373% / 0.00);
  --shadow-xl: 0px 2px 0px 0px hsl(202.8169 89.1213% 53.1373% / 0.00), 0px 8px 10px -1px hsl(202.8169 89.1213% 53.1373% / 0.00);
  --shadow-2xl: 0px 2px 0px 0px hsl(202.8169 89.1213% 53.1373% / 0.00);
}

@theme inline {
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-card: var(--card);
  --color-card-foreground: var(--card-foreground);
  --color-popover: var(--popover);
  --color-popover-foreground: var(--popover-foreground);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-secondary: var(--secondary);
  --color-secondary-foreground: var(--secondary-foreground);
  --color-muted: var(--muted);
  --color-muted-foreground: var(--muted-foreground);
  --color-accent: var(--accent);
  --color-accent-foreground: var(--accent-foreground);
  --color-destructive: var(--destructive);
  --color-destructive-foreground: var(--destructive-foreground);
  --color-border: var(--border);
  --color-input: var(--input);
  --color-ring: var(--ring);
  --color-chart-1: var(--chart-1);
  --color-chart-2: var(--chart-2);
  --color-chart-3: var(--chart-3);
  --color-chart-4: var(--chart-4);
  --color-chart-5: var(--chart-5);
  --color-sidebar: var(--sidebar);
  --color-sidebar-foreground: var(--sidebar-foreground);
  --color-sidebar-primary: var(--sidebar-primary);
  --color-sidebar-primary-foreground: var(--sidebar-primary-foreground);
  --color-sidebar-accent: var(--sidebar-accent);
  --color-sidebar-accent-foreground: var(--sidebar-accent-foreground);
  --color-sidebar-border: var(--sidebar-border);
  --color-sidebar-ring: var(--sidebar-ring);

  --font-sans: var(--font-sans);
  --font-mono: var(--font-mono);
  --font-serif: var(--font-serif);

  --radius-sm: calc(var(--radius) - 4px);
  --radius-md: calc(var(--radius) - 2px);
  --radius-lg: var(--radius);
  --radius-xl: calc(var(--radius) + 4px);

  --shadow-2xs: var(--shadow-2xs);
  --shadow-xs: var(--shadow-xs);
  --shadow-sm: var(--shadow-sm);
  --shadow: var(--shadow);
  --shadow-md: var(--shadow-md);
  --shadow-lg: var(--shadow-lg);
  --shadow-xl: var(--shadow-xl);
  --shadow-2xl: var(--shadow-2xl);
}

@layer base {
  * {
    @apply border-border outline-ring/50;
  }
  body {
    @apply bg-background text-foreground;
  }
}
```

## Appendix B — AI coding agent implementation brief

Use this Markdown file as the project requirements source. Before editing an existing repository, inspect its current structure, dependencies and environment. Preserve existing working features. For a new repository, initialize Next.js App Router with TypeScript and Tailwind CSS v4; use the complete Appendix A theme and semantic components. Build real authenticated, database-backed functionality, not a static mockup with fake financial data. Use synthetic seed data only for development and tests.

Implementation sequence (v1.2: mapped to the parts in §20):

- [x] Set up the project, environment template, accessible theme and responsive shell. — **Part 1 ✅**
- [x] Implement database migrations, constraints, grants, membership/RLS policies and audited atomic writes. — **Parts 2–3 ✅** (on Neon, v1.4)
- [x] Implement invitation-only login, password reset, verified sessions, protected routes and sign-out. — **Part 4 ✅** (Auth.js, v1.5)
- [x] Implement ledger/account/category management and exact-money parsing/formatting. — **Part 5 ✅** (money in Part 1)
- [x] Implement income, expense, transfer, edit, void, audit and idempotency flows. — **Parts 6–7 ✅**
- [x] Implement real dashboard aggregates, searchable history, filters, pagination and reports. — **Parts 8–9 ✅**
- [x] Implement secure CSV exports and test financial reconciliation. — **Part 9 ✅**
- [x] Implement responsive mobile screens and PWA manifest, icons and safe service worker. — **Part 10 ✅** (verify install on the Father's real phone before claiming support)
- [ ] Add receipt upload and other P1 features after core approval. — after Part 10
- [x] Run typecheck, lint, unit tests, integration/RLS tests, E2E and production build; report actual results. — **every part; full Playwright E2E in Part 10 ✅**
- [x] Write README setup/deployment instructions, database migration instructions, environment requirements, owner provisioning, backup and restore procedure. — **README; runbooks (Parts 4 and 10) ✅**

Do not hardcode credentials, disable RLS, permit public registration, cache private financial data, claim offline persistence when it is absent, fabricate test results, silently combine ledgers, use floating-point calculations for money, or present incomplete placeholder actions as working features. Resolve unclear business requirements conservatively, document assumptions and seek owner approval before production use. Keep the UI simple enough for the intended priest to use without a training manual.

---

End of specification.
