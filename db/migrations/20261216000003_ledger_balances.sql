-- =============================================================================
-- Clergy Ledger · Part 7 · Migration 10: as-of balances (spec §5)
--
--   Account balance(as_of) = opening balance effective by as_of
--                          + posted income  - posted expenses    (through as_of)
--                          + posted transfers in - transfers out (through as_of)
--   Ledger balance(as_of)  = sum of all account balances in the ledger
--
-- An account whose opening date is after as_of contributes zero. Voids are
-- excluded. Same-ledger transfers cancel out in the ledger total. Archived
-- accounts keep counting (spec §5). Uses private.account_balance_minor
-- (migration 6), the single implementation of the account formula.
--
-- Read-only; authorized like every api.* function. Amounts are integer
-- strings so JSON never rounds them.
-- =============================================================================

create or replace function api.ledger_balances(p_ledger_id uuid, p_as_of date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_as_of    date := coalesce(p_as_of, private.local_today());
  v_accounts jsonb;
  v_total    bigint;
begin
  perform private.require_user();
  if not private.can_read_ledger(p_ledger_id) then
    perform private.fail('CLA04', 'Ledger not found.');
  end if;
  if v_as_of > private.local_today() then
    perform private.fail('CLV01', 'Choose today or an earlier date.', 'as_of');
  end if;

  with balances as (
    select a.id,
           a.opening_date <= v_as_of as opened,
           private.account_balance_minor(a.id, v_as_of) as balance
      from public.accounts a
     where a.ledger_id = p_ledger_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
                    'account_id', id,
                    'opened', opened,
                    'balance_minor', balance::text) order by id), '[]'::jsonb),
         coalesce(sum(balance), 0)::bigint
    into v_accounts, v_total
    from balances;

  return jsonb_build_object(
    'as_of', to_char(v_as_of, 'YYYY-MM-DD'),
    'total_minor', v_total::text,
    'accounts', v_accounts);
end;
$$;

comment on function api.ledger_balances(uuid, date) is
  'As-of balances (spec §5) of every account in one readable ledger, plus the ledger total. Default: today (Asia/Colombo).';

revoke all on function api.ledger_balances(uuid, date) from public;
grant execute on function api.ledger_balances(uuid, date) to clergy_app;
