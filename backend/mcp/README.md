# The Claude connector Worker (`fitness-mcp`)

A remote MCP server on `POST /mcp` so that Claude (a custom connector in the Claude apps, and Claude
Code) can READ the owner's training, food, water, sleep, weight and cardio, and QUEUE what he says he
did (a meal, water, a weigh-in). The design, and the contract this file follows, is
`backend/docs/MCP-DESIGN.md` (section 4); the names shared with the SQL and the app are its sections 3
and 5, and contract 86 holds the three files to them.

- `mcp-worker.js`: one file, no import, exactly one `export default { fetch }`.
- `wrangler.toml`: name `fitness-mcp`, the Gemini Worker's account and compatibility date.
- Public address: `https://fitness-mcp.moathdarweesh2000.workers.dev/mcp` (`CONNECTOR_URL` in
  `js/cloud.js` must say the same).
- Tests: `node scripts/test-mcp.js` (node only; it re-runs itself under three time zones).
  `node scripts/test-mcp.js --plants` turns each planted defect on in memory and expects red.

## No secret

The Worker holds NO secret, in this folder or on Cloudflare. Each tool call is ONE call of a Supabase
RPC as `anon`: the publishable key of `js/cloud.js` in the `apikey` header only, and the RAW connector
key (`fit_` + 43 base64url characters) as the `p_token` argument. The database hashes it, checks the
owner, charges the hourly window and answers. Never give this Worker `SHARE_KEY` or any other secret.

## Logs

`[observability]` stays on for the Worker's own lines, which carry counts, HTTP statuses and an
error's class name only. The platform's automatic per-request logs are OFF
(`[observability.logs] invocation_logs = false`): every request carries the connector key in its
`Authorization` header. Never add a log line with the token, a key, a Supabase body, an id or any
user text.

## Deploy (the owner's step)

1. Only AFTER migration `36_mcp-connector-v32.sql` is applied live. Before that, every call is
   `PGRST202` (HTTP 404), which the Worker answers as 503 on the handshake: an outage, never a 401.
2. `npx wrangler deploy` from THIS folder.
3. Check, from a POSIX shell (Git Bash on Windows), with exactly these three requests
   (`scripts/test-mcp.js` reads them from this file and runs each against the Worker):

   ```
   curl -si -X POST https://fitness-mcp.moathdarweesh2000.workers.dev/mcp -H "content-type: application/json" -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}'
   curl -si https://fitness-mcp.moathdarweesh2000.workers.dev/mcp
   curl -si -X POST https://fitness-mcp.moathdarweesh2000.workers.dev/mcp -H "content-type: application/json" -H "Authorization: Bearer fit_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}'
   ```

   - no `Authorization` header: 401 with `WWW-Authenticate: Bearer`;
   - `GET /mcp`: 405 with `Allow: POST`;
   - `initialize` with a well-formed unknown key (`fit_` + 43 characters): 401 (the database said
     `unauthorized`).

   The third check must be `initialize` (or `tools/list` / `tools/call`): only those reach the database.
   With the same key, a bare POST answers 400, `ping` and `server/discover` 200, a notification 202.
4. The first real link is the owner's own tap in Settings; `used_at` then shows Claude reached it.

Adding it in Claude Code:
`claude mcp add --transport http fitness https://fitness-mcp.moathdarweesh2000.workers.dev/mcp --header "Authorization: Bearer <key>"`.
In the Claude apps: a custom connector with that address and the key as its API key / bearer token.

## The door, in order

path (404 for anything but `/mcp`, or `/mcp/` with one trailing slash) -> POST (405 + `Allow`) -> any `Origin` (403) -> the per-IP limiter, 120 a minute,
failing open (429) -> the bearer's shape (401) -> 64 KB (413) -> JSON, no batch (400). Then a
notification is 202 with no body; `initialize` and `tools/list` call `mcp_status(p_limit 0)`.

| The RPC answered | `initialize` / `tools/list` | inside `tools/call` |
|---|---|---|
| `{"error":"unauthorized"}` | 401 + `WWW-Authenticate: Bearer` | the same 401 |
| `{"error":"blocked"}` | 403 | 403 |
| `{"error":"rate limited","retry_after":n}` | 429 + `Retry-After` | 429 + `Retry-After` |
| any non-2xx (5xx, PGRST202, PostgREST's own 401/400), a timeout, an unreadable body | 503 | `isError: true`, one sentence |
| any other `{"error": code}` | (none) | `isError: true`, one sentence worded for the tool: the field when it names one, a record's date with its 14-day range, «try again later» when no field is named |

## The answers the Worker expects from the SQL

An anon function RETURNS errors with HTTP 200 (a non-2xx is read as an outage). `field` is named in
the sentence only when it matches `^[a-z_]{1,32}$`; `id` only when it matches `^[A-Za-z0-9_-]{1,64}$`.

- `mcp_status(p_token, p_limit)` -> `{"data": {...}}`.
  With `p_limit = 0` it must still carry `"scope": "full" | "suggest"`: `tools/list` shows the three
  record tools only for `full` (anything else hides them).
  With 1..20: `scope, today, tz, offset_min, data_as_of, seen_at, pending` (a COUNT) and
  `records: [{id, op, date, created_at, status, code}]`. `get_log_status` hands that count to Claude
  as `pending_count`: in every other result `pending` is the LIST of waiting records.
- `mcp_read(p_token, p_parts, p_from, p_to, p_span, p_exercise)` -> `{"data": {...}}` with
  - `day: {today, tz, offset_min, from, to, data_as_of, version, seen_at}`; `offset_min` is the zone's
    offset in minutes EAST of UTC (Riyadh = 180). If `day` also carries `scope`,
    `get_fitness_status.link` shows it (otherwise `link` is null).
  - `plan` (the blob's plan), `exercises: [{id, name, category, isCustom}]`,
    `last_trained: {exerciseId: date}`, `sessions: [{id, exerciseId, date, kind, createdAt, sets: [{reps, weight, done}]}]`,
    `history: [{date, kind, sets}]`, `food: {date: [rows]}`, `water: {date: ml}`,
    `sleep: [{date, sleepTime, wakeTime, durationMinutes}]`, `cardio: [{date, type, duration, calories}]`,
    `weight: [{date, kg}]` (or `{entries: [...]}`), `targets: {mode, targets: {calories, protein, carbs, fat}}`,
    `prefs: {unit, lang}`, `skips: {date: {...}}` (or an array of dates),
    `pending: [{id, op, payload, created_at}]`.
- `mcp_enqueue(p_token, p_op, p_payload)` -> `{"data": {id, date, status: "queued"}}`.

The tools never ask for the `day` part (it always comes). Every string that came from the blob is
cleaned on the way out (the one refused-character class of design section 3, as escapes) and cut by whole
characters; results are at most 40,000 characters.
