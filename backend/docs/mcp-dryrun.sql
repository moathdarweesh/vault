-- ============================================================================
-- mcp-dryrun.sql — the POSITIVE matrix of backend/docs/MCP-DESIGN.md §3 for
-- backend/migrations/36_mcp-connector-v32.sql, plus mcp_read timed on a ~4.8 MB
-- blob under anon's 3 s statement timeout.
--
-- HOW IT RUNS: AFTER the migration's body, in the SAME transaction (send the
-- migration without its `commit;`, then this file). It has NO begin and NO
-- commit of its own, and its LAST statement raises: the whole transaction —
-- the migration included — is aborted, and nothing it did survives. The
-- error text of that last statement IS the result:
--   DRY36 {"fails": [...], "fail_count": n, "sections": {...}}
-- fail_count 0 is a pass; a check that came out false OR null (a missing
-- path: the call answered something else) is listed in fails. A section that met an error lists `_error` (the
-- step it reached, the SQLSTATE, and the message only when it is one of the
-- functions' own lower-case words or a «permission denied»; any other message
-- reads «(message withheld)», since it could quote a value).
--
-- WHO IS WHO: the OWNER and the SECOND account are both THROWAWAY rows made
-- in S0 inside this transaction (the owner with an admins row, the second
-- without). No real account is read, replaced or locked.
-- Their ids, the tokens (made here, never printed) and today's date travel
-- between blocks in transaction-local settings (dry36.*). The THROWAWAY owner's
-- vault_data row is written, inside this transaction only, first as a small
-- synthetic blob (planted keys that must never come back), then by a ~4.8 MB
-- synthetic one for the timing. The result carries only booleans, counts,
-- codes, sizes and timings: never a value from anyone's data.
--
-- `now()` is frozen for the whole transaction, so the windows (the hourly
-- window, the 10-minute duplicate rule, 24 h, 7 days, 30 days, the lease) are
-- reached by writing rows and counters with past times as postgres, never by
-- waiting.
-- ============================================================================

-- ── S0. setup: who, the synthetic blob, both links ──────────────────────────
do $$
declare
  owner_id  uuid;
  second_id uuid;
  dd        date := (now() at time zone 'Asia/Riyadh')::date;
  tf        text := 'fit_' || translate(rtrim(encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'base64'), '='), '+/', '-_');
  ts        text := 'fit_' || translate(rtrim(encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'base64'), '='), '+/', '-_');
  flag      text;
  res       jsonb := '{}'::jsonb;
  step      text := 'start';
  r         jsonb;
  tpl       text;
begin
  -- Only inside the transaction of migration 36: its GATE 0 leaves this setting,
  -- transaction-local. Sent after a migration that committed, or statement by
  -- statement, every block below would commit its throwaway rows.
  if coalesce(current_setting('mcp36.anon_before', true), '') = '' then
    raise exception 'DRY36 refused: not inside the transaction of migration 36';
  end if;
  perform set_config('dry36.out', '{}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  -- THROWAWAY accounts, made inside this transaction (the integrator's change,
  -- 2026-12-20): no real account's row is read, replaced or locked, so even a
  -- run that somehow committed could cost nobody their data.
  owner_id := gen_random_uuid();
  second_id := gen_random_uuid();
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                          created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
    values (owner_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
            'dry36a-' || owner_id || '@example.invalid', '', now(), now(), '{}'::jsonb, '{}'::jsonb),
           (second_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
            'dry36b-' || second_id || '@example.invalid', '', now(), now(), '{}'::jsonb, '{}'::jsonb);
  insert into public.admins (user_id) values (owner_id);
  select f.status into flag from public.user_flags f where f.user_id = owner_id;
  perform set_config('dry36.owner', coalesce(owner_id, '00000000-0000-0000-0000-000000000000'::uuid)::text, true);
  perform set_config('dry36.second', coalesce(second_id, '00000000-0000-0000-0000-000000000000'::uuid)::text, true);
  perform set_config('dry36.has_second', (second_id is not null)::text, true);
  perform set_config('dry36.tok_f', tf, true);
  perform set_config('dry36.tok_s', ts, true);
  perform set_config('dry36.day', dd::text, true);
  begin
    step := 'blob';
    tpl := '{
      "exercises": [
        {"id": "dx1", "name": "Bench", "category": "chest", "isCustom": false, "inMyList": true, "imageSlug": "bench", "customImage": "data:image/jpeg;base64,QUJDRA==", "createdAt": 1},
        {"id": "dx2", "name": "Squat", "category": "legs", "isCustom": true, "createdAt": 2}
      ],
      "sessions": [
        {"id": "s1", "exerciseId": "dx1", "date": "@D2@", "createdAt": 10, "sets": [{"reps": 8, "weight": 60, "rpe": "SECRET1"}, {"reps": 8, "weight": 60, "done": false}]},
        {"id": "s2", "exerciseId": "dx1", "date": "@D9@", "createdAt": 11, "sets": [{"reps": 6, "weight": 57.5}]},
        {"id": "s3", "exerciseId": "dx2", "date": "@D0@", "createdAt": 12, "kind": "minimum", "note": "SECRET2", "sets": [{"reps": 5, "weight": 100}]}
      ],
      "foodLogs": {"@D0@": [{"id": "f1", "name": "Rice", "calories": 200, "protein": 4, "carbs": 44, "fat": 1, "servings": 1, "source": "manual", "addedAt": 13, "note": "SECRET3"}]},
      "water": {"@D0@": 750, "@D1@": 2000},
      "bodyweight": [{"date": "@D10@", "kg": 80.2}, {"date": "@D8@", "kg": 80.0}, {"date": "@D3@", "kg": 79.6}, {"date": "@D0@", "kg": 79.4}],
      "sleep": [{"id": "z1", "date": "@D1@", "sleepTime": "23:30", "wakeTime": "07:00", "durationMinutes": 450, "createdAt": 14, "watch": {"source": "hc", "hcKey": "SECRET4", "stages": [1, 2, 3]}}],
      "cardio": [{"id": "c1", "type": "run", "date": "@D1@", "duration": 30, "calories": 300, "planId": "p1", "createdAt": 15}],
      "plan": {"mode": "rotation", "cycle": [{"name": "Push", "exerciseIds": ["dx1"], "targets": {"dx1": "3x8-12"}, "junk": "SECRET5"}], "trainingDays": [0, 2, 4], "anchor": "@D14@", "restDates": [], "extraDates": [], "restPromptAt": null},
      "nutrition": {"mode": "cut", "profile": {"age": 30, "note": "SECRET6"}, "targets": {"calories": 2200, "protein": 160, "carbs": 200, "fat": 70}},
      "prefs": {"lang": "ar", "unit": "kg", "theme": "dark"},
      "skips": {"last": "@D1@", "days": {"@D1@": {"at": 16, "seen": true}}},
      "inbox": {"applied": []}
    }';
    tpl := replace(tpl, '@D0@', to_char(dd::timestamp, 'YYYY-MM-DD'));
    tpl := replace(tpl, '@D1@', to_char((dd - 1)::timestamp, 'YYYY-MM-DD'));
    tpl := replace(tpl, '@D2@', to_char((dd - 2)::timestamp, 'YYYY-MM-DD'));
    tpl := replace(tpl, '@D3@', to_char((dd - 3)::timestamp, 'YYYY-MM-DD'));
    tpl := replace(tpl, '@D8@', to_char((dd - 8)::timestamp, 'YYYY-MM-DD'));
    tpl := replace(tpl, '@D9@', to_char((dd - 9)::timestamp, 'YYYY-MM-DD'));
    tpl := replace(tpl, '@D10@', to_char((dd - 10)::timestamp, 'YYYY-MM-DD'));
    tpl := replace(tpl, '@D14@', to_char((dd - 14)::timestamp, 'YYYY-MM-DD'));
    insert into public.vault_data (user_id, data) values (owner_id, tpl::jsonb)
      on conflict (user_id) do update set data = excluded.data;

    step := 'links';
    perform set_config('request.jwt.claims', json_build_object('sub', owner_id, 'role', 'authenticated')::text, true);
    set local role authenticated;
    r := public.connector_create('full', encode(sha256(convert_to(tf, 'UTF8')), 'hex'), 'Asia/Riyadh');
    res := res || jsonb_build_object('create_full_ok', r = '{"ok": true}'::jsonb);
    r := public.connector_create('suggest', encode(sha256(convert_to(ts, 'UTF8')), 'hex'), 'Asia/Riyadh');
    res := res || jsonb_build_object('create_suggest_ok', r = '{"ok": true}'::jsonb);
    r := public.connector_status();
    reset role;
    res := res || jsonb_build_object(
      'status_available', (r->>'available') = 'true',
      'status_both_linked', (r->'links'->'full'->>'linked') = 'true' and (r->'links'->'suggest'->>'linked') = 'true',
      'status_pending_0', (r->>'pending') = '0',
      'status_no_hash', strpos(r::text, 'hash') = 0,
      'stored_hash_is_each_keys_sha256', (select count(*) from public.mcp_connectors c where c.user_id = owner_id
                                            and c.token_hash = encode(sha256(convert_to(case c.scope when 'full' then tf when 'suggest' then ts end, 'UTF8')), 'hex')) = 2,
      'counters_zero', (select bool_and(c.win_n = 0 and c.day_bytes = 0 and c.used_at is null) from public.mcp_connectors c where c.user_id = owner_id));
  exception when others then
    res := res || jsonb_build_object('_error', step || ' ' || sqlstate || ' ' || case when sqlerrm ~ '^[a-z ]{1,40}$' or sqlerrm like 'permission denied%' then sqlerrm else '(message withheld)' end);
  end;
  perform set_config('dry36.out', (current_setting('dry36.out')::jsonb || jsonb_build_object('s0_setup', res))::text, true);
end $$;

-- ── S1. reads: every part, the projections, the charge, the spans, bad requests ──
do $$
declare
  owner_id uuid := coalesce(nullif(current_setting('dry36.owner', true), ''), '00000000-0000-0000-0000-000000000000')::uuid;
  tf       text := current_setting('dry36.tok_f', true);
  dd       date := coalesce(nullif(current_setting('dry36.day', true), ''), '2000-01-01')::date;
  d0 text := to_char(dd::timestamp, 'YYYY-MM-DD');
  d1 text := to_char((dd - 1)::timestamp, 'YYYY-MM-DD');
  d2 text := to_char((dd - 2)::timestamp, 'YYYY-MM-DD');
  d8 text := to_char((dd - 8)::timestamp, 'YYYY-MM-DD');
  d9 text := to_char((dd - 9)::timestamp, 'YYYY-MM-DD');
  res  jsonb := '{}'::jsonb;
  step text := 'start';
  r    jsonb;
  dat  jsonb;
  wn   integer;
  wn0  integer;
  db   bigint;
  calls integer := 0;
  bad  jsonb := '[]'::jsonb;
  cs   record;
