// ==========================================================================
// THE VAULT — THE PRESENTATION VOCABULARY
//
// The second file out of js/app.js, and the opposite kind of cut from the
// first. js/food.js was a DOMAIN, chosen for having no lateral edges. This is
// the FLOOR: the bottom of the call graph, the words every view is written in
// — format a number, escape a string, find an element, open a sheet.
//
// THE MEMBERSHIP RULE, and it is a contract, not a convention (see contract 39
// in scripts/check-contracts.js):
//
//   A member of this file may read and write `DB.prefs`, and touch NOTHING
//   else of DB — no Cloud, no Health/Notify/FoodAI/VaultUpdate, no navigate(),
//   no renderView(), no view function.
//
// ⚠️ `DB.prefs` IS THE ONE EXCEPTION, AND IT IS A MEASURED ONE, NOT A LOOPHOLE.
// t() — the single most-called name in the app — reads DB.prefs.get().lang,
// and every weight formatter reads DB.prefs.get().unit. Unit and language ARE
// presentation settings; user DATA is what this file must never reach. A rule
// of "no DB at all" would have been cleaner to say and false to keep, so the
// rule says what is actually true and contract 39 enforces exactly that.
//
// ⚠️ LOADS AFTER js/i18n.js AND js/catalog.js, BEFORE js/food.js AND js/app.js.
// It is safe in both directions for the same reason js/food.js is: every name
// it borrows from another script — I18N, ICONS, DB, startOfWeek — is read at
// CALL time, and its ten top-level bindings all initialise to literals. There
// is not one top-level statement in this file.
//
// WHAT IS DELIBERATELY NOT HERE:
//   setUiLanguage()  — it re-renders. Applying a language is vocabulary;
//                      deciding to repaint is the router's job. applyLang()
//                      moved, setUiLanguage() stayed.
//   vaultBar()       — it reaches the unified search and the undo ledger, so
//                      it is chrome wired to the shell, not a primitive.
//   the ntf bar      — showNotifBar/ntfMount/ntfBindGesture close cleanly, but
//                      exactly one caller opens them (deliver), inside one
//                      domain. A surface with one caller is not shared; it
//                      belongs to the notifications view whenever that moves.
//   isNativeShell()  — one caller, and it sits under exportBackupFile's own
//                      doc comment. Moving it would have split a comment from
//                      the function it documents.
// ==========================================================================

// The glyphs are filled, so there is nothing here to tune: no stroke width, no
// caps, no joins. The per-size stroke bands and the ICON_CAPS exception map that
// used to live here both died with the stroked set — a filled mass keeps its
// weight at any size on its own.
//
// Colour comes from the CONTAINER, not from here: base = currentColor, accent =
// --icon-accent (see the "VAULT Duotone icons" block in styles.css).
// The icon SET is data and lives in js/catalog.js; this is the renderer.
// Same split as t() and js/i18n.js.
function icon(name, size = 20) {
  const path = ICONS[name] || '';
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" aria-hidden="true">${path}</svg>`;
}

// ==========================================================================
// Weight unit conversions — THE ONE kg↔lb RULE (contract 66)
// ==========================================================================
// Weights are stored in kg. A weight SHOWN in lb is rounded to the nearest
// 0.5 lb; one shown in kg to 0.01 (a third decimal is float noise). A value
// TYPED in lb is stored as kg to 0.01. The three primitives take the unit as
// an argument because the session sheet, session-day and the guided run each
// carry a unit of their own that can be switched away from the preference;
// the preference converters below are the same rule with the unit filled in.
// No other file writes KG_TO_LB.
const KG_TO_LB = 2.20462;

function toDisplayWeight(kg, unit) {
  if (unit === 'lb') return Math.round(kg * KG_TO_LB * 2) / 2; // nearest 0.5 lb
  return Math.round(kg * 100) / 100;
}

function toStoredKg(value, unit) {
  if (unit === 'lb') return Math.round((Number(value) / KG_TO_LB) * 100) / 100;
  return Number(value);
}

// Unrounded, for sums and plate maths that round in the unit themselves.
function kgToUnit(kg, unit) {
  return unit === 'lb' ? kg * KG_TO_LB : kg;
}

function convertWeightForDisplay(kg) {
  return toDisplayWeight(kg, unitLabel());
}

function convertWeightToStorage(value) {
  // Convert user-entered value (in current unit) back to kg for storage
  return toStoredKg(value, unitLabel());
}

function unitLabel() {
  return ((DB.prefs.get().unit) || 'kg') === 'lb' ? 'lb' : 'kg';
}

function fmtWeight(kg) {
  return fmtNum(convertWeightForDisplay(kg));
}

// THE FIGURE ROW's first column (v394 sleep → v395 every .data-row): one
// number at title size, its unit beside it. The column is a flex container in
// the ROW's direction, so the pair hugs the row's START edge whatever its
// width — the v394 inset lesson («7:55» sat 15px further in than «10:15» when
// the figure was an ltr block with `text-align: start`). A Latin unit («kg»,
// «min») keeps the pair in ltr order, v374's rule for a measurement; an Arabic
// unit («د») follows the row, so «30 د» reads number-then-unit in both
// scripts. `srLabel` names a figure whose meaning the eye takes from context
// (the record row's «أعلى وزن», t('pr_max_weight')). `wide` gives a list of
// WEIGHTS a wider floor: «142.5 kg» outgrows the 76px that fits «10:15», and a
// column floor narrower than its widest figure lets every title start at a
// different x down one list. `value` arrives formatted (fmtNum,
// formatDuration, fmtWeight) and is escaped anyway.
function figRowFig(value, unit, srLabel, wide) {
  const u = unit ? String(unit) : '';
  const latin = !!u && !/[\u0600-\u06FF]/.test(u);
  return `<div class="fig-row-fig${wide ? ' is-wide' : ''}">${srLabel ? `<span class="sr-only">${escapeHtml(srLabel)}</span>` : ''}<span class="fig-row-val"${latin ? ' dir="ltr"' : ''}><span class="num fig-row-num">${escapeHtml(String(value))}</span>${u ? `<span class="fig-row-unit">${escapeHtml(u)}</span>` : ''}</span></div>`;
}

