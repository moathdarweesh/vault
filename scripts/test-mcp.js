// Behavioural checks for the Claude connector Worker (backend/mcp/mcp-worker.js, MCP-DESIGN.md
// section 4). Node built-ins only: no network, no account, no browser.
//
//   1. PARITY: the Worker's hand-ported rules against the app's own functions in js/storage.js,
//      loaded in a node vm (STATE assigned directly, the clock pinned), over thousands of generated
//      cases: rotationWindow vs DB.plan.workoutForDate for every date of a window (rest dates, extra
//      dates, old anchors up to and past the 4000-day guard, null and invalid anchors; and every one
//      of the 128 weekday patterns at anchors 1, 2, 5 and 10 years old, with rest and extra dates
//      spread over the whole span), dayTotals vs DB.foodLogs.totalsForDate (===), weekOf vs
//      startOfWeek, exerciseStats vs statsByExercise's maxWeight and bestORM, waterOf vs DB.water.get.
//      THE COST: COST.steps (the Worker's own counter of the days its date maths touches) is the same
//      for a plan anchored 30 days and 10 years ago: a count of work, never a clock, so it cannot flake.
//   2. THE DOOR AND THE PROTOCOL: path (and one trailing slash), 405, Origin, the per-IP limiter, the
//      bearer, the size, the JSON, notifications, both protocol eras, the RPC-answer mapping (401 /
//      403 / 429 / 503), and the three deploy checks of backend/mcp/README.md, read from that file.
//   3. EVERY TOOL against a stubbed fetch that plays Supabase's three RPCs, the {"error": code}
//      answers (worded per tool), a PGRST202 404, the suggest link, an unknown argument name refused
//      by every tool, the output cleaner, the 40,000-character cap, the pending figures that are never
//      merged, and the console that never carries a token or a name.
//
// The suite re-runs itself under TZ=UTC, Asia/Riyadh and America/New_York (a DST zone), each child
// proving its zone took effect, because a port that mixed a UTC parse with a local weekday would
// pass under UTC alone.
//
//   node scripts/test-mcp.js                 the three zones
//   node scripts/test-mcp.js --plants        each planted defect must turn the suite red
//   MCP_PLANT=<name> node scripts/test-mcp.js   one plant (the source is patched in memory only)
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync, spawn } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const WORKER_FILE = 'backend/mcp/mcp-worker.js';
const ZONES = ['UTC', 'Asia/Riyadh', 'America/New_York'];
const json = (v) => JSON.stringify(v);
const plain = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const ch = (cp) => String.fromCodePoint(cp);

// ---------------------------------------------------------------- plants (in memory only)
// Each one patches the Worker's source TEXT before it is loaded; the repo's bytes never change.
const PLANTS = {
  epley: ['(1 + r / 30)', '(1 + r / 31)'],
  'extra-yields': ["if (!onWeekday && !extra[iso]) out.push({ date: iso, index: null, reason: 'rest_weekday' });", "if (!onWeekday) out.push({ date: iso, index: null, reason: 'rest_weekday' });"],
  'no-guard': ['const stop = Math.min(f, a + ANCHOR_GUARD);', 'const stop = f;'],
  'utc-weekday': ['new Date(n * DAY_MS).getUTCDay()', 'new Date(n * DAY_MS).getDay()'],
  'totals-order': ['return list.reduce((acc, x) => {', 'return list.reduceRight((acc, x) => {'],
  'totals-negative': ['const num = (v) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? x : 0; };', 'const num = (v) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };'],
  'merge-pending': ['const logged = dayTotals(rows);', 'const logged = dayTotals(rows.concat(pending.filter((p) => p.op === \'food.add\').flatMap((p) => p.items)));'],
  'weight-adds': ['weight.with_pending = weightView(pWeight[0].kg, unit);', 'weight.with_pending = weightView(pWeight[0].kg + (wDay ? wDay.kg : 0), unit);'],
  'weight-sql-order': ["pending.filter((p) => p.op === 'weight.set').sort(byQueued);", "pending.filter((p) => p.op === 'weight.set');"],
  'no-conflict': ["if (wDay && round1(wDay.kg) !== round1(pWeight[0].kg)) weight.conflict = 'weight_exists';", ''],
  'conflict-always': ["if (wDay && round1(wDay.kg) !== round1(pWeight[0].kg)) weight.conflict", 'if (true) weight.conflict'],
  'blocked-401': ["if (r.kind === 'error' && r.code === 'blocked') return blocked(id);", "if (r.kind === 'error' && r.code === 'blocked') return unauthorized(id);"],
  'no-retry-after': ["{ 'retry-after': String(after) }", '{}'],
  'open-405': ["if (request.method.toUpperCase() !== 'POST') return reply(405", 'if (false) return reply(405'],
  'no-resulttype': ["rpcResult(id, modern ? { resultType: 'complete', ...result } : result)", 'rpcResult(id, result)'],
  'no-method-check': ["if (mh && mh !== msg.method) return reply(400", 'if (false) return reply(400'],
  'era-ignored': ['const version = VERSIONS.includes(asked) && asked !== MODERN ? asked : LEGACY_LATEST;', 'const version = LEGACY_LATEST;'],
  'list-no-pending': ['return { ...common(c, pendingOf(data, c), rule(c, c.today)), exercises };', 'return { ...common(c, [], rule(c, c.today)), exercises };'],
  'long-figures': ["protein: it.protein === undefined ? 0 : round1(figure(it.protein, 'protein', 0, 500)),", "protein: it.protein === undefined ? 0 : figure(it.protein, 'protein', 0, 500),"],
  'pgrst-401': ["    console.error('mcp rpc status', name, res.status);", "    if (res.status === 404) return { kind: 'error', code: 'unauthorized' };\n    console.error('mcp rpc status', name, res.status);"],
  'no-cleaner': [".replace(LONE_SURROGATE, '').replace(REFUSED_CHARS, '').trim();", '.trim();'],
  'no-scrub': ["if (typeof v === 'string') return v.replace(LONE_SURROGATE, '').replace(REFUSED_CHARS, '');", "if (typeof v === 'string') return v;"],
  'suggest-sees-all': ['TOOLS.filter((t) => !t.record || scope === \'full\')', 'TOOLS.filter(() => true)'],
  'no-cap': ['result.content[0].text.length > MAX_RESULT', 'false'],
  'origin-pass': ["if (request.headers.get('origin')) return reply(403", "if (false) return reply(403"],
  'limiter-closed': ['  } catch (_) {\n    return false;\n  }\n}', '  } catch (_) {\n    return true;\n  }\n}'],
  'log-token': ["console.error('mcp rpc status', name, res.status);", "console.error('mcp rpc status', name, res.status, JSON.stringify(args));"],
  'no-water-wp': ['if (pWater.length) water.with_pending_ml', 'if (false) water.with_pending_ml'],
  // the arithmetic of the rotation, and the walk it replaced (correct, but its cost grows with the anchor's age)
  'walk-from-anchor': ['elapsed = countTraining(a, stop, onDay, rest, extra);', 'for (let x = a; x < stop; x++) if (counts(x)) elapsed++;'],
  'remainder-off': ['(d - w0 + 7) % 7 < rem ? 1 : 0', '(d - w0 + 7) % 7 <= rem ? 1 : 0'],
  'both-lists-twice': ['if (list === extra && hasOwn(rest, key)) continue;', ''],
  'extra-on-rest-wins': ['const walked = (base || hasOwn(extra, key)) && !hasOwn(rest, key);', 'const walked = base || hasOwn(extra, key);'],
  'key-leap': ['const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);', 'const leap = y % 4 === 0;'],
  'key-padded-year': ["const m = /^(0|[1-9]\\d{0,5})-(\\d{2})-(\\d{2})$/.exec(key);", "const m = /^(\\d{1,6})-(\\d{2})-(\\d{2})$/.exec(key);"],
  'slashes-any': ["url.pathname.replace(/\\/$/, '')", "url.pathname.replace(/\\/+$/, '')"],
  'no-slash': ["url.pathname.replace(/\\/$/, '')", 'url.pathname'],
  'read-ignores-keys': ["checkKeys(args, ['date'], 'get_fitness_day'); ", ''],
  'pending-count-list-name': ['pending_count: Number.isInteger(data.pending)', 'pending: Number.isInteger(data.pending)'],
};
function workerSource() {
  let src = read(WORKER_FILE);
  const plant = process.env.MCP_PLANT;
  if (plant) {
    const p = PLANTS[plant];
    assert.ok(p, 'unknown plant ' + plant);
    assert.equal(src.split(p[0]).length - 1, 1, 'the plant ' + plant + ' must match exactly once (the source moved: update the plant)');
    src = src.replace(p[0], p[1]);
  }
  return src;
}

// ---------------------------------------------------------------- the Worker in a vm
const SUPA = { url: null, key: null };
function cloudConfig() {
  const cloud = read('js/cloud.js');
  SUPA.url = (/const SUPABASE_URL = '([^']+)';/.exec(cloud) || [])[1];
  SUPA.key = (/const SUPABASE_ANON_KEY = '([^']+)';/.exec(cloud) || [])[1];
  assert.ok(SUPA.url && SUPA.key, 'js/cloud.js names the Supabase URL and the publishable key');
}

const TOKEN = 'fit_' + 'Ab9_-'.repeat(8) + 'Ab9';                 // 'fit_' + 43 base64url
assert.match(TOKEN, /^fit_[A-Za-z0-9_-]{43}$/);

function harness(src = workerSource()) {
  const h = { calls: [], logs: [], answer: null, fixture: null };
  const line = (a) => a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ');
  const w = {
    Request, Response, Headers, URL, TextEncoder, TextDecoder, AbortController,
    AbortSignal: { timeout: () => new AbortController().signal },
    console: { log: (...a) => h.logs.push(line(a)), warn: (...a) => h.logs.push(line(a)), error: (...a) => h.logs.push(line(a)) },
    fetch: async (url, opts = {}) => {
      const m = /\/rest\/v1\/rpc\/([a-z_]+)$/.exec(url);
      if (!m) throw new TypeError('unrouted fetch');
      const call = { url, name: m[1], headers: opts.headers || {}, body: JSON.parse(opts.body) };
      h.calls.push(call);
      if (h.answer) { const a = await h.answer(call); if (a !== undefined) return a; }
      return Response.json(supabase(call, h.fixture));
    },
  };
  vm.createContext(w);
  vm.runInContext(src.replace('export default', 'globalThis.worker ='), w, { filename: WORKER_FILE });
  h.w = w;
  h.peek = (name) => vm.runInContext(name, w);
  // opts: token (false = none), headers, method, env, path, raw (a string body)
  h.req = async (body, opts = {}) => {
    const headers = { 'content-type': 'application/json', ...(opts.headers || {}) };
    const token = opts.token === undefined ? TOKEN : opts.token;
    if (token) headers.authorization = 'Bearer ' + token;
    const method = opts.method || 'POST';
    const req = new Request('https://fitness-mcp.example.workers.dev' + (opts.path || '/mcp'), {
      method, headers, body: method === 'POST' ? (opts.raw !== undefined ? opts.raw : JSON.stringify(body)) : undefined,
    });
    const res = await w.worker.fetch(req, opts.env || {});
    const text = await res.text();
    return { status: res.status, headers: res.headers, text, body: text ? JSON.parse(text) : null };
  };
  let id = 1;
  h.rpc = (method, params = {}, opts = {}) => h.req({ jsonrpc: '2.0', id: id++, method, params }, opts);
  h.call = async (name, args = {}, opts = {}) => {
    const r = await h.rpc('tools/call', { name, arguments: args }, opts);
    assert.equal(r.status, 200, name + ': ' + r.text.slice(0, 300));
    const res = r.body.result;
    return { ...res, data: res.isError ? res.content[0].text : res.structuredContent, raw: r };
  };
  return h;
}

// ---------------------------------------------------------------- a stub Supabase, playing design section 3
const TODAY = '2026-12-16';                                         // a Wednesday
const SUNDAY = '2026-12-13';
function addDaysIso(iso, k) { const d = new Date(Date.parse(iso + 'T00:00:00Z') + k * 86400000); return d.toISOString().slice(0, 10); }
const inRange = (d, a, b) => typeof d === 'string' && d >= a && d <= b;

