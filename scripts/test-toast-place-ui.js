// WHERE A TOAST SITS (v437, v443, v444) — in real Chrome.
//
//   node scripts/test-toast-place-ui.js            # ar/dark + en/light, 375 px (and 320 px with larger text where a case says)
//   QA_ONLY=<words> node scripts/test-toast-place-ui.js     # one phrase of a case's name, or several joined by «|»
//
// WHY THIS EXISTS. The toast and the Food tab's floating «+» (#food-fab) shared
// ONE anchor: bottom = the nav + 16 px. Measured 2026-11-17 on v436, in both
// languages: every toast on Food lay on the button for its whole life — ten
// seconds for an Undo — with the button's edge showing past the toast's round
// corner (English, 375 px: the toast [19,671,356,732] on the «+» [16,672,84,732]).
//
// Since v437 a toast on Food sits ABOVE the «+», and this suite holds the whole
// of that sentence, because each half of it was a way to get it wrong:
//   · above the «+», by rectangles, for a plain toast, a long one, a wrapped one and an Undo —
//     and Undo's tap halo (it reaches below the toast) stays off the button;
//   · from its FIRST frame: a food logged from the add sheet, or saved from a
//     sheet, raises its toast while that sheet is still leaving the document;
//   · the end of the Food page keeps its last box clear of the toast, as it was;
//   · ONLY there: Home, the food log and the suggestions page keep the old place;
//   · NOT over a sheet: a sheet opened from Food hides the «+» and has made
//     room for the toast at its old place (styles.css, «the SHEET makes room»),
//     so there the toast must not move — a lifted one lies on the sheet's Save;
//   · while a rest floats the bar's rules decide (below): the «+» itself stands
//     above the bar since v444, and the toast above the «+».
//   · a toast ALREADY on screen follows the sheet: down to the old place when a
//     sheet opens under it, above the «+» again when the sheet has closed.
//
// SINCE v443 THE SAME IS HELD FOR THE FLOATING REST BAR (a rest started in the
// guided run, then another tab: the bar follows, standing on the nav + 16 px as
// the «+» does). The toast's rest rule was still measured from the screen FLOOR —
// right for the sticky bar it was written for, and since v431 gave the guided
// run two rules of its own, used only where the bar floats — so every toast lay
// ON the bar (measured on v436, English at 375 px: a toast [49,671,326,712]
// wholly inside the bar [12,660,363,732]). Now:
//   · above the bar, by rectangles, on Food, Home, Program and the day page,
//     with Undo's tap halo off the bar;
//   · NOT under a sheet: the bar is under the sheet as the «+» is, so the toast
//     is back where the sheet made room for it, and above the bar again from
//     the first frame of the sheet's leaving;
//   · NOT on the guided run, which had two rules of its own until v446.
//
// SINCE v446 ON THE GUIDED RUN A TOAST COMES FROM THE TOP. The owner: «لما أكون
// حاط الوضع الموجه وأنا بتمرن، الإشعارات ما بديها تطلع لي تحت أبدا، خليها تيجي من
// فوق … نبذة صغيرة من فوق، كأنه إشعار طبيعي». There, and for the run's last word
// on the screen it returns to («session saved»): the toast's top edge on the
// reminder bar's own anchor, in the upper half, on neither the floor bar nor the
// rest bar, the back arrow in sight beside it, Undo's tap area grown toward the
// screen's edge, no room kept at a sheet's foot; under a reminder bar or a banner
// that already stands in that lane, and under a bar that arrives later; and the
// next toast off the run is back at the foot. A banner (update, announcement)
// waits there: not on screen while the run is up, at its own place the moment
// the run is left.
//
// SINCE v444 THE «+» IS NOT LEFT UNDER THAT BAR. The floating bar stood on the
// button's own anchor and covered it whole (English at 375 px: the «+»
// [16,672,84,732] inside the bar [12,660,363,732]), so food could not be added
// from the Food tab until the rest ended. The owner's decision: lift it. Now, on
// Food while a rest floats: the «+» stands above the bar, the same size, on the
// same edge, and a tap on it opens the add sheet; the toast sits above the «+»;
// the end of the page keeps its last box clear of both; and when the rest ends
// the «+» is back on its own place.
//
// Every place is read off the screen and compared with the things around it
// (the «+», the nav, the rest bar, the page's last box, the sheet's Save), never
// with a figure copied out of the stylesheet. The harness is the one
// scripts/test-next-target-ui.js uses: the repo over loopback, js/cloud.js as an
// offline stub, every non-loopback request aborted.
//
// Each check was seen failing on an in-memory plant of styles.css (the file on
// disk never written): the «+» cases on v436 as shipped, the rest-bar cases on
// the release before v443, the guided run's on v445 as shipped and on each piece
// of v446 taken out; they are named in docs/RELEASE-NOTES.md under v437, v443
// and v446.
'use strict';

const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { start, fence } = require('./fp/server.js');

const ONLY = (process.env.QA_ONLY || '').split('|').filter(Boolean);
const LIVE = '#modal-root .modal-overlay:not(.is-out)';
// A name long enough that the toast is as wide as a toast gets (max-width 90vw).
const NAME = { ar: 'شاورما دجاج عربي بالثوم', en: 'Chicken shawarma plate' };
const ROW = (name) => ({ name, servings: 1, calories: 300, protein: 20, carbs: 10, fat: 5, source: 'saved' });

