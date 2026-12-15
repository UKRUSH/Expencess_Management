-- =============================================================================
-- Clergy Ledger · Part 4 · Migration 8: credentials for Auth.js (spec §7)
--
-- Platform change (v1.5): sign-in uses Auth.js (next-auth v5, Credentials
-- provider) instead of Neon Auth. Auth.js does not store passwords or provide
-- password reset for credentials, so the database does, without ever exposing
-- secrets to the application role:
--
--   * bcrypt hashes (pgcrypto, cost 12) in private.user_passwords. Hashing and
--     verification happen IN the database; clergy_app can never read a hash.
--   * Invite and reset links use 256-bit random tokens stored only as SHA-256
--     hashes, single-use and short-lived.
--   * Brute-force throttling per email and per client, stored as hashed keys
--     (no raw emails or IPs).
--   * app_users.session_version: Auth.js sessions are signed JWT cookies that
--     can't be revoked individually. The server passes the cookie's version in
--     app.session_version, and private.current_app_user_id() only accepts the
--     user's CURRENT version. Bumping it (password change or reset, "sign out
--     everywhere", disabling) instantly invalidates every older session, at
--     the database level.
--
-- app_users ids are now generated here (no external identity provider).
-- Comments in migrations 2 and 7 that mention Neon Auth are superseded.
-- =============================================================================

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- -----------------------------------------------------------------------------
-- Session version on users
-- -----------------------------------------------------------------------------
alter table public.app_users
  add column session_version integer not null default 1,
  add constraint app_users_session_version_positive check (session_version >= 1);

comment on table public.app_users is
  'App users (invite-only, Auth.js credentials). Provisioned by trusted admins; disabled, never deleted.';
comment on column public.app_users.session_version is
  'Bumped to invalidate all existing sessions (password change/reset, sign out everywhere, disable).';

-- -----------------------------------------------------------------------------
-- Secrets and auth state: private schema, no grants, RLS on as defence in depth
-- -----------------------------------------------------------------------------
create table private.user_passwords (
  user_id       uuid primary key references public.app_users (id) on delete restrict,
  password_hash text not null,
  updated_at    timestamptz not null default now(),
  constraint user_passwords_bcrypt_format
    check (password_hash ~ '^\$2[abxy]\$[0-9]{2}\$[./A-Za-z0-9]{53}$')
);

create table private.auth_tokens (
  token_hash text primary key,
  user_id    uuid not null references public.app_users (id) on delete restrict,
  purpose    text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at    timestamptz,
  constraint auth_tokens_hash_format check (token_hash ~ '^[0-9a-f]{64}$'),
  constraint auth_tokens_purpose_valid check (purpose in ('invite', 'reset')),
  constraint auth_tokens_expiry_valid check (expires_at > created_at)
);
create index auth_tokens_open_idx on private.auth_tokens (user_id, purpose) where used_at is null;

create table private.auth_throttle (
  key               text primary key,
  failures          integer not null default 0,
  window_started_at timestamptz not null default now(),
  locked_until      timestamptz,
  constraint auth_throttle_key_format check (key ~ '^[0-9a-f]{64}$')
);

alter table private.user_passwords enable row level security;
alter table private.auth_tokens enable row level security;
alter table private.auth_throttle enable row level security;
revoke all on private.user_passwords, private.auth_tokens, private.auth_throttle from public;

-- -----------------------------------------------------------------------------
-- Identity: the session version must match (replaces migration 5 definitions)
-- -----------------------------------------------------------------------------
create or replace function private.current_session_version()
returns integer
language sql
stable
set search_path = ''
as $$
  select nullif(pg_catalog.current_setting('app.session_version', true), '')::integer
$$;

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
    and u.session_version = private.current_session_version()
$$;

create or replace function private.can_read_ledger(p_ledger_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.ledger_members m
    where m.ledger_id = p_ledger_id
      and m.user_id = private.current_app_user_id()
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
    select 1 from public.ledger_members m
    where m.ledger_id = p_ledger_id
      and m.user_id = private.current_app_user_id()
      and m.role = 'owner'
  )
$$;

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------
create or replace function private.sha256_hex(p_value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_value, 'UTF8')), 'hex')
$$;