begin
  begin
    step := 'read_all';
    perform set_config('request.jwt.claims', '{"role": "anon"}', true);
    set local role anon;
    r := public.mcp_read(tf, array['day','plan','exercises','last_trained','sessions','food','water','sleep','cardio','weight','targets','prefs','skips','pending'], dd - 13, dd, 'range', null);
    reset role;
    dat := r->'data';
    select c.win_n, c.day_bytes into wn, db from public.mcp_connectors c where c.user_id = owner_id and c.scope = 'full';
    res := res || jsonb_build_object(
      'answered', r ? 'data',
      'charged_once', wn = 1,
      'bytes_charged_exact', db = octet_length(dat::text),
      'no_custom_image', strpos(r::text, 'customImage') = 0,
      'no_planted_value', strpos(r::text, 'SECRET') = 0,
      'no_planted_keys', strpos(r::text, 'stages') = 0 and strpos(r::text, '"profile"') = 0 and strpos(r::text, 'planId') = 0
                         and strpos(r::text, '"theme"') = 0 and strpos(r::text, '"junk"') = 0 and strpos(r::text, '"note"') = 0
                         and strpos(r::text, 'imageSlug') = 0 and strpos(r::text, 'inMyList') = 0,
      'day_shape', (dat->'day'->>'tz') = 'Asia/Riyadh' and (dat->'day'->>'offset_min') = '180' and (dat->'day'->>'scope') = 'full'
                   and (dat->'day'->>'today') = d0 and (dat->'day'->>'to') = d0
                   and (dat->'day'->>'from') = to_char((dd - 13)::timestamp, 'YYYY-MM-DD')
                   and jsonb_typeof(dat->'day'->'version') = 'number' and (dat->'day'->>'data_as_of') is not null,
      'sessions_count', jsonb_array_length(dat->'sessions'),
      'sessions_3_in_window', jsonb_array_length(dat->'sessions') = 3,
      'sessions_by_date', (dat->'sessions'->0->>'date') = d9 and (dat->'sessions'->2->>'date') = d0,
      'set_keys_named', (select array_agg(kk order by kk collate "C") from jsonb_object_keys(dat->'sessions'->1->'sets'->0) kk) = array['reps','weight'],
      'not_done_kept', (dat->'sessions'->1->'sets'->1->'done') = 'false'::jsonb,
      'session_keys_named', (select array_agg(kk order by kk collate "C") from jsonb_object_keys(dat->'sessions'->2) kk) = array['createdAt','date','exerciseId','id','kind','sets'],
      'last_trained', (dat->'last_trained') = jsonb_build_object('dx1', d2, 'dx2', d0),
      'exercises_keys', (select array_agg(kk order by kk collate "C") from jsonb_object_keys(dat->'exercises'->0) kk) = array['category','id','isCustom','name'],
      'food_one_row_9_keys', jsonb_array_length(dat->'food'->d0) = 1 and (select count(*) from jsonb_object_keys(dat->'food'->d0->0)) = 9,
      'water', (dat->'water') = jsonb_build_object(d0, 750, d1, 2000),
      'sleep_keys', jsonb_array_length(dat->'sleep') = 1
                    and (select array_agg(kk order by kk collate "C") from jsonb_object_keys(dat->'sleep'->0) kk) = array['date','durationMinutes','sleepTime','wakeTime'],
      'cardio_keys', jsonb_array_length(dat->'cardio') = 1
                     and (select array_agg(kk order by kk collate "C") from jsonb_object_keys(dat->'cardio'->0) kk) = array['calories','date','duration','type'],
      'weight_entries_4', jsonb_array_length(dat->'weight'->'entries') = 4,
      'weight_before_null', (dat->'weight'->'before') = 'null'::jsonb,
      'weight_week_ago_nearest', (dat->'weight'->'week_ago'->>'date') = d8,
      'plan_cycle_keys', (select array_agg(kk order by kk collate "C") from jsonb_object_keys(dat->'plan'->'cycle'->0) kk) = array['exerciseIds','name','targets'],
      'plan_keys', (select array_agg(kk order by kk collate "C") from jsonb_object_keys(dat->'plan') kk) = array['anchor','cycle','extraDates','mode','restDates','trainingDays'],
      'targets', (dat->'targets') = '{"mode": "cut", "targets": {"calories": 2200, "protein": 160, "carbs": 200, "fat": 70}}'::jsonb,
      'prefs', (dat->'prefs') = '{"unit": "kg", "lang": "ar"}'::jsonb,
      'skips', (dat->'skips') = jsonb_build_object(d1, '{"at": 16, "seen": true}'::jsonb),
      'pending_empty', (dat->'pending') = '[]'::jsonb);

    step := 'history';
    set local role anon;
    r := public.mcp_read(tf, array['history'], null, null, null, 'dx1');
    reset role;
    select c.win_n into wn from public.mcp_connectors c where c.user_id = owner_id and c.scope = 'full';
    res := res || jsonb_build_object(
      'history_2_newest_first', jsonb_array_length(r->'data'->'history') = 2 and (r->'data'->'history'->0->>'date') = d2,
      'history_any_date', (r->'data'->'history'->1->>'date') = d9,
      'history_brings_day', (r->'data') ? 'day',
      'charged_twice', wn = 2);

    step := 'spans';
    set local role anon;
    r := public.mcp_read(tf, array['day'], dd, null, 'week', null);
    reset role;
    res := res || jsonb_build_object('week_sunday_to_saturday',
      extract(dow from (r->'data'->'day'->>'from')::date) = 0
      and (r->'data'->'day'->>'to')::date - (r->'data'->'day'->>'from')::date = 6
      and (r->'data'->'day'->>'from')::date <= dd and (r->'data'->'day'->>'to')::date >= dd);
    set local role anon;
    r := public.mcp_read(tf, array['day'], dd, null, 'ahead', null);
    reset role;
    res := res || jsonb_build_object('ahead_14_days', (r->'data'->'day'->>'from')::date = dd and (r->'data'->'day'->>'to')::date = dd + 13);
    set local role anon;
    r := public.mcp_read(tf, array['day'], null, null, null, null);
    reset role;
    res := res || jsonb_build_object('default_today', (r->'data'->'day'->>'from')::date = dd and (r->'data'->'day'->>'to')::date = dd);
    set local role anon;
    r := public.mcp_read(tf, array['day','plan','exercises','last_trained','sessions','history','food','water','sleep','cardio','weight','targets','prefs','skips','pending'], dd - 30, dd, 'range', 'dx1');
    reset role;
    res := res || jsonb_build_object('all_15_parts_31_days', (r->'data') ? 'history' and (r->'data') ? 'weight');

    step := 'bad_requests';
    select c.win_n into wn0 from public.mcp_connectors c where c.user_id = owner_id and c.scope = 'full';
    for cs in
      select * from (values
        (array['day'], 'infinity'::date, null::date, null::text, null::text, 'from'),
        (array['day'], null::date, '-infinity'::date, null::text, null::text, 'to'),
        (array['day','day'], null::date, null::date, null::text, null::text, 'parts'),
        (array['photos'], null::date, null::date, null::text, null::text, 'parts'),
        (array[]::text[], null::date, null::date, null::text, null::text, 'parts'),
        (array['day','plan','exercises','last_trained','sessions','history','food','water','sleep','cardio','weight','targets','prefs','skips','pending','day'], null::date, null::date, null::text, 'dx1', 'parts'),
        (array['day', null], null::date, null::date, null::text, null::text, 'parts'),
        (array['day'], null::date, null::date, 'month', null::text, 'span'),
        (array['history'], null::date, null::date, null::text, 'a b', 'exercise'),
        (array['history'], null::date, null::date, null::text, null::text, 'exercise'),
        (array['day'], dd - 40, dd, 'range', null::text, 'to'),
        (array['day'], dd, dd - 1, 'range', null::text, 'to')
      ) v(parts, dfrom, dto, span, ex, field)
    loop
      calls := calls + 1;
      set local role anon;
      r := public.mcp_read(tf, cs.parts, cs.dfrom, cs.dto, cs.span, cs.ex);
      reset role;
      if r is distinct from jsonb_build_object('error', 'bad request', 'field', cs.field) then
        bad := bad || to_jsonb(cs.field || '#' || calls);
      end if;
    end loop;
    set local role anon;
    r := public.mcp_read(tf, null, null, null, null, null);
    reset role;
    calls := calls + 1;
    if r is distinct from '{"error": "bad request", "field": "parts"}'::jsonb then bad := bad || to_jsonb('null parts'::text); end if;
    select c.win_n into wn from public.mcp_connectors c where c.user_id = owner_id and c.scope = 'full';
    res := res || jsonb_build_object('bad_requests_named', jsonb_array_length(bad) = 0, 'bad_requests_wrong', bad,
                                     'bad_requests_each_charged', wn - wn0 = calls);
  exception when others then
    res := res || jsonb_build_object('_error', step || ' ' || sqlstate || ' ' || case when sqlerrm ~ '^[a-z ]{1,40}$' or sqlerrm like 'permission denied%' then sqlerrm else '(message withheld)' end);
  end;
  perform set_config('dry36.out', (current_setting('dry36.out')::jsonb || jsonb_build_object('s1_read', res))::text, true);
end $$;

-- ── S2. status with p_limit 0, null and 99; the suggest link's scope ─────────
do $$
declare
  tf   text := current_setting('dry36.tok_f', true);
  ts   text := current_setting('dry36.tok_s', true);
  dd   date := coalesce(nullif(current_setting('dry36.day', true), ''), '2000-01-01')::date;
  res  jsonb := '{}'::jsonb;
  step text := 'start';
  r    jsonb;
begin
  begin
    perform set_config('request.jwt.claims', '{"role": "anon"}', true);
    set local role anon;
    r := public.mcp_status(tf, 0);
    res := res || jsonb_build_object('limit0_shape', (r->'data') = jsonb_build_object(
             'scope', 'full', 'today', to_char(dd::timestamp, 'YYYY-MM-DD'), 'tz', 'Asia/Riyadh', 'offset_min', 180,
             'data_as_of', null, 'seen_at', null, 'pending', null, 'records', '[]'::jsonb));
    r := public.mcp_status(tf, null);
    res := res || jsonb_build_object('limit_null_is_0', (r->'data'->'pending') = 'null'::jsonb);
    r := public.mcp_status(ts, 0);
    res := res || jsonb_build_object('suggest_scope', (r->'data'->>'scope') = 'suggest');
    r := public.mcp_status(tf, 99);
    res := res || jsonb_build_object('limit_99_reads', (r->'data'->>'pending') = '0' and (r->'data'->>'data_as_of') is not null
                                                      and jsonb_array_length(r->'data'->'records') = 0);
    r := public.mcp_status(tf, -5);
    res := res || jsonb_build_object('limit_negative_is_0', (r->'data'->'pending') = 'null'::jsonb);
    reset role;
  exception when others then
    res := res || jsonb_build_object('_error', step || ' ' || sqlstate || ' ' || case when sqlerrm ~ '^[a-z ]{1,40}$' or sqlerrm like 'permission denied%' then sqlerrm else '(message withheld)' end);
  end;
  perform set_config('dry36.out', (current_setting('dry36.out')::jsonb || jsonb_build_object('s2_status', res))::text, true);
end $$;

-- ── S3. enqueue: accepted, normalised, duplicate, repeat, every refusal named ──
do $$
declare
  owner_id uuid := coalesce(nullif(current_setting('dry36.owner', true), ''), '00000000-0000-0000-0000-000000000000')::uuid;
  tf   text := current_setting('dry36.tok_f', true);
  ts   text := current_setting('dry36.tok_s', true);
  dd   date := coalesce(nullif(current_setting('dry36.day', true), ''), '2000-01-01')::date;
  d0   text := to_char(dd::timestamp, 'YYYY-MM-DD');
  res  jsonb := '{}'::jsonb;
  step text := 'start';
  r    jsonb;
  e1   text;
  e2   text;
  e3   text;
  e4   text;
  e5   text;
  e6   text;
  n0   integer;
  n1   integer;
  wn0  integer;
  wn   integer;
  calls integer := 0;
  bad  jsonb := '[]'::jsonb;
  cs   record;