// Installed once in the page. Rectangles are [left, top, right, bottom].
const INSTALL = () => {
  window.__qaGeo = (extraSel) => {
    const box = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map((n) => Math.round(n * 10) / 10); };
    const toast = document.getElementById('toast'), act = toast.querySelector('.toast-action');
    // Undo's tap area, off the stylesheet's own figures: the button's box grown by its ::after insets.
    let halo = null;
    if (act) {
      const r = act.getBoundingClientRect(), h = getComputedStyle(act, '::after'), px = (v) => parseFloat(v) || 0;
      halo = [r.left + px(h.left), r.top + px(h.top), r.right - px(h.right), r.bottom - px(h.bottom)].map((n) => Math.round(n * 10) / 10);
    }
    // The lowest thing the page draws: the box whose bottom edge is furthest down the active view.
    let low = null, lowName = '';
    for (const el of document.querySelectorAll('.view.active *')) {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      // >= : of the boxes that end on that edge, the last one in the document names it (the door, not the container around it).
      if (!low || r.bottom >= low.bottom) { low = r; lowName = (el.id && '#' + el.id) || (el.className && String(el.className.baseVal === undefined ? el.className : el.className.baseVal)) || el.tagName; }
    }
    const main = document.querySelector('.main'), fab = document.getElementById('food-fab');
    const mid = fab.getBoundingClientRect(), under = document.elementFromPoint(mid.left + mid.width / 2, mid.top + mid.height / 2);
    return {
      vw: window.innerWidth, vh: window.innerHeight,
      toast: box(toast), cls: toast.className, text: (toast.querySelector('.toast-msg') || toast).textContent.trim(),
      act: box(act), halo,
      fab: getComputedStyle(fab).display === 'none' ? null : box(fab), fabTaps: !!under && (under === fab || fab.contains(under)),
      nav: box(document.getElementById('bottom-nav')),
      low: low ? [low.left, low.top, low.right, low.bottom].map((n) => Math.round(n * 10) / 10) : null, lowName,
      atEnd: !!main && main.scrollTop + main.clientHeight >= main.scrollHeight - 1, scrolls: !!main && main.scrollHeight > main.clientHeight + 1,
      rest: box(document.querySelector('.rest-timer.floating')),
      // The guided run's own: its rest bar while a rest runs (sticky, never floating), its floor bar, and
      // the bar's height as the app measured it when the rest began (--rest-h).
      runBar: box(document.querySelector('.view.active .rest-timer.live:not(.floating)')),
      runNav: box(document.querySelector('.view.active .run-nav')),
      restH: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--rest-h')) || null,
      modal: box(document.querySelector('#modal-root .modal-overlay:not(.is-out) .modal')),
      extra: extraSel ? box(document.querySelector(extraSel)) : null,
      // The guided run's top (v446): its back arrow, and what else may stand in the top lane.
      back: box(document.querySelector('.view.active .back-btn')),
      menu: box(document.querySelector('.view.active .run-ex-menu')),
      banner: box(document.querySelector('.update-banner.show')),
      view: document.body.dataset.view,
    };
  };
  // The toast's bottom edge as the stylesheet anchors it NOW, whatever frame of its slide is on screen.
  window.__qaAnchor = () => {
    const toast = document.getElementById('toast'), fab = document.getElementById('food-fab').getBoundingClientRect();
    return { edge: Math.round((window.innerHeight - parseFloat(getComputedStyle(toast).bottom)) * 10) / 10, fabTop: fab.top, shown: toast.classList.contains('show'), undo: toast.classList.contains('has-action') };
  };
};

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
    DB.prefs.setLang(lang); DB.prefs.setTheme(theme); DB.prefs.setOnboarded(); DB.notif.setAsked(); DB.prefs.setUnit('kg');
    applyLang(lang); applyTheme(theme); hideAuthGate();
    document.getElementById('onboard-gate')?.remove();
    // A target, so Food is its whole dashboard (the ring, the water card, both doors) and the page scrolls.
    DB.nutrition.setTargets({ calories: 2400, protein: 150, carbs: 0, fat: 0 });
    navigate('home');
  }, { lang, theme });
  await page.evaluate(INSTALL);
  const ev = (fn, arg) => page.evaluate(fn, arg);
  return { ctx, page, ev, errors, guard, lang, theme, name: NAME[lang] };
}

// ── the state a case starts from, and the one it leaves ─────────────────────
// No sheet of either kind, no toast, no rest, no food rows on any day (the add
// sheet's «recent» chips are read from them), the Undo ledger empty, the
// ordinary text size, the phone-sized viewport.
const settle = async (kit) => {
  await kit.ev(() => {
    if (window.__qaBarReal) window.showNotifBar = window.__qaBarReal;   // first: nothing below may strand a silenced reminder bar
    try { closeModal(); } catch (_) {}
    const root = document.getElementById('modal-root'); if (root) root.innerHTML = '';
    document.querySelectorAll('.sheet-overlay').forEach((s) => { if (typeof s.__close === 'function') s.__close(); else s.remove(); });
    hideToast();
    try { clearRestTimer(); } catch (_) {}
    try { ntfQueue.length = 0; } catch (_) {}
    document.querySelectorAll('.ntf-bar, #announcement-banner').forEach((b) => b.remove());
    for (const d of Object.keys(STATE.foodLogs)) DB.foodLogs.listForDate(d).slice().forEach((r) => DB.foodLogs.remove(d, r.id));
    DB.foods.list().forEach((f) => DB.foods.remove(f.id));
    DB.undo.clear();
    DB.prefs.setTextLg(false); document.body.classList.remove('text-lg');
    navStack = [{ view: 'home', context: {} }];
    navigate('home', {}, { fromPop: true });
  });
  await kit.page.setViewportSize({ width: 375, height: 812 });
};
const go = async (kit, view, ctx) => {
  await kit.ev(({ view, ctx }) => {
    hideToast();
    navStack = [{ view: 'home', context: {} }];
    navigate('home', {}, { fromPop: true });
    if (view !== 'home') navigate(view, ctx || {});
    document.querySelector('.main').scrollTop = 0;
  }, { view, ctx });
  // The arrival has rested: the page's lowest box has not moved for two polls.
  await kit.page.waitForFunction(() => {
    const k = JSON.stringify(window.__qaGeo().low);
    const same = window.__qaLow === k; window.__qaLow = k; return same;
  }, null, { timeout: 5000, polling: 80 });
};
const food = (kit) => go(kit, 'food');
const small = async (kit) => {
  await kit.page.setViewportSize({ width: 320, height: 640 });
  await kit.ev(() => { DB.prefs.setTextLg(true); document.body.classList.add('text-lg'); });
};

// ── the toasts the cases raise, each the way the app raises it ──────────────
// A plain toast lives 1.8 s; the cases give it eight, so that a slow machine
// measures a toast and not its absence. Its place does not depend on its life.
const plain = (kit, key, name) => kit.ev(({ key, name }) => showToast(t(key).replace('{name}', name), { duration: 8000 }), { key, name: name || '' });
// The app's own Undo: one real write through the one meal write, announced by offerUndo.
const undo = (kit, name) => kit.ev((row) => {
  const r = DB.foodLogs.addMany(todayISO(), [row]);
  if (!r || !r.ok) throw new Error('setup: the row was refused');
  if (!offerUndo(t('fl_recent_logged').replace('{name}', row.name), r)) throw new Error('setup: no Undo was offered');
}, ROW(name || kit.name));
// The same Undo toast, given a minute instead of its ten seconds: for the case that opens and closes two sheets under ONE toast.
const standingUndo = (kit) => kit.ev((name) => showToast(t('fl_recent_logged').replace('{name}', name), { duration: 60000, actionLabel: t('undo'), onAction: () => {} }), kit.name);
// A food eaten yesterday: what the add sheet offers again as a «recent» chip.
const ateYesterday = (kit) => kit.ev((row) => {
  const r = DB.foodLogs.addMany(addDaysISO(todayISO(), -1), [row]);
  if (!r || !r.ok) throw new Error('setup: the seeded row was refused');
  DB.undo.clear();
}, ROW(kit.name));
// On screen, fully drawn, and STILL — then everything around it, read in the same task.
const still = async (kit, extraSel) => (await kit.page.waitForFunction((extraSel) => {
  const el = document.getElementById('toast');
  if (!el.classList.contains('show') || getComputedStyle(el).opacity !== '1') { window.__qaToast = ''; return false; }
  const g = window.__qaGeo(extraSel), k = JSON.stringify(g.toast);
  const same = window.__qaToast === k;
  window.__qaToast = k;
  return same ? g : false;
}, extraSel || '', { timeout: 6000, polling: 50 })).jsonValue();
// A sheet up and still (a sheet still rising would hand a case the rectangle of a frame in flight).
const sheetStill = async (kit, sel) => {
  await kit.page.waitForFunction((sel) => {
    const m = document.querySelector(sel);
    const k = m ? JSON.stringify(m.getBoundingClientRect()) : '';
    const same = !!m && window.__qaSheet === k;
    window.__qaSheet = k;
    return same;
  }, sel, { timeout: 5000, polling: 60 });
};