// Dual-unit weight: shows primary unit (per user's pref) + the other unit beside it.
// Returns inline HTML: "<span>60</span><span>kg</span><span class="w-alt">132 lb</span>"
// This history line keeps its own coarser kg step (0.1), a display choice left
// as it was; the lb half is the rule's.
function fmtWeightDual(kg) {
  const primary = (DB.prefs.get().unit) || 'kg';
  const kgVal = Math.round(kg * 10) / 10;
  const lbVal = toDisplayWeight(kg, 'lb');
  if (primary === 'lb') {
    return `<span class="w-num num">${fmtNum(lbVal)}</span><span class="w-unit">lb</span><span class="w-alt"><span class="num">${fmtNum(kgVal)}</span> kg</span>`;
  }
  return `<span class="w-num num">${fmtNum(kgVal)}</span><span class="w-unit">kg</span><span class="w-alt"><span class="num">${fmtNum(lbVal)}</span> lb</span>`;
}

// Dual-unit weight, rounded to whole numbers — used for big totals like volume.
function fmtWeightDualRound(kg) {
  const primary = (DB.prefs.get().unit) || 'kg';
  const kgVal = Math.round(kg);
  const lbVal = Math.round(kgToUnit(kg, 'lb'));
  if (primary === 'lb') {
    return `<span class="w-num num">${fmtNum(lbVal)}</span><span class="w-unit">lb</span><span class="w-alt"><span class="num">${fmtNum(kgVal)}</span> kg</span>`;
  }
  return `<span class="w-num num">${fmtNum(kgVal)}</span><span class="w-unit">kg</span><span class="w-alt"><span class="num">${fmtNum(lbVal)}</span> lb</span>`;
}

// Day-of-week name (0 = Sunday)
function dayName(dow, full = false) {
  const keys = full
    ? ['dow_sun_full', 'dow_mon_full', 'dow_tue_full', 'dow_wed_full', 'dow_thu_full', 'dow_fri_full', 'dow_sat_full']
    : ['dow_sun', 'dow_mon', 'dow_tue', 'dow_wed', 'dow_thu', 'dow_fri', 'dow_sat'];
  return t(keys[dow] || 'dow_sun');
}

// ==========================================================================
// i18n — the two dictionaries live in js/i18n.js, which loads before this file
// ==========================================================================

function t(key, fallback) {
  const lang = (DB.prefs.get().lang) || 'en';
  return (I18N[lang] && I18N[lang][key]) || (I18N.en && I18N.en[key]) || (fallback !== undefined ? fallback : key);
}

function categoryLabel(cat) { return t('cat_' + cat, cat); }

// Localized days-ago, as WHOLE phrases chosen by count. It used to paste a
// number in front of one fixed plural: «2 أيام» with no «منذ» (a length of
// time, not a time past), «1 أسابيع», «13 أشهر», «1 weeks ago». Arabic's dual
// and its 11+ form are real grammar — the rec_serv_* ladder in food.js, one
// literal key a form. Closed ranges: days 2–6, weeks 1–4, months 1+.
function daysAgoLocalized(iso) {
  if (!iso) return '';
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const d = new Date(iso + 'T00:00:00');
  const diff = Math.round((today - d) / 86400000);
  if (diff === 0) return t('today');
  if (diff === 1) return t('yesterday');
  if (diff < 7) return (diff === 2 ? t('days_ago_2') : t('days_ago_n')).replace('{n}', fmtNum(diff));
  if (diff < 30) {
    const w = Math.floor(diff / 7);
    return (w === 1 ? t('weeks_ago_1') : w === 2 ? t('weeks_ago_2') : t('weeks_ago_n')).replace('{n}', fmtNum(w));
  }
  const m = Math.floor(diff / 30);
  return (m === 1 ? t('months_ago_1') : m === 2 ? t('months_ago_2') : m <= 10 ? t('months_ago_n') : t('months_ago_many')).replace('{n}', fmtNum(m));
}

// ==========================================================================
// Theme & language
// ==========================================================================
// Two modes, not thirteen skins. The eleven alternate palettes were removed in
// v210: each one carried its own accent, so switching away from `dark` quietly
// dropped the brand — the app had no look of its own, it had a dropdown. Dark
// and light are now the SAME identity on two surfaces (see BRAND.md).
// THEME_ALIAS maps every retired id onto the mode it most resembles, so a user
// whose stored (and cloud-synced) pref is `nebula` lands on dark, not on the
// silent fallback. storage.js migrates the stored value on load; this is the
// second line of defence for a pref that arrives from the cloud mid-session.
const THEMES = ['dark', 'light'];
const THEME_ALIAS = {
  forest: 'dark', ocean: 'dark', mocha: 'dark', olive: 'dark', aurora: 'dark',
  sunset: 'dark', nebula: 'dark', slate: 'dark', dusk: 'dark',
  sand: 'light', frost: 'light',
};

function normalizeTheme(theme) {
  if (THEMES.includes(theme)) return theme;
  // hasOwnProperty, not a bare lookup: THEME_ALIAS['constructor'] resolves up the
  // prototype chain to a FUNCTION, which is truthy — and a pref can arrive from a
  // hand-edited backup or the synced blob.
  if (Object.prototype.hasOwnProperty.call(THEME_ALIAS, theme)) return THEME_ALIAS[theme];
  return 'dark';
}

