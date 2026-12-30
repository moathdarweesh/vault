#!/usr/bin/env node
/**
 * check-contracts — the implicit agreements between files, made explicit and
 * enforced. One global scope, thirteen classic <script>s (contract 1 prints them), one blob, one Worker,
 * one schema history: a lot of this app is "X assumes Y", with nothing but a
 * comment keeping X and Y in step. This script keeps them in step. It runs from
 * .githooks/pre-commit (after check-release) and as `npm run check`.
 *
 * Every contract below names the two sides it compares and prints exactly what
 * disagrees. It reads files only — no network, no build, no dependencies — and
 * takes a few seconds (2.4 s measured on 2026-12-21). Exit 1 on any broken contract.
 *
 * Add a contract here whenever a review finds a "must match" comment.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const exists = (p) => fs.existsSync(path.join(root, p));

const { JS, VIEWS, EARLY, TOP_LEVEL } = require('./shipped.js');
const PAGE_FILES = ['index.html', 'admin.html', 'privacy.html', 'get/index.html'];
const src = Object.fromEntries(JS.map((f) => [f, read(f)]));
const html = read('index.html');
const admin = read('admin.html');

const failures = [];
const contract = (name, problems) => {
  if (problems.length) { failures.push(name); console.log('  ✗ ' + name); problems.forEach((p) => console.log('      - ' + p)); }
  else console.log('  ✓ ' + name);
};

// ---------------------------------------------------------------- 1. script order = dependency graph
{
  const order = [...html.matchAll(/<script src="(js\/[\w./-]+?)(?:\?v=\d+)?"/g)].map((m) => m[1]).filter((s) => !s.startsWith('js/vendor/'));
  const want = JS;
  // The title is DERIVED. It used to spell the order out by hand next to a
  // check that reads it from JS — two spellings of one fact, and the hand one
  // is the one that goes stale silently while the check stays green.
  contract('index.html loads the ' + JS.length + ' scripts in dependency order (' + JS.map((f) => f.slice(3, -3)).join(' → ') + ')',
    order.join(',') === want.join(',') ? [] : ['found: ' + order.join(' → ')]);
  const tags = [...html.matchAll(/<script\b[^>]*\bsrc="js\/[^">]+"[^>]*>/g)].map(m => m[0]);
  contract('startup scripts download in parallel and execute in order',
    tags.filter(tag => !/\sdefer(?:\s|>)/.test(tag) || /\sasync(?:\s|>)/.test(tag)));
}

// ---------------------------------------------------------------- 2. every version marker agrees
{
  const problems = [];
  const vs = [...html.matchAll(/\?v=(\d+)/g)].map((m) => Number(m[1]));
  const cleaned = (html.match(/__cleaned_v(\d+)/) || [])[1];
  const web = JSON.parse(read('version.json')).web;
  const fallback = (src['js/app.js'].match(/FALLBACK\s*=\s*'v(\d+)'/) || [])[1];
  // the other versioned pages and the doc's "Current version" line — release.js rewrites them all
  const others = {};
  for (const f of ['manifest.json', 'admin.html', 'privacy.html', 'get/index.html']) others[f] = [...read(f).matchAll(/\?v=(\d+)/g)].map((m) => Number(m[1]));
  others['CLAUDE.md'] = [...read('CLAUDE.md').matchAll(/Current version: v(\d+)/g)].map((m) => Number(m[1]));
  for (const f of Object.keys(others)) if (!others[f].length) problems.push(`${f} has no version marker (release.js expects one)`);
  const set = new Set([...vs, Number(cleaned), Number(web), Number(fallback), ...Object.values(others).flat()]);
  if (set.size !== 1) problems.push(`?v= markers ${[...new Set(vs)].join('/')} · __cleaned_v${cleaned} · version.json web ${web} · app.js FALLBACK ${fallback} · ` + Object.entries(others).map(([f, a]) => `${f} ${[...new Set(a)].join('/')}`).join(' · '));
  // every local script/stylesheet/icon/manifest reference in index.html carries a marker
  for (const m of html.matchAll(/(?:src|href)="([^"#][^"]*)"/g)) {
    const u = m[1];
    if (/^(https?:|data:|mailto:)/.test(u)) continue;
    if (!/\.(js|css|svg|json|png|webmanifest)(\?|$)/.test(u)) continue;
    if (!/\?v=\d+/.test(u)) problems.push('no ?v= marker: ' + u);
  }
  contract('every cache-busting marker carries the same version, and every shipped asset has one', problems);
}

// ---------------------------------------------------------------- 3. the two Supabase configs are one
{
  const c = (re, s) => (s.match(re) || [])[1];
  const url1 = c(/SUPABASE_URL\s*=\s*'([^']+)'/, src['js/cloud.js']), url2 = c(/SUPABASE_URL\s*=\s*'([^']+)'/, admin);
  const key1 = c(/SUPABASE_ANON_KEY\s*=\s*'([^']+)'/, src['js/cloud.js']), key2 = c(/SUPABASE_KEY\s*=\s*'([^']+)'/, admin);
  const problems = [];
  if (!url1 || url1 !== url2) problems.push(`URL: cloud.js ${url1} vs admin.html ${url2}`);
  if (!key1 || key1 !== key2) problems.push(`key: cloud.js ${key1 && key1.slice(0, 18)}… vs admin.html ${key2 && key2.slice(0, 18)}…`);
  if (key1 && !/^sb_publishable_/.test(key1)) problems.push('cloud.js key is not a publishable key');
  contract('admin.html and cloud.js point at the same Supabase project with the same publishable key', problems);
}

// ---------------------------------------------------------------- 4. tables, RPCs and buckets the clients use exist in the schema history
{
  const clients = src['js/cloud.js'] + src['js/app.js'] + src['js/foodai.js'] + src['js/update.js'] + admin;
  const used = { table: new Set(), rpc: new Set(), bucket: new Set() };
  for (const m of clients.matchAll(/\.from\(['"]([\w-]+)['"]\)/g)) used.table.add(m[1]);
  for (const m of clients.matchAll(/\.rpc\(['"](\w+)['"]/g)) used.rpc.add(m[1]);
  for (const m of clients.matchAll(/storage\s*\.from\(['"]([\w-]+)['"]\)/g)) used.bucket.add(m[1]);
  // a table named through a const — `const TABLE = 'vault_data'` … `.from(TABLE)` — counts too
  for (const m of clients.matchAll(/const\s+([A-Z_]\w*)\s*=\s*'([\w-]+)'/g)) {
    if (new RegExp('storage\\s*\\.from\\(' + m[1] + '\\)').test(clients)) used.bucket.add(m[2]);
    else if (new RegExp('\\.from\\(' + m[1] + '\\)').test(clients)) used.table.add(m[2]);
  }
  used.table.delete('objects');   // storage.objects is Supabase's, not ours
  // replay the migrations in order: the LAST statement about a name wins
  const dir = path.join(root, 'backend/migrations');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
  const state = { table: {}, rpc: {}, bucket: {}, cols: {} };
  const trigFn = {};   // trigger function → the old./new. columns its body reads
  const problems = [];
  for (const f of files) {
    const sql = fs.readFileSync(path.join(dir, f), 'utf8');
    // columns: from the CREATE TABLE body (one column per line) and every ADD COLUMN since
    for (const m of sql.matchAll(/create table(?: if not exists)?\s+(?:public\.)?(\w+)\s*\(([\s\S]*?)^\)/gim)) {
      const cols = new Set();
      for (const line of m[2].split(/\r?\n/)) { const c = line.trim().match(/^"?([a-z_]\w*)"?\s+\w/i); if (c && !/^(primary|unique|check|constraint|foreign|references|like)$/i.test(c[1])) cols.add(c[1].toLowerCase()); }
      state.cols[m[1].toLowerCase()] = cols;
    }
    for (const m of sql.matchAll(/alter table\s+(?:public\.)?(\w+)\s+add column(?: if not exists)?\s+"?(\w+)"?/gi)) (state.cols[m[1].toLowerCase()] = state.cols[m[1].toLowerCase()] || new Set()).add(m[2].toLowerCase());
    // a trigger function's body names columns of the row it fires on; they must exist on the
    // table the trigger is attached to AT THIS POINT of the replay (20 read old.version two files before 22 added it)
    for (const m of sql.matchAll(/create(?: or replace)? function\s+(?:public\.)?(\w+)\s*\(\s*\)\s*returns trigger[\s\S]*?\$\$([\s\S]*?)\$\$/gi)) trigFn[m[1].toLowerCase()] = new Set([...m[2].matchAll(/\b(?:old|new)\.(\w+)/gi)].map((x) => x[1].toLowerCase()));
    for (const m of sql.matchAll(/create(?: or replace)? trigger\s+\w+[\s\S]*?\bon\s+(?:public\.)?(\w+)[\s\S]*?execute (?:function|procedure)\s+(?:public\.)?(\w+)\s*\(/gi)) {
      const refs = trigFn[m[2].toLowerCase()], cols = state.cols[m[1].toLowerCase()];
      if (refs && cols) for (const c of refs) if (!cols.has(c)) problems.push(`${f}: trigger on ${m[1]} runs ${m[2]}(), which reads ${c} — a column ${m[1]} does not have at that point of the replay`);
    }
    for (const m of sql.matchAll(/\b(create table(?: if not exists)?|drop table(?: if exists)?)\s+(?:public\.)?(\w+)/gi)) state.table[m[2].toLowerCase()] = /^create/i.test(m[1]);
    for (const m of sql.matchAll(/\b(create(?: or replace)? function|drop function(?: if exists)?)\s+(?:public\.)?(\w+)\s*\(/gi)) state.rpc[m[2].toLowerCase()] = /^create/i.test(m[1]);
    for (const m of sql.matchAll(/storage\.buckets[\s\S]{0,300}?'([\w-]+)'/g)) state.bucket[m[1]] = true;
  }
  for (const kind of ['table', 'rpc', 'bucket']) for (const n of used[kind]) if (!state[kind][n]) problems.push(`${kind} "${n}" is used by a client but no migration leaves it in place`);
  contract('every Supabase table / RPC / bucket the clients call exists after replaying backend/migrations in order, and every trigger reads columns its table has by then', problems);
}

// ---------------------------------------------------------------- 5. i18n: every literal key exists in BOTH dictionaries, and the dictionaries match
{
  const app = src['js/i18n.js'].split(/\r?\n/);
  const range = (start) => {
    const s = app.findIndex((l) => l.startsWith(start));
    let e = -1; for (let i = s + 1; i < app.length; i++) if (/^  \},?\s*$/.test(app[i])) { e = i; break; }
    const keys = new Set();
    // keys at line start AND several per line (`a: 'x', b: 'y',`), quoted or bare
    for (let i = s + 1; i < e; i++) for (const m of app[i].matchAll(/(?:^\s*|[{,]\s*)'?([A-Za-z0-9_]+)'?\s*:\s*['"`]/g)) keys.add(m[1]);
    return keys;
  };
  const en = range('  en: {'), ar = range('  ar: {');
  const problems = [];
  const onlyEn = [...en].filter((k) => !ar.has(k)), onlyAr = [...ar].filter((k) => !en.has(k));
  if (onlyEn.length) problems.push('EN only: ' + onlyEn.join(', '));
  if (onlyAr.length) problems.push('AR only: ' + onlyAr.join(', '));
  const usedKeys = new Set(), prefixes = new Set();
  for (const f of JS) for (const m of src[f].matchAll(/\b(?:t|tr)\(\s*'([A-Za-z0-9_]+)'\s*([+,)])/g)) {
    // t('cat_' + x) is a PREFIX: every key under it must exist in both dictionaries
    if (m[2] === '+') prefixes.add(m[1]); else usedKeys.add(m[1]);
  }
  // keys that reach t() by other routes: the static nav's data-t attributes (index.html),
  // health.js's METRICS label/unit fields, and storage.js's F('key') reminder texts
  for (const m of html.matchAll(/data-t="([A-Za-z0-9_]+)"/g)) usedKeys.add(m[1]);
  for (const m of src['js/health.js'].matchAll(/\b(?:label|unit):\s*'([A-Za-z0-9_]+)'/g)) if (m[1] !== 'percent') usedKeys.add(m[1]);
  for (const m of src['js/storage.js'].matchAll(/\bF\(\s*'([A-Za-z0-9_]+)'/g)) usedKeys.add(m[1]);
  const missing = [...usedKeys].filter((k) => !en.has(k) || !ar.has(k));
  if (missing.length) problems.push('used but missing from a dictionary: ' + missing.join(', '));
  for (const p of prefixes) {
    const a = [...en].filter((k) => k.startsWith(p)).sort().join(','), b = [...ar].filter((k) => k.startsWith(p)).sort().join(',');
    if (!a) problems.push(`prefix t('${p}' + …) has no keys`); else if (a !== b) problems.push(`prefix '${p}' keys differ between en and ar`);
  }
  contract(`i18n: ${usedKeys.size} literal keys + ${prefixes.size} prefixes resolve in both dictionaries (en ${en.size} / ar ${ar.size})`, problems);
}

// ---------------------------------------------------------------- 6. views: every navigate() target has a section, every section a renderer
{
  const sections = new Set([...html.matchAll(/<section class="view[^"]*" data-view="([\w-]+)"/g)].map((m) => m[1]));
  const targets = new Set();
  for (const f of JS) for (const m of src[f].matchAll(/navigate\(\s*'([\w-]+)'/g)) targets.add(m[1]);
  // reminder tap destinations (DB.notif.destFor) name views as data and reach navigate() unchanged
  for (const m of src['js/storage.js'].matchAll(/\bview:\s*'([\w-]+)'/g)) targets.add(m[1]);
  const rv = src['js/app.js'].slice(src['js/app.js'].indexOf('function renderView('));
  const body = rv.slice(0, rv.search(/\r?\nfunction /));
  const cases = new Set([...body.matchAll(/case '([\w-]+)':/g)].map((m) => m[1]));
  const problems = [];
  for (const v of targets) if (!sections.has(v)) problems.push(`navigate('${v}') but index.html has no <section data-view="${v}">`);
  for (const v of sections) if (!cases.has(v)) problems.push(`<section data-view="${v}"> has no case in renderView()`);
  // the bottom nav's buttons and navigate()'s navMap (which tab stays lit) are the same vocabulary
  const navBtns = new Set([...html.matchAll(/class="nav-btn[^"]*" data-view="([\w-]+)"/g)].map((m) => m[1]));
  const nm = src['js/app.js'].match(/const navMap = \{([\s\S]*?)\};/);
  if (!nm) problems.push('app.js has no navMap literal');
  else {
    const navMap = {};
    for (const m of nm[1].replace(/\/\/[^\n]*/g, '').matchAll(/'?([\w-]+)'?\s*:\s*'([\w-]+)'/g)) navMap[m[1]] = m[2];
    for (const v of navBtns) if (!sections.has(v)) problems.push(`bottom-nav button data-view="${v}" has no <section>`);
    for (const v of sections) if (!(v in navMap)) problems.push(`navMap has no entry for view '${v}' — no tab stays lit there`);
    for (const k of Object.keys(navMap)) { if (!sections.has(k)) problems.push(`navMap names '${k}', which has no <section>`); if (!navBtns.has(navMap[k])) problems.push(`navMap lights tab '${navMap[k]}' for '${k}', but the bottom nav has no such button`); }
  }
  contract('views: every navigate() target and reminder destination has a <section>, every <section> a renderView case and a navMap entry, and navMap lights only real tabs', problems);
}

// ---------------------------------------------------------------- 7. custom events: every vault:* event has a sender and a listener
{
  const sent = new Set(), heard = new Set();
  for (const f of JS) {
    for (const m of src[f].matchAll(/CustomEvent\(\s*'(vault:[\w-]+)'/g)) sent.add(m[1]);
    for (const m of src[f].matchAll(/addEventListener\(\s*'(vault:[\w-]+)'/g)) heard.add(m[1]);
  }
  const problems = [];
  for (const e of sent) if (!heard.has(e)) problems.push(`${e} is dispatched but nothing listens`);
  for (const e of heard) if (!sent.has(e)) problems.push(`${e} is listened for but never dispatched`);
  contract('every vault:* event is both dispatched and listened for', problems);
}

// ---------------------------------------------------------------- 8. localStorage keys: one registry, no stray literals
{
  const reg = src['js/cloud.js'].match(/window\.VAULT_KEYS\s*=\s*Object\.freeze\(\{([\s\S]*?)\}\);/);
  const problems = [];
  if (!reg) problems.push('cloud.js has no window.VAULT_KEYS registry');
  else {
    const values = [...reg[1].matchAll(/:\s*'([^']+)'/g)].map((m) => m[1]);
    const registryText = reg[0];
    for (const f of [...JS]) {
      const body = f === 'js/cloud.js' ? src[f].replace(registryText, '') : src[f];
      const code = body.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');   // comments may name a key
      for (const v of values) {
        const re = new RegExp("['\"`]" + v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + "(?:[^'\"`]*)?['\"`]", 'g');
        const hits = [...code.matchAll(re)].map((m) => m[0]);
        // a prefix key legitimately appears as 'vault_img_' + id; a literal that merely STARTS with a
        // registered value but continues ('vault_img_at_') is a different key and is checked on its own
        for (const h of hits) { const inner = h.slice(1, -1); if (values.includes(inner)) problems.push(`${f}: literal ${h} — use VAULT_KEYS`); }
      }
    }
    // the other direction: a key-shaped literal that is NOT in the registry at all.
    // Only literals that actually reach Web Storage count — directly on a
    // localStorage/sessionStorage line, or through a const/var/let that a
    // storage call later uses (a table name like 'vault_data' is not a key).
    for (const f of JS) {
      const code = src[f].replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
      const storageIdents = new Set([...code.matchAll(/(?:localStorage|sessionStorage)\.(?:getItem|setItem|removeItem)\(\s*([A-Za-z_$][\w$]*)/g)].map((m) => m[1]));
      for (const line of code.split(/\r?\n/)) {
        for (const m of line.matchAll(/['"`]((?:vault[._]|gym_tracker|foodai_|hc_)[\w.]*)['"`]/g)) {
          const lit = m[1];
          if (values.includes(lit)) continue;
          if (f === 'js/cloud.js' && registryText.includes(m[0])) continue;
          const onStorageLine = /(?:localStorage|sessionStorage)\./.test(line);
          const assigned = (line.match(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/) || [])[1];
          if (onStorageLine || (assigned && storageIdents.has(assigned))) problems.push(`${f}: unregistered key literal '${lit}' — add it to VAULT_KEYS`);
        }
      }
    }
    // a key DERIVED from another (`STORAGE_KEY + '__corrupt'`) is a second spelling the registry cannot see
    for (const f of JS) for (const m of src[f].matchAll(/(?:STORAGE_KEY|VAULT_KEYS\.\w+)\s*\+\s*'(_+\w*)'/g)) problems.push(`${f}: key derived as ${m[0]} — register it in VAULT_KEYS instead`);
    const regObj = {}; for (const m of reg[1].matchAll(/\b(\w+):\s*'([^']+)'/g)) regObj[m[1]] = m[2];
    if (regObj.corrupt !== regObj.store + '__corrupt') problems.push(`VAULT_KEYS.corrupt ('${regObj.corrupt}') is not VAULT_KEYS.store + '__corrupt' — an existing user's quarantined copy would not be found`);
    // imgPrune sweeps every key starting with VAULT_KEYS.img: no OTHER registry value may start with it
    for (const [k, v] of Object.entries(regObj)) if (k !== 'img' && k !== 'imgAt' && v.startsWith(regObj.img)) problems.push(`VAULT_KEYS.${k} ('${v}') starts with VAULT_KEYS.img — imgPrune would delete it`);
    // index.html's pre-paint scripts run BEFORE cloud.js and must spell the mirror key
    // themselves — so that one literal is checked against the registry instead.
    const ui = (reg[1].match(/\bui:\s*'([^']+)'/) || [])[1];
    const inHtml = [...html.matchAll(/localStorage\.getItem\('([^']+)'\)/g)].map((m) => m[1]);
    for (const k of inHtml) if (k !== ui) problems.push(`index.html reads localStorage key '${k}' but the registry's ui key is '${ui}'`);
  }
  contract('localStorage keys come from the VAULT_KEYS registry in cloud.js — no literal copies elsewhere', problems);
}

// ---------------------------------------------------------------- 9. Worker error strings are ones the client can translate
{
  const worker = exists('backend/worker/gemini-worker.js') ? read('backend/worker/gemini-worker.js') : '';
  // the `{ error: '…' }` bodies only — not console.error('…:', x) text
  const errs = [...worker.matchAll(/[{,(]\s*error:\s*'([^'\n]+)'/g)].map((m) => m[1]);
  const reSrc = (src['js/foodai.js'].match(/const WORKER_ERR_RE\s*=\s*(\/.+\/[a-z]*);/) || [])[1];
  const problems = [];
  if (!reSrc) problems.push('foodai.js has no WORKER_ERR_RE');
  else {
    const re = new Function('return ' + reSrc)();
    for (const e of new Set(errs)) if (!re.test(e.toLowerCase().replace(/_/g, ' '))) problems.push(`worker error '${e}' has no client translation`);
  }
  contract('every error string the Worker can return is one foodai.friendlyErr translates', problems);
}

// ---------------------------------------------------------------- 10. one blob validator, one week start
{
  const problems = [];
  const vb = src['js/cloud.js'].slice(src['js/cloud.js'].indexOf('function validateBlob('), src['js/cloud.js'].indexOf('function validateBlob(') + 900);
  if (!/DB\._validateBlob/.test(vb)) problems.push('cloud.js validateBlob does not delegate to DB._validateBlob — two validators drift');
  if (!/^const WEEK_START\s*=/m.test(src['js/storage.js'])) problems.push('storage.js has no WEEK_START');
  if (/\[0, 1, 2, 3, 4, 5, 6\]/.test(src['js/app.js'])) problems.push('app.js still builds a week with a literal [0..6] — use weekOrder()');
  contract('the blob has one validator (storage.js) and the week one start (storage.js WEEK_START)', problems);
}

// ---------------------------------------------------------------- 11. the APK's numbers agree everywhere
{
  const problems = [];
  const gradle = exists('android/app/build.gradle') ? read('android/app/build.gradle') : '';
  const code = (gradle.match(/versionCode\s+(\d+)/) || [])[1], name = (gradle.match(/versionName\s+"([^"]+)"/) || [])[1];
  const apk = JSON.parse(read('version.json')).apk || {};
  if (gradle && String(apk.build) !== String(code)) problems.push(`version.json apk.build ${apk.build} vs build.gradle versionCode ${code}`);
  if (gradle && String(apk.version) !== String(name)) problems.push(`version.json apk.version ${apk.version} vs build.gradle versionName ${name}`);
  // update.js ends its native check on `typeof apk.build !== 'number'` — a quoted build passes a string compare and silently disables the banner
  if (typeof apk.build !== 'number') problems.push(`version.json apk.build must be a JSON number (update.js requires typeof 'number'), got ${JSON.stringify(apk.build)}`);
  if (typeof apk.version !== 'string') problems.push(`version.json apk.version must be a string, got ${JSON.stringify(apk.version)}`);
  const capRoot = 'capacitor.config.json', capCopy = 'android/app/src/main/assets/capacitor.config.json';
  if (exists(capRoot) && exists(capCopy) && read(capRoot).replace(/\s+/g, '') !== read(capCopy).replace(/\s+/g, '')) {
    console.log('  ! capacitor.config.json differs from the copy inside android/app/src/main/assets — run `npm run sync` before the next APK build (not a failure: the web release does not ship it)');
  }
  contract('version.json apk.build/apk.version equal build.gradle versionCode/versionName', problems);
}

// ---------------------------------------------------------------- 11b. the published APK fingerprint is the real one
/* The APK is signed with the Android DEBUG key — the one that ships with the
   SDK and sits on every developer machine on earth — so the signature proves
   nothing about who built it. The published SHA-256 is the only thing a user
   can actually check the download against.

   ⚠️ A HASH THAT DOES NOT MATCH THE FILE IS WORSE THAN NO HASH: it tells the
   user a tampered binary is genuine. So it is recomputed from the bytes on
   every commit, and both places that publish it must agree with them. */
{
  const problems = [];
  const apkPath = 'download/THE-VAULT.apk';
  if (!exists(apkPath)) {
    problems.push('download/THE-VAULT.apk is missing');
  } else {
    const real = require('crypto').createHash('sha256').update(fs.readFileSync(apkPath)).digest('hex');
    const declared = (JSON.parse(read('version.json')).apk || {}).sha256 || '';
    if (!declared) problems.push('version.json apk.sha256 is missing — publish the fingerprint of the binary you ship');
    else if (declared !== real) problems.push(`version.json apk.sha256 says ${declared.slice(0, 16)}… but the file hashes to ${real.slice(0, 16)}…`);
    const sidecarPath = apkPath + '.sha256';
    if (!exists(sidecarPath)) {
      problems.push('download/THE-VAULT.apk.sha256 is missing');
    } else {
      const sidecar = read(sidecarPath).trim().split(/\s+/)[0] || '';
      if (sidecar !== real) problems.push(`the .sha256 sidecar says ${sidecar.slice(0, 16)}… but the file hashes to ${real.slice(0, 16)}…`);
    }
  }
  contract('the published APK fingerprint equals the bytes of the shipped binary', problems);
}

// ---------------------------------------------------------------- 12. index.html preconnects to the project cloud.js talks to
{
  const url = (src['js/cloud.js'].match(/SUPABASE_URL\s*=\s*'([^']+)'/) || [])[1] || '';
  const host = url.replace(/^https?:\/\//, '');
  const pre = [...html.matchAll(/rel="(?:preconnect|dns-prefetch)" href="https:\/\/([^"/]+)"/g)].map((m) => m[1]).filter((h) => /supabase\.co$/.test(h));
  const problems = pre.filter((h) => h !== host).map((h) => `index.html preconnects to ${h}, cloud.js uses ${host}`);
  contract('index.html preconnects to the same Supabase host cloud.js uses', problems);
}

// ---------------------------------------------------------------- 13. the two exercise-name maps cover every seed exercise, and each other
{
  const cat = src['js/catalog.js'];
  const mapKeys = (name) => {
    const i = cat.indexOf('const ' + name + ' = {'); if (i < 0) return null;
    const body = cat.slice(i, cat.indexOf('\n};', i));
    return new Set([...body.matchAll(/^\s*'([^']+)':\s*'/gm)].map((m) => m[1]));
  };
  const a = mapKeys('EXERCISE_NAME_AR'), b = mapKeys('EXERCISE_NAME_AR_FULL');
  const seeds = new Set([...src['js/storage.js'].matchAll(/^\s*\{\s*name:\s*'([^']+)'/gm)].map((m) => m[1]));
  const problems = [];
  if (!a || !b) problems.push('a name map is missing from js/app.js');
  else {
    for (const k of a) if (!b.has(k)) problems.push(`'${k}' has a transliteration but no translation (EXERCISE_NAME_AR_FULL)`);
    for (const k of b) if (!a.has(k)) problems.push(`'${k}' has a translation but no transliteration (EXERCISE_NAME_AR)`);
    for (const k of seeds) if (!a.has(k) || !b.has(k)) problems.push(`seed exercise '${k}' is missing from a name map`);
  }
  contract(`exercise names: ${seeds.size} seed exercises have both a transliteration and a translation, and the two maps match`, problems);
}

// ---------------------------------------------------------------- 14. RPC argument names match the SQL parameter names (PostgREST resolves by NAME)
{
  const dir = path.join(root, 'backend/migrations');
  let sql = '';
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort((a, b) => parseInt(a, 10) - parseInt(b, 10))) sql += '\n' + fs.readFileSync(path.join(dir, f), 'utf8');
  const fns = {};   // name → [param-name lists], every overload that survives replay
  for (const m of sql.matchAll(/create(?: or replace)? function\s+(?:public\.)?(\w+)\s*\(([^)]*)\)/gi)) {
    const params = m[2].split(',').map((p) => p.trim()).filter(Boolean).map((p) => p.replace(/^(in|out|inout)\s+/i, '').split(/\s+/)[0].toLowerCase());
    (fns[m[1].toLowerCase()] = fns[m[1].toLowerCase()] || []).push(params);
  }
  const clients = { 'js/cloud.js': src['js/cloud.js'], 'js/app.js': src['js/app.js'], 'js/foodai.js': src['js/foodai.js'], 'admin.html': admin };
  const problems = []; let checked = 0;
  for (const [f, s] of Object.entries(clients)) {
    for (const m of s.matchAll(/\.rpc\(\s*['"](\w+)['"]\s*(?:,\s*(\{[^}]*\}|[A-Za-z_$][\w$.]*))?/g)) {
      const name = m[1].toLowerCase(), defs = fns[name];
      if (!defs) { problems.push(`${f}: rpc('${name}') has no definition in the migrations`); continue; }
      if (!m[2] || !m[2].startsWith('{')) continue;            // arguments built elsewhere: checked by contract 4 (exists) only
      const args = m[2].slice(1, -1).split(',').map((a) => a.trim()).filter(Boolean).map((a) => a.split(':')[0].trim().replace(/['"]/g, '').toLowerCase());
      checked++;
      if (!defs.some((p) => p.length === args.length && args.every((a) => p.includes(a)))) problems.push(`${f}: rpc('${name}', {${args.join(', ')}}) matches no overload — SQL has ${defs.map((p) => '(' + p.join(', ') + ')').join(' | ')}`);
    }
  }
  contract(`every rpc() call's argument names match a surviving SQL overload (${checked} calls with literal arguments)`, problems);
}

// ---------------------------------------------------------------- 15. js/health.js calls only methods HealthConnectPlugin.kt declares
{
  const kt = exists('android/app/src/main/java/com/moath/thevault/HealthConnectPlugin.kt') ? read('android/app/src/main/java/com/moath/thevault/HealthConnectPlugin.kt') : '';
  const methods = new Set([...kt.matchAll(/^[^\S\r\n]*@PluginMethod\s*\r?\n\s*fun\s+(\w+)\s*\(/gm)].map((m) => m[1]));
  const calls = new Set([...src['js/health.js'].matchAll(/plugin\(\)\.(\w+)\(/g)].map((m) => m[1]));
  const problems = kt ? [...calls].filter((c) => !methods.has(c)).map((c) => `js/health.js calls plugin().${c}() but the Kotlin plugin has no @PluginMethod ${c}`) : [];
  contract(`js/health.js calls only @PluginMethods the native plugin declares (${calls.size} calls)`, problems);
}

// ---------------------------------------------------------------- 16. the Console counts the SAME week as the app
// storage.js WEEK_START is the app's one week start (contract 10). The Console has
// three more copies of that decision — the SQL anchor in admin_user_stats(), the
// two client-side week computations in admin.html, and the captions that name the
// day. Migration 19 said Saturday while the app said Sunday, and the same user
// read two different adherence figures on the same morning.
{
  const problems = [];
  const ws = Number((src['js/storage.js'].match(/^const WEEK_START\s*=\s*(\d)/m) || [])[1]);
  const AR_DAY = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const ANCHOR_SQL = { 0: 'current_date - extract(dow from current_date)::int', 6: 'current_date - ((extract(dow from current_date)::int + 1) % 7)' };
  const ANCHOR_JS = { 0: /getDate\(\)\s*-\s*(\w+)\.getDay\(\)\)/, 6: /getDate\(\)\s*-\s*\(\((\w+)\.getDay\(\)\s*\+\s*1\)\s*%\s*7\)\)/ };
  if (!(ws in ANCHOR_SQL)) problems.push(`WEEK_START = ${ws} — this contract knows the Sunday (0) and Saturday (6) anchors only; teach it the new one`);
  else {
    // the SQL: the last migration (replay order) that defines admin_user_stats decides
    const dir = path.join(root, 'backend/migrations');
    let def = null, from = null;
    for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort((a, b) => parseInt(a, 10) - parseInt(b, 10))) {
      const sql = fs.readFileSync(path.join(dir, f), 'utf8');
      const i = sql.search(/create(?: or replace)? function\s+(?:public\.)?admin_user_stats\s*\(/i);
      if (i >= 0) { def = sql.slice(i); from = f; }
    }
    if (!def) problems.push('no migration defines admin_user_stats()');
    else if (!def.includes(ANCHOR_SQL[ws])) problems.push(`${from}: admin_user_stats() does not anchor its week on day ${ws} — expected "${ANCHOR_SQL[ws]}"`);
    // the two client-side week starts in admin.html (weekStartDate + the plan-vs-done grid)
    const jsSites = [...admin.matchAll(/getDate\(\)\s*-\s*[^;]*getDay\(\)[^;]*;/g)].map((m) => m[0]);
    if (jsSites.length !== 2) problems.push(`admin.html has ${jsSites.length} week-start computations (expected 2: weekStartDate and the plan-vs-done grid)`);
    for (const site of jsSites) if (!ANCHOR_JS[ws].test(site)) problems.push(`admin.html week start does not begin on day ${ws}: ${site.trim()}`);
    // the captions name the day
    for (const m of admin.matchAll(/الأسبوع من ([\u0600-\u06FF]+)/g)) if (m[1] !== AR_DAY[ws]) problems.push(`admin.html caption says the week starts on ${m[1]}, the app says ${AR_DAY[ws]}`);
    for (const m of admin.matchAll(/تفرغ كل ([\u0600-\u06FF]+)/g)) if (m[1] !== AR_DAY[ws].replace(/^ال/, '')) problems.push(`admin.html says the list empties every ${m[1]}, the week starts on ${AR_DAY[ws]}`);
  }
  contract(`the Console counts the app's week (WEEK_START ${ws}): the admin_user_stats() anchor, both admin.html week starts and every caption agree`, problems);
}

// ---------------------------------------------------------------- 17. the static DOM app.js assumes (index.html's chrome)
// The bottom nav, the modal root, the toast, the food FAB, .app, .main and the
// theme-color meta are static HTML that no template emits; JS queries them by
// name, and `$('#bottom-nav').addEventListener` runs at top level with no guard.
{
  const problems = [];
  const js = JS.map((f) => src[f]).join('\n');
  const stripped = js.replace(/\/\/[^\n]*/g, '');
  const ids = new Set(), classes = new Set();
  for (const m of stripped.matchAll(/(?:\$|getElementById|querySelector)\(\s*'#?([\w-]+)'\s*\)/g)) ids.add(m[1]);
  for (const m of stripped.matchAll(/(?:\$\$|\$|querySelectorAll|querySelector)\(\s*'\.([\w-]+)'\s*\)/g)) classes.add(m[1]);
  const emitsId = (id) => new RegExp('id=\\"' + id + '\\"|\\bid:\\s*\'' + id + '\'|\\.id\\s*=\\s*\'' + id + '\'').test(js);
  // emitted by JS when the token is named anywhere other than a '.x' query literal —
  // a class attribute (`class="sfp-tab${…}"`), a classList call, or `moved ? 'is-moved' : ''`
  const emitsClass = (c) => (stripped.match(new RegExp('\\b' + c + '\\b', 'g')) || []).length > (stripped.match(new RegExp('[\'"`]\\.' + c + '[\'"`]', 'g')) || []).length;
  for (const id of ids) if (!emitsId(id) && !new RegExp('id=\\"' + id + '\\"').test(html)) problems.push(`JS queries #${id}, which no template emits and index.html does not have`);
  for (const c of classes) if (!emitsClass(c) && !new RegExp('class=\\"[^\\"]*\\b' + c + '\\b').test(html)) problems.push(`JS queries .${c}, which no template emits and index.html does not have`);
  if (/meta\[name="theme-color"\]/.test(js) && !/<meta name="theme-color"/.test(html)) problems.push('JS updates meta[name="theme-color"] but index.html has no such meta');
  contract(`the static DOM the scripts query (${ids.size} ids, ${classes.size} classes) exists — in index.html when no template emits it`, problems);
}

// ---------------------------------------------------------------- 18. client_errors accepts every kind the app reports
{
  const dir = path.join(root, 'backend/migrations');
  let kinds = null, from = null;
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort((a, b) => parseInt(a, 10) - parseInt(b, 10))) {
    const sql = fs.readFileSync(path.join(dir, f), 'utf8');
    for (const m of sql.matchAll(/kind\s+(?:text\s+not\s+null\s+)?check\s*\(\s*kind\s+in\s*\(([^)]*)\)|check\s*\(\s*kind\s+in\s*\(([^)]*)\)/gi)) { kinds = new Set([...(m[1] || m[2]).matchAll(/'([^']+)'/g)].map((x) => x[1])); from = f; }
  }
  const problems = [];
  if (!kinds) problems.push('no migration constrains client_errors.kind');
  else for (const f of JS) for (const m of src[f].matchAll(/reportError\(\s*'([\w-]+)'/g)) if (!kinds.has(m[1])) problems.push(`${f}: reportError('${m[1]}', …) — ${from} only accepts ${[...kinds].join(', ')}; the insert is refused and silently dropped`);
  contract(`client_errors accepts every reportError() kind the scripts send (${kinds ? [...kinds].length : 0} kinds, ${from})`, problems);
}

// ---------------------------------------------------------------- 19. a module app.js paints around (typeof X ? X.y() : '') redraws once it exists
{
  const problems = [];
  const mods = new Set([...src['js/app.js'].matchAll(/typeof (\w+) !== 'undefined' \? \1\./g)].map((m) => m[1]));
  const file = { Health: 'js/health.js', Notify: 'js/notify.js', FoodAI: 'js/foodai.js', VaultUpdate: 'js/update.js' };
  for (const mod of mods) {
    const f = file[mod]; if (!f) { problems.push(`no file known for module ${mod}`); continue; }
    const after = src[f].slice(src[f].indexOf('window.' + mod + ' ='));
    if (!/refreshActive\(\)|renderView\(/.test(after)) problems.push(`${f}: app.js's init() renders before this file exists and its template asks typeof ${mod} — nothing after window.${mod} = … redraws the view`);
  }
  contract(`modules loaded after app.js redraw what init() painted without them (${[...mods].join(', ') || 'none'})`, problems);
}

// ---------------------------------------------------------------- 20. the two background colours, in all four places
{
  const css = read('styles.css');
  const dark = (css.match(/:root, body\.theme-dark[\s\S]*?--bg:\s*(#[0-9a-f]{6})/i) || [])[1];
  const light = (css.match(/body\.theme-light[\s\S]*?--bg:\s*(#[0-9a-f]{6})/i) || [])[1];
  const problems = [];
  if (!dark || !light) problems.push(`styles.css --bg not found (dark ${dark}, light ${light})`);
  else {
    const meta = (html.match(/<meta name="theme-color" content="(#[0-9a-f]{6})"/i) || [])[1];
    if (meta !== dark) problems.push(`index.html static theme-color ${meta} ≠ styles.css dark --bg ${dark}`);
    for (const [name, text] of [['index.html pre-paint', html], ['js/ui.js applyTheme', src['js/ui.js']]]) {
      const m = text.match(/theme === 'light' \? '(#[0-9a-f]{6})' : '(#[0-9a-f]{6})'/i);
      if (!m) problems.push(`${name}: no "theme === 'light' ? '#…' : '#…'" literal`);
      else { if (m[1] !== light) problems.push(`${name}: light ${m[1]} ≠ styles.css ${light}`); if (m[2] !== dark) problems.push(`${name}: dark ${m[2]} ≠ styles.css ${dark}`); }
    }
  }
  contract(`theme-color tracks --bg exactly: styles.css (${dark}/${light}), the static meta, the pre-paint script and applyTheme agree`, problems);
}

// ---------------------------------------------------------------- 21. the pre-paint mirror's shape is a three-file agreement
{
  const problems = [];
  const pre = html.slice(html.indexOf("localStorage.getItem('"), html.indexOf('</script>', html.indexOf("localStorage.getItem('")));
  const readFields = new Set([...pre.matchAll(/\bui\.(\w+)/g)].map((m) => m[1]));
  const mirror = src['js/storage.js'].slice(src['js/storage.js'].indexOf('function mirrorUi('));
  const written = new Set([...mirror.slice(0, mirror.indexOf('\n}')).matchAll(/\b(\w+):\s*p\.\w+/g)].map((m) => m[1]));
  // ⚠️ THE VIEW SCRIPTS, NOT app.js. applyTheme() and applyLang() — the only two
  // callers of mirrorUi() — moved to js/ui.js in v360, and this contract caught
  // it LOUDLY, which is the whole difference between contract 21 and the silent
  // failure contract 24 was one release away from. It reads VIEWS now.
  const viewSrc = VIEWS.map((f) => src[f]).join('\n');
  for (const m of viewSrc.matchAll(/mirrorUi\(\{\s*(\w+)/g)) written.add(m[1]);
  for (const f of readFields) if (!written.has(f)) problems.push(`index.html's pre-paint reads ui.${f}, which mirrorUi() never writes`);
  if (!/'theme-' \+ ui\.theme/.test(pre)) problems.push("index.html's pre-paint no longer builds 'theme-' + ui.theme");
  if (!/'theme-' \+ theme/.test(viewSrc)) problems.push("applyTheme() no longer builds 'theme-' + theme");
  for (const t of ['dark', 'light']) if (!new RegExp('body\\.theme-' + t + '\\b').test(read('styles.css'))) problems.push(`styles.css has no body.theme-${t} block`);
  contract(`the pre-paint mirror's fields (${[...readFields].join(', ')}) are written by mirrorUi(), and the theme-<name> class is spelled the same in index.html, js/ui.js and styles.css`, problems);
}

// ---------------------------------------------------------------- 22. the seven glyphs copied outside ICONS are byte-for-byte the masters
{
  const problems = [];
  const app = src['js/catalog.js'];
  const block = app.slice(app.indexOf('const ICONS = {'), app.indexOf('\n};', app.indexOf('const ICONS = {')));
  const icons = {}; for (const m of block.matchAll(/^\s+(\w+):\s*'((?:[^'\\]|\\.)*)',?\s*(?:\/\/.*)?$/gm)) icons[m[1]] = m[2];
  const norm = (x) => x.replace(/\s+/g, ' ').replace(/> </g, '><').trim();
  const nav = html.slice(html.indexOf('<nav class="bottom-nav"'), html.indexOf('</nav>'));
  const navSvgs = [...nav.matchAll(/<svg[^>]*>([\s\S]*?)<\/svg>/g)].map((m) => m[1]);
  const navOrder = [...nav.matchAll(/data-view="(\w+)"/g)].map((m) => ({ workouts: 'calendar', cardio: 'heartPulse', home: 'home', food: 'utensils', sleep: 'moon' })[m[1]]);
  if (navSvgs.length !== navOrder.length) problems.push(`bottom nav: ${navSvgs.length} svgs for ${navOrder.length} buttons`);
  navOrder.forEach((name, i) => { if (navSvgs[i] != null && norm(navSvgs[i]) !== norm(icons[name] || '')) problems.push(`index.html nav glyph #${i + 1} differs from ICONS.${name}`); });
  const upd = [...src['js/update.js'].matchAll(/<svg[^>]*>([\s\S]*?)<\/svg>/g)].map((m) => m[1]);
  ['refresh', 'arrowUp'].forEach((name, i) => { if (upd[i] == null) problems.push(`update.js has no svg #${i + 1} (expected ICONS.${name})`); else if (norm(upd[i]) !== norm(icons[name] || '')) problems.push(`update.js svg #${i + 1} differs from ICONS.${name}`); });
  contract(`the 7 glyphs duplicated outside ICONS (5 in index.html's nav, 2 in update.js) match their masters`, problems);
}

// ---------------------------------------------------------------- 23. every icon name is an ICONS key (a wrong name renders nothing, silently)
{
  const problems = [];
  const app = src['js/catalog.js'];
  const block = app.slice(app.indexOf('const ICONS = {'), app.indexOf('\n};', app.indexOf('const ICONS = {')));
  const keys = new Set([...block.matchAll(/^\s+(\w+):\s*'/gm)].map((m) => m[1]));
  for (const m of app.matchAll(/^ICONS\.(\w+) = ICONS\.(\w+);/gm)) { if (!keys.has(m[2])) problems.push(`alias ICONS.${m[1]} points at missing ICONS.${m[2]}`); keys.add(m[1]); }
  const used = new Map();
  for (const f of JS) {
    const code = src[f].replace(/\/\/[^\n]*/g, '');
    for (const m of code.matchAll(/\b(?:icon|ic)\(\s*'([A-Za-z][\w]*)'/g)) used.set(m[1], f);
    for (const m of code.matchAll(/\b(?:iconName|icon):\s*'([a-z][A-Za-z0-9]*)'/g)) used.set(m[1], f);
  }
  const opts = src['js/storage.js'].match(/const CARDIO_ICON_OPTIONS = \[([^\]]*)\]/);
  if (opts) for (const m of opts[1].matchAll(/'(\w+)'/g)) used.set(m[1], 'js/storage.js CARDIO_ICON_OPTIONS');
  for (const [name, f] of used) if (!keys.has(name)) problems.push(`${f}: icon '${name}' is not an ICONS key`);
  contract(`every icon name in the scripts (${used.size} names) is one of the ${keys.size} ICONS keys`, problems);
}

// ---------------------------------------------------------------- 24. the Worker's caps and origins fit what the clients send
{
  const vm = require('vm');
  const problems = [];
  const worker = read('backend/worker/gemini-worker.js');
  const textCap = Number((worker.match(/text = String\(body\.text \|\| ''\)\.slice\(0, (\d+)\)/) || [])[1]);
  const promptCap = Number((worker.match(/prompt = String\(body\.prompt \|\| ''\)\.slice\(0, (\d+)\)/) || [])[1]);
  if (!textCap || !promptCap) problems.push(`could not read the Worker's text/prompt caps (${textCap}/${promptCap})`);
  else {
    const fa = src['js/foodai.js'];
    // imagePrompt() with the longest note the input allows, evaluated from the source
    const ip = fa.slice(fa.indexOf('function imagePrompt(note) {'), fa.indexOf('\n  }', fa.indexOf('function imagePrompt(note) {')) + 4);
    const noteMax = Number((fa.match(/ai-note-input[^>]*maxlength="(\d+)"/) || [])[1]) || 400;
    let ipLen = -1; try { ipLen = vm.runInNewContext(ip + '; imagePrompt("x".repeat(' + noteMax + ')).length', {}); } catch (e) { problems.push('could not evaluate imagePrompt(): ' + e.message); }
    const vp = fa.slice(fa.indexOf('const VOICE_PROMPT = ['), fa.indexOf(".join(' ');", fa.indexOf('const VOICE_PROMPT = [')) + 11);
    let vpLen = -1; try { vpLen = vm.runInNewContext(vp + '; VOICE_PROMPT.length', {}); } catch (e) { problems.push('could not evaluate VOICE_PROMPT: ' + e.message); }
    const proxy = fa.slice(fa.indexOf('async function analyzeViaProxy('), fa.indexOf('\n  }', fa.indexOf('async function analyzeViaProxy(')));
    if (!/prompt:\s*String\(text/.test(proxy)) problems.push('foodai.js analyzeViaProxy sends the photo instruction as `text` (capped at ' + textCap + ') instead of `prompt`');
    if (ipLen > promptCap) problems.push(`imagePrompt() with a ${noteMax}-char note is ${ipLen} chars — the Worker keeps ${promptCap} of \`prompt\`; the note (the ground truth) is what gets cut`);
    if (vpLen > promptCap) problems.push(`VOICE_PROMPT is ${vpLen} chars — the Worker keeps ${promptCap} of \`prompt\``);
    // ⚠️ THE CONCATENATION, NOT js/app.js. The recipe batch cap lives inside
    // openRecipeEditor, which moved to js/food.js — and a file-scoped match
    // would have returned undefined, `Number(undefined)` is NaN, `if (batch &&
    // …)` is falsy, and this contract would have printed ✓ while checking
    // nothing. It asserts it FOUND the cap now, so it can never go quiet by
    // losing its file again.
    const batch = Number((JS.map((f) => src[f]).join('\n').match(/len \+ line\.length \+ 1 > (\d+)/) || [])[1]);
    if (!batch) problems.push('no recipe batch cap found in any shipped script — this check has gone silent');
    if (batch && batch > textCap) problems.push(`the recipe auto-fill batches up to ${batch} chars of \`text\`; the Worker keeps ${textCap}`);
    // every port a dev server can listen on is an origin the Worker admits
    const ports = new Set();
    const ds = exists('dev-server.js') ? read('dev-server.js') : ''; const dp = (ds.match(/PORT \|\| (\d+)/) || [])[1]; if (dp) ports.add(dp);
    if (exists('.claude/launch.json')) for (const c of (JSON.parse(read('.claude/launch.json')).configurations || [])) if (c.port) ports.add(String(c.port));
    const allowed = new Set([...(worker.match(/const ALLOWED_ORIGINS = new Set\(\[([\s\S]*?)\]\)/) || ['', ''])[1].matchAll(/'([^']+)'/g)].map((m) => m[1]));
    const localRe = (worker.match(/const LOCAL_DEV_ORIGIN = \/(.+)\/;/) || [])[1];
    const admits = (o) => allowed.has(o) || (localRe ? new RegExp(localRe).test(o) : false);
    for (const port of ports) if (!admits('http://localhost:' + port)) problems.push(`a dev server listens on ${port} but the Worker's CORS admits neither http://localhost:${port} nor local origins by pattern — AI calls fail with "Failed to fetch"`);
  }
  contract(`the Worker's caps (text ${textCap}, prompt ${promptCap}) hold the clients' longest instructions, and its CORS admits every dev-server port`, problems);
}

// ---------------------------------------------------------------- 25. .run-nav is emitted once, at the root of the guided screen
// position:sticky can only travel inside its containing block, so the rest bar
// (inserted before .run-nav) and .run-nav itself must be DIRECT children of the
// view. ensureRestBar reports a wrapper at runtime; this refuses it at commit.
{
  const problems = [];
  const lines = src['js/app.js'].split(/\r?\n/);
  const emits = lines.map((l, i) => [l, i + 1]).filter(([l]) => /class="run-nav"/.test(l));
  if (emits.length !== 1) problems.push(`app.js emits class="run-nav" ${emits.length} times (expected 1)`);
  else if (!/^    <div class="run-nav">/.test(emits[0][0])) problems.push(`app.js:${emits[0][1]}: .run-nav is not at the template's root indentation (4 spaces) — a wrapper would be the sticky bar's containing block`);
  const queries = (src['js/app.js'].match(/querySelector\('\.view\.active \.run-nav'\)/g) || []).length;
  if (queries !== 1) problems.push(`app.js queries '.view.active .run-nav' ${queries} times (expected 1: ensureRestBar)`);
  contract('.run-nav is emitted once, as a direct child of the guided view, and queried from one place', problems);
}

// ---------------------------------------------------------------- 26. app.js checks a later module before using it, and never on a boot timer
{
  const problems = [];
  // ⚠️ EVERY SCRIPT THAT LOADS BEFORE THE MODULES, and each line keeps its own
  // FILE. v359 widened this scan from app.js to a concatenation but left the
  // message saying `app.js:${i + 1}` — so a real unguarded call in js/food.js
  // would have been reported at a line number in a file that does not have it.
  // The check was right and the report was a wild goose chase.
  const lines = EARLY.flatMap((f) => src[f].split(/\r?\n/).map((text, i) => [f, i + 1, text]));
  const mods = ['Notify', 'Health', 'FoodAI', 'VaultUpdate'];
  for (const mod of mods) {
    const guard = new RegExp('window\\.' + mod + '\\b|typeof ' + mod + '\\b');
    lines.forEach(([file, no, text], i) => {
      const code = text.replace(/\/\/.*$/, '');
      if (!new RegExp('\\b' + mod + '\\.').test(code) || guard.test(code)) return;
      const back = lines.slice(Math.max(0, i - 20), i).filter(([f]) => f === file).map(([, , x]) => x).join('\n');
      if (!guard.test(back)) problems.push(`${file}:${no}: uses ${mod}. with no window.${mod} / typeof ${mod} check on the line or within the 20 lines above`);
    });
  }
  // the init IIFE: no timer armed at evaluation time may be the thing that waits for a later script
  const init = src['js/app.js'].slice(src['js/app.js'].indexOf('(function init() {'));
  for (const m of init.matchAll(/setTimeout\(\(\) => \{([\s\S]*?)\n  \}, (\d+)\);/g)) if (Number(m[2]) >= 1000 && new RegExp('\\b(' + mods.join('|') + ')\\.').test(m[1])) problems.push(`init(): a ${m[2]} ms timer armed during app.js's evaluation is what reaches ${mods.find((x) => m[1].includes(x + '.'))}. — gate it on afterScripts() instead`);
  contract('app.js checks a later module (Notify/Health/FoodAI/VaultUpdate) before using it, and init() reaches none of them from a timer', problems);
}

// ---------------------------------------------------------------- 27. the catalog tables pullCatalog reads while logged out are anon-readable
{
  const problems = [];
  const dir = path.join(root, 'backend/migrations');
  const anonGrant = {}, anonPolicy = {};
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort((a, b) => parseInt(a, 10) - parseInt(b, 10))) {
    const sql = fs.readFileSync(path.join(dir, f), 'utf8').replace(/--[^\n]*/g, '');
    for (const m of sql.matchAll(/\b(grant|revoke)\s+(?:all|select)(?:\s+privileges)?\s+on\s+(?:table\s+)?public\.(\w+)\s+(?:to|from)\s+([^;]+);/gi)) if (/\banon\b/.test(m[3])) anonGrant[m[2].toLowerCase()] = m[1].toLowerCase() === 'grant';
    for (const m of sql.matchAll(/create policy\s+\S+\s+on\s+public\.(\w+)[\s\S]*?for\s+select\s+to\s+([^\n]+)/gi)) anonPolicy[m[1].toLowerCase()] = /\banon\b/.test(m[2]);
  }
  const c = src['js/cloud.js'];
  const start = c.indexOf('async function pullCatalog()');
  const endRel = c.slice(start).search(/\r?\n  \}\r?\n/);
  const body = endRel < 0 ? '' : c.slice(start, start + endRel);
  if (!body) problems.push('cloud.js: could not delimit pullCatalog()');
  let guarded = '';
  const gi = body.indexOf('if (signedIn) {');
  if (gi >= 0) { let d = 0; for (let i = body.indexOf('{', gi); i < body.length; i++) { if (body[i] === '{') d++; else if (body[i] === '}') { d--; if (!d) { guarded = body.slice(gi, i + 1); break; } } } }
  const open = body.replace(guarded, '');
  for (const m of open.matchAll(/\.from\('(\w+)'\)/g)) if (!anonGrant[m[1]] || !anonPolicy[m[1]]) problems.push(`pullCatalog reads '${m[1]}' without a session, but the migrations give anon ${anonGrant[m[1]] ? 'a grant' : 'no grant'} and ${anonPolicy[m[1]] ? 'a select policy' : 'no select policy'} on it — the read fails on every logged-out boot`);
  contract('every table pullCatalog() reads without a session is anon-readable after the migrations; the rest wait for one', problems);
}

// ---------------------------------------------------------------- 28. a function locked against anon/PUBLIC stays locked
// Postgres grants EXECUTE on a NEW function to PUBLIC, and DROP discards the
// ACL — so `drop function f(); create function f()` silently undoes a revoke
// made three migrations earlier. That happened: 19 re-created admin_user_stats
// that way and handed anon EXECUTE back (the is_admin() gate still raised, so
// nothing was exposed) until 23 re-issued the revoke. Replayed in order, every
// function that was ever locked must still be locked at the end.
{
  const dir = path.join(root, 'backend/migrations');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
  const locked = {};      // fn → true (revoked from anon/PUBLIC) | false (ACL discarded since)
  const everLocked = {};  // fn → the file that first locked it
  const openedBy = {};    // fn → the file that discarded its ACL
  for (const f of files) {
    const sql = fs.readFileSync(path.join(dir, f), 'utf8').replace(/--[^\n]*/g, '');
    const events = [];
    // a revoke naming anon or public — 'revoke all on function f(...) from public, anon'
    for (const m of sql.matchAll(/revoke\s+(?:all|execute)[\s\S]{0,40}?on function\s+(?:public\.)?(\w+)\s*\(([^)]*)\)\s*from\s+([^;]+);/gi)) if (/\b(anon|public)\b/i.test(m[3])) events.push([m.index, m[1].toLowerCase(), 'lock']);
    // anything that gives the function a FRESH acl: a drop, or a create that is not OR REPLACE
    for (const m of sql.matchAll(/drop function(?: if exists)?\s+(?:public\.)?(\w+)\s*\(/gi)) events.push([m.index, m[1].toLowerCase(), 'open']);
    for (const m of sql.matchAll(/create function\s+(?:public\.)?(\w+)\s*\(/gi)) events.push([m.index, m[1].toLowerCase(), 'open']);
    events.sort((a, b) => a[0] - b[0]);
    for (const [, fn, kind] of events) {
      if (kind === 'lock') { locked[fn] = true; if (!everLocked[fn]) everLocked[fn] = f; }
      else if (everLocked[fn] && locked[fn]) { locked[fn] = false; openedBy[fn] = f; }
      else if (everLocked[fn]) openedBy[fn] = f;
    }
  }
  const problems = [];
  for (const fn of Object.keys(everLocked)) if (!locked[fn]) problems.push(`${fn}(): ${everLocked[fn]} revoked EXECUTE from anon/PUBLIC, then ${openedBy[fn]} dropped or re-created it without re-issuing the revoke — Postgres hands EXECUTE back to PUBLIC on the new function`);
  contract(`every function ever locked against anon/PUBLIC is still locked after the replay (${Object.keys(everLocked).length} functions)`, problems);
}

// ---------------------------------------------------------------- 29. the CSP covers every origin the code reaches
// A Content-Security-Policy that is missing an origin does not warn: the
// request is simply blocked, and on this app that means fonts, exercise
// photos, barcodes or the AI silently stop working for everyone at once. The
// four pages must also carry the SAME policy, or hardening one page while
// leaving another open is indistinguishable from having done the work.
{
  const problems = [];
  const PAGES = ['index.html', 'admin.html', 'privacy.html', 'get/index.html'];
  const policies = {};
  for (const f of PAGES) {
    const m = read(f).match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
    if (!m) { problems.push(`${f} has no Content-Security-Policy meta`); continue; }
    policies[f] = m[1];
  }
  const values = [...new Set(Object.values(policies))];
  if (values.length > 1) problems.push('the four pages carry ' + values.length + ' different policies; they must be identical');
  const csp = values[0] || '';
  const directive = (name) => {
    const d = csp.split(';').map((x) => x.trim()).find((x) => x.startsWith(name + ' '));
    return d ? d.slice(name.length + 1).split(/\s+/) : [];
  };
  if (csp) {
    // frame-ancestors is IGNORED in a meta tag — its presence would be a lie
    if (/frame-ancestors/.test(csp)) problems.push("the meta CSP names frame-ancestors, which browsers ignore there — it needs a real header");
    for (const d of ['default-src', 'script-src', 'style-src', 'img-src', 'connect-src', 'font-src', 'object-src', 'base-uri', 'form-action']) {
      if (!directive(d).length) problems.push(`the CSP has no ${d}`);
    }
    if (!directive('object-src').includes("'none'")) problems.push("object-src must be 'none'");
    // every origin the code actually reaches must be allowed SOMEWHERE in the policy
    const sources = [...JS.map((f) => src[f]), html, admin, read('privacy.html'), read('get/index.html')].join('\n');
    const used = new Set();
    for (const m of sources.matchAll(/https:\/\/([a-z0-9.-]+)/gi)) used.add('https://' + m[1].toLowerCase());
    const selfHosts = new Set(['https://moathdarweesh.github.io']);   // 'self' covers the site's own origin
    const allowed = new Set(csp.split(/[;\s]+/).filter((x) => x.startsWith('https://')));
    for (const u of used) {
      if (selfHosts.has(u) || allowed.has(u)) continue;
      // a host named only inside a comment or a store URL is not a fetch target;
      // require it to appear on a line that actually loads or connects
      const re = new RegExp('(?:src|href|fetch\\(|PROXY_URL|SUPABASE_URL|REMOTE)[^\\n]{0,80}' + u.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      if (re.test(sources)) problems.push(`the code loads from ${u} but the CSP does not allow it — the request will be blocked with no error`);
    }
  }
  contract(`the four pages carry one Content-Security-Policy, and it allows every origin the code loads from`, problems);
}

// ---------------------------------------------------------------- 30. error strings crossing a language boundary
// A message raised in SQL or returned by the Worker, and matched by a regex in
// JS, is an agreement between two files nothing else keeps. Reword one side and
// every check still passes while the app quietly degrades to a generic error —
// the failure the project's own rule exists to prevent ("when a review finds a
// 'must match' comment, add a contract"). Both directions are checked.
{
  const problems = [];
  const dir = path.join(root, 'backend/migrations');
  // Only the SURVIVING definition of each function counts: an older migration
  // still carrying the old wording must not satisfy the check for a body that
  // has since been replaced.
  const bodies = {};
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort((a, b) => parseInt(a, 10) - parseInt(b, 10))) {
    const text = fs.readFileSync(path.join(dir, f), 'utf8');
    for (const m of text.matchAll(/create(?: or replace)? function\s+(?:public\.)?(\w+)\s*\([\s\S]*?\$\$([\s\S]*?)\$\$/gi)) bodies[m[1].toLowerCase()] = m[2];
  }
  const sql = Object.values(bodies).join('\n');
  const js = JS.map((f) => src[f]).join('\n');
  const worker = exists('backend/worker/gemini-worker.js') ? read('backend/worker/gemini-worker.js') : '';

  // (a) a JS regex tested against a database error message must name a string
  //     some migration actually raises
  let checkedSql = 0;
  for (const f of JS) {
    for (const m of src[f].matchAll(/\/([a-z][a-z ]{4,60}?)\/i\.test\(\s*(?:\(?\s*)?(?:error|err|e)\s*(?:&&|\?|\.)[^)]*message/gi)) {
      checkedSql++;
      const lit = m[1];
      if (!new RegExp("raise exception '" + lit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + "'").test(sql)) {
        problems.push(`${f} matches a database error /${lit}/i, but no migration raises exactly that string`);
      }
    }
  }

  // (b) every `code:` the Worker returns is a code the client tests for, and
  //     every code the client tests for is one the Worker can send
  const workerCodes = new Set([...worker.matchAll(/code:\s*'([A-Z_]+)'/g)].map((m) => m[1]));
  const clientCodes = new Set([...js.matchAll(/data\.code === '([A-Z_]+)'/g)].map((m) => m[1]));
  for (const c of workerCodes) if (!clientCodes.has(c)) problems.push(`the Worker can return code '${c}' but no client path tests for it — the user gets a generic message`);
  for (const c of clientCodes) if (workerCodes.size && !workerCodes.has(c)) problems.push(`a client tests for code '${c}', which the Worker never sends`);

  contract(`error strings cross the SQL/JS and Worker/JS boundaries intact (${checkedSql} database matches, ${workerCodes.size} Worker codes)`, problems);
}

// ---------------------------------------------------------------- 33. the vendored libraries are the ones we say they are
// Two third-party bundles execute with full privileges in this app`s own
// origin, with access to the localStorage the session token lives in — and
// until js/vendor/SOURCES.md existed, NOTHING in this repo recorded which
// version either one was. No filename version, no package.json entry, no note
// in the commit that added them. "Is the library in my app clean?" was not
// "probably yes", it was unanswerable.
//
// SOURCES.md records the package, the exact version, the upstream URL and the
// SHA-256 of the published artifact each file was proved byte-identical to.
// This recomputes those hashes from the bytes on disk, the way contract 32
// does for the APK — a hash that does not match its file is WORSE than no
// hash, because it tells the reader a tampered file is genuine. It also
// refuses a new file in js/vendor/ with no block here, so a third library
// cannot arrive unrecorded.
{
  const problems = [];
  const dir = path.join(root, 'js/vendor');
  const docRel = 'js/vendor/SOURCES.md';
  let recorded = 0;
  if (!exists(docRel)) {
    problems.push(`${docRel} is missing — nothing records what the vendored libraries are`);
  } else {
    const doc = read(docRel);
    const rows = new Map();
    for (const m of doc.matchAll(/^file:\s+(\S+)[^\S\n]*\r?\n\s*sha256:\s+([0-9a-f]{64})\s*$/gm)) rows.set(m[1], m[2]);
    recorded = rows.size;
    // every recorded file must exist and still hash to what is written down
    for (const [rel, want] of rows) {
      if (!exists(rel)) { problems.push(`${docRel} records ${rel}, which does not exist`); continue; }
      const got = require('crypto').createHash('sha256').update(fs.readFileSync(path.join(root, rel))).digest('hex');
      if (got !== want) problems.push(`${rel} has changed: ${docRel} says ${want.slice(0, 16)}… but the file hashes to ${got.slice(0, 16)}… — replace the library AND its block in the same commit`);
    }
    // …and every shipped file in the folder must be recorded
    for (const f of fs.readdirSync(dir).filter((f) => !f.endsWith('.md'))) {
      if (!rows.has('js/vendor/' + f)) problems.push(`js/vendor/${f} ships to every device and ${docRel} does not say what it is`);
    }
  }
  contract(`the vendored libraries hash to what js/vendor/SOURCES.md says they are (${recorded} recorded)`, problems);
}

// ---------------------------------------------------------------- 34. no top-level name is declared in two shipped scripts
// The shipped files are CLASSIC scripts sharing one global lexical scope.
// A top-level `const`/`let`/`class` declared in two of them is a SyntaxError
// ("Identifier has already been declared") that stops the SECOND file from
// executing at all — a blank app, with the error only in a console nobody on
// a phone will open. A duplicate `function`/`var` is quieter and worse: the
// later one silently replaces the earlier. ESLint is per-file and cannot see
// this; eslint.config.js derives the shared surface from the same scan.
{
  const problems = [];
  const TOP = TOP_LEVEL;
  const owner = new Map();
  for (const f of JS) {
    for (const line of src[f].split(/\r?\n/)) {
      if (line[0] === ' ' || line[0] === '\t') continue;
      const m = TOP.exec(line);
      if (!m) continue;
      const prev = owner.get(m[1]);
      if (prev && prev !== f) problems.push(`\`${m[1]}\` is declared at top level in both ${prev} and ${f} — a SyntaxError that blanks the app for a const/let/class, a silent override for a function/var`);
      else owner.set(m[1], f);
    }
  }
  contract(`no top-level identifier is declared in two shipped scripts (${owner.size} names across ${JS.length} files)`, problems);
}

// ---------------------------------------------------------------- 35. every var(--x) names a custom property that is defined
// A CSS variable that does not exist FAILS SILENTLY: the declaration is
// dropped and the element inherits. v314 shipped `--text-muted` (the token is
// `--text-mute`) in two rules, so every field caption in four sheets painted at
// full `--text` and the screens read as "crowded" — invisible to every test,
// found by reading the stylesheet. Definitions are collected from everywhere a
// property can be set (the stylesheet, the inline <style> of each page, JS
// template strings, and setProperty calls); every use must name one of them.
{
  const problems = [];
  const PAGES = ['index.html', 'admin.html', 'privacy.html', 'get/index.html'];
  const cssSources = ['styles.css', ...PAGES];
  const defined = new Set();
  const defRe = /(--[a-z][a-z0-9-]*)\s*:/g;
  for (const f of [...cssSources, ...JS]) {
    const text = f === 'styles.css' ? read(f) : src[f] || read(f);
    for (const m of text.matchAll(defRe)) defined.add(m[1]);
    for (const m of text.matchAll(/setProperty\(\s*['"](--[a-z][a-z0-9-]*)['"]/g)) defined.add(m[1]);
  }
  const used = new Map();
  for (const f of [...cssSources, ...JS]) {
    const text = f === 'styles.css' ? read(f) : src[f] || read(f);
    for (const m of text.matchAll(/var\(\s*(--[a-z][a-z0-9-]*)/g)) {
      if (!used.has(m[1])) used.set(m[1], new Set());
      used.get(m[1]).add(f);
    }
  }
  for (const [name, files] of used) {
    if (!defined.has(name)) problems.push(`var(${name}) is used in ${[...files].join(', ')} but no stylesheet, page or script ever defines it — the declaration is silently dropped`);
  }
  contract(`every var(--x) in the stylesheet, the pages and the scripts names a defined custom property (${used.size} used, ${defined.size} defined)`, problems);
}

// ---------------------------------------------------------------- 36. every sheet is inside the fingerprint net, or named as left out
// The views lane navigates VIEWS; most of what the food domain does lives in
// SHEETS, and a moved sheet that broke would pass a views-only net. So
// scripts/fp/modals.js lists every top-level open*() in app.js plus the five
// dialogs, and anything left out is in its SKIP map WITH A REASON. This is the
// same shape as contract 32 for views: "the net is green" must not quietly
// become "the net is green over the sheets someone remembered to list". The
// reverse is checked too — an entry naming a function that no longer exists
// is the test-convenience-ui.js failure this project has recorded three times.
{
  const problems = [];
  const { ENTRIES, SKIP } = require('./fp/modals.js');
  // EVERY view script, derived — not app.js, and not the hand-written pair that
  // v359 left here. openModal() and openImageLightbox() both moved to js/ui.js,
  // and a scan that still named two files would have called them "not a
  // top-level sheet any more": a loud failure with the wrong diagnosis, for the
  // second release running. It is read from VIEWS now and cannot happen again.
  const app = VIEWS.map((f) => src[f]).join('\n');
  const openers = new Set([...app.matchAll(/^(?:async )?function (open[A-Z]\w*)\(/gm)].map((m) => m[1]));
  for (const d of ['confirmDialog', 'showUnreadableDialog', 'showConflictDialog', 'showChangePassword', 'showFeedback']) openers.add(d);
  const covered = new Set(ENTRIES.map((e) => e.name));
  for (const name of openers) {
    if (!covered.has(name) && !(name in SKIP)) problems.push(`${name}() is a sheet in the view scripts that scripts/fp/modals.js neither captures nor names in SKIP with a reason`);
  }
  for (const name of [...covered, ...Object.keys(SKIP)]) {
    if (!openers.has(name)) problems.push(`scripts/fp/modals.js names ${name}(), which is not a top-level sheet in any view script any more`);
  }
  const ids = ENTRIES.map((e) => e.id);
  const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (dup.length) problems.push(`duplicate entry id(s) in scripts/fp/modals.js: ${[...new Set(dup)].join(', ')}`);
  contract(`every sheet in js/app.js is captured by the fingerprint net or named in its SKIP map with a reason (${ENTRIES.length} entries over ${covered.size} sheets, ${Object.keys(SKIP).length} skipped)`, problems);
}

// ---------------------------------------------------------------- 37. no page slices a calendar day off a timestamp
// `String(ts).slice(0,10)` reads the UTC day - yesterday for every UTC+ user
// before 03:00, the sixth appearance of this bug class. The lint rule catches it
// in js/*.js and does not read the pages; admin.html had FOUR. Every page has a
// local-day helper now, so a new slice is a regression wherever it appears.
{
  const problems = [];
  const PAGES = ['index.html', 'admin.html', 'privacy.html', 'get/index.html'];
  let scanned = 0;
  for (const p of PAGES) {
    read(p).split(/\r?\n/).forEach((raw, i) => {
      scanned++;
      // A WHOLE-LINE COMMENT IS NOT CODE. The first run of this contract flagged
      // the comment above dayOf() for quoting the very pattern it warns about —
      // the v333 trap, where a name that appears only inside a REMOVAL comment
      // reads as live. Stripped the way contract 26 strips, and only when the
      // slashes OPEN the line, so a https:// URL is never cut in half.
      const line = raw.replace(/^\s*\/\/.*$/, '');
      if (/\.slice\(\s*0\s*,\s*10\s*\)|\.substring\(\s*0\s*,\s*10\s*\)|\.split\(\s*['\"]T['\"]\s*\)\s*\[\s*0\s*\]/.test(line)) {
        problems.push(`${p}:${i + 1} slices a calendar day off a timestamp - use the page's local-day helper (dayOf)`);
      }
    });
  }
  contract(`no page slices a calendar day off a timestamp (${scanned} lines over ${PAGES.length} pages)`, problems);
}

// ---------------------------------------------------------------- 38. every dictionary key is reachable — contract 5 inverted
// Contract 5 proves every t() call has a key. This proves every key has a
// caller, and nothing did: fifteen keys had outlived their screens, one of them
// («no_cardio») for so long that a survey missed it because a LONGER live key
// (`ledger_no_cardio`) contained its name.
//
// THREE TRAPS, each one measured while this was written:
//   · a SUBSTRING test is green by construction — `no_cardio` passes it on the
//     strength of `ledger_no_cardio`. A reference is a WHOLE QUOTED LITERAL.
//   · the quote style is not uniform: `cx_tools` was the one double-quoted
//     entry in the file, and a single-quote pattern silently left it behind.
//   · the dynamic families are not all spelled t('x' + y) — js/foodai.js uses
//     tr('ai_nut_' + k), and a scanner that matches only `t(` reports two live
//     keys as dead and fails CLOSED on a good commit.
//
// UNREFERENCED is deliberately allowed when it is a DECISION: add the key to
// KEPT below with the reason, the way fp/modals.js names its SKIPs. An empty
// KEPT is the healthy state and is where this ships.
{
  const problems = [];
  const KEPT = {
    // key: why it stays although nothing references it
  };
  const dict = src['js/i18n.js'];
  // every `name:` that opens a quoted value, wherever it sits on the line
  const keys = new Set([...dict.matchAll(/(?:^|[{,]\s*)\s*([a-z][a-z0-9_]*)\s*:\s*['"`]/gm)].map((m) => m[1]));
  const corpus = [...JS.filter((f) => f !== 'js/i18n.js').map((f) => src[f]), ...PAGE_FILES.map((p) => read(p))].join('\n');
  // the prefix families, rediscovered from the corpus rather than hard-coded
  const fams = [...new Set([...corpus.matchAll(/\b(?:t|tr|F)\(\s*'([A-Za-z0-9_]*)'\s*\+/g)].map((m) => m[1]).filter(Boolean))];  for (const k of keys) {
    if (fams.some((p) => k.startsWith(p))) continue;
    if (new RegExp('([\'"`])' + k + '\\1|data-t="' + k + '"').test(corpus)) continue;
    if (k in KEPT) continue;    problems.push(`js/i18n.js defines \`${k}\` and nothing references it — delete it from BOTH dictionaries, or add it to this contract's KEPT map with the reason`);
  }
  contract(`every dictionary key is reachable (${keys.size} keys, ${fams.length} prefix families, ${Object.keys(KEPT).length} kept by decision)`, problems);
}


// ---------------------------------------------------------------- 39. js/ui.js is the floor, and stays the floor
// A file called "the shared primitives" is a WISH until something refuses the
// first primitive that reaches upward. The moment one does — a formatter that
// reads a workout, a sheet that calls navigate() — js/ui.js stops being the
// bottom of the graph and becomes a second app.js with a smaller name, and the
// whole reason for the split is gone. Nothing announces that; it just happens,
// one convenient line at a time.
//
// ⚠️ DB.prefs IS ALLOWED AND THE REST OF DB IS NOT, and that line is measured,
// not chosen. t() — the most-called name in the app — reads
// DB.prefs.get().lang, and every weight formatter reads DB.prefs.get().unit;
// unit and language ARE presentation. User DATA is what must never be reachable
// from here. "No DB at all" would have been the tidier sentence and a false
// one, and a rule known to be false is a rule people route around.
//
// The second half is the inverse: VIEWS must name real, shipped scripts. It is
// a positive list now (scripts/shipped.js), and a positive list can name a file
// that no longer ships — which would silently shrink every check derived from
// it, contracts 26 and 36 and the ESLint DB.* law included.
{
  const problems = [];
  const FORBIDDEN = [
    [/\bDB\s*\.\s*(?!prefs\b)(\w+)/, (m) => `reads DB.${m[1]} — js/ui.js may touch DB.prefs and nothing else of DB`],
    [/\bCloud\s*\./, () => 'reaches Cloud — the network is not a presentation concern'],
    [/\b(Health|Notify|FoodAI|VaultUpdate)\s*\./, (m) => `reaches ${m[1]}. — a module that loads AFTER it`],
    [/\bnavigate\s*\(/, () => 'calls navigate() — routing is the shell\'s job, not the vocabulary\'s'],
    [/\brenderView\s*\(/, () => 'calls renderView() — deciding to repaint is the shell\'s job'],
    [/\blocalStorage\b/, () => 'touches localStorage directly — every store goes through DB'],
  ];
  const lines = src['js/ui.js'].split(/\r?\n/);
  lines.forEach((line, i) => {
    const code = line.replace(/\/\/.*$/, '');
    for (const [re, say] of FORBIDDEN) {
      const m = re.exec(code);
      if (m) problems.push(`js/ui.js:${i + 1}: ${say(m)}`);
    }
  });
  // …and no primitive may be dead. The corpus is EVERY shipped script WITH
  // js/ui.js's own body in it, minus the declaration lines themselves — the
  // first spelling of this asked only whether the scripts ABOVE used each name,
  // and called THEMES, THEME_ALIAS, toastTimeout and formatDelta dead when all
  // four are used by their neighbours inside this very file. A liveness check
  // that reads the wrong corpus does not under-report; it accuses.
  const uiLines = src['js/ui.js'].split(/\r?\n/);
  const declared = [];
  const body = [];
  uiLines.forEach((line) => {
    const m = TOP_LEVEL.exec(line);
    if (m) { declared.push(m[1]); body.push(line.slice(line.indexOf(m[1]) + m[1].length)); } else body.push(line);
  });
  const above = JS.filter((f) => f !== 'js/ui.js').map((f) => src[f]).concat(body.join('\n')).join('\n');
  for (const n of declared) {
    if (n.startsWith('__')) continue;   // openModal's own state, private by name
    // An IDENTIFIER boundary, not \b: `$` and `$$` are not word characters, so
    // \b never matches beside them and the two most-used primitives in the file
    // would have been reported dead.
    const used = new RegExp('(?:^|[^\\w$])' + n.replace(/\$/g, '\\$') + '(?![\\w$])');
    if (!used.test(above)) problems.push(`js/ui.js declares \`${n}\` and no view script uses it — a primitive with no caller is dead code in the one file that must stay small`);
  }
  for (const f of VIEWS) if (!JS.includes(f)) problems.push(`scripts/shipped.js lists ${f} in VIEWS, but it is not one of the ${JS.length} shipped scripts`);
  contract(`js/ui.js reaches no DB but DB.prefs, no Cloud, no module and no router, and every one of its ${declared.length} names has a caller above it`, problems);
}

// ---------------------------------------------------------------- 40. DB.widget talks to a plugin that exists, by a name it answers to
{
  // The web half and the native half of the widget are two files with no
  // compiler between them, and BOTH halves of the agreement fail SILENTLY.
  //
  //   the NAME    — `Capacitor.Plugins.WidgetBridge` vs @CapacitorPlugin(name)
  //                 A rename on either side makes _plugin() return null, and
  //                 push() is DOCUMENTED to return false when there is no
  //                 plugin. So the widget simply stops updating, for ever,
  //                 and nothing reports it because that IS the no-APK path.
  //
  //   the METHODS — P.set / P.clear vs @PluginMethod
  //                 A Capacitor call rejects ASYNCHRONOUSLY, so the
  //                 synchronous try/catch around it cannot see the failure:
  //                 clear() returns true having cleared nothing. That is the
  //                 shared-phone leak DB.widget.clear() exists to prevent,
  //                 on the least private surface the device has.
  const KT = 'android/app/src/main/java/com/moath/thevault/WidgetBridgePlugin.kt';
  const kt = exists(KT) ? read(KT) : '';
  const js = src['js/storage.js'];
  const calls = new Set([...js.matchAll(/\bP\.(\w+)\s*\(/g)].map((m) => m[1]));
  const problems = [];
  let methods = new Set();
  if (kt) {
    const named = kt.match(/@CapacitorPlugin\s*\(\s*name\s*=\s*"(\w+)"/);
    const reached = js.match(/Capacitor\.Plugins\.(\w+)\)?\s*\|\|\s*null/);
    if (!named) problems.push(`${KT} carries no @CapacitorPlugin(name = "...")`);
    if (!reached) problems.push('js/storage.js no longer reaches the widget plugin through Capacitor.Plugins.<name>');
    if (named && reached && named[1] !== reached[1]) {
      problems.push(`js/storage.js asks for Capacitor.Plugins.${reached[1]} but the Kotlin registers "${named[1]}" - the widget would silently never update`);
    }
    methods = new Set([...kt.matchAll(/^[^\S\r\n]*@PluginMethod\s*\r?\n\s*fun\s+(\w+)\s*\(/gm)].map((m) => m[1]));
    for (const c of calls) {
      if (!methods.has(c)) problems.push(`js/storage.js calls P.${c}() but ${KT} has no @PluginMethod ${c} - the call rejects asynchronously and the sync try/catch reports success`);
    }
  }
  contract(`DB.widget reaches the native plugin by the name it registers, and calls only @PluginMethods it declares (${calls.size} calls, ${methods.size} declared)`, problems);
}

// ── 41 · every corner is on the scale ───────────────────────────────────────
// The identity layer's second device is the corner law, and a radius written as
// a literal drifts away from it SILENTLY: `14px` WAS --radius until the identity
// layer redefined it to 16, and thirteen boxes went on wearing the value the
// scale had abandoned. Nothing could see that — contract 35 proves every
// var(--x) EXISTS, never that a literal should have been one.
//
// Two decisions make this checkable rather than noisy:
//
//   · THE SCALE IS THE EFFECTIVE ONE, not every declaration in the file. This
//     stylesheet's identity layer is physically last and wins by source order at
//     equal specificity, so --radius is 16px and the 14px above it is dead. A
//     contract that read both would have gone on blessing exactly the abandoned
//     value it exists to catch.
//   · IT GOVERNS ONLY RADII AT OR ABOVE THE SCALE'S OWN FLOOR. Under that there
//     is no token to reach for — a 2px scrollbar thumb, a 1px dash, a 3px dot
//     are shapes, not corners — so the scale has nothing to say about them.
//     The boundary is derived from the scale, not a range waved through.
//
// SCOPE: styles.css, which is the app. admin.html (48 radii) is a standalone
// owner console with its own look and is deliberately outside the identity
// layer; privacy.html and get/index.html carry three and four of their own.
{
  const css = read('styles.css');
  const rung = new Map();          // name -> value, LAST declaration wins
  for (const m of css.matchAll(/^[ \t]*(--(?:radius|card-radius|chip-radius)[a-z-]*):[ \t]*([^;]+);/gm)) rung.set(m[1], m[2].trim());
  const KEYWORDS = ['0', '0px', '50%', '100%', 'inherit', 'initial', 'unset'];
  const scale = new Set(KEYWORDS);
  for (const v of rung.values()) if (/^\d+(?:\.\d+)?px$/.test(v)) scale.add(v);
  const floor = Math.min(...[...scale].filter((v) => /px$/.test(v)).map(parseFloat).filter((n) => n > 0));

  // Two, and each names the selector it belongs to. A radius earns a place
  // here only where the scale has nothing to offer - not where nobody snapped
  // it yet, which is how a contract launders drift instead of catching it.
  const ALLOWED = {
    '5px': '.mode-swatch-card / .mode-swatch-bar - a card drawn at about a quarter scale, where the 16px rung would be four times too round',
    '13px': '.nav-btn.active::before - the icon spec fixes the active tab pill at 13 around a 32px box, and the identity layer says so in its own comment',
  };

  const problems = [];
  css.split(/\r?\n/).forEach((line, i) => {
    if (/^\s*(\/\*|\*|\/\/)/.test(line)) return;
    for (const m of line.matchAll(/border(?:-[a-z]+)?-radius:\s*([^;}]+)/gi)) {
      // Strip balanced function calls whole — var(--x, 999px) IS a token, and
      // splitting it on whitespace would report its own fallback as a literal.
      // A nested call (var(--a, var(--b)), calc(var(--x) * .5)) needs the
      // innermost stripped first, or its outer half survives as debris.
      let flat = m[1];
      for (let n = 0; n < 8 && /[a-z-]+\([^()]*\)/i.test(flat); n++) flat = flat.replace(/[a-z-]+\([^()]*\)/gi, ' ');
      flat = flat.trim();
      for (const part of flat.split(/[\s/]+/)) {
        const v = part.trim();
        if (!v || scale.has(v) || ALLOWED[v]) continue;
        const px = /^(\d+(?:\.\d+)?)px$/.exec(v);
        if (px && parseFloat(px[1]) < floor) continue;   // below the scale's floor
        problems.push(`styles.css:${i + 1} border-radius: ${v} is off the corner scale — use a var(--radius*) token, or name it in ALLOWED with its reason`);
      }
    }
  });
  contract(`every corner radius in styles.css at or above ${floor}px is a token or a named exception (${scale.size - KEYWORDS.length} rungs, ${Object.keys(ALLOWED).length} exceptions)`, problems);
}

// ── 42 · no control wears a capsule or a circle ─────────────────────────────
// Device 4 of the identity layer is NO CIRCLES, and beside it the layer states
// the other half in its own words: "Capsules are for TRANSIENT chips only.
// Anything that holds STATE gets the machined corner."
//
// Nothing could see a breach of either. A class called `*-chip` reads as a chip
// in review however it is emitted, so a <button> that navigates somewhere, and
// a 20px <button> at 999px — which on a 20px box IS a circle — both sat in the
// app for as long as they had existed. The question the law actually asks is
// not what a class is called: it is whether the ELEMENT is a control.
//
// SCOPE: the class a control is emitted with, in the view scripts and the four
// pages. A decoration inside a control is not covered — `.wk-disc` is a <span>
// and is named in v384's note as the one device-4 item this cannot reach.
{
  const PILL = /(^|\s)(50%|999px|9999px|var\(--radius-pill\b|var\(--chip-radius\b)/;
  const ALLOWED = {
    '.rest-chip': 'the one capsule argued for in writing (styles.css and js/app.js both state the case): no state class, a static label, and the decision belongs to the sheet it opens',
  };

  // Every class a <button> or an <a> is emitted with, across the view scripts
  // and the pages. A control is what the TAG says, never what the name suggests.
  const controls = new Set();
  for (const f of [...VIEWS, ...PAGE_FILES]) {
    const text = src[f] || read(f);
    for (const m of text.matchAll(/<(button|a)\b[^>]*?\bclass=["'`]([^"'`]*)["'`]/gi)) {
      for (const c of m[2].split(/\s+/)) {
        const name = c.replace(/\$\{[^}]*\}/g, '').trim();
        if (/^[a-z][a-z0-9-]*$/i.test(name)) controls.add('.' + name);
      }
    }
  }

  // ⚠️ THE LAST DECLARATION WINS, AND THE FIRST RUN PROVED WHY THAT MATTERS.
  // It reported .filter-pill, which declares var(--radius-pill) at 1128 and is
  // overridden to var(--radius-btn-s) by the identity layer at 8743 — the layer
  // is physically last and wins by source order at equal specificity, which is
  // the whole reason it is last. Reading the FIRST declaration would have
  // reported a control that is already correct and, worse, would have missed a
  // control made wrong by a later rule. The same trap contract 41 had to close.
  //
  // Each declaration is attributed by walking BACK to its own opening brace,
  // rather than by splitting the file into rules: a rule walk desynchronises on
  // the first @media, and the identity layer sits past several of them.
  const css = read('styles.css');
  const last = new Map();          // control class -> its LAST border-radius
  for (const m of css.matchAll(/border-radius:\s*([^;}]+)/gi)) {
    const open = css.lastIndexOf('{', m.index);
    if (open < 0) continue;
    const prev = Math.max(css.lastIndexOf('}', open), css.lastIndexOf('{', open - 1), css.lastIndexOf(';', open));
    const sel = css.slice(prev + 1, open).replace(/\/\*[\s\S]*?\*\//g, ' ').trim();
    if (!sel || sel.startsWith('@') || /::(before|after)/.test(sel)) continue;
    const line = css.slice(0, m.index).split(/\r?\n/).length;
    for (const c of sel.match(/\.[a-z][a-z0-9-]*/gi) || []) {
      if (controls.has(c)) last.set(c, { value: m[1].trim(), sel, line });
    }
  }

  const problems = [];
  for (const [c, r] of last) {
    if (!PILL.test(r.value) || ALLOWED[c]) continue;
    problems.push(`styles.css:${r.line} ${r.sel} — ${c} is emitted as a control and its last radius is ${r.value}: a capsule or a circle. Give it a var(--radius-btn-*) rung, or name it in ALLOWED with the reason.`);
  }
  contract(`no control wears a capsule or a circle (${controls.size} control classes, ${Object.keys(ALLOWED).length} named exception)`, problems);
}

// ── 43 · every view has a heading ───────────────────────────────────────────
// Four of the twenty rendered no <h1>-<h6> at all — home, exercise-detail,
// foodlog and notifications — so a screen reader got no document outline on the
// app's most-used screen and on three others. Nothing could see it: each of the
// four DOES draw a title, as a <div> with a class that looks like a heading, and
// a styled div is invisible to the outline and to every heading shortcut.
//
// ⚠️ AND THE BAR TITLE CANNOT BE THAT HEADING. `.detail-top` sets
// `bar.inert = tuck` on scroll-down, so an <h1> inside it LEAVES the
// accessibility tree the moment the user scrolls — a heading that exists only at
// the top of the page. The three that have no other title carry an sr-only h1 in
// the CONTENT instead.
{
  const problems = [];
  const app = src['js/app.js'];
  const cases = [...app.matchAll(/case\s+'([a-z-]+)':\s*(render[A-Za-z]+)\(/g)];
  if (cases.length < 15) problems.push('could not read the renderView switch — the contract is checking nothing');

  // The renderer's own body, brace-matched from its declaration, so a heading
  // emitted by a DIFFERENT function does not count for this view.
  const bodyOf = (name) => {
    for (const f of VIEWS) {
      const text = src[f];
      const at = text.indexOf('function ' + name + '(');
      if (at < 0) continue;
      let i = text.indexOf('{', at), depth = 0;
      for (let j = i; j < text.length; j++) {
        if (text[j] === '{') depth++;
        else if (text[j] === '}' && --depth === 0) return text.slice(at, j + 1);
      }
    }
    return null;
  };

  for (const [, view, fn] of cases) {
    const body = bodyOf(fn);
    if (!body) { problems.push(`${view}: ${fn}() is not a top-level function in any view script`); continue; }
    if (!/<h[1-6][\s>]/.test(body)) problems.push(`${view}: ${fn}() emits no <h1>-<h6>. A styled <div> gives a screen reader no outline — and a heading inside .detail-top goes inert on scroll, so it belongs in the content (class="sr-only" when the screen shows no title of its own).`);
  }
  contract(`every view emits a real heading (${cases.length} views)`, problems);
}

// ── 44 · the native Google sign-in reaches a plugin that exists, by its name ─
// Contract 40's two agreements, for the second hand-written plugin — and both
// fail as silently here as they did for the widget:
//
//   the NAME    — Capacitor.Plugins.GoogleSignIn vs @CapacitorPlugin(name)
//                 A rename on either side makes googleNativePlugin() return
//                 null, which IS the no-APK path: the button is simply never
//                 drawn, on every phone, for ever, and nothing says why.
//   the METHODS — P.status / P.signIn vs @PluginMethod
//                 A Capacitor call rejects ASYNCHRONOUSLY; googleNativeReady()
//                 would read the rejection as "not ready" and keep the door
//                 shut with no error anywhere.
//
// Plus the third half this plugin adds: it reads its web client ID from
// capacitor.config.json → plugins.<name>.webClientId, so the config must carry
// that key under the SAME name, and the value must be empty (owner has not
// filled it) or a Google client ID — never a secret-shaped string.
//
// The JS side is read from the delimited block in js/cloud.js only, so a `P.`
// anywhere else in that file cannot satisfy or trip this check; and app.js's
// native-button hook must reach the same name.
{
  const KT = 'android/app/src/main/java/com/moath/thevault/GoogleSignInPlugin.kt';
  const kt = exists(KT) ? read(KT) : '';
  const cloud = src['js/cloud.js'];
  const BEGIN = '// ==== NATIVE GOOGLE SIGN-IN (Android shell) — BEGIN';
  const END = '// ==== NATIVE GOOGLE SIGN-IN (Android shell) — END';
  const b = cloud.indexOf(BEGIN), e = cloud.indexOf(END);
  const problems = [];
  const block = (b >= 0 && e > b) ? cloud.slice(b, e) : '';
  if (!block) problems.push('js/cloud.js has lost its NATIVE GOOGLE SIGN-IN BEGIN/END block — the contract would be checking nothing');
  if (!kt) problems.push(`${KT} is missing`);
  const calls = new Set([...block.matchAll(/\bP\.(\w+)\s*\(/g)].map((m) => m[1]));
  let methods = new Set();
  if (kt && block) {
    const named = kt.match(/@CapacitorPlugin\s*\(\s*name\s*=\s*"(\w+)"/);
    const reached = block.match(/Capacitor\.Plugins\.(\w+)\)?\s*\|\|\s*null/);
    if (!named) problems.push(`${KT} carries no @CapacitorPlugin(name = "...")`);
    if (!reached) problems.push('js/cloud.js no longer reaches the Google plugin through Capacitor.Plugins.<name> || null');
    if (named && reached && named[1] !== reached[1]) {
      problems.push(`js/cloud.js asks for Capacitor.Plugins.${reached[1]} but the Kotlin registers "${named[1]}" - the Google button would silently never appear`);
    }
    const hook = src['js/app.js'].match(/function mountGoogleNativeButton\([\s\S]*?Capacitor\.Plugins\.(\w+)/);
    if (!hook) problems.push('js/app.js has no mountGoogleNativeButton reaching Capacitor.Plugins.<name>');
    else if (named && hook[1] !== named[1]) problems.push(`js/app.js's native Google hook tests Capacitor.Plugins.${hook[1]} but the Kotlin registers "${named[1]}"`);
    methods = new Set([...kt.matchAll(/^[^\S\r\n]*@PluginMethod\s*\r?\n\s*fun\s+(\w+)\s*\(/gm)].map((m) => m[1]));
    if (!calls.size) problems.push('the native block calls no P.<method>( — the contract would be checking nothing');
    for (const c of calls) {
      if (!methods.has(c)) problems.push(`js/cloud.js calls P.${c}() but ${KT} has no @PluginMethod ${c} - the call rejects asynchronously and reads as "not ready"`);
    }
    if (named) {
      let cfg = null;
      try { cfg = JSON.parse(read('capacitor.config.json')); } catch (_) { problems.push('capacitor.config.json does not parse'); }
      const pc = cfg && cfg.plugins && cfg.plugins[named[1]];
      if (cfg && (!pc || typeof pc.webClientId !== 'string')) problems.push(`capacitor.config.json has no plugins.${named[1]}.webClientId string - the plugin reads its web client ID there`);
      else if (pc && pc.webClientId !== '' && !/^[\w-]+\.apps\.googleusercontent\.com$/.test(pc.webClientId)) problems.push(`capacitor.config.json plugins.${named[1]}.webClientId is neither empty nor a Google client ID ("<n>.apps.googleusercontent.com") - never put a secret there`);
    }
  }
  contract(`the native Google sign-in reaches its plugin by the name it registers, and calls only @PluginMethods it declares (${calls.size} calls, ${methods.size} declared)`, problems);
}

// 45 — no zoom. The owner's decision (2026-09-23): the app must never zoom. The
// viewport meta is the web half of that, and a meta is a string nothing else
// reads — an edit that "tidies" it would ship pinch-zoom back to every phone
// with no test going red.
{
  const meta = (read('index.html').match(/<meta\s+name="viewport"\s+content="([^"]*)"/) || [])[1] || '';
  const problems = [];
  if (!meta) problems.push('index.html has no <meta name="viewport" content="..."> — the app has no viewport rule at all');
  for (const want of ['maximum-scale=1', 'user-scalable=no']) {
    if (meta && !meta.split(',').map((s) => s.trim()).includes(want)) problems.push(`index.html's viewport meta lacks "${want}" — the app can zoom again (owner decision 2026-09-23: it must not)`);
  }
  contract("the app cannot zoom: index.html's viewport meta carries maximum-scale=1 and user-scalable=no", problems);
}

// 46 — prefs.lang and prefs.unit reach markup only through a comparison. Both
// are ENUMERABLE (en|ar, kg|lb) and both were printed raw: the privacy link at
// two sites as href="privacy.html?lang=${(DB.prefs.get().lang) || 'en'}", and
// the unit as ${modalUnit.toUpperCase()} and four siblings, read with `|| 'kg'`.
// A blob carrying markup in either field broke out of the attribute on the
// sign-in card — the screen where the password is typed. loadState clamps both
// now; this keeps the sinks from being the next thing that trusts them.
//   (a) no ${…} in a view script reads prefs.get().lang / .unit unless the
//       expression compares it — `=== 'ar' ? 'ar' : 'en'` is the whole idiom;
//   (b) the three unit variables the templates print are initialised through a
//       comparison, never through `|| 'kg'`.
{
  const problems = [];
  let inits = 0;
  for (const f of VIEWS) {
    const text = src[f];
    const line = (i) => text.slice(0, i).split(/\r?\n/).length;
    // one level of nested braces inside ${…} is enough for this codebase's templates
    for (const m of text.matchAll(/\$\{((?:[^{}]|\{[^{}]*\})*)\}/g)) {
      if (/prefs\.get\(\)\)?\.(lang|unit)\b/.test(m[1]) && !/===|!==/.test(m[1])) {
        problems.push(`${f}:${line(m.index)} prints \${${m[1].trim()}} — a raw preference in markup; compare it (=== 'ar' ? 'ar' : 'en')`);
      }
    }
    // (since v401 the two screens keep their unit on viewContext.unit — contract 67)
    for (const m of text.matchAll(/\b(modalUnit|viewContext\.unit)\s*=(?!=)([^;\n]*prefs\.get\(\)[^;\n]*)/g)) {
      inits++;
      if (!/===/.test(m[2])) problems.push(`${f}:${line(m.index)} ${m[1]} is read from prefs without a comparison — the templates print ${m[1]}.toUpperCase(), so it must be 'kg' or 'lb' by construction`);
    }
  }
  if (inits < 3) problems.push(`found ${inits} of the 3 unit initialisations (the session sheet, session-day, the guided run) — this check has gone silent`);
  contract('prefs.lang and prefs.unit reach markup only through a comparison (the privacy links and the three printed unit variables)', problems);
}

// 47 — VAULT_KEYS.authToken is the key the SDK stores its session under. The
// login-CSRF guard (cloud.js urlSessionAllowed) reads it to learn whether a
// session is already on this device, and the SDK DERIVES that key from the
// project URL — `sb-<first label of the host>-auth-token` — while the registry
// spells it. A project move that changed one and not the other would not break
// sign-in: it would make the guard read nothing, and quietly let a reset link
// for another account replace the signed-in one.
{
  const cloud = src['js/cloud.js'];
  const url = (cloud.match(/SUPABASE_URL\s*=\s*'([^']+)'/) || [])[1] || '';
  const key = (cloud.match(/\bauthToken:\s*'([^']+)'/) || [])[1] || '';
  const sdk = exists('js/vendor/supabase.js') ? read('js/vendor/supabase.js') : '';
  const problems = [];
  if (!url) problems.push('js/cloud.js has no SUPABASE_URL');
  if (!key) problems.push('VAULT_KEYS has no authToken — the login-CSRF guard cannot see a stored session');
  // the SDK's own derivation, read from the vendored file rather than assumed
  if (!/`sb-\$\{[a-z]\.hostname\.split\(`\.`\)\[0\]\}-auth-token`/.test(sdk)) problems.push('js/vendor/supabase.js no longer derives its storage key as sb-${hostname.split(".")[0]}-auth-token — re-read how it names the session key');
  let want = '';
  try { want = 'sb-' + new URL(url).hostname.split('.')[0] + '-auth-token'; } catch (_) {}
  if (url && key && key !== want) problems.push(`VAULT_KEYS.authToken is '${key}', but the SDK stores the session under '${want}' for ${url}`);
  if (!/detectSessionInUrl:\s*urlSessionAllowed\b/.test(cloud)) problems.push('js/cloud.js no longer hands the SDK urlSessionAllowed as detectSessionInUrl — every #access_token link would sign the device in again');
  // (b) the CONSOLE's client, since the 2026-09-27 audit: its session slot is
  //     its own key (the derived one is the app's, on the same origin), a URL
  //     session goes through the same rule, and a recovery session is judged
  //     by is_admin() before the new-password panel opens — anyone else is
  //     signed out. On the SDK's defaults a «reset» link built from someone
  //     else's tokens, opened on admin.html, signed the APP into their account.
  const adminKey = (admin.match(/\bADMIN_AUTH_KEY\s*=\s*'([^']+)'/) || [])[1] || '';
  if (!adminKey) problems.push("admin.html has no ADMIN_AUTH_KEY — its session would share the app's slot");
  else if (adminKey === key || adminKey === want) problems.push(`admin.html keeps its session under '${adminKey}', the app's own slot — a reset link opened on the console would sign the app in`);
  if (!/storageKey:\s*ADMIN_AUTH_KEY\b/.test(admin)) problems.push('admin.html does not hand the SDK storageKey: ADMIN_AUTH_KEY');
  if (!/detectSessionInUrl:\s*urlSessionAllowed\b/.test(admin)) problems.push('admin.html no longer hands the SDK urlSessionAllowed as detectSessionInUrl — any #access_token link would sign the console in');
  const jAt = admin.indexOf('async function judgeRecovery(');
  const judge = jAt >= 0 ? admin.slice(jAt, admin.indexOf('sb.auth.onAuthStateChange(', jAt)) : '';
  if (!judge || !/rpc\('is_admin'\)/.test(judge) || !/auth\.signOut\(\)/.test(judge)) problems.push('admin.html judgeRecovery() must ask is_admin() and sign a non-admin out before the new-password panel');
  if (!/PASSWORD_RECOVERY'\)\s*judgeRecovery\(\)/.test(admin)) problems.push("admin.html's PASSWORD_RECOVERY handler bypasses judgeRecovery()");
  const newpw = (admin.match(/showPanel\('panel-newpw'\)/g) || []).length;
  if (newpw !== 1 || !judge.includes("showPanel('panel-newpw')")) problems.push(`admin.html opens panel-newpw from ${newpw} place(s); only judgeRecovery() may`);
  contract("the SDK's session key in VAULT_KEYS is the one it derives from SUPABASE_URL, both clients consult urlSessionAllowed for a URL session, and the console keeps its own slot and judges a recovery link by is_admin()", problems);
}

// 48 — every Undo on a toast names the write it undoes. offerUndo used to fall
// back to the NEWEST ledger entry whenever its caller handed it nothing, and a
// write that changed nothing records no entry at all — so "Set deleted · Undo"
// after removing an EMPTY row undid the set logged before it, and "Edited ·
// Undo" after an unchanged save brought back a meal deleted an hour earlier.
// Four call sites passed nothing; two more guarded themselves by comparing the
// ledger head before and after, which is the rule written once as withUndo().
//   (a) offerUndo reads no ledger — the token it offers comes from its caller;
//   (b) every call hands it a second argument: the write's own changeSlice
//       result (its undoToken) or a withUndo() record.
{
  const problems = [];
  const app = src['js/app.js'];
  const def = (app.match(/^function offerUndo\([^)]*\)\s*\{[\s\S]*?^\}/m) || [''])[0];
  if (!def) problems.push('js/app.js has no top-level offerUndo');
  else if (/DB\.undo\.list\s*\(/.test(def)) problems.push('offerUndo reads DB.undo.list() — the Undo it offers would be whatever entry is newest, not the write its toast announces');
  if (!/^function withUndo\(/m.test(app)) problems.push('js/app.js has no top-level withUndo — the one place that tells a write\'s own entry from the one before it');
  // Depth-aware: a message is often t('…').replace('{n}', fmtNum(x)), whose
  // commas sit inside nested parentheses and are not a second argument.
  const argsOf = (text, open) => {
    let depth = 0, top = 0, q = null;
    for (let i = open; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '\\') i++; else if (ch === q) q = null; continue; }
      if (ch === '\'' || ch === '"' || ch === '`') { q = ch; continue; }
      if (ch === '(' || ch === '[' || ch === '{') depth++;
      else if (ch === ')' || ch === ']' || ch === '}') { depth--; if (depth === 0) return top + 1; }
      else if (ch === ',' && depth === 1) top++;
    }
    return 0;
  };
  let calls = 0;
  for (const f of JS) {
    const text = src[f];
    for (const m of text.matchAll(/(?<![\w.])offerUndo\(/g)) {
      if (/function\s+$/.test(text.slice(Math.max(0, m.index - 12), m.index))) continue;   // the definition
      calls++;
      if (argsOf(text, m.index + m[0].length - 1) < 2) {
        const line = text.slice(0, m.index).split(/\r?\n/).length;
        problems.push(`${f}:${line} calls offerUndo with a message and nothing else — hand it the write's result, or wrap the write in withUndo()`);
      }
    }
  }
  contract(`every Undo on a toast names the write it undoes (${calls} offerUndo calls, none reaching for the newest entry)`, problems);
}

// Shared by 49–55: the source of one top-level function, or '' when it is gone.
const topFn = (file, name) => (src[file].match(new RegExp('^(?:async\\s+)?function ' + name + '\\([^)]*\\)\\s*\\{[\\s\\S]*?^\\}', 'm')) || [''])[0];
// The top-level function a match sits inside, by name.
const ownerAt = (text, index) => ([...text.slice(0, index).matchAll(/^(?:async\s+)?function\s+(\w+)\s*\(/gm)].pop() || [])[1] || '(top level)';

// 49 — every sheet on .app hands Back, Escape and a navigation its OWN close.
// Five sheets live on .app rather than #modal-root (rest, train-anyway,
// reorder, the permission sheet, the food add-sheet), and goBack() knew one of
// them. On Home — the root — Back returned false with the other four open and
// the APK's listener, `if (!goBack()) App.exitApp()`, quit the app under them;
// anywhere else it popped the screen and left the sheet over the next one.
// Removing the node is not a close either: the reorder sheet writes ONCE on
// close and the permission sheet spends its one ask there. So each creator
// hands its close to the router as overlay.__close, and the router calls that.
//   (a) every function in a view script that mounts a .sheet-overlay sets
//       __close on it, or is named below with the reason it needs none;
//   (b) goBack() and the global Escape handler reach closeAppSheet(), and
//       navigate() tears the sheets down through __close.
{
  const problems = [];
  // Empty since the add-sheet took a hook too (batch 5): its close lets the
  // sheet's focus go (holdSheetFocus), which the router's fallback — removing
  // the node — never did.
  const NO_HOOK = {};
  let sheets = 0;
  for (const f of VIEWS) {
    const text = src[f];
    for (const m of text.matchAll(/\.className\s*=\s*'sheet-overlay'/g)) {
      sheets++;
      const owner = ownerAt(text, m.index);
      const body = topFn(f, owner);
      const id = (body.match(/\.id\s*=\s*'([\w-]+)'/) || [])[1] || '?';
      if (/\.__close\s*=/.test(body) || NO_HOOK[f + ':' + id]) continue;
      problems.push(`${f}: ${owner}() mounts #${id} on .app and hands the router no __close — Back, Escape and a navigation would drop it without running its own close`);
    }
  }
  if (!/closeAppSheet\(/.test(topFn('js/app.js', 'goBack'))) problems.push('goBack() does not reach closeAppSheet() — Back walks past the sheets on .app');
  const esc = (src['js/app.js'].match(/document\.addEventListener\('keydown', \(e\) => \{\s*if \(e\.key !== 'Escape'\) return;[\s\S]*?\n\}\);/) || [''])[0];
  if (!esc) problems.push('the global Escape handler is not where this contract looks (a document keydown whose first line is `if (e.key !== \'Escape\') return;`)');
  else if (!/closeAppSheet\(/.test(esc)) problems.push('the global Escape handler does not reach closeAppSheet()');
  if (!/__close/.test(topFn('js/app.js', 'navigate'))) problems.push('navigate() does not close the sheets on .app through their __close — a navigation leaves them over the next screen, or drops them unsaved');
  contract(`every sheet on .app hands Back, Escape and a navigation its own close (${sheets} sheets, ${Object.keys(NO_HOOK).length} closing by the fallback)`, problems);
}

// 50 — a back arrow goes BACK. Child screens carried `data-goto` on their back
// arrow — a navigate() FORWARD to a fixed view — so from Program the planner's
// arrow landed on Home, «My exercises» sent the exercise browser's visitor to
// Program, and each press pushed a history entry that made the hardware Back
// bounce to the screen just left. A back arrow is data-back (goBack()).
{
  const problems = [];
  // A fixed destination that is genuinely right goes here, with its reason.
  // Empty since the food log's arrow went too: it is opened from the day view,
  // a search result and the day summary as well as from Food, and its
  // data-goto="food" sent all three to the Food tab.
  const NAMED = {};
  let arrows = 0;
  for (const f of VIEWS) {
    for (const m of src[f].matchAll(/<button\b[^>]*\bclass="back-btn"[^>]*>/g)) {
      arrows++;
      const goto = (m[0].match(/\bdata-goto="([\w-]+)"/) || [])[1];
      if (!goto || NAMED[f + ':' + goto]) continue;
      problems.push(`${f}:${src[f].slice(0, m.index).split(/\r?\n/).length} a back arrow navigates FORWARD to «${goto}» — data-back returns where the user came from`);
    }
  }
  contract(`every back arrow goes back (${arrows} arrows, ${Object.keys(NAMED).length} named)`, problems);
}

// 51 — a plan day's name is PRINTED through planDayName(). It translates the
// built-in names («Push» → «دفع») for display and leaves a renamed day alone.
// Program and the planner called it; Home's hero, session-day, the run, its
// summary, the day view and the slot editor printed the stored English — the
// most prominent words on Home, in English in the Arabic UI. An input's own
// value="…" keeps the stored name on purpose: it must round-trip on save.
//
// It reads the PRINTING idiom — every template prints through escapeHtml() — so
// `escapeHtml(day.name …` is the defect and `escapeHtml(planDayName(day.name) …`
// is not. `dayLabel` is the slot editor's copy of the name and is read only
// there: renderHome has a `dayLabel` of its own, which is a date.
{
  const problems = [];
  const app = src['js/app.js'];
  let printed = 0;
  for (const m of app.matchAll(/escapeHtml\(\s*(?:(?:todayPlan|plan|day|slot|w|workout)\??\.name\b|(dayLabel)\b)/g)) {
    if (app.slice(Math.max(0, m.index - 9), m.index) === 'value="${') continue;   // an input's own value
    if (m[1] && ownerAt(app, m.index) !== 'openSlotEditorModal') continue;
    printed++;
    problems.push(`js/app.js:${app.slice(0, m.index).split(/\r?\n/).length} prints ${app.slice(m.index, m.index + 60).split(/\r?\n/)[0]}… — a plan day's stored name; print planDayName() of it`);
  }
  const sites = (app.match(/\bplanDayName\(/g) || []).length - 1;   // less the declaration
  const train = (src['js/storage.js'].match(/case 'train': \{[\s\S]*?\n {8}\}/) || [''])[0];
  if (!train) problems.push('js/storage.js DB.notif.text() has no `case \'train\'` block where this contract looks');
  else if (!/planDayName/.test(train)) problems.push('the training reminder\'s title prints the day\'s stored name — read it through planDayName (typeof-guarded: app.js loads after storage.js)');
  contract(`a plan day's name is printed through planDayName() (${sites} call sites, ${printed} printing it raw; and the training reminder)`, problems);
}

// 52 — a dialog that must be answered is never REPLACED by one that need not
// be, and the boot-time weekly review opens only on Home, over nothing. There is
// one #modal-root and openModal() rewrites it, so the review (load + 400 ms) used
// to land on a conflict or duplicate-account hold that had arrived first — the
// hold set, the dialog gone — and over whatever screen the user had reached.
//   (a) openModal() defaults `hold` to `!dismissible`, marks a held overlay,
//       and refuses a lesser sheet over one BEFORE it writes;
//   (b) the unreadable-storage dialog is held too;
//   (c) openWeeklyReview() asks bootSheetMayOpen() before it spends its stamp,
//       and that guard names Home, the modal root, the .app sheets and the gates.
{
  const problems = [];
  const om = topFn('js/ui.js', 'openModal');
  if (!om) problems.push('js/ui.js has no top-level openModal');
  else {
    if (!/\bhold\s*=\s*!dismissible\b/.test(om.split('\n')[0])) problems.push('openModal() does not default `hold` to `!dismissible` — a must-answer dialog would be replaceable unless every caller remembered to say so');
    const refuse = om.search(/data-hold="1"\]:not\(\.is-out\)/), write = om.indexOf('root.innerHTML');
    if (refuse < 0) problems.push('openModal() does not look for a held overlay before it writes — a lesser sheet replaces a dialog that must be answered');
    else if (write >= 0 && refuse > write) problems.push('openModal() looks for a held overlay only AFTER it has rewritten #modal-root');
    if (!/dataset\.hold\s*=/.test(om)) problems.push('openModal() never marks the overlay it opens as held');
  }
  if (!/hold:\s*true/.test(topFn('js/app.js', 'showUnreadableDialog'))) problems.push('the unreadable-storage dialog is not held — a lesser sheet can replace the only rescue offered in READ-ONLY mode');
  const wr = topFn('js/app.js', 'openWeeklyReview');
  const guardAt = wr.search(/bootSheetMayOpen\(\)/), stampAt = wr.indexOf('setReviewSeen');
  if (!wr) problems.push('js/app.js has no top-level openWeeklyReview');
  else if (guardAt < 0) problems.push('openWeeklyReview() does not ask bootSheetMayOpen() — it opens over another screen, a gate or a dialog');
  else if (stampAt >= 0 && guardAt > stampAt) problems.push('openWeeklyReview() asks bootSheetMayOpen() only after spending its once-a-week stamp');
  const guard = topFn('js/app.js', 'bootSheetMayOpen');
  if (!guard) problems.push('js/app.js has no top-level bootSheetMayOpen()');
  else for (const [need, what] of [[/currentView !== 'home'/, 'the user being on Home'], [/#modal-root/, 'the modal root'], [/\.app > \.sheet-overlay/, 'the sheets on .app'], [/\.auth-gate/, 'the gates']]) {
    if (!need.test(guard)) problems.push(`bootSheetMayOpen() does not ask about ${what}`);
  }
  contract('a dialog that must be answered is never replaced by one that need not be, and the weekly review opens only on Home over nothing', problems);
}

// 53 — weekRanges() hands back DATES; addDaysISO() takes an ISO STRING. The
// weekly review passed it one, got 'NaN-NaN-NaN' back, and its improvement line
// — half of what the review is for — never rendered, with no error anywhere.
// isoOf() converts; a Date bound stays a Date for inRangeISO().
//
// ⚠️ THE DATE ARRIVED SECOND-HAND, WHICH IS WHY A DESTRUCTURE OF weekRanges()
// ALONE CANNOT SEE IT: weeklyReviewDue() read weekRanges() and handed lastStart
// on inside its result, and openWeeklyReview() took it from THAT. So the names
// are weekRanges()'s own four — thisStart, thisEnd, lastStart, lastEnd — plus
// whatever a function destructures from it, wherever they are read.
{
  const problems = [];
  const names = new Set(['thisStart', 'thisEnd', 'lastStart', 'lastEnd']);
  for (const f of VIEWS) for (const d of src[f].matchAll(/(?:const|let)\s*\{([^}]*)\}\s*=\s*weekRanges\(\)/g)) {
    for (const x of d[1].split(',')) { const n = x.split(':').pop().trim(); if (/^\w+$/.test(n)) names.add(n); }
  }
  let reads = 0;
  for (const f of VIEWS) {
    const text = src[f];
    for (const m of text.matchAll(/addDaysISO\(\s*(\w+)\b/g)) {
      if (!names.has(m[1])) continue;
      reads++;
      problems.push(`${f}:${text.slice(0, m.index).split(/\r?\n/).length} ${ownerAt(text, m.index)}() passes ${m[1]} — a Date from weekRanges() — to addDaysISO(), which returns 'NaN-NaN-NaN' for it; isoOf() it, or stay in Date space`);
    }
  }
  contract(`no Date from weekRanges() reaches addDaysISO() (${names.size} names, ${reads} such reads)`, problems);
}

// 54 — "is this reminder still due?" is ONE predicate. scheduleForDate dropped a
// ticked dose, a met calorie target and a streak kept today — but only when the
// timers were ARMED, and ticking, eating or training does not re-arm them.
// deliver() re-asked about water alone, so the other three arrived for
// something the user had just done. Both ask DB.notif.stillDue() now, and
// deliver() carries no channel test of its own that could drift from it.
{
  const problems = [];
  const st = src['js/storage.js'];
  if (!/^ {4}stillDue\(item\)\s*\{/m.test(st)) problems.push('DB.notif has no stillDue(item)');
  const sched = (st.match(/^ {4}scheduleForDate\(iso, opts\)\s*\{[\s\S]*?^ {4}\},/m) || [''])[0];
  if (!/this\.stillDue\(/.test(sched)) problems.push('scheduleForDate() does not ask this.stillDue() — the arming rule and the firing rule can drift apart');
  const del = topFn('js/app.js', 'deliver');
  if (!/DB\.notif\.stillDue\(item\)/.test(del)) problems.push('deliver() does not ask DB.notif.stillDue(item) at fire time');
  if (/DB\.(water|supplements|foodLogs|sessions)\./.test(del)) problems.push('deliver() tests a channel\'s state itself — that rule belongs in stillDue(), where scheduleForDate reads it too');
  contract('a reminder asks one predicate whether it is still due, when it is armed and again when it fires', problems);
}

// 55 — deleting a custom exercise takes its photo off the server. Both delete
// paths called DB.exercises.remove(), which clears only the local side store,
// and left {uid}/{id}.jpg in the bucket for as long as the account exists.
// deleteCustomExercise() reads the pointer first, removes, then asks the bucket
// to let go — best-effort, and never in the way of the delete itself.
{
  const problems = [];
  let calls = 0;
  for (const f of VIEWS) {
    const text = src[f];
    for (const m of text.matchAll(/DB\.exercises\.remove\(/g)) {
      const lineStart = text.lastIndexOf('\n', m.index) + 1;
      if (text.slice(lineStart, m.index).includes('//')) continue;   // a comment naming the call
      calls++;
      if (ownerAt(text, m.index) === 'deleteCustomExercise') continue;
      problems.push(`${f}:${text.slice(0, m.index).split(/\r?\n/).length} calls DB.exercises.remove() directly — go through deleteCustomExercise(), or the photo stays in the bucket`);
    }
  }
  const fn = topFn('js/app.js', 'deleteCustomExercise');
  if (!fn) problems.push('js/app.js has no top-level deleteCustomExercise()');
  else {
    const read = fn.indexOf('imagePath'), rm = fn.indexOf('DB.exercises.remove(');
    if (read < 0 || rm < 0 || read > rm) problems.push('deleteCustomExercise() must read imagePath BEFORE DB.exercises.remove() — the pointer goes with the exercise');
    if (!/removeExerciseImage/.test(fn)) problems.push('deleteCustomExercise() never asks Cloud.removeExerciseImage()');
  }
  contract(`every custom-exercise delete takes its photo off the server too (${calls} remove call${calls === 1 ? '' : 's'})`, problems);
}

// Shared by 60–61: every <button …>…</button> a view script emits. The start
// tag ends at the first '>' OUTSIDE a ${…} — an arrow function inside one
// (`${xs.map((x) => …)}`) carries a '>' that is not the tag's end.
const BUTTONS = VIEWS.flatMap((f) => {
  const text = src[f], out = [];
  for (const m of text.matchAll(/<button\b/g)) {
    let depth = 0, end = -1;
    for (let i = m.index; i < text.length && end < 0; i++) {
      if (depth === 0 && text[i] === '$' && text[i + 1] === '{') { depth = 1; i++; }
      else if (depth > 0) { if (text[i] === '{') depth++; else if (text[i] === '}') depth--; }
      else if (text[i] === '>') end = i;
    }
    if (end < 0) continue;
    const close = text.indexOf('</button>', end);
    out.push({ f, line: text.slice(0, m.index).split(/\r?\n/).length, tag: text.slice(m.index, end + 1), body: close < 0 ? '' : text.slice(end + 1, close) });
  }
  return out;
});
const buttonKey = (tag) => (tag.match(/\bid="([\w-]+)"/) || [])[1] || (tag.match(/\bclass="\s*([\w-]+)/) || [])[1] || '(no class)';

// 60 — every icon-only or empty <button> has an accessible name. A button whose
// body is an icon or nothing is announced as «button» and no more: the
// supplement sheet's eight colour swatches were eight of them, on a sheet that
// names every other control. openModal names every [data-close] from one
// place; a button whose text is written at runtime is named below with the
// function that writes it.
{
  const problems = [];
  const RUNTIME = {
    'toast-action': 'showToast() writes the action label into it before the toast shows',
    'sc-action': 'updateSaveCenter() writes the action label into it on every state',
  };
  const textOf = (body) => body
    .replace(/\$\{\s*icon\([^{}]*\)\s*\}/g, '')        // ${icon('x', 20)}
    .replace(/'\s*\+\s*icon\([^()]*\)\s*\+\s*'/g, '')  // ' + icon('x', 18) + '
    .replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, '').replace(/['"+\s]/g, '');
  for (const b of BUTTONS) {
    if (/\baria-label(?:ledby)?=|\btitle=|\bdata-close\b/.test(b.tag) || textOf(b.body) !== '' || RUNTIME[buttonKey(b.tag)]) continue;
    problems.push(`${b.f}:${b.line} <button …${buttonKey(b.tag)}…> holds only an icon (or nothing) and carries no aria-label — a screen reader announces «button» and nothing else`);
  }
  contract(`every icon-only or empty <button> has an accessible name (${BUTTONS.length} buttons, ${Object.keys(RUNTIME).length} named at runtime)`, problems);
}

// 61 — a chosen option says so to a screen reader. Eight option groups (and
// six more a scan found beside them) marked the choice with a CSS class alone
// — language, unit, text size, the filters, the compare tabs, the colour
// swatches — while the theme picker on the same screen used role=radio +
// aria-checked. A reader could not tell which was chosen.
//   (a) a <button> whose class is conditional on a state word (active, sel, on,
//       selected) carries aria-pressed, aria-checked or aria-selected;
//   (b) a handler that flips that class goes through setChosen() (js/ui.js),
//       which writes the class and the state together, or writes an aria-
//       state within two lines of the flip.
{
  const problems = [];
  const STATE_WORDS = new Set(['active', 'sel', 'on', 'selected']);
  let options = 0;
  for (const b of BUTTONS) {
    const cls = (b.tag.match(/\bclass="([^"]*)"/) || [])[1] || '';
    if (!cls.includes('?')) continue;   // a static class states nothing
    const words = [...cls.matchAll(/'([^']*)'/g)].flatMap((m) => m[1].trim().split(/\s+/));
    if (!words.some((w) => STATE_WORDS.has(w))) continue;
    options++;
    if (!/\baria-(?:pressed|checked|selected)=/.test(b.tag)) problems.push(`${b.f}:${b.line} <button …${buttonKey(b.tag)}…> shows its state only as a class — add aria-checked (role=radio in a named radiogroup) or aria-pressed`);
  }
  // The router's own .view toggle is not an option: a view is shown, not chosen.
  const ROUTER = /\$\$\('\.view'\)/;
  let flips = 0;
  for (const f of VIEWS) {
    const text = src[f], lines = text.split(/\r?\n/);
    for (const m of text.matchAll(/classList\.(?:toggle|add|remove)\(\s*'(?:active|sel|on|selected)'/g)) {
      const i = text.slice(0, m.index).split(/\r?\n/).length - 1, ln = lines[i];
      if (/^\s*\/\//.test(ln)) continue;
      flips++;
      if (ROUTER.test(ln) || ownerAt(text, m.index) === 'setChosen') continue;
      if (/\baria-(?:pressed|checked|selected|current)\b/.test(lines.slice(i, i + 3).join('\n'))) continue;
      problems.push(`${f}:${i + 1} flips an option's class with no state beside it — use setChosen(el, on) so the class and aria- state cannot drift: ${ln.trim().slice(0, 90)}`);
    }
  }
  contract(`every option carries its state for a screen reader (${options} conditional option buttons, ${flips} class flips)`, problems);
}

// Shared by 62–63: styles.css with its comments blanked (offsets and lines
// kept, so a line number printed here is the line in the file), and every
// { } block with its head, whether that head is an at-rule, and its parent.
const CSS_CLEAN = read('styles.css').replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
const CSS_BLOCKS = (() => {
  const out = [], stack = [];
  let head = 0;
  for (let i = 0; i < CSS_CLEAN.length; i++) {
    const c = CSS_CLEAN[i];
    if (c === '{') {
      const h = CSS_CLEAN.slice(head, i).replace(/\s+/g, ' ').trim();
      const b = { head: h, at: h.startsWith('@'), open: i, close: CSS_CLEAN.length, parent: stack[stack.length - 1] || null };
      out.push(b); stack.push(b); head = i + 1;
    } else if (c === '}') { const b = stack.pop(); if (b) b.close = i; head = i + 1; }
    else if (c === ';') head = i + 1;
  }
  return out;
})();
const cssLine = (i) => CSS_CLEAN.slice(0, i).split('\n').length;
// the innermost block a declaration sits in
const cssOwner = (i) => CSS_BLOCKS.reduce((best, b) => (b.open < i && b.close > i && (!best || b.open > best.open) ? b : best), null);

// 62 — every font size is on the type scale. «Larger text» (body.text-lg,
// v380) raises the --fs-* tokens, and 306 font sizes were px literals it could
// not reach: the figures, units, captions, calendar and set tables kept their
// size for the person who asked for bigger type. A size is a token, a calc()
// over var(--fs-scale) or a token, a relative value, or an exception named
// below with its reason. Every --fs-* token is also redeclared under
// body.text-lg (v385: a token that sits out the large size is invisible), and
// no view script writes an inline px font size.
{
  const problems = [];
  const EXCEPT = {
    '.bento-card-bg.fallback': 'the initials are a picture of a fixed tile standing in for a missing photo, not text to read',
    '.bento-card.wide .bento-card-bg.fallback': 'the same picture on the wide tile',
    '.sd-thumb.fallback': 'the initials fill a fixed 44px thumbnail in place of the photo',
    '.run-ex-media.fallback': 'the initials fill the fixed media box in place of the photo',
  };
  const literal = [];
  for (const m of CSS_CLEAN.matchAll(/font-size\s*:\s*([^;}]+)/g)) {
    const v = m[1].trim();
    if (/^var\(--fs-[\w-]+(?:\s*,[^)]*)?\)$/.test(v) || (/^calc\(/.test(v) && /var\(--fs-[\w-]+\)/.test(v))) continue;
    if (/^(?:inherit|initial|unset|revert|smaller|larger|[\d.]+(?:em|%))$/.test(v)) continue;
    const owner = cssOwner(m.index);
    if (owner && EXCEPT[owner.head]) continue;
    literal.push(`styles.css:${cssLine(m.index)} ${owner ? owner.head.slice(0, 48) : '?'} { font-size: ${v} }`);
  }
  if (literal.length) problems.push(`${literal.length} font sizes sit outside the type scale, where «Larger text» cannot reach them — first: ${literal.slice(0, 4).join(' · ')}`);
  const decl = [...CSS_CLEAN.matchAll(/(--fs-[\w-]+)\s*:\s*([^;}]+)/g)].map((m) => ({ name: m[1], v: m[2].trim(), owner: cssOwner(m.index) }));
  const rootT = decl.filter((d) => d.owner && /(?:^|,)\s*:root\b/.test(d.owner.head) && !d.owner.parent);
  const lgT = decl.filter((d) => d.owner && d.owner.head === 'body.text-lg' && !d.owner.parent);
  const lgNames = new Set(lgT.map((d) => d.name));
  for (const d of rootT) if (!lgNames.has(d.name)) problems.push(`${d.name} is declared in :root and never under a top-level body.text-lg — it sits out the larger size`);
  const scale = (list) => (list.find((d) => d.name === '--fs-scale') || {}).v;
  if (scale(rootT) !== '1') problems.push(`--fs-scale must be 1 in :root (found ${scale(rootT)})`);
  if (!(Number(scale(lgT)) > 1)) problems.push(`--fs-scale must be above 1 under body.text-lg (found ${scale(lgT)})`);
  for (const f of VIEWS) src[f].split(/\r?\n/).forEach((ln, i) => {
    if (/font-size\s*:\s*[\d.]+px/.test(ln)) problems.push(`${f}:${i + 1} writes an inline px font size — use a var(--fs-*) token, calc(Npx * var(--fs-scale)), or a class on the type scale`);
  });
  contract(`every font size is on the type scale, and «Larger text» reaches all of it (${Object.keys(EXCEPT).length} named exceptions)`, problems);
}

// 63 — styles.css nests no rule inside a style rule. CSS nesting reached
// Chrome at 112 (and a rule opening with a type selector, like body.text-lg,
// only at 120), while capacitor.config.json declares a WebView floor of 80.
// Below that floor a nested rule is an invalid DECLARATION: the parser skips
// it to the next ';' — and the text-lg rules sat inside the :root block, so the
// skip swallowed --fw-display with them. At-rules (@media, @supports,
// @keyframes) may hold rules; a style rule may hold only declarations.
{
  const problems = CSS_BLOCKS.filter((b) => b.parent && !b.parent.at)
    .map((b) => `styles.css:${cssLine(b.open)} «${b.head.slice(0, 50)}» is nested inside the style rule «${b.parent.head.slice(0, 40)}» (line ${cssLine(b.parent.open)})`);
  contract(`styles.css nests no rule inside a style rule (${CSS_BLOCKS.length} blocks — the WebView floor cannot parse nesting)`, problems);
}

// 64 — every sheet on .app holds focus. The five that append their own
// overlay (rest, train-anyway, reorder, the permission sheet, the add-sheet)
// were built outside openModal and got none of its focus handling: focus stayed
// on the opener, Tab walked the page behind, and after Escape it was on <body>.
// holdSheetFocus() (js/ui.js) is their openModal: each creator calls it after
// mounting, lets go of it in its close, and gives its dialog tabindex="-1" —
// without which the focus() it asks for silently does nothing. The same scan
// contract 49 walks, so a sixth sheet meets both.
// The sixth (v401): «new cardio type», a `modal-overlay` built by hand and
// layered INTO #modal-root over the cardio sheet. It was outside both focus
// systems — openModal's trap belonged to the sheet underneath and pulled every
// Tab back into it, and Escape closed that sheet instead. A layered sheet also
// hands holdSheetFocus its own close as onEscape, so the key closes IT.
{
  const problems = [];
  let sheets = 0;
  for (const f of VIEWS) {
    for (const m of src[f].matchAll(/\.className\s*=\s*'(sheet-overlay|modal-overlay[^']*)'/g)) {
      sheets++;
      const owner = ownerAt(src[f], m.index), body = topFn(f, owner);
      const miss = [];
      if (!/holdSheetFocus\(overlay[,)]/.test(body)) miss.push('never calls holdSheetFocus(overlay)');
      if (m[1] !== 'sheet-overlay' && !/holdSheetFocus\(overlay,\s*\{[^}]*\bonEscape\b/.test(body)) miss.push('is layered into #modal-root but hands holdSheetFocus no onEscape — Escape would close the sheet underneath');
      if (!/\brelease\(\);/.test(body)) miss.push('never lets its focus go (release()) in its close');
      if (!/role="dialog"[^>]*tabindex="-1"|tabindex="-1"[^>]*role="dialog"/.test(body)) miss.push('its role="dialog" carries no tabindex="-1", so focusing it does nothing');
      if (miss.length) problems.push(`${f}: ${owner}() ${miss.join('; ')}`);
    }
  }
  if (!/^function holdSheetFocus\(/m.test(src['js/ui.js'])) problems.push('js/ui.js has no top-level holdSheetFocus()');
  contract(`every sheet built outside openModal takes focus, keeps Tab inside and gives focus back (${sheets} sheets)`, problems);
}

// 65 — the recipe import's client budget fits the Worker's caps («استخراج وصفة»).
// The phone decides how many stills, how many base64 characters each, how much
// soundtrack and how much caption to send; the Worker refuses anything over its
// own MAX_RECIPE_* with a 413 the user reads as «too large». Two files, one
// agreement, nothing else keeping it — and the Worker's clamp must never hand
// the editor a name longer than its own field lets a person type. Every number
// is READ, and one that cannot be read fails by name: a NaN compares false, and
// a check that compares nothing prints ✓ (the lesson recorded at contract 24).
{
  const problems = [];
  const fa = src['js/foodai.js'], food = src['js/food.js'], store = src['js/storage.js'];
  const worker = exists('backend/worker/gemini-worker.js') ? read('backend/worker/gemini-worker.js') : '';
  const num = (text, re, what, file) => {
    const n = Number((text.match(re) || [])[1]);
    if (!(n > 0)) problems.push(`could not read ${what} from ${file} — this check has gone silent`);
    return n;
  };
  const rx = (k) => num(fa, new RegExp('const ' + k + ' = (\\d+);'), k, 'js/foodai.js');
  const max = (k) => num(worker, new RegExp('const ' + k + ' = (\\d+);'), k, 'backend/worker/gemini-worker.js');
  const [frames, frameB64, imageB64, audioB64, textMax, dishes] = ['RX_FRAMES', 'RX_FRAME_B64', 'RX_IMAGE_B64', 'RX_AUDIO_B64', 'RX_TEXT_MAX', 'RX_MAX_DISHES'].map(rx);
  const [mFrames, mFrame, mTotal, mAudio, mText, mItems, mDishes] = ['MAX_RECIPE_FRAMES', 'MAX_RECIPE_FRAME', 'MAX_RECIPE_FRAMES_TOTAL', 'MAX_RECIPE_AUDIO', 'MAX_RECIPE_TEXT', 'MAX_RECIPE_ITEMS', 'MAX_RECIPE_DISHES'].map(max);
  // (perf batch 2026-09-27) the chat/photo/voice list: toItems() keeps at most
  // AI_MAX_ITEMS, which is the Worker's clampItems cap — no more cards than the
  // Worker would ever send, and no fewer than it may.
  const aiItems = rx('AI_MAX_ITEMS'), wItems = max('MAX_ITEMS');
  const toItems = fa.slice(fa.indexOf('function toItems('), fa.indexOf('\n  }', fa.indexOf('function toItems(')));
  if (!/\.slice\(0, AI_MAX_ITEMS\)/.test(toItems)) problems.push('js/foodai.js toItems() does not cap its list at AI_MAX_ITEMS — a reply of any length becomes that many cards');
  const clamp = worker.slice(worker.indexOf('function clampRecipe('), worker.indexOf('function readRecipe('));
  const cName = num(clamp, /name: text\(it && it\.name, (\d+)\)/, "clampRecipe's ingredient-name cap", 'backend/worker/gemini-worker.js');
  const cQty = num(clamp, /qty: text\(it && it\.qty, (\d+)\)/, "clampRecipe's qty cap", 'backend/worker/gemini-worker.js');
  const cRec = num(clamp, /name: text\(raw\.name, (\d+)\)/, "clampRecipe's recipe-name cap", 'backend/worker/gemini-worker.js');
  const items = num(store, /function cleanMealItems\(items\) \{\s*if \(!Array\.isArray\(items\) \|\| !items\.length \|\| items\.length > (\d+)\)/, "cleanMealItems' item cap", 'js/storage.js');
  const eName = num(food, /class="rec-name" data-f="name" maxlength="(\d+)"/, 'the ingredient name field\'s maxlength', 'js/food.js');
  const eQty = num(food, /class="rec-qty" data-f="qty" dir="auto" maxlength="(\d+)"/, 'the amount field\'s maxlength', 'js/food.js');
  const eRec = num(food, /id="rec-name" class="input rec-name-top" maxlength="(\d+)"/, 'the recipe name field\'s maxlength', 'js/food.js');
  const eText = num(food, /id="rx-text"[^>]*maxlength="(\d+)"/, '#rx-text\'s maxlength', 'js/food.js');
  const fits = (ok, msg) => { if (!ok) problems.push(msg); };
  if (!problems.length) {
    fits(frames <= mFrames, `the phone sends up to ${frames} stills (RX_FRAMES); the Worker takes ${mFrames}`);
    fits(frameB64 <= mFrame, `a video still may be ${frameB64} base64 chars (RX_FRAME_B64); the Worker takes ${mFrame} per still`);
    fits(frames * frameB64 <= mTotal, `${frames} stills × ${frameB64} chars = ${frames * frameB64}; the Worker takes ${mTotal} in all`);
    fits(imageB64 <= mFrame && imageB64 <= mTotal, `a photo may be ${imageB64} chars (RX_IMAGE_B64); the Worker takes ${mFrame} per still`);
    fits(audioB64 <= mAudio, `the soundtrack may be ${audioB64} chars (RX_AUDIO_B64); the Worker takes ${mAudio}`);
    fits(eText <= textMax && textMax <= mText, `#rx-text takes ${eText} chars, the phone sends ${textMax} (RX_TEXT_MAX), the Worker reads ${mText}`);
    fits(mItems <= items, `the Worker answers up to ${mItems} ingredients; a saved recipe holds ${items} (cleanMealItems)`);
    fits(aiItems === wItems, `the client keeps ${aiItems} AI items (AI_MAX_ITEMS); the Worker's clampItems keeps ${wItems} (MAX_ITEMS)`);
    fits(cName <= eName && cQty <= eQty && cRec <= eRec, `the Worker clamps names/amounts/recipe names to ${cName}/${cQty}/${cRec}; the editor's fields take ${eName}/${eQty}/${eRec}`);
    // v411: the dish chooser. Fewer on the phone drops a dish the Worker found
    // without a word; more lets a Worker change past the chooser's one screen
    // and its title ladder, whose plural form stops at ten («أطباق», not «طبقًا»).
    fits(dishes === mDishes && dishes <= 10, `the phone keeps ${dishes} dishes (RX_MAX_DISHES), the Worker answers up to ${mDishes} (MAX_RECIPE_DISHES) — they must be equal, and at most 10`);
  }
  contract(`the recipe import's client budget fits the Worker's caps (${frames} stills × ${frameB64} + ${audioB64} audio chars, ${mItems} ingredients, ${dishes} dishes), and the AI list stops where the Worker's does (${aiItems} items)`, problems);
}

// 66 — ONE kg↔lb rule. Weights are stored in kg. The rounding a weight gets when
// it is SHOWN (lb to the nearest 0.5, kg to 0.01) and when a typed value is
// STORED (kg to 0.01) was written out five times in js/app.js — the session
// sheet, session-day, the guided run, checkPR's toast and the plate maths — and
// ui.js's preference converters rounded kg differently from every display copy
// (a stored 62.3456 kg read 62.3456 on the weight card, 62.35 on the sheet).
// js/ui.js holds the rule once, the unit as an argument because three screens
// carry a unit of their own (toDisplayWeight / toStoredKg / kgToUnit), and the
// preference converters are those primitives with the preference filled in —
// checked by RUNNING them, not by reading them.
{
  const problems = [];
  for (const f of JS.filter((x) => x !== 'js/ui.js')) {
    for (const m of src[f].matchAll(/KG_TO_LB/g)) problems.push(`${f}:${src[f].slice(0, m.index).split('\n').length} converts kg↔lb with KG_TO_LB itself — call toDisplayWeight / toStoredKg / kgToUnit (js/ui.js)`);
  }
  const ui = src['js/ui.js'];
  const block = ui.slice(ui.indexOf('const KG_TO_LB'), ui.indexOf('\nfunction fmtWeight('));
  let pref = 'kg', w = null;
  try {
    const box = require('vm').createContext({ DB: { prefs: { get: () => ({ unit: pref }) } } });
    require('vm').runInContext(block + '\nthis.w = { convertWeightForDisplay, convertWeightToStorage, '
      + ['toDisplayWeight', 'toStoredKg', 'kgToUnit'].map((n) => `${n}: typeof ${n} === 'function' ? ${n} : null`).join(', ') + ' };', box);
    w = box.w;
  } catch (e) { problems.push('could not run js/ui.js\'s weight block: ' + e.message); }
  if (w) {
    for (const n of ['toDisplayWeight', 'toStoredKg', 'kgToUnit']) if (!w[n]) problems.push(`js/ui.js has no ${n}(value, unit) — the rule has no one place to live`);
    if (w.toDisplayWeight && w.toStoredKg && w.kgToUnit) {
      const RULE = [['toDisplayWeight', 62.3456, 'kg', 62.35], ['toDisplayWeight', 100, 'lb', 220.5], ['toStoredKg', '225', 'lb', 102.06], ['toStoredKg', '62.5', 'kg', 62.5], ['kgToUnit', 10, 'lb', 22.0462], ['kgToUnit', 10, 'kg', 10]];
      for (const [n, v, u, want] of RULE) if (w[n](v, u) !== want) problems.push(`${n}(${JSON.stringify(v)}, '${u}') is ${w[n](v, u)} — the rule says ${want}`);
      for (const u of ['kg', 'lb']) {
        pref = u;
        for (const v of [0, 2.5, 62.3456, 80.005, 102.0583, 142.5]) if (w.convertWeightForDisplay(v) !== w.toDisplayWeight(v, u)) problems.push(`convertWeightForDisplay(${v}) under '${u}' is ${w.convertWeightForDisplay(v)}; toDisplayWeight gives ${w.toDisplayWeight(v, u)}`);
        for (const v of ['100', '62.3456', 225]) if (w.convertWeightToStorage(v) !== w.toStoredKg(v, u)) problems.push(`convertWeightToStorage(${JSON.stringify(v)}) under '${u}' is ${w.convertWeightToStorage(v)}; toStoredKg gives ${w.toStoredKg(v, u)}`);
      }
    }
  }
  contract('one kg↔lb rule: KG_TO_LB is written only in js/ui.js, and the preference converters are its primitives (toDisplayWeight / toStoredKg / kgToUnit)', problems);
}

// 67 — one context key per concept, through the router. A dated screen reads
// its day from ctx.date; a screen with a unit of its own reads it from
// ctx.unit. The same two facts used to arrive under private spellings —
// dayDate ('day'), date→sdDate ('session-day'), date→runDate ('session-run'),
// foodLog.date ('foodlog'), sdUnit, runUnit — and a caller that guessed wrong
// landed on TODAY with no error (the run's Back once passed `dow`, a key
// nothing read). (a) The old spellings are refused in js/ and in the two tools
// that drive screens by context. (b) Every key a navigate('<view>', {…})
// literal or a { view, context } deep link passes is read by the renderer
// renderView() calls for that view.
{
  const problems = [];
  const lineOf = (text, i) => text.slice(0, i).split('\n').length;
  for (const f of [...JS, 'scripts/test-convenience-ui.js', 'scripts/ux-audit.js']) {
    const text = src[f] || (exists(f) ? read(f) : '');
    // (a DOM attribute read as dataset.sdUnit — data-sd-unit — is markup, not a context key)
    for (const m of text.matchAll(/(?<!dataset\.)\b(dayDate|sdDate|runDate|sdUnit|runUnit|foodLog)\b/g)) problems.push(`${f}:${lineOf(text, m.index)} uses the old context key «${m[1]}» — a dated screen reads ctx.date, a unit-carrying one ctx.unit`);
  }
  const renderer = Object.fromEntries([...topFn('js/app.js', 'renderView').matchAll(/case '([a-z-]+)':\s*(render\w+)\(el(?:,\s*viewContext\.(\w+))?\)/g)].map((m) => [m[1], { fn: m[2], arg: m[3] }]));
  const bodyOf = (name) => VIEWS.map((f) => topFn(f, name)).find(Boolean) || '';
  const balanced = (text, open) => { let d = 0; for (let i = open; i < text.length; i++) { if (text[i] === '{') d++; else if (text[i] === '}' && --d === 0) return text.slice(open + 1, i); } return ''; };
  const keysOf = (lit) => { const out = []; let d = 0, seg = ''; for (const ch of lit + ',') { if (ch === ',' && d === 0) { const k = (seg.match(/^\s*(\w+)\s*(?::|$)/) || [])[1]; if (k) out.push(k); seg = ''; continue; } if ('{[('.includes(ch)) d++; else if ('}])'.includes(ch)) d--; seg += ch; } return out; };
  let sites = 0;
  for (const f of JS) {
    for (const m of src[f].matchAll(/navigate\(\s*'([a-z-]+)'\s*,\s*\{|\{\s*view:\s*'([a-z-]+)',\s*context:\s*\{/g)) {
      const view = m[1] || m[2], r = renderer[view];
      sites++;
      if (!r) { problems.push(`${f}:${lineOf(src[f], m.index)} navigates to «${view}», which renderView() does not render`); continue; }
      const body = bodyOf(r.fn);
      for (const k of keysOf(balanced(src[f], m.index + m[0].length - 1))) {
        if (k !== r.arg && !new RegExp('\\b(?:viewContext|runCtx|ctx)\\.' + k + '\\b').test(body)) problems.push(`${f}:${lineOf(src[f], m.index)} passes «${k}» to «${view}», and ${r.fn}() never reads it — the screen falls back without a word`);
      }
    }
  }
  if (!sites) problems.push('found no navigate(\'<view>\', {…}) call — this check has gone silent');
  contract(`one context key per concept: dated screens read ctx.date, unit-carrying screens ctx.unit, and every key a navigation passes is read (${sites} navigations)`, problems);
}

// 68 — no top-level name in a view script is dead. Contract 39 asks this of
// js/ui.js alone; the same question over all four view scripts found exactly one
// (v401): groupMusclesFromExercises, whose only caller left with Home's muscle
// chips in v368, and the MUSCLE_INFO table only it read. Dead code in a 9,000-line
// file is not free — every reader has to prove to themselves it is dead before
// they can ignore it. Same corpus rule as 39: every shipped script and page,
// with the declaring file's own body minus its declaration lines. A comment that
// names a function counts as a use (a naive comment strip eats code at the
// first `accept="image/*"`), so this can under-report; it never accuses.
{
  const problems = [];
  const pages = PAGE_FILES.map(read).join('\n');
  let names = 0;
  for (const f of VIEWS) {
    const declared = [], body = [];
    src[f].split(/\r?\n/).forEach((line) => {
      const m = TOP_LEVEL.exec(line);
      if (m) { declared.push(m[1]); body.push(line.slice(line.indexOf(m[1]) + m[1].length)); } else body.push(line);
    });
    const corpus = JS.filter((x) => x !== f).map((x) => src[x]).concat(body.join('\n'), pages).join('\n');
    for (const n of declared) {
      if (n.startsWith('__')) continue;
      names++;
      if (!new RegExp('(?:^|[^\\w$])' + n.replace(/\$/g, '\\$') + '(?![\\w$])').test(corpus)) problems.push(`${f} declares \`${n}\` and nothing calls it — delete it (and whatever only it read)`);
    }
  }
  contract(`no top-level name in a view script is dead (${names} names across ${VIEWS.length} view scripts)`, problems);
}

// 69 — no CSS comment opens another inside it. CSS comments do not nest: the
// first */ closes the comment whatever /* came before it, and the text after
// that */ is CSS again. v364 inserted a block INSIDE the identity layer's
// banner — between its opening line and its prose — so for thirty-seven
// releases that prose was parsed as the selector of the next rule, and the
// rule was dropped: body { --card-border: 0 }, the first line of device 1.
// Nothing looked wrong in the file, no page errored, and every contract held.
{
  const problems = [];
  const lineAt = (text, i) => text.slice(0, i).split('\n').length;
  const sheets = [['styles.css', read('styles.css'), 0]];
  for (const f of PAGE_FILES) for (const m of read(f).matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) sheets.push([f, m[1], lineAt(read(f), m.index) - 1]);
  let comments = 0;
  for (const [f, css, base] of sheets) {
    for (let i = 0; ;) {
      const a = css.indexOf('/*', i);
      if (a < 0) break;
      const b = css.indexOf('*/', a + 2);
      if (b < 0) { problems.push(`${f}:${base + lineAt(css, a)} opens a comment that never closes — everything after it is gone`); break; }
      comments++;
      const k = css.slice(a + 2, b).indexOf('/*');
      if (k >= 0) problems.push(`${f}:${base + lineAt(css, a + 2 + k)} opens a comment inside the comment that began at line ${base + lineAt(css, a)} — the first */ closes both, and what follows it is parsed as CSS`);
      i = b + 2;
    }
  }
  contract(`no CSS comment opens another inside it (${comments} comments in styles.css and the pages' <style> blocks)`, problems);
}

// 70 — the APK link in version.json is one the app will open. js/update.js and
// get/index.html open apk.url only for an https host in their APK_HOSTS (v349),
// and CLAUDE.md told the next APK release to write a Google Drive share link
// there until v401. Followed, that makes every installed shell show the banner
// and then do nothing on the tap — no error, and contract 11b still green,
// because the committed binary and its hash never changed.
{
  const problems = [];
  const hostsIn = (text, file) => {
    const m = text.match(/APK_HOSTS\s*=\s*\[([^\]]*)\]/);
    if (!m) { problems.push(`${file} has no APK_HOSTS list — this check has gone silent`); return []; }
    return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
  };
  const upd = hostsIn(src['js/update.js'], 'js/update.js');
  const get = hostsIn(read('get/index.html'), 'get/index.html');
  if (upd.length && get.length && upd.slice().sort().join() !== get.slice().sort().join()) problems.push(`js/update.js allows [${upd}] and get/index.html [${get}] — one release, two allowlists`);
  let url = null;
  try { url = new URL(JSON.parse(read('version.json')).apk.url); } catch (e) { problems.push('version.json apk.url is not a URL: ' + e.message); }
  if (url && url.protocol !== 'https:') problems.push(`version.json apk.url is ${url.protocol} — both openers refuse anything but https`);
  if (url && upd.length && !upd.includes(url.hostname)) problems.push(`version.json apk.url's host ${url.hostname} is not in APK_HOSTS — the download banner's button would do nothing`);
  // (b) the CONSOLE is the third opener (OWASP audit 2026-09-27, security:client#4):
  //     admin.html rendered apk.url into an <a href> through esc() alone, which
  //     passes a javascript: URI untouched — and the pages' CSP keeps
  //     'unsafe-inline' on purpose. It carries a twin of safeDownloadUrl now,
  //     over the same APK_HOSTS, and the anchor is built from its answer.
  const adm = hostsIn(admin, 'admin.html');
  if (upd.length && adm.length && upd.slice().sort().join() !== adm.slice().sort().join()) problems.push(`js/update.js allows [${upd}] and admin.html [${adm}] — the console must open only the link the app would`);
  if (!/function safeDownloadUrl\(/.test(admin)) problems.push('admin.html has no safeDownloadUrl — a javascript: apk.url would reach an <a href> through esc() alone');
  if (/href="'\+esc\(apk\.url/.test(admin)) problems.push('admin.html renders apk.url into an href unguarded — esc() passes a javascript: URI; build the anchor from safeDownloadUrl(apk.url)');
  contract(`version.json's apk.url is an https link on a host the app's three openers allow (${url ? url.hostname : '?'}), and the console guards it like the app`, problems);
}

// 71 — a document that spells the script order spells the shipped one. The
// guide said «cloud → storage → app → health → notify → foodai → update» for
// six releases after the order had grown to thirteen. scripts/shipped.js is
// the one spelling; any arrow chain of six or more names in these documents
// must be it exactly (blockquote markers, backticks and line breaks ignored).
{
  const problems = [];
  const want = JS.map((f) => f.slice(3, -3)).join(' → ');
  let chains = 0;
  for (const f of ['CLAUDE.md', 'README.md', 'docs/LLD.md', 'docs/AUTOMATION.md']) {
    if (!exists(f)) continue;
    const flat = read(f).replace(/^> ?/gm, '').replace(/`/g, '').replace(/\s+/g, ' ');
    for (const m of flat.matchAll(/[\w-]+(?: → [\w-]+){5,}/g)) {
      chains++;
      if (m[0] !== want) problems.push(`${f} spells the script order «${m[0]}» — shipped: «${want}»`);
    }
  }
  if (!chains) problems.push('found no script order spelled in the documents — this check has gone silent');
  contract(`the documents that spell the script order spell the shipped one (${chains} places)`, problems);
}

// 72 — one glyph on every surface (owner decision, v403: the app's logo is the
// barbell the splash draws). The master is ICONS.dumbbell: two 3×6 outer plates,
// two 4×12 inner plates, a 5×3.2 shaft. Five surfaces redraw it in formats that
// cannot share a line of source — icons/icon.svg, the launcher foreground, the
// themed icon and the status-bar icon (VectorDrawable path data), and the
// splash's FIRST PAINTED FRAME (five flex boxes, each overridden by the first
// keyframe of its phase-A animation, which is what a `both` fill paints at t=0).
// Each is reduced to its boxes, normalised for scale and position, and held to
// the master within 0.02 glyph units, corners included; the coloured surfaces
// must also agree on the three fills. On v402 every one of them failed: they
// drew the cut V, the slot, and five equal bolts.
{
  const problems = [];
  const TOL = 0.02, ROLE = ['outer', 'inner', 'shaft', 'inner', 'outer'];
  const attr = (tag, k) => { const m = tag.match(new RegExp('(?:^|\\s)' + k + '="([^"]*)"')); return m ? m[1] : null; };
  const rectsIn = (svg) => [...svg.matchAll(/<rect\b([^>]*?)\/?>/g)].map(([, a]) => ({ x: +(attr(a, 'x') || 0), y: +(attr(a, 'y') || 0), w: +attr(a, 'width'), h: +attr(a, 'height'), r: +(attr(a, 'rx') || 0), cls: attr(a, 'class'), rect: true }));
  // Path data → one box per subpath. A diagonal, a curve, an arc that is not a
  // quarter circle, or a vertex off the subpath's own bounds makes it NOT a
  // rectangle — which is how the V reports itself.
  // THE ARC FLAGS ARE READ, NOT SKIPPED (v405, L8). An arc's endpoints alone
  // cannot tell a rounded corner from a bitten one: a flipped sweep-flag draws
  // the same quarter circle bulging INTO the plate (a concave corner), and a
  // large-arc flag of 1 draws the other 270°. Each arc's centre is derived from
  // the sweep the file actually wrote, and once the subpath's box is known the
  // centre must sit one radius inside it — where a convex corner's centre is.
  const pathBoxes = (d) => {
    const tok = String(d || '').match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) || [], out = [];
    let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0, cur = null;
    const n = () => +tok[i++];
    const seg = (nx, ny, arc, flags) => {
      const dx = Math.abs(nx - x), dy = Math.abs(ny - y);
      if (arc !== undefined ? !(arc > 0 && Math.abs(dx - arc) < 1e-6 && Math.abs(dy - arc) < 1e-6) : (dx > 1e-6 && dy > 1e-6)) cur.bad = true;
      if (arc > 0) {
        cur.r = Math.max(cur.r, arc);
        // Two candidate centres for a quarter arc; sweep 1 is clockwise on screen,
        // i.e. a positive cross product of (A−C, B−C) in y-down coordinates.
        const pick = [[nx, y], [x, ny]].find(([cx, cy]) => (((x - cx) * (ny - cy) - (y - cy) * (nx - cx)) > 0) === (flags.sweep === 1));
        cur.arcs.push({ cx: pick[0], cy: pick[1], r: arc, large: flags.large });
      }
      x = nx; y = ny; cur.pts.push([x, y]);
    };
    while (i < tok.length) {
      const at = i;
      if (/[a-zA-Z]/.test(tok[i])) cmd = tok[i++];
      const rel = cmd !== cmd.toUpperCase(), X = (v) => (rel ? x + v : v), Y = (v) => (rel ? y + v : v);
      const C = cmd.toUpperCase();
      if (C === 'M') { if (cur) out.push(cur); x = X(n()); y = Y(n()); sx = x; sy = y; cur = { pts: [[x, y]], r: 0, bad: false, arcs: [] }; cmd = rel ? 'l' : 'L'; }
      else if (!cur) { out.push({ pts: [[0, 0]], r: 0, bad: true, arcs: [] }); break; }
      else if (C === 'L') { const a = X(n()), b = Y(n()); seg(a, b); }
      else if (C === 'H') seg(X(n()), y);
      else if (C === 'V') seg(x, Y(n()));
      else if (C === 'A') { const rx = n(), ry = n(); n(); const large = n(), sweep = n(); const a = X(n()), b = Y(n()); seg(a, b, Math.abs(rx - ry) < 1e-6 ? rx : -1, { large, sweep }); }
      else if (C === 'Z') { if (Math.abs(x - sx) > 1e-6 || Math.abs(y - sy) > 1e-6) seg(sx, sy); out.push(cur); cur = null; }
      else { cur.bad = true; break; }
      if (i === at) { cur && (cur.bad = true); break; }
    }
    if (cur) out.push(cur);
    return out.map((p) => {
      const xs = p.pts.map((q) => q[0]), ys = p.pts.map((q) => q[1]);
      const b = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), r: p.r };
      const edge = p.pts.every(([px, py]) => [b.x, b.x + b.w].some((e) => Math.abs(px - e) < 1e-6) || [b.y, b.y + b.h].some((e) => Math.abs(py - e) < 1e-6));
      const inside = (v, lo, hi) => v >= lo - 1e-6 && v <= hi + 1e-6;
      const concave = p.arcs.some((a) => a.large !== 0 || !inside(a.cx, b.x + a.r, b.x + b.w - a.r) || !inside(a.cy, b.y + a.r, b.y + b.h - a.r));
      return Object.assign(b, { rect: !p.bad && edge && !concave, why: p.bad || !edge ? 'a diagonal or a curve' : concave ? 'an arc bent the wrong way (a flipped sweep or a large arc)' : '' });
    });
  };
  // x' = (x - pivot) * scale + pivot + translate — VectorDrawable's order; an SVG translate+scale is the same with pivot 0.
  const place = (b, T) => ({ ...b, x: (b.x - T.px) * T.sx + T.px + T.tx, y: (b.y - T.py) * T.sy + T.py + T.ty, w: b.w * T.sx, h: b.h * T.sy, r: b.r * T.sx });
  const ID = { sx: 1, sy: 1, tx: 0, ty: 0, px: 0, py: 0 };
  const dm = src['js/catalog.js'].match(/^\s+dumbbell:\s*'([^']*)'/m);
  const master = dm ? rectsIn(dm[1]) : [];
  const inkW = (bs) => Math.max(...bs.map((b) => b.x + b.w)) - Math.min(...bs.map((b) => b.x));
  const norm = (bs) => {
    const x0 = Math.min(...bs.map((b) => b.x)), y0 = Math.min(...bs.map((b) => b.y)), k = inkW(master) / inkW(bs);
    return bs.map((b) => ({ ...b, x: (b.x - x0) * k, y: (b.y - y0) * k, w: b.w * k, h: b.h * k, r: b.r * k })).sort((a, b) => a.x - b.x || a.y - b.y);
  };
  const fills = [];                // [surface, role -> fill], only for surfaces whose shape held
  // WHERE the glyph sits on its canvas (v405, L8): norm() strips translation and
  // scale so the SHAPE can be compared, which also means a glyph slid off-centre
  // or scaled out past the launcher's safe zone would still match. So, on the
  // placed boxes: the ink's centre on the canvas centre (±0.05 units), and every
  // corner inside the surface's safe zone — the maskable circle for icon.svg
  // (radius 204.8 px), the adaptive icon's inner 72dp (18..90) for the launcher
  // and monochrome layers, 2..22 for the 24dp status-bar icon.
  const placed = (name, bs, spec) => {
    if (!bs.length) return;
    const x0 = Math.min(...bs.map((b) => b.x)), x1 = Math.max(...bs.map((b) => b.x + b.w));
    const y0 = Math.min(...bs.map((b) => b.y)), y1 = Math.max(...bs.map((b) => b.y + b.h));
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, f = (v) => +v.toFixed(3);
    if (Math.abs(cx - spec.cx) > 0.05 || Math.abs(cy - spec.cy) > 0.05) problems.push(`${name}: the glyph's centre sits on (${f(cx)}, ${f(cy)}), not the canvas centre (${spec.cx}, ${spec.cy})`);
    if (spec.radius) {
      const far = Math.max(...bs.flatMap((b) => [[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]]).map(([px, py]) => Math.hypot(px - spec.cx, py - spec.cy)));
      if (far > spec.radius + 1e-6) problems.push(`${name}: ink reaches ${f(far)} from the centre, outside the maskable safe circle (radius ${spec.radius})`);
    } else if (x0 < spec.lo - 1e-6 || y0 < spec.lo - 1e-6 || x1 > spec.hi + 1e-6 || y1 > (spec.yhi ?? spec.hi) + 1e-6) {
      problems.push(`${name}: ink spans x ${f(x0)}..${f(x1)}, y ${f(y0)}..${f(y1)} — outside the ${spec.lo}..${spec.hi}${spec.yhi != null ? ` × ${spec.lo}..${spec.yhi}` : ''} safe zone`);
    }
  };
  const compare = (name, bs, fillOf) => {
    const odd = bs.filter((b) => !b.rect);
    if (odd.length) return problems.push(`${name}: ${odd.length} of its ${bs.length} shape(s) are not rectangles (${[...new Set(odd.map((b) => b.why))].join('; ')}) — the mark is the five rectangles of ICONS.dumbbell`);
    if (bs.length !== master.length) return problems.push(`${name} draws ${bs.length} rectangle(s); ICONS.dumbbell is ${master.length}`);
    const A = norm(master), B = norm(bs), off = [];
    A.forEach((a, i) => { for (const k of ['x', 'y', 'w', 'h', 'r']) if (Math.abs(a[k] - B[i][k]) > TOL) off.push(`${ROLE[i]} #${i + 1} ${k} ${+B[i][k].toFixed(3)} ≠ ${a[k]}`); });
    if (off.length) return problems.push(`${name} is not ICONS.dumbbell's shape (glyph units, after scale/position): ${off.slice(0, 5).join('; ')}${off.length > 5 ? ` (+${off.length - 5} more)` : ''}`);
    if (fillOf) fills.push([name, B.map(fillOf)]);
  };
  if (master.length !== 5) problems.push(`ICONS.dumbbell in js/catalog.js has ${master.length} rects — this check expects the five-rectangle barbell`);

  // icons/icon.svg — the mark group (the <g> with a transform), and nothing drawn outside it but the tile.
  {
    const svg = read('icons/icon.svg').replace(/<!--[\s\S]*?-->/g, '').replace(/<defs>[\s\S]*?<\/defs>/g, '');
    const g = svg.match(/<g\b[^>]*\btransform="([^"]*)"[^>]*>([\s\S]*?)<\/g>/);
    const vb = (svg.match(/viewBox="0 0 (\d+) (\d+)"/) || []).slice(1).map(Number);
    const dark = {};
    for (const m of (svg.match(/<style>([\s\S]*?)(?:@media|<\/style>)/) || ['', ''])[1].matchAll(/\.([\w-]+)\s*\{\s*fill:\s*(#[0-9a-f]{6})/gi)) dark[m[1]] = m[2].toLowerCase();
    if (!g) problems.push('icons/icon.svg has no transformed <g> holding the mark');
    else {
      const t = g[1].match(/translate\(\s*([-\d.]+)[\s,]+([-\d.]+)\s*\)\s*scale\(\s*([-\d.]+)(?:[\s,]+([-\d.]+))?\s*\)/);
      const T = t ? { ...ID, tx: +t[1], ty: +t[2], sx: +t[3], sy: +(t[4] || t[3]) } : ID;
      const bs = [...rectsIn(g[2]), ...[...g[2].matchAll(/<path\b([^>]*?)\/?>/g)].flatMap(([, a]) => pathBoxes(attr(a, 'd')))].map((b) => place(b, T));
      compare('icons/icon.svg', bs, (b) => dark[b.cls] || '?');
      placed('icons/icon.svg', bs, { cx: vb[0] / 2, cy: vb[1] / 2, radius: 0.4 * vb[0] });
      const rest = svg.replace(g[0], '');
      const extra = [...rectsIn(rest).filter((r) => !(r.x === 0 && r.y === 0 && r.w === vb[0] && r.h === vb[1])), ...rest.matchAll(/<path\b/g)];
      if (extra.length) problems.push(`icons/icon.svg draws ${extra.length} shape(s) outside its mark besides the tile — the V's slot and hairline were exactly that`);
    }
  }

  // The three VectorDrawables: every <path>, placed through its <group>'s transform.
  const RES = 'android/app/src/main/res/drawable/';
  for (const f of ['ic_launcher_foreground.xml', 'ic_launcher_monochrome.xml', 'ic_stat_vault.xml', 'widget_mark.xml']) {
    if (!fs.existsSync(path.join(root, RES + f))) { problems.push(`${RES + f} does not exist — ${f === 'widget_mark.xml' ? 'the home-screen widgets draw the whole barbell from it' : 'it is one of the surfaces that draw the mark'}`); continue; }
    const xml = read(RES + f).replace(/<!--[\s\S]*?-->/g, '');
    const bs = [];
    for (const m of xml.matchAll(/<group\b([^>]*)>([\s\S]*?)<\/group>|<path\b([^>]*?)\/>/g)) {
      const G = m[1] || '', num = (k, d) => { const v = attr(G, 'android:' + k); return v == null ? d : +v; };
      const T = { sx: num('scaleX', 1), sy: num('scaleY', 1), tx: num('translateX', 0), ty: num('translateY', 0), px: num('pivotX', 0), py: num('pivotY', 0) };
      for (const [, p] of m[1] != null ? m[2].matchAll(/<path\b([^>]*?)\/>/g) : [[null, m[3]]]) {
        const fill = String(attr(p, 'android:fillColor') || '').replace(/^#(?:[0-9a-f]{2})?([0-9a-f]{6})$/i, '#$1').toLowerCase();
        for (const b of pathBoxes(attr(p, 'android:pathData'))) bs.push({ ...place(b, T), fill });
      }
    }
    compare(RES + f, bs, f === 'ic_launcher_foreground.xml' || f === 'widget_mark.xml' ? (b) => b.fill : null);
    placed(RES + f, bs, f === 'ic_stat_vault.xml' ? { cx: 12, cy: 12, lo: 2, hi: 22 } : f === 'widget_mark.xml' ? { cx: 10.5, cy: 6, lo: 0, hi: 21, yhi: 12 } : { cx: 54, cy: 54, lo: 18, hi: 90 });
  }

  // THE HOME-SCREEN WIDGETS wear the logo too (owner, 2026-09-27: the logo is
  // every place a logo appears). Until APK 25 each widget's mark was the in-app
  // lockup's old look — two plate halves (widget_mark_start / widget_mark_end)
  // with a gap — and a widget changes only with a new APK. Each widget_mark
  // holder is ONE image of drawable/widget_mark (held to the glyph above) at the
  // glyph's 21:12 ink box, and neither half survives.
  {
    for (const old of ['widget_mark_start.xml', 'widget_mark_end.xml']) if (fs.existsSync(path.join(root, RES + old))) problems.push(`${RES + old} still exists — the widgets' old plate half; the mark is drawable/widget_mark, the whole barbell`);
    const LAY = 'android/app/src/main/res/layout/';
    for (const f of fs.readdirSync(path.join(root, LAY)).filter((x) => /^widget_.*\.xml$/.test(x))) {
      const xml = read(LAY + f).replace(/<!--[\s\S]*?-->/g, '');
      if (/@drawable\/widget_mark_(start|end)\b/.test(xml)) problems.push(`${LAY + f} still draws a plate half (@drawable/widget_mark_start/end) — the widget's logo is the whole barbell`);
      const at = xml.indexOf('android:id="@+id/widget_mark"');
      if (at < 0) continue;
      const holder = xml.slice(at, xml.indexOf('</LinearLayout>', at));
      const imgs = [...holder.matchAll(/<ImageView\b([^>]*?)\/>/g)].map(([, a]) => a);
      if (imgs.length !== 1 || !/android:src="@drawable\/widget_mark"/.test(imgs[0] || '')) { problems.push(`${LAY + f}: the widget_mark holder draws ${imgs.length} image(s)${imgs.length === 1 ? ' that are not @drawable/widget_mark' : ''} — it is ONE image of the whole barbell`); continue; }
      const dp = (k) => { const m = imgs[0].match(new RegExp('android:layout_' + k + '="([\\d.]+)dp"')); return m ? +m[1] : NaN; };
      const w = dp('width'), h = dp('height');
      if (!(Math.abs(w / h - 21 / 12) < 0.02)) problems.push(`${LAY + f}: the widget mark is ${w}dp × ${h}dp — the barbell's ink box is 21:12 (${+(h * 21 / 12).toFixed(2)}dp wide at ${h}dp), or it is squashed`);
    }
  }

  // The splash's first painted frame: the rest boxes (styles.css, last declaration
  // wins among the single-class rules), laid out as the flex row .vs-bolts is,
  // then each phase-A animation's first keyframe on top.
  {
    const css = read('styles.css').replace(/\/\*[\s\S]*?\*\//g, ' ');
    const decls = (body) => Object.fromEntries(body.split(';').map((d) => d.split(/:(.*)/s).map((s) => s.trim())).filter((d) => d[0] && d[1]));
    const frames = {};
    for (const m of css.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}/g)) {
      const first = m[2].match(/(?:^|\})\s*(?:from|0%)\s*\{([^{}]*)\}/);
      frames[m[1]] = first ? decls(first[1]) : {};
    }
    const rules = [...css.replace(/@keyframes\s+[\w-]+\s*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => [m[1].split(',').map((s) => s.trim()), decls(m[2])]);
    const on = (...sels) => Object.assign({}, ...rules.filter(([s]) => s.some((x) => sels.includes(x))).map(([, d]) => d));
    const U = {};
    const len = (v) => { const e = String(v).replace(/var\(--vs-([a-z])\)/g, (_, k) => '(' + U[k] + ')').replace(/calc|vmin|px/g, ''); return /^[\d.\s*/+()-]+$/.test(e) ? Function('return (' + e + ')')() : NaN; };
    const vs = on('.vs');
    U.u = len(vs['--vs-u']); if (vs['--vs-g']) U.g = len(vs['--vs-g']);
    const row = on('.vs-bolts'), gap = row.gap ? len(row.gap) : 0, bs = [];
    let x = 0;
    for (const c of ['vs-n1', 'vs-n2', 'vs-mid', 'vs-n4', 'vs-n5']) {
      const d = on('.vs-bolt', '.' + c);
      for (const [, a] of rules.filter(([s]) => s.includes('.vs-a .' + c))) for (const nm of String(a.animation || '').split(/[\s,]+/)) Object.assign(d, frames[nm] || {});
      const ms = len(d['margin-inline-start'] || d['margin-left'] || 0), me = len(d['margin-inline-end'] || d['margin-right'] || 0);
      const w = len(d.width), h = len(d.height), r = d['border-radius'] ? len(d['border-radius']) : 0;
      if ([ms, me, w, h, r].some(Number.isNaN)) { problems.push(`the splash: .${c}'s resting size does not resolve in --vs-u/--vs-g (${d.width} × ${d.height})`); continue; }
      x += ms;
      const op = d.opacity == null ? 1 : +d.opacity;
      bs.push({ x, y: -h / 2, w, h, r, rect: true, fill: String(d.background || '?').toLowerCase() + (op === 1 ? '' : ` at opacity ${op}`) });
      x += w + me + gap;
    }
    compare('the splash\'s first frame (styles.css .vs-n1….vs-n5)', bs, (b) => b.fill);

    // …AND IT STAYS THE LOGO (owner, 2026-09-27: «السبلاش ليس الجمرة الذي اتفقنا
    // عليه»). v403 kept the old phase-A keyframes, which grew each bolt to the
    // five-bolt heights (86u / 58u / 40u): frame 0 was the barbell and 0.3 s later
    // it was five tall bars again, held through the dwell. So every phase-A
    // animation on the bolts or their row may move or fade the barbell, never
    // re-shape it (no size, corner, colour or spacing property in any keyframe),
    // and must end where it started, so phase B takes over the resting logo.
    const SHAPE = /^(width|height|min-|max-|border-radius|background|margin|padding|gap|inset|top|bottom|left|right)/;
    const kf = {};
    for (const m of css.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}/g)) {
      kf[m[1]] = [...m[2].matchAll(/([\w%,\s.]+)\{([^{}]*)\}/g)].map(([, at, body]) => [at.trim(), decls(body)]);
    }
    const phaseA = rules.filter(([s]) => s.some((x) => /^\.vs-a \.vs-(n\d|mid|bolt|bolts|mark)$/.test(x)));
    for (const [sels, a] of phaseA) {
      for (const nm of String(a.animation || '').split(',').map((p) => p.trim().split(/\s+/)[0]).filter(Boolean)) {
        const fr = kf[nm];
        if (!fr) { problems.push(`the splash: ${sels.join(', ')} runs @keyframes ${nm}, which styles.css does not define`); continue; }
        for (const [at, d] of fr) for (const p of Object.keys(d)) if (SHAPE.test(p)) problems.push(`the splash's phase A re-shapes the barbell: @keyframes ${nm} (${sels.join(', ')}) animates ${p} at ${at} — the logo must keep its shape until the door opens; move or fade it (transform / opacity), never resize it`);
        const start = fr.find(([at]) => /(^|,)\s*(from|0%)\s*(,|$)/.test(at)), end = fr.find(([at]) => /(^|,)\s*(to|100%)\s*(,|$)/.test(at));
        const norm = (d) => JSON.stringify(Object.fromEntries(Object.entries((d && d[1]) || {}).map(([k, v]) => [k, /^(none|1|translate\(0(px)?(, ?0(px)?)?\)|scale\(1\))$/.test(v) ? 'rest' : v])));
        if (norm(start) !== norm(end)) problems.push(`the splash: @keyframes ${nm} ends somewhere other than where it starts (${norm(start)} → ${norm(end)}) — phase B must take over the resting logo`);
      }
    }

    // THE DOOR (owner, 2026-09-27: «ما تطلع كلمة VAULT فيه، ما لها داعي … الشعار
    // والأنميشن من النصف الطولي يفتح، مش بالعرض، وينزل بعدها مكونات الصفحة»):
    // the splash carries NO word — the barbell is the whole mark; the door is two
    // leaves meeting on the VERTICAL centre line, each opening sideways (translateX
    // only), so the barbell splits through its shaft; and the page it reveals
    // arrives from ABOVE (the clock asks VltMotion.stagger for the drop).
    const html = read('index.html');
    const s0 = html.indexOf('<div class="vs" id="splash"');
    let splash = '';
    if (s0 < 0) problems.push('index.html has no <div class="vs" id="splash">');
    else {
      const tagRe = /<div\b|<\/div>/g; tagRe.lastIndex = s0; let depth = 0, t;
      while ((t = tagRe.exec(html))) { depth += t[0] === '</div>' ? -1 : 1; if (!depth) { splash = html.slice(s0, t.index + t[0].length); break; } }
    }
    const words = splash.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (words) problems.push(`the splash carries text («${words.slice(0, 40)}») — the barbell is the whole mark, no word under it`);
    if (/\bvs-word\b/.test(css)) problems.push('styles.css still styles .vs-word — the splash has no word');
    const leaves = [...splash.matchAll(/class="vs-leaf (vs-leaf-[a-z]+)"/g)].map((x) => x[1]);
    if (leaves.join() !== 'vs-leaf-l,vs-leaf-r') problems.push(`the splash's leaves are ${leaves.join(', ') || 'missing'} — the door is a LEFT and a RIGHT leaf meeting on the vertical centre line`);
    for (const lf of ['vs-leaf-l', 'vs-leaf-r']) {
      const ph = rules.filter(([s]) => s.includes('.vs-b .' + lf));
      const anims = ph.flatMap(([, a]) => String(a.animation || '').split(',').map((p) => p.trim().split(/\s+/)[0]).filter(Boolean));
      if (!anims.length) { problems.push(`the splash: .${lf} has no phase-B animation — the door must open`); continue; }
      for (const nm of anims) for (const [, d] of kf[nm] || []) {
        const tr = String(d.transform || '');
        if (!/^translateX\(/.test(tr)) problems.push(`the splash: .${lf} opens with «${tr || 'no transform'}» (@keyframes ${nm}) — the door opens sideways from the vertical middle (translateX), not up and down`);
      }
    }
    if (!/VltMotion\.stagger\(\s*host\s*,\s*0\s*,\s*true\s*\)/.test(html)) problems.push("the door's clock does not ask VltMotion.stagger(host, 0, true) — the page it reveals must drop in from above");
    if (!/drop\s*\?\s*'-24px'/.test(read('js/motion.js'))) problems.push("js/motion.js stagger() has no drop offset (--ey '-24px') for the door's reveal");
  }

  // THE LOGO INSIDE THE APP (owner, 2026-09-27: «ليش ما تم تغيير اللوقو»). v403
  // changed every OUTSIDE surface and left the in-app lockup as two cropped,
  // all-orange plate halves around VAULT/TRAIN — the old look on the top bar of
  // five screens, the sign-in page, onboarding and the console. The lockup now
  // draws the WHOLE barbell, the glyph's five rectangles, in the three role
  // fills (outer / inner / shaft through --mark-outer, --mark-inner, --text), and
  // the console's two hand-inlined copies do the same. No cropped half remains.
  {
    const ui = src['js/ui.js'];
    const at = ui.indexOf('function brandLockup(');
    const body = at < 0 ? '' : ui.slice(at, ui.indexOf('\n}\n', at));
    const mk = ui.indexOf('function barbellMark(');
    const mark = mk < 0 ? '' : ui.slice(mk, ui.indexOf('\n}\n', mk));
    if (at < 0) problems.push('js/ui.js has no brandLockup()');
    if (/viewBox="1\.5 6 8 12"|viewBox="14\.5 6 8 12"/.test(body + mark)) problems.push('brandLockup() still crops the barbell into two plate halves (viewBox 1.5 6 8 12 / 14.5 6 8 12) — the in-app logo is the whole barbell');
    if (!/barbellMark\(/.test(body)) problems.push('brandLockup() does not draw barbellMark() — the in-app logo is the whole barbell');
    const roleOf = { 'bm-o': 'outer', 'bm-i': 'inner', 'bm-s': 'shaft' };
    const bs = [...mark.matchAll(/<rect class="(bm-[ois])"([^>]*)\/?>/g)].map(([, cls, a]) => ({ x: +(attr(a, 'x') || 0), y: +(attr(a, 'y') || 0), w: +attr(a, 'width'), h: +attr(a, 'height'), r: +(attr(a, 'rx') || 0), rect: true, role: roleOf[cls] }));
    if (!bs.length) problems.push('barbellMark() draws no <rect class="bm-…"> — the lockup has no barbell');
    else {
      compare('the in-app lockup (js/ui.js barbellMark)', bs, null);
      const order = bs.slice().sort((p, q) => p.x - q.x).map((b) => b.role).join(',');
      if (order !== ROLE.join(',')) problems.push(`the in-app lockup's rectangles wear the roles ${order} — the barbell is outer, inner, shaft, inner, outer`);
    }
    const css = read('styles.css');
    for (const [cls, tok] of [['bm-o', '--mark-outer'], ['bm-i', '--mark-inner'], ['bm-s', '--text']]) {
      if (!new RegExp('\\.' + cls + '\\s*\\{\\s*fill:\\s*var\\(' + tok + '\\)').test(css)) problems.push(`styles.css does not fill .${cls} with var(${tok}) — the lockup's ${roleOf[cls]} role must wear the icon's colour`);
    }
    const adm = read('admin.html');
    if (/viewBox="1\.5 6 8 12"|viewBox="14\.5 6 8 12"/.test(adm)) problems.push("admin.html still hand-inlines the two cropped plate halves — the console's logo is the whole barbell too");

    // …AND THE BARBELL IS THE WHOLE LOGO (owner, 2026-09-27, on the sign-in
    // card's VAULT / TRAIN: «شيلهم خلص»), as the splash has been since v409.
    // The lockup draws no word, so it names itself for a screen reader instead;
    // no rule styles the retired wordmark; and the face that existed only for
    // it (Archivo) is not downloaded by the app when nothing sets it.
    if (/\bbl-(?:name|sub|text)\b|>\s*(?:VAULT|TRAIN)\s*</.test(body)) problems.push('brandLockup() still draws the VAULT / TRAIN wordmark — the barbell is the whole logo, no word beside it');
    if (!/role="img"/.test(body) || !/aria-label="[^"]+"/.test(body)) problems.push('brandLockup() draws no word, so it must name itself: role="img" and an aria-label on the lockup');
    const cssLive = css.replace(/\/\*[\s\S]*?\*\//g, ' ');
    const deadRules = [...cssLive.matchAll(/([^{}]*\.bl-(?:name|sub|text)\b[^{}]*)\{/g)].map((m) => m[1].trim());
    if (deadRules.length) problems.push(`styles.css still styles the retired wordmark: ${deadRules.join(' | ')}`);
    const idx = read('index.html');
    if (/family=Archivo\b/.test(idx) && !/font-family:[^;{}]*\bArchivo\b/.test(cssLive)) problems.push("index.html downloads Archivo, and nothing in styles.css sets it any more — the wordmark was its only consumer");
    if (/fonts\.load\([^)]*Archivo/.test(idx)) problems.push('index.html still warms Archivo for a wordmark the app no longer draws');
  }

  // The coloured surfaces agree on the fills, role by role, and a role wears one fill.
  const roles = {};
  for (const [name, fs] of fills) fs.forEach((f, i) => { (roles[ROLE[i]] = roles[ROLE[i]] || new Map()).set(name + ' #' + (i + 1), f); });
  for (const [role, m] of Object.entries(roles)) if (new Set(m.values()).size > 1) problems.push(`the ${role} ${role === 'shaft' ? '' : 'plates '}disagree: ${[...m].map(([k, v]) => `${k} ${v}`).join(', ')}`);
  contract(`one glyph on every surface: icons/icon.svg, the three launcher/status vectors, the widgets' mark and the splash's first frame are ICONS.dumbbell's five rectangles (±${TOL} glyph units, every arc a convex corner), in one set of fills, each centred on its canvas and inside its safe zone`, problems);
}

// 74 — the console cannot be framed, and it reads its tables in stable pages
// (perf/security batch 2026-09-27; the review's database#13). Four agreements
// inside admin.html that nothing else keeps:
//   (a) A FRAME-BUSTER opens its script. GitHub Pages cannot send
//       X-Frame-Options or a frame-ancestors header, and a <meta> CSP cannot
//       carry frame-ancestors (contract 29 refuses one there) — so the page
//       itself refuses to run inside a frame, before it builds a client.
//   (b) Every .range( sits in a chain with an .order(. An offset window over an
//       unordered read is whatever order the planner chose that time: two
//       pages can repeat one row and skip another.
//   (c) client_errors, which every device writes while the console pages it,
//       is read by KEYSET (strictly below the last id seen), never by offset;
//       feedback and audit_log read their newest page by keyset too, and an
//       «older» control fetches the next one.
//   (d) A catalog, preset or settings write re-reads the ONE table it wrote
//       (reload), not the whole console (loadAll: both admin RPCs and every
//       user's blob); the backup pages vault_data small, in user_id order.
{
  const problems = [];
  const js = [...admin.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes('createClient')) || '';
  // Comments only where they OPEN a line: a string can hold '/*' (the backup's
  // own note names backend/*.sql), and a global strip ate the export with it.
  const code = js.replace(/^[ \t]*\/\*[\s\S]*?\*\//gm, '').replace(/^[ \t]*\/\/.*$/gm, '');
  if (!code) problems.push('admin.html: could not find the inline script that builds the client — this check has gone silent');
  // (a)
  const bust = code.search(/if\s*\(\s*(?:window\.)?top\s*!==\s*(?:window\.)?self\s*\)/);
  if (bust < 0 || !/(?:window\.)?top\.location\s*=\s*(?:window\.)?self\.location/.test(code) || !/documentElement\.hidden\s*=\s*true/.test(code)) problems.push("admin.html's script carries no frame-buster (top !== self → top.location = self.location, else documentElement.hidden = true) — the console can be framed and its buttons clicked through");
  else if (bust > code.indexOf('SUPABASE_URL')) problems.push("admin.html's frame-buster runs after the script has started building the client — it must open the script");
  // (b)
  let ranges = 0;
  for (const m of code.matchAll(/\.range\(/g)) {
    ranges++;
    const from = code.lastIndexOf('sb.from(', m.index);
    const chain = from < 0 ? '' : code.slice(from, m.index);
    if (!chain || chain.includes(';') || !chain.includes('.order(')) problems.push(`admin.html pages with .range() over an unordered read: «${code.slice(Math.max(0, from), m.index + 11).replace(/\s+/g, ' ').slice(-120)}»`);
  }
  if (!ranges) problems.push('admin.html has no .range() at all — this check has gone silent');
  // (c)
  const lineOf = (needle) => { const i = code.indexOf(needle); return i < 0 ? '' : code.slice(code.lastIndexOf('\n', i) + 1, code.indexOf('\n', i)); };
  const body = (name) => { const i = code.search(new RegExp('function ' + name + '\\(')); return i < 0 ? '' : code.slice(i, code.indexOf('\n    }', i)); };
  const ce = lineOf("sb.from('client_errors').select(");
  if (!ce) problems.push("admin.html no longer reads client_errors with sb.from('client_errors').select( — this check has gone silent");
  else if (ce.includes('.range(') || !ce.includes('fetchKeyset(')) problems.push(`admin.html reads client_errors by offset, not by keyset: «${ce.trim().slice(0, 140)}»`);
  const kp = body('keysetPage'), fk = body('fetchKeyset');
  if (!/\.lt\(/.test(kp) || !/\.order\(/.test(kp) || !/\.limit\(/.test(kp)) problems.push('admin.html keysetPage() must cut below the last key (.lt), order by it and .limit the page');
  if (!/chunk\.length\s*<\s*size/.test(fk)) problems.push('admin.html fetchKeyset() must stop when a page comes back short');
  for (const t of ['feedback', 'audit_log']) {
    const l = lineOf(`sb.from('${t}').select(`);
    if (!l) problems.push(`admin.html no longer reads ${t} with sb.from('${t}').select( — this check has gone silent`);
    else if (l.includes('.range(') || l.includes('fetchAll(')) problems.push(`admin.html reads every ${t} row in one go: «${l.trim().slice(0, 120)}» — read the newest page by keyset (keysetPage) and page older rows on request`);
  }
  const olderPage = Number((code.match(/\bOLDER_PAGE\s*=\s*(\d+)/) || [])[1]);
  if (!(olderPage > 0 && olderPage <= 500)) problems.push(`admin.html's feedback/audit page (OLDER_PAGE) is ${olderPage || 'missing'}; at most 500`);
  if (!/data-older=/.test(code) || !/loadOlder\(/.test(code)) problems.push('admin.html offers no «older» control for feedback and audit_log (data-older → loadOlder)');
  // (d)
  const WRITES = ['admin_upsert_exercise', 'admin_delete_exercise', 'admin_upsert_food', 'admin_delete_food', 'admin_upsert_cardio', 'admin_upsert_preset', 'admin_delete_preset', 'admin_set_config'];
  for (const w of WRITES) {
    const i = code.indexOf(`sb.rpc('${w}'`);
    if (i < 0) { problems.push(`admin.html no longer calls ${w} — this check has gone silent`); continue; }
    const next = code.slice(i).search(/\n {4}(?:async )?function /);
    const rest = code.slice(i, next < 0 ? undefined : i + next);
    if (/\bloadAll\(/.test(rest)) problems.push(`after ${w} the console re-runs loadAll() — both admin RPCs and every blob — to refresh one table; reload(<that table>) instead`);
    else if (!/\breload\('/.test(rest)) problems.push(`after ${w} the console refreshes nothing — reload(<that table>)`);
  }
  const tables = (code.match(/BACKUP_TABLES\s*=\s*\[([^\]]*)\]/) || [])[1];
  const keys = (code.match(/BACKUP_KEY\s*=\s*\{([^}]*)\}/) || [])[1] || '';
  if (!tables) problems.push('admin.html has no BACKUP_TABLES — this check has gone silent');
  else for (const t of [...tables.matchAll(/'(\w+)'/g)].map((m) => m[1])) if (!new RegExp('\\b' + t + ":'\\w+'").test(keys)) problems.push(`the backup pages ${t} with no primary key to order it by (BACKUP_KEY)`);
  if (!/\bvault_data:'user_id'/.test(keys)) problems.push("the backup must page vault_data in user_id order (BACKUP_KEY.vault_data = 'user_id')");
  const blobPage = Number((code.match(/BACKUP_PAGE\s*=\s*\{[^}]*\bvault_data:(\d+)/) || [])[1]);
  if (!(blobPage > 0 && blobPage <= 50)) problems.push(`the backup pages vault_data ${blobPage ? blobPage + ' rows' : '1000 rows'} at a time — every row is a whole blob; 50 at most (BACKUP_PAGE)`);
  contract(`the console cannot be framed and reads in stable pages: a frame-buster opens admin.html's script, ${ranges} .range() read${ranges === 1 ? '' : 's'} all ordered, client_errors/feedback/audit_log by keyset, a write reloads only its table, vault_data backed up ${blobPage || '?'} at a time`, problems);
}

// 73 — the instrument's motion lands inside motion.js's cleanup window. The
// Cardio and Sleep heroes (v410) grow seven bars and then settle the figure,
// every delay a token multiple: the last bar starts at 6 × --stagger-bar and
// the figure at 6 × --stagger-bar + 40ms, each running --dur-fast. motion.js
// drops `.enter` on a timer — steps × step + --dur-base + 120ms — and with the
// class gone every rule scoped to it vanishes, so a settle still in flight at
// that instant SNAPS to its static state: the exact flash the clamp comment
// warns about, on the two screens whose motion is the point. The card's own
// stagger term cancels against the host's `steps × step` (the hero is at most
// the last real child), so what must hold is the remainder: the bar and the
// figure offsets, plus their duration, inside --dur-base + 120. Both tokens
// are read from :root, and the reduced-motion clamp must zero --stagger-bar
// beside --stagger, or a reduced-motion user waits 216ms for bars that pop in
// one by one at 0.01ms each. The Sleep hero's ring (the owner's mid-build
// instruction: the food log's miniature) is held to the same window: the
// ring draws, its two bars grow and its centre settles, each on the same
// stagger term plus a --stagger-bar multiple.
{
  const problems = [];
  const css = read('styles.css');
  const tok = (name) => { const m = css.match(new RegExp('^[ \\t]*' + name + ':\\s*([\\d.]+)ms;', 'm')); return m ? parseFloat(m[1]) : NaN; };
  const bar = tok('--stagger-bar'), fast = tok('--dur-fast'), base = tok('--dur-base');
  if (!(bar >= 0)) problems.push('styles.css declares no --stagger-bar token in :root');
  const slackM = src['js/motion.js'].match(/token\('--dur-base', \d+\) \+ (\d+);/);
  const slack = slackM ? Number(slackM[1]) : NaN;
  if (!slackM) problems.push("js/motion.js's cleanup window no longer reads `token('--dur-base', …) + N` — re-derive the window here");
  const rule = (sel) => { const m = css.match(new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}')); return m ? m[1] : null; };
  const fig = rule('.enter .trk-fig'), barRule = rule('.enter .trk-bar');
  if (!fig) problems.push('styles.css has no `.enter .trk-fig` rule — the figure settle is not gated on the stagger host');
  if (!barRule) problems.push('styles.css has no `.enter .trk-bar` rule — the bars do not grow on arrival');
  const ringRules = ['.enter .slp-ring .cal-ring-fg', '.enter .slp-mini .macro-track-fill', '.enter .slp-ring .cal-ring-center'].map((sel) => [sel, rule(sel)]);
  for (const [sel, body] of ringRules) if (!body) problems.push(`styles.css has no \`${sel}\` rule — the sleep ring's arrival is not gated on the stagger host`);
  // The Program page's three plates (2026-09-27) speak the instrument's motion —
  // the week's plates grow, the planned hairlines fade, today's ring draws last,
  // the ribbon's tick draws, today's tile fills, the muscle wells grow, and the
  // rep moment's plate, ring and figure — each held to the same window.
  const programRules = ['.enter .prg-col .prg-plate', '.enter .prg-col.is-planned .prg-well::before', '.enter .prg-col.is-today .prg-well::before', '.enter .prg-seg.is-current::before', '.enter .prg-tile.is-today', '.enter .prg-mw-fill',
    '.enter .prg-week.is-rep .prg-col.is-rep .prg-plate', '.enter .prg-week.is-rep .prg-col.is-rep .prg-well::before', '.enter .prg-week.is-rep .prg-num-was', '.enter .prg-week.is-rep .prg-frac > .trk-num:first-child'].map((sel) => [sel, rule(sel)]);
  for (const [sel, body] of programRules) if (!body) problems.push(`styles.css has no \`${sel}\` rule — the Program page's arrival is not gated on the stagger host`);
  if (fig && barRule && Number.isFinite(slack) && bar >= 0) {
    const delay = (body) => {
      const m = body.match(/animation-delay:\s*calc\(min\(var\(--i,\s*0\),\s*5\)\s*\*\s*var\(--step,\s*var\(--stagger\)\)\s*\+\s*(?:(\d+)\s*\*\s*var\(--stagger-bar\)|var\(--k\)\s*\*\s*var\(--stagger-bar\))(?:\s*\+\s*(\d+)ms)?\)/);
      if (!m) return null;
      return (m[1] ? Number(m[1]) : 6) * bar + (m[2] ? Number(m[2]) : 0);   // --k runs 0…6: seven columns
    };
    const dur = (body) => { const m = body.match(/animation:\s*[\w-]+\s+var\((--dur-[a-z]+)\)/); return m ? tok(m[1]) : NaN; };
    const window = base + slack;
    for (const [name, body] of [['.enter .trk-fig', fig], ['.enter .trk-bar', barRule], ...ringRules.filter(([, b]) => b), ...programRules.filter(([, b]) => b)]) {
      const d = delay(body), len = dur(body);
      if (d == null) { problems.push(`${name}: the animation-delay is not the stagger term plus a --stagger-bar multiple (and an optional literal ms)`); continue; }
      if (!Number.isFinite(len)) { problems.push(`${name}: the animation duration is not a --dur-* token`); continue; }
      if (d + len > window) problems.push(`${name} settles at ${d + len}ms after the card lands (${d}ms delay + ${len}ms), past motion.js's ${window}ms cleanup window (--dur-base ${base} + ${slack}) — the entrance would be cut off and snap`);
    }
  }
  const clamp = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
  if (!/--stagger-bar:\s*0ms/.test(clamp)) problems.push('the reduced-motion clamp zeroes --stagger and --stagger-fast but not --stagger-bar — the bars would still arrive late, one by one, for the user who asked for less motion');
  contract(`the instrument's bars and figure, the sleep ring's draw, bars and centre, and the Program plates' ${programRules.length} arrival rules settle inside motion.js's cleanup window (--stagger-bar ${bar}ms, --dur-fast ${fast}ms, window --dur-base ${base}ms + ${Number.isFinite(slack) ? slack : '?'}ms), and the clamp zeroes the new token`, problems);
}

// ---------------------------------------------------------------- 75. the fingerprint net's views are the app's views
// scripts/fp/views.js has said since v355 that «Contract 32 compares this file
// against the <section data-view> list in index.html» — and no contract did:
// 32 is the APK fingerprint. A view left out of that list is outside the net,
// and "the net is green" becomes true and meaningless (its own header). This
// is the check the header promised: the list and the sections are one set,
// each view once, so the next view either joins the net or fails the commit.
// Written when the sleep and cardio logs arrived (2026-09-27) and seen failing
// on them before scripts/fp/views.js named them.
{
  const problems = [];
  const sections = [...html.matchAll(/<section class="view[^"]*" data-view="([\w-]+)"/g)].map((m) => m[1]);
  let listed = [];
  try { listed = require('./fp/views.js').map((v) => v && v.view); } catch (e) { problems.push('scripts/fp/views.js does not load: ' + e.message); }
  if (!sections.length) problems.push('read no <section data-view> from index.html — this check has gone silent');
  for (const v of sections) if (!listed.includes(v)) problems.push(`<section data-view="${v}"> is not in scripts/fp/views.js — the fingerprint net never renders it`);
  for (const v of listed) if (!sections.includes(v)) problems.push(`scripts/fp/views.js names '${v}', which index.html has no <section> for`);
  const twice = listed.filter((v, i) => listed.indexOf(v) !== i);
  if (twice.length) problems.push(`scripts/fp/views.js names ${[...new Set(twice)].join(', ')} more than once`);
  contract(`the fingerprint net renders every view (${listed.length} in scripts/fp/views.js, ${sections.length} <section>s in index.html)`, problems);
}

// ---------------------------------------------------------------- 76. a buzz the phone may actually make
// The app buzzes on a set's tick, a new record and the end of a rest
// (js/app.js buzz(), navigator.vibrate), and Settings offers a Vibration
// switch. Inside the Android WebView navigator.vibrate needs
// android.permission.VIBRATE, and the manifest never declared it: read out of
// the published APK 25 on 2026-09-27, the permission list has no VIBRATE, so
// every buzz was most likely silent on the phone while the switch said on.
// A shipped script that vibrates needs the permission in the manifest; it
// reaches phones with the next APK (it did: APK 26, 2026-12-06).
// v447: and every vibration goes through buzz(), behind the Vibration switch.
// The end of a rest called navigator.vibrate itself, so with the switch off the
// phone still buzzed 200-100-200 after every rest (found by the APK 26 review,
// seen in real Chrome). One buzzer: navigator.vibrate is called only inside
// buzz(), buzz() asks DB.prefs.haptics() before it, and the rest's end asks it.
{
  const problems = [];
  // Whole-line comments only, so a string or a route pattern never reads as one.
  const uncomment = (s) => s.replace(/^[ \t]*\/\*[\s\S]*?\*\//gm, '').replace(/^[ \t]*\/\/.*$/gm, '');
  const callers = JS.filter((f) => /navigator\.vibrate\s*\(/.test(uncomment(src[f] || '')));
  const manifest = read('android/app/src/main/AndroidManifest.xml').replace(/<!--[\s\S]*?-->/g, '');
  if (callers.length && !/<uses-permission\s+android:name="android\.permission\.VIBRATE"\s*\/>/.test(manifest)) problems.push(`${callers.join(', ')} call navigator.vibrate, and AndroidManifest.xml declares no android.permission.VIBRATE — inside the APK every buzz is silent`);
  const app = uncomment(src['js/app.js'] || '');
  const head = app.indexOf('function buzz(kind) {');
  let body = '';
  if (head < 0) problems.push('js/app.js has no `function buzz(kind) {` — the one buzzer the Vibration switch governs');
  else {
    let depth = 0, i = app.indexOf('{', head);
    for (const start = i; i < app.length; i++) { if (app[i] === '{') depth++; else if (app[i] === '}' && --depth === 0) { body = app.slice(start, i + 1); break; } }
    const gate = body.indexOf('DB.prefs.haptics()'), call = body.search(/navigator\.vibrate\s*\(/);
    if (call < 0) problems.push('buzz() no longer calls navigator.vibrate');
    else if (gate < 0 || gate > call) problems.push('buzz() vibrates before it asks DB.prefs.haptics() — the Vibration switch would not hold');
  }
  for (const f of callers) {
    const code = f === 'js/app.js' && body ? app.replace(body, '') : uncomment(src[f]);
    const n = (code.match(/navigator\.vibrate\s*\(/g) || []).length;
    if (n) problems.push(`${f} calls navigator.vibrate ${n} time(s) outside buzz() — that buzz ignores the Vibration switch; call buzz(kind) instead`);
  }
  if (!/\bbuzz\('rest'\)/.test(app)) problems.push("the end of a rest no longer calls buzz('rest') — with the phone face down the beep alone may not reach the lifter");
  contract(`a script that vibrates has the permission to, and every buzz is the Vibration switch's (${callers.length} caller file(s), android.permission.VIBRATE in the manifest, navigator.vibrate only inside buzz(), after DB.prefs.haptics(); the rest's end through buzz('rest'))`, problems);
}

// ---------------------------------------------------------------- 77. every reminder channel is wired everywhere
// A reminder channel lives in eight places across three files, and each one
// fails SILENTLY when a channel is missing from it: the cap's rank map (its
// yield order is undefined), destFor (a tap falls back to Home), text() (the
// default branch says «1 reminder today» instead of its words), stillDue (it is
// never asked, so it fires for what the user already did), NTF_ICON (the
// in-app bar draws the bell), NTF_CHANNEL_ICON (the reminders page draws no
// icon at all) and notif_ch_<id> in each dictionary (the settings row prints
// the raw key). v418 added the sixth channel, `missed`; the ids are read from
// DB.notif.defaults(), the one place a channel is born, so the next one either
// reaches all eight or fails the commit.
{
  const problems = [];
  const st = src['js/storage.js'], app = src['js/app.js'];
  const method = (re, what) => { const m = st.match(re); if (!m) problems.push(`js/storage.js: could not read ${what} — this check has gone silent`); return m ? m[0] : ''; };
  const defs = method(/^ {4}defaults\(\)\s*\{[\s\S]*?^ {4}\},/m, 'DB.notif.defaults()');
  const block = (defs.match(/^ {8}channels:\s*\{([\s\S]*?)^ {8}\},/m) || [, ''])[1];
  const ids = [...block.matchAll(/^ {10}([a-z]\w*):\s*\{/gm)].map((m) => m[1]);
  if (ids.length < 6) problems.push(`read ${ids.length} channel id(s) from DB.notif.defaults() (${ids.join(', ') || 'none'}) — six since v418; this check has gone silent`);
  const sched = method(/^ {4}scheduleForDate\(iso, opts\)\s*\{[\s\S]*?^ {4}\},/m, 'scheduleForDate()');
  const rank = (sched.match(/const rank = \{([^}]*)\}/) || [, ''])[1];
  if (!rank) problems.push('scheduleForDate() has no `const rank = { … }` cap map — this check has gone silent');
  const dest = method(/^ {4}destFor\(channel\)\s*\{[\s\S]*?^ {4}\},/m, 'destFor()');
  const text = method(/^ {4}text\(item, mode\)\s*\{[\s\S]*?^ {4}\},/m, 'text()');
  const due = method(/^ {4}stillDue\(item\)\s*\{[\s\S]*?^ {4}\},/m, 'stillDue()');
  const appMap = (name) => { const m = app.match(new RegExp('^const ' + name + ' = \\{([\\s\\S]*?)^\\};', 'm')); if (!m) problems.push(`js/app.js has no ${name} map — this check has gone silent`); return m ? m[1] : ''; };
  const ntfIcon = appMap('NTF_ICON'), chIcon = appMap('NTF_CHANNEL_ICON');
  let I18N = { en: {}, ar: {} };
  try { I18N = require('vm').runInNewContext(src['js/i18n.js'] + '\n;I18N', {}); } catch (e) { problems.push('js/i18n.js does not evaluate: ' + e.message); }
  // A place a channel may be absent from, and why. Empty is the healthy state.
  const EXEMPT = {
    'rank water': 'water is not generate-then-trim: scheduleForDate generates it LAST, into whatever room the cap has left, so it yields by construction (the comment above the rank map says so)',
  };
  const key = (id) => new RegExp('(?:^|[\\s{,])' + id + '\\s*:', 'm');
  const cased = (id) => new RegExp("case '" + id + "'\\s*:");
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o || {}, k);
  const PLACES = [
    ['rank', 'the cap rank map in scheduleForDate()', (id) => key(id).test(rank)],
    ['destFor', 'destFor()', (id) => key(id).test(dest)],
    ['text', "text() — a case '<id>' of its own", (id) => cased(id).test(text)],
    ['stillDue', "stillDue() — a case '<id>' of its own", (id) => cased(id).test(due)],
    ['NTF_ICON', 'NTF_ICON in js/app.js', (id) => key(id).test(ntfIcon)],
    ['NTF_CHANNEL_ICON', 'NTF_CHANNEL_ICON in js/app.js', (id) => key(id).test(chIcon)],
    ['en', 'the EN dictionary (notif_ch_<id>)', (id) => own(I18N.en, 'notif_ch_' + id)],
    ['ar', 'the AR dictionary (notif_ch_<id>)', (id) => own(I18N.ar, 'notif_ch_' + id)],
  ];
  for (const id of ids) for (const [tag, where, ok] of PLACES) {
    if (EXEMPT[tag + ' ' + id] || ok(id)) continue;
    problems.push(`reminder channel '${id}' (born in DB.notif.defaults()) is missing from ${where}`);
  }
  contract(`every reminder channel is wired everywhere (${ids.length} channels × ${PLACES.length} places, ${Object.keys(EXEMPT).length} named exemption)`, problems);
}

// ---------------------------------------------------------------- 78. no client file selects a column of shared_recipes it is not granted
// v419 (2026-10-02) publishes users' recipes to every account, and the
// author's anonymity is STRUCTURAL, not a promise: migration 35 grants
// `authenticated` SELECT on a named column list that leaves out `author` and
// `source_id`, so no client — the console included — can read who shared
// what FROM THIS TABLE (35's header, point 2: an admin session can still match
// a row's id to the author's blob, which carries recipes[].shared.id).
// Nothing but this check keeps the clients in step with that list, and
// both ways of drifting are silent until they ship: a reader that selects,
// filters or orders on a column outside it, or selects `*` (a bare .select()
// is `*`), is refused with 42501 on every device; and an edit that adds
// `author` to a select, or to the grant, turns the design back into a promise.
// The grant is read from 35 wherever it sits (pending/ until the owner applies
// it, migrations/ after) and replayed, in number order, with every later
// file's grants and revokes on the table — a table-wide SELECT or any write
// privilege for a client role is refused (the two DEFINER functions are the
// only writers). Every `.from('shared_recipes')` chain in a shipped script or
// admin.html names its columns as literals inside its own chain (cut at `;`,
// `.then(` or the next `.from(`), or this check says it cannot read it.
{
  const problems = [];
  const HIDDEN = ['author', 'source_id'];
  const CLIENT_ROLE = /\b(?:authenticated|anon|public)\b/i;
  const sqlFiles = [];
  for (const d of ['backend/pending', 'backend/migrations']) {
    if (!exists(d)) continue;
    for (const f of fs.readdirSync(path.join(root, d))) if (/^\d+_[\w.-]*\.sql$/.test(f) && parseInt(f, 10) >= 35) sqlFiles.push({ n: parseInt(f, 10), f: d + '/' + f });
  }
  sqlFiles.sort((a, b) => a.n - b.n || (a.f < b.f ? -1 : 1));
  const m35 = sqlFiles.filter((s) => s.n === 35).map((s) => s.f);
  if (!m35.length) problems.push('there is no backend/pending/35_*.sql and no backend/migrations/35_*.sql — the migration that creates public.shared_recipes and grants its columns is MISSING: the clients read a table no file creates, and there is no grant to hold them to');
  else if (m35.length > 1) problems.push(`migration 35 exists ${m35.length} times (${m35.join(', ')}) — once applied it is git mv'd out of pending/, never copied`);
  const granted = new Set();
  let columnGrants = 0;
  for (const { f } of sqlFiles) {
    const sql = read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '');
    for (const m of sql.matchAll(/\b(grant|revoke)\s+([^;]*?)\s+on\s+(?:table\s+)?(?:public\.)?"?shared_recipes"?\s+(?:to|from)\s+([^;]*);/gi)) {
      const roles = m[3].replace(/\s+/g, ' ').trim();
      if (!CLIENT_ROLE.test(roles)) continue;
      const isGrant = m[1].toLowerCase() === 'grant';
      for (const p of m[2].matchAll(/\b(select|insert|update|delete|truncate|references|trigger|all)\b(?:\s+privileges)?\s*(?:\(([^)]*)\))?/gi)) {
        const priv = p[1].toLowerCase();
        const cols = p[2] === undefined ? null : p[2].split(',').map((c) => c.replace(/"/g, '').trim().toLowerCase()).filter(Boolean);
        if (!isGrant) {
          // revoking a table privilege revokes every column privilege with it
          if (priv === 'select' && cols) cols.forEach((c) => granted.delete(c));
          else if (priv === 'select' || priv === 'all') granted.clear();
        } else if (priv === 'select' && cols) { columnGrants++; cols.forEach((c) => granted.add(c)); }
        else if (priv === 'select' || priv === 'all') problems.push(`${f} grants ${roles} ${priv.toUpperCase()} on the whole of public.shared_recipes — that includes author and source_id; grant a column list`);
        else problems.push(`${f} grants ${roles} ${priv.toUpperCase()} on public.shared_recipes — no client role writes it; publish_shared_recipe and withdraw_shared_recipe are the only writers`);
      }
    }
  }
  for (const c of HIDDEN) if (granted.has(c)) problems.push(`the grant on public.shared_recipes names ${c} — any signed-in account could read it; the author's anonymity IS that column list`);
  if (m35.length && !columnGrants) problems.push(`${m35[0]} grants no client role a SELECT column list on public.shared_recipes (grant select (…) on public.shared_recipes to authenticated) — every reader would be refused with 42501, or the grant is spelled in a form this check cannot read and it has gone silent`);

  const lineAt = (s, i) => s.slice(0, i).split('\n').length;
  const blankOut = (c) => c.replace(/[^\n]/g, '');
  const checkColumn = (at, raw, how) => {
    const c = raw.trim().replace(/^\w+\s*:(?!:)\s*/, '').replace(/::\w+$/, '').replace(/->.*$/, '').trim().toLowerCase();
    if (c === '*') problems.push(`${at} ${how} \`*\` of shared_recipes — refused with 42501 (author and source_id are not granted); name the columns`);
    else if (HIDDEN.includes(c)) problems.push(`${at} ${how} \`${c}\` of shared_recipes — no client may read who shared a recipe from this table; the grant leaves ${c} out on purpose`);
    else if (!/^[a-z_]\w*$/.test(c)) problems.push(`${at} ${how} «${raw.trim()}» of shared_recipes — this check cannot read that as one column`);
    else if (m35.length && !granted.has(c)) problems.push(`${at} ${how} \`${c}\` of shared_recipes, a column the grant does not name (granted: ${[...granted].join(', ') || 'nothing'}) — refused with 42501`);
  };
  // A filter or an order names a column too, and Postgres wants SELECT on it.
  // A non-literal first argument is refused only for the names that are
  // PostgREST's alone; filter/not/contains/is collide with Array, Node and Object.
  const COLUMN_ARG = /\.(eq|neq|gte|gt|lte|lt|ilike|like|is|in|contains|containedBy|overlaps|not|filter|textSearch|order)\(\s*(?:'([^']*)'|"([^"]*)")?/g;
  const POSTGREST_ONLY = /^(?:eq|neq|gte|gt|lte|lt|ilike|like|in|containedBy|overlaps|textSearch|order)$/;
  let chains = 0, cloudReads = 0;
  const readers = new Set();
  for (const [file, whole] of [...JS.map((f) => [f, src[f] || '']), ['admin.html', admin]]) {
    // comments only where they OPEN a line (contract 74's rule), newlines kept so line numbers hold
    const text = whole.replace(/^[ \t]*\/\*[\s\S]*?\*\//gm, blankOut).replace(/^[ \t]*\/\/.*$/gm, '');
    const aliases = [...text.matchAll(/\bconst\s+([A-Za-z_]\w*)\s*=\s*['"`]shared_recipes['"`]/g)].map((m) => '|' + m[1]).join('');
    const FROM = new RegExp('\\.from\\(\\s*(?:([\'"`])shared_recipes\\1' + aliases + ')\\s*\\)', 'g');
    for (const m of text.matchAll(FROM)) {
      const at = `${file}:${lineAt(text, m.index)}`;
      const rest = text.slice(m.index + m[0].length);
      const stop = rest.search(/;|\.then\(|\.from\(/);
      const chain = stop < 0 ? rest : rest.slice(0, stop);
      chains++; readers.add(file);
      const write = chain.match(/\.(insert|update|upsert|delete)\s*\(/);
      if (write) problems.push(`${at} writes shared_recipes with .${write[1]}() — no client role holds a write privilege on it; the Worker publishes a recipe and withdraw_shared_recipe removes it`);
      const sels = [...chain.matchAll(/\.select\(\s*(?:'([^']*)'|"([^"]*)"|`([^`$]*)`)?/g)];
      if (!sels.length && !write) problems.push(`${at} reads shared_recipes with no .select('<columns>') in the same chain — this check cannot see which columns it reads`);
      for (const s of sels) {
        const cols = [s[1], s[2], s[3]].find((x) => x !== undefined);
        const after = chain.slice(s.index + s[0].length);
        if (cols === undefined) { problems.push(/^\s*\)/.test(after) ? `${at} calls .select() with no columns on shared_recipes — that is select *, refused with 42501 (author and source_id are not granted)` : `${at} passes .select() something other than one literal column list on shared_recipes — this check cannot read it; spell the columns in the call`); continue; }
        if (!/^\s*[),]/.test(after)) { problems.push(`${at} builds the .select() column list of shared_recipes out of pieces — this check cannot read it; spell the columns in one literal`); continue; }
        if (file === 'js/cloud.js') cloudReads++;
        for (const raw of cols.split(',')) checkColumn(at, raw, 'selects');
      }
      for (const a of chain.matchAll(COLUMN_ARG)) {
        const col = a[2] !== undefined ? a[2] : a[3];
        if (col !== undefined) checkColumn(at, col, a[1] === 'order' ? 'orders by' : `filters (.${a[1]}) on`);
        else if (POSTGREST_ONLY.test(a[1])) problems.push(`${at} .${a[1]}() on shared_recipes names its column in a form this check cannot read — spell it as a literal`);
      }
      const opaque = chain.match(/\.(or)\(|\.(match)\(\s*\{/);
      if (opaque) problems.push(`${at} .${opaque[1] || opaque[2]}() on shared_recipes names its columns in a form this check cannot read — filter with .eq/.in/.order, one literal column each`);
    }
  }
  if (!cloudReads) problems.push("js/cloud.js has no .from('shared_recipes').select('<columns>') — the suggestions have no reader, or it moved out of this check's sight; this check has gone silent");
  contract(`no client file selects a column of shared_recipes it is not granted (${chains} chain(s) in ${[...readers].join(', ') || 'no file'}, held to the ${granted.size} column(s) ${m35.length ? m35[0].replace(/^backend\//, '') : 'NO migration 35'} grants; never author, source_id or *; no client write)`, problems);
}

// ---------------------------------------------------------------- 79. the arrival rests inside half a second
// v432. Measured before the change, in the running app: a child screen rested
// at 5 × 140 + 400 = 1,100ms after it was opened, a tab switch at 700, and the
// last card was invisible (hit-testable, opacity 0) for the first 0.6 s. The
// budget the design literature agrees on — 30–80ms a step, the group under
// about 300ms, a plain UI entrance under 300ms — is held here as ARITHMETIC
// over the tokens, so a token edited on taste cannot put the wait back: five
// steps and one card inside 600ms for a deliberate opening, inside 500 for a
// tab tap, a Back or the lit tab tapped again (motion.js takes the fast step
// for all three), the tab glyph's press on a token rather than a literal, and
// a sheet that hands over to another swapping in place.
{
  const problems = [];
  const css = read('styles.css');
  // The tokens are read from the `:root, body.theme-dark {` block ONLY: the
  // reduced-motion clamp spells `--stagger: 0ms` too, and a first-match read
  // would pass the budget vacuously if the blocks ever swapped order.
  const rootAt = css.indexOf(':root, body.theme-dark {');
  const rootBlock = rootAt < 0 ? '' : css.slice(rootAt, css.indexOf('\n}', rootAt));
  const tok = (name) => { const m = rootBlock.match(new RegExp('^[ \\t]*' + name + ':\\s*([\\d.]+)ms;', 'm')); return m ? parseFloat(m[1]) : NaN; };
  if (!rootBlock) problems.push('styles.css has no `:root, body.theme-dark {` token block');
  const stagger = tok('--stagger'), fast = tok('--stagger-fast');
  const enter = css.match(/\.enter > \*\s*\{([^}]*)\}/);
  const durTok = enter && enter[1].match(/animation:\s*vlt-enter\s+var\((--dur-[a-z]+)\)/);
  const dur = durTok ? tok(durTok[1]) : NaN;
  if (!(stagger > 0)) problems.push('styles.css declares no --stagger token');
  if (!(fast > 0)) problems.push('styles.css declares no --stagger-fast token');
  if (!durTok) problems.push('`.enter > *` does not run vlt-enter for a --dur-* token');
  if (stagger > 80) problems.push(`--stagger is ${stagger}ms — over the 80ms a step the arrival budget allows`);
  if (fast > 60) problems.push(`--stagger-fast is ${fast}ms — over the 60ms a step the tab/Back budget allows`);
  if (Number.isFinite(dur) && dur > 300) problems.push(`the arrival card runs ${durTok[1]} = ${dur}ms — a UI entrance stays under 300ms (the sheets keep --dur-base)`);
  if (Number.isFinite(dur) && 5 * stagger + dur > 600) problems.push(`a deliberate opening rests at 5 × ${stagger} + ${dur} = ${5 * stagger + dur}ms — over the 600ms budget`);
  if (Number.isFinite(dur) && 5 * fast + dur > 500) problems.push(`a tab switch rests at 5 × ${fast} + ${dur} = ${5 * fast + dur}ms — over the 500ms budget`);
  const motion = src['js/motion.js'];
  if (!/\(d \|\| fast\) \? 'var\(--stagger-fast\)'/.test(motion)) problems.push("js/motion.js no longer takes the fast step for a Back or a repeat arrival (`(d || fast) ? 'var(--stagger-fast)'`)");
  if (!/__vltFast = !!opts\.fast;/.test(src['js/app.js'])) problems.push('js/app.js no longer carries the fast intent (__vltFast = !!opts.fast)');
  if (!/navigate\(prev\.view, prev\.context, \{ fromPop: true, fast: true \}\)/.test(src['js/app.js'])) problems.push('goBack() no longer asks for the fast step');
  if (!/navigate\(btn\.dataset\.view, \{\}, \{ fast: btn\.dataset\.view === currentView \}\)/.test(src['js/app.js'])) problems.push('the bottom-nav tap no longer asks for the fast step on the lit tab');
  if (!/VltMotion\.stagger\(host, __vltEnterDir, false, __vltFast\)/.test(src['js/app.js'])) problems.push('js/app.js renderView does not hand __vltFast to VltMotion.stagger');
  const pulse = css.match(/\.nav-btn \.home-center-icon > svg \{ transition: transform ([^;]+);/);
  if (!pulse || !/var\(--dur-/.test(pulse[1])) problems.push('the tab pulse transition is not a --dur-* token (it was a literal 500ms)');
  if (!/setTimeout\(\(\) => btn\.classList\.remove\('vlt-pulse'\), token\('--dur-fast', \d+\)\)/.test(motion)) problems.push("js/motion.js drops .vlt-pulse on a literal timer, not token('--dur-fast', …)");
  if (!/\.modal-overlay\.vlt-swap \{ animation: none; \}/.test(css) || !/const swapping = !!root\.querySelector\('\.modal-overlay'\);/.test(src['js/ui.js'])) problems.push('a sheet handover no longer swaps in place (.vlt-swap in styles.css + `swapping` in js/ui.js openModal, counting a LEAVING overlay too — closeModal() then open*() is the handover)');
  contract(`the arrival rests inside its budget: --stagger ${stagger}ms × 5 + the ${durTok ? durTok[1] : '?'} card ${dur}ms = ${5 * stagger + dur}ms (≤ 600), the tab/Back step ${fast}ms (≤ 500 in all), the pulse and the handover on tokens`, problems);
}

// ---------------------------------------------------------------- 80. typed work and stored rows are not lost to one press
// v433. Three losses, each one press wide, found when the two vendored UI
// skills were applied to the app: a sheet holding unsaved typing was thrown
// away by any of six doors (backdrop, X or a labelled Cancel, Escape twice
// over, the drag, Back) without a word; a weight entry and an exercise on a
// plan day were erased with no Undo; the notification log with no question.
// What is held here is the WIRING — every door reaches the one guard, the two
// deletes are changeSlice writes with handlers that offer the Undo, the clear
// asks first — because each of these is one edited line away from silent
// again. scripts/test-data-safety-ui.js holds the behaviour.
{
  const problems = [];
  const ui = src['js/ui.js'], app = src['js/app.js'], food = src['js/food.js'], body = src['js/body.js'], store = src['js/storage.js'], motion = src['js/motion.js'];
  // The four doors in openModal, by their exact spelling.
  if (!/VltMotion\.dragToDismiss\(sheet, closeModal, \(\) => !dirtyRefusal\(overlay\)\);/.test(ui)) problems.push('js/ui.js: the drag no longer asks dirtyRefusal before it closes (dragToDismiss needs its third argument)');
  if (!/performance\.now\(\) - openedAt >= 350\) requestClose\(\);/.test(ui)) problems.push('js/ui.js: the backdrop tap no longer goes through requestClose()');
  if (!/el\.addEventListener\('click', \(\) => requestClose\(\)\);/.test(ui)) problems.push('js/ui.js: [data-close] no longer goes through requestClose()');
  if (!/e\.preventDefault\(\); requestClose\(\); return;/.test(ui)) problems.push('js/ui.js: the sheet Escape no longer goes through requestClose() with its preventDefault');
  if (!/typeof mayDismiss === 'function' && mayDismiss\(\) === false/.test(motion)) problems.push('js/motion.js: dragToDismiss no longer lets its caller refuse a throw (mayDismiss)');
  // The two doors in app.js. Back must answer true even when the close was refused.
  if (!/\.modal-overlay:not\(\.is-out\)'\)\) \{ requestClose\(\); return true; \}/.test(app)) problems.push('js/app.js: goBack() no longer closes a sheet through requestClose() and answers true (a refused close would exit the app)');
  if (!/\.modal-overlay:not\(\.is-out\)'\)\) \{ requestClose\(\); return; \}/.test(app)) problems.push('js/app.js: the global Escape no longer closes a sheet through requestClose()');
  // The guard itself: the instruction is a dictionary key, and a throwing guard reads as clean.
  if (!/function requestClose\(\) \{/.test(ui) || !/showToast\(t\('sheet_dirty_close'\), \{ sticky: true \}\);/.test(ui)) problems.push('js/ui.js: requestClose() or its instruction toast (sheet_dirty_close, sticky: no clock on the answer) is gone');
  if (!/function closeModal\(\) \{\s*dirtyUnsay\(\);/.test(ui)) problems.push('js/ui.js: closeModal() no longer withdraws the dirty-sheet instruction (a sticky toast would be stranded)');
  if (!/if \(e\.repeat && \(e\.key === 'Escape' \|\| /.test(ui)) problems.push('js/ui.js: a held Escape / Enter is read as a second press again (the e.repeat guard in the sheet trap)');
  // (v446: only for a toast that is at the foot — on the guided run it comes from the top, contract 84.)
  if (!/body:has\(\.toast\.holds-sheet\.show:not\(\.from-top\)\) \.modal \{ padding-bottom:/.test(read('styles.css'))) problems.push('styles.css: the sheet no longer makes room for the dirty-sheet instruction (.toast.holds-sheet)');
  if (!/try \{ dirty = !!\(overlay && typeof overlay\.__dirty === 'function' && overlay\.__dirty\(\)\); \} catch \(_\) \{\}/.test(ui)) problems.push('js/ui.js: dirtyRefusal no longer fails open (a guard that throws must read as clean)');
  // The four sheets that hold typing say so.
  const guards = (s) => (s.match(/\bguardDirty:/g) || []).length;
  if (guards(app) < 1) problems.push('js/app.js: the session sheet no longer passes guardDirty');
  if (guards(food) < 3) problems.push(`js/food.js: ${guards(food)} of the 3 guarded sheets (recipe editor, meal editor, manual food) pass guardDirty`);
  if (!/function convenienceModal\(html, opts\) \{ return guardConvenienceModal\(openModal\(html, opts\)\); \}/.test(app)) problems.push('js/app.js: convenienceModal no longer passes its options through to openModal');
  // The two deletes are undoable writes, and their handlers offer the Undo.
  if (!/removeExerciseFromSlot\(i, exId\) \{[\s\S]{0,700}?return changeSlice\([^\n]*'exercise_removed'\);/.test(store)) problems.push('js/storage.js: DB.plan.removeExerciseFromSlot is not a changeSlice write labelled exercise_removed');
  if (!/remove\(date\) \{\s*return changeSlice\(\(\) => \(STATE\.bodyweight \|\| \[\]\)\.find\([\s\S]{0,400}?'weight_deleted'\);/.test(store)) problems.push('js/storage.js: DB.bodyweight.remove is not a one-row changeSlice write labelled weight_deleted');
  if (!/offerUndo\(t\('weight_deleted'\), result\)/.test(body)) problems.push('js/body.js: the weight trash no longer offers its Undo');
  if (!/if \(!offerUndo\(t\('exercise_removed'\), result\)\) showToast\(t\('exercise_removed'\)\);/.test(app)) problems.push('js/app.js: removing an exercise from a day no longer offers its Undo');
  // An Undo that touches no session leaves the typed sets alone: an exercise taken off a day, a weigh-in deleted,
  // and (2026-12-20) a batch recorded from Claude (inbox_applied). Exactly these three labels: one missing wipes
  // the drafts on that Undo, one more keeps drafts an Undo that restores a session would contradict.
  const KEEP_DRAFTS = ['exercise_removed', 'weight_deleted', 'inbox_applied'];
  const appCode = app.replace(/(^|[ \t])\/\*[\s\S]*?\*\//gm, '$1').replace(/(^|[ \t])\/\/.*$/gm, '$1');   // comments blanked: a commented copy of either line is not the line
  const kd = appCode.match(/const keepDrafts = !!undone && undone\.token === token && \(((?:undone\.label === '\w+')(?: \|\| undone\.label === '\w+')*)\);/);
  const kdLabels = kd ? [...kd[1].matchAll(/undone\.label === '(\w+)'/g)].map((m) => m[1]) : [];
  const kdSeen = (appCode.match(/\bconst keepDrafts\s*=/g) || []).length, kdGuards = (appCode.match(/if \(!keepDrafts\) \{/g) || []).length;
  if (kdSeen > 1 || kdGuards > 1) problems.push(`js/app.js declares keepDrafts ${kdSeen} times and tests «if (!keepDrafts) {» ${kdGuards} times — one of each, or this check reads the wrong one`);
  if (!kd || kdGuards < 1) problems.push('js/app.js: applyConvenienceUndo wipes the typed sets on an Undo that touches no session (keepDrafts)');
  else {
    const kdMiss = KEEP_DRAFTS.filter((l) => !kdLabels.includes(l)), kdExtra = [...new Set(kdLabels)].filter((l) => !KEEP_DRAFTS.includes(l)), kdTwice = kdLabels.filter((l, i) => kdLabels.indexOf(l) !== i);
    if (kdMiss.length) problems.push(`js/app.js: keepDrafts no longer names ${kdMiss.join(', ')} — that Undo touches no session, and it would wipe the typed sets`);
    if (kdExtra.length) problems.push(`js/app.js: keepDrafts names ${kdExtra.join(', ')} beside ${KEEP_DRAFTS.join(', ')} — only those three Undos touch no session; any other may restore a session the kept drafts contradict`);
    if (kdTwice.length) problems.push(`js/app.js: keepDrafts names ${[...new Set(kdTwice)].join(', ')} twice`);
  }
  // The log is cleared only after a question.
  if (!/\$\('#ntfa-clear', el\)\?\.addEventListener\('click', \(\) => \{\s*confirmDialog\(\{[\s\S]{0,600}?DB\.notif\.logClear\(\);/.test(app)) problems.push('js/app.js: #ntfa-clear clears the log without asking (confirmDialog must come first)');
  // An edit does not raise the keyboard: the name takes focus on a NEW item only.
  for (const id of ['ex-name', 'supp-name']) {
    const tag = (app.match(new RegExp('<input type="text" id="' + id + '"[^\\n]*')) || [''])[0];
    if (!/\$\{existing \? '' : ' autofocus'\}>/.test(tag)) problems.push(`js/app.js: #${id} takes [autofocus] on an edit too (it belongs behind \`existing ? '' : ' autofocus'\`)`);
  }
  if (/setTimeout\(\(\) => \$\('#(?:ex|food)-name'\)\?\.focus\(\), \d+\);/.test(app + food)) problems.push('an unconditional deferred focus on #ex-name / #food-name is back (it raises the keyboard on an edit and steals a caret)');
  // A plain toast honours the life it is given, and the failed copy offers its retry on the toast itself.
  if (!/toastTimeout = setTimeout\(\(\) => tEl\.classList\.remove\('show'\), \(opts && opts\.duration\) \|\| 1800\);/.test(ui)) problems.push('js/ui.js: a plain toast ignores opts.duration again (the sentences that carry a next step are back at 1.8 s)');
  if (!/showToast\(t\('export_failed'\), \{ actionLabel: t\('ai_retry'\), onAction: \(\) => \{ exportBackupFile\(\); \} \}\)/.test(app)) problems.push('js/app.js: the failed backup copy no longer offers «try again» on its toast');
  // The reminder test leaves the gate's own refusal on screen.
  if (!/if \(res\.ok\) showToast\(t\('remind_test_sent'\)\);\s*else if \(res\.reason !== 'denied'\) showToast\(t\('remind_test_failed'\), \{ duration: 4000 \}\);/.test(app)) problems.push('js/app.js: the reminder test paints «could not send» over the gate\'s own refusal again');
  // The attribute batch: one deleted attribute each, and no suite opens these surfaces to notice.
  const foodai = src['js/foodai.js'], css = read('styles.css');
  for (const [f, s, id] of [['js/app.js', app, 'workout-search'], ['js/app.js', app, 'swap-search'], ['js/app.js', app, 'auth-email'], ['js/app.js', app, 'auth-password'], ['js/app.js', app, 'uname-input'], ['js/app.js', app, 'reset-email'], ['js/food.js', food, 'bc-manual-input'], ['js/foodai.js', foodai, 'ai-input'], ['js/foodai.js', foodai, 'ai-send']]) {
    if (!new RegExp('id="' + id + '"[^>]*\\baria-label=').test(s)) problems.push(`${f}: #${id} has no aria-label (a placeholder or an icon is not a name)`);
  }
  if (!/class="ai-note-input"[^>]*\baria-label=/.test(foodai)) problems.push('js/foodai.js: the photo note field has no aria-label');
  for (const id of ['reset-err', 'cpw-err', 'fb-err']) if (!new RegExp('id="' + id + '" role="alert"').test(app)) problems.push(`js/app.js: #${id} is no longer role="alert" (the error is written and never announced)`);
  for (const [f, s, id, n] of [['js/app.js', app, 'day-name', 80], ['js/food.js', food, 'mf-name', 80], ['js/body.js', body, 'cardio-type-name', 40]]) {
    if (!new RegExp('id="' + id + '" maxlength="' + n + '"').test(s)) problems.push(`${f}: #${id} lost maxlength="${n}"`);
  }
  if (!/id="cx-log-portion" type="number" inputmode="decimal"/.test(food)) problems.push('js/food.js: #cx-log-portion lost inputmode="decimal"');
  for (const [f, s, k] of [['js/app.js', app, 'img_error'], ['js/app.js', app, 'sync_restore_failed'], ['js/body.js', body, 'cardio_sched_limit']]) {
    if (!s.includes("showToast(t('" + k + "'), { duration: 4000 })")) problems.push(`${f}: ${k} carries a next step and is back on the 1.8 s toast`);
  }
  if (!/\.ai-edit-f > input:focus \{[^}]*border-color: var\(--border-focus\);/.test(css)) problems.push('styles.css: .ai-edit-f > input:focus left --border-focus');
  contract(`typed work and stored rows are not lost to one press: 6 doors reach requestClose()/dirtyRefusal(), ${guards(app) + guards(food)} sheets say when they are dirty, 2 deletes are undoable writes, the log clear asks first, an edit opens on the dialog`, problems);
}

// ---------------------------------------------------------------- 81. both logging screens hint the ONE next target
// v434 «البرنامج الذي يتقدّم وحده». The grey figure in an open set row is the
// next target, computed by ONE pure rule (nextTarget) and asked for through ONE
// door (nxtFor) by the guided run and by the day card. What can silently
// regress is the agreement: a screen that goes back to reading «last time»
// (two answers for one exercise, as v281's card and the rows were), the rule
// reaching for the database or the screen (the node suite runs it bare), a
// state the rule can return with no line to say it, the old tap-to-apply card
// coming back beside the ghosts, or the planner's door to the rep range closing
// again on a plan built by hand. scripts/test-next-target.js holds the rule,
// scripts/test-next-target-ui.js the two screens.
{
  const problems = [];
  const app = src['js/app.js'], css = read('styles.css');
  const run = topFn('js/app.js', 'renderSessionRun'), dayFn = topFn('js/app.js', 'renderSessionDay');
  if (!run.includes('nxtFor(exId, runCtx.date, runCtx.unit, day?.targets?.[exId])')) problems.push('renderSessionRun no longer builds its rows from nxtFor(exId, runCtx.date, runCtx.unit, day?.targets?.[exId])');
  if (!dayFn.includes('nxtFor(exId, viewContext.date, viewContext.unit, day?.targets?.[exId])')) problems.push('renderSessionDay no longer builds its rows from nxtFor(exId, viewContext.date, viewContext.unit, day?.targets?.[exId])');
  for (const [name, body] of [['renderSessionRun', run], ['renderSessionDay', dayFn]]) {
    if (/lastForExercise\(/.test(body)) problems.push(`${name} reads DB.sessions.lastForExercise again — a ghost from «last time» beside one from the rule is two answers on one screen`);
  }
  if (/\brunSuggest/.test(app)) problems.push('js/app.js: runSuggest is back — the tap-to-apply card beside rows that already hint the target');
  if (/\.run-suggest\b/.test(css)) problems.push('styles.css: .run-suggest is back');
  if ((app.match(/\.\.\.\(g\.sug \? \{ phSug: true \} : \{\}\)/g) || []).length < 2) problems.push('a prescribed row is no longer marked phSug on both screens — its ✓ would say «last time\'s numbers» for a figure nobody lifted');
  if (!run.includes('${st.nx ? `<p class="run-nxt">${escapeHtml(nxtWhy(st.nx, !!day?.targets?.[ex.id]?.reps))}</p>` : \'\'}')) problems.push('the run no longer draws the reason line for every result — with OR without a plan target (v281\'s card went silent wherever the plan had one)');
  if (!dayFn.includes('const firstSaid = new Set();') || !dayFn.includes('if (!said || !firstSaid.has(said)) lineHtml = escapeHtml(nxtWhy(st.nx, false));')) problems.push('the day page no longer says the first-time sentence ONCE per range (firstSaid)');
  if (!dayFn.includes('if (sdState[exId] && !sdState[exId].dirty && !sdState[exId].savedSessionId) delete sdState[exId];')) problems.push('an untouched day card is no longer asked again on every render — its target would outlive a history change or the unit switch (62.5 kg re-printed as 138 lb)');
  // The rule is pure, top-level, and one line of constants: the node suite slices it out and runs it bare.
  if (!/^const NXT = \{[^\n]*\};$/m.test(app)) problems.push('js/app.js: `const NXT = {…};` is not one top-level line');
  const STATES = ['first', 'back', 'bw', 'up', 'confirm', 'deload', 'hold', 'stretch', 'rep'];
  const rule = topFn('js/app.js', 'nextTarget'), why = topFn('js/app.js', 'nxtWhy');
  for (const name of ['nxtRange', 'nxtDayGap', 'nextTarget', 'nxtWhy', 'nxtReps', 'nxtFigure']) {
    const body = topFn('js/app.js', name);
    if (!body) { problems.push(`js/app.js has no top-level ${name}()`); continue; }
    const reach = body.match(/\bDB\.|\bviewContext\b|\brunCtx\b|\bdocument\b|\bwindow\b|\blocalStorage\b|\btodayISO\(/);
    if (reach) problems.push(`${name}() reaches «${reach[0]}» — the rule takes what it needs as arguments`);
  }
  for (const s of STATES) {
    if (!rule.includes(`'${s}'`)) problems.push(`nextTarget() no longer returns the state «${s}» the contract lists — update the list and nxtWhy together`);
    if (!why.includes(`nx.state === '${s}'`)) problems.push(`nxtWhy() has no line for the state «${s}»: a result the rule can return would print nothing`);
  }
  for (const m of why.matchAll(/\bt\(([^)]*)\)/g)) {
    if (!/^'nxt_[a-z_]+'$/.test(m[1].trim())) problems.push(`nxtWhy() calls t(${m[1].trim()}) — whole literal keys only (a t('nxt_' + state) family would make every nxt_* key «reachable» for contract 38)`);
  }
  if (!rule.includes('!(s.date < o.today)')) problems.push('nextTarget() no longer drops the day on screen and later ones from the history');
  if (!topFn('js/app.js', 'nxtFor').includes('.filter((s) => s.date < date)')) problems.push('nxtFor() no longer hands the rule only the sessions BEFORE the day on screen (today\'s own row would become «last time» mid-workout)');
  // The isolate around a cited range is WRITTEN as an escape in the source. A literal one is
  // invisible in every editor and diff (and an editing tool can turn the escape into it without a
  // word — that happened three times while this release was written); nothing a test can see
  // changes, so only a contract can hold it. Built from code points so this line carries none.
  const BIDI = new RegExp('[' + [0x202a, 0x202e].map((c) => String.fromCharCode(c)).join('-') + [0x2066, 0x2069].map((c) => String.fromCharCode(c)).join('-') + ']');
  for (const f of [...JS, 'styles.css', ...PAGE_FILES]) {
    const hit = (src[f] || read(f)).match(BIDI);
    if (hit) problems.push(`${f} carries a literal bidi control character (U+${hit[0].charCodeAt(0).toString(16).toUpperCase()}) — write it as an escape, so a reader can see it`);
  }
  // The door to the range, and the two CSS facts the 320 px case measures.
  if (!app.includes('${exObjs.length ? `<button type="button" class="btn btn-ghost btn-block rot-slot-targets" data-edit-targets="${i}">')) problems.push('the planner offers «edit sets, reps and notes» only on some slots again — a plan built by hand could not declare a rep range');
  const actions = (css.match(/^\.sd-card-actions \{[^}]*\}/m) || [''])[0];
  if (!/flex-wrap:\s*wrap;/.test(actions)) problems.push('styles.css: .sd-card-actions no longer wraps (its two buttons ran 25–39 px past a 320 px card)');
  const toolbar = (css.match(/^\.sd-toolbar \{[^}]*\}/m) || [''])[0];
  if (!/flex-wrap:\s*wrap;/.test(toolbar)) problems.push('styles.css: .sd-toolbar no longer wraps — at 320 px with larger text the KG/LB toggle sat 14 px outside it, and a wider fallback font scrolled the page sideways (v435)');
  // The run's two stat cells (v439). When this was written a fenced page could not load the app's
  // fonts (it draws them since 2026-11-22, contract 83); what was measured in those fonts is held here.
  const strip = (css.match(/^\.run-stats \{[^}]*\}/m) || [''])[0];
  if (!/grid-template-columns:\s*minmax\(0, 1fr\) minmax\(0, 1fr\);/.test(strip)) problems.push('styles.css: .run-stats must keep two minmax(0, 1fr) tracks — a bare 1fr cannot go below its content, and two long figures put the second stat cell outside its row (10–19 px at 375 px at normal text, v439)');
  const figure = (css.match(/^\.run-stat-figure \{[^}]*\}/m) || [''])[0];
  if (!/flex-wrap:\s*wrap;/.test(figure)) problems.push('styles.css: .run-stat-figure no longer wraps — a figure too long for its cell must break before its ×, not leave the cell (v439)');
  if (!/@media \(max-width: 359px\) \{\s*\.run-stat-figure \{ font-size: calc\(19px \* var\(--fs-scale\)\); \}\s*\}/.test(css)) problems.push('styles.css: under 360 px the run\'s stat figure must be 19 px — at 22 px «142.5 KG × 12» does not fit two cells on one line there, and the strip\'s height would depend on the exercise (v439)');
  const cell = topFn('js/app.js', 'renderSessionRun');
  if (!cell.includes('part(`<span class="run-stat-x" aria-hidden="true">×</span><span class="num">${fmtNum(ts.r)}</span>`)')) problems.push('js/app.js: the run\'s stat figure must end «× 12» — the word «reps» after the × is what made two cells too wide for a 375 px phone (v439)');
  // The set rows' fields (v442). The browser cuts a number at the inner edge of its field's
  // padding, and the number is centred — so side padding only takes room from a long one. The
  // suite holds the room in em; the declarations that give it, measured in the app's fonts, are here.
  const runField = (css.match(/^\.run-set-row input \{[^}]*\}/m) || [''])[0];
  if (!/padding:\s*12px 2px;/.test(runField)) problems.push('styles.css: .run-set-row input must keep 2 px at its sides — with 12 px a 320 px phone left 41 px for the number: «137.5» was cut by 2.4 px (6.7 with larger text) and «142.88» lost its first figure (v442)');
  const dayField = (css.match(/^\.sd-set-row input \{[^}]*\}/m) || [''])[0];
  if (!/padding:\s*10px 2px;/.test(dayField)) problems.push('styles.css: .sd-set-row input must keep 2 px at its sides — with 12 px a six-character weight was cut by 5.3 px on the day card at 320 px with larger text (v442)');
  const line = (css.match(/^\.run-nxt, \.sd-nxt \{[^}]*\}/m) || [''])[0];
  if (!line || /white-space:\s*nowrap|text-overflow/.test(line) || !/overflow-wrap:\s*anywhere;/.test(line)) problems.push('styles.css: the reason line (.run-nxt, .sd-nxt) must wrap and never be ellipsised — a reason cut short is no reason');
  contract(`both logging screens hint the ONE next target: the run and the day card ask nxtFor(), ${STATES.length} states each with its own line, the rule pure and sliceable, the old suggestion card gone, the planner's door to the range on every slot`, problems);
}

// ---------------------------------------------------------------- 82. «ماذا آكل الآن؟» stays pure, in its place, and logs the portion it shows
// v436 «ماذا آكل الآن؟». One meal of the hour, its portion fitted on a quarter
// step to what is left of the day, logged in one tap. The rule is a set of pure
// top-level functions in js/food.js that scripts/test-what-to-eat.js slices out
// and runs bare over the whole budget grid; scripts/test-what-to-eat-ui.js holds
// the door, the sheet and the log. What can silently regress is what neither
// suite sees on its own: the rule reaching for the store or the clock (the grid
// would then measure a different function from the one the sheet runs), the
// constants spread over lines the node suite cannot read, the door moved from
// its place as the dashboard's last box (under «اقتراحات اليوم», in both
// states; nothing added above the water card) or turned into a second
// «اقتراحات» door, the log writing one
// serving where the sheet showed another portion, a portion key built by
// concatenation (contract 38 would then call every wte_por_* key reachable as a
// family), the community feed or the server catalogue reaching the pool (the
// answer would depend on the network), a catalogue meal the catalogue no longer
// carries, and the actions leaving the sheet's floor.
{
  const problems = [];
  const food = src['js/food.js'], css = read('styles.css');
  const fn = (name) => topFn('js/food.js', name);
  // (a) the rule is pure: no store, no page, no clock, no chance, no network, no router.
  const PURE = ['wtePeriod', 'wteBudget', 'wtePortion', 'wteRank', 'wteNext', 'wteWord', 'wteAfter', 'wteEatenKeys', 'wteReadyRow', 'wteRecipeRow', 'wteCatRow', 'wteBundleRow', 'wteItems', 'wteEntry', 'wteHeadHtml', 'wteAnswerHtml',
    // the two helpers the rule's own bodies call (an impure one would make every caller impure)
    'wteHour', 'wteItemCopy'];
  for (const name of PURE) {
    const body = fn(name);
    if (!body) { problems.push(`js/food.js has no top-level ${name}()`); continue; }
    // Date( without new, performance and a bare STATE read the clock or the raw store too.
    const reach = body.match(/\bDB\.|\bdocument\b|\bwindow\b|localStorage|todayISO\(|new Date|\bDate\(|Date\.now|\bperformance\b|\bSTATE\b|Math\.random|\bCloud\b|navigate\(/);
    if (reach) problems.push(`${name}() reaches «${reach[0]}» — the rule takes what it needs as arguments (the node suite runs it bare)`);
  }
  // (b) the constants on ONE line: the node suite and this contract read it whole.
  if (!/^const WTE = \{[^\n]*\};\r?$/m.test(food)) problems.push('js/food.js: `const WTE = {…};` is not one top-level line');
  // (c) the door's place: the dashboard's LAST box, under «اقتراحات اليوم», in both states.
  const dash = fn('nutritionDashboardHtml');
  const count = (hay, needle) => hay.split(needle).length - 1;
  if (count(dash, '${shrDoorHtml()}${wteDoorHtml()}') !== 2) problems.push('nutritionDashboardHtml no longer draws ${shrDoorHtml()}${wteDoorHtml()} exactly twice — once per state, the door directly under «اقتراحات اليوم» in both');
  if (count(dash, '${waterCard}${shrDoorHtml()}${wteDoorHtml()}') !== 1) problems.push('nutritionDashboardHtml: the target return no longer draws ${waterCard}${shrDoorHtml()}${wteDoorHtml()} exactly once (the door LAST, after the suggestions door: nothing may be added above the water card — a bar there pushed the water steppers under the nav and sat under the floating «+»)');
  if (count(dash, 'wteDoorHtml()') !== 2) problems.push(`nutritionDashboardHtml draws wteDoorHtml() ${count(dash, 'wteDoorHtml()')} times, not twice (once per state)`);
  // (d) it is its own door, never a second suggestions door.
  const door = fn('wteDoorHtml');
  if (!door.includes('data-wte-door')) problems.push('wteDoorHtml() no longer carries data-wte-door');
  if (door.includes('data-shr-')) problems.push('wteDoorHtml() carries a data-shr-* attribute — the suggestions door\'s tests and its listener would take it for theirs');
  // (e) its tap is caught before the hero's catch-all (which opens the log).
  const render = fn('renderFood');
  const iDoor = render.indexOf("'[data-wte-door]'"), iHero = render.indexOf(".nutri-hero')");
  if (iDoor < 0 || iHero < 0 || iDoor > iHero) problems.push('renderFood: the [data-wte-door] branch is missing or comes after the .nutri-hero catch-all');
  // (f) the log writes the portion shown, on the day of the tap, with Undo under its own words.
  const entry = fn('wteEntry'), open = fn('openWhatToEat');
  if (!entry.includes('servings: pick.p') || entry.includes('servings: 1')) problems.push('wteEntry() no longer logs `servings: pick.p` — the row would not be the portion the sheet showed');
  if (!open) problems.push('js/food.js has no top-level openWhatToEat()');
  else {
    const iLog = open.indexOf('[data-wte-log]'), iDay = open.indexOf('const day = todayISO();');
    if (iLog < 0 || iDay < iLog) problems.push('openWhatToEat: the day is no longer read with todayISO() inside the [data-wte-log] handler (a sheet open across midnight would log to the old day)');
    if (!open.includes('DB.mealBundles.log(')) problems.push('openWhatToEat no longer logs a bundle through DB.mealBundles.log( (its items at their own servings, its cap)');
    if (!open.includes("offerUndo(t('wte_logged')")) problems.push("openWhatToEat no longer offers Undo under t('wte_logged') (the toast that names the portion)");
    if (open.includes("t('rec_logged')")) problems.push("openWhatToEat uses t('rec_logged'), which says «one serving» whatever was logged");
  }
  // (g) every portion word is a whole literal key.
  const word = fn('wteWord');
  for (const k of ['wte_por_050', 'wte_por_075', 'wte_por_125', 'wte_por_150', 'wte_por_175', 'rec_serv_1', 'rec_serv_2']) {
    if (!word.includes(`t('${k}')`)) problems.push(`wteWord() no longer names t('${k}')`);
  }
  if (food.includes("t('wte_' +") || food.includes('t(`wte_')) problems.push('js/food.js builds a wte_* key by concatenation — contract 38 would read every wte_* key as reachable');
  // (h) the pool is the device's own four sources, never the feed or the server catalogue.
  const pool = fn('wtePool');
  for (const need of ['SUGGESTION_PRESETS', 'FOOD_PRESETS', 'DB.recipes.list()', 'DB.mealBundles.list()']) {
    if (!pool.includes(need)) problems.push(`wtePool() no longer reads ${need}`);
  }
  for (const banned of ['suggestionPool(', 'sharedPool(', 'SHARED_RECIPES', 'Cloud', 'allFoodPresets(']) {
    if (pool.includes(banned)) problems.push(`wtePool() reads ${banned} — the answer would depend on the community feed or the server's catalogue`);
  }
  // (i) WTE_CAT: one dish per line, each a cat: 'meals' row of the catalogue, its periods by name.
  const lines = food.split('\n');
  const head = lines.findIndex((l) => /^const WTE_CAT = \{\r?$/.test(l));
  if (head < 0) problems.push('js/food.js: no `const WTE_CAT = {` line');
  else {
    const end = lines.findIndex((l, i) => i > head && /^\};\r?$/.test(l));
    const body = end < 0 ? [] : lines.slice(head + 1, end);
    if (!body.length) problems.push('js/food.js: WTE_CAT has no entries, or no column-0 `};`');
    const seen = new Set(), cat = src['js/catalog.js'];
    for (const l of body) {
      const m = l.match(/^ {2}'([^']+)': \[('(breakfast|lunch|snack|dinner)'(, )?)+\],\r?$/);
      if (!m) { problems.push(`WTE_CAT: «${l.trim()}» is not one dish in the form «  'En name': ['lunch', 'dinner'],»`); continue; }
      if (seen.has(m[1])) problems.push(`WTE_CAT names «${m[1]}» twice (the second silently wins)`);
      seen.add(m[1]);
      if (!cat.includes(`cat: 'meals', en: '${m[1]}'`)) problems.push(`WTE_CAT names «${m[1]}», which js/catalog.js does not carry as cat: 'meals' — the dish would silently leave the pool`);
    }
  }
  // (j) the actions are the sheet's floor: after the ingredients, and sticky.
  if (open) {
    const iItems = open.indexOf('id="wte-items"'), iFoot = open.indexOf('class="wte-foot"');
    if (iItems < 0 || iFoot < iItems) problems.push('openWhatToEat: class="wte-foot" no longer comes after id="wte-items" — the actions would sit above a list that changes length, and move under the thumb');
  }
  const foot = (css.match(/^\.wte-foot \{[^}]*\}/m) || [''])[0];
  if (!/position:\s*sticky/.test(foot)) problems.push('styles.css: .wte-foot is missing or not position: sticky');
  contract(`«ماذا آكل الآن؟» stays pure, in its place, and logs the portion it shows: ${PURE.length} pure functions, WTE on one line, the door last under «اقتراحات اليوم» in both states and never a data-shr-* door, servings: pick.p on the day of the tap, whole portion keys, the device's own pool, every WTE_CAT dish a catalogue meal, the actions on a sticky floor`, problems);
}

// ---------------------------------------------------------------- 83. the suites measure the app in the app's own faces
// 2026-11-22. A fenced page cannot reach the font hosts, so until that day it
// drew the app in the machine's fallback face: Segoe UI on the owner's PC,
// DejaVu Sans on GitHub's runner. Every check of whether text fits a box then
// measured a face no user sees, and a different one per machine: five suites
// were red on CI on every commit from v415 to v443 while green here, and two
// suites carried a typed «× 1.12» to guess the brand's width from a narrow
// fallback. scripts/fp/server.js now registers the brand's faces in every
// fenced page (brandFaces). What can silently undo that, and what no suite
// would notice on the machine where it happens: a font file swapped for another
// face, weight or build (every measurement would change meaning), the app
// adopting a face or a weight the harness does not register (that text would be
// measured in the fallback, or in a neighbouring weight, again), a suite opening
// its page past the fence, the faces switched off by a caller that measures
// layout, and the typed guess coming back.
// 2026-12-06. Plex 500 and 700 joined the four Android files (scripts/fp/faces/,
// for the tests only; the owner's word for the download): every weight the app
// asks the host for now has its own file, measured equal to the host's face to
// 0.000 px, and the allowance that stood in for the two missing weights
// (FACE_GAP, window.__fpGap) is gone. Each file is pinned by SHA-256: a new
// build changes every width a suite reads, so it is measured against the host
// again before its pin moves.
{
  const problems = [];
  const server = read('scripts/fp/server.js');
  // Read from the text, like every contract here: one face per line, in this form.
  const facesSrc = (server.match(/^const BRAND_FACES = \[\r?\n([\s\S]*?)^\];/m) || ['', ''])[1];
  const BRAND_FACES = [...facesSrc.matchAll(/^ {2}\['([^']+)', '([^']+)', '(\/[^']+\.ttf)'\],\r?$/gm)].map((m) => [m[1], m[2], m[3]]);
  if (facesSrc.split('\n').filter((l) => l.trim() && !/^\s*\/\//.test(l)).length !== BRAND_FACES.length) problems.push('scripts/fp/server.js: a line of BRAND_FACES is not in the form «  [\'Family\', \'weight\', \'/path/file.ttf\'],» — this contract cannot read it');
  // Code, not words: every clause below that looks for a CALL reads the file with its comments removed
  // (a «//» or a «/*» counts only at a line start or after a space, so 'http://…' and the route
  // pattern '**/*' survive: read plainly, that pattern opened a «comment» that swallowed the calls after it).
  const code = (t) => t.replace(/(^|[ \t])\/\*[\s\S]*?\*\//gm, '$1').replace(/(^|[ \t])\/\/.*$/gm, '$1');
  // (a) the six files exist, each whole, each IS the face and weight it is registered as, and each is
  // the very build that was measured against the font host (its SHA-256).
  const PINNED = {
    'android/app/src/main/res/font/vault_sans.ttf': '02609c5ef845ef511676c8badb24d1fc8b4aed3dc3b9d8bbdab22c14431b7c16',
    'scripts/fp/faces/IBMPlexSansArabic-Medium.ttf': '1fe214ca7ff822ff8b73e5bb9584414bfc6c845e7ddab41f24ac4fce8e55a860',
    'android/app/src/main/res/font/vault_sans_bold.ttf': '9e8b030f3326946e481c874a2f751c1321cb0708cba81b79e6c3f9ffacc931df',
    'scripts/fp/faces/IBMPlexSansArabic-Bold.ttf': '05616a64c5dca137a327b30b1fe7f4fcd1e16892a332e1665b49d52038858044',
    'android/app/src/main/res/font/vault_mono_medium.ttf': '3386a05f6ece969e4537de6be894170d20558e82f7d56c8c5d332972ef172160',
    'android/app/src/main/res/font/vault_mono_bold.ttf': 'a1d92abc6b02a87faed23d98067ab1027e8e95242fd7c9978a072ea383b89d1a',
  };
  const ttf = (file) => {
    const b = fs.readFileSync(path.join(root, file));
    if (b.length < 12) return null;
    const tables = {};
    for (let i = 0, n = b.readUInt16BE(4); i < n; i++) {
      const o = 12 + i * 16;
      if (o + 16 > b.length) return null;
      const off = b.readUInt32BE(o + 8);
      if (off + b.readUInt32BE(o + 12) > b.length) return null;   // a table runs past the end: the file was cut
      tables[b.toString('latin1', o, o + 4)] = off;
    }
    if (tables.name === undefined || tables['OS/2'] === undefined) return null;
    const at = tables.name, strings = at + b.readUInt16BE(at + 4);
    let family = '';
    for (let i = 0, n = b.readUInt16BE(at + 2); i < n && !family; i++) {
      const r = at + 6 + i * 12;
      if (b.readUInt16BE(r) !== 3 || b.readUInt16BE(r + 6) !== 1) continue;   // Windows platform, nameID 1 (family), UTF-16BE
      const str = b.subarray(strings + b.readUInt16BE(r + 10), strings + b.readUInt16BE(r + 10) + b.readUInt16BE(r + 8));
      for (let k = 0; k + 1 < str.length; k += 2) family += String.fromCharCode(str.readUInt16BE(k));
    }
    return { family, weight: b.readUInt16BE(tables['OS/2'] + 4) };
  };
  if (BRAND_FACES.length !== 6) problems.push(`scripts/fp/server.js: BRAND_FACES is ${BRAND_FACES.length} faces, not the six (Plex 400, 500, 600 and 700, the mono 500 and 700)`);
  for (const [family, weight, file] of BRAND_FACES) {
    const rel = file.replace(/^\//, '');
    if (!exists(rel)) { problems.push(`${rel} is missing — every fenced suite would stop at its first page.goto`); continue; }
    let got = null;
    try { got = ttf(rel); } catch (_) { got = null; }
    const [lo, hi] = String(weight).split(' ').map(Number).concat(NaN);
    if (!got) problems.push(`${rel} is not a whole TrueType file with name and OS/2 tables`);
    else {
      if (!got.family.startsWith(family)) problems.push(`${rel} is «${got.family}», registered by the harness as «${family}» — the suites would measure another face under the brand's name`);
      // Plex: ONE weight per file, the file's own (a range would draw a weight in a neighbouring file, narrow
      // or wide). The mono is fixed-pitch: one file may draw a range, its advances are the same at every weight.
      if (family === 'IBM Plex Sans Arabic' ? (Number.isFinite(hi) || got.weight !== lo) : !(got.weight >= lo && got.weight <= (Number.isFinite(hi) ? hi : lo))) problems.push(`${rel} is weight ${got.weight}, registered for «${weight}»` + (family === 'IBM Plex Sans Arabic' ? ' — a Plex file draws exactly its own weight' : ''));
    }
    const pin = PINNED[rel];
    const sha = require('crypto').createHash('sha256').update(fs.readFileSync(path.join(root, rel))).digest('hex');
    if (!pin) problems.push(`${rel} is registered but not pinned — a face file joins PINNED here only after its widths were measured equal to the font host's`);
    else if (sha !== pin) problems.push(`${rel} is not the build that was measured (SHA-256 ${sha.slice(0, 12)}…, pinned ${pin.slice(0, 12)}…) — measure the new file's advances against the face the font host serves at its weight (both scripts) before moving the pin`);
  }
  for (const rel of Object.keys(PINNED)) if (!BRAND_FACES.some((f) => f[2] === '/' + rel)) problems.push(`${rel} is pinned here but no longer registered in BRAND_FACES`);
  // The two files the tests downloaded travel with the family's licence, and nothing else sits beside them.
  const FACES_DIR = 'scripts/fp/faces';
  const ofl = exists(FACES_DIR + '/OFL.txt') ? read(FACES_DIR + '/OFL.txt') : '';
  if (!/SIL OPEN FONT LICENSE Version 1\.1/.test(ofl) || !/IBM Corp\./.test(ofl)) problems.push(`${FACES_DIR}/OFL.txt is missing or is not the family's licence (IBM Corp., SIL Open Font License 1.1) — the two files the tests carry travel with it`);
  // (An OS's own litter, a dotfile or Windows' desktop.ini / Thumbs.db, is not a face: never tracked, never on CI.)
  const beside = (fs.existsSync(path.join(root, FACES_DIR)) ? fs.readdirSync(path.join(root, FACES_DIR)) : []).filter((f) => !/^\.|^(?:desktop\.ini|thumbs\.db)$/i.test(f));
  for (const f of beside) if (f !== 'OFL.txt' && !PINNED[FACES_DIR + '/' + f]) problems.push(`${FACES_DIR}/${f} is neither a pinned face nor the licence`);
  // (b) the app asks for these two families and no third: its stylesheet, its scripts and its font link;
  // and every weight the link asks the host for is drawn here in a file of that weight (the mono: in its range).
  const families = new Set(BRAND_FACES.map((f) => f[0]));
  for (const m of CSS_CLEAN.matchAll(/font-family:\s*([^;}]+)[;}]/g)) {
    const first = m[1].replace(/\s*!important\s*$/i, '').trim().split(',')[0].trim().replace(/^['"]|['"]$/g, '');
    if (first === 'inherit' || first === 'unset' || families.has(first)) continue;
    problems.push(`styles.css sets font-family «${m[1].trim().slice(0, 60)}» — «${first}» is not a face the harness registers, so its text would be measured in the machine's fallback`);
  }
  for (const m of CSS_CLEAN.matchAll(/(?:^|[;{\s])font:\s*([^;}]+)[;}]/g)) {
    if (m[1].replace(/\s*!important\s*$/i, '').trim() !== 'inherit') problems.push(`styles.css uses the shorthand «font: ${m[1].trim().slice(0, 40)}» — it sets a face this contract cannot read; write font-family, font-size and font-weight`);
  }
  for (const f of JS) {
    if (/font-family\s*:|\bfontFamily\b|\.font\s*=/.test(code(src[f]))) problems.push(`${f} sets a font from script — a face set there is one the harness may not register, and nothing here reads it`);
  }
  const links = [...html.matchAll(/fonts\.googleapis\.com\/css2\?([^"]+)"/g)].map((m) => m[1]);
  // The live link and its <noscript> copy are one request: a phone with scripts reads only the live one.
  if (new Set(links).size !== 1) problems.push(`index.html carries ${links.length} font link(s) that are not one and the same request — the live link and its <noscript> copy must agree, or this contract reads weights a phone may never get`);
  const asked = new Set(links.flatMap((q) => [...q.matchAll(/family=([^:&]+)/g)].map((x) => x[1].replace(/\+/g, ' '))));
  if ([...asked].sort().join(' | ') !== [...families].sort().join(' | ')) problems.push(`index.html asks the font host for «${[...asked].sort().join(' | ')}», the harness registers «${[...families].sort().join(' | ')}»`);
  for (const q of links) for (const [, fam] of q.matchAll(/family=([^&]+)/g)) {
    if (!/^[^:]+:wght@\d+(?:;\d+)*$/.test(fam)) problems.push(`index.html asks the font host for «${fam.replace(/\+/g, ' ')}» without its weights in the form «Name:wght@400;500» — this contract cannot see which weights the app draws`);
  }
  const weightsAsked = links.flatMap((q) => [...q.matchAll(/family=([^:&]+):wght@([\d;]+)/g)].flatMap((x) => x[2].split(';').map((w) => [x[1].replace(/\+/g, ' '), Number(w)])));
  for (const [family, w] of weightsAsked) {
    const drawn = BRAND_FACES.some(([f, weight]) => { const [lo, hi] = weight.split(' ').map(Number).concat(NaN); return f === family && (Number.isFinite(hi) ? w >= lo && w <= hi : w === lo); });
    if (!drawn) problems.push(`index.html asks the host for ${family} ${w}, and no file registered by the harness draws that weight — its text would be measured in a neighbouring weight`);
  }
  // …and the other way: the harness draws no weight a phone never gets (a weight dropped from the
  // link is drawn there in a neighbour, while a fenced page would still draw it true).
  for (const [f, weight] of BRAND_FACES) {
    const [lo, hi] = weight.split(' ').map(Number).concat(NaN);
    if (!weightsAsked.some(([fam, w]) => fam === f && (Number.isFinite(hi) ? w >= lo && w <= hi : w === lo))) problems.push(`the harness registers ${f} ${weight}, a weight index.html does not ask the host for — a phone draws that text in a neighbouring weight, the suites would measure it true`);
  }
  // (c) fence() draws them unless a caller says no, and the one caller that says anything is the boot timer.
  const serverCode = code(server);
  if (!/async function fence\(page, \{ faces = true \} = \{\}\) \{/.test(serverCode) || !/if \(faces\) await brandFaces\(page\);/.test(serverCode)) problems.push('scripts/fp/server.js: fence(page) no longer calls brandFaces(page) by default');
  if (!/await page\.addInitScript\(installFaces, \{ faces: BRAND_FACES, wait: FACE_WAIT_MS \}\);/.test(serverCode)) problems.push('scripts/fp/server.js: brandFaces() no longer installs BRAND_FACES in every document');
  const scripts = fs.readdirSync(path.join(root, 'scripts')).filter((f) => f.endsWith('.js'));
  // ANY second argument to fence()/fenceFn(): an options object over several lines or held in a variable is seen too.
  const off = scripts.filter((f) => f !== 'check-contracts.js' && /\bfence(?:Fn)?\(\s*[\w.]+\s*,/.test(code(read('scripts/' + f))));
  if (off.join() !== 'measure-boot.js') problems.push(`fence() is given options by «${off.join(', ') || 'nobody'}» — only scripts/measure-boot.js (it times the app's own boot, { faces: false }) may switch the faces off`);
  // (d) per PAGE: a test file asks for the faces at least once for every page it opens.
  const BARE = { 'test-brand-icon.js': 'draws icons/icon.svg alone: no app text', 'test-startup.js': 'asserts page errors, the stored sessions and the boot time: it measures no text' };
  let pagesSeen = 0;
  for (const f of scripts.filter((f) => /^test-.*\.js$/.test(f))) {
    const t = code(read('scripts/' + f));
    const pages = (t.match(/\.newPage\(/g) || []).length;
    if (!pages) continue;
    const drawn = (t.match(/await (?:fenceFn|fence)\(|\bbrandFaces\(/g) || []).length;
    if (BARE[f]) { if (drawn) problems.push(`scripts/${f} is listed as needing no faces (${BARE[f]}) and now asks for them — drop it from the list`); continue; }
    pagesSeen += pages;
    if (drawn < pages) problems.push(`scripts/${f} opens ${pages} page(s) and asks for the faces ${drawn} time(s) (fence() or brandFaces(page)) — a page past them is drawn in the machine's fallback face`);
  }
  // Two suites prove it in the page: what loaded is exactly what the harness registers, and nothing else.
  // The comparison itself, not the words: what the page reports as loaded, deepEqual to the list
  // (a subset loop, a log line or a string with the same words would drop «and nothing else»).
  const LIST = String.raw`BRAND_FACES\.map\(\(\[family, weight\]\) => family \+ ' ' \+ weight\)\.sort\(\)`;
  const LOADED = String.raw`\[\.\.\.document\.fonts\]\.filter\(\(f\) => f\.status === 'loaded'\)\.map\(\(f\) => f\.family\.replace\(\/\["'\]\/g, ''\) \+ ' ' \+ f\.weight\)`;
  const FACE_ASSERTS = {
    'test-food-log-ui.js': [new RegExp('faces: ' + LOADED + ','), new RegExp(String.raw`assert\.deepEqual\(\[\.\.\.c\.faces\]\.sort\(\), ` + LIST + ',')],
    'test-sync-status-ui.js': [new RegExp(String.raw`assert\.deepEqual\(await page\.evaluate\(\(\) => ` + LOADED + String.raw`\.sort\(\)\),\s*` + LIST + ',')],
  };
  for (const [f, res] of Object.entries(FACE_ASSERTS)) {
    if (!res.every((re) => re.test(code(read('scripts/' + f))))) problems.push(`scripts/${f} no longer asserts that the faces loaded in its page are exactly BRAND_FACES (the page's loaded faces, deepEqual to the list)`);
  }
  // (e) no allowance and no typed guess: no script carries the retired allowance or a typed widening
  // factor, and the two suites that once carried the guess multiply no measured width by a typed 1.x.
  // The harness itself too: scripts/fp/ is where the allowance lived.
  const harness = fs.readdirSync(path.join(root, 'scripts', 'fp')).filter((f) => f.endsWith('.js')).map((f) => 'fp/' + f);
  for (const f of scripts.filter((f) => f !== 'check-contracts.js').concat(harness)) {
    const t = code(read('scripts/' + f));
    if (/\bWIDER\b/.test(t)) problems.push(`scripts/${f} carries WIDER — a typed widening factor guesses one machine's fallback face (it failed on CI's)`);
    if (/__fpGap|\bFACE_GAP\b/.test(t)) problems.push(`scripts/${f} uses the retired allowance (__fpGap / FACE_GAP) — every weight has its own file now: a width read in the page is the width on a phone`);
  }
  for (const f of ['test-food-log-ui.js', 'test-cardio-sleep-ui.js']) {
    if (/[*]\s*1\.\d|\?\s*1\s*:\s*1\.\d/.test(code(read('scripts/' + f)))) problems.push(`scripts/${f} multiplies by a typed 1.x — a measured width needs no factor in the app's own faces`);
  }
  contract(`the suites measure the app in the app's own faces: ${BRAND_FACES.length} files that are whole, are the faces and weights they are registered as and are the builds measured against the font host (pinned), every weight the font link asks for drawn in its own file, the licence beside the two the tests carry, the app asking for the same ${families.size} families and no third (stylesheet, scripts, font link), fence() drawing them for every caller but the boot timer, ${pagesSeen} test pages each asking for them (test-startup.js and test-brand-icon.js excepted, by name), no allowance and no typed widening factor`, problems);
}

// ---------------------------------------------------------------- 84. on the guided run nothing of the app's is raised at the foot
// v446. The owner: «لما أكون حاط الوضع الموجه وأنا بتمرن، الإشعارات ما بديها تطلع لي
// تحت أبدا، خليها تيجي من فوق … نبذة صغيرة من فوق، كأنه إشعار طبيعي». A toast raised
// on that screen, the one raised just after it («session saved») and a banner
// come from the top. scripts/test-toast-place-ui.js measures the places; what it
// cannot see is the wiring that can be undone in one line and still look right
// on the day it is undone: a bottom rule for that screen written back (it would
// stretch a toast between two edges, or win by specificity while a rest runs),
// the lane taken off a leaving toast (it would jump the screen as it fades), the
// run's last word raised without its lane, the two anchors drifting apart, a
// sheet keeping room at its foot for a toast that is at the top.
{
  const problems = [];
  const code = (t) => t.replace(/(^|[ \t])\/\*[\s\S]*?\*\//gm, '$1').replace(/(^|[ \t])\/\/.*$/gm, '$1');
  const cssCode = CSS_CLEAN, ui = code(src['js/ui.js']), app = code(src['js/app.js']);
  // (a) the lane: its anchor is the reminder bar's own, it has no bottom, and it enters from above.
  const lane = (cssCode.match(/^\.toast\.from-top \{[^}]*\}/m) || [''])[0];
  const bar = (cssCode.match(/^\.ntf-bar \{[^}]*\}/m) || [''])[0];
  const anchor = (rule) => (rule.match(/\btop:\s*([^;]+);/) || [])[1];
  if (!lane) problems.push('styles.css: no «.toast.from-top {» rule at column 0');
  else {
    if (!anchor(lane) || anchor(lane) !== anchor(bar)) problems.push(`styles.css: .toast.from-top rests at «${anchor(lane)}», the reminder bar at «${anchor(bar)}» — one anchor, written twice, must agree`);
    if (!/bottom:\s*auto\s*!important;/.test(lane)) problems.push('styles.css: .toast.from-top no longer declares «bottom: auto !important» — every other toast rule sets bottom, some more specific: the toast would stretch between two edges');
    if (!/transform:\s*translateX\(-50%\) translateY\(-\d+px\);/.test(lane)) problems.push('styles.css: .toast.from-top no longer waits ABOVE its place (translateY(-…)) — it would rise toward the notch instead of coming down');
  }
  if (!/^\.toast\.from-top\.show \{[^}]*translateY\(0\)/m.test(cssCode)) problems.push('styles.css: no «.toast.from-top.show» rule bringing the toast to its place');
  // (b) no bottom rule of that screen's own is back.
  // Rule by rule (a selector list may run over several lines, a rule may sit inside @media): any selector of the
  // list that names that screen positively and ends on the toast, with a declaration that sets the bottom edge.
  for (const m of cssCode.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!/(?:^|[;{\s])(?:bottom|inset|inset-block|inset-block-end)\s*:/.test(m[2])) continue;
    for (const sel of m[1].split(',')) {
      const s1 = sel.replace(/:not\(\[data-view=["']?session-run["']?\]\)/g, '');   // «not on that screen» is not «on that screen»
      if (/\[data-view=["']?session-run["']?\]/.test(s1) && /(?:\.toast|#toast)(?![\w-])[^\s>+~]*\s*$/.test(s1.trim())) problems.push(`styles.css: «${sel.trim().replace(/\s+/g, ' ')}» places a toast by its bottom edge on the guided run — there a toast comes from the top (.toast.from-top)`);
    }
  }
  // (c) showToast decides the lane, once; hideToast leaves it; the top lane is measured.
  if (!/toastLane\(tEl, !!\(opts && opts\.top\) \|\| document\.body\.dataset\.view === 'session-run'\);/.test(ui)) problems.push("js/ui.js: showToast() no longer gives the top lane to a toast raised on the guided run (or asked for with opts.top)");
  const hide = topFn('js/ui.js', 'hideToast');
  if (!hide) problems.push('js/ui.js has no top-level hideToast()');
  else if (/from-top/.test(code(hide))) problems.push('js/ui.js: hideToast() touches the lane — a leaving toast would jump the height of the screen as it fades');
  if (!/function toastUnder\(tEl\) \{/.test(ui) || !/querySelectorAll\('\.ntf-bar'\)/.test(ui)) problems.push('js/ui.js: toastUnder() no longer measures the reminder bar in the top lane');
  if (!/if \(top \|\| !tEl\.classList\.contains\('show'\)\) tEl\.style\.top = top;/.test(ui)) problems.push('js/ui.js: toastUnder() no longer clears a stale top as a toast is raised (a toast at the foot would stretch from the top), or moves a standing toast up under a thumb');
  // (d) the run's last word asks for its lane; a bar that arrives moves a standing toast under it.
  if (!/showToast\(t\('session_saved'\), \{ top: true \}\);/.test(app)) problems.push("js/app.js: the guided run's «session saved» is no longer raised with { top: true } — it is said on the screen the run returns to, at the foot");
  if (!/offerUndo\(t\('session_updated'\), withUndo\(\(\) => commitExercise\(ex\.id\)\), \{ top: true \}\);/.test(app) || !/function offerUndo\(message, result, opts\) \{/.test(app)) problems.push("js/app.js: the Undo of a field typed as the guided run is left is no longer raised with { top: true } (it is raised one task after the blur, on the next screen)");
  const mount = topFn('js/app.js', 'ntfMount');
  if (!mount || !/toastUnder\(\)/.test(code(mount))) problems.push('js/app.js: ntfMount() no longer calls toastUnder() — a reminder arriving over a toast from the top would land on it');
  // (e) a sheet keeps room at its foot only for a toast that is there.
  if (!/body:has\(\.toast\.has-action\.show:not\(\.from-top\)\) \.modal, body:has\(\.toast\.holds-sheet\.show:not\(\.from-top\)\) \.modal \{ padding-bottom:/.test(cssCode)) problems.push('styles.css: a sheet keeps room at its foot for a toast that is at the top (the two :has() selectors lost :not(.from-top))');
  // (f) a banner waits for the run to end: it is not at the foot there, and not moved to the top either.
  const banner = (cssCode.match(/^body\[data-view="session-run"\] \.update-banner \{[^}]*\}/m) || [''])[0];
  if (!/display:\s*none;/.test(banner)) problems.push('styles.css: on the guided run .update-banner is no longer held back (display: none) — at the foot it lies on Prev and Next until it is answered');
  if (/\btop\s*:/.test(banner)) problems.push('styles.css: on the guided run .update-banner is placed at the top — z-index 900 there covers the back arrow, the exercise menu and the reminder bar whole');
  contract("on the guided run nothing of the app's is raised at the foot: a toast's lane on the reminder bar's own anchor with no bottom, entering from above; no bottom rule of that screen's own; the lane given once by showToast() and left alone by hideToast(); the run's last word with its lane; a bar arriving moves a standing toast under it; a sheet keeps no room for a toast that is not at its foot; a banner waits for the run to end", problems);
}

// ---------------------------------------------------------------- 85. every font the repo carries travels with its licence
// 2026-12-06. Five fonts ship in the APK for the home-screen widgets
// (android/app/src/main/res/font/) and two more sit in the test harness
// (scripts/fp/faces/). All seven are under the SIL Open Font License 1.1, whose
// §2 asks that every copy carry the copyright notice and the licence. Until this
// day the five Android fonts carried their notice inside each file but the
// licence text nowhere, in the repo or the APK (found by the review of the
// harness's six faces). The licences now sit in android/app/src/main/assets/
// licenses/ (packaged into the APK as they are; res/font takes font files only).
// What would undo it without a sound: a font added (or swapped for another
// foundry's) with no licence beside it, a licence file cut or edited, the index
// losing a file.
{
  const problems = [];
  const LIC = 'android/app/src/main/assets/licenses';
  // Each font file → the licence text it travels with, and the holder its OWN name table names (nameID 0).
  const FONTS = {
    'android/app/src/main/res/font/vault_sans.ttf': [LIC + '/OFL-IBMPlexSansArabic.txt', 'IBM Corp.'],
    'android/app/src/main/res/font/vault_sans_bold.ttf': [LIC + '/OFL-IBMPlexSansArabic.txt', 'IBM Corp.'],
    'android/app/src/main/res/font/vault_mono_medium.ttf': [LIC + '/OFL-JetBrainsMono.txt', 'The JetBrains Mono Project Authors'],
    'android/app/src/main/res/font/vault_mono_bold.ttf': [LIC + '/OFL-JetBrainsMono.txt', 'The JetBrains Mono Project Authors'],
    'android/app/src/main/res/font/vault_display.ttf': [LIC + '/OFL-Archivo.txt', 'The Archivo Project Authors'],
    'scripts/fp/faces/IBMPlexSansArabic-Medium.ttf': ['scripts/fp/faces/OFL.txt', 'IBM Corp.'],
    'scripts/fp/faces/IBMPlexSansArabic-Bold.ttf': ['scripts/fp/faces/OFL.txt', 'IBM Corp.'],
  };
  // The OFL 1.1 text itself, from its first sentence to its end (line endings aside): one hash for every copy.
  const OFL_START = 'This Font Software is licensed under the SIL Open Font License, Version 1.1.';
  const OFL_BODY = '119ba510e2d0cc85d10869f73e5d4e739789c5569952498787961beb3abbbdf5';
  // (a) every font file the repo carries is in the table: what git tracks (the index, so a staged file
  // counts at the pre-commit hook), and what lies in the two font folders whether tracked or not.
  const FONT_EXT = /\.(?:ttf|otf|woff2?)$/i;
  let carried = [];
  try {
    carried = require('child_process').execFileSync('git', ['ls-files', '-z', '--', ':(icase)*.ttf', ':(icase)*.otf', ':(icase)*.woff', ':(icase)*.woff2'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\0').filter(Boolean);
  } catch (_) {
    problems.push('git ls-files could not list the font files the repo carries — this contract reads the index');
  }
  for (const dir of ['android/app/src/main/res/font', 'scripts/fp/faces']) {
    if (fs.existsSync(path.join(root, dir))) for (const f of fs.readdirSync(path.join(root, dir))) if (FONT_EXT.test(f)) carried.push(dir + '/' + f);
  }
  carried = [...new Set(carried.map((f) => f.replace(/\\/g, '/')))];
  for (const f of carried) if (!FONTS[f]) problems.push(`${f} is a font file with no licence named for it here — add the family's OFL text beside the others and a line to FONTS`);
  for (const f of Object.keys(FONTS)) if (!carried.includes(f)) problems.push(`${f} is listed here but the repo no longer carries it`);
  // (b) each font is the holder's: its own copyright notice (nameID 0) names the holder its licence names.
  const notice = (file) => {
    const b = fs.readFileSync(path.join(root, file));
    const tables = {};
    for (let i = 0, n = b.readUInt16BE(4); i < n; i++) { const o = 12 + i * 16; if (o + 16 > b.length) return null; tables[b.toString('latin1', o, o + 4)] = b.readUInt32BE(o + 8); }
    if (tables.name === undefined) return null;
    const at = tables.name, strings = at + b.readUInt16BE(at + 4);
    for (let i = 0, n = b.readUInt16BE(at + 2); i < n; i++) {
      const r = at + 6 + i * 12;
      if (b.readUInt16BE(r) !== 3 || b.readUInt16BE(r + 6) !== 0) continue;   // Windows platform, nameID 0 (copyright), UTF-16BE
      const str = b.subarray(strings + b.readUInt16BE(r + 10), strings + b.readUInt16BE(r + 10) + b.readUInt16BE(r + 8));
      let s = ''; for (let k = 0; k + 1 < str.length; k += 2) s += String.fromCharCode(str.readUInt16BE(k));
      return s;
    }
    return null;
  };
  for (const [font, [lic, holder]] of Object.entries(FONTS)) {
    if (!exists(font)) continue;
    let own = null;
    try { own = notice(font); } catch (_) { own = null; }
    if (!own || !own.includes(holder)) problems.push(`${font} declares «${own || 'no copyright notice'}», not «${holder}» — another foundry's font needs its own licence here`);
    // (c) the licence text: present, naming the holder before the licence begins, and the whole OFL 1.1 after it.
    if (!exists(lic)) { problems.push(`${lic} is missing — ${font} travels without its licence`); continue; }
    const t = read(lic).split('\r\n').join('\n');
    const at = t.indexOf(OFL_START);
    if (at < 0 || !t.slice(0, at).includes(holder)) problems.push(`${lic} does not open with ${holder}'s copyright notice before the licence`);
    else if (require('crypto').createHash('sha256').update(t.slice(at)).digest('hex') !== OFL_BODY) problems.push(`${lic} is not the whole SIL Open Font License 1.1 from «${OFL_START.slice(0, 40)}…» to its end — the text was cut or edited`);
  }
  // (d) the index names every font the APK bundles, and its licence.
  const readme = exists(LIC + '/README.txt') ? read(LIC + '/README.txt') : '';
  for (const [font, [lic]] of Object.entries(FONTS)) {
    if (!font.startsWith('android/')) continue;
    const name = font.split('/').pop(), licName = lic.split('/').pop();
    if (!readme.split('\n').some((l) => l.includes(name) && l.includes(licName))) problems.push(`${LIC}/README.txt has no line naming ${name} with ${licName}`);
  }
  contract(`every font the repo carries travels with its licence: ${carried.length} font files, each with the SIL Open Font License 1.1 whole and its holder's notice (${new Set(Object.values(FONTS).map((v) => v[0])).size} licence texts; the APK's in ${LIC}/, indexed by README.txt), each font's own notice naming that holder`, problems);
}

// ---------------------------------------------------------------- 86. the Claude connector agrees with the app, the database and its deploy file
// 2026-12-20. backend/mcp/mcp-worker.js (the «fitness-mcp» Worker, backend/docs/MCP-DESIGN.md §4) is a
// third client of the database, beside the app and the console, and it is not in shipped.js: no contract
// above reads it. Everything it assumes is a copy of something another file owns, and each copy drifts
// without a sound: a project or key that is not cloud.js's reads another database; an RPC argument
// PostgREST cannot match by NAME is a 404 the Worker reports as an outage (never as a dead key, by
// design); a code the SQL returns and the Worker does not map reaches Claude as «The request was
// refused.»; an address the app draws that is not the Worker's name and path hands the owner a dead
// link; a deploy file that loses `invocation_logs = false` keeps every request's bearer token in the
// platform's logs. The RPCs are read from the replay of backend/migrations ONLY, as 4, 14, 28 and 30 read
// it: until 36 is applied and moved out of pending/, the RPC clauses are red, and say why.
//   (1) the Worker's SUPABASE_URL / SUPABASE_KEY are cloud.js's, byte for byte, and are what it calls with;
//   (2) every rpc('…', {…}) the Worker makes names a function that survives the replay, with exactly the
//       argument names one overload declares (a name missing or extra is PGRST202 at runtime);
//   (3) anon may EXECUTE each of those overloads, each goes through mcp_auth(), and no client role may
//       EXECUTE mcp_auth. Replayed per role, per overload, in statement order (28 keeps one bit per name
//       and records no grant): a NEW function in public is executable by PUBLIC (Postgres) and by anon and
//       authenticated (Supabase's default privileges) until a revoke; a drop takes its ACL with it;
//   (4) every error code those functions and mcp_auth can return is one the Worker maps (doorAnswer,
//       errorSentence), and every code it maps is one they return;
//   (5) cloud.js CONNECTOR_URL is https://<wrangler name>.<the account's subdomain>.workers.dev/mcp (the
//       subdomain read from foodai.js PROXY_URL, the Gemini Worker's, on the same account_id), and the
//       Worker serves /mcp;
//   (6) backend/mcp/wrangler.toml: main is the file read here; the Gemini Worker's account_id and
//       compatibility_date; workers_dev = true; a rate limit namespace of its own; observability on with
//       invocation_logs = false; no [vars], and no secret-looking key or value;
//   (7) the tools the Worker registers are exactly the rows of the design's tools table;
//   (8) eslint.config.js lints backend/mcp/*.js;
//   (9) one token shape: the Worker's bearer check, mcp_auth's pattern and length, cloud.js's validator;
//       and cloud.js's generator, RUN here, makes keys that shape accepts;
//  (10) THE ONE refused-character class is one set of code points in three places: mcp_enqueue's `refused` constant
//       (from the replay), DB.inbox's BAD_TEXT and the Worker's REFUSED_CHARS, each parsed into ranges and compared
//       as sets; both JS spellings carry the u flag; U+200C and U+200D stay allowed, U+202E, U+200B, U+E0001 and
//       U+E0100 stay refused; and each place applies the class it spells.
{
  const problems = [];
  const MCP = 'backend/mcp/mcp-worker.js', MCP_TOML = 'backend/mcp/wrangler.toml', GEM_TOML = 'backend/worker/wrangler.toml', DESIGN = 'backend/docs/MCP-DESIGN.md';
  const AUTH = 'mcp_auth', PATH = '/mcp';
  // NOT READ, and left open on purpose (the 2026-12-21 defeat round, 36 misses, 24 closed below): the replay parses the
  // spellings this repo writes. A later migration that names a function in double quotes, grants or revokes inside a DO
  // block or an EXECUTE string, uses ALTER FUNCTION … RENAME / SET SCHEMA or DROP ROUTINE, ends its last statement with
  // no semicolon, grants through a role's membership, or renames a parameter through OR REPLACE (Postgres refuses that,
  // 42P13) is not seen here, nor by contracts 4, 14 and 30, which share the replay. An error code is read only where it
  // is written as a plain quoted literal in the three RPC bodies (not in a helper function, a nested dollar string or
  // json_object('error' : …)). Write those the plain way, or extend the replay first.
  const jsCode = (t) => t.replace(/(^|[ \t])\/\*[\s\S]*?\*\//gm, '$1').replace(/(^|[ \t])\/\/.*$/gm, '$1');
  const worker = exists(MCP) ? jsCode(read(MCP)) : '';
  if (!worker) problems.push(`${MCP} is missing or empty — the connector this contract holds is gone`);
  const cloud = jsCode(src['js/cloud.js']);
  const constStr = (text, name) => (text.match(new RegExp('\\bconst\\s+' + name + "\\s*=\\s*'([^'\\n]*)'")) || [])[1];
  const constRe = (text, name) => (text.match(new RegExp('\\bconst\\s+' + name + '\\s*=\\s*\\/(.+)\\/[a-z]*\\s*;')) || [])[1];
  // one function's source, at any indentation (cloud.js's sit inside its IIFE), or '' when it is gone
  const fnSrc = (text, name) => (text.match(new RegExp('^([ \\t]*)(?:async\\s+)?function\\s+' + name + '\\s*\\([^)]*\\)\\s*\\{[\\s\\S]*?^\\1\\}', 'm')) || [''])[0];
  // a list split at its top-level commas (quotes and brackets respected)
  const splitTop = (s) => {
    const out = []; let d = 0, q = '', cur = '';
    for (const ch of s) {
      if (q) { if (ch === q) q = ''; } else if (ch === "'" || ch === '"') q = ch; else if ('([{'.includes(ch)) d++; else if (')]}'.includes(ch)) d--;
      if (ch === ',' && !d && !q) { out.push(cur); cur = ''; } else cur += ch;
    }
    out.push(cur);
    return out.map((x) => x.trim()).filter(Boolean);
  };
  const closeAt = (s, open) => { let d = 0; for (let i = open; i < s.length; i++) { if (s[i] === '(') d++; else if (s[i] === ')' && !--d) return i; } return -1; };

  // (1) one project, one key — and they are what the Worker calls with.
  const appUrl = constStr(cloud, 'SUPABASE_URL'), appKey = constStr(cloud, 'SUPABASE_ANON_KEY');
  const wUrl = constStr(worker, 'SUPABASE_URL'), wKey = constStr(worker, 'SUPABASE_KEY');
  if (!appUrl || !appKey) problems.push("js/cloud.js has no const SUPABASE_URL / SUPABASE_ANON_KEY literal — the connector's project cannot be compared with the app's");
  if (!wUrl) problems.push(`${MCP} has no «const SUPABASE_URL = '…'» — the project it calls cannot be compared with js/cloud.js's`);
  else if (appUrl && wUrl !== appUrl) problems.push(`${MCP} SUPABASE_URL «${wUrl}» vs js/cloud.js SUPABASE_URL «${appUrl}» — the connector would read another project`);
  if (!wKey) problems.push(`${MCP} has no «const SUPABASE_KEY = '…'» — the key it sends cannot be compared with js/cloud.js's`);
  else if (appKey && wKey !== appKey) {
    let at = 0; while (at < wKey.length && wKey[at] === appKey[at]) at++;
    problems.push(`${MCP} SUPABASE_KEY «${wKey}» vs js/cloud.js SUPABASE_ANON_KEY «${appKey}» (they part at character ${at + 1}) — PostgREST refuses another project's key, and every call reads as an outage`);
  }
  const restAt = (worker.match(/\/rest\/v1\//g) || []).length;
  if (restAt !== 1 || !/\bfetch\(\s*SUPABASE_URL\s*\+\s*'\/rest\/v1\/rpc\/'\s*\+\s*\w+\s*,/.test(worker)) problems.push(`${MCP} does not reach Supabase through ONE fetch(SUPABASE_URL + '/rest/v1/rpc/' + name, …) (${restAt} «/rest/v1/» in its code) — the URL compared here may not be the one it calls`);
  // rpc() itself: what it sends is what its call sites pass, to the name they pass, with the publishable key and nothing else.
  const rpcSrc = fnSrc(worker, 'rpc'), workerNoStr = worker.replace(/'(?:[^'\\\n]|\\.)*'/g, "''");
  if (!/^async function rpc\(\s*name\s*,\s*args\s*\)/.test(rpcSrc) || !/\bfetch\(\s*SUPABASE_URL\s*\+\s*'\/rest\/v1\/rpc\/'\s*\+\s*name\s*,/.test(rpcSrc) || !/\bbody:\s*JSON\.stringify\(\s*args\s*\)\s*,/.test(rpcSrc) || /\b(?:name|args)\s*=(?!=)/.test(rpcSrc)) problems.push(`${MCP}: rpc(name, args) no longer posts JSON.stringify(args) to '/rest/v1/rpc/' + name unchanged — the names and arguments compared at its call sites may not be what PostgREST receives`);
  const rpcHeaders = [...rpcSrc.matchAll(/\bheaders:\s*\{([^}]*)\}/g)];
  const headerKeys = rpcHeaders.length === 1 ? rpcHeaders[0][1].split(',').map((p) => p.split(':')[0].trim().replace(/^'|'$/g, '')).filter(Boolean).sort().join(' ') : '';
  if (headerKeys !== 'accept apikey content-type' || /authorization|\.headers\.(?:set|append)\(/i.test(rpcSrc)) problems.push(`${MCP}: rpc() sends the headers «${headerKeys || '?'}», not apikey, content-type and accept alone — an Authorization header would make it call as another role, and this Worker holds no secret`);
  if (/(?<![\w$.])rpc\b(?!\s*\()/.test(workerNoStr)) problems.push(`${MCP} names rpc without calling it (an alias, or rpc handed on) — a call through another name is one no clause here reads`);
  if (!/\bconnectorUrl:\s*\(\)\s*=>\s*CONNECTOR_URL\s*,/.test(cloud)) problems.push('js/cloud.js: Cloud.connectorUrl is not «() => CONNECTOR_URL» — the address the app hands the owner is not the constant compared here');
  if (!/\bapikey:\s*SUPABASE_KEY\b/.test(worker)) problems.push(`${MCP}: the apikey header is not SUPABASE_KEY — the key compared here may not be the one it sends`);
  const projects = (worker.match(/https:\/\/[a-z0-9-]+\.supabase\.co/g) || []).length, publishable = (worker.match(/sb_publishable_/g) || []).length;
  if (projects > 1 || publishable > 1) problems.push(`${MCP} spells a Supabase project ${projects} times and a publishable key ${publishable} times — one constant each, the one compared here`);
  if (/sb_secret_|service_role/.test(worker)) problems.push(`${MCP} names a secret key (sb_secret_ / service_role) — this Worker holds no secret: it calls as anon with the publishable key`);

  // The replay of backend/migrations ONLY (the idiom of 4, 14, 28 and 30), statement by statement: comments
  // blanked and dollar-quoted bodies set aside (offsets kept), so the text of a VERIFY block or of a
  // function body is never read as a statement. fns: name → Map(IN types → overload).
  const sqlScan = (t) => {
    let code = '';
    const bodies = [];
    for (let i = 0; i < t.length;) {
      const two = t.slice(i, i + 2);
      let j;
      if (two === '--') { j = t.indexOf('\n', i); if (j < 0) j = t.length; code += ' '.repeat(j - i); i = j; continue; }
      if (two === '/*') { j = t.indexOf('*/', i + 2); j = j < 0 ? t.length : j + 2; code += t.slice(i, j).replace(/[^\n]/g, ' '); i = j; continue; }
      if (t[i] === "'") { j = i + 1; while (j < t.length && (t[j] !== "'" || t[j + 1] === "'")) j += t[j] === "'" ? 2 : 1; code += t.slice(i, j + 1); i = j + 1; continue; }
      const tag = t[i] === '$' ? (t.slice(i, i + 66).match(/^\$(?:[A-Za-z_]\w*)?\$/) || [])[0] : null;
      if (tag) {
        const end = t.indexOf(tag, i + tag.length);
        j = end < 0 ? t.length : end + tag.length;
        bodies.push({ at: i, text: t.slice(i + tag.length, end < 0 ? t.length : end) });
        code += t.slice(i, j).replace(/[^\n]/g, ' ');
        i = j; continue;
      }
      code += t[i]; i++;
    }
    return { code, bodies };
  };
  const ALIAS = { int: 'integer', int4: 'integer', int8: 'bigint', int2: 'smallint', bool: 'boolean', float8: 'double precision', float4: 'real', varchar: 'character varying', timestamptz: 'timestamp with time zone', timetz: 'time with time zone', decimal: 'numeric' };
  const normType = (ty) => {
    let t = ty.toLowerCase().replace(/^\s*public\./, '').replace(/\([^)]*\)/g, '').replace(/\s*\[\s*\]/g, '[]').replace(/\s+/g, ' ').trim();
    const arr = (t.match(/(?:\[\])+$/) || [''])[0];
    t = t.slice(0, t.length - arr.length).trim();
    return (ALIAS[t] || t) + arr;
  };
  // an argument of a DROP / GRANT / REVOKE: [mode] [name] type; null for an OUT one
  const argType = (a) => {
    let s = a.trim().replace(/^(?:in|inout|variadic)\s+/i, '');
    if (/^out\s/i.test(s)) return null;
    const w = s.split(/\s+/);
    if (w.length > 1 && !/^(?:double|character|char|bit|timestamp|time|interval|national)$/i.test(w[0]) && !/[[(]/.test(w[0])) s = w.slice(1).join(' ');
    return normType(s);
  };
  const fns = {};
  const aclMiss = [], unreadable = [];
  const dir = path.join(root, 'backend/migrations');
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort((a, b) => parseInt(a, 10) - parseInt(b, 10))) {
    const { code, bodies } = sqlScan(fs.readFileSync(path.join(dir, f), 'utf8'));
    const events = [];
    for (const m of code.matchAll(/\bcreate\s+(or\s+replace\s+)?function\s+(?:public\.)?(\w+)\s*\(/gi)) {
      const open = m.index + m[0].length - 1, close = closeAt(code, open), name = m[2].toLowerCase();
      if (close < 0) { unreadable.push([name, `${f}: create function ${name}( has no closing parenthesis this check can find`]); continue; }
      const params = [];
      for (const p of splitTop(code.slice(open + 1, close))) {
        const pm = p.match(/^(?:(in|out|inout|variadic)\s+)?([A-Za-z_]\w*)\s+([\s\S]+?)(?:\s+(?:default\b|=)[\s\S]*)?$/i);
        if (pm && /^out$/i.test(pm[1] || '')) continue;   // an OUT parameter is no argument
        params.push(pm ? { name: pm[2].toLowerCase(), type: normType(pm[3]), dflt: /\s(?:default\b|=)/i.test(p) } : { name: null, type: normType(p.replace(/^(?:in|inout|variadic)\s+/i, '')), dflt: false });
      }
      const body = bodies.find((b) => b.at > close);
      events.push({ at: m.index, kind: 'create', replace: !!m[1], name, key: params.map((p) => p.type).join(', '), params, body: body ? body.text : '' });
    }
    for (const m of code.matchAll(/\bdrop\s+function\s+(?:if\s+exists\s+)?([^;]+?)(?:\s+(?:cascade|restrict))?\s*;/gi)) {
      for (const item of splitTop(m[1])) {
        const im = item.match(/^(?:public\.)?(\w+)\s*(?:\(([\s\S]*)\))?$/);
        if (!im) { unreadable.push([item, `${f}: «drop function ${item.slice(0, 60)}» cannot be read`]); continue; }
        events.push({ at: m.index, kind: 'drop', name: im[1].toLowerCase(), key: im[2] === undefined ? null : splitTop(im[2]).map(argType).filter((x) => x !== null).join(', ') });
      }
    }
    for (const m of code.matchAll(/\b(grant|revoke)\s+([^;]+?)\s+on\s+(?:(?:function|routine)s?\s+([^;]+?)|all\s+(?:functions|routines)\s+in\s+schema\s+([^;]+?))\s+(?:to|from)\s+([^;]+);/gi)) {
      const privs = m[2].toLowerCase();
      if (/grant\s+option\s+for/.test(privs) || !/\b(?:execute|all)\b/.test(privs)) continue;
      const roles = [...m[5].matchAll(/\b(public|anon|authenticated)\b/gi)].map((r) => r[1].toLowerCase());
      if (!roles.length) continue;
      const on = m[1].toLowerCase() === 'grant';
      if (m[4] !== undefined) { if (/\bpublic\b/i.test(m[4])) events.push({ at: m.index, kind: 'acl', name: '*', key: null, roles, on }); continue; }
      for (const item of splitTop(m[3])) {
        const im = item.match(/^(?:public\.)?(\w+)\s*(?:\(([\s\S]*)\))?$/);
        if (!im) { unreadable.push([item, `${f}: «${m[1]} … on function ${item.slice(0, 60)}» cannot be read`]); continue; }
        events.push({ at: m.index, kind: 'acl', name: im[1].toLowerCase(), key: im[2] === undefined ? null : splitTop(im[2]).map(argType).filter((x) => x !== null).join(', '), roles, on });
      }
    }
    events.sort((a, b) => a.at - b.at);
    for (const e of events) {
      if (e.kind === 'acl' && e.name === '*') { for (const ov of Object.values(fns)) for (const o of ov.values()) for (const r of e.roles) { o.acl[r] = e.on; o.aclBy = f; } continue; }
      const ov = fns[e.name] || (fns[e.name] = new Map());
      if (e.kind === 'create') {
        const had = ov.get(e.key);
        if (had && e.replace) Object.assign(had, { params: e.params, body: e.body, file: f });   // OR REPLACE keeps the ACL
        else ov.set(e.key, { key: e.key, params: e.params, body: e.body, file: f, acl: { public: true, anon: true, authenticated: true }, aclBy: f });
      } else if (e.kind === 'drop') {
        if (e.key === null) ov.clear(); else ov.delete(e.key);
      } else {
        const targets = e.key === null ? [...ov.values()] : [ov.get(e.key)].filter(Boolean);
        if (!targets.length) aclMiss.push([e.name, `${f}: ${e.on ? 'grant' : 'revoke'} on ${e.name}(${e.key === null ? '' : e.key}) names no overload that exists at that point of the replay — Postgres refuses the file`]);
        for (const o of targets) for (const r of e.roles) { o.acl[r] = e.on; o.aclBy = f; }
      }
    }
  }
  // Read only to say WHY a function is absent: a pending file is never read as the schema.
  const pendingDef = (name) => (exists('backend/pending') ? fs.readdirSync(path.join(root, 'backend/pending')) : [])
    .filter((p) => p.endsWith('.sql') && new RegExp('\\bcreate\\s+(?:or\\s+replace\\s+)?function\\s+(?:public\\.)?' + name + '\\s*\\(', 'i').test(read('backend/pending/' + p)))
    .map((p) => 'backend/pending/' + p);
  const absent = (name) => { const p = pendingDef(name); return `no file in backend/migrations leaves ${name}() in place` + (p.length ? ` (${p.join(', ')} defines it: not yet applied and moved into migrations/)` : ''); };

  // (2) the RPCs the Worker calls, read at their call sites: a literal name and one object literal.
  const calls = [];
  for (const m of worker.matchAll(/(?<![\w$.])rpc\s*\(/g)) {
    if (/\bfunction\s+$/.test(worker.slice(Math.max(0, m.index - 24), m.index))) continue;   // the definition
    const open = m.index + m[0].length - 1, close = closeAt(worker, open);
    const args = close < 0 ? [] : splitTop(worker.slice(open + 1, close));
    const nm = (args[0] || '').match(/^'(\w+)'$/), obj = (args[1] || '').match(/^\{([\s\S]*)\}$/);
    if (!nm || !obj || args.length !== 2) { problems.push(`${MCP} calls rpc(${(args[0] || '').slice(0, 40)}${args[1] ? ', …' : ''}) in a form this check cannot read — spell the RPC as a literal name and its arguments as one object literal: PostgREST resolves both by NAME`); continue; }
    const names = [];
    for (const a of splitTop(obj[1])) {
      const am = a.match(/^([A-Za-z_]\w*)\s*:(?!:)/);
      if (am) names.push(am[1].toLowerCase());
      else problems.push(`${MCP} passes rpc('${nm[1]}') an argument this check cannot read as «name: value» («${a.slice(0, 40)}») — a shorthand or a spread hides the name PostgREST matches on`);
    }
    const dup = names.filter((n, i) => names.indexOf(n) !== i);
    if (dup.length) problems.push(`${MCP} sends rpc('${nm[1]}') the argument ${[...new Set(dup)].join(', ')} twice`);
    calls.push({ name: nm[1].toLowerCase(), names: [...new Set(names)] });
  }
  if (!calls.length) problems.push(`${MCP} makes no rpc('…', {…}) call this check can see — the RPC clauses have nothing to compare (was rpc() renamed, or the calls moved?)`);
  const sole = (name) => { const ov = fns[name]; return ov && ov.size === 1 ? [...ov.values()][0] : null; };
  const matched = new Map();   // RPC name → the overload its call resolves to
  for (const c of calls) {
    const ov = fns[c.name];
    if (!ov || !ov.size) { problems.push(`${MCP} calls rpc('${c.name}', {${c.names.join(', ')}}), but ${absent(c.name)}`); continue; }
    const fits = [...ov.values()].filter((o) => c.names.every((n) => o.params.some((p) => p.name === n)) && o.params.every((p) => p.dflt || c.names.includes(p.name)));
    const shapes = [...ov.values()].map((o) => `(${o.params.map((p) => p.name + (p.dflt ? ' default' : '')).join(', ')})`).join(' | ');
    if (fits.length === 1) { matched.set(c.name, fits[0]); continue; }
    if (fits.length > 1) { problems.push(`${MCP} calls rpc('${c.name}', {${c.names.join(', ')}}), which ${fits.length} surviving overloads accept ${shapes} — PostgREST cannot choose (PGRST203)`); continue; }
    let detail = '';
    if (ov.size === 1) {
      const o = [...ov.values()][0];
      const miss = o.params.filter((p) => !p.dflt && !c.names.includes(p.name)).map((p) => p.name || '(unnamed)'), extra = c.names.filter((n) => !o.params.some((p) => p.name === n));
      detail = [miss.length ? `it omits ${miss.join(', ')}` : '', extra.length ? `it sends ${extra.join(', ')}, which the SQL does not declare` : ''].filter(Boolean).join('; ');
    }
    problems.push(`${MCP} calls rpc('${c.name}', {${c.names.join(', ')}}), but the replayed SQL declares ${c.name}${shapes}${detail ? ' — ' + detail : ''}: PostgREST matches by argument NAME, so every call is a 404 (PGRST202)`);
  }
  // a statement this replay cannot read counts only when it names a function of this contract's
  const scope = [AUTH, ...calls.map((c) => c.name)];
  for (const [text, msg] of unreadable) if (scope.some((n) => new RegExp('\\b' + n + '\\b', 'i').test(text))) problems.push(msg);

  // (3) the door: anon executes what the Worker calls, each goes through mcp_auth, no client role executes mcp_auth.
  const execBy = (o, role) => o.acl[role] || o.acl.public;
  const AUTH_CALL = new RegExp('\\b(?:public\\.)?' + AUTH + '\\s*\\(');
  const AUTH_OPEN = new RegExp('\\ba\\s*:=\\s*public\\.' + AUTH + "\\(\\s*p_token\\s*\\)\\s*;\\s*if\\s+a\\s*\\?\\s*''\\s*then\\s+return\\s+a\\s*;\\s*end\\s+if\\s*;", 'i');
  for (const [name, o] of matched) {
    if (!execBy(o, 'anon')) problems.push(`${name}(${o.key}): the Worker calls it as anon, but after the replay anon holds no EXECUTE on it (its last grant or revoke: ${o.aclBy}) — every call is refused with 42501, which the Worker reports as an outage`);
    const bodyCode = sqlScan(o.body).code.replace(/'(?:[^']|'')*'/g, "''");   // strings blanked: a mention inside a message is not a call
    const openAt = bodyCode.search(AUTH_OPEN);
    if (AUTH_CALL.test(bodyCode) && (openAt < 0 || !/\bbegin$/i.test(bodyCode.slice(0, openAt).trimEnd()))) problems.push(`${name}(${o.key}) (${o.file}) does not OPEN with «a := public.${AUTH}(p_token); if a ? 'error' then return a; end if;» — a path that answers before the one token check, or a call to another ${AUTH}, answers anyone holding the publishable key`);
    if (!AUTH_CALL.test(bodyCode)) problems.push(`${name}(${o.key}) (${o.file}) never calls ${AUTH}() — a token function that skips the one token check answers anyone holding the publishable key`);
  }
  const auth = fns[AUTH];
  if (!auth || !auth.size) problems.push(`${AUTH}(): ${absent(AUTH)} — the token check cannot be held to «no client role executes it»`);
  else for (const o of auth.values()) for (const role of ['anon', 'authenticated']) if (execBy(o, role)) problems.push(`${AUTH}(${o.key}) is executable by ${role}${o.acl[role] ? '' : ' through PUBLIC'} after the replay (its last grant or revoke: ${o.aclBy}) — the token check must be callable by no client role: revoke all on function public.${AUTH}(…) from public, anon, authenticated`);
  for (const [name, msg] of aclMiss) if (name === AUTH || matched.has(name)) problems.push(msg);

  // (4) the refusals: every code the SQL can return is mapped by the Worker, and back.
  const bodyOf = new Map();
  for (const c of calls) { const o = matched.get(c.name) || sole(c.name); if (o) bodyOf.set(c.name, o.body); }
  if (auth) for (const o of auth.values()) bodyOf.set(auth.size > 1 ? `${AUTH}(${o.key})` : AUTH, o.body);
  const notRead = [...new Set(calls.map((c) => c.name))].filter((n) => !bodyOf.has(n)).concat(auth && auth.size ? [] : [AUTH]);
  const sqlCodes = new Map();   // code → the functions returning it
  const addCode = (c, fn) => (sqlCodes.get(c) || sqlCodes.set(c, new Set()).get(c)).add(fn);
  for (const [fn, body] of bodyOf) {
    const b = sqlScan(body).code;
    for (const m of b.matchAll(/"error"\s*:\s*(?:"([^"]*)"|([^\s,}]*))/g)) { if (m[1] !== undefined) addCode(m[1], fn); else problems.push(`${fn}() returns an error code this check cannot read («"error": ${m[2]}») — spell it as a literal so the Worker's mapping can be held to it`); }
    for (const m of b.matchAll(/'error'\s*,\s*(?:'([^']*)'|([^\s,)]*))/g)) { if (m[1] !== undefined) addCode(m[1], fn); else problems.push(`${fn}() builds an error code this check cannot read (jsonb_build_object('error', ${m[2]}, …)) — spell it as a literal so the Worker's mapping can be held to it`); }
  }
  const door = fnSrc(worker, 'doorAnswer'), sentence = fnSrc(worker, 'errorSentence');
  const doorCodes = [...door.matchAll(/\.code\s*===\s*'([^']+)'/g)].map((m) => m[1]);
  const sentenceCodes = [...sentence.matchAll(/\bcase\s+'([^']+)'\s*:/g)].map((m) => m[1]);
  if (!doorCodes.length) problems.push(`${MCP} has no doorAnswer() comparing r.code with a literal — the codes answered as HTTP statuses (401, 403, 429) cannot be read`);
  if (!sentenceCodes.length) problems.push(`${MCP} has no errorSentence() with a «case '…':» per code — the codes answered with a sentence cannot be read`);
  const wCodes = new Set([...doorCodes, ...sentenceCodes]);
  if (notRead.length) problems.push(`the error codes the SQL can return cannot be collected: ${notRead.map((n) => n + '()').join(', ')} ${notRead.length === 1 ? 'has' : 'have'} no surviving definition in backend/migrations that the Worker's call resolves to — its ${wCodes.size} mapped codes are compared once ${notRead.length === 1 ? 'it is' : 'they are'} in the replay`);
  else {
    if (!sqlCodes.size) problems.push(`${[...bodyOf.keys()].join(', ')} return no error code this check can read — the Worker's ${wCodes.size} mapped codes have nothing to be compared with`);
    for (const [c, by] of sqlCodes) if (!wCodes.has(c)) problems.push(`${[...by].join(', ')} can return {"error": "${c}"}, which ${MCP} does not map (doorAnswer / errorSentence) — Claude would get «The request was refused.»`);
    for (const c of wCodes) if (sqlCodes.size && !sqlCodes.has(c)) problems.push(`${MCP} maps the error code «${c}», which ${[...bodyOf.keys()].join(', ')} never return — the SQL renamed it, or the branch is stale`);
  }

  // (5) the address the app hands the owner is the Worker's name, its account's subdomain, and the path it serves.
  const toml = (file) => {
    const t = { ok: exists(file), tables: [], flat: {}, bad: [] };
    if (!t.ok) return t;
    let cur = { head: '', arr: false, keys: [] };
    t.tables.push(cur);
    for (const raw of read(file).split(/\r?\n/)) {
      let q = '', line = raw;
      for (let i = 0; i < raw.length; i++) { const ch = raw[i]; if (q) { if (ch === q) q = ''; } else if (ch === '"' || ch === "'") q = ch; else if (ch === '#') { line = raw.slice(0, i); break; } }
      line = line.trim();
      if (!line) continue;
      const h = line.match(/^(\[\[?)\s*([\w.-]+)\s*\]\]?$/);
      if (h) { cur = { head: h[2], arr: h[1] === '[[', keys: [] }; t.tables.push(cur); continue; }
      const kv = line.match(/^([\w.-]+)\s*=\s*(.+)$/);
      if (!kv) { t.bad.push(line); continue; }
      const inline = kv[2].match(/^\{(.*)\}$/);
      if (inline) for (const part of inline[1].split(',')) { const p = part.match(/^\s*([\w.-]+)\s*=\s*(.+?)\s*$/); if (p) cur.keys.push([kv[1] + '.' + p[1], p[2]]); else if (part.trim()) t.bad.push(line); }
      else cur.keys.push([kv[1], kv[2]]);
    }
    const unq = (v) => v.replace(/^"([^"]*)"$|^'([^']*)'$/, '$1$2');
    for (const tb of t.tables) { tb.keys = tb.keys.map(([k, v]) => [k, unq(v)]); if (!tb.arr) for (const [k, v] of tb.keys) t.flat[(tb.head ? tb.head + '.' : '') + k] = v; }
    return t;
  };
  const mt = toml(MCP_TOML), gt = toml(GEM_TOML), mf = mt.flat, gf = gt.flat;
  const conn = constStr(cloud, 'CONNECTOR_URL');
  const cm = conn && conn.match(/^https:\/\/([a-z0-9-]+)\.([a-z0-9-]+)\.workers\.dev(\/[^?#\s]*)?$/);
  if (!conn) problems.push("js/cloud.js has no «const CONNECTOR_URL = '…'» — the address the app hands the owner cannot be compared with the Worker");
  else if (!cm) problems.push(`js/cloud.js CONNECTOR_URL «${conn}» is not https://<name>.<subdomain>.workers.dev${PATH}`);
  else {
    if (!mf.name) problems.push(`${MCP_TOML} has no name — CONNECTOR_URL's Worker «${cm[1]}» cannot be compared with it`);
    else if (cm[1] !== mf.name) problems.push(`js/cloud.js CONNECTOR_URL is served by a Worker named «${cm[1]}», but ${MCP_TOML} deploys «${mf.name}» — the app would hand the owner a dead address`);
    if ((cm[3] || '') !== PATH) problems.push(`js/cloud.js CONNECTOR_URL's path is «${cm[3] || '(none)'}», not ${PATH} — the Worker answers 404 on any other path`);
    const proxy = constStr(jsCode(src['js/foodai.js']), 'PROXY_URL') || '';
    const pm = proxy.match(/^https:\/\/([a-z0-9-]+)\.([a-z0-9-]+)\.workers\.dev\/?$/);
    if (!pm || !gf.name || pm[1] !== gf.name) problems.push(`the account's workers.dev subdomain cannot be read: js/foodai.js PROXY_URL «${proxy}» is not https://<${GEM_TOML} name «${gf.name}»>.<subdomain>.workers.dev — CONNECTOR_URL's subdomain «${cm[2]}» has nothing to be compared with`);
    else if (cm[2] !== pm[2]) problems.push(`js/cloud.js CONNECTOR_URL is on the subdomain «${cm[2]}», the Gemini Worker (js/foodai.js PROXY_URL, the same account_id) on «${pm[2]}» — one account has one workers.dev subdomain`);
  }
  const served = [...worker.matchAll(/\bpathname\s*!==\s*'([^']*)'/g)].map((m) => m[1]);
  if (served.length !== 1) problems.push(`${MCP} compares url.pathname with ${served.length} literals (url.pathname !== '…') — the one path it serves cannot be read`);
  else if (served[0] !== PATH) problems.push(`${MCP} serves «${served[0]}», but js/cloud.js CONNECTOR_URL and the design say ${PATH}`);

  // (6) the deploy file.
  if (!mt.ok) problems.push(`${MCP_TOML} is missing`);
  if (!gt.ok) problems.push(`${GEM_TOML} is missing — the account and the date the two Workers share cannot be compared`);
  for (const l of mt.bad) problems.push(`${MCP_TOML}: a line this check cannot read («${l.slice(0, 60)}») — each line a [table], a [[table]] or key = value`);
  if (mt.ok && mf.main !== path.basename(MCP)) problems.push(`${MCP_TOML} main = «${mf.main}», not «${path.basename(MCP)}» — it would deploy a file none of these clauses read`);
  for (const k of ['account_id', 'compatibility_date']) {
    if (!mf[k] || !gf[k]) problems.push(`${!mf[k] ? MCP_TOML : GEM_TOML} has no top-level ${k} — the two Workers' ${k} cannot be compared`);
    else if (mf[k] !== gf[k]) problems.push(`${MCP_TOML} ${k} = «${mf[k]}» vs ${GEM_TOML} ${k} = «${gf[k]}» — ${k === 'account_id' ? 'the connector would deploy to another account, and another workers.dev subdomain than CONNECTOR_URL names' : 'one runtime for the two Workers, the date the Gemini Worker was read back on'}`);
  }
  if (mf.preview_urls !== 'false') problems.push(`${MCP_TOML} preview_urls = «${mf.preview_urls}», not false — with workers_dev on, wrangler leaves every uploaded version reachable at its own public address, so a Worker-side fix stays undone in the old versions`);
  if (mf.workers_dev !== 'true') problems.push(`${MCP_TOML} workers_dev = «${mf.workers_dev}», not true — the workers.dev address CONNECTOR_URL names would go offline`);
  const limiters = (t) => t.tables.filter((tb) => tb.arr && ((tb.head === 'unsafe.bindings' && tb.keys.some(([k, v]) => k === 'type' && v === 'ratelimit')) || tb.head === 'ratelimits'))
    .map((tb) => (tb.keys.find(([k]) => k === 'namespace_id') || [])[1]).filter(Boolean);
  const mNs = limiters(mt), gNs = limiters(gt);
  if (!mNs.length) problems.push(`${MCP_TOML} declares no rate limit binding with a namespace_id (a [[unsafe.bindings]] of type "ratelimit") — the per-IP gate is gone, and it fails open`);
  if (!gNs.length) problems.push(`${GEM_TOML} declares no rate limit namespace_id — the connector's cannot be held apart from it`);
  for (const ns of mNs.filter((n) => gNs.includes(n))) problems.push(`${MCP_TOML} rate limit namespace_id «${ns}» is the Gemini Worker's (${GEM_TOML}) — the two Workers would spend one counter per IP`);
  if (mf['observability.enabled'] !== 'true') problems.push(`${MCP_TOML}: [observability] enabled = «${mf['observability.enabled']}», not true — wrangler turns the Worker's own logs OFF on a deploy whose config omits it`);
  if (mf['observability.logs.invocation_logs'] !== 'false') problems.push(`${MCP_TOML}: [observability.logs] invocation_logs = «${mf['observability.logs.invocation_logs']}», not false — the platform's per-request logs would keep every request's Authorization header: the connector token`);
  const HEADS = ['', 'unsafe.bindings', 'ratelimits', 'observability', 'observability.logs'];
  for (const h of [...new Set(mt.tables.map((tb) => tb.head || ''))]) if (!HEADS.includes(h)) problems.push(`${MCP_TOML} has a [${h}] table — this contract reads the top level, ${HEADS.filter(Boolean).map((x) => '[' + x + ']').join(', ')} and nothing else: an environment, a secret store or another binding is deploy configuration no clause here holds`);
  const envRead = (fnSrc(worker, 'ipFlooding').match(/\benv\s*&&\s*env\.(\w+)/) || [])[1];
  const bound = mt.tables.filter((tb) => tb.arr && (tb.head === 'unsafe.bindings' || tb.head === 'ratelimits')).map((tb) => (tb.keys.find(([k]) => k === 'name') || [])[1]);
  if (mt.ok && (!envRead || !bound.includes(envRead))) problems.push(`${MCP_TOML} binds the rate limiter as «${bound.join(', ') || '?'}» while ${MCP} reads env.${envRead || '?'} — a binding under another name is not there for the Worker, and the per-IP gate fails open`);
  const SECRET_NAME = /(?:^|[_-])(?:key|secret|token|password|passwd|pwd|credentials?)s?$/i;
  const SECRET_VALUE = /\b(?:sb_secret_\w+|eyJ[\w-]{10,}\.[\w-]+|fit_[\w-]{20,}|sk[-_][A-Za-z0-9]{16,})/;
  for (const tb of mt.tables) {
    if (/(?:^|\.)vars$/.test(tb.head)) problems.push(`${MCP_TOML} has a [${tb.head}] table — this Worker holds no variable and no secret, and a [vars] value is committed in plain text`);
    for (const [k, v] of tb.keys) {
      const full = (tb.head ? tb.head + '.' : '') + k;
      if (/(?:^|\.)vars\./.test(full) && !/(?:^|\.)vars$/.test(tb.head)) problems.push(`${MCP_TOML} sets ${full} — vars on this Worker are committed in plain text, and it needs none`);
      if (SECRET_NAME.test(k.split('.').pop())) problems.push(`${MCP_TOML} assigns ${full} — a secret-looking name in a committed deploy file; this Worker holds no secret`);
      else if (SECRET_VALUE.test(v)) problems.push(`${MCP_TOML} ${full} holds a secret-looking value — this Worker holds no secret, and this file is committed`);
    }
  }

  // (7) the tools the Worker registers are the design's.
  const toolsSrc = (worker.match(/^const TOOLS\s*=\s*\[[\s\S]*?^\];/m) || [''])[0];
  const wTools = [...toolsSrc.matchAll(/\bname:\s*'([^']*)'/g)].map((m) => m[1]);
  const toolCount = (toolsSrc.match(/\bannotations:/g) || []).length;
  if (!toolsSrc) problems.push(`${MCP} has no «const TOOLS = [ … ];» at column 0 — the tools it registers cannot be read`);
  else if (!wTools.length || wTools.length !== toolCount) problems.push(`${MCP}: TOOLS holds ${toolCount} tools (by their annotations) and ${wTools.length} literal names — a tool whose name this check cannot read`);
  if ((worker.match(/\bTOOLS\s*=(?!=)/g) || []).length !== 1 || /\bTOOLS\s*\.\s*(?:push|unshift|splice|pop|shift|sort|reverse|fill|copyWithin|length\s*=)/.test(worker)) problems.push(`${MCP} changes TOOLS after its literal (a push, a splice or a second assignment) — a tool this check never read would be served`);
  if (!/\bTOOLS\.filter\(\s*\(t\)\s*=>\s*!t\.record\s*\|\|\s*scope\s*===\s*'full'\s*\)/.test(worker)) problems.push(`${MCP}: tools/list is not «TOOLS.filter((t) => !t.record || scope === 'full')» — a narrower filter hides a designed tool from Claude, a wider one shows a record tool to a read-only link`);
  if (!/\bnew Map\(\s*TOOLS\.map\(/.test(worker) || !/\bTOOLS\.filter\(/.test(worker)) problems.push(`${MCP}: tools/list and tools/call are not built from TOOLS (TOOLS.filter, new Map(TOOLS.map(…))) — the names read here may not be the tools it serves`);
  const dupTools = wTools.filter((n, i) => wTools.indexOf(n) !== i);
  if (dupTools.length) problems.push(`${MCP} registers ${[...new Set(dupTools)].join(', ')} twice — tools/call finds only one of them`);
  const design = exists(DESIGN) ? read(DESIGN) : '';
  const sec4 = ((design.match(/^## 4\.[^\n]*\n([\s\S]*?)(?=^## 5\.)/m) || [])[1] || '').split(/\r?\n/);
  const head = sec4.findIndex((l) => /^\|\s*Tool\s*\|/.test(l));
  const designTools = [];
  if (head >= 0) {
    for (let i = head + 1; i < sec4.length && sec4[i].startsWith('|'); i++) {
      const row = sec4[i].match(/^\|\s*`([a-z][a-z0-9_]*)`\s*\|/);
      if (row) designTools.push(row[1]);
      else if (!/^\|[\s:|-]+$/.test(sec4[i].trim())) problems.push(`${DESIGN} §4: a row of the tools table this check cannot read («${sec4[i].slice(0, 60)}»)`);
    }
  }
  if (!designTools.length) problems.push(`${DESIGN} §4 has no tools table this check can read (a «| Tool | …» header, one backticked name per row) — the Worker's tools have nothing to be compared with`);
  else {
    const missingTools = designTools.filter((n) => !wTools.includes(n)), extraTools = [...new Set(wTools)].filter((n) => !designTools.includes(n));
    if (missingTools.length) problems.push(`${DESIGN} §4 lists ${missingTools.join(', ')}, which ${MCP} does not register`);
    if (extraTools.length) problems.push(`${MCP} registers ${extraTools.join(', ')}, which ${DESIGN} §4 does not list — tool names are never renamed or removed (§4): the two are one list`);
  }

  // (8) the linter reads the Worker.
  const cfg = jsCode(read('eslint.config.js'));   // comments blanked: a commented-out glob covers nothing
  const globRe = (g) => new RegExp('^' + (g.endsWith('/') ? g + '**' : g).split(/(\*\*\/|\*\*|\*|\?)/).map((p) => (p === '**/' ? '(?:.*/)?' : p === '**' ? '.*' : p === '*' ? '[^/]*' : p === '?' ? '[^/]' : p.replace(/[.+^${}()|[\]\\]/g, '\\$&'))).join('') + '$');
  const globs = (key) => [...cfg.matchAll(new RegExp('\\b' + key + ':\\s*\\[([^\\]]*)\\]', 'g'))].flatMap((m) => [...m[1].matchAll(/'([^']+)'|"([^"]+)"/g)].map((x) => x[1] || x[2]));
  const mcpJs = exists('backend/mcp') ? fs.readdirSync(path.join(root, 'backend/mcp')).filter((f) => f.endsWith('.js')).map((f) => 'backend/mcp/' + f) : [];
  if (!mcpJs.length) problems.push('backend/mcp holds no .js file for the linter to read');
  for (const f of mcpJs) {
    if (!globs('files').some((g) => globRe(g).test(f))) problems.push(`eslint.config.js: no «files» glob covers ${f} — the connector would not be linted with the Gemini Worker's rules (no-undef first)`);
    const ig = globs('ignores').find((g) => globRe(g).test(f));
    if (ig) problems.push(`eslint.config.js ignores ${f} (through «${ig}») — the connector would not be linted at all`);
  }

  // (9) one token shape in three places, and the generator's keys pass it.
  const wTok = constRe(worker, 'TOKEN_RE'), cTok = constRe(cloud, 'CONNECTOR_TOKEN_RE');
  const authBodies = auth && auth.size ? [...auth.values()].map((o) => sqlScan(o.body).code) : [];
  const sqlTok = authBodies.map((b) => (b.match(/\bp_token\s*!~\s*'([^']*)'/) || [])[1]).find(Boolean);
  const sqlLen = authBodies.map((b) => (b.match(/\b(?:char_|octet_)?length\(\s*p_token\s*\)\s*(?:<>|!=)\s*(\d+)/) || [])[1]).find(Boolean);
  if (auth && auth.size > 1) problems.push(`${AUTH}() has ${auth.size} overloads after the replay (${[...auth.keys()].join(' | ')}) — one token check, or an RPC can call the one that checks nothing`);
  if (authBodies.length && !sqlLen) problems.push(`${AUTH}() compares the token's length in a form this check cannot read («length(p_token) <> N») — the length it refuses cannot be compared with the shape`);
  const tokTests = authBodies.reduce((n, b) => n + (b.match(/\bp_token\s*(?:!?~\*?|(?:not\s+)?(?:i?like|similar\s+to)\b)/gi) || []).length, 0);
  if (authBodies.length && tokTests !== 1) problems.push(`${AUTH}() tests p_token against ${tokTests} patterns — exactly one (p_token !~ '<the shape>'), or a second one refuses keys the app makes`);
  if (!wTok) problems.push(`${MCP} has no «const TOKEN_RE = /…/;» — its bearer check cannot be compared`);
  else if (!/\bTOKEN_RE\.test\(/.test(fnSrc(worker, 'bearer'))) problems.push(`${MCP}: bearer() does not test the token with TOKEN_RE — the shape compared here may not be the one it checks`);
  if (!cTok) problems.push('js/cloud.js has no «const CONNECTOR_TOKEN_RE = /…/;» — the app\'s validator cannot be compared');
  if (!authBodies.length) problems.push(`the SQL's token pattern cannot be compared: ${AUTH}() is not in the replay of backend/migrations`);
  else if (!sqlTok) problems.push(`${AUTH}() tests no «p_token !~ '…'» pattern this check can read — the SQL's token shape cannot be compared`);
  // The reference is the pattern most of the three share (on a tie, the database's): the odd one is named.
  const SQL_SIDE = `${AUTH}()'s pattern`;
  const tally = new Map();
  for (const [n, s] of [[`${MCP} TOKEN_RE`, wTok], [SQL_SIDE, sqlTok], ['js/cloud.js CONNECTOR_TOKEN_RE', cTok]]) if (s) (tally.get(s) || tally.set(s, []).get(s)).push(n);
  const ranked = [...tally].sort((a, b) => b[1].length - a[1].length || (b[1].includes(SQL_SIDE) ? 1 : 0) - (a[1].includes(SQL_SIDE) ? 1 : 0));
  for (const [s, ns] of ranked.slice(1)) problems.push(`${ns.join(' and ')} /${s}/ vs ${ranked[0][1].join(' and ')} /${ranked[0][0]}/ — one token, three checks: a key one accepts and another refuses is a dead link that looks alive`);
  const tok = ranked.length ? ranked[0][0] : null;
  const tm = tok && tok.match(/^\^([A-Za-z0-9_]*)\[([^\]]+)\]\{(\d+)\}\$$/);
  if (tok && !tm) problems.push(`the token pattern /${tok}/ is not ^<prefix>[<class>]{<n>}$ — its length cannot be compared with mcp_auth's, nor its shape with the generator`);
  let keysRun = 0;
  if (tm) {
    const want = tm[1].length + Number(tm[3]);
    if (sqlLen && Number(sqlLen) !== want) problems.push(`${AUTH}() refuses a token whose length is not ${sqlLen}, but /${tok}/ accepts ${want} characters`);
    const mk = fnSrc(cloud, 'connectorNewKey'), enc = fnSrc(cloud, 'connectorBase64url'), alphabet = constStr(cloud, 'B64URL');
    const gm = mk.match(/\bconst\s+(\w+)\s*=\s*new Uint8Array\((\d+)\);[\s\S]*?\bkey\s*=\s*'([^']*)'\s*\+\s*connectorBase64url\(\s*\1\s*\)/);
    if (!gm || !enc || !alphabet) problems.push("js/cloud.js: the key generator cannot be read (connectorNewKey: const raw = new Uint8Array(N) … key = '<prefix>' + connectorBase64url(raw), and const B64URL) — what makes the key cannot be compared with what checks it");
    else {
      if ((mk.match(/\bkey\s*=(?!=)/g) || []).length !== 2) problems.push('js/cloud.js: connectorNewKey() assigns key again after it is made — what is handed to the owner is not what the generator made and checked');
      if (!/\bCONNECTOR_TOKEN_RE\.test\(\s*key\s*\)/.test(mk)) problems.push('js/cloud.js: connectorNewKey() no longer checks the key it made with CONNECTOR_TOKEN_RE');
      // Run it: 64 keys whose first character is each symbol of the alphabet in turn, every one through the shared pattern.
      let bad = null, len = 0;
      try {
        const encode = new Function('B64URL', enc + '\nreturn connectorBase64url;')(alphabet);
        const re = new RegExp(tok), n = Number(gm[2]);
        for (let s = 0; s < 64 && !bad; s++) {
          const b = new Uint8Array(n);
          for (let i = 0; i < n; i++) b[i] = i ? (i * 37 + s * 101) & 255 : s << 2;
          const k = gm[3] + encode(b);
          len = k.length; keysRun++;
          if (!re.test(k)) bad = k;
        }
      } catch (e) { problems.push(`js/cloud.js connectorBase64url() could not be run here (${e && e.name}) — the keys it makes cannot be held to the shared pattern`); }
      if (bad) problems.push(`js/cloud.js makes keys like «${bad.slice(0, 12)}…» (${len} characters: '${gm[3]}' + ${gm[2]} random bytes in B64URL) that /${tok}/ refuses — every new key would be refused by the Worker and by ${AUTH}()`);
    }
  }

  // (10) THE ONE refused-character class, one set of code points in three places. Each spelling is parsed into
  // code-point ranges in its own dialect (SQL: \uXXXX and \UXXXXXXXX; JS under u: \uXXXX and \u{X…}; a-b ranges);
  // anything else (a literal character, \p{…}, \x, a leading ^, a stray -, a backwards range) is refused as
  // unreadable, never guessed at. Merged, then compared as SETS: the place that differs from the others is named
  // with the ranges it adds or lacks. The two JS spellings are also asked of the engine at every edge, so this
  // reading of them is itself checked.
  const ENQ = 'mcp_enqueue';
  const cpTxt = (n) => 'U+' + n.toString(16).toUpperCase().padStart(4, '0');
  const rangesTxt = (rs) => rs.map(([a, b]) => (a === b ? cpTxt(a) : cpTxt(a) + '-' + cpTxt(b))).join(', ');
  const inRanges = (rs, n) => rs.some(([a, b]) => n >= a && n <= b);
  const mergeRanges = (rs) => {
    const out = [];
    for (const [a, b] of rs.slice().sort((x, y) => x[0] - y[0] || x[1] - y[1])) { const last = out[out.length - 1]; if (last && a <= last[1] + 1) last[1] = Math.max(last[1], b); else out.push([a, b]); }
    return out;
  };
  const minusRanges = (A, B) => {
    const out = [];
    for (const [a0, b] of A) {
      let a = a0;
      for (const [c, d] of B) { if (d < a || c > b) continue; if (c > a) out.push([a, c - 1]); a = d + 1; if (a > b) break; }
      if (a <= b) out.push([a, b]);
    }
    return out;
  };
  const parseClass = (cls, dialect) => {
    const esc = dialect === 'sql' ? /^\\(?:u([0-9A-Fa-f]{4})|U([0-9A-Fa-f]{8}))/ : /^\\u(?:([0-9A-Fa-f]{4})|\{([0-9A-Fa-f]{1,6})\})/;
    const spelled = dialect === 'sql' ? '\\uXXXX or \\UXXXXXXXX' : '\\uXXXX or \\u{X…}';
    const ranges = [];
    let i = 0;
    const point = () => {
      const m = cls.slice(i).match(esc);
      if (!m) return null;
      const n = parseInt(m[1] || m[2], 16);
      if (n > 0x10FFFF || (n >= 0xD800 && n <= 0xDFFF)) return null;   // past Unicode, or half a surrogate pair
      i += m[0].length;
      return n;
    };
    while (i < cls.length) {
      const from = i, lo = point();
      if (lo === null) return { err: `«${cls.slice(from, from + 12)}» at character ${from + 1} is not a ${spelled} escape of one code point` };
      let hi = lo;
      if (cls[i] === '-') {
        const at = ++i;
        hi = point();
        if (hi === null) return { err: `the range opened at character ${from + 1} has no ${spelled} escape after its «-» («${cls.slice(at, at + 12)}»)` };
        if (hi < lo) return { err: `the range ${cpTxt(lo)}-${cpTxt(hi)} runs backwards` };
      }
      ranges.push([lo, hi]);
    }
    return ranges.length ? { ranges: mergeRanges(ranges) } : { err: 'the class is empty' };
  };
  const classes = [];   // [place, ranges, is the database's]
  const takeClass = (place, cls, dialect) => {
    const r = parseClass(cls, dialect);
    if (r.err) { problems.push(`${place}: ${r.err} — this check refuses what it cannot read rather than guess: spell every member as an escape`); return null; }
    classes.push([place, r.ranges, dialect === 'sql']);
    return r.ranges;
  };
  const engineAgrees = (place, cls, flags, ranges) => {
    let re;
    try { re = new RegExp('[' + cls + ']', flags.replace(/g/g, '')); } catch (e) { problems.push(`${place} does not compile as a JS class (${String(e && e.message).slice(0, 80)})`); return; }
    const probe = new Set([0x200B, 0x200C, 0x200D, 0x202E, 0xE0001, 0xE0100]);
    for (const [a, b] of ranges) for (const n of [a - 1, a, b, b + 1]) if (n >= 0 && n <= 0x10FFFF && (n < 0xD800 || n > 0xDFFF)) probe.add(n);
    const off = [...probe].filter((n) => re.test(String.fromCodePoint(n)) !== inRanges(ranges, n)).sort((x, y) => x - y);
    if (off.length) problems.push(`${place}: this check's reading of the class and the JS engine part at ${off.slice(0, 4).map(cpTxt).join(', ')} — the comparison cannot be trusted until the class is spelled plainly`);
  };
  // the database's: mcp_enqueue's constant, read from the replay of backend/migrations like every SQL clause above
  const enq = matched.get(ENQ) || sole(ENQ);
  if (!fns[ENQ] || !fns[ENQ].size) problems.push(`the SQL's refused-character class cannot be compared: ${absent(ENQ)}`);
  else if (!enq) problems.push(`the SQL's refused-character class cannot be compared: ${ENQ}() has ${fns[ENQ].size} overloads in the replay and the Worker's call resolves to none of them`);
  else {
    const code = sqlScan(enq.body).code;
    const defs = [...code.matchAll(/\brefused\s+constant\s+text\s*:=\s*'\[([^'\]\n]*)\]'\s*;/gi)];
    const declared = (code.match(/\brefused\s+(?:constant\s+)?text\b/gi) || []).length;
    if (declared > 1) problems.push(`${ENQ}() (${enq.file}) declares «refused» ${declared} times — an inner declaration shadows the class compared here`);
    for (const m of code.matchAll(/(!?~\*?)\s*'((?:[^']|'')*)'/g)) if (/\\[uUx]|[^\x00-\x7F]/.test(m[2])) problems.push(`${ENQ}() (${enq.file}) matches a text with «${m[1]} '${m[2].slice(0, 40)}'», a second pattern that names code points — the one refused-character class is the constant «refused»`);
    if (defs.length !== 1) problems.push(`${ENQ}() (${enq.file}) declares ${defs.length} «refused constant text := '[…]';» this check can read — the database's class cannot be compared (one constant, a plain quoted string, the whole class inside one pair of brackets)`);
    else {
      if (!/(?<![!~])~\s*refused\b/.test(code)) problems.push(`${ENQ}() (${enq.file}) never tests a text with «~ refused» — the class compared here may not be the one it applies`);
      takeClass(`${ENQ}()'s refused (${enq.file})`, defs[0][1], 'sql');
    }
  }
  // the app's: DB.inbox.BAD_TEXT
  const STORE_CLASS = 'js/storage.js DB.inbox BAD_TEXT';
  const storeCode = jsCode(src['js/storage.js']);
  const bt = [...storeCode.matchAll(/\bBAD_TEXT\s*:\s*\/\[([^\]\n]*)\]\/([a-z]*)\s*[,}]/g)];
  if (bt.length !== 1) problems.push(`js/storage.js spells «BAD_TEXT: /[…]/flags,» ${bt.length} times — DB.inbox's class cannot be read (one literal, the whole class inside one pair of brackets)`);
  else {
    const [, cls, flags] = bt[0];
    if (!flags.includes('u')) problems.push(`${STORE_CLASS} /[…]/${flags} has no u flag — without it \\u{E0000} is not one code point, and the astral ranges are not what they spell`);
    if (flags.includes('g')) problems.push(`${STORE_CLASS} /[…]/${flags} carries the g flag — .test() with g keeps lastIndex, and the next call on another name starts in the middle`);
    if (!/\bthis\.BAD_TEXT\.test\(/.test(storeCode)) problems.push('js/storage.js never tests a name with this.BAD_TEXT.test(…) — the class compared here may not be the one DB.inbox applies');
    const rs = takeClass(STORE_CLASS, cls, 'js');
    if (rs && flags.includes('u')) engineAgrees(STORE_CLASS, cls, flags, rs);
  }
  // the Worker's: REFUSED_CHARS (and REFUSED_ONE, only ever derived from it)
  const WORKER_CLASS = `${MCP} REFUSED_CHARS`;
  const rc = [...worker.matchAll(/\bconst\s+REFUSED_CHARS\s*=\s*\/\[([^\]\n]*)\]\/([a-z]*)\s*;/g)];
  const rcSet = (worker.match(/\bREFUSED_CHARS\s*=(?!=)/g) || []).length;
  if (rcSet > 1) problems.push(`${MCP} assigns REFUSED_CHARS ${rcSet} times — a second one (a local of the same name) is the class its functions apply, not the one compared here`);
  if (rc.length !== 1) problems.push(`${MCP} spells «const REFUSED_CHARS = /[…]/flags;» ${rc.length} times — the Worker's class cannot be read (one literal, the whole class inside one pair of brackets)`);
  else {
    const [, cls, flags] = rc[0];
    if (!flags.includes('u')) problems.push(`${WORKER_CLASS} /[…]/${flags} has no u flag — without it \\u{E0000} is not one code point, and the astral ranges are not what they spell`);
    if (!flags.includes('g')) problems.push(`${WORKER_CLASS} /[…]/${flags} has no g flag — .replace() would take out the first refused character only`);
    if (!/\.replace\(\s*REFUSED_CHARS\s*,\s*''\s*\)/.test(worker)) problems.push(`${MCP} never cleans a string with .replace(REFUSED_CHARS, '') — the class compared here may not be the one it applies`);
    if (/\bREFUSED_ONE\b/.test(worker)) {
      const oneDef = [...worker.matchAll(/\bconst\s+REFUSED_ONE\s*=\s*([^;\n]+);/g)];
      const om = oneDef.length === 1 && oneDef[0][1].trim().match(/^new RegExp\(\s*REFUSED_CHARS\.source\s*,\s*'([a-z]*)'\s*\)$/);
      if (!om) problems.push(`${MCP}: REFUSED_ONE is not «const REFUSED_ONE = new RegExp(REFUSED_CHARS.source, 'u');» — a second spelling of the class, which this check does not compare`);
      else if (!om[1].includes('u') || om[1].includes('g')) problems.push(`${MCP}: REFUSED_ONE takes the flags '${om[1]}' — it needs u (code points) and no g (.test() with g keeps lastIndex)`);
    }
    const rs = takeClass(WORKER_CLASS, cls, 'js');
    if (rs && flags.includes('u')) engineAgrees(WORKER_CLASS, cls, flags, rs);
  }
  // what the class must keep, in every place it is spelled
  const MUST_ALLOW = [[0x200C, 'ZERO WIDTH NON-JOINER'], [0x200D, 'ZERO WIDTH JOINER'], [0xFE0E, 'VARIATION SELECTOR-15'], [0xFE0F, 'VARIATION SELECTOR-16']];
  const MUST_REFUSE = [[0x000A, 'LINE FEED'], [0x202A, 'LEFT-TO-RIGHT EMBEDDING'], [0x202E, 'RIGHT-TO-LEFT OVERRIDE'], [0x2066, 'LEFT-TO-RIGHT ISOLATE'], [0x200B, 'ZERO WIDTH SPACE'], [0xE0001, 'LANGUAGE TAG'], [0xE0100, 'VARIATION SELECTOR-17']];
  for (const [place, rs] of classes) {
    for (const [n, nm] of MUST_ALLOW) if (inRanges(rs, n)) problems.push(`${place} refuses ${cpTxt(n)} ${nm} — Arabic script and emoji need it: the class must leave the two joiners and the two emoji selectors alone`);
    for (const [n, nm] of MUST_REFUSE) if (!inRanges(rs, n)) problems.push(`${place} lets ${cpTxt(n)} ${nm} through — the class exists to refuse it`);
  }
  // one set: the reference is the set most places share (on a tie, the database's); every other is named with its difference
  const byShape = new Map();
  for (const [place, rs, isSql] of classes) {
    const k = rangesTxt(rs), g = byShape.get(k) || byShape.set(k, { rs, places: [], sql: false }).get(k);
    g.places.push(place); if (isSql) g.sql = true;
  }
  const shapes = [...byShape.values()].sort((a, b) => b.places.length - a.places.length || (b.sql ? 1 : 0) - (a.sql ? 1 : 0));
  for (const s of shapes.slice(1)) {
    const ref = shapes[0], more = minusRanges(s.rs, ref.rs), less = minusRanges(ref.rs, s.rs), verb = (v) => (s.places.length === 1 ? v + 's' : v);
    problems.push(`${s.places.join(' and ')} ${[more.length ? `${verb('refuse')} ${rangesTxt(more)}` : '', less.length ? `${verb('let')} ${rangesTxt(less)} through` : ''].filter(Boolean).join(' and ')}, unlike ${ref.places.join(' and ')} — one class in three places: a name one of them accepts and another refuses is queued and then turned away`);
  }

  contract(`the Claude connector agrees with the app, the database and its deploy file: cloud.js's project and key; ${calls.length} RPC call(s) matching by NAME an overload that survives the replay of backend/migrations (${matched.size} found), each anon-executable and behind ${AUTH}(), which no client role executes; ${sqlCodes.size} SQL error codes and ${wCodes.size} mapped by the Worker, compared both ways; CONNECTOR_URL on the Worker's name, its account's subdomain and ${PATH}; the deploy file's account, date, own limiter, logs on, invocation logs off and no secret; ${wTools.length} tools = the design's ${designTools.length}; linted; one token shape in three places (${keysRun} generated keys through it); one refused-character class, read in ${classes.length} of 3 places (${shapes.length ? shapes[0].rs.length : 0} ranges)`, problems);
}

console.log(failures.length ? `\ncheck-contracts: ${failures.length} broken contract(s)` : '\ncheck-contracts: all contracts hold');
process.exit(failures.length ? 1 : 0);