// ── the top lane (v446) ─────────────────────────────────────────────────────
// THE HOUR THE SUITE RUNS MUST NOT MATTER. The in-app catch-up raises a reminder bar for whatever a fresh
// install has due at that hour, and a bar in the top lane moves a toast under it (that is the rule, and it
// has its own case). So a top-lane case silences the app's own bars, and raises the ones it means to.
const quiet = (kit) => kit.ev(() => {
  window.__qaBarReal = window.__qaBarReal || window.showNotifBar;
  window.showNotifBar = () => {};
  ntfQueue.length = 0;
  document.querySelectorAll('.ntf-bar').forEach((b) => b.remove());
});
const raiseBar = (kit, channel) => kit.ev((channel) => window.__qaBarReal({ channel, title: 'QA reminder', body: 'QA body' }), channel);
// A box of the top lane AT REST: the same rectangle on two polls (a frame near the end of its slide is not its place).
const atRest = async (kit, sel) => (await kit.page.waitForFunction((sel) => {
  const b = document.querySelector(sel);
  if (!b) { window.__qaRest = ''; return false; }
  const r = b.getBoundingClientRect();
  const box = [r.left, r.top, r.right, r.bottom].map((n) => Math.round(n * 10) / 10), k = sel + JSON.stringify(box);
  const same = window.__qaRest === k;
  window.__qaRest = k;
  return same ? box : false;
}, sel, { timeout: 5000, polling: 80 })).jsonValue();
const run = async (kit) => {
  const { id, today } = await kit.ev(() => ({ id: DB.exercises.list()[0].id, today: todayISO() }));
  await go(kit, 'session-run', { date: today, runOnly: [id] });
  await quiet(kit);
  return { id, today };
};
// The reminder bar's own anchor: the safe inset (0 in this page) + 8 px.
const TOP = 8;
function atTop(g, what) {
  assert.ok(/\bfrom-top\b/.test(g.cls), `${what}: the toast is in the top lane (${g.cls})`);
  assert.equal(g.toast[1], TOP, `${what}: its top edge is ${g.toast[1]} px from the top of the screen (the reminder bar's own ${TOP})`);
  assert.ok(g.toast[3] < g.vh / 2, `${what}: it ends in the upper half ${fmt(g.toast)} of a ${g.vh} px screen`);
  assert.ok(g.toast[0] >= 0 && g.toast[2] <= g.vw + 0.5, `${what}: the toast ${fmt(g.toast)} is on the screen (${g.vw} px wide)`);
}

// ── the measures ────────────────────────────────────────────────────────────
const hits = (a, b) => !!a && !!b && a[0] < b[2] - 0.5 && b[0] < a[2] - 0.5 && a[1] < b[3] - 0.5 && b[1] < a[3] - 0.5;
const fmt = (r) => (r ? '[' + r.map((n) => Math.round(n)).join(',') + ']' : 'none');
// ABOVE THE «+»: no shared pixel, a real gap, and no further up than a gap needs to be.
function aboveFab(g, what) {
  assert.ok(g.fab, `setup: the «+» is on screen (${what})`);
  assert.ok(!hits(g.toast, g.fab), `${what}: the toast ${fmt(g.toast)} lies on the «+» ${fmt(g.fab)}`);
  const gap = Math.round((g.fab[1] - g.toast[3]) * 10) / 10;
  assert.ok(gap >= 8 && gap <= 16, `${what}: the toast's bottom edge is ${gap} px above the «+» (wanted 8–16: clear of it, and no further up than that)`);
  assert.ok(g.toast[0] >= 0 && g.toast[2] <= g.vw + 0.5 && g.toast[1] >= 0, `${what}: the toast ${fmt(g.toast)} is on the screen (${g.vw} px wide)`);
  if (g.halo) {
    assert.ok(g.halo[3] > g.act[3], `setup: Undo's tap halo reaches below its button (${what})`);
    assert.ok(!hits(g.halo, g.fab), `${what}: Undo's tap halo ${fmt(g.halo)} reaches the «+» ${fmt(g.fab)}`);
  }
  assert.ok(g.fabTaps, `${what}: a tap on the middle of the «+» reaches the «+»`);
}
// ABOVE THE FLOATING REST BAR: no shared pixel, a real gap, and no further up than a gap needs to be.
function aboveBar(g, what) {
  assert.ok(g.rest, `setup: a rest bar floats here (${what})`);
  assert.ok(!hits(g.toast, g.rest), `${what}: the toast ${fmt(g.toast)} lies on the rest bar ${fmt(g.rest)}`);
  const gap = Math.round((g.rest[1] - g.toast[3]) * 10) / 10;
  assert.ok(gap >= 8 && gap <= 16, `${what}: the toast's bottom edge is ${gap} px above the rest bar (wanted 8–16: clear of it, and no further up than that)`);
  assert.ok(g.toast[0] >= 0 && g.toast[2] <= g.vw + 0.5 && g.toast[1] >= 0, `${what}: the toast ${fmt(g.toast)} is on the screen (${g.vw} px wide)`);
  if (g.halo) {
    assert.ok(g.halo[3] > g.act[3], `setup: Undo's tap halo reaches below its button (${what})`);
    assert.ok(!hits(g.halo, g.rest), `${what}: Undo's tap halo ${fmt(g.halo)} reaches the rest bar ${fmt(g.rest)}`);
  }
}
// THE «+» ABOVE THE FLOATING REST BAR: no shared pixel, a real gap, its own size and edge, and a tap reaches it.
function fabAboveBar(g, kit, what) {
  assert.ok(g.fab && g.rest, `setup: the «+» and a floating rest bar are both on screen (${what})`);
  assert.ok(!hits(g.fab, g.rest), `${what}: the «+» ${fmt(g.fab)} is under the rest bar ${fmt(g.rest)}`);
  const gap = Math.round((g.rest[1] - g.fab[3]) * 10) / 10;
  assert.ok(gap >= 8 && gap <= 16, `${what}: the «+» ends ${gap} px above the rest bar (wanted 8–16: clear of it, and no further up than that)`);
  assert.deepEqual([g.fab[2] - g.fab[0], g.fab[3] - g.fab[1], kit.lang === 'ar' ? g.vw - g.fab[2] : g.fab[0]], [68, 60, 16], `${what}: the «+» keeps its size and its edge`);
  assert.ok(g.fabTaps, `${what}: a tap on the middle of the «+» reaches the «+»`);
}
// THE OLD PLACE: 16 px above the nav's top edge, measured against the nav itself.
function oldPlace(g, what) {
  assert.ok(g.nav, `setup: the nav is on screen (${what})`);
  const gap = Math.round((g.nav[1] - g.toast[3]) * 10) / 10;
  assert.equal(gap, 16, `${what}: the toast's bottom edge is ${gap} px above the nav (it was 16, and is still)`);
}

