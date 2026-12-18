-- =============================================================================
-- Clergy Ledger · Part 9 · Migration 12: account statement (spec §6)
--
-- api.account_statement(account, from, to): one account's statement for a
-- period, computed in the database:
--
--   starting balance = account balance at the end of (from - 1)
--   lines            = posted income (+), expenses (-), transfers in (+) and
--                      out (-) dated from .. min(to, today), plus the account's
--                      opening balance as a line when it opens inside the
--                      period; chronological (date, opening first, created_at,
--                      id) with a running balance
--   ending balance   = account balance at the end of min(to, today)
--                    = starting balance + sum(lines)
--
-- Voids are excluded (they never affect balances). At most 5,000 lines: a
-- longer period is refused rather than silently cut. Read-only; authorized
-- through the account's ledger. Amounts are integer strings.
-- =============================================================================

create or replace function api.account_statement(p_account_id uuid, p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today    date := private.local_today();
  v_account  public.accounts;
  v_until    date;
  v_starting bigint;
  v_ending   bigint;
  v_count    integer;
  v_lines    jsonb;
  v_totals   jsonb;
begin
  perform private.require_user();
  select * into v_account from public.accounts where id = p_account_id;
  if not found or not private.can_read_ledger(v_account.ledger_id) then
    perform private.fail('CLA04', 'Account not found.');
  end if;
  if p_from is null then
    perform private.fail('CLV01', 'Choose a start date.', 'from');
  end if;
  if p_to is null then
    perform private.fail('CLV01', 'Choose an end date.', 'to');
  end if;
  if p_from > v_today then
    perform private.fail('CLV01', 'The period must start today or earlier.', 'from');
  end if;
  if p_to < p_from then
    perform private.fail('CLV01', 'The end date must be on or after the start date.', 'to');
  end if;
  if p_to - p_from > 3660 then
    perform private.fail('CLV01', 'Choose a period of at most ten years.', 'to');
  end if;

  v_until    := least(p_to, v_today);
  v_starting := private.account_balance_minor(p_account_id, p_from - 1);
  v_ending   := private.account_balance_minor(p_account_id, v_until);

  with lines (kind, id, d, ord, created_at, description, category, counterparty, reference, signed) as (
    select 'opening', null::uuid, v_account.opening_date, 0, null::timestamptz, 'Opening balance', null::text, null::text, null::text,
           v_account.opening_balance_minor
     where v_account.opening_date between p_from and v_until
    union all
    select t.type, t.id, t.transaction_date, 1, t.created_at,
           coalesce(t.title, t.category_name_snapshot), t.category_name_snapshot, null, t.reference,
           case t.type when 'income' then t.amount_minor else -t.amount_minor end
      from public.transactions t
     where t.account_id = p_account_id and t.status = 'posted'
       and t.transaction_date between p_from and v_until
    union all
    select 'transfer_out', x.id, x.transfer_date, 1, x.created_at,
           'Transfer to ' || ta.name || coalesce(' · ' || x.notes, ''), null, ta.name, null,
           -x.amount_minor
      from public.transfers x
      join public.accounts ta on ta.id = x.to_account_id
     where x.from_account_id = p_account_id and x.status = 'posted'
       and x.transfer_date between p_from and v_until
    union all
    select 'transfer_in', x.id, x.transfer_date, 1, x.created_at,
           'Transfer from ' || fa.name || coalesce(' · ' || x.notes, ''), null, fa.name, null,
           x.amount_minor
      from public.transfers x
      join public.accounts fa on fa.id = x.from_account_id
     where x.to_account_id = p_account_id and x.status = 'posted'
       and x.transfer_date between p_from and v_until
  ),
  ranked as (
    select l.*, v_starting + sum(l.signed) over (order by l.d, l.ord, l.created_at, l.id
                                                 rows between unbounded preceding and current row) as running
      from lines l
  )
  select count(*)::int,
         coalesce(jsonb_agg(jsonb_build_object(
           'kind', kind,
           'id', id,
           'date', to_char(d, 'YYYY-MM-DD'),
           'description', description,
           'category', category,
           'counterparty', counterparty,
           'reference', reference,
           'amount_minor', signed::text,
           'balance_minor', running::text) order by d, ord, created_at, id), '[]'::jsonb),
         jsonb_build_object(
           'opening_minor',       coalesce(sum(signed) filter (where kind = 'opening'), 0)::text,
           'income_minor',        coalesce(sum(signed) filter (where kind = 'income'), 0)::text,
           'expense_minor',       coalesce(-sum(signed) filter (where kind = 'expense'), 0)::text,
           'transfers_in_minor',  coalesce(sum(signed) filter (where kind = 'transfer_in'), 0)::text,
           'transfers_out_minor', coalesce(-sum(signed) filter (where kind = 'transfer_out'), 0)::text)
    into v_count, v_lines, v_totals
    from ranked;

  if v_count > 5000 then
    perform private.fail('CLV01', 'This statement has more than 5,000 lines. Choose a shorter period.', 'to');
  end if;

  return jsonb_build_object(
    'account', jsonb_build_object(
      'id', v_account.id,
      'ledger_id', v_account.ledger_id,
      'name', v_account.name,
      'type', v_account.type,
      'opening_date', to_char(v_account.opening_date, 'YYYY-MM-DD'),
      'archived', v_account.archived_at is not null),
    'from', to_char(p_from, 'YYYY-MM-DD'),
    'to', to_char(p_to, 'YYYY-MM-DD'),
    'as_of', to_char(v_until, 'YYYY-MM-DD'),
    'starting_balance_minor', v_starting::text,
    'ending_balance_minor', v_ending::text,
    'totals', v_totals,
    'lines', v_lines);
end;
$$;

comment on function api.account_statement(uuid, date, date) is
  'Account statement (spec §6): starting/ending balance and chronological posted lines with a running balance, for one readable account.';

revoke all on function api.account_statement(uuid, date, date) from public;
grant execute on function api.account_statement(uuid, date, date) to clergy_app;