begin
  begin
    perform set_config('request.jwt.claims', '{"role": "anon"}', true);
    step := 'water';
    set local role anon;
    r := public.mcp_enqueue(tf, 'water.add', '{"ml": 250}'::jsonb);
    reset role;
    e1 := r->'data'->>'id';
    res := res || jsonb_build_object('water_queued', (r->'data'->>'status') = 'queued' and (r->'data'->>'date') = d0 and e1 is not null);
    set local role anon;
    r := public.mcp_enqueue(tf, 'water.add', '{"ml": 250}'::jsonb);
    res := res || jsonb_build_object('duplicate_with_id', (r->>'error') = 'duplicate' and (r->>'id') = e1);
    r := public.mcp_enqueue(tf, 'water.add', jsonb_build_object('ml', 250, 'date', d0));
    res := res || jsonb_build_object('duplicate_after_normalising', (r->>'error') = 'duplicate' and (r->>'id') = e1);
    r := public.mcp_enqueue(tf, 'water.add', '{"ml": 250, "repeat": true}'::jsonb);
    reset role;
    e2 := r->'data'->>'id';
    res := res || jsonb_build_object('repeat_queued', (r->'data'->>'status') = 'queued' and e2 is distinct from e1,
                                     'repeat_not_stored', not exists (select 1 from public.mcp_inbox i where i.user_id = owner_id and i.payload ? 'repeat'));

    step := 'weight';
    set local role anon;
    r := public.mcp_enqueue(tf, 'weight.set', '{"kg": 82.40}'::jsonb);
    reset role;
    e3 := r->'data'->>'id';
    res := res || jsonb_build_object('weight_queued_one_decimal', exists (select 1 from public.mcp_inbox i where i.id::text = e3 and i.payload->>'date' = d0 and i.payload->>'kg' = '82.4'));

    step := 'food';
    set local role anon;
    r := public.mcp_enqueue(tf, 'food.add', '{"items": [{"name": "  Oats  ", "calories": 150, "protein": 5}]}'::jsonb);
    reset role;
    e4 := r->'data'->>'id';
    res := res || jsonb_build_object('food_normalised', exists (select 1 from public.mcp_inbox i where i.id::text = e4
             and i.payload = jsonb_build_object('date', d0, 'items', '[{"name": "Oats", "calories": 150, "protein": 5, "carbs": 0, "fat": 0}]'::jsonb)));
    set local role anon;
    r := public.mcp_enqueue(tf, 'food.add', jsonb_build_object('items', jsonb_build_array(jsonb_build_object('name', repeat(chr(128512), 40), 'calories', 10))));
    reset role;
    e5 := r->'data'->>'id';
    res := res || jsonb_build_object('food_80_utf16_units_accepted', (r->'data'->>'status') = 'queued');
    set local role anon;
    r := public.mcp_enqueue(tf, 'water.add', jsonb_build_object('ml', 300, 'date', to_char((dd - 14)::timestamp, 'YYYY-MM-DD')));
    reset role;
    e6 := r->'data'->>'id';
    res := res || jsonb_build_object('date_14_days_back_accepted', (r->'data'->>'date') = to_char((dd - 14)::timestamp, 'YYYY-MM-DD'));

    step := 'refusals';
    select count(*)::integer into n0 from public.mcp_inbox i where i.user_id = owner_id;
    select c.win_n into wn0 from public.mcp_connectors c where c.user_id = owner_id and c.scope = 'full';
    for cs in
      select * from (values
        ('food.add', '{"items": [{"name": "x", "calories": 1, "sugar": 2}]}'::jsonb, 'items[0].sugar'),
        ('food.add', '{"items": [{"name": "x"}]}'::jsonb, 'items[0].calories'),
        ('food.add', '{"items": [{"name": "x", "calories": null}]}'::jsonb, 'items[0].calories'),
        ('food.add', '{"items": []}'::jsonb, 'items'),
        ('food.add', '{"items": {"name": "x"}}'::jsonb, 'items'),
        ('food.add', jsonb_build_object('items', (select jsonb_agg(jsonb_build_object('name', 'x' || g, 'calories', 1)) from generate_series(1, 11) g)), 'items'),
        ('food.add', jsonb_build_object('items', jsonb_build_array(jsonb_build_object('name', repeat('a', 81), 'calories', 1))), 'items[0].name'),
        ('food.add', jsonb_build_object('items', jsonb_build_array(jsonb_build_object('name', repeat(chr(128512), 41), 'calories', 1))), 'items[0].name'),
        ('food.add', '{"items": [{"name": "   ", "calories": 1}]}'::jsonb, 'items[0].name'),
        ('food.add', '{"items": [{"name": 5, "calories": 1}]}'::jsonb, 'items[0].name'),
        ('food.add', jsonb_build_object('items', jsonb_build_array(jsonb_build_object('name', 'ab' || chr(8238) || 'cd', 'calories', 1))), 'items[0].name'),
        ('food.add', jsonb_build_object('items', jsonb_build_array(jsonb_build_object('name', 'ab' || chr(8294) || 'cd', 'calories', 1))), 'items[0].name'),
        ('food.add', jsonb_build_object('items', jsonb_build_array(jsonb_build_object('name', 'ab' || chr(1) || 'cd', 'calories', 1))), 'items[0].name'),
        ('food.add', jsonb_build_object('items', jsonb_build_array(jsonb_build_object('name', 'ab' || chr(65279) || 'cd', 'calories', 1))), 'items[0].name'),
        ('food.add', jsonb_build_object('items', jsonb_build_array(jsonb_build_object('name', 'ab' || chr(1564) || 'cd', 'calories', 1))), 'items[0].name'),
        ('food.add', jsonb_build_object('items', jsonb_build_array(jsonb_build_object('name', 'ab' || chr(133) || 'cd', 'calories', 1))), 'items[0].name'),
        ('food.add', jsonb_build_object('items', jsonb_build_array(jsonb_build_object('name', 'ab' || chr(8203) || 'cd', 'calories', 1))), 'items[0].name'),
        ('food.add', jsonb_build_object('items', jsonb_build_array(jsonb_build_object('name', 'ab' || chr(8288) || 'cd', 'calories', 1))), 'items[0].name'),
        ('food.add', jsonb_build_object('items', jsonb_build_array(jsonb_build_object('name', 'ab' || chr(917601) || 'cd', 'calories', 1))), 'items[0].name'),
        ('food.add', jsonb_build_object('items', jsonb_build_array(jsonb_build_object('name', 'ab' || chr(917631) || 'cd', 'calories', 1))), 'items[0].name'),
        ('food.add', jsonb_build_object('items', jsonb_build_array(jsonb_build_object('name', 'ab' || chr(917760) || 'cd', 'calories', 1))), 'items[0].name'),
        ('food.add', jsonb_build_object('items', jsonb_build_array(jsonb_build_object('name', 'ab' || chr(173) || 'cd', 'calories', 1))), 'items[0].name'),
        ('food.add', jsonb_build_object('items', jsonb_build_array(jsonb_build_object('name', 'ab' || chr(847) || 'cd', 'calories', 1))), 'items[0].name'),
        ('food.add', jsonb_build_object('items', jsonb_build_array(jsonb_build_object('name', 'ab' || chr(4447) || 'cd', 'calories', 1))), 'items[0].name'),
        ('food.add', jsonb_build_object('items', jsonb_build_array(jsonb_build_object('name', 'ab' || chr(6068) || 'cd', 'calories', 1))), 'items[0].name'),
        ('food.add', jsonb_build_object('items', jsonb_build_array(jsonb_build_object('name', 'ab' || chr(6155) || 'cd', 'calories', 1))), 'items[0].name'),
        ('food.add', jsonb_build_object('items', jsonb_build_array(jsonb_build_object('name', 'ab' || chr(8293) || 'cd', 'calories', 1))), 'items[0].name'),
        ('food.add', jsonb_build_object('items', jsonb_build_array(jsonb_build_object('name', 'ab' || chr(8298) || 'cd', 'calories', 1))), 'items[0].name'),
        ('food.add', jsonb_build_object('items', jsonb_build_array(jsonb_build_object('name', 'ab' || chr(12644) || 'cd', 'calories', 1))), 'items[0].name'),
        ('food.add', jsonb_build_object('items', jsonb_build_array(jsonb_build_object('name', 'ab' || chr(65024) || 'cd', 'calories', 1))), 'items[0].name'),
        ('food.add', jsonb_build_object('items', jsonb_build_array(jsonb_build_object('name', 'ab' || chr(65440) || 'cd', 'calories', 1))), 'items[0].name'),
        ('food.add', jsonb_build_object('items', jsonb_build_array(jsonb_build_object('name', 'ab' || chr(65520) || 'cd', 'calories', 1))), 'items[0].name'),
        ('food.add', jsonb_build_object('items', jsonb_build_array(jsonb_build_object('name', 'ab' || chr(65529) || 'cd', 'calories', 1))), 'items[0].name'),
        ('food.add', jsonb_build_object('items', jsonb_build_array(jsonb_build_object('name', 'ab' || chr(113824) || 'cd', 'calories', 1))), 'items[0].name'),
        ('food.add', jsonb_build_object('items', jsonb_build_array(jsonb_build_object('name', 'ab' || chr(119155) || 'cd', 'calories', 1))), 'items[0].name'),
        ('food.add', jsonb_build_object('items', jsonb_build_array(jsonb_build_object('name', 'ab' || chr(917632) || 'cd', 'calories', 1))), 'items[0].name'),
        ('food.add', jsonb_build_object('items', jsonb_build_array(jsonb_build_object('name', 'ab' || chr(921599) || 'cd', 'calories', 1))), 'items[0].name'),
        ('food.add', '{"items": [{"name": "ok", "calories": 1}, {"name": "", "calories": 1}]}'::jsonb, 'items[1].name'),
        ('food.add', '{"items": [{"name": "x", "calories": 5001}]}'::jsonb, 'items[0].calories'),
        ('food.add', '{"items": [{"name": "x", "calories": -1}]}'::jsonb, 'items[0].calories'),
        ('food.add', '{"items": [{"name": "x", "calories": "100"}]}'::jsonb, 'items[0].calories'),
        ('food.add', '{"items": [{"name": "x", "calories": 1, "protein": 501}]}'::jsonb, 'items[0].protein'),
        ('food.add', '{"items": [{"name": "x", "calories": 1, "fat": 0.12345678901234567}]}'::jsonb, 'items[0].fat'),
        ('food.add', '{"items": ["x"]}'::jsonb, 'items[0]'),
        ('water.add', '{"ml": 49}'::jsonb, 'ml'),
        ('water.add', '{"ml": 3001}'::jsonb, 'ml'),
        ('water.add', '{"ml": 250.5}'::jsonb, 'ml'),
        ('water.add', '{"ml": "250"}'::jsonb, 'ml'),
        ('water.add', '{}'::jsonb, 'ml'),
        ('water.add', '{"ml": 250, "foo": 1}'::jsonb, 'foo'),
        ('water.add', '{"ml": 250, "bad key": 1}'::jsonb, 'payload'),
        ('water.add', jsonb_build_object('ml', 250, 'date', to_char((dd - 15)::timestamp, 'YYYY-MM-DD')), 'date'),
        ('water.add', jsonb_build_object('ml', 250, 'date', to_char((dd + 1)::timestamp, 'YYYY-MM-DD')), 'date'),
        ('water.add', '{"ml": 250, "date": "2026-02-31"}'::jsonb, 'date'),
        ('water.add', '{"ml": 250, "date": 20261220}'::jsonb, 'date'),
        ('water.add', '{"ml": 250, "repeat": "yes"}'::jsonb, 'repeat'),
        ('water.add', '{"kg": 80}'::jsonb, 'kg'),
        ('weight.set', '{"kg": 19.9}'::jsonb, 'kg'),
        ('weight.set', '{"kg": 82.45}'::jsonb, 'kg'),
        ('weight.set', '{"kg": 401}'::jsonb, 'kg'),
        ('sleep.add', '{"ml": 250}'::jsonb, 'op'),
        ('water.add', '[250]'::jsonb, 'payload'),
        ('water.add', null::jsonb, 'payload')
      ) v(op, payload, field)
    loop
      calls := calls + 1;
      set local role anon;
      r := public.mcp_enqueue(tf, cs.op, cs.payload);
      reset role;
      if r is distinct from jsonb_build_object('error', 'bad request', 'field', cs.field) then
        bad := bad || to_jsonb(cs.field || '#' || calls);
      end if;
    end loop;
    select count(*)::integer into n1 from public.mcp_inbox i where i.user_id = owner_id;
    select c.win_n into wn from public.mcp_connectors c where c.user_id = owner_id and c.scope = 'full';
    res := res || jsonb_build_object('refusals_named', jsonb_array_length(bad) = 0, 'refusals_wrong', bad, 'refusals_count', calls,
                                     'refusals_write_no_row', n1 = n0, 'refusals_each_charged', wn - wn0 = calls);

    step := 'suggest';
    set local role anon;
    r := public.mcp_enqueue(ts, 'water.add', '{"ml": 300}'::jsonb);
    reset role;
    res := res || jsonb_build_object('suggest_read_only', r = '{"error": "read only"}'::jsonb,
                                     'suggest_wrote_nothing', (select count(*)::integer from public.mcp_inbox i where i.user_id = owner_id) = n1);
    perform set_config('dry36.e1', coalesce(e1, ''), true);
    perform set_config('dry36.e2', coalesce(e2, ''), true);
    perform set_config('dry36.e3', coalesce(e3, ''), true);
    perform set_config('dry36.e4', coalesce(e4, ''), true);
    perform set_config('dry36.e5', coalesce(e5, ''), true);
    perform set_config('dry36.e6', coalesce(e6, ''), true);
  exception when others then
    res := res || jsonb_build_object('_error', step || ' ' || sqlstate || ' ' || case when sqlerrm ~ '^[a-z ]{1,40}$' or sqlerrm like 'permission denied%' then sqlerrm else '(message withheld)' end);
  end;
  perform set_config('dry36.out', (current_setting('dry36.out')::jsonb || jsonb_build_object('s3_enqueue', res))::text, true);
end $$;

-- ── S4. the cloud ledger decides: statuses, codes, expiry, pending ───────────
do $$
declare
  owner_id uuid := coalesce(nullif(current_setting('dry36.owner', true), ''), '00000000-0000-0000-0000-000000000000')::uuid;
  tf   text := current_setting('dry36.tok_f', true);
  dd   date := coalesce(nullif(current_setting('dry36.day', true), ''), '2000-01-01')::date;
  e1   text := current_setting('dry36.e1', true);
  e2   text := current_setting('dry36.e2', true);
  e3   text := current_setting('dry36.e3', true);
  e4   text := current_setting('dry36.e4', true);
  e5   text := current_setting('dry36.e5', true);
  e6   text := current_setting('dry36.e6', true);
  old_id text;
  res  jsonb := '{}'::jsonb;
  step text := 'start';
  r    jsonb;
  st   jsonb;
  cd   jsonb;
