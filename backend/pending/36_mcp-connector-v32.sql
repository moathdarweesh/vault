-- ============================================================================
-- 36_mcp-connector-v32.sql — the Claude connector (MCP): two links per owner
-- whose tokens are stored only as SHA-256, token-authenticated reads of the
-- owner's own blob, and an inbox of OPERATIONS that the APP applies. The
-- server never writes vault_data. backend/docs/MCP-DESIGN.md §3 is the
-- contract: the names, the argument names and the codes below are its own.
--
-- NOT APPLIED. Written 2026-12-20. A live write: the owner runs it, after a
-- dry run (backend/docs/mcp-dryrun.sql, run after this file's body inside
-- ONE transaction that the dry run's last statement aborts). Then `git mv` to
-- backend/migrations/ BEFORE the client commit (contracts 4, 14, 28 and 86
-- replay migrations/ only).
--
-- ONE TRANSACTION, idempotent, lock_timeout 5 s (nothing applied if it aborts;
-- re-run it). GATE 0 runs before any DDL; every VERIFY block runs before the
-- COMMIT, so the file applies whole with every probe passing, or not at all.
-- The two foreign keys take SHARE ROW EXCLUSIVE on auth.users and hold it to
-- the COMMIT (the whole file ran in 0.7 s on 2026-12-20): a sign-in landing
-- mid-run waits for it.
--
-- ── WHAT IT CHANGES, AND WHY ───────────────────────────────────────────────
-- 1. public.mcp_connectors — one row per (account, scope). 'full' = the
--    owner's own conversations (read and record); 'suggest' = scheduled runs
--    (read only: mcp_enqueue refuses it IN THE DATABASE). token_hash is the hex
--    SHA-256 of the raw token (fit_ + 43 base64url, made and shown once by the
--    app, which sends only the hash); tz the app's IANA zone; win_at/win_n the
--    hourly window; day_at/day_bytes the UTC day's answer bytes; used_at the
--    last charged call; seen_at the app's last inbox_pull. RLS on, NO policy,
--    NO client privilege: the definer functions are the only door (26, 30).
-- 2. public.mcp_inbox — queued operations (food.add, water.add, weight.set),
--    each with its NORMALISED payload (the date filled in, the macros
--    defaulted, `repeat` stripped; at most 4096 bytes), created_at and a claim
--    lease (claimed_by, claimed_until). There is NO status column: an
--    operation is applied, refused or undone exactly when its id is in the
--    CLOUD BLOB's ledger, vault_data.data->'inbox'->'applied' (entries
--    {id, at, o, c}); otherwise it is queued, or expired once 7 days old. So
--    every whole-blob replacement carries an effect and its record together.
--    Rows older than 30 days are deleted lazily, per account (mcp_enqueue,
--    inbox_pull); a new full key and a revoke of full delete the account's
--    rows at once. RLS on, NO policy, NO client privilege.
-- 3. mcp_auth(p_token) — callable by NO client role; the one token check, IN
--    THIS ORDER so that no refusal writes a row: (1) the shape, then the row
--    by hash with no lock -> unauthorized (null, malformed, unknown, revoked
--    and replaced alike); (2) the owner check BY THE ROW, never is_admin() /
--    is_banned() (auth.uid() is NULL on this path): no admins row, or a
--    user_flags row whose status is not active (a MISSING row is active) ->
--    blocked; (3) ONE row-locked UPDATE of the hourly window -> rate limited
--    (+ retry_after) past 300. Every call that passes (2) is charged.
-- 4. mcp_status / mcp_read / mcp_enqueue — EXECUTE for anon only: the token
--    is the credential and the Worker holds no secret, so these are reachable
--    with the publishable key without the Worker, and every check is here.
--    After mcp_auth nothing raises: a refusal is RETURNED as {"error": code}
--    so the charge is kept; every argument is bounded before it is used; and
--    the body runs inside begin … exception when others -> {"error":"bad
--    request"} (a subtransaction: the charge survives). A statement timeout
--    is the one accepted escape (others does not catch query_canceled).
-- 5. connector_status / connector_create / connector_revoke / inbox_pull —
--    authenticated, by auth.uid(). connector_create is the owner's alone
--    (an admins row and an active account, else 'not available'); revoke is
--    open to every caller (a demoted or blocked owner must still unlink);
--    status and pull answer available: false to anyone else, and to nobody.
-- 6. delete_own_account() — 35's body, plus the two new tables named before
--    auth.users (the foreign keys cascade too; erasure names its tables, 16's
--    rule). CREATE OR REPLACE keeps its ACL; the pair is re-issued anyway.
--
-- ── WHAT THE ANON FUNCTIONS RETURN (the Worker maps every code) ─────────────
--   {"data": {…}} or {"error": code}, code one of: unauthorized · blocked ·
--   rate limited (+ retry_after, seconds) · bad request (+ field, when one
--   argument or key is at fault) · too large · daily limit · read only ·
--   duplicate (+ id) · inbox full.
--   The authenticated functions RAISE 'not authenticated', 'not available'
--   or 'bad request' (js/cloud.js maps them; check-contracts #30 reads them).
--
-- ── LIMITS — constants in the bodies, never arguments ──────────────────────
--   300 calls per link per hour · a read window of at most 31 days · an answer
--   of at most 262144 bytes · 20971520 answer bytes per link per UTC day,
--   asked BEFORE the blob is read (a link with less than one full answer left
--   is refused there, so a spent budget costs no read) · 400 history rows · 40 operations per
--   account per rolling 24 h and 50 pending, counted under a per-account
--   advisory lock · a payload of at most 4096 bytes · a duplicate window of 10
--   minutes · 20 operations per pull, a 10-minute claim · 7 days to expiry ·
--   30 days kept · keep_after = the server's now - 10 days.
--
-- ── GATE 0 — before any DDL ────────────────────────────────────────────────
-- Refuses the whole file, naming what is missing, unless: standard conforming
-- strings are on (the refused-character class is written with backslash
-- escapes); pg_catalog.sha256(bytea) exists; admins, user_flags and vault_data
-- exist; the zone database knows Asia/Riyadh; and the LIVE
-- delete_own_account() still holds each statement migration 35 wrote and no
-- other (ten, or twelve once this file has run). It then SNAPSHOTS the
-- SECURITY DEFINER functions of public that anon and authenticated may execute
-- (the eight names this file defines left out), and VERIFY 1 holds the set
-- after to exactly that snapshot plus the three anon and the four app
-- functions.
--
-- ── VERIFY — BY COUNT, then BY CALLING ─────────────────────────────────────
--   VERIFY 1  RLS on both tables; 0 policies; 0 client privileges; 9 definer
--             functions with search_path pinned; anon's and authenticated's
--             executable definer sets = GATE 0's snapshot + exactly 3 / 4;
--             the token hash = the pinned vector (the app's test holds its own
--             hash to node's SHA-256 of the same text).
--   VERIFY 2  every function CALLED as the role that calls it, with nothing
--             valid: a null, a malformed and an unknown token each answer
--             exactly {"error":"unauthorized"} from all three anon functions;
--             connector_status() and inbox_pull() as nobody answer
--             available: false; connector_create, connector_revoke and
--             delete_own_account as nobody raise 'not authenticated'; anon
--             cannot call mcp_auth, read either table or call the app's four;
--             authenticated cannot call the anon three.
--   VERIFY 3  one round trip for a THROWAWAY admin account: two links made,
--             a read charged exactly 1 with no customImage, a record queued,
--             a text carrying U+202E, U+0001 or a tag character refused (the
--             class compiles and bites), a suggest token refused as read only,
--             the pull claims the record, a new full key and a revoke each
--             leave no inbox row, erasure counted on both tables. Rolled back.
--   The positive matrix of design §3 (blocked, rate limit, caps, duplicate,
--   isolation, the 5 MB timing) is the dry run's, not this file's.
--
-- ── UNDO ───────────────────────────────────────────────────────────────────
-- Restore migration 35's delete_own_account() body FIRST (plpgsql binds table
-- names at call time: a body naming a table that is gone fails every
-- erasure), then remove the eight functions and the two tables, then notify
-- pgrst. The statements are NOT spelled out here on purpose: check-contracts
-- #4 replays this text with its comments, and a commented-out removal would
-- read as the last word about these names.
-- ============================================================================

begin;

-- A lock this file waits for queues sign-ins behind it (the foreign keys need
-- auth.users): past 5 s it gives up whole rather than stall them. Re-run it.
set local lock_timeout = '5s';

-- ── GATE 0 — what this file stands on, checked before it changes anything ──
do $$
declare
  body text;
  stmt text;
begin
  if pg_catalog.current_setting('standard_conforming_strings') is distinct from 'on' then
    raise exception 'GATE 0: standard_conforming_strings is off: the refused-character class in mcp_enqueue is written with backslash escapes and would lose them. Nothing was applied.';
  end if;
  if pg_catalog.to_regprocedure('pg_catalog.sha256(bytea)') is null then
    raise exception 'GATE 0: pg_catalog.sha256(bytea) does not exist (PostgreSQL 11 or later): the token hash needs it. Nothing was applied.';
  end if;
  if pg_catalog.to_regclass('public.admins') is null
     or pg_catalog.to_regclass('public.user_flags') is null
     or pg_catalog.to_regclass('public.vault_data') is null then
    raise exception 'GATE 0: public.admins, public.user_flags or public.vault_data is missing: the owner check and the reads stand on them. Nothing was applied.';
  end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = 'Asia/Riyadh') then
    raise exception 'GATE 0: pg_timezone_names does not know Asia/Riyadh: the zone check would refuse every link. Nothing was applied.';
  end if;
  select pg_catalog.regexp_replace(pg_catalog.lower(p.prosrc), '\s+', ' ', 'g') into body
    from pg_catalog.pg_proc p
   where p.oid = pg_catalog.to_regprocedure('public.delete_own_account()');
  if body is null then
    raise exception 'GATE 0: public.delete_own_account() does not exist: this file re-creates the body migration 35 wrote. Nothing was applied.';
  end if;
  foreach stmt in array array[
    'delete from public.feedback where user_id = uid',
    'delete from public.client_errors where user_id = uid',
    'delete from public.exercises where owner_id = uid',
    'delete from public.cardio_types where owner_id = uid',
    'delete from public.profiles where user_id = uid',
    'delete from public.user_flags where user_id = uid',
    'delete from public.admins where user_id = uid',
    'delete from public.vault_data where user_id = uid',
    'delete from public.shared_recipes where author = uid',
    'delete from auth.users where id = uid'
  ] loop
    if pg_catalog.strpos(body, stmt) = 0 then
      raise exception 'GATE 0: the live delete_own_account() no longer contains "%": it was changed outside the migrations; reconcile it before this file replaces it. Nothing was applied.', stmt;
    end if;
  end loop;
  -- ...and nothing beyond them: 35 wrote ten `delete from`, this file two more
  -- (present on a re-run). 'delete from ' is 12 characters.
  if (pg_catalog.length(body) - pg_catalog.length(pg_catalog.replace(body, 'delete from ', ''))) / 12
     <> 10 + 2 * (pg_catalog.strpos(body, 'delete from public.mcp_inbox where user_id = uid') > 0)::integer then
    raise exception 'GATE 0: the live delete_own_account() holds a `delete from` that neither migration 35 nor this file wrote: reconcile it before this file replaces it. Nothing was applied.';
  end if;
  -- The snapshot VERIFY 1 compares with: every SECURITY DEFINER function of
  -- public that anon (and authenticated) may execute, trigger bodies included
  -- (anon holds two today: feedback_rate_cap, own_row_cap), extension members
  -- excluded, and the eight names this file defines left out so that a re-run
  -- compares like with like.
  perform pg_catalog.set_config('mcp36.anon_before', coalesce((
    select pg_catalog.string_agg(p.proname::text || '(' || pg_catalog.pg_get_function_identity_arguments(p.oid) || ')', ',' order by p.proname::text, p.oid)
      from pg_catalog.pg_proc p join pg_catalog.pg_namespace s on s.oid = p.pronamespace
     where s.nspname = 'public' and p.prosecdef
       and p.proname not in ('mcp_auth', 'mcp_status', 'mcp_read', 'mcp_enqueue', 'connector_status', 'connector_create', 'connector_revoke', 'inbox_pull')
       and not exists (select 1 from pg_catalog.pg_depend dep
                        where dep.classid = 'pg_catalog.pg_proc'::pg_catalog.regclass
                          and dep.objid = p.oid and dep.deptype = 'e')
       and pg_catalog.has_function_privilege('anon', p.oid, 'execute')), ''), true);
  perform pg_catalog.set_config('mcp36.auth_before', coalesce((
    select pg_catalog.string_agg(p.proname::text || '(' || pg_catalog.pg_get_function_identity_arguments(p.oid) || ')', ',' order by p.proname::text, p.oid)
      from pg_catalog.pg_proc p join pg_catalog.pg_namespace s on s.oid = p.pronamespace
     where s.nspname = 'public' and p.prosecdef
       and p.proname not in ('mcp_auth', 'mcp_status', 'mcp_read', 'mcp_enqueue', 'connector_status', 'connector_create', 'connector_revoke', 'inbox_pull')
       and not exists (select 1 from pg_catalog.pg_depend dep
                        where dep.classid = 'pg_catalog.pg_proc'::pg_catalog.regclass
                          and dep.objid = p.oid and dep.deptype = 'e')
       and pg_catalog.has_function_privilege('authenticated', p.oid, 'execute')), ''), true);
end $$;

-- ── 1. the tables ───────────────────────────────────────────────────────────
-- One column per line and `);` at column 0: check-contracts #4 reads the
-- columns from these bodies.
create table if not exists public.mcp_connectors (
  user_id     uuid not null references auth.users(id) on delete cascade,
  scope       text not null check (scope in ('full','suggest')),
  token_hash  text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  tz          text not null check (pg_catalog.char_length(tz) between 1 and 64),
  created_at  timestamptz not null default pg_catalog.now(),
  used_at     timestamptz,
  seen_at     timestamptz,
  win_at      timestamptz,
  win_n       integer not null default 0 check (win_n >= 0),
  day_at      date,
  day_bytes   bigint not null default 0 check (day_bytes >= 0),
  primary key (user_id, scope)
);

create table if not exists public.mcp_inbox (
  id            uuid primary key default pg_catalog.gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  op            text not null check (op in ('food.add','water.add','weight.set')),
  payload       jsonb not null check (pg_catalog.jsonb_typeof(payload) = 'object' and pg_catalog.octet_length(payload::text) <= 4096),
  created_at    timestamptz not null default pg_catalog.now(),
  claimed_by    text check (claimed_by is null or claimed_by ~ '^[A-Za-z0-9_-]{8,64}$'),
  claimed_until timestamptz
);
-- every statement on the inbox filters by the account and orders or bounds by time
create index if not exists mcp_inbox_user_idx on public.mcp_inbox (user_id, created_at desc);

comment on table public.mcp_connectors is
  'The Claude connector''s links (migration 36): one row per (account, scope), full = read and record, suggest = read only. Only the SHA-256 of the token is stored. Written and read only by the definer functions; no client role holds a privilege.';
comment on table public.mcp_inbox is
  'Operations Claude queued for the app to apply (migration 36). No status column: the cloud blob''s ledger (vault_data.data->inbox->applied) decides applied/refused/undone; otherwise queued, expired at 7 days, deleted at 30. No client role holds a privilege.';

-- No policy and no client privilege on either table: the definer functions are
-- the only doors (26, 30). Revoking also clears the Supabase default grants.
alter table public.mcp_connectors enable row level security;
alter table public.mcp_inbox enable row level security;
revoke all on public.mcp_connectors from anon, authenticated, public;
revoke all on public.mcp_inbox from anon, authenticated, public;

-- ── 2. mcp_auth: the one token check, callable by NO client role ────────────
-- Returns {"uid","scope","tz"} or {"error": …}; it never raises, so its
-- callers decide what to return. The three refusals write nothing: the read
-- by hash takes no lock, the owner check only reads, and the window UPDATE's
-- WHERE refuses a full window without touching the row.
create or replace function public.mcp_auth(p_token text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  hourly_max constant integer := 300;      -- charged calls per link per hour window
  t_now   timestamptz := pg_catalog.now();
  h       text;
  v_uid   uuid;
  v_scope text;
  v_tz    text;
  w_at    timestamptz;
begin
  -- (1) the shape, then the row by hash, read with no lock. Null, malformed,
  -- unknown, revoked (the row is gone) and replaced (the hash changed) all end
  -- in the same word. Hashing first takes the prefix timing out of the lookup.
  if p_token is null or pg_catalog.length(p_token) <> 47 or p_token !~ '^fit_[A-Za-z0-9_-]{43}$' then
    return '{"error": "unauthorized"}'::jsonb;
  end if;
  h := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_token, 'UTF8')), 'hex');
  select c.user_id, c.scope, c.tz into v_uid, v_scope, v_tz
    from public.mcp_connectors c
   where c.token_hash = h;
  if v_uid is null then
    return '{"error": "unauthorized"}'::jsonb;
  end if;
  -- (2) owner-only, re-checked on EVERY call by the ROW: auth.uid() is NULL
  -- here, so is_admin() and is_banned() would answer false for everyone.
  -- A missing user_flags row counts as active (rows exist only for accounts
  -- an admin touched).
  if not exists (select 1 from public.admins ad where ad.user_id = v_uid)
     or exists (select 1 from public.user_flags f where f.user_id = v_uid and f.status is distinct from 'active') then
    return '{"error": "blocked"}'::jsonb;
  end if;
  -- (3) read -> decide -> charge in ONE row-locked statement; a full window
  -- matches no row, so the refusal writes nothing.
  update public.mcp_connectors c
     set used_at = t_now,
         win_n   = case when c.win_at is null or c.win_at <= t_now - interval '1 hour' then 1 else c.win_n + 1 end,
         win_at  = case when c.win_at is null or c.win_at <= t_now - interval '1 hour' then t_now else c.win_at end
   where c.user_id = v_uid and c.scope = v_scope and c.token_hash = h
     and (c.win_at is null or c.win_at <= t_now - interval '1 hour' or c.win_n < hourly_max);
  if not found then
    select c.win_at into w_at
      from public.mcp_connectors c
     where c.user_id = v_uid and c.scope = v_scope and c.token_hash = h;
    if not found then
      -- replaced or revoked between the read and the charge
      return '{"error": "unauthorized"}'::jsonb;
    end if;
    return pg_catalog.jsonb_build_object('error', 'rate limited', 'retry_after',
             greatest(1, pg_catalog.ceil(extract(epoch from (w_at + interval '1 hour' - t_now)))::integer));
  end if;
  return pg_catalog.jsonb_build_object('uid', v_uid, 'scope', v_scope, 'tz', v_tz);