function applyTheme(theme) {
  theme = normalizeTheme(theme);
  document.body.classList.remove(...THEMES.map((t) => 'theme-' + t));
  document.body.classList.add('theme-' + theme);
  const meta = document.querySelector('meta[name="theme-color"]');
  // Must track --bg EXACTLY or the phone paints a seam above the app. Dark's
  // --bg is pure black (the ramp warms the surfaces, never the void); light's
  // is the bone ground. Keep these two in step with styles.css and with the
  // static <meta> in index.html, which covers the frames before this runs.
  // ⚠️ WHILE THE VAULT DOOR IS UP, THE BAR BELONGS TO THE DOOR. This runs
  // during init(), before the door may open, and the door is black on every
  // theme — so a light-theme user was handed DARK status-bar icons painted
  // over black for the whole launch. Only the two SURFACE signals wait (this
  // meta and the native bar below); the body class is applied as always, or
  // the app would be in the wrong theme at the moment the leaves part.
  // The splash teardown calls applyTheme again, which is idempotent.
  const splashUp = !!document.getElementById('splash');
  const ground = theme === 'light' ? '#faf5f0' : '#000000';
  if (meta) meta.setAttribute('content', splashUp ? '#000000' : ground);
  // The <meta> above only reaches BROWSERS. Inside the APK the Android status
  // and gesture bars are driven by Capacitor's built-in SystemBars plugin,
  // whose DEFAULT style resolves from the OS NIGHT MODE — not from ours.
  //
  // That mismatch is the whole "the status bar disappeared" report: VAULT picks
  // its own theme, so a phone set to system-light got DARK icons painted over
  // VAULT's #000000 page. The bar was never hidden, it was camouflaged. Only we
  // know which theme is actually on screen, so only we can answer this.
  //
  // 'DARK' means a DARK BAR BACKGROUND, i.e. LIGHT icons — the inverse of what
  // the name suggests. Verified in SystemBars.java: it maps to
  // setAppearanceLightStatusBars(!style.equals("DARK")).
  //
  // No-op off-native. It also STICKS: setStyle stores the resolved value and
  // re-applies that (never DEFAULT) on a configuration change, so rotating the
  // phone or toggling the OS theme cannot take the bar back.
  try {
    const sb = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.SystemBars;
    if (sb && sb.setStyle) {
      const style = theme === 'light' ? 'LIGHT' : 'DARK';
      const p = sb.setStyle({ style: splashUp ? 'DARK' : style });
      if (p && p.catch) p.catch(() => {});
    }
  } catch (_) {}
}

function applyLang(lang) {
  if (lang !== 'ar') lang = 'en';
  document.documentElement.lang = lang;
  document.body.setAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');
  // Update bottom nav labels (they have data-t)
  const nav = {};
  document.querySelectorAll('[data-t]').forEach((el) => {
    el.textContent = t(el.dataset.t);
    nav[el.dataset.t] = el.textContent;
  });
  // Mirrored beside theme/lang for index.html's pre-paint script, so the next
  // cold start paints the nav in this language before app.js has loaded.
  try { DB.prefs.mirrorUi({ nav }); } catch (_) {}
}

// ==========================================================================
// DOM helpers
// ==========================================================================
function $(sel, root = document) { return root.querySelector(sel); }
function $$(sel, root = document) { return Array.from(root.querySelectorAll(sel)); }
function debounce(fn, ms) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

function escapeHtml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/**
 * A numeric value safe to drop into an HTML ATTRIBUTE, for fields that are
 * numbers by contract but arrive from somewhere untrusted — the synced blob, an
 * imported backup, an AI response. Escaping would also work, but coercion is
 * stricter: a number field can only ever be a number, so nothing survives that
 * could break out of the quotes in the first place.
 * Empty in, empty out, so a blank set row still renders as blank.
 */
function numAttr(v) {
  if (v === '' || v == null) return '';
  const n = Number(v);
  return Number.isFinite(n) ? String(n) : '';
}

function initialsOf(str) {
  const parts = (str || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

// Always render numbers using Latin digits (English), regardless of UI language.
// ONE formatter, built once: Number.prototype.toLocaleString('en-US') is
// specified as exactly this, but it builds a new Intl formatter on every call
// (~25x slower), and a year of one muscle's history made 5,257 calls a render.
const NUM_FMT = new Intl.NumberFormat('en-US');
function fmtNum(n) {
  return NUM_FMT.format(Number(n));
}

// A CHOSEN OPTION SAYS SO TO A SCREEN READER, not only to the eye. The class
// the stylesheet reads and the state a reader reads are written in one call,
// so they cannot drift: role=radio → aria-checked, role=tab → aria-selected,
// anything else (a toggle among several) → aria-pressed. Contract 61.
function setChosen(el, on, cls = 'active') {
  if (!el) return;
  el.classList.toggle(cls, !!on);
  const role = el.getAttribute('role');
  el.setAttribute(role === 'radio' ? 'aria-checked' : role === 'tab' ? 'aria-selected' : 'aria-pressed', String(!!on));
}

// "A", "A and B", "A, B and C" — in whichever language is loaded. The one call
// site that needed this used to join with a hard-coded Arabic waw, so English
// read "Upper Chest وSide Delts": an RTL character mid-sentence in an LTR run,
// which the browser reorders into something unreadable rather than dropping.
function joinNames(names) {
  if (names.length < 2) return names[0] || '';
  return names.slice(0, -1).join(t('list_sep')) + t('list_and') + names[names.length - 1];
}

// Resize a File/Blob image to a smaller JPEG data URL (keeps localStorage manageable)
function resizeImageToDataUrl(file, maxSize = 800, quality = 0.78) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const ratio = Math.min(1, maxSize / Math.max(img.width, img.height));
      const w = Math.round(img.width * ratio);
      const h = Math.round(img.height * ratio);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      try {
        resolve(canvas.toDataURL('image/jpeg', quality));
      } catch (e) {
        reject(e);
      }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Image load failed')); };
    img.src = url;
  });
}