begin
  begin
    step := 'seed';
    insert into public.mcp_inbox (user_id, op, payload, created_at)
      values (owner_id, 'water.add', jsonb_build_object('date', to_char((dd - 8)::timestamp, 'YYYY-MM-DD'), 'ml', 400), now() - interval '8 days')
      returning id::text into old_id;
    update public.vault_data vd
       set data = jsonb_set(vd.data, '{inbox,applied}', jsonb_build_array(
             jsonb_build_object('id', e1, 'at', 1, 'o', 'applied', 'c', null),
             jsonb_build_object('id', e2, 'at', 2, 'o', 'refused', 'c', 'limit_day'),
             jsonb_build_object('id', e3, 'at', 3, 'o', 'undone', 'c', null),
             jsonb_build_object('id', e4, 'at', 4, 'o', 'weird', 'c', 'BAD CODE!')))
     where vd.user_id = owner_id;

    step := 'status';
    perform set_config('request.jwt.claims', '{"role": "anon"}', true);
    set local role anon;
    r := public.mcp_status(tf, 20);
    reset role;
    select jsonb_object_agg(x->>'id', x->>'status'), jsonb_object_agg(x->>'id', coalesce(x->'code', 'null'::jsonb))
      into st, cd
      from jsonb_array_elements(r->'data'->'records') x;
    res := res || jsonb_build_object(
      'records_7', jsonb_array_length(r->'data'->'records') = 7,
      'applied', (st->>e1) = 'applied',
      'refused_with_code', (st->>e2) = 'refused' and (cd->>e2) = 'limit_day',
      'undone', (st->>e3) = 'undone',
      'unknown_outcome_is_refused', (st->>e4) = 'refused',
      'bad_code_dropped', (cd->e4) = 'null'::jsonb,
      'queued', (st->>e5) = 'queued' and (st->>e6) = 'queued',
      'expired_after_7_days', (st->>old_id) = 'expired',
      'newest_first_oldest_last', (r->'data'->'records'->6->>'id') = old_id,
      'records_carry_no_payload', strpos((r->'data'->'records')::text, 'payload') = 0,
      'pending_2', (r->'data'->>'pending') = '2',
      'data_as_of_set', (r->'data'->>'data_as_of') is not null);

    step := 'read_pending';
    set local role anon;
    r := public.mcp_read(tf, array['pending'], null, null, null, null);
    reset role;
    res := res || jsonb_build_object('read_pending_is_the_queued_two',
      (select array_agg(x->>'id' order by x->>'id') from jsonb_array_elements(r->'data'->'pending') x)
      = (select array_agg(y order by y) from unnest(array[e5, e6]) y));
    perform set_config('dry36.old_id', coalesce(old_id, ''), true);
  exception when others then
    res := res || jsonb_build_object('_error', step || ' ' || sqlstate || ' ' || case when sqlerrm ~ '^[a-z ]{1,40}$' or sqlerrm like 'permission denied%' then sqlerrm else '(message withheld)' end);
  end;
  perform set_config('dry36.out', (current_setting('dry36.out')::jsonb || jsonb_build_object('s4_ledger', res))::text, true);
end $$;

-- ── S5. the pull: claims, the lease, two devices, seen_at, keep_after, zones ──
do $$
declare
  owner_id uuid := coalesce(nullif(current_setting('dry36.owner', true), ''), '00000000-0000-0000-0000-000000000000')::uuid;
  tf   text := current_setting('dry36.tok_f', true);
  e5   text := current_setting('dry36.e5', true);
  e6   text := current_setting('dry36.e6', true);
  res  jsonb := '{}'::jsonb;
  step text := 'start';
  r    jsonb;
  ids  text[];
  caught text;
begin
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', owner_id, 'role', 'authenticated')::text, true);
    step := 'pull_a';
    set local role authenticated;
    r := public.inbox_pull('dry36-device-a', 'Asia/Riyadh');
    reset role;
    select array_agg(x->>'id' order by x->>'id') into ids from jsonb_array_elements(r->'ops') x;
    res := res || jsonb_build_object(
      'pull_available_linked', (r->>'available') = 'true' and (r->>'linked') = 'true',
      'pull_offers_only_queued', ids = (select array_agg(y order by y) from unnest(array[e5, e6]) y),
      'ops_carry_payload', (r->'ops'->0) ? 'payload' and (r->'ops'->0) ? 'op' and (r->'ops'->0) ? 'created_at',
      'keep_after_10_days', (r->>'keep_after')::timestamptz = now() - interval '10 days',
      'claimed_by_a', (select count(*) from public.mcp_inbox i where i.user_id = owner_id and i.claimed_by = 'dry36-device-a' and i.claimed_until = now() + interval '10 minutes') = 2,
      'seen_at_set', (select bool_and(c.seen_at = now()) from public.mcp_connectors c where c.user_id = owner_id));
    step := 'pull_b';
    set local role authenticated;
    r := public.inbox_pull('dry36-device-b', 'Asia/Riyadh');
    reset role;
    res := res || jsonb_build_object('b_gets_none_while_leased', jsonb_array_length(r->'ops') = 0);
    set local role authenticated;
    r := public.inbox_pull('dry36-device-a', 'Asia/Riyadh');
    reset role;
    res := res || jsonb_build_object('a_gets_its_own_again', jsonb_array_length(r->'ops') = 2);
    update public.mcp_inbox i set claimed_until = now() - interval '1 second' where i.user_id = owner_id;
    set local role authenticated;
    r := public.inbox_pull('dry36-device-b', 'Asia/Riyadh');
    reset role;
    res := res || jsonb_build_object('lease_ran_out_b_takes', jsonb_array_length(r->'ops') = 2
                                     and (select count(*) from public.mcp_inbox i where i.user_id = owner_id and i.claimed_by = 'dry36-device-b') = 2);
    step := 'status_seen';
    perform set_config('request.jwt.claims', '{"role": "anon"}', true);
    set local role anon;
    r := public.mcp_status(tf, 1);
    reset role;
    res := res || jsonb_build_object('status_shows_seen_at', (r->'data'->>'seen_at') is not null);

    step := 'bad_device';
    perform set_config('request.jwt.claims', json_build_object('sub', owner_id, 'role', 'authenticated')::text, true);
    caught := null;
    begin
      set local role authenticated;
      r := public.inbox_pull('x', 'Asia/Riyadh');
    exception when others then caught := sqlerrm;
    end;
    reset role;
    res := res || jsonb_build_object('bad_device_refused', caught = 'bad request');

    step := 'zones';
    set local role authenticated;
    r := public.inbox_pull('dry36-device-a', 'Europe/London');
    reset role;
    res := res || jsonb_build_object('zone_followed', (select bool_and(c.tz = 'Europe/London') from public.mcp_connectors c where c.user_id = owner_id));
    set local role authenticated;
    r := public.inbox_pull('dry36-device-a', 'Not/AZone');
    reset role;
    res := res || jsonb_build_object('unknown_zone_ignored', (r->>'available') = 'true'
                                     and (select bool_and(c.tz = 'Europe/London') from public.mcp_connectors c where c.user_id = owner_id));
    set local role authenticated;
    r := public.inbox_pull('dry36-device-a', 'Asia/Riyadh');
    reset role;
    res := res || jsonb_build_object('zone_back', (select bool_and(c.tz = 'Asia/Riyadh') from public.mcp_connectors c where c.user_id = owner_id));
  exception when others then
    res := res || jsonb_build_object('_error', step || ' ' || sqlstate || ' ' || case when sqlerrm ~ '^[a-z ]{1,40}$' or sqlerrm like 'permission denied%' then sqlerrm else '(message withheld)' end);
  end;
  perform set_config('dry36.out', (current_setting('dry36.out')::jsonb || jsonb_build_object('s5_pull', res))::text, true);
end $$;

-- ── S6. the caps: 40 a day, 50 pending, a settled row frees room, 30-day purge ──
do $$
declare
  owner_id uuid := coalesce(nullif(current_setting('dry36.owner', true), ''), '00000000-0000-0000-0000-000000000000')::uuid;
  tf   text := current_setting('dry36.tok_f', true);
  dd   date := coalesce(nullif(current_setting('dry36.day', true), ''), '2000-01-01')::date;
  d0   text := to_char(dd::timestamp, 'YYYY-MM-DD');
  res  jsonb := '{}'::jsonb;
  step text := 'start';
  r    jsonb;
  first_id text;
  old_id   text;
  young_id text;
begin
  begin
    perform set_config('request.jwt.claims', '{"role": "anon"}', true);
    step := 'daily';
    delete from public.mcp_inbox i where i.user_id = owner_id;
    insert into public.mcp_inbox (user_id, op, payload, created_at)
      select owner_id, 'water.add', jsonb_build_object('date', d0, 'ml', 100 + g), now() - interval '1 hour' from generate_series(1, 40) g;
    set local role anon;
    r := public.mcp_enqueue(tf, 'water.add', '{"ml": 999}'::jsonb);
    reset role;
    res := res || jsonb_build_object('daily_limit_at_40', r = '{"error": "daily limit"}'::jsonb,
                                     'daily_limit_wrote_nothing', (select count(*) from public.mcp_inbox i where i.user_id = owner_id) = 40);
    step := 'pending';
    delete from public.mcp_inbox i where i.user_id = owner_id;
    insert into public.mcp_inbox (user_id, op, payload, created_at)
      select owner_id, 'water.add', jsonb_build_object('date', to_char((dd - 2)::timestamp, 'YYYY-MM-DD'), 'ml', 100 + g), now() - interval '2 days' - g * interval '1 second'
        from generate_series(1, 50) g;
    set local role anon;
    r := public.mcp_enqueue(tf, 'water.add', '{"ml": 998}'::jsonb);
    reset role;
    res := res || jsonb_build_object('inbox_full_at_50', r = '{"error": "inbox full"}'::jsonb,
                                     'inbox_full_wrote_nothing', (select count(*) from public.mcp_inbox i where i.user_id = owner_id) = 50);
    select i.id::text into first_id from public.mcp_inbox i where i.user_id = owner_id order by i.created_at, i.id limit 1;
    update public.vault_data vd
       set data = jsonb_set(vd.data, '{inbox,applied}', coalesce(vd.data->'inbox'->'applied', '[]'::jsonb)
                    || jsonb_build_array(jsonb_build_object('id', first_id, 'at', 5, 'o', 'applied', 'c', null)))
     where vd.user_id = owner_id;
    set local role anon;
    r := public.mcp_enqueue(tf, 'water.add', '{"ml": 998}'::jsonb);
    reset role;
    res := res || jsonb_build_object('settled_row_frees_room', (r->'data'->>'status') = 'queued');
    step := 'purge';
    delete from public.mcp_inbox i where i.user_id = owner_id;
    insert into public.mcp_inbox (user_id, op, payload, created_at)
      values (owner_id, 'water.add', '{"date": "2000-01-01", "ml": 111}'::jsonb, now() - interval '31 days')
      returning id::text into old_id;
    insert into public.mcp_inbox (user_id, op, payload, created_at)
      values (owner_id, 'water.add', '{"date": "2000-01-02", "ml": 112}'::jsonb, now() - interval '29 days')
      returning id::text into young_id;
    set local role anon;
    r := public.mcp_enqueue(tf, 'water.add', '{"ml": 997}'::jsonb);
    reset role;
    res := res || jsonb_build_object('purge_31_days_gone', not exists (select 1 from public.mcp_inbox i where i.id::text = old_id),
                                     'purge_keeps_29_days', exists (select 1 from public.mcp_inbox i where i.id::text = young_id),
                                     'purge_then_queued', (r->'data'->>'status') = 'queued');
  exception when others then
    res := res || jsonb_build_object('_error', step || ' ' || sqlstate || ' ' || case when sqlerrm ~ '^[a-z ]{1,40}$' or sqlerrm like 'permission denied%' then sqlerrm else '(message withheld)' end);
  end;
  perform set_config('dry36.out', (current_setting('dry36.out')::jsonb || jsonb_build_object('s6_caps', res))::text, true);
end $$;

-- ── S7. the hourly window: 300, retry_after, no charge when refused, reset ───
do $$
declare
  owner_id uuid := coalesce(nullif(current_setting('dry36.owner', true), ''), '00000000-0000-0000-0000-000000000000')::uuid;
  tf   text := current_setting('dry36.tok_f', true);
  res  jsonb := '{}'::jsonb;
  step text := 'start';
  r    jsonb;
  r2   jsonb;
  r3   jsonb;
