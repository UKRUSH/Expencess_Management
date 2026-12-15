-- =============================================================================
-- Clergy Ledger · synthetic development seed (spec §17: never real data)
--
-- For DEVELOPMENT databases only (a Neon dev branch, or the in-process test
-- database). NEVER run it on the production branch: `npm run db:seed` refuses
-- unless SEED_DEV_DATABASE=yes is set. Neon Auth holds credentials, so this
-- file creates no password. To sign in to the sample data, create a Neon Auth
-- user on the dev branch and pass its id to the seed instead of the sample id
-- (Part 4 adds a helper for this).
--
-- Rows are inserted directly as the owner, bypassing the api.* functions, so
-- this sample data has no audit rows.
--
-- Reconciliation targets (verified by tests/integration/db/seed.test.ts):
--
--   PARISH, November 2026
--     opening balance (end of 31 Oct)   10,000.00   (cash opened at 6,000 on 1 Oct,
--                                                    + Oct donation 7,000 - Oct supplies 3,000)
--     income                            80,000.00   (offerings 18,000 + 12,000, donation 50,000)
--     expenses                          35,000.00   (8,500 + 1,500 + 20,000 + 5,000)
--     net cash flow                     45,000.00
--     closing balance (end of 30 Nov)   55,000.00   = cash 18,500 + bank 36,500
--     excluded: a voided 5,000 expense; a 15,000 cash -> bank transfer (ledger-neutral)
--     This reproduces the worked example in spec §6.
--
--   PERSONAL, November 2026
--     opening balance (end of 31 Oct)   10,000.00   (bank account did not exist yet)
--     opening-balance movement           5,000.00   (bank opened 15 Nov) -> NOT income
--     income                            25,000.00
--     expenses                           8,500.00
--     net cash flow                     16,500.00
--     closing balance (end of 30 Nov)   31,500.00   = cash 1,500 + bank 30,000
--     This covers spec §16 "new account opens mid-month at 5,000".
--
-- December 2026 entries exist so "This month" has data in later parts.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Sample owner (an app_users row; the id stands in for a Neon Auth user id)
-- -----------------------------------------------------------------------------
insert into public.app_users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'owner@example.test');

insert into public.profiles (id, display_name) values
  ('00000000-0000-4000-8000-000000000001', 'Father (sample)');

-- -----------------------------------------------------------------------------
-- Ledgers and membership
-- -----------------------------------------------------------------------------
insert into public.ledgers (id, name, kind) values
  ('10000000-0000-4000-8000-000000000001', 'Personal', 'personal'),
  ('10000000-0000-4000-8000-000000000002', 'Parish',   'parish');

insert into public.ledger_members (ledger_id, user_id, role) values
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'owner'),
  ('10000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'owner');

-- -----------------------------------------------------------------------------
-- Accounts (spec §5 suggestions). Amounts in minor units: 1,000,000 = LKR 10,000.00
-- -----------------------------------------------------------------------------
insert into public.accounts (id, ledger_id, name, type, opening_balance_minor, opening_date) values
  -- Personal
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001',
   'Personal cash wallet', 'cash', 1000000, '2026-10-01'),
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001',
   'Personal bank account', 'bank', 500000, '2026-11-15'),
  -- Parish
  ('20000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000002',
   'Parish cash fund', 'cash', 600000, '2026-10-01'),
  ('20000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000002',
   'Parish bank account', 'bank', 0, '2026-10-01');

-- -----------------------------------------------------------------------------
-- Categories (spec §5 examples; not official accounting categories)
-- -----------------------------------------------------------------------------
insert into public.categories (ledger_id, name, kind)
select '10000000-0000-4000-8000-000000000001'::uuid, v.name, v.kind
from (values
  ('Stipend / allowance', 'income'),
  ('Reimbursements',      'income'),
  ('Other income',        'income'),
  ('Food / groceries',    'expense'),
  ('Medical',             'expense'),
  ('Transport / fuel',    'expense'),
  ('Utilities',           'expense'),
  ('Personal',            'expense'),
  ('Other expenses',      'expense')
) as v(name, kind);

insert into public.categories (ledger_id, name, kind)
select '10000000-0000-4000-8000-000000000002'::uuid, v.name, v.kind
from (values
  ('Donations',                          'income'),
  ('Offerings',                          'income'),
  ('Mass intentions',                    'income'),
  ('Other income',                       'income'),
  ('Church maintenance',                 'expense'),
  ('Utilities (electricity/water)',      'expense'),
  ('Transport / fuel',                   'expense'),
  ('Pastoral activities',                'expense'),
  ('Charity / outreach',                 'expense'),
  ('Church supplies',                    'expense'),
  ('Other expenses',                     'expense')
) as v(name, kind);

