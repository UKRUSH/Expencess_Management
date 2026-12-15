-- =============================================================================
-- Clergy Ledger · Part 2 · Migration 1: foundation
--
-- A private schema for internal helpers. The application role gets EXECUTE
-- only on the specific helpers its RLS policies need (Part 3); everything else
-- here is reachable by the owner only.
--
-- Target: Neon PostgreSQL 18 (tests run on PGlite 0.5.17 = PostgreSQL 18.7).
-- =============================================================================

create schema if not exists private;
revoke all on schema private from public;

comment on schema private is
  'Internal helpers and trigger functions. Owner-only except helpers granted to clergy_app.';

-- -----------------------------------------------------------------------------
-- updated_at maintenance
-- -----------------------------------------------------------------------------
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

comment on function private.set_updated_at() is
  'BEFORE UPDATE trigger: stamps updated_at with the transaction time.';

-- -----------------------------------------------------------------------------
-- Ledger immutability (spec §4: "prevent moving a record between ledgers")
-- -----------------------------------------------------------------------------
create or replace function private.prevent_ledger_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.ledger_id is distinct from old.ledger_id then
    raise exception '%.ledger_id cannot be changed', tg_table_name
      using errcode = 'check_violation',
            hint = 'Records never move between ledgers. Void and re-create instead.';
  end if;
  return new;
end;
$$;

comment on function private.prevent_ledger_change() is
  'BEFORE UPDATE trigger: rejects any change of ledger_id.';

-- -----------------------------------------------------------------------------
-- Append-only audit log (spec §10.1, §14)
-- -----------------------------------------------------------------------------
create or replace function private.prevent_audit_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit_logs is append-only (% rejected)', tg_op
    using errcode = 'restrict_violation';
end;
$$;

comment on function private.prevent_audit_change() is
  'BEFORE UPDATE/DELETE/TRUNCATE trigger: audit records can only be inserted.';

revoke all on all functions in schema private from public;
