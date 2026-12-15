-- =============================================================================
-- Clergy Ledger · Part 3 · Migration 5: access control (spec §7, §10.3)
--
-- Model (Neon + Neon Auth, server-side data access):
--   * Migrations and provisioning run as the database owner (neondb_owner on
--     Neon, which has BYPASSRLS). The application NEVER uses the owner.
--   * The application runs as `clergy_app`: no BYPASSRLS, owns nothing, and gets
--     only the grants below. Deployment creates a LOGIN role that is a member
--     of clergy_app (docs/runbooks, Part 4). No password lives in migrations.
--   * Per request the server verifies the Neon Auth session, then in the SAME
--     transaction runs:  select set_config('app.user_id', '<verified uuid>', true)
--     (transaction-local, safe with Neon's pooled connections). Every policy
--     derives the user from that value through private.current_app_user_id(),
--     which also requires an active row in app_users (the invite allowlist).
--   * clergy_app can READ through RLS but cannot write financial tables at all.
--     All writes go through the audited SECURITY DEFINER functions in schema
--     `api` (migration 6), which authorize explicitly.
--
-- Hardening path: private.current_user_id() is the single place to switch to
-- database-verified JWT claims (pg_session_jwt) later without touching policies.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Runtime role (roles are cluster-level; create once, idempotently)
-- -----------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'clergy_app') then
    create role clergy_app nologin nobypassrls;
  end if;
end;
$$;

comment on role clergy_app is
  'Clergy Ledger application role: reads through RLS, writes only via api.* functions.';

create schema if not exists api;
revoke all on schema api from public;
comment on schema api is
  'Audited write functions callable by clergy_app. Each authorizes the caller explicitly.';

-- -----------------------------------------------------------------------------
-- Error helper. Stable SQLSTATEs the API layer maps to HTTP (spec §11):
--   CLA01 401 not signed in / not allowed      CLA04 404 not found or no access
--   CLC01 409 stale version                    CLC02 409 request id reused
--   CLS01 409 record state forbids the change  CLV01 422 validation (COLUMN = field)
-- -----------------------------------------------------------------------------
create or replace function private.fail(
  p_code    text,
  p_message text,
  p_column  text default null,
  p_detail  text default null
)
returns void
language plpgsql
set search_path = ''
as $$
begin
  raise exception using
    errcode = p_code,
    message = p_message,
    column  = coalesce(p_column, ''),
    detail  = coalesce(p_detail, '');
end;
$$;

-- -----------------------------------------------------------------------------
-- Identity
-- -----------------------------------------------------------------------------

-- Raw user id set by the server for this transaction (null when unset).
create or replace function private.current_user_id()
returns uuid
language sql
stable
set search_path = ''
as $$
  select nullif(pg_catalog.current_setting('app.user_id', true), '')::uuid
$$;

-- The same id, but only if it belongs to an active, provisioned user.
create or replace function private.current_app_user_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select u.id
  from public.app_users u
  where u.id = private.current_user_id()
    and u.disabled_at is null
$$;

-- Raises CLA01 unless an active, provisioned user is set.
create or replace function private.require_user()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_app_user_id();
begin
  if v_user is null then
    perform private.fail('CLA01', 'You are not signed in or your access has been removed.');
  end if;
  return v_user;
end;
$$;

-- -----------------------------------------------------------------------------
-- Ledger permissions. P0: only 'owner' may read or write. 'assistant' and
-- 'auditor' are reserved (P2): extend ONLY these two functions to enable them.
-- SECURITY DEFINER so membership checks don't recurse through RLS.
-- -----------------------------------------------------------------------------
create or replace function private.can_read_ledger(p_ledger_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.ledger_members m
    join public.app_users u on u.id = m.user_id
    where m.ledger_id = p_ledger_id
      and m.user_id = private.current_user_id()
      and u.disabled_at is null
      and m.role = 'owner'
  )
$$;

create or replace function private.can_write_ledger(p_ledger_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.ledger_members m
    join public.app_users u on u.id = m.user_id
    where m.ledger_id = p_ledger_id
      and m.user_id = private.current_user_id()
      and u.disabled_at is null
      and m.role = 'owner'
  )
$$;

-- -----------------------------------------------------------------------------
-- Least-privilege grants
-- -----------------------------------------------------------------------------

-- Nobody gets anything by default. If Neon's Data API roles are ever created,
-- they start with nothing too (spec §7: no direct database API access).
revoke all on all tables in schema public from public;
revoke create on schema public from public;
do $$
declare
  r text;
begin
  foreach r in array array['anonymous', 'authenticated'] loop
    if exists (select 1 from pg_catalog.pg_roles where rolname = r) then
      execute format('revoke all on all tables in schema public from %I', r);
    end if;
  end loop;
end;
$$;

-- Functions are executable by PUBLIC by default: lock both schemas down, now
-- and for functions created later by this owner.
revoke all on all functions in schema private from public;
revoke all on all functions in schema api from public;
alter default privileges in schema private revoke execute on functions from public;
alter default privileges in schema api revoke execute on functions from public;

grant usage on schema public, private, api to clergy_app;

-- Reads (always filtered by the policies below).
grant select on
  public.app_users,
  public.profiles,
  public.ledgers,
  public.ledger_members,
  public.accounts,
  public.categories,
  public.transactions,
  public.transfers,
  public.audit_logs
to clergy_app;

-- The only direct write: a user's own display preferences.
grant update (display_name, timezone, language, theme) on public.profiles to clergy_app;

-- Helpers the policies call (evaluated with the caller's privileges).
grant execute on function
  private.current_user_id(),
  private.current_app_user_id(),
  private.can_read_ledger(uuid)
to clergy_app;

-- idempotency_requests: no grant at all (api functions only).

-- -----------------------------------------------------------------------------
-- Row level security policies (RLS was enabled on every table in Part 2)
-- -----------------------------------------------------------------------------
create policy app_users_select_self on public.app_users
  for select to clergy_app
  using (id = (select private.current_app_user_id()));

create policy profiles_select_self on public.profiles
  for select to clergy_app
  using (id = (select private.current_app_user_id()));

create policy profiles_update_self on public.profiles
  for update to clergy_app
  using (id = (select private.current_app_user_id()))
  with check (id = (select private.current_app_user_id()));

create policy ledgers_select_member on public.ledgers
  for select to clergy_app
  using (private.can_read_ledger(id));

create policy ledger_members_select_member on public.ledger_members
  for select to clergy_app
  using (private.can_read_ledger(ledger_id));

create policy accounts_select_member on public.accounts
  for select to clergy_app
  using (private.can_read_ledger(ledger_id));

create policy categories_select_member on public.categories
  for select to clergy_app
  using (private.can_read_ledger(ledger_id));

create policy transactions_select_member on public.transactions
  for select to clergy_app
  using (private.can_read_ledger(ledger_id));

create policy transfers_select_member on public.transfers
  for select to clergy_app
  using (private.can_read_ledger(ledger_id));

-- Ledger history for members; own profile/user events otherwise.
create policy audit_logs_select_member on public.audit_logs
  for select to clergy_app
  using (
    (ledger_id is not null and private.can_read_ledger(ledger_id))
    or (ledger_id is null and entity_id = (select private.current_app_user_id()))
  );