let toastTimeout = null;
// Fully tear the toast down: hide it, drop the interactive state, cancel the
// timer, and remove any pause/resume listeners left by an action toast. Safe to
// call anytime (navigation, view change, before showing a new toast).
function hideToast() {
  const tEl = $('#toast');
  if (!tEl) return;
  clearTimeout(toastTimeout);
  tEl.classList.remove('show');
  tEl.classList.remove('has-action');
  tEl.classList.remove('holds-sheet');
  // `.toast.show .toast-action` already drops pointer-events, and showToast's own
  // `spent` flag refuses the handler — measured: a click after expiry fires
  // nothing. But a hidden toast is opacity:0, not display:none, so the button
  // stayed FOCUSABLE: a keyboard or switch user tabbed to the end of the page
  // and landed on an announced, invisible "Undo" that does nothing.
  const spentAction = tEl.querySelector('.toast-action');
  if (spentAction) { spentAction.tabIndex = -1; spentAction.setAttribute('aria-hidden', 'true'); }
  if (tEl.__toastCleanup) { try { tEl.__toastCleanup(); } catch (_) {} tEl.__toastCleanup = null; }
}
// Plain text toast, OR — when `opts.actionLabel`/`opts.onAction` are given — a
// toast with a tappable action (e.g. "Undo"). The action toast is interactive
// only while shown — `.toast.show .toast-action` is what scopes that, and the
// `.show` half is not optional: hideToast() leaves the button in the DOM, and a
// hidden toast is opacity:0 rather than display:none, so without the gate it stays
// hit-testable. It also pauses its auto-hide while hovered/focused (WCAG 2.2.1).
// WHICH EDGE A TOAST COMES FROM (v446). On the guided run every toast comes from
// the TOP, by the owner's word («الإشعارات ما بديها تطلع لي تحت أبدا … نبذة صغيرة
// من فوق»), and so does the one a caller raises just after leaving it (opts.top:
// «session saved» is said on the screen the run returns to). The lane is decided
// here, ONCE, and kept through the fade: hideToast() does not take the class
// off, or a leaving toast would jump the height of the screen as it faded.
// The switch is made with the transition off, so the toast starts from its own
// lane's hidden place: above the screen's edge for the top, below for the foot.
function toastLane(tEl, top) {
  if (tEl.classList.contains('from-top') !== top) {
    tEl.style.transition = 'none';
    tEl.classList.toggle('from-top', top);
    void tEl.offsetWidth;
    tEl.style.transition = '';
  }
  toastUnder(tEl);
}
// The top lane is shared with the reminder bar (.ntf-bar). A toast from the top
// is placed UNDER a bar that stands there, measured at rest (the bar is mid-slide
// when this runs: its transform is not its place). app.js calls it again when a
// bar arrives over a toast that is already up, or grows a line. It only ever
// moves a STANDING toast down: when the bar leaves, the toast keeps its place.
function toastUnder(tEl) {
  tEl = tEl || $('#toast');
  if (!tEl) return;
  let under = 0;
  if (tEl.classList.contains('from-top')) {
    document.querySelectorAll('.ntf-bar').forEach((el) => {
      if (el.classList.contains('is-outx') || el.classList.contains('is-outy')) return;   // on its way out: the lane is free
      const cs = getComputedStyle(el);
      const top = parseFloat(cs.top);
      if (cs.position !== 'fixed' || !(top < window.innerHeight / 2)) return;
      under = Math.max(under, top + el.getBoundingClientRect().height);   // its true height: offsetHeight is rounded, and a slide moves the box, not its size
    });
  }
  const top = under ? (Math.round((under + 8) * 10) / 10) + 'px' : '';
  // A toast being RAISED takes its place, bar or no bar; one already up is only ever moved down.
  if (top || !tEl.classList.contains('show')) tEl.style.top = top;
}
function showToast(msg, opts) {
  const tEl = $('#toast');
  hideToast();   // clean any prior (action) toast + listeners first
  toastLane(tEl, !!(opts && opts.top) || document.body.dataset.view === 'session-run');
  if (opts && opts.actionLabel && typeof opts.onAction === 'function') {
    tEl.classList.add('has-action');
    tEl.innerHTML = `<span class="toast-msg"></span><button type="button" class="toast-action"></button>`;
    tEl.querySelector('.toast-msg').textContent = msg;
    const btn = tEl.querySelector('.toast-action');
    btn.textContent = opts.actionLabel;
    const dur = opts.duration || 5000;
    let spent = false;
    const arm = () => { clearTimeout(toastTimeout); toastTimeout = setTimeout(() => { spent = true; hideToast(); }, dur); };
    const pause = () => { if (!spent) clearTimeout(toastTimeout); };
    const resume = () => { if (!spent) arm(); };
    btn.addEventListener('click', () => {
      if (spent) return;
      spent = true;
      hideToast();
      try { opts.onAction(); } catch (_) {}
    });
    tEl.addEventListener('mouseenter', pause);
    tEl.addEventListener('mouseleave', resume);
    tEl.addEventListener('focusin', pause);
    tEl.addEventListener('focusout', resume);
    tEl.__toastCleanup = () => {
      tEl.removeEventListener('mouseenter', pause);
      tEl.removeEventListener('mouseleave', resume);
      tEl.removeEventListener('focusin', pause);
      tEl.removeEventListener('focusout', resume);
    };
    tEl.classList.add('show');
    arm();
  } else {
    tEl.textContent = msg;
    tEl.classList.add('show');
    // A plain toast may ask for a longer life (v433): a sentence that carries its
    // next step. `sticky` has NO timer at all — the dirty-sheet instruction stands
    // until it is answered or withdrawn (dirtyUnsay), because a clock the user
    // cannot pause is a trap for anyone slower than it.
    if (!(opts && opts.sticky)) toastTimeout = setTimeout(() => tEl.classList.remove('show'), (opts && opts.duration) || 1800);
  }
}

// ==========================================================================
// Modal System
// ==========================================================================
// dismissible:false is for a dialog that MUST be answered — the sync conflict,
// where walking away leaves the device in a state whose next launch can
// silently overwrite real data, and the duplicate-account hold.
// The timer that removes a sheet AFTER its exit plays. It is cancelled by any
// new openModal, because that call rewrites #modal-root and the old node is
// gone already — letting the timer survive would let it wipe the NEW sheet.
let __modalExit = null;