begin
  begin
    perform set_config('request.jwt.claims', '{"role": "anon"}', true);
    step := 'the_300th';
    update public.mcp_connectors c set win_at = now() - interval '10 minutes', win_n = 299 where c.user_id = owner_id and c.scope = 'full';
    set local role anon;
    r := public.mcp_status(tf, 0);
    reset role;
    res := res || jsonb_build_object('call_300_allowed', r ? 'data'
                                     and (select c.win_n from public.mcp_connectors c where c.user_id = owner_id and c.scope = 'full') = 300);
    step := 'limited';
    update public.mcp_connectors c set used_at = now() - interval '1 day' where c.user_id = owner_id and c.scope = 'full';
    set local role anon;
    r := public.mcp_status(tf, 0);
    r2 := public.mcp_read(tf, array['day'], null, null, null, null);
    r3 := public.mcp_enqueue(tf, 'water.add', '{"ml": 250, "repeat": true}'::jsonb);
    reset role;
    res := res || jsonb_build_object(
      'call_301_rate_limited', (r->>'error') = 'rate limited',
      'retry_after_3000', (r->>'retry_after') = '3000',
      'read_and_enqueue_limited', (r2->>'error') = 'rate limited' and (r3->>'error') = 'rate limited',
      'limited_not_charged', exists (select 1 from public.mcp_connectors c where c.user_id = owner_id and c.scope = 'full'
                                       and c.win_n = 300 and c.used_at = now() - interval '1 day'));
    step := 'reset';
    update public.mcp_connectors c set win_at = now() - interval '61 minutes' where c.user_id = owner_id and c.scope = 'full';
    set local role anon;
    r := public.mcp_status(tf, 0);
    reset role;
    res := res || jsonb_build_object('window_resets', r ? 'data' and exists (select 1 from public.mcp_connectors c
                                       where c.user_id = owner_id and c.scope = 'full' and c.win_n = 1 and c.win_at = now()));
  exception when others then
    res := res || jsonb_build_object('_error', step || ' ' || sqlstate || ' ' || case when sqlerrm ~ '^[a-z ]{1,40}$' or sqlerrm like 'permission denied%' then sqlerrm else '(message withheld)' end);
  end;
  perform set_config('dry36.out', (current_setting('dry36.out')::jsonb || jsonb_build_object('s7_rate', res))::text, true);
end $$;

-- ── S8. the day's answer bytes, and an answer that is too large ──────────────
do $$
declare
  owner_id uuid := coalesce(nullif(current_setting('dry36.owner', true), ''), '00000000-0000-0000-0000-000000000000')::uuid;
  tf   text := current_setting('dry36.tok_f', true);
  dd   date := coalesce(nullif(current_setting('dry36.day', true), ''), '2000-01-01')::date;
  d0   text := to_char(dd::timestamp, 'YYYY-MM-DD');
  utc  date := (now() at time zone 'UTC')::date;
  res  jsonb := '{}'::jsonb;
  step text := 'start';
  r    jsonb;
  b0   bigint;
  w0   integer;
  saved jsonb;
begin
  begin
    perform set_config('request.jwt.claims', '{"role": "anon"}', true);
    step := 'spent';
    update public.mcp_connectors c set day_at = utc, day_bytes = 20971520 where c.user_id = owner_id and c.scope = 'full';
    set local role anon;
    r := public.mcp_read(tf, array['day'], null, null, null, null);
    reset role;
    res := res || jsonb_build_object('daily_limit_when_spent', r = '{"error": "daily limit"}'::jsonb);
    update public.mcp_connectors c set day_bytes = 20971520 - 10 where c.user_id = owner_id and c.scope = 'full';
    set local role anon;
    r := public.mcp_read(tf, array['day'], null, null, null, null);
    reset role;
    res := res || jsonb_build_object('daily_limit_with_ten_bytes_left', r = '{"error": "daily limit"}'::jsonb,
                                     'ten_bytes_left_not_charged', (select c.day_bytes from public.mcp_connectors c where c.user_id = owner_id and c.scope = 'full') = 20971520 - 10);
    -- the budget is asked BEFORE the read: exactly one full answer left still reads; one byte less is refused,
    -- though this small answer would have fitted (the old rule answered it, and read the blob on every refusal)
    step := 'one_answer_left';
    update public.mcp_connectors c set day_bytes = 20971520 - 262144 where c.user_id = owner_id and c.scope = 'full';
    set local role anon;
    r := public.mcp_read(tf, array['day'], null, null, null, null);
    reset role;
    res := res || jsonb_build_object('read_when_exactly_one_answer_is_left', r ? 'data');
    update public.mcp_connectors c set day_bytes = 20971520 - 262144 + 1 where c.user_id = owner_id and c.scope = 'full';
    set local role anon;
    r := public.mcp_read(tf, array['day'], null, null, null, null);
    reset role;
    res := res || jsonb_build_object('daily_limit_before_the_read_when_less_than_one_answer_is_left', r = '{"error": "daily limit"}'::jsonb,
                                     'refused_before_the_read_not_charged', (select c.day_bytes from public.mcp_connectors c where c.user_id = owner_id and c.scope = 'full') = 20971520 - 262144 + 1);
    step := 'new_day';
    update public.mcp_connectors c set day_at = utc - 1, day_bytes = 20971520 where c.user_id = owner_id and c.scope = 'full';
    set local role anon;
    r := public.mcp_read(tf, array['day'], null, null, null, null);
    reset role;
    res := res || jsonb_build_object('new_utc_day_resets', r ? 'data' and exists (select 1 from public.mcp_connectors c
                                       where c.user_id = owner_id and c.scope = 'full' and c.day_at = utc and c.day_bytes = octet_length((r->'data')::text)));
    step := 'too_large';
    select vd.data->'foodLogs' into saved from public.vault_data vd where vd.user_id = owner_id;
    update public.vault_data vd
       set data = jsonb_set(vd.data, '{foodLogs}', jsonb_build_object(d0, (select jsonb_agg(jsonb_build_object(
                    'id', 'big' || g, 'name', repeat('x', 200), 'calories', 1, 'protein', 1, 'carbs', 1, 'fat', 1,
                    'servings', 1, 'source', 'manual', 'addedAt', g)) from generate_series(1, 1500) g)))
     where vd.user_id = owner_id;
    select c.day_bytes, c.win_n into b0, w0 from public.mcp_connectors c where c.user_id = owner_id and c.scope = 'full';
    set local role anon;
    r := public.mcp_read(tf, array['food'], dd, dd, null, null);
    reset role;
    res := res || jsonb_build_object('too_large', r = '{"error": "too large"}'::jsonb,
                                     'too_large_not_charged_bytes', (select c.day_bytes from public.mcp_connectors c where c.user_id = owner_id and c.scope = 'full') = b0,
                                     'too_large_charged_hourly', (select c.win_n from public.mcp_connectors c where c.user_id = owner_id and c.scope = 'full') = w0 + 1);
    update public.vault_data vd set data = jsonb_set(vd.data, '{foodLogs}', coalesce(saved, '{}'::jsonb)) where vd.user_id = owner_id;
  exception when others then
    res := res || jsonb_build_object('_error', step || ' ' || sqlstate || ' ' || case when sqlerrm ~ '^[a-z ]{1,40}$' or sqlerrm like 'permission denied%' then sqlerrm else '(message withheld)' end);
  end;
  perform set_config('dry36.out', (current_setting('dry36.out')::jsonb || jsonb_build_object('s8_budget', res))::text, true);
end $$;

-- ── S9. owner-only, by the row: banned, disabled, removed from admins ───────
do $$
declare
  owner_id uuid := coalesce(nullif(current_setting('dry36.owner', true), ''), '00000000-0000-0000-0000-000000000000')::uuid;
  tf   text := current_setting('dry36.tok_f', true);
  tx   text := 'fit_' || translate(rtrim(encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'base64'), '='), '+/', '-_');
  res  jsonb := '{}'::jsonb;
  step text := 'start';
  r    jsonb;
  r2   jsonb;
  r3   jsonb;
  st0  text;
  had_flag boolean;
  adm0 timestamptz;
  w0   integer;
  caught text;
begin
  begin
    select true, f.status into had_flag, st0 from public.user_flags f where f.user_id = owner_id;
    step := 'banned';
    update public.mcp_connectors c set used_at = now() - interval '1 day' where c.user_id = owner_id and c.scope = 'full';
    select c.win_n into w0 from public.mcp_connectors c where c.user_id = owner_id and c.scope = 'full';
    insert into public.user_flags (user_id, status) values (owner_id, 'banned')
      on conflict (user_id) do update set status = 'banned';
    perform set_config('request.jwt.claims', '{"role": "anon"}', true);
    set local role anon;
    r := public.mcp_status(tf, 0);
    r2 := public.mcp_read(tf, array['day'], null, null, null, null);
    r3 := public.mcp_enqueue(tf, 'water.add', '{"ml": 250, "repeat": true}'::jsonb);
    reset role;
    res := res || jsonb_build_object(
      'banned_blocked', r = '{"error": "blocked"}'::jsonb and r2 = '{"error": "blocked"}'::jsonb and r3 = '{"error": "blocked"}'::jsonb,
      'blocked_not_charged', exists (select 1 from public.mcp_connectors c where c.user_id = owner_id and c.scope = 'full'
                                       and c.win_n = w0 and c.used_at = now() - interval '1 day'));
    perform set_config('request.jwt.claims', json_build_object('sub', owner_id, 'role', 'authenticated')::text, true);
    set local role authenticated;
    r := public.connector_status();
    r2 := public.inbox_pull('dry36-device-a', 'Asia/Riyadh');
    reset role;
    res := res || jsonb_build_object('banned_status_unavailable_links_shown', (r->>'available') = 'false' and (r->'links'->'full'->>'linked') = 'true',
                                     'banned_pull_unavailable', r2 = '{"available": false}'::jsonb);
    caught := null;
    begin
      set local role authenticated;
      r := public.connector_create('suggest', encode(sha256(convert_to(tx, 'UTF8')), 'hex'), 'Asia/Riyadh');
    exception when others then caught := sqlerrm;
    end;
    reset role;
    res := res || jsonb_build_object('banned_create_not_available', caught = 'not available');
    step := 'disabled';
    update public.user_flags f set status = 'disabled' where f.user_id = owner_id;
    perform set_config('request.jwt.claims', '{"role": "anon"}', true);
    set local role anon;
    r := public.mcp_status(tf, 0);
    reset role;
    res := res || jsonb_build_object('disabled_blocked', r = '{"error": "blocked"}'::jsonb);
    step := 'restore_flag';
    if had_flag then
      update public.user_flags f set status = st0 where f.user_id = owner_id;
    else
      delete from public.user_flags f where f.user_id = owner_id;
    end if;
    step := 'not_admin';
    select ad.created_at into adm0 from public.admins ad where ad.user_id = owner_id;
    delete from public.admins ad where ad.user_id = owner_id;
    set local role anon;
    r := public.mcp_status(tf, 0);
    reset role;
    res := res || jsonb_build_object('not_admin_blocked', r = '{"error": "blocked"}'::jsonb);
    perform set_config('request.jwt.claims', json_build_object('sub', owner_id, 'role', 'authenticated')::text, true);
    set local role authenticated;
    r := public.connector_status();
    reset role;
    res := res || jsonb_build_object('not_admin_unavailable', (r->>'available') = 'false');
    insert into public.admins (user_id, created_at) values (owner_id, adm0);
    perform set_config('request.jwt.claims', '{"role": "anon"}', true);
    set local role anon;
    r := public.mcp_status(tf, 0);
    reset role;
    res := res || jsonb_build_object('restored_works', r ? 'data');
  exception when others then
    res := res || jsonb_build_object('_error', step || ' ' || sqlstate || ' ' || case when sqlerrm ~ '^[a-z ]{1,40}$' or sqlerrm like 'permission denied%' then sqlerrm else '(message withheld)' end);
  end;
  perform set_config('dry36.out', (current_setting('dry36.out')::jsonb || jsonb_build_object('s9_blocked', res))::text, true);
end $$;

-- ── S10. a second account: refused, then (made admin) isolated ─────
do $$
declare
  owner_id  uuid := coalesce(nullif(current_setting('dry36.owner', true), ''), '00000000-0000-0000-0000-000000000000')::uuid;
  second_id uuid := coalesce(nullif(current_setting('dry36.second', true), ''), '00000000-0000-0000-0000-000000000000')::uuid;
  has2 boolean := coalesce(current_setting('dry36.has_second', true), 'false') = 'true';
  tf   text := current_setting('dry36.tok_f', true);
  ts   text := current_setting('dry36.tok_s', true);
  tx   text := 'fit_' || translate(rtrim(encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'base64'), '='), '+/', '-_');
  res  jsonb := '{}'::jsonb;
  step text := 'start';
  r    jsonb;
  caught text;
  owner_n integer;
  own_q text;
  x_q  text;