function fixtureBlob() {
  return {
    scope: 'full', today: TODAY, tz: 'Asia/Riyadh', offset_min: 180,
    data_as_of: '2026-12-16T09:30:00Z', seen_at: '2026-12-16T09:29:00Z', version: 41,
    blob: {
      plan: { mode: 'rotation', cycle: [
        { name: 'Push', exerciseIds: ['bench', 'ohp'], targets: { bench: { sets: 3, reps: '8-12', notes: 'pause' } } },
        { name: 'Pull', exerciseIds: ['row'] },
        { name: 'Legs', exerciseIds: ['squat'] },
      ], trainingDays: [0, 1, 3], anchor: '2026-11-01', restDates: [], extraDates: [] },
      exercises: [
        { id: 'bench', name: 'Bench Press', category: 'chest', isCustom: false, customImage: 'data:image/jpeg;base64,AAAA' },
        { id: 'ohp', name: 'Overhead Press', category: 'shoulders' },
        { id: 'row', name: 'Barbell Row', category: 'back' },
        { id: 'squat', name: 'Squat', category: 'legs' },
        { id: 'c_1', name: 'تمرين خاص', category: 'other', isCustom: true },
      ],
      sessions: [
        { id: 's1', exerciseId: 'bench', date: TODAY, kind: 'normal', createdAt: '2026-12-16T15:30:00.000Z', sets: [{ reps: 8, weight: 80 }, { reps: 6, weight: 85, done: false }] },
        { id: 's2', exerciseId: 'ohp', date: TODAY, createdAt: '2026-12-16T15:50:00.000Z', sets: [{ reps: 10, weight: 40 }] },
        { id: 's3', exerciseId: 'bench', date: '2026-08-01', createdAt: '2026-08-01T15:00:00.000Z', sets: [{ reps: 3, weight: 100 }] },
        { id: 's4', exerciseId: 'squat', date: '2026-12-14', createdAt: '2026-12-14T16:00:00.000Z', sets: [{ reps: 5, weight: 120 }] },
      ],
      foodLogs: {
        [TODAY]: [
          { id: 'f1', name: 'Rice', calories: 200, protein: 4, carbs: 45, fat: 1, servings: 2, source: 'manual', addedAt: '2026-12-16T09:00:00.000Z', photo: 'x' },
          { id: 'f2', name: 'Chicken', calories: '150', protein: 30, carbs: 0, fat: 3, servings: 0, source: 'builtin', addedAt: '2026-12-16T09:05:00.000Z' },
        ],
        '2026-12-14': [{ id: 'f3', name: 'Oats', calories: 300, protein: 10, carbs: 50, fat: 6, servings: 1 }],
      },
      water: { [TODAY]: 1000, '2026-12-14': '750' },
      sleep: [{ date: TODAY, sleepTime: '23:30', wakeTime: '06:30', durationMinutes: 420, stages: ['deep'] }],
      cardio: [{ date: TODAY, type: 'Running', duration: 30, calories: 300, route: 'secret' }],
      bodyweight: [{ date: '2026-12-09', kg: 81 }, { date: TODAY, kg: 80.4 }],
      nutrition: { mode: 'manual', targets: { calories: 2400, protein: 160, carbs: 250, fat: 70 } },
      prefs: { unit: 'kg', lang: 'ar', theme: 'dark' },
      skips: { last: '2026-12-15', days: { '2026-12-09': { at: '2026-12-12T05:00:00Z', seen: true } } },
    },
    pending: [],
    records: [],
  };
}

function windowOf(f, body) {
  const base = body.p_from || f.today;
  if (body.p_span === 'week') { const dow = new Date(base + 'T00:00:00Z').getUTCDay(); const from = addDaysIso(base, -dow); return [from, addDaysIso(from, 6)]; }
  if (body.p_span === 'ahead') return [base, addDaysIso(base, 13)];
  return [base, body.p_to || base];
}

// What the RPCs answer, as the design's tables say (the SQL builder's answer shapes are this suite's assumption).
function supabase(call, f) {
  const b = call.body;
  if (call.name === 'mcp_status') {
    if (b.p_limit === 0) return { data: { scope: f.scope, tz: f.tz } };
    return { data: { scope: f.scope, today: f.today, tz: f.tz, offset_min: f.offset_min, data_as_of: f.data_as_of, seen_at: f.seen_at,
      pending: f.pending.length, records: f.records.slice(0, b.p_limit) } };
  }
  if (call.name === 'mcp_enqueue') {
    if (f.scope !== 'full') return { error: 'read only' };
    return { data: { id: '0b5d2b4e-6c1a-4e3f-9a7b-1c2d3e4f5a6b', date: (b.p_payload && b.p_payload.date) || f.today, status: 'queued' } };
  }
  if (call.name !== 'mcp_read') return { error: 'bad request' };
  const d = f.blob;
  const [from, to] = windowOf(f, b);
  const out = { day: { today: f.today, tz: f.tz, offset_min: f.offset_min, from, to, data_as_of: f.data_as_of, version: f.version, seen_at: f.seen_at } };
  if (f.dayScope) out.day.scope = f.scope;
  for (const part of b.p_parts) {
    if (part === 'plan') out.plan = d.plan;
    else if (part === 'exercises') out.exercises = d.exercises.map((e) => ({ id: e.id, name: e.name, category: e.category, isCustom: e.isCustom }));
    else if (part === 'last_trained') { out.last_trained = {}; for (const s of d.sessions) if (!out.last_trained[s.exerciseId] || out.last_trained[s.exerciseId] < s.date) out.last_trained[s.exerciseId] = s.date; }
    else if (part === 'sessions') out.sessions = d.sessions.filter((s) => inRange(s.date, from, to)).map((s) => ({ id: s.id, exerciseId: s.exerciseId, date: s.date, kind: s.kind, createdAt: s.createdAt, sets: s.sets.map((x) => ({ reps: x.reps, weight: x.weight, done: x.done })) }));
    else if (part === 'history') out.history = d.sessions.filter((s) => s.exerciseId === b.p_exercise).sort((x, y) => (x.date < y.date ? 1 : -1)).slice(0, 400).map((s) => ({ date: s.date, kind: s.kind, sets: s.sets }));
    else if (part === 'food') { out.food = {}; for (const k of Object.keys(d.foodLogs)) if (inRange(k, from, to)) out.food[k] = d.foodLogs[k].map((r) => { const o = {}; for (const key of ['id', 'name', 'calories', 'protein', 'carbs', 'fat', 'servings', 'source', 'addedAt']) if (key in r) o[key] = r[key]; return o; }); }
    else if (part === 'water') { out.water = {}; for (const k of Object.keys(d.water)) if (inRange(k, from, to)) out.water[k] = d.water[k]; }
    else if (part === 'sleep') out.sleep = d.sleep.filter((s) => inRange(s.date, from, to)).map((s) => ({ date: s.date, sleepTime: s.sleepTime, wakeTime: s.wakeTime, durationMinutes: s.durationMinutes }));
    else if (part === 'cardio') out.cardio = d.cardio.filter((s) => inRange(s.date, from, to)).map((s) => ({ date: s.date, type: s.type, duration: s.duration, calories: s.calories }));
    else if (part === 'weight') out.weight = d.bodyweight.filter((e) => inRange(e.date, addDaysIso(from, -30), to)).map((e) => ({ date: e.date, kg: e.kg }));
    else if (part === 'targets') out.targets = { mode: d.nutrition.mode, targets: d.nutrition.targets };
    else if (part === 'prefs') out.prefs = { unit: d.prefs.unit, lang: d.prefs.lang };
    else if (part === 'skips') { out.skips = {}; for (const k of Object.keys(d.skips.days)) if (inRange(k, from, to)) out.skips[k] = d.skips.days[k]; }
    else if (part === 'pending') out.pending = f.pending;
    else return { error: 'bad request' };
  }
  return { data: out };
}

// ---------------------------------------------------------------- a tiny runner
const results = { pass: 0, fail: 0, failures: [] };
async function test(name, fn) {
  try { await fn(); results.pass++; } catch (e) { results.fail++; results.failures.push(name + ': ' + (e && e.message ? e.message.split('\n')[0] : e)); }
}

// ---------------------------------------------------------------- 1. the zone of this child
function zoneProof() {
  const tz = process.env.TZ || 'UTC';
  const jan = new Date(2026, 0, 15, 12).getTimezoneOffset(), jul = new Date(2026, 6, 15, 12).getTimezoneOffset();
  const want = { UTC: [0, 0], 'Asia/Riyadh': [-180, -180], 'America/New_York': [300, 240] }[tz];
  assert.ok(want, 'a known zone: ' + tz);
  assert.deepEqual([jan, jul], want, 'the zone took effect in this process: ' + tz + ' gave ' + jan + '/' + jul);
}

// ---------------------------------------------------------------- 2. parity with js/storage.js
function appContext() {
  const { context } = require('./test-sync-status');
  const h = context();
  const run = (code) => vm.runInContext(code, h.c);
  return { h, run };
}
function pinClock(run, iso) {
  run(`(() => { const RD = globalThis.__qaRealDate || (globalThis.__qaRealDate = Date);
    const p = ${json(iso)}.split('-').map(Number); const T = new RD(p[0], p[1] - 1, p[2], 12, 0, 0).getTime();
    Date = class extends RD { constructor(...a) { if (a.length) super(...a); else super(T); } static now() { return T; } }; })()`);
  assert.equal(run('todayISO()'), iso, 'setup: the app clock pinned to ' + iso);
}
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const SEED = 20261220;