// `hold` marks a dialog no lesser sheet may REPLACE. It follows dismissible:false
// by default, and a caller can hold a dialog the user may still dismiss (the
// unreadable-storage rescue). Returns the overlay, or null when refused.
// `guardDirty` (v433) is a sheet's own answer to «do you hold typing that is not
// saved?»: every USER dismissal asks it through requestClose() / dirtyRefusal().
function openModal(innerHtml, { variant = 'sheet', dismissible = true, hold = !dismissible, guardDirty = null } = {}) {
  const root = $('#modal-root');
  // A DIALOG THAT MUST BE ANSWERED IS NEVER REPLACED BY ONE THAT NEED NOT BE.
  // There is one #modal-root and the write below destroys whatever is in it, so
  // a sheet raised by a timer — the weekly review at load + 400 ms, a widget's
  // weight sheet, a failed write's alert — used to land on a conflict or
  // duplicate-account hold that had arrived first, leaving the hold set and no
  // dialog on screen to say so. Refused BEFORE anything is touched: the held
  // dialog keeps its focus trap and its return anchor. One held dialog may still
  // replace another — the duplicate hold's two stages are one dialog re-rendered.
  if (!hold && root.querySelector('.modal-overlay[data-hold="1"]:not(.is-out)')) return null;
  if (__modalExit) { clearTimeout(__modalExit); __modalExit = null; }
  // BEFORE the rewrite below, and only from OUTSIDE the root. Writing innerHTML
  // destroys the sheet that is currently open, so a capture taken after it is
  // either a detached node or <body> — and closeModal's document.contains()
  // check then hands focus to nothing. Keeping the OUTERMOST anchor means a
  // sheet that opens another sheet still returns to the control that started it.
  const opener = document.activeElement;
  if (opener instanceof HTMLElement && opener !== document.body && !root.contains(opener)) {
    __modalReturnFocus = opener;
  }
  // v432: a HANDOVER — an overlay is still in the root, open OR leaving (the
  // import's review closes first and then opens the editor in the same tick;
  // a picker opens a view over itself; a dialog is raised over a sheet). The
  // new overlay then swaps in place (.vlt-swap: no overlayIn, no sheetUp —
  // see styles.css) instead of fading the scrim from clear and raising the
  // sheet from the floor a second time over a sheet destroyed mid-exit. A
  // leaving overlay counts: `.is-out` is added synchronously by closeModal,
  // and the rewrite below destroys it either way.
  const swapping = !!root.querySelector('.modal-overlay');
  dirtyUnsay();   // a dialog that replaces a warned sheet takes the warning's subject with it
  root.innerHTML = `
    <div class="modal-overlay ${variant === 'confirm' ? 'confirm-overlay' : ''}">
      <div class="${variant === 'confirm' ? 'confirm-dialog' : 'modal'}" role="dialog" aria-modal="true" tabindex="-1">
        ${variant === 'sheet' ? '<div class="sheet-handle"></div>' : ''}
        ${innerHtml}
      </div>
    </div>
  `;
  const overlay = root.querySelector('.modal-overlay');
  overlay.dataset.dismissible = dismissible ? '1' : '0';
  if (hold) overlay.dataset.hold = '1';
  if (swapping) overlay.classList.add('vlt-swap');
  // v433. The guard lives ON THE OVERLAY NODE: it dies with the sheet, and a
  // dialog that replaces the sheet cannot inherit it. A warning is about the
  // sheet as it was when it was given — more typing, or a press on any control
  // that is not a way out, withdraws it, so a later slip is warned afresh. Only
  // a CONTROL withdraws it: the click that ends a refused drag lands on the
  // sheet's own body, and must leave the warning standing for the next throw.
  if (typeof guardDirty === 'function') {
    overlay.__dirty = guardDirty;
    const disarm = (e) => {
      const ctl = e.type === 'click' && e.target.closest ? e.target.closest('button, a, input, select, textarea, label, [role="button"]') : null;
      if (e.type === 'input' || (ctl && !ctl.closest('[data-close]'))) { overlay.__dirtyAt = 0; dirtyUnsay(); }
    };
    overlay.addEventListener('input', disarm, true);
    overlay.addEventListener('click', disarm, true);
  }

  // ⚠️ NO DIALOG IN THIS APP HAD AN ACCESSIBLE NAME. The element above
  // carries role="dialog" aria-modal="true" and neither aria-labelledby nor
  // aria-label, and 35 of the 38 titles under it are <div class="modal-title">,
  // so a screen reader announced "dialog" and nothing else - on every sheet in
  // the app. Wiring it HERE fixes all 38 from one place and carries every sheet
  // written after this one; doing it at the call sites would be 38 chances to
  // forget. A sheet with no title keeps no name rather than gaining a wrong one.
  const dlg = overlay.querySelector('[role="dialog"]');
  // A confirm dialog's question is its name too (v433): it opened on a dialog a
  // screen reader announced as «dialog» and nothing else.
  const title = dlg && (dlg.querySelector('.modal-title') || dlg.querySelector('.confirm-title'));
  if (title) {
    if (!title.id) title.id = 'vlt-modal-title-' + (++__modalTitleSeq);
    dlg.setAttribute('aria-labelledby', title.id);
  }
  // …and no FIELD had one either (labelSheetFields, below). The sheets that
  // draw their fields after mounting — the calculator's two forms — are wired
  // as the fields arrive.
  labelSheetFields(overlay);
  if (__modalFieldWatch) __modalFieldWatch.disconnect();
  __modalFieldWatch = typeof MutationObserver === 'function' ? new MutationObserver(() => labelSheetFields(overlay)) : null;
  if (__modalFieldWatch) __modalFieldWatch.observe(overlay, { childList: true, subtree: true });

  // The sheet RISES on its own — `.modal` has run `sheetUp` since long before
  // the motion spec, and a second mechanism here would fight it. All that is
  // marked is that this IS a bottom sheet, so closeModal knows to play an exit
  // and the drag knows what it may throw away. A confirm dialog gets neither:
  // it is a question and it should already be there.
  if (variant === 'sheet' && window.VltMotion) {
    overlay.classList.add('vlt-sheet');
    if (dismissible) {
      const sheet = overlay.querySelector('.modal');
      // The drag only REPORTS a dismissal; closeModal still owns closing, so
      // there is one answer to "what is on screen" and not two.
      // A dirty sheet refuses the throw (v433): the third argument is asked
      // first, and a refusal springs the sheet back instead of closing it.
      VltMotion.dragToDismiss(sheet, closeModal, () => !dirtyRefusal(overlay));
    }
  }
  // A BACKDROP TAP IN THE SHEET'S FIRST 350 ms IS THE TAP BEFORE IT, LANDING
  // LATE. A sheet that hands over to another (Save all → «وصفاتي») puts the new
  // sheet's backdrop under a thumb still on the old button, and the second tap of
  // a double tap closed it while it rose (the v416 review, MD-3). Only the
  // backdrop waits: the close button, Escape, Back and the drag close at once.
  const openedAt = performance.now();
  overlay.addEventListener('click', (e) => {
    if (!dismissible) return;
    if (e.target === overlay && performance.now() - openedAt >= 350) requestClose();
  });
  overlay.querySelectorAll('[data-close]').forEach((el) => {
    // Every icon-only close button gets a screen-reader name in one place.
    if (!el.getAttribute('aria-label')) el.setAttribute('aria-label', t('close'));
    el.addEventListener('click', () => requestClose());
  });
  // Move focus into the dialog so keyboard/SR users start inside it: onto the
  // [autofocus] field when the sheet names one, else onto the dialog itself.
  // ⚠️ NEVER LEAVE IT TO THE ATTRIBUTE. HTML honours [autofocus] once per
  // DOCUMENT, so once any sheet had spent the flag every later [autofocus]
  // sheet opened with focus still behind it — the supplement sheet on the
  // button that opened it, the manual-food sheet on <body>.
  // A field that cannot take focus (hidden, disabled) leaves it on the dialog.
  const af = overlay.querySelector('[autofocus]');
  if (af) af.focus({ preventScroll: true });
  if (!af || document.activeElement !== af) overlay.querySelector('.modal, .confirm-dialog')?.focus({ preventScroll: true });

  // FOCUS TRAP: keep Tab inside the dialog. Without this, tabbing past the last
  // control walks into the page BEHIND the modal — which is still fully
  // interactive — so a keyboard user can silently operate the obscured screen.
  // A modal opened over another (chooser → picker) left the previous trap
  // listening; closeModal removes only the current one.
  if (__modalKeydown) { document.removeEventListener('keydown', __modalKeydown, true); __modalKeydown = null; }
  __modalKeydown = (e) => {
    // A HELD key is ONE press (v433): the OS repeat arrives past DIRTY_REFLEX
    // and would be read as the confirming second press — Escape held for half
    // a second, or Enter held on the X / Cancel (whose repeat is a repeat click).
    if (e.repeat && (e.key === 'Escape' || (e.key === 'Enter' && e.target && e.target.closest && e.target.closest('[data-close]')))) { e.preventDefault(); return; }
    if (e.key === 'Escape') {
      // A dialog that must be answered ignores Escape as well as the backdrop.
      if (overlay.dataset.dismissible === '0') { e.preventDefault(); return; }
      // preventDefault even when the close is refused: the global Escape
      // handler in app.js is the second door and must not be reached.
      e.preventDefault(); requestClose(); return;
    }
    if (e.key === 'Tab') trapTab(e, overlay);
  };
  document.addEventListener('keydown', __modalKeydown, true);
  return overlay;
}

