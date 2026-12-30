// THE CLAUDE CONNECTOR'S INBOX — the drain, in real Chrome.
//
//   node scripts/test-inbox-drain-ui.js            # ar/dark + en/light, 375px
//   QA_ONLY=<words> node scripts/test-inbox-drain-ui.js
//
// WHY THIS EXISTS. Claude records a meal, water or a weigh-in as an OPERATION
// on the server; the signed-in app pulls the operations and applies them
// (backend/docs/MCP-DESIGN.md §5, «the drain»). inbox_pull CLAIMS what it
// returns for this device, so every gate must be passed BEFORE the pull: a
// drain that claims and then stops leaves the records waiting for minutes with
// nothing on screen. This suite holds what the owner meets: a batch lands once,
// one notice names what was recorded (each kind once, no count, the day when it
// is not today, the refused ones in a second sentence), its Undo takes back the
// whole batch and the ledger then says «undone», and a second drain applies
// nothing and says nothing; nothing is claimed while a gate is closed; a push
// that does not answer 'ok' before the pull stops the drain; a conflict after
// the apply raises no notice; the notice waits for the guided run to be left;
// another window holding the drain's Web Lock stops this one before the pull.
// And (the 2026-12-21 review): an Undo on offer — the owner's or the last
// notice's — stops the apply, the owner's Undo still works, and the batch lands
// by itself once the offer has passed; the notice waits for an open sheet and
// never covers what is typed there; the applied and refused sentences are kept
// apart by a middle dot; an operation dated past tomorrow is left while the rest
// of its batch lands, with no second pull; «no link» is forgotten at the next
// resume and kept within one foreground; a repaint skips screens that show
// nothing a batch wrote, waits for a field being typed in to be left, and keeps
// the scroll position.
//
// window.Cloud is the harness's signed-in stub (fp/server.js, 'in'); each case
// replaces inboxPull, inboxMayAsk and flush in the page, counting the calls and
// answering from a queue. Never the network: the fence proves it.
'use strict';

const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { start, fence } = require('./fp/server.js');

const ONLY = process.env.QA_ONLY || '';
let SEQ = 0;
// A fresh operation id per op (uuid-shaped, entity-safe), so no case reads another's ledger.
const opId = () => '7c0ffee0-0000-4000-8000-' + String(++SEQ).padStart(12, '0');
const FOOD = (date, name) => ({ id: opId(), op: 'food.add', payload: { date, items: [{ name, calories: 320, protein: 24, carbs: 30, fat: 9 }] }, created_at: new Date().toISOString() });
const WATER = (date, ml) => ({ id: opId(), op: 'water.add', payload: { date, ml }, created_at: new Date().toISOString() });
const WEIGHT = (date, kg) => ({ id: opId(), op: 'weight.set', payload: { date, kg }, created_at: new Date().toISOString() });
const PULL = (ops, extra) => Object.assign({ ok: true, available: true, linked: true, keep_after: new Date(Date.now() - 10 * 86400000).toISOString(), ops }, extra || {});

async function openPage(browser, origin, { lang, theme }) {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, colorScheme: theme, timezoneId: 'Asia/Riyadh', locale: lang === 'ar' ? 'ar-SA' : 'en-US' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  const guard = await fence(page);
  await page.goto(origin + '/');
  await page.waitForFunction(() => typeof navigate === 'function' && window.__vltReady, null, { timeout: 15000 });
  await page.waitForFunction(() => !document.getElementById('splash'), null, { timeout: 9000 }).catch(() => {});
  await page.evaluate(({ lang, theme }) => {
    DB.prefs.setLang(lang); DB.prefs.setTheme(theme); DB.prefs.setOnboarded(); DB.notif.setAsked();
    applyLang(lang); applyTheme(theme); hideAuthGate();
    document.getElementById('onboard-gate')?.remove();
    // Count the repaints: the drain repaints by the vault:store-adopted rule.
    const orig = renderView;
    renderView = function () { window.__ibRenders = (window.__ibRenders || 0) + 1; return orig.apply(this, arguments); };
    window.__ibSession = Cloud.getSession;
    window.__ibLastUid = Cloud.getLastUid;
    navigate('home');
  }, { lang, theme });
  const ev = (fn, arg) => page.evaluate(fn, arg);
  return { ctx, page, ev, errors, guard, lang, theme };
}

