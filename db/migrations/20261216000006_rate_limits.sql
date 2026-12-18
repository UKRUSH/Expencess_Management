-- =============================================================================
-- Clergy Ledger · Part 10 · Migration 13: per-user rate limits (spec §14)
--
-- Expensive read endpoints (exports, reports, summaries, history search) are
-- limited per signed-in user with a fixed window counter kept in the
-- database, so the limit holds across every app server instance. Keys are
-- SHA-256 hashes of (bucket, user id); nothing identifying is stored.
--
-- api.consume_rate_limit(bucket, limit, window_seconds): counts one request;
-- once `limit` requests fall inside the current window it raises CLR01
-- (HTTP 429) with the seconds until the window ends. A refused request is not
-- counted. Old windows are cleaned up opportunistically.
-- =============================================================================

create table private.rate_limits (
  key               text primary key,
  window_started_at timestamptz not null default now(),
  hits              integer not null default 0,
  constraint rate_limits_key_format check (key ~ '^[0-9a-f]{64}$'),
  constraint rate_limits_hits_valid check (hits >= 0)
);

alter table private.rate_limits enable row level security;
revoke all on private.rate_limits from public;

create or replace function api.consume_rate_limit(p_bucket text, p_limit integer, p_window_seconds integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user   uuid := private.require_user();
  v_key    text;
  v_window interval;
  v_row    private.rate_limits;
begin
  if p_bucket is null or p_bucket !~ '^[a-z][a-z0-9_]{0,31}$' then
    perform private.fail('CLV01', 'Invalid rate limit bucket.', 'bucket');
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 10000 or p_window_seconds is null or p_window_seconds < 1 or p_window_seconds > 86400 then
    perform private.fail('CLV01', 'Invalid rate limit.', 'limit');
  end if;

  v_key := private.sha256_hex('rate:' || p_bucket || ':' || v_user::text);
  v_window := make_interval(secs => p_window_seconds);

  insert into private.rate_limits (key) values (v_key) on conflict (key) do nothing;
  select * into v_row from private.rate_limits where key = v_key for update;

  if v_row.window_started_at + v_window <= pg_catalog.now() then
    v_row.window_started_at := pg_catalog.now();
    v_row.hits := 0;
  end if;

  if v_row.hits >= p_limit then
    perform private.fail('CLR01', 'Too many requests. Please wait a moment and try again.', null,
      greatest(1, ceil(extract(epoch from v_row.window_started_at + v_window - pg_catalog.now())))::int::text);
  end if;

  update private.rate_limits
     set window_started_at = v_row.window_started_at, hits = v_row.hits + 1
   where key = v_key;

  -- Housekeeping: forget windows idle for a day (cheap, indexed by primary key scan limit).
  if random() < 0.01 then
    delete from private.rate_limits where window_started_at < pg_catalog.now() - interval '1 day';
  end if;
end;
$$;

comment on function api.consume_rate_limit(text, integer, integer) is
  'Per-user fixed-window rate limit for expensive endpoints (spec §14). Raises CLR01 (429) with seconds to wait.';

revoke all on function api.consume_rate_limit(text, integer, integer) from public;
grant execute on function api.consume_rate_limit(text, integer, integer) to clergy_app;
