-- =============================================================================
-- Clergy Ledger · Part 3 · Migration 6: audited write API (spec §4, §5, §10.2)
--
-- Every financial change goes through these SECURITY DEFINER functions. They
-- run as the owner (bypassing RLS), so EACH ONE authorizes explicitly:
--   1. private.require_user()          active, provisioned user (CLA01)
--   2. ledger write permission          not found / no access look identical (CLA04)
--   3. idempotency claim (creates)      replay returns the original (CLC02 on mismatch)
--   4. row lock + expected version      stale edits are rejected (CLC01)
--   5. dynamic rules                    today/opening date/archived/type (CLV01, CLS01)
--   6. write + audit row                in the same transaction, atomically
-- Static rules (amount range, lengths, allowed values, same-ledger FKs) are
-- enforced by the Part 2 constraints and surface as SQLSTATE 23xxx with the
-- constraint name, which the API maps to fields.
--
-- Create functions return {"record": <row>, "replayed": <bool>}.
-- Other functions return the updated row as jsonb.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Internal helpers
-- -----------------------------------------------------------------------------

-- "Today" for posting rules: Asia/Colombo, independent of server UTC (spec §15).
create or replace function private.local_today()
returns date
language sql
stable
set search_path = ''
as $$
  select (pg_catalog.now() at time zone 'Asia/Colombo')::date
$$;

-- Optional free text: trimmed, blank -> null.
create or replace function private.clean_text(p_value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(pg_catalog.btrim(p_value), '')
$$;

-- Names: trimmed with single internal spaces (matches the *_name_valid checks).
create or replace function private.clean_name(p_value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.regexp_replace(pg_catalog.btrim(coalesce(p_value, '')), '\s+', ' ', 'g')
$$;

-- SHA-256 of the canonical jsonb text (jsonb output has a deterministic key order).
create or replace function private.payload_hash(p_payload jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_payload::text, 'UTF8')), 'hex')
$$;

