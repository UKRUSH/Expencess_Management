-- =============================================================================
-- Clergy Ledger · Part 2 · Migration 3: money and audit tables
--   transactions, transfers, audit_logs, idempotency_requests   (spec §10.1)
--
-- Static integrity lives here: positive amounts, allowed values, consistent
-- void metadata, and same-ledger references through composite foreign keys.
-- Rules that depend on other rows or on "today" (date not before account
-- opening, no future postings, archived objects not usable for new entries)
-- are enforced by the audited write functions in Part 3 (spec §10.2).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- transactions: income and expense entries
-- -----------------------------------------------------------------------------
create table public.transactions (
  id                     uuid primary key default gen_random_uuid(),
  ledger_id              uuid not null references public.ledgers (id) on delete restrict,
  account_id             uuid not null,
  category_id            uuid not null,
  type                   text not null,
  amount_minor           bigint not null,
  transaction_date       date not null,
  title                  text,
  notes                  text,
  payment_method         text,
  reference              text,
  category_name_snapshot text not null,
  status                 text not null default 'posted',
  void_reason            text,
  voided_at              timestamptz,
  voided_by              uuid references public.app_users (id) on delete restrict,
  created_by             uuid not null references public.app_users (id) on delete restrict,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  version                integer not null default 1,
  client_request_id      uuid not null,

  -- Account must belong to the same ledger.
  constraint transactions_account_same_ledger_fkey
    foreign key (ledger_id, account_id)
    references public.accounts (ledger_id, id) on delete restrict,
  -- Category must belong to the same ledger AND match the type
  -- (income -> income category, expense -> expense category).
  constraint transactions_category_same_ledger_kind_fkey
    foreign key (ledger_id, category_id, type)
    references public.categories (ledger_id, id, kind) on delete restrict,
  -- Target for the P1 receipts same-ledger foreign key.
  constraint transactions_ledger_id_id_key unique (ledger_id, id),
  -- A create request id is used once per ledger (idempotency, spec §4).
  constraint transactions_client_request_key unique (ledger_id, client_request_id),

  constraint transactions_type_valid check (type in ('income', 'expense')),
  -- Direction comes from type; stored amounts are always positive (spec §4).
  constraint transactions_amount_range
    check (amount_minor > 0 and amount_minor <= 99999999999999),
  constraint transactions_date_range check (transaction_date >= date '1900-01-01'),
  constraint transactions_title_valid
    check (title is null or (char_length(title) <= 120 and btrim(title) <> '')),
  constraint transactions_notes_length
    check (notes is null or (char_length(notes) <= 2000 and btrim(notes) <> '')),
  constraint transactions_payment_method_valid
    check (payment_method is null
           or payment_method in ('cash', 'bank_transfer', 'cheque', 'other')),
  constraint transactions_reference_valid
    check (reference is null or (char_length(reference) <= 120 and btrim(reference) <> '')),
  constraint transactions_category_snapshot_valid
    check (char_length(category_name_snapshot) between 1 and 80),
  constraint transactions_status_valid check (status in ('posted', 'void')),
  constraint transactions_void_metadata
    check (
      (status = 'posted' and void_reason is null and voided_at is null and voided_by is null)
      or
      (status = 'void' and voided_at is not null and voided_by is not null
       and void_reason is not null and char_length(void_reason) <= 500
       and btrim(void_reason) <> '')
    ),
  constraint transactions_version_positive check (version >= 1)
);

comment on table public.transactions is
  'Income/expense entries. Posted records are voided, never deleted (spec §4).';
comment on column public.transactions.amount_minor is
  'Positive amount in minor units (cents). Direction is given by type.';
comment on column public.transactions.category_name_snapshot is
  'Category label at posting time, so history keeps its wording after renames.';
comment on column public.transactions.version is
  'Optimistic concurrency: edits and voids must supply the current version (HTTP 409 otherwise).';

create trigger transactions_set_updated_at
  before update on public.transactions
  for each row execute function private.set_updated_at();

create trigger transactions_prevent_ledger_change
  before update on public.transactions
  for each row execute function private.prevent_ledger_change();

alter table public.transactions enable row level security;