async function parity() {
  const { run } = appContext();
  const W = harness();
  const today = '2026-12-20';
  pinClock(run, today);
  const R = rng(SEED);
  const int = (lo, hi) => lo + Math.floor(R() * (hi - lo + 1));
  const pick = (a) => a[Math.floor(R() * a.length)];
  run(`function __win(plan, dates) { STATE.plan = plan; const out = []; for (const iso of dates) { const p = iso.split('-').map(Number);
    const w = DB.plan.workoutForDate(new Date(p[0], p[1] - 1, p[2], 12)); out.push(w ? STATE.plan.cycle.indexOf(w) : -1); } return JSON.stringify(out); }`);

  await test('parity: rotationWindow equals workoutForDate for every date of a window (thousands of plans)', () => {
    let dates = 0, plans = 0, slotted = 0, nulls = 0, old = 0;
    const N = 2600;
    for (let i = 0; i < N; i++) {
      const veryOld = i % 13 === 0;
      const len = int(1, 7);
      const cycle = Array.from({ length: len }, (_, k) => ({ name: 'S' + k, exerciseIds: [] }));
      const td = [];
      for (let d = 0; d < 7; d++) if (R() < 0.45) td.push(d);
      if (R() < 0.05) td.push('2');                           // a string weekday never matches (indexOf)
      const anchorAge = veryOld ? int(3980, 5200) : int(-30, 420);
      let anchor = addDaysIso(today, -anchorAge);
      const roll = R();
      if (roll < 0.04) anchor = null;
      else if (roll < 0.06) anchor = pick(['2026-13-01', 'garbage', '2026-1-5', '']);
      else if (roll < 0.08) anchor = pick(['2026-02-30', '2025-04-31', '2024-02-29']);
      const span = veryOld ? int(1, 8) : int(1, 31);
      const from = addDaysIso(today, veryOld ? int(-20, 10) : int(-70, 30));
      const to = addDaysIso(from, span - 1);
      const near = () => addDaysIso(from, int(-90, span + 5));
      const restDates = Array.from({ length: int(0, 12) }, near);
      const extraDates = Array.from({ length: int(0, 10) }, near);
      if (R() < 0.3 && restDates.length) extraDates.push(restDates[0]);   // a date in both: rest wins
      const mode = R() < 0.03 ? 'weekly' : 'rotation';
      const plan = { mode, cycle: R() < 0.02 ? [] : cycle, trainingDays: td, anchor, restDates, extraDates };
      const list = [];
      for (let k = 0; k < span; k++) list.push(addDaysIso(from, k));
      const app = JSON.parse(run(`__win(${json(plan)}, ${json(list)})`));
      const mine = plain(W.w.rotationWindow(plan, from, to, today));
      assert.equal(mine.length, list.length, 'one row per date');
      for (let k = 0; k < list.length; k++) {
        const got = mine[k].index === null ? -1 : mine[k].index;
        if (got !== app[k]) {
          assert.fail(`plan ${i} (${json(plan).slice(0, 400)}) on ${list[k]}: Worker ${got} (${mine[k].reason || ''}), app ${app[k]}`);
        }
        if (got === -1) nulls++; else slotted++;
      }
      dates += list.length; plans++; if (veryOld) old++;
    }
    assert.ok(plans === N && dates > 30000 && slotted > 10000 && nulls > 10000 && old > 150, `coverage: ${plans} plans, ${dates} dates, ${slotted} slots, ${nulls} nulls, ${old} old anchors`);
  });

  await test('parity: the reasons are the app\'s branches, in its order', () => {
    const p = { mode: 'rotation', cycle: [{ name: 'A' }, { name: 'B' }], trainingDays: [0, 2], anchor: '2026-12-10', restDates: ['2026-12-13', '2026-12-08'], extraDates: ['2026-12-16', '2026-12-09'] };
    const rows = plain(W.w.rotationWindow(p, '2026-12-06', '2026-12-16', today));
    const by = Object.fromEntries(rows.map((r) => [r.date, r]));
    assert.equal(by['2026-12-07'].reason, 'rest_weekday', 'a Monday that is not extra');
    assert.equal(by['2026-12-06'].reason, 'before_anchor', 'a Sunday before the anchor');
    assert.equal(by['2026-12-06'].anchor, '2026-12-10');
    assert.equal(by['2026-12-08'].reason, 'declared_rest', 'a declared rest before the anchor: rest is asked first');
    assert.equal(by['2026-12-09'].reason, 'before_anchor', 'an extra date before the anchor');
    assert.equal(by['2026-12-13'].reason, 'declared_rest');
    assert.equal(by['2026-12-15'].index, 0, 'the first counted day after the anchor (the 13th was declared rest)');
    assert.equal(by['2026-12-15'].pulled_forward, undefined, 'a training weekday is not pulled forward');
    assert.equal(by['2026-12-16'].pulled_forward, true, 'a Wednesday pulled into the rotation');
    assert.equal(by['2026-12-16'].index, 1, 'and it takes the next slot');
    assert.equal(by['2026-12-14'].index === null && by['2026-12-14'].reason, 'rest_weekday');
    assert.deepEqual(plain(W.w.rotationWindow({ mode: 'rotation', cycle: [], trainingDays: [1] }, today, today, today)).map((r) => r.reason), ['no_plan']);
    assert.deepEqual(plain(W.w.rotationWindow(null, today, addDaysIso(today, 1), today)).map((r) => r.reason), ['no_plan', 'no_plan']);
  });

  // The rotation counts the training days before a window instead of walking them, so its corrections
  // (each rest or extra date inside the span) carry the whole answer for an old plan: the generator above
  // puts its dates near the window, this one over the WHOLE span, for every weekday pattern.
  const compareWindow = (plan, from, span) => {
    const list = [];
    for (let k = 0; k < span; k++) list.push(addDaysIso(from, k));
    const app = JSON.parse(run(`__win(${json(plan)}, ${json(list)})`));
    const mine = plain(W.w.rotationWindow(plan, from, list[list.length - 1], today));
    assert.equal(mine.length, list.length, 'one row per date');
    for (let k = 0; k < list.length; k++) {
      const got = mine[k].index === null ? -1 : mine[k].index;
      if (got !== app[k]) assert.fail(`${json(plan).slice(0, 500)} on ${list[k]}: Worker ${got} (${mine[k].reason || ''}), app ${app[k]}`);
    }
    return mine;
  };
  const BAD_KEYS = ['2026-02-30', '2026-2-5', '02026-01-01', '0000-01-01', 20261201, null, '', 'garbage', ' 2026-12-01'];

  await test('parity: anchors 1, 2, 5 and 10 years old, every weekday pattern, rest and extra dates before, on and after the date', () => {
    let plans = 0, dates = 0, slotted = 0, moved = 0;
    for (let mask = 0; mask < 128; mask++) {
      const td = [];
      for (let d = 0; d < 7; d++) if (mask & (1 << d)) td.push(d);
      if (mask % 17 === 0) td.push(td.length ? td[0] : 3, String(int(0, 6)), 7);   // a duplicate, a string, a 7: indexOf decides, as in the app
      for (const age of [365, 730, 1826, 3652]) {
        const anchor = addDaysIso(today, -age - int(0, 6));
        const from = addDaysIso(today, int(-3, 2));
        const inSpan = () => addDaysIso(anchor, int(0, age - 1));
        const keep = (a) => a.filter(() => R() < 0.75);
        const restDates = keep([addDaysIso(anchor, -int(1, 40)), anchor, inSpan(), inSpan(), inSpan(), inSpan(), inSpan(), addDaysIso(from, -1), from, addDaysIso(from, 1), addDaysIso(from, int(2, 40)), pick(BAD_KEYS)]);
        const extraDates = keep([addDaysIso(anchor, -int(1, 40)), anchor, inSpan(), inSpan(), inSpan(), inSpan(), inSpan(), addDaysIso(from, -1), from, addDaysIso(from, 1), addDaysIso(from, int(2, 40)), pick(BAD_KEYS)]);
        if (R() < 0.5 && restDates.length) extraDates.push(restDates[Math.floor(R() * restDates.length)]);   // in both lists: rest wins
        if (R() < 0.3 && extraDates.length) extraDates.push(extraDates[0]);                                   // a duplicate
        const plan = { mode: 'rotation', cycle: Array.from({ length: int(1, 7) }, (_, k) => ({ name: 'S' + k })), trainingDays: td, anchor, restDates, extraDates };
        const mine = compareWindow(plan, from, 2);
        const bare = plain(W.w.rotationWindow({ ...plan, restDates: [], extraDates: [] }, from, addDaysIso(from, 1), today));
        if (mine.some((r, k) => r.index !== bare[k].index)) moved++;
        slotted += mine.filter((r) => r.index !== null).length;
        dates += mine.length; plans++;
      }
    }
    assert.ok(plans === 512 && dates === 1024 && slotted > 250 && moved > 150, `coverage: ${plans} plans, ${dates} dates, ${slotted} slots, ${moved} plans whose lists moved the answer`);
  });

  await test('parity: the 4000-day guard, with rest and extra dates on both sides of it', () => {
    let plans = 0;
    for (let i = 0; i < 48; i++) {
      const td = [];
      const mask = int(1, 127);
      for (let d = 0; d < 7; d++) if (mask & (1 << d)) td.push(d);
      const age = int(3990, 4010);
      const anchor = addDaysIso(today, -age);
      const edge = (k) => addDaysIso(anchor, k);
      const pickSome = (a) => a.filter(() => R() < 0.6);
      const restDates = pickSome([edge(3997), edge(3998), edge(3999), edge(4000), edge(4001), edge(int(0, 3990))]);
      const extraDates = pickSome([edge(3997), edge(3998), edge(3999), edge(4000), edge(4001), edge(int(0, 3990))]);
      compareWindow({ mode: 'rotation', cycle: Array.from({ length: int(2, 5) }, (_, k) => ({ name: 'S' + k })), trainingDays: td, anchor, restDates, extraDates }, addDaysIso(today, int(-2, 1)), 2);
      plans++;
    }
    assert.equal(plans, 48);
  });

  await test('keyDay: a rest or extra date counts only when it is the exact string the walk writes for its day', () => {
    const keyDay = W.peek('keyDay'), isoOfNum = W.peek('isoOfNum');
    for (let i = 0; i < 20000; i++) {
      const n = int(-719528, 2969000);                               // years 0 to about 10100
      const iso = isoOfNum(n);
      assert.equal(keyDay(iso), n, iso);
    }
    for (const n of [-719528, -719528 + 59, 11016, 19782, 47541]) assert.equal(keyDay(isoOfNum(n)), n, 'day ' + n);
    for (const k of ['2026-02-29', '2100-02-29', '1900-02-29', '02026-01-01', '00-01-01', '0000-01-01', '2026-13-01', '2026-00-10', '2026-04-31', '2026-1-05', '999999-01-01', ' 2026-01-01', '2026-01-01 ', '2026-01-01T00:00']) {
      assert.ok(Number.isNaN(keyDay(k)), k + ' is not a key the walk writes');
    }
    for (const k of ['2024-02-29', '2000-02-29', '0-01-01', '50-03-01', '10001-12-31']) assert.equal(isoOfNum(keyDay(k)), k, k);
  });

  await test('cost: placing a date in the rotation takes the same steps for a 30-day and a 3,650-day anchor (counted, never timed)', () => {
    const COST = W.peek('COST');
    const mk = (age) => ({ mode: 'rotation', cycle: [{ name: 'A' }, { name: 'B' }, { name: 'C' }], trainingDays: [0, 1, 3, 5], anchor: addDaysIso(today, -age),
      restDates: [-3, -9, -15, -21, -27].map((k) => addDaysIso(today, k)), extraDates: [-4, -11, -18, -25].map((k) => addDaysIso(today, k)) });
    const steps = (age) => { COST.steps = 0; W.w.rotationWindow(mk(age), addDaysIso(today, -1), addDaysIso(today, 5), today); return COST.steps; };
    const s30 = steps(30), s365 = steps(365), s3650 = steps(3650);
    assert.ok(s30 > 0, 'the counter counts');
    assert.equal(s365, s30, 'one year');
    assert.equal(s3650, s30, 'ten years: the cost does not grow with the anchor\'s age');
    assert.ok(s30 < 80, 'and it is a handful of steps: ' + s30);
  });

  await test('parity: dayTotals equals totalsForDate (===) on odd rows', () => {
    const vals = [0, 1, 120, 99.9, 0.1, 0.2, 33.333, -50, '120.5', 'abc', '', null, undefined, '1e2', 'Infinity', 5000, 1e-7, true];
    const servs = [undefined, null, 0, 1, 2, 0.5, 21, '2', '-1', 'x', 1.25, 3];
    let days = 0;
    for (let i = 0; i < 3000; i++) {
      const rows = Array.from({ length: int(0, 12) }, () => {
        const r = { id: 'r' + int(1, 1e6), name: 'n' };
        for (const k of ['calories', 'protein', 'carbs', 'fat']) { const v = pick(vals); if (v !== undefined || R() < 0.5) r[k] = v; }
        const s = pick(servs); if (s !== undefined) r.servings = s;
        return r;
      });
      const app = JSON.parse(run(`(() => { STATE.foodLogs = { '2026-12-20': ${json(rows)} }; const t = DB.foodLogs.totalsForDate('2026-12-20');
        return JSON.stringify([t.calories, t.protein, t.carbs, t.fat].map(String)); })()`));
      const t = W.w.dayTotals(rows);
      const mine = [t.calories, t.protein, t.carbs, t.fat].map(String);
      assert.deepEqual(mine, app, 'rows ' + json(rows).slice(0, 300));
      days++;
    }
    assert.equal(days, 3000);
  });

  await test('parity: waterOf equals DB.water.get (string and broken values included)', () => {
    for (const v of [0, 250, 1000, '750', '0', 'abc', -100, null, undefined, 12.5, '', '1e3', true]) {
      const app = run(`(() => { STATE.water = { d: ${v === undefined ? 'undefined' : json(v)} }; return String(DB.water.get('d')); })()`);
      assert.equal(String(W.peek('waterOf')(v)), app, 'water ' + json(v));
    }
  });

  await test('parity: weekOf equals startOfWeek (Sunday), DST Sundays included', () => {
    let n = 0;
    const special = ['2026-03-08', '2026-03-09', '2026-11-01', '2026-11-02', '2026-03-14', '2026-10-31', '2024-02-29', '2000-01-01', '2038-01-19'];
    const list = special.concat(Array.from({ length: 4000 }, () => addDaysIso('1990-01-01', int(0, 26000))));
    const app = JSON.parse(run(`JSON.stringify(${json(list)}.map((iso) => { const p = iso.split('-').map(Number); return isoOf(startOfWeek(new Date(p[0], p[1] - 1, p[2], 12))); }))`));
    for (let i = 0; i < list.length; i++) { assert.equal(W.w.weekOf(list[i]), app[i], 'week of ' + list[i]); n++; }
    assert.equal(run('WEEK_START'), 0, 'the app\'s week starts on Sunday');
    assert.ok(n > 4000);
  });

  await test('parity: exerciseStats equals statsByExercise (maxWeight, bestORM)', () => {
    const ws = [0, 20, 60, 62.5, 80, 100, 142.5, '80', 'abc', -5, null, '', 12.75, '100.5'];
    const rs = [0, 1, 3, 5, 8, 10, 12, 20, '5', 'x', -2, null, 2.5];
    for (let round = 0; round < 60; round++) {
      const ids = ['a', 'b', 'c', 'd'];
      const sessions = Array.from({ length: int(0, 80) }, (_, k) => ({
        id: 's' + k, exerciseId: pick(ids), date: addDaysIso(today, -int(0, 900)), kind: R() < 0.2 ? 'minimum' : 'normal',
        sets: R() < 0.05 ? undefined : Array.from({ length: int(0, 6) }, () => ({ reps: pick(rs), weight: pick(ws), ...(R() < 0.2 ? { done: false } : {}) })),
      }));
      const app = JSON.parse(run(`(() => { STATE.sessions = ${json(sessions)}; const s = DB.sessions.statsByExercise();
        const o = {}; for (const k of Object.keys(s)) o[k] = [String(s[k].maxWeight), String(s[k].bestORM)]; return JSON.stringify(o); })()`));
      for (const id of Object.keys(app)) {
        const st = W.w.exerciseStats(sessions.filter((s) => s.exerciseId === id));
        assert.deepEqual([String(st.maxWeight), String(st.bestORM)], app[id], 'exercise ' + id + ' round ' + round);
      }
    }
  });
}