begin
  if not has2 then
    res := res || jsonb_build_object('skipped_no_second_account', true);
  else
  begin
    step := 'not_admin';
    perform set_config('request.jwt.claims', json_build_object('sub', second_id, 'role', 'authenticated')::text, true);
    caught := null;
    begin
      set local role authenticated;
      r := public.connector_create('full', encode(sha256(convert_to(tx, 'UTF8')), 'hex'), 'Asia/Riyadh');
    exception when others then caught := sqlerrm;
    end;
    reset role;
    res := res || jsonb_build_object('second_create_not_available', caught = 'not available');
    set local role authenticated;
    r := public.connector_status();
    res := res || jsonb_build_object('second_status_unavailable', (r->>'available') = 'false'
                                     and (r->'links'->'full'->>'linked') = 'false' and (r->'links'->'suggest'->>'linked') = 'false' and (r->>'pending') = '0');
    r := public.inbox_pull('dry36-device-x', 'Asia/Riyadh');
    reset role;
    res := res || jsonb_build_object('second_pull_unavailable', r = '{"available": false}'::jsonb);

    step := 'owner_queues';
    perform set_config('request.jwt.claims', '{"role": "anon"}', true);
    set local role anon;
    r := public.mcp_enqueue(tf, 'water.add', '{"ml": 555}'::jsonb);
    reset role;
    own_q := r->'data'->>'id';
    select count(*)::integer into owner_n from public.mcp_inbox i where i.user_id = owner_id;
    res := res || jsonb_build_object('owner_has_queued', own_q is not null);

    step := 'made_admin';
    insert into public.admins (user_id) values (second_id);
    perform set_config('request.jwt.claims', json_build_object('sub', second_id, 'role', 'authenticated')::text, true);
    set local role authenticated;
    r := public.connector_status();
    res := res || jsonb_build_object('second_admin_available_unlinked', (r->>'available') = 'true' and (r->'links'->'full'->>'linked') = 'false' and (r->>'pending') = '0');
    r := public.inbox_pull('dry36-device-x', 'Asia/Riyadh');
    res := res || jsonb_build_object('second_sees_none_of_the_owners', (r->>'available') = 'true' and (r->>'linked') = 'false' and (r->'ops') = '[]'::jsonb);
    r := public.connector_create('full', encode(sha256(convert_to(tx, 'UTF8')), 'hex'), 'Asia/Riyadh');
    reset role;
    res := res || jsonb_build_object('second_link_made', r = '{"ok": true}'::jsonb);
    caught := null;
    begin
      set local role authenticated;
      r := public.connector_create('suggest', encode(sha256(convert_to(ts, 'UTF8')), 'hex'), 'Asia/Riyadh');
    exception when others then caught := sqlerrm;
    end;
    reset role;
    res := res || jsonb_build_object('anothers_hash_refused', caught = 'bad request');

    step := 'isolation';
    perform set_config('request.jwt.claims', '{"role": "anon"}', true);
    set local role anon;
    r := public.mcp_status(tx, 20);
    res := res || jsonb_build_object('second_status_no_owner_records', (r->'data'->'records') = '[]'::jsonb and (r->'data'->>'pending') = '0');
    r := public.mcp_read(tx, array['pending'], null, null, null, null);
    res := res || jsonb_build_object('second_read_no_owner_pending', (r->'data'->'pending') = '[]'::jsonb
                                     and strpos(r::text, 'SECRET') = 0 and strpos(r::text, own_q) = 0);
    -- the blob itself: the second account has none; the owner's, read the same way, holds exercises and today's water
    r := public.mcp_read(tx, array['exercises','water'], null, null, null, null);
    res := res || jsonb_build_object('second_read_no_owner_blob', (r->'data'->'exercises') = '[]'::jsonb and (r->'data'->'water') = '{}'::jsonb);
    r := public.mcp_read(tf, array['exercises','water'], null, null, null, null);
    res := res || jsonb_build_object('owner_blob_was_there_to_leak', jsonb_array_length(r->'data'->'exercises') > 0 and (r->'data'->'water') <> '{}'::jsonb);
    r := public.mcp_enqueue(tx, 'water.add', '{"ml": 250}'::jsonb);
    reset role;
    x_q := r->'data'->>'id';
    res := res || jsonb_build_object('second_enqueue_own_account', exists (select 1 from public.mcp_inbox i where i.id::text = x_q and i.user_id = second_id),
                                     'owner_rows_unchanged', (select count(*)::integer from public.mcp_inbox i where i.user_id = owner_id) = owner_n);
    perform set_config('request.jwt.claims', json_build_object('sub', owner_id, 'role', 'authenticated')::text, true);
    set local role authenticated;
    r := public.inbox_pull('dry36-device-a', 'Asia/Riyadh');
    reset role;
    res := res || jsonb_build_object('owner_pull_not_the_seconds', strpos(r::text, x_q) = 0);
    -- the owner's rows are claimable again (their lease has ended), so only the account filter keeps them from device-x
    update public.mcp_inbox i set claimed_until = now() - interval '1 second' where i.user_id = owner_id;
    res := res || jsonb_build_object('owner_rows_claimable_again', exists (select 1 from public.mcp_inbox i where i.user_id = owner_id and i.claimed_until < now()));
    perform set_config('request.jwt.claims', json_build_object('sub', second_id, 'role', 'authenticated')::text, true);
    set local role authenticated;
    r := public.inbox_pull('dry36-device-x', 'Asia/Riyadh');
    res := res || jsonb_build_object('second_pull_own_only', jsonb_array_length(r->'ops') = 1 and (r->'ops'->0->>'id') = x_q);
    r := public.connector_revoke('full');
    reset role;
    res := res || jsonb_build_object('second_revoke_leaves_owner', exists (select 1 from public.mcp_connectors c where c.user_id = owner_id and c.scope = 'full')
                                     and not exists (select 1 from public.mcp_connectors c where c.user_id = second_id));
    delete from public.admins ad where ad.user_id = second_id;
  exception when others then
    res := res || jsonb_build_object('_error', step || ' ' || sqlstate || ' ' || case when sqlerrm ~ '^[a-z ]{1,40}$' or sqlerrm like 'permission denied%' then sqlerrm else '(message withheld)' end);
  end;
  end if;
  perform set_config('dry36.out', (current_setting('dry36.out')::jsonb || jsonb_build_object('s10_second', res))::text, true);
end $$;

-- ── S11. a new key, a revoke, a revoke while blocked, bad arguments ─────────
do $$
declare
  owner_id uuid := coalesce(nullif(current_setting('dry36.owner', true), ''), '00000000-0000-0000-0000-000000000000')::uuid;
  tf   text := current_setting('dry36.tok_f', true);
  ts   text := current_setting('dry36.tok_s', true);
  tf2  text := 'fit_' || translate(rtrim(encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'base64'), '='), '+/', '-_');
  ts3  text := 'fit_' || translate(rtrim(encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'base64'), '='), '+/', '-_');
  res  jsonb := '{}'::jsonb;
  step text := 'start';
  r    jsonb;
  bad  jsonb := '[]'::jsonb;
  caught text;
  had_flag boolean;
  st0  text;
  cs   record;
begin
  begin
    step := 'new_full_key';
    perform set_config('request.jwt.claims', json_build_object('sub', owner_id, 'role', 'authenticated')::text, true);
    set local role authenticated;
    r := public.connector_create('full', encode(sha256(convert_to(tf2, 'UTF8')), 'hex'), 'Asia/Riyadh');
    reset role;
    res := res || jsonb_build_object(
      'new_key_empties_inbox', not exists (select 1 from public.mcp_inbox i where i.user_id = owner_id),
      'new_key_resets_counters_keeps_seen', exists (select 1 from public.mcp_connectors c where c.user_id = owner_id and c.scope = 'full'
                                         and c.win_n = 0 and c.win_at is null and c.day_bytes = 0 and c.day_at is null and c.used_at is null and c.seen_at is not null));
    perform set_config('request.jwt.claims', '{"role": "anon"}', true);
    set local role anon;
    r := public.mcp_status(tf, 0);
    res := res || jsonb_build_object('old_token_unauthorized', r = '{"error": "unauthorized"}'::jsonb);
    r := public.mcp_status(tf2, 0);
    reset role;
    res := res || jsonb_build_object('new_token_works', (r->'data'->>'scope') = 'full');

    step := 'revoke_suggest';
    perform set_config('request.jwt.claims', json_build_object('sub', owner_id, 'role', 'authenticated')::text, true);
    set local role authenticated;
    r := public.connector_revoke('suggest');
    reset role;
    perform set_config('request.jwt.claims', '{"role": "anon"}', true);
    set local role anon;
    r := public.mcp_status(ts, 0);
    res := res || jsonb_build_object('revoked_suggest_unauthorized', r = '{"error": "unauthorized"}'::jsonb);
    r := public.mcp_status(tf2, 0);
    res := res || jsonb_build_object('full_survives_suggest_revoke', r ? 'data');
    r := public.mcp_enqueue(tf2, 'water.add', '{"ml": 250}'::jsonb);
    reset role;
    res := res || jsonb_build_object('inbox_holds_a_row_before_the_revoke', exists (select 1 from public.mcp_inbox i where i.user_id = owner_id));

    step := 'revoke_full';
    perform set_config('request.jwt.claims', json_build_object('sub', owner_id, 'role', 'authenticated')::text, true);
    set local role authenticated;
    r := public.connector_revoke('full');
    reset role;
    res := res || jsonb_build_object('revoke_full_empties_inbox', not exists (select 1 from public.mcp_inbox i where i.user_id = owner_id),
                                     'revoke_full_removes_link', not exists (select 1 from public.mcp_connectors c where c.user_id = owner_id));
    perform set_config('request.jwt.claims', '{"role": "anon"}', true);
    set local role anon;
    r := public.mcp_status(tf2, 0);
    reset role;
    res := res || jsonb_build_object('revoked_full_unauthorized', r = '{"error": "unauthorized"}'::jsonb);

    step := 'revoke_while_banned';
    perform set_config('request.jwt.claims', json_build_object('sub', owner_id, 'role', 'authenticated')::text, true);
    set local role authenticated;
    r := public.connector_create('suggest', encode(sha256(convert_to(ts3, 'UTF8')), 'hex'), 'Asia/Riyadh');
    reset role;
    select true, f.status into had_flag, st0 from public.user_flags f where f.user_id = owner_id;
    insert into public.user_flags (user_id, status) values (owner_id, 'banned') on conflict (user_id) do update set status = 'banned';
    set local role authenticated;
    r := public.connector_revoke('suggest');
    reset role;
    res := res || jsonb_build_object('revoke_while_banned', r = '{"ok": true}'::jsonb and not exists (select 1 from public.mcp_connectors c where c.user_id = owner_id));
    if had_flag then
      update public.user_flags f set status = st0 where f.user_id = owner_id;
    else
      delete from public.user_flags f where f.user_id = owner_id;
    end if;

    step := 'bad_arguments';
    for cs in
      select * from (values
        ('weekly', encode(sha256(convert_to('a', 'UTF8')), 'hex'), 'Asia/Riyadh'),
        (null, encode(sha256(convert_to('a', 'UTF8')), 'hex'), 'Asia/Riyadh'),
        ('full', 'ABC', 'Asia/Riyadh'),
        ('full', upper(encode(sha256(convert_to('a', 'UTF8')), 'hex')), 'Asia/Riyadh'),
        ('full', null, 'Asia/Riyadh'),
        ('full', encode(sha256(convert_to('a', 'UTF8')), 'hex'), 'Mars/Base'),
        ('full', encode(sha256(convert_to('a', 'UTF8')), 'hex'), null),
        ('full', encode(sha256(convert_to('a', 'UTF8')), 'hex'), repeat('x', 65))
      ) v(scope_, hash_, tz_)
    loop
      caught := null;
      begin
        set local role authenticated;
        r := public.connector_create(cs.scope_, cs.hash_, cs.tz_);
      exception when others then caught := sqlerrm;
      end;
      reset role;
      if caught is distinct from 'bad request' then bad := bad || to_jsonb(coalesce(cs.scope_, 'null') || '/' || coalesce(left(cs.tz_, 12), 'null')); end if;
    end loop;
    caught := null;
    begin
      set local role authenticated;
      r := public.connector_revoke('weekly');
    exception when others then caught := sqlerrm;
    end;
    reset role;
    if caught is distinct from 'bad request' then bad := bad || to_jsonb('revoke weekly'::text); end if;
    res := res || jsonb_build_object('bad_arguments_refused', jsonb_array_length(bad) = 0, 'bad_arguments_wrong', bad,
                                     'bad_arguments_wrote_nothing', not exists (select 1 from public.mcp_connectors c where c.user_id = owner_id));
  exception when others then
    res := res || jsonb_build_object('_error', step || ' ' || sqlstate || ' ' || case when sqlerrm ~ '^[a-z ]{1,40}$' or sqlerrm like 'permission denied%' then sqlerrm else '(message withheld)' end);
  end;
  perform set_config('dry36.out', (current_setting('dry36.out')::jsonb || jsonb_build_object('s11_keys', res))::text, true);