const CASES = [
  ['Food: a toast sits above the «+», never on it', async (kit) => {
    await food(kit);
    const before = await kit.ev(() => window.__qaGeo());
    // The button itself has not moved or changed size: 68 × 60, 16 px above the nav, 16 px in from the start edge.
    assert.deepEqual([before.fab[2] - before.fab[0], before.fab[3] - before.fab[1], before.nav[1] - before.fab[3], kit.lang === 'ar' ? before.vw - before.fab[2] : before.fab[0]],
      [68, 60, 16, 16], 'the «+» is where it was and the size it was');
    await plain(kit, 'fl_recent_logged', kit.name);
    aboveFab(await still(kit), 'a long plain toast');
    await plain(kit, 'cx_stale');
    aboveFab(await still(kit), 'an error');
    await plain(kit, 'sc_saved');
    aboveFab(await still(kit), 'a short toast');
    await undo(kit);
    const g = await still(kit);
    assert.ok(g.act, 'setup: this toast carries Undo');
    aboveFab(g, 'an Undo');
  }],
  ['Food: a food logged from the add sheet has its Undo above the «+» from the first frame', async (kit) => {
    // The app's own route, start to finish: the «+», the add sheet, a «recent» chip.
    await ateYesterday(kit);
    await food(kit);
    await kit.page.locator('#food-fab').click();
    await kit.page.waitForSelector('.sheet-overlay.open [data-recent]', { timeout: 4000 });
    await sheetStill(kit, '.sheet-overlay.open .add-sheet');
    const first = await kit.ev(() => {
      document.querySelector('.sheet-overlay.open [data-recent]').click();
      const sheet = document.querySelector('.sheet-overlay');
      return Object.assign(window.__qaAnchor(), { leaving: !!sheet && !sheet.classList.contains('open') });
    });
    assert.ok(first.shown && first.undo, 'setup: the chip logged its food and offered Undo');
    assert.ok(first.leaving, 'setup: the add sheet is still in the document, on its way out');
    assert.ok(first.edge <= first.fabTop - 8, `in the very task that raised it the Undo is anchored above the «+» (its bottom edge at ${first.edge}, the «+» from ${first.fabTop}): no frame of it on the button`);
    aboveFab(await still(kit), 'the Undo, at rest');
  }],
  ['Food: a toast raised as a sheet closes is above the «+» from the first frame', async (kit) => {
    // The manual entry's own Save: it closes the sheet and says «added» in one task.
    await food(kit);
    await kit.ev(() => openManualFoodEntry(null, () => {}));
    await kit.page.waitForSelector(LIVE + ' #mf-save', { timeout: 4000 });
    await sheetStill(kit, LIVE + ' .modal');
    await kit.page.locator(LIVE + ' #mf-name').fill('QA oats');
    await kit.page.locator(LIVE + ' #mf-cal').fill('300');
    const first = await kit.ev(() => {
      document.getElementById('mf-save').click();
      return Object.assign(window.__qaAnchor(), { leaving: !!document.querySelector('#modal-root .modal-overlay.is-out') });
    });
    assert.ok(first.shown, 'setup: Save said so in a toast');
    assert.ok(first.leaving, 'setup: the sheet is still in the document, on its way out');
    assert.ok(first.edge <= first.fabTop - 8, `in the very task that raised it the toast is anchored above the «+» (its bottom edge at ${first.edge}, the «+» from ${first.fabTop})`);
  }],
  ['the end of the Food page: the toast above the «+» clears the page\'s last box', async (kit) => {
    for (const size of ['375', '320']) {
      if (size === '320') await small(kit);
      await food(kit);
      await kit.ev(() => { const m = document.querySelector('.main'); m.scrollTop = m.scrollHeight; });
      await undo(kit);
      const g = await still(kit);
      const at = `${size} px${size === '320' ? ', larger text' : ''}`;
      assert.ok(g.scrolls && g.atEnd, `setup: the Food page scrolls, and it is at its end (${at})`);
      aboveFab(g, `an Undo at the end of the page (${at})`);
      assert.ok(g.low[3] <= g.toast[1] + 0.5, `${at}: the page's last box (${g.lowName}, down to ${Math.round(g.low[3])}) ends above the toast (from ${Math.round(g.toast[1])}): nothing of the page is under it`);
      await kit.ev(() => hideToast());
    }
  }],
  ['another view keeps the toast where it was: Home, the food log, the suggestions page', async (kit) => {
    const today = await kit.ev(() => todayISO());
    for (const [view, ctx] of [['home'], ['foodlog', { date: today }], ['suggestions']]) {
      await go(kit, view, ctx);
      await plain(kit, 'fl_recent_logged', kit.name);
      const g = await still(kit);
      assert.equal(g.view, view, `setup: this is «${view}»`);
      assert.equal(g.fab, null, `setup: «${view}» has no floating «+»`);
      oldPlace(g, `on «${view}»`);
    }
  }],
  ['a sheet over Food keeps the toast where the sheet made room for it', async (kit) => {
    for (const size of ['375', '320']) {
      if (size === '320') await small(kit);
      const at = `${size} px${size === '320' ? ', larger text' : ''}`;
      await food(kit);
      await kit.ev(() => openManualFoodEntry(null, () => {}));
      await kit.page.waitForSelector(LIVE + ' #mf-save', { timeout: 4000 });
      await sheetStill(kit, LIVE + ' .modal');
      // Typed work, then a way out: the sheet refuses once and says why, in a toast that stands.
      await kit.page.locator(LIVE + ' #mf-name').fill('QA');
      await kit.ev(() => requestClose());
      let g = await still(kit, LIVE + ' #mf-save');
      assert.ok(g.modal && /holds-sheet/.test(g.cls), `setup: the sheet is still open under its instruction (${at})`);
      oldPlace(g, `the unsaved-changes instruction over a sheet (${at})`);
      // The sheet's Save is scrolled to its resting place before it is compared with the toast.
      await kit.ev((sel) => { const m = document.querySelector(sel); m.scrollTop = m.scrollHeight; }, LIVE + ' .modal');
      g = await still(kit, LIVE + ' #mf-save');
      assert.ok(g.extra && !hits(g.toast, g.extra), `${at}: the instruction ${fmt(g.toast)} lies on the sheet's Save ${fmt(g.extra)}`);
      // An Undo over the same sheet, clean again. A SHORT name: the sheet makes room for a toast of
      // two lines (styles.css says so), and a long name under a wide fallback font (as CI drew the app before 2026-11-22)
      // needs three — seen with the whole app forced into Courier New. That limit is the sheet's and
      // is older than this suite; what is held here is the toast's place.
      await kit.page.locator(LIVE + ' #mf-name').fill('');
      await undo(kit, 'QA');
      g = await still(kit, LIVE + ' #mf-save');
      assert.ok(g.modal && g.act, `setup: an Undo over the open sheet (${at})`);
      oldPlace(g, `an Undo over a sheet (${at})`);
      await kit.ev((sel) => { const m = document.querySelector(sel); m.scrollTop = m.scrollHeight; }, LIVE + ' .modal');
      g = await still(kit, LIVE + ' #mf-save');
      assert.ok(g.extra && !hits(g.toast, g.extra), `${at}: the Undo ${fmt(g.toast)} lies on the sheet's Save ${fmt(g.extra)}`);
      await kit.ev(() => { closeModal(); hideToast(); });
      await kit.page.waitForFunction(() => !document.querySelector('#modal-root .modal-overlay'), null, { timeout: 4000 });
    }
  }],
  ['the add sheet over Food keeps the toast where it was', async (kit) => {
    await food(kit);
    await kit.page.locator('#food-fab').click();
    await kit.page.waitForSelector('.sheet-overlay.open .add-sheet', { timeout: 4000 });
    await sheetStill(kit, '.sheet-overlay.open .add-sheet');
    await plain(kit, 'sc_failed');
    const g = await still(kit);
    assert.equal(await kit.ev(() => !!document.querySelector('.sheet-overlay.open')), true, 'setup: the add sheet is open under the toast');
    oldPlace(g, 'a toast over the add sheet');
  }],
  ['a sheet opened under a standing Undo takes it back to its old place, and closing the sheet lifts it again', async (kit) => {
    // The toast is already on screen each time: its place has to follow the sheet, both ways and for both kinds of sheet.
    await food(kit);
    await standingUndo(kit);
    aboveFab(await still(kit), 'the standing Undo, before any sheet');
    // The «+» itself, tapped under the Undo: the add sheet rises over Food.
    await kit.page.locator('#food-fab').click();
    await kit.page.waitForSelector('.sheet-overlay.open .add-sheet', { timeout: 4000 });
    await sheetStill(kit, '.sheet-overlay.open .add-sheet');
    let g = await still(kit);
    assert.ok(g.act, 'setup: the Undo is still on screen over the add sheet');
    oldPlace(g, 'the standing Undo, once the add sheet is open');
    await kit.ev(() => document.querySelector('.sheet-overlay').__close());
    await kit.page.waitForFunction(() => !document.querySelector('.sheet-overlay'), null, { timeout: 4000 });
    aboveFab(await still(kit), 'the standing Undo, once the add sheet has closed');
    await kit.ev(() => openManualFoodEntry(null, () => {}));
    await kit.page.waitForSelector(LIVE + ' #mf-save', { timeout: 4000 });
    await sheetStill(kit, LIVE + ' .modal');
    g = await still(kit);
    assert.ok(g.act && g.modal, 'setup: the Undo is still on screen over the sheet');
    oldPlace(g, 'the standing Undo, once a sheet is open');
    await kit.ev(() => closeModal());
    await kit.page.waitForFunction(() => !document.querySelector('#modal-root .modal-overlay'), null, { timeout: 4000 });
    aboveFab(await still(kit), 'the standing Undo, once the sheet has closed');
  }],
  ['a rest floating over a view: the toast sits above the rest bar, never on it', async (kit) => {
    const today = await kit.ev(() => todayISO());
    // 375 px on the four views a rest is carried to; 320 px with larger text (a taller bar, a wrapped toast) on two.
    for (const [size, views] of [['375', [['food'], ['home'], ['workouts'], ['session-day', { date: today }]]], ['320', [['food'], ['home']]]]) {
      if (size === '320') await small(kit);
      const at = `${size} px${size === '320' ? ', larger text' : ''}`;
      await food(kit);
      // Off the guided screen a started rest FLOATS (startRestTimer's own branch), and it follows the user from view to view.
      await kit.ev(() => startRestTimer(90, 0, null, null));
      const seen = {};
      for (const [view, ctx] of views) {
        await go(kit, view, ctx);
        await standingUndo(kit);
        const g = await still(kit);
        assert.ok(g.view === view && g.act, `setup: an Undo on «${view}» (${at})`);
        if (view === 'food') aboveFab(g, `an Undo on «food», a rest floating (${at})`);
        else aboveBar(g, `an Undo on «${view}» (${at})`);
        seen[view] = g.toast;
      }
      // Food has one thing more above the bar, the «+» (the next case): its toast is higher than Home's by what clears the button.
      assert.ok(seen.food[3] < seen.home[3] - 8, `setup: on Food the toast sits higher than on Home, the «+» being under it (${at})`);
      await kit.ev(() => { hideToast(); clearRestTimer(); });
    }
  }],
  ['a rest floating over Food: the «+» stands above the rest bar, and the toast above the «+»', async (kit) => {
    for (const size of ['375', '320']) {
      if (size === '320') await small(kit);
      const at = `${size} px${size === '320' ? ', larger text' : ''}`;
      await food(kit);
      await kit.ev(() => startRestTimer(90, 0, null, null));
      await food(kit);
      let g = await kit.ev(() => window.__qaGeo());
      fabAboveBar(g, kit, `on arriving at Food (${at})`);
      // The toasts of the Food tab, each above the «+» and so above the bar under it.
      await plain(kit, 'fl_recent_logged', kit.name);
      g = await still(kit);
      aboveFab(g, `a plain toast, a rest floating (${at})`);
      assert.ok(!hits(g.toast, g.rest), `${at}: the toast ${fmt(g.toast)} lies on the rest bar ${fmt(g.rest)}`);
      await undo(kit);
      g = await still(kit);
      aboveFab(g, `an Undo, a rest floating (${at})`);
      fabAboveBar(g, kit, `under an Undo (${at})`);
      // The end of the page: its last box is clear of the toast and of the «+».
      await kit.ev(() => { const m = document.querySelector('.main'); m.scrollTop = m.scrollHeight; });
      await standingUndo(kit);
      g = await still(kit);
      assert.ok(g.scrolls && g.atEnd, `setup: the Food page is at its end (${at})`);
      aboveFab(g, `an Undo at the end of the page, a rest floating (${at})`);
      assert.ok(g.low[3] <= g.toast[1] + 0.5 && g.low[3] <= g.fab[1] + 0.5, `${at}: the page's last box (${g.lowName}, down to ${Math.round(g.low[3])}) ends above the toast (from ${Math.round(g.toast[1])}) and above the «+» (from ${Math.round(g.fab[1])})`);
      await kit.ev(() => hideToast());
      // The button does its work from there: a real tap opens the add sheet.
      await kit.page.locator('#food-fab').click({ timeout: 3000 });
      await kit.page.waitForSelector('.sheet-overlay.open .add-sheet', { timeout: 4000 });
      await kit.ev(() => document.querySelector('.sheet-overlay').__close());
      await kit.page.waitForFunction(() => !document.querySelector('.sheet-overlay'), null, { timeout: 4000 });
      // The rest ends: the «+» is back on its own place, 16 px above the nav, and the toast above it.
      await kit.ev(() => stopRestTimer());
      await plain(kit, 'fl_recent_logged', kit.name);
      g = await still(kit);
      assert.ok(!g.rest, `setup: no rest bar is left (${at})`);
      assert.equal(Math.round((g.nav[1] - g.fab[3]) * 10) / 10, 16, `${at}: with the rest over, the «+» is back 16 px above the nav`);
      aboveFab(g, `a toast once the rest is over (${at})`);
      await kit.ev(() => hideToast());
    }
  }],
  ['a sheet over a floating rest keeps the toast where the sheet made room for it, and gives it back above the bar', async (kit) => {
    await food(kit);
    await kit.ev(() => startRestTimer(90, 0, null, null));
    // The bar is under the sheet as the «+» is: the toast belongs where the sheet made room for it.
    await kit.ev(() => openManualFoodEntry(null, () => {}));
    await kit.page.waitForSelector(LIVE + ' #mf-save', { timeout: 4000 });
    await sheetStill(kit, LIVE + ' .modal');
    await kit.page.locator(LIVE + ' #mf-name').fill('QA');
    await kit.ev(() => requestClose());
    let g = await still(kit, LIVE + ' #mf-save');
    assert.ok(g.modal && g.rest && /holds-sheet/.test(g.cls), 'setup: a sheet is open over a floating rest, under its instruction');
    oldPlace(g, 'the unsaved-changes instruction over a sheet, a rest floating');
    await kit.ev((sel) => { const m = document.querySelector(sel); m.scrollTop = m.scrollHeight; }, LIVE + ' .modal');
    g = await still(kit, LIVE + ' #mf-save');
    assert.ok(g.extra && !hits(g.toast, g.extra), `a rest floating: the instruction ${fmt(g.toast)} lies on the sheet's Save ${fmt(g.extra)}`);
    // The sheet's own Save closes it and says «added» in one task: above the BAR from that first frame.
    await kit.page.locator(LIVE + ' #mf-name').fill('QA oats');
    await kit.page.locator(LIVE + ' #mf-cal').fill('300');
    const first = await kit.ev(() => {
      document.getElementById('mf-save').click();
      return Object.assign(window.__qaAnchor(), { leaving: !!document.querySelector('#modal-root .modal-overlay.is-out'), barTop: document.querySelector('.rest-timer.floating').getBoundingClientRect().top });
    });
    assert.ok(first.shown && first.leaving, 'setup: Save said so in a toast while its sheet is still leaving');
    assert.ok(first.edge <= first.barTop - 8, `in the very task that raised it the toast is anchored above the rest bar (its bottom edge at ${first.edge}, the bar from ${first.barTop})`);
    assert.ok(first.edge <= first.fabTop - 8, `…and above the «+» that stands over the bar (its bottom edge at ${first.edge}, the «+» from ${first.fabTop})`);
    // The add sheet (inside .app) is a sheet too.
    await kit.ev(() => hideToast());
    await kit.page.waitForFunction(() => !document.querySelector('#modal-root .modal-overlay'), null, { timeout: 4000 });
    await kit.ev(() => openAddSheet(null, () => {}));
    await kit.page.waitForSelector('.sheet-overlay.open .add-sheet', { timeout: 4000 });
    await sheetStill(kit, '.sheet-overlay.open .add-sheet');
    await plain(kit, 'sc_failed');
    g = await still(kit);
    assert.ok(g.rest, 'setup: the rest still floats under the add sheet');
    oldPlace(g, 'a toast over the add sheet, a rest floating');
  }],
  ['on the guided run a toast comes from the top, never the foot: a rest running, an Undo, a sheet open', async (kit) => {
    // A toast at the foot first, so the run's first toast has a lane to CHANGE.
    await kit.ev(() => { showToast('qa', { duration: 60 }); });
    await kit.page.waitForFunction(() => !document.getElementById('toast').classList.contains('show') && getComputedStyle(document.getElementById('toast')).opacity === '0', null, { timeout: 4000 });
    await run(kit);
    await kit.ev(() => startRestTimer(90, 0, null, null));
    // Raised, and read in the same task: where the slide STARTS. The lane is switched with the transition off, so
    // it starts from the top lane's own hidden place, above; left on, the switch itself would start the slide from below.
    const start = await kit.ev(({ name }) => {
      const el = document.getElementById('toast'), was = el.className;
      showToast(t('fl_recent_logged').replace('{name}', name), { duration: 8000 });
      return { was, y: new DOMMatrix(getComputedStyle(el).transform).m42 };
    }, { name: kit.name });
    assert.ok(!/\bfrom-top\b/.test(start.was), `setup: the toast was in the foot lane before the run's first one («${start.was}»)`);
    assert.ok(start.y < 0, `the run's first toast starts its slide from ABOVE its place (translateY ${start.y}), not from the foot lane's hidden place below`);
    let g = await still(kit);
    assert.ok(g.view === 'session-run' && g.runBar && g.runNav && !g.rest, 'setup: the guided run, its own rest bar live and not floating');
    atTop(g, 'a plain toast, a rest running');
    assert.ok(!hits(g.toast, g.runNav) && !hits(g.toast, g.runBar) && g.toast[3] <= g.runBar[1] - 8, `it lies on neither the floor bar ${fmt(g.runNav)} nor the rest bar ${fmt(g.runBar)}: ${fmt(g.toast)}`);
    assert.ok(g.back && g.menu && !hits(g.toast, g.back) && !hits(g.toast, g.menu), `the run's two header corners (back ${fmt(g.back)}, the exercise menu ${fmt(g.menu)}) stay in sight beside the widest toast ${fmt(g.toast)}`);
    // It comes DOWN into view: a hidden toast waits above its place, in its lane (the foot's waits below).
    const hidden = await kit.ev(async () => {
      hideToast();
      await new Promise((r) => setTimeout(r, 450));
      const el = document.getElementById('toast');
      return { y: new DOMMatrix(getComputedStyle(el).transform).m42, cls: el.className };
    });
    assert.ok(hidden.y < 0 && /\bfrom-top\b/.test(hidden.cls), `a leaving toast keeps its lane and waits above its place (translateY ${hidden.y}, «${hidden.cls}»)`);
    // The app's own Undo: its tap area grows toward the screen's edge, not down onto the page.
    await undo(kit);
    g = await still(kit);
    atTop(g, 'an Undo');
    assert.ok(!hits(g.toast, g.back) && !hits(g.toast, g.menu), `both header corners stay in sight beside an Undo ${fmt(g.toast)}`);
    assert.ok(g.halo && g.act && g.halo[1] < g.act[1] - 8 && Math.abs(g.halo[3] - g.act[3]) < 0.6, `Undo's tap area ${fmt(g.halo)} grows ABOVE its button ${fmt(g.act)}, and not below it`);
    // A sheet over the run: the toast is over the scrim, and the sheet keeps no room at its foot for it.
    await kit.ev(() => { hideToast(); openPlateCalc(60, 'kg', () => {}); });
    await kit.page.waitForSelector(LIVE + ' .modal', { timeout: 4000 });
    await sheetStill(kit, LIVE + ' .modal');
    const pad = () => kit.ev((sel) => getComputedStyle(document.querySelector(sel)).paddingBottom, LIVE + ' .modal');
    const bare = await pad();
    await standingUndo(kit);
    g = await still(kit);
    assert.ok(g.modal && g.view === 'session-run', 'setup: a sheet is open over the guided run');
    atTop(g, 'an Undo over a sheet');
    assert.ok(g.toast[3] <= g.modal[1], `…over the scrim ${fmt(g.toast)}, above the sheet ${fmt(g.modal)}`);
    assert.equal(await pad(), bare, `the sheet keeps no room at its foot for a toast that is not there (${bare} with no toast)`);
    // The narrowest screen with larger text: the run's own longest Undo, both corners still in sight. Its height was
    // measured in the app's faces (English: four lines, 106 px; Arabic: two, 64 px): the pill grows, it does not spread.
    await kit.ev(() => { closeModal(); hideToast(); try { clearRestTimer(); } catch (_) {} });
    await small(kit);
    await kit.ev(() => showToast(t('run_carry_updated'), { duration: 8000, actionLabel: t('undo'), onAction: () => {} }));
    g = await still(kit);
    atTop(g, 'the longest Undo at 320 px with larger text');
    assert.ok(g.back && g.menu && !hits(g.toast, g.back) && !hits(g.toast, g.menu), `at 320 px with larger text both header corners (${fmt(g.back)}, ${fmt(g.menu)}) stay in sight beside the longest Undo ${fmt(g.toast)}`);
    assert.ok(g.toast[3] - g.toast[1] <= 110, `…and the pill is ${Math.round(g.toast[3] - g.toast[1])} px tall (measured: 106 at most)`);
  }],
  ['the top lane is shared: a toast stands under a reminder bar that is there, and steps under one that arrives', async (kit) => {
    await run(kit);
    const under = (g, bar) => Math.round((g.toast[1] - bar[3]) * 10) / 10;
    await raiseBar(kit, 'water');
    let bar = await atRest(kit, '.ntf-bar');
    assert.equal(bar[1], TOP, `setup: the reminder bar rests on its anchor (${bar[1]})`);
    await plain(kit, 'fl_recent_logged', kit.name);
    let g = await still(kit);
    assert.ok(/\bfrom-top\b/.test(g.cls) && !hits(g.toast, bar), `a toast raised under a standing bar ${fmt(bar)} does not lie on it: ${fmt(g.toast)}`);
    assert.equal(under(g, bar), 8, `…it stands ${under(g, bar)} px under the bar`);
    // The other order: the toast is up, alone, and a reminder arrives over it.
    await kit.ev(() => { hideToast(); ntfQueue.length = 0; document.querySelectorAll('.ntf-bar').forEach((b) => b.remove()); });
    await plain(kit, 'fl_recent_logged', kit.name);
    g = await still(kit);
    atTop(g, 'alone again');
    await raiseBar(kit, 'supps');
    bar = await atRest(kit, '.ntf-bar');
    g = await still(kit);
    assert.ok(!hits(g.toast, bar), `a bar ${fmt(bar)} arriving over a standing toast does not land on it: ${fmt(g.toast)}`);
    assert.equal(under(g, bar), 8, `…the toast has stepped ${under(g, bar)} px under the bar`);
    // That toast carries a top written for it. The next one, at the foot of another screen, must not: with a top and
    // a bottom both set it would stretch between them, and oldPlace alone (its bottom edge) would not see it.
    await kit.ev(() => { hideToast(); ntfQueue.length = 0; document.querySelectorAll('.ntf-bar').forEach((b) => b.remove()); navStack = [{ view: 'home', context: {} }]; navigate('home', {}, { fromPop: true }); });
    await plain(kit, 'fl_recent_logged', kit.name);
    g = await still(kit);
    assert.ok(!/\bfrom-top\b/.test(g.cls) && g.toast[1] > g.vh / 2 && g.toast[3] - g.toast[1] < 120, `off the run the next toast is whole and at the foot ${fmt(g.toast)}, not stretched from the top («${g.cls}»)`);
    oldPlace(g, 'the next toast off the run, after one that stood under a bar');
  }],
  ['the run\'s last word comes from the top on the screen it returns to, and the next toast there is back at the foot', async (kit) => {
    const { id, today } = await run(kit);
    try {
      const row = '.view.active .run-set-row[data-set="0"]';
      await kit.page.locator(row + ' [data-field="weight"]').fill('60');
      await kit.page.locator(row + ' [data-field="reps"]').fill('8');
      await kit.page.locator(row + ' [data-done]').click();
      await kit.ev(() => { try { clearRestTimer(); } catch (_) {} });
      // One exercise: its Next is «finish», which opens the summary; Save there ends the run.
      await kit.page.locator('.view.active .run-nav [data-next]').click();
      await kit.page.locator('.view.active [data-run-save]').click({ timeout: 4000 });
      let g = await still(kit);
      const saved = await kit.ev(() => t('session_saved'));
      assert.ok(g.view !== 'session-run' && g.text === saved, `setup: the run has ended (${g.view}) and says «${saved}»: «${g.text}»`);
      atTop(g, '«session saved», on the screen the run returns to');
      await plain(kit, 'fl_recent_logged', kit.name);
      g = await still(kit);
      assert.ok(!/\bfrom-top\b/.test(g.cls), `the next toast off the run is not in the top lane (${g.cls})`);
      oldPlace(g, 'the next toast off the run');
      // The run's OTHER late word. A typed field saves itself one task after its blur, and the blur is often the run
      // being left: Back with a figure typed and not ticked. Driven from the page, as Android delivers it (a mouse
      // click would blur the field a task before the navigation, and never show the defect).
      await run(kit);
      const typed = await kit.ev(async () => {
        const f = document.querySelector('.view.active .run-set-row[data-set="0"] [data-field="weight"]');
        f.focus(); f.value = '62.5'; f.dispatchEvent(new Event('input', { bubbles: true }));
        navStack = [{ view: 'home', context: {} }, { view: 'session-run', context: {} }];
        goBack();
        await new Promise((r) => setTimeout(r, 60));
        const el = document.getElementById('toast');
        return { view: document.body.dataset.view, cls: el.className, text: (el.querySelector('.toast-msg') || el).textContent.trim(), want: t('session_updated') };
      });
      assert.ok(typed.view !== 'session-run' && /\bshow\b/.test(typed.cls) && /\bhas-action\b/.test(typed.cls) && typed.text === typed.want, `setup: the run was left with a typed field, and its Undo was raised on ${typed.view}: «${typed.text}» («${typed.cls}»)`);
      g = await still(kit);
      atTop(g, 'the Undo of a field typed as the run was left');
    } finally {
      await kit.ev(({ id, today }) => DB.sessions.listByExercise(id).filter((x) => x.date === today).forEach((x) => DB.sessions.remove(x.id)), { id, today });
    }
  }],
  ['on the guided run a banner waits: not on screen while the run is up, at its own place the moment it is left', async (kit) => {
    // An update or an announcement is not about the set in hand. At the foot it lay on the floor bar until it was
    // answered; at the top it would cover the run's two header corners and the reminder bar whole.
    try {
      await kit.ev(() => {
        try { localStorage.removeItem(VAULT_KEYS.announcement); } catch (_) {}
        showAnnouncementBanner({ announcement_active: true, announcement_en: 'QA announcement', announcement_ar: 'إعلان للتجربة', updated_at: 'qa-toast-place' });
      });
      const nav = () => kit.ev(() => { const r = document.getElementById('bottom-nav').getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; });
      const home = await atRest(kit, '#announcement-banner.show');
      assert.ok(home[3] - home[1] > 20 && home[1] > 812 / 2 && home[3] <= (await nav())[1], `setup: on Home the banner is at the foot ${fmt(home)}, above the nav`);
      await run(kit);
      const onRun = await kit.ev(() => { const b = document.getElementById('announcement-banner'), r = b.getBoundingClientRect(); return { there: !!b, shown: b.classList.contains('show'), w: r.width, h: r.height, seen: getComputedStyle(b).display !== 'none' }; });
      assert.ok(onRun.there && onRun.shown, 'the banner is still in the page, and still wants to be shown');
      assert.ok(!onRun.seen && onRun.w === 0 && onRun.h === 0, `on the guided run it takes no room and paints nothing (${JSON.stringify(onRun)})`);
      // …and a toast there is alone at the top: no banner to stand under.
      await plain(kit, 'fl_recent_logged', kit.name);
      atTop(await still(kit), 'a toast on the run, a banner waiting');
      await kit.ev(() => { hideToast(); navStack = [{ view: 'home', context: {} }]; navigate('home', {}, { fromPop: true }); });
      const back = await atRest(kit, '#announcement-banner.show');
      assert.deepEqual(back, home, `the moment the run is left the banner is at its own place again ${fmt(back)} (it was ${fmt(home)})`);
    } finally {
      await kit.ev(() => { document.querySelectorAll('#announcement-banner').forEach((b) => b.remove()); try { localStorage.removeItem(VAULT_KEYS.announcement); } catch (_) {} });
    }
  }],
  ['at 320 px with larger text a wrapped toast sits above the «+»', async (kit) => {
    await small(kit);
    await food(kit);
    // «Wrapped» is measured, not assumed: against a one-line toast on this same page, with a name
    // long enough (the name twice) to wrap in ANY font — the app's own, or a CI machine's fallback,
    // where the Arabic sentence with the name once fits one line.
    const tall = (g) => g.toast[3] - g.toast[1];
    const long = kit.name + ' ' + kit.name;
    await plain(kit, 'sc_saved');
    const one = await still(kit);
    await plain(kit, 'fl_recent_logged', long);
    let g = await still(kit);
    assert.ok(tall(g) > tall(one) * 1.4, `setup: at this width the toast wraps (${Math.round(tall(g))} px tall; one line is ${Math.round(tall(one))})`);
    aboveFab(g, 'a wrapped toast');
    await undo(kit, long);
    g = await still(kit);
    assert.ok(tall(g) > tall(one) * 1.4, `setup: the Undo wraps too (${Math.round(tall(g))} px tall)`);
    aboveFab(g, 'a wrapped Undo');
  }],
];

