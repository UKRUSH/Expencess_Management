-- =============================================================================
-- Clergy Ledger · Part 8 · Migration 11: period summary (spec §3.2, §5, §6)
--
-- api.ledger_summary(ledger, from, to): everything the dashboard needs for one
-- period, computed in the database over the WHOLE authorized dataset:
--
--   opening balance    = ledger balance at the end of (from - 1)
--   opening movements  = opening balances of accounts opened inside the period
--                        (shown separately, never income)
--   income / expense   = posted entries dated inside the period (voids and
--                        transfers excluded)
--   closing balance    = ledger balance at the end of min(to, today)
--                      = opening + opening movements + income - expense
--   trend              = income and expense per day (periods up to 62 days)
--                        or per calendar month (longer periods), up to today
--   categories         = income and expense totals per category
--
-- Grouping uses the stored local dates (Asia/Colombo calendar days). Read-only;
-- authorized like every api.* function. Amounts are integer strings.
-- =============================================================================

create or replace function api.ledger_summary(p_ledger_id uuid, p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today      date := private.local_today();
  v_until      date;
  v_by_month   boolean;
  v_opening    bigint;
  v_movements  bigint;
  v_income     bigint;
  v_expense    bigint;
  v_closing    bigint;
  v_trend      jsonb;
  v_categories jsonb;
begin
  perform private.require_user();
  if not private.can_read_ledger(p_ledger_id) then
    perform private.fail('CLA04', 'Ledger not found.');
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
  v_by_month := p_to - p_from > 62;

  select coalesce(sum(private.account_balance_minor(a.id, p_from - 1)), 0)::bigint,
         coalesce(sum(a.opening_balance_minor) filter (where a.opening_date between p_from and p_to), 0)::bigint,
         coalesce(sum(private.account_balance_minor(a.id, v_until)), 0)::bigint
    into v_opening, v_movements, v_closing
    from public.accounts a
   where a.ledger_id = p_ledger_id;

  select coalesce(sum(t.amount_minor) filter (where t.type = 'income'), 0)::bigint,
         coalesce(sum(t.amount_minor) filter (where t.type = 'expense'), 0)::bigint
    into v_income, v_expense
    from public.transactions t
   where t.ledger_id = p_ledger_id
     and t.status = 'posted'
     and t.transaction_date between p_from and p_to;

  with buckets as (
    select b::date as bucket
      from generate_series(
             case when v_by_month then date_trunc('month', p_from)::date else p_from end,
             v_until,
             case when v_by_month then interval '1 month' else interval '1 day' end) b
  ),
  flows as (
    select case when v_by_month then date_trunc('month', t.transaction_date)::date
                else t.transaction_date end as bucket,
           sum(t.amount_minor) filter (where t.type = 'income')  as income,
           sum(t.amount_minor) filter (where t.type = 'expense') as expense
      from public.transactions t
     where t.ledger_id = p_ledger_id
       and t.status = 'posted'
       and t.transaction_date between p_from and v_until
     group by 1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
                    'bucket', to_char(b.bucket, 'YYYY-MM-DD'),
                    'income_minor', coalesce(f.income, 0)::text,
                    'expense_minor', coalesce(f.expense, 0)::text) order by b.bucket), '[]'::jsonb)
    into v_trend
    from buckets b
    left join flows f on f.bucket = b.bucket;

  select coalesce(jsonb_agg(jsonb_build_object(
                    'category_id', c.id,
                    'name', c.name,
                    'kind', c.kind,
                    'archived', c.archived_at is not null,
                    'total_minor', s.total::text,
                    'count', s.n) order by s.total desc, lower(c.name)), '[]'::jsonb)
    into v_categories
    from (
      select t.category_id, sum(t.amount_minor) as total, count(*)::int as n
        from public.transactions t
       where t.ledger_id = p_ledger_id
         and t.status = 'posted'
         and t.transaction_date between p_from and p_to
       group by t.category_id
    ) s
    join public.categories c on c.id = s.category_id;

  return jsonb_build_object(
    'from', to_char(p_from, 'YYYY-MM-DD'),
    'to', to_char(p_to, 'YYYY-MM-DD'),
    'as_of', to_char(v_until, 'YYYY-MM-DD'),
    'granularity', case when v_by_month then 'month' else 'day' end,
    'opening_balance_minor', v_opening::text,
    'opening_movements_minor', v_movements::text,
    'income_minor', v_income::text,
    'expense_minor', v_expense::text,
    'net_minor', (v_income - v_expense)::text,
    'closing_balance_minor', v_closing::text,
    'trend', v_trend,
    'categories', v_categories);
end;
$$;

comment on function api.ledger_summary(uuid, date, date) is
  'Dashboard period summary (spec §3.2, §5, §6) for one readable ledger: opening/closing balance, opening movements, income, expense, trend and category totals.';

revoke all on function api.ledger_summary(uuid, date, date) from public;
grant execute on function api.ledger_summary(uuid, date, date) to clergy_app;
