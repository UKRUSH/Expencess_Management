-- =============================================================================
-- Clergy Ledger · Part 2 · Migration 2: core tables
--   app_users, profiles, ledgers, ledger_members, accounts, categories (spec §10.1)
--
-- Conventions
--   * UUID primary keys (gen_random_uuid, core since PG 13).
--   * timestamptz for system times; date for calendar (posting/opening) dates.
--   * Money is bigint minor units (cents). Bound: ±99,999,999,999,999
--     (= LKR 999,999,999,999.99, src/lib/money MAX_AMOUNT_MINOR). Below 2^53,
--     so every stored value is exact in JavaScript too.
--   * Names are stored canonical: trimmed, single internal spaces, 1-80 chars.
--   * Every constraint is named <table>_<rule> so tests and the API can map them.
--   * RLS is enabled on every table at creation. With no policies, a non-owner
--     role sees nothing until Part 3 adds explicit grants and policies.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- app_users: the invite allowlist. id = the Neon Auth user id
-- (neon_auth."user".id, uuid). Rows are created only by trusted provisioning
-- (spec §2), so someone who signs up in Neon Auth without a row here gets no
-- access. Deliberately no foreign key into the managed neon_auth schema: its
-- maintenance must never block or cascade into financial records. Users are
-- disabled, never deleted, because audit and financial rows reference them.
-- -----------------------------------------------------------------------------
create table public.app_users (
  id          uuid primary key,
  email       text not null,
  created_at  timestamptz not null default now(),
  disabled_at timestamptz,

  constraint app_users_email_valid
    check (char_length(email) <= 254
           and email = lower(btrim(email))
           and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')
);

create unique index app_users_email_key on public.app_users (email);

comment on table public.app_users is
  'Invite allowlist. id equals the Neon Auth user id. Provisioned by trusted admins only; disabled, never deleted.';

alter table public.app_users enable row level security;

-- -----------------------------------------------------------------------------
-- profiles: one row per app user (own-profile access only, Part 3)
-- -----------------------------------------------------------------------------
create table public.profiles (
  id           uuid primary key references public.app_users (id) on delete cascade,
  display_name text not null default '',
  timezone     text not null default 'Asia/Colombo',
  language     text not null default 'en',
  theme        text not null default 'system',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),

  constraint profiles_display_name_valid
    check (char_length(display_name) <= 80
           and display_name = regexp_replace(btrim(display_name), '\s+', ' ', 'g')),
  constraint profiles_timezone_format
    check (timezone ~ '^[A-Za-z][A-Za-z0-9_+-]*(/[A-Za-z0-9_+-]+){0,2}$'),
  constraint profiles_language_valid check (language in ('en', 'si')),
  constraint profiles_theme_valid    check (theme in ('system', 'light', 'dark'))
);

comment on table public.profiles is 'Per-user preferences. id = app_users.id.';
comment on column public.profiles.timezone is 'IANA zone; default dates use Asia/Colombo (spec §15).';

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

alter table public.profiles enable row level security;

-- -----------------------------------------------------------------------------
-- ledgers: Personal and Parish books are fully separate (spec §5)
-- -----------------------------------------------------------------------------
create table public.ledgers (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  kind        text not null,
  currency    text not null default 'LKR',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  archived_at timestamptz,

  constraint ledgers_name_valid
    check (char_length(name) between 1 and 80
           and name = regexp_replace(btrim(name), '\s+', ' ', 'g')),
  constraint ledgers_kind_valid    check (kind in ('personal', 'parish')),
  constraint ledgers_currency_lkr  check (currency = 'LKR')
);

comment on table public.ledgers is 'A separate set of books. Never aggregated with other ledgers.';
comment on column public.ledgers.currency is 'Fixed to LKR in the MVP; no conversion.';

create trigger ledgers_set_updated_at
  before update on public.ledgers
  for each row execute function private.set_updated_at();

alter table public.ledgers enable row level security;