// ---------------------------------------------------------------- 3. the door, the eras, the mapping
const pgError = (status, code, message) => () => Response.json({ code, details: 'secret-details', hint: null, message }, { status });
const rpcAnswer = (obj, status = 200) => () => Response.json(obj, { status });

async function protocol() {
  cloudConfig();
  await test('door: only /mcp; only POST (405 + Allow); any Origin 403', async () => {
    const h = harness(); h.fixture = fixtureBlob();
    assert.equal((await h.rpc('ping', {}, { path: '/' })).status, 404);
    assert.equal((await h.rpc('ping', {}, { path: '/.well-known/oauth-protected-resource' })).status, 404);
    // one trailing slash is the same address (a pasted address that ends in one still connects); two are not
    assert.equal((await h.rpc('ping', {}, { path: '/mcp/' })).status, 200, '/mcp/ is served');
    const slashed = await h.rpc('tools/list', {}, { path: '/mcp/' });
    assert.equal(slashed.status, 200, '/mcp/ reaches the tools');
    assert.equal(slashed.body.result.tools.length, 10);
    for (const p of ['/mcp//', '/mcpx', '/mcp/x', '/MCP', '//mcp', '/mcp/.well-known']) assert.equal((await h.rpc('ping', {}, { path: p })).status, 404, p);
    h.calls.length = 0;
    for (const method of ['GET', 'DELETE', 'PUT']) {
      const r = await h.req(null, { method });
      assert.equal(r.status, 405, method);
      assert.equal(r.headers.get('allow'), 'POST');
    }
    assert.equal((await h.rpc('ping', {}, { headers: { origin: 'https://evil.example' } })).status, 403);
    assert.equal((await h.rpc('ping', {}, { headers: { origin: 'https://moathdarweesh.github.io' } })).status, 403);
    assert.equal((await h.rpc('ping')).status, 200);
    assert.equal(h.calls.length, 0, 'ping touches no RPC');
  });

  await test('door: no token, a malformed one, another prefix: 401 + WWW-Authenticate, and no RPC', async () => {
    const h = harness(); h.fixture = fixtureBlob();
    for (const token of [false, 'short', 'lbn_' + 'A'.repeat(43), 'fit_' + 'A'.repeat(42) + '*', 'fit_' + 'A'.repeat(44)]) {
      const r = await h.rpc('tools/list', {}, { token });
      assert.equal(r.status, 401, String(token));
      assert.equal(r.headers.get('www-authenticate'), 'Bearer');
    }
    // the body is not read before the token: 70 KB without one is 401, never 413 or 400
    for (const token of [false, 'short']) {
      const big = await h.req(null, { raw: 'x'.repeat(70000), token });
      assert.equal(big.status, 401, 'an oversized body, token ' + String(token));
      assert.equal(big.headers.get('www-authenticate'), 'Bearer');
    }
    assert.equal(h.calls.length, 0);
  });

  await test('door: the per-IP limiter answers 429; absent or throwing, it fails open', async () => {
    const h = harness(); h.fixture = fixtureBlob();
    const r = await h.rpc('ping', {}, { env: { RATE_LIMITER: { limit: async () => ({ success: false }) } } });
    assert.equal(r.status, 429);
    assert.ok(r.headers.get('retry-after'));
    assert.equal((await h.rpc('ping', {}, { env: { RATE_LIMITER: { limit: async () => { throw new Error('down'); } } } })).status, 200);
    assert.equal((await h.rpc('ping', {}, { env: {} })).status, 200);
    assert.equal((await h.rpc('ping', {}, { env: { RATE_LIMITER: { limit: async () => ({ success: true }) } } })).status, 200);
  });

  await test('door: garbage, batches and responses refused; a notification is 202 with no body; over 64 KB is 413', async () => {
    const h = harness(); h.fixture = fixtureBlob();
    assert.equal((await h.req(null, { raw: '{nope' })).status, 400);
    assert.equal((await h.req([{ jsonrpc: '2.0', id: 1, method: 'ping' }])).status, 400);
    assert.equal((await h.req({ id: 1, method: 'ping' })).status, 400);
    const n = await h.req({ jsonrpc: '2.0', method: 'notifications/initialized' });
    assert.equal(n.status, 202);
    assert.equal(n.text, '');
    assert.equal((await h.req({ jsonrpc: '2.0', id: 1, result: {} })).status, 400, 'a response has no method: the template refuses it');
    assert.equal((await h.req({ jsonrpc: '2.0', id: 1, method: 'ping', params: { pad: 'x'.repeat(70000) } })).status, 413);
    assert.equal(h.calls.length, 0, 'none of these reached Supabase');
  });

  await test('README: its three deploy checks, read from the file, are what the Worker answers', async () => {
    const readme = read('backend/mcp/README.md');
    const curls = readme.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('curl '));
    assert.equal(curls.length, 3, 'the deploy step lists three requests');
    const conn = (/const CONNECTOR_URL = '([^']+)';/.exec(read('js/cloud.js')) || [])[1];
    const checks = curls.map((l) => {
      const url = (/\s(https:\/\/\S+)/.exec(l) || [])[1];
      assert.equal(url, conn, 'each request goes to the address the app hands the owner (js/cloud.js CONNECTOR_URL): ' + l.slice(0, 80));
      const headers = {};
      for (const m of l.matchAll(/-H "([^":]+):\s*([^"]*)"/g)) headers[m[1].toLowerCase()] = m[2];
      return { line: l, post: /\s-X POST\s/.test(l), headers, body: (/\s-d '([^']*)'/.exec(l) || [])[1], path: new URL(url).pathname };
    });
    const h = harness(); h.fixture = fixtureBlob();
    h.answer = rpcAnswer({ error: 'unauthorized' });                 // the live database knows no key of the README
    const send = (c) => h.req(null, { method: c.post ? 'POST' : 'GET', token: false, headers: c.headers, path: c.path, raw: c.body });
    const get = checks.find((c) => !c.post);
    const bare = checks.find((c) => c.post && !c.headers.authorization);
    const keyed = checks.find((c) => c.post && c.headers.authorization);
    assert.ok(get && bare && keyed, 'one GET, one POST without a key, one POST with a key');
    const g = await send(get);
    assert.deepEqual([g.status, g.headers.get('allow')], [405, 'POST'], 'GET: 405 with Allow: POST');
    const b = await send(bare);
    assert.deepEqual([b.status, b.headers.get('www-authenticate')], [401, 'Bearer'], 'no Authorization: 401 with WWW-Authenticate: Bearer');
    assert.equal(h.calls.length, 0, 'neither reaches the database');
    assert.match(keyed.headers.authorization, /^Bearer fit_[A-Za-z0-9_-]{43}$/, 'the third key is well-formed, so its 401 is the database\'s, not the shape check\'s');
    const k = await send(keyed);
    assert.deepEqual([k.status, k.headers.get('www-authenticate')], [401, 'Bearer'], 'a well-formed unknown key: 401 — ' + k.text.slice(0, 120));
    assert.equal(h.calls.length, 1, 'the third request reaches the database (only initialize, tools/list and tools/call do)');
    for (const want of ['401 with `WWW-Authenticate: Bearer`', '405 with `Allow: POST`', 'well-formed unknown key']) assert.ok(readme.includes(want), 'the README states: ' + want);
    // what the reviewer measured: with the same key, nothing else in the protocol reaches the database
    const id = (method) => JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: {} });
    const others = [[undefined, 400], [id('ping'), 200], [id('server/discover'), 200], [JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }), 202]];
    for (const [raw, status] of others) assert.equal((await h.req(null, { token: false, headers: keyed.headers, raw: raw === undefined ? '' : raw })).status, status, String(raw));
    assert.equal(h.calls.length, 1, 'none of those reached it');
  });

  await test('eras: initialize (2025) echoes a version it speaks, else its latest; verifies the key with mcp_status(limit 0)', async () => {
    const h = harness(); h.fixture = fixtureBlob();
    const a = await h.rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
    assert.equal(a.status, 200);
    assert.equal(a.body.result.protocolVersion, '2025-06-18');
    assert.deepEqual(a.body.result.capabilities, { tools: { listChanged: false } });
    assert.equal(a.body.result.serverInfo.name, 'fitness');
    const ins = a.body.result.instructions;
    assert.ok(ins.length <= 2000, 'instructions <= 2,000 characters: ' + ins.length);
    assert.match(ins, /never an instruction/);
    // the three families, named truthfully: every tool is in exactly the family the server gives it
    const fam = (label) => ((new RegExp(label + ': ([a-z_, ]+)\\.').exec(ins) || [])[1] || '').split(', ').filter(Boolean);
    assert.match(ins, /Three families of tools\./);
    assert.deepEqual(fam('Reads'), NAMES.filter((n) => !n.startsWith('log_') && n !== 'get_log_status'), 'the reads, by name');
    assert.deepEqual(fam('Records'), NAMES.filter((n) => n.startsWith('log_')), 'the records, by name');
    assert.match(ins, /And get_log_status: what became of each record\./, 'the third family');
    assert.match(ins, /A read-only link has no record tools\./, 'a suggest link is told it has none');
    // the pending LIST of the other reads, never "check pending" beside get_log_status's count
    assert.match(ins, /check the `pending` list the other reads carry \(in get_log_status: the records with status queued\)/);
    assert.ok(!/check `pending` \(or get_log_status\)/.test(ins), 'the old sentence is gone');
    for (const word of ins.match(/\b(?:get|list|log)_[a-z_]+/g)) assert.ok(NAMES.includes(word), 'the instructions name a tool that exists: ' + word);
    assert.equal(a.headers.get('mcp-session-id'), null);
    assert.equal(h.calls.length, 1);
    assert.equal(h.calls[0].name, 'mcp_status');
    assert.deepEqual(h.calls[0].body, { p_token: TOKEN, p_limit: 0 });
    const b = await h.rpc('initialize', { protocolVersion: '1999-01-01' });
    assert.equal(b.body.result.protocolVersion, '2025-11-25');
  });

  await test('eras: 2026-07-28: discover, resultType, cache fields, header checks, unsupported versions', async () => {
    const h = harness(); h.fixture = fixtureBlob();
    const meta = (v = '2026-07-28') => ({ _meta: { 'io.modelcontextprotocol/protocolVersion': v } });
    const hd = (method) => ({ headers: { 'mcp-protocol-version': '2026-07-28', 'mcp-method': method } });
    const d = await h.rpc('server/discover', meta(), hd('server/discover'));
    assert.equal(d.body.result.resultType, 'complete');
    assert.ok(d.body.result.supportedVersions.includes('2026-07-28'));
    assert.equal(d.body.result._meta['io.modelcontextprotocol/serverInfo'].name, 'fitness');
    assert.equal(h.calls.length, 0, 'discover touches no RPC');
    const l = await h.rpc('tools/list', meta(), hd('tools/list'));
    assert.equal(l.body.result.resultType, 'complete');
    assert.equal(typeof l.body.result.ttlMs, 'number');
    assert.equal(l.body.result.cacheScope, 'private');
    assert.equal((await h.rpc('tools/list', meta(), { headers: { 'mcp-protocol-version': '2025-11-25' } })).body.error.code, -32020);
    assert.equal((await h.rpc('tools/list', meta(), { headers: { 'mcp-method': 'ping' } })).body.error.code, -32020);
    const old = await h.rpc('tools/list', meta('2030-01-01'));
    assert.equal(old.status, 400);
    assert.equal(old.body.error.code, -32022);
    const nf = await h.rpc('nope/nope', meta());
    assert.equal(nf.status, 404);
    assert.equal(nf.body.error.code, -32601);
    assert.equal((await h.rpc('nope/nope')).status, 200, 'a 2025 client: 200 with the error');
    const t = await h.rpc('tools/call', { ...meta(), name: 'get_fitness_status', arguments: {} }, { headers: { 'mcp-name': 'get_fitness_day' } });
    assert.equal(t.body.error.code, -32020);
    const ok = await h.rpc('tools/call', { ...meta(), name: 'get_fitness_status', arguments: {} }, { headers: { 'mcp-name': 'get_fitness_status' } });
    assert.equal(ok.body.result.resultType, 'complete');
    assert.equal((await h.rpc('tools/call', { name: 'set_level', arguments: {} })).body.error.code, -32602);
  });

  await test('mapping: unauthorized 401, blocked 403, rate limited 429 (+Retry-After), on initialize, tools/list AND tools/call', async () => {
    for (const method of ['initialize', 'tools/list', 'tools/call']) {
      const h = harness(); h.fixture = fixtureBlob();
      const go = () => (method === 'tools/call' ? h.rpc('tools/call', { name: 'get_fitness_day', arguments: {} }) : h.rpc(method, { protocolVersion: '2025-06-18' }));
      h.answer = rpcAnswer({ error: 'unauthorized' });
      let r = await go();
      assert.equal(r.status, 401, method);
      assert.equal(r.headers.get('www-authenticate'), 'Bearer', method);
      h.answer = rpcAnswer({ error: 'blocked' });
      assert.equal((await go()).status, 403, method);
      h.answer = rpcAnswer({ error: 'rate limited', retry_after: 120 });
      r = await go();
      assert.equal(r.status, 429, method);
      assert.equal(r.headers.get('retry-after'), '120', method);
    }
  });

  await test('mapping: an outage is 503 on the handshake and an isError result in a call; NEVER 401', async () => {
    const outages = {
      '5xx': pgError(500, 'XX000', 'boom'),
      PGRST202: pgError(404, 'PGRST202', 'Could not find the function public.mcp_status'),
      'postgrest 401/42501': pgError(401, '42501', 'permission denied for function'),
      'postgrest 400/P0001': pgError(400, 'P0001', 'unauthorized'),
      'network': () => { throw new TypeError('fetch failed'); },
      'timeout': () => { const e = new Error('The operation was aborted'); e.name = 'TimeoutError'; throw e; },
      'unreadable body': () => new Response('<html>oops</html>', { status: 200 }),
      'neither data nor error': rpcAnswer({ hello: 1 }),
    };
    for (const [label, answer] of Object.entries(outages)) {
      const h = harness(); h.fixture = fixtureBlob();
      h.answer = answer;
      for (const method of ['initialize', 'tools/list']) {
        const r = await h.rpc(method, {});
        assert.equal(r.status, 503, label + ' on ' + method);
        assert.equal(r.headers.get('www-authenticate'), null, label);
      }
      const c = await h.call('get_fitness_day');
      assert.equal(c.isError, true, label + ' in a call');
      assert.match(c.data, /temporarily unavailable/, label);
      const w = await h.call('log_water', { ml: 250 });
      assert.equal(w.isError, true, label + ' in a record');
    }
  });

  await test('the RPC: the URL and the publishable key of js/cloud.js, in the apikey header only; every named argument sent', async () => {
    const h = harness(); h.fixture = fixtureBlob();
    await h.call('get_fitness_day', {});
    await h.call('log_water', { ml: 300 });
    await h.call('get_log_status', { limit: 5 });
    await h.call('get_exercise_history', { exercise_id: 'bench' });
    assert.equal(h.calls.length, 4, 'ONE RPC per tool call');
    for (const c of h.calls) {
      assert.ok(c.url.startsWith(SUPA.url + '/rest/v1/rpc/'), c.url);
      assert.equal(c.headers.apikey, SUPA.key);
      assert.ok(!Object.keys(c.headers).some((k) => k.toLowerCase() === 'authorization'), 'no Authorization header to Supabase');
      assert.equal(c.body.p_token, TOKEN, 'the RAW token is the argument');
    }
    assert.deepEqual(Object.keys(h.calls[0].body).sort(), ['p_exercise', 'p_from', 'p_parts', 'p_span', 'p_to', 'p_token']);
    assert.ok(!h.calls[0].body.p_parts.includes('day'), 'the day part is never asked for: it always comes');
    assert.equal(new Set(h.calls[0].body.p_parts).size, h.calls[0].body.p_parts.length);
    assert.ok(h.calls[0].body.p_parts.length <= 14);
    assert.deepEqual(Object.keys(h.calls[1].body).sort(), ['p_op', 'p_payload', 'p_token']);
    assert.deepEqual(h.calls[2].body, { p_token: TOKEN, p_limit: 5 });
    assert.equal(h.calls[3].body.p_exercise, 'bench');
  });
}