// The three calls stubbed and counted; the days the cases write emptied; the
// ledger, the undo stack and the drain's memory reset. `dirty` puts something in
// the store's queue, so the drain must flush before it pulls.
const install = (kit, cfg) => kit.ev((cfg) => {
  window.__ib = { pulls: 0, flushes: [], answers: (cfg.flush || []).slice(), pull: cfg.pull, mayAsk: cfg.mayAsk !== false, onFlush: null };
  Cloud.getSession = window.__ibSession;
  Cloud.getLastUid = window.__ibLastUid;
  Cloud.inboxMayAsk = () => window.__ib.mayAsk;
  Cloud.inboxPull = async () => { window.__ib.pulls++; return JSON.parse(JSON.stringify(window.__ib.pull)); };
  Cloud.flush = async () => {
    const a = window.__ib.answers.length ? window.__ib.answers.shift() : 'ok';
    window.__ib.flushes.push(a);
    if (typeof window.__ib.onFlush === 'function') window.__ib.onFlush(window.__ib.flushes.length);
    return a;
  };
  window.qaCloud.dirty = cfg.dirty !== false;
  window.qaCloud.status = cfg.dirty !== false ? 'pending' : 'synced';
  const today = todayISO();
  const days = [-3, -1, 0].map((n) => addDaysISO(today, n));
  STATE.inbox = { applied: [] };
  for (const d of days) { delete STATE.foodLogs[d]; if (STATE.water) delete STATE.water[d]; }
  STATE.bodyweight = (STATE.bodyweight || []).filter((e) => !days.includes(e.date));
  save();
  DB.undo.clear(); DB.inbox._undo.length = 0; DB.inbox._noop.clear();
  inboxUnlinked = null; inboxWanted = false; inboxRunning = false; inboxNoticeDue = null; inboxRepaintOn = null;
  clearTimeout(inboxUndoTimer); inboxUndoTimer = null;
  try { closeModal(); } catch (_) {}
  hideToast();
  currentView === 'home' ? renderView('home') : navigate('home');
  window.__ibRenders = 0;
}, cfg);
const counts = (kit) => kit.ev(() => ({ pulls: window.__ib.pulls, flushes: window.__ib.flushes.slice(), renders: window.__ibRenders || 0 }));
const drain = (kit, r) => kit.ev((r) => drainInboxAfter(r), r === undefined ? 'synced' : r);
const day = (kit, n) => kit.ev((n) => addDaysISO(todayISO(), n), n);
const ledger = (kit) => kit.ev(() => STATE.inbox.applied.map((e) => [e.o, e.c || '']));
const facts = (kit, d) => kit.ev((d) => ({
  food: (STATE.foodLogs[d] || []).filter((r) => r.source === 'claude').map((r) => [r.name, r.calories, r.servings, !!r.operationId]),
  water: STATE.water ? STATE.water[d] || 0 : 0,
  weight: ((STATE.bodyweight || []).find((e) => e.date === d) || {}).kg || null,
}), d);
const store = (kit) => kit.ev(() => localStorage.getItem(STORAGE_KEY));
// The toast as the owner reads it: its sentence and its action, or null.
const toast = (kit) => kit.ev(() => {
  const el = document.querySelector('#toast.show');
  if (!el) return null;
  const msg = el.querySelector('.toast-msg'), act = el.querySelector('.toast-action');
  return { text: (msg || el).textContent.trim(), action: act ? act.textContent.trim() : null };
});
const toastSoon = (kit, ms) => kit.page.waitForFunction(() => !!document.querySelector('#toast.show'), null, { timeout: ms || 3000 }).then(() => toast(kit), () => null);
// The sentences a notice must read, by the app's own dictionary and formatter.
const words = (kit) => kit.ev(() => ({
  food: t('cn_k_food'), water: t('cn_k_water'), weight: t('cn_k_weight'), dup: t('cn_k_weight_dup'),
  applied: t('cn_applied'), refused: t('cn_refused'), undone: t('cn_undone'), undo: t('undo'), yesterday: t('yesterday'),
  sep: DB.prefs.get().lang === 'ar' ? '\u060c ' : ', ',
}));
const pause = (kit, ms) => kit.page.waitForTimeout(ms);