-- -----------------------------------------------------------------------------
-- ledger_members: who may use which ledger. P0 uses 'owner' only; the other
-- roles are reserved for P2 and grant nothing until policies say so.
-- -----------------------------------------------------------------------------
create table public.ledger_members (
  ledger_id  uuid not null references public.ledgers (id) on delete restrict,
  user_id    uuid not null references public.app_users (id) on delete restrict,
  role       text not null default 'owner',
  created_at timestamptz not null default now(),

  primary key (ledger_id, user_id),
  constraint ledger_members_role_valid check (role in ('owner', 'assistant', 'auditor'))
);

comment on table public.ledger_members is
  'Ledger membership. Changed only by trusted provisioning (spec §2), never self-assigned.';

alter table public.ledger_members enable row level security;

-- -----------------------------------------------------------------------------
-- accounts: cash / bank / other, with a signed opening balance (spec §5)
-- -----------------------------------------------------------------------------
create table public.accounts (
  id                    uuid primary key default gen_random_uuid(),
  ledger_id             uuid not null references public.ledgers (id) on delete restrict,
  name                  text not null,
  type                  text not null,
  opening_balance_minor bigint not null default 0,
  opening_date          date not null,
  archived_at           timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  version               integer not null default 1,

  -- Target of same-ledger composite foreign keys from transactions/transfers.
  constraint accounts_ledger_id_id_key unique (ledger_id, id),
  constraint accounts_name_valid
    check (char_length(name) between 1 and 80
           and name = regexp_replace(btrim(name), '\s+', ' ', 'g')),
  constraint accounts_type_valid check (type in ('cash', 'bank', 'other')),
  constraint accounts_opening_balance_range
    check (opening_balance_minor between -99999999999999 and 99999999999999),
  constraint accounts_opening_date_range check (opening_date >= date '1900-01-01'),
  constraint accounts_version_positive check (version >= 1)
);

comment on table public.accounts is
  'Cash/bank accounts. Balances are always derived from records, never stored (spec §10.2).';
comment on column public.accounts.opening_balance_minor is
  'Signed opening balance in minor units (cents). Shown as an opening movement, never as income.';
comment on column public.accounts.archived_at is
  'Archived accounts cannot take new entries but still count in historical and current totals.';

-- One active account per name (case-insensitive) within a ledger.
create unique index accounts_active_name_key
  on public.accounts (ledger_id, lower(name))
  where archived_at is null;

create trigger accounts_set_updated_at
  before update on public.accounts
  for each row execute function private.set_updated_at();

create trigger accounts_prevent_ledger_change
  before update on public.accounts
  for each row execute function private.prevent_ledger_change();

alter table public.accounts enable row level security;

-- -----------------------------------------------------------------------------
-- categories: separate income / expense lists per ledger (spec §5)
-- -----------------------------------------------------------------------------
create table public.categories (
  id          uuid primary key default gen_random_uuid(),
  ledger_id   uuid not null references public.ledgers (id) on delete restrict,
  name        text not null,
  kind        text not null,
  archived_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  version     integer not null default 1,

  -- Target of the composite FK that forces a transaction's type to match its category.
  constraint categories_ledger_id_id_kind_key unique (ledger_id, id, kind),
  constraint categories_name_valid
    check (char_length(name) between 1 and 80
           and name = regexp_replace(btrim(name), '\s+', ' ', 'g')),
  constraint categories_kind_valid check (kind in ('income', 'expense')),
  constraint categories_version_positive check (version >= 1)
);

comment on table public.categories is
  'Income/expense categories. Used categories are archived, never deleted.';

-- Active names are unique per ledger and kind, ignoring case (spacing is already
-- canonical through categories_name_valid).
create unique index categories_active_name_key
  on public.categories (ledger_id, kind, lower(name))
  where archived_at is null;

create trigger categories_set_updated_at
  before update on public.categories
  for each row execute function private.set_updated_at();

create trigger categories_prevent_ledger_change
  before update on public.categories
  for each row execute function private.prevent_ledger_change();

alter table public.categories enable row level security;