async function main() {
  const srv = start('out');
  const origin = await srv.listen();
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const failures = [];
  let passed = 0;
  const t0 = Date.now();
  try {
    for (const [lang, theme] of [['ar', 'dark'], ['en', 'light']]) {
      const kit = await openPage(browser, origin, { lang, theme });
      for (const [name, fn] of CASES) {
        if (ONLY.length && !ONLY.some((words) => name.includes(words))) continue;
        try { await fn(kit); passed++; console.log(`  ok    ${lang}/${theme}  ${name}`); }
        catch (e) { failures.push(`${lang}/${theme}  ${name}: ${e.message}`); console.log(`  FAIL  ${lang}/${theme}  ${name}\n        ${e.message.split('\n')[0]}`); }
        finally { await settle(kit).catch(() => {}); }
      }
      if (kit.errors.length) failures.push(`${lang}/${theme} page errors: ${kit.errors.join(' | ')}`);
      kit.guard.assertContained();
      await kit.ctx.close();
    }
  } finally { await browser.close(); await srv.close(); }
  if (failures.length) { console.error(`FAIL  toast place UI: ${failures.length} failure(s)`); failures.forEach((f) => console.error('  - ' + f)); process.exitCode = 1; return; }
  console.log(`PASS  toast place UI (${passed} cases, AR/dark + EN/light, 375px and 320px with larger text, ${Math.round((Date.now() - t0) / 1000)} s): on Food a toast sits above the «+» and never on it — plain, long, an error, an Undo with its tap halo, wrapped at 320 px — from its first frame when a sheet closes under it, and a standing one follows a sheet down and up again; the end of the Food page keeps its last box clear of it; Home, the food log and the suggestions page keep the old place; over a sheet or the add sheet the toast stays where the sheet made room for it, off its Save; with a rest floating it sits above the rest bar and never on it — Food, Home, Program, the day page — and on Food the «+» stands above that bar, takes a tap there, has the toast above it and the page's last box clear of both, and is back on its place when the rest ends; back where the sheet made room under a sheet, above the bar again from the first frame of its leaving; on the guided run a toast comes from the top and never the foot — a rest running, an Undo with its tap area grown upward, over a sheet that keeps no room for it — under a reminder bar that stands there or arrives, a banner waiting until the run is left, and the run's «session saved» and the Undo of a field typed as it was left from the top on the screen it returns to, the next toast there back at the foot`);
}

if (require.main === module) main().catch((e) => { console.error(e); process.exitCode = 1; });