end;
$$;
revoke all on function public.mcp_auth(text) from public, anon, authenticated;

-- ── 3. the three token functions (anon: the token IS the credential) ────────

-- mcp_status: the link, the zone's today, and the newest p_limit operations
-- joined with the cloud ledger. p_limit is clamped to 0..20 (null = 0); with 0
-- it returns right after mcp_auth and reads nothing else (data_as_of, seen_at
-- and pending are then null): initialize and tools/list use it to check a token
-- and learn its scope. offset_min is minutes EAST of UTC (Riyadh +180). Records
-- carry no payload (they move outside the day's byte budget): id, op, date,
-- created_at, status (queued | applied | refused | undone | expired), code.
create or replace function public.mcp_status(p_token text, p_limit integer)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  t_now   timestamptz := pg_catalog.now();
  a       jsonb;
  v_uid   uuid;
  v_scope text;
  v_tz    text;
  lim     integer;
  today   date;
  off_min integer;
  upd     timestamptz;
  seen    timestamptz;
  raw     jsonb;
  led     jsonb;
  pend    integer;
  recs    jsonb;
begin
  a := public.mcp_auth(p_token);
  if a ? 'error' then
    return a;
  end if;
  -- after the charge nothing raises: a subtransaction keeps the charge
  begin
    v_uid := (a->>'uid')::uuid;
    v_scope := a->>'scope';
    v_tz := a->>'tz';
    lim := greatest(0, least(coalesce(p_limit, 0), 20));
    today := (t_now at time zone v_tz)::date;
    off_min := (extract(epoch from ((t_now at time zone v_tz) - (t_now at time zone 'UTC'))) / 60)::integer;
    if lim = 0 then
      return pg_catalog.jsonb_build_object('data', pg_catalog.jsonb_build_object(
               'scope', v_scope, 'today', today, 'tz', v_tz, 'offset_min', off_min,
               'data_as_of', null, 'seen_at', null, 'pending', null, 'records', '[]'::jsonb));
    end if;
    select c.seen_at into seen from public.mcp_connectors c where c.user_id = v_uid and c.scope = v_scope;
    -- the ledger: one detoast of the blob, only the ledger kept
    select vd.data->'inbox'->'applied', vd.updated_at into raw, upd from public.vault_data vd where vd.user_id = v_uid;
    select coalesce(pg_catalog.jsonb_object_agg(l.e->>'id', pg_catalog.jsonb_build_object('o', l.e->'o', 'c', l.e->'c')), '{}'::jsonb)
      into led
      from pg_catalog.jsonb_array_elements(case when pg_catalog.jsonb_typeof(raw) = 'array' then raw else '[]'::jsonb end) as l(e)
     where pg_catalog.jsonb_typeof(l.e) = 'object' and pg_catalog.jsonb_typeof(l.e->'id') = 'string';
    select pg_catalog.count(*)::integer into pend
      from public.mcp_inbox i
     where i.user_id = v_uid and i.created_at > t_now - interval '7 days' and not (led ? (i.id::text));
    select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
             'id', r.id,
             'op', r.op,
             'date', r.payload->'date',
             'created_at', r.created_at,
             'status', case
                         when led ? (r.id::text) then
                           case led->(r.id::text)->>'o' when 'applied' then 'applied' when 'undone' then 'undone' else 'refused' end
                         when r.created_at <= t_now - interval '7 days' then 'expired'
                         else 'queued'
                       end,
             'code', case when led ? (r.id::text) and (led->(r.id::text)->>'c') ~ '^[a-z_]{1,32}$'
                          then led->(r.id::text)->>'c' end
           ) order by r.created_at desc, r.id desc), '[]'::jsonb)
      into recs
      from (select i.id, i.op, i.payload, i.created_at
              from public.mcp_inbox i
             where i.user_id = v_uid
             order by i.created_at desc, i.id desc
             limit lim) as r;
    return pg_catalog.jsonb_build_object('data', pg_catalog.jsonb_build_object(
             'scope', v_scope, 'today', today, 'tz', v_tz, 'offset_min', off_min,
             'data_as_of', upd, 'seen_at', seen, 'pending', pend, 'records', recs));
  exception when others then
    return '{"error": "bad request"}'::jsonb;
  end;
end;
$$;
revoke all on function public.mcp_status(text, integer) from public, anon, authenticated;
grant execute on function public.mcp_status(text, integer) to anon;