-- -----------------------------------------------------------------------------
-- transfers: same-ledger movement between two accounts; never income/expense
-- -----------------------------------------------------------------------------
create table public.transfers (
  id                uuid primary key default gen_random_uuid(),
  ledger_id         uuid not null references public.ledgers (id) on delete restrict,
  from_account_id   uuid not null,
  to_account_id     uuid not null,
  amount_minor      bigint not null,
  transfer_date     date not null,
  notes             text,
  status            text not null default 'posted',
  void_reason       text,
  voided_at         timestamptz,
  voided_by         uuid references public.app_users (id) on delete restrict,
  created_by        uuid not null references public.app_users (id) on delete restrict,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  version           integer not null default 1,
  client_request_id uuid not null,

  constraint transfers_from_account_same_ledger_fkey
    foreign key (ledger_id, from_account_id)
    references public.accounts (ledger_id, id) on delete restrict,
  constraint transfers_to_account_same_ledger_fkey
    foreign key (ledger_id, to_account_id)
    references public.accounts (ledger_id, id) on delete restrict,
  constraint transfers_ledger_id_id_key unique (ledger_id, id),
  constraint transfers_client_request_key unique (ledger_id, client_request_id),

  constraint transfers_distinct_accounts check (from_account_id <> to_account_id),
  constraint transfers_amount_range
    check (amount_minor > 0 and amount_minor <= 99999999999999),
  constraint transfers_date_range check (transfer_date >= date '1900-01-01'),
  constraint transfers_notes_length
    check (notes is null or (char_length(notes) <= 2000 and btrim(notes) <> '')),
  constraint transfers_status_valid check (status in ('posted', 'void')),
  constraint transfers_void_metadata
    check (
      (status = 'posted' and void_reason is null and voided_at is null and voided_by is null)
      or
      (status = 'void' and voided_at is not null and voided_by is not null
       and void_reason is not null and char_length(void_reason) <= 500
       and btrim(void_reason) <> '')
    ),
  constraint transfers_version_positive check (version >= 1)
);

comment on table public.transfers is
  'Same-ledger transfers. Debit source, credit destination; excluded from income/expense.';

create trigger transfers_set_updated_at
  before update on public.transfers
  for each row execute function private.set_updated_at();

create trigger transfers_prevent_ledger_change
  before update on public.transfers
  for each row execute function private.prevent_ledger_change();

alter table public.transfers enable row level security;

-- -----------------------------------------------------------------------------
-- audit_logs: append-only history of every financial and membership change
-- -----------------------------------------------------------------------------
create table public.audit_logs (
  id          bigint generated always as identity primary key,
  ledger_id   uuid references public.ledgers (id) on delete restrict,
  actor_id    uuid references public.app_users (id) on delete restrict,
  entity_type text not null,
  entity_id   uuid not null,
  action      text not null,
  reason      text,
  before_data jsonb,
  after_data  jsonb,
  created_at  timestamptz not null default now(),

  constraint audit_logs_entity_type_valid
    check (entity_type in ('app_user', 'profile', 'ledger', 'ledger_member', 'account',
                           'category', 'transaction', 'transfer')),
  constraint audit_logs_action_valid
    check (action in ('create', 'update', 'void', 'archive', 'unarchive',
                      'correct_opening', 'grant', 'revoke', 'disable', 'enable')),
  -- Everything except user/profile events belongs to a ledger.
  constraint audit_logs_ledger_required
    check (entity_type in ('app_user', 'profile') or ledger_id is not null),
  constraint audit_logs_reason_valid
    check (reason is null or (char_length(reason) <= 500 and btrim(reason) <> '')),
  constraint audit_logs_has_data check (before_data is not null or after_data is not null)
);

comment on table public.audit_logs is
  'Append-only audit trail (spec §14). actor_id is null only for trusted provisioning jobs.';

create trigger audit_logs_prevent_update_delete
  before update or delete on public.audit_logs
  for each row execute function private.prevent_audit_change();

create trigger audit_logs_prevent_truncate
  before truncate on public.audit_logs
  for each statement execute function private.prevent_audit_change();

alter table public.audit_logs enable row level security;

-- -----------------------------------------------------------------------------
-- idempotency_requests: replay protection for create operations (spec §4, §10.2)
-- One request id per actor and ledger across ALL operation types: reusing an id
-- for a different operation or payload is a conflict.
-- -----------------------------------------------------------------------------
create table public.idempotency_requests (
  ledger_id    uuid not null references public.ledgers (id) on delete restrict,
  actor_id     uuid not null references public.app_users (id) on delete restrict,
  request_id   uuid not null,
  operation    text not null,
  payload_hash text not null,
  resource_id  uuid not null,
  created_at   timestamptz not null default now(),

  primary key (ledger_id, actor_id, request_id),
  constraint idempotency_requests_operation_valid
    check (operation in ('transaction.create', 'transfer.create',
                         'account.create', 'category.create')),
  constraint idempotency_requests_payload_hash_format
    check (payload_hash ~ '^[0-9a-f]{64}$')
);

comment on column public.idempotency_requests.payload_hash is
  'SHA-256 (hex) of the canonical request payload; a mismatch on replay is rejected.';

alter table public.idempotency_requests enable row level security;