let __modalReturnFocus = null;
// One counter, so two sheets open in sequence cannot claim the same id.
let __modalTitleSeq = 0;
let __modalKeydown = null;
let __fieldSeq = 0;
let __modalFieldWatch = null;

// ⚠️ NO FIELD IN A SHEET HAD AN ACCESSIBLE NAME EITHER. Every caption is a
// sibling <label class="form-label"> with no for= and no wrapping, so TalkBack
// read a date field as «edit box» and the calorie field by its placeholder,
// «edit box, 165». A .form-group holding exactly ONE caption and exactly ONE
// field is wired here — the title's rule: one place for every sheet, including
// the ones written after this. A field that already has a name (aria-label,
// aria-labelledby, a wrapping <label>) keeps it, and a file input is left
// alone: a caption bound to one would open the picker when tapped.
function labelSheetFields(root) {
  root.querySelectorAll('.form-group').forEach((g) => {
    const caps = g.querySelectorAll('label.form-label');
    if (caps.length !== 1 || caps[0].htmlFor) return;
    const fields = [...g.querySelectorAll('input, select, textarea')].filter((f) => f.type !== 'hidden' && f.type !== 'file' && !f.hidden);
    if (fields.length !== 1) return;
    const f = fields[0];
    if (f.hasAttribute('aria-label') || f.hasAttribute('aria-labelledby') || f.closest('label')) return;
    if (!f.id) f.id = 'vlt-f-' + (++__fieldSeq);
    caps[0].htmlFor = f.id;
  });
}

// THE TAB TRAP both kinds of sheet share: #modal-root's (openModal) and the
// five that append their own overlay to .app (holdSheetFocus). Tab past the
// last control wraps to the first, Shift+Tab past the first to the last — and
// focus that is OUTSIDE the sheet, or on the sheet's own container, is pulled
// back in by either key. Only Shift+Tab used to recover from outside, so a
// forward Tab walked the page behind.
const SHEET_FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
function trapTab(e, overlay) {
  const items = [...overlay.querySelectorAll(SHEET_FOCUSABLE)].filter((n) => n.offsetParent !== null);
  if (!items.length) return;
  const first = items[0], last = items[items.length - 1], at = document.activeElement;
  const outside = !overlay.contains(at);
  const onBox = !outside && at && at.getAttribute('role') === 'dialog';
  if (e.shiftKey && (at === first || outside || onBox)) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && (at === last || outside)) { e.preventDefault(); first.focus(); }
}

// FOCUS FOR THE SHEETS ON .app — rest, train-anyway, reorder, the permission
// sheet and the food add-sheet. They build their own overlay, so openModal's
// focus handling never reached them: focus stayed on the control that opened
// them, Tab walked the page behind, and after Escape focus was on <body>.
// Call it right after the overlay is mounted and call what it returns FIRST in
// the sheet's close. Focus moves onto the sheet's [role="dialog"] (tabindex -1:
// the container, so a reader announces the sheet's name first — openModal's
// rule), Tab stays inside, and focus goes back to the opener on release — only
// while focus is still ours (inside the sheet, or on <body>) and the opener is
// still on screen, and without scrolling, so a navigate() teardown cannot
// scroll the view it is leaving. Its own keydown listener, in the capture
// phase: openModal's single slot belongs to #modal-root, and a sheet raised
// over this one owns the keyboard while it is up.
// A sheet LAYERED INTO #modal-root (v401: «new cardio type» over the cardio
// sheet) is the one above openModal's, not below it: while it is on top it owns
// Tab, and Escape when it hands in its close as onEscape. The listener sits on
// window, whose capture phase runs before openModal's on document, and stops
// the key there — openModal's trap would pull every Tab back down into the
// sheet underneath, and its Escape would close that sheet instead.
function holdSheetFocus(overlay, { onEscape } = {}) {
  const was = document.activeElement;
  const anchor = was instanceof HTMLElement && was !== document.body && !overlay.contains(was) ? was : null;
  const root = document.getElementById('modal-root');
  const layered = !!(root && root.contains(overlay));
  overlay.querySelector('[role="dialog"]')?.focus({ preventScroll: true });
  const onKey = (e) => {
    // Taken off without its close (a test, a stale sheet): the listener leaves
    // with it instead of outliving it.
    if (!overlay.isConnected) { window.removeEventListener('keydown', onKey, true); return; }
    if (e.key !== 'Tab' && !(e.key === 'Escape' && onEscape)) return;
    // A sheet ABOVE this one owns the keyboard: for a sheet on .app, any open
    // #modal-root sheet; for a layered one, a sheet mounted after it.
    const above = [...document.querySelectorAll('#modal-root .modal-overlay:not(.is-out)')]
      .some((o) => o !== overlay && (!layered || (overlay.compareDocumentPosition(o) & Node.DOCUMENT_POSITION_FOLLOWING)));
    if (above) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); onEscape(); return; }
    trapTab(e, overlay);
    if (layered) e.stopImmediatePropagation();
  };
  window.addEventListener('keydown', onKey, true);
  let released = false;
  return function release() {
    if (released) return;
    released = true;
    window.removeEventListener('keydown', onKey, true);
    const now = document.activeElement;
    const ours = !now || now === document.body || overlay.contains(now);
    if (!ours || !anchor) return;
    if (anchor.isConnected && anchor.getClientRects().length) {
      try { anchor.focus({ preventScroll: true }); } catch (_) {}
    }
    // A close that repaints the screen straight after (the reorder's onDone,
    // the rest sheet's Home) replaces the opener with a new node of the same
    // id: once that has happened, focus lands on the new one, not on <body>.
    if (anchor.id) setTimeout(() => {
      if (document.activeElement !== document.body) return;
      const again = document.getElementById(anchor.id);
      if (again && again.getClientRects().length) { try { again.focus({ preventScroll: true }); } catch (_) {} }
    }, 0);
  };
}

