// «ربط Claude» — THE SETTINGS ROW AND THE CONNECTOR SHEET, in real Chrome.
//
//   node scripts/test-connector-ui.js            # ar/dark + en/light, 375px (and 320px in one case)
//   QA_ONLY=<words> node scripts/test-connector-ui.js
//
// WHY THIS EXISTS. The connector (backend/docs/MCP-DESIGN.md §5) is owner-only,
// and its Settings row is the one door to it: the fingerprint net sees the
// sheet (scripts/fp/modals.js) but never the row, because every harness stub
// answers «not available, nothing linked». This suite holds what the owner
// meets: the row drawn only when the account may link OR a link still exists
// (a demoted owner must still be able to cancel his), asked once per session
// and never blinking on a re-render; the sheet's two links, each with its
// state and only the actions it may take; a new key shown ONCE in a sheet whose
// only exit is «تم» (Escape, the backdrop, the drag and Back do nothing), and
// gone from the page once it is answered; the two destructive actions asked
// first, each in the words of its own link (scheduled tasks record nothing, so
// nothing of theirs waits); a failed call said in words, and the pressed
// «إنشاء» pressable again on every path that leaves its sheet on screen;
// nothing wider than a 320px screen.
//
// window.Cloud is the harness's signed-in stub (fp/server.js, 'in'); each case
// replaces its three connector methods in the page, counting the calls. Every
// action is a click, a key, Back or a drag, never the sheet's own functions.
'use strict';

const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { start, fence } = require('./fp/server.js');

const ONLY = process.env.QA_ONLY || '';
const LIVE = '#modal-root .modal-overlay:not(.is-out)';
// A key of the real shape (fit_ + 43 base64url characters), easy to find in a page.
const KEY = 'fit_QAkey0123456789-_abcdefghijklmnopqrstuvwxyz';
const LINK = (linked, created, used) => ({ linked, created_at: created, used_at: used });
const S = {
  off: { ok: true, available: false, pending: 0, links: { full: LINK(false, null, null), suggest: LINK(false, null, null) } },
  none: { ok: true, available: true, pending: 0, links: { full: LINK(false, null, null), suggest: LINK(false, null, null) } },
  both: { ok: true, available: true, pending: 2, links: { full: LINK(true, '2026-12-01T09:00:00.000Z', '2026-12-18T15:30:00.000Z'), suggest: LINK(true, '2026-12-05T09:00:00.000Z', null) } },
  demoted: { ok: true, available: false, pending: 0, links: { full: LINK(true, '2026-11-20T09:00:00.000Z', null), suggest: LINK(false, null, null) } },
};

async function openPage(browser, origin, { lang, theme }) {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, colorScheme: theme, timezoneId: 'Asia/Riyadh', locale: lang === 'ar' ? 'ar-SA' : 'en-US' });
  const page = await ctx.newPage();
  const errors = [], logs = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { logs.push(m.text()); if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  const guard = await fence(page);
  await page.goto(origin + '/');
  await page.waitForFunction(() => typeof navigate === 'function' && window.__vltReady, null, { timeout: 15000 });
  await page.waitForFunction(() => !document.getElementById('splash'), null, { timeout: 9000 }).catch(() => {});
  await page.evaluate(({ lang, theme }) => {
    DB.prefs.setLang(lang); DB.prefs.setTheme(theme); DB.prefs.setOnboarded(); DB.notif.setAsked();
    applyLang(lang); applyTheme(theme); hideAuthGate();
    document.getElementById('onboard-gate')?.remove();
    window.__cnSession = Cloud.getSession;
    navigate('home');
  }, { lang, theme });
  const ev = (fn, arg) => page.evaluate(fn, arg);
  return { ctx, page, ev, errors, logs, guard, lang, theme };
}