-- mcp_read: the parts asked for, sliced from ONE read of the blob, every row
-- through a projection that NAMES its keys (a pushed blob can carry base64
-- photos, watch sleep stages, keys a screen spread into a row: none of it
-- leaves by default). The window, in the link's zone: base = p_from or today;
-- p_span 'week' = the Sunday-to-Saturday week of base, 'ahead' = base .. base
-- + 13, else ('day', 'range' or null) base .. p_to (or base); at most 31 days;
-- any other p_span is refused (field 'span'). `day` is always present and may
-- also be named, so p_parts holds 1 to 15 distinct names of the whitelist.
-- The answer is capped at 262144 bytes and the link at 20971520 bytes a UTC
-- day, asked BEFORE the blob is read.
-- Shapes: day {scope, today, tz, offset_min, from, to, data_as_of, version,
-- seen_at} ·
-- plan {mode, anchor, trainingDays, restDates, extraDates, cycle [{name,
-- exerciseIds, targets}]} · exercises [{id, name, category, isCustom}] ·
-- last_trained {exerciseId: date} over ALL sessions · sessions [{id,
-- exerciseId, date, kind, createdAt, sets [{reps, weight, done}]}] of the
-- window · history [{date, kind, sets}] of p_exercise at ANY date, newest
-- first, at most 400 · food {day: [{id, name, calories, protein, carbs, fat,
-- servings, source, addedAt}]} · water {day: ml} · sleep [{date, sleepTime,
-- wakeTime, durationMinutes}] · cardio [{date, type, duration, calories}] ·
-- weight {entries [{date, kg}] of the window, before = the last entry before
-- from, week_ago = the entry nearest to - 7 among those before to (a tie goes
-- to the earlier)} · targets {mode, targets {calories, protein, carbs, fat}} ·
-- prefs {unit, lang} · skips {day: {at, seen}} of the window · pending [{id,
-- op, payload, created_at}] younger than 7 days and not in the cloud ledger.
-- A key the stored row does not hold is absent (nulls are stripped): an absent
-- `done` is a done set, as in the app.
create or replace function public.mcp_read(p_token text, p_parts text[], p_from date, p_to date, p_span text, p_exercise text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  max_days   constant integer := 31;
  max_bytes  constant integer := 262144;
  day_max    constant bigint  := 20971520;
  hist_max   constant integer := 400;
  parts_ok   constant text[]  := array['day','plan','exercises','last_trained','sessions','history','food','water','sleep','cardio','weight','targets','prefs','skips','pending'];
  iso_day    constant text    := '^[0-9]{4}-[0-9]{2}-[0-9]{2}$';
  t_now   timestamptz := pg_catalog.now();
  a       jsonb;
  v_uid   uuid;
  v_scope text;
  v_tz    text;
  utc_day date;
  today   date;
  off_min integer;
  base    date;
  d_from  date;
  d_to    date;
  w_day   date;
  f_txt   text;
  t_txt   text;
  w_txt   text;
  days    text[];
  d       jsonb;
  fl      jsonb;
  wa      jsonb;
  sk      jsonb;
  upd     timestamptz;
  ver     bigint;
  seen    timestamptz;
  led     jsonb;
  out_    jsonb;
  pc      jsonb;
  p1      jsonb;
  p2      jsonb;
  p3      jsonb;
  w_prev  jsonb;
  w_next  jsonb;
  n       integer;
begin
  a := public.mcp_auth(p_token);
  if a ? 'error' then
    return a;
  end if;
  -- after the charge nothing raises: a subtransaction keeps the charge
  begin
    v_uid := (a->>'uid')::uuid;
    v_scope := a->>'scope';
    v_tz := a->>'tz';

    -- 1. every argument bounded BEFORE it is used
    if p_parts is null or pg_catalog.array_ndims(p_parts) is distinct from 1
       or pg_catalog.cardinality(p_parts) not between 1 and 15 then
      return '{"error": "bad request", "field": "parts"}'::jsonb;
    end if;
    if not (p_parts <@ parts_ok)
       or (select pg_catalog.count(distinct x.p) from pg_catalog.unnest(p_parts) as x(p)) <> pg_catalog.cardinality(p_parts) then
      return '{"error": "bad request", "field": "parts"}'::jsonb;
    end if;
    if p_from is not null and not pg_catalog.isfinite(p_from) then
      return '{"error": "bad request", "field": "from"}'::jsonb;
    end if;
    if p_to is not null and not pg_catalog.isfinite(p_to) then
      return '{"error": "bad request", "field": "to"}'::jsonb;
    end if;
    if p_span is not null then
      if pg_catalog.length(p_span) > 8 or p_span not in ('day', 'range', 'week', 'ahead') then
        return '{"error": "bad request", "field": "span"}'::jsonb;
      end if;
    end if;
    if p_exercise is not null then
      if pg_catalog.length(p_exercise) > 64 or p_exercise !~ '^[A-Za-z0-9_-]{1,64}$' then
        return '{"error": "bad request", "field": "exercise"}'::jsonb;
      end if;
    elsif 'history' = any(p_parts) then
      return '{"error": "bad request", "field": "exercise"}'::jsonb;
    end if;

    -- 2. the window, in the link's zone (the blob stores local days)
    today := (t_now at time zone v_tz)::date;
    off_min := (extract(epoch from ((t_now at time zone v_tz) - (t_now at time zone 'UTC'))) / 60)::integer;
    base := coalesce(p_from, today);
    if p_span = 'week' then
      d_from := base - extract(dow from base)::integer;
      d_to := d_from + 6;
    elsif p_span = 'ahead' then
      d_from := base;
      d_to := base + 13;
    else
      d_from := base;
      d_to := coalesce(p_to, base);
    end if;
    if d_to < d_from or d_to - d_from > max_days - 1 then
      return '{"error": "bad request", "field": "to"}'::jsonb;
    end if;
    f_txt := pg_catalog.to_char(d_from::timestamp, 'YYYY-MM-DD');
    t_txt := pg_catalog.to_char(d_to::timestamp, 'YYYY-MM-DD');
    select pg_catalog.array_agg(pg_catalog.to_char((d_from + g.i)::timestamp, 'YYYY-MM-DD') order by g.i) into days
      from pg_catalog.generate_series(0, d_to - d_from) as g(i);

    -- 3. the day's byte budget, asked BEFORE the blob is read: a link with less
    -- than one full answer left is refused HERE. Asking only for a budget spent
    -- to the byte would let every later call read and slice the whole blob and
    -- be refused after it (the charge below almost never fills the budget exactly).
    utc_day := (t_now at time zone 'UTC')::date;
    if exists (select 1 from public.mcp_connectors c
                where c.user_id = v_uid and c.scope = v_scope and c.day_at = utc_day and c.day_bytes > day_max - max_bytes) then
      return '{"error": "daily limit"}'::jsonb;
    end if;

    -- 4. the blob, read ONCE into a variable; every part below slices this copy
    select vd.data, vd.updated_at, vd.version into d, upd, ver from public.vault_data vd where vd.user_id = v_uid;
    -- Inside a FUNCTION a variable keeps the row's TOAST pointer, so every
    -- d->... would fetch and decompress the whole blob again (the per-day parts
    -- once per day). `||` hands back the detoasted copy, which stays in memory.
    d := d || '{}'::jsonb;
    if d is null or pg_catalog.jsonb_typeof(d) is distinct from 'object' then
      d := '{}'::jsonb;
    end if;
    -- the three slices the per-day queries index, taken once
    fl := case when pg_catalog.jsonb_typeof(d->'foodLogs') = 'object' then d->'foodLogs' else '{}'::jsonb end;
    wa := case when pg_catalog.jsonb_typeof(d->'water') = 'object' then d->'water' else '{}'::jsonb end;
    sk := case when pg_catalog.jsonb_typeof(d->'skips'->'days') = 'object' then d->'skips'->'days' else '{}'::jsonb end;
    select c.seen_at into seen from public.mcp_connectors c where c.user_id = v_uid and c.scope = v_scope;
    out_ := pg_catalog.jsonb_build_object('day', pg_catalog.jsonb_build_object(
              'scope', v_scope, 'today', today, 'tz', v_tz, 'offset_min', off_min, 'from', d_from, 'to', d_to,
              'data_as_of', upd, 'version', ver, 'seen_at', seen));

    if 'plan' = any(p_parts) then
      pc := case when pg_catalog.jsonb_typeof(d->'plan') = 'object' then d->'plan' else '{}'::jsonb end;
      select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
               'name', s.x->'name', 'exerciseIds', s.x->'exerciseIds', 'targets', s.x->'targets')) order by s.o), '[]'::jsonb)
        into p1
        from pg_catalog.jsonb_array_elements(case when pg_catalog.jsonb_typeof(pc->'cycle') = 'array' then pc->'cycle' else '[]'::jsonb end) with ordinality as s(x, o)
       where pg_catalog.jsonb_typeof(s.x) = 'object';
      out_ := out_ || pg_catalog.jsonb_build_object('plan', pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
                'mode', pc->'mode', 'anchor', pc->'anchor', 'trainingDays', pc->'trainingDays',
                'restDates', pc->'restDates', 'extraDates', pc->'extraDates', 'cycle', p1)));
    end if;

    if 'exercises' = any(p_parts) then
      -- NEVER the whole row: a push re-attaches base64 customImage for a photo with no bucket copy yet
      select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
               'id', e.x->'id', 'name', e.x->'name', 'category', e.x->'category', 'isCustom', e.x->'isCustom')) order by e.o), '[]'::jsonb)
        into p1
        from pg_catalog.jsonb_array_elements(case when pg_catalog.jsonb_typeof(d->'exercises') = 'array' then d->'exercises' else '[]'::jsonb end) with ordinality as e(x, o)
       where pg_catalog.jsonb_typeof(e.x) = 'object';
      out_ := out_ || pg_catalog.jsonb_build_object('exercises', p1);
    end if;

    -- sessions, history and last_trained: the sessions array is expanded ONCE
    -- (one materialized scan), and each part is built only when it was asked for
    if 'sessions' = any(p_parts) or 'history' = any(p_parts) or 'last_trained' = any(p_parts) then
      with s as materialized (
        select e.x, e.o, e.x->>'date' as dt, e.x->>'exerciseId' as ex
          from pg_catalog.jsonb_array_elements(case when pg_catalog.jsonb_typeof(d->'sessions') = 'array' then d->'sessions' else '[]'::jsonb end) with ordinality as e(x, o)
         where pg_catalog.jsonb_typeof(e.x) = 'object'
           and pg_catalog.jsonb_typeof(e.x->'date') = 'string'
           and (e.x->>'date') ~ iso_day
      )
      select
        case when 'last_trained' = any(p_parts) then
          (select coalesce(pg_catalog.jsonb_object_agg(g.ex, g.mx), '{}'::jsonb)
             from (select s.ex, pg_catalog.max(s.dt collate pg_catalog."C") as mx
                     from s
                    where pg_catalog.jsonb_typeof(s.x->'exerciseId') = 'string'
                    group by s.ex) as g)
        end,
        case when 'sessions' = any(p_parts) then
          (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
                    'id', s.x->'id', 'exerciseId', s.x->'exerciseId', 'date', s.x->'date', 'kind', s.x->'kind',
                    'createdAt', s.x->'createdAt',
                    'sets', (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                                       'reps', st.v->'reps', 'weight', st.v->'weight', 'done', st.v->'done') order by st.o), '[]'::jsonb)
                               from pg_catalog.jsonb_array_elements(case when pg_catalog.jsonb_typeof(s.x->'sets') = 'array' then s.x->'sets' else '[]'::jsonb end) with ordinality as st(v, o)
                              where pg_catalog.jsonb_typeof(st.v) = 'object')))
                  order by s.dt collate pg_catalog."C", s.o), '[]'::jsonb)
             from s
            where s.dt collate pg_catalog."C" between f_txt and t_txt)
        end,
        case when 'history' = any(p_parts) then
          (select coalesce(pg_catalog.jsonb_agg(h.r order by h.dt collate pg_catalog."C" desc, h.o desc), '[]'::jsonb)
             from (select s.dt, s.o, pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
                            'date', s.x->'date', 'kind', s.x->'kind',
                            'sets', (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                                               'reps', st.v->'reps', 'weight', st.v->'weight', 'done', st.v->'done') order by st.o), '[]'::jsonb)
                                       from pg_catalog.jsonb_array_elements(case when pg_catalog.jsonb_typeof(s.x->'sets') = 'array' then s.x->'sets' else '[]'::jsonb end) with ordinality as st(v, o)
                                      where pg_catalog.jsonb_typeof(st.v) = 'object'))) as r
                     from s
                    where s.ex = p_exercise
                    order by s.dt collate pg_catalog."C" desc, s.o desc
                    limit hist_max) as h)
        end
      into p1, p2, p3;
      if 'last_trained' = any(p_parts) then
        out_ := out_ || pg_catalog.jsonb_build_object('last_trained', p1);
      end if;
      if 'sessions' = any(p_parts) then
        out_ := out_ || pg_catalog.jsonb_build_object('sessions', p2);
      end if;
      if 'history' = any(p_parts) then
        out_ := out_ || pg_catalog.jsonb_build_object('history', p3);
      end if;
    end if;

    if 'food' = any(p_parts) then
      -- rows as stored, minus every key outside the nine named
      select coalesce(pg_catalog.jsonb_object_agg(k.dy, k.day_rows), '{}'::jsonb) into p1
        from (select dy.v as dy,
                     (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
                               'id', r.x->'id', 'name', r.x->'name', 'calories', r.x->'calories', 'protein', r.x->'protein',
                               'carbs', r.x->'carbs', 'fat', r.x->'fat', 'servings', r.x->'servings', 'source', r.x->'source',
                               'addedAt', r.x->'addedAt')) order by r.o), '[]'::jsonb)
                        from pg_catalog.jsonb_array_elements(fl->dy.v) with ordinality as r(x, o)
                       where pg_catalog.jsonb_typeof(r.x) = 'object') as day_rows
                from pg_catalog.unnest(days) as dy(v)
               where pg_catalog.jsonb_typeof(fl->dy.v) = 'array') as k;
      out_ := out_ || pg_catalog.jsonb_build_object('food', p1);
    end if;

    if 'water' = any(p_parts) then
      select coalesce(pg_catalog.jsonb_object_agg(dy.v, wa->dy.v), '{}'::jsonb) into p1
        from pg_catalog.unnest(days) as dy(v)
       where pg_catalog.jsonb_typeof(wa->dy.v) = 'number';
      out_ := out_ || pg_catalog.jsonb_build_object('water', p1);
    end if;

    if 'sleep' = any(p_parts) then
      select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
               'date', e.x->'date', 'sleepTime', e.x->'sleepTime', 'wakeTime', e.x->'wakeTime',
               'durationMinutes', e.x->'durationMinutes')) order by (e.x->>'date') collate pg_catalog."C", e.o), '[]'::jsonb)
        into p1
        from pg_catalog.jsonb_array_elements(case when pg_catalog.jsonb_typeof(d->'sleep') = 'array' then d->'sleep' else '[]'::jsonb end) with ordinality as e(x, o)
       where pg_catalog.jsonb_typeof(e.x) = 'object'
         and pg_catalog.jsonb_typeof(e.x->'date') = 'string'
         and (e.x->>'date') ~ iso_day
         and (e.x->>'date') collate pg_catalog."C" between f_txt and t_txt;
      out_ := out_ || pg_catalog.jsonb_build_object('sleep', p1);
    end if;

    if 'cardio' = any(p_parts) then
      select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
               'date', e.x->'date', 'type', e.x->'type', 'duration', e.x->'duration',
               'calories', e.x->'calories')) order by (e.x->>'date') collate pg_catalog."C", e.o), '[]'::jsonb)
        into p1
        from pg_catalog.jsonb_array_elements(case when pg_catalog.jsonb_typeof(d->'cardio') = 'array' then d->'cardio' else '[]'::jsonb end) with ordinality as e(x, o)
       where pg_catalog.jsonb_typeof(e.x) = 'object'
         and pg_catalog.jsonb_typeof(e.x->'date') = 'string'
         and (e.x->>'date') ~ iso_day
         and (e.x->>'date') collate pg_catalog."C" between f_txt and t_txt;
      out_ := out_ || pg_catalog.jsonb_build_object('cardio', p1);
    end if;

    if 'weight' = any(p_parts) then
      w_day := d_to - 7;
      w_txt := pg_catalog.to_char(w_day::timestamp, 'YYYY-MM-DD');
      with w as materialized (
        select e.x->>'date' as dt, e.x->'kg' as kg, e.o
          from pg_catalog.jsonb_array_elements(case when pg_catalog.jsonb_typeof(d->'bodyweight') = 'array' then d->'bodyweight' else '[]'::jsonb end) with ordinality as e(x, o)
         where pg_catalog.jsonb_typeof(e.x) = 'object'
           and pg_catalog.jsonb_typeof(e.x->'date') = 'string'
           and (e.x->>'date') ~ iso_day
           and pg_catalog.jsonb_typeof(e.x->'kg') = 'number'
      )
      select
        (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('date', w.dt, 'kg', w.kg) order by w.dt collate pg_catalog."C", w.o), '[]'::jsonb)
           from w where w.dt collate pg_catalog."C" between f_txt and t_txt),
        (select pg_catalog.jsonb_build_object('date', w.dt, 'kg', w.kg)
           from w where w.dt collate pg_catalog."C" < f_txt
          order by w.dt collate pg_catalog."C" desc, w.o desc limit 1),
        (select pg_catalog.jsonb_build_object('date', w.dt, 'kg', w.kg)
           from w where w.dt collate pg_catalog."C" <= w_txt
          order by w.dt collate pg_catalog."C" desc, w.o desc limit 1),
        (select pg_catalog.jsonb_build_object('date', w.dt, 'kg', w.kg)
           from w where w.dt collate pg_catalog."C" > w_txt and w.dt collate pg_catalog."C" < t_txt
          order by w.dt collate pg_catalog."C", w.o desc limit 1)
      into p1, p2, w_prev, w_next;
      -- the nearer of the two neighbours of to - 7 (a tie: the earlier); a
      -- stored date the calendar refuses keeps the earlier one
      begin
        if w_prev is null then
          p3 := w_next;
        elsif w_next is null then
          p3 := w_prev;
        elsif ((w_next->>'date')::date - w_day) < (w_day - (w_prev->>'date')::date) then
          p3 := w_next;
        else
          p3 := w_prev;
        end if;
      exception when others then
        p3 := w_prev;
      end;
      out_ := out_ || pg_catalog.jsonb_build_object('weight', pg_catalog.jsonb_build_object('entries', p1, 'before', p2, 'week_ago', p3));
    end if;

    if 'targets' = any(p_parts) then
      pc := case when pg_catalog.jsonb_typeof(d->'nutrition') = 'object' then d->'nutrition' else '{}'::jsonb end;
      out_ := out_ || pg_catalog.jsonb_build_object('targets', pg_catalog.jsonb_build_object(
                'mode', pc->'mode',
                'targets', case when pg_catalog.jsonb_typeof(pc->'targets') = 'object' then
                             pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
                               'calories', pc->'targets'->'calories', 'protein', pc->'targets'->'protein',
                               'carbs', pc->'targets'->'carbs', 'fat', pc->'targets'->'fat'))
                           end));
    end if;

    if 'prefs' = any(p_parts) then
      pc := case when pg_catalog.jsonb_typeof(d->'prefs') = 'object' then d->'prefs' else '{}'::jsonb end;
      out_ := out_ || pg_catalog.jsonb_build_object('prefs', pg_catalog.jsonb_build_object('unit', pc->'unit', 'lang', pc->'lang'));
    end if;

    if 'skips' = any(p_parts) then
      select coalesce(pg_catalog.jsonb_object_agg(dy.v, pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
               'at', sk->dy.v->'at', 'seen', sk->dy.v->'seen'))), '{}'::jsonb)
        into p1
        from pg_catalog.unnest(days) as dy(v)
       where pg_catalog.jsonb_typeof(sk->dy.v) = 'object';
      out_ := out_ || pg_catalog.jsonb_build_object('skips', p1);
    end if;

    if 'pending' = any(p_parts) then
      -- the cloud ledger decides: an id in it is settled, whatever the outcome
      select coalesce(pg_catalog.jsonb_object_agg(l.e->>'id', true), '{}'::jsonb) into led
        from pg_catalog.jsonb_array_elements(case when pg_catalog.jsonb_typeof(d->'inbox'->'applied') = 'array' then d->'inbox'->'applied' else '[]'::jsonb end) as l(e)
       where pg_catalog.jsonb_typeof(l.e) = 'object' and pg_catalog.jsonb_typeof(l.e->'id') = 'string';
      select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'id', i.id, 'op', i.op, 'payload', i.payload, 'created_at', i.created_at) order by i.created_at, i.id), '[]'::jsonb)
        into p1
        from public.mcp_inbox i
       where i.user_id = v_uid and i.created_at > t_now - interval '7 days' and not (led ? (i.id::text));
      out_ := out_ || pg_catalog.jsonb_build_object('pending', p1);
    end if;

    -- 5. the answer's size, then the day's charge (conditional: two reads racing
    -- for the last bytes cannot both pass). A refused answer is not charged.
    n := pg_catalog.octet_length(out_::text);
    if n > max_bytes then
      return '{"error": "too large"}'::jsonb;
    end if;
    update public.mcp_connectors c
       set day_at = utc_day,
           day_bytes = case when c.day_at is distinct from utc_day then n else c.day_bytes + n end
     where c.user_id = v_uid and c.scope = v_scope
       and (c.day_at is distinct from utc_day or c.day_bytes + n <= day_max);
    if not found then
      return '{"error": "daily limit"}'::jsonb;
    end if;
    return pg_catalog.jsonb_build_object('data', out_);
  exception when others then
    return '{"error": "bad request"}'::jsonb;
  end;