const CASES = [
  ['a food + water + weight batch lands once, the notice names the kinds, Undo takes all three back, a second drain applies nothing', async (kit) => {
    const today = await day(kit, 0);
    const ops = [FOOD(today, 'Grilled chicken'), WATER(today, 500), WEIGHT(today, 80.5)];
    await install(kit, { pull: PULL(ops), flush: ['ok', 'ok'] });
    assert.equal(await drain(kit), 'applied');
    let c = await counts(kit);
    assert.equal(c.pulls, 1, 'one inbox_pull');
    assert.deepEqual(c.flushes, ['ok', 'ok'], 'a flush before the pull (the store was dirty) and one after the apply');
    assert.ok(c.renders >= 1, 'the screen is repainted');
    assert.deepEqual(await facts(kit, today), { food: [['Grilled chicken', 320, 1, true]], water: 500, weight: 80.5 }, 'all three landed, once');
    assert.deepEqual(await ledger(kit), [['applied', ''], ['applied', ''], ['applied', '']], 'the ledger records each operation');
    const w = await words(kit);
    const n = await toast(kit);
    assert.deepEqual(n, { text: w.applied.replace('{what}', [w.food, w.water, w.weight].join(w.sep)), action: w.undo }, 'ONE notice naming the three kinds, with Undo');
    // The Undo on the notice: the house Undo, then the ledger says «undone», then a push.
    await kit.page.locator('#toast.show .toast-action').click();
    await kit.page.waitForFunction(() => window.__ib.flushes.length >= 3, null, { timeout: 3000 });
    assert.deepEqual(await facts(kit, today), { food: [], water: 0, weight: null }, 'Undo takes back all three');
    assert.deepEqual(await ledger(kit), [['undone', ''], ['undone', ''], ['undone', '']], 'and the ledger says undone');
    assert.equal((await toast(kit)).text, w.undone, 'the Undo says so');
    // The same operations offered again (a lease ran out): nothing applied, nothing said.
    await kit.ev(() => { hideToast(); window.__ibRenders = 0; });
    const before = await store(kit);
    assert.equal(await drain(kit), 'empty');
    c = await counts(kit);
    assert.equal(c.pulls, 2, 'the second drain asked');
    assert.equal(c.renders, 0, 'and repainted nothing');
    assert.equal(await toast(kit), null, 'and said nothing');
    assert.equal(await store(kit), before, 'and wrote nothing');
    assert.deepEqual(await facts(kit, today), { food: [], water: 0, weight: null }, 'an undone operation is never applied again');
  }],
  ['nothing is claimed while a gate is closed: the guided run, a hidden page, READ-ONLY, a newer schema, the splash, another account, «not available»', async (kit) => {
    const today = await day(kit, 0);
    const GATES = [
      ['run', () => { window.__ibView = currentView; currentView = 'session-run'; }, () => { currentView = window.__ibView; }],
      ['hidden', () => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); }, () => { delete document.visibilityState; }],
      ['readonly', () => { window.__ibLF = DB.loadFailed; DB.loadFailed = () => true; }, () => { DB.loadFailed = window.__ibLF; }],
      ['schema', () => { window.__ibST = DB.schemaTooNew; DB.schemaTooNew = () => true; }, () => { DB.schemaTooNew = window.__ibST; }],
      ['splash', () => { const d = document.createElement('div'); d.id = 'splash'; document.body.appendChild(d); }, () => { document.getElementById('splash').remove(); }],
      ['owner', () => { Cloud.getSession = async () => ({ user: { id: 'someone-else' } }); }, () => { Cloud.getSession = window.__ibSession; }],
      ['off', () => { window.__ib.mayAsk = false; }, () => { window.__ib.mayAsk = true; }],
    ];
    for (const [name, close, open] of GATES) {
      await install(kit, { pull: PULL([WATER(today, 250)]) });
      await kit.ev(`(${close})()`);
      let out;
      try { out = await drain(kit); } finally { await kit.ev(`(${open})()`); }
      assert.equal(out, 'gate:' + name, `the ${name} gate stops the drain`);
      const c = await counts(kit);
      assert.equal(c.pulls, 0, `${name}: inbox_pull is never called`);
      assert.deepEqual(c.flushes, [], `${name}: nothing is pushed for it either`);
      assert.equal((await facts(kit, today)).water, 0, `${name}: nothing applied`);
    }
    // Two seams in one tick: one drain, one claim.
    await install(kit, { pull: PULL([WATER(today, 250)]) });
    const both = await kit.ev(() => Promise.all([drainInboxAfter('synced'), drainInboxAfter('pushed')]));
    assert.deepEqual(both.slice().sort(), ['applied', 'gate:running'], 'the second waits on nothing and claims nothing');
    assert.equal((await counts(kit)).pulls, 1);
    assert.equal((await facts(kit, today)).water, 250, 'the batch landed once');
    // An answer that does not leave this blob current drains nothing.
    await install(kit, { pull: PULL([WATER(today, 250)]) });
    for (const r of ['conflict', 'offline', 'error', 'nosession', 'duplicate', null]) assert.equal(await drain(kit, r), 'skip', `${r} is not a drain seam`);
    assert.equal((await counts(kit)).pulls, 0);
  }],
  ['a drain stopped on a gate that opens by itself is retried once on a landed push; READ-ONLY is not retried', async (kit) => {
    const today = await day(kit, 0);
    await install(kit, { pull: PULL([WATER(today, 250)]) });
    await kit.ev(() => { window.__ibView = currentView; currentView = 'session-run'; });
    assert.equal(await drain(kit), 'gate:run');
    // still on the run: a landed push does not spend the retry
    await kit.ev(() => window.dispatchEvent(new CustomEvent('vault:push-ok')));
    await pause(kit, 150);
    assert.equal((await counts(kit)).pulls, 0, 'no claim while the run is still on screen');
    await kit.ev(() => { currentView = window.__ibView; window.dispatchEvent(new CustomEvent('vault:push-ok')); });
    await kit.page.waitForFunction(() => window.__ib.pulls === 1, null, { timeout: 3000 });
    await kit.page.waitForFunction(() => (STATE.water || {})[todayISO()] === 250, null, { timeout: 3000 });
    await kit.ev(() => window.dispatchEvent(new CustomEvent('vault:push-ok')));
    await pause(kit, 200);
    assert.equal((await counts(kit)).pulls, 1, 'retried once, not on every push');
    // READ-ONLY does not open by itself: no retry is armed.
    await install(kit, { pull: PULL([WATER(today, 250)]) });
    await kit.ev(() => { window.__ibLF = DB.loadFailed; DB.loadFailed = () => true; });
    assert.equal(await drain(kit), 'gate:readonly');
    await kit.ev(() => { DB.loadFailed = window.__ibLF; window.dispatchEvent(new CustomEvent('vault:push-ok')); });
    await pause(kit, 200);
    assert.equal((await counts(kit)).pulls, 0, 'READ-ONLY arms no retry');
    // The splash door: watched, and the drain tried again once it has gone (no push needed).
    await install(kit, { pull: PULL([WATER(today, 250)]) });
    await kit.ev(() => { const d = document.createElement('div'); d.id = 'splash'; document.body.appendChild(d); });
    assert.equal(await drain(kit), 'gate:splash');
    await pause(kit, 500);
    assert.equal((await counts(kit)).pulls, 0, 'nothing claimed while the door is up');
    await kit.ev(() => document.getElementById('splash').remove());
    await kit.page.waitForFunction(() => window.__ib.pulls === 1 && (STATE.water || {})[todayISO()] === 250, null, { timeout: 3000 });
  }],
  ['another window holding the drain\'s Web Lock stops this one before the pull; it is retried once on a landed push', async (kit) => {
    const today = await day(kit, 0);
    await install(kit, { pull: PULL([WATER(today, 250)]) });
    // Another window of this origin is draining: it holds 'vault-inbox' until released.
    const held = await kit.ev(() => new Promise((ok) => {
      if (!navigator.locks || typeof navigator.locks.request !== 'function') { ok(false); return; }
      navigator.locks.request('vault-inbox', () => { ok(true); return new Promise((r) => { window.__ibRel = r; }); });
    }));
    assert.equal(held, true, 'this Chrome has Web Locks');
    let out;
    try { out = await drain(kit); } finally {
      await kit.ev(async () => {
        if (window.__ibRel) window.__ibRel();
        window.__ibRel = null;
        for (let i = 0; i < 100; i++) {
          const q = await navigator.locks.query();
          if (!q.held.some((l) => l.name === 'vault-inbox')) return;
          await new Promise((r) => setTimeout(r, 10));
        }
      });
    }
    assert.equal(out, 'gate:locked', 'the lock held by another window stops the drain');
    assert.equal((await counts(kit)).pulls, 0, 'nothing is claimed under another window\'s lock');
    assert.equal((await facts(kit, today)).water, 0, 'nothing applied');
    // The other window has finished: the next landed push drains, once.
    await kit.ev(() => window.dispatchEvent(new CustomEvent('vault:push-ok')));
    await kit.page.waitForFunction(() => window.__ib.pulls === 1 && (STATE.water || {})[todayISO()] === 250, null, { timeout: 3000 });
    await kit.ev(() => window.dispatchEvent(new CustomEvent('vault:push-ok')));
    await pause(kit, 200);
    assert.equal((await counts(kit)).pulls, 1, 'retried once, not on every push');
  }],
  ['a push that does not answer ok before the pull stops the drain; a clean, synced store is not pushed again', async (kit) => {
    const today = await day(kit, 0);
    for (const answer of ['offline', 'conflict', 'nosession', 'dirty']) {
      await install(kit, { pull: PULL([WATER(today, 250)]), flush: [answer] });
      assert.equal(await drain(kit), 'gate:flush', `flush answered ${answer}`);
      const c = await counts(kit);
      assert.deepEqual(c.flushes, [answer]);
      assert.equal(c.pulls, 0, `${answer}: nothing claimed`);
    }
    // The last stop armed the retry: the next landed push drains.
    await kit.ev(() => window.dispatchEvent(new CustomEvent('vault:push-ok')));
    await kit.page.waitForFunction(() => window.__ib.pulls === 1, null, { timeout: 3000 });
    // Clean and synced: no upload before the pull (push() always sends the whole blob).
    await install(kit, { pull: PULL([WATER(today, 300)]), flush: ['ok'], dirty: false });
    assert.equal(await drain(kit), 'applied');
    const c = await counts(kit);
    assert.deepEqual(c.flushes, ['ok'], 'one flush: after the apply only');
    assert.equal(c.pulls, 1);
  }],
  ['a conflict after the apply raises no notice', async (kit) => {
    const today = await day(kit, 0);
    await install(kit, { pull: PULL([FOOD(today, 'Lentil soup')]), flush: ['ok', 'conflict'] });
    assert.equal(await drain(kit), 'conflict');
    assert.equal((await facts(kit, today)).food.length, 1, 'the record is applied on this device');
    assert.deepEqual(await ledger(kit), [['applied', '']]);
    await pause(kit, 400);
    assert.equal(await toast(kit), null, 'no notice: the conflict prompt owns the toast');
  }],
  ['a refused operation is named and not applied; a batch of refusals alone says so without an Undo', async (kit) => {
    const today = await day(kit, 0);
    await install(kit, { pull: PULL([WEIGHT(today, 79.5), WATER(today, 300)]) });
    await kit.ev(() => { DB.bodyweight.log(todayISO(), 81); });
    assert.equal(await drain(kit), 'applied');
    const w = await words(kit);
    assert.deepEqual(await toast(kit), { text: w.applied.replace('{what}', w.water) + ' \u00b7 ' + w.refused.replace('{what}', w.dup), action: w.undo }, 'water recorded, the weigh-in named as refused, the two sentences kept apart by a middle dot (no full stop)');
    assert.deepEqual(await facts(kit, today), { food: [], water: 300, weight: 81 }, 'the owner\'s weigh-in is untouched');
    assert.deepEqual((await ledger(kit)).sort(), [['applied', ''], ['refused', 'weight_exists']]);
    // refusals alone: a plain sentence, no Undo, nothing repainted
    await install(kit, { pull: PULL([WEIGHT(today, 78)]) });
    await kit.ev(() => { DB.bodyweight.log(todayISO(), 81); window.__ibRenders = 0; });
    assert.equal(await drain(kit), 'applied');
    assert.deepEqual(await toast(kit), { text: w.refused.replace('{what}', w.dup), action: null });
    assert.equal((await counts(kit)).renders, 0, 'a refusal alone changes nothing on screen');
    assert.equal((await facts(kit, today)).weight, 81);
    // the same value is applied and changed nothing: nothing is announced
    await install(kit, { pull: PULL([WEIGHT(today, 81)]) });
    await kit.ev(() => { DB.bodyweight.log(todayISO(), 81); });
    assert.equal(await drain(kit), 'applied');
    assert.equal(await toast(kit), null, 'a weigh-in equal to the day\'s is not announced');
    // …and beside a record that did land, only that record is named.
    await install(kit, { pull: PULL([WEIGHT(today, 81), WATER(today, 200)]) });
    await kit.ev(() => { DB.bodyweight.log(todayISO(), 81); });
    assert.equal(await drain(kit), 'applied');
    assert.deepEqual(await toast(kit), { text: w.applied.replace('{what}', w.water), action: w.undo }, 'the no-op is not named beside the water');
  }],
  ['an operation for another day names the day', async (kit) => {
    const today = await day(kit, 0), yest = await day(kit, -1), old = await day(kit, -3);
    await install(kit, { pull: PULL([WATER(yest, 250), FOOD(today, 'Oats'), WEIGHT(old, 82.1), WATER(old, 500)]) });
    assert.equal(await drain(kit), 'applied');
    const w = await words(kit);
    const oldWord = await kit.ev((d) => formatDateShort(d), old);
    const what = [w.food, w.water + ' (' + w.yesterday + ')', [w.water, w.weight].join(w.sep) + ' (' + oldWord + ')'].join(' \u00b7 ');
    assert.equal((await toast(kit)).text, w.applied.replace('{what}', what), 'today first, then each other day named');
    assert.equal((await facts(kit, yest)).water, 250);
    assert.deepEqual(await facts(kit, old), { food: [], water: 500, weight: 82.1 });
  }],
  ['the notice waits while the guided run is on screen and is raised once it is left; the Undo from «آخر التعديلات» marks the ledger too', async (kit) => {
    const today = await day(kit, 0);
    await install(kit, { pull: PULL([WATER(today, 400)]), flush: ['ok', 'ok'] });
    // The owner enters the guided run during the push that follows the apply.
    await kit.ev(() => { window.__ib.onFlush = (n) => { if (n === 2) { window.__ibView = currentView; currentView = 'session-run'; } }; });
    assert.equal(await drain(kit), 'applied');
    await pause(kit, 1300);
    assert.equal(await toast(kit), null, 'nothing raised into the guided run');
    await kit.ev(() => { currentView = window.__ibView; });
    const w = await words(kit);
    const n = await toastSoon(kit, 3000);
    assert.deepEqual(n, { text: w.applied.replace('{what}', w.water), action: w.undo }, 'raised once the run is left');
    await kit.ev(() => hideToast());
    // The house list of recent edits offers the same Undo.
    await kit.ev(() => openRecentChanges());
    await kit.page.locator('#modal-root .modal-overlay:not(.is-out) [data-undo]').first().click();
    await kit.page.waitForFunction(() => window.__ib.flushes.length >= 3, null, { timeout: 3000 });
    assert.equal((await facts(kit, today)).water, 0);
    assert.deepEqual(await ledger(kit), [['undone', '']]);
  }],
  ['«no link» is remembered for the session; a newer connector answer lifts it; real seams drain', async (kit) => {
    const today = await day(kit, 0);
    await install(kit, { pull: PULL([], { linked: false }) });
    assert.equal(await drain(kit), 'empty');
    assert.equal(await drain(kit), 'gate:unlinked', 'asked once a session');
    assert.equal((await counts(kit)).pulls, 1);
    await kit.ev(() => { connectorKnown = { uid: Cloud.getLastUid(), r: { ok: true, available: true, links: { full: { linked: true }, suggest: { linked: false } }, pending: 1 } }; window.__ib.pull.linked = true; });
    assert.equal(await drain(kit), 'empty', 'a key made in this session lifts it');
    assert.equal((await counts(kit)).pulls, 2);
    // A foreground (syncResume answering 'synced') drains.
    await install(kit, { pull: PULL([WATER(today, 200)]) });
    await kit.ev(() => { window.__ibResume = Cloud.resume; Cloud.resume = async () => 'synced'; document.dispatchEvent(new Event('visibilitychange')); });
    try {
      await kit.page.waitForFunction(() => window.__ib.pulls === 1 && (STATE.water || {})[todayISO()] === 200, null, { timeout: 3000 });
    } finally { await kit.ev(() => { Cloud.resume = window.__ibResume; }); }
    // The conflict dialog's «keep the cloud copy», answered 'ok', drains.
    await install(kit, { pull: PULL([WATER(today, 150)]) });
    await kit.ev(() => { window.__ibCC = Cloud.chooseCloud; Cloud.chooseCloud = async () => 'ok'; showConflictDialog(); });
    try {
      await kit.page.locator('#modal-root .choice[data-keep="cloud"]').click();
      await kit.page.waitForFunction(() => window.__ib.pulls === 1 && (STATE.water || {})[todayISO()] === 150, null, { timeout: 3000 });
    } finally { await kit.ev(() => { Cloud.chooseCloud = window.__ibCC; }); }
  }],
  ['the boot and sign-in seams drain; a ledger entry older than keep_after is trimmed', async (kit) => {
    const today = await day(kit, 0);
    // Boot: the morning's first open, its sync answering 'synced' (the fast path).
    await install(kit, { pull: PULL([WATER(today, 350)]) });
    await kit.ev(() => {
      STATE.inbox.applied.push({ id: '7c0ffee0-0000-4000-8000-0000000000aa', at: new Date(Date.now() - 20 * 86400000).toISOString(), o: 'applied' });
      save();
      window.__ibBoot = Cloud.bootSync; Cloud.bootSync = async () => 'synced';
      bootCloud();
    });
    try {
      await kit.page.waitForFunction(() => window.__ib.pulls === 1 && (STATE.water || {})[todayISO()] === 350, null, { timeout: 3000 });
    } finally { await kit.ev(() => { Cloud.bootSync = window.__ibBoot; }); }
    assert.deepEqual(await ledger(kit), [['applied', '']], 'the entry older than keep_after left the ledger; the new one is in it');
    // Sign-in: resolveOnLogin answering 'pushed'; the drain's notice follows «synced».
    await install(kit, { pull: PULL([WATER(today, 150)]) });
    await kit.ev(() => { window.__ibLogin = Cloud.resolveOnLogin; Cloud.resolveOnLogin = async () => 'pushed'; afterLogin(); });
    try {
      await kit.page.waitForFunction(() => window.__ib.pulls === 1 && (STATE.water || {})[todayISO()] === 150, null, { timeout: 3000 });
    } finally { await kit.ev(() => { Cloud.resolveOnLogin = window.__ibLogin; }); }
    const w = await words(kit);
    await kit.page.waitForFunction((x) => { const m = document.querySelector('#toast.show .toast-msg'); return !!m && m.textContent.trim() === x; }, w.applied.replace('{what}', w.water), { timeout: 3000 });
  }],
  ['an Undo on offer stops the apply: the owner\'s Undo still works, and the batch lands by itself once the offer has passed', async (kit) => {
    const today = await day(kit, 0);
    // Count every drain, the retries included (the page calls the global binding).
    await kit.ev(() => { if (!window.__ibDrainOrig) { window.__ibDrainOrig = inboxDrain; inboxDrain = function () { window.__ibDrains = (window.__ibDrains || 0) + 1; return window.__ibDrainOrig.apply(this, arguments); }; } });
    // (1) Before the pull: the owner deletes a weigh-in (DB.bodyweight.remove + its Undo, the reviewer's case).
    await install(kit, { pull: PULL([WATER(today, 250)]) });
    await kit.ev((d) => { DB.bodyweight.log(d, 80); offerUndo(t('weight_deleted'), DB.bodyweight.remove(d)); }, today);
    assert.equal(await drain(kit), 'gate:undo', 'the drain stops while the owner\'s Undo is on offer');
    await kit.ev(() => { window.__ibDrains = 0; });   // the trigger itself was one; count what follows it
    let c = await counts(kit);
    assert.equal(c.pulls, 0, 'nothing is claimed under it');
    assert.deepEqual(c.flushes, [], 'nor pushed');
    assert.equal((await facts(kit, today)).water, 0, 'nothing applied');
    await kit.page.locator('#toast.show .toast-action').click();
    assert.equal((await facts(kit, today)).weight, 80, 'the owner\'s Undo works: the weigh-in is back (it answered STALE when a batch was written under it)');
    // The offer has passed (its Undo was pressed): the drain is tried again with no trigger from the owner.
    await kit.page.waitForFunction(() => window.__ib.pulls === 1 && (STATE.water || {})[todayISO()] === 250, null, { timeout: 4000 });
    assert.equal(await kit.ev(() => window.__ibDrains), 1, 'one retry, by the one timer');
    // (2) During the pull: the owner deletes the weigh-in while the request is out. The answer is not applied.
    await install(kit, { pull: PULL([WATER(today, 300)]) });
    await kit.ev((d) => {
      DB.bodyweight.log(d, 81);
      const pull = Cloud.inboxPull;
      Cloud.inboxPull = async () => { const r = await pull(); offerUndo(t('weight_deleted'), DB.bodyweight.remove(d)); return r; };
    }, today);
    assert.equal(await drain(kit), 'gate:undo', 'an Undo offered while the pull was out stops the apply');
    await kit.ev(() => { window.__ibDrains = 0; });
    c = await counts(kit);
    assert.equal(c.pulls, 1, 'the pull had been made');
    assert.equal((await facts(kit, today)).water, 0, 'its answer is not applied');
    const u = await kit.ev(() => DB.undo.list()[0]);
    assert.equal(u && u.label, 'weight_deleted', 'the owner\'s entry is still the newest: his Undo still works');
    await kit.ev(() => { Cloud.inboxPull = async () => { window.__ib.pulls++; return JSON.parse(JSON.stringify(window.__ib.pull)); }; });
    // Left alone: the toast's ten seconds, and the window's eleven, pass; nothing is claimed meanwhile.
    await pause(kit, 5000);
    assert.equal((await counts(kit)).pulls, 1, 'nothing claimed while the Undo is on screen');
    await kit.page.waitForFunction(() => window.__ib.pulls === 2 && (STATE.water || {})[todayISO()] === 300, null, { timeout: 9000 });
    assert.equal(await kit.ev(() => window.__ibDrains), 1, 'the batch landed on its own, by one retry');
    const w = await words(kit);
    assert.deepEqual(await toastSoon(kit, 2000), { text: w.applied.replace('{what}', w.water), action: w.undo }, 'with its notice');
    // A drain under the notice's own Undo is held too, and goes on after it.
    await kit.ev(() => { window.__ib.pull = { ok: true, available: true, linked: true, keep_after: null, ops: [] }; });
    assert.equal(await drain(kit), 'gate:undo', 'the notice\'s own Undo holds the next batch');
  }],
  ['each half of «an Undo on offer» holds alone: a fresh undo entry with no toast (the reviewer\'s measurement), and a toast with an action and no entry; nothing runs while the page is hidden', async (kit) => {
    const today = await day(kit, 0);
    // The entry alone: DB.bodyweight.remove(day) gave token U, and no toast is up (another toast replaced it).
    await install(kit, { pull: PULL([WATER(today, 250)]) });
    const U = await kit.ev((d) => { DB.bodyweight.log(d, 80); const r = DB.bodyweight.remove(d); hideToast(); return r.undoToken; }, today);
    assert.equal(await kit.ev(() => typeof DB.undo.list()[0].time), 'number', 'an entry\'s time is a clock reading in ms');
    assert.equal(await drain(kit), 'gate:undo', 'a fresh undo entry stops the drain, with no toast on screen');
    assert.equal((await counts(kit)).pulls, 0, 'nothing claimed');
    assert.deepEqual(await kit.ev((u) => { const r = DB.undo.apply(u); return [r.ok, r.code || null]; }, U), [true, null], 'and DB.undo.apply(U) still works (it answered STALE after a batch was applied under it)');
    assert.equal((await facts(kit, today)).weight, 80);
    // The toast alone: an action on screen, the undo stack empty.
    await install(kit, { pull: PULL([WATER(today, 250)]) });
    await kit.ev(() => { showToast('x', { actionLabel: t('undo'), onAction: () => {}, duration: 10000 }); });
    assert.equal(await kit.ev(() => DB.undo.list().length), 0, 'no entry');
    assert.equal(await drain(kit), 'gate:undo', 'a toast that carries an action stops the drain');
    assert.equal((await counts(kit)).pulls, 0, 'nothing claimed');
    await kit.ev(() => hideToast());
    await kit.page.waitForFunction(() => window.__ib.pulls === 1 && (STATE.water || {})[todayISO()] === 250, null, { timeout: 3000 });
    // Hidden when the offer ends: nothing is claimed and no timer keeps polling; the page's return drains.
    await install(kit, { pull: PULL([WATER(today, 150)]) });
    await kit.ev(() => {
      window.__ibResume = Cloud.resume; Cloud.resume = async () => 'throttled';   // the return itself drains nothing
      if (!window.__ibAfterOrig) { window.__ibAfterOrig = inboxAfterUndo; inboxAfterUndo = function () { window.__ibAfter = (window.__ibAfter || 0) + 1; return window.__ibAfterOrig.apply(this, arguments); }; }
      showToast('x', { actionLabel: t('undo'), onAction: () => {}, duration: 10000 });
    });
    try {
      assert.equal(await drain(kit), 'gate:undo');
      await kit.ev(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); hideToast(); window.__ibAfter = 0; });
      await pause(kit, 2500);
      assert.deepEqual(await kit.ev(() => [window.__ib.pulls, window.__ibAfter]), [0, 0], 'hidden: nothing claimed, and the timer is not re-armed');
      await kit.ev(() => { delete document.visibilityState; document.dispatchEvent(new Event('visibilitychange')); });
      await kit.page.waitForFunction(() => window.__ib.pulls === 1 && (STATE.water || {})[todayISO()] === 150, null, { timeout: 3000 });
    } finally { await kit.ev(() => { delete document.visibilityState; Cloud.resume = window.__ibResume; }); }
  }],
  ['the notice waits while a sheet is open: the typed text survives, and the notice is raised once the sheet is closed', async (kit) => {
    const today = await day(kit, 0);
    await install(kit, { pull: PULL([WATER(today, 450)]) });
    await kit.ev(() => openWeightSheet());
    await kit.page.waitForSelector('#modal-root .modal-overlay:not(.is-out) #weight-input', { timeout: 3000 });
    await pause(kit, 380);
    const field = kit.page.locator('#modal-root .modal-overlay:not(.is-out) #weight-input');
    await field.fill('77.5');
    assert.equal(await drain(kit), 'applied', 'the batch is applied behind the sheet');
    assert.equal((await facts(kit, today)).water, 450);
    await pause(kit, 1300);
    assert.equal(await toast(kit), null, 'no notice over the sheet');
    assert.deepEqual(await kit.ev(() => { const i = document.querySelector('#modal-root .modal-overlay:not(.is-out) #weight-input'); return i ? [i.value, document.activeElement === i] : null; }), ['77.5', true], 'the typed text is there, and still has the caret');
    // A sheet may stay open for minutes: past the Undo window (11 s) the notice is still due, and no
    // batch is written before it has been raised (its Undo would answer STALE).
    await pause(kit, 11500);
    assert.equal(await toast(kit), null, 'still no notice over the sheet');
    assert.equal(await drain(kit), 'gate:undo', 'no batch is written under a notice still due');
    assert.equal(await kit.ev(() => document.querySelector('#modal-root .modal-overlay:not(.is-out) #weight-input').value), '77.5', 'the typed text is still there');
    await kit.page.locator('#modal-root .modal-overlay:not(.is-out) [data-close]').click();
    const w = await words(kit);
    assert.deepEqual(await toastSoon(kit, 3000), { text: w.applied.replace('{what}', w.water), action: w.undo }, 'raised once the sheet is closed, with its Undo');
  }],
  ['an operation dated past this device\'s tomorrow is left; the rest of its batch lands; no second pull follows', async (kit) => {
    const today = await day(kit, 0), later = await day(kit, 2);
    // Only future days: nothing applied, nothing said, the drain ends.
    await install(kit, { pull: PULL([WATER(later, 250), WEIGHT(later, 80)]) });
    assert.equal(await drain(kit), 'gate:future');
    let c = await counts(kit);
    assert.equal(c.pulls, 1, 'one pull');
    assert.deepEqual(c.flushes, ['ok'], 'the flush before the pull, and none after');
    assert.equal(c.renders, 0, 'nothing repainted');
    assert.deepEqual(await ledger(kit), [], 'nothing ledgered: the server offers them again');
    assert.deepEqual(await facts(kit, later), { food: [], water: 0, weight: null }, 'nothing applied');
    await pause(kit, 300);
    assert.equal(await toast(kit), null, 'nothing said');
    await kit.ev(() => window.dispatchEvent(new CustomEvent('vault:push-ok')));
    await pause(kit, 300);
    assert.equal((await counts(kit)).pulls, 1, 'and no second pull follows: one pull per trigger');
    // Mixed: today's two land, the future one is left; one pull, one notice.
    await install(kit, { pull: PULL([WATER(today, 250), WATER(later, 100), FOOD(today, 'Oats')]) });
    assert.equal(await drain(kit), 'applied');
    c = await counts(kit);
    assert.equal(c.pulls, 1, 'one pull');
    assert.deepEqual(await facts(kit, today), { food: [['Oats', 320, 1, true]], water: 250, weight: null }, 'today\'s two landed');
    assert.equal((await facts(kit, later)).water, 0, 'the future one did not');
    assert.deepEqual(await ledger(kit), [['applied', ''], ['applied', '']], 'two ledgered, the future one not');
    const w = await words(kit);
    assert.deepEqual(await toast(kit), { text: w.applied.replace('{what}', [w.food, w.water].join(w.sep)), action: w.undo }, 'one notice for what landed');
    await kit.ev(() => window.dispatchEvent(new CustomEvent('vault:push-ok')));
    await pause(kit, 300);
    assert.equal((await counts(kit)).pulls, 1, 'no second pull');
    // A pull that ends without an answer (its ceiling answers «offline») ends the drain; the next trigger drains.
    await install(kit, { pull: { ok: false, code: 'offline' } });
    assert.equal(await drain(kit), 'gate:pull', 'a pull that failed ends the drain with its reason');
    assert.equal(await kit.ev(() => inboxRunning), false, 'and holds nothing');
    await kit.ev((d) => { window.__ib.pull = { ok: true, available: true, linked: true, keep_after: null, ops: [{ id: '7c0ffee0-0000-4000-8000-0000000000f1', op: 'water.add', payload: { date: d, ml: 200 }, created_at: new Date().toISOString() }] }; }, today);
    assert.equal(await drain(kit), 'applied', 'a later trigger drains');
  }],
  ['«no link» holds for one foreground and is forgotten at the next resume', async (kit) => {
    await install(kit, { pull: PULL([], { linked: false }) });
    assert.equal(await drain(kit), 'empty');
    assert.equal(await drain(kit), 'gate:unlinked', 'a burst in one foreground asks once');
    assert.equal((await counts(kit)).pulls, 1);
    await kit.ev(() => { window.__ibResume = Cloud.resume; Cloud.resume = async () => 'synced'; document.dispatchEvent(new Event('visibilitychange')); });
    try {
      await kit.page.waitForFunction(() => window.__ib.pulls === 2, null, { timeout: 3000 });
      await pause(kit, 100);
      assert.equal(await drain(kit), 'gate:unlinked', 'the resume asked again, and the answer holds for this foreground');
      assert.equal((await counts(kit)).pulls, 2);
      // A throttled resume is the same foreground: nothing is forgotten, nothing asked.
      await kit.ev(() => { Cloud.resume = async () => 'throttled'; document.dispatchEvent(new Event('visibilitychange')); });
      await pause(kit, 300);
      assert.equal((await counts(kit)).pulls, 2, 'a throttled resume asks nothing');
      assert.equal(await drain(kit), 'gate:unlinked');
    } finally { await kit.ev(() => { Cloud.resume = window.__ibResume; }); }
  }],
  ['a repaint never rebuilds a field being typed in, waits for it to be left, keeps the scroll, and skips screens that show nothing the batch wrote', async (kit) => {
    const today = await day(kit, 0);
    // MEASURED before the fix (this case, the old inboxRepaint): on the day page the set field being typed
    // in was rebuilt (focus lost, «62.» gone); on the reminders page the focused time field was rebuilt.
    // The day page shows no meal, water or weigh-in: it is not repainted at all.
    await install(kit, { pull: PULL([WATER(today, 250)]) });
    await kit.ev((d) => navigate('session-day', { date: d, sdOnly: [DB.exercises.list()[0].id] }), today);
    await kit.page.waitForSelector('.view[data-view="session-day"] .sd-set-row input[data-field="weight"]', { timeout: 3000 });
    await pause(kit, 600);
    const inp = kit.page.locator('.view[data-view="session-day"] .sd-set-row input[data-field="weight"]').first();
    await inp.click();
    await kit.page.keyboard.type('62.5');
    await kit.ev(() => { window.__ibEl = document.activeElement; window.__ibRenders = 0; });
    assert.equal(await drain(kit), 'applied');
    assert.deepEqual(await kit.ev(() => [document.activeElement === window.__ibEl, window.__ibEl.isConnected, window.__ibEl.value, window.__ibRenders]), [true, true, '62.5', 0],
      'the day page: the same field, its caret and its figures; no repaint');
    await kit.ev(() => { document.activeElement.blur(); hideToast(); });
    await pause(kit, 100);
    assert.equal(await kit.ev(() => window.__ibRenders), 0, 'and none when the field is left: the page shows nothing the batch wrote');
    // The reminders page states the day's water and calories: it is repainted, but not under the caret.
    await install(kit, { pull: PULL([WATER(today, 250)]) });
    await kit.ev(() => navigate('notifications'));
    await kit.page.waitForSelector('.view[data-view="notifications"] input.ntfs-time', { timeout: 3000 });
    await pause(kit, 600);
    const ti = kit.page.locator('.view[data-view="notifications"] input.ntfs-time:not([disabled])').last();
    await ti.scrollIntoViewIfNeeded();
    await ti.focus();
    const y = await kit.ev(() => { window.__ibEl = document.activeElement; window.__ibRenders = 0; return document.querySelector('.main').scrollTop; });
    assert.ok(y > 0, 'the page is scrolled (the field is low on it)');
    assert.equal(await drain(kit), 'applied');
    assert.deepEqual(await kit.ev(() => [document.activeElement === window.__ibEl, window.__ibEl.isConnected, window.__ibRenders]), [true, true, 0], 'held while the field has the caret');
    await kit.ev(() => document.activeElement.blur());
    await kit.page.waitForFunction(() => window.__ibRenders === 1, null, { timeout: 2000 });
    assert.equal(await kit.ev(() => document.querySelector('.main').scrollTop), y, 'repainted once it is left, at the same scroll position');
    await kit.ev(() => { hideToast(); navigate('home'); });
  }],
];