// The connector's three calls, stubbed and counted; the session's memo emptied.
const install = (kit, cfg) => kit.ev((cfg) => {
  window.__cn = { calls: { status: 0, newKey: [], revoke: [] }, status: cfg.status, newKey: cfg.newKey || { ok: false, code: 'error' }, revoke: cfg.revoke || { ok: true } };
  Cloud.getSession = window.__cnSession;
  Cloud.connectorStatus = async () => { window.__cn.calls.status++; return JSON.parse(JSON.stringify(window.__cn.status)); };
  Cloud.connectorNewKey = async (scope) => { window.__cn.calls.newKey.push(scope); return { ...window.__cn.newKey }; };
  Cloud.connectorRevoke = async (scope) => { window.__cn.calls.revoke.push(scope); return { ...window.__cn.revoke }; };
  connectorKnown = null; connectorAsking = null; connectorBusy = false;
}, cfg);
const set = (kit, field, value) => kit.ev(({ field, value }) => { window.__cn[field] = value; }, { field, value });
const calls = (kit) => kit.ev(() => JSON.parse(JSON.stringify(window.__cn.calls)));
// A clean Settings: nothing in #modal-root, no toast.
const toSettings = async (kit) => {
  await kit.ev(() => {
    try { closeModal(); } catch (_) {}
    hideToast();
    navStack = [{ view: 'home', context: {} }];
    navigate('home', {}, { fromPop: true });
    navigate('settings');
  });
  await kit.page.waitForFunction(() => !document.querySelector('#modal-root .modal-overlay'), null, { timeout: 3000 }).catch(() => {});
};
const rowUp = (kit) => kit.page.waitForSelector('#connector-row', { timeout: 3000 });
const up = (kit) => kit.ev((sel) => !!document.querySelector(sel), LIVE);
const gone = (kit) => kit.page.waitForFunction((sel) => !document.querySelector(sel), LIVE, { timeout: 3000 }).then(() => true, () => false);
const toastIs = (kit, text) => kit.page.waitForFunction((x) => { const el = document.querySelector('.toast.show'); return !!el && (el.querySelector('.toast-msg') || el).textContent.trim() === x; }, text, { timeout: 3000 }).then(() => true, () => false);
const tr = (kit, key) => kit.ev((k) => t(k), key);
const pause = (kit, ms) => kit.page.waitForTimeout(ms);
const sheetUp = (kit) => kit.page.waitForSelector(LIVE + ' [data-cn-link]', { timeout: 3000 });
const keyUp = (kit) => kit.page.waitForSelector(LIVE + ' #cn-key', { timeout: 3000 });
const confirmUp = (kit) => kit.page.waitForSelector(LIVE + ' .confirm-dialog', { timeout: 3000 });
// 380 ms: past the backdrop's own 350 ms rule and the sheet's rise.
const openSheet = async (kit) => { await kit.page.locator('#connector-row').click(); await sheetUp(kit); await pause(kit, 380); };
const dialogName = (kit) => kit.ev((sel) => { const d = document.querySelector(sel + ' [role="dialog"]'); const n = d && document.getElementById(d.getAttribute('aria-labelledby') || ''); return n ? n.textContent.trim() : null; }, LIVE);
const confirmWords = (kit) => kit.ev((sel) => { const o = document.querySelector(sel); return [o.querySelector('.confirm-title').textContent.trim(), o.querySelector('.confirm-text').textContent.trim(), o.querySelector('[data-ok]').textContent.trim()]; }, LIVE);
// One link's block as the owner reads it: its title, its state lines, its buttons.
const block = (kit, scope) => kit.ev(({ sel, scope }) => {
  const b = document.querySelector(sel + ` [data-cn-link="${scope}"]`);
  if (!b) return null;
  return {
    title: b.querySelector('h3').textContent.trim(),
    states: [...b.querySelectorAll('[data-cn-state]')].map((x) => x.textContent.trim()),
    buttons: [...b.querySelectorAll('button')].map((x) => [x.dataset.cnMake ? 'make' : x.dataset.cnRemake ? 'remake' : x.dataset.cnRevoke ? 'revoke' : '?', x.textContent.trim()]),
  };
}, { sel: LIVE, scope });
// What a dated line must read, by the app's own day and formatter.
const dated = (kit, key, at) => kit.ev(({ key, at }) => t(key).replace('{date}', formatDateShort(dayOfTimestamp(at))), { key, at });
const rowSub = (kit) => kit.ev(() => { const s = document.querySelector('#connector-row .settings-action-sub'); return s ? s.textContent.trim() : null; });
const makeKey = async (kit) => {
  await openSheet(kit);
  await kit.page.locator(LIVE + ' [data-cn-make="full"]').click();
  await keyUp(kit);
  await pause(kit, 380);
};
const done = async (kit) => { await kit.page.locator(LIVE + ' [data-close]').click(); assert.ok(await gone(kit), '«تم» closes the key sheet'); };

