-- =============================================================================
-- Clergy Ledger · Part 2 · Migration 4: indexes (spec §10.2)
--
-- Composite unique constraints already index (ledger_id, id) on accounts,
-- categories, transactions and transfers. A full-text search index is deferred
-- until query performance warrants it (spec §10.2).
-- =============================================================================

-- Membership lookups by user ("which ledgers can I see?").
create index ledger_members_user_ledger_idx
  on public.ledger_members (user_id, ledger_id);

-- History: newest first, deterministic tie-break for cursor pagination (spec §6).
create index transactions_history_idx
  on public.transactions (ledger_id, transaction_date desc, created_at desc, id desc);
-- Account statements and balances; also covers the (ledger_id, account_id) FK.
create index transactions_account_date_idx
  on public.transactions (ledger_id, account_id, transaction_date);
-- Category breakdowns; also covers the (ledger_id, category_id, type) FK prefix.
create index transactions_category_date_idx
  on public.transactions (ledger_id, category_id, transaction_date);

create index transfers_history_idx
  on public.transfers (ledger_id, transfer_date desc, created_at desc, id desc);
create index transfers_from_account_date_idx
  on public.transfers (ledger_id, from_account_id, transfer_date);
create index transfers_to_account_date_idx
  on public.transfers (ledger_id, to_account_id, transfer_date);

-- Audit trail per ledger and per record.
create index audit_logs_ledger_created_idx
  on public.audit_logs (ledger_id, created_at desc);
create index audit_logs_entity_idx
  on public.audit_logs (entity_type, entity_id, created_at desc);

-- Foreign keys to app_users: keep referential checks cheap (unindexed foreign
-- keys slow down deletes and key updates on the referenced table).
create index transactions_created_by_idx on public.transactions (created_by);
create index transactions_voided_by_idx on public.transactions (voided_by)
  where voided_by is not null;
create index transfers_created_by_idx on public.transfers (created_by);
create index transfers_voided_by_idx on public.transfers (voided_by)
  where voided_by is not null;
create index audit_logs_actor_idx on public.audit_logs (actor_id)
  where actor_id is not null;
create index idempotency_requests_actor_idx on public.idempotency_requests (actor_id);