end;
$$;
revoke all on function public.mcp_read(text, text[], date, date, text, text) from public, anon, authenticated;
grant execute on function public.mcp_read(text, text[], date, date, text, text) to anon;

-- mcp_enqueue: one operation, queued for the app. A suggest link is refused
-- (read only) before the payload is read. The payload must carry an EXACT key
-- set at both levels (the offending key named in `field`: a top-level key by
-- its name, an item's as items[i].key, 0-based; a key name that is not a plain
-- identifier is reported as 'payload' / 'items[i]'):
--   food.add   {date?, items (1-10), repeat?}; item {name (1-80 UTF-16 units
--              after trimming), calories (0-5000), protein?, carbs?, fat?
--              (0-500, default 0)}
--   water.add  {date?, ml (50-3000, whole), repeat?}
--   weight.set {date?, kg (20-400, at most one decimal), repeat?}
-- Every figure is a JSON number written in at most 16 characters, compared as
-- numeric; the date defaults to today in the link's zone and must lie in
-- [today - 14, today]; a text matching the ONE refused-character class (C0,
-- DEL and C1 controls, U+2028, U+2029, U+FFFD, the interlinear marks
-- U+FFF9-U+FFFB, and EVERY code point Unicode draws as nothing, its
-- default-ignorable set, which a model reads and a person cannot see: U+00AD,
-- U+034F, U+061C, U+115F, U+1160, U+17B4, U+17B5, U+180B-U+180F, U+200B,
-- U+200E, U+200F, U+202A-U+202E, U+2060-U+206F, U+3164, U+FE00-U+FE0D,
-- U+FEFF, U+FFA0, U+FFF0-U+FFF8, U+1BCA0-U+1BCA3, U+1D173-U+1D17A and all of
-- U+E0000-U+E0FFF. Four of that set stay allowed, because writing needs them:
-- U+200C and U+200D (Arabic script, emoji), U+FE0E and U+FE0F (an emoji's form) — written below as escapes, never as the
-- characters; the Worker's output cleaner and DB.inbox spell the same class)
-- is refused, never stripped. The row stores the NORMALISED payload (date
-- filled, macros defaulted, the name trimmed, repeat stripped), so the
-- duplicate rule compares like with like: an identical (op, payload) from the
-- last 10 minutes that is still queued answers duplicate with its id, unless
-- repeat is true. Then 40 per account per rolling 24 h and 50 pending, under a
-- per-account advisory lock; the account's rows older than 30 days go first.
create or replace function public.mcp_enqueue(p_token text, p_op text, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  day_max     constant integer := 40;       -- queued per account in a rolling 24 h
  pending_max constant integer := 50;       -- waiting for the app (younger than 7 days, not in the ledger)
  size_max    constant integer := 4096;     -- bytes of payload text
  items_max   constant integer := 10;
  name_max    constant integer := 80;       -- UTF-16 units, the app's measure
  refused     constant text    := '[\u0000-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B\u200E\u200F\u2028-\u202E\u2060-\u206F\u3164\uFE00-\uFE0D\uFEFF\uFFA0\uFFF0-\uFFFB\uFFFD\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0000-\U000E0FFF]';
  t_now   timestamptz := pg_catalog.now();
  a       jsonb;
  v_uid   uuid;
  today   date;
  v_day   date;
  rep     boolean := false;
  allowed text[];
  need    text;
  k       text;
  item    jsonb;
  idx     integer;
  nm      text;
  fig     text;
  v       numeric;
  figs    jsonb;
  items   jsonb := '[]'::jsonb;
  pay     jsonb;
  raw     jsonb;
  led     jsonb;
  dup     uuid;
  n       integer;
  new_id  uuid;
begin
  a := public.mcp_auth(p_token);
  if a ? 'error' then
    return a;
  end if;
  -- after the charge nothing raises: a subtransaction keeps the charge
  begin
    -- a scheduled run's link records nothing (decision 4), enforced here
    if (a->>'scope') is distinct from 'full' then
      return '{"error": "read only"}'::jsonb;
    end if;
    v_uid := (a->>'uid')::uuid;
    today := (t_now at time zone (a->>'tz'))::date;

    if p_op is null or p_op not in ('food.add', 'water.add', 'weight.set') then
      return '{"error": "bad request", "field": "op"}'::jsonb;
    end if;
    if p_payload is null or pg_catalog.jsonb_typeof(p_payload) is distinct from 'object' then
      return '{"error": "bad request", "field": "payload"}'::jsonb;
    end if;
    -- measured before anything walks it (the stored form is measured below)
    if pg_catalog.pg_column_size(p_payload) > 65536 then
      return '{"error": "bad request", "field": "payload"}'::jsonb;
    end if;

    -- the top level: the op's own key, date and repeat optional, nothing else
    allowed := case p_op when 'food.add' then array['date', 'items', 'repeat']
                         when 'water.add' then array['date', 'ml', 'repeat']
                         else array['date', 'kg', 'repeat'] end;
    need := case p_op when 'food.add' then 'items' when 'water.add' then 'ml' else 'kg' end;
    select o.okey into k
      from pg_catalog.jsonb_object_keys(p_payload) as o(okey)
     where not (o.okey = any(allowed))
     order by o.okey collate pg_catalog."C"
     limit 1;
    if k is not null then
      return pg_catalog.jsonb_build_object('error', 'bad request', 'field',
               case when k ~ '^[A-Za-z_][A-Za-z0-9_]{0,31}$' then k else 'payload' end);
    end if;
    if not (p_payload ? need) then
      return pg_catalog.jsonb_build_object('error', 'bad request', 'field', need);
    end if;

    -- the day is fixed HERE, in the link's zone, never at apply time
    if pg_catalog.jsonb_typeof(p_payload->'date') is null or pg_catalog.jsonb_typeof(p_payload->'date') = 'null' then
      v_day := today;
    else
      if pg_catalog.jsonb_typeof(p_payload->'date') <> 'string' then
        return '{"error": "bad request", "field": "date"}'::jsonb;
      end if;
      if (p_payload->>'date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
        return '{"error": "bad request", "field": "date"}'::jsonb;
      end if;
      begin
        v_day := (p_payload->>'date')::date;    -- 2026-02-31 passes the pattern and fails here
      exception when others then
        v_day := null;
      end;
      if v_day is null or v_day < today - 14 or v_day > today then
        return '{"error": "bad request", "field": "date"}'::jsonb;
      end if;
    end if;

    if pg_catalog.jsonb_typeof(p_payload->'repeat') = 'boolean' then
      rep := (p_payload->'repeat')::boolean;
    elsif pg_catalog.jsonb_typeof(p_payload->'repeat') is not null and pg_catalog.jsonb_typeof(p_payload->'repeat') <> 'null' then
      return '{"error": "bad request", "field": "repeat"}'::jsonb;
    end if;

    if p_op = 'water.add' then
      if pg_catalog.jsonb_typeof(p_payload->'ml') is distinct from 'number' then
        return '{"error": "bad request", "field": "ml"}'::jsonb;
      end if;
      if pg_catalog.length(p_payload->>'ml') > 16 then
        return '{"error": "bad request", "field": "ml"}'::jsonb;
      end if;
      v := (p_payload->>'ml')::numeric;
      if v < 50 or v > 3000 or v <> pg_catalog.trunc(v) then
        return '{"error": "bad request", "field": "ml"}'::jsonb;
      end if;
      pay := pg_catalog.jsonb_build_object('date', pg_catalog.to_char(v_day::timestamp, 'YYYY-MM-DD'), 'ml', v::integer);
    elsif p_op = 'weight.set' then
      if pg_catalog.jsonb_typeof(p_payload->'kg') is distinct from 'number' then
        return '{"error": "bad request", "field": "kg"}'::jsonb;
      end if;
      if pg_catalog.length(p_payload->>'kg') > 16 then
        return '{"error": "bad request", "field": "kg"}'::jsonb;
      end if;
      v := (p_payload->>'kg')::numeric;
      -- ONE decimal: DB.bodyweight.log rounds to 0.1 (82.40 is accepted as 82.4)
      if v < 20 or v > 400 or v <> pg_catalog.round(v, 1) then
        return '{"error": "bad request", "field": "kg"}'::jsonb;
      end if;
      pay := pg_catalog.jsonb_build_object('date', pg_catalog.to_char(v_day::timestamp, 'YYYY-MM-DD'), 'kg', pg_catalog.round(v, 1));
    else
      if pg_catalog.jsonb_typeof(p_payload->'items') is distinct from 'array' then
        return '{"error": "bad request", "field": "items"}'::jsonb;
      end if;
      if pg_catalog.jsonb_array_length(p_payload->'items') not between 1 and items_max then
        return '{"error": "bad request", "field": "items"}'::jsonb;
      end if;
      for item, idx in
        select x.v, (x.o - 1)::integer
          from pg_catalog.jsonb_array_elements(p_payload->'items') with ordinality as x(v, o)
         order by x.o
      loop
        if pg_catalog.jsonb_typeof(item) is distinct from 'object' then
          return pg_catalog.jsonb_build_object('error', 'bad request', 'field', 'items[' || idx || ']');
        end if;
        select o.okey into k
          from pg_catalog.jsonb_object_keys(item) as o(okey)
         where not (o.okey = any(array['name', 'calories', 'protein', 'carbs', 'fat']))
         order by o.okey collate pg_catalog."C"
         limit 1;
        if k is not null then
          return pg_catalog.jsonb_build_object('error', 'bad request', 'field',
                   'items[' || idx || ']' || case when k ~ '^[A-Za-z_][A-Za-z0-9_]{0,31}$' then '.' || k else '' end);
        end if;
        -- the name: a string, no refused character, not blank, 1-80 UTF-16 units once trimmed
        if pg_catalog.jsonb_typeof(item->'name') is distinct from 'string' then
          return pg_catalog.jsonb_build_object('error', 'bad request', 'field', 'items[' || idx || '].name');
        end if;
        nm := item->>'name';
        if nm ~ refused then
          return pg_catalog.jsonb_build_object('error', 'bad request', 'field', 'items[' || idx || '].name');
        end if;
        nm := pg_catalog.btrim(nm);
        if nm !~ '[^[:space:]]' or pg_catalog.char_length(nm) > name_max then
          return pg_catalog.jsonb_build_object('error', 'bad request', 'field', 'items[' || idx || '].name');
        end if;
        -- a character past U+FFFF is two UTF-16 units, as the app counts
        if pg_catalog.char_length(nm)
           + (select pg_catalog.count(*)::integer
                from pg_catalog.regexp_split_to_table(nm, '') as c(ch)
               where pg_catalog.ascii(c.ch) > 65535) > name_max then
          return pg_catalog.jsonb_build_object('error', 'bad request', 'field', 'items[' || idx || '].name');
        end if;
        figs := pg_catalog.jsonb_build_object('name', nm);
        foreach fig in array array['calories', 'protein', 'carbs', 'fat'] loop
          if pg_catalog.jsonb_typeof(item->fig) is null or pg_catalog.jsonb_typeof(item->fig) = 'null' then
            if fig = 'calories' then
              return pg_catalog.jsonb_build_object('error', 'bad request', 'field', 'items[' || idx || '].calories');
            end if;
            v := 0;
          else
            if pg_catalog.jsonb_typeof(item->fig) <> 'number' then
              return pg_catalog.jsonb_build_object('error', 'bad request', 'field', 'items[' || idx || '].' || fig);
            end if;
            if pg_catalog.length(item->>fig) > 16 then
              return pg_catalog.jsonb_build_object('error', 'bad request', 'field', 'items[' || idx || '].' || fig);
            end if;
            v := (item->>fig)::numeric;
            if v < 0 or v > (case when fig = 'calories' then 5000 else 500 end) then
              return pg_catalog.jsonb_build_object('error', 'bad request', 'field', 'items[' || idx || '].' || fig);
            end if;
          end if;
          figs := figs || pg_catalog.jsonb_build_object(fig, v);
        end loop;
        items := items || pg_catalog.jsonb_build_array(figs);
      end loop;
      pay := pg_catalog.jsonb_build_object('date', pg_catalog.to_char(v_day::timestamp, 'YYYY-MM-DD'), 'items', items);
    end if;
    -- the stored form is measured too (the table's CHECK would raise 23514)
    if pg_catalog.octet_length(pay::text) > size_max then
      return '{"error": "bad request", "field": "payload"}'::jsonb;
    end if;

    -- one account at a time: the rules below are read -> decide -> write (35's lock)
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('public.mcp_inbox:' || v_uid::text, 0));
    -- nothing runs on a schedule (no pg_cron, 30): the account's old rows go here
    delete from public.mcp_inbox i where i.user_id = v_uid and i.created_at < t_now - interval '30 days';

    -- the duplicate rule: the cloud ledger says whether a twin is still queued
    if not rep and exists (select 1 from public.mcp_inbox i
                            where i.user_id = v_uid and i.op = p_op and i.payload = pay
                              and i.created_at > t_now - interval '10 minutes') then
      select vd.data->'inbox'->'applied' into raw from public.vault_data vd where vd.user_id = v_uid;
      select coalesce(pg_catalog.jsonb_object_agg(l.e->>'id', true), '{}'::jsonb) into led
        from pg_catalog.jsonb_array_elements(case when pg_catalog.jsonb_typeof(raw) = 'array' then raw else '[]'::jsonb end) as l(e)
       where pg_catalog.jsonb_typeof(l.e) = 'object' and pg_catalog.jsonb_typeof(l.e->'id') = 'string';
      select i.id into dup
        from public.mcp_inbox i
       where i.user_id = v_uid and i.op = p_op and i.payload = pay
         and i.created_at > t_now - interval '10 minutes'
         and not (led ? (i.id::text))
       order by i.created_at desc, i.id desc
       limit 1;
      if dup is not null then
        return pg_catalog.jsonb_build_object('error', 'duplicate', 'id', dup);
      end if;
    end if;

    -- the caps, counted as DEFINER (a count under RLS counts nothing: 27)
    select pg_catalog.count(*)::integer into n
      from public.mcp_inbox i
     where i.user_id = v_uid and i.created_at > t_now - interval '1 day';
    if n >= day_max then
      return '{"error": "daily limit"}'::jsonb;
    end if;
    select pg_catalog.count(*)::integer into n
      from public.mcp_inbox i
     where i.user_id = v_uid and i.created_at > t_now - interval '7 days';
    if n >= pending_max then
      -- only now is the ledger needed: settled rows do not count
      if led is null then
        select vd.data->'inbox'->'applied' into raw from public.vault_data vd where vd.user_id = v_uid;
        select coalesce(pg_catalog.jsonb_object_agg(l.e->>'id', true), '{}'::jsonb) into led
          from pg_catalog.jsonb_array_elements(case when pg_catalog.jsonb_typeof(raw) = 'array' then raw else '[]'::jsonb end) as l(e)
         where pg_catalog.jsonb_typeof(l.e) = 'object' and pg_catalog.jsonb_typeof(l.e->'id') = 'string';
      end if;
      select pg_catalog.count(*)::integer into n
        from public.mcp_inbox i
       where i.user_id = v_uid and i.created_at > t_now - interval '7 days' and not (led ? (i.id::text));
      if n >= pending_max then
        return '{"error": "inbox full"}'::jsonb;
      end if;
    end if;

    insert into public.mcp_inbox (user_id, op, payload) values (v_uid, p_op, pay)
      returning id into new_id;
    return pg_catalog.jsonb_build_object('data', pg_catalog.jsonb_build_object('id', new_id, 'date', pay->'date', 'status', 'queued'));
  exception when others then
    return '{"error": "bad request"}'::jsonb;
  end;
end;
$$;
revoke all on function public.mcp_enqueue(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.mcp_enqueue(text, text, jsonb) to anon;

-- ── 4. the signed-in app's side (authenticated, auth.uid()) ─────────────────

-- connector_status: is this account the active owner, which links exist (never
-- a hash), and how many operations wait. `available` is «an admins row and an
-- active account»; a link can exist while it is false (a demoted owner), and
-- the app then still draws the row so that the link can be cancelled. Nobody
-- (no uid) gets available: false.
create or replace function public.connector_status()
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  uid   uuid := auth.uid();
  t_now timestamptz := pg_catalog.now();
  ok    boolean;
  f_on  boolean;
  f_cr  timestamptz;
  f_us  timestamptz;
  s_on  boolean;
  s_cr  timestamptz;
  s_us  timestamptz;
  raw   jsonb;
  led   jsonb;
  p     integer := 0;
begin
  if uid is null then
    return '{"available": false, "links": {"full": {"linked": false, "created_at": null, "used_at": null}, "suggest": {"linked": false, "created_at": null, "used_at": null}}, "pending": 0}'::jsonb;
  end if;
  ok := exists (select 1 from public.admins ad where ad.user_id = uid)
        and not exists (select 1 from public.user_flags f where f.user_id = uid and f.status is distinct from 'active');
  select true, c.created_at, c.used_at into f_on, f_cr, f_us from public.mcp_connectors c where c.user_id = uid and c.scope = 'full';
  select true, c.created_at, c.used_at into s_on, s_cr, s_us from public.mcp_connectors c where c.user_id = uid and c.scope = 'suggest';
  if exists (select 1 from public.mcp_inbox i where i.user_id = uid and i.created_at > t_now - interval '7 days') then
    select vd.data->'inbox'->'applied' into raw from public.vault_data vd where vd.user_id = uid;
    select coalesce(pg_catalog.jsonb_object_agg(l.e->>'id', true), '{}'::jsonb) into led
      from pg_catalog.jsonb_array_elements(case when pg_catalog.jsonb_typeof(raw) = 'array' then raw else '[]'::jsonb end) as l(e)
     where pg_catalog.jsonb_typeof(l.e) = 'object' and pg_catalog.jsonb_typeof(l.e->'id') = 'string';
    select pg_catalog.count(*)::integer into p
      from public.mcp_inbox i
     where i.user_id = uid and i.created_at > t_now - interval '7 days' and not (led ? (i.id::text));
  end if;
  return pg_catalog.jsonb_build_object(
           'available', ok,
           'links', pg_catalog.jsonb_build_object(
             'full',    pg_catalog.jsonb_build_object('linked', coalesce(f_on, false), 'created_at', f_cr, 'used_at', f_us),
             'suggest', pg_catalog.jsonb_build_object('linked', coalesce(s_on, false), 'created_at', s_cr, 'used_at', s_us)),
           'pending', p);
end;
$$;
revoke all on function public.connector_status() from public, anon, authenticated;
grant execute on function public.connector_status() to authenticated;

-- connector_create: the owner makes (or replaces) one link. The app sends only
-- the SHA-256 of the token it made and its IANA zone. A new key REPLACES that
-- scope's row (the old token answers unauthorized from now on) and resets its
-- counters; a new FULL key also deletes the account's inbox rows, so nothing
-- the old key queued can still land. A hash already held by any link (the
-- other scope's, another account's) is 'bad request', like a bad shape.
create or replace function public.connector_create(p_scope text, p_hash text, p_tz text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  -- owner-only (decision 1): an admins row and an active account (auth.uid()
  -- is set here, but the row is read the way mcp_auth reads it)
  if not exists (select 1 from public.admins ad where ad.user_id = uid)
     or exists (select 1 from public.user_flags f where f.user_id = uid and f.status is distinct from 'active') then
    raise exception 'not available';
  end if;
  if p_scope is null or p_scope not in ('full', 'suggest') then
    raise exception 'bad request';
  end if;
  if p_hash is null or pg_catalog.length(p_hash) <> 64 or p_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'bad request';
  end if;
  if p_tz is null or pg_catalog.char_length(p_tz) not between 1 and 64 then
    raise exception 'bad request';
  end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = p_tz) then
    raise exception 'bad request';
  end if;
  begin
    insert into public.mcp_connectors (user_id, scope, token_hash, tz)
      values (uid, p_scope, p_hash, p_tz)
      on conflict (user_id, scope) do update
        set token_hash = excluded.token_hash,
            tz         = excluded.tz,
            created_at = pg_catalog.now(),
            used_at    = null,
            win_at     = null,
            win_n      = 0,
            day_at     = null,
            day_bytes  = 0;
  exception when unique_violation then
    raise exception 'bad request';
  end;
  if p_scope = 'full' then
    delete from public.mcp_inbox i where i.user_id = uid;
  end if;
  return '{"ok": true}'::jsonb;
end;
$$;
revoke all on function public.connector_create(text, text, text) from public, anon, authenticated;
grant execute on function public.connector_create(text, text, text) to authenticated;

-- connector_revoke: deletes that link; revoking FULL also deletes every inbox
-- row of the account. No admin and no ban check: a demoted or blocked owner
-- must still be able to unlink (35's withdraw rule). Unlinking one scope
-- leaves the other working.
create or replace function public.connector_revoke(p_scope text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if p_scope is null or p_scope not in ('full', 'suggest') then
    raise exception 'bad request';
  end if;
  delete from public.mcp_connectors c where c.user_id = uid and c.scope = p_scope;
  if p_scope = 'full' then
    delete from public.mcp_inbox i where i.user_id = uid;
  end if;
  return '{"ok": true}'::jsonb;
end;
$$;
revoke all on function public.connector_revoke(text) from public, anon, authenticated;
grant execute on function public.connector_revoke(text) to authenticated;

-- inbox_pull: the signed-in app takes up to 20 operations younger than 7 days
-- whose id is NOT in the cloud ledger and that are unclaimed, or whose lease
-- ran out, or that THIS device already holds; claims them for p_device for 10
-- minutes (two open devices must not both apply one: every signed-in device
-- pushes the blob, 22). The device id coordinates the owner's own devices; it
-- is not a security boundary: every statement filters by auth.uid(). p_tz is
-- compared with the stored zone first, validated only when it differs, and
-- IGNORED when unknown (never a raise: the records must still be delivered).
-- Sets tz (when valid and changed) and seen_at on the account's links, and
-- deletes the account's rows older than 30 days. keep_after is the server's
-- clock minus 10 days: the app trims ledger entries older than it, and since
-- nothing older than 7 days is ever offered, an operation can never return
-- after its entry was trimmed. Anyone but the active owner, and nobody, gets
-- {"available": false}.
create or replace function public.inbox_pull(p_device text, p_tz text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  uid    uuid := auth.uid();
  t_now  timestamptz := pg_catalog.now();
  lease  constant interval := interval '10 minutes';
  linked boolean;
  raw    jsonb;
  led    jsonb := '{}'::jsonb;
  r      jsonb := '[]'::jsonb;
begin
  if uid is null then
    return '{"available": false}'::jsonb;
  end if;
  if not exists (select 1 from public.admins ad where ad.user_id = uid)
     or exists (select 1 from public.user_flags f where f.user_id = uid and f.status is distinct from 'active') then
    return '{"available": false}'::jsonb;
  end if;
  if p_device is null or pg_catalog.length(p_device) not between 8 and 64 or p_device !~ '^[A-Za-z0-9_-]{8,64}$' then
    raise exception 'bad request';
  end if;
  linked := exists (select 1 from public.mcp_connectors c where c.user_id = uid);
  if linked then
    if p_tz is not null and pg_catalog.char_length(p_tz) between 1 and 64 then
      if exists (select 1 from public.mcp_connectors c where c.user_id = uid and c.tz is distinct from p_tz) then
        if exists (select 1 from pg_catalog.pg_timezone_names z where z.name = p_tz) then
          update public.mcp_connectors c set tz = p_tz where c.user_id = uid and c.tz is distinct from p_tz;
        end if;
      end if;
    end if;
    update public.mcp_connectors c set seen_at = t_now where c.user_id = uid;
  end if;
  delete from public.mcp_inbox i where i.user_id = uid and i.created_at < t_now - interval '30 days';
  if exists (select 1 from public.mcp_inbox i where i.user_id = uid and i.created_at > t_now - interval '7 days') then
    select vd.data->'inbox'->'applied' into raw from public.vault_data vd where vd.user_id = uid;
    select coalesce(pg_catalog.jsonb_object_agg(l.e->>'id', true), '{}'::jsonb) into led
      from pg_catalog.jsonb_array_elements(case when pg_catalog.jsonb_typeof(raw) = 'array' then raw else '[]'::jsonb end) as l(e)
     where pg_catalog.jsonb_typeof(l.e) = 'object' and pg_catalog.jsonb_typeof(l.e->'id') = 'string';
    with claimed as (
      update public.mcp_inbox i
         set claimed_by = p_device, claimed_until = t_now + lease
       where i.user_id = uid
         and i.id in (
           select j.id
             from public.mcp_inbox j
            where j.user_id = uid
              and j.created_at > t_now - interval '7 days'
              and not (led ? (j.id::text))
              and (j.claimed_by is null or j.claimed_until is null or j.claimed_until < t_now or j.claimed_by = p_device)
            order by j.created_at, j.id
            limit 20
            for update skip locked)
      returning i.id, i.op, i.payload, i.created_at
    )
    select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
             'id', c.id, 'op', c.op, 'payload', c.payload, 'created_at', c.created_at) order by c.created_at, c.id), '[]'::jsonb)
      into r
      from claimed c;
  end if;
  return pg_catalog.jsonb_build_object('available', true, 'linked', linked, 'keep_after', t_now - interval '10 days', 'ops', r);
end;
$$;
revoke all on function public.inbox_pull(text, text) from public, anon, authenticated;
grant execute on function public.inbox_pull(text, text) to authenticated;

-- ── 5. delete_own_account: 35's body, plus the connector's two tables ──────
-- feedback is DELETED here (not left user_id-null): the function has always
-- deleted it, and privacy.html documents deletion accordingly. The one thing
-- that survives an account deletion is audit_log (no auth.users FK).
create or replace function public.delete_own_account()
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;

  delete from public.feedback      where user_id = uid;
  delete from public.client_errors where user_id = uid;

  -- Caller-owned catalog rows. Nothing references them any more: the mirror
  -- tables that once pointed at exercises/cardio_types are gone (18).
  delete from public.exercises     where owner_id = uid;
  delete from public.cardio_types  where owner_id = uid;

  delete from public.profiles      where user_id = uid;
  delete from public.user_flags    where user_id = uid;
  delete from public.admins        where user_id = uid;
  delete from public.vault_data    where user_id = uid;

  -- 35: every recipe this account shared (the foreign key would cascade them;
  -- erasure names its tables, 16's rule)
  delete from public.shared_recipes where author = uid;

  -- 36: the Claude connector's queued operations and its links (the foreign
  -- keys cascade too; named for the same rule)
  delete from public.mcp_inbox      where user_id = uid;
  delete from public.mcp_connectors where user_id = uid;

  -- Last by design: after this succeeds, no account remains even if the client
  -- later fails to sweep non-transactional Storage objects.
  delete from auth.users where id = uid;
end;
$$;
revoke all on function public.delete_own_account() from public, anon, authenticated;
grant execute on function public.delete_own_account() to authenticated;

-- PostgREST re-reads its schema cache when this NOTIFY is delivered (at the
-- COMMIT), so the Worker's and the app's first calls find the functions.
notify pgrst, 'reload schema';

-- ════════════════════════════════════════════════════════════════════════════
-- VERIFY — inside the transaction: any failure raises, and nothing commits.
-- Blocks that write (rows, roles, claims) end in ROLLBACK-OK, so no probe row
-- and no setting survives them.
-- ════════════════════════════════════════════════════════════════════════════

-- 1. BY COUNT: the doors, the privileges, the snapshot, the hash
do $$
declare
  fn     text;
  tbl    text;
  rl     text;
  after_ text;
  got    text;
begin
  foreach tbl in array array['public.mcp_connectors', 'public.mcp_inbox'] loop
    if not exists (select 1 from pg_catalog.pg_class c where c.oid = pg_catalog.to_regclass(tbl) and c.relrowsecurity) then
      raise exception 'VERIFY 1 failed: % is missing or row level security is off', tbl;
    end if;
    if exists (select 1 from pg_catalog.pg_policy p where p.polrelid = pg_catalog.to_regclass(tbl)) then
      raise exception 'VERIFY 1 failed: % carries a policy: the definer functions must be the only door', tbl;
    end if;
    foreach rl in array array['anon', 'authenticated'] loop
      if pg_catalog.has_table_privilege(rl, pg_catalog.to_regclass(tbl), 'select,insert,update,delete,truncate,references,trigger,maintain')
         or exists (select 1 from pg_catalog.pg_attribute a
                     where a.attrelid = pg_catalog.to_regclass(tbl) and a.attnum > 0 and not a.attisdropped
                       and pg_catalog.has_column_privilege(rl, pg_catalog.to_regclass(tbl), a.attnum, 'select,insert,update,references')) then
        raise exception 'VERIFY 1 failed: % holds a privilege on %', rl, tbl;
      end if;
    end loop;
  end loop;
  if pg_catalog.to_regclass('public.mcp_inbox_user_idx') is null then
    raise exception 'VERIFY 1 failed: the index mcp_inbox_user_idx is missing';
  end if;
  -- one token, one account: `create table if not exists` keeps a table that was
  -- already there, whatever its shape, so the two keys are asserted, not assumed
  if not exists (select 1 from pg_catalog.pg_index x
                   join pg_catalog.pg_attribute a on a.attrelid = x.indrelid and a.attnum = x.indkey[0]
                  where x.indrelid = pg_catalog.to_regclass('public.mcp_connectors')
                    and x.indisunique and x.indnatts = 1 and x.indpred is null and a.attname = 'token_hash') then
    raise exception 'VERIFY 1 failed: public.mcp_connectors has no unique index on token_hash alone';
  end if;
  if not exists (select 1 from pg_catalog.pg_index x
                  where x.indrelid = pg_catalog.to_regclass('public.mcp_connectors') and x.indisprimary and x.indnatts = 2
                    and (select pg_catalog.array_agg(a.attname::text order by a.attname::text) from pg_catalog.pg_attribute a
                          where a.attrelid = x.indrelid and a.attnum = any (x.indkey)) = array['scope', 'user_id']) then
    raise exception 'VERIFY 1 failed: the primary key of public.mcp_connectors is not (user_id, scope)';
  end if;

  -- one overload per name: a stale signature would stay callable beside the new one
  if (select pg_catalog.count(*) from pg_catalog.pg_proc p join pg_catalog.pg_namespace s on s.oid = p.pronamespace
       where s.nspname = 'public'
         and p.proname in ('mcp_auth', 'mcp_status', 'mcp_read', 'mcp_enqueue', 'connector_status', 'connector_create', 'connector_revoke', 'inbox_pull', 'delete_own_account')) <> 9 then
    raise exception 'VERIFY 1 failed: the nine names do not have exactly one signature each';
  end if;
  foreach fn in array array[
    'public.mcp_auth(text)',
    'public.mcp_status(text,integer)',
    'public.mcp_read(text,text[],date,date,text,text)',
    'public.mcp_enqueue(text,text,jsonb)',
    'public.connector_status()',
    'public.connector_create(text,text,text)',
    'public.connector_revoke(text)',
    'public.inbox_pull(text,text)',
    'public.delete_own_account()'
  ] loop
    if not exists (select 1 from pg_catalog.pg_proc p
                    where p.oid = pg_catalog.to_regprocedure(fn) and p.prosecdef
                      and exists (select 1 from pg_catalog.unnest(p.proconfig) c where c like 'search_path=%')) then
      raise exception 'VERIFY 1 failed: % is missing, or not a SECURITY DEFINER with a pinned search_path', fn;
    end if;
    if pg_catalog.has_function_privilege('public', pg_catalog.to_regprocedure(fn), 'execute') then
      raise exception 'VERIFY 1 failed: PUBLIC can execute %', fn;
    end if;
  end loop;

  -- the new names, by role: anon exactly the three, authenticated exactly the
  -- app's four (+ delete_own_account, which is in the snapshot), mcp_auth nobody
  select coalesce(pg_catalog.string_agg(p.proname::text, ',' order by p.proname::text), '') into got
    from pg_catalog.pg_proc p join pg_catalog.pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'public'
     and p.proname in ('mcp_auth', 'mcp_status', 'mcp_read', 'mcp_enqueue', 'connector_status', 'connector_create', 'connector_revoke', 'inbox_pull')
     and pg_catalog.has_function_privilege('anon', p.oid, 'execute');
  if got <> 'mcp_enqueue,mcp_read,mcp_status' then
    raise exception 'VERIFY 1 failed: anon executes [%] of the new functions, expected [mcp_enqueue,mcp_read,mcp_status]', got;
  end if;
  select coalesce(pg_catalog.string_agg(p.proname::text, ',' order by p.proname::text), '') into got
    from pg_catalog.pg_proc p join pg_catalog.pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'public'
     and p.proname in ('mcp_auth', 'mcp_status', 'mcp_read', 'mcp_enqueue', 'connector_status', 'connector_create', 'connector_revoke', 'inbox_pull')
     and pg_catalog.has_function_privilege('authenticated', p.oid, 'execute');
  if got <> 'connector_create,connector_revoke,connector_status,inbox_pull' then
    raise exception 'VERIFY 1 failed: authenticated executes [%] of the new functions, expected [connector_create,connector_revoke,connector_status,inbox_pull]', got;
  end if;
  if not pg_catalog.has_function_privilege('authenticated', 'public.delete_own_account()', 'execute')
     or pg_catalog.has_function_privilege('anon', 'public.delete_own_account()', 'execute') then
    raise exception 'VERIFY 1 failed: delete_own_account() must be executable by authenticated and by nobody else';
  end if;

  -- every OTHER definer anon and authenticated may execute is what GATE 0 saw
  select coalesce(pg_catalog.string_agg(p.proname::text || '(' || pg_catalog.pg_get_function_identity_arguments(p.oid) || ')', ',' order by p.proname::text, p.oid), '')
    into after_
    from pg_catalog.pg_proc p join pg_catalog.pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'public' and p.prosecdef
     and p.proname not in ('mcp_auth', 'mcp_status', 'mcp_read', 'mcp_enqueue', 'connector_status', 'connector_create', 'connector_revoke', 'inbox_pull')
     and not exists (select 1 from pg_catalog.pg_depend dep
                      where dep.classid = 'pg_catalog.pg_proc'::pg_catalog.regclass
                        and dep.objid = p.oid and dep.deptype = 'e')
     and pg_catalog.has_function_privilege('anon', p.oid, 'execute');
  if after_ is distinct from pg_catalog.current_setting('mcp36.anon_before', true) then
    raise exception 'VERIFY 1 failed: anon''s other definer functions changed during this file: [%] before, [%] after', pg_catalog.current_setting('mcp36.anon_before', true), after_;
  end if;
  select coalesce(pg_catalog.string_agg(p.proname::text || '(' || pg_catalog.pg_get_function_identity_arguments(p.oid) || ')', ',' order by p.proname::text, p.oid), '')
    into after_
    from pg_catalog.pg_proc p join pg_catalog.pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'public' and p.prosecdef
     and p.proname not in ('mcp_auth', 'mcp_status', 'mcp_read', 'mcp_enqueue', 'connector_status', 'connector_create', 'connector_revoke', 'inbox_pull')
     and not exists (select 1 from pg_catalog.pg_depend dep
                      where dep.classid = 'pg_catalog.pg_proc'::pg_catalog.regclass
                        and dep.objid = p.oid and dep.deptype = 'e')
     and pg_catalog.has_function_privilege('authenticated', p.oid, 'execute');
  if after_ is distinct from pg_catalog.current_setting('mcp36.auth_before', true) then
    raise exception 'VERIFY 1 failed: authenticated''s other definer functions changed during this file: [%] before, [%] after', pg_catalog.current_setting('mcp36.auth_before', true), after_;
  end if;

  -- the pinned vector: SHA-256 of fit_ + 43 × A, lower-case hex (scripts/test-inbox.js
  -- holds the app's own hash to node's SHA-256 of the key it made)
  if pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to('fit_' || pg_catalog.repeat('A', 43), 'UTF8')), 'hex')
     <> 'b0ff063c4bb1d6b63f6fb0fd300b868d7740ae6f4cd9ed49b784fde11dde31ef' then
    raise exception 'VERIFY 1 failed: the token hash does not equal the pinned vector';
  end if;
  raise notice 'VERIFY 1 ok: RLS on both tables, no policy, no client privilege; nine definer functions pinned, one signature each; anon executes exactly the three, authenticated exactly the four, mcp_auth nobody; every other definer as GATE 0 saw it; the hash equals the pinned vector';
end $$;

-- 2. BY CALLING, with nothing valid: as anon, and as a session with no sub
do $$
declare
  tok    text;
  r      jsonb;
  caught text;
  i      integer := 0;
begin
  perform pg_catalog.set_config('request.jwt.claim.sub', '', true);
  perform pg_catalog.set_config('request.jwt.claims', '{"role": "anon"}', true);
  set local role anon;
  -- a null, a malformed and a well-formed unknown token: the same word from all three
  foreach tok in array array[null, 'fit_short', 'fit_' || pg_catalog.repeat('A', 43)] loop
    i := i + 1;
    r := public.mcp_status(tok, 0);
    if r is distinct from '{"error": "unauthorized"}'::jsonb then
      raise exception 'VERIFY 2 failed: mcp_status with token % answered %', i, r;
    end if;
    r := public.mcp_read(tok, array['day'], null, null, null, null);
    if r is distinct from '{"error": "unauthorized"}'::jsonb then
      raise exception 'VERIFY 2 failed: mcp_read with token % answered %', i, r;
    end if;
    r := public.mcp_enqueue(tok, 'water.add', '{"ml": 250}'::jsonb);
    if r is distinct from '{"error": "unauthorized"}'::jsonb then
      raise exception 'VERIFY 2 failed: mcp_enqueue with token % answered %', i, r;
    end if;
  end loop;
  -- what anon must not reach at all
  caught := null;
  begin
    r := public.mcp_auth('fit_' || pg_catalog.repeat('A', 43));
  exception when insufficient_privilege then caught := '42501';
  end;
  if caught is null then
    raise exception 'VERIFY 2 failed: anon could call mcp_auth';
  end if;
  caught := null;
  begin
    perform 1 from public.mcp_connectors limit 1;
  exception when insufficient_privilege then caught := '42501';
  end;
  if caught is null then
    raise exception 'VERIFY 2 failed: anon could read mcp_connectors';
  end if;
  caught := null;
  begin
    perform 1 from public.mcp_inbox limit 1;
  exception when insufficient_privilege then caught := '42501';
  end;
  if caught is null then
    raise exception 'VERIFY 2 failed: anon could read mcp_inbox';
  end if;
  caught := null;
  begin
    r := public.connector_status();
  exception when insufficient_privilege then caught := '42501';
  end;
  if caught is null then
    raise exception 'VERIFY 2 failed: anon could call connector_status';
  end if;
  caught := null;
  begin
    r := public.inbox_pull('verify36-device', 'Asia/Riyadh');
  exception when insufficient_privilege then caught := '42501';
  end;
  if caught is null then
    raise exception 'VERIFY 2 failed: anon could call inbox_pull';
  end if;
  reset role;

  -- a signed-in role with no sub: nobody
  perform pg_catalog.set_config('request.jwt.claims', '{"role": "authenticated"}', true);
  set local role authenticated;
  r := public.connector_status();
  if r is distinct from '{"available": false, "links": {"full": {"linked": false, "created_at": null, "used_at": null}, "suggest": {"linked": false, "created_at": null, "used_at": null}}, "pending": 0}'::jsonb then
    raise exception 'VERIFY 2 failed: connector_status() as nobody answered %', r;
  end if;
  r := public.inbox_pull('verify36-device', 'Asia/Riyadh');
  if r is distinct from '{"available": false}'::jsonb then
    raise exception 'VERIFY 2 failed: inbox_pull() as nobody answered %', r;
  end if;
  caught := null;
  begin
    r := public.connector_create('full', pg_catalog.repeat('a', 64), 'Asia/Riyadh');
  exception when others then caught := sqlerrm;
  end;
  if caught is distinct from 'not authenticated' then
    raise exception 'VERIFY 2 failed: connector_create() as nobody gave "%"', caught;
  end if;
  caught := null;
  begin
    r := public.connector_revoke('full');
  exception when others then caught := sqlerrm;
  end;
  if caught is distinct from 'not authenticated' then
    raise exception 'VERIFY 2 failed: connector_revoke() as nobody gave "%"', caught;
  end if;
  caught := null;
  begin
    perform public.delete_own_account();
  exception when others then caught := sqlerrm;
  end;
  if caught is distinct from 'not authenticated' then
    raise exception 'VERIFY 2 failed: delete_own_account() as nobody gave "%"', caught;
  end if;
  caught := null;
  begin
    r := public.mcp_read('fit_' || pg_catalog.repeat('A', 43), array['day'], null, null, null, null);
  exception when insufficient_privilege then caught := '42501';
  end;
  if caught is null then
    raise exception 'VERIFY 2 failed: authenticated could call mcp_read';
  end if;
  reset role;

  raise exception 'ROLLBACK-OK: VERIFY 2';
exception
  when others then
    -- strpos(), NOT position(): position(x in y) is SQL grammar and cannot be pg_catalog-qualified (28)
    if pg_catalog.strpos(sqlerrm, 'ROLLBACK-OK: VERIFY 2') = 0 then raise; end if;
    raise notice 'VERIFY 2 ok: a null, a malformed and an unknown token answer unauthorized from all three anon functions; anon reaches neither table, mcp_auth nor the app''s functions; as nobody, status and pull answer available false and create, revoke and erasure raise not authenticated; authenticated cannot call mcp_read';
end $$;

-- 3. one round trip for a THROWAWAY admin account, rolled back
do $$
declare
  a      uuid := pg_catalog.gen_random_uuid();
  tok_f  text := 'fit_' || pg_catalog.translate(pg_catalog.rtrim(pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.gen_random_uuid()::text, 'UTF8')), 'base64'), '='), '+/', '-_');
  tok_s  text := 'fit_' || pg_catalog.translate(pg_catalog.rtrim(pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.gen_random_uuid()::text, 'UTF8')), 'base64'), '='), '+/', '-_');
  tok_f2 text := 'fit_' || pg_catalog.translate(pg_catalog.rtrim(pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.gen_random_uuid()::text, 'UTF8')), 'base64'), '='), '+/', '-_');
  r      jsonb;
  qid    text;
  n      integer;
  today  text := pg_catalog.to_char((pg_catalog.now() at time zone 'Asia/Riyadh')::date::timestamp, 'YYYY-MM-DD');
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                          created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
    values (a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
            'verify36a-' || a || '@example.invalid', '', pg_catalog.now(), pg_catalog.now(), '{}'::jsonb, '{}'::jsonb);
  insert into public.admins (user_id) values (a);
  -- auth.uid() reads the legacy setting FIRST: clear it, so the block acts as the throwaway account whatever the session carries
  perform pg_catalog.set_config('request.jwt.claim.sub', '', true);
  insert into public.vault_data (user_id, data)
    values (a, '{"exercises": [{"id": "verify36ex", "name": "Bench", "category": "chest", "isCustom": true, "customImage": "data:image/jpeg;base64,AAAA"}], "inbox": {"applied": []}}'::jsonb);

  -- the app makes both links (only the hashes travel)
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.connector_create('full', pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(tok_f, 'UTF8')), 'hex'), 'Asia/Riyadh');
  r := public.connector_create('suggest', pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(tok_s, 'UTF8')), 'hex'), 'Asia/Riyadh');
  r := public.connector_status();
  reset role;
  if (r->>'available') is distinct from 'true' or (r->'links'->'full'->>'linked') is distinct from 'true'
     or (r->'links'->'suggest'->>'linked') is distinct from 'true' or pg_catalog.strpos(r::text, 'hash') > 0 then
    raise exception 'VERIFY 3 failed: after two links connector_status() answered %', r;
  end if;

  -- a read, charged exactly once, without the photo
  perform pg_catalog.set_config('request.jwt.claims', '{"role": "anon"}', true);
  set local role anon;
  r := public.mcp_read(tok_f, array['exercises'], null, null, null, null);
  reset role;
  if (r->'data'->'exercises'->0->>'name') is distinct from 'Bench' or pg_catalog.strpos(r::text, 'customImage') > 0 then
    raise exception 'VERIFY 3 failed: the read answered %', r;
  end if;
  select c.win_n into n from public.mcp_connectors c where c.user_id = a and c.scope = 'full';
  if n is distinct from 1 then
    raise exception 'VERIFY 3 failed: one read charged the hourly window % times', n;
  end if;
  if not exists (select 1 from public.mcp_connectors c where c.user_id = a and c.scope = 'full' and c.day_bytes > 0 and c.used_at is not null) then
    raise exception 'VERIFY 3 failed: the read did not charge the day''s bytes';
  end if;

  -- a record queued, normalised; the refused class bites (and so compiles)
  set local role anon;
  r := public.mcp_enqueue(tok_f, 'food.add', '{"items": [{"name": "  فول مدمس  ", "calories": 250}]}'::jsonb);
  reset role;
  qid := r->'data'->>'id';
  if qid is null or (r->'data'->>'status') is distinct from 'queued' or (r->'data'->>'date') is distinct from today then
    raise exception 'VERIFY 3 failed: the enqueue answered %', r;
  end if;
  if not exists (select 1 from public.mcp_inbox i
                  where i.id = qid::uuid and i.user_id = a and i.op = 'food.add'
                    and i.payload = pg_catalog.jsonb_build_object('date', today, 'items',
                          '[{"name": "فول مدمس", "calories": 250, "protein": 0, "carbs": 0, "fat": 0}]'::jsonb)) then
    raise exception 'VERIFY 3 failed: the stored payload is not the normalised form';
  end if;
  set local role anon;
  r := public.mcp_enqueue(tok_f, 'food.add', pg_catalog.jsonb_build_object('items', pg_catalog.jsonb_build_array(
         pg_catalog.jsonb_build_object('name', 'abc' || pg_catalog.chr(8238) || 'def', 'calories', 100))));
  reset role;
  if r is distinct from '{"error": "bad request", "field": "items[0].name"}'::jsonb then
    raise exception 'VERIFY 3 failed: a name carrying U+202E answered %', r;
  end if;
  set local role anon;
  r := public.mcp_enqueue(tok_f, 'food.add', pg_catalog.jsonb_build_object('items', pg_catalog.jsonb_build_array(
         pg_catalog.jsonb_build_object('name', 'abc' || pg_catalog.chr(1) || 'def', 'calories', 100))));
  reset role;
  if r is distinct from '{"error": "bad request", "field": "items[0].name"}'::jsonb then
    raise exception 'VERIFY 3 failed: a name carrying U+0001 answered %', r;
  end if;
  -- the invisible ranges: a tag character (U+E0061) and a zero-width space
  set local role anon;
  r := public.mcp_enqueue(tok_f, 'food.add', pg_catalog.jsonb_build_object('items', pg_catalog.jsonb_build_array(
         pg_catalog.jsonb_build_object('name', 'abc' || pg_catalog.chr(917601) || 'def', 'calories', 100))));
  reset role;
  if r is distinct from '{"error": "bad request", "field": "items[0].name"}'::jsonb then
    raise exception 'VERIFY 3 failed: a name carrying the tag character U+E0061 answered %', r;
  end if;
  set local role anon;
  r := public.mcp_enqueue(tok_f, 'food.add', pg_catalog.jsonb_build_object('items', pg_catalog.jsonb_build_array(
         pg_catalog.jsonb_build_object('name', 'abc' || pg_catalog.chr(8203) || 'def', 'calories', 100))));
  reset role;
  if r is distinct from '{"error": "bad request", "field": "items[0].name"}'::jsonb then
    raise exception 'VERIFY 3 failed: a name carrying U+200B answered %', r;
  end if;
  set local role anon;
  r := public.mcp_enqueue(tok_s, 'water.add', '{"ml": 250}'::jsonb);
  reset role;
  if r is distinct from '{"error": "read only"}'::jsonb then
    raise exception 'VERIFY 3 failed: the suggest link''s enqueue answered %', r;
  end if;
  select pg_catalog.count(*)::integer into n from public.mcp_inbox i where i.user_id = a;
  if n <> 1 then
    raise exception 'VERIFY 3 failed: % inbox rows after one accepted and three refused records', n;
  end if;

  -- the app pulls and claims it
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.inbox_pull('verify36-device-a', 'Asia/Riyadh');
  reset role;
  if (r->>'available') is distinct from 'true' or (r->>'linked') is distinct from 'true'
     or pg_catalog.jsonb_array_length(r->'ops') <> 1 or (r->'ops'->0->>'id') is distinct from qid then
    raise exception 'VERIFY 3 failed: the pull answered %', r;
  end if;
  if not exists (select 1 from public.mcp_inbox i where i.id = qid::uuid and i.claimed_by = 'verify36-device-a' and i.claimed_until > pg_catalog.now()) then
    raise exception 'VERIFY 3 failed: the pull did not claim the record';
  end if;

  -- a new full key empties the inbox and retires the old token
  set local role authenticated;
  r := public.connector_create('full', pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(tok_f2, 'UTF8')), 'hex'), 'Asia/Riyadh');
  reset role;
  select pg_catalog.count(*)::integer into n from public.mcp_inbox i where i.user_id = a;
  if n <> 0 then
    raise exception 'VERIFY 3 failed: a new full key left % inbox rows', n;
  end if;
  perform pg_catalog.set_config('request.jwt.claims', '{"role": "anon"}', true);
  set local role anon;
  r := public.mcp_status(tok_f, 0);
  reset role;
  if r is distinct from '{"error": "unauthorized"}'::jsonb then
    raise exception 'VERIFY 3 failed: the replaced token answered %', r;
  end if;
  set local role anon;
  r := public.mcp_enqueue(tok_f2, 'water.add', '{"ml": 250}'::jsonb);
  reset role;
  if (r->'data'->>'status') is distinct from 'queued' then
    raise exception 'VERIFY 3 failed: the new full token''s enqueue answered %', r;
  end if;

  -- a revoke of full empties the inbox and retires the token
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.connector_revoke('full');
  reset role;
  select pg_catalog.count(*)::integer into n from public.mcp_inbox i where i.user_id = a;
  if n <> 0 or exists (select 1 from public.mcp_connectors c where c.user_id = a and c.scope = 'full') then
    raise exception 'VERIFY 3 failed: a revoke of full left % inbox rows or the link', n;
  end if;

  -- erasure: the suggest link (and anything else) goes with the account
  set local role authenticated;
  perform public.delete_own_account();
  reset role;
  select (select pg_catalog.count(*) from public.mcp_connectors c where c.user_id = a)
       + (select pg_catalog.count(*) from public.mcp_inbox i where i.user_id = a)
       + (select pg_catalog.count(*) from auth.users u where u.id = a)
    into n;
  if n <> 0 then
    raise exception 'VERIFY 3 failed: % rows of the erased account survive (links, records or the account)', n;
  end if;

  raise exception 'ROLLBACK-OK: VERIFY 3';
exception
  when others then
    if pg_catalog.strpos(sqlerrm, 'ROLLBACK-OK: VERIFY 3') = 0 then raise; end if;
    raise notice 'VERIFY 3 ok: two links made; a read charged once with no photo; a record queued in its normalised form; U+202E, U+0001, a tag character and U+200B refused; the suggest link read only; the pull claims the record; a new full key and a revoke each empty the inbox and retire the token; erasure leaves nothing';
end $$;

commit;
