-- =============================================================================
-- Clergy Ledger · Part 6 · Migration 9: current account balances (read-only)
--
-- The entry form warns when an expense would take an account below zero
-- (spec §4: warn, MVP permits negative balances). That needs each account's
-- current balance, computed from posted records with the §5 formula
-- (private.account_balance_minor, migration 6: opening + income - expense
-- + transfers in - transfers out; voids excluded).
--
-- clergy_app cannot call private.*, so this authorized wrapper returns the
-- balances of ONE ledger the caller may read. Amounts are returned as integer
-- strings (exact in JSON). Part 7 adds as-of dates, ledger totals and statements.
-- =============================================================================

create or replace function api.account_balances(p_ledger_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_user();
  if not private.can_read_ledger(p_ledger_id) then
    perform private.fail('CLA04', 'Ledger not found.');
  end if;

  return coalesce(
    (select jsonb_agg(jsonb_build_object(
              'account_id', a.id,
              'balance_minor', private.account_balance_minor(a.id)::text)
            order by a.id)
       from public.accounts a
      where a.ledger_id = p_ledger_id),
    '[]'::jsonb);
end;
$$;

comment on function api.account_balances(uuid) is
  'Current balance of every account in one readable ledger (posted records only; amounts as integer strings).';

revoke all on function api.account_balances(uuid) from public;
grant execute on function api.account_balances(uuid) to clergy_app;