end $$;

-- ── S12. privileges, by trying: what anon and authenticated must not reach ──
do $$
declare
  owner_id uuid := coalesce(nullif(current_setting('dry36.owner', true), ''), '00000000-0000-0000-0000-000000000000')::uuid;
  tf   text := current_setting('dry36.tok_f', true);
  res  jsonb := '{}'::jsonb;
  bad  jsonb := '[]'::jsonb;
  probe text;
  caught text;
  r    jsonb;
begin
  -- as anon
  perform set_config('request.jwt.claims', '{"role": "anon"}', true);
  foreach probe in array array['select connectors', 'select inbox', 'insert inbox', 'mcp_auth', 'connector_status', 'connector_create', 'connector_revoke', 'inbox_pull', 'delete_own_account'] loop
    caught := null;
    begin
      set local role anon;
      if probe = 'select connectors' then perform 1 from public.mcp_connectors limit 1;
      elsif probe = 'select inbox' then perform 1 from public.mcp_inbox limit 1;
      elsif probe = 'insert inbox' then insert into public.mcp_inbox (user_id, op, payload) values (owner_id, 'water.add', '{"ml": 250}');
      elsif probe = 'mcp_auth' then r := public.mcp_auth(tf);
      elsif probe = 'connector_status' then r := public.connector_status();
      elsif probe = 'connector_create' then r := public.connector_create('full', repeat('a', 64), 'Asia/Riyadh');
      elsif probe = 'connector_revoke' then r := public.connector_revoke('full');
      elsif probe = 'inbox_pull' then r := public.inbox_pull('dry36-device-a', 'Asia/Riyadh');
      else perform public.delete_own_account();
      end if;
    exception when others then caught := sqlstate;
    end;
    reset role;
    if caught is distinct from '42501' then bad := bad || to_jsonb('anon ' || probe); end if;
  end loop;
  -- as the owner, signed in
  perform set_config('request.jwt.claims', json_build_object('sub', owner_id, 'role', 'authenticated')::text, true);
  foreach probe in array array['select connectors', 'select inbox', 'update connectors', 'mcp_auth', 'mcp_status', 'mcp_read', 'mcp_enqueue'] loop
    caught := null;
    begin
      set local role authenticated;
      if probe = 'select connectors' then perform 1 from public.mcp_connectors limit 1;
      elsif probe = 'select inbox' then perform 1 from public.mcp_inbox limit 1;
      elsif probe = 'update connectors' then update public.mcp_connectors c set win_n = 0 where c.user_id = owner_id;
      elsif probe = 'mcp_auth' then r := public.mcp_auth(tf);
      elsif probe = 'mcp_status' then r := public.mcp_status(tf, 0);
      elsif probe = 'mcp_read' then r := public.mcp_read(tf, array['day'], null, null, null, null);
      else r := public.mcp_enqueue(tf, 'water.add', '{"ml": 250}'::jsonb);
      end if;
    exception when others then caught := sqlstate;
    end;
    reset role;
    if caught is distinct from '42501' then bad := bad || to_jsonb('authenticated ' || probe); end if;
  end loop;
  res := res || jsonb_build_object('all_refused_42501', jsonb_array_length(bad) = 0, 'not_refused', bad);
  perform set_config('dry36.out', (current_setting('dry36.out')::jsonb || jsonb_build_object('s12_privileges', res))::text, true);
end $$;

-- ── S13. erasure: a THROWAWAY account with two links and a record ───────────
do $$
declare
  a    uuid := gen_random_uuid();
  ta   text := 'fit_' || translate(rtrim(encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'base64'), '='), '+/', '-_');
  tb   text := 'fit_' || translate(rtrim(encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'base64'), '='), '+/', '-_');
  res  jsonb := '{}'::jsonb;
  step text := 'start';
  r    jsonb;
  n    integer;
begin
  begin
    step := 'account';
    insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                            created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
      values (a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
              'dry36-' || a || '@example.invalid', '', now(), now(), '{}'::jsonb, '{}'::jsonb);
    insert into public.admins (user_id) values (a);
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    set local role authenticated;
    r := public.connector_create('full', encode(sha256(convert_to(ta, 'UTF8')), 'hex'), 'Asia/Riyadh');
    r := public.connector_create('suggest', encode(sha256(convert_to(tb, 'UTF8')), 'hex'), 'Asia/Riyadh');
    reset role;
    perform set_config('request.jwt.claims', '{"role": "anon"}', true);
    set local role anon;
    r := public.mcp_enqueue(ta, 'water.add', '{"ml": 250}'::jsonb);
    reset role;
    select (select count(*) from public.mcp_connectors c where c.user_id = a) + (select count(*) from public.mcp_inbox i where i.user_id = a) into n;
    res := res || jsonb_build_object('before_3_rows', n = 3);
    step := 'erase';
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    set local role authenticated;
    perform public.delete_own_account();
    reset role;
    select (select count(*) from public.mcp_connectors c where c.user_id = a)
         + (select count(*) from public.mcp_inbox i where i.user_id = a)
         + (select count(*) from auth.users u where u.id = a)
      into n;
    res := res || jsonb_build_object('erasure_leaves_nothing', n = 0,
      -- read as GATE 0 reads it: lower case, every run of white space one space (the body aligns its columns)
      'erasure_names_both_tables', (select strpos(b.t, 'delete from public.mcp_inbox where user_id = uid') > 0
                                       and strpos(b.t, 'delete from public.mcp_connectors where user_id = uid') > 0
                                      from (select regexp_replace(lower(p.prosrc), '\s+', ' ', 'g') as t
                                              from pg_proc p where p.oid = 'public.delete_own_account()'::regprocedure) b));
  exception when others then
    res := res || jsonb_build_object('_error', step || ' ' || sqlstate || ' ' || case when sqlerrm ~ '^[a-z ]{1,40}$' or sqlerrm like 'permission denied%' then sqlerrm else '(message withheld)' end);
  end;
  perform set_config('dry36.out', (current_setting('dry36.out')::jsonb || jsonb_build_object('s13_erasure', res))::text, true);
end $$;

-- ── S15. the rest of the matrix, on a THROWAWAY account of its own: the two
-- branches of the duplicate rule that ACCEPT, a refusal's charge, a pending
-- count above zero, the names the class must still accept, a suggest link reading ──
do $$
declare
  b    uuid := gen_random_uuid();
  tb   text := 'fit_' || translate(rtrim(encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'base64'), '='), '+/', '-_');
  tsb  text := 'fit_' || translate(rtrim(encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'base64'), '='), '+/', '-_');
  res  jsonb := '{}'::jsonb;
  step text := 'start';
  r    jsonb;
  id1  text;
  id3  text;
  id4  text;
  w0   integer;
  w1   integer;
begin
  begin
    step := 'account';
    insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                            created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
      values (b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
              'dry36c-' || b || '@example.invalid', '', now(), now(), '{}'::jsonb, '{}'::jsonb);
    insert into public.admins (user_id) values (b);
    insert into public.vault_data (user_id, data) values (b, '{"water": {}}'::jsonb);
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
    set local role authenticated;
    r := public.connector_create('full', encode(sha256(convert_to(tb, 'UTF8')), 'hex'), 'Asia/Riyadh');
    r := public.connector_create('suggest', encode(sha256(convert_to(tsb, 'UTF8')), 'hex'), 'Asia/Riyadh');
    reset role;

    step := 'duplicate';
    perform set_config('request.jwt.claims', '{"role": "anon"}', true);
    set local role anon;
    r := public.mcp_enqueue(tb, 'water.add', '{"ml": 333}'::jsonb);
    reset role;
    id1 := r->'data'->>'id';
    select c.win_n into w0 from public.mcp_connectors c where c.user_id = b and c.scope = 'full';
    set local role anon;
    r := public.mcp_enqueue(tb, 'water.add', '{"ml": 333}'::jsonb);
    reset role;
    select c.win_n into w1 from public.mcp_connectors c where c.user_id = b and c.scope = 'full';
    res := res || jsonb_build_object('first_queued', id1 is not null,
                                     'twin_inside_10_minutes_is_duplicate', (r->>'error') = 'duplicate' and (r->>'id') = id1,
                                     'duplicate_refusal_charged_once', w1 = w0 + 1);
    -- the twin is older than 10 minutes: the same record is taken again
    update public.mcp_inbox i set created_at = now() - interval '11 minutes' where i.id::text = id1;
    set local role anon;
    r := public.mcp_enqueue(tb, 'water.add', '{"ml": 333}'::jsonb);
    reset role;
    id3 := r->'data'->>'id';
    res := res || jsonb_build_object('twin_older_than_10_minutes_is_queued', (r->'data'->>'status') = 'queued' and id3 is distinct from id1);
    -- the fresh twin is settled (the app applied it): the same record is taken again
    update public.vault_data vd
       set data = jsonb_set(vd.data, '{inbox}', jsonb_build_object('applied', jsonb_build_array(jsonb_build_object('id', id3, 'at', to_jsonb(now()), 'o', 'applied'))))
     where vd.user_id = b;
    set local role anon;
    r := public.mcp_enqueue(tb, 'water.add', '{"ml": 333}'::jsonb);
    reset role;
    id4 := r->'data'->>'id';
    res := res || jsonb_build_object('twin_already_applied_is_queued', (r->'data'->>'status') = 'queued' and id4 is distinct from id3);

    step := 'pending';
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
    set local role authenticated;
    r := public.connector_status();
    reset role;
    res := res || jsonb_build_object('status_counts_the_two_still_waiting', (r->>'pending') = '2');

    step := 'names';
    perform set_config('request.jwt.claims', '{"role": "anon"}', true);
    set local role anon;
    r := public.mcp_enqueue(tb, 'food.add', jsonb_build_object('items', jsonb_build_array(
           jsonb_build_object('name', chr(1605) || chr(1740) || chr(8204) || chr(1582), 'calories', 1),
           jsonb_build_object('name', chr(128104) || chr(8205) || chr(128105), 'calories', 1),
           jsonb_build_object('name', chr(10084) || chr(65039) || ' ' || chr(9986) || chr(65038), 'calories', 1))));
    reset role;
    res := res || jsonb_build_object('names_with_the_joiners_and_the_emoji_selectors_accepted', (r->'data'->>'status') = 'queued');

    step := 'suggest';
    set local role anon;
    r := public.mcp_read(tsb, array['water','pending'], null, null, null, null);
    reset role;
    res := res || jsonb_build_object('suggest_link_reads', r ? 'data' and jsonb_array_length(r->'data'->'pending') = 3);
  exception when others then
    res := res || jsonb_build_object('_error', step || ' ' || sqlstate || ' ' || case when sqlerrm ~ '^[a-z ]{1,40}$' or sqlerrm like 'permission denied%' then sqlerrm else '(message withheld)' end);
  end;
  perform set_config('dry36.out', (current_setting('dry36.out')::jsonb || jsonb_build_object('s15_rest', res))::text, true);
end $$;

-- ── S14. timing: a ~4.8 MB blob, every part over 31 days, anon's 3 s ────────
-- The THROWAWAY owner's row is replaced (inside this transaction only) by synthetic
-- content: 300 exercises (20 carrying a ~58 KB photo string), 6000 sessions
-- over two years, a year of food, weight, sleep and cardio, a 300-entry
-- ledger, and md5 filler up to ~4,800,000 bytes as stored by the size trigger
-- (which refuses more than 5,000,000).
do $$
declare
  owner_id uuid := coalesce(nullif(current_setting('dry36.owner', true), ''), '00000000-0000-0000-0000-000000000000')::uuid;
  dd   date := coalesce(nullif(current_setting('dry36.day', true), ''), '2000-01-01')::date;
  tt   text := 'fit_' || translate(rtrim(encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'base64'), '='), '+/', '-_');
  res  jsonb := '{}'::jsonb;
  step text := 'start';
  r    jsonb;
  ex   jsonb;
  se   jsonb;
  fo   jsonb;
  bw   jsonb;
  sl   jsonb;
  ca   jsonb;
  wa   jsonb;
  lg   jsonb;
  big  jsonb;
  raw_n integer;
  fill_n integer;
  fill text;
  n1   integer;
  n2   integer;