// ── THE DIRTY-SHEET GUARD (v433) ────────────────────────────────────────────
// A sheet holding typed, unsaved content used to be thrown away without a word
// by six doors: the backdrop, the X (and a labelled Cancel), Escape (two
// handlers), the drag, and Back. Each now asks here first. A question in a
// dialog is NOT possible: there is one #modal-root, so the dialog would destroy
// the sheet it asks about. So the first press is REFUSED and says why in a
// toast, and a second press — while that toast is still what the screen shows —
// closes. Code closes (a Save, a hand-over, an owner change) call closeModal()
// and are never asked.
//   · DIRTY_REFLEX: a second press sooner than this is the SAME press arriving
//     twice (a double Back, a double tap) and is ignored — the backdrop's own
//     350 ms rule. It never discards.
//   · NO CLOCK on the answer. The instruction is a sticky toast: it stands until
//     the second press, until the sheet changes (typing, a control: the warning
//     was about the sheet as it was), or until the sheet leaves. A first draft
//     gave it 5 s — a window a screen-reader or switch user could miss every
//     time, re-warned for ever. The second press counts only while the
//     instruction is what the toast shows: another toast (or a navigation's
//     hideToast) in between means the user no longer has the warning in front
//     of them, and is warned again.
//   · The toast `holds-sheet`: the sheet makes room for it as it does for an
//     Undo (styles.css), so it never lies on the Save it is the alternative to.
//   · A guard that throws reads as clean: a sheet must never be un-closable.
const DIRTY_REFLEX = 400;
// The instruction off the screen, if it is what the toast shows.
function dirtyUnsay() {
  const tEl = $('#toast');
  if (tEl && tEl.classList.contains('show') && tEl.textContent === t('sheet_dirty_close')) hideToast();
}
// true = this dismissal is refused, and said.
function dirtyRefusal(overlay) {
  let dirty = false;
  try { dirty = !!(overlay && typeof overlay.__dirty === 'function' && overlay.__dirty()); } catch (_) {}
  if (!dirty) return false;
  const now = performance.now(), at = overlay.__dirtyAt || 0, tEl = $('#toast');
  const said = !!tEl && tEl.classList.contains('show') && tEl.textContent === t('sheet_dirty_close');
  if (at && said) return now - at < DIRTY_REFLEX;   // the same press twice: refused. Otherwise it is the answer (closeModal withdraws the instruction).
  overlay.__dirtyAt = now;
  showToast(t('sheet_dirty_close'), { sticky: true });
  if (tEl) tEl.classList.add('holds-sheet');
  return true;
}
// Every USER dismissal of a #modal-root sheet. Returns whether it closed.
// Parameterless on purpose: it is handed to listeners, and an Event must never
// be read as an argument.
function requestClose() {
  const overlay = $('#modal-root .modal-overlay:not(.is-out)');
  if (overlay && dirtyRefusal(overlay)) return false;
  closeModal();
  return true;
}

function closeModal() {
  dirtyUnsay();   // the instruction is spent with the sheet it was about (a second press, a Save, a hand-over)
  if (__modalKeydown) { document.removeEventListener('keydown', __modalKeydown, true); __modalKeydown = null; }
  if (__modalFieldWatch) { __modalFieldWatch.disconnect(); __modalFieldWatch = null; }
  const root = $('#modal-root');
  const leaving = root.querySelector('.modal-overlay.vlt-sheet');

  // Focus goes back FIRST and synchronously. It must not wait on an animation:
  // a caller that closes and immediately opens another sheet, or navigates,
  // would otherwise land with focus on <body>.
  try { if (__modalReturnFocus && document.contains(__modalReturnFocus)) __modalReturnFocus.focus(); } catch (_) {}
  __modalReturnFocus = null;

  if (!leaving) { root.innerHTML = ''; return; }
  leaving.classList.add('is-out');
  if (__modalExit) clearTimeout(__modalExit);
  // +60ms of slack over the token, and the node identity is re-checked: if a
  // new sheet opened in the meantime this timer must not wipe it.
  const ms = (window.VltMotion ? VltMotion.token('--dur-fast', 260) : 260) + 60;
  __modalExit = setTimeout(() => {
    __modalExit = null;
    if (root.querySelector('.modal-overlay') === leaving) root.innerHTML = '';
  }, ms);
}

// Returns the overlay, or null when a dialog that must be answered is up and
// this one was refused (openModal's `hold`) — the caller then says it another way.
function confirmDialog({ title, text, onConfirm, confirmLabel, variant = 'danger', hold = false }) {
  if (!confirmLabel) confirmLabel = t('delete');
  const btnClass = variant === 'danger' ? 'btn btn-danger' : 'btn btn-primary';
  const overlay = openModal(`
    <div class="confirm-title">${escapeHtml(title)}</div>
    <div class="confirm-text">${escapeHtml(text)}</div>
    <div class="form-actions">
      <button type="button" class="btn btn-ghost" data-close>${t('cancel')}</button>
      <button type="button" class="${btnClass}" data-ok>${escapeHtml(confirmLabel)}</button>
    </div>
  `, { variant: 'confirm', hold });
  if (!overlay) return null;
  overlay.querySelector('[data-ok]').addEventListener('click', () => {
    closeModal();
    onConfirm();
  });
  return overlay;
}