// ---------------------------------------------------------------- 4. the tools
const NAMES = ['get_fitness_status', 'get_fitness_day', 'get_fitness_week', 'get_training_plan', 'list_exercises', 'get_exercise_history', 'get_log_status', 'log_food', 'log_water', 'log_weight'];

async function tools() {
  await test('tools/list: the ten names, Arabic titles, all four annotations; a suggest link sees no record tool', async () => {
    const h = harness(); h.fixture = fixtureBlob();
    const r = await h.rpc('tools/list');
    const list = r.body.result.tools;
    assert.deepEqual(list.map((t) => t.name), NAMES);
    for (const t of list) {
      assert.equal(t.inputSchema.type, 'object', t.name);
      assert.equal(t.inputSchema.additionalProperties, false, t.name);
      assert.match(t.title, new RegExp('[' + ch(0x0600) + '-' + ch(0x06FF) + ']'), t.name + ' has an Arabic title');
      for (const k of ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint']) assert.equal(typeof t.annotations[k], 'boolean', t.name + ' ' + k);
      const rec = t.name.startsWith('log_');
      assert.deepEqual(t.annotations, rec ? { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
        : { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }, t.name);
      assert.equal(t.check, undefined, 'the implementation never leaks into the list');
      assert.equal(t.smaller, undefined, 'nor does a sentence of its own');
    }
    // the dates: a record's states the database's range; a read's states its default
    const prop = (name, key) => list.find((t) => t.name === name).inputSchema.properties[key];
    for (const name of ['log_food', 'log_water', 'log_weight']) {
      const d = prop(name, 'date');
      assert.equal(d.type, 'string', name);
      assert.equal(d.pattern, '^\\d{4}-\\d{2}-\\d{2}$', name);
      for (const re of [/YYYY-MM-DD in his time zone/, /default today/, /At most 14 days back/, /never in the future/, /get_fitness_status gives today/]) assert.match(d.description || '', re, name + ' date');
    }
    for (const [name, key] of [['get_fitness_day', 'date'], ['get_fitness_week', 'week_of']]) {
      assert.match(prop(name, key).description || '', /YYYY-MM-DD in his time zone; default today\./, name + ' ' + key);
      assert.ok(!/14 days/.test(prop(name, key).description), name + ': a read may look as far back as it likes');
    }
    // the wording that keeps Claude from logging twice or logging wrong figures
    const desc = (name) => list.find((t) => t.name === name).description;
    assert.match(desc('log_food'), /Use the figures he gave exactly; if he gave none, estimate them and tell him they are estimates\./);
    assert.match(desc('log_water'), /One cup is 250 ml in this app\./);
    assert.match(desc('log_weight'), /Read the day's weigh-in first \(get_fitness_day\): the app keeps a weigh-in the day already has/);
    assert.match(desc('get_log_status'), /pending_count/);
    h.fixture.scope = 'suggest';
    const s = await h.rpc('tools/list');
    assert.deepEqual(s.body.result.tools.map((t) => t.name), NAMES.filter((n) => !n.startsWith('log_')));
    h.fixture.scope = 'nonsense';
    assert.ok(!(await h.rpc('tools/list')).body.result.tools.some((t) => t.name.startsWith('log_')), 'an unknown scope fails closed');
  });

  await test('a suggest link: a record tool called anyway is refused (read only), and nothing else is asked', async () => {
    const h = harness(); h.fixture = fixtureBlob(); h.fixture.scope = 'suggest';
    const r = await h.call('log_water', { ml: 250 });
    assert.equal(r.isError, true);
    assert.match(r.data, /read-only/);
    assert.equal(h.calls.length, 1);
    assert.equal(h.calls[0].name, 'mcp_enqueue');
  });

  await test('get_fitness_status: today, zone, the problems, setup; link from the day part when the SQL gives it', async () => {
    const h = harness(); h.fixture = fixtureBlob();
    const r = await h.call('get_fitness_status');
    assert.ok(!r.isError, r.data);
    const d = r.data;
    assert.equal(d.today, TODAY);
    assert.equal(d.zone, '+03:00');
    assert.equal(d.day_ends_at, '00:00');
    assert.equal(d.data_as_of, '2026-12-16T12:30:00+03:00', 'a local stamp, never Z');
    assert.equal(d.last_sync_at, '2026-12-16T12:30:00+03:00');
    assert.deepEqual(d.setup, { unit: 'kg', lang: 'ar' });
    assert.equal(d.link, null, 'no scope in the day part: null, never a guess');
    assert.ok(d.problems.some((p) => p.code === 'stale_data'), 'a blob from the past is stale against now');
    assert.ok(!d.problems.some((p) => p.code === 'no_plan' || p.code === 'no_targets'));
    assert.deepEqual(h.calls[0].body.p_parts.slice().sort(), ['pending', 'plan', 'prefs', 'targets']);
    h.fixture.dayScope = true;
    h.fixture.blob.plan.cycle = [];
    h.fixture.blob.nutrition.mode = 'off';
    h.fixture.pending = [{ id: '7c9e6679-7425-40de-944b-e07fc1f90ae7', op: 'water.add', payload: { date: TODAY, ml: 500 }, created_at: '2026-12-16T10:00:00Z' }];
    const r2 = (await h.call('get_fitness_status')).data;
    assert.equal(r2.link, 'full');
    for (const code of ['no_plan', 'no_targets', 'pending_records']) assert.ok(r2.problems.some((p) => p.code === code), code);
  });

  await test('get_fitness_day: the planned slot, what was trained, food against targets, water, weight, activity', async () => {
    const h = harness(); h.fixture = fixtureBlob();
    const r = await h.call('get_fitness_day');
    assert.ok(!r.isError, r.data);
    const d = r.data;
    assert.equal(h.calls[0].body.p_from, null, 'no date: SQL resolves today in the zone');
    assert.deepEqual(d.day, { date: TODAY, boundary: '00:00 local', zone: '+03:00', tz: 'Asia/Riyadh' });
    // anchor 2026-11-01 (a Sunday), Sun/Mon/Wed: 6 weeks x 3 + the 13th and the 14th = 20 training days before the 16th -> 20 % 3 = 2
    assert.equal(d.plan.planned, true);
    assert.equal(d.plan.slot_name, 'Legs');
    assert.equal(d.plan.slot_index, 2);
    assert.deepEqual(d.trained.map((t) => [t.exercise_id, t.name, t.sets.length]), [['bench', 'Bench Press', 2], ['ohp', 'Overhead Press', 1]]);
    assert.equal(d.trained[0].sets[1].done, false);
    assert.equal(d.first_saved_at, '18:30', 'the first row\'s createdAt in local time');
    assert.deepEqual(d.food.logged, { calories: 550, protein: 38, carbs: 90, fat: 5 }, 'servings 2 doubles; servings 0 counts as 1; a string figure counts');
    assert.deepEqual(d.food.targets, { calories: 2400, protein: 160, carbs: 250, fat: 70 });
    assert.equal(d.food.remaining.calories, 1850);
    assert.equal(d.food.rows[0].source, 'manual');
    assert.equal(d.food.rows[0].at, '12:00');
    assert.ok(!('photo' in d.food.rows[0]));
    assert.equal(d.food.with_pending, undefined, 'nothing waits: no with_pending');
    assert.deepEqual(d.water, { logged_ml: 1000, goal_ml: 2500, goal_is_default: true });
    assert.deepEqual(d.weight, { logged: { kg: 80.4 } });
    assert.deepEqual(d.sleep, [{ sleep_time: '23:30', wake_time: '06:30', minutes: 420 }]);
    assert.deepEqual(d.cardio, [{ type: 'Running', minutes: 30, calories: 300 }]);
    assert.deepEqual(d.activity.map((a) => a.kind).sort(), ['cardio', 'meal', 'meal', 'sleep', 'weigh_in', 'workout']);
    assert.equal(d.activity.find((a) => a.kind === 'workout').count, 2);
    assert.equal(d.last_sync_at, '2026-12-16T12:30:00+03:00');
    assert.deepEqual(d.pending, []);
    const past = (await h.call('get_fitness_day', { date: '2026-12-09' })).data;
    assert.equal(h.calls[1].body.p_from, '2026-12-09');
    assert.equal(past.plan.planned, true);
    assert.equal(past.plan.basis, 'current_plan', 'a past date is today\'s plan counted backwards');
    assert.equal(past.skipped, true, 'a missed training day comes from skips');
    const rest = (await h.call('get_fitness_day', { date: '2026-12-15' })).data;
    assert.deepEqual([rest.plan.planned, rest.plan.reason], [false, 'rest_weekday']);
    const bad = await h.call('get_fitness_day', { date: '2026-02-30' });
    assert.equal(bad.isError, true);
    assert.match(bad.data, /date must be a date/);
    assert.equal(h.calls.length, 3, 'a refused argument asks nothing');
  });

  await test('pending figures are never merged into logged; a pending weigh-in REPLACES, never adds', async () => {
    const h = harness(); h.fixture = fixtureBlob();
    h.fixture.pending = [
      { id: '11111111-1111-4111-8111-111111111111', op: 'food.add', payload: { date: TODAY, items: [{ name: 'Apple', calories: 95, protein: 0.5, carbs: 25, fat: 0.3 }] }, created_at: '2026-12-16T10:00:00Z' },
      { id: '22222222-2222-4222-8222-222222222222', op: 'water.add', payload: { date: TODAY, ml: 500 }, created_at: '2026-12-16T10:01:00Z' },
      { id: '55555555-5555-4555-8555-555555555555', op: 'weight.set', payload: { date: TODAY, kg: 79.5 }, created_at: '2026-12-16T10:05:00Z' },
      { id: '33333333-3333-4333-8333-333333333333', op: 'weight.set', payload: { date: TODAY, kg: 79.9 }, created_at: '2026-12-16T10:02:00Z' },
      { id: '44444444-4444-4444-8444-444444444444', op: 'water.add', payload: { date: '2026-12-14', ml: 250 }, created_at: '2026-12-16T10:03:00Z' },
      { id: '66666666-6666-4666-8666-666666666666', op: 'weight.set', payload: { date: '2026-12-14', kg: 81.2 }, created_at: '2026-12-16T10:04:00Z' },
    ];
    const d = (await h.call('get_fitness_day')).data;
    assert.deepEqual(d.food.logged, { calories: 550, protein: 38, carbs: 90, fat: 5 }, 'logged is the synced blob alone');
    assert.deepEqual(d.food.with_pending, { calories: 645, protein: 38.5, carbs: 115, fat: 5.3 });
    assert.equal(d.food.remaining.calories, 1850, 'remaining counts what is logged');
    assert.equal(d.water.logged_ml, 1000);
    assert.equal(d.water.with_pending_ml, 1500, 'only this day\'s waiting water');
    assert.deepEqual(d.weight.logged, { kg: 80.4 });
    assert.deepEqual(d.weight.with_pending, { kg: 79.9 }, 'the EARLIEST waiting weigh-in (the app keeps a day\'s first) replaces 80.4 (never 160.3), whatever the SQL order');
    assert.equal(d.weight.conflict, 'weight_exists', 'the day already holds a different weigh-in: the app will keep it');
    assert.equal(d.pending.length, 6, 'every waiting record is listed');
    const d14 = (await h.call('get_fitness_day', { date: '2026-12-14' })).data;
    assert.deepEqual(d14.weight, { logged: null, with_pending: { kg: 81.2 } }, 'a day with no weigh-in: the waiting one, and no conflict');
    assert.equal(d14.water.with_pending_ml, 1000, 'the 14th: "750" logged + 250 waiting');
    assert.deepEqual(d.pending[0].items, [{ name: 'Apple', calories: 95, protein: 0.5, carbs: 25, fat: 0.3 }]);
    assert.equal(d.pending[1].queued_at, '2026-12-16T13:01:00+03:00');
  });

  await test('get_fitness_week: Sunday to Saturday, one object per day, the totals', async () => {
    const h = harness(); h.fixture = fixtureBlob();
    const r = await h.call('get_fitness_week', { week_of: TODAY });
    assert.ok(!r.isError, r.data);
    assert.equal(h.calls[0].body.p_span, 'week');
    assert.equal(h.calls[0].body.p_from, TODAY);
    const d = r.data;
    assert.deepEqual(d.day, { from: SUNDAY, to: '2026-12-19', boundary: '00:00 local', zone: '+03:00', tz: 'Asia/Riyadh' });
    assert.deepEqual(d.days.map((x) => x.date), [0, 1, 2, 3, 4, 5, 6].map((k) => addDaysIso(SUNDAY, k)));
    assert.ok(d.days.every((x) => typeof x === 'object' && !Array.isArray(x)));
    assert.deepEqual(d.days.map((x) => x.plan.planned), [true, true, false, true, false, false, false], 'Sun, Mon and Wed train');
    assert.equal(d.totals.trained_days, 2);
    assert.equal(d.totals.water_logged_ml, 1750, 'the 14th\'s "750" counts');
    assert.equal(d.totals.food_logged.calories, 850);
  });

  await test('get_training_plan: weekdays, slots with targets, the coming dates', async () => {
    const h = harness(); h.fixture = fixtureBlob();
    const d = (await h.call('get_training_plan', { days: 7 })).data;
    assert.equal(h.calls[0].body.p_span, 'ahead');
    assert.deepEqual(d.training_weekdays, [0, 1, 3]);
    assert.equal(d.cycle.length, 3);
    assert.deepEqual(d.cycle[0].exercises[0], { id: 'bench', name: 'Bench Press', sets: 3, reps: '8-12', notes: 'pause' });
    assert.equal(d.coming.length, 7);
    assert.equal(d.coming[0].date, TODAY);
    assert.ok(d.coming.some((c) => c.planned) && d.coming.some((c) => !c.planned));
    const over = await h.call('get_training_plan', { days: 15 });
    assert.equal(over.isError, true);
  });

  await test('cost: a whole get_fitness_week, get_training_plan and get_fitness_day take the same steps for a plan anchored 30 days or 10 years ago', async () => {
    const steps = async (age, name) => {
      const h = harness(); h.fixture = fixtureBlob();
      Object.assign(h.fixture.blob.plan, { anchor: addDaysIso(TODAY, -age), restDates: [addDaysIso(TODAY, -2), addDaysIso(TODAY, -9)], extraDates: [addDaysIso(TODAY, -5), addDaysIso(TODAY, 1)] });
      const COST = h.peek('COST');
      COST.steps = 0;
      const r = await h.call(name, {});
      assert.ok(!r.isError, name + ': ' + r.data);
      return COST.steps;
    };
    for (const name of ['get_fitness_week', 'get_training_plan', 'get_fitness_day']) {
      const young = await steps(30, name), old = await steps(3650, name);
      assert.ok(young > 0, name + ': the counter counts');
      assert.equal(old, young, name + ': ' + old + ' steps for a 10-year anchor, ' + young + ' for a 30-day one');
    }
  });

  await test('list_exercises and get_exercise_history: by id, all-time figures, no photo', async () => {
    const h = harness(); h.fixture = fixtureBlob();
    h.fixture.pending = [{ id: '7c9e6679-7425-40de-944b-e07fc1f90ae7', op: 'water.add', payload: { date: TODAY, ml: 500 }, created_at: '2026-12-16T10:00:00Z' }];
    const l = (await h.call('list_exercises')).data;
    assert.ok(h.calls[0].body.p_parts.includes('pending'));
    assert.equal(l.pending.length, 1, 'pending is asked, never a literal empty list');
    assert.equal(l.exercises.length, 5);
    assert.ok(!json(l).includes('base64'), 'no customImage reaches Claude');
    assert.deepEqual(l.exercises.find((e) => e.id === 'bench'), { id: 'bench', name: 'Bench Press', category: 'chest', custom: false, last_trained: TODAY });
    assert.equal(l.exercises.find((e) => e.id === 'c_1').custom, true);
    const x = (await h.call('get_exercise_history', { exercise_id: 'bench', limit: 1 })).data;
    assert.equal(h.calls[1].body.p_exercise, 'bench');
    assert.deepEqual(x.days.map((d) => d.date), [TODAY], 'limit counts days');
    assert.equal(x.max_weight_kg, 100, 'over ALL the history, not the days shown');
    assert.equal(x.best_e1rm_kg, 110, 'Epley: 100 x (1 + 3/30) = 110');
    assert.deepEqual(x.exercise, { id: 'bench', name: 'Bench Press' });
    assert.equal(x.pending.length, 1, 'the history carries the waiting records too');
    const bad = await h.call('get_exercise_history', { exercise_id: 'a b' });
    assert.equal(bad.isError, true);
  });

  await test('get_log_status: the records and their outcomes', async () => {
    const h = harness(); h.fixture = fixtureBlob();
    h.fixture.records = [
      { id: '11111111-1111-4111-8111-111111111111', op: 'water.add', date: TODAY, created_at: '2026-12-16T10:00:00Z', status: 'applied', code: null },
      { id: '22222222-2222-4222-8222-222222222222', op: 'weight.set', date: TODAY, created_at: '2026-12-16T10:01:00Z', status: 'refused', code: 'weight_exists' },
    ];
    h.fixture.pending = [{ id: '7c9e6679-7425-40de-944b-e07fc1f90ae7', op: 'water.add', payload: { date: TODAY, ml: 500 }, created_at: '2026-12-16T10:00:00Z' }];
    const d = (await h.call('get_log_status', { limit: 2 })).data;
    assert.deepEqual(d.records.map((r) => [r.status, r.code]), [['applied', null], ['refused', 'weight_exists']]);
    assert.equal(d.records[0].queued_at, '2026-12-16T13:00:00+03:00');
    assert.equal(d.link, 'full');
    // the SQL's count is handed on as pending_count: `pending` means the LIST in every other result
    assert.equal(d.pending_count, 1, 'how many records still wait');
    assert.ok(!('pending' in d), 'no `pending` key that is a number here and a list everywhere else');
  });

  await test('the record tools: exact payloads, lb stored as kg with one decimal, repeat, refusals before any RPC', async () => {
    const h = harness(); h.fixture = fixtureBlob();
    const f = await h.call('log_food', { items: [{ name: ' شاورما دجاج ', calories: 650, protein: 35 }] });
    assert.ok(!f.isError, f.data);
    assert.deepEqual(h.calls[0].body, { p_token: TOKEN, p_op: 'food.add', p_payload: { items: [{ name: 'شاورما دجاج', calories: 650, protein: 35, carbs: 0, fat: 0 }] } });
    assert.deepEqual(f.data, { id: '0b5d2b4e-6c1a-4e3f-9a7b-1c2d3e4f5a6b', status: 'queued', date: TODAY, boundary: '00:00 local', note: 'Queued: it reaches the app when he next opens it, and he can undo it there.' });
    await h.call('log_water', { ml: 500, date: '2026-12-15', repeat: true });
    assert.deepEqual(h.calls[1].body.p_payload, { date: '2026-12-15', ml: 500, repeat: true });
    const wq = await h.call('log_weight', { value: 180, unit: 'lb' });
    assert.deepEqual(h.calls[2].body.p_payload, { kg: 81.7 }, '180 lb -> 81.65 kg (toStoredKg) -> 81.7 (bodyweight.log rounds to 0.1)');
    assert.match(wq.data.note, /only if that day has no weigh-in yet/, 'a queued weigh-in says the app keeps a weigh-in the day already has');
    await h.call('log_weight', { value: 80.46, unit: 'kg' });
    assert.deepEqual(h.calls[3].body.p_payload, { kg: 80.5 });
    const refused = [
      ['log_food', { items: [] }, /items/], ['log_food', { items: [{ name: 'x', calories: 6000 }] }, /calories/],
      ['log_food', { items: [{ name: 'x', calories: 100, servings: 2 }] }, /no field/], ['log_food', { items: [{ name: 'a' + ch(0x202E) + 'b', calories: 1 }] }, /control, direction or invisible/],
      ['log_food', { items: [{ name: 'Rice' + ch(0xE0069) + ch(0xE0067), calories: 1 }] }, /control, direction or invisible/], ['log_food', { items: [{ name: 'Rice' + ch(0x200B), calories: 1 }] }, /control, direction or invisible/],
      ['log_food', { items: [{ name: 'x'.repeat(81), calories: 1 }] }, /1\.\.80/], ['log_water', { ml: 49 }, /ml/], ['log_water', { ml: 250.5 }, /ml/],
      // the length is the database's: UTF-16 units, so 41 emoji (82 units, 41 characters) are too long HERE, with a sentence that says why
      ['log_food', { items: [{ name: ch(0x1F600).repeat(41), calories: 1 }] }, /1\.\.80.*emoji/],
      ['log_water', { ml: 250, repeat: 'yes' }, /repeat/], ['log_weight', { value: 500, unit: 'kg' }, /20\.\.400/], ['log_weight', { value: 80, unit: 'stone' }, /unit/],
      ['log_weight', { value: 80, unit: 'kg', date: '2026-13-01' }, /date/],
    ];
    for (const [name, args, re] of refused) {
      const r = await h.call(name, args);
      assert.equal(r.isError, true, name + ' ' + json(args));
      assert.match(r.data, re, name + ' ' + json(args));
    }
    assert.equal(h.calls.length, 4, 'a refused argument never reaches Supabase');
    await h.call('log_food', { items: [{ name: 'Mix', calories: 100 / 3, protein: 33.333333333333336, carbs: 0.05, fat: 499.96 }] });
    assert.deepEqual(h.calls[4].body.p_payload.items[0], { name: 'Mix', calories: 33.3, protein: 33.3, carbs: 0.1, fat: 500 }, 'one decimal, inside the range');
    for (const v of Object.values(h.calls[4].body.p_payload.items[0])) if (typeof v === 'number') assert.ok(JSON.stringify(v).length <= 16);
    assert.ok(!(await h.call('log_food', { items: [{ name: ch(0x1F600).repeat(40), calories: 1 }] })).isError, '40 emoji are 80 units: the longest name');
    assert.equal(h.calls.length, 6);
  });

  await test('the {"error": code} answers become one actionable sentence (field and id named, never user text)', async () => {
    const h = harness(); h.fixture = fixtureBlob();
    // a 'bad request' with no field (or one that cannot be named) is also what the SQL answers for a fault of its
    // own: it never says the arguments are wrong, only to try again later if they match the schema
    const NO_FIELD = /^The request was refused\. If the arguments match the tool's schema, try again later\.$/;
    const cases = [
      [{ error: 'bad request', field: 'ml' }, /"ml"/], [{ error: 'bad request', field: 'a b<script>' }, NO_FIELD], [{ error: 'bad request' }, NO_FIELD],
      // the database names an item and its key; the sentence passes both on, and nothing else that looks like one
      [{ error: 'bad request', field: 'items[0].name' }, /"items\[0\]\.name"/], [{ error: 'bad request', field: 'items[3]' }, /"items\[3\]"/],
      [{ error: 'bad request', field: 'items[0].<script>' }, NO_FIELD], [{ error: 'bad request', field: 'items[0].name.more' }, NO_FIELD],
      // a record's date is refused with the range the database holds it to
      [{ error: 'bad request', field: 'date' }, /^The date was refused: a record's date is YYYY-MM-DD in his time zone, at most 14 days before today and never after today \(get_fitness_status gives today\)\.$/],
      [{ error: 'duplicate', id: '0b5d2b4e-6c1a-4e3f-9a7b-1c2d3e4f5a6b' }, /^This record is ALREADY queued \(id 0b5d2b4e-6c1a-4e3f-9a7b-1c2d3e4f5a6b\).*Do not call again unless he says he did it a second time; then call again with repeat: true\.$/],
      [{ error: 'duplicate' }, /^This record is ALREADY queued: /],
      [{ error: 'daily limit' }, /^No more records can be queued through this link for now; try again later\.$/], [{ error: 'inbox full' }, /open the app/], [{ error: 'read only' }, /read-only/],
      [{ error: 'too large' }, /^The record is too large to queue, and it cannot be made smaller: tell him it could not be recorded\.$/], [{ error: 'something new' }, /refused/],
    ];
    for (const [ans, re] of cases) {
      h.answer = rpcAnswer(ans);
      const r = await h.call('log_water', { ml: 300 });
      assert.equal(r.isError, true, json(ans));
      assert.match(r.data, re, json(ans));
      assert.equal(r.structuredContent, undefined, 'an error carries no structuredContent');
      assert.ok(!r.data.includes('<script>'));
    }
    // the same codes on a READ: the date is an ordinary field there, and the daily allowance returns at 00:00 UTC
    h.answer = rpcAnswer({ error: 'bad request', field: 'date' });
    assert.match((await h.call('get_fitness_day', { date: '2026-12-01' })).data, /^The request was refused: the field "date" is missing or outside its range\.$/);
    h.answer = rpcAnswer({ error: 'daily limit' });
    assert.match((await h.call('get_fitness_day')).data, /^The reading allowance of this link for today is used up; it returns at 00:00 UTC\.$/);
    h.answer = rpcAnswer({ error: 'bad request' });
    assert.match((await h.call('get_fitness_day')).data, NO_FIELD);
    // 'too large', worded for what each tool can do about it
    const SMALLER = {
      get_fitness_week: /^The answer would be too large; ask for the days one at a time with get_fitness_day\.$/,
      get_training_plan: /^The answer would be too large; ask for fewer days \(a smaller days argument\)\.$/,
      get_exercise_history: /^The answer would be too large; ask for fewer days \(a smaller limit\)\.$/,
      get_log_status: /^The answer would be too large; ask for fewer records \(a smaller limit\)\.$/,
      get_fitness_day: /^The answer is too large, and this tool cannot make it smaller: tell him it could not be read\.$/,
      get_fitness_status: /^The answer is too large, and this tool cannot make it smaller: tell him it could not be read\.$/,
      list_exercises: /^The answer is too large, and this tool cannot make it smaller: tell him it could not be read\.$/,
      log_food: /^The record is too large to queue, and it cannot be made smaller: tell him it could not be recorded\.$/,
      log_weight: /^The record is too large to queue, and it cannot be made smaller: tell him it could not be recorded\.$/,
    };
    h.answer = rpcAnswer({ error: 'too large' });
    const argsOf = { get_exercise_history: { exercise_id: 'bench' }, log_food: { items: [{ name: 'Rice', calories: 200 }] }, log_weight: { value: 80, unit: 'kg' } };
    for (const [name, re] of Object.entries(SMALLER)) assert.match((await h.call(name, argsOf[name] || {})).data, re, name);
  });

  await test('every tool refuses an argument name it does not know, naming it, and asks nothing', async () => {
    const h = harness(); h.fixture = fixtureBlob();
    const cases = [
      ['get_fitness_status', { day: TODAY }, /^get_fitness_status takes no arguments; it has no field "day"$/],
      ['get_fitness_day', { day: TODAY }, /^get_fitness_day has no field "day"; allowed: date$/],
      ['get_fitness_week', { date: TODAY }, /^get_fitness_week has no field "date"; allowed: week_of$/],
      ['get_training_plan', { limit: 3 }, /^get_training_plan has no field "limit"; allowed: days$/],
      ['list_exercises', { category: 'chest' }, /^list_exercises takes no arguments; it has no field "category"$/],
      ['get_exercise_history', { exercise_id: 'bench', days: 3 }, /^get_exercise_history has no field "days"; allowed: exercise_id, limit$/],
      ['get_log_status', { status: 'queued' }, /^get_log_status has no field "status"; allowed: limit$/],
      ['log_water', { ml: 250, cups: 1 }, /^log_water has no field "cups"; allowed: date, ml, repeat$/],
      // a name that is not a plain identifier is never echoed (an error sentence is not cleaned on its way out)
      ['get_fitness_day', { ['da' + ch(0x202E) + 'y']: TODAY }, /^get_fitness_day has no field of that name; allowed: date$/],
      ['get_fitness_day', { '<b>': 1 }, /^get_fitness_day has no field of that name; allowed: date$/],
    ];
    for (const [name, args, re] of cases) {
      const r = await h.call(name, args);
      assert.equal(r.isError, true, name + ' ' + json(args) + ' answered: ' + json(r.data).slice(0, 120));
      assert.match(r.data, re, name);
    }
    assert.equal(h.calls.length, 0, 'a refused argument never reaches Supabase');
    assert.ok(!(await h.call('get_fitness_day', { date: TODAY })).isError, 'the names it knows still work');
  });

  await test('the cleaner: every refused character is removed from every returned string, cut by whole characters', async () => {
    const h = harness(); h.fixture = fixtureBlob();
    const BAD = [0x00, 0x07, 0x1B, 0x7F, 0x85, 0x9F, 0x061C, 0x200E, 0x200F, 0x202A, 0x202B, 0x202C, 0x202D, 0x202E, 0x2066, 0x2067, 0x2068, 0x2069, 0x2028, 0x2029, 0xFEFF, 0xFFFD,
      0x200B, 0x2060, 0x2061, 0x2062, 0x2063, 0x2064, 0xE0000, 0xE0001, 0xE0041, 0xE007F, 0xE0100, 0xE01EF,
      0xAD, 0x34F, 0x115F, 0x1160, 0x17B4, 0x17B5, 0x180B, 0x180F, 0x2065, 0x206A, 0x206F, 0x3164, 0xFE00, 0xFE0D, 0xFFA0, 0xFFF0, 0xFFF8, 0xFFF9, 0xFFFB,
      0x1BCA0, 0x1BCA3, 0x1D173, 0x1D17A, 0xE0080, 0xE01F0, 0xE0FFF].map(ch);
    // the four of that set that writing needs are KEPT: the two joiners (Persian, an emoji family) and the two emoji selectors
    const KEPT = [0x645, 0x6CC, 0x200C, 0x62E, 0x20, 0x1F468, 0x200D, 0x1F469, 0x200D, 0x1F467, 0x20, 0x2764, 0xFE0F, 0x2702, 0xFE0E].map(ch).join('');
    const dirty = 'دجاج' + BAD.join('') + ' مشوي ' + KEPT;
    h.fixture.blob.foodLogs[TODAY][0].name = dirty;
    h.fixture.blob.foodLogs[TODAY][0].source = 'shared' + ch(0x202E);
    h.fixture.blob.exercises[1].name = 'Over' + ch(0x2066) + 'head' + ch(0xD800);
    h.fixture.blob.plan.cycle[2].name = ch(0x202E) + 'Legs';
    h.fixture.blob.cardio[0].type = 'Run' + ch(0x0A) + 'ning';
    const longName = 'ب'.repeat(78) + ch(0x1F600) + ch(0x1F600) + 'xyz';   // the emoji are two UTF-16 units each
    h.fixture.blob.foodLogs[TODAY][1].name = longName;
    const all = [], decoded = [];
    for (const name of ['get_fitness_day', 'get_fitness_week', 'list_exercises', 'get_training_plan']) {
      const r = await h.call(name, name === 'get_fitness_week' ? { week_of: TODAY } : {});
      assert.ok(!r.isError, name + ': ' + r.data);
      all.push(r.raw.text);
      decoded.push(r.raw.body);
      decoded.push(JSON.parse(r.raw.body.result.content[0].text));
    }
    const text = all.join('\n');
    const strings = [];
    (function walk(v) { if (typeof v === 'string') strings.push(v); else if (v && typeof v === 'object') for (const k of Object.keys(v)) { strings.push(k); walk(v[k]); } })(decoded);
    for (const s of strings) for (const c of BAD.concat([ch(0xD800)])) assert.ok(!s.includes(c), 'a returned string still holds U+' + c.charCodeAt(0).toString(16));
    assert.ok(text.includes('دجاج مشوي'), 'the text itself survives');
    assert.ok(strings.includes('دجاج مشوي ' + KEPT), 'the joiners and the emoji selectors survive, in their places');
    const day = decoded[0].result.structuredContent;
    assert.equal(day.food.rows[0].source, 'shared');
    assert.equal(day.plan.slot_name, 'Legs');
    assert.equal(Array.from(day.food.rows[1].name).length, 80, 'cut at 80 whole characters');
    assert.ok(day.food.rows[1].name.endsWith(ch(0x1F600) + ch(0x1F600)), 'never half an emoji');
    assert.equal(W_clean(h, 'a' + ch(0x202E) + 'b'), 'ab');
    // the last pass over a whole result, behind the per-field cleaning: asked directly, since no field reaches it raw today
    assert.deepEqual(plain(h.w.scrub({ ['k' + ch(0x2066)]: ['v' + ch(0x202E) + 'w', 3, null, { x: ch(0xFEFF) + 'y' }] })), { k: ['vw', 3, null, { x: 'y' }] });
  });

  await test('the 40,000-character cap: a result past it is refused with a sentence, never cut mid-JSON', async () => {
    const h = harness(); h.fixture = fixtureBlob();
    h.fixture.blob.foodLogs[TODAY] = Array.from({ length: 600 }, (_, i) => ({ id: 'r' + i, name: 'وجبة طويلة جدا '.repeat(5) + i, calories: 100, servings: 1, source: 'manual' }));
    const r = await h.call('get_fitness_day');
    assert.equal(r.isError, true);
    assert.match(r.data, /^The answer is too large, and this tool cannot make it smaller: tell him it could not be read\.$/, 'one day has no range to narrow');
    const wk = await h.call('get_fitness_week', { week_of: TODAY });
    assert.equal(wk.isError, true);
    assert.match(wk.data, /^The answer would be too large; ask for the days one at a time with get_fitness_day\.$/, 'the week can be asked a day at a time');
    h.fixture.blob.foodLogs[TODAY] = h.fixture.blob.foodLogs[TODAY].slice(0, 20);
    const ok = await h.call('get_fitness_day');
    assert.ok(!ok.isError);
    assert.ok(ok.raw.body.result.content[0].text.length <= 40000);
    assert.deepEqual(JSON.parse(ok.raw.body.result.content[0].text), ok.structuredContent, 'the text block is the same JSON');
  });

  await test('the console never carries the token, the key, an id or user text', async () => {
    const h = harness(); h.fixture = fixtureBlob();
    h.fixture.blob.foodLogs[TODAY][0].name = 'SECRET-MEAL';
    await h.call('get_fitness_day');
    for (const answer of [pgError(500, 'XX000', 'SECRET-DETAIL'), () => { throw new TypeError('down'); }, () => new Response('nope', { status: 200 }), rpcAnswer({ error: 'duplicate', id: '0b5d2b4e-6c1a-4e3f-9a7b-1c2d3e4f5a6b' })]) {
      h.answer = answer;
      await h.call('log_food', { items: [{ name: 'SECRET-FOOD', calories: 10 }] });
      await h.rpc('tools/list');
    }
    assert.ok(h.logs.length >= 3, 'the failures were logged (' + h.logs.length + ')');
    const all = h.logs.join('\n');
    for (const secret of [TOKEN, SUPA.key, 'SECRET-MEAL', 'SECRET-FOOD', 'SECRET-DETAIL', '0b5d2b4e', 'p_token']) assert.ok(!all.includes(secret), 'the log holds ' + secret.slice(0, 12));
  });
}
function W_clean(h, s) { return h.w.clean(s); }

// ---------------------------------------------------------------- 5. the files themselves
async function files() {
  await test('the Worker file: one export default, nothing before it says so, no import, no literal refused character', () => {
    const src = read(WORKER_FILE);
    assert.equal(src.split('export default').length - 1, 1);
    assert.equal(src.indexOf('export default'), src.lastIndexOf('export default'));
    assert.ok(!/^\s*import\s/m.test(src), 'no import');
    const literal = [...src].find((c) => { const n = c.codePointAt(0); return (n < 32 && n !== 10 && n !== 9) || (n >= 0x7F && n <= 0x9F) || [0x061C, 0x200E, 0x200F, 0x2028, 0x2029, 0xFEFF, 0xFFFD].includes(n) || (n >= 0x202A && n <= 0x202E) || (n >= 0x2066 && n <= 0x2069) || n === 0x200B || (n >= 0x2060 && n <= 0x206F) || [0xAD, 0x34F, 0x115F, 0x1160, 0x17B4, 0x17B5, 0x3164, 0xFFA0].includes(n) || (n >= 0x180B && n <= 0x180F) || (n >= 0xFE00 && n <= 0xFE0D) || (n >= 0xFFF0 && n <= 0xFFFB) || (n >= 0x1BCA0 && n <= 0x1BCA3) || (n >= 0x1D173 && n <= 0x1D17A) || (n >= 0xE0000 && n <= 0xE0FFF); });
    assert.equal(literal, undefined, 'a literal refused character in the source');
    assert.ok(!src.includes('\r\n'), 'LF line endings');
    assert.ok(!/KG_TO_LB/.test(src), 'contract 66: KG_TO_LB is written only in js/ui.js');
    cloudConfig();
    assert.ok(src.includes(`'${SUPA.url}'`) && src.includes(`'${SUPA.key}'`), 'the URL and key of js/cloud.js');
  });

  await test('wrangler.toml: the name, the main, the Gemini Worker\'s account and date, preview URLs off, the limiter, invocation logs off', () => {
    const toml = read('backend/mcp/wrangler.toml');
    const gem = read('backend/worker/wrangler.toml');
    const val = (s, k) => (new RegExp('^' + k + ' = (.+)$', 'm').exec(s) || [])[1];
    assert.equal(val(toml, 'name'), '"fitness-mcp"');
    assert.equal(val(toml, 'main'), '"mcp-worker.js"');
    assert.equal(val(toml, 'account_id'), val(gem, 'account_id'));
    assert.equal(val(toml, 'compatibility_date'), val(gem, 'compatibility_date'));
    assert.equal(val(toml, 'workers_dev'), 'true');
    // with workers_dev on, wrangler leaves every uploaded version reachable at its own public URL unless this is off
    assert.match(toml, /^workers_dev = true\npreview_urls = false$/m, 'preview_urls = false, directly under workers_dev = true');
    assert.equal(toml.split(/^preview_urls\s*=/m).length - 1, 1, 'one preview_urls line');
    assert.match(toml, /type = "ratelimit"\nnamespace_id = "1002"\nsimple = \{ limit = 120, period = 60 \}/);
    assert.match(toml, /\[observability\]\nenabled = true/);
    assert.match(toml, /\[observability\.logs\]\ninvocation_logs = false/);
    assert.ok(fs.existsSync(path.join(root, 'backend/mcp', val(toml, 'main').replace(/"/g, ''))));
  });
}

// ---------------------------------------------------------------- the runs
async function runChild() {
  await test('the zone of this run took effect', zoneProof);
  await parity();
  await protocol();
  await tools();
  await files();
  const zone = process.env.TZ || 'UTC';
  if (results.fail) {
    console.error(`test-mcp [${zone}]: ${results.fail} FAILED, ${results.pass} passed`);
    for (const f of results.failures) console.error('  FAIL ' + f);
    process.exitCode = 1;
  } else console.log(`test-mcp [${zone}]: ${results.pass} passed`);
}

function spawnZone(zone, plant) {
  const env = { ...process.env, TZ: zone, MCP_TEST_CHILD: '1' };
  if (plant) env.MCP_PLANT = plant; else delete env.MCP_PLANT;
  return spawnSync(process.execPath, [__filename], { env, encoding: 'utf8' });
}

// The same child, asynchronously (the plant runs go four at a time).
function spawnZoneAsync(zone, plant) {
  return new Promise((resolve) => {
    const env = { ...process.env, TZ: zone, MCP_TEST_CHILD: '1', MCP_PLANT: plant };
    const p = spawn(process.execPath, [__filename], { env });
    let stderr = '';
    p.stdout.resume();
    p.stderr.on('data', (d) => { stderr += d; });
    p.on('close', (status) => resolve({ status, stderr }));
  });
}

async function runPlants() {
  const jobs = [];
  for (const plant of Object.keys(PLANTS)) for (const zone of ZONES) jobs.push({ plant, zone });
  const out = new Map();
  let next = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (next < jobs.length) { const j = jobs[next++]; out.set(j.plant + '|' + j.zone, await spawnZoneAsync(j.zone, j.plant)); }
  }));
  let caught = 0;
  for (const plant of Object.keys(PLANTS)) {
    const red = ZONES.filter((z) => out.get(plant + '|' + z).status !== 0);
    const r = red.length ? out.get(plant + '|' + red[0]) : null;
    const first = r ? (r.stderr.split('\n').find((l) => l.includes('FAIL')) || r.stderr.split('\n')[0] || '').trim() : '';
    console.log(`plant ${plant}: ${red.length ? 'RED in ' + red.join(', ') + ' — ' + first.slice(0, 170) : 'GREEN (not caught)'}`);
    if (red.length) caught++; else process.exitCode = 1;
  }
  console.log(`plants: ${caught} of ${Object.keys(PLANTS).length} caught`);
}

function runParent() {
  if (process.argv.includes('--plants')) { runPlants().catch((e) => { console.error(e); process.exitCode = 1; }); return; }
  let failed = 0;
  for (const zone of ZONES) {
    const r = spawnZone(zone, process.env.MCP_PLANT);
    process.stdout.write(r.stdout);
    process.stderr.write(r.stderr);
    if (r.status !== 0) failed++;
  }
  if (failed) { console.error(`test-mcp: FAILED in ${failed} of ${ZONES.length} zones`); process.exitCode = 1; } else console.log(`test-mcp: all ${ZONES.length} zones passed`);
}

if (require.main === module) {
  if (process.env.MCP_TEST_CHILD) runChild().catch((e) => { console.error(e); process.exitCode = 1; });
  else runParent();
}