create or replace function private.write_audit(
  p_ledger_id   uuid,
  p_entity_type text,
  p_entity_id   uuid,
  p_action      text,
  p_before      jsonb,
  p_after       jsonb,
  p_reason      text default null
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_logs
    (ledger_id, actor_id, entity_type, entity_id, action, reason, before_data, after_data)
  values
    (p_ledger_id, private.current_user_id(), p_entity_type, p_entity_id, p_action,
     private.clean_text(p_reason), p_before, p_after)
$$;

-- Caller must own the ledger, and the ledger must be open for changes.
create or replace function private.require_ledger_writer(p_ledger_id uuid)
returns public.ledgers
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_ledger public.ledgers;
begin
  select * into v_ledger from public.ledgers where id = p_ledger_id;
  if not found or not private.can_write_ledger(p_ledger_id) then
    perform private.fail('CLA04', 'Ledger not found.');
  end if;
  if v_ledger.archived_at is not null then
    perform private.fail('CLS01', 'This ledger is archived and cannot be changed.');
  end if;
  return v_ledger;
end;
$$;

create or replace function private.check_version(p_current integer, p_expected integer)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_expected is null then
    perform private.fail('CLV01', 'The record version is required.', 'version');
  end if;
  if p_current <> p_expected then
    perform private.fail('CLC01',
      'This record was changed by someone else. Reload it and try again.',
      'version', p_current::text);
  end if;
end;
$$;

-- Claims a create request id. Returns null when newly claimed, or the id of
-- the resource an identical earlier request created. Concurrent identical
-- requests serialize on the primary key: the second waits for the first to
-- commit, then sees its claim and replays.
create or replace function private.claim_request(
  p_ledger_id   uuid,
  p_actor_id    uuid,
  p_request_id  uuid,
  p_operation   text,
  p_payload     jsonb,
  p_resource_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hash  text := private.payload_hash(p_payload);
  v_claim public.idempotency_requests;
begin
  if p_request_id is null then
    perform private.fail('CLV01', 'A request id is required.', 'client_request_id');
  end if;

  insert into public.idempotency_requests
    (ledger_id, actor_id, request_id, operation, payload_hash, resource_id)
  values
    (p_ledger_id, p_actor_id, p_request_id, p_operation, v_hash, p_resource_id)
  on conflict (ledger_id, actor_id, request_id) do nothing;

  if found then
    return null;
  end if;

  select * into v_claim
  from public.idempotency_requests
  where ledger_id = p_ledger_id and actor_id = p_actor_id and request_id = p_request_id;

  if v_claim.operation <> p_operation or v_claim.payload_hash <> v_hash then
    perform private.fail('CLC02',
      'This request id was already used for a different request.', 'client_request_id');
  end if;
  return v_claim.resource_id;
end;
$$;

-- Account usable for an entry in this ledger. Locked FOR SHARE so it cannot be
-- archived or have its opening date moved until this transaction ends.
create or replace function private.entry_account(
  p_ledger_id    uuid,
  p_account_id   uuid,
  p_column       text,
  p_require_open boolean
)
returns public.accounts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account public.accounts;
begin
  select * into v_account
  from public.accounts
  where id = p_account_id and ledger_id = p_ledger_id
  for share;
  if not found then
    perform private.fail('CLV01', 'Choose an account in this ledger.', p_column);
  end if;
  if p_require_open and v_account.archived_at is not null then
    perform private.fail('CLV01', 'This account is archived. Choose an active account.', p_column);
  end if;
  return v_account;
end;
$$;

create or replace function private.entry_category(
  p_ledger_id    uuid,
  p_category_id  uuid,
  p_kind         text,
  p_require_open boolean
)
returns public.categories
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_category public.categories;
begin
  select * into v_category
  from public.categories
  where id = p_category_id and ledger_id = p_ledger_id
  for share;
  if not found then
    perform private.fail('CLV01', 'Choose a category in this ledger.', 'category_id');
  end if;
  if v_category.kind <> p_kind then
    perform private.fail('CLV01',
      format('Choose an %s category.', p_kind), 'category_id');
  end if;
  if p_require_open and v_category.archived_at is not null then
    perform private.fail('CLV01', 'This category is archived. Choose an active category.', 'category_id');
  end if;
  return v_category;
end;
$$;

-- Posting date rules: required, not in the future, not before the account opened.
create or replace function private.check_entry_date(
  p_date    date,
  p_column  text,
  p_account public.accounts
)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_date is null then
    perform private.fail('CLV01', 'Enter a date.', p_column);
  end if;
  if p_date > private.local_today() then
    perform private.fail('CLV01', 'The date cannot be in the future.', p_column);
  end if;
  if p_date < p_account.opening_date then
    perform private.fail('CLV01',
      format('The date cannot be before %s opened.', p_account.name),
      p_column, p_account.opening_date::text);
  end if;
end;
$$;

-- Account balance per spec §5 from posted records (as of a date, or all time).
create or replace function private.account_balance_minor(p_account_id uuid, p_as_of date default null)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select (
      coalesce((select a.opening_balance_minor from public.accounts a
                where a.id = p_account_id
                  and (p_as_of is null or a.opening_date <= p_as_of)), 0)
    + coalesce((select sum(case t.type when 'income' then t.amount_minor else -t.amount_minor end)
                from public.transactions t
                where t.account_id = p_account_id and t.status = 'posted'
                  and (p_as_of is null or t.transaction_date <= p_as_of)), 0)
    + coalesce((select sum(x.amount_minor) from public.transfers x
                where x.to_account_id = p_account_id and x.status = 'posted'
                  and (p_as_of is null or x.transfer_date <= p_as_of)), 0)
    - coalesce((select sum(x.amount_minor) from public.transfers x
                where x.from_account_id = p_account_id and x.status = 'posted'
                  and (p_as_of is null or x.transfer_date <= p_as_of)), 0)
  )::bigint
$$;

-- =============================================================================
-- Transactions (income / expense)
-- =============================================================================

create or replace function api.create_transaction(
  p_ledger_id        uuid,
  p_request_id       uuid,
  p_type             text,
  p_account_id       uuid,
  p_category_id      uuid,
  p_amount_minor     bigint,
  p_transaction_date date,
  p_title            text default null,
  p_notes            text default null,
  p_payment_method   text default null,
  p_reference        text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor    uuid := private.require_user();
  v_id       uuid := pg_catalog.gen_random_uuid();
  v_existing uuid;
  v_account  public.accounts;
  v_category public.categories;
  v_row      public.transactions;
begin
  perform private.require_ledger_writer(p_ledger_id);

  v_existing := private.claim_request(p_ledger_id, v_actor, p_request_id, 'transaction.create',
    jsonb_build_object(
      'type', p_type, 'account_id', p_account_id, 'category_id', p_category_id,
      'amount_minor', p_amount_minor::text, 'transaction_date', p_transaction_date,
      'title', private.clean_text(p_title), 'notes', private.clean_text(p_notes),
      'payment_method', p_payment_method, 'reference', private.clean_text(p_reference)),
    v_id);
  if v_existing is not null then
    select * into v_row from public.transactions where id = v_existing;
    return jsonb_build_object('record', to_jsonb(v_row), 'replayed', true);
  end if;

  if p_type is null or p_type not in ('income', 'expense') then
    perform private.fail('CLV01', 'Choose income or expense.', 'type');
  end if;
  if p_amount_minor is null then
    perform private.fail('CLV01', 'Enter an amount.', 'amount_minor');
  end if;
  v_account  := private.entry_account(p_ledger_id, p_account_id, 'account_id', true);
  v_category := private.entry_category(p_ledger_id, p_category_id, p_type, true);
  perform private.check_entry_date(p_transaction_date, 'transaction_date', v_account);

  insert into public.transactions (
    id, ledger_id, account_id, category_id, type, amount_minor, transaction_date,
    title, notes, payment_method, reference, category_name_snapshot,
    created_by, client_request_id
  ) values (
    v_id, p_ledger_id, v_account.id, v_category.id, p_type, p_amount_minor, p_transaction_date,
    private.clean_text(p_title), private.clean_text(p_notes), p_payment_method,
    private.clean_text(p_reference), v_category.name, v_actor, p_request_id
  )
  returning * into v_row;

  perform private.write_audit(p_ledger_id, 'transaction', v_id, 'create', null, to_jsonb(v_row));
  return jsonb_build_object('record', to_jsonb(v_row), 'replayed', false);
end;
$$;

-- Full replacement of the editable fields. Type and ledger never change: a
-- wrong type is corrected by voiding and re-entering. An unchanged archived
-- account/category may be kept (spec §15 "Archive").
create or replace function api.update_transaction(
  p_id               uuid,
  p_expected_version integer,
  p_account_id       uuid,
  p_category_id      uuid,
  p_amount_minor     bigint,
  p_transaction_date date,
  p_title            text default null,
  p_notes            text default null,
  p_payment_method   text default null,
  p_reference        text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old      public.transactions;
  v_row      public.transactions;
  v_account  public.accounts;
  v_category public.categories;
begin
  perform private.require_user();
  select * into v_old from public.transactions where id = p_id for update;
  if not found or not private.can_write_ledger(v_old.ledger_id) then
    perform private.fail('CLA04', 'Entry not found.');
  end if;
  perform private.require_ledger_writer(v_old.ledger_id);
  if v_old.status <> 'posted' then
    perform private.fail('CLS01', 'A voided entry cannot be edited.');
  end if;
  perform private.check_version(v_old.version, p_expected_version);

  if p_amount_minor is null then
    perform private.fail('CLV01', 'Enter an amount.', 'amount_minor');
  end if;
  v_account := private.entry_account(v_old.ledger_id, p_account_id, 'account_id',
                                     p_account_id is distinct from v_old.account_id);
  v_category := private.entry_category(v_old.ledger_id, p_category_id, v_old.type,
                                       p_category_id is distinct from v_old.category_id);
  if p_transaction_date is distinct from v_old.transaction_date
     or p_account_id is distinct from v_old.account_id then
    perform private.check_entry_date(p_transaction_date, 'transaction_date', v_account);
  end if;

  if v_old.account_id = p_account_id
     and v_old.category_id = p_category_id
     and v_old.amount_minor = p_amount_minor
     and v_old.transaction_date = p_transaction_date
     and v_old.title is not distinct from private.clean_text(p_title)
     and v_old.notes is not distinct from private.clean_text(p_notes)
     and v_old.payment_method is not distinct from p_payment_method
     and v_old.reference is not distinct from private.clean_text(p_reference) then
    return to_jsonb(v_old);  -- nothing changed: no new version, no audit row
  end if;

  update public.transactions set
    account_id             = v_account.id,
    category_id            = v_category.id,
    amount_minor           = p_amount_minor,
    transaction_date       = p_transaction_date,
    title                  = private.clean_text(p_title),
    notes                  = private.clean_text(p_notes),
    payment_method         = p_payment_method,
    reference              = private.clean_text(p_reference),
    category_name_snapshot = case when v_category.id = v_old.category_id
                                  then v_old.category_name_snapshot else v_category.name end,
    version                = v_old.version + 1
  where id = p_id
  returning * into v_row;

  perform private.write_audit(v_row.ledger_id, 'transaction', p_id, 'update', to_jsonb(v_old), to_jsonb(v_row));
  return to_jsonb(v_row);
end;
$$;

create or replace function api.void_transaction(
  p_id               uuid,
  p_expected_version integer,
  p_reason           text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_user();
  v_old   public.transactions;
  v_row   public.transactions;
begin
  select * into v_old from public.transactions where id = p_id for update;
  if not found or not private.can_write_ledger(v_old.ledger_id) then
    perform private.fail('CLA04', 'Entry not found.');
  end if;
  perform private.require_ledger_writer(v_old.ledger_id);
  if v_old.status <> 'posted' then
    perform private.fail('CLS01', 'This entry is already void.');
  end if;
  perform private.check_version(v_old.version, p_expected_version);
  if private.clean_text(p_reason) is null then
    perform private.fail('CLV01', 'Enter a reason for voiding this entry.', 'void_reason');
  end if;

  update public.transactions set
    status      = 'void',
    void_reason = private.clean_text(p_reason),
    voided_at   = pg_catalog.now(),
    voided_by   = v_actor,
    version     = v_old.version + 1
  where id = p_id
  returning * into v_row;

  perform private.write_audit(v_row.ledger_id, 'transaction', p_id, 'void',
                              to_jsonb(v_old), to_jsonb(v_row), p_reason);
  return to_jsonb(v_row);
end;
$$;

-- =============================================================================
-- Transfers (same ledger, never income/expense)
-- =============================================================================

create or replace function api.create_transfer(
  p_ledger_id       uuid,
  p_request_id      uuid,
  p_from_account_id uuid,
  p_to_account_id   uuid,
  p_amount_minor    bigint,
  p_transfer_date   date,
  p_notes           text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor    uuid := private.require_user();
  v_id       uuid := pg_catalog.gen_random_uuid();
  v_existing uuid;
  v_from     public.accounts;
  v_to       public.accounts;
  v_row      public.transfers;
begin
  perform private.require_ledger_writer(p_ledger_id);

  v_existing := private.claim_request(p_ledger_id, v_actor, p_request_id, 'transfer.create',
    jsonb_build_object(
      'from_account_id', p_from_account_id, 'to_account_id', p_to_account_id,
      'amount_minor', p_amount_minor::text, 'transfer_date', p_transfer_date,
      'notes', private.clean_text(p_notes)),
    v_id);
  if v_existing is not null then
    select * into v_row from public.transfers where id = v_existing;
    return jsonb_build_object('record', to_jsonb(v_row), 'replayed', true);
  end if;

  if p_amount_minor is null then
    perform private.fail('CLV01', 'Enter an amount.', 'amount_minor');
  end if;
  if p_from_account_id is not distinct from p_to_account_id then
    perform private.fail('CLV01', 'Choose two different accounts.', 'to_account_id');
  end if;
  v_from := private.entry_account(p_ledger_id, p_from_account_id, 'from_account_id', true);
  v_to   := private.entry_account(p_ledger_id, p_to_account_id, 'to_account_id', true);
  perform private.check_entry_date(p_transfer_date, 'transfer_date', v_from);
  perform private.check_entry_date(p_transfer_date, 'transfer_date', v_to);

  insert into public.transfers (
    id, ledger_id, from_account_id, to_account_id, amount_minor, transfer_date,
    notes, created_by, client_request_id
  ) values (
    v_id, p_ledger_id, v_from.id, v_to.id, p_amount_minor, p_transfer_date,
    private.clean_text(p_notes), v_actor, p_request_id
  )
  returning * into v_row;

  perform private.write_audit(p_ledger_id, 'transfer', v_id, 'create', null, to_jsonb(v_row));
  return jsonb_build_object('record', to_jsonb(v_row), 'replayed', false);
end;
$$;

create or replace function api.update_transfer(
  p_id               uuid,
  p_expected_version integer,
  p_from_account_id  uuid,
  p_to_account_id    uuid,
  p_amount_minor     bigint,
  p_transfer_date    date,
  p_notes            text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old  public.transfers;
  v_row  public.transfers;
  v_from public.accounts;
  v_to   public.accounts;
begin
  perform private.require_user();
  select * into v_old from public.transfers where id = p_id for update;
  if not found or not private.can_write_ledger(v_old.ledger_id) then
    perform private.fail('CLA04', 'Transfer not found.');
  end if;
  perform private.require_ledger_writer(v_old.ledger_id);
  if v_old.status <> 'posted' then
    perform private.fail('CLS01', 'A voided transfer cannot be edited.');
  end if;
  perform private.check_version(v_old.version, p_expected_version);

  if p_amount_minor is null then
    perform private.fail('CLV01', 'Enter an amount.', 'amount_minor');
  end if;
  if p_from_account_id is not distinct from p_to_account_id then
    perform private.fail('CLV01', 'Choose two different accounts.', 'to_account_id');
  end if;
  v_from := private.entry_account(v_old.ledger_id, p_from_account_id, 'from_account_id',
                                  p_from_account_id is distinct from v_old.from_account_id);
  v_to   := private.entry_account(v_old.ledger_id, p_to_account_id, 'to_account_id',
                                  p_to_account_id is distinct from v_old.to_account_id);
  if p_transfer_date is distinct from v_old.transfer_date
     or p_from_account_id is distinct from v_old.from_account_id
     or p_to_account_id is distinct from v_old.to_account_id then
    perform private.check_entry_date(p_transfer_date, 'transfer_date', v_from);
    perform private.check_entry_date(p_transfer_date, 'transfer_date', v_to);
  end if;

  if v_old.from_account_id = p_from_account_id
     and v_old.to_account_id = p_to_account_id
     and v_old.amount_minor = p_amount_minor
     and v_old.transfer_date = p_transfer_date
     and v_old.notes is not distinct from private.clean_text(p_notes) then
    return to_jsonb(v_old);
  end if;

  update public.transfers set
    from_account_id = v_from.id,
    to_account_id   = v_to.id,
    amount_minor    = p_amount_minor,
    transfer_date   = p_transfer_date,
    notes           = private.clean_text(p_notes),
    version         = v_old.version + 1
  where id = p_id
  returning * into v_row;

  perform private.write_audit(v_row.ledger_id, 'transfer', p_id, 'update', to_jsonb(v_old), to_jsonb(v_row));
  return to_jsonb(v_row);
end;
$$;

create or replace function api.void_transfer(
  p_id               uuid,
  p_expected_version integer,
  p_reason           text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_user();
  v_old   public.transfers;
  v_row   public.transfers;
begin
  select * into v_old from public.transfers where id = p_id for update;
  if not found or not private.can_write_ledger(v_old.ledger_id) then
    perform private.fail('CLA04', 'Transfer not found.');
  end if;
  perform private.require_ledger_writer(v_old.ledger_id);
  if v_old.status <> 'posted' then
    perform private.fail('CLS01', 'This transfer is already void.');
  end if;
  perform private.check_version(v_old.version, p_expected_version);
  if private.clean_text(p_reason) is null then
    perform private.fail('CLV01', 'Enter a reason for voiding this transfer.', 'void_reason');
  end if;

  update public.transfers set
    status      = 'void',
    void_reason = private.clean_text(p_reason),
    voided_at   = pg_catalog.now(),
    voided_by   = v_actor,
    version     = v_old.version + 1
  where id = p_id
  returning * into v_row;

  perform private.write_audit(v_row.ledger_id, 'transfer', p_id, 'void',
                              to_jsonb(v_old), to_jsonb(v_row), p_reason);
  return to_jsonb(v_row);
end;
$$;

-- =============================================================================
-- Accounts
-- =============================================================================

create or replace function api.create_account(
  p_ledger_id             uuid,
  p_request_id            uuid,
  p_name                  text,
  p_type                  text,
  p_opening_balance_minor bigint,
  p_opening_date          date
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor    uuid := private.require_user();
  v_id       uuid := pg_catalog.gen_random_uuid();
  v_existing uuid;
  v_row      public.accounts;
begin
  perform private.require_ledger_writer(p_ledger_id);

  v_existing := private.claim_request(p_ledger_id, v_actor, p_request_id, 'account.create',
    jsonb_build_object(
      'name', private.clean_name(p_name), 'type', p_type,
      'opening_balance_minor', coalesce(p_opening_balance_minor, 0)::text,
      'opening_date', p_opening_date),
    v_id);
  if v_existing is not null then
    select * into v_row from public.accounts where id = v_existing;
    return jsonb_build_object('record', to_jsonb(v_row), 'replayed', true);
  end if;

  if private.clean_name(p_name) = '' then
    perform private.fail('CLV01', 'Enter an account name.', 'name');
  end if;
  if p_opening_date is null then
    perform private.fail('CLV01', 'Enter the opening date.', 'opening_date');
  end if;
  if p_opening_date > private.local_today() then
    perform private.fail('CLV01', 'The opening date cannot be in the future.', 'opening_date');
  end if;

  insert into public.accounts (id, ledger_id, name, type, opening_balance_minor, opening_date)
  values (v_id, p_ledger_id, private.clean_name(p_name), p_type,
          coalesce(p_opening_balance_minor, 0), p_opening_date)
  returning * into v_row;

  perform private.write_audit(p_ledger_id, 'account', v_id, 'create', null, to_jsonb(v_row));
  return jsonb_build_object('record', to_jsonb(v_row), 'replayed', false);
end;
$$;

-- Rename and/or change type. Opening values change only via correct_account_opening.
create or replace function api.update_account(
  p_id               uuid,
  p_expected_version integer,
  p_name             text,
  p_type             text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.accounts;
  v_row public.accounts;
begin
  perform private.require_user();
  select * into v_old from public.accounts where id = p_id for update;
  if not found or not private.can_write_ledger(v_old.ledger_id) then
    perform private.fail('CLA04', 'Account not found.');
  end if;
  perform private.require_ledger_writer(v_old.ledger_id);
  perform private.check_version(v_old.version, p_expected_version);
  if private.clean_name(p_name) = '' then
    perform private.fail('CLV01', 'Enter an account name.', 'name');
  end if;

  if v_old.name = private.clean_name(p_name) and v_old.type = p_type then
    return to_jsonb(v_old);
  end if;

  update public.accounts set
    name    = private.clean_name(p_name),
    type    = p_type,
    version = v_old.version + 1
  where id = p_id
  returning * into v_row;

  perform private.write_audit(v_row.ledger_id, 'account', p_id, 'update', to_jsonb(v_old), to_jsonb(v_row));
  return to_jsonb(v_row);
end;
$$;

-- Archiving never writes anything off. A non-zero balance must be acknowledged
-- explicitly (spec §5); the account keeps counting in every total.
create or replace function api.archive_account(
  p_id                  uuid,
  p_expected_version    integer,
  p_acknowledge_balance boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old     public.accounts;
  v_row     public.accounts;
  v_balance bigint;
begin
  perform private.require_user();
  select * into v_old from public.accounts where id = p_id for update;
  if not found or not private.can_write_ledger(v_old.ledger_id) then
    perform private.fail('CLA04', 'Account not found.');
  end if;
  perform private.require_ledger_writer(v_old.ledger_id);
  if v_old.archived_at is not null then
    perform private.fail('CLS01', 'This account is already archived.');
  end if;
  perform private.check_version(v_old.version, p_expected_version);

  v_balance := private.account_balance_minor(p_id);
  if v_balance <> 0 and not coalesce(p_acknowledge_balance, false) then
    perform private.fail('CLV01',
      'This account still has a balance. Confirm that you want to archive it anyway.',
      'acknowledge_balance', v_balance::text);
  end if;

  update public.accounts set archived_at = pg_catalog.now(), version = v_old.version + 1
  where id = p_id
  returning * into v_row;

  perform private.write_audit(v_row.ledger_id, 'account', p_id, 'archive', to_jsonb(v_old), to_jsonb(v_row),
    case when v_balance <> 0 then format('Archived with remaining balance %s (minor units)', v_balance) end);
  return to_jsonb(v_row);
end;
$$;

create or replace function api.unarchive_account(p_id uuid, p_expected_version integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.accounts;
  v_row public.accounts;
begin
  perform private.require_user();
  select * into v_old from public.accounts where id = p_id for update;
  if not found or not private.can_write_ledger(v_old.ledger_id) then
    perform private.fail('CLA04', 'Account not found.');
  end if;
  perform private.require_ledger_writer(v_old.ledger_id);
  if v_old.archived_at is null then
    perform private.fail('CLS01', 'This account is not archived.');
  end if;
  perform private.check_version(v_old.version, p_expected_version);

  update public.accounts set archived_at = null, version = v_old.version + 1
  where id = p_id
  returning * into v_row;

  perform private.write_audit(v_row.ledger_id, 'account', p_id, 'unarchive', to_jsonb(v_old), to_jsonb(v_row));
  return to_jsonb(v_row);
end;
$$;

-- Audited correction of the opening balance/date (spec §5). The new opening
-- date may not leave posted entries dated before the account existed.
create or replace function api.correct_account_opening(
  p_id                    uuid,
  p_expected_version      integer,
  p_opening_balance_minor bigint,
  p_opening_date          date,
  p_reason                text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old      public.accounts;
  v_row      public.accounts;
  v_earliest date;
begin
  perform private.require_user();
  select * into v_old from public.accounts where id = p_id for update;
  if not found or not private.can_write_ledger(v_old.ledger_id) then
    perform private.fail('CLA04', 'Account not found.');
  end if;
  perform private.require_ledger_writer(v_old.ledger_id);
  perform private.check_version(v_old.version, p_expected_version);

  if private.clean_text(p_reason) is null then
    perform private.fail('CLV01', 'Enter a reason for this correction.', 'reason');
  end if;
  if p_opening_balance_minor is null then
    perform private.fail('CLV01', 'Enter the opening balance.', 'opening_balance_minor');
  end if;
  if p_opening_date is null then
    perform private.fail('CLV01', 'Enter the opening date.', 'opening_date');
  end if;
  if p_opening_date > private.local_today() then
    perform private.fail('CLV01', 'The opening date cannot be in the future.', 'opening_date');
  end if;

  select min(d) into v_earliest from (
    select t.transaction_date as d from public.transactions t
     where t.account_id = p_id and t.status = 'posted'
    union all
    select x.transfer_date from public.transfers x
     where (x.from_account_id = p_id or x.to_account_id = p_id) and x.status = 'posted'
  ) entries;
  if v_earliest is not null and p_opening_date > v_earliest then
    perform private.fail('CLV01',
      'The opening date cannot be after the first entry on this account.',
      'opening_date', v_earliest::text);
  end if;

  if v_old.opening_balance_minor = p_opening_balance_minor and v_old.opening_date = p_opening_date then
    return to_jsonb(v_old);
  end if;

  update public.accounts set
    opening_balance_minor = p_opening_balance_minor,
    opening_date          = p_opening_date,
    version               = v_old.version + 1
  where id = p_id
  returning * into v_row;

  perform private.write_audit(v_row.ledger_id, 'account', p_id, 'correct_opening',
                              to_jsonb(v_old), to_jsonb(v_row), p_reason);
  return to_jsonb(v_row);
end;
$$;

-- =============================================================================
-- Categories
-- =============================================================================

create or replace function api.create_category(
  p_ledger_id  uuid,
  p_request_id uuid,
  p_name       text,
  p_kind       text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor    uuid := private.require_user();
  v_id       uuid := pg_catalog.gen_random_uuid();
  v_existing uuid;
  v_row      public.categories;
begin
  perform private.require_ledger_writer(p_ledger_id);

  v_existing := private.claim_request(p_ledger_id, v_actor, p_request_id, 'category.create',
    jsonb_build_object('name', private.clean_name(p_name), 'kind', p_kind),
    v_id);
  if v_existing is not null then
    select * into v_row from public.categories where id = v_existing;
    return jsonb_build_object('record', to_jsonb(v_row), 'replayed', true);
  end if;

  if private.clean_name(p_name) = '' then
    perform private.fail('CLV01', 'Enter a category name.', 'name');
  end if;

  insert into public.categories (id, ledger_id, name, kind)
  values (v_id, p_ledger_id, private.clean_name(p_name), p_kind)
  returning * into v_row;

  perform private.write_audit(p_ledger_id, 'category', v_id, 'create', null, to_jsonb(v_row));
  return jsonb_build_object('record', to_jsonb(v_row), 'replayed', false);
end;
$$;

-- Renaming keeps history: entries keep their category_name_snapshot.
create or replace function api.rename_category(p_id uuid, p_expected_version integer, p_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.categories;
  v_row public.categories;
begin
  perform private.require_user();
  select * into v_old from public.categories where id = p_id for update;
  if not found or not private.can_write_ledger(v_old.ledger_id) then
    perform private.fail('CLA04', 'Category not found.');
  end if;
  perform private.require_ledger_writer(v_old.ledger_id);
  perform private.check_version(v_old.version, p_expected_version);
  if private.clean_name(p_name) = '' then
    perform private.fail('CLV01', 'Enter a category name.', 'name');
  end if;
  if v_old.name = private.clean_name(p_name) then
    return to_jsonb(v_old);
  end if;

  update public.categories set name = private.clean_name(p_name), version = v_old.version + 1
  where id = p_id
  returning * into v_row;

  perform private.write_audit(v_row.ledger_id, 'category', p_id, 'update', to_jsonb(v_old), to_jsonb(v_row));
  return to_jsonb(v_row);
end;
$$;

create or replace function api.archive_category(p_id uuid, p_expected_version integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.categories;
  v_row public.categories;
begin
  perform private.require_user();
  select * into v_old from public.categories where id = p_id for update;
  if not found or not private.can_write_ledger(v_old.ledger_id) then
    perform private.fail('CLA04', 'Category not found.');
  end if;
  perform private.require_ledger_writer(v_old.ledger_id);
  if v_old.archived_at is not null then
    perform private.fail('CLS01', 'This category is already archived.');
  end if;
  perform private.check_version(v_old.version, p_expected_version);

  update public.categories set archived_at = pg_catalog.now(), version = v_old.version + 1
  where id = p_id
  returning * into v_row;

  perform private.write_audit(v_row.ledger_id, 'category', p_id, 'archive', to_jsonb(v_old), to_jsonb(v_row));
  return to_jsonb(v_row);
end;
$$;

create or replace function api.unarchive_category(p_id uuid, p_expected_version integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.categories;
  v_row public.categories;
begin
  perform private.require_user();
  select * into v_old from public.categories where id = p_id for update;
  if not found or not private.can_write_ledger(v_old.ledger_id) then
    perform private.fail('CLA04', 'Category not found.');
  end if;
  perform private.require_ledger_writer(v_old.ledger_id);
  if v_old.archived_at is null then
    perform private.fail('CLS01', 'This category is not archived.');
  end if;
  perform private.check_version(v_old.version, p_expected_version);

  update public.categories set archived_at = null, version = v_old.version + 1
  where id = p_id
  returning * into v_row;

  perform private.write_audit(v_row.ledger_id, 'category', p_id, 'unarchive', to_jsonb(v_old), to_jsonb(v_row));
  return to_jsonb(v_row);
end;
$$;

-- -----------------------------------------------------------------------------
-- Privileges: the app may call api.* and nothing else in private.
-- -----------------------------------------------------------------------------
revoke all on all functions in schema private from public;
revoke all on all functions in schema api from public;
grant execute on all functions in schema api to clergy_app;
grant execute on function
  private.current_user_id(),
  private.current_app_user_id(),
  private.can_read_ledger(uuid)
to clergy_app;