-- An archived, unused category to exercise archive views in Part 5.
insert into public.categories (ledger_id, name, kind, archived_at) values
  ('10000000-0000-4000-8000-000000000002', 'Printing (old)', 'expense', '2026-09-30 10:00:00+05:30');

-- -----------------------------------------------------------------------------
-- Posted income and expenses. Category type and snapshot come from the
-- category row, so the seed cannot mismatch them.
-- -----------------------------------------------------------------------------
insert into public.transactions (
  ledger_id, account_id, category_id, type, amount_minor, transaction_date,
  title, notes, payment_method, reference, category_name_snapshot,
  created_by, client_request_id
)
select
  v.ledger_id, v.account_id, c.id, c.kind, v.amount_minor, v.transaction_date,
  v.title, v.notes, v.payment_method, v.reference, c.name,
  '00000000-0000-4000-8000-000000000001', gen_random_uuid()
from (values
  -- PARISH · October (establishes the 10,000.00 opening for November)
  ('10000000-0000-4000-8000-000000000002'::uuid, '20000000-0000-4000-8000-000000000003'::uuid,
   'Donations', 700000::bigint, '2026-10-11'::date, 'Harvest festival donation', null::text, 'cash', null::text),
  ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000003',
   'Church supplies', 300000, '2026-10-20', 'Hosts and wine', null, 'cash', null),

  -- PARISH · November: income 80,000.00
  ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000003',
   'Offerings', 1800000, '2026-11-02', 'Sunday offerings', null, 'cash', null),
  ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000003',
   'Offerings', 1200000, '2026-11-09', 'Sunday offerings', null, 'cash', null),
  ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000004',
   'Donations', 5000000, '2026-11-15', 'Feast day donation', 'Deposited by the parish council', 'bank_transfer', 'DEP-1115'),

  -- PARISH · November: expenses 35,000.00
  ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000004',
   'Utilities (electricity/water)', 850000, '2026-11-05', 'Electricity bill', 'November payment', 'bank_transfer', 'CEB-NOV'),
  ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000003',
   'Transport / fuel', 150000, '2026-11-12', null, null, 'cash', null),
  ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000004',
   'Church maintenance', 2000000, '2026-11-20', 'Roof repair', null, 'cheque', 'CHQ-004512'),
  ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000003',
   'Church supplies', 500000, '2026-11-25', 'Candles and altar supplies', null, 'cash', null),

  -- PARISH · December
  ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000004',
   'Utilities (electricity/water)', 920000, '2026-12-05', 'Electricity bill', 'December payment', 'bank_transfer', 'CEB-DEC'),
  ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000003',
   'Offerings', 1400000, '2026-12-07', 'Sunday offerings', null, 'cash', null),

  -- PERSONAL · November: income 25,000.00, expenses 8,500.00
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001',
   'Food / groceries', 600000, '2026-11-08', 'Groceries', null, 'cash', null),
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002',
   'Stipend / allowance', 2500000, '2026-11-20', 'Monthly allowance', null, 'bank_transfer', null),
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001',
   'Medical', 250000, '2026-11-22', 'Pharmacy', null, 'cash', null),

  -- PERSONAL · December
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001',
   'Food / groceries', 400000, '2026-12-06', 'Groceries', null, 'cash', null)
) as v(ledger_id, account_id, category_name, amount_minor, transaction_date,
       title, notes, payment_method, reference)
join public.categories c
  on c.ledger_id = v.ledger_id and c.name = v.category_name and c.archived_at is null;

-- A voided duplicate: excluded from every balance and total.
insert into public.transactions (
  ledger_id, account_id, category_id, type, amount_minor, transaction_date,
  title, payment_method, category_name_snapshot, status, void_reason, voided_at,
  voided_by, created_by, client_request_id
)
select
  c.ledger_id, '20000000-0000-4000-8000-000000000003', c.id, c.kind, 500000, '2026-11-26',
  'Candles and altar supplies', 'cash', c.name, 'void', 'Duplicate of the 25 Nov entry',
  '2026-11-26 18:00:00+05:30', '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001', gen_random_uuid()
from public.categories c
where c.ledger_id = '10000000-0000-4000-8000-000000000002'
  and c.name = 'Church supplies' and c.archived_at is null;

-- -----------------------------------------------------------------------------
-- Transfers: ledger-neutral, moves 15,000.00 cash -> bank in the Parish ledger
-- -----------------------------------------------------------------------------
insert into public.transfers (
  ledger_id, from_account_id, to_account_id, amount_minor, transfer_date, notes,
  created_by, client_request_id
) values (
  '10000000-0000-4000-8000-000000000002',
  '20000000-0000-4000-8000-000000000003',
  '20000000-0000-4000-8000-000000000004',
  1500000, '2026-11-18', 'Cash deposit to bank',
  '00000000-0000-4000-8000-000000000001', gen_random_uuid()
);