create or replace function private.normalize_email(p_email text)
returns text
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.lower(pg_catalog.btrim(coalesce(p_email, '')))
$$;

-- Throttling. Keys are hashed so the table never holds raw emails or IPs.
create or replace function private.throttle_locked(p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from private.auth_throttle
    where key = private.sha256_hex(p_key) and locked_until > pg_catalog.now()
  )
$$;

create or replace function private.throttle_check(p_key text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_until timestamptz;
begin
  select locked_until into v_until from private.auth_throttle
  where key = private.sha256_hex(p_key) and locked_until > pg_catalog.now();
  if found then
    perform private.fail('CLR01', 'Too many attempts. Please wait a few minutes and try again.',
      null, ceil(extract(epoch from v_until - pg_catalog.now()))::text);
  end if;
end;
$$;

-- Count one event against a key; lock it once p_limit events fall in p_window.
create or replace function private.throttle_hit(p_key text, p_limit integer, p_window interval, p_lock interval)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text := private.sha256_hex(p_key);
  v_row private.auth_throttle;
begin
  insert into private.auth_throttle (key) values (v_key) on conflict (key) do nothing;
  select * into v_row from private.auth_throttle where key = v_key for update;
  if v_row.window_started_at + p_window < pg_catalog.now() then
    v_row.failures := 0;
    v_row.window_started_at := pg_catalog.now();
  end if;
  v_row.failures := v_row.failures + 1;
  update private.auth_throttle set
    failures          = v_row.failures,
    window_started_at = v_row.window_started_at,
    locked_until      = case when v_row.failures >= p_limit
                             then pg_catalog.now() + p_lock else locked_until end
  where key = v_key;
end;
$$;

create or replace function private.throttle_clear(p_key text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from private.auth_throttle where key = private.sha256_hex(p_key)
$$;

-- Password rules. bcrypt only uses the first 72 bytes, so longer is rejected.
create or replace function private.check_password_policy(p_password text, p_email text)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_password is null or pg_catalog.char_length(p_password) < 12 then
    perform private.fail('CLV01', 'Use at least 12 characters.', 'password');
  end if;
  if pg_catalog.octet_length(p_password) > 72 then
    perform private.fail('CLV01', 'This password is too long. Use at most 72 characters.', 'password');
  end if;
  if pg_catalog.lower(p_password) = private.normalize_email(p_email) then
    perform private.fail('CLV01', 'Do not use your email address as your password.', 'password');
  end if;
end;
$$;

-- Stores a new hash and invalidates every existing session. Returns the new version.
create or replace function private.set_password(p_user_id uuid, p_password text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version integer;
begin
  insert into private.user_passwords (user_id, password_hash)
  values (p_user_id, extensions.crypt(p_password, extensions.gen_salt('bf', 12)))
  on conflict (user_id) do update
    set password_hash = excluded.password_hash, updated_at = pg_catalog.now();

  update public.app_users set session_version = session_version + 1
  where id = p_user_id
  returning session_version into v_version;
  return v_version;
end;
$$;

-- New single-use token; earlier open tokens of the same purpose are retired.
create or replace function private.issue_token(p_user_id uuid, p_purpose text, p_ttl interval)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text := pg_catalog.encode(extensions.gen_random_bytes(32), 'hex');
begin
  update private.auth_tokens set used_at = pg_catalog.now()
  where user_id = p_user_id and purpose = p_purpose and used_at is null;

  insert into private.auth_tokens (token_hash, user_id, purpose, expires_at)
  values (private.sha256_hex(v_token), p_user_id, p_purpose, pg_catalog.now() + p_ttl);
  return v_token;
end;
$$;

create or replace function private.identity_json(p_user public.app_users)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'user_id', p_user.id,
    'email', p_user.email,
    'session_version', p_user.session_version,
    'display_name', (select p.display_name from public.profiles p where p.id = p_user.id))
$$;

-- =============================================================================
-- Sign-in API (callable by clergy_app WITHOUT a signed-in user)
-- =============================================================================

-- Returns the identity for valid credentials, otherwise null. Unknown emails
-- cost the same bcrypt work as real ones (no timing oracle). Locked keys raise
-- CLR01 for any email, so a lock reveals nothing about account existence.
-- Failed attempts are RETURNED (not raised) so their throttle counts commit.
create or replace function api.authenticate(p_email text, p_password text, p_client_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email      text := private.normalize_email(p_email);
  v_email_key  text := 'login:email:' || v_email;
  v_client_key text := 'login:client:' || coalesce(nullif(p_client_key, ''), 'unknown');
  v_user       public.app_users;
  v_hash       text;
  v_ok         boolean := false;
begin
  perform private.throttle_check(v_email_key);
  perform private.throttle_check(v_client_key);

  select * into v_user from public.app_users where email = v_email;
  select password_hash into v_hash from private.user_passwords where user_id = v_user.id;

  if v_hash is not null then
    v_ok := extensions.crypt(coalesce(p_password, ''), v_hash) = v_hash;
  else
    perform extensions.crypt(coalesce(p_password, ''), '$2a$12$Cl3rgyLedgerDummySalt.');
  end if;

  if not v_ok or v_user.disabled_at is not null then
    perform private.throttle_hit(v_email_key, 5, interval '15 minutes', interval '15 minutes');
    perform private.throttle_hit(v_client_key, 20, interval '15 minutes', interval '15 minutes');
    return null;
  end if;

  perform private.throttle_clear(v_email_key);
  return private.identity_json(v_user);
end;
$$;

-- Returns a raw reset token for the server to email, or null. The caller must
-- show the same neutral message either way (no account enumeration).
create or replace function api.request_password_reset(p_email text, p_client_key text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email      text := private.normalize_email(p_email);
  v_email_key  text := 'reset:email:' || v_email;
  v_client_key text := 'reset:client:' || coalesce(nullif(p_client_key, ''), 'unknown');
  v_user       public.app_users;
  v_token      text;
begin
  if private.throttle_locked(v_email_key) or private.throttle_locked(v_client_key) then
    return null;
  end if;
  perform private.throttle_hit(v_email_key, 3, interval '1 hour', interval '1 hour');
  perform private.throttle_hit(v_client_key, 10, interval '1 hour', interval '1 hour');

  select * into v_user from public.app_users where email = v_email and disabled_at is null;
  if not found then
    return null;
  end if;

  v_token := private.issue_token(v_user.id, 'reset', interval '30 minutes');
  perform private.write_audit(null, 'app_user', v_user.id, 'update', null,
    jsonb_build_object('event', 'password_reset_requested'));
  return v_token;
end;
$$;

-- For rendering the set-password page: identity if the token is usable, else null.
create or replace function api.check_auth_token(p_token text, p_purpose text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user public.app_users;
begin
  select u.* into v_user
  from private.auth_tokens t
  join public.app_users u on u.id = t.user_id
  where t.token_hash = private.sha256_hex(coalesce(p_token, ''))
    and t.purpose = p_purpose
    and t.used_at is null
    and t.expires_at > pg_catalog.now()
    and u.disabled_at is null;
  if not found then
    return null;
  end if;
  return jsonb_build_object('email', v_user.email,
    'display_name', (select p.display_name from public.profiles p where p.id = v_user.id));
end;
$$;

-- Sets the password from an invite or reset link. Single use; all existing
-- sessions end. The user then signs in with the new password.
create or replace function api.complete_password_token(p_token text, p_purpose text, p_password text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token   private.auth_tokens;
  v_user    public.app_users;
  v_version integer;
begin
  select * into v_token from private.auth_tokens
  where token_hash = private.sha256_hex(coalesce(p_token, '')) and purpose = p_purpose
  for update;
  select * into v_user from public.app_users where id = v_token.user_id;

  if v_token.token_hash is null or v_token.used_at is not null
     or v_token.expires_at <= pg_catalog.now() or v_user.disabled_at is not null then
    perform private.fail('CLV01', 'This link is invalid or has expired. Please request a new one.', 'token');
  end if;

  perform private.check_password_policy(p_password, v_user.email);
  v_version := private.set_password(v_user.id, p_password);

  update private.auth_tokens set used_at = pg_catalog.now()
  where user_id = v_user.id and used_at is null;
  perform private.throttle_clear('login:email:' || v_user.email);

  perform private.write_audit(null, 'app_user', v_user.id, 'update', null,
    jsonb_build_object('event', case p_purpose when 'invite' then 'password_set_from_invite'
                                               else 'password_reset' end,
                       'session_version', v_version));

  select * into v_user from public.app_users where id = v_user.id;
  return private.identity_json(v_user);
end;
$$;

-- =============================================================================
-- Signed-in account API
-- =============================================================================

-- Returns {"ok": true, "session_version": n} or {"ok": false, "field": "current_password"}.
-- A wrong current password is returned (not raised) so its throttle count commits.
create or replace function api.change_password(p_current_password text, p_new_password text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := private.require_user();
  v_key     text := 'password:user:' || v_user_id::text;
  v_user    public.app_users;
  v_hash    text;
  v_version integer;
begin
  perform private.throttle_check(v_key);
  select * into v_user from public.app_users where id = v_user_id;
  select password_hash into v_hash from private.user_passwords where user_id = v_user_id;

  if v_hash is null or extensions.crypt(coalesce(p_current_password, ''), v_hash) <> v_hash then
    perform private.throttle_hit(v_key, 5, interval '15 minutes', interval '15 minutes');
    return jsonb_build_object('ok', false, 'field', 'current_password');
  end if;
  if p_new_password = p_current_password then
    perform private.fail('CLV01', 'Choose a password different from your current one.', 'password');
  end if;
  perform private.check_password_policy(p_new_password, v_user.email);

  v_version := private.set_password(v_user_id, p_new_password);
  perform private.throttle_clear(v_key);
  perform private.write_audit(null, 'app_user', v_user_id, 'update', null,
    jsonb_build_object('event', 'password_changed', 'session_version', v_version));
  return jsonb_build_object('ok', true, 'session_version', v_version);
end;
$$;

-- Ends every session (all devices), including the caller's.
create or replace function api.sign_out_everywhere()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := private.require_user();
  v_version integer;
begin
  update public.app_users set session_version = session_version + 1
  where id = v_user_id
  returning session_version into v_version;
  perform private.write_audit(null, 'app_user', v_user_id, 'update', null,
    jsonb_build_object('event', 'signed_out_everywhere', 'session_version', v_version));
  return jsonb_build_object('session_version', v_version);
end;
$$;

-- =============================================================================
-- Trusted provisioning (owner only)
-- =============================================================================

-- Creates the user and returns a 7-day invite token to send as a link:
--   select private.invite_user('father@example.com', 'Father');
create or replace function private.invite_user(p_email text, p_display_name text default '')
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_user_id uuid := pg_catalog.gen_random_uuid();
begin
  perform private.provision_user(v_user_id, p_email, p_display_name);
  return jsonb_build_object(
    'user_id', v_user_id,
    'invite_token', private.issue_token(v_user_id, 'invite', interval '7 days'));
end;
$$;

-- New invite link for an existing user (the previous one stops working).
create or replace function private.reissue_invite(p_user_id uuid)
returns text
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.app_users where id = p_user_id and disabled_at is null) then
    raise exception 'No active app user %', p_user_id using errcode = 'CLA04';
  end if;
  return private.issue_token(p_user_id, 'invite', interval '7 days');
end;
$$;

-- Disabling now also ends every session immediately.
create or replace function private.set_user_disabled(p_user_id uuid, p_disabled boolean)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_old public.app_users;
  v_row public.app_users;
begin
  select * into v_old from public.app_users where id = p_user_id for update;
  if not found then
    raise exception 'No app user %', p_user_id using errcode = 'CLA04';
  end if;
  update public.app_users set
    disabled_at     = case when p_disabled then coalesce(v_old.disabled_at, pg_catalog.now()) end,
    session_version = v_old.session_version + 1
  where id = p_user_id
  returning * into v_row;
  perform private.write_audit(null, 'app_user', p_user_id,
    case when p_disabled then 'disable' else 'enable' end, to_jsonb(v_old), to_jsonb(v_row));
end;
$$;

-- -----------------------------------------------------------------------------
-- Privileges
-- -----------------------------------------------------------------------------
revoke all on all functions in schema private from public;
revoke all on all functions in schema api from public;
grant execute on all functions in schema api to clergy_app;
