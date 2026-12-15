-- =============================================================================
-- Clergy Ledger · Part 3 · Migration 7: trusted provisioning (spec §2, §14)
--
-- Invite-only access is granted here, by a trusted administrator connected as
-- the database owner, never through the application:
--
--   1. Create the person in Neon Auth (console, or
--      `neon neon-auth user create --email ...`) and copy the user id.
--   2. select private.provision_user('<neon auth user id>', 'father@example.com', 'Father');
--   3. select private.create_ledger('Parish', 'parish');   -- returns the ledger id
--   4. select private.grant_ledger_role('<ledger id>', '<user id>', 'owner');
--
-- These functions are NOT granted to clergy_app. Every change is audited with
-- actor_id = null (trusted provisioning, spec §10.1).
-- =============================================================================

create or replace function private.provision_user(
  p_user_id      uuid,
  p_email        text,
  p_display_name text default ''
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_user public.app_users;
begin
  if p_user_id is null then
    raise exception 'p_user_id (the Neon Auth user id) is required' using errcode = 'CLV01';
  end if;

  insert into public.app_users (id, email)
  values (p_user_id, pg_catalog.lower(pg_catalog.btrim(p_email)))
  returning * into v_user;

  insert into public.profiles (id, display_name)
  values (p_user_id, private.clean_name(p_display_name));

  perform private.write_audit(null, 'app_user', p_user_id, 'create', null, to_jsonb(v_user));
end;
$$;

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
  update public.app_users
     set disabled_at = case when p_disabled then coalesce(v_old.disabled_at, pg_catalog.now()) end
   where id = p_user_id
  returning * into v_row;
  perform private.write_audit(null, 'app_user', p_user_id,
    case when p_disabled then 'disable' else 'enable' end, to_jsonb(v_old), to_jsonb(v_row));
end;
$$;

create or replace function private.create_ledger(p_name text, p_kind text)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_row public.ledgers;
begin
  insert into public.ledgers (name, kind)
  values (private.clean_name(p_name), p_kind)
  returning * into v_row;
  perform private.write_audit(v_row.id, 'ledger', v_row.id, 'create', null, to_jsonb(v_row));
  return v_row.id;
end;
$$;

create or replace function private.grant_ledger_role(
  p_ledger_id uuid,
  p_user_id   uuid,
  p_role      text default 'owner'
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_old public.ledger_members;
  v_row public.ledger_members;
begin
  select * into v_old from public.ledger_members
   where ledger_id = p_ledger_id and user_id = p_user_id
   for update;

  insert into public.ledger_members (ledger_id, user_id, role)
  values (p_ledger_id, p_user_id, p_role)
  on conflict (ledger_id, user_id) do update set role = excluded.role
  returning * into v_row;

  if v_old is distinct from v_row then
    perform private.write_audit(p_ledger_id, 'ledger_member', p_user_id, 'grant',
      case when v_old.user_id is null then null else to_jsonb(v_old) end, to_jsonb(v_row));
  end if;
end;
$$;

create or replace function private.revoke_ledger_role(p_ledger_id uuid, p_user_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_old public.ledger_members;
begin
  delete from public.ledger_members
   where ledger_id = p_ledger_id and user_id = p_user_id
  returning * into v_old;
  if found then
    perform private.write_audit(p_ledger_id, 'ledger_member', p_user_id, 'revoke', to_jsonb(v_old), null);
  end if;
end;
$$;

revoke all on function
  private.provision_user(uuid, text, text),
  private.set_user_disabled(uuid, boolean),
  private.create_ledger(text, text),
  private.grant_ledger_role(uuid, uuid, text),
  private.revoke_ledger_role(uuid, uuid)
from public;