async function run() {
  const srv = start('in');
  const origin = await srv.listen();
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const failures = [];
  let passed = 0;
  try {
    for (const [lang, theme] of [['ar', 'dark'], ['en', 'light']]) {
      const kit = await openPage(browser, origin, { lang, theme });
      for (const [name, fn] of CASES) {
        if (ONLY && !name.includes(ONLY)) continue;
        try { await fn(kit); passed++; console.log(`  ok    ${lang}/${theme}  ${name}`); }
        catch (e) { failures.push(`${lang}/${theme}  ${name}: ${e.message}`); console.log(`  FAIL  ${lang}/${theme}  ${name}\n        ${e.message.split('\n')[0]}`); }
      }
      if (kit.errors.length) failures.push(`${lang}/${theme} page errors: ${kit.errors.join(' | ')}`);
      kit.guard.assertContained();
      await kit.ctx.close();
    }
  } finally { await browser.close(); await srv.close(); }
  if (failures.length) { console.error(`FAIL  inbox drain UI: ${failures.length} failure(s)`); failures.forEach((f) => console.error('  - ' + f)); process.exitCode = 1; return; }
  console.log(`PASS  inbox drain UI (${passed} cases, AR/dark + EN/light): a food + water + weight batch lands once and one notice names the kinds (the day when it is not today, refusals in a second sentence); its Undo, and the one in «آخر التعديلات», take the batch back and mark the ledger undone; a second drain applies and says nothing; nothing is claimed while a gate is closed or before a push answers ok; a conflict after the apply raises no notice; the notice waits for the guided run to be left and for an open sheet to close; another window's Web Lock stops the drain before the pull; a stopped drain is retried once; an Undo on offer stops the apply and the batch lands by itself after it; a future day is left alone with no second pull; «no link» lasts one foreground; a repaint never rebuilds a field being typed in`);
}

if (require.main === module) run().catch((e) => { console.error(e); process.exitCode = 1; });