begin
  begin
    step := 'link';
    perform set_config('request.jwt.claims', json_build_object('sub', owner_id, 'role', 'authenticated')::text, true);
    set local role authenticated;
    r := public.connector_create('full', encode(sha256(convert_to(tt, 'UTF8')), 'hex'), 'Asia/Riyadh');
    reset role;
    perform set_config('dry36.tok_t', tt, true);
    res := res || jsonb_build_object('link_ok', r = '{"ok": true}'::jsonb);

    step := 'build';
    select jsonb_agg(jsonb_build_object('id', 'ex' || g, 'name', 'Exercise ' || g, 'category', 'chest', 'isCustom', g > 250,
             'imageSlug', 'slug' || g, 'inMyList', true, 'createdAt', g,
             'customImage', case when g <= 20 then 'data:image/jpeg;base64,' || (select string_agg(md5(g || ':' || k), '') from generate_series(1, 1800) k) end) order by g)
      into ex from generate_series(1, 300) g;
    select jsonb_agg(jsonb_build_object('id', 'se' || g, 'exerciseId', 'ex' || (g % 300 + 1),
             'date', to_char((dd - (g % 720))::timestamp, 'YYYY-MM-DD'), 'createdAt', g, 'note', md5(g::text),
             'sets', jsonb_build_array(
               jsonb_build_object('reps', 8, 'weight', 60 + g % 40),
               jsonb_build_object('reps', 8, 'weight', 60 + g % 40),
               jsonb_build_object('reps', 7, 'weight', 60 + g % 40),
               jsonb_build_object('reps', 6, 'weight', 60 + g % 40, 'done', false))) order by g)
      into se from generate_series(1, 6000) g;
    select jsonb_object_agg(to_char((dd - q)::timestamp, 'YYYY-MM-DD'),
             (select jsonb_agg(jsonb_build_object('id', 'fo' || q || '-' || k, 'name', 'Food ' || md5(q || '-' || k), 'calories', 300,
                       'protein', 20, 'carbs', 30, 'fat', 10, 'servings', 1, 'source', 'manual', 'addedAt', k, 'extra', md5(k || '-' || q)))
                from generate_series(1, 6) k))
      into fo from generate_series(0, 364) q;
    select jsonb_object_agg(to_char((dd - q)::timestamp, 'YYYY-MM-DD'), 2000) into wa from generate_series(0, 364) q;
    select jsonb_agg(jsonb_build_object('date', to_char((dd - q)::timestamp, 'YYYY-MM-DD'), 'kg', 80 + (q % 10) / 10.0) order by q desc)
      into bw from generate_series(0, 364) q;
    select jsonb_agg(jsonb_build_object('id', 'sl' || q, 'date', to_char((dd - q)::timestamp, 'YYYY-MM-DD'), 'sleepTime', '23:30', 'wakeTime', '07:00',
             'durationMinutes', 450, 'createdAt', q, 'watch', jsonb_build_object('source', 'hc', 'hcKey', md5(q::text), 'stages', jsonb_build_array(1, 2, 3, 2, 1))) order by q desc)
      into sl from generate_series(0, 364) q;
    select jsonb_agg(jsonb_build_object('id', 'ca' || q, 'type', 'run', 'date', to_char((dd - q)::timestamp, 'YYYY-MM-DD'), 'duration', 30,
             'calories', 300, 'createdAt', q) order by q desc)
      into ca from generate_series(0, 299) q;
    select jsonb_agg(jsonb_build_object('id', gen_random_uuid(), 'at', g, 'o', 'applied', 'c', null)) into lg from generate_series(1, 300) g;
    big := jsonb_build_object('exercises', ex, 'sessions', se, 'foodLogs', fo, 'water', wa, 'bodyweight', bw, 'sleep', sl, 'cardio', ca,
             'plan', jsonb_build_object('mode', 'rotation', 'cycle', jsonb_build_array(jsonb_build_object('name', 'Push', 'exerciseIds', jsonb_build_array('ex1', 'ex2'))),
                                        'trainingDays', jsonb_build_array(0, 2, 4), 'anchor', to_char((dd - 60)::timestamp, 'YYYY-MM-DD'), 'restDates', '[]'::jsonb, 'extraDates', '[]'::jsonb),
             'nutrition', jsonb_build_object('mode', 'cut', 'targets', jsonb_build_object('calories', 2200, 'protein', 160, 'carbs', 200, 'fat', 70)),
             'prefs', jsonb_build_object('lang', 'ar', 'unit', 'kg'),
             'skips', jsonb_build_object('last', to_char(dd::timestamp, 'YYYY-MM-DD'), 'days', '{}'::jsonb),
             'inbox', jsonb_build_object('applied', lg));
    raw_n := pg_column_size(big);
    res := res || jsonb_build_object('content_bytes', raw_n);
    fill_n := greatest(0, (4800000 - raw_n - 64) / 32);
    select string_agg(md5('dry36:' || k), '') into fill from generate_series(1, fill_n) k;
    big := big || jsonb_build_object('dryFiller', coalesce(fill, ''));
    raw_n := pg_column_size(big);
    -- never past the size trigger: shorten the filler if the estimate overshot
    if raw_n > 4950000 then
      fill := left(coalesce(fill, ''), greatest(0, pg_catalog.length(coalesce(fill, '')) - (raw_n - 4800000)));
      big := (big - 'dryFiller') || jsonb_build_object('dryFiller', fill);
      raw_n := pg_column_size(big);
    end if;
    res := res || jsonb_build_object('blob_bytes', raw_n, 'blob_under_size_trigger', raw_n <= 5000000, 'blob_near_5mb', raw_n >= 4500000);

    step := 'store';
    update public.vault_data vd set data = big where vd.user_id = owner_id;
    select pg_column_size(vd.data), octet_length(vd.data::text) into n1, n2 from public.vault_data vd where vd.user_id = owner_id;
    res := res || jsonb_build_object('stored_bytes', n1, 'text_bytes', n2);

    step := 'rows';
    insert into public.mcp_inbox (user_id, op, payload, created_at)
      select owner_id, 'water.add', jsonb_build_object('date', to_char(dd::timestamp, 'YYYY-MM-DD'), 'ml', 100 + g), now() - g * interval '1 minute'
        from generate_series(1, 20) g;
  exception when others then
    res := res || jsonb_build_object('_error', step || ' ' || sqlstate || ' ' || case when sqlerrm ~ '^[a-z ]{1,40}$' or sqlerrm like 'permission denied%' then sqlerrm else '(message withheld)' end);
  end;
  perform set_config('dry36.out', (current_setting('dry36.out')::jsonb || jsonb_build_object('s14_timing_setup', res))::text, true);
end $$;

-- Each timed call is its own DO. Sent as plain top-level statements, the line
-- below arms 3 s for each of them, anon's limit through PostgREST, and a cancel
-- (57014) is caught by name. Run through a wrapper that EXECUTEs this file (the
-- path taken on 2026-12-20), the whole file is ONE statement and the line arms
-- nothing: there the 3 s is MEASURED by the clock (under_3s), never enforced.
-- The first read follows the UPDATE that wrote the blob, so its pages are in
-- memory: a read from cold disk is not measured here.
set local statement_timeout = '3s';

do $$
declare
  tt  text := current_setting('dry36.tok_t', true);
  dd  date := coalesce(nullif(current_setting('dry36.day', true), ''), '2000-01-01')::date;
  t0  timestamptz := clock_timestamp();
  ms  numeric;
  r   jsonb;
  res jsonb;
begin
  begin
    perform set_config('request.jwt.claims', '{"role": "anon"}', true);
    set local role anon;
    t0 := clock_timestamp();
    r := public.mcp_read(tt, array['day','plan','exercises','last_trained','sessions','history','food','water','sleep','cardio','weight','targets','prefs','skips','pending'], dd - 30, dd, 'range', 'ex1');
    ms := extract(epoch from clock_timestamp() - t0) * 1000;
    reset role;
    res := jsonb_build_object('ms', round(ms), 'under_3s', ms < 3000, 'outcome', coalesce(r->>'error', 'data'), 'answered', r ? 'data',
                              'answer_bytes', octet_length(r::text), 'no_custom_image', strpos(r::text, 'customImage') = 0);
  exception when query_canceled then
    res := jsonb_build_object('ms', round(extract(epoch from clock_timestamp() - t0) * 1000), 'under_3s', false, 'outcome', 'statement timeout');
  when others then
    res := jsonb_build_object('under_3s', null, 'outcome', 'error ' || sqlstate);
  end;
  perform set_config('dry36.out', (current_setting('dry36.out')::jsonb || jsonb_build_object('t1_read_all_first', res))::text, true);
end $$;

do $$
declare
  tt  text := current_setting('dry36.tok_t', true);
  dd  date := coalesce(nullif(current_setting('dry36.day', true), ''), '2000-01-01')::date;
  t0  timestamptz := clock_timestamp();
  ms  numeric;
  r   jsonb;
  res jsonb;
begin
  begin
    perform set_config('request.jwt.claims', '{"role": "anon"}', true);
    set local role anon;
    t0 := clock_timestamp();
    r := public.mcp_read(tt, array['day','plan','exercises','last_trained','sessions','history','food','water','sleep','cardio','weight','targets','prefs','skips','pending'], dd - 30, dd, 'range', 'ex1');
    ms := extract(epoch from clock_timestamp() - t0) * 1000;
    reset role;
    res := jsonb_build_object('ms', round(ms), 'under_3s', ms < 3000, 'outcome', coalesce(r->>'error', 'data'), 'answered', r ? 'data');
  exception when query_canceled then
    res := jsonb_build_object('ms', round(extract(epoch from clock_timestamp() - t0) * 1000), 'under_3s', false, 'outcome', 'statement timeout');
  when others then
    res := jsonb_build_object('under_3s', null, 'outcome', 'error ' || sqlstate);
  end;
  perform set_config('dry36.out', (current_setting('dry36.out')::jsonb || jsonb_build_object('t2_read_all_warm', res))::text, true);
end $$;

do $$
declare
  tt  text := current_setting('dry36.tok_t', true);
  t0  timestamptz := clock_timestamp();
  ms  numeric;
  r   jsonb;
  res jsonb;
begin
  begin
    perform set_config('request.jwt.claims', '{"role": "anon"}', true);
    set local role anon;
    t0 := clock_timestamp();
    r := public.mcp_status(tt, 20);
    ms := extract(epoch from clock_timestamp() - t0) * 1000;
    reset role;
    res := jsonb_build_object('ms', round(ms), 'under_3s', ms < 3000, 'outcome', coalesce(r->>'error', 'data'),
                              'records_20', jsonb_array_length(r->'data'->'records') = 20);
  exception when query_canceled then
    res := jsonb_build_object('ms', round(extract(epoch from clock_timestamp() - t0) * 1000), 'under_3s', false, 'outcome', 'statement timeout');
  when others then
    res := jsonb_build_object('under_3s', null, 'outcome', 'error ' || sqlstate);
  end;
  perform set_config('dry36.out', (current_setting('dry36.out')::jsonb || jsonb_build_object('t3_status_20', res))::text, true);
end $$;

do $$
declare
  tt  text := current_setting('dry36.tok_t', true);
  t0  timestamptz := clock_timestamp();
  ms  numeric;
  r   jsonb;
  res jsonb;
begin
  begin
    perform set_config('request.jwt.claims', '{"role": "anon"}', true);
    set local role anon;
    t0 := clock_timestamp();
    r := public.mcp_enqueue(tt, 'water.add', '{"ml": 101}'::jsonb);
    ms := extract(epoch from clock_timestamp() - t0) * 1000;
    reset role;
    res := jsonb_build_object('ms', round(ms), 'under_3s', ms < 3000, 'outcome', coalesce(r->>'error', 'data'),
                              'duplicate_found_in_big_ledger', (r->>'error') = 'duplicate');
  exception when query_canceled then
    res := jsonb_build_object('ms', round(extract(epoch from clock_timestamp() - t0) * 1000), 'under_3s', false, 'outcome', 'statement timeout');
  when others then
    res := jsonb_build_object('under_3s', null, 'outcome', 'error ' || sqlstate);
  end;
  perform set_config('dry36.out', (current_setting('dry36.out')::jsonb || jsonb_build_object('t4_enqueue_duplicate', res))::text, true);
end $$;

reset statement_timeout;

-- ── the result: the LAST statement, raised so that nothing of this survives ──
do $$
declare
  out_  jsonb := coalesce(nullif(current_setting('dry36.out', true), ''), '{}')::jsonb;
  fails jsonb;
begin
  select coalesce(jsonb_agg(s.key || '.' || k.key order by s.key, k.key), '[]'::jsonb) into fails
    from jsonb_each(out_) s,
         jsonb_each(case when jsonb_typeof(s.value) = 'object' then s.value else '{}'::jsonb end) k
   where k.value = 'false'::jsonb or k.value = 'null'::jsonb or k.key = '_error';
  raise exception 'DRY36 %', jsonb_build_object('fails', fails, 'fail_count', jsonb_array_length(fails), 'sections', out_)::text;
end $$;