// ==========================================================================
// THE MARK — the ember barbell, and nothing beside it (v415, owner, on the
// sign-in card's VAULT / TRAIN: «شيلهم خلص»; the splash has carried no word
// since v409). v413 made the lockup the WHOLE glyph — the same five rectangles
// as icons/icon.svg, the launcher, the widgets and the splash — in the icon's
// three role fills (outer ember, inner accent, the shaft in the text colour,
// i.e. bone on black and ink on bone). Until v414 the words VAULT (Archivo 800)
// over TRAIN (JetBrains Mono) followed it. They are gone, and so is Archivo
// from the app's font download: the words were its only consumer. Contract 72
// holds the rectangles to the glyph and refuses a word coming back.
//
// ONLY TWO SIZES EXIST, header and splash. This takes a name rather than a
// number, so a caller cannot invent a third. Each keeps the HEIGHT the old
// lockup had (VAULT over TRAIN: 11 + 2 + 5.5 = 18.5 px in the top bar,
// 32 + 4 + 16 = 52 px on the sign-in card and onboarding), so the rows around
// it do not move; only the width shrinks to the barbell's own 21:12.
//
// With no word left to read, the lockup names itself (role="img", aria-label).
// ==========================================================================
// The barbell at height `h` px: the glyph's ink box (x 1.5–22.5, y 6–18) as the
// viewBox, each rectangle carrying its role class for the fills in styles.css.
function barbellMark(h) {
  const w = Math.round(h * 21 / 12 * 10) / 10;
  return `<svg class="bl-mark" viewBox="1.5 6 21 12" width="${w}" height="${h}" aria-hidden="true">` +
    '<rect class="bm-o" x="1.5" y="9" width="3" height="6" rx="1.2"/>' +
    '<rect class="bm-i" x="5.5" y="6" width="4" height="12" rx="1.6"/>' +
    '<rect class="bm-s" x="9.5" y="10.4" width="5" height="3.2"/>' +
    '<rect class="bm-i" x="14.5" y="6" width="4" height="12" rx="1.6"/>' +
    '<rect class="bm-o" x="19.5" y="9" width="3" height="6" rx="1.2"/>' +
    '</svg>';
}
function brandLockup(size = 'header') {
  const markH = size === 'splash' ? 52 : 18.5;
  return `
    <div class="brand-lockup brand-${size}" role="img" aria-label="VAULT">
      ${barbellMark(markH)}
    </div>`;
}

// ==========================================================================
// Helpers shared
// ==========================================================================
// Compact, icon-less empty state (the large graphic was dropped app-wide for a
// cleaner look). iconName is kept in the signature for call-site compatibility
// but is no longer rendered.
// The headline is an <h2> and not a div: an empty state is often the WHOLE of
// what a screen has to say (exercise-detail renders nothing else when the id
// is gone), and a styled div gives a screen reader no outline at all.
// `text` is OPTIONAL. Most of the second lines in this app told the user to
// press a button that was already on screen and already labelled, which is the
// owner’s own test for clutter — so the element is not drawn at all rather than
// drawn empty, and an empty state can be one honest sentence.
function emptyState({ iconName, title, text }) {
  return `
    <div class="empty">
      <h2 class="empty-title">${escapeHtml(title)}</h2>
      ${text ? `<div class="empty-text">${escapeHtml(text)}</div>` : ''}
    </div>
  `;
}

// Full-screen image viewer. Tap anywhere (or the close button) to dismiss.
function openImageLightbox(src, alt) {
  // Defense in depth: the caller already filters via exerciseImgSrc, but a
  // reusable helper re-checks the scheme so a future caller can't skip it.
  if (!src || !/^(data:image\/|https?:\/\/)/i.test(src) || /["'<>`\\\s]/.test(src)) return;
  document.querySelector('.img-lightbox')?.remove();
  const prevFocus = document.activeElement;
  const label = alt || t('view_photo');
  const box = document.createElement('div');
  box.className = 'img-lightbox';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', label);
  box.innerHTML = `
    <button type="button" class="img-lightbox-close" aria-label="${escapeHtml(t('close'))}">${icon('close', 20)}</button>
    <img src="${escapeHtml(src)}" alt="${escapeHtml(label)}" referrerpolicy="no-referrer">
  `;
  const close = () => { box.remove(); if (prevFocus && prevFocus.focus) prevFocus.focus(); };
  box.addEventListener('click', close);
  document.body.appendChild(box);
  requestAnimationFrame(() => { box.classList.add('open'); box.querySelector('.img-lightbox-close')?.focus(); });
}

function deltaBlock(current, previous, unit) {
  if (current === 0 && previous === 0) {
    return `<div class="compare-delta flat">${icon('minus', 16)} ${t('no_data_short')}</div>`;
  }
  if (current > previous) {
    return `<div class="compare-delta up">${icon('arrowUp', 16)} +${formatDelta(current - previous)}${unit ? ' ' + unit : ''}</div>`;
  }
  if (current < previous) {
    return `<div class="compare-delta down">${icon('arrowDown', 16)} -${formatDelta(previous - current)}${unit ? ' ' + unit : ''}</div>`;
  }
  return `<div class="compare-delta flat">${icon('minus', 16)} ${t('same_as_last_week')}</div>`;
}

// fmtNum, not toString: weekly tonnage deltas run into the thousands, and a bare
// "+3760" next to a value rendered as "6,460" reads as a different kind of number.
function formatDelta(n) { return fmtNum(Math.round(n * 10) / 10); }

// Count-up animation for hero/stat numerals (rAF, ease-out cubic).
// Respects prefers-reduced-motion and cancels a previous run on re-render
// so navigating away and back never leaks a frame callback.
function animateNum(el, target, opts) {
  const ms = (opts && opts.ms) || 600;
  const fmt = (opts && opts.fmt) || fmtNum;
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) {
    el.textContent = fmt(target);
    return;
  }
  if (el.__animNum) cancelAnimationFrame(el.__animNum);
  const start = performance.now();
  const step = (now) => {
    const p = Math.min(1, (now - start) / ms);
    const eased = 1 - Math.pow(1 - p, 3);
    el.textContent = fmt(Math.round(target * eased));
    if (p < 1) el.__animNum = requestAnimationFrame(step);
    else el.__animNum = null;
  };
  el.__animNum = requestAnimationFrame(step);
}