const CASES = [
  ['the row is absent while the account may not link and nothing is linked; signed out nothing is asked', async (kit) => {
    await install(kit, { status: S.off });
    await toSettings(kit);
    await kit.page.waitForFunction(() => window.__cn.calls.status >= 1, null, { timeout: 3000 });
    await pause(kit, 80);
    assert.deepEqual(await kit.ev(() => { const s = document.getElementById('connector-slot'); return { slot: !!s, kids: s ? s.childElementCount : -1, row: !!document.getElementById('connector-row') }; }),
      { slot: true, kids: 0, row: false }, 'the container stays empty: no row, no hidden row');
    await install(kit, { status: S.none });
    await kit.ev(() => { Cloud.getSession = async () => null; });
    await toSettings(kit);
    await pause(kit, 200);
    assert.equal((await calls(kit)).status, 0, 'signed out, connector_status is never asked');
    assert.equal(await kit.page.locator('#connector-row').count(), 0, 'and no row is drawn');
    // A Cloud without the connector's methods (an older stub): Settings draws, no throw.
    await kit.ev(() => { Cloud.getSession = window.__cnSession; delete Cloud.connectorStatus; });
    const before = kit.errors.length;
    await toSettings(kit);
    await pause(kit, 120);
    assert.equal(kit.errors.length, before, 'no page error from a Cloud that lacks connectorStatus');
    assert.equal(await kit.page.locator('#connector-row').count(), 0);
  }],
  ['the owner sees the row; it is asked once per session and a re-render draws it at once', async (kit) => {
    await install(kit, { status: S.none });
    await toSettings(kit);
    await rowUp(kit);
    assert.deepEqual(await kit.ev(() => {
      const r = document.getElementById('connector-row');
      return { tag: r.tagName, title: r.querySelector('.settings-action-title').textContent.trim(), sub: r.querySelector('.settings-action-sub').textContent.trim(), after: r.closest('#connector-slot').previousElementSibling.id };
    }), { tag: 'BUTTON', title: await tr(kit, 'cn_row'), sub: await tr(kit, 'cn_row_off'), after: 'account-section' }, 'a button «ربط Claude» / «غير مربوط», right under the account');
    assert.equal(await kit.ev(() => { const el = document.querySelector('.view[data-view="settings"]'); renderSettings(el); return !!el.querySelector('#connector-row'); }), true,
      'a re-render (a toggle) draws the known row in the same task: it never blinks out');
    await toSettings(kit);
    await rowUp(kit);
    await pause(kit, 80);
    assert.equal((await calls(kit)).status, 1, 'three renders, one connector_status');
  }],
  ['a demoted owner who still has a link keeps the row, and may only cancel it', async (kit) => {
    await install(kit, { status: S.demoted });
    await toSettings(kit);
    await rowUp(kit);
    assert.equal(await rowSub(kit), await dated(kit, 'cn_row_on', S.demoted.links.full.created_at), 'the row says since when');
    assert.equal(await kit.ev(() => document.querySelector('#connector-row .settings-action-sub .num') !== null), true, 'the date is a figure');
    await openSheet(kit);
    assert.deepEqual((await block(kit, 'full')).buttons, [['revoke', await tr(kit, 'cn_revoke')]], 'the linked block offers the cancel alone');
    assert.deepEqual(await block(kit, 'suggest'), { title: await tr(kit, 'cn_suggest_t'), states: [await tr(kit, 'cn_row_off')], buttons: [] }, 'the other block cannot be made');
    assert.equal(await kit.page.locator(LIVE + ' [data-cn-make], ' + LIVE + ' [data-cn-remake]').count(), 0, 'nothing in the sheet makes a key');
  }],
  ['the sheet: nothing linked offers a key per link; both linked show dates, use and the waiting line', async (kit) => {
    await install(kit, { status: S.none });
    await toSettings(kit);
    await rowUp(kit);
    await openSheet(kit);
    assert.equal(await dialogName(kit), await tr(kit, 'cn_row'), 'the dialog is named by its title');
    assert.deepEqual(await block(kit, 'full'), { title: await tr(kit, 'cn_full_t'), states: [await tr(kit, 'cn_row_off')], buttons: [['make', await tr(kit, 'cn_make')]] });
    assert.deepEqual(await block(kit, 'suggest'), { title: await tr(kit, 'cn_suggest_t'), states: [await tr(kit, 'cn_row_off')], buttons: [['make', await tr(kit, 'cn_make')]] });
    const texts = await kit.ev((sel) => document.querySelector(sel).textContent, LIVE);
    for (const k of ['cn_intro', 'cn_persist', 'cn_full_d', 'cn_suggest_d']) assert.ok(texts.includes(await tr(kit, k)), k + ' is on the sheet');
    assert.equal(await kit.page.locator(LIVE + ' [data-cn-waiting]').count(), 0, 'nothing waits: no waiting line');
    await set(kit, 'status', S.both);
    await toSettings(kit);
    await rowUp(kit);
    await openSheet(kit);
    const L = S.both.links;
    assert.deepEqual(await block(kit, 'full'), { title: await tr(kit, 'cn_full_t'), states: [await dated(kit, 'cn_row_on', L.full.created_at), await dated(kit, 'cn_used', L.full.used_at)], buttons: [['remake', await tr(kit, 'cn_remake')], ['revoke', await tr(kit, 'cn_revoke')]] });
    assert.deepEqual(await block(kit, 'suggest'), { title: await tr(kit, 'cn_suggest_t'), states: [await dated(kit, 'cn_row_on', L.suggest.created_at), await tr(kit, 'cn_unused')], buttons: [['remake', await tr(kit, 'cn_remake')], ['revoke', await tr(kit, 'cn_revoke')]] });
    assert.equal(await kit.ev((sel) => { const w = document.querySelector(sel + ' [data-cn-waiting]'); return w ? w.textContent.trim() : null; }, LIVE), await tr(kit, 'cn_waiting'), 'records wait: the line says so, with no figure');
    assert.equal(await rowSub(kit), await dated(kit, 'cn_row_on', L.full.created_at), 'the row behind took the same answer: since the older link');
  }],
  ['a new key is shown once, in a sheet whose only exit is «تم», and leaves nothing behind', async (kit) => {
    await install(kit, { status: S.none, newKey: { ok: true, key: KEY } });
    await toSettings(kit);
    await rowUp(kit);
    await makeKey(kit);
    assert.deepEqual((await calls(kit)).newKey, ['full'], 'one key, for the link that was tapped');
    assert.equal(await dialogName(kit), await tr(kit, 'cn_key_title'));
    const st = await kit.ev(({ sel, key }) => {
      const o = document.querySelector(sel), k = o.querySelector('#cn-key'), a = o.querySelector('#cn-addr');
      return { dismissible: o.dataset.dismissible, key: k.value === key, keyRo: k.readOnly, addrOk: a.value === Cloud.connectorUrl() && a.value.length > 0, addrRo: a.readOnly, closes: [...o.querySelectorAll('[data-close]')].map((b) => b.textContent.trim()), iconBtn: o.querySelectorAll('.icon-btn').length, inHtml: o.outerHTML.includes(key) };
    }, { sel: LIVE, key: KEY });
    assert.deepEqual(st, { dismissible: '0', key: true, keyRo: true, addrOk: true, addrRo: true, closes: [await tr(kit, 'cn_done')], iconBtn: 0, inHtml: false },
      'the address and the key in read-only fields; «تم» the one way out; the key in the field, never in the markup');
    const texts = await kit.ev((sel) => document.querySelector(sel).textContent, LIVE);
    for (const k of ['cn_key_note', 'cn_addr', 'cn_key', 'cn_clip', 'cn_howto']) assert.ok(texts.includes(await tr(kit, k)), k + ' is on the key sheet');
    // Every door but «تم».
    await kit.page.keyboard.press('Escape');
    await pause(kit, 80);
    assert.equal(await up(kit), true, 'Escape does nothing');
    const onBackdrop = await kit.ev((sel) => document.elementFromPoint(187, 6) === document.querySelector(sel), LIVE);
    if (onBackdrop) await kit.page.mouse.click(187, 6);
    else await kit.ev((sel) => { document.querySelector(sel).dispatchEvent(new MouseEvent('click', { bubbles: true })); }, LIVE);
    await pause(kit, 80);
    assert.equal(await up(kit), true, 'the backdrop does nothing');
    const back = await kit.ev(() => { const depth = navStack.length; return { handled: goBack(), same: navStack.length === depth }; });
    assert.deepEqual(back, { handled: true, same: true }, 'Back is swallowed (the APK does not exit) and the screen stays');
    assert.equal(await up(kit), true, 'Back does nothing');
    const box = await kit.ev((sel) => { const r = document.querySelector(sel + ' .modal').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 7 }; }, LIVE);
    await kit.page.mouse.move(box.x, box.y);
    await kit.page.mouse.down();
    for (let i = 1; i <= 8; i++) await kit.page.mouse.move(box.x, box.y + i * 25);
    await kit.page.mouse.up();
    await pause(kit, 400);
    assert.equal(await up(kit), true, 'a drag does not throw it away');
    assert.equal(await kit.ev((key) => document.getElementById('cn-key').value === key, KEY), true, 'and the key is still there to copy');
    await done(kit);
    await pause(kit, 420);   // past the sheet's exit
    assert.deepEqual(await kit.ev((key) => ({ html: document.documentElement.outerHTML.includes(key), field: [...document.querySelectorAll('input, textarea')].some((i) => i.value.includes(key)) }), KEY),
      { html: false, field: false }, 'once answered, the key is nowhere in the page');
    assert.equal(kit.logs.some((l) => l.includes(KEY)), false, 'and it was never written to the console');
  }],
  ['copying: the clipboard, else the fallback; a failure says so and selects the text; the labels never change', async (kit) => {
    await install(kit, { status: S.none, newKey: { ok: true, key: KEY } });
    await toSettings(kit);
    await rowUp(kit);
    await makeKey(kit);
    const labels = () => kit.ev((sel) => [...document.querySelectorAll(sel + ' [data-cn-copy]')].map((b) => b.textContent.trim()), LIVE);
    const want = [await tr(kit, 'cn_copy_addr'), await tr(kit, 'cn_copy_key')];
    assert.deepEqual(await labels(), want);
    try {
      await kit.ev(() => { window.__cnClip = []; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (s) => { window.__cnClip.push(s); } } }); });
      await kit.page.locator(LIVE + ' [data-cn-copy="cn-key"]').click();
      assert.ok(await toastIs(kit, await tr(kit, 'cn_copied')), 'a copy says «Copied»');
      await kit.page.locator(LIVE + ' [data-cn-copy="cn-addr"]').click();
      await pause(kit, 60);
      assert.deepEqual(await kit.ev((key) => [window.__cnClip[0] === key, window.__cnClip[1] === Cloud.connectorUrl(), window.__cnClip.length], KEY), [true, true, 2], 'each button copies its own field');
      assert.deepEqual(await labels(), want, 'and its label does not change');
      // The clipboard refuses: the field itself is selected and copied.
      await kit.ev(() => {
        window.__cnExec = [];
        window.__cnExecOk = true;
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('denied'); } } });
        document.execCommand = (c) => { const a = document.activeElement; window.__cnExec.push([c, a && a.id, a && a.value.slice(a.selectionStart, a.selectionEnd)]); return window.__cnExecOk; };
        hideToast();
      });
      await kit.page.locator(LIVE + ' [data-cn-copy="cn-key"]').click();
      assert.ok(await toastIs(kit, await tr(kit, 'cn_copied')), 'the fallback copy says «Copied» too');
      assert.deepEqual(await kit.ev((key) => window.__cnExec.map((x) => [x[0], x[1], x[2] === key]), KEY), [['copy', 'cn-key', true]], 'the fallback copied the whole key, selected in its field');
      // Both refuse: say so, and leave the text selected to copy by hand.
      await kit.ev(() => { window.__cnExecOk = false; hideToast(); });
      await kit.page.locator(LIVE + ' [data-cn-copy="cn-key"]').click();
      assert.ok(await toastIs(kit, await tr(kit, 'cn_copy_failed')), 'a failed copy says to copy by hand');
      assert.deepEqual(await kit.ev(() => { const a = document.activeElement; return [a.id, a.selectionStart === 0 && a.selectionEnd === a.value.length]; }), ['cn-key', true], 'and the key is left selected');
      assert.deepEqual(await labels(), want, 'the labels never changed');
    } finally {
      await kit.ev(() => { delete navigator.clipboard; delete document.execCommand; });
    }
    await done(kit);
  }],
  ['a new key asks first: Cancel opens the sheet again, Replace shows the new key', async (kit) => {
    await install(kit, { status: S.both, newKey: { ok: true, key: KEY } });
    await toSettings(kit);
    await rowUp(kit);
    await openSheet(kit);
    await kit.page.locator(LIVE + ' [data-cn-remake="full"]').click();
    await confirmUp(kit);
    assert.deepEqual(await confirmWords(kit), [await tr(kit, 'cn_remake_q'), await tr(kit, 'cn_remake_text'), await tr(kit, 'cn_replace')], 'the question, what it costs, «استبدال»');
    assert.deepEqual((await calls(kit)).newKey, [], 'nothing is made by asking');
    await kit.page.locator(LIVE + ' [data-close]').click();
    await sheetUp(kit);
    assert.deepEqual((await calls(kit)).newKey, [], 'Cancel makes nothing and opens the sheet again');
    await pause(kit, 380);
    await kit.page.locator(LIVE + ' [data-cn-remake="full"]').click();
    await confirmUp(kit);
    await kit.page.locator(LIVE + ' [data-ok]').click();
    await keyUp(kit);
    assert.deepEqual((await calls(kit)).newKey, ['full'], 'Replace makes one key for that link');
    assert.equal(await kit.ev((key) => document.getElementById('cn-key').value === key, KEY), true, 'and shows it');
    await pause(kit, 380);
    await done(kit);
  }],
  ['cancelling a link asks first, then says so and opens the sheet again', async (kit) => {
    await install(kit, { status: S.both });
    await toSettings(kit);
    await rowUp(kit);
    await openSheet(kit);
    await kit.page.locator(LIVE + ' [data-cn-revoke="suggest"]').click();
    await confirmUp(kit);
    assert.deepEqual(await confirmWords(kit), [await tr(kit, 'cn_revoke_q'), await tr(kit, 'cn_revoke_text_s'), await tr(kit, 'cn_revoke')], 'the scheduled-tasks link says its own cost (nothing of it waits)');
    await kit.page.locator(LIVE + ' [data-close]').click();
    await sheetUp(kit);
    assert.deepEqual((await calls(kit)).revoke, [], 'Cancel cancels nothing and opens the sheet again');
    await pause(kit, 380);
    const asked = (await calls(kit)).status;
    await kit.page.locator(LIVE + ' [data-cn-revoke="suggest"]').click();
    await confirmUp(kit);
    await set(kit, 'status', { ...S.both, links: { ...S.both.links, suggest: LINK(false, null, null) } });
    await kit.page.locator(LIVE + ' [data-ok]').click();
    await kit.page.waitForFunction(() => window.__cn.calls.revoke.length > 0, null, { timeout: 3000 });
    await sheetUp(kit);
    assert.deepEqual((await calls(kit)).revoke, ['suggest'], 'the confirmation cancels that link');
    assert.ok(await toastIs(kit, await tr(kit, 'cn_revoked')), 'and says so');
    assert.equal((await calls(kit)).status, asked + 1, 'the sheet is asked again');
    assert.deepEqual((await block(kit, 'suggest')).buttons, [['make', await tr(kit, 'cn_make')]], 'and shows the link gone');
  }],
  ['a failed call says cn_failed; offline and signed out say their own', async (kit) => {
    await install(kit, { status: S.none, newKey: { ok: false, code: 'unavailable' } });
    await toSettings(kit);
    await rowUp(kit);
    for (const [code, key] of [['error', 'cn_failed'], ['unavailable', 'cn_failed'], ['offline', 'auth_err_network'], ['signin', 'auth_not_signed']]) {
      await set(kit, 'status', { ok: false, code });
      await kit.ev(() => hideToast());
      await kit.page.locator('#connector-row').click();
      assert.ok(await toastIs(kit, await tr(kit, key)), `a status answer «${code}» says ${key}`);
      assert.equal(await up(kit), false, 'and opens no sheet');
      assert.equal(await kit.page.locator('#connector-row').count(), 1, 'the row stays');
    }
    await set(kit, 'status', S.none);
    await openSheet(kit);
    await kit.ev(() => hideToast());
    await kit.page.locator(LIVE + ' [data-cn-make="full"]').click();
    assert.ok(await toastIs(kit, await tr(kit, 'cn_failed')), 'a key that could not be made says cn_failed');
    await sheetUp(kit);
    assert.equal(await kit.page.locator(LIVE + ' #cn-key').count(), 0, 'no key sheet; the links sheet is back');
    await set(kit, 'status', S.both);
    await set(kit, 'revoke', { ok: false, code: 'error' });
    await toSettings(kit);
    await rowUp(kit);
    await openSheet(kit);
    await kit.page.locator(LIVE + ' [data-cn-revoke="full"]').click();
    await confirmUp(kit);
    await kit.ev(() => hideToast());
    await kit.page.locator(LIVE + ' [data-ok]').click();
    assert.ok(await toastIs(kit, await tr(kit, 'cn_failed')), 'a cancel that failed says cn_failed');
    await sheetUp(kit);
  }],
  ['each link\'s question says what that link costs: the conversations link takes the waiting records, scheduled tasks do not', async (kit) => {
    await install(kit, { status: S.both });
    const want = {
      remake: { full: await tr(kit, 'cn_remake_text'), suggest: await tr(kit, 'cn_remake_text_s') },
      revoke: { full: await tr(kit, 'cn_revoke_text'), suggest: await tr(kit, 'cn_revoke_text_s') },
    };
    assert.notEqual(want.remake.full, want.remake.suggest, 'two different sentences for a new key');
    assert.notEqual(want.revoke.full, want.revoke.suggest, 'and for a cancel');
    for (const act of ['remake', 'revoke']) {
      for (const scope of ['full', 'suggest']) {
        await toSettings(kit);
        await rowUp(kit);
        await openSheet(kit);
        await kit.page.locator(LIVE + ` [data-cn-${act}="${scope}"]`).click();
        await confirmUp(kit);
        assert.equal((await confirmWords(kit))[1], want[act][scope], `${act} ${scope}: ${want[act][scope]}`);
        await kit.page.locator(LIVE + ' [data-close]').click();
        await sheetUp(kit);
        await pause(kit, 380);
      }
    }
    const c = await calls(kit);
    assert.deepEqual([c.newKey, c.revoke], [[], []], 'asking made and cancelled nothing');
  }],
  ['«إنشاء» is pressable again whenever its sheet stays: a key that could not be made with a status that failed too, and a press while busy', async (kit) => {
    await install(kit, { status: S.none, newKey: { ok: false, code: 'error' } });
    await toSettings(kit);
    await rowUp(kit);
    await openSheet(kit);
    const make = LIVE + ' [data-cn-make="full"]';
    await set(kit, 'status', { ok: false, code: 'offline' });
    const asked = (await calls(kit)).status;
    await kit.ev(() => hideToast());
    await kit.page.locator(make).click();
    assert.ok(await toastIs(kit, await tr(kit, 'auth_err_network')), 'the sheet could not be asked again, and says so');
    await kit.page.waitForFunction((n) => window.__cn.calls.status > n, asked, { timeout: 3000 });
    await pause(kit, 100);
    assert.deepEqual(await kit.ev((sel) => { const b = document.querySelector(sel); return b ? [b.disabled, b.isConnected] : null; }, make), [false, true], 'the same sheet stays, and its button is pressable');
    await kit.page.locator(make).click();
    await kit.page.waitForFunction(() => window.__cn.calls.newKey.length === 2, null, { timeout: 3000 });
    assert.deepEqual((await calls(kit)).newKey, ['full', 'full'], 'a second press asks again');
    await pause(kit, 300);
    // Busy (another connector call is out): the press does nothing, and leaves the button pressable.
    await kit.ev(() => { connectorBusy = true; });
    try {
      await kit.page.locator(make).click();
      await pause(kit, 100);
      assert.equal(await kit.ev((sel) => document.querySelector(sel).disabled, make), false, 'a press while busy leaves the button pressable');
      assert.equal((await calls(kit)).newKey.length, 2, 'and asks nothing');
    } finally { await kit.ev(() => { connectorBusy = false; }); }
  }],
  ['nothing is wider than a 320px screen: the row, the sheet, the question and the key, with larger text', async (kit) => {
    await install(kit, { status: S.both, newKey: { ok: true, key: KEY } });
    await kit.page.setViewportSize({ width: 320, height: 720 });
    await kit.ev(() => { DB.prefs.setTextLg(true); document.body.classList.add('text-lg'); });
    try {
      // Every box inside the screen, and no text spilling out of its own box.
      const measure = (root) => kit.ev((root) => {
        const W = document.documentElement.clientWidth, bad = [];
        if (document.documentElement.scrollWidth > W + 1) bad.push('page scrolls sideways: ' + document.documentElement.scrollWidth + ' > ' + W);
        const els = [...document.querySelectorAll(root)].flatMap((r) => [r, ...r.querySelectorAll('*')]);
        for (const el of els) {
          const r = el.getBoundingClientRect();
          if (!r.width || el.closest('svg')) continue;
          const name = el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).join('.') : '');
          if (r.left < -0.5 || r.right > W + 0.5) bad.push(name + ' [' + Math.round(r.left) + ',' + Math.round(r.right) + ']');
          if (!/^(input|textarea)$/i.test(el.tagName) && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX === 'visible') bad.push(name + ' spills ' + (el.scrollWidth - el.clientWidth) + 'px');
        }
        return bad;
      }, root);
      await toSettings(kit);
      await rowUp(kit);
      assert.deepEqual(await measure('#connector-slot'), [], 'the row at 320px');
      await openSheet(kit);
      assert.deepEqual(await measure(LIVE), [], 'the sheet at 320px');
      await kit.page.locator(LIVE + ' [data-cn-remake="full"]').click();
      await confirmUp(kit);
      assert.deepEqual(await measure(LIVE), [], 'the question at 320px');
      await kit.page.locator(LIVE + ' [data-ok]').click();
      await keyUp(kit);
      await pause(kit, 380);
      assert.deepEqual(await measure(LIVE), [], 'the key sheet at 320px');
      await done(kit);
    } finally {
      await kit.ev(() => { DB.prefs.setTextLg(false); document.body.classList.remove('text-lg'); });
      await kit.page.setViewportSize({ width: 375, height: 812 });
    }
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
  if (failures.length) { console.error(`FAIL  connector UI: ${failures.length} failure(s)`); failures.forEach((f) => console.error('  - ' + f)); process.exitCode = 1; return; }
  console.log(`PASS  connector UI (${passed} cases, AR/dark + EN/light, 375px and 320px): the Settings row only for an account that may link or still has a link, asked once per session and drawn at once on a re-render; the sheet's two links with their states and only the actions each may take; a new key shown once in a sheet whose only exit is «تم» and gone from the page afterwards; copying with the fallback and the failure line under static labels; the new key and the cancel asked first, each question in the words of its own link; a failed call said in words, and «إنشاء» pressable again whenever its sheet stays; nothing wider than 320px`);
}

if (require.main === module) run().catch((e) => { console.error(e); process.exitCode = 1; });
