// ==========================================================================
// VAULT - Main App
// ==========================================================================

// Single source of truth for the shipped build. Used by the visible build label
// AND the feedback version tag so they can never drift apart.
//
// Derived from THIS script's own ?v=N when possible, so the label reports the
// build the browser actually LOADED rather than a literal that a missed bump can
// leave stale. That matters for bug reports: a user on a cached older bundle used
// to report the version the source *claims*, sending you hunting in the wrong
// build. The literal below is the fallback (file://, or a stripped query) and is
// still bumped by `npm run release` — see CLAUDE.md "CACHE WORKFLOW".
const VAULT_BUILD = (() => {
  const FALLBACK = 'v448';
  try {
    const src = (document.currentScript && document.currentScript.src) || '';
    const m = src.match(/[?&]v=(\d+)/);
    return m ? 'v' + m[1] : FALLBACK;
  } catch (_) { return FALLBACK; }
})();

// Server-provided "ready-made plans" (admin panel `preset_plans`, pulled at
// boot — see bootCatalog()). Same shape as a WORKOUT_TEMPLATES entry
// ({ id, name, description, days:[{name, exercises:[names]}] }) so they can
// flow through the exact same openScheduleModal()/DB.plan.applySchedule path.
// Starts empty so the templates browser is byte-for-byte unchanged offline or
// before the catalog has loaded (or is empty).
let SERVER_PRESET_PLANS = [];
function setServerPresetPlans(rows) {
  try {
    SERVER_PRESET_PLANS = (Array.isArray(rows) ? rows : [])
      .filter((p) => p && p.id && p.data && Array.isArray(p.data.days) && p.data.days.length)
      .map((p) => ({
        id: p.id,
        name: (p.name || 'Plan').toString(),
        description: (p.description || '').toString(),
        days: p.data.days
          .filter((d) => d && Array.isArray(d.exercises))
          .map((d) => ({ name: (d.name || 'Workout').toString(), exercises: d.exercises.filter((n) => typeof n === 'string') })),
      }))
      .filter((p) => p.days.length);
  } catch (_) { SERVER_PRESET_PLANS = []; }
}

const CATEGORY_FALLBACK_MUSCLES = {
  Chest: ['chest'],
  Back: ['lats', 'upper_back'],
  Legs: ['quads', 'hamstrings'],
  Shoulders: ['front_delts'],
  Arms: ['biceps', 'triceps'],
  Core: ['abs'],
  Other: [],
};

function getMusclesForExercise(ex) {
  if (!ex) return [];
  const direct = EXERCISE_MUSCLES[ex.name];
  if (direct) return direct;
  return CATEGORY_FALLBACK_MUSCLES[ex.category] || [];
}

// Switch the UI language and re-render everything that is currently on screen.
// applyLang alone only fixes `dir` and the [data-t] nav labels — every view and
// every open gate builds its text with t() at render time, so anything already
// rendered keeps the old language until it is rebuilt. The boot-time overlays
// matter most: the login gate and the first-run card are BOTH alive at once (the
// gate is stacked on top), so changing the language on the gate has to reach the
// card underneath it too.
function setUiLanguage(lang) {
  DB.prefs.setLang(lang);
  applyLang(lang);
  try { if (currentView) renderView(currentView); } catch (_) {}
  const onb = document.getElementById('onboard-gate');
  if (onb && onb.__render) { try { onb.__render(); } catch (_) {} }
}

// ===========================================================================
// §7 — THE PERMISSION SHEET. One chance, spent deliberately.
//
// Not on first open: a permission prompt before the app has done anything for
// you is a request with no case behind it, and on Android 13+ a dialog
// dismissed twice is hard-denied FOREVER. So it waits until after the first
// logged workout, when there is something concrete to remind you about, and it
// appears exactly once — `asked` is set on the way out either way.
//
// requestPermission() fires ONLY from the filled button. "Not now" must not
// call it: that is the whole point of asking in our own UI first, and a "not
// now" that burns the OS prompt would be worse than never asking.
// ===========================================================================
function openNotifPermSheet() {
  const app = document.querySelector('.app');
  if (!app) return;
  document.getElementById('notif-perm-overlay')?.remove();

  const overlay = document.createElement('div');
  overlay.id = 'notif-perm-overlay';
  overlay.className = 'sheet-overlay';
  const line = (k) => `<div class="ntfp-line">${icon('check', 20)}<span>${t(k)}</span></div>`;
  overlay.innerHTML = `
    <div class="add-sheet ntfp-sheet" role="dialog" aria-modal="true" tabindex="-1"
         aria-label="${escapeHtml(t('notif_perm_title'))}">
      <div class="sheet-handle"></div>
      <div class="ntfp-icon">${icon('bell', 28)}</div>
      <div class="ntfp-head">
        <div class="ntfp-title">${t('notif_perm_title')}</div>
        <div class="ntfp-body">${t('notif_perm_body')}</div>
      </div>
      <div class="ntfp-lines">
        ${line('notif_perm_l1')}${line('notif_perm_l2')}${line('notif_perm_l3')}${line('notif_perm_l4')}
      </div>
      <div class="rest-sheet-actions">
        <button type="button" class="btn btn-primary btn-block ntfp-cta" data-allow>${t('notif_perm_cta')}</button>
        <button type="button" class="btn btn-ghost btn-block" data-later>${t('notif_perm_later')}</button>
      </div>
    </div>`;
  app.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add('open'));
  const release = holdSheetFocus(overlay);

  const close = () => {
    overlay.__closed = true;
    release();
    // Asked, whichever way it went. The sheet never reappears on its own — the
    // "turn on reminders" row on the notifications page is the only way back,
    // and it is shown exactly while the OS prompt is still winnable.
    DB.notif.setAsked();
    overlay.classList.remove('open');
    setTimeout(() => overlay.remove(), 260);
  };
  // Back, Escape and a navigation close it through here (closeAppSheet), so the
  // one ask is spent on those exits too — "whichever way it went" includes them.
  overlay.__close = close;

  overlay.addEventListener('click', async (e) => {
    if (e.target === overlay || e.target.closest('[data-later]')) { close(); return; }
    if (!e.target.closest('[data-allow]')) return;
    close();
    try {
      if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
        await Notification.requestPermission();
      }
    } catch (_) {}
    // No test notification after enabling, by instruction: the first thing the
    // feature does must be something the user actually wanted.
    armNotifications();
    // The screen it was opened FROM — the reminders page opens it too, and
    // repainting Home left that page stale behind the sheet.
    renderView(currentView);
  });
}

// Called after a session is logged. The gate is `asked`, not a counter, so this
// is safe to call from every save path.
function maybeAskNotifPermission() {
  try {
    if (DB.notif.get().asked) return;
    if (typeof Notification === 'undefined') return;
    if (Notification.permission !== 'default') { DB.notif.setAsked(); return; }
    if (!DB.sessions.listAll().some((s) => s.sets && s.sets.length)) return;
    setTimeout(openNotifPermSheet, 700);   // let the save toast land first
  } catch (_) {}
}

// ===========================================================================
// §8 — THE NOTIFICATIONS PAGE. One screen, three sections, in this order:
//
//   TODAY     what already arrived, and what is still coming — the latter shown
//             with the EXACT words it will carry, at the exact minute. That is
//             the answer to "they are not scheduled correctly": you can read
//             the schedule instead of inferring it from what shows up.
//   EARLIER   the rolling history, which did not exist at all before. The only
//             two records the app kept were per-day dedupe sets that both reset
//             at midnight, so nothing could ever answer "what did I get?".
//   SETTINGS  the controls.
//
// Two things stay deliberately absent:
//   · no quiet-hours setting — quiet hours ARE the outside of the day window,
//     so a second control would be a second source of truth for one fact;
//   · no sound / priority / master-off — those belong to the OS, and copying
//     them here creates two switches where the system's always wins.
//
// The daily cap is no longer among them. It was withheld on the reasoning that
// "a guard offered as an option is a guard the user can switch off" — but a
// guard that silently deletes reminders is a guard the user experiences as a
// broken feature, and they cannot tell the two apart. It is a control now, and
// TODAY names what it held back.
// ===========================================================================

// "Show everything" for the history section. Module-level so a redraw inside the
// page (a toggle, a new dose) does not silently collapse a list the user just
// expanded.
let notifLogExpanded = false;

const NTF_CHANNEL_ICON = {
  train: 'dumbbell', missed: 'dumbbell', supps: 'pill', water: 'droplet',
  food: 'utensils', streak: 'zap', summary: 'bell',
};

// today / yesterday / the date. A log grouped by raw ISO strings reads as data;
// this reads as a diary, which is what the section is.
function notifDayLabel(iso) {
  if (iso === todayISO()) return t('notif_today');
  if (iso === addDaysISO(todayISO(), -1)) return t('notif_yesterday');
  return formatDate(iso);
}

// One row, used by both the arrived list and the coming-up list. `upcoming`
// pulls it back visually: it has not happened yet, and it must not read as
// though it has.
function notifItemHtml(o) {
  return `
    <div class="ntfa-item${o.upcoming ? ' is-upcoming' : ''}"${o.channel ? ` data-open-ch="${escapeHtml(o.channel)}"` : ''}${o.logId ? ` data-log="${escapeHtml(o.logId)}"` : ''}>
      <span class="ntfa-node"></span>
      <span class="ntfa-time num" dir="ltr">${escapeHtml(o.at || '')}</span>
      <span class="ntfa-icon">${icon(NTF_CHANNEL_ICON[o.channel] || 'bell', 18)}</span>
      <span class="ntfa-main">
        <span class="ntfa-title">${escapeHtml(o.title || '')}</span>
        ${o.body ? `<span class="ntfa-body">${escapeHtml(o.body)}</span>` : ''}
      </span>
    </div>`;
}

// TODAY. Everything here is derived at render time from the same two sources
// the delivery paths use — the log and scheduleForDate — so the page cannot
// describe a schedule the app is not actually running.
function notifTodayHtml() {
  const today = todayISO();
  const arrived = DB.notif.logForDate(today);

  let upcoming = [];
  let dropped = 0;
  try {
    upcoming = DB.notif.scheduleForDate(today);
    // The same question without the ceiling. The difference is what the cap ate,
    // and naming it is the difference between a quiet guard and a broken app.
    dropped = Math.max(0, DB.notif.scheduleForDate(today, { noCap: true }).length - upcoming.length);
  } catch (_) {}

  const arrivedHtml = arrived.map((r) => notifItemHtml({
    at: r.at, channel: r.channel, title: r.title, body: r.body, logId: r.id,
  })).join('');

  const upcomingHtml = upcoming.map((it) => {
    let txt = { title: '', body: '' };
    try { txt = DB.notif.text(it); } catch (_) {}
    return notifItemHtml({ at: it.at, channel: it.channel, title: txt.title, body: txt.body, upcoming: true });
  }).join('');

  return `
    <div class="rot-section-title">${t('notif_today')}</div>
    <div class="card ntfa-group">
      ${arrived.length ? `<div class="ntfa-label">${t('notif_arrived')}</div>${arrivedHtml}` : ''}
      <div class="ntfa-label">${t('notif_upcoming')}</div>
      ${upcoming.length ? upcomingHtml : `<div class="ntfa-empty">${t('notif_up_empty')}</div>`}
      ${dropped ? `<div class="ntfa-held">${icon('info', 16)} ${escapeHtml(t('notif_dropped').replace('{n}', fmtNum(dropped)))}</div>` : ''}
    </div>`;
}

// EARLIER. Grouped by day, newest first, today excluded (it is the section
// above). Seven groups then "show all" — a history that opens fully expanded is
// a wall, and one that cannot expand is a tease.
function notifHistoryHtml() {
  const today = todayISO();
  const all = DB.notif.logList().filter((r) => r.date !== today);
  if (!all.length) {
    return `
      <div class="rot-section-title">${t('notif_history')}</div>
      <div class="card ntfa-group">
        <div class="ntfa-empty">
          <div class="ntfa-empty-title">${t('notif_log_empty_title')}</div>
        </div>
      </div>`;
  }
  const days = [];
  all.forEach((r) => { if (days.indexOf(r.date) === -1) days.push(r.date); });
  const shown = notifLogExpanded ? days : days.slice(0, 7);
  const groups = shown.map((d) => `
    <div class="ntfa-day">
      <div class="ntfa-label">${escapeHtml(notifDayLabel(d))}</div>
      ${all.filter((r) => r.date === d).map((r) => notifItemHtml({
        at: r.at, channel: r.channel, title: r.title, body: r.body, logId: r.id,
      })).join('')}
    </div>`).join('');

  return `
    <div class="rot-section-title">${t('notif_history')}</div>
    <div class="card ntfa-group">
      ${groups}
      ${shown.length < days.length ? `<button type="button" class="ntfs-add" id="ntfa-more">${t('notif_show_more')}</button>` : ''}
    </div>
    <button class="settings-action-row is-danger" id="ntfa-clear">
      <div class="settings-action-icon">${icon('trash', 20)}</div>
      <div class="settings-action-main">
        <div class="settings-action-title">${t('notif_clear_log')}</div>
        <div class="settings-action-sub">${t('notif_clear_log_sub')}</div>
      </div>
    </button>`;
}

// Notify.sync() from a SETTINGS change: its {ok:false} used to vanish into an
// empty catch, so 'saved' could show while the OS schedule stayed on the old
// times. 'unsupported' (web) and 'empty' (nothing to schedule) are not failures.
function syncRemindersOrWarn() {
  try {
    if (!window.Notify) return;
    Promise.resolve(Notify.sync()).then((r) => {
      if (!r || r.ok !== false || r.reason === 'unsupported' || r.reason === 'empty' || r.reason === 'prompt') return;
      showToast(r.reason === 'denied' ? t('remind_denied') : t('remind_sync_failed'));
      try { if (window.Cloud && Cloud.reportError) Cloud.reportError('notif', 'sync:' + r.reason, 'notify.js', 0); } catch (_) {}
    }).catch(() => {});
  } catch (_) {}
}
// The same OS sequence after a DAY changed under the reminders (a rest taken, a
// session saved, v418) rather than a setting: the user touched no reminder, so a
// failure is not raised at them — syncRemindersOrWarn's toast would replace the
// one the action itself just raised. The one place the guard on Notify lives.
function resyncAlarms() {
  try {
    if (window.Notify && typeof Notify.sync === 'function') Promise.resolve(Notify.sync()).catch(() => {});
  } catch (_) {}
}
// The same re-sync once per BURST (1500 ms): the day screen and the guided run
// save exercise after exercise, and each sync cancels and re-arms the whole
// horizon. Shared by the session-saved listener (the day screen's summary) and
// the run's own commits, which fire no event — without it a run still going at
// the evening reminder's hour got «no workout logged today» mid-workout.
function queueAlarmResync() {
  clearTimeout(__sessionSyncTimer);
  __sessionSyncTimer = setTimeout(resyncAlarms, 1500);
}
function renderNotifications(el) {
  const cfg = DB.notif.get();
  const ch = cfg.channels;
  const denied = (typeof Notification !== 'undefined' && Notification.permission === 'denied');
  const hasTargets = DB.nutrition.hasTargets();

  const sub = (id) => {
    if (!ch[id].on) return t('notif_sum_off');
    switch (id) {
      case 'train': return ch.train.mode === 'auto'
        ? t('notif_sum_train_auto')
        : t('notif_sum_train_fixed').replace('{at}', ch.train.at);
      case 'supps': return ch.supps.doses.length
        ? t('notif_sum_supps').replace('{n}', fmtNum(ch.supps.doses.length))
        : t('notif_sum_supps_none');
      // One hour, two hours, then 3–10 — Arabic counts them three ways, and
      // «كل 1 ساعات» / "Every 1 hours" was the one-form result. The picker
      // offers 1–3 h; an interval migrated from the old reminders can be more.
      case 'water': {
        const h = Math.round(ch.water.everyMin / 60);
        return (h === 1 ? t('notif_sum_water_1') : h === 2 ? t('notif_sum_water_2') : t('notif_sum_water_n')).replace('{n}', fmtNum(h));
      }
      // Says out loud why it is silent. This channel had a full settings row, a
      // delay picker and translated text for a notification that no code path
      // could ever produce — it was configurable and mute.
      case 'food':
        if (!hasTargets) return t('notif_sum_food_notarget');
        return ch.food.meals.length
          ? t('notif_sum_food').replace('{n}', fmtNum(ch.food.meals.length))
          : t('notif_sum_food_none');
      // Its one setting is its time (v418).
      case 'missed': return t('notif_ch_missed_sub').replace('{time}', ch.missed.at);
      default: return t('notif_sum_streak');
    }
  };
  const ICONS_FOR = NTF_CHANNEL_ICON;

  const row = (id, body) => `
    <div class="ntfs-row${ch[id].on ? '' : ' is-off'}">
      <div class="ntfs-head">
        <span class="ntfs-icon">${icon(ICONS_FOR[id], 22)}</span>
        <span class="ntfs-main">
          <span class="ntfs-title">${t('notif_ch_' + id)}</span>
          <span class="ntfs-sub">${escapeHtml(sub(id))}</span>
        </span>
        <button type="button" class="ntfs-switch${ch[id].on ? ' on' : ''}" role="switch"
                aria-checked="${ch[id].on}" aria-label="${escapeHtml(t('notif_ch_' + id))}"
                data-toggle="${id}"><span class="ntfs-knob"></span></button>
      </div>
      ${ch[id].on && body ? `<div class="ntfs-body">${body}</div>` : ''}
    </div>`;

  const trainBody = `
    <div class="ntfs-choice" role="radiogroup" aria-label="${escapeHtml(t('notif_ch_train'))}">
      <button type="button" class="ntfs-opt${ch.train.mode === 'auto' ? ' sel' : ''}" role="radio" aria-checked="${ch.train.mode === 'auto'}" data-train-mode="auto">${t('notif_train_mode_auto')}</button>
      <button type="button" class="ntfs-opt${ch.train.mode === 'fixed' ? ' sel' : ''}" role="radio" aria-checked="${ch.train.mode === 'fixed'}" data-train-mode="fixed">${t('notif_train_mode_fixed')}</button>
    </div>
    ${ch.train.mode === 'fixed' ? `<input type="time" class="ntfs-time" value="${escapeHtml(ch.train.at)}" aria-label="${escapeHtml(t('notif_train_mode_fixed'))}" data-train-at>` : ''}`;

  // The missed-workout reminder (v418) has one setting, its time; the switch is the row's.
  const missedBody = `<input type="time" class="ntfs-time" value="${escapeHtml(ch.missed.at)}" aria-label="${escapeHtml(t('notif_ch_missed'))}" data-missed-at>`;

  // Doses and meal times are the same shape — {id, at, name} — so they get the
  // same editor. A dose can additionally be LINKED to a real supplement, which
  // is what lets it go quiet once that supplement is ticked off for the day.
  const timeList = (list, rmAttr, addAttr, addLabel) => `
    <div class="ntfs-doses">
      ${list.map((d) => `
        <div class="ntfs-dose">
          <span class="num" dir="ltr">${escapeHtml(d.at || '')}</span>
          <span class="ntfs-dose-name">${escapeHtml(d.name || '')}</span>
          ${d.suppId ? `<span class="ntfs-dose-link" title="${escapeHtml(t('notif_supps_link_hint'))}">${icon('check', 14)}</span>` : ''}
          <button type="button" class="icon-btn" ${rmAttr}="${escapeHtml(d.id)}"
                  aria-label="${escapeHtml(t('delete'))}">${icon('close', 16)}</button>
        </div>`).join('')}
      <button type="button" class="ntfs-add" ${addAttr}>${icon('plus', 20)} ${addLabel}</button>
    </div>`;

  const suppsBody = timeList(ch.supps.doses, 'data-rm-dose', 'data-add-dose', t('notif_supps_add'));

  const waterBody = `
    <div class="ntfs-choice" role="radiogroup" aria-label="${escapeHtml(t('notif_ch_water'))}">
      ${[1, 2, 3].map((h) => `<button type="button" class="ntfs-opt${Math.round(ch.water.everyMin / 60) === h ? ' sel' : ''}" role="radio" aria-checked="${Math.round(ch.water.everyMin / 60) === h}" data-water-h="${h}">${(h === 1 ? t('notif_every_hours_1') : h === 2 ? t('notif_every_hours_2') : t('notif_every_hours_n')).replace('{n}', fmtNum(h))}</button>`).join('')}
    </div>`;

  const foodBody = hasTargets
    ? timeList(ch.food.meals, 'data-rm-meal', 'data-add-meal', t('notif_food_add'))
    : `<div class="ntfs-hint">${t('notif_sum_food_notarget')}</div>`;

  const capOpt = (val, label) => `<button type="button" class="ntfs-opt${String(cfg.cap) === String(val) ? ' sel' : ''}" role="radio" aria-checked="${String(cfg.cap) === String(val)}" data-cap="${val}">${label}</button>`;

  el.innerHTML = `
    <div class="detail-top">
      <button class="back-btn" data-back aria-label="${escapeHtml(t('back'))}">${icon('back', 20)}</button>
      <div class="detail-top-title">${t('notif_settings_title')}</div>
    </div>
    <h1 class="sr-only">${t('notif_settings_title')}</h1>

    ${(!denied && typeof Notification !== 'undefined' && Notification.permission === 'default') ? `
      <button class="settings-action-row ntfs-enable" id="ntfs-enable">
        <div class="settings-action-icon">${icon('bell', 20)}</div>
        <div class="settings-action-main">
          <div class="settings-action-title">${t('notif_perm_cta')}</div>
          <div class="settings-action-sub">${t('notif_perm_body')}</div>
        </div>
      </button>` : ''}

    ${denied ? `
      <div class="ntfs-denied">
        <span class="ntfs-icon">${icon('bellOff', 22)}</span>
        <span class="ntfs-main">
          <span class="ntfs-title">${t('notif_denied')}</span>
          <span class="ntfs-sub">${t('notif_denied_sub')}</span>
        </span>
      </div>` : ''}

    ${notifTodayHtml()}

    ${notifHistoryHtml()}

    <div class="rot-section-title">${t('settings_title')}</div>

    <div class="card ntfs-window">
      <div class="ntfa-label">${t('notif_window_title')}</div>
      <div class="ntfs-window-row">
        <input type="time" class="ntfs-time num" value="${escapeHtml(cfg.window.start)}" data-win="start" aria-label="${escapeHtml(t('notif_window_title'))}">
        <span class="ntfs-window-dash"></span>
        <input type="time" class="ntfs-time num" value="${escapeHtml(cfg.window.end)}" data-win="end" aria-label="${escapeHtml(t('notif_window_title'))}">
      </div>
      <div class="ntfs-hint">${t('notif_window_hint')}</div>
    </div>

    <div class="card ntfs-list">
      ${row('train', trainBody)}
      ${row('missed', missedBody)}
      ${row('supps', suppsBody)}
      ${row('water', waterBody)}
      ${row('food', foodBody)}
      ${row('streak', '')}
    </div>

    <div class="card ntfs-window">
      <div class="ntfa-label">${t('notif_cap_title')}</div>
      <div class="ntfs-choice" role="radiogroup" aria-label="${escapeHtml(t('notif_cap_title'))}">
        ${capOpt('auto', t('notif_cap_auto'))}
        ${capOpt(6, fmtNum(6))}
        ${capOpt(10, fmtNum(10))}
        ${capOpt('none', t('notif_cap_none'))}
      </div>
      <div class="ntfs-hint">${cfg.cap === 'auto' ? t('notif_cap_auto_sub') + ' — ' : ''}${t('notif_cap_hint')}</div>
    </div>

    <div class="ntfs-hint ntfs-foot">${escapeHtml(t('notif_arm_days').replace('{n}', fmtNum(DB.notif.ARM_DAYS)))} · ${t('notif_arm_hint')}</div>
    <div class="ntfs-hint ntfs-foot">${t('notif_sys_hint')}</div>
    <button class="settings-action-row" id="ntfs-sys">
      <div class="settings-action-icon">${icon('settings', 20)}</div>
      <div class="settings-action-main">
        <div class="settings-action-title">${t('notif_sys_open')}</div>
      </div>
    </button>
  `;

  // Opening the page IS reading it, so nothing stays "new" behind you.
  try { DB.notif.logMarkAllSeen(); } catch (_) {}

  // Notify.sync() as well as armNotifications(), and that omission was the whole
  // point of this page failing quietly: armNotifications only re-arms the IN-APP
  // setTimeout path. The OS alarms are armed by sync(), across a 7-day horizon —
  // so switching a channel off, moving the window, or adding a dose left the
  // NATIVE schedule running the OLD settings until some later foreground
  // happened to re-sync. The supplement editor has always called sync() on save;
  // the page dedicated to notification settings did not.
  const redraw = () => {
    armNotifications();
    syncRemindersOrWarn();
    renderNotifications(el);
  };

  el.querySelectorAll('[data-toggle]').forEach((b) => b.addEventListener('click', () => {
    const id = b.dataset.toggle;
    DB.notif.setChannel(id, { on: !DB.notif.get().channels[id].on });
    redraw();
  }));
  el.querySelectorAll('[data-train-mode]').forEach((b) => b.addEventListener('click', () => {
    DB.notif.setChannel('train', { mode: b.dataset.trainMode }); redraw();
  }));
  el.querySelector('[data-train-at]')?.addEventListener('change', (e) => {
    if (e.target.value) { DB.notif.setChannel('train', { at: e.target.value }); redraw(); }
  });
  el.querySelector('[data-missed-at]')?.addEventListener('change', (e) => {
    if (e.target.value) { DB.notif.setChannel('missed', { at: e.target.value }); redraw(); }
  });
  el.querySelectorAll('[data-water-h]').forEach((b) => b.addEventListener('click', () => {
    DB.notif.setChannel('water', { everyMin: Number(b.dataset.waterH) * 60 }); redraw();
  }));
  el.querySelectorAll('[data-cap]').forEach((b) => b.addEventListener('click', () => {
    const v = b.dataset.cap;
    DB.notif.setCap(v === 'auto' || v === 'none' ? v : Number(v));
    redraw();
  }));
  el.querySelectorAll('[data-win]').forEach((i) => i.addEventListener('change', () => {
    if (i.value) { DB.notif.setWindow({ [i.dataset.win]: i.value }); redraw(); }
  }));
  el.querySelectorAll('[data-rm-dose]').forEach((b) => b.addEventListener('click', () => {
    const doses = DB.notif.get().channels.supps.doses.filter((d) => d.id !== b.dataset.rmDose);
    DB.notif.setChannel('supps', { doses }); redraw();
  }));
  el.querySelector('[data-add-dose]')?.addEventListener('click', () => {
    openTimeEntryModal({ kind: 'supps' }, (entry) => {
      const doses = DB.notif.get().channels.supps.doses.slice();
      // The id must be stable — the notification tag is built from it, so a
      // regenerated id would let the same dose notify twice in one day.
      doses.push(entry);
      DB.notif.setChannel('supps', { doses });
      redraw();
    });
  });
  el.querySelectorAll('[data-rm-meal]').forEach((b) => b.addEventListener('click', () => {
    const meals = DB.notif.get().channels.food.meals.filter((m) => m.id !== b.dataset.rmMeal);
    DB.notif.setChannel('food', { meals }); redraw();
  }));
  el.querySelector('[data-add-meal]')?.addEventListener('click', () => {
    openTimeEntryModal({ kind: 'food' }, (entry) => {
      const meals = DB.notif.get().channels.food.meals.slice();
      meals.push(entry);
      DB.notif.setChannel('food', { meals });
      redraw();
    });
  });
  // Tapping a logged or upcoming reminder goes where the reminder itself would
  // have gone — same destFor map, so the page and the notification agree.
  el.querySelectorAll('[data-open-ch]').forEach((r) => r.addEventListener('click', () => {
    notifOpen(r.dataset.openCh);
  }));
  $('#ntfa-more', el)?.addEventListener('click', () => { notifLogExpanded = true; renderNotifications(el); });
  // The log lives on this device alone, outside the blob: no Undo can bring it
  // back, so the one tap that erases it asks first (v433).
  $('#ntfa-clear', el)?.addEventListener('click', () => {
    confirmDialog({
      title: t('notif_clear_log_confirm'), text: '', confirmLabel: t('notif_clear_log'), variant: 'danger',
      onConfirm: () => {
        DB.notif.logClear();
        notifLogExpanded = false;
        renderNotifications(el);
        // The row that asked left with the history it cleared — land on the
        // page's own way back, not <body>.
        el.querySelector('[data-back]')?.focus({ preventScroll: true });
        try { showToast(t('notif_cleared')); } catch (_) {}
      },
    });
  });
  // The ONLY way back to the OS prompt after "not now". Without it that button
  // is a one-way door: the sheet never reopens by itself, so a user who
  // deferred once could never enable reminders from inside the app again.
  $('#ntfs-enable', el)?.addEventListener('click', () => openNotifPermSheet());
  // The native health check — permission state, what Android actually holds,
  // exact-alarm status, and a real test notification. Kept because every
  // failure on this path is INVISIBLE: a refused permission, a muted channel
  // and a battery optimiser sitting on the alarm all look identical to "the
  // feature is broken". It is reached only from here now, so there is one
  // entry point to notifications and one place that schedules them.
  $('#ntfs-sys', el)?.addEventListener('click', () => openRemindersModal());
}

// A time plus a name — for a supplement dose and for a meal alike, because they
// are the same record ({id, at, name}) and deserve the same editor rather than
// two that can drift.
//
// For a dose there is one more field: an optional link to a real supplement.
// That link is what makes "logging something cancels its reminder" true for
// more than water — scheduleForDate drops a linked dose once DB.supplements
// says it was taken. It is a PICKER, never a name match: matching by name is
// silently wrong the moment a supplement is renamed.
function openTimeEntryModal(opts, onSave) {
  const isSupp = opts.kind === 'supps';
  const supps = isSupp ? DB.supplements.list() : [];
  const overlay = openModal(`
    <div class="modal-title">${isSupp ? t('notif_supps_add') : t('notif_food_add')}</div>
    ${isSupp && supps.length ? `
      <div class="form-group">
        <label class="form-label" for="dose-link">${t('notif_supps_link')}</label>
        <select class="form-input" id="dose-link">
          <option value="">${escapeHtml(t('notif_supps_link_none'))}</option>
          ${supps.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name || '')}</option>`).join('')}
        </select>
        <div class="ntfs-hint">${t('notif_supps_link_hint')}</div>
      </div>` : ''}
    <div class="form-group">
      <label class="form-label" for="dose-name">${isSupp ? t('notif_supps_name') : t('notif_food_name')}</label>
      <input type="text" class="form-input" id="dose-name" maxlength="40">
    </div>
    <div class="form-group">
      <label class="form-label" for="dose-at">${t('notif_supps_time')}</label>
      <input type="time" class="form-input num" id="dose-at" value="08:00">
    </div>
    <div class="form-actions">
      <button type="button" class="btn btn-ghost" data-close>${t('cancel')}</button>
      <button type="button" class="btn btn-primary" data-ok>${t('save')}</button>
    </div>
  `);
  const link = overlay.querySelector('#dose-link');
  const nameInput = overlay.querySelector('#dose-name');
  // Picking a supplement fills the name, so the common case is one choice and
  // not two. Typing over it afterwards is still allowed — the link is what the
  // schedule uses, the name is only what the notification says.
  link?.addEventListener('change', () => {
    const s = supps.find((x) => x.id === link.value);
    if (s && !nameInput.value.trim()) nameInput.value = s.name || '';
  });
  overlay.querySelector('[data-ok]').addEventListener('click', () => {
    const name = (nameInput.value || '').trim();
    const at = overlay.querySelector('#dose-at').value || '';
    if (!name || !at) return;          // both required; the button just does nothing
    closeModal();
    onSave({ id: 'd' + Date.now().toString(36), at, name, suppId: (link && link.value) || null });
  });
  setTimeout(() => nameInput?.focus(), 40);
}

// ===========================================================================
// NOTIFICATION DELIVERY — APPLY-notifications.md §3.2
//
// The spec's shape, and the owner's decision: DB.notif.scheduleAll() is the
// single source of truth for WHAT and WHEN, and everything platform-specific
// lives behind this one function. Swapping the mechanism later — a push server,
// a different native plugin — touches deliver() and nothing above it.
//
// No service worker, by decision. index.html unregisters every service worker
// on load and that block is load-bearing: it is what rescues a device still on
// a pre-v109 bundled APK. So on the web the reminder arrives while the app is
// open, as the in-app bar (§5.1's rule, which says exactly that: app open ⇒ no
// system notification). The §5.2/§5.3 action buttons need a worker and are
// therefore not built; nothing here pretends otherwise.
// ===========================================================================

// One timer per scheduled item, cleared wholesale on re-arm so a settings
// change can never leave an orphan firing the old time.
let notifTimers = [];

// The text builder that used to live here has moved to DB.notif.text().
//
// It was the GOOD one — it read live DB data — but it was only ever reachable
// from the in-app bar, while notify.js carried a second, poorer builder that fed
// every notification that actually reached a phone. Two builders for one
// sentence. It lives in storage.js now because that file loads before both
// app.js and notify.js, so both can call it.

// Where a notification takes you when tapped — §5.3's destinations, minus the
// per-button rows, which need the worker we are not registering. The map itself
// is DB.notif.destFor(), because notify.js needs the same answer and its own
// copy had drifted into keying off a field these items never carried.
function notifOpen(channel) {
  const d = DB.notif.destFor(channel);
  navigate(d.view, d.context);
}

/**
 * Deliver ONE scheduled item. The only place that knows about platforms.
 * @param {{at:string, channel:string, tag:string, payload:object}} item
 */
function deliver(item) {
  if (!item || !item.channel) return;
  // The channel switch is checked HERE too, not only at schedule time: a user
  // can turn a channel off in the minutes between arming the timer and its
  // firing, and the spec is explicit that the switch is honoured before every
  // single send, without exception.
  const cfg = DB.notif.get();
  const ch = cfg.channels[item.channel];
  if (!ch || !ch.on) return;
  // READ, not consume. markSent() both tests and spends the tag, and it used to
  // be called here — before the visibility test and before the native
  // early-return below. On a native shell with the app backgrounded that burned
  // the tag AND a slot of the daily cap while displaying absolutely nothing, and
  // the OS alarm that did the real notifying recorded neither. The spend now
  // happens at each actual display site.
  if (DB.notif.alreadySent(item.tag)) return;
  // ASKED AGAIN AT FIRE TIME: the timer was armed with the day's state as it
  // stood then, and ticking a dose, eating to the target or training does not
  // re-arm it. This asked about water alone, so a dose ticked at 07:58 still
  // said «take it» at 08:00 and a kept streak was «at risk» at 19:30. The same
  // predicate scheduleForDate() arms by, so the two cannot drift; a reminder it
  // drops is dropped WITHOUT spending its tag — a later slot is then unaffected
  // if the user undoes what they logged.
  if (!DB.notif.stillDue(item)) return;

  const { title, body } = DB.notif.text(item);
  if (!title) return;

  const record = (path) => DB.notif.logAdd({
    tag: item.tag, date: item.date || todayISO(), at: item.at,
    channel: item.channel, title, body, path,
  });

  // App visible → the bar, never a system notification.
  if (document.visibilityState === 'visible') {
    if (!DB.notif.markSent(item.tag)) return;    // the atomic compare-and-set
    record('bar');
    showNotifBar({ channel: item.channel, title, body, onOpen: () => notifOpen(item.channel) });
    return;
  }

  // Native shell, app not in front → deliberately nothing here, and NOTHING
  // SPENT. The tag and the cap slot survive for the OS alarm that will actually
  // deliver this, which is armed by Notify.sync() through the Capacitor plugin
  // — the thing that owns the channels, the permissions, the exact-alarm flags
  // and the boot receiver. A JS setTimeout in a backgrounded WebView is not an
  // alarm; sending from here would either do nothing or double up with the real
  // one. The delivery is recorded instead by the plugin's own listener and by
  // Notify.reconcile() on the next foreground.
  if (window.Notify && window.Notify.isNative && window.Notify.isNative()) return;

  // Web, backgrounded, permission already granted. Page-level Notification has
  // no action buttons — those need a service worker — so it carries the text
  // and the tap, which is what §5.1 leaves for this case anyway.
  try {
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      if (!DB.notif.markSent(item.tag)) return;
      record('web');
      const n = new Notification(title, {
        body,
        tag: item.tag,
        badge: 'icons/badge-96.png',
        icon: 'icons/cat-' + item.channel + '-192.png',
        silent: item.channel === 'water' || item.channel === 'food',
        lang: DB.prefs.get().lang || 'en',
        dir: (DB.prefs.get().lang === 'ar') ? 'rtl' : 'ltr',
      });
      n.onclick = () => { window.focus(); notifOpen(item.channel); n.close(); };
    }
  } catch (_) {}
}

/**
 * Arm today's remaining reminders. Safe to call as often as you like — it
 * clears every existing timer first, so a settings change re-arms cleanly
 * instead of stacking a second set on top of the first.
 */
function armNotifications() {
  notifTimers.forEach(clearTimeout);
  notifTimers = [];
  // The one-time v208 migration used to run ONLY from inside Notify.sync(),
  // after its `if (!supported()) return` bail — so on the web it never ran at
  // all: STATE.notif stayed null forever while get() kept handing back
  // un-persisted defaults, and every supplement time the user had already
  // configured was silently discarded. This function runs at boot on EVERY
  // platform, and the migration is idempotent (`if (STATE.notif) return false`).
  try { DB.notif.migrateFromReminders(); } catch (_) {}
  let items = [];
  // Today only. A setTimeout cannot outlive the session, so there is nothing to
  // gain from the multi-day horizon here — that is the native path's job.
  try { items = DB.notif.scheduleAll(); } catch (_) { return; }
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  items.forEach((it) => {
    const [h, m] = String(it.at).split(':').map(Number);
    if (!(h >= 0 && h < 24 && m >= 0 && m < 60)) return;
    const delay = (h * 60 + m - nowMin) * 60000;
    // Past due is NOT fired retroactively. A reminder that arrives hours late
    // is worse than none: it asks for something the moment has passed for, and
    // it spends one of the day's six on nothing.
    if (delay <= 0) return;
    notifTimers.push(setTimeout(() => deliver(it), delay));
  });
  return notifTimers.length;
}

/* ── what the rest of the app tells this domain ───────────────────────────
 *
 * Both of these used to be DIRECT CALLS from other domains: three workout save
 * paths called maybeAskNotifPermission(), and two supplement paths called
 * armNotifications() followed by syncRemindersOrWarn(). Every one of them was
 * inside a bare try/catch or was an unguarded call, so a rename would have made
 * them silently do nothing — the exact shape of the v251 failure, where the
 * arming function had no caller on the normal path and no reminders existed at
 * all on the web.
 *
 * ⚠️ AN EVENT IS NOT TIDINESS HERE, IT IS THE ONLY VERSION A CHECK CAN SEE.
 * Contract 7 refuses a `vault:*` event that is dispatched and never listened
 * for, or listened for and never dispatched. It has no way to see a swallowed
 * ReferenceError. The dispatch is also SYNCHRONOUS, so nothing about the order
 * of work changes — this is the same code running at the same moment, reached
 * by a name the tooling can check.
 */
// A saved session silences today's training and missed-workout reminders
// (DB.notif.stillDue, v418), but the OS still holds the alarms armed before it,
// so they are re-synced — once per burst, because the day screen saves exercise
// after exercise and each sync cancels and re-arms the whole horizon. Its timer
// (__sessionSyncTimer) is declared with the bar's state below.
window.addEventListener('vault:session-saved', () => {
  maybeAskNotifPermission();
  queueAlarmResync();
});
window.addEventListener('vault:reminders-changed', () => {
  // The pair, in the order the supplement sheet used: arm the in-app timers
  // first, then run the OS sequence, which is what reports a failure to the user.
  try { armNotifications(); } catch (_) {}
  syncRemindersOrWarn();
});
// A DRINK OR A MEAL LOGGED RE-ARMS TODAY'S ALARMS (v445). Today's water and
// meal reminders carry one figure («بقي نحو 4 أكواب», «بقي 850 سعرة اليوم»),
// and the OS holds the words baked when the alarm was armed; whether the
// reminder is still due at all (DB.notif.stillDue: a goal met is silent) was
// answered then too. Until v445 only a saved session, a settings change and
// the next foreground re-armed, so a reminder armed in the morning could say
// «10 cups to go» in the evening, hours after the goal was met. Every write
// fires vault:save-state; only one that MOVED today's water or calories
// re-syncs, on the same once-per-burst queue as a saved session. A page that
// could not read the figures when this line ran starts from null, and its
// first reading re-syncs once: one sync too many, never a change swallowed.
function remindFigures() {
  try { const d = todayISO(); return d + '|' + DB.water.get(d) + '|' + Math.round(DB.foodLogs.totalsForDate(d).calories || 0); } catch (_) { return null; }
}
let __remindFigures = remindFigures();
window.addEventListener('vault:save-state', () => {
  const now = remindFigures();
  if (now === null || now === __remindFigures) return;
  __remindFigures = now;
  queueAlarmResync();
});

// ===========================================================================
// THE IN-APP NOTIFICATION BAR — APPLY-notifications.md §9
//
// When the app is OPEN a reminder must not become a system notification (§5.1);
// it becomes this. It is also the spec's single template for confirmations and
// errors, so the only things that vary are the icon and, for an error, the
// border colour. There is no green success variant by instruction — the icon
// already carries that — and no close button: three dismiss directions plus the
// 5s timeout are enough, and a button would steal touch area from the
// tap-to-open that is the bar's whole purpose.
//
// This does NOT replace showToast(). The toast grew an action button (the undo
// on a pulled-forward day, v229) and this bar is specified with no buttons at
// all, so folding one into the other would delete an affordance the owner asked
// for. They coexist: the toast is "you did something, here is the way back";
// the bar is "here is something you did not ask for right now".
// ===========================================================================

// One bar on screen at a time (§9.4). Held in a variable rather than queried
// from the DOM, so a bar still animating away keeps the next one waiting.
let ntfCurrent = null;
let ntfTimer = null;
// The bars WAITING their turn, oldest first, at most one per channel — a later
// word for a waiting channel replaces its words, never adds a second bar.
let ntfQueue = [];
// The session-saved re-sync's debounce (v418, the listener above). Declared here,
// not above that listener: test-notif-events.js reads a column-0 declaration as
// the start of a new owner, and the listener block must stay the shell's.
let __sessionSyncTimer = null;

const NTF_ICON = {
  train: 'dumbbell', missed: 'dumbbell', supps: 'pill', water: 'droplet',
  food: 'utensils', streak: 'zap', summary: 'bell',
  ok: 'check', error: 'info',
};

/**
 * @param {{channel?:string, title:string, body?:string,
 *          kind?:'reminder'|'ok'|'error', onOpen?:function}} p
 */
function showNotifBar(p) {
  const host = document.querySelector('.app');
  if (!host || !p || !p.title) return;

  const kind = p.kind || 'reminder';
  const channel = p.channel || (kind === 'error' ? 'error' : 'ok');
  // A bar taken off the page by something else is not on screen.
  if (ntfCurrent && !ntfCurrent.el.isConnected) ntfCurrent = null;

  // Same channel, still on screen and NOT on its way out → swap the words, do
  // not replay the entrance. Re-animating for a changed number is motion
  // carrying no information, and it restarts a countdown the reader may be
  // halfway through. A leaving bar is not a place to put words: they vanished
  // with it, so a reminder arriving in its 200ms exit was never seen.
  if (ntfCurrent && !ntfCurrent.spent && ntfCurrent.channel === channel) {
    ntfSetText(ntfCurrent.el, p);
    try { if (typeof toastUnder === 'function') toastUnder(); } catch (_) {}   // v446: the bar may have grown a line over a toast from the top
    ntfCurrent.onOpen = p.onOpen;
    ntfArmTimer(ntfCurrent);
    return;
  }

  // ANOTHER BAR IS UP, OR LEAVING → this one WAITS ITS TURN, and each gets its
  // own five seconds. It used to REPLACE: null the current bar and mount the new
  // one 120ms later — so a third reminder inside that window mounted at once,
  // the delayed mount then cancelled its timer and took the slot, and the third
  // bar stayed on screen until a swipe. Three channels in one minute is the
  // ordinary case (out-of-window doses and meals all move to window.start), and
  // of those the first was shown for 120ms and the second not at all.
  if (ntfCurrent) {
    const wait = { p, kind, channel };
    const i = ntfQueue.findIndex((q) => q.channel === channel);
    if (i >= 0) ntfQueue[i] = wait; else ntfQueue.push(wait);
    return;
  }
  ntfMount(host, p, kind, channel);
}

// The next waiting bar, once the one on screen has gone.
function ntfNext() {
  const host = document.querySelector('.app');
  const q = ntfQueue.shift();
  if (host && q) ntfMount(host, q.p, q.kind, q.channel);
}

// A bar's words. The body span is made when a later update brings a body the
// first words did not have — `if (b)` alone dropped it.
function ntfSetText(el, p) {
  el.querySelector('.ntf-title').textContent = p.title;
  let b = el.querySelector('.ntf-body');
  if (!b && p.body) {
    b = document.createElement('span');
    b.className = 'ntf-body';
    el.querySelector('.ntf-text').appendChild(b);
  }
  if (b) b.textContent = p.body || '';
}

function ntfMount(host, p, kind, channel) {
  clearTimeout(ntfTimer);
  const el = document.createElement('div');
  el.className = 'ntf-bar is-enter' + (kind === 'error' ? ' is-error' : '');
  // An error interrupts; a confirmation must not. `alert` preempts a screen
  // reader mid-sentence, which is right for "no connection" and wrong for
  // "saved" — hence two roles rather than one.
  el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  el.setAttribute('aria-live', kind === 'error' ? 'assertive' : 'polite');
  el.innerHTML =
    '<span class="ntf-icon">' + icon(NTF_ICON[channel] || 'bell', 22) + '</span>' +
    '<span class="ntf-text"><span class="ntf-title"></span>' +
    (p.body ? '<span class="ntf-body"></span>' : '') + '</span>';
  el.querySelector('.ntf-title').textContent = p.title;
  if (p.body) el.querySelector('.ntf-body').textContent = p.body;
  host.appendChild(el);
  // A toast from the top that is already up (v446: the guided run) steps under the bar.
  try { if (typeof toastUnder === 'function') toastUnder(); } catch (_) {}

  const state = { el, channel, onOpen: p.onOpen, spent: false };
  ntfCurrent = state;

  // Enter from OUTSIDE the top edge, not from just above its resting place: its
  // own top offset plus its height plus 12. Measured, because the height
  // depends on whether there is a body line.
  const rect = el.getBoundingClientRect();
  const from = -(rect.top + rect.height + 12);
  el.style.transform = 'translateY(' + from + 'px)';
  requestAnimationFrame(() => {
    el.classList.add('is-anim');
    el.classList.remove('is-enter');
    el.style.transform = 'translateY(0)';
    el.style.opacity = '1';
  });

  ntfBindGesture(state);
  ntfArmTimer(state);
  return state;
}

// 5s — and the countdown STOPS at the first pointerdown and never resumes.
// Someone who touched the bar is reading it; removing it on a schedule after
// that is the app overruling them.
function ntfArmTimer(state) {
  clearTimeout(ntfTimer);
  ntfTimer = setTimeout(() => ntfDismiss(state, 'y'), 5000);
}

function ntfBindGesture(state) {
  const el = state.el;
  let x0 = 0, y0 = 0, t0 = 0, dx = 0, ty = 0, dragging = false;

  el.addEventListener('pointerdown', (e) => {
    if (state.spent) return;
    clearTimeout(ntfTimer);          // touched → the auto-dismiss is over
    dragging = true;
    x0 = e.clientX; y0 = e.clientY; t0 = Date.now();
    dx = 0; ty = 0;
    el.classList.remove('is-anim', 'is-return');
    // Capture, or a fast drag that leaves the element stops delivering moves
    // and the bar freezes mid-gesture with no pointerup to release it.
    try { el.setPointerCapture(e.pointerId); } catch (_) {}
  });

  el.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    dx = e.clientX - x0;
    const raw = e.clientY - y0;
    // Up follows the finger 1:1; down is resisted to 14% — it moves just enough
    // to say "not this way" without implying downward is a dismissal.
    ty = raw < 0 ? raw : raw * 0.14;
    el.style.transform = 'translate(' + dx + 'px, ' + ty + 'px)';
    const op = 1 - Math.abs(dx) / 240 - Math.max(0, -ty) / 170;
    el.style.opacity = String(Math.max(0.15, op));
  });

  const end = (e) => {
    if (!dragging) return;
    dragging = false;
    try { el.releasePointerCapture(e.pointerId); } catch (_) {}
    const moved = Math.hypot(dx, e.clientY - y0);
    // A tap is small AND quick. Distance alone would call a slow deliberate
    // press a tap; time alone would call a fast flick one.
    if (moved < 5 && Date.now() - t0 < 400) { ntfOpen(state); return; }
    // Both directions dismiss, and the threshold does not flip with the UI
    // language — the gesture is physical, not textual.
    if (Math.abs(dx) > 90) { ntfDismiss(state, 'x', dx > 0 ? 460 : -460); return; }
    if (ty < -56) { ntfDismiss(state, 'y'); return; }
    el.classList.add('is-return');
    el.style.transform = 'translate(0, 0)';
    el.style.opacity = '1';
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

function ntfOpen(state) {
  const fn = state.onOpen;
  ntfDismiss(state, 'y');
  if (typeof fn === 'function') { try { fn(); } catch (_) {} }
}

function ntfDismiss(state, axis, to) {
  if (!state || state.spent) return;
  state.spent = true;
  clearTimeout(ntfTimer);
  const el = state.el;
  el.classList.remove('is-anim', 'is-return');
  el.classList.add(axis === 'x' ? 'is-outx' : 'is-outy');
  el.style.transform = axis === 'x' ? 'translateX(' + to + 'px)' : 'translateY(-260px)';
  el.style.opacity = '0';
  setTimeout(() => {
    el.remove();
    if (ntfCurrent === state) { ntfCurrent = null; ntfNext(); }
  }, axis === 'x' ? 220 : 200);
}

// ==========================================================================
// VAULT Top Bar
// ==========================================================================
function vaultBar({ action = '', actionLabel = '' } = {}) {
  return `
    <div class="vault-bar">
      <div class="vault-logo">${brandLockup('header')}</div>
      <div class="vault-bar-actions">
        <button class="vault-action" data-unified-search aria-label="${escapeHtml(t('cx_search'))}">${icon('search', 19)}</button>
        ${action ? `<button class="vault-action" data-vault-action${actionLabel ? ` aria-label="${escapeHtml(actionLabel)}"` : ''}>${action}</button>` : ''}
      </div>
    </div>
  `;
}

document.addEventListener('click', event => { if (event.target.closest('[data-unified-search]')) openUnifiedSearch(); if (event.target.closest('[data-recent-changes]')) openRecentChanges(); if (event.target.closest('[data-plan-history]')) openPreviousPrograms(); });

function bindVaultAction(handler, scope) {
  // SCOPE TO THE ELEMENT BEING RENDERED, never to "whatever is active". Every
  // view stays in the DOM, and a render can be DEFERRED (the cardio fold waits
  // 180ms before repainting Home), so the active view is not necessarily the
  // view this handler belongs to. Asking for .view.active bound Home's Settings
  // action onto Program's top-bar button whenever the user switched tabs inside
  // that window. The fallback keeps the old behaviour for any caller with no
  // element to hand.
  const root = scope || document.querySelector('.view.active');
  const btn = root && root.querySelector('[data-vault-action]');
  if (btn && handler) btn.addEventListener('click', handler);
}

// ==========================================================================
// Router
// ==========================================================================
let currentView = 'home';
// Set for exactly one render when a tab slide is carrying the screen in, so the
// staggered entry stands down (APPLY-motion.md rule 5).
// The tab direction of the arrival in flight: +1 for a later tab, -1 for an
// earlier one, 0 when the arrival is not a move across the bottom nav. Set by
// navigate(), spent by the render it belongs to and zeroed either way.
//
// It replaced __vltSlid (v346), whose only job was to keep the stagger and the
// frame slide from running together. With the frame no longer moving there is
// nothing to keep apart: every arrival IS the stagger, and the only thing the
// render still needs from navigate() is which way you moved.
let __vltEnterDir = 0;
// OWNER OVERRIDE of APPLY-motion.md rule 5 ('first render only'): the entry
// plays EVERY time you arrive at a screen, not once per session.
//
// But arriving is not the same as re-rendering. Every save in this app calls
// renderView again — log a set, tick a cardio row, land a sync — and staggering
// there would make the screen jump under your thumb while you work. So the flag
// is set by navigate() alone, and a re-render in place stays still.
let __vltArriving = false;
// v432: the arrival is a RETURN (Back) or a REPEAT (the lit tab tapped again),
// so it takes the fast step — a return is not a deliberate opening. Carried as
// its own intent (`opts.fast`, set by goBack and the bottom-nav tap), never
// read off `fromPop`: the boot and the widget quick action pass fromPop only
// to keep the history flat, and those are deliberate openings.
let __vltFast = false;
let viewContext = {};
// In-app navigation history so the Android hardware back button steps back one
// screen instead of quitting the app. Each entry is { view, context }.
let navStack = [{ view: 'home', context: {} }];

function navigate(view, context = {}, opts = {}) {
  // FLUSH A HALF-TYPED SET BEFORE THE SCREEN CHANGES. The guided-run inputs
  // commit on blur, but navigating away only hides the section — the focused
  // field is not reliably blurred when its container merely gets display:none,
  // so a number typed and then "backed out of" could be lost. Blurring here
  // fires that same commit handler; it is a no-op everywhere else.
  try {
    const ae = document.activeElement;
    if (ae && typeof ae.blur === 'function' && ae.closest?.('.run-set-row')) ae.blur();
  } catch (_) {}

  // The tab slide needs to know where you came FROM, and currentView is about
  // to become where you are going.
  const currentViewBefore = currentView;
  currentView = view;
  viewContext = context;
  // The guided run holds its uploads (see Cloud's PACE); any other screen
  // sends what it held. After the blur above, so a half-typed set is in it.
  if (window.Cloud && Cloud.pace) Cloud.pace(view === 'session-run' ? 'run' : 'normal');

  document.querySelector('.img-lightbox')?.remove();
  // The sheets on `.app` (not #modal-root) must not outlive the screen they were
  // opened from, and removing one is not a close: each goes through its own
  // hook — the reorder keeps what was moved, the permission sheet spends its
  // ask — told it is being LEFT, so nothing repaints the view on its way out,
  // and is taken off at once rather than slid down over the next screen.
  document.querySelectorAll('.app > .sheet-overlay').forEach((s) => {
    if (s.__close && !s.__closed) { try { s.__close({ leaving: true }); } catch (_) {} }
    s.remove();
  });
  // A LIVE rest follows you: the bar floats over whatever screen comes next and
  // slots back above Prev/Next when you return (ensureRestBar). An idle bar has
  // nothing to carry and is dropped. It used to be torn down either way — log a
  // shake on the Food tab mid-rest and the countdown was simply gone.
  if (typeof parkRestBar === 'function') parkRestBar();
  // Dismiss any lingering toast (e.g. an "Undo set" action toast) — its action
  // is scoped to the view it was raised from, so leaving cancels it. Therefore a
  // confirmation toast for an action that ends in navigate() must be raised
  // AFTER the navigate, or it dies here before a frame is painted.
  if (typeof hideToast === 'function') hideToast();

  // The screen being left remembers its scroll offset on its own stack entry;
  // a Back (fromPop) restores the offset of the entry it returns to, below.
  // Every return from a detail used to land at the top of the list. This MUST
  // come before the .active toggle: hiding the outgoing view collapses the
  // scroller and its scrollTop reads 0 from then on.
  const mainEl = $('.main');
  if (!opts.fromPop) { const leaving = navStack[navStack.length - 1]; if (leaving && mainEl) leaving.scrollY = mainEl.scrollTop; }
  // ── THE DIRECTION OF THE ARRIVAL ─────────────────────────────────────────
  // Only a move between the five BOTTOM-NAV tabs has a direction. A detail
  // screen is a step INTO the tab you are already on, not a move across the
  // row, so it arrives with the plain upward stagger — giving it a sideways
  // one would say something untrue about where you went.
  //
  // Resolved BEFORE the toggle below, because the leaving view is found with
  // `.view.active` and after the toggle that lookup returns the ARRIVING view.
  const TABS = ['workouts', 'cardio', 'home', 'food', 'sleep'];
  let enterDir = 0;
  if (window.VltMotion && !opts.noSlide) {
    const fromEl = document.querySelector('.view.active');
    const toEl = document.querySelector(`.view[data-view="${view}"]`);
    const a = TABS.indexOf(currentViewBefore), b = TABS.indexOf(view);
    if (fromEl && toEl && fromEl !== toEl && a >= 0 && b >= 0) {
      // A later tab arrives from the trailing side. The ORDER is the whole
      // answer: Back to an earlier tab is the same physical move as tapping
      // that earlier tab, so it is already reversed. Multiplying by fromPop as
      // well negated it twice — measured: forward and Back both gave -1.
      enterDir = b > a ? 1 : -1;
      // The tab answers the touch itself; the screen is the stagger below.
      VltMotion.switchTab({ btn: document.querySelector(`.nav-btn[data-view="${view}"]`) });
    }
  }
  $$('.view').forEach((v) => v.classList.toggle('active', v.dataset.view === view));
  // Spent by the render this navigation is about to run. Rule 5 said the
  // stagger and the slide must never run together; with the slide gone the
  // stagger IS the arrival, and the direction is all it needs from here.
  __vltEnterDir = enterDir;
  __vltArriving = true;
  __vltFast = !!opts.fast;
  // Publish the active view on <body>: .bottom-nav is a SIBLING of <main>, so
  // nothing rooted at .view can select it, and the guided-run screen needs to
  // opt out of the keyboard-open nav hide (see styles.css).
  document.body.dataset.view = view;

  // Which bottom-nav tab stays lit on a child screen. Everything reached FROM the
  // Program tab points back at it — the rotation editor and the records list moved
  // there out of Home's tool rail, and the exercise browser plus the muscle history
  // are only reachable through it now.
  const navMap = {
    home: 'home', workouts: 'workouts',
    exercises: 'workouts', 'exercise-detail': 'workouts', 'custom-exercises': 'workouts',
    planner: 'workouts', 'personal-records': 'workouts', 'muscle-sessions': 'workouts',
    cardio: 'cardio', food: 'food', sleep: 'sleep',
    compare: 'home', settings: 'home', calendar: 'home', supplements: 'home', foodlog: 'food',
    suggestions: 'food',   // «اقتراحات اليوم» (v422): its door is on Food, so Food stays lit
    sleeplog: 'sleep', cardiolog: 'cardio',   // each log is a step INTO its tab, like the food log
    day: 'home', notifications: 'home',
    'session-day': 'workouts', 'session-run': 'workouts',   // the run screens belong to Program; without this no tab was lit
  };
  const highlightView = navMap[view] || view;
  // The lit tab is the current page to a screen reader too, not only a colour.
  $$('.nav-btn').forEach((b) => {
    const on = b.dataset.view === highlightView;
    b.classList.toggle('active', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });

  renderView(view);
  if (mainEl) {
    const y = opts.fromPop ? ((navStack[navStack.length - 1] || {}).scrollY || 0) : 0;
    mainEl.scrollTop = y;
    if (y) requestAnimationFrame(() => { mainEl.scrollTop = y; });   // once more after images/layout settle
  }

  // Record the step for the back button — unless we got here BY going back.
  if (!opts.fromPop) {
    // Don't stack a duplicate of the screen we're already on. Tapping the bottom
    // nav re-navigates with an EMPTY context, so tab-hopping (Train → Food → Home
    // → Food …) used to push an entry every time — turning the Android hardware
    // back button into a dozens-of-presses walk before the app would exit, and
    // pinning every visited view's context (including whole session runState
    // objects) in memory for the life of the process.
    const top = navStack[navStack.length - 1];
    const isDupRoot = top && top.view === view && Object.keys(context || {}).length === 0
      && Object.keys(top.context || {}).length === 0;
    if (!isDupRoot) {
      navStack.push({ view, context });
      // Hard cap: a pathological session can't grow this without bound. Keep the
      // root entry so goBack() can still reach home.
      if (navStack.length > 40) navStack.splice(1, navStack.length - 40);
      try { history.pushState({ depth: navStack.length }, ''); } catch (_) {}
    }
  }
}

// THE SHEETS THAT LIVE ON .app, NOT #modal-root — rest, train-anyway, reorder,
// the permission sheet and the food add-sheet. goBack() knew the add-sheet
// alone, so on Home (the root) Back returned false with any of the other four
// open and the APK's listener — `if (!goBack()) App.exitApp()` — quit the app
// under the sheet; anywhere else it popped the screen and left the sheet over
// the next one. Each creator hands its OWN close to the router as
// overlay.__close and marks overlay.__closed once it is leaving, because
// removing the node is not a close: the reorder writes once on close and the
// permission sheet spends its one ask there. A sheet with no hook closes by the
// exit alone, which is all the add-sheet's close() does.
function liveAppSheet() {
  for (const s of document.querySelectorAll('.app > .sheet-overlay')) {
    // A hooked sheet is live from the moment it mounts — `.open` arrives a
    // frame later — until its close starts; an unhooked one while it is open.
    if (s.__close ? !s.__closed : s.classList.contains('open')) return s;
  }
  return null;
}
function closeAppSheet() {
  const s = liveAppSheet();
  if (!s) return false;
  if (s.__close) { try { s.__close(); } catch (_) {} } else { s.classList.remove('open'); setTimeout(() => s.remove(), 260); }
  return true;
}

// Step back one screen inside the app. Returns true if it handled the back,
// false if we're at the root (caller should exit the app). A modal, a sheet —
// or the auth gate — is dismissed first; otherwise we pop the nav history.
function goBack() {
  // ⚠️ THE VAULT DOOR IS NOT A SCREEN YOU CAN LEAVE. On the APK, Back at the
  // root calls App.exitApp() — so a press during the 2.4s launch sequence QUIT
  // THE APP, which is the one thing an impatient tap on a loading screen must
  // never do. Swallowed while the door is up; the popstate handler re-pushes
  // the entry, so the history depth is unchanged.
  if (document.getElementById("splash")) return true;
  // A full-screen image lightbox lives on document.body (outside #modal-root),
  // so dismiss it first — otherwise "back" would navigate underneath it.
  const lb = document.querySelector('.img-lightbox');
  if (lb) { lb.remove(); return true; }
  // `:not(.is-out)` — a sheet the user already dismissed lingers in the DOM for
  // its 260ms exit. Reading the root as 'non-empty' there made Back close a
  // corpse instead of popping the view, so one press did nothing.
  // A dialog opened with dismissible:false MUST be answered (the duplicate-account
  // hold is one): Back is swallowed the way the splash swallows it, never closed.
  if (document.querySelector('#modal-root .modal-overlay[data-dismissible="0"]:not(.is-out)')) return true;
  // true even when a dirty sheet REFUSED the close (v433): Back was handled —
  // answering false here would let the Android handler exit the app.
  if (document.querySelector('#modal-root .modal-overlay:not(.is-out)')) { requestClose(); return true; }
  // A sheet on `.app` sits UNDER #modal-root, so it goes second — Back takes the
  // top-most layer — and before the view: it closes, the screen stays.
  if (closeAppSheet()) return true;
  if (document.getElementById('auth-gate')) return true; // don't slip behind login
  if (navStack.length > 1) {
    navStack.pop();
    const prev = navStack[navStack.length - 1];
    navigate(prev.view, prev.context, { fromPop: true, fast: true });
    return true;
  }
  return false; // at the root (home)
}

// Browser back button (works in the web/preview). On Android the hardware back
// button does NOT drive web history, so it is wired separately below.
window.addEventListener('popstate', () => {
  if (goBack()) { try { history.pushState({ depth: navStack.length }, ''); } catch (_) {} }
});

// The cloud layer blocked a push that would have wiped a data-ful cloud backup
// with an empty local blob (e.g. right after a Reset). Reassure the user their
// backup is intact instead of leaving the divergence silent.
// A push was REFUSED because the row moved ahead of this device (another device,
// or this one after a missed pull). cloud.js correctly declines to clobber the
// newer copy — but it dispatched that decision to NOBODY, so the only place a
// conflict ever surfaced was bootSync at the next COLD start, which on a
// live-URL shell can be days away. In between, every push conflicts identically
// and the user is told nothing.
//
// NOT a modal: this can fire mid-set. A toast that offers the resolution, and a
// latch so the settings screen can keep showing it after the toast is gone.
let __conflictPending = false;
// The latch above suppresses REPEATS of one unresolved conflict. It must not
// suppress the next one: a push that lands proves the disagreement is over, so
// the latch reopens here. Clearing it only in the resolve dialog meant that a
// toast the user swiped away armed permanent silence.
window.addEventListener('vault:push-ok', () => { __conflictPending = false; });
window.addEventListener('vault:push-conflict', () => {
  // ONCE, not once per push. A conflict does not clear itself: until the user
  // answers, every later push conflicts too, so a toast per event meant the
  // same sentence reappearing every few minutes with nothing new to say. The
  // latch holds until the conflict is actually resolved (finish() clears it).
  if (__conflictPending) return;
  __conflictPending = true;
  try {
    showToast(t('sync_conflict_toast'), {
      actionLabel: t('sync_resolve'),
      duration: 8000,
      onAction: () => showConflictDialog(),
    });
  } catch (_) {}
});

window.addEventListener('vault:push-blocked', () => {
  try { showToast(t('cloud_backup_kept')); } catch (_) {}
});

// GLOBAL ERROR VISIBILITY.
//
// The app has ~77 empty `catch (_) {}` blocks and shipped for 189 builds with no
// error handler at all — and because every device loads the same live URL, a bad
// push reaches everyone at once with no signal back. These two listeners catch
// what escapes to the top level and hand it to Cloud.reportError (fire-and-forget,
// self-rate-limited, only for signed-in users, no user content).
//
// They deliberately do NOT show the user anything: an error toast on every stray
// rejection would be worse than the silence it replaces.
window.addEventListener('error', (e) => {
  try {
    if (!window.Cloud || !Cloud.reportError) return;
    const msg = (e && (e.message || (e.error && e.error.message))) || 'unknown error';
    Cloud.reportError('error', msg, e && e.filename, e && e.lineno);
  } catch (_) {}
});
window.addEventListener('unhandledrejection', (e) => {
  try {
    if (!window.Cloud || !Cloud.reportError) return;
    const r = e && e.reason;
    const msg = (r && (r.message || String(r))) || 'unhandled rejection';
    Cloud.reportError('unhandledrejection', msg, null, null);
  } catch (_) {}
});

// Download the whole store as a JSON backup. Extracted from the Settings button
// so the storage-failure dialog can offer it too — that is the one moment the
// user most needs a copy off this device.
function isNativeShell() {
  try { return !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform()); } catch (_) { return false; }
}
async function exportBackupFile() {
  const stamp = todayISO();  // local date — toISOString() would name the file with yesterday's date after ~21:00 in UTC+3

  /* ⚠️ IN READ-ONLY MODE, `DB.exportJSON()` EXPORTS NOTHING.

     When the stored blob cannot be parsed, loadState() quarantines a copy and
     runs the app on `defaultState()` IN MEMORY. Every export path serialises
     STATE — so the one rescue this dialog offers produced a real download of
     the DEFAULT state: measured on a truncated store, 23,168 bytes holding 0
     sessions, 0 foods and 73 freshly-id'd seed exercises, `hasUserData()`
     false, under a toast that said «تصدير البيانات». Success, and nothing in
     it. Meanwhile the quarantined original still held the history, and was
     named to the user NOWHERE.

     So the unreadable ORIGINAL is what leaves the device instead. It is by
     definition unparseable, so it is NOT a restorable backup and must never be
     labelled as one — importJSON() would refuse it. It is the raw bytes, kept
     so they can be salvaged. And if nothing was quarantined the export REFUSES:
     a file whose hasUserData() is false is worse than no file at all. */
  const readOnly = (typeof DB.loadFailed === 'function') && DB.loadFailed();
  const raw = readOnly && typeof DB.corruptRaw === 'function' ? DB.corruptRaw() : null;
  if (readOnly && !raw) { showToast(t('export_nothing_to_save')); return; }
  const json = raw || DB.exportJSON();
  const name = raw ? `vault-corrupt-${stamp}.json` : `vault-backup-${stamp}.json`;
  const okToast = raw ? 'export_corrupt_saved' : 'export_data';
  // INSIDE THE APK an <a download> of a blob: URL does nothing: the Capacitor
  // WebView registers no download handler, and no filesystem/share plugin is
  // installed. This was the ONLY rescue offered by the storage-full dialog and
  // the Settings export button — a button that visibly did nothing at the exact
  // moment a copy off the phone mattered most. Native path: the system share
  // sheet when the WebView offers one, else the clipboard (always available
  // inside a tap), with a toast that says where the copy went.
  if (isNativeShell()) {
    try {
      if (navigator.share && navigator.canShare) {
        const file = new File([json], name, { type: 'application/json' });
        if (navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); showToast(t(okToast)); return; }
      }
    } catch (_) { /* fall through to the clipboard */ }
    // THE CLIPBOARD IS NOT PRIVATE, AND THE USER IS TOLD SO BEFORE THE COPY.
    // On Android the foreground app and the KEYBOARD can read it, and a
    // keyboard's own clipboard history keeps a copy for as long as it likes —
    // which is also why there is deliberately no timed auto-clear here: it
    // would not reach that history, and it WOULD destroy whatever the user
    // copied next. What can be done is consent: the copy happens only after a
    // dialog that names who can read it and what to do afterwards. It stays the
    // last resort because on a build with no share sheet it is the only route
    // off the phone at the exact moment (storage full, corrupt store) one
    // matters most; refusing it would be the v291 dead button again.
    confirmDialog({
      title: t('export_clip_title'),
      text: t('export_clip_text'),
      confirmLabel: t('export_clip_ok'),
      variant: 'primary',
      onConfirm: async () => {
        try {
          await navigator.clipboard.writeText(json);
          showToast(t(raw ? 'export_corrupt_saved' : 'export_copied'));
        // The way to try again is ON the toast: the Settings row that exports
        // exists only while the last write is still failed, so naming it sent
        // the user to a control that may not be there.
        } catch (_) { showToast(t('export_failed'), { actionLabel: t('ai_retry'), onAction: () => { exportBackupFile(); } }); }
      },
    });
    return;
  }
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast(t(okToast));
}

// A write to localStorage failed — storage full, or the store is unreadable and
// we are deliberately running READ-ONLY. Either way the user MUST be told: the
// silent version of this looks like a working app that saves nothing, and every
// set logged afterwards is lost on reload.
// ONE alert per session was wrong. A full store does not heal itself: every
// write after the first keeps failing, and every one of them was silent — the
// app looked like it was working and saved nothing, which is exactly the
// "sometimes what I added disappears" report. Throttled, not spent: quiet for a
// minute so a render loop cannot spam, then it speaks again, because the next
// set the user logs is being lost too.
let __storageAlertedAt = 0;
window.addEventListener('vault:save-failed', (e) => {
  const now = Date.now();
  if (now - __storageAlertedAt < 60000) return;
  __storageAlertedAt = now;
  const quota = !!(e && e.detail && e.detail.quota);
  const readonly = !!(e && e.detail && e.detail.readonly);
  try {
    const shown = confirmDialog({
      title: t('storage_error_title'),
      text: readonly ? t('storage_unreadable_text') : quota ? t('storage_full_text') : t('storage_write_failed_text'),
      confirmLabel: t('export_data'),
      variant: 'danger',
      onConfirm: () => { try { exportBackupFile(); } catch (_) {} },
    });
    // A dialog that must be answered (a sync conflict, the duplicate hold) is
    // up and kept this one out: the failure is still said, in a toast.
    if (!shown) showToast(t('storage_error_title'));
  } catch (_) {
    try { showToast(t('storage_error_title')); } catch (__) {}
  }
});
// The stored blob could not be parsed and the app is running READ-ONLY on an
// in-memory default. Told ONCE, at boot. Two things made this unreachable:
// storage.js dispatches 'vault:load-failed' while it is still being evaluated,
// before this file has registered anything — so init() asks DB.loadFailed()
// instead of waiting for an event that has already gone by — and the guard
// variable below was never declared, so the handler would have thrown.
let __storageAlerted = false;
function showUnreadableDialog() {
  if (__storageAlerted) return;
  __storageAlerted = true;
  try {
    confirmDialog({
      title: t('storage_error_title'),
      text: t('storage_unreadable_text'),
      confirmLabel: t('export_data'),
      variant: 'danger',
      // HELD: the only rescue READ-ONLY mode offers, so no lesser sheet — the
      // weekly review, a widget's weight sheet — may replace it. The user can
      // still dismiss it; held is against replacement, not against them.
      hold: true,
      onConfirm: () => { try { exportBackupFile(); } catch (_) {} },
    });
  } catch (_) {}
}
window.addEventListener('vault:load-failed', showUnreadableDialog);

// Android hardware back button via the @capacitor/app plugin → same goBack(),
// and exit the app only at the root screen.
(function wireHardwareBack() {
  const App = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App;
  if (!App || !App.addListener) return;
  App.addListener('backButton', () => {
    if (!goBack()) App.exitApp();
  });
})();

// The quick-log widget taps: the widget cannot write into this app (its data
// lives in the WebView's own storage, which nothing outside may open), so each
// button OPENS the app carrying thevault://quick/<action> and this performs it.
//
// ⚠️ TWO DOORS, AND BOTH ARE REAL. A cold launch delivers the url through
// App.getLaunchUrl(); a warm one — the app already in memory, which is the
// common case on Android — delivers it through the appUrlOpen event and
// getLaunchUrl still returns the ORIGINAL launch, so listening to only one of
// them means the button works once and then silently stops.
//
// ⚠️ AND AN ACTION IS SPENT ONCE. Without the guard a resume would re-run the
// last one: tap +250 in the morning, come back to the app at noon, and a
// second cup is logged that nobody poured.
let lastQuickAction = '';
function runQuickAction(url) {
  const m = /thevault:\/\/quick\/(\w+)/.exec(String(url || ''));
  if (!m) return;
  const action = m[1] + '|' + Date.now();
  if (lastQuickAction && lastQuickAction.split('|')[0] === m[1] && Date.now() - Number(lastQuickAction.split('|')[1]) < 4000) return;
  lastQuickAction = action;
  try {
    if (m[1] === 'water250') {
      // todayISO() HERE, at write time — never a date captured earlier.
      DB.water.add(todayISO(), 250);
      navigate('food', {}, { fromPop: true });
      showToast(t('water') + ' +250 ' + t('unit_ml'));
    } else if (m[1] === 'weight') {
      openWeightSheet();
    } else if (m[1] === 'workout') {
      const btn = document.getElementById('home-start-workout');
      if (btn) btn.click(); else navigate('session-day', {}, { fromPop: true });
    }
  } catch (_) {}
}

(function wireQuickLog() {
  const App = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App;
  if (!App) return;
  if (App.addListener) App.addListener('appUrlOpen', (e) => runQuickAction(e && e.url));
  if (App.getLaunchUrl) {
    // After the first render, so navigate() and the sheets exist — and ONCE PER
    // LAUNCH. getLaunchUrl() keeps answering with the url the Activity was
    // started by (DB.launch says why), and the guard above is in memory, which
    // a reload clears: the post-release reload logged the widget's cup twice.
    // The warm door (appUrlOpen) is a new tap each time and keeps only that guard.
    afterScripts(() => {
      Promise.resolve(App.getLaunchUrl()).then((r) => {
        const url = r && r.url;
        if (!url || DB.launch.spent(url)) return;
        DB.launch.spend(url);
        runQuickAction(url);
      }).catch(() => {});
    });
  }
})();

// ONE BUZZER, so the rule lives in one place. navigator.vibrate exists only on
// Android Chrome - iOS Safari has never shipped it - so this is a no-op on the
// phone half the world uses, and that is fine: it is a confirmation, never the
// only signal. Every caller here already shows something on screen too.
//
// The patterns are deliberately short. A set ✓ is the tap you make forty times
// in a workout, so it gets the smallest possible tick; a personal best is the
// rare one and earns a double. The end of a rest keeps its own longer pattern
// ('rest') - it has to reach you with the phone face down - and goes through
// here too (v447): the Vibration switch is one promise, and with it off the
// end of a rest used to buzz anyway. The rest beep still sounds; a locked
// phone's rest notification follows the system's own notification settings.
// Contract 76 holds every navigator.vibrate call to this function.
function buzz(kind) {
  try {
    if (!navigator.vibrate) return;
    if (!DB.prefs.haptics()) return;
    navigator.vibrate(kind === 'pr' ? [16, 60, 26] : kind === 'rest' ? [200, 100, 200] : 12);
  } catch (_) {}
}

// ── THE WEEKLY REVIEW ───────────────────────────────────────────────────────
//
// Shown ONCE, on the first open after a week ends, and never again for that
// week. The stamp is the reviewed week's START DATE rather than a flag, so it
// can never read "already seen" for a week that has not happened yet, and the
// definition of "a week" stays in exactly one place (WEEK_START).
//
// It reports THREE things and no more: whether the week happened, one
// comparable improvement, and one suggestion with its reason. A review that
// lists everything is a report nobody finishes; the point is to be read in the
// four seconds between opening the app and starting to use it.
//
// ⚠️ THE SUGGESTION IS NEVER APPLIED BY THE SHEET. It names what it would
// change and opens the screen that owns that change - the plan is edited where
// the plan is edited. A review that quietly rearranged the week would be a
// review nobody could trust opening.
// What this launch actually cost, in the order a person experiences it:
// the first byte, the first pixel, the app declaring itself usable, and the
// door getting out of the way. Numbers, not adjectives - «فيه تأخير بسيط» is
// not something a desktop harness under reduced-motion can confirm or deny.
function bootTimingText() {
  try {
    const nav = performance.getEntriesByType('navigation')[0];
    const paint = performance.getEntriesByType('paint').find((p) => p.name === 'first-contentful-paint');
    // NOT `t`: that is the translator, and shadowing it here made every
    // t('boot_…') call below a call on a plain object. Lint cannot see it -
    // the name is legal - and it would have thrown on the Settings screen.
    const stamps = window.__vltT || {};
    const ms = (n) => (n > 0 ? Math.round(n) + 'ms' : '—');
    return [
      t('boot_ttfb') + ' ' + ms(nav && nav.responseStart),
      t('boot_paint') + ' ' + ms(paint && paint.startTime),
      // ⚠️ ALL FOUR ON ONE ORIGIN. The door keeps its own clock relative to
      // when it mounted, so printing those two beside first-byte and
      // first-paint put two origins on one line - and the reading then said
      // the app was ready 293ms BEFORE the first pixel, which is nonsense the
      // eye accepts because the numbers look reasonable. t0 puts them back on
      // navigation time, which is the order a person actually experiences.
      t('boot_ready') + ' ' + ms(stamps.ready && stamps.ready + stamps.t0),
      t('boot_door') + ' ' + ms(stamps.open && stamps.open + stamps.t0),
    ].join(' · ');
  } catch (_) { return '—'; }
}

function weeklyReviewDue() {
  if (DB.prefs.reviewOff()) return null;
  const { lastStart, lastEnd } = weekRanges();
  // ⚠️ weekRanges() RETURNS DATE OBJECTS, NOT ISO STRINGS. Stamping the Date
  // stored String(date) - a locale-formatted sentence - and the comparison
  // then held a string against a Date, which can never be equal. Measured
  // before the fix: the review opened on EVERY app open, for ever. isoOf()
  // is storage.js's local-day formatter, the same one todayISO() is built on.
  const weekKey = isoOf(lastStart);
  // Nothing to review before the app has a week of history behind it.
  if (DB.prefs.reviewSeen() === weekKey) return null;
  const sessions = DB.sessions.listAll().filter((s) => inRangeISO(s.date, lastStart, lastEnd));
  if (!sessions.length) return null;
  const plan = DB.plan.get();
  const planned = Array.isArray(plan.trainingDays) ? plan.trainingDays.length : 0;
  const days = [...new Set(sessions.map((s) => s.date))].length;
  return { weekKey, lastStart, lastEnd, sessions, planned, days };
}

// A sheet the BOOT raises — nobody asked for it this second — may open only on
// Home with nothing in front of it. The weekly review rose at load + 400 ms over
// whatever screen the user had already reached (ux-flows.js watched the tap
// meant for «الوضع الموجّه» close it instead), spent its once-a-week stamp
// there, and replaced a conflict or duplicate-account hold that had arrived
// first. When this says no, nothing is spent: the next open asks again.
function bootSheetMayOpen() {
  if (currentView !== 'home') return false;
  if (typeof __duplicateHeld !== 'undefined' && __duplicateHeld) return false;
  // The launch door is NOT on this list, on purpose: the review opens behind it
  // and is what the door reveals — which is the "first open after a week" it
  // was designed to be read on.
  return !document.querySelector('#modal-root .modal-overlay:not(.is-out), .app > .sheet-overlay, .img-lightbox, .auth-gate');
}

function openWeeklyReview() {
  if (!bootSheetMayOpen()) return;
  const due = weeklyReviewDue();
  if (!due) return;
  const { weekKey, lastStart, lastEnd, planned, days } = due;
  DB.prefs.setReviewSeen(weekKey);

  // ONE comparable improvement: the exercise whose best weight rose most, and
  // only where BOTH weeks have a figure - the same rule v378 put on the
  // Compare panel, for the same reason. An exercise done last week and not the
  // week before is new, not improved.
  //
  // ⚠️ DATES, NOT ISO STRINGS — weekRanges() hands back Date objects (see
  // weeklyReviewDue), and addDaysISO() of one returned 'NaN-NaN-NaN': the week
  // before matched nothing and this line never rendered, for anyone. The bounds
  // stay Dates for inRangeISO(), whose END IS EXCLUSIVE — so the week before
  // ends AT lastStart; ending at lastStart - 1 would drop its last day.
  const { thisStart, thisEnd } = { thisStart: lastStart, thisEnd: lastEnd };
  const prevStart = new Date(lastStart); prevStart.setDate(prevStart.getDate() - 7);
  const prevEnd = new Date(lastStart);
  const bestIn = (list) => list.reduce((m, s) => s.sets.reduce((k, x) => Math.max(k, Number(x.weight) || 0), m), 0);
  let win = null;
  for (const ex of DB.exercises.list()) {
    const all = DB.sessions.listByExercise(ex.id);
    const now = bestIn(all.filter((s) => inRangeISO(s.date, thisStart, thisEnd)));
    const before = bestIn(all.filter((s) => inRangeISO(s.date, prevStart, prevEnd)));
    if (now > 0 && before > 0 && now > before && (!win || now - before > win.gain)) {
      win = { name: exDisplayName(ex), gain: now - before, now };
    }
  }

  // ONE suggestion, and only when the number supports it. Fewer sessions than
  // the plan asks for is the only thing this is confident enough to raise, and
  // it opens the rotation editor rather than touching the plan itself.
  const short = planned > 0 && days < planned;

  const overlay = openModal(`
    <div class="modal-header">
      <div class="modal-title">${t('wr_title')}</div>
      <button class="icon-btn icon-btn-tile" data-close>${icon('close', 20)}</button>
    </div>
    <div class="wr-line wr-lead">${escapeHtml(t('wr_sessions').replace('{a}', fmtNum(days)).replace('{b}', fmtNum(planned || days)))}</div>
    ${win ? `<div class="wr-line">${escapeHtml(t('wr_up').replace('{name}', win.name).replace('{n}', fmtWeight(win.gain) + ' ' + unitLabel()))}</div>` : ''}
    ${short ? `<div class="wr-line wr-sug">${escapeHtml(t('wr_short'))}</div>` : ''}
    <div class="cx-actions">
      ${short ? `<button type="button" class="btn btn-primary" id="wr-plan">${t('wr_open_plan')}</button>` : ''}
      <button type="button" class="btn btn-ghost" id="wr-done">${t('wr_done')}</button>
    </div>
    <button type="button" class="link-btn wr-off" id="wr-off">${t('wr_never')}</button>
  `);
  if (!overlay) return;   // refused by a held dialog — bootSheetMayOpen() rules that out, and this says so
  overlay.querySelector('#wr-done')?.addEventListener('click', () => closeModal());
  overlay.querySelector('#wr-plan')?.addEventListener('click', () => { closeModal(); navigate('planner'); });
  overlay.querySelector('#wr-off')?.addEventListener('click', () => { DB.prefs.setReviewOff(true); closeModal(); showToast(t('wr_off_done')); });
}

// iOS-style large-title behaviour: the sticky top bar shows its small title only
// AFTER the big <h1 class="page-title"> has scrolled out of view — so at the top
// of the page you never see the same title twice (big header + bar). Pages that
// have a bar but NO page-title (e.g. exercise-detail hero) keep the bar title
// always visible, since it's their only title.
function syncDetailTopTitle() {
  const view = document.querySelector('.view.active');
  const bar = view && view.querySelector('.detail-top');
  const barTitle = bar && bar.querySelector('.detail-top-title');
  if (!barTitle) return;
  const pageTitle = view.querySelector('.page-title');
  // Only collapse the bar title when it's REDUNDANT with the big page title
  // (same text). Pages whose bar shows something different (e.g. session-day's
  // weekday vs the workout name) — or that have no page title at all — keep the
  // bar title always visible.
  const redundant = pageTitle && pageTitle.textContent.trim() === barTitle.textContent.trim();
  if (!redundant) { bar.classList.add('show-title'); return; }
  const main = document.querySelector('.main');
  const threshold = (main ? main.getBoundingClientRect().top : 0) + 44; // bar height
  bar.classList.toggle('show-title', pageTitle.getBoundingClientRect().bottom <= threshold);
}

// Auto-hide the detail header (any bar with a back button): tuck it away while
// scrolling down, slide it back smoothly when scrolling up. One listener on the
// scroll container drives whichever view is active.
(function wireDetailTopAutoHide() {
  const main = document.querySelector('.main');
  if (!main) return;
  let lastY = 0;
  main.addEventListener('scroll', () => {
    const y = main.scrollTop;
    const bar = document.querySelector('.view.active .detail-top');
    if (bar) {
      const tuck = y > lastY && y > 64;                      // down & past the top → hide
      bar.classList.toggle('tuck', tuck);
      bar.inert = tuck;                                       // keep the hidden back button out of the tab order / AT
    }
    syncDetailTopTitle();
    lastY = y <= 0 ? 0 : y;
  }, { passive: true });
})();

function renderView(view) {
  const el = $(`.view[data-view="${view}"]`);
  // Unknown view → fall back to home instead of leaving a blank screen with no way
  // out. Reachable in one real way: a pushState entry in someone's history that
  // names a view a later build removed.
  if (!el) { if (view !== 'home') navigate('home', {}, { fromPop: true }); return; }
  switch (view) {
    case 'home': renderHome(el); break;
    // 'workouts' is the Program tab; the exercise browser is 'exercises' (which
    // took over the <section> slot of the old, unreachable 'library' view).
    case 'workouts': renderProgram(el); break;
    case 'exercises': renderExercises(el); break;
    case 'exercise-detail': renderExerciseDetail(el, viewContext.exerciseId); break;
    case 'cardio': renderCardio(el); break;
    case 'food': renderFood(el); break;
    case 'sleep': renderSleep(el); break;
    case 'compare': renderCompare(el); break;
    case 'settings': renderSettings(el); break;
    case 'planner': renderPlanner(el); break;
    case 'calendar': renderCalendar(el); break;
    case 'supplements': renderSupplements(el); break;
    case 'notifications': renderNotifications(el); break;
    case 'foodlog': renderFoodLog(el); break;
    case 'suggestions': renderSuggestions(el); break;
    case 'sleeplog': renderSleepLog(el); break;
    case 'cardiolog': renderCardioLog(el); break;
    case 'session-day': renderSessionDay(el); break;
    case 'session-run': renderSessionRun(el); break;
    case 'personal-records': renderPersonalRecords(el); break;
    case 'muscle-sessions': renderMuscleSessions(el); break;
    case 'custom-exercises': renderCustomExercises(el); break;
    case 'day': renderDay(el); break;
  }
  // Give every icon-only back button an accessible name, in one place.
  el.querySelectorAll('.back-btn:not([aria-label])').forEach((b) => b.setAttribute('aria-label', t('back')));
  // Set the sticky bar title's initial visibility for this freshly-rendered view.
  requestAnimationFrame(syncDetailTopTitle);

  // STAGGERED ENTRY — APPLY-motion.md §1, first render of a screen only.
  // The guard is `data-entered` on the container, so every later re-render of
  // the same screen (a set logged, a cup of water, a sync landing) arrives
  // instantly. That distinction is the whole point: the stagger says "this
  // screen just arrived", and a screen that was already here must not claim it.
  //
  // Some views render one wrapper and some render their cards directly into the
  // section, so descend through a lone element child — staggering a single
  // wrapper animates one box and says nothing.
  if (window.VltMotion) {
    let host = el;
    while (host.children.length === 1 && host.firstElementChild.children.length > 1) {
      host = host.firstElementChild;
    }
    if (window.__vltSplash) {
      // THE SPLASH OWNS THE FIRST ENTRANCE. The boot render happens behind a
      // closed door, so staggering here would play the arrival to nobody and
      // leave a static screen for the door to reveal. The host is handed to the
      // splash clock, which fires it at the moment the leaves part.
      window.__vltSplashHost = host;
      delete host.dataset.entered;
    } else if (__vltArriving) {
      // EVERY arrival staggers, tab switches included (v346) — that is the whole
      // transition now. Clearing the guard is what replays it; stagger() sets it
      // again itself, so a re-render that is NOT an arrival still stands down.
      delete host.dataset.entered;
      VltMotion.stagger(host, __vltEnterDir, false, __vltFast);
    } else if (VltMotion.cancelStagger) {
      // NOT an arrival — a save, a sync, a tick re-rendering the screen you are
      // already on. If an entrance is still in flight it was introducing content
      // that no longer exists, and the class left on the host would make these
      // brand-new children all animate at once from delay 0.
      VltMotion.cancelStagger(host);
    }
    __vltArriving = false;
    // Spent either way: a render that stood down must not leave a direction
    // behind for the next one to pick up.
    __vltEnterDir = 0;
    __vltFast = false;
  }
}

$('#bottom-nav').addEventListener('click', (e) => {
  const btn = e.target.closest('.nav-btn');
  // The lit tab tapped again is a repeat, not an opening: the fast step (v432).
  if (btn) navigate(btn.dataset.view, {}, { fast: btn.dataset.view === currentView });
});

document.addEventListener('click', (e) => {
  const goto = e.target.closest('[data-goto]');
  if (goto) {
    e.preventDefault();
    navigate(goto.dataset.goto);
  }
});

// A back control that returns to the previous screen (wherever we came from),
// instead of a fixed destination.
document.addEventListener('click', (e) => {
  const back = e.target.closest('[data-back]');
  if (back) { e.preventDefault(); goBack(); }
});

// Escape closes the top-most transient layer (image lightbox, then modal) —
// keyboard parity with tapping the backdrop / hardware back.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (e.repeat) return;   // a held key is one press (v433; see the sheet trap in ui.js)
  const lb = document.querySelector('.img-lightbox');
  if (lb) { lb.remove(); return; }
  // ONE ESCAPE CLOSES ONE SHEET. A sheet's own trap (openModal's, capture phase)
  // has already closed it and spent the key; its close can bring the sheet
  // underneath back (the dish chooser, «وصفاتي») before this bubble handler
  // runs, and closing THAT too lost the other dishes (the v416 review, MD-1/2).
  if (e.defaultPrevented) return;
  const root = $('#modal-root');
  // The GLOBAL Escape handler is a second door into closeModal() and would have
  // walked straight past the modal's own guard.
  // Both tests skip a LEAVING sheet: it is already closing, so it must neither
  // veto Escape with its stale data-dismissible nor be closed a second time.
  if (root && root.querySelector('.modal-overlay[data-dismissible="0"]:not(.is-out)')) return;
  if (root && root.querySelector('.modal-overlay:not(.is-out)')) { requestClose(); return; }
  // …then a sheet on `.app`, which sits under the modal root. Only when no
  // modal answered this key: a modal's own trap runs first, in the capture
  // phase, and spends the event — without this test one Escape closed both.
  if (!e.defaultPrevented) closeAppSheet();
});

// ==========================================================================
// Personal Records helper
// ==========================================================================
// `unit` is the unit of the screen that will SHOW the message. session-day and
// the guided run let the user pick lb/kg per session without touching the
// global preference, so a PR line formatted from the preference read "102 kg"
// under rows that read "225 LB". Omitted → the preference, as before.
function checkPR(exerciseId, prior, newSets, unit) {
  // Cold-start: no toast on the very first session ever
  if (prior.sessionCount === 0) return null;
  const u = (unit === 'lb' || unit === 'kg') ? unit : unitLabel();
  const fw = (kg) => fmtNum(toDisplayWeight(kg, u));

  // Compute new max weight and best Epley 1RM from the sets just saved
  let newMaxW = 0;
  let newBestORM = 0;
  newSets.forEach((s) => {
    if (s.weight > newMaxW) newMaxW = s.weight;
    if (s.reps > 0 && s.weight > 0) {
      const orm = s.weight * (1 + s.reps / 30);
      if (orm > newBestORM) newBestORM = orm;
    }
  });

  // Re-read the post-write snapshot
  const postBest = DB.sessions.prSnapshot(exerciseId);

  const wPR = postBest.maxWeight > prior.maxWeight && newMaxW >= postBest.maxWeight;
  const ormPR = postBest.bestORM > prior.bestORM && newBestORM >= postBest.bestORM;

  if (!wPR && !ormPR) return null;

  if (wPR && ormPR) {
    return t('pr_both') + ' ' + fw(postBest.maxWeight) + u
      + ' · ' + t('pr_est_orm') + ' ' + fw(Math.round(postBest.bestORM)) + u;
  }
  if (wPR) {
    return t('pr_weight') + ' ' + fw(postBest.maxWeight) + u;
  }
  // ormPR only
  return t('pr_orm') + ' ' + t('pr_est_orm') + ' ' + fw(Math.round(postBest.bestORM)) + u;
}

// The best a save must beat, taken BEFORE it writes session `ownId` (null: a
// new session). The VALUES include that session's own previous sets, so
// re-saving a card that already holds its PR does not announce it again — the
// reason the full snapshot was chosen. The COLD START does not: a first-ever
// session's own earlier save is not history, and counting it made the second,
// heavier set of anyone's first day "a new PR". (The guided run judges every
// commit against history alone — see commitExercise — because it re-judges
// its stash each time rather than announcing.)
function prPrior(exerciseId, ownId) {
  const all = DB.sessions.prSnapshot(exerciseId);
  return ownId ? { ...all, sessionCount: DB.sessions.prSnapshot(exerciseId, ownId).sessionCount } : all;
}

// `sessions`/`cardio` are OPTIONAL and exist only so a caller that already holds
// those arrays can hand them over instead of paying for another copy+sort — this
// is called from renderHome, which has both in scope. Order is irrelevant here
// (everything goes straight into a Set of dates), so an unsorted array is fine.
function computeStreak(sessions, cardio) {
  sessions = sessions || DB.sessions.listAll();
  cardio = cardio || DB.cardio.list();
  const activeDates = new Set();
  sessions.forEach((s) => activeDates.add(s.date));
  cardio.forEach((c) => activeDates.add(c.date));
  if (activeDates.size === 0) return 0;

  let streak = 0;
  // Anchor and step entirely in LOCAL calendar-date space (todayISO / addDaysISO)
  // so it matches how activeDates is keyed (session/cardio .date are stored via
  // todayISO()). Using new Date().toISOString() here converted local-midnight to
  // UTC, shifting the anchor a day back in any timezone east of UTC (owner is
  // UTC+3), which made today's workout never match and undercounted the streak.
  let iso = todayISO();
  // If today has no activity yet, the streak is still alive counting from yesterday.
  if (!activeDates.has(iso)) iso = addDaysISO(iso, -1);

  while (activeDates.has(iso)) {
    streak += 1;
    iso = addDaysISO(iso, -1);
  }
  return streak;
}

function weekRanges() {
  const thisStart = startOfWeek(new Date());
  const thisEnd = new Date(thisStart); thisEnd.setDate(thisEnd.getDate() + 7);
  const lastStart = new Date(thisStart); lastStart.setDate(lastStart.getDate() - 7);
  const lastEnd = new Date(thisStart);
  return { thisStart, thisEnd, lastStart, lastEnd };
}

// ==========================================================================
// HOME VIEW
// ==========================================================================
function renderHome(el) {
  const now = new Date();
  const { thisStart, thisEnd } = weekRanges();

  const allSessions = DB.sessions.listAll();
  const weekSessions = allSessions.filter((s) => inRangeISO(s.date, thisStart, thisEnd));
  const weekSetsCount = weekSessions.reduce((sum, s) => sum + s.sets.length, 0);
  const weekWorkoutDays = new Set(weekSessions.map((s) => s.date)).size;

  const allCardio = DB.cardio.list();
  const weekCardio = allCardio.filter((c) => inRangeISO(c.date, thisStart, thisEnd));
  const cardioMinutes = weekCardio.reduce((sum, c) => sum + (Number(c.duration) || 0), 0);   // coerced: it lands inside data-count="…"

  const lastSleep = DB.sleep.latest();
  // Home shows TODAY's TOTAL sleep (sum of every entry dated today — night +
  // any naps), formatted as "Xh Ym" — not one session shown as a confusing
  // decimal like "5.8".
  const sleepTodayMin = DB.sleep.list()
    .filter((s) => s.date === todayISO())
    .reduce((sum, s) => sum + (s.durationMinutes || 0), 0);

  const streak = computeStreak(allSessions, allCardio);
  // First-run / empty signal — used to suppress the "wall of zeros" on Home.
  const hasAnyActivity = allSessions.length > 0 || allCardio.length > 0 || !!lastSleep;

  const hour = now.getHours();
  const greeting = hour < 12 ? t('greet_morning') : hour < 18 ? t('greet_afternoon') : t('greet_evening');
  const lang = DB.prefs.get().lang || 'en';
  const dayLabel = now.toLocaleDateString(lang === 'ar' ? 'ar-u-nu-latn' : 'en-US', { weekday: 'long', month: 'long', day: 'numeric' });

  // The muscle heatmap moved to the Program tab (renderProgram) — it answers
  // "is my volume balanced across muscles", which is a programme question, and
  // keeping a second copy here is the duplication this redesign removed.
  const exercises = DB.exercises.list();

  // The LAST SET, not a mixed recent-activity feed. Two things were wrong with
  // that feed: it interleaved workouts, cardio and sleep (all three already have
  // their own cell in the stat strip above), and its workout row showed the
  // session's HEAVIEST weight — never the set actually performed last, which is
  // the number you want when you pick the bar back up.
  //
  // listAll() is newest-first, and a session's `sets` stay in the order they were
  // performed, so the last element of the newest non-empty session IS that set.
  const lastSession = allSessions.find((s) => s.sets && s.sets.length);
  const lastSet = lastSession ? lastSession.sets[lastSession.sets.length - 1] : null;
  const lastSetEx = lastSession ? DB.exercises.getById(lastSession.exerciseId) : null;

  const recentHtml = !lastSet ? '' : `
    <div class="section-title">${t('last_set')}</div>
    <button class="last-set-card" data-open-exercise="${escapeHtml(lastSession.exerciseId)}">
      <div class="last-set-top">
        <span class="last-set-icon" aria-hidden="true">${icon('dumbbell', 20)}</span>
        <span class="last-set-name">${escapeHtml(lastSetEx ? exDisplayName(lastSetEx) : t('workouts'))}</span>
      </div>
      <div class="last-set-figure">
        ${lastSet.weight > 0 ? `
          <span class="num">${fmtWeight(lastSet.weight)}</span><span class="last-set-unit">${unitLabel()}</span>
          <span class="last-set-x" aria-hidden="true">×</span>` : ''}
        <span class="num">${fmtNum(lastSet.reps)}</span><span class="last-set-unit">${t('reps')}</span>
      </div>
      <div class="last-set-meta">${t('set_label')} ${fmtNum(lastSession.sets.length)} · ${escapeHtml(daysAgoLocalized(lastSession.date))}</div>
    </button>
  `;

  // Twin of the workout hero, for nutrition. Same three-state shape: nothing set
  // up yet -> an invitation; set up -> today's number and how far through it you
  // are. Both land on the Food view, which already owns the goal setup, so this
  // card never has to duplicate that flow.
  const foodHeroHtml = (() => {
    if (!DB.nutrition.hasTargets()) {
      return `
        <button class="hero-card hero-first hero-food" id="home-food-hero">
          <div class="hero-eyebrow">${t('calories')}</div>
          <div class="hero-first-title">${t('nutri_setup_title')}</div>
          <div class="hero-cta">${icon('target', 20)}<span>${t('nutri_setup_cta')}</span></div>
        </button>`;
    }
    const tgt = DB.nutrition.get().targets;
    const eaten = DB.foodLogs.totalsForDate(todayISO());
    const left = Math.round(tgt.calories - eaten.calories);
    const over = left < 0;
    const pct = tgt.calories > 0 ? Math.min(100, Math.round((eaten.calories / tgt.calories) * 100)) : 0;
    return `
      <button class="hero-card hero-food" id="home-food-hero">
        <div class="hero-eyebrow">${t('calories')} · ${t('today')}</div>
        <div class="hero-numeral num ${over ? 'over' : ''}">${fmtNum(Math.abs(left))}</div>
        <div class="hero-meta">${over ? t('nutri_over') : t('nutri_left')} · <span class="num">${fmtNum(Math.round(eaten.calories))}</span> / <span class="num">${fmtNum(tgt.calories)}</span> ${t('cal')}</div>
        <div class="hero-bar"><span class="hero-bar-fill ${over ? 'over' : ''}" style="width:${pct}%"></span></div>
        <div class="hero-cta">${icon('utensils', 20)}<span>${t('food')}</span></div>
      </button>`;
  })();

  const streakUnit = streakUnitLabel(streak);
  const streakLabel = streak > 0 ? t('streak_active') : t('streak_start');

  // Hero "Today" card — the flagship element of the redesigned home.
  // Plan scheduled today → plan name + muscles + a bold Start CTA.
  // No plan → this week's set count as a large count-up numeral.
  // workoutForDate already returns null for a day the user marked off, so ask
  // separately whether THAT is why — a declined day and an ordinary rest weekday
  // look identical from the return value but must not read the same on screen.
  const todayIsOff = DB.plan.isRest(now);
  const todayPlan = DB.plan.workoutForDate(now);   // continuous rotation → today's slot
  const exerciseById = Object.fromEntries(exercises.map((e) => [e.id, e]));
  const hasPlanToday = !!(todayPlan && todayPlan.exerciseIds && todayPlan.exerciseIds.length > 0);
  // Any plan at all (a non-empty rotation cycle)? Distinct from "a workout today"
  // — a plan can exist but land on a rest day. When there is NO plan, the Start
  // CTA sends the user to build/pick one instead of into an empty session.
  const planState = DB.plan.get();
  const hasAnyPlan = !!(planState && Array.isArray(planState.cycle) && planState.cycle.length > 0);

  // THE CONTROL — "Vault Rest Day" spec, option C (this superseded option A,
  // the split bar, which shipped in v218).
  //
  // Rest is pulled OUT of the action row entirely and pinned to the card's far
  // corner, beside the eyebrow: the furthest point on the card from the thumb's
  // arc, so it is hard to hit by accident and easy to find when looked for.
  // The workout button gets its full width back and becomes the only call on
  // the screen with nothing competing on its row.
  //
  // It carries a GREY border and no fill — all the orange belongs to training.
  // That makes it read as a status tag rather than a second button, which is
  // the intent, and it is why the capsule radius is allowed here: the identity
  // layer reserves capsules for TRANSIENT chips and forbids them on anything
  // holding state, which this does not.
  // Home does NOT carry the undo for a pulled-forward day. Undoing one moves the
  // whole rotation back, which is a PLAN edit, and the Program tab owns the
  // plan; Home's single job is starting today. The undo lives in the toast for
  // as long as it is up, and after that under "Where you are" in Program, next
  // to the cycle position it actually shifted.
  const restChipHtml =
    `<button class="rest-chip" id="home-rest-toggle" type="button">${t('rest_short')}</button>`;
  const fullCtaHtml = `
    <button class="hero-cta hero-cta-btn" id="home-start-workout" type="button">
      ${icon('dumbbell', 20)}<span>${t('today_workout')}</span>
    </button>`;

  const weekStripHtml = weekStrip(null, '', allSessions, allCardio);

  // Today's scheduled cardio. Renders NOTHING when nothing falls today, so a fresh
  // install still sees no empty shelf. It does not duplicate the stat strip's
  // cardio cell — that answers "how many minutes this week", this answers "is
  // today's walk done".
  // ONE BLOCK, ONE ROW SHAPE (v324–v325, the figure row since v395): the block
  // is the single raised surface and every cardio in it is the same row, owed
  // first, at most three. The v318 card/row/strip ladder is gone. The heading
  // is the block's own eyebrow, so ticking the last owed cardio cannot take it
  // off the screen.
  const cardioSchedHtml = (() => {
    const iso = todayISO();
    const rows = DB.cardioPlan.forDate(iso);
    if (!rows.length) return '';
    // EVERY CARDIO IS THE SAME ROW. v318 promoted the next owed one into a big
    // card with a full-width bar and left the rest as rows — «هذي كلها كارديو
    // ليش كذا منفصلين؟». One kind of thing gets one shape; the block is the
    // surface and the rows are its content.
    const ordered = rows.slice().sort((a, b) => Number(!!a.doneId) - Number(!!b.doneId));
    const CAP = 3;
    const shown = ordered.slice(0, CAP);
    const extra = ordered.length - shown.length;

    // Owed. The control is the CHECK and nothing else — a word beside it was
    // repeating what the tick already says, and at row scale it cost more width
    // than the duration it sat next to.
    const owedRowHtml = (r) => {
      const tm = resolveCardioType(r.type);
      // THE FIGURE ROW (v395): the minutes first, like every cardio row. ONE
      // square at the end of a row — the type's tile where the row is a door,
      // the CONTROL where the row carries an action — so here it is the tick,
      // and the type is named by its title.
      return `
      <div class="data-row fig-row">
        <div class="fig-row-main">
        ${figRowFig(fmtNum(r.duration), t('unit_min'))}
        <div class="fig-row-text"><div class="fig-row-title">${escapeHtml(tm.label)}</div></div>
        <button type="button" class="cardio-do" data-cardio-done="${escapeHtml(r.id)}"
                aria-label="${escapeHtml(t('cardio_mark_done_a11y').replace('{x}', tm.label))}">${icon('check', 20)}</button>
        </div>
      </div>`;
    };

    // Settled. Colour is never the only signal: the word «تم» in the meta, the
    // .is-done wash, and a control whose accessible name says what pressing it
    // DOES. It keeps its word because «تراجع» is a different action from the
    // tick, and an unlabelled second glyph on the same row would be a riddle.
    const settledHtml = (r) => {
      const tm = resolveCardioType(r.type);
      return `
      <div class="data-row fig-row is-done">
        <div class="fig-row-main">
        ${figRowFig(fmtNum(r.duration), t('unit_min'))}
        <div class="fig-row-text"><div class="fig-row-title">${escapeHtml(tm.label)}</div><div class="fig-row-sub">${t('done')}</div></div>
        <button type="button" class="cardio-undo" data-cardio-done="${escapeHtml(r.id)}"
                aria-label="${escapeHtml(t('cardio_undo_a11y').replace('{x}', tm.label))}">${icon('refresh', 20)}</button>
        </div>
      </div>`;
    };

    // The heading belongs to the BLOCK, so ticking the last owed cardio cannot
    // take it off the screen. ONE delegated listener covers every row.
    return `<div class="home-sched" id="home-cardio-sched" data-iso="${iso}">
      <div class="hero-eyebrow home-sched-title">${t('cardio_sched_today')}</div>
      <div class="data-list">
        ${shown.map((r) => (r.doneId ? settledHtml(r) : owedRowHtml(r))).join('')}
        ${extra > 0 ? `<button type="button" class="ledger-add" data-goto="workouts">${escapeHtml(t('cardio_sched_more').replace('{n}', fmtNum(extra)))}</button>` : ''}
      </div></div>`;
  })();

  // COMING BACK. A gap is the moment the app is most likely to be deleted, and
  // until now Home met it with the same hero as any other day - no
  // acknowledgement, and no route back in that did not start with a decision.
  //
  // The tone is the whole design: it states a FACT and offers two doors. No
  // streak language, no "you missed 12 days", no red. The plan it is reassuring
  // you about is still there, which is the one thing a returning user is
  // actually unsure of.
  //
  // Seven days, counted from the last session of any kind - not from the last
  // TRAINING day, because a fortnight of cardio is not a break. It disappears
  // the moment anything is logged, so nobody sees it twice.
  const lastSessionIso = allSessions.length ? allSessions[0].date : '';
  const lastCardioIso = allCardio.length ? (allCardio.map((c) => c.date).sort().pop() || '') : '';
  const lastAnyIso = [lastSessionIso, lastCardioIso].filter(Boolean).sort().pop() || '';
  // todayISO() and not todayIsoNow: that const is declared further down, and
  // reading it here threw a TDZ ReferenceError that took the WHOLE Home render
  // with it - a blank screen, caught by measuring rather than by reading.
  const daysAway = lastAnyIso ? Math.round((new Date(todayISO() + 'T12:00:00') - new Date(lastAnyIso + 'T12:00:00')) / 86400000) : 0;
  const comingBack = daysAway >= 7 && hasAnyPlan;

  // TWO KINDS OF REST DAY, and they are not the same thing.
  //   · DECLINED  — the plan had a workout and the user said no. The way out is
  //     undo, because nobody needs persuading INTO training.
  //   · SCHEDULED — the plan itself says rest. There is nothing to undo, so the
  //     way out is the "train anyway" sheet, which offers something light that
  //     does not borrow from tomorrow.
  // Until now a scheduled rest day fell through to the week-count hero and said
  // nothing about rest at all.
  const scheduledRest = !todayIsOff && hasAnyPlan && !hasPlanToday && !DB.plan.workoutForDate(now);

  // SECTION 03 — THE ROW AFTER THE DECISION. A reduced session that has been
  // logged gets its own state: it is not "today is off", it is "minimum effort,
  // done", and the spec is explicit that it carries no reproach and no red mark.
  // allSessions is already in hand from the top of this render — listAll()
  // here was a fourth full copy+sort of the same array for a single filter.
  const minToday = allSessions
    .filter((s) => s.date === todayISO() && s.kind === 'minimum');

  // IS TODAY'S WORKOUT OPEN? Home had three hero branches and not one of them
  // knew a session was half done: log two exercises of five, come back to Home,
  // and the hero still read «ابدأ تمرين اليوم» — the same words, the same
  // filled button, as before you started. The screen you look at most had no
  // idea you were mid-workout.
  //
  // Counted by EXERCISES COVERED, never by sets: a plan slot is a list of
  // exercises and "2 of 5" is the only count that means anything to the person
  // reading it. A session with no sets is not coverage — the guided run writes
  // a row the moment a number is typed, and an empty one is an intention.
  const todayIsoNow = todayISO();
  const planIdsToday = hasPlanToday ? todayPlan.exerciseIds.filter((id) => exerciseById[id]) : [];
  const coveredToday = new Set(allSessions.filter((s) => s.date === todayIsoNow && s.sets.length > 0).map((s) => s.exerciseId));
  const doneInPlan = planIdsToday.filter((id) => coveredToday.has(id)).length;
  const workoutOpen = doneInPlan > 0 && doneInPlan < planIdsToday.length;
  const workoutDone = planIdsToday.length > 0 && doneInPlan === planIdsToday.length;

  const comingBackHtml = !comingBack ? '' : `
    <div class="home-return">
      <div class="home-return-title">${escapeHtml(t('back_title'))}</div>
      <div class="home-return-sub">${escapeHtml((daysAway <= 10 ? t('back_sub_n') : t('back_sub_many')).replace('{n}', fmtNum(daysAway)))}</div>
      <div class="home-return-actions">
        <button type="button" class="btn btn-primary" id="home-back-train">${t('back_continue')}</button>
        <button type="button" class="btn btn-ghost" id="home-back-plan">${t('back_replan')}</button>
      </div>
    </div>`;

  let heroHtml = '';
  if (minToday.length) {
    const mins = minToday.length * 10;
    const what = minToday.length === 1 ? t('rest_min_one') : t('rest_min_half');
    heroHtml = `
      <div class="hero-card hero-rest">
        <div class="hero-eyebrow">${t('rest_day')}</div>
        <div class="hero-title">${t('min_logged')}</div>
        <div class="hero-meta">${escapeHtml(
          (mins <= 10 ? t('min_logged_sub_n') : t('min_logged_sub_many')).replace('{what}', what).replace('{n}', fmtNum(mins)))}</div>
      </div>
    `;
  } else if (todayIsOff || scheduledRest) {
    // Declined day. Say what it cost — nothing — because the whole reason the
    // rotation is continuous is that a missed day postpones rather than forfeits.
    // THE INVERTED STATE. A rest day does not leave the screen empty: the same
    // slot turns around and offers the opposite. The solid orange disappears and
    // becomes an outline only — per the spec, "a filled colour promises a task,
    // and today there is no task". The undo stays available for the whole day.
    // TWO ROWS FROM SECTION 03, and the spec words them differently.
    //   SCHEDULED — "يوم راحة / لا يوجد عضلات مجدولة", the note, and the outline
    //     CTA. The solid orange drops to a line: a filled colour promises a
    //     task and today has none.
    //   REST LOGGED — "يوم راحة / نشوفك بكرة — بالخطة نفسها" and an Undo that
    //     stays visible the rest of the day. No reproach, no red mark.
    heroHtml = `
      <div class="hero-card hero-rest">
        <div class="hero-eyebrow">${t('rest_day')}</div>
        <div class="hero-title">${t('rest_today_title')}</div>
        <div class="hero-meta">${scheduledRest
          ? t('rest_day_muscles')
          : t('rest_logged_sub')}</div>
        ${scheduledRest ? `
        <div class="rest-note">
          <span class="rest-note-icon">${icon('bed', 22)}</span>
          <span>${t('rest_is_the_plan')}</span>
        </div>
        <button class="hero-ghost-cta" id="home-train-anyway" type="button">
          ${icon('dumbbell', 20)}<span>${t('train_anyway')}</span>
        </button>` : `
        <button class="hero-ghost-cta" id="home-undo-rest" type="button">
          ${icon('refresh', 20)}<span>${t('rest_undo')}</span>
        </button>`}
      </div>
    `;
  } else if (workoutOpen || workoutDone) {
    // Two states of one fact.
    //   OPEN      — «أكمل تمرينك», «2 من 5», and the same filled button in the
    //               same place, so the tap you already know still starts.
    //   COMPLETED — the workout is not a task any more, so the card holds NO
    //               control: the eyebrow says «مكتمل», a check tile sits where
    //               the rest chip was, and the numbers are the day's own, read
    //               back. v372 put a «سجّل أكلك» line here; the owner removed it
    //               (v393) — the calories card directly below IS where food is
    //               logged, and a link to it two cards above it named what the
    //               screen already showed.
    //
    // ⚠️ COMPLETED IS EARNED BY COVERAGE OF THE PLAN, NEVER BY A BUTTON. There is
    // no «finish» that marks a day done: `workoutDone` is true only when EVERY
    // exercise in today's plan slot has a session today with at least one real
    // set (commitExercise drops a row with no reps and no weight). Dropping or
    // skipping exercises in the guided run narrows the RUN (runOnly), never the
    // plan slot — so a run that skipped three of four exercises and walked past
    // the last one reads «1 من 4», not «مكتمل».
    const todaySets = allSessions
      .filter((s) => s.date === todayIsoNow && coveredToday.has(s.exerciseId))
      .reduce((n, s) => n + s.sets.length, 0);
    const heaviest = allSessions
      .filter((s) => s.date === todayIsoNow)
      .reduce((m, s) => s.sets.reduce((k, x) => Math.max(k, Number(x.weight) || 0), m), 0);
    heroHtml = `
      <div class="hero-card">
        <div class="hero-eyebrow-row">
          <div class="hero-eyebrow">${workoutDone ? t('home_workout_done') : t('home_workout_open')}</div>
          ${workoutDone ? `<span class="hero-done-mark" aria-hidden="true">${icon('check', 18)}</span>` : restChipHtml}
        </div>
        <div class="hero-title">${escapeHtml(planDayName(todayPlan.name) || t('start_workout'))}</div>
        <div class="hero-meta">${workoutDone
          ? `${t('n_sets').replace('{n}', fmtNum(todaySets))}${heaviest > 0 ? ` · ${fmtWeight(heaviest)} ${unitLabel()}` : ''}`
          : t('home_workout_progress').replace('{a}', fmtNum(doneInPlan)).replace('{b}', fmtNum(planIdsToday.length))}</div>
        ${workoutDone ? '' : `
        <button class="hero-cta hero-cta-btn" id="home-start-workout" type="button">
          ${icon('dumbbell', 20)}<span>${t('home_workout_continue')}</span>
        </button>`}
      </div>
    `;
  } else if (hasPlanToday) {
    const exObjs = todayPlan.exerciseIds.map((id) => exerciseById[id]).filter(Boolean);
    heroHtml = `
      <div class="hero-card">
        <div class="hero-eyebrow-row">
          <div class="hero-eyebrow">${t('today_plan')}</div>
          ${restChipHtml}
        </div>
        <div class="hero-title">${escapeHtml(planDayName(todayPlan.name) || t('start_workout'))}</div>
        <div class="hero-meta">${fmtNum(exObjs.length)} ${exObjs.length === 1 ? t('exercise') : t('exercises')} · ${fmtNum(weekSetsCount)} ${t('sessions_this_week')}</div>
        ${fullCtaHtml}
      </div>
    `;
  } else if (weekSetsCount > 0) {
    // Active this week but no plan today → keep the week count, but the CTA opens
    // today's session directly (session-day handles an empty/rest day itself).
    heroHtml = `
      <button class="hero-card" id="home-start-workout">
        <div class="hero-eyebrow">${t('this_week')}</div>
        <div class="hero-numeral num anim" data-count="${weekSetsCount}">0</div>
        <div class="hero-meta">${t('sessions_this_week')}</div>
        <div class="hero-cta">${icon('dumbbell', 20)}<span>${t('today_workout')}</span></div>
      </button>
    `;
  } else {
    // First run / inactive: no wall of zeros — one inviting CTA straight into today.
    heroHtml = `
      <button class="hero-card hero-first" id="home-start-workout">
        <div class="hero-first-title">${t('first_workout_title')}</div>
        <div class="hero-cta">${icon('dumbbell', 20)}<span>${t('start_first_workout')}</span></div>
      </button>
    `;
  }

  // A PLANNED DAY THAT PASSED WITHOUT A SESSION (v418), said once: the newest
  // one not yet acknowledged, under the hero because the hero's slot is what
  // «كان يوم راحة» moves. The hint says that consequence, which nothing on the
  // screen shows. A day the plan no longer has a slot for is not drawn.
  const skip = DB.skips.unseen();
  const skipDay = skip ? new Date(skip.date + 'T12:00:00') : null;   // noon: date-only maths, DST-safe
  const skipPlan = skipDay ? DB.plan.workoutForDate(skipDay) : null;
  const skipSlot = skipPlan ? (planDayName(skipPlan.name) || t('workout_label')) : '';
  const skipCardHtml = skipPlan ? `
    <div class="skip-card" data-iso="${escapeHtml(skip.date)}">
      <div class="skip-card-title">${escapeHtml(t('skip_card_title').replace('{day}', () => dayName(skipDay.getDay(), true)))}</div>
      <div class="skip-card-body">${escapeHtml(t('skip_card_body').replace('{slot}', () => skipSlot))}</div>
      <div class="skip-card-actions">
        <button type="button" class="btn btn-ghost" data-skip-rest="${escapeHtml(skip.date)}" aria-describedby="home-skip-hint">${t('skip_card_rest')}</button>
        <button type="button" class="btn btn-ghost" data-skip-ok>${t('skip_card_ok')}</button>
      </div>
      <div class="skip-card-hint" id="home-skip-hint">${escapeHtml(t('skip_card_rest_hint').replace('{slot}', () => skipSlot))}</div>
    </div>` : '';

  el.innerHTML = `
    ${vaultBar({ action: icon('settings', 19), actionLabel: t('settings_title') })}

    <h1 class="sr-only">${t('nav_home')}</h1>

    <div class="home-head">
      <div class="home-head-text">
        <div class="home-hello">${escapeHtml(dayLabel)}</div>
        <div class="home-hero">${greeting}.</div>
      </div>
      ${streak > 0 ? `<button class="streak-chip" data-goto="calendar" aria-label="${escapeHtml(streakLabel)}">
        ${icon('flame', 16)}${streakFigure(streak) ? `<span class="num">${streakFigure(streak)}</span>` : ''}<span class="streak-chip-unit">${streakUnit}</span>
      </button>` : ''}
    </div>

    ${weekStripHtml}

    ${comingBackHtml}

    ${heroHtml}

    ${skipCardHtml}

    ${cardioSchedHtml}

    ${foodHeroHtml}

    ${hasAnyActivity ? `<div class="stat-strip home-stats">
      <button class="stat-cell" data-goto="workouts">
        <div class="stat-cell-value num"><span class="anim" data-count="${weekWorkoutDays}">0</span></div>
        <div class="stat-cell-label">${t('home_stat_days')}</div>
      </button>
      <button class="stat-cell" data-goto="cardio">
        <div class="stat-cell-value num"><span class="anim" data-count="${cardioMinutes}">0</span><span class="unit">${t('unit_min')}</span></div>
        <div class="stat-cell-label">${t('home_stat_cardio')}</div>
      </button>
      <button class="stat-cell" data-goto="sleep">
        <div class="stat-cell-value num">${sleepTodayMin > 0 ? escapeHtml(formatDuration(sleepTodayMin)) : '—'}</div>
        <div class="stat-cell-label">${t('sleep_today')}</div>
      </button>
    </div>` : ''}

    ${weightCardHtml()}

    ${typeof Health !== 'undefined' ? Health.homeSectionHtml() : ''}

    <div class="section-title">${t('tools_section')}</div>
    <div class="tool-rail">
      <!-- The plan and records pods moved to the Program tab, which now owns both.
           Calendar takes a pod because its only other entry point is the streak
           chip, which is not rendered at all while the streak is 0 — so a new
           user could not reach the calendar. -->
      <button class="tool-pod" data-goto="calendar">
        <div class="tool-pod-icon">${icon('calendar', 20)}</div>
        <div class="tool-pod-label">${t('calendar_title')}</div>
      </button>
      <button class="tool-pod" data-goto="compare">
        <div class="tool-pod-icon">${icon('columns', 20)}</div>
        <div class="tool-pod-label">${t('compare_card')}</div>
      </button>
      <button class="tool-pod" data-goto="supplements">
        <div class="tool-pod-icon">${icon('pill', 20)}</div>
        <div class="tool-pod-label">${t('supplements_card')}</div>
      </button>
    </div>

    ${recentHtml}

    <div style="text-align:center;opacity:.4;font-size:var(--fs-meta);margin:24px 0 8px;letter-spacing:.5px">VAULT · ${VAULT_BUILD}</div>
  `;

  // Count-up the hero/stat numerals (sleep is stored ×10 for one decimal) —
  // ONCE PER ARRIVAL (v432). This ran on every renderHome: a water tap, a
  // sync, a tick re-drew the screen and the figures read 0 and climbed for
  // 600ms on a screen that had not changed. A re-render writes the figure.
  // Behind the splash door the figures are written at once and the count is
  // handed to the door (window.__vltSplashCount, played by motion.js at the
  // drop) — counting while the door is shut plays to nobody.
  const counters = [...el.querySelectorAll('.anim[data-count]')].map((n) => {
    const target = parseInt(n.dataset.count, 10) || 0;
    const fixed = n.dataset.fixed === '1';
    return { n, target, fixed, fmt: fixed ? (v) => (v / 10).toFixed(1) : fmtNum };
  });
  const play = () => counters.forEach(({ n, target, fixed, fmt }) => animateNum(n, target, fixed ? { fmt } : undefined));
  const write = () => counters.forEach(({ n, target, fmt }) => { n.textContent = fmt(target); });
  if (window.__vltSplash) { write(); window.__vltSplashCount = play; }
  else if (__vltArriving) play();
  else write();

  bindVaultAction(() => navigate('settings'), el);

  // The tick. The row is re-read at CLICK time, never captured at render time:
  // Home is repainted by health.js after it loads, on a day rollover, and after a
  // cloud pull — any of which can replace this node mid-gesture.
  $('#home-cardio-sched', el)?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-cardio-done]');
    if (!btn) return;
    const host = btn.closest('[data-iso]');
    const shown = host && host.dataset.iso;
    const now = todayISO();
    // A phone left on Home across midnight never fires visibilitychange, so the
    // card can be painted for yesterday. Repaint rather than write the wrong day.
    if (shown !== now) { renderView('home'); return; }
    const row = DB.cardioPlan.forDate(now).find((r) => r.id === btn.dataset.cardioDone);
    if (!row) { renderView('home'); return; }
    const wasDone = !!row.doneId;
    const result = wasDone ? DB.cardioPlan.uncomplete(row.id, now) : DB.cardioPlan.complete(row.id, now);
    if (!result.ok) { convenienceError(result); return; }
    // The toast now says which direction it went; it used to claim "logged" for
    // an un-tick as well.
    // The toast confirms a write that has already landed, so it is raised NOW.
    // Deferred, it arrived AFTER any navigate() that was meant to clear it and
    // survived onto the next screen — and a second tick inside the window left
    // one toast describing the other row.
    offerUndo(t(wasDone ? 'cardio_sched_undone' : 'cardio_sched_done'), result);
    // Rows are all one shape now, so there is no card to fold and the repaint
    // is SYNCHRONOUS again. That also retires the deferred render that let
    // Home's handlers escape onto whichever view the user switched to.
    renderView('home');
  });
  // "Start Workout" hero card → straight into today's session logging.
  // Recompute the day at click time so it stays correct if Home was left open
  // across midnight.
  $('#home-back-train', el)?.addEventListener('click', () => navigate('session-day'));
  $('#home-back-plan', el)?.addEventListener('click', () => navigate('planner'));
  $('#home-start-workout', el)?.addEventListener('click', () => {
    // No plan set up yet → open the plan/schedules screen so the user picks a
    // ready-made plan or builds one, instead of landing in an empty session.
    if (!hasAnyPlan) { navigate('planner'); return; }
    navigate('session-day', { date: todayISO() });
  });
  // "Rest" no longer marks the day silently — it opens the sheet, which argues
  // one point and then offers a middle option. The day is only marked off if the
  // user chooses it there.
  // THE SHEET ARGUES ITS CASE ONCE A DAY. A second tap on Rest logs the day
  // straight away instead of replaying the same paragraph — repeating an
  // argument the user has already heard and rejected turns advice into nagging,
  // and nagging gets dismissed without reading. The gate lived in storage from
  // the start; nothing was calling it.
  $('#home-rest-toggle', el)?.addEventListener('click', () => {
    if (DB.plan.restPromptedToday()) {
      DB.plan.setRest(new Date(), true);
      resyncAlarms();   // today's training and missed-workout alarms no longer apply
      showToast(t('rest_today_on'));
      renderView('home');
      return;
    }
    openRestSheet();
  });
  $('#home-train-anyway', el)?.addEventListener('click', () => openTrainAnywaySheet());
  // The inverted state's way back. Straight undo, no argument — nobody needs
  // persuading INTO training.
  $('#home-undo-rest', el)?.addEventListener('click', () => {
    DB.plan.setRest(new Date(), false);
    resyncAlarms();   // a training day again: its alarms come back
    showToast(t('rest_today_off'));
    renderView('home');   // NOT renderHome() — it needs its view element
  });
  // The day-without-training card: «كان يوم راحة» flips the day, «حسنًا» only acknowledges it.
  $('[data-skip-rest]', el)?.addEventListener('click', (e) => skipToRest(e.currentTarget.dataset.skipRest));
  $('[data-skip-ok]', el)?.addEventListener('click', () => { DB.skips.markSeen(); renderView('home'); });
  // One delegated listener for all seven chips rather than seven bindings.
  $('.wk-rail', el)?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-day]');
    if (chip) navigate('day', { date: chip.dataset.day });
  });

  $('#home-food-hero', el)?.addEventListener('click', () => navigate('food', { openAdd: true }));
  const lastSetCard = $('.last-set-card', el);
  if (lastSetCard) lastSetCard.addEventListener('click', () =>
    navigate('exercise-detail', { exerciseId: lastSetCard.dataset.openExercise }));
  if (typeof Health !== 'undefined') Health.bindHomeSection();
  $('#home-weight', el)?.addEventListener('click', () => openWeightSheet());
}

// «كان يوم راحة» (v418), from the Home card and the Day view alike: a recorded
// day without training becomes the declared rest it was — DB.plan.setRest
// through DB.skips.toRest — which postpones that day's slot to the next
// training day, so whichever screen is up is painted again. The slot is read
// BEFORE the flip (a rest day carries none), and the day is re-asked at click
// time: a pull may have flipped it already, and then there is nothing to do.
function skipToRest(iso) {
  const plan = DB.plan.workoutForDate(new Date(iso + 'T12:00:00'));
  if (!plan || !DB.skips.has(iso)) { renderView(currentView); return; }
  const slot = planDayName(plan.name) || t('workout_label');
  const tok = DB.skips.toRest(iso);
  DB.skips.markSeen();
  showToast(t('skip_rest_toast').replace('{slot}', () => slot), {
    actionLabel: t('rest_undo'),
    onAction: () => { DB.skips.undoRest(tok); renderView(currentView); resyncAlarms(); },
  });
  renderView(currentView);
  resyncAlarms();   // the rotation moved: the coming days' training texts name other slots
}

// The screen BEHIND an open sheet. renderView rewrites .view; the sheet lives in
// #modal-root and is untouched, so a number the sheet just changed stops lying
// while the sheet is still open. Without this the Home weight card still read
// «سجّل وزنك» after a weight was logged from its own sheet — measured — and the
// same staleness reached the Food water card and calorie ring through quick log.
function refreshCaller() {
  try { if (currentView) renderView(currentView); } catch (_) {}
}

// The name to SHOW for an exercise. Never use this for storage, sync, or the
// image catalogue — those key off the raw `ex.name`.
// Which of the three name modes is on: 'translit' (Arabic letters, English sound),
// 'ar' (translated), 'en'. Older blobs carry only the boolean; it still decides.
function exNamesMode(prefs) {
  const p = prefs || DB.prefs.get();
  if (p.exNames === 'en' || p.exNames === 'ar' || p.exNames === 'translit') return p.exNames;
  return p.translateExercises === false ? 'en' : 'translit';
}
function exDisplayName(ex) {
  if (!ex) return '';
  const raw = ex.name || '';
  if (ex.isCustom) return raw;                       // the user named it — leave it alone
  const prefs = DB.prefs.get();
  if ((prefs.lang || 'en') !== 'ar') return raw;
  const mode = exNamesMode(prefs);
  if (mode === 'en') return raw;
  if (mode === 'ar') return EXERCISE_NAME_AR_FULL[raw] || EXERCISE_NAME_AR[raw] || raw;   // translated; the transliteration if a name has none
  return EXERCISE_NAME_AR[raw] || raw;
}

// A built-in template's name is a dictionary key; an admin-curated preset's is
// server content and can only be escaped. openScheduleModal() takes either.
function tmplDisplayName(tmpl) {
  if (!WORKOUT_TEMPLATES.some((x) => x.id === tmpl.id)) return escapeHtml(tmpl.name || '');
  // A template's name is made of its day names, so it follows the same
  // decision the days do (planDayName): English exercise names, English split.
  return exNamesMode() === 'en' ? escapeHtml(tmpl.name || '') : t('tmpl_name_' + String(tmpl.id).replace(/-/g, '_'));
}

// The four built-in templates ship their workout days in English, and adopting
// one WRITES that name into the plan - so this translates for DISPLAY and the
// stored value never moves. Every plan ever adopted reads correctly, and a day
// the user renamed is not in the map and comes back untouched. Same decision as
// exDisplayName() above, for the same reason.
//
// ⚠️ AND IT FOLLOWS THE EXERCISE-NAME SETTING, NOT ONLY THE UI LANGUAGE (v391).
// «Push / Pull / Legs» is the same vocabulary as the exercise names beside it;
// a person who chose English exercise names (`prefs.exNames === 'en'`) and
// then read «دفع / سحب / أرجل» over «Bench Press» was reading two decisions
// on one screen. v383 asked only «is the UI Arabic?» — the owner caught it.
function planDayName(name) {
  const raw = String(name == null ? '' : name);
  // 'Workout' is not a name anyone chose: it is what a BLANK day label is
  // saved as (the day editor, DB.plan's addSlot/setSlotName, the importers),
  // so the render sites' `|| t('workout_label')` never fired and an Arabic
  // plan read «Workout». It reads as the UI's own word, whatever the name
  // mode — English workout_label IS 'Workout'. The stored value never moves.
  if (raw === 'Workout') return t('workout_label');
  if ((DB.prefs.get().lang || 'en') !== 'ar' || exNamesMode() === 'en') return raw;
  return PLAN_DAY_AR[raw] || raw;
}

// A streak's unit BESIDE the figure the chip already prints: «يوم», «يومان»,
// «أيام», «يوماً»; English «day»/«days». Arabic's dual and its 3–10 / 11+ split
// are real grammar — the rec_serv_* ladder in food.js, one literal key a form.
// The widget keeps streak_days: the native side is handed ONE word for any count.
function streakUnitLabel(n) {
  if (n === 1) return t('streak_one_day');
  if (n === 2) return t('streak_days_2');
  return n <= 10 ? t('streak_days_n') : t('streak_days_many');
}

// The figure printed BEFORE that unit. Arabic names one and two with the noun
// itself — «يوم واحد», «يومان» — and writes a numeral only from three
// («3 أيام»); «2 يومان» said «two» twice. English always prints it.
function streakFigure(n) {
  return (DB.prefs.get().lang === 'ar' && (n === 1 || n === 2)) ? '' : fmtNum(n);
}

// A supplement's run of days as ONE phrase: «سلسلة يومين», «سلسلة 12 يوماً»,
// «12-day streak». It used to cut a unit out of the relative-date key by
// deleting the English «ago» — «1 أيام سلسلة» / «1 days streak», tied to an
// unrelated key's wording.
function suppStreakLabel(n) {
  if (n === 1) return t('supp_streak_1');
  if (n === 2) return t('supp_streak_2');
  return (n <= 10 ? t('supp_streak_n') : t('supp_streak_many')).replace('{n}', fmtNum(n));
}

// Search should find an exercise by whichever name the user can see, so match
// the raw English name AND the displayed (possibly Arabic) one — both sides
// through DB.search.fold(), so «انكلاين» finds what the catalogue spells
// «إنكلاين». The exercise browser, the planner's picker and the run's swap
// sheet all ask this one matcher.
function exMatchesQuery(ex, q) {
  const s = DB.search.fold(q);
  if (!s) return true;
  return DB.search.fold(ex.name).includes(s) || DB.search.fold(exDisplayName(ex)).includes(s);
}

// ==========================================================================
// Exercise card helpers
// ==========================================================================
function exerciseImgSrc(ex) {
  if (ex.customImage) {
    const v = String(ex.customImage);
    // Allow only safe schemes (data:image/* or https?://) AND reject any char
    // that could break out of an HTML attribute or a CSS url() context
    // (" ' < > ` \ or whitespace). This single guard protects every render
    // sink, so a poisoned imported/synced customImage can't inject markup.
    const schemeOk = /^data:image\//i.test(v) || /^https?:\/\//i.test(v);
    if (schemeOk && !/["'<>`\\\s]/.test(v)) return v;
    return '';
  }
  if (ex.imageSlug) return exerciseImageUrl(ex.imageSlug);
  return '';
}

// ONE BUCKET WRITE AT A TIME PER EXERCISE, AND A POINTER ONLY FOR THE BYTES
// THAT ARE STILL THE PHOTO. An upload takes seconds, and the photo can be
// removed or replaced inside that window. The pointer used to be written
// whenever the upload landed, so a photo removed mid-upload came back —
// syncExerciseImages reads "no photo, but a pointer" as a LOST photo and
// restored it from the very object that upload had just written, here and on
// every other device — and two uploads for one exercise raced to its one key,
// so the slower, older photo could be what the bucket kept. Queued per
// exercise, a later photo's upload lands after an earlier one's; checked on
// landing, a pointer is recorded only for the bytes the exercise still shows,
// and an upload that lands after a removal deletes its own object.
const exerciseImageJobs = new Map();
function queueExerciseImageJob(id, job) {
  const next = (exerciseImageJobs.get(id) || Promise.resolve()).then(job).catch(() => {});
  exerciseImageJobs.set(id, next);
  next.then(() => { if (exerciseImageJobs.get(id) === next) exerciseImageJobs.delete(id); });
  return next;
}
function uploadExerciseImage(id, dataUrl) {
  return queueExerciseImageJob(id, async () => {
    if (DB.exercises.getImage(id) !== dataUrl) return;   // superseded while it waited its turn
    const path = await Cloud.backupExerciseImage(id, dataUrl);
    if (!path) return;
    const ex = DB.exercises.getById(id);
    if (ex && DB.exercises.getImage(id) === dataUrl) DB.exercises.update(id, { imagePath: path });
    else if (ex && ex.imageCleared && Cloud.removeExerciseImage) await Cloud.removeExerciseImage(path);
    // Deleted while it uploaded: nothing will ever point at this object again.
    else if (!ex && Cloud.removeExerciseImage) await Cloud.removeExerciseImage(path);
    // Replaced instead: the new photo's own upload is queued behind this one —
    // it overwrites the object and records the pointer.
  });
}

// Back up a custom exercise's image to its durable cloud copy. Fire-and-forget:
// the base64 is already saved locally, so a failure here costs nothing and the
// login pass (syncExerciseImages) retries it.
function backupExerciseImageFor(exerciseId, dataUrl) {
  if (!exerciseId) return;
  if (!window.Cloud || !Cloud.backupExerciseImage) return;
  // REMOVAL: the user cleared the photo. Clearing only the local base64 is not
  // enough — syncExerciseImages() treats "no customImage but an imagePath" as a
  // LOST image and restores it from the bucket, so the deleted photo reappears on
  // the next boot. Drop the pointer (and the stored object) so the delete sticks.
  // An upload still in flight has no pointer yet; it removes its own object
  // when it lands (uploadExerciseImage).
  if (!dataUrl) {
    const ex = DB.exercises.getById(exerciseId);
    if (!ex || !ex.imagePath) return;
    const path = ex.imagePath;   // read BEFORE update(): it is the same object, and update() nulls it
    DB.exercises.update(exerciseId, { imagePath: null });
    if (Cloud.removeExerciseImage) queueExerciseImageJob(exerciseId, () => Cloud.removeExerciseImage(path));
    return;
  }
  if (!/^data:image\//i.test(String(dataUrl))) return; // nothing new to upload
  // Already in the bucket: the edit sheet re-sends the photo on every save, and
  // update() keeps the pointer only while the bytes are unchanged.
  const ex = DB.exercises.getById(exerciseId);
  if (ex && ex.imagePath && DB.exercises.getImage(exerciseId) === dataUrl) return;
  uploadExerciseImage(exerciseId, dataUrl);
}

// DELETING A CUSTOM EXERCISE TAKES ITS PHOTO OFF THE SERVER TOO. Both delete
// paths called DB.exercises.remove(), which clears only the local side store,
// and left {uid}/{id}.jpg in the bucket for as long as the account exists —
// nothing else ever walks a deleted exercise. The pointer is read FIRST (it goes
// with the exercise), and the removal waits behind any upload still running for
// that id. Best-effort: offline or signed out it does nothing, and it never
// stands in the way of the delete. `then` is the caller's own navigation.
function deleteCustomExercise(id, then) {
  const ex = DB.exercises.getById(id);
  const path = ex && ex.imagePath;
  DB.exercises.remove(id);
  if (typeof then === 'function') then();
  // AFTER the caller's navigation, so the scroll offset it saves lands on the
  // entry being dropped. Every screen OF the deleted exercise leaves the back
  // stack — Back used to return to its «Not found» — and a screen that pruning
  // leaves twice in a row is kept once, so a Back press always moves.
  const same = (a, b) => a.view === b.view && JSON.stringify(a.context || {}) === JSON.stringify(b.context || {});
  navStack = navStack
    .filter((e, i) => i === 0 || !(e.view === 'exercise-detail' && (e.context || {}).exerciseId === id))
    .filter((e, i, a) => i === 0 || !same(e, a[i - 1]));
  if (path && window.Cloud && Cloud.removeExerciseImage) queueExerciseImageJob(id, () => Cloud.removeExerciseImage(path));
}

// Reconcile custom exercise images against their durable copies. Runs after
// login/sync and does two jobs:
//   1. uploads any custom image that has no backup yet (covers every image
//      that existed before this feature shipped), and
//   2. HEALS an exercise whose base64 was lost with the blob but whose backup
//      survived — the exact failure that once wiped every image.
// Best-effort and silent; never blocks the UI.
async function syncExerciseImages() {
  if (!window.Cloud || !Cloud.backupExerciseImage) return;
  let healed = 0;
  for (const ex of DB.exercises.list().filter((e) => e.isCustom)) {
    try {
      if (ex.customImage && !ex.imagePath) {
        await uploadExerciseImage(ex.id, ex.customImage);   // the same queue and landing check as a save
      } else if (!ex.customImage && ex.imagePath && !ex.imageCleared) {
        // imageCleared is an explicit REMOVAL: a pointer beside it is one an
        // upload wrote after the removal (older builds could), never a lost photo.
        const path = ex.imagePath;
        const dataUrl = await Cloud.restoreExerciseImage(path);
        // Re-read after the download: a photo chosen or removed while it ran is
        // the user's latest word, and the old bucket copy must not overwrite it.
        const now = DB.exercises.getById(ex.id);
        // setImage, not update: the restored base64 is re-derivable, so it
        // writes its own key and neither rewrites the blob nor flags it dirty.
        if (dataUrl && now && !now.customImage && !now.imageCleared && now.imagePath === path && DB.exercises.setImage(ex.id, dataUrl)) healed++;
      }
    } catch (_) {}
  }
  if (healed) { try { renderView(currentView); } catch (_) {} }
}

// Attach base64 photos to cards already in the document (see bentoCardHtml).
// exerciseImgSrc() is the single safety guard on the value, as everywhere else.
function hydrateCardImages(root) {
  if (!root) return;
  root.querySelectorAll('[data-bg-ex]').forEach((node) => {
    const ex = DB.exercises.getById(node.dataset.bgEx);
    const src = ex ? exerciseImgSrc(ex) : '';
    if (src) node.style.backgroundImage = `url('${src}')`;
  });
}
// `stats` lets a caller rendering MANY cards hand in a row from one
// DB.sessions.statsByExercise() pass — without it every card re-scans the whole
// session list, and this grid rebuilds on every filter tap and every keystroke.
// Omitted for a one-off card, where a single scan is cheaper than a map.
function bentoCardHtml(ex, i, { showPR = true, toggle = null, stats = null } = {}) {
  const isWide = i % 5 === 0;
  if (!stats) stats = DB.sessions.bestStats(ex.id);
  const machineSvg = ex.machineType ? machineSvgFor(ex.machineType) : '';
  const url = exerciseImgSrc(ex);
  const initials = escapeHtml(initialsOf(exDisplayName(ex)));

  let metaText;
  if (stats.totalSets > 0) {
    metaText = t('n_sets').replace('{n}', fmtNum(stats.totalSets));
    if (stats.maxWeight > 0) metaText += ` · ${fmtWeight(stats.maxWeight)} ${unitLabel()}`;
  } else {
    metaText = t('no_sessions_yet');
  }

  const prBadge = showPR && stats.maxWeight > 0 && stats.totalSets >= 2
    ? `<div class="bento-pr">${icon('trophy', 16)} ${t('pr')} ${fmtWeight(stats.maxWeight)}${unitLabel()}</div>`
    : '';

  // Rendered as <span role="button">, NOT <button>: the card itself is a
  // <button>, and HTML forbids nesting buttons — the parser closes the card
  // early and spills the rest of the card (badges + content footer) out as
  // siblings. The span keeps the DOM intact; clicks/keys are delegated.
  const toggleBtn = toggle
    ? `<span class="bento-toggle ${toggle.added ? 'added' : ''}" data-toggle-ex="${escapeHtml(ex.id)}" role="button" tabindex="0" aria-label="${escapeHtml(toggle.added ? t('remove_image') : t('add_to_train'))}">${icon(toggle.added ? 'check' : 'plus', 16)}</span>`
    : '';

  // When the card is part of a list with a toggle (Library), mark cards that
  // are already in the user's Train list so they stand out clearly.
  const addedClass = toggle && toggle.added ? 'added' : '';
  const addedBadge = toggle && toggle.added
    ? `<div class="bento-added-stripe"><span class="bento-added-stripe-icon">${icon('check', 16)}</span><span>${t('added')}</span></div>`
    : '';

  let bgHtml;
  if (machineSvg) {
    // Machine: show the real photo on top of the blueprint SVG. If the photo
    // fails to load it removes itself and the SVG underneath shows through.
    bgHtml = `
      <div class="bento-card-bg machine-bg" data-cat="${escapeHtml(ex.category)}">
        ${machineSvg}
        ${url ? `<img class="machine-photo" src="${escapeHtml(url)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}
      </div>
    `;
  } else if (url && /^data:/i.test(url)) {
    // A base64 photo is NOT inlined into the HTML string: with ten photographed
    // exercises that string was megabytes, re-parsed on every filter tap and
    // every pause in typing. hydrateCardImages() sets the background from the
    // side store once the cards are in the document.
    bgHtml = `<div class="bento-card-bg" data-cat="${escapeHtml(ex.category)}" data-bg-ex="${escapeHtml(ex.id)}"></div>`;
  } else if (url) {
    bgHtml = `<div class="bento-card-bg" data-cat="${escapeHtml(ex.category)}" style="background-image:url('${escapeHtml(url)}')"></div>`;
  } else {
    bgHtml = `<div class="bento-card-bg fallback" data-cat="${escapeHtml(ex.category)}">${initials}</div>`;
  }

  return `
    <button class="bento-card ${isWide ? 'wide' : ''} ${addedClass}${!toggleBtn && prBadge ? ' has-pr' : ''}" data-exercise="${escapeHtml(ex.id)}">
      ${bgHtml}
      <div class="bento-card-name-tag" title="${escapeHtml(exDisplayName(ex))}">${escapeHtml(exDisplayName(ex))}</div>
      ${toggleBtn}
      ${!toggleBtn ? prBadge : ''}
      ${addedBadge}
      <div class="bento-card-content">
        <span class="bento-card-cat-mini ${escapeHtml(ex.category)}" data-cat="${escapeHtml(ex.category)}">${escapeHtml(categoryLabel(ex.category))}</span>
        <div class="bento-card-meta">${escapeHtml(metaText)}</div>
      </div>
    </button>
  `;
}

// ==========================================================================
// PROGRAM — the plan & progression centre. Bottom-nav tab, view id 'workouts'.
//
// This tab used to be an exercise browser with a COPY of Home's "start today's
// workout" button on top of it — the same navigate('session-day', today) call,
// minus Home's branch that opens the planner when no plan exists. That is why it
// felt purposeless: Home already owned starting a workout, so the tab was a
// library with a stray button.
//
// Nothing here is newly invented except the weekly tonnage. The parts of a real
// program screen already existed but were scattered: the rotation editor was one
// pod in Home's tool rail, records another, and the muscle heatmap and weekly
// counts were Home sections. This consolidates them so the tab answers one
// question — "what is my programme, and am I progressing?"
//
// The view id stays 'workouts': it is baked into index.html's <section>, the nav
// button, and every pushState entry already sitting in users' browser history.
// The editor deliberately stays its own screen (renderPlanner) so this page stays
// scannable and no working code had to be rewritten to move it.
// ==========================================================================
// THREE PLATES (2026-09-27, the owner's order — the judge panel's design with
// his one addition: «مع كلمات توضيحية للأشياء المعمولة», every drawn element
// carries short words). The page answers three questions, one card each:
//
//   THE WEEK      how is my week going — the Cardio instrument's figure,
//                 readouts and a track of seven wells, with a legend line;
//   THE ROTATION  what comes next — the cycle ribbon beside its labelled edit
//                 button, the pulled-forward line, the upcoming day tiles and
//                 the scheduled cardio lane;
//   THE BODY      what the training did — six muscle wells for the last 7 days
//                 and the three best lifts.
//
// Every door the six titled sections had survives with the same number of
// taps: a day (tile or well) → session-day, the planner, the undo, a cardio
// row and its add, a muscle, all records. Past wells and each record are new
// doors onto routes that already take them. Starting a workout stays on Home.
//
// The rep moment remembers ONE bit between paints: whether today's well was
// trained the last time this page drew it. Returning from a finished workout
// flips it, and only that well animates.
let __prgPaint = null;

// A count said in words: Arabic's one, two, 3–10 and 11+ are four literal
// keys (the trk_min_* ladder), each spelled out at the call so contract 38
// sees every one of them referenced.
function prgCount(n, one, two, few, many) {
  return t(n === 1 ? one : n === 2 ? two : n <= 10 ? few : many).replace('{n}', fmtNum(n));
}

// The unit beside the week's figure when it stands alone (no plan): the
// count's own form, printed after streakFigure(n), which is blank for one and
// two in Arabic — «يوم واحد», «يومان», «3 أيام». Seven at most, so 11+ never
// arises. (After a fraction the unit is always prg_days_n.)
function prgDaysUnit(n) {
  return t(n === 1 ? 'prg_days_1' : n === 2 ? 'prg_days_2' : 'prg_days_n');
}

function renderProgram(el) {
  const plan = DB.plan.get() || { cycle: [], trainingDays: [], anchor: null };
  const cycle = Array.isArray(plan.cycle) ? plan.cycle : [];
  const hasPlan = cycle.length > 0;
  const reduced = !!(window.VltMotion && VltMotion.reduced());

  // Noon anchor: workoutForDate does date-only maths, and midnight ± a DST shift
  // can land on the previous day.
  const now = new Date(); now.setHours(12, 0, 0, 0);
  const todayIso = todayISO();
  const todayWorkout = DB.plan.workoutForDate(now);

  // ---- Next training days (rest days omitted) --------------------------------
  // The count is YOUR week (trainingDays.length), the very number the week's
  // figure divides by, so the two can never disagree. A cycle with no weekday
  // switched on falls back to 4, finds nothing and the tiles drop out.
  const wantDays = Math.min(7, (plan.trainingDays || []).length || 4);
  const nextDays = [];
  for (let i = 0; i < 28 && nextDays.length < wantDays; i++) {
    const d = new Date(now); d.setDate(now.getDate() + i);
    const w = DB.plan.workoutForDate(d);
    if (w) nextDays.push({ iso: addDaysISO(todayISO(), i), dow: d.getDay(), w, isToday: i === 0 });
  }
  // The CURRENT slot: today's, or on a rest day the next one to come.
  // Identity compare is safe: workoutForDate returns the actual cycle element.
  const curW = todayWorkout || (nextDays[0] && nextDays[0].w) || null;
  const currentIdx = curW ? cycle.indexOf(curW) : -1;
  const slotName = (w) => planDayName(w.name) || t('workout_label');

  // ---- This week vs last week -------------------------------------------------
  const { thisStart, thisEnd, lastStart, lastEnd } = weekRanges();
  const allSessions = DB.sessions.listAll();
  const wk = allSessions.filter((s) => inRangeISO(s.date, thisStart, thisEnd));
  const lw = allSessions.filter((s) => inRangeISO(s.date, lastStart, lastEnd));
  const daysOf = (list) => new Set(list.map((s) => s.date)).size;
  const setsOf = (list) => list.reduce((n, s) => n + (s.sets || []).length, 0);
  // The denominator is trainingDays.length — NOT a workoutForDate() sweep, which
  // answers null before the plan's anchor and would render a plan made today
  // as «1 / 1». Capped both weeks: training on a rest day never reads «6 / 5».
  const weekPlanned = hasPlan ? (plan.trainingDays || []).length : 0;
  const cap = (n) => (weekPlanned ? Math.min(n, weekPlanned) : n);
  const adherence = cap(daysOf(wk));
  // A week-over-week delta needs BOTH weeks (v378): last week with no session
  // has no figure, so nothing is compared with it.
  const hasLast = lw.length > 0;

  // New records — exercises whose best weight this window beat their own best
  // from BEFORE it. Prior history is required, so a brand-new exercise is not a
  // "record"; that would make trying something new look like progress.
  const newPrCount = (start, end) => {
    const byEx = {};
    allSessions.forEach((s) => { (byEx[s.exerciseId] = byEx[s.exerciseId] || []).push(s); });
    const best = (arr) => Math.max(0, ...arr.flatMap((s) => (s.sets || []).map((x) => Number(x.weight) || 0)));
    let n = 0;
    Object.values(byEx).forEach((list) => {
      const before = list.filter((s) => new Date(s.date + 'T12:00:00') < start);
      const within = list.filter((s) => inRangeISO(s.date, start, end));
      if (!before.length || !within.length) return;
      if (best(within) > best(before)) n++;
    });
    return n;
  };
  const prsNow = newPrCount(thisStart, thisEnd);

  // A signed figure: the sign is the colour, a true minus (−), in an ltr group.
  const signed = (d) => (d > 0 ? '+' : '−') + formatDelta(Math.abs(d));
  const roDelta = (a, b) => {
    if (!hasLast || a === b) return '';
    return `<span class="num prg-ro-d ${a > b ? 'is-up' : 'is-down'}" dir="ltr">${signed(a - b)}</span>`;
  };
  // One delta, and only for a change: an equal week prints nothing (the
  // approved grafts), as the readouts below already do.
  let figDelta = '';
  const figD = hasLast ? adherence - cap(daysOf(lw)) : 0;
  if (figD) figDelta = `<span class="trk-delta prg-delta"><span class="num prg-dsign ${figD > 0 ? 'is-up' : 'is-down'}" dir="ltr">${signed(figD)}</span> ${t('prg_vs_last')}</span>`;
  // The figure and its unit. After a fraction the unit is the plural, which
  // agrees with no single number («2/4 أيام», «2/2 أيام»); standing alone
  // (no plan) the count takes its own form, and one and two are words in
  // Arabic with no figure before them (B6: «يومان», never «2 يومين»).
  const figText = weekPlanned ? fmtNum(adherence) : streakFigure(adherence);
  const daysUnit = weekPlanned ? t('prg_days_n') : prgDaysUnit(adherence);

  // ---- THE TRACK: seven wells, in the app's week order -------------------------
  // Each well's state is ASKED of workoutForDate and the sessions, never of
  // trainingDays.includes (wrong on a pulled-forward day): TRAINED an ember
  // plate as tall as its sets ÷ (the week's max × 1.25), so one huge day cannot
  // flatten the rest; TODAY an accent ring; PLANNED a hairline; MISSED an empty
  // floor, never red; REST a bare recess. Without a plan only sessions draw.
  const setsByDay = {};
  wk.forEach((s) => { setsByDay[s.date] = (setsByDay[s.date] || 0) + (s.sets || []).length; });
  const maxSets = Math.max(0, ...Object.values(setsByDay));
  const cols = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(thisStart); d.setDate(d.getDate() + i); d.setHours(12, 0, 0, 0);
    const iso = isoOf(d);
    const w = hasPlan ? DB.plan.workoutForDate(d) : null;
    const trained = setsByDay[iso] !== undefined;
    const isToday = iso === todayIso;
    const state = trained ? 'trained' : !w ? 'rest' : isToday ? 'today' : iso > todayIso ? 'planned' : 'missed';
    cols.push({ iso, dow: d.getDay(), w, sets: setsByDay[iso] || 0, state, isToday });
  }
  // The days still needed to meet the week, in their count form; «week
  // complete» in the accent once it is met. No plan, no line. The need is
  // printed only while the calendar still allows it: a session on ANY day
  // counts, so what is left is today (untrained) and every day after it this
  // week. On a Saturday with two still needed there is one day, and the line
  // stays silent rather than promise «2 days left» (the wells show the misses).
  let leftLine = '';
  if (weekPlanned) {
    const left = weekPlanned - adherence;
    const daysLeft = cols.filter((c) => c.iso >= todayIso && c.state !== 'trained').length;
    if (left <= 0) leftLine = `<span class="trk-delta prg-left is-met">${t('prg_week_met')}</span>`;
    else if (left <= daysLeft) leftLine = `<span class="trk-delta prg-left">${escapeHtml(prgCount(left, 'prg_left_1', 'prg_left_2', 'prg_left_n', 'prg_left_many'))}</span>`;
  }
  const stateWord = { trained: t('prg_lg_trained'), today: t('today'), planned: t('prg_lg_planned'), missed: t('prg_lg_missed') };
  // THE REP MOMENT: today's well turned trained since the last paint (a
  // workout just finished). Only that well animates; the figure crossfades.
  const todayCol = cols.find((c) => c.isToday);
  const todayTrained = !!todayCol && todayCol.state === 'trained';
  const rep = !reduced && !!__prgPaint && __prgPaint.iso === todayIso && !__prgPaint.trained && todayTrained;
  const wasFig = rep ? __prgPaint.adherence : null;
  const wasText = wasFig === null ? '' : weekPlanned ? fmtNum(wasFig) : streakFigure(wasFig);
  __prgPaint = { iso: todayIso, trained: todayTrained, adherence };

  const WELL_H = 72;   // styles.css .prg-well — the count shows once its plate is 20px tall
  const wellsHtml = cols.map((c, k) => {
    let plate = '';
    if (c.state === 'trained') {
      const pct = Math.max(8, maxSets ? Math.round(c.sets / (maxSets * 1.25) * 1000) / 10 : 8);
      plate = `<span class="prg-plate" style="--v:${pct}%;--k:${k}">${c.sets && pct * WELL_H / 100 >= 20 ? `<span class="prg-plate-n num">${fmtNum(c.sets)}</span>` : ''}</span>`;
    }
    const inner = `<span class="prg-well">${plate}</span><span class="prg-dlab${c.isToday ? ' is-today' : ''}">${escapeHtml(dayName(c.dow))}</span>`;
    // «Rest» only where a plan says so: with no plan nothing is planned, and
    // an empty day is just a day.
    if (c.state === 'rest') return `<span class="prg-col is-rest">${inner}${hasPlan ? `<span class="sr-only"> — ${t('rest_day')}</span>` : ''}</span>`;
    const aria = [`${dayName(c.dow, true)} ${formatDateShort(c.iso)}`, c.w ? slotName(c.w) : '', stateWord[c.state] + (c.sets ? t('list_sep') + prgCount(c.sets, 'prg_sets_1', 'prg_sets_2', 'prg_sets_n', 'prg_sets_many') : '')].filter(Boolean).join(' — ');
    return `<button type="button" class="prg-col is-${c.state}${rep && c.isToday ? ' is-rep' : ''}" data-day-iso="${c.iso}" aria-label="${escapeHtml(aria)}">${inner}</button>`;
  }).join('');
  // The legend names only what is drawn: «missed» appears with a missed well,
  // and the note on the figure inside a plate («the number is sets») with a
  // plate tall enough to hold one. The note is last, and where the line has
  // no room for it the legend's one-line box hides it (styles.css); the
  // track's own label still says what the height means.
  const legendHtml = ['trained', 'today', 'planned', 'missed']
    .filter((s) => cols.some((c) => c.state === s))
    .map((s) => `<span class="prg-lg"><span class="prg-sw is-${s}"></span>${escapeHtml(stateWord[s])}</span>`).join('')
    + (wellsHtml.includes('prg-plate-n') ? `<span class="prg-lg prg-lg-num">${escapeHtml(t('prg_wells_num'))}</span>` : '');

  const weekEnd = new Date(thisEnd); weekEnd.setDate(weekEnd.getDate() - 1);
  const weekHtml = `
    <div class="card trk-hero prg-card prg-week${rep ? ' is-rep' : ''}">
      <div class="trk-cap">
        <span class="trk-cap-lab">${t('this_week_label')}</span>
        <span class="trk-range" dir="auto">${escapeHtml(formatDateShort(isoOf(thisStart)))} – ${escapeHtml(formatDateShort(isoOf(weekEnd)))}</span>
      </div>
      <div class="trk-fig">
        <span class="trk-val">${figText ? `<span class="prg-frac" dir="ltr"><span class="num trk-num">${figText}</span>${wasText && wasFig !== adherence ? `<span class="num trk-num prg-num-was" aria-hidden="true">${wasText}</span>` : ''}${weekPlanned ? `<span class="num prg-of">/${fmtNum(weekPlanned)}</span>` : ''}</span>` : ''}<span class="trk-unit${figText ? '' : ' is-word'}">${escapeHtml(daysUnit)}</span></span>
        ${figDelta || leftLine ? `<span class="trk-deltas">${figDelta}${leftLine}</span>` : ''}
      </div>
      <div class="prg-track" role="group" aria-label="${escapeHtml(t('this_week_label') + ' — ' + t('prg_wells_hint'))}">${wellsHtml}</div>
      ${legendHtml ? `<div class="prg-legend" aria-hidden="true">${legendHtml}</div>` : ''}
      <div class="trk-readouts">
        <span class="trk-ro"><span class="trk-ro-lab">${t('sets')}</span><span class="num trk-ro-val">${fmtNum(setsOf(wk))}</span>${roDelta(setsOf(wk), setsOf(lw))}</span>
        <span class="trk-ro"><span class="trk-ro-lab">${t('program_new_prs')}</span><span class="num trk-ro-val">${fmtNum(prsNow)}</span>${roDelta(prsNow, newPrCount(lastStart, lastEnd))}</span>
      </div>
    </div>`;

  // ---- THE ROTATION -----------------------------------------------------------
  // The ribbon is a DISPLAY strip: list items, no control inside and no border
  // (a border means interactive), so neither a finger nor a keyboard can land
  // on it. Past five slots the segments carry numbers only and the current
  // slot's name is one line under the ribbon; every name stays for a reader.
  const compact = cycle.length >= 6;
  const ribbonHtml = cycle.map((slot, i) => `
        <li class="prg-seg${i === currentIdx ? ' is-current' : ''}"${i === currentIdx ? ' aria-current="step"' : ''}><span class="prg-seg-n num">${fmtNum(i + 1)}</span><span class="sr-only"> — </span><span class="prg-seg-name${compact ? ' sr-only' : ''}" dir="auto">${escapeHtml(slotName(slot))}</span></li>`).join('');
  const movedHtml = (leaving) => `
      <div class="prg-moved${leaving ? ' is-leaving' : ''}"${leaving ? ' inert aria-hidden="true"' : ''}>
        <div class="prg-moved-in">
          <span class="prg-moved-icon" aria-hidden="true">${icon('refresh', 18)}</span>
          <span class="prg-moved-text">${t('program_moved')}</span>
          <button class="btn btn-ghost prg-btn-s"${leaving ? '' : ' id="program-undo-extra"'} type="button">${t('rest_undo')}</button>
        </div>
      </div>`;
  const tilesHtml = nextDays.map(({ iso, dow, w, isToday }) => `
        <button type="button" class="prg-tile${isToday ? ' is-today' : ''}" data-day-iso="${iso}" aria-label="${escapeHtml(`${isToday ? t('today') + ' — ' : ''}${dayName(dow, true)} — ${fmtNum(cycle.indexOf(w) + 1)} ${slotName(w)}`)}">
          <span class="prg-tile-day">${isToday ? t('today') : escapeHtml(dayName(dow))}</span>
          <span class="prg-tile-n num">${fmtNum(cycle.indexOf(w) + 1)}</span>
          <span class="prg-tile-name" dir="auto">${escapeHtml(slotName(w))}</span>
        </button>`).join('');

  // The cardio lane. One row per scheduled item, the duration as a clock
  // reading (H:MM, the owner's rule) and spoken in words; weekOrder() so the
  // days read in the app's week, '·' because an arrow points the wrong way in
  // RTL. The whole row is the door to its sheet (which holds delete).
  const cardioRowsHtml = DB.cardioPlan.list().map((r) => {
    const tm = resolveCardioType(r.type);
    const dayList = weekOrder().filter((d) => r.days.indexOf(d) !== -1).map((d) => dayName(d, true)).join(' · ');
    return `
          <button type="button" class="data-row fig-row" data-cardio-sched-edit="${escapeHtml(r.id)}" aria-label="${escapeHtml(`${spokenMinutes(Number(r.duration) || 0)} — ${tm.label} — ${dayList}`)}">
            <div class="fig-row-main">
              ${figRowFig(formatDuration(r.duration))}
              <div class="fig-row-text">
                <div class="fig-row-title">${escapeHtml(tm.label)}</div>
                <div class="fig-row-sub">${escapeHtml(dayList)}</div>
              </div>
              <div class="data-icon ${tm.cls} fig-row-tile" aria-hidden="true">${icon(tm.iconName, 18)}</div>
            </div>
          </button>`;
  }).join('');

  const planHtml = `
    <div class="card prg-card prg-plan">
      ${hasPlan ? `
      <div class="prg-head">
        <span class="trk-cap-lab">${t('prg_cycle')}</span>
        <button type="button" class="btn btn-ghost prg-btn-s prg-edit" data-goto="planner">${icon('edit', 16)}<span>${t('edit_cycle')}</span></button>
      </div>
      <ol class="prg-ribbon${compact ? ' is-compact' : ''}" aria-label="${escapeHtml(t('prg_cycle'))}">${ribbonHtml}</ol>
      ${DB.plan.isExtra(todayISO()) ? movedHtml(false) : ''}
      ${compact && currentIdx >= 0 ? `<div class="prg-seg-cur" aria-hidden="true"><span dir="auto">${escapeHtml(slotName(cycle[currentIdx]))}</span></div>` : ''}
      ${nextDays.length ? `
      <div class="prg-cap prg-cap-next"><span class="trk-cap-lab">${t('prg_next')}</span></div>
      <div class="prg-tiles${nextDays.length > 5 ? ' is-scroll' : ''}">${tilesHtml}</div>` : ''}
      ` : `
      <div class="prg-noplan">
        <span class="prg-noplan-icon" aria-hidden="true">${icon('calendar', 40)}</span>
        <div class="prg-noplan-title">${t('program_no_plan_title')}</div>
        <button type="button" class="btn btn-primary prg-noplan-btn" data-goto="planner">${icon('plus', 20)} ${t('program_build')}</button>
      </div>`}
      <!-- OUTSIDE the plan ternary on purpose: cardio can be scheduled by
           someone who has never built a lifting rotation. -->
      <div class="prg-lane">
        <div class="prg-cap"><span class="trk-cap-lab">${t('prg_cardio')}</span></div>
        <div class="prg-lane-list" id="cardio-sched-list">
          ${cardioRowsHtml}
          <button type="button" class="btn btn-ghost prg-btn-s prg-add" data-cardio-sched-add>${icon('plus', 16)}<span>${escapeHtml(t('cardio_sched_add'))}</span></button>
        </div>
      </div>
    </div>`;

  // ---- THE BODY -----------------------------------------------------------------
  // Muscle volume, last 7 days: sessions per category (Other is counted in the
  // total, as before, but has no well). The fill is count ÷ max(8, the top
  // count) at the heat level's strength; a zero is an empty well, so a
  // neglected muscle reads as a hole.
  // «آخر ٧ أيام» is today and the six days before it: seven calendar days.
  const sevenDaysAgo = new Date(now); sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6); sevenDaysAgo.setHours(0, 0, 0, 0);
  const exIdToCat = Object.fromEntries(DB.exercises.list().map((e) => [e.id, e.category]));
  const catCounts = Object.fromEntries(EXERCISE_CATEGORIES.map((c) => [c, 0]));
  // v428: the day each muscle was LAST trained — the whole history, not the
  // window — is what its readiness word reads (muscleReadiness). ISO days
  // compare as strings.
  const lastByCat = {};
  allSessions.forEach((s) => {
    const cat = exIdToCat[s.exerciseId];
    if (!cat || catCounts[cat] === undefined) return;
    if (s.date && (!lastByCat[cat] || s.date > lastByCat[cat])) lastByCat[cat] = s.date;
    if (new Date(s.date + 'T00:00:00') >= sevenDaysAgo) catCounts[cat] += 1;
  });
  const heatTotal = EXERCISE_CATEGORIES.reduce((sum, c) => sum + (catCounts[c] || 0), 0);
  const wellCats = EXERCISE_CATEGORIES.filter((c) => c !== 'Other');
  const topCount = Math.max(8, ...wellCats.map((c) => catCounts[c] || 0));
  const musclesHtml = wellCats.map((cat, k) => {
    const count = catCounts[cat] || 0;
    const lvl = count >= 8 ? 4 : count >= 5 ? 3 : count >= 3 ? 2 : count >= 1 ? 1 : 0;
    const pct = Math.round(count / topCount * 1000) / 10;
    // The state answers «when» (the count and the fill answer «how much»):
    // one word under the name, in the mute token, the accent for the one
    // actionable state. No line at all for a muscle never trained.
    const state = muscleReadiness(lastByCat[cat] || null, now);
    const word = muscleReadinessWord(state);
    return `
          <button type="button" class="prg-mw" data-muscle="${escapeHtml(cat)}" aria-label="${escapeHtml(`${categoryLabel(cat)} — ${count ? prgCount(count, 'prg_sess_1', 'prg_sess_2', 'prg_sess_n', 'prg_sess_many') : t('prg_sess_0')}${word ? ` — ${word}` : ''}`)}">
            <span class="prg-mw-n num${count ? '' : ' is-zero'}">${fmtNum(count)}</span>
            <span class="prg-mw-well">${count ? `<span class="prg-mw-fill lvl-${lvl}" style="--v:${pct}%;--k:${k}"></span>` : ''}</span>
            <span class="prg-mw-name">${escapeHtml(categoryLabel(cat))}</span>
            ${word ? `<span class="prg-mw-state${state === 'fresh' ? ' is-fresh' : ''}">${escapeHtml(word)}</span>` : ''}
          </button>`;
  }).join('');

  // Top records (the full PR screen's filter): one grouping pass, the three
  // best by estimated 1RM. Each column opens its exercise.
  const prIndex = DB.sessions.statsByExercise();
  const prRows = DB.exercises.list()
    .map((ex) => {
      if (!ex) return null;
      const snap = prIndex[ex.id];
      if (!snap || snap.sessionCount === 0 || snap.maxWeight === 0) return null;
      return { ex, snap };
    })
    .filter(Boolean)
    .sort((a, b) => b.snap.bestORM - a.snap.bestORM)
    .slice(0, 3);
  const unit = unitLabel();
  const latinUnit = !/[؀-ۿ]/.test(unit);
  const recsHtml = prRows.map(({ ex, snap }) => {
    const w = fmtWeight(snap.maxWeight), orm = fmtWeight(Math.round(snap.bestORM));
    return `
          <button type="button" class="prg-rec" data-exercise-id="${escapeHtml(ex.id)}" aria-label="${escapeHtml(`${exDisplayName(ex)} — ${t('pr_max_weight')} ${w} ${unit} — ${t('pr_est_orm')} ${orm} ${unit}`)}">
            <span class="prg-rec-name" dir="auto">${escapeHtml(exDisplayName(ex))}</span>
            <span class="prg-rec-w"${latinUnit ? ' dir="ltr"' : ''}><span class="num">${w}</span><span class="prg-rec-u">${escapeHtml(unit)}</span></span>
            <span class="num prg-rec-orm" dir="ltr">${escapeHtml(t('prg_orm').replace('{n}', orm))}</span>
          </button>`;
  }).join('');

  const bodyHtml = heatTotal > 0 || prRows.length ? `
    <div class="card prg-card prg-body">
      ${heatTotal > 0 ? `
      <div class="prg-cap"><span class="trk-cap-lab">${t('prg_muscles')}</span><span class="prg-hint">${t('prg_muscles_hint')}</span></div>
      <div class="prg-muscles">${musclesHtml}</div>` : ''}
      ${prRows.length ? `
      <div class="prg-rec-head">
        <span class="trk-cap-lab">${t('prg_records')}</span>
        <button type="button" class="link-btn prg-all" data-goto="personal-records">${t('prg_all_records')} <span class="icon-mirror">${icon('chevronRight', 16)}</span></button>
      </div>
      <div class="prg-recs">${recsHtml}</div>` : ''}
    </div>` : '';

  el.innerHTML = `
    <!-- NOT a magnifier: this navigates to the exercise BROWSER
         (bindVaultAction -> navigate('exercises')), and vaultBar already draws
         the global search beside it. -->
    ${vaultBar({ action: icon('dumbbell', 19), actionLabel: t('train') })}

    <div class="page-header">
      <h1 class="page-title">${t('program_title')}</h1>
    </div>
    ${weekHtml}
    ${planHtml}
    ${bodyHtml}
  `;

  // Top-bar action → the exercise browser (its own screen since v198).
  bindVaultAction(() => navigate('exercises'), el);

  // One delegated listener per plate (the plates are new on every render;
  // the view element is not, so nothing is bound to it). No data-goto on these
  // elements, so the global handler cannot fire a second navigate().
  const openDay = (e) => {
    const b = e.target.closest('[data-day-iso]');
    if (b) navigate('session-day', { date: b.dataset.dayIso });
  };
  $('.prg-week', el).addEventListener('click', openDay);
  $('.prg-tiles', el)?.addEventListener('click', openDay);
  $('#cardio-sched-list', el).addEventListener('click', (e) => {
    if (e.target.closest('[data-cardio-sched-add]')) { openCardioScheduleModal(null); return; }
    const edit = e.target.closest('[data-cardio-sched-edit]');
    if (edit) openCardioScheduleModal(edit.dataset.cardioSchedEdit);
  });
  el.querySelectorAll('[data-muscle]').forEach((b) =>
    b.addEventListener('click', () => navigate('muscle-sessions', { muscleCat: b.dataset.muscle })));
  $('.prg-recs', el)?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-exercise-id]');
    if (b) navigate('exercise-detail', { exerciseId: b.dataset.exerciseId });
  });

  // Undo a pulled-forward day. The rotation slides back with it, and exactly,
  // because the position is DERIVED from the date lists — removing the entry
  // restores the previous schedule byte for byte. What moves is the DATES:
  // today's pulled-forward workout is the one the next training day carried,
  // so after undo that day carries it again. The current slot therefore stays
  // where it is, and so does the sequence of workouts on the tiles; only the
  // day each tile falls on changes. The repaint plays exactly that: the tiles'
  // day labels shift back a tile (260ms), the ribbon's tick and the tiles'
  // numbers and names stay still, then the line collapses (200ms); the toast
  // follows in its usual place. Under reduced motion the repaint is the whole
  // of it.
  $('#program-undo-extra', el)?.addEventListener('click', () => {
    DB.plan.setExtra(new Date(), false);
    renderView('workouts');
    showToast(t('anyway_undone'));
    $('.prg-edit', el)?.focus({ preventScroll: true });
    if (reduced) return;
    const ribbon = $('.prg-ribbon', el), tiles = $('.prg-tiles', el);
    if (!ribbon) return;
    ribbon.insertAdjacentHTML('afterend', movedHtml(true));
    if (tiles) {
      const first = tiles.firstElementChild;
      tiles.style.setProperty('--prg-step', first ? (first.getBoundingClientRect().width + 6) + 'px' : '0px');
      tiles.classList.add('is-unshift');
    }
    const leaving = $('.prg-moved.is-leaving', el);
    setTimeout(() => {
      leaving?.remove();
      if (tiles) { tiles.classList.remove('is-unshift'); tiles.style.removeProperty('--prg-step'); }
    }, 520);
  });
}

// ==========================================================================
// EXERCISES — the browser. Every exercise (built-in + custom), searchable and
// category-filterable; tap any → its history / PRs / progress / logging. Custom
// management lives one tap away.
//
// Was the body of the Train tab (view id 'workouts'); moved to its own screen so
// that tab could become the program centre. It reuses the router + <section> slot
// of the old `library` view, which was 196 lines of unreachable duplicate of this
// same grid — nothing in the app ever navigated to it.
// ==========================================================================
function renderExercises(el) {
  const query = viewContext.workoutQuery || '';
  const filter = viewContext.workoutFilter || 'All';
  const searchOpen = !!viewContext.workoutSearchOpen;

  const filterPills = ['All', ...EXERCISE_CATEGORIES]
    .map((f) => `<button class="filter-pill ${f === filter ? 'active' : ''}" role="radio" aria-checked="${f === filter}" data-filter="${f}">${escapeHtml(categoryLabel(f))}</button>`)
    .join('');

  el.innerHTML = `
    <div class="detail-top">
      <button class="back-btn" data-back aria-label="${escapeHtml(t('back'))}">${icon('back', 20)}</button>
      <div class="detail-top-title">${t('train')}</div>
    </div>

    <div class="page-header">
      <h1 class="page-title">${t('train')}</h1>
    </div>

    <div class="exq-toolbar">
      ${searchOpen ? `
        <div class="search-wrap" style="flex:1">
          ${icon('search', 20)}
          <input type="search" id="workout-search" placeholder="${t('search_exercises')}" aria-label="${escapeHtml(t('search_exercises'))}" value="${escapeHtml(query)}">
        </div>
        <button class="icon-square" id="workout-search-close" aria-label="${escapeHtml(t('cancel'))}">${icon('close', 20)}</button>
      ` : `
        <button class="btn btn-ghost" data-goto="custom-exercises" style="flex:1">${t('my_exercises_short')}</button>
        <button class="icon-square" id="workout-search-open" aria-label="${escapeHtml(t('search_exercises'))}">${icon('search', 20)}</button>
      `}
    </div>

    <div class="filter-bar" role="radiogroup" aria-label="${escapeHtml(t('category'))}">${filterPills}</div>

    <div id="workout-grid"></div>
  `;

  // Rebuild ONLY the card grid (search/filter changes) — not the whole view.
  // Computed ONCE per render, not on every filter tap and every debounced
  // keystroke: list() copies and locale-sorts the whole catalog, and
  // statsByExercise() walks every session. Every data change re-renders this
  // view (renderView), so a per-render cache cannot go stale.
  const gridExercises = DB.exercises.list();
  const gridStats = DB.sessions.statsByExercise();
  function updateWorkoutGrid() {
    const grid = $('#workout-grid', el);
    if (!grid) return;
    const q = (viewContext.workoutQuery || '').toLowerCase();
    const f = viewContext.workoutFilter || 'All';
    let filtered = gridExercises;
    if (f !== 'All') filtered = filtered.filter((e) => e.category === f);
    if (q) filtered = filtered.filter((e) => exMatchesQuery(e, q));

    // Keep cards as an ARRAY so the "add" card can be spliced after the first
    // card without string-searching for '</button>' (which would break the day
    // a card gains a nested control).
    const cards = filtered.map((ex, i) =>
      bentoCardHtml(ex, i, { stats: gridStats[ex.id] || DB.sessions.emptyStats() }));

    const addCard = `
      <button class="bento-card bento-add" id="add-exercise-btn">
        ${icon('plus', 22)}
        <div>
          <div class="bento-add-title">${t('new_exercise')}</div>
          <div class="bento-add-sub">${t('add_custom')}</div>
        </div>
      </button>
    `;

    if (filtered.length === 0) {
      grid.innerHTML = emptyState({ iconName: 'search', title: t('no_matches') });
    } else {
      cards.splice(1, 0, addCard); // after the first (wide) card
      grid.innerHTML = `<div class="bento-grid">${cards.join('')}</div>`;
      hydrateCardImages(grid);
    }
  }
  updateWorkoutGrid();

  // Compact square search: tap the magnifier to expand the search field, X to collapse.
  $('#workout-search-open', el)?.addEventListener('click', () => {
    viewContext.workoutSearchOpen = true;
    renderView('exercises');
    setTimeout(() => $('#workout-search')?.focus(), 30);
  });
  $('#workout-search-close', el)?.addEventListener('click', () => {
    viewContext.workoutSearchOpen = false;
    viewContext.workoutQuery = '';
    renderView('exercises');
  });

  // Debounced search → grid-only update (was a full view re-render per keystroke)
  const updateWorkoutSearch = debounce(updateWorkoutGrid, 150);
  $('#workout-search', el)?.addEventListener('input', (e) => {
    viewContext.workoutQuery = e.target.value;
    updateWorkoutSearch();
  });

  el.querySelectorAll('[data-filter]').forEach((btn) =>
    btn.addEventListener('click', () => {
      viewContext.workoutFilter = btn.dataset.filter;
      el.querySelectorAll('[data-filter]').forEach((b) => setChosen(b, b === btn));
      updateWorkoutGrid();
    })
  );

  // ONE delegated listener for the grid (cards + add button + empty-state CTAs),
  // attached once — no re-binding per keystroke.
  $('#workout-grid', el).addEventListener('click', (e) => {
    if (e.target.closest('#add-exercise-btn')) { openNewExerciseModal(); return; }
    const card = e.target.closest('[data-exercise]');
    if (card) navigate('exercise-detail', { exerciseId: card.dataset.exercise });
  });
}

// Small chooser shown by the session-day "Add exercise" button: pick from the
// library, or create a new custom exercise and drop it straight into this day.
// ===========================================================================
// THE LAST SEVEN DAYS — one rail, seven discs, today on the trailing edge.
//
// Seven days BACK rather than the calendar week: a Monday-anchored week shows
// one day of history on a Monday, which is exactly when someone is most likely
// to be looking back. This window always holds a full week of past.
//
// Each disc carries up to three dots — trained, ate, cardio — because a bare
// date says nothing about whether the day is worth opening. They are computed
// from the same records renderDay reads, so the rail can never promise a day
// that turns out empty.
//
// Shared by Home and by the day view itself, so moving day to day never
// requires going back first. `activeIso` marks the day being viewed; on Home
// nothing is active, because Home is not "a day", it is today's dashboard.
// ===========================================================================
// `variant` = 'compact' shrinks it for use INSIDE a sheet, where it is evidence
// rather than navigation. Same function, same data, same dots — the handoff is
// explicit that no second seven-day strip may exist in this project.
// `sessions`/`cardio` are optional for the same reason as computeStreak: both
// only become a Set of dates, so order does not matter and a caller holding the
// arrays should not pay for a second copy+sort.
function weekStrip(activeIso = null, variant = '', sessions, cardio) {
  const sessionDates = new Set((sessions || DB.sessions.listAll()).map((s) => s.date));
  const cardioDates = new Set((cardio || DB.cardio.list()).map((c) => c.date));
  const chips = [];
  for (let back = 6; back >= 0; back--) {
    const iso = addDaysISO(todayISO(), -back);
    const dd = new Date(iso + 'T12:00:00');
    const trained = sessionDates.has(iso);
    const ate = (DB.foodLogs.listForDate(iso) || []).length > 0;
    const didCardio = cardioDates.has(iso);
    // The rotation is CONTINUOUS and its position is derived, so a day that was
    // pulled forward or declined changes what every later day carries — and
    // until now nothing anywhere said so. The disc's border carries plan state;
    // the dots below carry what actually happened. Two questions, two signals.
    const moved = DB.plan.isExtra(iso);
    const skipped = !moved && DB.plan.isRest(iso);
    const cls = [
      back === 0 ? 'is-today' : '',
      activeIso === iso ? 'is-active' : '',
      moved ? 'is-moved' : '',
      skipped ? 'is-skipped' : '',
    ].filter(Boolean).join(' ');
    // The state goes in the LABEL too, not only in a colour — the border is the
    // whole signal here, and a border is invisible to a screen reader.
    const stateLabel = moved ? ' · ' + t('day_moved_in') : skipped ? ' · ' + t('day_rest_taken') : '';
    // ⚠️ THE COMPACT RAIL IS pointer-events: none, WHICH DOES NOT STOP ENTER.
    // styles.css says in its own words that the strip "is not interactive
    // there", and it is not - to a finger. A keyboard reached every one of the
    // seven and could fire the [data-day] handler from a sheet that has no day
    // to open. disabled is the whole answer: out of the tab order, and the
    // click never dispatches whatever raised it.
    chips.push(`
      <button class="wk-chip${cls ? ' ' + cls : ''}" data-day="${iso}"${variant === 'compact' ? ' disabled' : ''}
              ${activeIso === iso ? 'aria-current="date"' : ''}
              aria-label="${escapeHtml(formatDate(iso) + stateLabel)}">
        <span class="wk-dow">${escapeHtml(dayName(dd.getDay(), false))}</span>
        <span class="wk-disc">
          <span class="wk-num num">${fmtNum(dd.getDate())}</span>
        </span>
        <span class="wk-dots">
          ${trained ? '<i class="wk-dot train"></i>' : ''}
          ${ate ? '<i class="wk-dot eat"></i>' : ''}
          ${didCardio ? '<i class="wk-dot cardio"></i>' : ''}
        </span>
      </button>`);
  }
  return `<div class="wk-rail${variant === 'compact' ? ' wk-compact' : ''}" role="group"
    aria-label="${escapeHtml(t('last_7_days'))}">${chips.join('')}</div>`;
}

// ===========================================================================
// ONE DAY, EVERYTHING.
//
// Every other screen slices the data by TOPIC — food here, workouts there,
// weight somewhere else — which answers "how is my protein doing" but never
// "what did I actually do on Tuesday". This view is the other axis: one date,
// every kind of record, in the order a person recalls a day.
//
// It is READ-ONLY on purpose. Each section links to the screen that owns that
// data rather than editing in place, so there is still exactly one write path
// per kind of record and this screen can never disagree with them.
// ===========================================================================
function renderDay(el) {
  const iso = viewContext.date || todayISO();   // every dated screen arrives on ctx.date (contract 67)
  const d = new Date(iso + 'T12:00:00');   // noon: date-only maths, DST-safe
  const isToday = iso === todayISO();

  const sessions = DB.sessions.listAll().filter((s) => s.date === iso);
  const cardio = DB.cardio.list().filter((c) => c.date === iso);
  const foods = DB.foodLogs.listForDate(iso);
  const totals = DB.foodLogs.totalsForDate(iso);
  const targets = DB.nutrition.get().targets;
  const bw = DB.bodyweight.list().find((b) => b.date === iso);
  const water = DB.water.get(iso);
  // The day's sleep is EVERY entry dated to it — the night and any nap — which
  // is how Home's stat cell counts it; find() showed the first alone, so a day
  // with a nap disagreed with Home about itself.
  const sleeps = DB.sleep.list().filter((s) => s.date === iso);
  const sleepMin = sleeps.reduce((n, s) => n + (Number(s.durationMinutes) || 0), 0);
  const sups = DB.supplements.list().filter((s) => DB.supplements.isTaken(s.id, iso));
  const plan = DB.plan.workoutForDate(d);
  const wasRest = DB.plan.isRest(d);
  // A planned day that passed without a session (v418), past days only.
  // DB.skips.has() already yields to a declared rest, so the two never show together.
  const wasSkipped = !!plan && iso < todayISO() && DB.skips.has(iso);

  const byId = Object.fromEntries(DB.exercises.list().map((e) => [e.id, e]));
  const totalSets = sessions.reduce((n, s) => n + s.sets.length, 0);
  const volume = sessions.reduce((n, s) =>
    n + s.sets.reduce((v, x) => v + (Number(x.reps) || 0) * (Number(x.weight) || 0), 0), 0);
  const isMinimum = sessions.length > 0 && sessions.every((s) => s.kind === 'minimum');

  const nothing = !sessions.length && !cardio.length && !foods.length && !bw && !water && !sleeps.length && !sups.length;

  const section = (title, body, goto) => `
    <div class="day-section">
      <div class="day-section-head">
        <span class="day-section-title">${title}</span>
        ${goto ? `<button class="link-btn" data-goto="${goto}">${t('open')} <span class="icon-mirror">${icon('chevronRight', 16)}</span></button>` : ''}
      </div>
      ${body}
    </div>`;

  const stat = (label, value, unit) => `
    <div class="day-stat">
      <div class="day-stat-value num">${value}${unit ? `<span class="day-stat-unit">${unit}</span>` : ''}</div>
      <div class="day-stat-label">${label}</div>
    </div>`;

  el.innerHTML = `
    <div class="detail-top show-title">
      <button class="back-btn" data-back aria-label="${escapeHtml(t('back'))}">${icon('back', 20)}</button>
      <div class="detail-top-title">${escapeHtml(dayName(d.getDay(), true))}</div>
    </div>

    ${weekStrip(iso)}

    <div class="day-body ${viewContext.dayAnim || ''}">
    <div class="page-header">
      <div class="page-eyebrow">${isToday ? t('today') : escapeHtml(dayName(d.getDay(), true))}</div>
      <h1 class="page-title">${escapeHtml(formatDate(iso))}</h1>
      <p class="page-subtitle">${
        wasRest ? t('rest_today_title')
        : plan ? escapeHtml(planDayName(plan.name) || t('start_workout'))
        : t('rest_day')}</p>
    </div>

    ${wasSkipped ? `
      <div class="day-skipped">
        <span>${t('day_skipped')}</span>
        <button type="button" class="btn btn-ghost" data-skip-rest="${escapeHtml(iso)}" aria-describedby="day-skip-hint">${t('skip_card_rest')}</button>
      </div>
      <div class="skip-card-hint" id="day-skip-hint">${escapeHtml(t('skip_card_rest_hint').replace('{slot}', () => planDayName(plan.name) || t('workout_label')))}</div>` : ''}

    ${nothing ? `
      <div class="day-empty">
        ${icon('calendar', 28)}
        <div>${t('day_nothing')}</div>
      </div>` : ''}

    ${sessions.length ? section(
      `${t('workout_label')}${isMinimum ? ` · <span class="day-tag">${t('day_minimum')}</span>` : ''}`,
      `<div class="day-stats">
         ${stat(t('exercises'), fmtNum(sessions.length))}
         ${stat(t('sets'), fmtNum(totalSets))}
         ${stat(t('volume'), fmtNum(Math.round(kgToUnit(volume, unitLabel()))), ' ' + unitLabel())}
       </div>
       <div class="day-rows">
         ${sessions.map((s) => {
           const ex = byId[s.exerciseId];
           const best = s.sets.reduce((m, x) => Math.max(m, Number(x.weight) || 0), 0);
           return `
             <div class="day-row">
               <span class="day-row-name">${escapeHtml(ex ? exDisplayName(ex) : t('exercise'))}</span>
               <span class="day-row-meta num">${fmtNum(s.sets.length)}×${best ? ` ${fmtWeight(best)}${unitLabel()}` : ''}</span>
             </div>`;
         }).join('')}
       </div>`) : ''}

    ${cardio.length ? section(t('cardio'),
      `<div class="day-rows">
         ${cardio.map((c) => {
           // resolveCardioType names a built-in in the UI language; `label` is its English.
           return `
             <div class="day-row">
               <span class="day-row-name">${escapeHtml(resolveCardioType(c.type).label)}</span>
               <span class="day-row-meta num">${fmtNum(c.duration)} ${t('unit_min')}${c.calories ? ` · ${fmtNum(c.calories)} ${t('cal')}` : ''}</span>
             </div>`;
         }).join('')}
       </div>`, 'cardiolog') : ''}

    ${(foods.length || totals.calories) ? section(t('food'),
      `<div class="day-stats">
         ${stat(t('cal'), fmtNum(Math.round(totals.calories)), targets.calories ? ` / ${fmtNum(targets.calories)}` : '')}
         ${stat(t('protein_label'), fmtNum(Math.round(totals.protein)), 'g')}
         ${stat(t('carbs_label'), fmtNum(Math.round(totals.carbs)), 'g')}
         ${stat(t('fat_label'), fmtNum(Math.round(totals.fat)), 'g')}
       </div>
       <div class="day-rows">
         ${foods.slice(0, 8).map((f) => `
           <div class="day-row">
             <span class="day-row-name">${escapeHtml(f.name)}</span>
             <span class="day-row-meta num">${fmtNum(Math.round((f.calories || 0) * (f.servings || 1)))} ${t('cal')}</span>
           </div>`).join('')}
         ${foods.length > 8 ? `<div class="day-more">+${fmtNum(foods.length - 8)}</div>` : ''}
       </div>`, 'foodlog') : ''}

    ${(bw || water || sleeps.length || sups.length) ? section(t('day_body'),
      `<div class="day-stats">
         ${bw ? stat(t('day_weight'), fmtWeight(bw.kg), ' ' + unitLabel()) : ''}
         ${water ? stat(t('day_water'), fmtNum(water), ' ' + t('unit_ml')) : ''}
         ${sleeps.length ? stat(t('sleep'), formatDuration(sleepMin)) : ''}
         ${sups.length ? stat(t('supplements_title'), fmtNum(sups.length)) : ''}
       </div>`) : ''}
    </div>
  `;

  $('[data-skip-rest]', el)?.addEventListener('click', (e) => skipToRest(e.currentTarget.dataset.skipRest));

  // The rail is live here too, so you can walk the week without going back.
  // The animation is DIRECTION-AWARE: picking an earlier day slides the content
  // in from the past side, a later day from the future side, which is the only
  // thing that makes a transition read as movement along a timeline rather than
  // as a generic fade. It is set as a class on the next render and cleared after,
  // so a re-render for any other reason does not replay it.
  el.querySelector('.wk-rail')?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-day]');
    if (!chip || chip.dataset.day === iso) return;
    viewContext.dayAnim = chip.dataset.day > iso ? 'from-next' : 'from-prev';
    viewContext.date = chip.dataset.day;
    renderDay(el);
    // Clear so the class only ever describes THIS transition.
    viewContext.dayAnim = '';
  });

  el.querySelectorAll('[data-goto]').forEach((b) =>
    b.addEventListener('click', (e) => {
      // stopPropagation is load-bearing. There is a GLOBAL delegated
      // [data-goto] handler on document (see the router), so without this both
      // fire: this one navigates with the day's date context, and the global one
      // immediately navigates AGAIN with no context — wiping it. "Open" on a
      // past day therefore landed on today's food log instead of that day's.
      e.stopPropagation();
      const v = b.dataset.goto;
      // Hand the food and cardio logs this day, not today.
      navigate(v, v === 'foodlog' || v === 'cardiolog' ? { date: iso } : {});
    })
  );
}

// ===========================================================================
// REORDER THE DAY'S EXERCISES — its own sheet, not controls on every card.
//
// The first attempt put an up/down pair in each card's head, beside the delete
// button. It worked, but it charged EVERY card a permanent two-button tax for
// something the user does rarely, and it crowded a head that already carries a
// thumbnail, a name, a status pill and a delete. Reordering is a task, not a
// property of a row, so it gets a surface of its own: the cards go back to
// clean, and inside the sheet the arrows are the only thing on the line and can
// be large.
//
// Drag was considered and rejected twice over: HTML5 drag-and-drop does not
// fire on touch at all, and a pointer-events implementation inside a vertically
// scrolling list fights the scroll — the exact reason this list is not
// drag-sortable in the first place.
// ===========================================================================
function openReorderSheet(slotIdx, onDone) {
  const app = document.querySelector('.app');
  if (!app) return;
  document.getElementById('reorder-sheet-overlay')?.remove();

  const overlay = document.createElement('div');
  overlay.id = 'reorder-sheet-overlay';
  overlay.className = 'sheet-overlay';

  // Work on a LOCAL copy and write once on close: the user can shuffle freely
  // without every intermediate arrangement being saved and synced.
  let ids = ((DB.plan.get().cycle || [])[slotIdx]?.exerciseIds || []).slice();
  const opened = ids.slice();
  const byId = Object.fromEntries(DB.exercises.list().map((e) => [e.id, e]));

  const paint = () => {
    overlay.innerHTML = `
      <div class="add-sheet reorder-sheet" role="dialog" aria-modal="true" tabindex="-1"
           aria-label="${escapeHtml(t('reorder_exercises'))}">
        <div class="sheet-handle"></div>
        <div class="add-sheet-title">${t('reorder_exercises')}</div>
        <div class="reorder-list">
          ${ids.map((id, i) => {
            const ex = byId[id];
            return `
              <div class="reorder-row">
                <span class="reorder-num num">${fmtNum(i + 1)}</span>
                <span class="reorder-name">${escapeHtml(ex ? exDisplayName(ex) : id)}</span>
                <span class="reorder-arrows">
                  <button type="button" data-ro="${i}" data-dir="-1" ${i === 0 ? 'disabled' : ''}
                          aria-label="${escapeHtml(t('move_up'))}">${icon('arrowUp', 20)}</button>
                  <button type="button" data-ro="${i}" data-dir="1" ${i === ids.length - 1 ? 'disabled' : ''}
                          aria-label="${escapeHtml(t('move_down'))}">${icon('arrowDown', 20)}</button>
                </span>
              </div>`;
          }).join('')}
        </div>
        <button type="button" class="btn btn-primary btn-block" data-ro-done>${t('ro_done')}</button>
      </div>`;
  };
  paint();
  app.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add('open'));
  const release = holdSheetFocus(overlay);

  const close = () => {
    overlay.__closed = true;
    release();
    overlay.classList.remove('open');
    setTimeout(() => overlay.remove(), 260);
  };
  const commit = (opts) => {
    if (overlay.__closed) return;   // one write, however many exits race for it
    // The user's ORDER over the slot as it is NOW, and nothing at all when
    // nothing moved (reorderMerge). This comment used to promise that an
    // exercise deleted elsewhere is not resurrected, above code that wrote the
    // list the sheet opened with, verbatim — and saved on every close.
    const next = reorderMerge(ids, opened, (DB.plan.get().cycle || [])[slotIdx]?.exerciseIds);
    if (next) DB.plan.setSlotExercises(slotIdx, next);
    close();
    // A navigation is closing it: the screen onDone repaints is being left.
    if (!(opts && opts.leaving) && typeof onDone === 'function') onDone();
  };
  // Back, Escape and a navigation save it the way tapping away does.
  overlay.__close = commit;

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) { commit(); return; }          // tapping away saves
    if (e.target.closest('[data-ro-done]')) { commit(); return; }
    const b = e.target.closest('[data-ro]');
    if (!b) return;
    const from = Number(b.dataset.ro);
    const to = from + (Number(b.dataset.dir) || 0);
    if (to < 0 || to >= ids.length) return;
    ids.splice(to, 0, ids.splice(from, 1)[0]);
    paint();
    // The repaint destroyed the arrow that was pressed, and focus fell to
    // <body>, behind the sheet. It follows the row: the same arrow on the row's
    // new place while it can still move that way, else the sheet itself.
    const again = overlay.querySelector(`[data-ro="${to}"][data-dir="${b.dataset.dir}"]`);
    (again && !again.disabled ? again : overlay.querySelector('[role="dialog"]'))?.focus({ preventScroll: true });
  });
}

// Add an exercise to a rotation cycle SLOT (slotIdx). When onAdd is supplied,
// both choices feed a view-level selection instead and leave the plan alone.
function openAddExerciseChooser(slotIdx, onAdd) {
  openModal(`
    <div class="modal-header">
      <div><div class="modal-title">${t('add_exercise')}</div></div>
      <button class="icon-btn icon-btn-tile" data-close>${icon('close', 20)}</button>
    </div>
    <div style="display:flex;flex-direction:column;gap:10px;margin-top:4px">
      <button type="button" class="btn btn-ghost btn-block" id="ch-from-lib" style="justify-content:center;gap:8px;padding:16px;font-size:var(--fs-body)">${icon('dumbbell', 20)} ${t('add_from_library')}</button>
      <button type="button" class="btn btn-ghost btn-block" id="ch-new-ex" style="justify-content:center;gap:8px;padding:16px;font-size:var(--fs-body)">${icon('plus', 20)} ${t('new_exercise')}</button>
    </div>
  `);
  // Both replace this chooser via openModal — no explicit close needed.
  $('#ch-from-lib').addEventListener('click', () => openSlotEditorModal(slotIdx, onAdd));
  $('#ch-new-ex').addEventListener('click', () => {
    openNewExerciseModal(null, {
      onCreated: (ex) => {
        if (!ex || !ex.id) return;
        if (typeof onAdd === 'function') onAdd(ex.id);
        else if (slotIdx != null && slotIdx >= 0) DB.plan.addExerciseToSlot(slotIdx, ex.id);
      },
    });
  });
}

function openNewExerciseModal(exerciseId = null, opts = {}) {
  const existing = exerciseId ? DB.exercises.getById(exerciseId) : null;
  const categoryOptions = EXERCISE_CATEGORIES.map(
    (c) => `<option value="${c}" ${existing && existing.category === c ? 'selected' : ''}>${escapeHtml(categoryLabel(c))}</option>`
  ).join('');

  let pickedImage = existing ? (existing.customImage || null) : null;

  openModal(`
    <div class="modal-header">
      <div>
        <div class="modal-title">${existing ? t('edit_exercise') : t('new_exercise')}</div>
      </div>
      <button class="icon-btn icon-btn-tile" data-close>${icon('close', 20)}</button>
    </div>

    <div class="form-group">
      <label class="form-label">${t('name')}</label>
      <input type="text" id="ex-name" maxlength="100" placeholder="${t('ph_exercise_name')}" value="${existing ? escapeHtml(existing.name) : ''}"${existing ? '' : ' autofocus'}>
    </div>

    <div class="form-group">
      <label class="form-label">${t('category')}</label>
      <select id="ex-category">${categoryOptions}</select>
    </div>

    <div class="form-group">
      <label class="form-label">${t('image_optional')}</label>
      <div class="image-uploader">
        <div class="image-actions">
          <button type="button" class="btn btn-ghost" id="ex-image-camera">${icon('camera', 20)} ${t('take_photo')}</button>
          <button type="button" class="btn btn-ghost" id="ex-image-pick">${pickedImage ? t('change_image') : t('choose_image')}</button>
          ${pickedImage ? `<button type="button" class="btn btn-danger" id="ex-image-clear">${t('remove_image')}</button>` : ''}
        </div>
      </div>
      <div class="image-hint">${t('image_hint')}</div>
      <input type="file" id="ex-image-file" accept="image/*" hidden>
      <input type="file" id="ex-image-camera-file" accept="image/*" capture="environment" hidden>
    </div>

    <div class="form-actions">
      <button type="button" class="btn btn-ghost" data-close>${t('cancel')}</button>
      ${existing && existing.isCustom ? `<button type="button" class="btn btn-danger" id="delete-exercise-sheet-btn">${t('delete')}</button>` : ''}
      <button type="button" class="btn btn-primary" id="save-exercise-btn">${existing ? t('save') : t('save')}</button>
    </div>
  `);

  // Delete lives here since v395 («تماريني» rows carry no controls). From the
  // exercise's own page the page is gone after the delete, so that path leaves
  // it exactly as its own delete button does (navigate('workouts')); from the
  // list, the list repaints and focus lands on its add button.
  $('#delete-exercise-sheet-btn')?.addEventListener('click', () => {
    if (!existing || !existing.isCustom) return;
    confirmDialog({
      title: t('delete_exercise_q'),
      text: t('delete_exercise_text'),
      confirmLabel: t('delete'),
      onConfirm: () => {
        const onPage = currentView === 'exercise-detail';
        deleteCustomExercise(existing.id, () => { if (onPage) navigate('workouts'); });
        // navigate() hides any toast it finds, so the confirmation is raised
        // AFTER it (v296) — the page's own delete does exactly this.
        if (onPage) { showToast(t('exercise_deleted')); return; }
        renderView(currentView);
        showToast(t('exercise_deleted'));
        // The sheet is also reached from the post-create toast on other views,
        // so land on whichever add control the repainted view actually shows.
        const viewEl = document.querySelector(`.view[data-view="${currentView}"]`);
        const home = viewEl && viewEl.querySelector('#ce-add, #add-exercise-btn, #sd-add-ex');
        if (home) home.focus({ preventScroll: true });
      },
    });
  });

  // The uploader is buttons only (since v94): the picked photo changes the
  // labels, it is not previewed here. (This used to query a #ex-image-preview
  // that no template emitted, and paint into nothing.)
  function refreshPreview() {
    const pickBtn = $('#ex-image-pick');
    if (pickBtn) pickBtn.textContent = pickedImage ? t('change_image') : t('choose_image');
    let clearBtn = $('#ex-image-clear');
    if (pickedImage && !clearBtn) {
      const actions = pickBtn?.parentElement;
      if (actions) {
        const c = document.createElement('button');
        c.type = 'button';
        c.className = 'btn btn-danger';
        c.id = 'ex-image-clear';
        c.textContent = t('remove_image');
        c.addEventListener('click', () => { pickedImage = null; refreshPreview(); });
        actions.appendChild(c);
      }
    } else if (!pickedImage && clearBtn) {
      clearBtn.remove();
    }
  }

  // Shared handler for both the gallery picker and the camera capture.
  async function handleImageFile(file) {
    if (!file) return;
    try {
      const dataUrl = await resizeImageToDataUrl(file, 800, 0.78);
      pickedImage = dataUrl;
      refreshPreview();
    } catch (err) {
      showToast(t('img_error'), { duration: 4000 });
    }
  }
  $('#ex-image-pick').addEventListener('click', () => $('#ex-image-file').click());
  $('#ex-image-file').addEventListener('change', (e) => handleImageFile(e.target.files && e.target.files[0]));
  // Camera: capture="environment" opens the rear camera directly on mobile.
  $('#ex-image-camera').addEventListener('click', () => $('#ex-image-camera-file').click());
  $('#ex-image-camera-file').addEventListener('change', (e) => handleImageFile(e.target.files && e.target.files[0]));
  const initialClear = $('#ex-image-clear');
  if (initialClear) {
    initialClear.addEventListener('click', () => { pickedImage = null; refreshPreview(); });
  }

  $('#save-exercise-btn').addEventListener('click', () => {
    const name = $('#ex-name').value.trim();
    const category = $('#ex-category').value;
    if (!name) { showToast(t('enter_name')); return; }
    // Editing a custom exercise has ALWAYS been possible — from its own detail
    // screen and from "My exercises". Neither is on the path you take to create
    // one: the chooser drops you straight back into the planner, so the exercise
    // you just typed a name for had no way back to that name. This carries the
    // way back with it, at the one moment the user is certainly looking for it.
    let justCreatedId = null;
    if (existing) {
      DB.exercises.update(existing.id, { name, category, customImage: pickedImage });
      backupExerciseImageFor(existing.id, pickedImage); // durable copy, best-effort
      showToast(t('updated'));
    } else {
      const created = DB.exercises.add({ name, category, customImage: pickedImage });
      backupExerciseImageFor(created.id, pickedImage); // durable copy, best-effort
      if (typeof opts.onCreated === 'function') opts.onCreated(created);
      justCreatedId = created.id;
    }
    closeModal();
    renderView(currentView);
    // AFTER closeModal: showToast() calls hideToast() first, and closing the
    // modal re-renders the view — raising the toast before either would show it
    // for an instant and then lose its listeners with the old DOM.
    if (justCreatedId) {
      showToast(t('exercise_added'), {
        actionLabel: t('edit'),
        onAction: () => openNewExerciseModal(justCreatedId),
      });
    }
  });
  // No deferred focus (v433). A NEW exercise takes the caret through [autofocus],
  // which openModal focuses itself; an EDIT opens on the dialog, so no keyboard
  // rises over what the user came to read. The 60 ms timer that stood here took
  // the caret unconditionally — on an edit, and from any field tapped first.
}

// ==========================================================================
// EXERCISE DETAIL
// ==========================================================================
function renderExerciseDetail(el, exerciseId) {
  const ex = DB.exercises.getById(exerciseId);
  if (!ex) {
    el.innerHTML = emptyState({ title: t('not_found'), text: t('not_found_text') });
    return;
  }

  const sessions = DB.sessions.listByExercise(exerciseId);
  const stats = DB.sessions.bestStats(exerciseId, sessions);
  const best1rm = DB.sessions.bestOneRM(exerciseId, sessions); // Est. 1RM (kg), 0 if none
  const visibleSessions = viewContext.exerciseHistoryExpanded ? sessions : sessions.slice(0, 30);

  let prSessionId = null;
  let prWeight = 0;
  sessions.forEach((s) => s.sets.forEach((set) => {
    if (set.weight > prWeight) { prWeight = set.weight; prSessionId = s.id; }
  }));

  const imageUrl = exerciseImgSrc(ex);
  const heroHtml = imageUrl
    ? `
      <div class="detail-hero-wrap">
        <div class="detail-hero">
          <img src="${escapeHtml(imageUrl)}" alt="${escapeHtml(exDisplayName(ex))}" referrerpolicy="no-referrer"
               onerror="this.closest('.detail-hero').classList.add('empty'); this.remove();">
        </div>
        <div class="detail-hero-overlay">
          <h1 class="detail-hero-name">${escapeHtml(exDisplayName(ex))}</h1>
          <div class="detail-hero-cat pill cat-${escapeHtml(ex.category)}">${escapeHtml(categoryLabel(ex.category))}</div>
        </div>
      </div>
    `
    : `
      <div class="detail-hero-wrap">
        <div class="detail-hero empty">${ex.isCustom ? t('custom_exercise_label') : escapeHtml(categoryLabel(ex.category).toUpperCase())}</div>
        <div class="detail-hero-overlay">
          <h1 class="detail-hero-name">${escapeHtml(exDisplayName(ex))}</h1>
          <div class="detail-hero-cat pill cat-${escapeHtml(ex.category)}">${escapeHtml(categoryLabel(ex.category))}</div>
        </div>
      </div>
    `;

  const sessionsHtml = visibleSessions.map((s) => {
    const volume = s.sets.reduce((tt, x) => tt + x.reps * x.weight, 0);
    const isPR = s.id === prSessionId;
    const setsHtml = s.sets.map((set, i) => {
      const isBest = isPR && set.weight === prWeight;
      return `
        <div class="sets-row ${isBest ? 'best' : ''}">
          <div class="sets-row-n">${t('set_n')} ${i + 1}</div>
          <div class="sets-row-reps">
            <span class="sets-row-num num">${escapeHtml(String(set.reps))}</span>
            <span class="sets-row-unit">${t('reps')}</span>
          </div>
          <div class="sets-row-weight">${fmtWeightDual(set.weight)}</div>
        </div>
      `;
    }).join('');

    return `
      <div class="session-card ${isPR ? 'pr' : ''}">
        <div class="session-card-header">
          <div>
            <div class="session-card-date">
              ${formatDate(s.date)}
              ${isPR ? `<span class="pill pr">${t('pr')}</span>` : ''}
            </div>
            <div class="session-card-ago">${daysAgoLocalized(s.date)}</div>
          </div>
          <div class="session-card-volume">
            <div class="session-card-volume-label">${t('volume_label')}</div>
            <div class="session-card-volume-value">${fmtWeightDualRound(volume)}</div>
          </div>
        </div>
        ${setsHtml}
        <div class="session-actions">
          <button class="icon-btn" data-edit-session="${escapeHtml(s.id)}" aria-label="${escapeHtml(t('edit'))}">${icon('edit', 20)}</button>
          <button class="icon-btn danger" data-delete-session="${escapeHtml(s.id)}" aria-label="${escapeHtml(t('delete'))}">${icon('trash', 20)}</button>
        </div>
      </div>
    `;
  }).join('');

  el.innerHTML = `
    <div class="detail-top">
      <button class="back-btn" data-back aria-label="${escapeHtml(t('back'))}">${icon('back', 20)}</button>
      <div class="detail-top-title">${escapeHtml(exDisplayName(ex))}</div>
      ${ex.isCustom ? `<button class="icon-btn icon-btn-tile" id="edit-exercise-btn" aria-label="${escapeHtml(t('edit'))}">${icon('edit', 20)}</button>
      <button class="icon-btn icon-btn-tile danger" id="delete-exercise-btn" aria-label="${escapeHtml(t('delete'))}">${icon('trash', 20)}</button>` : ''}
    </div>

    ${heroHtml}

    <div class="stat-row stat-row-4">
      <div class="stat-box">
        <div class="stat-box-label">${t('max_weight')}</div>
        <div class="stat-box-value ${stats.maxWeight === 0 ? 'none' : 'accent'} num">
          ${stats.maxWeight > 0 ? fmtWeight(stats.maxWeight) : '—'}<span class="stat-box-unit">${stats.maxWeight > 0 ? unitLabel() : ''}</span>
        </div>
      </div>
      <div class="stat-box">
        <div class="stat-box-label">${t('max_reps')}</div>
        <div class="stat-box-value ${stats.maxReps === 0 ? 'none' : ''} num">
          ${stats.maxReps > 0 ? stats.maxReps : '—'}
        </div>
      </div>
      <div class="stat-box">
        <div class="stat-box-label">${t('total_sets')}</div>
        <div class="stat-box-value ${stats.totalSets === 0 ? 'none' : ''} num">
          ${stats.totalSets > 0 ? fmtNum(stats.totalSets) : '—'}
        </div>
      </div>
      <button class="stat-box" data-goto="personal-records" aria-label="${escapeHtml(t('pr_card'))}">
        <div class="stat-box-label">${t('pr_est_orm')}</div>
        <div class="stat-box-value ${best1rm === 0 ? 'none' : 'accent'} num">
          ${best1rm > 0 ? fmtWeight(best1rm) : '—'}<span class="stat-box-unit">${best1rm > 0 ? unitLabel() : ''}</span>
        </div>
      </button>
    </div>

    ${chartHtmlForExercise(exerciseId, sessions)}

    <div class="row-between mb-16">
      <div class="section-title" style="margin:0">${t('history')}</div>
      <button class="btn btn-primary" id="add-session-btn">${icon('plus', 20)} ${t('log_session')}</button>
    </div>

    ${sessions.length === 0
      ? emptyState({ iconName: 'dumbbell', title: t('no_sessions') })
      : `<div class="session-list">${sessionsHtml}</div>`
    }
  `;

  if (visibleSessions.length < sessions.length) {
    const showMore = document.createElement('button');
    showMore.type = 'button';
    showMore.className = 'btn btn-ghost btn-block';
    showMore.id = 'show-more-sessions';
    showMore.textContent = t('show_more');
    $('.session-list', el).after(showMore);
  }

  $('#add-session-btn', el).addEventListener('click', () => openSessionModal(exerciseId));
  $('#show-more-sessions', el)?.addEventListener('click', () => {
    viewContext.exerciseHistoryExpanded = true;
    renderExerciseDetail(el, exerciseId);
  });

  el.querySelectorAll('[data-edit-session]').forEach((b) =>
    b.addEventListener('click', () => openSessionModal(exerciseId, b.dataset.editSession))
  );
  el.querySelectorAll('[data-delete-session]').forEach((b) =>
    b.addEventListener('click', () => {
      confirmDialog({
        title: t('delete_session_q'),
        text: t('delete_session_text'),
        onConfirm: () => {
          const result = DB.sessions.remove(b.dataset.deleteSession);
          if (!result.ok) { convenienceError(result); return; }
          renderExerciseDetail(el, exerciseId);
          offerUndo(t('session_deleted'),result);
        },
      });
    })
  );

  // Edit a custom exercise from its own detail page (was reachable only from the
  // separate "تماريني" screen) — edit + delete now live together.
  $('#edit-exercise-btn', el)?.addEventListener('click', () => openNewExerciseModal(exerciseId));

  const delBtn = $('#delete-exercise-btn', el);
  if (delBtn) {
    delBtn.addEventListener('click', () => {
      confirmDialog({
        title: t('delete_exercise_q'),
        text: t('delete_exercise_text'),
        onConfirm: () => {
          deleteCustomExercise(exerciseId, () => navigate('workouts'));
          showToast(t('exercise_deleted'));   // after navigate(), which hides any toast it finds
        },
      });
    });
  }
}

function openSessionModal(exerciseId, sessionId = null) {
  const existing = sessionId ? DB.sessions.listByExercise(exerciseId).find((s) => s.id === sessionId) : null;
  const lastSession = DB.sessions.lastForExercise(exerciseId, sessionId);

  // An edit carries each stored set (`saved`), so the save EDITS it; a new
  // session starts from last time's figures and nothing else of theirs.
  let sets = existing
    ? existing.sets.map((s) => ({ reps: s.reps, weight: s.weight, saved: { ...s } }))
    : lastSession
    ? lastSession.sets.map((s) => ({ reps: s.reps, weight: s.weight }))
    : [{ reps: 10, weight: 0 }]; // start with one set; user adds/removes as needed

  const initialDate = existing ? existing.date : todayISO();

  // Per-session unit selector (starts from user pref, but can be toggled inside the modal).
  // Stored weight is always kg internally; this only affects what the user types/sees here.
  let modalUnit = DB.prefs.get().unit === 'lb' ? 'lb' : 'kg';   // printed as modalUnit.toUpperCase(): 'kg' or 'lb' by construction

  // The sheet's own unit through ui.js's one rule (contract 66).
  function modalConvertForDisplay(kg) { return toDisplayWeight(kg, modalUnit); }
  function modalConvertToKg(value) { return toStoredKg(value, modalUnit); }

  function renderSetsEditor() {
    const editor = $('#sets-editor');
    if (!editor) return;
    // Update the unit-column header to match the current modal unit
    const unitColEl = document.querySelector('#sets-unit-col');
    if (unitColEl) unitColEl.textContent = modalUnit.toUpperCase();

    editor.innerHTML = sets.map((s, i) => {
      const wDisplay = s.weight === '' || s.weight == null ? '' : modalConvertForDisplay(Number(s.weight));
      return `
      <div class="set-edit-row" data-set-index="${i}">
        <div class="set-edit-n num">${i + 1}</div>
        <!-- numAttr, not the raw value: both fields come from the synced blob or
             an imported backup, and an unquoted-breakout string here would land
             inside an ATTRIBUTE in innerHTML. A number input can only hold a
             number, so coercing is both stricter and simpler than escaping.
             Named by the row and its column head, which a reader cannot see:
             «Set 2 reps», «Set 2 KG» — never by the placeholder «0». -->
        <input type="number" inputmode="numeric" step="1" min="0" placeholder="0" value="${numAttr(s.reps)}" data-field="reps" aria-label="${escapeHtml(t('set_n') + ' ' + fmtNum(i + 1) + ' ' + t('reps'))}">
        <input type="number" inputmode="decimal" step="0.5" min="0" placeholder="0" value="${numAttr(wDisplay)}" data-field="weight" aria-label="${escapeHtml(t('set_n') + ' ' + fmtNum(i + 1) + ' ' + modalUnit.toUpperCase())}">
        <button type="button" class="set-remove" data-remove-set="${i}" aria-label="${escapeHtml(t('delete'))}">${icon('close', 16)}</button>
      </div>
      `;
    }).join('');

    editor.querySelectorAll('.set-edit-row').forEach((row) => {
      const idx = Number(row.dataset.setIndex);
      row.querySelectorAll('input').forEach((inp) => {
        inp.addEventListener('input', () => {
          const v = inp.value;
          if (inp.dataset.field === 'weight') {
            sets[idx].weight = v === '' ? '' : modalConvertToKg(Number(v));
          } else {
            sets[idx][inp.dataset.field] = v === '' ? '' : Number(v);
          }
        });
      });
      row.querySelector('[data-remove-set]').addEventListener('click', () => {
        if (sets.length <= 1) { showToast(t('set_min_one')); return; }
        sets.splice(idx, 1);
        renderSetsEditor();
      });
    });
  }

  function setModalUnit(u) {
    if (u !== 'kg' && u !== 'lb') return;
    if (u === modalUnit) return;
    modalUnit = u;
    document.querySelectorAll('[data-modal-unit]').forEach((b) => {
      setChosen(b, b.dataset.modalUnit === modalUnit);
    });
    renderSetsEditor();
  }

  // What the sheet held when it opened (v433). A new session is PRE-FILLED from
  // the last one, so «dirty» is «differs from this», never «is not empty».
  const sessionSnap = () => JSON.stringify([$('#session-date')?.value || initialDate, sets.map((s) => [s.reps, s.weight])]);
  const sessionSnap0 = JSON.stringify([initialDate, sets.map((s) => [s.reps, s.weight])]);

  const ex = DB.exercises.getById(exerciseId);
  const lastPreview = lastSession ? `
    <div class="prev-session">
      <div class="prev-session-head">
        <span>${t('last_session')}</span>
        <span>${daysAgoLocalized(lastSession.date)}</span>
      </div>
      <div class="prev-session-sets">
        ${lastSession.sets.map((s) => `${escapeHtml(String(s.reps))} × ${fmtWeight(s.weight)}${unitLabel()}`).join(' · ')}
      </div>
    </div>
  ` : '';

  openModal(`
    <div class="modal-header">
      <div>
        <div class="modal-title">${existing ? t('edit_session') : t('log_session')}</div>
        <div class="modal-subtitle">${escapeHtml(exDisplayName(ex))}</div>
      </div>
      <button class="icon-btn icon-btn-tile" data-close>${icon('close', 20)}</button>
    </div>

    ${lastPreview}

    <div class="form-group">
      <label class="form-label">${t('date')}</label>
      <input type="date" id="session-date" value="${escapeHtml(initialDate)}">
    </div>

    <div class="form-group">
      <div class="sets-label-row">
        <label class="form-label" style="margin:0">${t('sets')}</label>
        <div class="modal-unit-toggle" role="group" aria-label="${escapeHtml(t('unit'))}">
          <!-- aria-pressed, the session day's own unit toggle's pattern -->
          <button type="button" data-modal-unit="kg" aria-pressed="${modalUnit === 'kg'}" class="${modalUnit === 'kg' ? 'active' : ''}">KG</button>
          <button type="button" data-modal-unit="lb" aria-pressed="${modalUnit === 'lb'}" class="${modalUnit === 'lb' ? 'active' : ''}">LB</button>
        </div>
      </div>
      <div class="sets-editor-head">
        <div>${t('set_n')}</div>
        <div>${t('reps')}</div>
        <div id="sets-unit-col">${modalUnit.toUpperCase()}</div>
        <div></div>
      </div>
      <div class="sets-editor" id="sets-editor"></div>
      <button type="button" class="set-add-btn" id="add-set-btn">${icon('plus', 16)} ${t('add_set')}</button>
    </div>

    <div class="form-actions">
      <button type="button" class="btn btn-ghost" data-close>${t('cancel')}</button>
      <button type="button" class="btn btn-primary" id="save-session-btn">${existing ? t('update') : t('save')}</button>
    </div>
  `, { guardDirty: () => sessionSnap() !== sessionSnap0 });

  renderSetsEditor();

  document.querySelectorAll('[data-modal-unit]').forEach((b) =>
    b.addEventListener('click', () => setModalUnit(b.dataset.modalUnit))
  );

  $('#add-set-btn').addEventListener('click', () => {
    const last = sets[sets.length - 1];
    sets.push({ reps: last?.reps || 10, weight: last?.weight || 0 });
    renderSetsEditor();
  });

  $('#save-session-btn').addEventListener('click', () => {
    const date = $('#session-date').value || todayISO();
    const cleaned = sets
      .map((s) => ({ ...(s.saved || {}), reps: Number(s.reps) || 0, weight: Number(s.weight) || 0 }))
      .filter((s) => s.reps > 0 || s.weight > 0);
    if (cleaned.length === 0) { showToast(t('add_at_least_one')); return; }
    // Snapshot BEFORE the write — prPrior says which sets it counts.
    const prior = prPrior(exerciseId, existing ? existing.id : null);
    const written = withUndo(() => (existing ? DB.sessions.update(existing.id, { date, sets: cleaned }) : DB.sessions.add({ exerciseId, date, sets: cleaned })));
    if (!written.value) { convenienceError(DB.saveState()); return; }
    // In the unit this sheet was showing, like session-day and the run: the
    // preference reads "102 kg" over rows the user was reading in lb.
    const prMsg = checkPR(exerciseId, prior, cleaned, modalUnit);
    if (prMsg) buzz('pr');
    closeModal();
    renderView(currentView);
    // ONE toast, after the repaint, carrying the PR when there is one. The PR
    // used to be raised first and painted over in the same tick by the Undo
    // toast, so no record logged here was ever announced.
    const message = prMsg || (existing ? t('session_updated') : t('session_saved'));
    if (!offerUndo(message, written)) showToast(message);
    try { window.dispatchEvent(new CustomEvent('vault:session-saved')); } catch (_) {}
  });
}

// ===========================================================================
// THE REST-DAY SHEET  ("Vault Rest Day" spec, section 02)
//
// The old control was a silent checkbox: press it and the day was gone with no
// resistance at all. This asks ONE question first, and carries the single rule
// that actually changes behaviour — DON'T TAKE TWO IN A ROW — then lets the user
// out through a middle option (least effort) rather than through zero.
//
// Copy rules from the spec, encoded here so they survive editing:
//   · The text speaks in the USER's voice, not the app's. "I'll do what I can"
//     is a promise he made, which is harder to walk back than a button labelled
//     "start a short workout".
//   · No threats and no red. Red is for deletion. The second-day-in-a-row case
//     takes GOLD — the same colour as the streak that is on the line.
//   · It appears once a day. Twice turns advice into nuisance, and nuisance gets
//     ignored. DB.plan.markRestPrompted() is the gate.
// ===========================================================================
function openRestSheet() {
  const app = document.querySelector('.app');
  if (!app) return;
  document.getElementById('rest-sheet-overlay')?.remove();

  const todayIso = todayISO();
  // "Second day in a row" is asked of YESTERDAY's declared rest, not of whether
  // yesterday happened to be a scheduled non-training weekday — a Friday off in
  // a 5-day plan is the plan working, not a lapse.
  const secondInARow = DB.plan.isRest(addDaysISO(todayIso, -1));
  const streak = computeStreak();

  const overlay = document.createElement('div');
  overlay.id = 'rest-sheet-overlay';
  overlay.className = 'sheet-overlay';

  const stepOne = () => `
    <div class="rest-sheet-icon${secondInARow ? ' warn' : ''}">${icon(secondInARow ? 'flame' : 'moon', 28)}</div>
    <div class="rest-sheet-head">
      <div class="rest-sheet-title">${secondInARow ? t('rest_sheet_title_2') : t('rest_sheet_title_1')}</div>
      <div class="rest-sheet-body">${secondInARow ? t('rest_sheet_body_2') : t('rest_sheet_body_1')}</div>
    </div>
    ${secondInARow ? `
      <div class="rest-last7">
        <div class="l7-label">${t('last_7_days')}</div>
        ${weekStrip(null, 'compact')}
      </div>`
    : streak > 0 ? `
      <div class="rest-streak">
        ${icon('trophy', 22)}
        <div>${t('rest_streak_line')
          .replace('{n}', `<b class="num">${fmtNum(streak)}</b>`)}</div>
      </div>` : ''}
    <div class="rest-sheet-actions">
      <button class="btn btn-primary btn-block" data-rest="minimum">${t('rest_do_what_i_can')}</button>
      <button class="btn btn-ghost btn-block" data-rest="full">
        ${secondInARow ? t('rest_full_again') : t('rest_full_rest')}
      </button>
    </div>`;

  // Step 2 — the middle option. Three sizes of "something", so the answer to
  // "I can't do the session" is never forced to be "then nothing".
  const stepTwo = () => {
    const plan = DB.plan.workoutForDate(new Date());
    const byId = Object.fromEntries(DB.exercises.list().map((e) => [e.id, e]));
    const exObjs = (plan?.exerciseIds || []).map((id) => byId[id]).filter(Boolean);
    // "The heaviest movement in the plan" — by best estimated 1RM, which is the
    // only ranking the app already knows. Falls back to plan order when nothing
    // has been logged yet.
    const exerciseStats = DB.sessions.statsByExercise();
    const heaviest = exObjs.slice().sort(
      (a, b) => (exerciseStats[b.id]?.bestORM || 0) - (exerciseStats[a.id]?.bestORM || 0))[0] || exObjs[0];
    const opts = [];
    if (heaviest) {
      opts.push({ k: 'one', mins: 10, icon: 'dumbbell',
        title: t('rest_min_one'), sub: t('rest_min_one_sub') });
    }
    if (exObjs.length > 2) {
      opts.push({ k: 'half', mins: 20, icon: 'columns',
        title: t('rest_min_half'), sub: t('rest_min_half_sub') });
    }
    opts.push({ k: 'walk', mins: 15, icon: 'walk',
      title: t('rest_min_walk'), sub: t('rest_min_walk_sub') });

    // THE FIRST OPTION IS PRE-SELECTED AND A BUTTON CONFIRMS IT. Handing back a
    // bare list right after the user said "I'll do what I can" spends the
    // momentum that sentence just created — they have to decide again. Selected
    // by default, the whole step costs one tap.
    // The options are 10, 15 and 20 minutes: «10 دقائق», then «15 دقيقة».
    return effortStep(t('rest_min_title'), t('rest_min_sub'), opts, opts[0].mins <= 10 ? t('rest_min_go_n') : t('rest_min_go_many'));
  };

  // Shared by both sheets: same shape, opposite direction.
  function effortStep(title, sub, opts, goLabel) {
    return `
      <div class="rest-sheet-head">
        <div class="rest-sheet-title">${title}</div>
        <div class="rest-sheet-body">${sub}</div>
      </div>
      <div class="min-options" role="radiogroup" aria-label="${escapeHtml(title)}">
        ${opts.map((o, i) => `
          <button class="min-option${i === 0 ? ' sel' : ''}" role="radio" aria-checked="${i === 0}" data-pick="${o.k}" data-mins="${o.mins}">
            <span class="min-badge num" dir="ltr">${fmtNum(o.mins)}${t('minutes_short')}</span>
            <span class="min-text">
              <span class="min-title">${o.title}</span>
              <span class="min-sub${o.cost ? ' is-cost' : ''}">${o.sub}</span>
            </span>
            <span class="min-check">${icon('check', 16)}</span>
          </button>`).join('')}
      </div>
      <button class="btn btn-primary btn-block" data-go>
        ${goLabel.replace('{n}', fmtNum(opts[0].mins))}
      </button>`;
  }

  const paint = (step) => {
    overlay.innerHTML = `
      <div class="add-sheet rest-sheet" role="dialog" aria-modal="true" tabindex="-1"
           aria-label="${escapeHtml(t('rest_sheet_title_1'))}">
        <div class="sheet-handle"></div>
        ${step === 1 ? stepOne() : stepTwo()}
      </div>`;
  };
  paint(1);
  app.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add('open'));
  const release = holdSheetFocus(overlay);
  DB.plan.markRestPrompted();

  const close = (cb) => {
    overlay.__closed = true;
    release();
    overlay.classList.remove('open');
    setTimeout(() => { overlay.remove(); if (typeof cb === 'function') cb(); }, 260);
  };
  // Back, Escape and a navigation: the same close as tapping away — nothing chosen.
  overlay.__close = () => close();

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) { close(); return; }

    const step1 = e.target.closest('[data-rest]');
    if (step1) {
      // The second step REPLACES the first, button and all: focus follows onto
      // the new sheet rather than falling to <body> behind it.
      if (step1.dataset.rest === 'minimum') { paint(2); overlay.querySelector('[role="dialog"]')?.focus({ preventScroll: true }); return; }
      // Full rest. THIS is the only place the day is actually marked off.
      DB.plan.setRest(new Date(), true);
      resyncAlarms();   // today's training and missed-workout alarms no longer apply
      close(() => { showToast(t('rest_today_on')); renderView('home'); });
      return;
    }

    // Selecting only MARKS the choice; the primary button commits it. The
    // button's label carries the chosen duration, so the commitment is stated
    // in the same words the user picked.
    const pick = e.target.closest('[data-pick]');
    if (pick) {
      overlay.querySelectorAll('[data-pick]').forEach((b) => setChosen(b, b === pick, 'sel'));
      const go = overlay.querySelector('[data-go]');
      const mins = Number(pick.dataset.mins) || 10;
      if (go) go.textContent = (mins <= 10 ? t('rest_min_go_n') : t('rest_min_go_many')).replace('{n}', fmtNum(mins));
      return;
    }
    const go = e.target.closest('[data-go]');
    if (!go) return;
    const sel = overlay.querySelector('[data-pick].sel');
    if (!sel) return;
    close(() => startMinimumSession(sel.dataset.pick, Number(sel.dataset.mins) || 10));
  });
}

// ===========================================================================
// THE SCHEDULED REST DAY — the same sheet pointed the other way.
//
// On a day the PLAN calls rest there is nothing to undo, so "I could train
// today" does not simply flip a flag: it offers something light that does not
// borrow from tomorrow. The third option DOES borrow, and says so in gold —
// otherwise the button quietly burns the next session and the user finds out
// two days later.
// ===========================================================================
function openTrainAnywaySheet() {
  const app = document.querySelector('.app');
  if (!app) return;
  document.getElementById('rest-sheet-overlay')?.remove();

  const overlay = document.createElement('div');
  overlay.id = 'rest-sheet-overlay';
  overlay.className = 'sheet-overlay';

  // Muscles this week's plan never touches. Read from the same helper the plan
  // card uses, so the two can never name different muscles for the same week.
  const lagging = (() => {
    const byId = Object.fromEntries(DB.exercises.list().map((e) => [e.id, e]));
    const planned = new Set();
    const d = new Date();
    for (let i = 0; i < 7; i++) {
      const w = DB.plan.workoutForDate(d);
      if (w) (w.exerciseIds || []).map((id) => byId[id]).filter(Boolean)
        .forEach((ex) => getMusclesForExercise(ex).forEach((m) => planned.add(m)));
      d.setDate(d.getDate() + 1);
    }
    // Compared against the app's OWN muscle vocabulary, not a hand-written list:
    // getMusclesForExercise returns these exact keys, so a muscle can never be
    // reported "lagging" under a name the rest of the app does not use.
    const ALL = ['chest', 'upper_chest', 'front_delts', 'side_delts', 'rear_delts',
      'biceps', 'triceps', 'lats', 'upper_back', 'traps', 'abs',
      'quads', 'hamstrings', 'glutes', 'calves'];
    return ALL.filter((m) => !planned.has(m)).slice(0, 2);
  })();

  const opts = [
    { k: 'cardio', mins: 20, title: t('anyway_cardio'), sub: t('anyway_cardio_sub') },
    ...(lagging.length ? [{ k: 'lag', mins: 15, title: t('anyway_lagging'),
        sub: t('anyway_lagging_sub2').replace('{m}', joinNames(
          lagging.map((m) => t('muscle_' + m, m)))) }] : []),
    { k: 'full', mins: 45, title: t('anyway_tomorrow'), sub: t('anyway_tomorrow_sub'), cost: true },
  ];

  overlay.innerHTML = `
    <div class="add-sheet rest-sheet" role="dialog" aria-modal="true" tabindex="-1"
         aria-label="${escapeHtml(t('anyway_title'))}">
      <div class="sheet-handle"></div>
      <div class="rest-sheet-icon go">${icon('zap', 28)}</div>
      <div class="rest-sheet-head">
        <div class="rest-sheet-title">${t('anyway_title')}</div>
        <div class="rest-sheet-body">${t('anyway_body')}</div>
      </div>
      <div class="min-options" role="radiogroup" aria-label="${escapeHtml(t('anyway_title'))}">
        ${opts.map((o, i) => `
          <button class="min-option${i === 0 ? ' sel' : ''}" role="radio" aria-checked="${i === 0}" data-pick="${o.k}" data-mins="${o.mins}">
            <span class="min-badge num" dir="ltr">${fmtNum(o.mins)}${t('minutes_short')}</span>
            <span class="min-text">
              <span class="min-title">${escapeHtml(o.title)}</span>
              <span class="min-sub${o.cost ? ' is-cost' : ''}">${escapeHtml(o.sub)}</span>
            </span>
            <span class="min-check">${icon('check', 16)}</span>
          </button>`).join('')}
      </div>
      <div class="rest-sheet-actions">
        <button class="btn btn-primary btn-block" data-go>${
          t('anyway_start_named').replace('{name}', escapeHtml(opts[0].title))}</button>
        <button class="btn btn-ghost btn-block" data-keep>${t('anyway_keep_rest')}</button>
      </div>
    </div>`;

  app.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add('open'));
  const release = holdSheetFocus(overlay);

  const close = (cb) => {
    overlay.__closed = true;
    release();
    overlay.classList.remove('open');
    setTimeout(() => { overlay.remove(); if (typeof cb === 'function') cb(); }, 260);
  };
  // Back, Escape and a navigation: the same close as «keep the rest day».
  overlay.__close = () => close();

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay || e.target.closest('[data-keep]')) { close(); return; }
    const pick = e.target.closest('[data-pick]');
    if (pick) {
      overlay.querySelectorAll('[data-pick]').forEach((b) => setChosen(b, b === pick, 'sel'));
      const go = overlay.querySelector('[data-go]');
      const nm = pick.querySelector('.min-title');
      if (go && nm) go.textContent = t('anyway_start_named').replace('{name}', nm.textContent.trim());
      return;
    }
    if (!e.target.closest('[data-go]')) return;
    const sel = overlay.querySelector('[data-pick].sel');
    const kind = sel ? sel.dataset.pick : 'cardio';
    const mins = sel ? (Number(sel.dataset.mins) || 20) : 20;
    close(() => {
      if (kind === 'full') {
        // Pull today INTO the rotation. It then advances the cycle like any
        // training day, so today takes the session the next training day was
        // going to carry and everything after slides forward — the "moves the
        // plan a full day" the option warns about, actually performed.
        // This used to call setRest(today, false), which was a no-op: the sheet
        // only ever opens on a scheduled rest WEEKDAY, and such a day is not in
        // restDates to begin with. Nothing moved and the session screen it then
        // opened had no workout on it.
        DB.plan.setExtra(new Date(), true);
        // The toast AFTER the navigate: navigate() hides any toast it finds, so
        // raised first, the Undo for moving the whole rotation died unseen.
        navigate('session-day', { date: todayISO() });
        showToast(t('anyway_moved'), {
          actionLabel: t('rest_undo'),
          onAction: () => {
            DB.plan.setExtra(new Date(), false);
            navigate('home');
            showToast(t('anyway_undone'));
          },
        });
        return;
      }
      startMinimumSession(kind === 'lag' ? 'muscles' : 'walk', mins, { muscles: lagging });
    });
  });
}

// The three middle options resolve into the app's EXISTING logging paths rather
// than a parallel one: a reduced session goes through session-day exactly like a
// full one, and a walk is a cardio entry. Nothing here invents a second way to
// write a workout.
function startMinimumSession(kind, mins, opts) {
  // "Train a lagging muscle" has to pick BY MUSCLE, not from today's plan. It
  // used to route through the 'one' branch below, which takes the heaviest lift
  // out of the CURRENT day's slot — so on a scheduled rest day (the only day
  // this option is ever offered) the slot was null and the screen opened empty,
  // and on any other day it would have trained a muscle the plan already covers,
  // which is the opposite of what the option says.
  if (kind === 'muscles') {
    const want = (opts && opts.muscles) || [];
    const pool = DB.exercises.list().filter((ex) =>
      getMusclesForExercise(ex).some((m) => want.indexOf(m) !== -1));
    if (!pool.length) { showToast(t('anyway_no_exercise')); return; }
    // Familiar first: an exercise with history opens on the user's own numbers
    // instead of a blank row. bestOneRM is 0 for anything never logged, so this
    // degrades to "any exercise for that muscle" on a fresh install.
    const exerciseStats = DB.sessions.statsByExercise();
    const ranked = pool.slice().sort(
      (a, b) => (exerciseStats[b.id]?.bestORM || 0) - (exerciseStats[a.id]?.bestORM || 0));
    navigate('session-day', {
      date: todayISO(),
      sdOnly: ranked.slice(0, 2).map((e) => e.id),
      sdMinimum: true,
    });
    return;
  }
  if (kind === 'walk') {
    const type = (DB.cardioTypes.allTypes().find((c) => /walk|مشي/i.test(c.label || c.id)) || {}).id
      || (DB.cardioTypes.allTypes()[0] || {}).id;
    if (!type) { showToast(t('rest_min_walk')); return; }
    DB.cardio.add({ type, date: todayISO(), duration: mins, calories: 0 });
    showToast(t('rest_min_logged'));
    renderView('home');
    return;
  }

  const plan = DB.plan.workoutForDate(new Date());
  const ids = (plan?.exerciseIds || []).slice();
  if (!ids.length) { navigate('session-day', { date: todayISO() }); return; }

  let only;
  if (kind === 'one') {
    const exerciseStats = DB.sessions.statsByExercise();
    const byBest = ids.slice().sort(
      (a, b) => (exerciseStats[b]?.bestORM || 0) - (exerciseStats[a]?.bestORM || 0));
    only = [byBest[0]];
  } else {
    only = ids.slice(0, 2);
  }
  // sdOnly narrows the session screen to the chosen subset; sdMinimum tags every
  // set logged from it, so the day counts as a real (if reduced) workout in the
  // stats and in the streak.
  navigate('session-day', { date: todayISO(), sdOnly: only, sdMinimum: true });
}

// ==========================================================================
// COMPARE
// ==========================================================================

// ==========================================================================
// PROGRESS — APPLY-vault.md §4 ("التقدّم")
//
// The spec describes a progress screen with three things: ten weight bars that
// age from grey to orange, two cards (training volume, monthly count), and the
// streak card LAST in --up with a light line above its border.
//
// No such screen existed. Weight was a line chart inside a modal, volume lived
// on the Program tab and the streak on Home — the three facts that answer "am I
// getting anywhere" were in three different places, none of them together. This
// puts them on `compare`, which is already the app's progress screen (reached
// from Home, titled "compare", and about change over time) rather than adding a
// fourth destination that would duplicate all three.
//
// THE RAMP IS THE POINT: the newest bar is the accent and each older one steps
// back toward the surface. A flat set of ten bars makes the oldest reading as
// loud as today's, which is the opposite of what a trend is for.
// ==========================================================================
function progressSectionHtml() {
  const all = DB.bodyweight.list();          // oldest → newest
  const pts = all.slice(-10);                // the spec's ten

  let weightHtml = '';
  if (pts.length >= 2) {
    const kgs = pts.map((p) => p.kg);
    const min = Math.min(...kgs), max = Math.max(...kgs);
    // A flat span would divide by zero AND draw ten identical bars; give it a
    // floor so a steady weight reads as steady rather than as missing data.
    const span = Math.max(0.1, max - min);
    const first = kgs[0], last = kgs[kgs.length - 1];
    const delta = Math.round((last - first) * 10) / 10;
    const bars = pts.map((p, i) => {
      // 28%..100% of the track: even the lowest point keeps a visible stub, so
      // ten bars read as a series rather than as one bar and nine gaps.
      const h = 28 + ((p.kg - min) / span) * 72;
      const age = pts.length === 1 ? 1 : i / (pts.length - 1);   // 0 oldest → 1 newest
      return `<span class="pg-bar" style="height:${h.toFixed(1)}%;--age:${age.toFixed(3)}"
                    title="${escapeHtml(formatDate(p.date))} · ${fmtWeight(p.kg)}"></span>`;
    }).join('');
    weightHtml = `
      <div class="card pg-card">
        <div class="pg-head">
          <span class="rot-section-title">${t('bodyweight')}</span>
          <span class="pg-delta ${delta > 0 ? 'up' : delta < 0 ? 'down' : ''} num" dir="ltr">${
            delta > 0 ? '+' : ''}${fmtWeight(Math.abs(delta) === 0 ? 0 : delta)} ${unitLabel()}</span>
        </div>
        <div class="pg-bars">${bars}</div>
        <div class="pg-scale">
          <span class="num" dir="ltr">${escapeHtml(formatDateShort(pts[0].date))}</span>
          <span class="num" dir="ltr">${escapeHtml(formatDateShort(pts[pts.length - 1].date))}</span>
        </div>
      </div>`;
  }

  // Volume and count for the last 30 days — the spec's two cards.
  const since = addDaysISO(todayISO(), -30);
  const recent = DB.sessions.listAll().filter((s) => s.date >= since);
  let volume = 0;
  recent.forEach((s) => (s.sets || []).forEach((set) => {
    volume += (Number(set.weight) || 0) * (Number(set.reps) || 0);
  }));
  const monthCount = new Set(recent.filter((s) => (s.sets || []).length).map((s) => s.date)).size;
  // Sets are STORED in kg; the figure is printed beside unitLabel(), so it is
  // converted first. kgToUnit(), not convertWeightForDisplay(): that rounds to a
  // plate's 0.5 lb, which means nothing on a month's tonnage.
  const volumeShown = kgToUnit(volume, unitLabel());

  const cardsHtml = `
    <div class="pg-two">
      <div class="card pg-mini">
        <div class="pg-mini-label">${t('pg_volume_30d')}</div>
        <div class="pg-mini-value num" dir="ltr">${fmtNum(Math.round(volumeShown))}</div>
        <div class="pg-mini-unit">${unitLabel()}</div>
      </div>
      <div class="card pg-mini">
        <div class="pg-mini-label">${t('pg_sessions_30d')}</div>
        <div class="pg-mini-value num" dir="ltr">${fmtNum(monthCount)}</div>
        <div class="pg-mini-unit">${t('pg_days_unit')}</div>
      </div>
    </div>`;

  return weightHtml + cardsHtml;
}

// Rendered LAST on the screen, below the week-over-week tabs — the spec says the
// streak card is the final thing, and inside the progress block it would have
// sat fourth of seven. The weight bars stay at the top because they are the
// headline; the streak is the closing note.
//
// The spec calls this "the GOLDEN streak card" and then names --up, which is
// green here. The token wins over the adjective, exactly as it did for the
// rest-day sheet: a named token is unambiguous and a colour word is not.
function progressStreakHtml() {
  const streak = computeStreak();
  if (streak <= 0) return '';
  return `
    <div class="card pg-streak">
      <span class="pg-streak-icon">${icon('zap', 22)}</span>
      <span class="pg-streak-main">
        ${streakFigure(streak) ? `<span class="pg-streak-value num" dir="ltr">${streakFigure(streak)}</span>` : ''}
        <span class="pg-streak-label">${streakUnitLabel(streak)}</span>
      </span>
    </div>`;
}

function renderCompare(el) {
  const tab = viewContext.compareTab || 'workouts';

  const tabsHtml = `
    <div class="compare-tabs" role="radiogroup" aria-label="${escapeHtml(t('compare'))}">
      <button class="compare-tab ${tab === 'workouts' ? 'active' : ''}" role="radio" aria-checked="${tab === 'workouts'}" data-compare-tab="workouts">${t('workouts')}</button>
      <button class="compare-tab ${tab === 'cardio' ? 'active' : ''}" role="radio" aria-checked="${tab === 'cardio'}" data-compare-tab="cardio">${t('cardio')}</button>
      <button class="compare-tab ${tab === 'sleep' ? 'active' : ''}" role="radio" aria-checked="${tab === 'sleep'}" data-compare-tab="sleep">${t('sleep')}</button>
    </div>
  `;

  let contentHtml = '';
  if (tab === 'workouts') contentHtml = renderCompareWorkouts();
  if (tab === 'cardio') contentHtml = renderCompareCardio();
  if (tab === 'sleep') contentHtml = renderCompareSleep();

  el.innerHTML = `
    <div class="detail-top">
      <button class="back-btn" data-back aria-label="${escapeHtml(t('back'))}">${icon('back', 20)}</button>
      <div class="detail-top-title">${t('compare_title')}</div>
    </div>

    <div class="page-header">
      <div class="page-eyebrow">${t('weekly')}</div>
      <h1 class="page-title">${t('compare')}</h1>
      <p class="page-subtitle">${t('compare_subtitle')}</p>
    </div>

    ${progressSectionHtml()}
    ${tabsHtml}
    ${contentHtml}
    ${progressStreakHtml()}
  `;

  el.querySelectorAll('[data-compare-tab]').forEach((b) =>
    b.addEventListener('click', () => {
      viewContext.compareTab = b.dataset.compareTab;
      renderCompare(el);
    })
  );

  el.querySelectorAll('[data-goto-exercise]').forEach((b) =>
    b.addEventListener('click', () => navigate('exercise-detail', { exerciseId: b.dataset.gotoExercise }))
  );
}

function renderCompareWorkouts() {
  const exercises = DB.exercises.list();
  const { thisStart, thisEnd, lastStart, lastEnd } = weekRanges();

  const cards = exercises.map((ex) => {
    const sessions = DB.sessions.listByExercise(ex.id);
    if (sessions.length === 0) return null;

    const thisW = sessions.filter((s) => inRangeISO(s.date, thisStart, thisEnd));
    const lastW = sessions.filter((s) => inRangeISO(s.date, lastStart, lastEnd));

    const bestOf = (arr) => {
      let m = 0;
      arr.forEach((s) => s.sets.forEach((x) => { if (x.weight > m) m = x.weight; }));
      return m;
    };

    const thisBest = bestOf(thisW);
    const lastBest = bestOf(lastW);
    if (thisBest === 0 && lastBest === 0) return null;

    return `
      <button class="compare-card" data-goto-exercise="${escapeHtml(ex.id)}">
        <div class="compare-card-title">${escapeHtml(exDisplayName(ex))}</div>
        <div class="compare-weeks">
          <div class="compare-week">
            <div class="compare-week-label">${t('last_week_label')}</div>
            <div class="compare-week-value num">${lastBest > 0 ? fmtWeight(lastBest) : '—'}<span style="font-size:var(--fs-meta);color:var(--text-mute);font-weight:700;margin-left:3px">${lastBest > 0 ? unitLabel() : ''}</span></div>
            <div class="compare-week-sub">${t('n_sets').replace('{n}', fmtNum(lastW.reduce((s, x) => s + x.sets.length, 0)))}</div>
          </div>
          <div class="compare-week">
            <div class="compare-week-label">${t('this_week_label')}</div>
            <div class="compare-week-value num">${thisBest > 0 ? fmtWeight(thisBest) : '—'}<span style="font-size:var(--fs-meta);color:var(--text-mute);font-weight:700;margin-left:3px">${thisBest > 0 ? unitLabel() : ''}</span></div>
            <div class="compare-week-sub">${t('n_sets').replace('{n}', fmtNum(thisW.reduce((s, x) => s + x.sets.length, 0)))}</div>
          </div>
        </div>
        ${
          // ⚠️ NOT DOING SOMETHING YET IS NOT DOING IT WORSE. deltaBlock compares
          // two figures, and with nothing logged this week the figure is 0 - so an
          // exercise the user simply has not reached yet was drawn as a red drop
          // the full size of last week's best. On a Tuesday that is most of the
          // screen in red, about a week that has barely started.
          //
          // A delta is only meaningful when BOTH weeks have a number. The two
          // one-sided cases are states, not changes, and each says which it is.
          thisBest > 0 && lastBest > 0
            ? deltaBlock(convertWeightForDisplay(thisBest), convertWeightForDisplay(lastBest), unitLabel())
            : `<div class="compare-delta flat">${icon('minus', 16)} ${thisBest > 0 ? t('cmp_new_this_week') : t('cmp_not_yet')}</div>`
        }
      </button>
    `;
  }).filter(Boolean).join('');

  return cards || emptyState({
    iconName: 'dumbbell',
    title: t('not_enough_data'),
    text: t('not_enough_data_text'),
  });
}

function renderCompareCardio() {
  const { thisStart, thisEnd, lastStart, lastEnd } = weekRanges();
  const list = DB.cardio.list();
  const thisW = list.filter((c) => inRangeISO(c.date, thisStart, thisEnd));
  const lastW = list.filter((c) => inRangeISO(c.date, lastStart, lastEnd));

  if (thisW.length === 0 && lastW.length === 0) {
    return emptyState({ iconName: 'run', title: t('not_enough_data'), text: t('not_enough_cardio') });
  }

  // Coerced as they are summed: these totals are printed into innerHTML below.
  const thisMin = thisW.reduce((s, c) => s + (Number(c.duration) || 0), 0);
  const lastMin = lastW.reduce((s, c) => s + (Number(c.duration) || 0), 0);
  const thisCal = thisW.reduce((s, c) => s + (Number(c.calories) || 0), 0);
  const lastCal = lastW.reduce((s, c) => s + (Number(c.calories) || 0), 0);

  return `
    <div class="compare-card">
      <div class="compare-card-title">${t('total_minutes')}</div>
      <div class="compare-weeks">
        <div class="compare-week"><div class="compare-week-label">${t('last_week_label')}</div><div class="compare-week-value num">${lastMin}</div></div>
        <div class="compare-week"><div class="compare-week-label">${t('this_week_label')}</div><div class="compare-week-value num">${thisMin}</div></div>
      </div>
      ${deltaBlock(thisMin, lastMin, t('minutes').toLowerCase())}
    </div>

    <div class="compare-card">
      <div class="compare-card-title">${t('calories_burned')}</div>
      <div class="compare-weeks">
        <div class="compare-week"><div class="compare-week-label">${t('last_week_label')}</div><div class="compare-week-value num">${lastCal}</div></div>
        <div class="compare-week"><div class="compare-week-label">${t('this_week_label')}</div><div class="compare-week-value num">${thisCal}</div></div>
      </div>
      ${deltaBlock(thisCal, lastCal, t('cal'))}
    </div>

    <div class="compare-card">
      <div class="compare-card-title">${t('sessions_w')}</div>
      <div class="compare-weeks">
        <div class="compare-week"><div class="compare-week-label">${t('last_week_label')}</div><div class="compare-week-value num">${lastW.length}</div></div>
        <div class="compare-week"><div class="compare-week-label">${t('this_week_label')}</div><div class="compare-week-value num">${thisW.length}</div></div>
      </div>
      ${deltaBlock(thisW.length, lastW.length, '')}
    </div>
  `;
}

function renderCompareSleep() {
  const { thisStart, thisEnd, lastStart, lastEnd } = weekRanges();
  const list = DB.sleep.list();
  const thisW = list.filter((s) => inRangeISO(s.date, thisStart, thisEnd));
  const lastW = list.filter((s) => inRangeISO(s.date, lastStart, lastEnd));

  if (thisW.length === 0 && lastW.length === 0) {
    return emptyState({ iconName: 'moon', title: t('not_enough_data'), text: t('not_enough_sleep') });
  }

  const avg = (arr) => arr.length === 0 ? 0 : Math.round(arr.reduce((s, x) => s + x.durationMinutes, 0) / arr.length);
  const thisAvg = avg(thisW);
  const lastAvg = avg(lastW);

  let delta;
  if (thisAvg === 0 || lastAvg === 0) {
    delta = `<div class="compare-delta flat">${icon('minus', 16)} ${t('need_both_weeks')}</div>`;
  } else if (thisAvg > lastAvg) {
    delta = `<div class="compare-delta up">${icon('arrowUp', 16)} +${formatDuration(thisAvg - lastAvg)}</div>`;
  } else if (thisAvg < lastAvg) {
    delta = `<div class="compare-delta down">${icon('arrowDown', 16)} -${formatDuration(lastAvg - thisAvg)}</div>`;
  } else {
    delta = `<div class="compare-delta flat">${icon('minus', 16)} ${t('same_as_last_week')}</div>`;
  }

  return `
    <div class="compare-card">
      <div class="compare-card-title">${t('avg_sleep')}</div>
      <div class="compare-weeks">
        <div class="compare-week"><div class="compare-week-label">${t('last_week_label')}</div><div class="compare-week-value num">${lastAvg > 0 ? formatDuration(lastAvg) : '—'}</div></div>
        <div class="compare-week"><div class="compare-week-label">${t('this_week_label')}</div><div class="compare-week-value num">${thisAvg > 0 ? formatDuration(thisAvg) : '—'}</div></div>
      </div>
      ${delta}
    </div>

    <div class="compare-card">
      <div class="compare-card-title">${t('nights_logged_t')}</div>
      <div class="compare-weeks">
        <div class="compare-week"><div class="compare-week-label">${t('last_week_label')}</div><div class="compare-week-value num">${lastW.length}</div></div>
        <div class="compare-week"><div class="compare-week-label">${t('this_week_label')}</div><div class="compare-week-value num">${thisW.length}</div></div>
      </div>
      ${deltaBlock(thisW.length, lastW.length, '')}
    </div>
  `;
}

// ==========================================================================
// SETTINGS
// ==========================================================================
// Two modes. With thirteen skins this needed a row that opened a modal grid;
// with two it is a segmented control shown in place — one tap instead of three,
// and the choice is visible without opening anything. Each option paints a real
// miniature of the mode it selects (page ground, a raised card, the accent) so
// the swatch is the thing itself rather than three abstract dots.
const MODE_LIST = [
  { id: 'dark', cls: 'mode-swatch-dark' },
  { id: 'light', cls: 'mode-swatch-light' },
];
function modeToggleHtml(currentTheme) {
  return `<div class="mode-toggle" role="radiogroup" aria-label="${escapeHtml(t('theme'))}">${MODE_LIST.map((m) => `
    <button class="mode-option ${currentTheme === m.id ? 'active' : ''}" data-theme="${m.id}"
            role="radio" aria-checked="${currentTheme === m.id}">
      <span class="mode-swatch ${m.cls}" aria-hidden="true"><span class="mode-swatch-card"></span><span class="mode-swatch-bar"></span></span>
      <span class="mode-name">${escapeHtml(t('theme_' + m.id))}</span>
    </button>`).join('')}</div>`;
}

// Read-only presentation: state comes from DB/Cloud, never from a toast or timer.
function saveCenterModel(local, cloud) {
  const keys = { pending: 'sc_pending', syncing: 'sc_syncing', synced: 'sc_synced',
    offline: 'sc_offline', signin: 'sc_signin', unlinked: 'sc_unlinked',
    error: 'sc_error', conflict: 'sc_conflict', blocked: 'sc_blocked' };
  const status = cloud.status || 'unlinked';
  const failed = local.ok === false;
  return {
    status: failed ? 'failed' : status,
    deviceKey: failed ? 'sc_failed' : 'sc_saved',
    cloudKey: failed ? 'sc_older' : (keys[status] || 'sc_error'),
    // STALE is not a storage failure and must not read as one: the write was
    // refused because ANOTHER WINDOW of the app moved the data underneath it.
    // 'sc_write_failed' says the storage is unavailable, which is false here and
    // sends the user looking for the wrong problem.
    detailKey: failed ? (local.code === 'QUOTA' ? 'sc_quota' : local.code === 'READ_ONLY' ? 'sc_readonly' : local.code === 'STALE' ? 'sc_stale' : 'sc_write_failed') : null,
    action: failed ? 'export' : status === 'signin' || status === 'unlinked' ? 'login' :
      status === 'conflict' || status === 'blocked' ? 'review' : 'retry',
    disabled: !failed && (status === 'syncing' || cloud.online === false),
    // CALM: everything is saved and confirmed, so there is nothing to do and
    // nothing to explain. Measured before this: the card was 261px - 34.8% of
    // the settings fold - and IDENTICAL in every state, synced or failing,
    // including a 52px "re-sync" button with no job and a 44px caveat about a
    // failure mode that is not happening. The three lines that carry real
    // information stay; the two that only matter when something is wrong appear
    // when something is wrong.
    calm: !failed && status === 'synced',
  };
}
function updateSaveCenter() {
  const card = document.getElementById('save-center');
  if (!card || !window.DB) return;
  const local = DB.saveState();
  const cloud = window.Cloud && Cloud.syncState ? Cloud.syncState() : { status: 'unlinked' };
  const model = saveCenterModel(local, cloud);
  card.dataset.state = model.status;
  // An attribute, not a class: it is derived state like data-state beside it,
  // and the two are read together in the stylesheet.
  if (model.calm) card.dataset.calm = '1'; else delete card.dataset.calm;
  $('#sc-device', card).textContent = t(model.deviceKey);
  $('#sc-cloud', card).textContent = t(model.cloudKey);
  const detail = $('#sc-detail', card);
  detail.textContent = model.detailKey ? t(model.detailKey) : '';
  detail.hidden = !model.detailKey;
  const at = cloud.confirmedAt || cloud.stamp;
  let time = '';
  if (at && Number.isFinite(new Date(at).getTime())) {
    time = new Date(at).toLocaleString(DB.prefs.get().lang === 'ar' ? 'ar' : 'en',
      { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  $('#sc-time', card).textContent = time
    ? t(cloud.confirmedAt ? 'sc_checked_time' : 'sc_version_time').replace('{time}', time)
    : t('sc_never');
  const button = $('#sc-action', card);
  button.dataset.action = model.action;
  button.textContent = model.action === 'export' ? t('export_data') : model.action === 'login' ? t('sc_login') : model.action === 'review' ? t('sc_review') : t('sc_retry');
  button.disabled = model.disabled;
}
let saveCenterUpdatePending = false;
function scheduleSaveCenterUpdate() {
  if (saveCenterUpdatePending) return;
  saveCenterUpdatePending = true;
  // Coalesce the successful write and synchronous dirty marking into one paint.
  Promise.resolve().then(() => { saveCenterUpdatePending = false; updateSaveCenter(); });
}
window.addEventListener('vault:save-state', scheduleSaveCenterUpdate);

/* ── the home-screen widget snapshot ──────────────────────────────────────
 *
 * COALESCED, not per-save. `vault:save-state` fires on every write — a tick on
 * a set, a cup of water, each keystroke that commits — and the snapshot reads
 * eight DB namespaces to build. This is the same shape scheduleSaveCenterUpdate
 * above uses, and for the same reason.
 *
 * It is inert until an APK carries the plugin (DB.widget.push() returns false),
 * so this costs a timer and nothing else on the web.
 */
let widgetPushPending = false;
function scheduleWidgetPush() {
  if (widgetPushPending) return;
  widgetPushPending = true;
  setTimeout(() => {
    widgetPushPending = false;
    try { DB.widget.push(); } catch (_) {}
  }, 400);
}
window.addEventListener('vault:save-state', scheduleWidgetPush);
window.addEventListener('vault:store-adopted', scheduleWidgetPush);
// ANOTHER WINDOW WROTE THE STORE AND storage.js ADOPTED IT - repaint, carefully.
//
// NOT over an open sheet, and NOT inside the guided run. A re-render there
// destroys half-typed set fields, which is the same class of loss this whole fix
// exists to prevent: answering a silent data loss with a smaller one is not a
// fix. Those two screens keep what is on them; the next ordinary navigation
// renders the adopted state.
window.addEventListener('vault:store-adopted', () => {
  try {
    // The reorder sheet is an open sheet too, though it lives on .app.
    if (document.querySelector('#modal-root .modal-overlay:not(.is-out), .sheet-overlay.open')) return;
    if (currentView === 'session-run') return;
    renderView(currentView);
  } catch (_) {}
});
window.addEventListener('vault:save-failed', scheduleSaveCenterUpdate);
window.addEventListener('vault:sync-state', scheduleSaveCenterUpdate);
window.addEventListener('online', scheduleSaveCenterUpdate);
window.addEventListener('offline', scheduleSaveCenterUpdate);

// Convenience features use the existing modal, translation and DB contracts.
function convenienceError(result) {
  showToast(t(result?.code === 'STALE' ? 'cx_stale' : result?.code === 'VALIDATION' ? 'cx_invalid' : 'sc_failed'));
}
// THE UNDO ON A TOAST UNDOES THE WRITE THAT TOAST ANNOUNCES — or it is not
// offered. This used to fall back to the NEWEST ledger entry whenever its
// caller handed it nothing, and a write that changed nothing records no entry
// at all: "Set deleted · Undo" after removing an EMPTY row undid the set logged
// before it, and "Edited · Undo" after an unchanged save brought back a meal
// deleted an hour earlier. So the token always comes from the caller — a
// changeSlice result carries its own (undoToken), and a write that returns its
// entity instead goes through withUndo(). Contract 48 holds every call to it.
// Returns whether an Undo was offered, so a caller can still confirm a save
// that left nothing to undo.
// `opts` reaches showToast (v446): the guided run asks for { top: true } on the one
// Undo it can raise after the screen has changed under it.
function offerUndo(message, result, opts) {
  if (result && result.ok === false) { convenienceError(result); return false; }
  const token = result && result.undoToken;
  if (!token) return false;
  showToast(message, Object.assign({}, opts, { duration: 10000, actionLabel: t('undo'), onAction: () => applyConvenienceUndo(token) }));
  return true;
}
// Run a write that answers with its entity rather than a changeSlice result,
// and learn which ledger entry — if any — it made: the head is marked BEFORE
// the write, and the entry is the write's only if the head moved. A save that
// changed nothing leaves the head where it was, and so offers nothing.
function withUndo(write) {
  const before = DB.undo.list()[0]?.token;
  const value = write();
  const head = DB.undo.list()[0];
  return { value, undoToken: head && head.token !== before ? head.token : null };
}
function applyConvenienceUndo(token) {
  // The recipes BEFORE the Undo: one that removes a recipe automatic sharing
  // published meanwhile (the Undo of an add, v420) leaves its published copy
  // with no handle in the app, so that copy is withdrawn — fire-and-forget,
  // as the engine's own rollbacks are, and no toast: the Undo's own stands.
  // Deleting a recipe by hand is another matter: its copy stays (shr_del_note).
  const recipesBefore = DB.recipes.list();
  // Read BEFORE the apply pops it: which write this Undo takes back.
  const undone = DB.undo.list()[0];
  const keepDrafts = !!undone && undone.token === token && (undone.label === 'exercise_removed' || undone.label === 'weight_deleted' || undone.label === 'inbox_applied');
  // What Claude recorded (the drain's notice, or «آخر التعديلات»): the operations
  // this Undo takes back, read before the apply; null for every other write.
  const inboxIds = !!undone && undone.token === token && undone.label === 'inbox_applied'
    && DB.inbox && typeof DB.inbox.idsForUndo === 'function' ? DB.inbox.idsForUndo(token) : null;
  const result = DB.undo.apply(token);
  if (!result.ok) { convenienceError(result); return; }
  // Their ledger entries say «undone» from now on (an undone operation is never
  // applied again), and the cloud learns it at once: its ledger is the truth.
  if (inboxIds) {
    try { DB.inbox.markUndone(inboxIds); } catch (_) {}
    if (window.Cloud && typeof Cloud.flush === 'function') Promise.resolve().then(() => Cloud.flush()).catch(() => {});
  }
  if (window.Cloud && typeof Cloud.withdrawSharedRecipe === 'function' && typeof shrOrphanedIds === 'function') {
    try {
      for (const id of shrOrphanedIds(recipesBefore, DB.recipes.list())) {
        // …and it leaves the suggestions card at once (v421): the list in
        // memory still holds it, and nothing names it as the user's own now.
        if (typeof shrForget === 'function') shrForget(id);
        Promise.resolve().then(() => Cloud.withdrawSharedRecipe(id)).catch(() => {});
      }
    } catch (_) {}
  }
  // Guided-run drafts are derived from sessions. A stale draft must not write
  // the just-undone values back into persistence when leaving the screen.
  // …but an Undo that touches no session leaves them alone (v433): a plan
  // exercise put back, or a weight entry, sits on the very page where sets are
  // being typed, and must not wipe the cards beside it.
  if (!keepDrafts) {
    if (viewContext.runState) viewContext.runState = {};
    if (viewContext.sdState) viewContext.sdState = {};
  }
  closeModal();
  renderView(currentView);
  showToast(inboxIds ? t('cn_undone') : t('updated'));
}
function openRecentChanges() {
  const entries = DB.undo.list();
  const modal = convenienceModal(`<div class="modal-header"><h2 class="modal-title">${t('cx_recent')}</h2><button class="icon-btn" data-close>${icon('close',20)}</button></div>
    <div class="cx-stack">${entries.length ? `<div class="cx-list">${entries.map((e,i) => `<div class="cx-row"><span>${t(e.label)}</span><button class="btn btn-ghost" data-undo="${escapeHtml(e.token)}" ${i ? 'disabled' : ''}>${t('undo')}</button></div>`).join('')}</div>` : `<p>${t('cx_empty')}</p>`}</div>`);
  modal.querySelectorAll('[data-undo]').forEach(b => b.onclick = () => applyConvenienceUndo(b.dataset.undo));
}
function cxHeader(key) {
  return `<div class="modal-header"><h2 class="modal-title">${t(key)}</h2><button class="icon-btn" data-close aria-label="${escapeHtml(t('close'))}">${icon('close',20)}</button></div>`;
}
function guardConvenienceModal(modal) {
  const owner = Cloud.getLastUid() || '';   // '' not null: it is written into a data attribute (see the save-state listener)
  modal.dataset.convenienceOwner = owner;
  modal.addEventListener('click', event => {
    if (owner === (Cloud.getLastUid() || '')) return;
    event.preventDefault(); event.stopImmediatePropagation(); closeModal();
  }, true);
  return modal;
}
function convenienceModal(html, opts) { return guardConvenienceModal(openModal(html, opts)); }
function openUnifiedSearch() {
  const owner = Cloud.getLastUid();
  // ---- QUICK LOG: the sheet's empty state ---------------------------------
  // Water, weight and a saved meal were 2, 4 (below Home's fold) and 6 taps
  // away, each on a different screen. They are the three things logged most
  // often and the three least worth navigating for.
  //
  // It adds NO new control: this sheet is opened by the search button, which is
  // the one thing already on every screen's top bar, and before v331 the space
  // under the field was empty — worse, any save elsewhere in the app fires
  // vault:save-state, which re-dispatches input here, so an untouched sheet
  // would repaint itself as «no results». Now the empty query has an answer.
  // The cups carry the Food hero's exact wording — literal +250/+500, fmtNum'd
  // totals — so the control a user already knows reads the same in both places,
  // including its −250 undo: a mis-tap here must not be fixable only by the
  // navigation this feature exists to remove.
  const waterBtn = (ml, label) => `<button type="button" class="btn btn-ghost ql-btn${ml < 0 ? ' ql-minus' : ''}" data-ql="water" data-ml="${ml}"
      aria-label="${escapeHtml(label)}">${ml < 0 ? icon('minus', 16) : icon('droplet', 18) + `<span class="num">+${Math.abs(ml)}</span>`}</button>`;
  const waterNow = () => `<span class="num" data-ql-now>${fmtNum(DB.water.get(todayISO()))}</span> / <span class="num">${fmtNum(DB.water.goal())}</span> ${t('unit_ml')}`;
  const quickLog = () => `<div class="ql">
      <h3>${t('ql_title')}</h3>
      <div class="cx-actions">
        ${waterBtn(250, t('water') + ' +250 ' + t('unit_ml'))}
        ${waterBtn(500, t('water') + ' +500 ' + t('unit_ml'))}
        ${waterBtn(-250, t('water_undo'))}
      </div>
      <p class="ql-now">${waterNow()}</p>
      <button type="button" class="btn btn-ghost ql-btn" data-ql="weight"><span class="icon-mirror">${icon('trendLine', 18)}</span><span>${t('bodyweight')}</span></button>
      <button type="button" class="btn btn-ghost ql-btn" data-ql="meal">${icon('meal', 18)}<span>${t('tab_bundles')}</span></button>
    </div>`;
  // Quick log sits OUTSIDE #cx-results, which is an aria-live region. A live
  // region is for results that arrive on their own; interactive controls inside
  // one get the whole block re-announced on every tap and on every background
  // save. Results stay live, the launcher does not.
  const modal = convenienceModal(`${cxHeader('cx_search')}<div class="cx-stack">
    <div class="search-wrap">${icon('search', 20)}<input class="input" id="cx-query" type="search" maxlength="160" autocomplete="off" placeholder="${escapeHtml(t('cx_query'))}" aria-label="${escapeHtml(t('cx_search'))}"></div>
    <div id="cx-quick" class="cx-stack">${quickLog()}</div>
    <div id="cx-results" class="cx-stack" aria-live="polite"></div></div>`);
  const input = modal.querySelector('#cx-query'), host = modal.querySelector('#cx-results');
  const quick = modal.querySelector('#cx-quick');
  // ONLY the number is rewritten, never the block: replacing it would destroy the
  // button under the user's thumb (focus fell to <body> on every tap) and
  // re-announce four controls for a changed digit. Called from the tap AND from
  // the save-state repaint, so a cup logged on the Food screen — or arriving in a
  // sync pull — still moves this number while the sheet is open.
  const syncWaterNow = () => {
    const cell = quick.querySelector('[data-ql-now]');
    if (cell) cell.textContent = fmtNum(DB.water.get(todayISO()));
  };
  // ONE delegated listener, bound once on a box that is never rewritten.
  quick.addEventListener('click', (event) => {
    const b = event.target.closest('[data-ql]');
    if (!b) return;
    if (owner !== Cloud.getLastUid()) { closeModal(); return; }
    if (b.dataset.ql === 'water') {
      DB.water.add(todayISO(), Number(b.dataset.ml) || 0);
      // ONLY the number is rewritten. Replacing the block would destroy the
      // button under the user's thumb — focus fell to <body> on every tap — and
      // re-announce four controls to a screen reader for a changed digit.
      syncWaterNow();
      // The running total is the confirmation INSIDE the sheet; the screen
      // behind it holds the same number and would otherwise keep the old one
      // until the user navigated away, which invites logging the cup twice.
      refreshCaller();
      return;
    }
    // Both REPLACE this sheet — openModal rewrites #modal-root — so there is
    // nothing to close first, and the focus anchor captured on the way in is
    // kept because the opener is inside the root openModal is about to rewrite.
    if (b.dataset.ql === 'weight') { openWeightSheet(); return; }
    if (b.dataset.ql === 'meal') { openSavedFoodPicker(todayISO(), refreshCaller, 'bundles'); }
  });
  const labels = {exercise:'exercises',food:'tab_saved_foods',meal:'cx_meals',recipe:'tab_recipes',session:'history',log:'food_history',date:'cx_date',catalog:'cx_catalog'};
  // A catalogue row names its dish and its figure (one serving, as a tap logs
  // it); the group heading already says where it comes from.
  // The serving is the preset's own Arabic words (Arabic-Indic figures) beside
  // fmtNum's Latin calories: one digit script per phrase (test-i18n rule 16),
  // so its figures are read in Latin here.
  const catalogSub = (p) => `<span class="num">${fmtNum(p.cal)}</span> ${t('cal')}${foodPresetServing(p) ? ' · ' + escapeHtml(latinDigits(foodPresetServing(p))) : ''}`;
  // Every other result OPENS something; this one logs a serving on one tap, so
  // it says so — a plus at its end (the picker's rows carry the same) and
  // «add» in the name a screen reader hears.
  const catalogAttrs = (r) => ` data-cat-result aria-label="${escapeHtml(t('add') + ' ' + r.name + ' · ' + fmtNum(r.preset.cal) + ' ' + t('cal'))}"`;
  const search = debounce(() => {
    if (!modal.isConnected) return;
    if (owner !== Cloud.getLastUid()) { host.textContent = ''; closeModal(); return; }
    const typing = !!input.value.trim();
    quick.hidden = typing;
    if (!typing) { host.innerHTML = ''; syncWaterNow(); return; }
    const aliases = Object.fromEntries(DB.exercises.list().map(ex => [ex.id, [exDisplayName(ex), EXERCISE_NAME_AR_FULL[ex.name] || '', EXERCISE_NAME_AR[ex.name] || '', t('cat_' + ex.category)].join(' ')]));
    const results = DB.search.query(input.value, aliases);
    const groups = [...new Set(results.map(r => r.type))];
    host.innerHTML = results.length ? groups.map(type => `<h3>${t(labels[type])}</h3>` + results.map((r,i) => ({r,i})).filter(({r}) => r.type === type).map(({r,i}) => `<button class="btn btn-ghost cx-result" data-result="${i}"${r.type === 'catalog' ? catalogAttrs(r) : ''}><strong>${escapeHtml(r.type === 'exercise' ? exDisplayName(DB.exercises.getById(r.id)) : (r.type === 'date' ? formatDate(r.name) : r.name))}</strong><span>${r.type === 'catalog' ? catalogSub(r.preset) : t(labels[r.type]) + (r.date ? ' · ' + escapeHtml(formatDate(r.date)) : '')}</span>${r.type === 'catalog' ? icon('plus', 16) : ''}</button>`).join('')).join('') : `<p>${t(/^\d{1,2}\/\d{1,2}$/.test(DB.search.normalize(input.value)) ? 'cx_ambiguous' : 'cx_empty')}</p>`;
    host.querySelectorAll('[data-result]').forEach(b => b.onclick = () => {
      if (owner !== Cloud.getLastUid()) { closeModal(); return; }
      const result = results[Number(b.dataset.result)]; closeModal();
      if (result.type === 'exercise') navigate('exercise-detail',{exerciseId:result.id});
      else if (result.type === 'session') { const session = DB.sessions.get(result.id); if (session) navigate('exercise-detail',{exerciseId:session.exerciseId}); }
      else if (result.type === 'date') openSearchDay(result.date);
      else if (result.type === 'log') navigate('foodlog',{date:result.date});
      else if (result.type === 'meal') { const meal = DB.mealBundles.list().find(x => x.id === result.id); if (meal) openMealEditor(meal); }
      else if (result.type === 'recipe') { const recipe = DB.recipes.list().find(x => x.id === result.id); if (recipe) openRecipeEditor(todayISO(),recipe); }
      else if (result.type === 'catalog') { const logged = logFoodPreset(todayISO(), result.preset); if (logged.ok) refreshCaller(); offerUndo(t('rec_logged').replace('{name}', result.name), logged); }
      else openFoodModal(result.id);
    });
  },150);
  input.addEventListener('input',search); input.focus();
}
window.addEventListener('vault:save-state', () => {
  const modal = document.querySelector('[data-convenience-owner]');
  // `|| ''` on BOTH sides (v419): a dataset value is always a string, and a
  // signed-out device's null owner became "null" — an owner that never matched,
  // so this closed every convenience sheet on every write.
  if (modal && modal.dataset.convenienceOwner !== (Cloud.getLastUid() || '')) { closeModal(); return; }
  document.getElementById('cx-query')?.dispatchEvent(new Event('input'));
});
function openSearchDay(date) {
  const modal = convenienceModal(`${cxHeader('cx_date')}<div class="cx-stack"><strong>${escapeHtml(formatDate(date))}</strong>
    <button class="btn btn-ghost" id="cx-day-food">${t('food_history')}</button>
    <button class="btn btn-ghost" id="cx-day-workout">${t('history')}</button></div>`);
  modal.querySelector('#cx-day-food').onclick = () => {closeModal();navigate('foodlog',{date});};
  modal.querySelector('#cx-day-workout').onclick = () => {closeModal();navigate('session-day',{date});};
}

async function openPreviousPrograms() {
  const owner = Cloud.getLastUid();
  const modal = convenienceModal(`${cxHeader('cx_plan_history')}<div id="cx-history" class="cx-stack"><p>${t('cx_loading')}</p></div>`);
  const host = modal.querySelector('#cx-history');
  try {
    const result = await Cloud.listPlanHistory();
    if (!modal.isConnected || owner !== Cloud.getLastUid()) return;
    if (!result.ok) { host.textContent = t('sc_error'); return; }
    host.innerHTML = result.rows.length ? result.rows.map((row,i) => `<button class="btn btn-ghost" data-history="${i}">${escapeHtml(formatDate(dayOfTimestamp(row.replaced_at)))} · ${escapeHtml(String(row.version))}</button>`).join('') : `<p>${t('cx_no_history')}</p>`;
    host.querySelectorAll('[data-history]').forEach(button => button.onclick = async () => {
      button.disabled = true;
      try {
        const preview = await Cloud.readPlanHistory(result.rows[Number(button.dataset.history)].id);
        if (!modal.isConnected || owner !== Cloud.getLastUid()) return;
        if (!preview.ok) { convenienceError(preview); return; }
        openPreviousProgramPreview(preview);
      } catch (_) { showToast(t('sc_error')); } finally { button.disabled = false; }
    });
  } catch (_) { if (modal.isConnected) host.textContent = t('sc_error'); }
}
function openPreviousProgramPreview(preview) {
  const plan = preview.plan;
  if (!plan || !Array.isArray(plan.cycle) || !plan.cycle.length || !plan.cycle.every(slot => slot && Array.isArray(slot.exerciseIds))) { showToast(t('cx_no_history')); return; }
  const expectedPlan = JSON.stringify(DB.plan.get()), exercises = DB.exercises.list();
  const expectedExercises = JSON.stringify(exercises.map(e => ({id:e.id,name:e.name,category:e.category})));
  const missing = [...new Set(plan.cycle.flatMap(slot => slot.exerciseIds))].filter(id => !exercises.some(e => e.id === id));
  const renderPlan = (value, catalog) => (value.cycle || []).map(slot => `<div class="cx-item"><strong>${escapeHtml(planDayName(slot.name))}</strong>${slot.exerciseIds.map(id => {
    const ex = catalog.find(e => e.id === id), target = slot.targets?.[id];
    return `<span>${escapeHtml(ex?.name || id)}${target ? ' · ' + escapeHtml([target.sets,target.reps,target.notes].filter(Boolean).join(' / ')) : ''}</span>`;
  }).join('')}</div>`).join('');
  const modal = convenienceModal(`${cxHeader('cx_plan_history')}<div class="cx-stack"><p>${t('cx_restore_hint')}</p>
    <details><summary>${t('program_title')}</summary>${renderPlan(DB.plan.get(),exercises)}</details>
    ${renderPlan(plan,preview.exercises)}<p>${(plan.trainingDays || []).map(d => escapeHtml(dayName(d,true))).join(' · ')}</p><p>${t('cx_date')}: ${escapeHtml(formatDate(todayISO()))}</p>
    ${missing.map((id,i) => `<label>${escapeHtml(preview.exercises.find(e => e.id === id)?.name || id)}<select class="input" data-map="${i}"><option value="">—</option><option value="new">${t('new_exercise')}</option>${exercises.map(e => `<option value="${escapeHtml(e.id)}">${escapeHtml(exDisplayName(e))}</option>`).join('')}</select></label>`).join('')}
    <label class="cx-row"><span>${t('cx_keep_exceptions')}</span><input type="checkbox" id="cx-keep-exceptions"></label>
    <p class="settings-hint">${escapeHtml([...(DB.plan.get().restDates || []),...(DB.plan.get().extraDates || [])].filter(d => d >= todayISO()).join(' · '))}</p>
    <button class="btn btn-primary" id="cx-restore-plan">${t('cx_restore')}</button></div>`);
  modal.querySelector('#cx-restore-plan').onclick = async event => {
    event.currentTarget.disabled = true;
    const button = event.currentTarget;
    try {
      if (!await Cloud.checkPlanRestoreVersion(preview.owner,preview.version)) { convenienceError({code:'STALE'}); return; }
      if (!modal.isConnected || preview.owner !== Cloud.getLastUid()) return;
      const mappings = Object.fromEntries([...modal.querySelectorAll('[data-map]')].map(input => [missing[Number(input.dataset.map)],input.value]));
      if (missing.some(id => !mappings[id])) { convenienceError({code:'VALIDATION'}); return; }
      if (DB.hasUserData() && !Cloud.snapshotLocal('pre-plan-restore')) { convenienceError({code:'WRITE_FAILED'}); return; }
      const result = DB.plan.restorePrevious({plan,exercises:preview.exercises,mappings,expectedPlan,expectedExercises,keepExceptions:modal.querySelector('#cx-keep-exceptions').checked});
      if (!result.ok) { convenienceError(result); return; }
      closeModal(); renderView(currentView); offerUndo(t('saved'),result);
    } catch (_) { showToast(t('sc_error')); } finally { button.disabled = false; }
  };
}
function renderSettings(el) {
  const prefs = DB.prefs.get();
  const currentTheme = normalizeTheme(prefs.theme);
  const currentLang = prefs.lang || 'en';

  el.innerHTML = `
    <div class="detail-top">
      <button class="back-btn" data-back aria-label="${escapeHtml(t('back'))}">${icon('back', 20)}</button>
      <div class="detail-top-title">${t('settings_title')}</div>
    </div>

    <div class="page-header">
      <div class="page-eyebrow">${icon('settings', 16)}</div>
      <h1 class="page-title">${t('settings_title')}</h1>
    </div>

    <section class="settings-group">
      <h2 class="settings-group-title">${t('set_g_account')}</h2>
      <div class="settings-section save-center" id="save-center">
        <div class="section-title">${t('sc_title')}</div>
        <div class="save-center-status" role="status" aria-live="polite" aria-atomic="true">
          <div class="save-center-row"><strong id="sc-device"></strong></div>
          <div class="save-center-row"><strong id="sc-cloud"></strong></div>
          <p id="sc-detail" hidden></p>
        </div>
        <p class="settings-hint" id="sc-time"></p>
        <button type="button" class="btn btn-ghost btn-block" id="sc-action"></button>
        <p class="settings-hint" id="sc-photos">${t('sc_photos')}</p>
      </div>

      ${(window.Cloud && Cloud.configured()) ? `
      <div class="settings-section" id="account-section">
        <div class="section-title" style="margin-top:0">${t('account')}</div>
        <div id="account-body">
          <button class="settings-action-row" style="cursor:default">
            <div class="settings-action-icon">${icon('globe', 20)}</div>
            <div class="settings-action-main">
              <div class="settings-action-title">${t('auth_checking')}</div>
            </div>
          </button>
        </div>
      </div>
      <div id="connector-slot"></div>` : ''}
    </section>

    <section class="settings-group">
      <h2 class="settings-group-title">${t('set_g_look')}</h2>
      <div class="settings-section">
        <div class="section-title"${(window.Cloud && Cloud.configured()) ? '' : ' style="margin-top:0"'}>${t('language')}</div>
        <div class="lang-toggle" role="radiogroup" aria-label="${escapeHtml(t('language'))}">
          <button class="lang-option ${currentLang === 'ar' ? 'active' : ''}" role="radio" aria-checked="${currentLang === 'ar'}" data-lang="ar">العربية</button>
          <button class="lang-option ${currentLang === 'en' ? 'active' : ''}" role="radio" aria-checked="${currentLang === 'en'}" data-lang="en">English</button>
        </div>
      </div>

      ${currentLang === 'ar' ? `
      <div class="settings-section">
        <div class="section-title">${t('translate_ex_title')}</div>
        <p class="settings-hint">${t('translate_ex_sub')}</p>
        <div class="lang-toggle" role="radiogroup" aria-label="${escapeHtml(t('translate_ex_title'))}">
          <button class="lang-option ${exNamesMode(prefs) === 'translit' ? 'active' : ''}" role="radio" aria-checked="${exNamesMode(prefs) === 'translit'}" data-translate-ex="translit">${t('translate_ex_on')}</button>
          <button class="lang-option ${exNamesMode(prefs) === 'ar' ? 'active' : ''}" role="radio" aria-checked="${exNamesMode(prefs) === 'ar'}" data-translate-ex="ar">${t('translate_ex_full')}</button>
          <button class="lang-option ${exNamesMode(prefs) === 'en' ? 'active' : ''}" role="radio" aria-checked="${exNamesMode(prefs) === 'en'}" data-translate-ex="en">${t('translate_ex_off')}</button>
        </div>
      </div>` : ''}

      <div class="settings-section">
        <div class="section-title">${t('theme')}</div>
        ${modeToggleHtml(currentTheme)}
      </div>

      <div class="settings-section">
        <div class="section-title">${t('boot_title')}</div>
        <!-- Four numbers from THIS launch, read off the phone rather than
             inferred from a desktop harness. Rendered as a plain line because
             it is a reading, not a control. -->
        <div class="settings-hint" id="boot-timing">${escapeHtml(bootTimingText())}</div>
      </div>

      <div class="settings-section">
        <div class="section-title">${t('text_size')}</div>
        <div class="unit-toggle" role="radiogroup" aria-label="${escapeHtml(t('text_size'))}">
          <button class="unit-option ${DB.prefs.textLg() ? '' : 'active'}" role="radio" aria-checked="${!DB.prefs.textLg()}" data-textlg="0">${t('text_size_normal')}</button>
          <button class="unit-option ${DB.prefs.textLg() ? 'active' : ''}" role="radio" aria-checked="${!!DB.prefs.textLg()}" data-textlg="1">${t('text_size_large')}</button>
        </div>
      </div>

      <div class="settings-section">
        <div class="section-title">${t('haptics')}</div>
        <div class="unit-toggle" role="radiogroup" aria-label="${escapeHtml(t('haptics'))}">
          <button class="unit-option ${DB.prefs.haptics() ? 'active' : ''}" role="radio" aria-checked="${!!DB.prefs.haptics()}" data-haptics="1">${t('haptics_on')}</button>
          <button class="unit-option ${DB.prefs.haptics() ? '' : 'active'}" role="radio" aria-checked="${!DB.prefs.haptics()}" data-haptics="0">${t('haptics_off')}</button>
        </div>
      </div>

      <div class="settings-section">
        <div class="section-title">${t('unit_label')}</div>
        <div class="unit-toggle" role="radiogroup" aria-label="${escapeHtml(t('unit_label'))}">
          <button class="unit-option ${(prefs.unit || 'kg') === 'kg' ? 'active' : ''}" role="radio" aria-checked="${(prefs.unit || 'kg') === 'kg'}" data-unit="kg">${t('kg_label')}</button>
          <button class="unit-option ${prefs.unit === 'lb' ? 'active' : ''}" role="radio" aria-checked="${prefs.unit === 'lb'}" data-unit="lb">${t('lb_label')}</button>
        </div>
      </div>
    </section>

    <section class="settings-group">
      <h2 class="settings-group-title">${t('set_g_remind')}</h2>
      <div class="settings-section">
        <div class="section-title">${t('health_section')}</div>
        <button class="settings-action-row" id="health-btn">
          <div class="settings-action-icon">${icon('heartPulse', 20)}</div>
          <div class="settings-action-main">
            <div class="settings-action-title">${t('health_connect')}</div>
            <div class="settings-action-sub">${t('health_connect_sub')}</div>
            <!-- The row is a STATUS, not a label: web / not installed / needs an update /
                 not connected / partly connected / connected + last sync. -->
            <div class="settings-action-sub health-status" id="health-status">${escapeHtml(window.Health && Health.statusText ? Health.statusText(Health.status()) : t('health_only_android'))}</div>
          </div>
        </button>
      </div>

      <div class="settings-section">
        <div class="section-title">${t('remind_title')}</div>
        <button class="settings-action-row" id="notifications-btn">
          <div class="settings-action-icon">${icon('bell', 20)}</div>
          <div class="settings-action-main">
            <div class="settings-action-title">${t('notif_settings_title')}</div>
            <div class="settings-action-sub">${(() => {
              const c = DB.notif.get().channels;
              const n = Object.keys(c).filter((k) => c[k].on).length;
              const unseen = (() => { try { return DB.notif.unseenCount(); } catch (_) { return 0; } })();
              const base = t('notif_settings_of').replace('{n}', fmtNum(n));
              return unseen ? base + ' · ' + escapeHtml(t('notif_unseen').replace('{n}', fmtNum(unseen))) : base;
            })()}</div>
          </div>
          ${(() => { try { return DB.notif.unseenCount() ? '<span class="ntfs-badge"></span>' : ''; } catch (_) { return ''; } })()}
          <span class="icon-mirror settings-action-chev">${icon('chevronRight', 16)}</span>
        </button>
      </div>
    </section>

    <!-- THE TWO GOALS (v410): the Cardio and Sleep heroes each carry a goal
         button, and the same sheet (openGoalModal, js/body.js) is reachable
         here so the 150 min / 8 h defaults read as settings, not verdicts. The
         row's sub IS the value — the sheet opens on it. -->
    <section class="settings-group">
      <h2 class="settings-group-title">${t('set_g_goals')}</h2>
      <div class="settings-section">
        <button class="settings-action-row" data-goal="cardio">
          <div class="settings-action-icon">${icon('heartPulse', 20)}</div>
          <div class="settings-action-main">
            <div class="settings-action-title">${t('cardio_goal_set')}</div>
            <div class="settings-action-sub"><span class="num">${fmtNum(DB.prefs.cardioGoal())}</span> ${t('unit_min')}</div>
          </div>
          <span class="icon-mirror settings-action-chev">${icon('chevronRight', 16)}</span>
        </button>
        <button class="settings-action-row" data-goal="sleep">
          <div class="settings-action-icon">${icon('moon', 20)}</div>
          <div class="settings-action-main">
            <div class="settings-action-title">${t('sleep_goal')}</div>
            <div class="settings-action-sub"><span class="num">${formatDuration(DB.prefs.sleepGoal())}</span></div>
          </div>
          <span class="icon-mirror settings-action-chev">${icon('chevronRight', 16)}</span>
        </button>
      </div>
    </section>

    <section class="settings-group">
      <h2 class="settings-group-title">${t('set_g_data')}</h2>
      <div class="settings-section">
        <div class="section-title">${t('shr_auto')}</div>
        <p class="settings-hint">${DB.prefs.autoShare() ? t('shr_auto_sub') : t('shr_auto_off_sub')}</p>
        <div class="unit-toggle" role="radiogroup" aria-label="${escapeHtml(t('shr_auto'))}">
          <button class="unit-option ${DB.prefs.autoShare() ? 'active' : ''}" role="radio" aria-checked="${!!DB.prefs.autoShare()}" data-auto-share="1">${t('shr_auto_on')}</button>
          <button class="unit-option ${DB.prefs.autoShare() ? '' : 'active'}" role="radio" aria-checked="${!DB.prefs.autoShare()}" data-auto-share="0">${t('shr_auto_off')}</button>
        </div>
      </div>

      <div class="settings-section">
        <div class="section-title">${t('set_history')}</div>
        <button class="btn btn-ghost btn-block" data-plan-history>${t('cx_plan_history')}</button>
        <button class="btn btn-ghost btn-block" data-recent-changes>${t('cx_recent')}</button>
      </div>

      <div class="settings-section">
        <button class="settings-action-row is-danger" id="reset-btn">
          <div class="settings-action-icon">${icon('refresh', 20)}</div>
          <div class="settings-action-main">
            <div class="settings-action-title">${t('reset_data')}</div>
            <div class="settings-action-sub">${t('reset_data_sub')}</div>
          </div>
        </button>
      </div>
    </section>

    <section class="settings-group">
      <h2 class="settings-group-title">${t('set_g_app')}</h2>
      <div class="settings-section">
        <button class="settings-action-row" id="feedback-btn">
          <div class="settings-action-icon icon-mirror">${icon('send', 20)}</div>
          <div class="settings-action-main">
            <div class="settings-action-title">${t('feedback_title')}</div>
            <div class="settings-action-sub">${t('feedback_sub')}</div>
          </div>
        </button>
      </div>

      <div class="settings-section">
        <div class="section-title">${t('about_title')}</div>
        <a class="settings-action-row" href="privacy.html?lang=${DB.prefs.get().lang === 'ar' ? 'ar' : 'en'}" target="_blank" rel="noopener">
          <div class="settings-action-icon">${icon('info', 20)}</div>
          <div class="settings-action-main">
            <div class="settings-action-title">${t('privacy_policy')}</div>
            <div class="settings-action-sub">${t('privacy_policy_sub')}</div>
          </div>
        </a>
      </div>
    </section>
  `;

  // Account (cloud sync) — populated async since the session check is async.
  updateSaveCenter();
  $('#sc-action', el)?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    const action = button.dataset.action;
    if (action === 'export') { exportBackupFile(); return; }
    if (action === 'login') { showAuthGate('in'); return; }
    if (action === 'review') { showConflictDialog(); return; }
    if (!window.Cloud || button.disabled) return;
    button.disabled = true;
    try {
      const result = await Cloud.resume({ force: true });
      if (result === 'pulled') refreshAfterSync();
      if (result === 'conflict') showConflictDialog();
      if (result === 'duplicate' || result === 'held') showDuplicateAccountDialog(result);
    } catch (_) { /* Cloud owns the failure state shown below. */ }
    finally { updateSaveCenter(); }
  });
  if (window.Cloud && Cloud.configured()) populateAccount(el);
  if (window.Cloud && Cloud.configured()) connectorFill(el);   // the Claude connector row: guarded, asked once per session

  // Exercise-name translation toggle (Arabic only)
  el.querySelectorAll('[data-translate-ex]').forEach((b) =>
    b.addEventListener('click', () => {
      DB.prefs.setExNames(b.dataset.translateEx);
      renderSettings(el);
      showToast(t('saved'));
    })
  );

  // Language buttons
  el.querySelectorAll('[data-lang]').forEach((b) =>
    b.addEventListener('click', () => {
      DB.prefs.setLang(b.dataset.lang);
      applyLang(b.dataset.lang);
      renderSettings(el);
    })
  );

  // Mode toggle — applies immediately, so the tap IS the preview.
  el.querySelectorAll('[data-theme]').forEach((b) =>
    b.addEventListener('click', () => {
      DB.prefs.setTheme(b.dataset.theme);
      applyTheme(b.dataset.theme);
      renderSettings(el);
    })
  );

  // Unit toggle
  el.querySelectorAll('[data-textlg]').forEach((b) =>
    b.addEventListener('click', () => {
      DB.prefs.setTextLg(b.dataset.textlg === '1');
      document.body.classList.toggle('text-lg', DB.prefs.textLg());
      renderSettings(el);
    })
  );

  el.querySelectorAll('[data-haptics]').forEach((b) =>
    b.addEventListener('click', () => {
      DB.prefs.setHaptics(b.dataset.haptics === '1');
      if (b.dataset.haptics === '1') buzz();   // answer the tap with the thing itself
      renderSettings(el);
    })
  );

  // Automatic recipe sharing (v420) — the first row of the set_g_data group, the
  // haptics row's shape with the hint the exercise-names row carries. The choice follows
  // the account. Turning it ON sends nothing by itself: the next render of Food
  // queues what is not published yet (autoShareBackfill, js/food.js); turning it
  // OFF is read by the engine before every request.
  el.querySelectorAll('[data-auto-share]').forEach((b) =>
    b.addEventListener('click', () => {
      DB.prefs.setAutoShare(b.dataset.autoShare === '1');
      renderSettings(el);
    })
  );

  el.querySelectorAll('[data-unit]').forEach((b) =>
    b.addEventListener('click', () => {
      DB.prefs.setUnit(b.dataset.unit);
      renderSettings(el);
    })
  );

  // Health Connect (provided by js/health.js — runs only inside the Android app)
  $('#health-btn', el)?.addEventListener('click', () => {
    if (window.Health && typeof window.Health.open === 'function') window.Health.open();
    else showToast(t('health_only_android'));
  });
  // Re-label the status row with a fresh availability + permission check.
  if (window.Health && Health.refreshStatus) {
    Health.refreshStatus().then((s) => { const st = el.querySelector('#health-status'); if (st) st.textContent = Health.statusText(s); }).catch(() => {});
  }

  $('#notifications-btn', el)?.addEventListener('click', () => navigate('notifications'));
  // The two goal rows open the body domain's one goal sheet; it repaints this view on save.
  el.querySelectorAll('[data-goal]').forEach((b) => b.addEventListener('click', () => openGoalModal(b.dataset.goal)));

  // Feedback / suggestions
  $('#feedback-btn', el)?.addEventListener('click', showFeedback);

  // ⚠️ THERE IS NO EXPORT OR IMPORT ROW IN SETTINGS, BY OWNER DECISION.
  // «شيل اي شي بيصدر بيانات عشان يكون المستخدم محكور عندي» — the browsable
  // route out of the app is gone, and its two handlers with it.
  //
  // exportBackupFile() SURVIVES, reachable from exactly two places, and neither
  // is portability:
  //   · showUnreadableDialog() — the stored blob will not parse, so the app is
  //     in READ-ONLY mode and this is the only action it offers. What it writes
  //     is the raw unreadable original, which importJSON() REFUSES by
  //     definition (v350), so it is not a file anyone can leave with.
  //   · the save centre, and only on `failed` — the device could not WRITE.
  // A user in either state is not choosing to go somewhere else; they are about
  // to lose everything. Deleting the rescue would not add lock-in, it would add
  // data loss. If that is wanted too, it is these two call sites.
  //
  // DB.importJSON() also survives and is NOT dead: cloud.js's applyRemote()
  // calls importRaw() on every pull, which is how a new device is restored.

  // Reset
  $('#reset-btn', el).addEventListener('click', () => {
    confirmDialog({
      title: t('reset_q'),
      text: t('reset_text'),
      confirmLabel: t('reset_confirm'),
      onConfirm: () => {
        DB.resetAll();
        const p = DB.prefs.get();
        applyTheme(p.theme || 'dark');
        applyLang(p.lang || 'en');
        navigate('home');
        showToast(t('deleted'));
      },
    });
  });

}

// ==========================================================================
// Chart + Variations helpers (used in exercise detail)
// ==========================================================================
function chartHtmlForExercise(exerciseId, sessions) {
  // Plot max weight across the most recent up to 10 sessions (chronological order)
  sessions = sessions || DB.sessions.listByExercise(exerciseId);
  if (sessions.length < 2) {
    return `
      <div class="chart-card">
        <div class="chart-head">
          <div class="chart-title">${t('progress_chart')}</div>
        </div>
        <div class="chart-empty">${t('no_chart_data')}</div>
      </div>
    `;
  }

  // sessions are sorted desc by date; reverse for chronological
  const points = sessions
    .slice(0, 10)
    .reverse()
    .map((s) => {
      const maxW = Math.max(0, ...s.sets.map((x) => x.weight));
      return { date: s.date, value: maxW };
    })
    .filter((p) => p.value > 0);

  if (points.length < 2) {
    return `
      <div class="chart-card">
        <div class="chart-head">
          <div class="chart-title">${t('progress_chart')}</div>
        </div>
        <div class="chart-empty">${t('no_chart_data')}</div>
      </div>
    `;
  }

  const W = 300, H = 100, PAD_X = 12, PAD_Y = 12;
  const min = Math.min(...points.map((p) => p.value));
  const max = Math.max(...points.map((p) => p.value));
  const span = max - min || 1;
  const stepX = (W - PAD_X * 2) / (points.length - 1);

  const coords = points.map((p, i) => ({
    x: PAD_X + i * stepX,
    y: PAD_Y + (H - PAD_Y * 2) * (1 - (p.value - min) / span),
    v: p.value,
  }));

  const pathD = coords.map((c, i) => (i === 0 ? `M ${c.x} ${c.y}` : `L ${c.x} ${c.y}`)).join(' ');
  const areaD = pathD + ` L ${coords[coords.length - 1].x} ${H - PAD_Y} L ${coords[0].x} ${H - PAD_Y} Z`;
  const dots = coords.map((c) => `<circle cx="${c.x}" cy="${c.y}" r="3" fill="var(--accent)"/>`).join('');

  const latest = points[points.length - 1].value;

  return `
    <div class="chart-card">
      <div class="chart-head">
        <div class="chart-title">${t('max_weight_per_session')}</div>
        <div class="chart-latest num">${fmtWeight(latest)} ${unitLabel()}</div>
      </div>
      <svg class="chart-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
        <defs>
          <linearGradient id="chart-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.45"/>
            <stop offset="100%" stop-color="var(--accent)" stop-opacity="0"/>
          </linearGradient>
        </defs>
        <path d="${areaD}" fill="url(#chart-grad)"/>
        <path d="${pathD}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        ${dots}
      </svg>
    </div>
  `;
}

// ==========================================================================
// PLANNER VIEW
// ==========================================================================
function renderPlanner(el) {
  const plan = DB.plan.get() || { mode: 'rotation', cycle: [], trainingDays: [], anchor: null };
  const cycle = plan.cycle || [];
  const trainingDays = plan.trainingDays || [];
  const exerciseById = Object.fromEntries(DB.exercises.list().map((e) => [e.id, e]));
  const dayOrder = weekOrder();   // storage.js WEEK_START — the same order as every strip

  // Training-day pills (which weekdays you train; the others are rest).
  const daysHtml = dayOrder.map((d) =>
    `<button type="button" class="schedule-day ${trainingDays.indexOf(d) !== -1 ? 'active' : ''}" aria-pressed="${trainingDays.indexOf(d) !== -1}" data-td="${d}">${escapeHtml(dayName(d, false))}</button>`
  ).join('');

  // The ordered CYCLE of workouts (Push → Pull → Legs …), rolled across days.
  const slotsHtml = cycle.length
    ? cycle.map((slot, i) => {
        const exObjs = (slot.exerciseIds || []).map((id) => exerciseById[id]).filter(Boolean);
        return `
          <div class="rot-slot" data-slot="${i}">
            <div class="rot-slot-head">
              <span class="rot-slot-num num">${fmtNum(i + 1)}</span>
              <span class="rot-slot-name">${escapeHtml(planDayName(slot.name) || t('workout_label'))}</span>
              <span class="rot-slot-meta">${fmtNum(exObjs.length)} ${exObjs.length === 1 ? t('exercise') : t('exercises')}</span>
              <span class="rot-slot-actions">
                <button type="button" class="icon-btn icon-btn-tile" data-up="${i}" aria-label="${t('move_up')}" ${i === 0 ? 'disabled' : ''}>↑</button>
                <button type="button" class="icon-btn icon-btn-tile" data-down="${i}" aria-label="${t('move_down')}" ${i === cycle.length - 1 ? 'disabled' : ''}>↓</button>
                <button type="button" class="icon-btn icon-btn-tile" data-edit="${i}" aria-label="${t('edit_workout')}">${icon('edit', 20)}</button>
              </span>
            </div>
      <div class="rot-slot-ex">${
              exObjs.length
                ? exObjs.map((ex) => `<span class="today-plan-chip">${escapeHtml(exDisplayName(ex))}</span>`).join('')
                : `<span class="planner-empty-hint">${t('empty_day_drop')}</span>`
            }</div>
            ${exObjs.length ? `<button type="button" class="btn btn-ghost btn-block rot-slot-targets" data-edit-targets="${i}">${t('pi_targets_edit')}</button>` : ''}
          </div>`;
      }).join('')
    : `<div class="planner-empty-hint" style="padding:16px 2px">${t('no_plan_today_sub')}</div>`;

  // Rolling preview — the next 7 days computed from the REAL rotation.
  const start = new Date(); start.setHours(12, 0, 0, 0);
  const previewHtml = Array.from({ length: 7 }).map((_, i) => {
    const d = new Date(start); d.setDate(start.getDate() + i);
    const iso = addDaysISO(todayISO(), i);
    const w = DB.plan.workoutForDate(d);
    return `
      <button type="button" class="schedule-prev-row ${w ? '' : 'rest'}" data-day-iso="${iso}">
        <span class="schedule-prev-day">${escapeHtml(dayName(d.getDay(), true))}</span>
        <span class="schedule-prev-arrow">${w ? '→' : ''}</span>
        <span class="schedule-prev-workout">${w ? escapeHtml(planDayName(w.name)) : t('rest_day')}</span>
      </button>`;
  }).join('');

  el.innerHTML = `
    <div class="detail-top">
      <button class="back-btn" data-back aria-label="${escapeHtml(t('back'))}">${icon('back', 20)}</button>
      <div class="detail-top-title">${t('planner_title')}</div>
    </div>

    <div class="page-header">
      <h1 class="page-title">${t('planner_title')}</h1>
    </div>

    <div style="display:flex;gap:8px;margin-bottom:16px">
      <button class="btn btn-primary" id="apply-template-btn" style="flex:1">${icon('plus', 20)} ${t('apply_template')}</button>
      ${cycle.length ? `<button class="btn btn-ghost" id="clear-plan-btn" aria-label="${escapeHtml(t('clear_plan'))}">${icon('trash', 20)}</button>` : ''}
    </div>

    <div class="rot-section">
      <div class="rot-section-title">${t('training_days')}</div>
      <div class="schedule-days">${daysHtml}</div>
    </div>

    <div class="rot-section">
      <div class="rot-section-title">${t('rotation_cycle')}</div>
      <div class="rot-slots">${slotsHtml}</div>
      <button class="btn btn-ghost btn-block" id="add-slot-btn" style="margin-top:10px">${icon('plus', 20)} ${t('add_workout')}</button>
    </div>

    <div class="rot-section">
      <div class="rot-section-title">${t('rotation_preview')}</div>
      <div class="schedule-preview">${previewHtml}</div>
    </div>
  `;

  const importButton = document.createElement('button');
  importButton.type = 'button';
  importButton.className = 'btn btn-ghost btn-block plan-import-entry';
  importButton.innerHTML = `${icon('camera', 20)} ${t('pi_title')}`;
  $('#apply-template-btn', el)?.parentElement.after(importButton);
  importButton.addEventListener('click', openPlanImageImport);
  el.querySelectorAll('[data-edit-targets]').forEach((b) => b.onclick = () => openPlanTargetsEditor(Number(b.dataset.editTargets)));
  $('#apply-template-btn', el)?.addEventListener('click', openTemplatesModal);
  $('#add-slot-btn', el)?.addEventListener('click', () => openSlotEditorModal(null));
  // Tap a day in the rolling preview → open/log that day's session.
  el.querySelector('.schedule-preview')?.addEventListener('click', (e) => {
    const row = e.target.closest('[data-day-iso]');
    if (row) navigate('session-day', { date: row.dataset.dayIso });
  });

  $('#clear-plan-btn', el)?.addEventListener('click', () => {
    confirmDialog({
      title: t('clear_plan_q'),
      text: t('clear_plan_text'),
      confirmLabel: t('clear_plan'),
      onConfirm: () => { DB.plan.clearAll(); showToast(t('plan_cleared')); renderPlanner(el); },
    });
  });

  // Toggle a training weekday.
  el.querySelectorAll('[data-td]').forEach((b) =>
    b.addEventListener('click', () => {
      const d = Number(b.dataset.td);
      const set = new Set(DB.plan.get().trainingDays || []);
      if (set.has(d)) set.delete(d); else set.add(d);
      DB.plan.setTrainingDays([...set]);
      renderPlanner(el);
    })
  );
  // Reorder / edit a cycle slot.
  el.querySelectorAll('[data-up]').forEach((b) =>
    b.addEventListener('click', () => { DB.plan.moveSlot(Number(b.dataset.up), Number(b.dataset.up) - 1); renderPlanner(el); })
  );
  el.querySelectorAll('[data-down]').forEach((b) =>
    b.addEventListener('click', () => { DB.plan.moveSlot(Number(b.dataset.down), Number(b.dataset.down) + 1); renderPlanner(el); })
  );
  el.querySelectorAll('[data-edit]').forEach((b) =>
    b.addEventListener('click', () => openSlotEditorModal(Number(b.dataset.edit)))
  );
}

// Photo import is a disposable draft until the explicit reviewed save. No DB
// writes occur during image processing, model analysis, matching or editing.
function openPlanImageImport() {
  const baseline = JSON.stringify(DB.plan.get());
  const hasPlan = !!DB.plan.get().cycle.length;
  const library = DB.exercises.list();
  // The app's one Arabic fold (DB.search.fold), then exact: punctuation and
  // spaces do not count. This was a partial copy of the fold — no ى, ة or ٱ.
  const norm = (v) => DB.search.fold(v).replace(/[^\p{L}\p{N}]/gu, '');
  const match = (name) => {
    const q = norm(name);
    const hits = q ? library.filter((e) => [e.name, EXERCISE_NAME_AR[e.name], EXERCISE_NAME_AR_FULL[e.name]].some((n) => n && norm(n) === q)) : [];
    return hits.length === 1 ? hits[0].id : ''; // ambiguous names always need a choice
  };
  // THE PAGES (v424): the schedule may come as several photos or ONE PDF, read
  // as one schedule. Each page is { kind: 'image', dataUrl, thumb, image } —
  // the full-size picture (the review's lightbox), the tile's small one, and
  // the JPEG the Worker gets — or the one { kind: 'pdf', name, size, image }
  // (the file whole, base64; no rendering, no library). The two kinds never
  // mix: a PDF picked replaces the photos, a photo picked replaces the PDF, and
  // one pick holding both is refused. Up to PI_MAX_PAGES photos; a PDF of PI_PDF_MAX bytes at most —
  // 6 MB, which is the Worker's 8,000,000 base64 characters exactly — and
  // its first bytes «%PDF» (JVBERi in base64, the Worker's own test).
  const PI_MAX_PAGES = 6, PI_PDF_MAX = 6000000;
  let pages = [], days = null, controller = null, serial = 0, busy = false, reading = false;
  let mode = hasPlan ? 'append' : 'replace', confirmed = false;
  const weekdays = new Set(DB.plan.get().trainingDays || []);
  let ownerId;
  const overlay = openModal(`
    <div class="modal-header"><div class="modal-title">${t('pi_title')}</div>
      <button type="button" class="icon-btn icon-btn-tile" data-pi-close aria-label="${escapeHtml(t('close'))}">${icon('close', 20)}</button></div>
    <div class="plan-import-body"></div>`, { dismissible: false });
  const body = overlay.querySelector('.plan-import-body');
  // Back navigation, logout or another modal can remove this overlay too.
  const observer = new MutationObserver(() => {
    if (!overlay.isConnected) { serial++; controller?.abort(); pages = []; observer.disconnect(); }
  });
  observer.observe(document.getElementById('modal-root'), { childList: true });
  overlay.querySelector('[data-pi-close]').onclick = () => { serial++; controller?.abort(); closeModal(); };
  const showError = (message) => {
    const error = body.querySelector('[data-pi-error]');
    if (error) { error.textContent = message; error.hidden = false; error.focus(); }
  };
  const rowHtml = (row, d, r) => {
    const key = `pi-${d}-${r}`;
    return `<div class="plan-import-row" data-pi-row="${r}">
      <div class="plan-import-row-head"><span class="num">${fmtNum(r + 1)}</span><div>
        <button type="button" class="icon-btn icon-btn-tile" data-pi-row-up="${d}:${r}" aria-label="${escapeHtml(t('move_up'))}" ${r === 0 ? 'disabled' : ''}>${icon('arrowUp', 18)}</button>
        <button type="button" class="icon-btn icon-btn-tile" data-pi-remove="${d}:${r}" aria-label="${escapeHtml(t('delete'))}">${icon('trash', 18)}</button></div></div>
      <label class="form-label" for="${key}-name">${t('pi_source_name')}</label>
      <input id="${key}-name" data-field="name" value="${escapeHtml(row.name)}" maxlength="100" dir="auto" required>
      <label class="form-label" for="${key}-match">${t('pi_match')}</label>
      <select id="${key}-match" data-field="exerciseId" required>
        <option value="">${t('pi_choose')}</option>
        <option value="new" ${row.exerciseId === 'new' ? 'selected' : ''}>${t('pi_new')}</option>
        ${library.map((e) => `<option value="${escapeHtml(e.id)}" ${row.exerciseId === e.id ? 'selected' : ''}>${escapeHtml(exDisplayName(e))}</option>`).join('')}
      </select>
      <div data-pi-category ${row.exerciseId === 'new' ? '' : 'hidden'}>
        <label class="form-label" for="${key}-category">${t('category')}</label>
        <select id="${key}-category" data-field="category">${EXERCISE_CATEGORIES.map((c) => `<option value="${escapeHtml(c)}" ${row.category === c ? 'selected' : ''}>${escapeHtml(categoryLabel(c))}</option>`).join('')}</select>
      </div>
      <div class="plan-import-targets">
        <div><label class="form-label" for="${key}-sets">${t('sets')}</label><input id="${key}-sets" data-field="sets" inputmode="numeric" value="${row.sets == null ? '' : escapeHtml(String(row.sets))}" maxlength="2" placeholder="${t('pi_missing')}"></div>
        <div><label class="form-label" for="${key}-reps">${t('pi_reps')}</label><input id="${key}-reps" data-field="reps" value="${escapeHtml(row.reps)}" maxlength="50" dir="auto" placeholder="${t('pi_missing')}"></div>
      </div>
      <label class="form-label" for="${key}-notes">${t('pi_notes')}</label>
      <textarea id="${key}-notes" data-field="notes" rows="2" maxlength="240" dir="auto">${escapeHtml(row.notes)}</textarea>
    </div>`;
  };
  // One tile per page, in reading order: the thumbnail with its number, or the
  // PDF's glyph, name and size (MB, one decimal, Latin digits; never «0»). With
  // `live` the tile carries its remove button; the review's source does not —
  // there the photo is a button that opens the page full size in the lightbox
  // (pi_review_hint asks for every workout to be checked against the source,
  // and a 96 px cover-cropped tile cannot be read; v309 showed the one photo
  // at 320 px). A tile draws the small `thumb`; the full `dataUrl` is for the
  // lightbox alone, so a redraw never re-serialises megabytes into 96 px boxes.
  const pageTile = (p, i, live) => {
    const n = fmtNum(i + 1);
    const label = escapeHtml(t('pi_page').replace('{n}', n));
    const remove = live ? `<button type="button" class="plan-import-page-remove" data-pi-drop="${i}" aria-label="${escapeHtml(t('pi_remove_page').replace('{n}', n))}" ${busy ? 'disabled' : ''}>${icon('close', 16)}</button>` : '';
    if (p.kind === 'pdf') {
      const mb = fmtNum(Math.max(0.1, Math.round(p.size / 1e5) / 10));
      return `<div class="plan-import-page plan-import-file" data-pi-page="${i}">${icon('columns', 24)}<div class="plan-import-file-text"><span class="plan-import-file-name" dir="auto">${escapeHtml(p.name)}</span><span class="plan-import-file-size"><span class="num">${mb}</span> ${t('rx_mb')}</span></div>${remove}</div>`;
    }
    const img = live ? `<img src="${p.thumb}" alt="${label}">` : `<button type="button" class="plan-import-page-view" data-pi-view="${i}" aria-label="${label}"><img src="${p.thumb}" alt=""></button>`;
    return `<div class="plan-import-page" data-pi-page="${i}">${img}<span class="plan-import-page-num num">${n}</span>${remove}</div>`;
  };
  const stripHtml = (live) => `<div class="plan-import-pages">${pages.map((p, i) => pageTile(p, i, live)).join('')}</div>`;
  function draw() {
    if (!overlay.isConnected) return;
    if (!days) {
      body.innerHTML = `<p class="modal-subtitle">${t('pi_intro')}</p>
        ${pages.length ? stripHtml(true) : `<div class="plan-import-placeholder" aria-hidden="true">${icon('camera', 40)}</div>`}
        <div class="plan-import-actions">
          <button type="button" class="btn btn-ghost" data-pi-pick ${busy ? 'disabled' : ''}>${t('pi_pick_images')}</button>
          <button type="button" class="btn btn-ghost" data-pi-camera ${busy ? 'disabled' : ''}>${icon('camera', 20)} ${t('take_photo')}</button>
        </div>
        <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf,.pdf" multiple data-pi-file hidden>
        <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" data-pi-cam-file hidden>
        <p class="plan-import-hint">${t('pi_privacy')}</p><p class="plan-import-hint">${t('pi_limits')}</p>
        <p data-pi-error role="alert" tabindex="-1" class="plan-import-error" hidden></p>
        <p role="status" aria-live="polite" class="plan-import-hint">${busy ? t('pi_read_hint') : ''}</p>
        <button type="button" class="btn btn-primary btn-block" data-pi-read ${!pages.length || busy ? 'disabled' : ''}>${busy ? (reading ? t('pi_reading') : t('pi_preparing')) : t('pi_read')}</button>`;
      body.querySelector('[data-pi-pick]').onclick = () => body.querySelector('[data-pi-file]').click();
      body.querySelector('[data-pi-camera]').onclick = () => body.querySelector('[data-pi-cam-file]').click();
      body.querySelectorAll('input[type=file]').forEach((input) => input.onchange = () => pick(Array.from(input.files)));
      body.querySelectorAll('[data-pi-drop]').forEach((b) => b.onclick = () => {
        const i = Number(b.dataset.piDrop);
        pages.splice(i, 1); draw();
        // The finger stays where it was: the tile now in that place, else the picker.
        (body.querySelector(`[data-pi-drop="${Math.min(i, pages.length - 1)}"]`) || body.querySelector('[data-pi-pick]'))?.focus();
      });
      body.querySelector('[data-pi-read]').onclick = read;
      return;
    }
    body.innerHTML = `<p class="modal-subtitle">${t('pi_review_hint')}</p>
      <details class="plan-import-source"><summary>${t('pi_source')}</summary>${stripHtml(false)}</details>
      <form data-pi-form novalidate>
      ${days.map((day, d) => `<section class="plan-import-day" data-pi-day="${d}">
        <div class="plan-import-day-head"><span class="num">${fmtNum(d + 1)}</span>
          <label class="sr-only" for="pi-day-${d}">${t('workout_label')}</label><input id="pi-day-${d}" data-day-name value="${escapeHtml(day.name)}" maxlength="80" dir="auto" required>
          <button type="button" class="icon-btn icon-btn-tile" data-pi-up="${d}" aria-label="${t('move_up')}" ${d === 0 ? 'disabled' : ''}>↑</button>
          <button type="button" class="icon-btn icon-btn-tile" data-pi-drop-day="${d}" aria-label="${t('pi_remove_day')}">${icon('trash', 18)}</button></div>
        ${day.exercises.map((row, r) => rowHtml(row, d, r)).join('')}
        <button type="button" class="btn btn-ghost btn-block" data-pi-add="${d}" ${day.exercises.length >= 20 ? 'disabled' : ''}>${icon('plus', 18)} ${t('pi_add_row')}</button>
      </section>`).join('')}
      <button type="button" class="btn btn-ghost btn-block" data-pi-add-day ${days.length >= 14 ? 'disabled' : ''}>${icon('plus', 18)} ${t('add_workout')}</button>
      <div class="rot-section"><div class="rot-section-title">${t('training_days')}</div>
        <div class="schedule-days">${weekOrder().map((d) => `<button type="button" class="schedule-day ${weekdays.has(d) ? 'active' : ''}" data-pi-weekday="${d}" aria-pressed="${weekdays.has(d)}">${escapeHtml(dayName(d, true))}</button>`).join('')}</div></div>
      ${hasPlan ? `<label class="form-label" for="pi-mode">${t('pi_how')}</label><select id="pi-mode"><option value="append" ${mode === 'append' ? 'selected' : ''}>${t('pi_append')}</option><option value="replace" ${mode === 'replace' ? 'selected' : ''}>${t('pi_replace')}</option></select>
        <label class="plan-import-confirm" ${mode === 'replace' ? '' : 'hidden'}><input type="checkbox" data-pi-confirm ${confirmed ? 'checked' : ''}>${t('pi_replace_confirm')}</label>` : ''}
      <p data-pi-error role="alert" tabindex="-1" class="plan-import-error" hidden></p>
      <div class="plan-import-save"><button type="submit" class="btn btn-primary btn-block" data-pi-save>${t('pi_save')}</button></div>
      </form>`;
    overlay.querySelector('.modal-title').textContent = t('pi_review');
    // A source tile opens its page FULL SIZE (the same bytes the Worker read).
    body.querySelectorAll('[data-pi-view]').forEach((b) => b.onclick = () => {
      const i = Number(b.dataset.piView), p = pages[i];
      if (p && p.dataUrl) openImageLightbox(p.dataUrl, t('pi_page').replace('{n}', fmtNum(i + 1)));
    });
    body.querySelector('[data-pi-form]').oninput = (event) => {
      const target = event.target;
      const section = target.closest('[data-pi-day]');
      if (!section) return;
      const day = days[Number(section.dataset.piDay)];
      if (target.hasAttribute('data-day-name')) day.name = target.value;
      const rowEl = target.closest('[data-pi-row]');
      if (!rowEl || !target.dataset.field) return;
      const row = day.exercises[Number(rowEl.dataset.piRow)];
      const field = target.dataset.field;
      row[field] = field === 'sets' ? planSetsInput(target.value) : target.value;
      if (field === 'exerciseId') rowEl.querySelector('[data-pi-category]').hidden = target.value !== 'new';
    };
    body.querySelectorAll('[data-pi-remove]').forEach((b) => b.onclick = () => {
      const [d, r] = b.dataset.piRemove.split(':').map(Number); days[d].exercises.splice(r, 1); draw();
    });
    body.querySelectorAll('[data-pi-row-up]').forEach((b) => b.onclick = () => {
      const [d, r] = b.dataset.piRowUp.split(':').map(Number), rows = days[d].exercises;
      [rows[r - 1], rows[r]] = [rows[r], rows[r - 1]]; draw();
    });
    body.querySelectorAll('[data-pi-add]').forEach((b) => b.onclick = () => { days[Number(b.dataset.piAdd)].exercises.push({ name: '', sets: null, reps: '', notes: '', exerciseId: 'new', category: 'Other' }); draw(); });
    body.querySelector('[data-pi-add-day]').onclick = () => { days.push({ name: '', exercises: [] }); draw(); };
    body.querySelectorAll('[data-pi-drop-day]').forEach((b) => b.onclick = () => { days.splice(Number(b.dataset.piDropDay), 1); draw(); });
    body.querySelectorAll('[data-pi-up]').forEach((b) => b.onclick = () => {
      const d = Number(b.dataset.piUp); [days[d - 1], days[d]] = [days[d], days[d - 1]]; draw();
    });
    body.querySelectorAll('[data-pi-weekday]').forEach((b) => b.onclick = () => {
      const d = Number(b.dataset.piWeekday); weekdays.has(d) ? weekdays.delete(d) : weekdays.add(d);
      b.classList.toggle('active', weekdays.has(d)); b.setAttribute('aria-pressed', weekdays.has(d));
    });
    const modeInput = body.querySelector('#pi-mode');
    if (modeInput) modeInput.onchange = () => { mode = modeInput.value; confirmed = false; draw(); };
    const check = body.querySelector('[data-pi-confirm]');
    if (check) check.onchange = () => { confirmed = check.checked; };
    body.querySelector('[data-pi-form]').onsubmit = saveDraft;
  }
  // The file whole as a data URL — a PDF is sent as it is, never rendered here.
  const readDataUrl = (file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('read failed'));
    reader.readAsDataURL(file);
  });
  const isPdf = (file) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
  const isImage = (file) => ['image/jpeg', 'image/png', 'image/webp'].includes(file.type);
  // A pick is a LIST (the file input takes several; the camera hands one), read
  // in order, one page at a time and cancellable (the `serial` token). The
  // whole pick is refused before any work when a file is neither a photo nor a
  // PDF, or a PDF is over the cap, or photos and a PDF (or two PDFs) come
  // together (pi_mixed — the loop below replaces as it goes, so it would keep
  // whichever came last and drop the rest unsaid); photos past the sixth are
  // left out and said so (pi_too_many) once the rest are in.
  async function pick(list) {
    const files = Array.isArray(list) ? list.filter(Boolean) : [];
    if (!files.length) return;
    const token = ++serial;
    if (files.some((f) => !isPdf(f) && (!isImage(f) || f.size > 15 * 1024 * 1024))) { showError(t('pi_bad_file')); return; }
    if (files.some((f) => isPdf(f) && f.size > PI_PDF_MAX)) { showError(t('pi_pdf_big')); return; }
    if (files.some(isPdf) && (files.some(isImage) || files.filter(isPdf).length > 1)) { showError(t('pi_mixed')); return; }
    busy = true; draw();
    let over = false;
    try {
      for (const file of files) {
        if (isPdf(file)) {
          const dataUrl = await readDataUrl(file);
          if (token !== serial || !overlay.isConnected) return;
          const data = dataUrl.slice(dataUrl.indexOf(',') + 1);
          if (!data.startsWith('JVBERi')) throw new Error(t('pi_bad_file'));
          pages = [{ kind: 'pdf', name: String(file.name || 'PDF'), size: file.size, image: { mimeType: 'application/pdf', data } }];
        } else {
          if (pages.filter((p) => p.kind === 'image').length >= PI_MAX_PAGES) { over = true; continue; }
          if (!window.FoodAI?.processImage) throw new Error(t('pi_unavailable'));
          // Documents need more detail than a food thumbnail. Keep the existing
          // Worker's 1.4 MB base64 limit by retrying compression locally if needed.
          let pic = await FoodAI.processImage(file, 1800, 0.85);
          if (pic.image.data.length > 1400000) pic = await FoodAI.processImage(file, 1600, 0.7);
          if (pic.image.data.length > 1400000) throw new Error(t('pi_bad_file'));
          // The tile's own picture: a second pass at 192 px (~10 KB), so the
          // strip never carries the full-size JPEG — that one is for the
          // lightbox and the Worker alone.
          const small = await FoodAI.processImage(file, 192, 0.6);
          if (token !== serial || !overlay.isConnected) return;
          const kept = pages.filter((p) => p.kind === 'image');   // a photo replaces a PDF
          if (kept.length >= PI_MAX_PAGES) { over = true; continue; }
          pages = kept.concat({ kind: 'image', dataUrl: pic.dataUrl, thumb: small.dataUrl, image: pic.image });
        }
        draw();
      }
      busy = false; draw();
      if (over) showError(t('pi_too_many'));
    } catch (_) {
      if (token !== serial || !overlay.isConnected) return;
      busy = false; draw(); showError(t('pi_bad_file'));
    }
  }
  async function read() {
    if (!pages.length || busy) return;
    busy = true; reading = true; draw();
    controller = new AbortController();
    const token = ++serial;
    // One photo waits 45 s as before; several pages, or a PDF, are a longer
    // read — 85 s: past the Worker's three attempts of 25 s each (75 s was that
    // sum exactly, so a third attempt's answer was always thrown away), and
    // under foodai.js's own 90 s deadline on the request. The node suite's
    // deadline block reads both numbers from this line.
    const long = pages.length > 1 || pages[0].kind === 'pdf';
    const timer = setTimeout(() => controller?.abort(), long ? 85000 : 45000);
    try {
      if (!window.FoodAI?.analyzePlanPages) throw new Error(t('pi_unavailable'));
      ownerId = (await Cloud.getSession())?.user?.id;
      if (!ownerId) throw new Error(t('ai_err_signin'));
      const result = await FoodAI.analyzePlanPages(pages.map((p) => p.image), controller.signal);
      if (token !== serial || !overlay.isConnected) return;
      if (!Array.isArray(result.days) || !result.days.length) throw new Error(t('pi_empty'));
      if (result.days.length > 14 || result.days.some((d) => !d || !Array.isArray(d.exercises) || d.exercises.length > 20)) throw new Error(t('pi_unavailable'));
      const text = (v, max) => typeof v === 'string' ? v.slice(0, max) : '';
      // A name the library does not hold is a NEW exercise (category Other),
      // preselected — most read names arrive unmatched, and each used to wait
      // for a tap before Save would take the draft (v426). The user may still
      // pick a library exercise in its place.
      days = result.days.map((d) => ({ name: text(d.name, 80), exercises: d.exercises.map((r) => ({
        name: text(r?.name, 100), sets: Number.isInteger(r?.sets) && r.sets > 0 && r.sets <= 20 ? r.sets : null,
        reps: text(r?.reps, 50), notes: text(r?.notes, 240), exerciseId: match(r?.name) || 'new', category: 'Other',
      })) }));
      busy = false; draw(); overlay.querySelector('.modal')?.scrollTo(0, 0);
    } catch (error) {
      if (token !== serial || !overlay.isConnected) return;
      busy = false; draw();
      const message = error.name === 'AbortError' ? t('pi_timeout') : window.FoodAI ? FoodAI.friendlyErr(error) : t('pi_unavailable');
      showError(message === t('ai_error') ? t('pi_error') : message);
    } finally { clearTimeout(timer); reading = false; }
  }
  // A refusal says WHERE (v426): the store's `at` — day and row 1-based, the
  // numbers the review prints — becomes ONE line, and the finger lands on that
  // field: the day's name, the row's name or sets, or the weekday strip. A
  // fault with no place gets the one general line. The figures go in through
  // fmtNum (digits only), so the replacement can never hold a `$`.
  const refuse = (at) => {
    const d = at && at.day, r = at && at.row, field = at && at.field;
    let key = 'pi_invalid', target = null;
    if (field === 'trainingDays') { key = 'pi_err_days'; target = body.querySelector('[data-pi-weekday]'); }
    else if (field === 'name' && d && !r) { key = 'pi_err_day_name'; target = body.querySelector(`#pi-day-${d - 1}`); }
    else if (field === 'name' && d && r) { key = 'pi_err_row_name'; target = body.querySelector(`#pi-${d - 1}-${r - 1}-name`); }
    else if (field === 'sets' && d && r) { key = 'pi_err_sets'; target = body.querySelector(`#pi-${d - 1}-${r - 1}-sets`); }
    let message = t(key);
    if (d) message = message.replace('{n}', fmtNum(d));
    if (r) message = message.replace('{m}', fmtNum(r));
    showError(message);
    if (target) target.focus();
  };
  // THE SAME EXERCISE TWICE IN ONE WORKOUT is merged by the store (sets summed,
  // reps from the first, notes joined). The sheet knows the pair before Save —
  // the same library exercise, or names that are one by DB.search.fold, the
  // store's own rule — and notes it on the SECOND row, so the merged notes say
  // why. On a copy of the draft: a refused save leaves the review as it was.
  const resolveKey = (row) => {
    if (library.some((e) => e.id === row.exerciseId)) return row.exerciseId;
    const key = DB.search.fold(row.name);
    const hit = library.find((e) => DB.search.fold(e.name) === key);
    return hit ? hit.id : 'new:' + key;
  };
  const noted = () => days.map((day) => {
    const seen = new Set();
    return { name: day.name, exercises: day.exercises.map((row) => {
      const copy = { ...row }, key = resolveKey(row);
      if (seen.has(key)) {
        const base = String(copy.notes || '').trim(), notes = base ? base + ' · ' + t('pi_merged_note') : t('pi_merged_note');
        if (notes.length <= 240) copy.notes = notes;
      }
      seen.add(key);
      return copy;
    }) };
  });
  async function saveDraft(event) {
    event.preventDefault();
    if (busy) return;
    if (hasPlan && mode === 'replace' && !confirmed) { showError(t('pi_confirm_needed')); return; }
    if (!weekdays.size) { refuse({ field: 'trainingDays' }); return; }
    if (!days.length) { refuse(); return; }
    busy = true;
    const button = body.querySelector('[data-pi-save]'); button.disabled = true;
    try {
      if ((await Cloud.getSession())?.user?.id !== ownerId) { showError(t('ai_err_signin')); return; }
      if (!overlay.isConnected) return;
      const result = DB.plan.importImagePlan({ days: noted(), trainingDays: [...weekdays], append: mode === 'append', expectedPlan: baseline });
      if (!result.ok) {
        if (result.reason === 'changed') showError(t('pi_changed'));
        else if (result.reason === 'storage') showError(t('pi_storage'));
        else refuse(result.at);
        return;
      }
      closeModal(); navigate('planner'); showToast(t('pi_saved'));
    } catch (_) { showError(t('pi_storage')); }
    finally { busy = false; if (button.isConnected) button.disabled = false; }
  }
  draw();
}

function planSetsInput(value) {
  const digits = String(value).trim().replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) - (c <= '٩' ? 0x660 : 0x6f0)));
  return digits === '' ? null : /^\d+$/.test(digits) ? Number(digits) : NaN;
}

function planTargetHtml(target) {
  if (!target || (!target.sets && !target.reps && !target.notes)) return '';
  return `<div class="plan-target"><div class="plan-import-hint">${t('pi_target')}</div>
    <div>${target.sets ? `${t('sets')}: <span class="num">${fmtNum(target.sets)}</span>` : ''}${target.sets && target.reps ? ' · ' : ''}${target.reps ? `${t('pi_reps')}: ${escapeHtml(target.reps)}` : ''}</div>
    ${target.notes ? `<p>${escapeHtml(target.notes)}</p>` : ''}</div>`;
}

function openPlanTargetsEditor(index) {
  const baseline = JSON.stringify(DB.plan.get());
  const slot = DB.plan.get().cycle[index];
  if (!slot) return;
  const exercises = slot.exerciseIds.map((id) => DB.exercises.getById(id)).filter(Boolean);
  const overlay = openModal(`<div class="modal-header"><div class="modal-title">${t('pi_targets_edit')}</div><button class="icon-btn icon-btn-tile" data-close>${icon('close', 20)}</button></div>
    <form data-target-form>${exercises.map((ex, i) => {
      const p = slot.targets?.[ex.id] || {};
      return `<div class="plan-import-row" data-target-id="${escapeHtml(ex.id)}"><div class="form-label">${escapeHtml(exDisplayName(ex))}</div>
        <div class="plan-import-targets"><div><label class="form-label" for="pt-${i}-sets">${t('sets')}</label><input id="pt-${i}-sets" data-sets inputmode="numeric" maxlength="2" value="${p.sets || ''}"></div>
        <div><label class="form-label" for="pt-${i}-reps">${t('pi_reps')}</label><input id="pt-${i}-reps" data-reps dir="auto" maxlength="50" value="${escapeHtml(p.reps || '')}"></div></div>
        <label class="form-label" for="pt-${i}-notes">${t('pi_notes')}</label><textarea id="pt-${i}-notes" data-notes dir="auto" maxlength="240">${escapeHtml(p.notes || '')}</textarea></div>`;
    }).join('')}<p class="plan-import-error" role="alert" data-target-error hidden></p>
      <button type="submit" class="btn btn-primary btn-block">${t('save')}</button></form>`);
  overlay.querySelector('[data-target-form]').onsubmit = (event) => {
    event.preventDefault();
    const entries = [...overlay.querySelectorAll('[data-target-id]')].map((row) => [row.dataset.targetId, {
      sets: planSetsInput(row.querySelector('[data-sets]').value), reps: row.querySelector('[data-reps]').value.trim(), notes: row.querySelector('[data-notes]').value.trim(),
    }]);
    const valid = entries.every(([, p]) => p.sets === null || (Number.isInteger(p.sets) && p.sets >= 1 && p.sets <= 20));
    const result = valid ? DB.plan.setSlotTargets(index, Object.fromEntries(entries), baseline) : { ok: false, reason: 'invalid' };
    if (!result.ok) {
      const error = overlay.querySelector('[data-target-error]'); error.hidden = false;
      error.textContent = result.reason === 'changed' ? t('pi_changed') : result.reason === 'storage' ? t('pi_storage') : t('pi_invalid'); return;
    }
    closeModal(); navigate('planner'); showToast(t('pi_saved'));
  };
}

function openTemplatesModal() {
  const cards = WORKOUT_TEMPLATES.map((tmpl) => `
    <div class="compare-card" style="margin-bottom:8px">
      <div class="compare-card-title">${tmplDisplayName(tmpl)}</div>
      <div style="font-size:var(--fs-meta);color:var(--text-mute);margin-bottom:10px">${t('tmpl_desc_' + tmpl.id.replace(/-/g, '_'))} · <span class="num">${fmtNum(tmpl.days.length)}</span> ${t('workouts_label')}</div>
      <div style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:12px">
        ${tmpl.days.map((d) => `<span class="today-plan-chip">${escapeHtml(planDayName(d.name))}</span>`).join('')}
      </div>
      <button class="btn btn-primary btn-block" data-apply="${tmpl.id}">${t('apply')}</button>
    </div>
  `).join('');

  // Admin-curated "ready-made plans" (server preset_plans), additive to the
  // built-in templates above. Empty/offline → this whole block renders nothing.
  const serverCards = SERVER_PRESET_PLANS.map((tmpl) => `
    <div class="compare-card" style="margin-bottom:8px">
      <div class="compare-card-title">${escapeHtml(tmpl.name)} <span class="today-plan-chip" style="margin-inline-start:6px">${t('preset_badge')}</span></div>
      <div style="font-size:var(--fs-meta);color:var(--text-mute);margin-bottom:10px">${tmpl.description ? escapeHtml(tmpl.description) + ' · ' : ''}<span class="num">${fmtNum(tmpl.days.length)}</span> ${t('workouts_label')}</div>
      <div style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:12px">
        ${tmpl.days.map((d) => `<span class="today-plan-chip">${escapeHtml(planDayName(d.name))}</span>`).join('')}
      </div>
      <button class="btn btn-primary btn-block" data-apply-server="${tmpl.id}">${t('apply')}</button>
    </div>
  `).join('');

  openModal(`
    <div class="modal-header">
      <div>
        <div class="modal-title">${t('templates_title')}</div>
      </div>
      <button class="icon-btn icon-btn-tile" data-close>${icon('close', 20)}</button>
    </div>
    ${cards}
    ${serverCards ? `<div class="modal-subtitle" style="margin:14px 0 8px">${t('ready_made_section')}</div>${serverCards}` : ''}
  `);

  document.querySelectorAll('[data-apply]').forEach((b) =>
    b.addEventListener('click', () => {
      const tmpl = WORKOUT_TEMPLATES.find((x) => x.id === b.dataset.apply);
      if (!tmpl) return;
      openScheduleModal(tmpl);
    })
  );
  document.querySelectorAll('[data-apply-server]').forEach((b) =>
    b.addEventListener('click', () => {
      const tmpl = SERVER_PRESET_PLANS.find((x) => x.id === b.dataset.applyServer);
      if (!tmpl) return;
      openScheduleModal(tmpl);
    })
  );
}

// Step 2 of applying a template: let the user choose which weekdays are
// training days (the rest stay empty). The template's workouts are distributed
// across the chosen days IN ORDER, cycling if there are more training days than
// workouts (e.g. 5 chosen days with a 3-workout PPL → Push, Pull, Legs, Push,
// Pull). Defaults are seeded from the classic heuristic for the workout count.
function openScheduleModal(tmpl) {
  const workouts = tmpl.days;           // [{ name, exercises:[names] }]
  const M = workouts.length;
  const dayOrder = weekOrder();   // storage.js WEEK_START — the same order as every strip
  const defaults = M <= 3 ? [1, 3, 5]
    : M === 4 ? [1, 2, 4, 5]
    : M === 5 ? [1, 2, 3, 4, 5]
    : M === 6 ? [0, 1, 2, 3, 4, 5]
    : weekOrder();   // seven days a week: all of them, in the week's order
  const training = new Set(defaults);

  function renderPreview() {
    const box = $('#schedule-preview');
    if (!box) return;
    // Roll the cycle across the next 7 days from today (rest days skip) — shows
    // the continuous rotation the way it will actually run.
    const M = workouts.length;
    const start = new Date(); start.setHours(12, 0, 0, 0);
    let elapsed = 0;
    const rows = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(start); d.setDate(start.getDate() + i);
      const isTraining = training.has(d.getDay());
      const w = (isTraining && M) ? workouts[elapsed % M] : null;
      if (isTraining) elapsed++;
      rows.push(`
        <div class="schedule-prev-row ${w ? '' : 'rest'}">
          <span class="schedule-prev-day">${escapeHtml(dayName(d.getDay(), true))}</span>
          <span class="schedule-prev-arrow">${w ? '→' : ''}</span>
          <span class="schedule-prev-workout">${w ? escapeHtml(planDayName(w.name)) : t('rest_day')}</span>
        </div>`);
    }
    box.innerHTML = rows.join('');
    const count = $('#schedule-count');
    if (count) count.textContent = fmtNum(training.size);
    const applyBtn = $('#schedule-apply');
    if (applyBtn) applyBtn.disabled = training.size === 0;
  }

  const overlay = openModal(`
    <div class="modal-header">
      <div>
        <div class="modal-title">${t('schedule_title')}</div>
        <div class="modal-subtitle">${tmplDisplayName(tmpl)} · <span id="schedule-count" class="num">${fmtNum(training.size)}</span> ${t('schedule_days_label')}</div>
      </div>
      <button class="icon-btn icon-btn-tile" data-close>${icon('close', 20)}</button>
    </div>

    <p class="schedule-hint">${t('schedule_hint')}</p>
    <div class="schedule-days">
      ${dayOrder.map((d) => `<button type="button" class="schedule-day ${training.has(d) ? 'active' : ''}" aria-pressed="${training.has(d)}" data-day="${d}">${escapeHtml(dayName(d, false))}</button>`).join('')}
    </div>

    <div class="schedule-preview" id="schedule-preview"></div>

    <div class="form-actions">
      <button type="button" class="btn btn-ghost" data-close>${t('cancel')}</button>
      <button type="button" class="btn btn-primary" id="schedule-apply">${t('apply')}</button>
    </div>
  `);

  if (!overlay) return;   // a dialog that must be answered is up; this one was refused
  renderPreview();

  // THIS sheet's seven days only. A document-wide [data-day] also bound Home's
  // week-rail chips, which carry an ISO date there: a tap on one with this sheet
  // open added NaN to the training set and lit the chip behind the sheet.
  overlay.querySelectorAll('.schedule-day[data-day]').forEach((b) =>
    b.addEventListener('click', () => {
      const d = Number(b.dataset.day);
      if (training.has(d)) training.delete(d); else training.add(d);
      setChosen(b, training.has(d));
      renderPreview();
    })
  );

  $('#schedule-apply').addEventListener('click', () => {
    if (training.size === 0) return;
    // A plan that holds exercises is somebody's work — its names, its order,
    // its imported targets, today's place in it — and Apply replaces all of it
    // in one tap. It asks first, as clearing the plan always has.
    if ((DB.plan.get().cycle || []).some((s) => (s.exerciseIds || []).length)) {
      confirmDialog({ title: t('replace_plan_q'), text: t('replace_plan_text'), confirmLabel: t('apply'), onConfirm: applySchedule });
      return;
    }
    applySchedule();
  });
  function applySchedule() {
    const byName = Object.fromEntries(DB.exercises.list().map((e) => [e.name, e]));
    // Build the ordered CYCLE (Push, Pull, Legs…) — no longer pinned to weekdays.
    const cycle = workouts.map((w) => {
      const ids = [];
      (w.exercises || []).forEach((nm) => {
        const ex = byName[nm];
        if (ex) { ids.push(ex.id); if (!ex.inMyList) DB.exercises.setInMyList(ex.id, true); }
      });
      return { name: w.name, exerciseIds: ids };
    });
    const trainingDays = dayOrder.filter((d) => training.has(d));
    DB.plan.setRotation({ cycle, trainingDays, anchor: todayISO() });
    closeModal();
    // A single decisive "apply" → save and return to Home, where the new plan
    // shows on the hero. (Don't strand the user in a sub-screen.) The toast
    // comes AFTER the navigate, which hides any toast it finds.
    navigate('home');
    showToast(t('template_applied'));
  }
}

// Edit ONE workout in the rotation cycle. slotIdx = number (edit cycle[i]) or
// null/undefined (create a new workout appended to the cycle). onAdd switches
// the library sheet to one view-level pick, bypassing that plan save entirely.
function openSlotEditorModal(slotIdx, onAdd) {
  const cycle = (DB.plan.get() || {}).cycle || [];
  const isNew = (slotIdx == null || slotIdx < 0 || !cycle[slotIdx]);
  const slot = isNew ? { name: '', exerciseIds: [] } : cycle[slotIdx];
  const addOnly = typeof onAdd === 'function';
  // Ordered list of picked exercise ids — the order IS the exercise order the
  // user will train in (guided mode walks it top-to-bottom), so it's reorderable.
  let pickedOrder = addOnly ? [] : [...(slot.exerciseIds || [])];
  const hasPick = (id) => pickedOrder.indexOf(id) !== -1;
  let dayLabel = slot.name || '';
  let pickerQuery = '';
  let pickerCategory = 'All';

  const allExercises = DB.exercises.list();
  const exById = Object.fromEntries(allExercises.map((e) => [e.id, e]));

  function renderPickerList() {
    const container = $('#picker-list');
    if (!container) return;
    let list = allExercises;
    if (pickerCategory !== 'All') list = list.filter((e) => e.category === pickerCategory);
    if (pickerQuery) list = list.filter((e) => exMatchesQuery(e, pickerQuery));

    container.innerHTML = list.map((ex) => {
      const imgUrl = exerciseImgSrc(ex);
      // Small square thumbnail: the real exercise photo (remote dataset or a
      // custom image) sits on top of an initials fallback; if the photo fails
      // to load it removes itself and the initials show through.
      return `
      <button type="button" class="picker-row ${hasPick(ex.id) ? 'picked' : ''}" data-pick="${escapeHtml(ex.id)}">
        <span class="picker-row-thumb" data-cat="${escapeHtml(ex.category)}">
          <span class="picker-row-thumb-fallback">${escapeHtml(initialsOf(exDisplayName(ex)))}</span>
          ${imgUrl ? `<img src="${escapeHtml(imgUrl)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}
        </span>
        <span class="picker-row-name">${escapeHtml(exDisplayName(ex))}</span>
        <span class="picker-row-check">${icon('check', 16)}</span>
      </button>
    `;
    }).join('');

    container.querySelectorAll('[data-pick]').forEach((b) =>
      b.addEventListener('click', () => {
        const id = b.dataset.pick;
        if (addOnly) {
          onAdd(id);
          closeModal();
          renderView(currentView);
          return;
        }
        const at = pickedOrder.indexOf(id);
        if (at !== -1) pickedOrder.splice(at, 1);   // unpick
        else pickedOrder.push(id);                  // pick → appended to the end
        b.classList.toggle('picked');
        // Live count in the sheet header — the chosen list itself is on the
        // previous screen, so this is the only feedback that a tap registered.
        const c = document.getElementById('picker-count');
        if (c) c.textContent = fmtNum(pickedOrder.length);
      })
    );
  }

  // The ordered list of chosen exercises, with ↑/↓ reorder + remove. This is
  // what sets the training order for the day (used as-is by guided mode).
  function renderChosenList() {
    const wrap = $('#chosen-wrap');
    if (!wrap) return;
    if (!pickedOrder.length) { wrap.innerHTML = ''; return; }
    const rows = pickedOrder.map((id, i) => {
      const ex = exById[id];
      const nm = ex ? exDisplayName(ex) : id;
      return `
        <div class="chosen-row" data-chosen="${escapeHtml(id)}">
          <span class="chosen-num num">${fmtNum(i + 1)}</span>
          <span class="chosen-name">${escapeHtml(nm)}</span>
          <span class="chosen-actions">
            <button type="button" class="icon-btn icon-btn-tile" data-ord-up="${i}" aria-label="${t('move_up')}" ${i === 0 ? 'disabled' : ''}>${icon('arrowUp', 20)}</button>
            <button type="button" class="icon-btn icon-btn-tile" data-ord-down="${i}" aria-label="${t('move_down')}" ${i === pickedOrder.length - 1 ? 'disabled' : ''}>${icon('arrowDown', 20)}</button>
            <button type="button" class="icon-btn icon-btn-tile chosen-del" data-ord-del="${escapeHtml(id)}" aria-label="${t('delete')}">${icon('close', 20)}</button>
          </span>
        </div>`;
    }).join('');
    wrap.innerHTML = `
      <label class="form-label">${t('exercise_order')}</label>
      <div class="chosen-list">${rows}</div>`;

    wrap.querySelectorAll('[data-ord-up]').forEach((b) =>
      b.addEventListener('click', () => {
        const i = Number(b.dataset.ordUp);
        if (i > 0) { const tmp = pickedOrder[i - 1]; pickedOrder[i - 1] = pickedOrder[i]; pickedOrder[i] = tmp; renderChosenList(); }
      })
    );
    wrap.querySelectorAll('[data-ord-down]').forEach((b) =>
      b.addEventListener('click', () => {
        const i = Number(b.dataset.ordDown);
        if (i < pickedOrder.length - 1) { const tmp = pickedOrder[i + 1]; pickedOrder[i + 1] = pickedOrder[i]; pickedOrder[i] = tmp; renderChosenList(); }
      })
    );
    wrap.querySelectorAll('[data-ord-del]').forEach((b) =>
      b.addEventListener('click', () => {
        const at = pickedOrder.indexOf(b.dataset.ordDel);
        if (at !== -1) pickedOrder.splice(at, 1);
        renderChosenList();
        renderPickerList();   // reflect the unpick in the picker below
      })
    );
  }

  // ---- the exercise picker, as its OWN bottom sheet -------------------------
  //
  // It used to be a section crammed into the bottom of this same modal. That
  // forced THREE nested scroll areas (modal / chosen list / picker list) inside a
  // modal that could not itself scroll — a ~4,600px list squeezed into ~140px,
  // which is why the sheet felt stuck, rows collided with the action bar, and the
  // "remove" button ended up hidden behind exercise thumbnails.
  //
  // As a separate sheet each screen owns one scroll axis and the standard .modal
  // slide-up animation is reused, so it matches every other sheet in the app.
  function openPickerSheet() {
    const catPills = ['All', ...EXERCISE_CATEGORIES]
      .map((f) => `<button type="button" class="filter-pill ${f === pickerCategory ? 'active' : ''}" role="radio" aria-checked="${f === pickerCategory}" data-pick-cat="${escapeHtml(f)}">${escapeHtml(t('cat_' + f, f))}</button>`)
      .join('');

    openModal(`
      <div class="modal-header">
        <div>
          <div class="modal-title">${t('pick_exercises')}</div>
          <div class="modal-subtitle" id="picker-count">${fmtNum(pickedOrder.length)}</div>
        </div>
        <button class="icon-btn icon-btn-tile" id="picker-back" aria-label="${escapeHtml(t('back'))}">${icon('close', 20)}</button>
      </div>
      <div class="search-wrap" style="margin-bottom:8px">
        ${icon('search', 20)}
        <input type="search" id="picker-search" placeholder="${t('search_exercises')}" aria-label="${escapeHtml(t('search_exercises'))}">
      </div>
      <div class="filter-bar" style="margin: 0 0 10px" role="radiogroup" aria-label="${escapeHtml(t('category'))}">${catPills}</div>
      <div class="picker-list" id="picker-list"></div>
      <div class="form-actions sticky-actions">
        <button type="button" class="btn btn-primary btn-block" id="picker-done">${t('done')}</button>
      </div>
    `);

    renderPickerList();
    // A six-letter query otherwise rebuilds this whole list six times — and the
    // list can carry a few hundred entries, some with base64 photos, so each
    // rebuild re-parses a large HTML string and re-decodes those data URIs.
    const renderPickerSearch = debounce(renderPickerList, 150);
    $('#picker-search').addEventListener('input', (e) => {
      pickerQuery = e.target.value;
      renderPickerSearch();
    });
    document.querySelectorAll('[data-pick-cat]').forEach((b) =>
      b.addEventListener('click', () => {
        pickerCategory = b.dataset.pickCat;
        document.querySelectorAll('[data-pick-cat]').forEach((x) =>
          setChosen(x, x.dataset.pickCat === pickerCategory));
        renderPickerList();
      })
    );
    // Plan edits return to the editor because its name/order changes are still
    // unsaved; a view-level picker has no editor state to return to.
    const back = () => addOnly ? closeModal() : openEditor();
    $('#picker-back').addEventListener('click', back);
    $('#picker-done').addEventListener('click', back);
  }

  function openEditor() {
    openModal(`
      <div class="modal-header">
        <div>
          <div class="modal-title">${escapeHtml(planDayName(dayLabel) || t('add_workout'))}</div>
          <!-- On a NEW slot the title already says "Add workout" (the name is
               empty, so the title falls back to the same key) — echoing it here
               printed the identical sentence twice and made the sheet read as
               broken. The subtitle now carries the one thing a first-time user
               actually needs: what the two steps are. -->
          <div class="modal-subtitle">${isNew ? t('slot_editor_sub_new') : t('edit_workout')}</div>
        </div>
        <button class="icon-btn icon-btn-tile" data-close aria-label="${escapeHtml(t('close'))}">${icon('close', 20)}</button>
      </div>

      <div class="form-group">
        <label class="form-label">${t('name')}</label>
        <input type="text" id="day-name" maxlength="80" placeholder="${t('workout_name_ph')}" value="${escapeHtml(dayLabel)}">
      </div>

      <div class="form-group" id="chosen-wrap"></div>

      <button type="button" class="btn btn-ghost btn-block" id="open-picker">${icon('plus', 16)} ${t('pick_exercises')}</button>

      <div class="form-actions sticky-actions">
        ${isNew ? '' : `<button type="button" class="btn btn-ghost day-rest-btn" id="day-clear-btn">${icon('trash', 16)} ${t('remove_workout')}</button>`}
        <button type="button" class="btn btn-primary" id="day-save-btn">${t('save')}</button>
      </div>
    `);

    renderChosenList();
    $('#day-name').addEventListener('input', (e) => { dayLabel = e.target.value; });
    $('#open-picker').addEventListener('click', openPickerSheet);
    // A whole workout in one tap, so the toast carries its Undo: removeSlot is
    // one write over the plan, today's place in the rotation included.
    $('#day-clear-btn')?.addEventListener('click', () => {
      const result = isNew ? null : DB.plan.removeSlot(slotIdx);
      if (result && !result.ok) { convenienceError(result); return; }
      closeModal();
      renderView(currentView);
      if (!offerUndo(t('day_cleared'), result)) showToast(t('day_cleared'));
    });
    $('#day-save-btn').addEventListener('click', onSave);
  }

  function onSave() {
    const ids = [...pickedOrder];   // preserve the user's chosen order
    // A new workout with no name and no exercises saves nothing, so it does
    // not say «saved».
    if (isNew && !ids.length && !dayLabel.trim()) { closeModal(); return; }
    const name = dayLabel.trim() || 'Workout';
    // Auto-add picked exercises to the user's Train list
    ids.forEach((id) => {
      const ex = DB.exercises.getById(id);
      if (ex && !ex.inMyList) DB.exercises.setInMyList(id, true);
    });
    if (isNew) {
      if (ids.length || dayLabel.trim()) {
        DB.plan.addSlot(name);
        DB.plan.setSlotExercises((DB.plan.get().cycle || []).length - 1, ids);
      }
    } else {
      DB.plan.setSlotName(slotIdx, name);
      DB.plan.setSlotExercises(slotIdx, ids);
    }
    closeModal();
    showToast(t('day_saved'));
    renderView(currentView);
  }

  if (addOnly) openPickerSheet();
  else openEditor();
}

// ==========================================================================
// SESSION DAY — log all the day's exercises in one page
// ==========================================================================
// Tapping a day in the Planner opens this view. It shows every exercise
// scheduled for that day as its own session card with inline reps/weight
// inputs. Saving a card writes a session for the chosen date — overwriting
// any existing session for the same exercise+date so the card stays a
// single source of truth for that day's training.
function renderSessionDay(el) {
  // The DATE drives everything (continuous rotation): resolve the workout for the
  // selected date + which cycle slot it is (for add/remove edits). The day
  // arrives on ctx.date and the date picker writes it back there (contract 67).
  if (!viewContext.date) viewContext.date = todayISO();
  const sdDateObj = new Date(viewContext.date + 'T12:00:00');
  const dow = sdDateObj.getDay();   // header label = the selected date's weekday
  const day = DB.plan.workoutForDate(sdDateObj);
  const slotIdx = day ? ((DB.plan.get().cycle || []).indexOf(day)) : -1;
  const exerciseById = Object.fromEntries(DB.exercises.list().map((e) => [e.id, e]));
  // sdOnly narrows the day to a subset — the "least effort" route out of the
  // rest-day sheet. It is a VIEW filter, not a plan edit: the cycle slot still
  // holds every exercise, so tomorrow's plan and the planner are untouched, and
  // leaving the screen drops the filter with the rest of viewContext.
  const sdOnly = Array.isArray(viewContext.sdOnly) ? viewContext.sdOnly : null;
  const planIds = (day?.exerciseIds || []);
  // On a day the rotation calls REST there is no plan to narrow, yet the rest
  // sheet's "train a lagging muscle" route still has to put exercises on screen
  // — and a lagging muscle is by definition one the plan does not contain, so
  // it could never have been found by filtering. sdOnly starts as a FILTER over
  // the plan when there is one, but view-level additions can be outside that
  // plan and append after its selected ids. On a rest day the list is the whole
  // selection. Either way no slot is edited.
  //
  // With no selection the list is the DAY AS LOGGED (dayIds): the plan, a
  // logged substitute in the place of what it replaced, and every other
  // exercise with a session on the date after them. The calendar opens this
  // screen on the day a cell lights, and it used to show only what the
  // CURRENT rotation puts there — so the training that lit a day before the
  // plan's anchor, or on a day the rotation now calls rest, was on no card.
  const sdIds = sdOnly
    ? planIds.filter((id) => sdOnly.includes(id)).concat(sdOnly.filter((id) => !planIds.includes(id)))
    : dayIds(planIds, loggedOn(viewContext.date));
  const exObjs = sdIds.map((id) => exerciseById[id]).filter(Boolean);

  // Per-exercise local state for unsaved edits. Persists across re-renders
  // until the user navigates away.
  if (!viewContext.sdState) viewContext.sdState = {};
  const sdState = viewContext.sdState;

  // The page's own unit: an arriving ctx.unit, else the preference, switchable per page.
  viewContext.unit = (viewContext.unit || DB.prefs.get().unit) === 'lb' ? 'lb' : 'kg';   // printed raw below: 'kg' or 'lb' by construction

  // The page's own unit through ui.js's one rule (contract 66).
  function modalConvertForDisplay(kg) { return toDisplayWeight(kg, viewContext.unit); }
  function modalConvertToKg(value) { return toStoredKg(value, viewContext.unit); }

  // Find the existing logged session for an exercise on the chosen date (if any)
  function todaySessionFor(exId) {
    return DB.sessions
      .listByExercise(exId)
      .find((s) => s.date === viewContext.date);
  }

  // Initialize state for an exercise the first time it's rendered: today's
  // session when it is already logged → otherwise EMPTY rows hinting the next
  // target (nxtFor, v434) → otherwise blank rows, as many as the plan says.
  function initState(exId) {
    // An untouched, unlogged card is asked AGAIN on every render (v434): its
    // ghosts are a computed target, and the history under them can change while
    // the page is up — a session logged or deleted on the exercise page and
    // reached by Back — and so can the unit (a target is computed in the unit
    // the bar is loaded in: 62.5 kg is 137.8 lb, the next pound plate is 140).
    // A card with typing on it (`dirty`) or a logged one keeps its state.
    if (sdState[exId] && !sdState[exId].dirty && !sdState[exId].savedSessionId) delete sdState[exId];
    if (sdState[exId]) {
      const cached = sdState[exId];
      // Re-validate a cached savedSessionId: the session may have been deleted
      // from the exercise-detail screen while we were away. Dropping the stale
      // id prevents a silent no-op "update" (data loss) and a false logged pill.
      if (cached.savedSessionId && !DB.sessions.get(cached.savedSessionId)) {
        cached.savedSessionId = null;
      }
      // The mirror case, and the dangerous one: a session APPEARED while we were
      // away. Guided mode logs through its own commitExercise, and the run's back
      // arrow returns here with the SAME context object, so this cache still says
      // "not logged" and still holds the values pre-filled from last week. The
      // card would then show those old sets with a live Save button, and Save
      // resolves the session by date — overwriting the workout just logged.
      // Adopt the row: its values too when the card is clean, its id alone when
      // the user has an unsaved edit here (their typing is not ours to discard,
      // but the screen must stop claiming the day is unlogged).
      if (!cached.savedSessionId) {
        const fresh = todaySessionFor(exId);
        if (fresh) {
          if (!cached.dirty) cached.sets = fresh.sets.map((s) => ({ reps: s.reps, weight: s.weight, saved: { ...s } }));
          cached.savedSessionId = fresh.id;
        }
      }
      return cached;
    }
    const today = todaySessionFor(exId);
    // `saved` carries the stored set, so a save EDITS it (see the Save handler).
    if (today) {
      sdState[exId] = { sets: today.sets.map((s) => ({ reps: s.reps, weight: s.weight, saved: { ...s } })), savedSessionId: today.id, dirty: false };
      return sdState[exId];
    }
    // THE GHOSTS ARE THE NEXT TARGET (v434), and they are still GHOSTS, never
    // values (v375): last time's numbers once arrived as real input values, so
    // one tap on Save logged every row as a performed set — typing ONE set and
    // saving wrote TWO. The save path drops a row with no reps and no weight, so
    // taking the whole card is a deliberate tap on its fill button, never a side
    // effect of saving. The rows follow the plan's set count, as the run does;
    // `nx` is what the card's one line reads (null: no rule applies and the
    // ghosts are last time's own figures; state `first`: no ghosts at all).
    const got = nxtFor(exId, viewContext.date, viewContext.unit, day?.targets?.[exId]);
    sdState[exId] = {
      sets: got.rows.map((g) => ({ reps: '', weight: '', phReps: g.reps, phWeight: g.weight, ...(g.sug ? { phSug: true } : {}) })),
      savedSessionId: null, dirty: false, nx: got.nx,
    };
    return sdState[exId];
  }

  // REORDERING BEFORE THE GUIDED RUN. The run walks exObjs in order, so the
  // order the user sets here IS the order they will be taken through. It edits
  // the PLAN's cycle slot, not a view-local copy, so it persists to tomorrow's
  // session too — reordering is a decision about the workout, not about today.
  //
  // Hidden when there is nothing to reorder (one exercise), when the day is not
  // a real cycle slot (slotIdx -1, e.g. a date before the plan's anchor), and
  // when the list is FILTERED by sdOnly — the "least effort" route shows a
  // subset, and moving an item inside a subset cannot express a full-plan order.
  // The sheet orders the SLOT, so it is the slot that must hold more than one:
  // the day can also carry training logged off it (dayIds), which the sheet
  // does not list and a reorder must never write into the cycle.
  const canReorder = slotIdx >= 0 && planIds.filter((id) => exerciseById[id]).length > 1 && !sdOnly;
  // A card that is on the day only because it was LOGGED there (dayIds) has no
  // slot or selection to be removed from — a remove would do nothing, so it
  // has none. Its session is edited or deleted like any other.
  const onDay = (id) => planIds.includes(id) || (!!sdOnly && sdOnly.includes(id));

  // The first-time sentence is said ONCE per page for each range it names, on
  // the first card that needs it: three new exercises must not print the same
  // two lines three times, but a card whose plan says 6–8 is not answered by a
  // sentence about 8–12.
  const firstSaid = new Set();
  function renderExerciseCard(ex) {
    const st = initState(ex.id);
    const url = exerciseImgSrc(ex);
    const machineSvg = ex.machineType ? machineSvgFor(ex.machineType) : '';
    const isLogged = !!st.savedSessionId;
    // Show Save when the user edited (dirty) OR when an unlogged card is
    // pre-filled with real values (from last workout) so it can be confirmed
    // without a throwaway edit. A brand-new empty card stays clean.
    const hasValues = st.sets.some((s) => (Number(s.reps) || 0) > 0 || (Number(s.weight) || 0) > 0);
    // Offered only while there is something to confirm: a ghost to take and no
    // figure of your own yet. It is not a shortcut past the numbers, it is the
    // zero-effort path the pre-filled values used to provide by accident.
    const hasGhosts = !isLogged && !hasValues && st.sets.some((s) => (Number(s.phReps) || 0) > 0 || (Number(s.phWeight) || 0) > 0);
    const showSave = st.dirty || (!isLogged && hasValues);
    // THE CARD'S ONE LINE (v434). Unlogged: why the grey figures are what they
    // are. Logged: the next target — a figure the card cannot show otherwise,
    // and what a first day ends on. Never a figure the rows already print.
    let lineHtml = '';
    if (isLogged) {
      const after = nxtAfter(ex.id, viewContext.date, viewContext.unit, day?.targets?.[ex.id]);
      if (after && after.w > 0) lineHtml = escapeHtml(t('nxt_after')).replace('{f}', () => `<span class="num" dir="ltr">${escapeHtml(nxtFigure(after, viewContext.unit))}</span>`);
      else if (after && after.r > 0) lineHtml = escapeHtml(t('nxt_after_bw')).replace('{r}', () => `<span class="num" dir="ltr">${escapeHtml(nxtReps(after, viewContext.unit))}</span>`);
    } else if (st.nx) {
      const said = st.nx.state !== 'first' ? '' : st.nx.bare ? 'bare' : st.nx.lo + '-' + st.nx.hi;
      if (!said || !firstSaid.has(said)) lineHtml = escapeHtml(nxtWhy(st.nx, false));
      if (said) firstSaid.add(said);
    }

    let bgHtml;
    if (machineSvg) {
      bgHtml = `<div class="sd-thumb machine-bg${url ? ' sd-thumb-zoom' : ''}"${url ? ` data-thumb-src="${escapeHtml(url)}"` : ''}>${machineSvg}${url ? `<img src="${escapeHtml(url)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}</div>`;
    } else if (url) {
      bgHtml = `<div class="sd-thumb sd-thumb-zoom" data-thumb-src="${escapeHtml(url)}" style="background-image:url('${escapeHtml(url)}')"></div>`;
    } else {
      bgHtml = `<div class="sd-thumb fallback">${escapeHtml(initialsOf(exDisplayName(ex)))}</div>`;
    }

    const setsRows = st.sets.map((s, i) => {
      const wDisplay = (s.weight === '' || s.weight == null) ? '' : modalConvertForDisplay(Number(s.weight));
      // The ghost is the next target (or last time's figure). A number input's placeholder must carry
      // RAW digits - it is not localized - which is the same rule the guided run
      // records on its own rows.
      const phReps = (s.phReps === '' || s.phReps == null) ? '0' : String(s.phReps);
      const phW = (s.phWeight === '' || s.phWeight == null) ? '0' : String(modalConvertForDisplay(Number(s.phWeight)));
      return `
        <div class="sd-set-row" data-ex="${escapeHtml(ex.id)}" data-set="${i}">
          <div class="sd-set-n num">${i + 1}</div>
          <input type="number" inputmode="numeric" step="1" min="0" placeholder="${numAttr(phReps)}" value="${numAttr(s.reps)}" data-field="reps" aria-label="${escapeHtml(t('reps'))}">
          <input type="number" inputmode="decimal" step="0.5" min="0" placeholder="${numAttr(phW)}" value="${numAttr(wDisplay)}" data-field="weight" aria-label="${escapeHtml(viewContext.unit)}">
          <button type="button" class="sd-set-remove" data-remove-set aria-label="${escapeHtml(t('delete'))}">${icon('close', 16)}</button>
        </div>
      `;
    }).join('');

    return `
      <div class="sd-card ${isLogged ? 'logged' : ''}" data-ex-card="${escapeHtml(ex.id)}">
        <div class="sd-card-head">
          ${bgHtml}
          <div class="sd-card-main">
            <div class="sd-card-name">${escapeHtml(exDisplayName(ex))}</div>
          </div>
          ${isLogged ? `<div class="sd-status-pill">${icon('check', 16)} ${t('logged')}</div>` : ''}
          ${onDay(ex.id) ? `<button type="button" class="icon-btn danger sd-remove-ex" data-remove-ex="${escapeHtml(ex.id)}" aria-label="${escapeHtml(t('remove_from_day'))}">${icon('trash', 20)}</button>` : ''}
        </div>
        ${lineHtml ? `<p class="sd-nxt">${lineHtml}</p>` : ''}

        <div class="sd-sets-head">
          <div>${t('set_n')}</div>
          <div>${t('reps')}</div>
          <div>${viewContext.unit.toUpperCase()}</div>
          <div></div>
        </div>
        <div class="sd-sets" data-ex-sets="${escapeHtml(ex.id)}">${setsRows}</div>

        <div class="sd-card-actions">
          ${hasGhosts ? `<button type="button" class="btn btn-ghost sd-like-last" data-like-last="${escapeHtml(ex.id)}">${icon('refresh', 18)} ${st.sets.some((s) => s.phSug) ? t('sd_take_sug') : t('sd_like_last')}</button>` : ''}
          <button type="button" class="btn btn-ghost sd-add-set-btn" data-add-set="${escapeHtml(ex.id)}">${icon('plus', 20)} ${t('add_set')}</button>
          <button type="button" class="btn btn-primary sd-save-btn${showSave ? '' : ' sd-hidden'}" data-save-ex="${escapeHtml(ex.id)}">${isLogged ? t('update') : t('save')}</button>
        </div>
      </div>
    `;
  }

  const totalEx = exObjs.length;
  const loggedCount = exObjs.filter((ex) => sdState[ex.id]?.savedSessionId || todaySessionFor(ex.id)).length;

  el.innerHTML = `
    <div class="detail-top">
      <button class="back-btn" data-back aria-label="${escapeHtml(t('back'))}">${icon('back', 20)}</button>
      <div class="detail-top-title">${escapeHtml(dayName(dow, true))}</div>
    </div>

    <div class="page-header">
      <div class="page-eyebrow">${escapeHtml(dayName(dow, true))}</div>
      <h1 class="page-title">${escapeHtml(planDayName(day?.name) || t('start_workout'))}</h1>
      <p class="page-subtitle">${fmtNum(loggedCount)} / ${fmtNum(totalEx)} ${t('logged_today')}</p>
    </div>

    <div class="sd-toolbar">
      <div class="form-group" style="flex:1;margin:0">
        <label class="form-label" for="sd-date">${t('date')}</label>
        <input type="date" id="sd-date" value="${escapeHtml(viewContext.date)}">
      </div>
      <div class="modal-unit-toggle" role="group" aria-label="${escapeHtml(t('unit'))}">
        <button type="button" data-sd-unit="kg" aria-pressed="${viewContext.unit === 'kg'}" class="${viewContext.unit === 'kg' ? 'active' : ''}">KG</button>
        <button type="button" data-sd-unit="lb" aria-pressed="${viewContext.unit === 'lb'}" class="${viewContext.unit === 'lb' ? 'active' : ''}">LB</button>
      </div>
    </div>

    ${canReorder ? `
    <button type="button" class="sd-reorder-open" id="sd-reorder-open">
      ${icon('grip', 20)}<span>${t('reorder_exercises')}</span>
    </button>` : ''}

    ${totalEx > 0
      ? `<button type="button" class="sd-start-run icon-mirror" id="sd-start-run">${icon('play', 20)}<span>${t('guided_mode')}</span></button>`
      : ''
    }

    ${totalEx === 0
      ? emptyState({ iconName: 'dumbbell', title: t('rest_day') })
      : `<div class="sd-list">${exObjs.map(renderExerciseCard).join('')}</div>`
    }

    <button type="button" class="btn btn-ghost btn-block" id="sd-add-ex" style="margin-top:12px">${icon('plus', 20)} ${t('add_exercise')}</button>
  `;

  // "Start Workout" → guided one-exercise-at-a-time mode. Carry the chosen date
  // and unit so the run logs against the same day/unit the user picked here.
  // The subset and the "minimum" tag travel with it: navigate() replaces
  // viewContext wholesale, so anything not named here is dropped. Without them
  // the run re-derived the day from the plan — on a rest day reached through
  // "train a lagging muscle" that plan is null, so the button led straight to a
  // "rest day, no workout" screen, and out of the reduced-session route it
  // reopened the whole day and logged it as a full one.
  $('#sd-start-run', el)?.addEventListener('click', () =>
    navigate('session-run', {
      date: viewContext.date,
      unit: viewContext.unit,
      runOnly: sdOnly,
      runMinimum: !!viewContext.sdMinimum,
    })
  );

  // ----- Bindings -----

  // Add an exercise: offer two choices — pick from the library, or create a
  // brand-new custom exercise (which is then added straight to this day).
  //
  // A day with NO rotation slot (the rotation calls it rest, it falls before
  // the plan, there is no plan) takes a one-off exactly as the lagging-muscle
  // route does: into sdOnly, the view's own list, seeded with what the day
  // already shows. Handed the slot editor instead, it opened «Add workout»,
  // whose Save appended a slot to the CYCLE — moving every day after it — and
  // left the rest day showing rest.
  $('#sd-add-ex', el)?.addEventListener('click', () => openAddExerciseChooser(slotIdx, (sdOnly || slotIdx < 0) ? (exId) => {
    const live = Array.isArray(viewContext.sdOnly) ? viewContext.sdOnly : sdIds.slice();
    if (!live.includes(exId)) viewContext.sdOnly = live.concat(exId);
  } : null));

  // Tap (or keyboard-activate) an exercise photo thumbnail to open it
  // full-screen. Made keyboard/SR reachable as a button.
  el.querySelectorAll('.sd-thumb-zoom').forEach((thumb) => {
    thumb.setAttribute('role', 'button');
    thumb.setAttribute('tabindex', '0');
    if (!thumb.getAttribute('aria-label')) thumb.setAttribute('aria-label', t('view_photo'));
    const open = (e) => {
      e.stopPropagation();
      const name = thumb.closest('.sd-card')?.querySelector('.sd-card-name')?.textContent?.trim();
      openImageLightbox(thumb.dataset.thumbSrc, name);
    };
    thumb.addEventListener('click', open);
    thumb.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(e); }
    });
  });

  // Tap an empty area of an exercise card → its full history (exercise-detail).
  // Ignore taps on inputs, buttons, and the photo (which has its own action).
  // For keyboard/SR users the exercise NAME is the reachable history button
  // (the card can't be one button — it contains the set inputs).
  el.querySelectorAll('.sd-card').forEach((card) => {
    const exId = card.dataset.exCard;
    card.addEventListener('click', (e) => {
      if (e.target.closest('input, button, [role="button"]')) return;
      if (exId) navigate('exercise-detail', { exerciseId: exId });
    });
    const nameEl = card.querySelector('.sd-card-name');
    if (nameEl && exId) {
      nameEl.setAttribute('role', 'button');
      nameEl.setAttribute('tabindex', '0');
      nameEl.setAttribute('aria-label', `${nameEl.textContent.trim()} — ${t('history')}`);
      const go = () => navigate('exercise-detail', { exerciseId: exId });
      nameEl.addEventListener('click', (e) => { e.stopPropagation(); go(); });
      nameEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); }
      });
    }
  });

  // A filtered day drops the exercise from that view-level selection; a full
  // day edits its real cycle slot. Logged sessions in history are kept.
  $('#sd-reorder-open', el)?.addEventListener('click', () => openReorderSheet(slotIdx, () => renderSessionDay(el)));

  el.querySelectorAll('[data-remove-ex]').forEach((b) =>
    b.addEventListener('click', () => {
      const exId = b.dataset.removeEx;
      // The view-level selection is not a write: nothing to undo, the plain toast
      // stands. A removal from the PLAN is one undoable write (v433).
      let result = null;
      if (sdOnly) viewContext.sdOnly = sdOnly.filter((id) => id !== exId);
      else {
        result = DB.plan.removeExerciseFromSlot(slotIdx, exId);
        if (!result.ok) { convenienceError(result); return; }
      }
      // An undoable removal KEEPS the card's draft: the Undo redraws the card,
      // and the sets typed on it come back with it (nothing reads the draft of
      // an exercise that is not on the day).
      if (!result || !result.undoToken) delete viewContext.sdState[exId];
      renderSessionDay(el);
      if (!offerUndo(t('exercise_removed'), result)) showToast(t('exercise_removed'));
    })
  );

  $('#sd-date', el)?.addEventListener('change', (e) => {
    viewContext.date = e.target.value || todayISO();
    viewContext.sdState = {}; // re-init since date changed
    renderSessionDay(el);
  });

  el.querySelectorAll('[data-sd-unit]').forEach((b) =>
    b.addEventListener('click', () => {
      viewContext.unit = b.dataset.sdUnit === 'lb' ? 'lb' : 'kg';
      renderSessionDay(el);   // untouched cards are asked again in the new unit (initState)
    })
  );

  // Set-row inputs (reps/weight) — write to sdState as the user types.
  el.querySelectorAll('.sd-set-row').forEach((row) => {
    const exId = row.dataset.ex;
    const idx = Number(row.dataset.set);
    row.querySelectorAll('input').forEach((inp) => {
      inp.addEventListener('input', () => {
        const v = inp.value;
        const st = initState(exId);
        if (inp.dataset.field === 'weight') {
          st.sets[idx].weight = v === '' ? '' : modalConvertToKg(v);
        } else {
          st.sets[idx][inp.dataset.field] = v === '' ? '' : Number(v);
        }
        st.dirty = true;
        // The card isn't re-rendered on keystroke, so reveal the save button here.
        row.closest('.sd-card')?.querySelector('.sd-save-btn')?.classList.remove('sd-hidden');
      });
    });
    row.querySelector('[data-remove-set]')?.addEventListener('click', () => {
      const st = initState(exId);
      if (st.sets.length <= 1) { showToast(t('set_min_one')); return; }
      st.sets.splice(idx, 1);
      st.dirty = true;
      renderSessionDay(el);
    });
  });

  // Add Set button per exercise
  el.querySelectorAll('[data-add-set]').forEach((b) =>
    b.addEventListener('click', () => {
      const exId = b.dataset.addSet;
      const st = initState(exId);
      const last = st.sets[st.sets.length - 1];
      // Copy the last row's values, preserving an intentional 0 (bodyweight).
      const keep = (v) => (v !== '' && v != null ? v : '');
      // Copy the GHOST as well: a new row under ghosted ones would otherwise be
      // the only row on the card with no hint of what was done last time.
      st.sets.push({ reps: keep(last?.reps), weight: keep(last?.weight), phReps: keep(last?.phReps), phWeight: keep(last?.phWeight) });
      st.dirty = true;
      renderSessionDay(el);
    })
  );

  // «Use suggested» / «Same as last time» — every ghost becomes a real figure in one tap, which
  // is the whole point: the effort stays zero for the ordinary case while the
  // screen stops claiming you performed sets you never confirmed.
  el.querySelectorAll('[data-like-last]').forEach((b) =>
    b.addEventListener('click', () => {
      const st = initState(b.dataset.likeLast);
      st.sets.forEach((s) => {
        if ((s.reps === '' || s.reps == null) && s.phReps !== '' && s.phReps != null) s.reps = Number(s.phReps);
        if ((s.weight === '' || s.weight == null) && s.phWeight !== '' && s.phWeight != null) s.weight = s.phWeight;
      });
      st.dirty = true;
      renderSessionDay(el);
    })
  );

  // Save button per exercise — creates or updates the session for the chosen date
  el.querySelectorAll('[data-save-ex]').forEach((b) =>
    b.addEventListener('click', () => {
      const exId = b.dataset.saveEx;
      const st = initState(exId);
      // A HALF-TYPED ROW TAKES ITS OTHER FIGURE FROM THE GHOST BESIDE IT — the
      // rule the guided run's ✓ has always had. Typing only the reps on a row
      // whose weight field still showed last time's 40 stored weight 0: a
      // figure nobody entered, in the volume and every record. A row nobody
      // touched is still dropped — a ghost is a suggestion, not a set. The
      // stored set rides along (`saved`), so a field this card does not show
      // survives the save.
      const typed = (v) => !(v === '' || v == null);
      const cleaned = st.sets
        .map((s) => {
          const reps = typed(s.reps) ? s.reps : (typed(s.weight) ? s.phReps : '');
          const weight = typed(s.weight) ? s.weight : (typed(s.reps) ? s.phWeight : '');
          return { ...(s.saved || {}), reps: Number(reps) || 0, weight: Number(weight) || 0 };
        })
        .filter((s) => s.reps > 0 || s.weight > 0);
      if (cleaned.length === 0) { showToast(t('add_at_least_one')); return; }

      // Prefer the in-memory savedSessionId, else look up in DB by date
      let existingId = st.savedSessionId;
      if (!existingId) {
        const existing = todaySessionFor(exId);
        if (existing) existingId = existing.id;
      }
      // Try to update the existing session; if it no longer exists (deleted
      // elsewhere), update() returns null and we create a fresh one instead of
      // silently losing the edit.
      const updating = !!(existingId && DB.sessions.get(existingId));
      // Snapshot BEFORE the write — prPrior says which sets it counts.
      const prior = prPrior(exId, updating ? existingId : null);
      // Tagged 'minimum' when this session came out of the rest-day sheet, so
      // a reduced day is still a REAL logged session — it counts in the stats
      // and it keeps the streak — while staying distinguishable from a full one.
      const written = withUndo(() => (updating
        ? DB.sessions.update(existingId, { date: viewContext.date, sets: cleaned })
        : DB.sessions.add({ exerciseId: exId, date: viewContext.date, sets: cleaned, kind: viewContext.sdMinimum ? 'minimum' : undefined })));
      if (!written.value) { convenienceError(DB.saveState()); return; }
      const prMsg = checkPR(exId, prior, cleaned, viewContext.unit);
      if (prMsg) buzz('pr');
      // The card is rebuilt from what was SAVED. Kept as it was, a card marked
      // «logged» went on showing the untouched ghost rows under the saved one,
      // reading as sets that were never stored.
      delete sdState[exId];
      renderSessionDay(el);
      // ONE toast, carrying the PR when there is one. The PR used to be raised
      // and then painted over in the same tick by the Undo toast — the phone
      // vibrated for a record nobody was shown.
      const message = prMsg || (updating ? t('session_updated') : t('session_saved'));
      if (!offerUndo(message, written)) showToast(message);
      // §7: the permission sheet waits for the FIRST logged workout, so EVERY
      // save path calls this — there are THREE (here, guided mode's summary and
      // the exercise-detail modal), and wiring only this one meant a user who
      // logs through guided mode was never asked, ever. It self-gates on
      // `asked`, so calling it from all three is correct, not merely harmless.
      try { window.dispatchEvent(new CustomEvent('vault:session-saved')); } catch (_) {}
    })
  );
}

// ==========================================================================
// GUIDED WORKOUT (session-run) — one exercise at a time, with rest timer
// ==========================================================================

// Default rest between sets, in seconds.
const REST_DEFAULT_SEC = 90;
// The user's default rest (prefs.restSec), falling back to the constant when the
// blob predates the setting or carries something unusable.
function restDefaultSec() {
  const v = Number(DB.prefs.get().restSec);
  return Number.isFinite(v) && v >= 15 && v <= 600 ? Math.round(v) : REST_DEFAULT_SEC;
}
const fmtRest = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

// THE REST BAR IS ONE PERSISTENT ELEMENT WITH TWO STATES, ONE HEIGHT.
//
// v290 moved it into the flow directly above Prev/Next (sticky, so it stays
// pinned while you scroll, and it can never be painted over the buttons). That
// left one movement: the bar was created on every ✓ and removed when the rest
// ended, so the button row under it dropped ~80px and sprang back each time —
// and a Skip tap that landed a moment late hit Next, or Finish. The owner asked
// for a screen that does not move.
//
// So the guided screen always carries the bar. `.idle` while no rest is running
// (a quiet dashed strip, scrolls with the content), `.live` while one is (the
// countdown, sticky). Same min-height: nothing below it ever moves. The element
// is created ONCE with the screen — no pop animation replaying per set — and
// startRestTimer() only swaps its contents.
//
// It lives inside the view (a sticky element may only travel within its
// containing block, so it cannot sit in a wrapper). Re-renders wipe it — add
// set, next exercise, both mid-rest — and ensureRestBar() re-attaches the SAME
// node, listeners and running interval included, so the countdown never
// restarts. clearRestTimer() (navigate away) is the only thing that drops it.
let __restTimer = null;      // { id, onWake, setIndex }
let __restBar = null;        // the element, while a guided screen is up
let __restAudioCtx = null;   // created/unlocked on the "done" tap (a user gesture)

// IDLE = the timer, waiting: the same three-column shape as live (so nothing
// moves when a rest starts), with the default rest as the figure and ±15 to set
// it. It used to be a 72px dashed box around one line of hint — which read as an
// empty placeholder, not as a control.
function restIdleHtml() {
  return `
    <button type="button" class="rest-timer-adj num" data-rest-def-minus aria-label="${escapeHtml(t('rest_minus_15'))}">−15</button>
    <div class="rest-timer-mid">
      <div class="rest-timer-label">${icon('clock', 16)} ${t('rest_idle')}</div>
      <div class="rest-timer-count num" aria-label="${escapeHtml(t('rest_length'))}">${fmtRest(restDefaultSec())}</div>
    </div>
    <button type="button" class="rest-timer-adj num" data-rest-def-plus aria-label="${escapeHtml(t('rest_plus_15'))}">+15</button>
  `;
}
// One delegated listener on the bar node itself: innerHTML swaps its contents on
// every idle/live change, the node stays. Only the idle ±15 live here — the live
// pair is bound by startRestTimer to the running clock.
function newRestBar(className) {
  const bar = document.createElement('div');
  bar.className = className;
  bar.setAttribute('role', 'timer');
  bar.innerHTML = restIdleHtml();
  bar.addEventListener('click', (e) => {
    const dir = e.target.closest('[data-rest-def-plus]') ? 1 : (e.target.closest('[data-rest-def-minus]') ? -1 : 0);
    if (!dir || !bar.classList.contains('idle')) return;
    DB.prefs.setRestSec(restDefaultSec() + dir * 15);
    const c = bar.querySelector('.rest-timer-count');
    if (c) c.textContent = fmtRest(restDefaultSec());
  });
  return bar;
}

// The bar, directly before .run-nav as a child of the view. Creates it idle if
// this screen has none yet. Returns null off the guided screen.
function ensureRestBar() {
  const nav = document.querySelector('.view.active .run-nav');
  if (!nav || !nav.parentNode) return null;
  // position:sticky travels only inside its containing block: the bar (and
  // .run-nav) must sit directly in the view, never in a wrapper. The template
  // keeps it there (check-contracts asserts the emission); this is the runtime
  // half, so a regression is REPORTED instead of silently un-sticking the bar.
  if (!nav.parentNode.classList || !nav.parentNode.classList.contains('view')) {
    try { if (window.Cloud && Cloud.reportError) Cloud.reportError('manual', 'run-nav is not a direct child of the view — the rest bar cannot stick', 'app.js', 0); } catch (_) {}
  }
  if (!__restBar) __restBar = newRestBar('rest-timer idle');
  __restBar.classList.remove('floating');
  if (__restBar.nextElementSibling !== nav) nav.parentNode.insertBefore(__restBar, nav);
  return __restBar;
}
function mountRestBar() { ensureRestBar(); }

// The rest is over — finished, skipped, or its set was un-ticked. The clock
// stops and the bar goes idle IN PLACE. Nothing moves.
function stopRestTimer() {
  if (__restTimer) {
    clearInterval(__restTimer.id);
    // Drop the wake listener too — otherwise every rest period leaves one behind.
    if (__restTimer.onWake) document.removeEventListener('visibilitychange', __restTimer.onWake);
    __restTimer = null;
    try { if (window.Notify && Notify.cancelRestAlarm) Notify.cancelRestAlarm(); } catch (_) {}
  }
  if (__restBar) {
    if (__restBar.classList.contains('floating')) {
      // A floating bar exists only to carry a LIVE clock off the guided screen;
      // idle, it would just hover over some other view. Gone with the clock.
      __restBar.remove(); __restBar = null;
    } else {
      __restBar.classList.add('idle');
      __restBar.classList.remove('live');
      __restBar.innerHTML = restIdleHtml();
    }
  }
  document.body.classList.remove('rest-active');
}
// Leaving the guided screen: the bar goes with it. navigate() calls this.
function clearRestTimer() {
  stopRestTimer();
  if (__restBar) { __restBar.remove(); __restBar = null; }
  document.querySelector('.rest-timer')?.remove();
}
// Leaving the guided screen with a rest RUNNING: keep the clock, float the bar
// (fixed above the nav, z 60) until the run screen takes it back or the rest
// ends — stopRestTimer removes a floating bar rather than leaving it idle.
function parkRestBar() {
  if (!__restTimer || !__restBar) { clearRestTimer(); return; }
  const app = document.querySelector('.app');
  if (!app) { clearRestTimer(); return; }
  __restBar.classList.add('floating');
  if (__restBar.parentNode !== app) app.appendChild(__restBar);
}
// A short two-tone beep (a simple alarm — not music) when the rest ends. Uses
// the AudioContext unlocked during the "done" tap, so mobile autoplay policy
// doesn't mute it. Android suspends the context while the app is hidden, so
// resume() here as well — the tones were being scheduled into a context that
// was still asleep, and the beep after a locked-phone rest was silent.
function playRestBeep() {
  try {
    const ctx = __restAudioCtx;
    if (!ctx) return;
    if (ctx.state === 'suspended') { try { ctx.resume(); } catch (_) {} }
    const tone = (at, freq) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + at);
      g.gain.exponentialRampToValueAtTime(0.35, ctx.currentTime + at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.22);
      o.connect(g); g.connect(ctx.destination);
      o.start(ctx.currentTime + at); o.stop(ctx.currentTime + at + 0.25);
    };
    tone(0, 880); tone(0.28, 880);
  } catch (_) {}
}
// `setIndex` is the set whose ✓ started this rest: only un-ticking THAT set
// stops the clock (un-ticking set 1 by accident used to cancel set 3's rest).
function startRestTimer(seconds, setIndex, exId, setRef) {
  stopRestTimer();
  // Unlock audio while we're inside the user's tap gesture so the end-beep can play.
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) { if (!__restAudioCtx) __restAudioCtx = new AC(); if (__restAudioCtx.state === 'suspended') __restAudioCtx.resume(); }
  } catch (_) {}
  let bar = ensureRestBar();
  if (!bar) {
    // Not the guided screen: float, so a live timer is never simply invisible.
    const app = document.querySelector('.app');
    if (!app) return;
    if (!__restBar) __restBar = newRestBar('rest-timer floating');
    bar = __restBar;
    bar.className = 'rest-timer floating';
    if (bar.parentNode !== app) app.appendChild(bar);
  }
  // WALL-CLOCK anchored. A phone that locks or backgrounds the tab suspends
  // timers, so deriving `remaining` from a real end timestamp makes the display
  // correct the instant the screen wakes. The OS alarm below is what actually
  // tells you the rest is over while the screen is off.
  let endAt = Date.now() + Math.max(1, Math.round(seconds)) * 1000;
  const left = () => Math.max(0, Math.round((endAt - Date.now()) / 1000));
  const fmt = fmtRest;
  let remaining = left();
  bar.classList.remove('idle');
  bar.classList.add('live');
  // The two adjust buttons carry .num: they are numeric expressions, and in an
  // RTL run the bidi algorithm rendered "−15" as "15−". Labels through t().
  bar.innerHTML = `
    <button type="button" class="rest-timer-adj num" data-rest-minus aria-label="${escapeHtml(t('rest_minus_15'))}">−15</button>
    <div class="rest-timer-mid">
      <div class="rest-timer-label">${icon('clock', 16)} ${t('resting')}</div>
      <div class="rest-timer-count num">${fmt(remaining)}</div>
    </div>
    <button type="button" class="rest-timer-adj num" data-rest-plus aria-label="${escapeHtml(t('rest_plus_15'))}">+15</button>
    <button type="button" class="rest-timer-skip" data-rest-skip>${t('skip')}</button>
  `;
  // The toast is the one thing still floating at the bottom, so it alone needs
  // the bar's real height to clear it. Measure while the bar is in the document.
  try {
    document.documentElement.style.setProperty('--rest-h', bar.offsetHeight + 'px');
  } catch (_) {}
  document.body.classList.add('rest-active');
  const countEl = bar.querySelector('.rest-timer-count');
  // THE ALERT FOR A LOCKED PHONE. A dated OS notification at the end of the
  // rest, re-armed on every ±15s (same id, so it replaces). Scheduled 1.5s
  // AFTER endAt on purpose: with the screen on, tick() reaches finish() at
  // endAt and cancels it first, so you hear the beep, not the beep plus a
  // notification. With the screen off there is no tick, and it fires.
  const arm = () => {
    try { if (window.Notify && Notify.restAlarm) Notify.restAlarm(endAt + 1500, t('rest_over_title'), t('rest_over_body')); } catch (_) {}
  };
  arm();
  const finish = () => {
    stopRestTimer();
    buzz('rest');   // under the Vibration switch, as every buzz (v447)
    playRestBeep();
  };
  const tick = () => {
    remaining = left();
    if (remaining <= 0) { finish(); return; }
    countEl.textContent = fmt(remaining);
  };
  const id = setInterval(tick, 250);   // re-derive often so a wake looks instant
  // Recompute the moment the screen comes back, so a rest that expired while the
  // phone was locked reports done immediately instead of on the next tick.
  // On wake: recompute, and if the rest is still running RE-ARM the OS alarm —
  // the foreground path runs Notify.sync(), which sweeps alarms it does not
  // know (fixed in notify.js too; this is the belt to that brace).
  const onWake = () => { if (document.visibilityState === 'visible') { tick(); if (__restTimer && remaining > 0) arm(); } };
  document.addEventListener('visibilitychange', onWake);
  __restTimer = { id, onWake, setIndex: (setIndex == null ? -1 : setIndex), exId: exId || null, setRef: setRef || null };
  bar.querySelector('[data-rest-minus]').addEventListener('click', () => {
    endAt = Math.max(Date.now() + 1000, endAt - 15000); tick(); arm();
  });
  bar.querySelector('[data-rest-plus]').addEventListener('click', () => {
    endAt += 15000; tick(); arm();
  });
  bar.querySelector('[data-rest-skip]').addEventListener('click', () => stopRestTimer());
}
// ==========================================================================
// THE RUN LIST — the guided run's order, as pure functions
// ==========================================================================
// Lifted out of renderSessionRun (847 lines, the largest function in this file)
// so the logic that decides WHICH exercise is on screen can be read and tested
// without a browser. It has broken SILENTLY twice: v307 moved a swapped-in
// exercise to the END of the run, and v331's «دائمًا» left it behind the
// positional cursor so it was never reached at all. Both times every contract
// and every suite stayed green, because nothing here was reachable from a test.
//
// These four take plain arrays and return plain values — no DOM, no DB, no
// viewContext. scripts/test-run-list.js covers them.

// runOnly arrives in TWO meanings and they need different maths.
//   A SELECTION (navigate('session-run', {runOnly})) is a set of ids chosen on
//     another screen. It carries no order, so the order comes from the plan,
//     with anything outside the plan appended.
//   THE RUN'S OWN LIST, once runListNow() has materialised it, IS the order —
//     a substitute sits where the exercise it replaced sat, and a drop slides
//     the next one into the gap.
// Re-deriving the second from the plan is what threw that position away.
function runOrder(planIds, only, ordered) {
  const plan = Array.isArray(planIds) ? planIds : [];
  if (!Array.isArray(only)) return plan;
  if (ordered) return only.slice();
  return plan.filter((id) => only.includes(id)).concat(only.filter((id) => !plan.includes(id)));
}

// A substitute takes the POSITION of what it replaced — an exercise order is a
// session order. newId null drops instead, closing the gap.
function runReplace(list, oldId, newId) {
  const next = Array.isArray(list) ? list.slice() : [];
  const i = next.indexOf(oldId);
  if (i === -1) return next;
  if (newId) next[i] = newId; else next.splice(i, 1);
  return next;
}

// After a drop, stay on the same POSITION so the next exercise slides into it.
// Past the end (the dropped one was last) step back one; an empty list is 0.
function runIdxAfterDrop(idx, len) {
  if (!(len > 0)) return 0;
    return idx >= len ? len - 1 : Math.max(0, idx);
}

// THE DAY'S LIST, AS THE DATABASE REMEMBERS IT. The plan says what falls on a
// date; the sessions say what was DONE on it, and both screens that show a day
// (session-day, the guided run) build their list from the two. A swap lived
// only in the run's viewContext — close the app, or step back out, and the
// substitute and its logged sets were on neither screen while the exercise it
// replaced was back — and a calendar day showed only what the CURRENT rotation
// puts on it, so training logged before the plan's anchor, on a day the
// rotation now calls rest, or off the plan could not be opened from its date.
// `logged` is the date's sessions in the order they were logged (loggedOn): a
// substitute — its `replaces`, written when the run's swap is logged — takes
// the place of the plan exercise it stood in for; anything else is appended.
function dayIds(planIds, logged) {
  let ids = Array.isArray(planIds) ? planIds.slice() : [];
  const rows = Array.isArray(logged) ? logged : [];
  for (const s of rows) {
    if (s && s.replaces && ids.includes(s.replaces) && !ids.includes(s.exerciseId)) ids = runReplace(ids, s.replaces, s.exerciseId);
  }
  for (const s of rows) if (s && s.exerciseId && !ids.includes(s.exerciseId)) ids.push(s.exerciseId);
  return ids;
}

// A date's sessions in the order they were logged — dayIds' second argument.
// One pass over the raw list, as the calendar reads it: listAll() copies and
// sorts every session ever logged, on every render of two screens.
function loggedOn(date) {
  return (DB.getAll().sessions || []).filter((s) => s && s.date === date)
    .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
}

// Where a (re-)entered run opens. The LAST exercise with a session on the run
// date is the one you were on — possibly mid-way; opening on the first one
// WITHOUT a session skipped past it (two sets logged, four to go, and you
// landed on the next lift). Only the run's OWN list counts for that: whatever
// dayIds appended was logged off the plan — earlier in the day, say — and
// letting it win would open an evening run on the morning's extras. `own` is
// that list. Nothing of its own logged yet: the first of its own. A list of
// extras alone (a rest day, a day before the plan): the last of those.
function runResumeIdx(ids, logged, own) {
  let lastOwn = -1, firstOwn = -1, lastAny = -1;
  ids.forEach((id, i) => {
    const mine = own.includes(id);
    if (mine && firstOwn === -1) firstOwn = i;
    if (!logged.includes(id)) return;
    lastAny = i;
    if (mine) lastOwn = i;
  });
  if (lastOwn !== -1) return lastOwn;
  if (firstOwn !== -1) return firstOwn;
  return lastAny !== -1 ? lastAny : 0;
}

// What the reorder sheet writes when it closes: NOTHING when nothing moved (a
// no-move close used to save and sync the whole blob), else the user's order
// over the slot AS IT IS NOW — an exercise removed while the sheet was open
// (another window, a pull) is not resurrected, and one added meanwhile is
// kept, after the ones the user ordered. It used to write the list it opened
// with, verbatim.
function reorderMerge(ordered, opened, live) {
  if (ordered.length === opened.length && ordered.every((id, i) => id === opened[i])) return null;
  const now = Array.isArray(live) ? live : [];
  return ordered.filter((id) => now.includes(id)).concat(now.filter((id) => !ordered.includes(id)));
}

// Is making this swap permanent offerable against a slot holding `ids`?
// Three states are NOT: the slot no longer holds the old exercise (someone
// already changed it), it ALREADY holds the new one (a write would DUPLICATE
// rather than swap — reachable whenever runOnly has narrowed the run), and
// oldId === newId, which is not a swap at all.
function runSwapAllowed(ids, oldId, newId) {
  const a = Array.isArray(ids) ? ids : [];
  if (!oldId || !newId || oldId === newId) return false;
  return a.includes(oldId) && !a.includes(newId);
}

// ---- v427: THE QUICK-ADJUST BAR'S ARITHMETIC AND THE PLATE CALCULATOR -----
// The owner's line: at the gym a set is logged with taps, not typing — and the
// bar is loaded without arithmetic. The two sums are top-level and pure so
// scripts/test-plates.js pins them without a browser; the sheet is a top-level
// opener so the fingerprint net captures it (scripts/fp/modals.js).

// The step a weight tap rounds to, per unit — the input's own 0.5 in both. One
// table, so a 1.25 kg micro-plate step would be a one-line change here.
const RUN_WEIGHT_STEP = { kg: 0.5, lb: 0.5 };

// A tap on the bar: `base` is the figure in the field, or its ghost when the
// field is empty (so «+2.5» on an untouched set means its target + 2.5), plus
// `delta`, both in the unit on screen. Never below 0; reps a whole number; a
// weight on the unit's step.
function runAdjustValue(base, delta, field, unit) {
  const b = Number(base), d = Number(delta);
  const sum = (Number.isFinite(b) ? b : 0) + (Number.isFinite(d) ? d : 0);
  if (field === 'reps') return Math.max(0, Math.round(sum));
  const step = RUN_WEIGHT_STEP[unit] || 0.5;
  return Math.max(0, Math.round(sum / step) * step);
}

// The gym's iron, per unit: the bars a lifter may pick (the first is the
// default) and the plates, heaviest first. All in the unit — plate masses are
// not conversions, so nothing here converts (contract 66: ui.js does).
const PLATE_SETS = { kg: { bars: [20, 15, 10], plates: [25, 20, 15, 10, 5, 2.5, 1.25] }, lb: { bars: [45, 35], plates: [45, 35, 25, 10, 5, 2.5] } };

// The plates ONE SIDE takes to load `target` on a bar weighing `bar`, greedy
// from the largest of `plates` — all three in one unit. Answers
// { side, loaded, remainder }: `side` the plates per side, `loaded` what the
// bar then weighs, `remainder` = target − loaded: 0 when exact, positive when
// the set cannot reach the target (`loaded` is then the nearest loadable
// weight below), NEGATIVE when the target is lighter than the bar. Zero or
// nothing is the bar alone. Integer hundredths: 82.5 − 20 − 2 × 31.25 in
// floats leaves debris that reads as «0 short».
function platesPerSide(target, bar, plates) {
  const tgt = Math.round((Number(target) || 0) * 100), bH = Math.round((Number(bar) || 0) * 100);
  const side = [];
  if (tgt <= 0) return { side, loaded: bH / 100, remainder: 0 };
  if (tgt < bH) return { side, loaded: bH / 100, remainder: (tgt - bH) / 100 };
  const share = Math.floor((tgt - bH) / 2);
  let left = share;
  for (const p of plates || []) {
    const q = Math.round(Number(p) * 100);
    if (!(q > 0)) continue;
    while (left >= q) { side.push(Number(p)); left -= q; }
  }
  const on = 2 * (share - left);
  return { side, loaded: (bH + on) / 100, remainder: (tgt - bH - on) / 100 };
}

// ---- v428: MUSCLE READINESS ------------------------------------------------
// The owner's line: one look at the body plate says which muscle is ready to
// train. Three states from the day of the muscle's LAST session — a calendar
// day, not a timestamp (a session carries an ISO day; «I trained yesterday» is
// what a lifter means, whatever the hour): `fatigued` when it is today
// (< 24 h), `recovering` when yesterday (24–48 h), `fresh` from two days on
// (> 48 h), `none` with no session ever. A future day reads as today
// (defensive). Pure and top-level so scripts/test-muscle-readiness.js pins it
// without a browser.
function muscleReadiness(lastDate, now) {
  if (!lastDate) return 'none';
  const last = new Date(lastDate + 'T00:00:00');
  if (Number.isNaN(last.getTime())) return 'none';
  const day = new Date(now === undefined ? Date.now() : now);
  if (Number.isNaN(day.getTime())) return 'none';
  day.setHours(0, 0, 0, 0);
  const days = Math.round((day - last) / 86400000);
  if (days <= 0) return 'fatigued';
  if (days === 1) return 'recovering';
  return 'fresh';
}

// The word a state is shown as — '' for `none`: a never-trained muscle draws
// no line (an empty well already reads as a hole, and «جاهزة» with no history
// would be a claim).
function muscleReadinessWord(state) {
  if (state === 'fresh') return t('mr_fresh');
  if (state === 'recovering') return t('mr_recovering');
  if (state === 'fatigued') return t('mr_fatigued');
  return '';
}

// ==========================================================================
// THE NEXT TARGET (v434) — «البرنامج الذي يتقدّم وحده»
// ==========================================================================
// The grey figure on every open set is no longer last time's: it is the NEXT
// TARGET, computed from the lifter's own sessions, with one line saying why.
// A ✓ accepts it; typing changes it. NOTHING IS STORED: the rule is replayed
// from DB.sessions each time a card or a run screen opens, so an Undo, a sync
// or an older build can never disagree with it.
//
// The rule is DOUBLE PROGRESSION, on what the literature the owner asked for
// in v281 says. That release's «Suggested today» card was this rule judged on
// the top set only, behind a tap, and silent wherever the plan had a target;
// this is the rule as the default, on both logging screens.
//
//  WHEN — raise the load only when the target was reached on TWO CONSECUTIVE
//  sessions (ACSM position stand 2009, PMID 19204579; the NSCA's 2-for-2),
//  and on EVERY working set, not the best one: 12, 8, 7 is not twelve reps.
//
//  HOW MUCH — ACSM: 2–10%, the low end for small and upper-body lifts, the
//  high end for large ones. Here, the table shipped since v281: +2.5 kg, +5 kg
//  for legs from 50 kg; +5 lb, +10 lb for legs from 110 lb — computed in the
//  unit the bar is loaded in and rounded to its plate, so a pound user is
//  never asked for 137.8. Where one step is MORE than 10% of the weight (a
//  10 kg curl), the bar to clear first is two reps past the range (`over`):
//  ACSM's «one to two repetitions over».
//
//  ONE REP AT A TIME — at an unchanged weight no row is ever asked for more
//  than ONE rep over the weakest working set, whatever the range says. The
//  first draft asked every set for the bottom of the range, which prescribed
//  8 reps at a weight the lifter had just done for 5 — or for a single (the
//  v434 review, both critical). Under the range the line still says the weight
//  stays until every set reaches it; the figure beside it is the next step.
//
//  ZONE — 8–12, unless the plan declares another range (its rep target, read
//  by nxtRange) or the lifter plainly runs a scheme of their own: with NO
//  range declared, three or more working sets within one rep of each other,
//  all under the zone (5×5 — or 5,5,5,5,4: one missed rep is not a new plan),
//  and the session before it not in the zone either (a first session after a
//  raise, or one bad day, is not a scheme). The range is then what was done.
//  Schoenfeld's meta-analyses (2017 PMID 28834797; 2021 PMID 33671664) show
//  growth across a broad loading spectrum, so the zone is an anchor, not dogma.
//
//  STALL — three sessions running with the best set under the range at one
//  weight: about 10% lighter, on the plate grid, and ONLY where the grid has
//  a lighter weight (a fixed «one plate lighter» was −50% at 5 kg). The reps
//  asked for there are two over the best set, the range's bottom at most: by
//  Epley's estimate a 10% cut is worth at least that, and never eight reps at
//  nine tenths of a single. Product documentation only (StrongLifts); the rest
//  is judgement.
//
//  LAYOFF — 21 days or more since the exercise: repeat your own figures. No
//  source gives a percent to cut, so nothing is cut and nothing is prescribed.
//
// WHAT COUNTS AS HISTORY: sessions BEFORE the day on screen (today's own row
// must never become «last time» mid-workout — v369); rows sharing a date are
// one session; a «minimum» session's sets count (they are working sets); so
// does a set typed and never ticked (`done:false` counts in the records too,
// v298). WORKING SETS are the sets at a session's heaviest weight, compared in
// the unit on screen — the plan's count of them at most, in the order done; a
// lighter row (a warm-up, a back-off set) keeps its own figures.
//
// Judgement with no source: `own`, `gap`, `sane`, the one-rep step, the reps
// of a deload. scripts/test-next-target.js pins NXT and runs these functions
// bare, so each stays a top-level function closing at column 0, and NXT one line.
const NXT = { lo: 8, hi: 12, over: 2, cap: 0.1, stall: 3, cut: 0.1, gap: 21, own: 3, sane: 1000 };

// The plan's rep target as a range — «8-12», «١٠», «3x10», «8 to 12» — or null
// when it is not a count of reps: a time, a distance, a load, AMRAP, a per-set
// list «10 / 8 / 6», a count of SETS. Null means THE PLAN STAYS THE
// INSTRUCTION: nothing is prescribed against a target this cannot read.
// `sets` is the slot's planned set count, which settles «12×3» (reps × sets, as
// Arabic sheets write it) against «3x10».
function nxtRange(text, sets) {
  if (typeof text !== 'string') return null;
  let s = text.replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) - (c <= '٩' ? 0x660 : 0x6f0))).toLowerCase().trim();
  if (!s) return null;
  if (/amrap|failure|max|rpe|rir|%|٪|فشل|أقصى|اقصى/.test(s)) return null;
  if (/sets?(?![\p{L}])|rounds?(?![\p{L}])|مجموع|جول/u.test(s)) return null;
  if (/\d\s*:\s*\d/.test(s) || /\d\s*[″"'′]/.test(s)) return null;
  // `\b` does not work after Arabic letters, so a unit ends where no letter follows.
  if (/\d\s*(?:s|sec|secs|seconds?|min|mins|minutes?|h|hr|hrs|hours?|m|km|kg|kgs|lb|lbs|cal|cals|kcal|ث|ثانية|ثانيه|ثوان|ثواني|د|دقيقة|دقيقه|دقائق|دقايق|ساعة|ساعه|ساعات|م|متر|كم|كغ|كغم|كجم|كيلو|رطل|باوند)(?![\p{L}])/u.test(s)) return null;
  const ab = /^(\d+)\s*[x×*]\s*(\d+)$/.exec(s);
  if (ab) {
    const a = Number(ab[1]), b = Number(ab[2]);
    if (sets && b === sets && a !== sets) s = String(a);
    else if (a <= b || (sets && a === sets)) s = String(b);
    else return null;
  } else s = s.replace(/^\d+\s*[x×*]\s*(?=\d)/, '');
  const nums = s.match(/\d+/g) || [];
  let lo, hi;
  if (nums.length === 1) lo = hi = Number(nums[0]);
  else if (nums.length === 2) {
    const m = /(\d+)\s*(?:-|–|—|~|to|الى|إلى|حتى)\s*(\d+)/.exec(s);
    if (!m) return null;
    lo = Math.min(Number(m[1]), Number(m[2]));
    hi = Math.max(Number(m[1]), Number(m[2]));
  } else return null;
  return lo >= 1 && hi <= 50 ? { lo, hi } : null;
}

// Whole days between two ISO days, in UTC so a clock change is not a day. A
// date that is not one answers 0 — never a layoff.
function nxtDayGap(from, to) {
  const at = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso)); return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : NaN; };
  const d = Math.round((at(to) - at(from)) / 86400000);
  return Number.isFinite(d) ? d : 0;
}

// PURE. `sessions`: what DB.sessions.listByExercise returns (any order, never
// mutated). `o`: { today, unit, legs, lo, hi, sets, open } — the ISO day on
// screen, the unit on screen, whether the exercise is a leg lift, the range,
// the plan's set count (or null), and whether NO range was declared. Returns
// null (no rule applies), { state: 'first', rows: null } with no history, or
// { state, lo, hi, w, r, rows }: the working weight in kg, the target reps,
// and one row per set — { reps, weight, sug }, a number or '' each, `sug` true
// where the row is prescribed rather than repeated.
function nextTarget(sessions, o) {
  const unit = o && o.unit === 'lb' ? 'lb' : 'kg';
  let lo = o.lo, hi = o.hi;
  const du = (kg) => toDisplayWeight(kg, unit);
  const planned = Number.isInteger(o.sets) && o.sets >= 1 ? o.sets : 0;
  const byDay = new Map();
  for (const s of Array.isArray(sessions) ? sessions : []) {
    if (!s || typeof s.date !== 'string' || !(s.date < o.today)) continue;
    const sets = byDay.get(s.date) || [];
    for (const x of Array.isArray(s.sets) ? s.sets : []) {
      const r = Math.round(Number(x && x.reps)), w = Number(x && x.weight);
      if (!(r >= 0 && r <= NXT.sane) || !(w >= 0 && w <= NXT.sane) || (r === 0 && w === 0)) continue;
      sets.push({ r, w });
    }
    if (sets.length) byDay.set(s.date, sets);
  }
  const days = [...byDay.keys()].sort().reverse().map((date) => ({ date, sets: byDay.get(date) }));
  if (!days.length) return { state: 'first', lo, hi, w: 0, r: 0, rows: null };
  // A session judged: its heaviest weight (in the unit on screen), and the
  // weakest and the best rep count among the working sets AT that weight — the
  // plan's count of them at most: a set the plan does not ask for is not what
  // the plan is judged on.
  const judge = (sets) => {
    let top = -1;
    for (const x of sets) if (x.r > 0 && du(x.w) > top) top = du(x.w);
    const at = sets.filter((x) => x.r > 0 && du(x.w) === top);
    const reps = (planned ? at.slice(0, planned) : at).map((x) => x.r);
    return { top, n: reps.length, weak: reps.length ? Math.min(...reps) : 0, best: reps.length ? Math.max(...reps) : 0, kg: at.length ? at[0].w : 0 };
  };
  const last = days[0].sets, v1 = judge(last);
  if (!v1.n) return null;
  const W = v1.top, v2 = days[1] ? judge(days[1].sets) : null;
  if (o.open && W > 0 && v1.n >= NXT.own && v1.best < lo && v1.best - v1.weak <= 1 && !(v2 && v2.best >= lo)) { lo = v1.weak; hi = v1.best; }
  let state, w2 = W, kg = v1.kg, R, top = hi;
  if (nxtDayGap(days[0].date, o.today) >= NXT.gap) { state = 'back'; R = v1.weak; }
  else if (W === 0) {
    // Bodyweight: the reps are all there is to progress. Under a DECLARED range
    // its top is the end of what this rule can say — the next step is added
    // load, which is the lifter's call — so nothing is prescribed there.
    if (!o.open && v1.weak >= hi) return null;
    state = 'bw'; R = v1.weak + 1;
  } else {
    const lb = unit === 'lb', plate = lb ? 5 : 2.5;
    const inc = lb ? (o.legs && W >= 110 ? 10 : 5) : (o.legs && W >= 50 ? 5 : 2.5);
    const onPlate = (x) => Math.round(x / plate) * plate;
    top = inc > NXT.cap * W ? hi + NXT.over : hi;
    const full = (v) => v.weak >= top;
    if (full(v1) && v2 && v2.top === W && full(v2)) { state = 'up'; w2 = onPlate(W + inc); R = lo; }
    else if (full(v1)) { state = 'confirm'; R = top; }
    else if (v1.best < lo) {
      let stuck = 0;
      for (const d of days) { const v = judge(d.sets); if (v.top !== W || v.best >= lo) break; stuck++; }
      const down = onPlate(W * (1 - NXT.cut));
      if (stuck >= NXT.stall && down > 0 && down < W) { state = 'deload'; w2 = down; R = Math.min(lo, v1.best + 2); }
      else { state = 'hold'; R = v1.weak + 1; }
    } else {
      R = v1.weak + 1;
      state = R < lo ? 'hold' : top > hi && v1.weak >= hi ? 'stretch' : 'rep';
    }
    if (w2 !== W) kg = toStoredKg(w2, unit);
  }
  // The rows: last time's, in order. Under a plan's count, the rows BEFORE the
  // first working set (a warm-up, a ramp) are kept and the count is of working
  // sets after them; a lone top set (a pyramid) counts its ramp inside the plan's count.
  const lead = last.findIndex((x) => x.r > 0 && du(x.w) === W);
  const count = !planned ? last.length : v1.n >= 2 ? lead + planned : Math.max(planned, lead + 1);
  const rows = [];
  for (let i = 0; i < count; i++) {
    const L = last[i];
    if (state === 'back') rows.push({ reps: L && L.r ? L.r : '', weight: L && L.w ? L.w : '', sug: false });
    else if (L && du(L.w) !== W) {
      // A lighter row keeps its own figures — unless a deload now puts the
      // working weight UNDER it: it comes down with it, and that is prescribed.
      const lower = state === 'deload' && du(L.w) > w2;
      rows.push({ reps: L.r || '', weight: (lower ? kg : L.w) || '', sug: lower });
    } else rows.push({ reps: L && w2 === W ? Math.max(L.r, R) : R, weight: kg || '', sug: true });
  }
  return { state, lo, hi, w: kg, r: R, rows };
}

// The one line a screen prints for a result. Whole literal keys, never
// t('nxt_' + state): a prefix family would count every nxt_* key as reachable
// for contract 38. The lines that speak of «the range» CITE it — «(8–12)», in
// a left-to-right isolate so an Arabic line cannot print it as 12–8 — unless
// `rangeShown`: the run's plan block already prints it, and nothing on screen
// names what the user can see. `nx.bare`: a first time where «sets of 8–12»
// would be a guess (nxtFor sets it).
function nxtWhy(nx, rangeShown) {
  if (!nx) return '';
  if (nx.state === 'first') {
    if (rangeShown || nx.bare) return t('nxt_first_then');
    const pick = nx.lo === nx.hi ? t('nxt_first_pick_one') : t('nxt_first_pick');
    return pick.replace('{lo}', () => fmtNum(nx.lo)).replace('{hi}', () => fmtNum(nx.hi)) + ' ' + t('nxt_first_then');
  }
  const span = '\u2066' + (nx.lo === nx.hi ? fmtNum(nx.lo) : fmtNum(nx.lo) + '–' + fmtNum(nx.hi)) + '\u2069';
  const cite = (line) => line.replace(' ({range})', () => (rangeShown ? '' : ' (' + span + ')'));
  if (nx.state === 'up') return cite(t('nxt_up'));
  if (nx.state === 'stretch') return cite(t('nxt_stretch'));
  if (nx.state === 'confirm') return cite(t('nxt_confirm'));
  if (nx.state === 'rep') return t('nxt_rep');
  if (nx.state === 'hold') return cite(t('nxt_hold'));
  if (nx.state === 'deload') return cite(t('nxt_deload'));
  if (nx.state === 'back') return t('nxt_back');
  if (nx.state === 'bw') return t('nxt_bw');
  return '';
}

// The reps of the working rows as they will be asked: «10» when every row
// asks the same, «12 · 12 · 10» when they differ — a lifter who just did
// twelves must not read «× 10» as being asked for fewer.
function nxtReps(nx, unit) {
  if (!nx || !nx.rows) return '';
  const at = nx.w > 0 ? toDisplayWeight(nx.w, unit) : 0;
  const reps = nx.rows.filter((x) => x.reps > 0 && (x.weight === '' ? 0 : toDisplayWeight(x.weight, unit)) === at).map((x) => fmtNum(x.reps));
  return reps.every((x) => x === reps[0]) ? (reps[0] || '') : reps.join(' · ');
}

// «62.5 KG × 8» — a Latin measurement, drawn as one ltr group by its caller.
// '' when there is no weight × reps to state (bodyweight, first time, no rule).
function nxtFigure(nx, unit) {
  if (!nx || !nx.rows || !(nx.w > 0) || !(nx.r > 0)) return '';
  return fmtNum(toDisplayWeight(nx.w, unit)) + ' ' + (unit === 'lb' ? 'LB' : 'KG') + ' × ' + nxtReps(nx, unit);
}

// What a card or a run screen asks for one exercise on one day: the result
// (`nx`, for the line) and the rows to hint. Where no rule applies — a plan
// target nxtRange cannot read, an assisted machine (lower is better there, and
// the logging convention is not ours to guess), a first time — the rows are
// last time's own figures, exactly as before v434, and never marked `sug`.
function nxtFor(exId, date, unit, target) {
  const before = DB.sessions.listByExercise(exId).filter((s) => s.date < date);
  const planned = target && Number.isInteger(target.sets) && target.sets >= 1 ? target.sets : null;
  const text = target && typeof target.reps === 'string' ? target.reps.trim() : '';
  const range = text ? nxtRange(text, planned) : { lo: NXT.lo, hi: NXT.hi };
  const ex = DB.exercises.getById(exId);
  const group = String((ex && ex.category) || '').toLowerCase();
  const nx = range && !(ex && ex.machineType === 'assisted_pullup')
    ? nextTarget(before, { today: date, unit, legs: group === 'legs', lo: range.lo, hi: range.hi, sets: planned, open: !text })
    : null;
  // A first time on a core exercise with no declared target: a plank is held,
  // not counted, so «sets of 8–12» would be a guess — only what happens next.
  if (nx && nx.state === 'first' && !text && group === 'core') nx.bare = true;
  if (nx && nx.rows) return { nx, rows: nx.rows };
  const last = before[0] || null;
  const count = planned || (last && last.sets.length) || 1;
  return { nx, rows: Array.from({ length: count }, (_, i) => ({ reps: last?.sets[i]?.reps ?? '', weight: last?.sets[i]?.weight ?? '', sug: false })) };
}

// After a session is logged on `date`: the target the NEXT session will open
// on — the figure a logged card prints, so a first day ends on a computed
// number and not on a promise. Only while that session is the exercise's
// newest: an older day edited later does not speak for what comes next.
function nxtAfter(exId, date, unit, target) {
  const newest = DB.sessions.listByExercise(exId)[0];
  if (!newest || newest.date !== date) return null;
  const next = addDaysISO(date, 1), now = todayISO();
  const got = nxtFor(exId, next > now ? next : now, unit, target);
  return got.nx && got.nx.rows ? got.nx : null;
}

// The bar chosen on the sheet, remembered for the session only — a module
// variable, no pref: a gym has one bar, and the choice dies with the tab.
let __plateBar = { kg: PLATE_SETS.kg.bars[0], lb: PLATE_SETS.lb.bars[0] };

// ---- v427: THE PLATE CALCULATOR -------------------------------------------
// One sheet: the target weight (editable, so it works standalone), the bar as
// a segmented choice, and THE ANSWER — the plates per side drawn as rounded
// rectangles that grow with their weight (no circles: device 4, contract 42),
// said as a line for a reader (aria-live), the nearest loadable weight below
// when the set falls short, and the total. `kg` is the STORED figure (the
// field's, or its ghost; 0 = nothing); everything on the sheet is in `unit`
// through ui.js's one rule. «استخدم هذا الوزن» closes the sheet FIRST and then
// hands onPick the shown weight in the unit, which the bar writes through its
// own path. Opened from the bar's plate button only — the set row carries no
// extra icon (the box fits its content).
function openPlateCalc(kg, unit, onPick) {
  const u = unit === 'lb' ? 'lb' : 'kg';
  const set = PLATE_SETS[u];
  const unitWord = t(u === 'lb' ? 'unit_lb' : 'unit_kg');
  const start = Number(kg) > 0 ? toDisplayWeight(Number(kg), u) : '';
  // Figures by FUNCTION, never a replacement string (a `$` in one is a pattern).
  const fill = (key, vars) => Object.entries(vars).reduce((txt, [k, v]) => txt.replace('{' + k + '}', () => v), t(key));
  const overlay = openModal(`
    <div class="modal-header">
      <div class="modal-title">${t('plates')}</div>
      <button class="icon-btn icon-btn-tile" data-close>${icon('close', 20)}</button>
    </div>
    <div class="form-group">
      <label class="form-label">${t('plates_target')}</label>
      <input type="number" inputmode="decimal" step="0.5" min="0" class="form-input num" data-plate-target value="${numAttr(start)}">
    </div>
    <div class="form-group">
      <label class="form-label" id="plate-bar-label">${t('plates_bar')}</label>
      <div class="unit-toggle plate-bars" role="radiogroup" aria-labelledby="plate-bar-label">
        ${set.bars.map((b) => `<button type="button" class="unit-option ${b === __plateBar[u] ? 'active' : ''}" role="radio" aria-checked="${b === __plateBar[u]}" data-plate-bar="${b}"><span class="num">${fmtNum(b)}</span> ${unitWord}</button>`).join('')}
      </div>
    </div>
    <div class="plate-answer" data-plate-answer aria-live="polite"></div>
    <button type="button" class="btn btn-primary plate-use" data-plate-use>${t('plates_use')}</button>
  `);
  if (!overlay) return;
  const target = overlay.querySelector('[data-plate-target]');
  const answer = overlay.querySelector('[data-plate-answer]');
  const heavy = set.plates[0];
  let shown = set.bars[0];   // what «استخدم هذا الوزن» writes: the LOADED weight
  const draw = () => {
    const want = Number(target.value);
    const r = platesPerSide(want, __plateBar[u], set.plates);
    shown = r.loaded;
    let line, row = '';
    if (!(want > 0) || (r.remainder >= 0 && !r.side.length)) line = t('plates_bar_only');
    else if (r.remainder < 0) line = t('plates_under_bar');
    else {
      line = fill('plates_per_side', { list: r.side.map((p) => fmtNum(p)).join(' + ') });
      // The drawing: one ltr row, a sleeve, then each plate a rounded rectangle
      // whose height follows its weight (the set's heaviest 64 px, the lightest
      // about 30). The line above says the same figures, so the row is hidden
      // from a reader.
      row = `<div class="plate-row" dir="ltr" aria-hidden="true"><span class="plate-sleeve"></span>${r.side.map((p) =>
        `<span class="plate" style="height:${Math.round(28 + 36 * (p / heavy))}px"><span class="num">${fmtNum(p)}</span></span>`).join('')}</div>`;
    }
    const nearest = r.remainder > 0 ? `<div class="plate-nearest">${fill('plates_nearest', { w: fmtNum(r.loaded), u: unitWord, d: fmtNum(r.remainder) })}</div>` : '';
    answer.innerHTML = `${row}<div class="plate-line">${line}</div>${nearest}<div class="plate-total">${fill('plates_total', { w: fmtNum(r.loaded), u: unitWord })}</div>`;
  };
  target.addEventListener('input', draw);
  const bars = [...overlay.querySelectorAll('[data-plate-bar]')];
  bars.forEach((b) => b.addEventListener('click', () => {
    __plateBar[u] = Number(b.dataset.plateBar);
    bars.forEach((x) => setChosen(x, x === b));
    draw();
  }));
  overlay.querySelector('[data-plate-use]').addEventListener('click', () => {
    const v = shown;
    closeModal();   // first: focus goes back to the field, and the bar's writer wants it there
    if (typeof onPick === 'function') onPick(v);
  });
  draw();
}

function renderSessionRun(el) {
  // Resolve the workout by DATE (continuous rotation), like session-day. The
  // day arrives on ctx.date and the unit on ctx.unit (contract 67).
  if (!viewContext.date) viewContext.date = todayISO();
  const runDateObj = new Date(viewContext.date + 'T12:00:00');
  const dow = runDateObj.getDay();   // header label = the date's weekday
  const day = DB.plan.workoutForDate(runDateObj);
  const exerciseById = Object.fromEntries(DB.exercises.list().map((e) => [e.id, e]));
  // Same shape as renderSessionDay's sdOnly: selected plan ids keep plan order,
  // while view-level additions outside the plan append. Both screens must
  // resolve to the same set, or the run walks a different workout than the one
  // its button was sitting on.
  const runOnly = Array.isArray(viewContext.runOnly) ? viewContext.runOnly : null;
  const runPlanIds = (day?.exerciseIds || []);
  // See runOrder() above the function for why the two meanings differ. With no
  // list of its own the run is the DAY AS LOGGED (dayIds) — the same list
  // session-day shows — so a swap made before the app was closed is back in
  // its place, with its sets.
  const runIds = runOnly ? runOrder(runPlanIds, runOnly, viewContext.runOrdered) : dayIds(runPlanIds, loggedOn(viewContext.date));
  const exObjs = runIds.map((id) => exerciseById[id]).filter(Boolean);
  const totalEx = exObjs.length;

  // Persist run state across re-renders (until navigation replaces viewContext).
  viewContext.unit = (viewContext.unit || DB.prefs.get().unit) === 'lb' ? 'lb' : 'kg';   // printed raw below: 'kg' or 'lb' by construction
  // RESUME, do not restart. viewContext is replaced on every navigate(), so any
  // exit — the back arrow, Android killing the WebView between sets, a reboot —
  // used to bring you back to exercise 1 with every ✓ cleared, although every
  // set was safely in the database. Open on the exercise you were on: the
  // last of the run's own with a session on this date (runResumeIdx says why
  // the last, and why only its own).
  if (viewContext.runIdx == null) {
    const logged = exObjs.filter((ex) => DB.sessions.listByExercise(ex.id).some((s) => s.date === viewContext.date)).map((ex) => ex.id);
    viewContext.runIdx = runResumeIdx(exObjs.map((ex) => ex.id), logged, runOnly ? runIds : runIds.slice(0, runPlanIds.length));
  }
  if (!viewContext.runState) viewContext.runState = {};
  if (!viewContext.runView) viewContext.runView = 'run';
  // EVERY read below goes through runCtx, never viewContext. navigate() swaps
  // viewContext synchronously, but the blur→setTimeout(0) commit of a half-typed
  // set (commitOnce) fires AFTER that swap — reading viewContext there found no
  // runState, threw, and the number never reached the database (a v291
  // regression: the coalescing defeated the flush that v221 added for exactly
  // this exit). The object captured here IS the run those listeners belong to,
  // whatever screen is showing by the time they fire.
  const runCtx = viewContext;

  // The run's own unit through ui.js's one rule (contract 66).
  function convDisplay(kg) { return toDisplayWeight(kg, runCtx.unit); }
  function convToKg(value) { return toStoredKg(value, runCtx.unit); }

  // Lazily init per-exercise sets. A FRESH log starts with EMPTY inputs and the
  // NEXT TARGET as a ghost placeholder (`ph*`; last time's own numbers where no
  // rule applies) — so there's nothing to delete, tapping ✓ takes it, and an
  // exercise you don't touch logs nothing. Re-opening today's already-logged
  // session shows its real values for editing.
  function runInit(exId) {
    if (runCtx.runState[exId]) return runCtx.runState[exId];
    const today = DB.sessions.listByExercise(exId).find((s) => s.date === runCtx.date);
    // THE GHOSTS ARE THE NEXT TARGET (v434): nxtFor answers with one row per set
    // to hint — the plan's count, else last time's — each prescribed (`sug`) or
    // repeated, and with `nx`, which the one line under the name reads.
    const got = nxtFor(exId, runCtx.date, runCtx.unit, day?.targets?.[exId]);
    const open = (g) => ({ reps: '', weight: '', done: false, phReps: g.reps, phWeight: g.weight, ...(g.sug ? { phSug: true } : {}) });
    let sets, savedId = null;
    if (today) {
      // A set that reached the database is shown ticked UNLESS it was saved
      // un-ticked (typed, then the field lost focus — the blur commit writes it
      // so nothing is lost, and records done:false so a resume does not confirm
      // what you never confirmed). Sets logged by the other paths carry no flag
      // and count as done.
      // `saved` is the stored set itself, carried so a commit EDITS it — see
      // commitExercise — instead of rebuilding it from the figures on screen.
      sets = today.sets.map((s) => ({ reps: s.reps, weight: s.weight, done: s.done !== false, phReps: s.reps, phWeight: s.weight, saved: { ...s } }));
      savedId = today.id;
      // RESUME THE PLAN, NOT ONLY THE HISTORY. How many sets you are doing
      // comes from the slot's targets or from last time, and this branch
      // dropped that the moment a session existed for today - so closing the
      // app after set 1 of 3 and coming back left ONE row, with nothing
      // waiting for the set you were about to do. Measured before the fix:
      // three rows became one. Empty rows can never invent history, because
      // commitExercise drops every row with no reps and no weight.
      //
      // The rows still ahead are read from the history BEFORE today (nxtFor
      // excludes the run date): today's own session is the newest row there
      // is, and padding to its own length is a no-op that looks like a fix.
      for (let i = sets.length; i < got.rows.length; i++) sets.push(open(got.rows[i]));
    } else {
      // Planned and prescribed sets are EMPTY until performed: a target never
      // becomes history by itself. A first-ever exercise has no ghosts at all —
      // a reps ghost there would let one ✓ log «8 × 0».
      sets = got.rows.map(open);
    }
    // A rest that is still running from BEFORE this (re-)entry points at a set
    // object that no longer exists; re-point it at its successor so un-ticking
    // that set still ends the rest (the check is by identity, on purpose).
    if (__restTimer && __restTimer.exId === exId && !sets.includes(__restTimer.setRef)) __restTimer.setRef = sets[__restTimer.setIndex] || null;
    runCtx.runState[exId] = { sets, savedSessionId: savedId, nx: got.nx };
    return runCtx.runState[exId];
  }

  // Persist one exercise's sets to the DB (add or update by date). Idempotent —
  // called when leaving an exercise and again on the final save, so a workout is
  // never lost if the app is closed mid-session.
  function commitExercise(exId, opts = {}) {
    const st = runCtx.runState[exId];
    if (!st) return false;
    // The stored set rides along (`saved`) and only the three figures this
    // screen owns are written over it, so a field this build does not know
    // survives the edit. The ghosts and flags the screen keeps on its rows are
    // its own and never reach the database.
    const cleaned = st.sets
      .map((s) => ({ ...(s.saved || {}), reps: Number(s.reps) || 0, weight: Number(s.weight) || 0, done: !!s.done }))
      .filter((s) => s.reps > 0 || s.weight > 0);
    let existingId = st.savedSessionId;
    if (!existingId) {
      const existing = DB.sessions.listByExercise(exId).find((s) => s.date === runCtx.date);
      if (existing) existingId = existing.id;
    }
    if (cleaned.length === 0) {
      if (opts.removeEmpty && existingId) {
        const result = DB.sessions.remove(existingId);
        if (!result.ok) { convenienceError(result); return false; }
        st.savedSessionId = null;
        delete st.prMsg;
        return true;
      }
      // Nothing stored and nothing to store is not a failed write: the trash on
      // an exercise with nothing logged yet trims a planned row — and was put
      // straight back, because this answered "failed".
      if (opts.removeEmpty) return true;
      if (opts.warnEmpty) showToast(t('add_at_least_one'));
      return false;
    }
    // Snapshot the personal best BEFORE writing — the other two logging paths
    // (openSessionModal, renderSessionDay) both do this, but guided mode never
    // did, so a PR set here was stored yet never celebrated. Must be taken before
    // the write, or the new set is already inside the "previous" best.
    //
    // AND IT IS HISTORY: this session's own earlier sets are left out. Every ✓,
    // field-leave and prev/next commits again, and the snapshot used to hold
    // what the previous commit had just written — so in a first-ever session
    // the second, heavier set was "a new PR" (the cold start reads
    // sessionCount, and today's own row was that one session).
    const prior = DB.sessions.prSnapshot(exId, existingId);
    if (existingId) {
      if (!DB.sessions.update(existingId, { date: runCtx.date, sets: cleaned })) { convenienceError(DB.saveState()); return false; }
      queueAlarmResync();   // a session exists for today: the evening reminders are quiet (stillDue), and the OS alarms learn it
      st.savedSessionId = existingId;
    } else {
      // Tagged 'minimum' when the run inherited a reduced day from the rest-day
      // sheet, matching renderSessionDay's save path — otherwise the same
      // reduced workout counts as a full one purely because it was logged
      // through guided mode instead of the cards.
      const created = DB.sessions.add({
        exerciseId: exId, date: runCtx.date, sets: cleaned,
        kind: runCtx.runMinimum ? 'minimum' : undefined,
        // A substitute says what it stands in for, so the day can be rebuilt
        // with it in place once this run's own list is gone (dayIds).
        replaces: runCtx.runSwaps ? runCtx.runSwaps[exId] : undefined,
      });
      if (!created) { convenienceError(DB.saveState()); return false; }
      st.savedSessionId = created.id;
      queueAlarmResync();   // the first set of the day silences the evening reminders; the OS alarm armed this morning must learn it
    }
    // Stash rather than toast: a mid-workout toast would fight the rest-timer bar
    // (and [data-next] dismisses toasts on the way out). The summary screen shows
    // it once the workout is done. RE-JUDGED on every commit, never only raised:
    // a record whose set was since corrected (a typo of 1000) or deleted goes
    // with it, where it used to stay in the summary.
    try {
      st.prMsg = checkPR(exId, prior, cleaned, runCtx.unit) || undefined;
    } catch (_) {}
    return true;
  }

  // The two numbers the owner asked for, above the set-by-set recall: the
  // heaviest weight this exercise has EVER been trained at, and the heaviest
  // from the most recent session. Both are read from the same helpers the
  // exercise-detail screen uses, so the guided screen can never quote a number
  // that page contradicts.
  //
  // Rendered ONLY when there is history: on a first-ever exercise two cells
  // reading "—" are noise.
  //
  // These two cells REPLACED the old "Last time: 10×70 · 9×72.5" strip (the
  // owner: "this bar is not important now that we added the others"). Its
  // builder and its .run-last CSS were both removed with it (v275/v277).
  // The heaviest set of a list, with the reps that were done AT that weight —
  // NOT bestStats().maxReps, which is the most reps in any set and can belong to
  // a completely different, lighter one ("80 kg × 15" when the 15 was a 40 kg
  // set). Ties on weight go to the higher rep count, because 80×8 beats 80×6.
  function topSet(sets) {
    return (sets || []).reduce((b, x) => {
      const w = Number(x.weight) || 0, r = Number(x.reps) || 0;
      if (w <= 0 && r <= 0) return b;
      return (!b || w > b.w || (w === b.w && r > b.r)) ? { w, r } : b;
    }, null);
  }

  function runStatsHtml(exId) {
    // Same rule as the next target (nxtFor): the cells describe the PAST. Today's own row
    // made "Last" flip to today's set 1 after the first ✓.
    const all = DB.sessions.listByExercise(exId).filter((s) => s.date !== runCtx.date);
    // Rendered ONLY when there is history — on a first-ever exercise two cells
    // reading "—" are noise (this is what the comment below always promised).
    if (!all.length) return '';
    // Best EVER: the heaviest single set across every session on record.
    const best = all.reduce((b, s) => {
      const t2 = topSet(s.sets);
      if (!t2) return b;
      return (!b || t2.w > b.w || (t2.w === b.w && t2.r > b.r)) ? t2 : b;
    }, null);
    // Last: the heaviest set of the most recent session — not its LAST set. A
    // drop set ends light, and "last weight 40" after a 90 top set reads as a
    // regression that never happened.
    const lastSession = all[0] || null;   // listByExercise is sorted date desc
    const last = lastSession ? topSet(lastSession.sets) : null;
    const u = runCtx.unit.toUpperCase();
    // ONE figure, not a stack: weight and reps belong side by side because they
    // describe a single set — «142.5 KG × 12», the form the next-target line
    // already writes (nxtFigure).
    //
    // TWO PARTS, AND NO «reps» WORD AFTER THE × (v439). The figure used to end
    // «× 12 تكرار» — the Home card's «80 KG × 6 reps», which has a whole card to
    // itself — and two of those cannot share a phone: measured in the app's own
    // fonts at NORMAL text, «142.5 KG × 12 تكرار» in both cells put the second
    // cell 10–19 px outside its row at 375 px, 25–34 px at 360 (cut by the
    // screen edge) and 65–74 px at 320. The × already says what the second
    // number is, and the column right under it is headed «تكرار». Each part is
    // one unbreakable group, so a figure still too long for its cell (a weight
    // of six characters on a narrow phone) breaks BEFORE the × and nowhere
    // else. A bodyweight set has no × to speak for its number: it keeps the word.
    //
    // dir="ltr" on the figure: it is a numeric expression, and in an RTL page a
    // bare "80 KG × 6" lets the bidi algorithm reorder the run around the
    // neutral ×. Pinning the direction keeps the weight first in both languages,
    // which is what the label above it promises.
    // Bodyweight sets (weight 0, reps > 0) are a supported input everywhere
    // else in the app; here they read "—" forever. Show the reps.
    const part = (html) => `<span class="run-stat-part">${html}</span>`;
    const cell = (label, ts, cls) => {
      const has = !!(ts && (ts.w > 0 || ts.r > 0));
      const figure = !has ? '<span class="run-stat-empty">—</span>'
        : ts.w > 0 ? part(`<span class="num">${fmtNum(convDisplay(ts.w))}</span><span class="run-stat-unit">${u}</span>`)
          + (ts.r > 0 ? part(`<span class="run-stat-x" aria-hidden="true">×</span><span class="num">${fmtNum(ts.r)}</span>`) : '')
        : part(`<span class="num">${fmtNum(ts.r)}</span><span class="run-stat-unit">${t('reps')}</span>`);
      return `
      <div class="run-stat ${cls}">
        <div class="run-stat-label">${label}</div>
        <div class="run-stat-figure" dir="ltr">${figure}</div>
      </div>`;
    };
    // The progress chart the owner asked to reach "from an easy place" has
    // existed on exercise-detail all along (chartHtmlForExercise). The easy
    // place is THIS strip: the two numbers people already look at are now the
    // door to the full history — instead of a second chart crowding the one
    // screen that must stay still.
    return `<button type="button" class="run-stats" data-open-detail="${exId}" aria-label="${escapeHtml(t('stats_open_chart'))}">
      ${cell(t('run_best_weight'), best, 'is-best')}
      ${cell(t('run_last_weight'), last, '')}
    </button>`;
  }

  // Guard: plan emptied while away.
  if (totalEx === 0) {
    el.innerHTML = `
      <div class="detail-top">
        <button class="back-btn" data-back aria-label="${escapeHtml(t('back'))}">${icon('back', 20)}</button>
        <div class="detail-top-title">${escapeHtml(dayName(dow, true))}</div>
      </div>
      ${emptyState({ iconName: 'dumbbell', title: t('rest_day') })}
    `;
    return;
  }

  // ----- SUMMARY SCREEN -----
  if (runCtx.runView === 'summary') {
    let totalSets = 0, totalVolume = 0;
    const rowsHtml = exObjs.map((ex) => {
      const st = runInit(ex.id);
      const done = st.sets
        .map((s) => ({ reps: Number(s.reps) || 0, weight: Number(s.weight) || 0 }))
        .filter((s) => s.reps > 0 || s.weight > 0);
      if (done.length === 0) return '';
      // State holds kg; the rows above show the run unit. Summing raw kg under an
      // LB label was off by 2.2× for LB users, right beneath rows that were right.
      done.forEach((s) => { totalSets += 1; totalVolume += s.reps * convDisplay(s.weight); });
      const setsStr = done
        .map((s) => `${fmtNum(s.reps)}×${fmtNum(convDisplay(s.weight))}`)
        .join('  ·  ');
      // Any personal best set during this run (stashed by commitExercise).
      const pr = st.prMsg ? `<div class="run-sum-pr">${escapeHtml(st.prMsg)}</div>` : '';
      return `
        <div class="run-sum-ex">
          <div class="run-sum-name">${escapeHtml(exDisplayName(ex))}</div>
          <div class="run-sum-sets num">${setsStr} <span class="run-sum-unit">${runCtx.unit.toUpperCase()}</span></div>
          ${pr}
        </div>`;
    }).join('');

    const nothing = totalSets === 0;
    el.innerHTML = `
      <div class="detail-top">
        <button class="back-btn" data-run-back aria-label="${escapeHtml(t('back_to_workout'))}">${icon('back', 20)}</button>
        <div class="detail-top-title">${escapeHtml(t('workout_summary'))}</div>
      </div>
      <div class="page-header">
        <h1 class="page-title">${escapeHtml(t('workout_summary'))}</h1>
        <p class="page-subtitle">${escapeHtml(dayName(dow, true))} · ${escapeHtml(planDayName(day?.name))}</p>
      </div>
      ${nothing
        ? emptyState({ iconName: 'dumbbell', title: t('no_sessions'), text: t('no_sets_to_save') })
        : `<div class="run-summary">
             ${rowsHtml}
             <div class="run-sum-totals">
               <div class="run-sum-total"><span class="run-sum-total-n num">${fmtNum(totalSets)}</span><span class="run-sum-total-l">${t('total_sets')}</span></div>
               <div class="run-sum-total"><span class="run-sum-total-n num">${fmtNum(Math.round(totalVolume))}</span><span class="run-sum-total-l">${t('total_volume')} (${runCtx.unit.toUpperCase()})</span></div>
             </div>
           </div>`
      }
      <button type="button" class="btn btn-primary btn-block" data-run-save style="margin-top:16px">${nothing ? `<span class="icon-mirror">${icon('back', 20)}</span> ${t('exit_no_save')}` : `${icon('check', 20)} ${t('save_session')}`}</button>
    `;

    $('[data-run-back]', el)?.addEventListener('click', () => {
      runCtx.runView = 'run';
      renderSessionRun(el);
    });
    $('[data-run-save]', el)?.addEventListener('click', () => {
      let saved = 0;
      exObjs.forEach((ex) => { if (commitExercise(ex.id)) saved += 1; });
      // Nothing logged → there's nothing to save; don't trap the user with a
      // nag. Just leave the empty session and return Home (a direct navigate,
      // not goBack — goBack early-returns on any open modal/gate and could
      // otherwise leave the user stuck on the summary).
      if (saved === 0) { navigate('home'); return; }
      // Force the underlying session-day screens to re-init from the DB so the
      // freshly-logged sessions show as "logged" when we return.
      navStack.forEach((entry) => {
        if (entry.view === 'session-day' && entry.context) entry.context.sdState = {};
      });
      if (!goBack()) navigate('session-day', { date: runCtx.date });   // session-day reads `date`; `dow` was a key nothing consumed
      // …and from the TOP (v446): it is the guided run's last word, said on the screen the run returns to.
      showToast(t('session_saved'), { top: true });   // after the navigate, which hides any toast it finds
      try { window.dispatchEvent(new CustomEvent('vault:session-saved')); } catch (_) {}
    });
    return;
  }

  // ----- SWAP / DROP THE CURRENT EXERCISE ----------------------------------
  // Both act on TODAY'S RUN, never on the plan. The machine is taken, or the
  // shoulder hurts — that is a fact about this hour, not a decision to rewrite
  // every future workout. The plan stays where it is edited: the rotation screen.
  //
  // `runOnly` is the run's own list (it already exists for the "train a lagging
  // muscle" route). It is null while the run simply follows the plan, so the
  // first edit MATERIALISES it from the ids showing right now.
  function runListNow() {
    if (!Array.isArray(runCtx.runOnly)) runCtx.runOnly = runIds.slice();
    // From here on this list IS the run's order — see the note at runIds.
    runCtx.runOrdered = true;
    return runCtx.runOnly;
  }
  // A session already logged for this exercise today. Swapping or dropping has
  // to say what happens to it rather than silently orphaning it.
  function loggedToday(exId) {
    return DB.sessions.listByExercise(exId).find((s) => s.date === runCtx.date) || null;
  }
  function replaceInRun(oldId, newId) {
    runListNow();                       // materialise + mark the list as ordered
    runCtx.runOnly = runReplace(runCtx.runOnly, oldId, newId);
    // Drop the old exercise's in-memory sets so the slot does not inherit them.
    if (runCtx.runState) delete runCtx.runState[oldId];
    // What the substitute stands in for — the PLAN's exercise, through a chain
    // of swaps — so its session can say so when it is logged (commitExercise).
    // runOnly dies with viewContext; the session does not.
    const swaps = runCtx.runSwaps || (runCtx.runSwaps = {});
    if (newId) swaps[newId] = swaps[oldId] || oldId;
    delete swaps[oldId];
  }
  // A swap changes TODAY'S list — runOnly, which dies with viewContext. "The
  // machine is taken" is usually not a one-day fact, but asking "and for good?"
  // BEFORE the swap puts a commitment in front of someone who is mid-set. So the
  // permanent change is offered AFTERWARDS, as an action on the confirmation
  // toast: one tap takes it, ignoring it lets it expire, and the workout never
  // stops either way.
  //
  // Resolved AT ACTION TIME, never captured: the toast outlives this render, and
  // between the swap and the tap the plan can be edited on another device and
  // pulled in. It writes through setSlotExercises(i, ids) — the narrow slot API
  // — because setRotation() rewrites the whole plan object and erases every
  // field it is not handed.
  function permanentSwapSlot(oldId, newId) {
    const w = DB.plan.workoutForDate(runDateObj);
    if (!w) return null;                                     // rest day / no plan
    const i = (DB.plan.get().cycle || []).indexOf(w);         // workoutForDate returns the live element
    if (i === -1) return null;
    const ids = (w.exerciseIds || []);
    if (!runSwapAllowed(ids, oldId, newId)) return null;   // see runSwapAllowed
    return { i, ids };
  }
  function offerPermanentSwap(oldId, newId) {
    if (!permanentSwapSlot(oldId, newId)) { showToast(t('run_ex_swapped')); return; }
    // The only deferred WRITE handle on this screen: it stays live for 8s and
    // survives navigation, so it is scoped to the account that raised it — the
    // same rule the convenience sheets and scoped undo already follow.
    const owner = Cloud.getLastUid();
    showToast(t('run_ex_swapped_today'), {
      duration: 8000,
      actionLabel: t('run_ex_swap_always'),
      onAction: () => {
        const slot = owner === Cloud.getLastUid() ? permanentSwapSlot(oldId, newId) : null;
        if (!slot) { showToast(t('run_ex_swap_always_gone')); return; }
        const ids = slot.ids.slice();
        ids[ids.indexOf(oldId)] = newId;
        DB.plan.setSlotExercises(slot.i, ids);
        // Same as the day editor: an exercise that is now IN the program belongs
        // in the Train list, or it is scheduled and unfindable.
        const nx = DB.exercises.getById(newId);
        if (nx && !nx.inMyList) DB.exercises.setInMyList(newId, true);
        showToast(t('run_ex_swap_always_done'));
      },
    });
  }

  function openRunExMenu() {
    const logged = loggedToday(ex.id);
    const onlyOne = totalEx <= 1;
    const overlay = openModal(`
      <div class="modal-header">
        <div><div class="modal-title">${escapeHtml(exDisplayName(ex))}</div>
        <div class="modal-subtitle">${t('run_ex_options_sub')}</div></div>
        <button class="icon-btn icon-btn-tile" data-close>${icon('close', 20)}</button>
      </div>
      <button type="button" class="btn btn-ghost btn-block" data-swap>${icon('refresh', 18)} ${t('run_ex_swap')}</button>
      <button type="button" class="btn btn-ghost btn-block" data-drop ${onlyOne ? 'disabled' : ''} style="margin-top:8px;color:var(--danger)">${icon('trash', 18)} ${t('run_ex_drop')}</button>
      <p class="calc-preview-hint" style="margin:10px 0 0">${onlyOne ? t('run_ex_only_one') : t('run_ex_today_only')}</p>
    `);
    overlay.querySelector('[data-swap]').addEventListener('click', () => { closeModal(); setTimeout(openRunExSwap, 220); });
    const dropBtn = overlay.querySelector('[data-drop]');
    if (dropBtn && !onlyOne) dropBtn.addEventListener('click', () => {
      closeModal();
      setTimeout(() => {
        const go = () => {
          if (logged) { const result = DB.sessions.remove(logged.id); if (!result.ok) { convenienceError(result); return; } }
          replaceInRun(ex.id, null);
          // Stay on the same position: the next exercise slides into it. Past
          // the end (it was last) step back one.
          runCtx.runIdx = runIdxAfterDrop(runCtx.runIdx, runListNow().length);
          renderSessionRun(el);
          showToast(t('run_ex_dropped'));
        };
        // Sets already logged today would be orphaned by a silent drop, so the
        // one destructive case is the one that asks.
        if (logged) confirmDialog({ title: t('run_ex_drop'), text: t('run_ex_drop_logged'), confirmLabel: t('delete'), variant: 'danger', onConfirm: go });
        else go();
      }, 220);
    });
  }

  // The chooser. Same category first — a swap is nearly always for the same
  // movement pattern — then everything else, and a search over both.
  function openRunExSwap() {
    const inRun = new Set(runListNow());
    const all = DB.exercises.list().filter((x) => x.id !== ex.id && !inRun.has(x.id));
    const same = all.filter((x) => x.category === ex.category);
    const rest = all.filter((x) => x.category !== ex.category);
    const overlay = openModal(`
      <div class="modal-header">
        <div><div class="modal-title">${t('run_ex_swap')}</div>
        <div class="modal-subtitle">${escapeHtml(exDisplayName(ex))}</div></div>
        <button class="icon-btn icon-btn-tile" data-close>${icon('close', 20)}</button>
      </div>
      <div class="search-wrap" style="margin-bottom:10px">${icon('search', 20)}
        <input type="search" id="swap-search" placeholder="${escapeHtml(t('search_exercises'))}" aria-label="${escapeHtml(t('search_exercises'))}"></div>
      <div class="picker-list" id="swap-list"></div>
    `);
    const list = overlay.querySelector('#swap-list');
    const draw = (q) => {
      const rows = (arr, head) => {
        const hits = arr.filter((x) => exMatchesQuery(x, q));   // the one matcher, and its Arabic fold
        if (!hits.length) return '';
        return `<div class="rot-section-sub" style="margin:6px 2px">${escapeHtml(head)}</div>` + hits.map((x) =>
          `<button type="button" class="picker-row" data-pick="${escapeHtml(x.id)}">
             <span class="picker-row-cat" data-cat="${escapeHtml(x.category || '')}"></span>
             <span class="picker-row-name">${escapeHtml(exDisplayName(x))}</span>
           </button>`).join('');
      };
      const html = rows(same, t('run_ex_same_muscle')) + rows(rest, t('run_ex_other'));
      list.innerHTML = html || `<div class="calc-preview-hint" style="text-align:center;padding:18px">${t('no_matches_simple')}</div>`;
      list.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => {
        const newId = b.dataset.pick;
        const logged = loggedToday(ex.id);
        const go = () => {
          if (logged) { const result = DB.sessions.remove(logged.id); if (!result.ok) { convenienceError(result); return; } }
          replaceInRun(ex.id, newId);
          closeModal();
          renderSessionRun(el);
          offerPermanentSwap(ex.id, newId);
        };
        if (logged) confirmDialog({ title: t('run_ex_swap'), text: t('run_ex_drop_logged'), confirmLabel: t('run_ex_swap'), variant: 'danger', onConfirm: go });
        else go();
      }));
    };
    draw('');
    const si = overlay.querySelector('#swap-search');
    let tmr = null;
    si.addEventListener('input', () => { clearTimeout(tmr); tmr = setTimeout(() => draw(si.value), 150); });
  }

  // ----- RUN SCREEN (current exercise) -----
  const idx = Math.min(runCtx.runIdx, totalEx - 1);
  runCtx.runIdx = idx;
  const ex = exObjs[idx];
  const st = runInit(ex.id);
  const isLast = idx === totalEx - 1;

  const url = exerciseImgSrc(ex);
  const machineSvg = ex.machineType ? machineSvgFor(ex.machineType) : '';
  let mediaHtml;
  if (machineSvg) {
    mediaHtml = `<div class="run-ex-media machine-bg${url ? ' sd-thumb-zoom' : ''}"${url ? ` data-thumb-src="${escapeHtml(url)}"` : ''}>${machineSvg}${url ? `<img src="${escapeHtml(url)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}</div>`;
  } else if (url) {
    mediaHtml = `<div class="run-ex-media sd-thumb-zoom" data-thumb-src="${escapeHtml(url)}" style="background-image:url('${escapeHtml(url)}')"></div>`;
  } else {
    mediaHtml = `<div class="run-ex-media fallback">${escapeHtml(initialsOf(exDisplayName(ex)))}</div>`;
  }

  const setsRows = st.sets.map((s, i) => {
    const wDisplay = (s.weight === '' || s.weight == null) ? '' : convDisplay(Number(s.weight));
    const repsVal = (s.reps === '' || s.reps == null) ? '' : s.reps;
    // Ghost hint = the next target, or last time's numbers (raw digits — a <input type=number>
    // placeholder must not carry localized digits). Fallback to 0.
    const phReps = (s.phReps === '' || s.phReps == null) ? '0' : String(s.phReps);
    const phW = (s.phWeight === '' || s.phWeight == null) ? '0' : String(convDisplay(Number(s.phWeight)));
    return `
      <div class="run-set-row${s.done ? ' done' : ''}" data-set="${i}">
        <button type="button" class="run-set-del${st.sets.length > 1 ? '' : ' is-hidden'}" data-del-set aria-label="${escapeHtml(t('delete'))}"${st.sets.length > 1 ? '' : ' tabindex="-1" aria-hidden="true"'}>${icon('trash', 16)}</button>
        <div class="run-set-n num">${i + 1}</div>
        <input type="number" inputmode="numeric" step="1" min="0" placeholder="${numAttr(phReps)}" value="${numAttr(repsVal)}" data-field="reps" aria-label="${escapeHtml(t('reps'))}">
        <input type="number" inputmode="decimal" step="0.5" min="0" placeholder="${numAttr(phW)}" value="${numAttr(wDisplay)}" data-field="weight" aria-label="${escapeHtml(runCtx.unit)}">
        <button type="button" class="run-set-done${s.done ? ' done' : ''}" data-done aria-label="${escapeHtml(t('mark_set_done'))}" aria-pressed="${!!s.done}">${icon('check', 20)}</button>
      </div>`;
  }).join('');

  el.innerHTML = `
    <div class="detail-top">
      <button class="back-btn" data-back aria-label="${escapeHtml(t('back'))}">${icon('back', 20)}</button>
      <div class="detail-top-title">${escapeHtml(planDayName(day?.name) || dayName(dow, true))}</div>
      <button type="button" class="run-ex-menu" data-ex-menu aria-label="${escapeHtml(t('run_ex_options'))}">${icon('grip', 18)}</button>
    </div>

    <div class="run-progress">
      <div class="run-progress-track"><span style="width:${Math.round(((idx + 1) / totalEx) * 100)}%"></span></div>
      <div class="run-progress-label">${t('exercise_word')} <span class="num">${fmtNum(idx + 1)}</span> ${t('of_word')} <span class="num">${fmtNum(totalEx)}</span></div>
    </div>

    <div class="run-ex">
      ${mediaHtml}
      <h1 class="run-ex-name">${escapeHtml(exDisplayName(ex))}</h1>
      ${runStatsHtml(ex.id)}
      ${planTargetHtml(day?.targets?.[ex.id])}
      ${st.nx ? `<p class="run-nxt">${escapeHtml(nxtWhy(st.nx, !!day?.targets?.[ex.id]?.reps))}</p>` : ''}
    </div>

    <div class="run-sets-head">
      <div></div>
      <div>${t('set_n')}</div>
      <div>${t('reps')}</div>
      <div>${runCtx.unit.toUpperCase()}</div>
      <div class="run-head-done">${t('done_col')}</div>
    </div>
    <div class="run-sets">${setsRows}</div>
    <button type="button" class="btn btn-ghost run-addset" data-addset>${icon('plus', 20)} ${t('add_set')}</button>

    <!-- NO manual "rest 90s" button here, by the owner's call and on the
         evidence. APPLY-vault.md §4 asks for one, and v250 added it on the
         reasoning that startRestTimer() was "unreachable from the one screen you
         actually rest on". That reasoning was simply wrong: ticking a set done
         ALREADY starts the timer (see the [data-done] handler below), which is
         the moment a rest actually begins. The button asked the user to state
         something the app had already inferred from the action they just took.
         "Finish" remains the filled button: run-next reads Finish and stays
         .btn-primary on the last exercise. -->
    <!-- mountRestBar() inserts the rest bar right here, immediately before
         .run-nav and as a direct child of the view, so it sits ABOVE the
         buttons instead of floating over them. No wrapper: a wrapper would be
         the sticky bar's containing block and would leave it no travel. -->
    <div class="run-nav">
      <button type="button" class="btn btn-ghost run-prev" data-prev ${idx === 0 ? 'disabled' : ''}><span class="icon-mirror">${icon('back', 20)}</span> ${t('previous')}</button>
      <button type="button" class="btn btn-primary run-next" data-next>${isLast ? `${t('finish')} ${icon('check', 20)}` : `${t('next')} <span class="icon-mirror">${icon('chevronRight', 20)}</span>`}</button>
    </div>
  `;

  // A logged one-set session must still expose its set delete: that explicit
  // trash tap is the user's way to remove the session, with Undo below.
  if (st.sets.length === 1 && st.savedSessionId) {
    const deleteLast = $('[data-del-set]', el);
    deleteLast?.classList.remove('is-hidden');
    deleteLast?.removeAttribute('tabindex');
    deleteLast?.removeAttribute('aria-hidden');
  }

  // Photo zoom
  el.querySelectorAll('.sd-thumb-zoom').forEach((thumb) => {
    thumb.setAttribute('role', 'button');
    thumb.setAttribute('tabindex', '0');
    if (!thumb.getAttribute('aria-label')) thumb.setAttribute('aria-label', t('view_photo'));
    const open = (e) => { e.stopPropagation(); openImageLightbox(thumb.dataset.thumbSrc, ex.name); };
    thumb.addEventListener('click', open);
    thumb.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(e); }
    });
  });

  const statsBtn = $('.run-stats[data-open-detail]', el);
  if (statsBtn) statsBtn.addEventListener('click', () =>
    navigate('exercise-detail', { exerciseId: statsBtn.dataset.openDetail }));

  // A NEW FIGURE CARRIES TO THE SETS STILL AHEAD. Each row's pale hint is its
  // own target (v434; the same set last time before that), so going from 60 to
  // 62.5 on set 1 of three left sets 2 and 3 hinting 60: the change cost a tap
  // and the keyboard on every set.
  // When a ✓ lands on figures that differ from the set's own hint, every LATER
  // row the user has not touched, whose hint was that same old figure, takes
  // the new one as its hint — the straight-sets case. A pyramid's rows hinted
  // other figures and keep them. Reps and weight are judged each on its own,
  // in the unit on screen (a pound user's 140 must not miss a 139.99 in kg).
  // Only the GHOST moves (last time's numbers stay ghosts, never values —
  // v375): nothing is written until that row's own ✓, which says where its
  // numbers came from, with Undo. `carried` remembers what this row handed on,
  // so an un-tick and a corrected figure move the same rows again.
  // THE SOURCE IS KEPT PER FIELD (`phCarry.reps` / `.weight`): a row whose reps
  // were carried may still hint last time's weight, or the suggestion's, and
  // its ✓ must not say both came from an earlier set. A field whose hint is
  // already the very figure the ticked set logged counts as carried too — in
  // straight sets that weight IS the earlier set's number.
  function runSetUntouched(x) {
    return !x.done && (x.reps === '' || x.reps == null) && (x.weight === '' || x.weight == null);
  }
  const CARRY_FIELDS = [['reps', 'phReps'], ['weight', 'phWeight']];
  function carryHint(i) {
    const src = st.sets[i];
    const shown = (v, field) => (v === '' || v == null) ? '' : String(field === 'weight' ? convDisplay(Number(v)) : Number(v));
    const took = new Set();
    for (const [field, ph] of CARRY_FIELDS) {
      const now = shown(src[field], field);
      const was = shown(src[ph], field);
      const handed = (src.carried && src.carried[field]) || null;
      if (now === '' || (now === was && !handed)) continue;
      const from = new Set([was, handed].filter((v) => v != null));
      for (let j = i + 1; j < st.sets.length; j++) {
        const x = st.sets[j];
        if (!runSetUntouched(x) || !from.has(shown(x[ph], field)) || shown(x[ph], field) === now) continue;
        x[ph] = src[field];
        x.phCarry = { ...(x.phCarry && typeof x.phCarry === 'object' ? x.phCarry : {}), [field]: true };
        took.add(x);
        const inp = el.querySelector(`.run-set-row[data-set="${j}"] [data-field="${field}"]`);
        if (inp) inp.placeholder = now;
      }
      src.carried = { ...(src.carried || {}), [field]: now };
    }
    took.forEach((x) => CARRY_FIELDS.forEach(([field, ph]) => {
      const mine = shown(src[field], field);
      if (!x.phCarry[field] && mine !== '' && shown(x[ph], field) === mine) x.phCarry[field] = true;
    }));
  }

  // ---- v427: THE QUICK-ADJUST BAR ------------------------------------------
  // At the gym a set is logged with taps, not typing. ONE bar per screen, made
  // here and MOVED: a set input taking focus puts it directly after that row
  // (in the flow — nothing fixed, nothing over the keyboard, nothing on the
  // sticky rest bar); losing focus takes it away ~120 ms later unless the
  // focus went into the bar or onto another set input (then it moves). Its
  // buttons cancel pointerdown/mousedown so the input KEEPS focus and the
  // keyboard stays — a tap here never fires the blur commit. A tap adds its
  // step to the figure in the field, or to the GHOST when the field is empty
  // («+2.5» on an untouched set is its target + 2.5), writes the value and
  // dispatches `input` so the listeners below see it; it COMMITS nothing —
  // the ✓ and the blur commit stay the writers (v296's law, through runCtx).
  // The plate button opens the calculator on the same figure, in kg through
  // ui.js's rule; the sheet hands back the unit's figure the same way.
  const adjust = document.createElement('div');
  adjust.className = 'run-adjust';
  adjust.setAttribute('dir', 'ltr');   // a group of figures: the «−» steps first in both languages
  let adjustFor = null;     // the input the bar serves
  let adjustLeave = null;   // the focusout timer
  const unitWord = t(runCtx.unit === 'lb' ? 'unit_lb' : 'unit_kg');
  const weightSteps = runCtx.unit === 'lb' ? [-5, -2.5, 2.5, 5, 10] : [-2.5, -1, 1, 2.5, 5];
  const adjustHtml = (field) => {
    const steps = field === 'reps' ? [-1, 1] : weightSteps;
    const btns = steps.map((d) => {
      const label = field === 'reps' ? t(d > 0 ? 'adj_rep_up' : 'adj_rep_down')
        : t(d > 0 ? 'adj_up' : 'adj_down').replace('{x}', () => fmtNum(Math.abs(d))).replace('{u}', () => unitWord);
      return `<button type="button" class="run-adjust-btn num${d > 0 ? ' is-up' : ''}" data-adj="${d}" aria-label="${escapeHtml(label)}">${d > 0 ? '+' : '−'}${fmtNum(Math.abs(d))}</button>`;
    });
    // v429: the steps are ONE joined strip that fills the row (equal cells, a
    // hairline between them); the plate button is a square of the strip's
    // height beside it — glyph only, named by its label — so the weight bar is
    // one line at 320 px with larger text and never leaves a button alone.
    const plates = field === 'weight'
      ? `<button type="button" class="run-adjust-plates" data-plates aria-label="${escapeHtml(t('plates'))}" title="${escapeHtml(t('plates'))}">${icon('dumbbell', 20)}</button>` : '';
    return `<div class="run-adjust-steps">${btns.join('')}</div>${plates}`;
  };
  const adjustBase = (inp) => {
    const n = parseFloat(inp.value !== '' ? inp.value : inp.placeholder);
    return Number.isFinite(n) ? n : 0;
  };
  // The bar's one writer: the value, an `input` event for the listeners below,
  // focus kept and the text selected so the next tap or key replaces it.
  const adjustApply = (inp, value) => {
    inp.value = String(value);
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    try { inp.focus({ preventScroll: true }); inp.select(); } catch (_) {}
  };
  const inSets = (node) => !!(node && node.matches && node.matches('.run-set-row input') && el.contains(node));
  const adjustShow = (inp, row) => {
    if (adjustLeave) { clearTimeout(adjustLeave); adjustLeave = null; }
    const field = inp.dataset.field;
    if (adjust.dataset.field !== field) { adjust.dataset.field = field; adjust.innerHTML = adjustHtml(field); }
    adjustFor = inp;
    if (row.nextElementSibling !== adjust) row.insertAdjacentElement('afterend', adjust);
  };
  const adjustHide = (e) => {
    const to = e.relatedTarget;
    if (to && (adjust.contains(to) || inSets(to))) return;
    if (adjustLeave) clearTimeout(adjustLeave);
    adjustLeave = setTimeout(() => {
      adjustLeave = null;
      const now = document.activeElement;
      if (adjust.contains(now) || inSets(now)) return;
      adjustFor = null;
      adjust.remove();
    }, 120);
  };
  adjust.addEventListener('pointerdown', (e) => e.preventDefault());
  adjust.addEventListener('mousedown', (e) => e.preventDefault());
  adjust.addEventListener('focusout', adjustHide);
  adjust.addEventListener('click', (e) => {
    const inp = adjustFor;
    if (!inp || !inp.isConnected) return;
    const step = e.target.closest('[data-adj]');
    if (step) { adjustApply(inp, runAdjustValue(adjustBase(inp), Number(step.dataset.adj), inp.dataset.field, runCtx.unit)); return; }
    if (e.target.closest('[data-plates]')) {
      openPlateCalc(convToKg(adjustBase(inp)), runCtx.unit, (v) => { if (inp.isConnected) adjustApply(inp, v); });
    }
  });

  // Set inputs → write to state as the user types. Tapping an input selects its
  // content so a new number REPLACES the old one (no manual deleting).
  el.querySelectorAll('.run-set-row').forEach((row) => {
    const i = Number(row.dataset.set);
    row.querySelectorAll('input').forEach((inp) => {
      inp.addEventListener('focus', () => { try { inp.select(); } catch (_) {} });
      // The quick-adjust bar under THIS row while the field has focus (v427).
      inp.addEventListener('focusin', () => adjustShow(inp, row));
      inp.addEventListener('focusout', adjustHide);
      inp.addEventListener('input', () => {
        const v = inp.value;
        if (inp.dataset.field === 'weight') {
          st.sets[i].weight = v === '' ? '' : convToKg(v);
        } else {
          st.sets[i].reps = v === '' ? '' : Number(v);
        }
      });
      // WRITE IT THE MOMENT THE FIELD IS LEFT. `input` above only updates the
      // in-memory runState; until this was added, a number typed here reached
      // the database only when the user moved to another exercise or finished
      // the workout — so closing the app, or backing out mid-set, silently threw
      // the number away.
      //
      // On `change`, not on `input`: every keystroke would mean a localStorage
      // write plus a cloud dirty-flag on a blob that is synced whole, and "48"
      // would be persisted as 4 then 48. `change` on a number input fires when
      // the value is committed and focus leaves, which is exactly "typed it and
      // moved to something else". `blur` covers the case where the value did not
      // change but the row was completed by other means.
      // ONE write per field-leave. `change` and `blur` both fire on the same
      // focus loss when the value changed, and each commit serialises the whole
      // blob — so every edited field cost two full writes. Coalesce them into
      // one on the next tick (`change` alone is kept for Enter on a keyboard,
      // which commits without a blur). No warnEmpty here: clearing a number to
      // retype it is editing, not a mistake; ✓ and Finish are where an empty
      // set is worth a word.
      let commitQueued = false;
      const commitOnce = () => {
        if (commitQueued) return;
        commitQueued = true;
        // { top: true } (v446): this runs one task AFTER the field's blur, and the blur is often the
        // run being left (Back, a reminder tapped) — by then the screen is the next one, and the run's
        // own Undo would be raised at its foot.
        setTimeout(() => { commitQueued = false; offerUndo(t('session_updated'), withUndo(() => commitExercise(ex.id)), { top: true }); }, 0);
      };
      inp.addEventListener('change', commitOnce);
      inp.addEventListener('blur', commitOnce);
    });
    // ✓ Done → mark the set complete + start the rest timer. If the row is still
    // empty, fill it from the ghost — one tap takes the next target (v434), or
    // «same as last time» where no rule applies.
    row.querySelector('[data-done]')?.addEventListener('click', () => {
      const set = st.sets[i];
      // Did this ✓ INVENT the numbers? Ticking an untouched row fills it from
      // last time's ghost and commits — a performed set the user never typed —
      // and un-ticking does NOT take it back (it only flips done:false, and an
      // un-ticked set still counts in stats and PRs, v298). Measured before
      // this: tick an empty row and DB.sessions holds {reps:8,weight:40} with
      // no toast raised anywhere. So the one ✓ that can surprise you is the one
      // that offers Undo; an ordinary ✓ over numbers you typed does not,
      // because a toast every ninety seconds mid-workout is noise and that tick
      // is already its own undo.
      let invented = false;
      const inventedFields = [];
      const hadSession = !!st.savedSessionId;
      if (!set.done) {
        if ((set.reps === '' || set.reps == null) && set.phReps !== '' && set.phReps != null) {
          set.reps = Number(set.phReps);
          invented = true; inventedFields.push('reps');
          const r = row.querySelector('[data-field="reps"]'); if (r) r.value = String(set.reps);
        }
        if ((set.weight === '' || set.weight == null) && set.phWeight !== '' && set.phWeight != null) {
          set.weight = set.phWeight;
          invented = true; inventedFields.push('weight');
          const w = row.querySelector('[data-field="weight"]'); if (w) w.value = String(convDisplay(Number(set.weight)));
        }
        // A set with no numbers cannot be "done". On a first-ever exercise the
        // ghost is empty, so ✓ used to light the row green and start the rest
        // while nothing was saved — and the toast was easy to miss mid-set.
        // Refuse it visibly and leave the row untouched.
        if (!(Number(set.reps) > 0 || Number(set.weight) > 0)) { showToast(t('add_at_least_one')); return; }
        set.done = true;
        carryHint(i);   // a new figure becomes the hint of the straight sets ahead (ghosts only)
        buzz();
        startRestTimer(restDefaultSec(), i, ex.id, set);
      } else {
        set.done = false;
        // Only the set that STARTED the rest may end it by being un-ticked.
        // By OBJECT, not index: deleting or undoing a set above this one shifts
        // every index, and the runState set objects survive re-renders.
        if (__restTimer && __restTimer.setRef === set) stopRestTimer();
      }
      row.classList.toggle('done', set.done);
      row.querySelector('[data-done]').classList.toggle('done', set.done);
      row.querySelector('[data-done]').setAttribute('aria-pressed', String(set.done));
      // Ticking a set is the strongest "I finished this" signal in the screen,
      // and it can fill the row from the ghost values without any field being
      // touched — so it must persist on its own, not wait for a blur.
      //
      // withUndo marks the ledger BEFORE the write, the same guard the blur
      // commit uses: commitExercise can decline to write, and offering the
      // PREVIOUS entry would undo something the user never asked about — which
      // is worse than offering nothing. Numbers that came from the suggestion
      // say so, and so do numbers an earlier set of this workout handed on
      // (carryHint); "last time's numbers" would be untrue for either.
      const written = withUndo(() => commitExercise(ex.id));
      if (invented) {
        // One source per invented field — carried, suggested or last time's —
        // and the toast names it only when they agree; a mix is said as a mix.
        const from = new Set(inventedFields.map((f) => (set.phCarry && set.phCarry[f]) ? 'carry' : set.phSug ? 'sug' : 'filled'));
        const src = from.size === 1 ? [...from][0] : 'mixed';
        // Literal keys, never t('run_' + …): a prefix family would count every
        // run_* key as reachable for contract 38.
        const said = {
          carry: ['run_carry_saved', 'run_carry_updated'], sug: ['run_sug_saved', 'run_sug_updated'],
          filled: ['run_filled_saved', 'run_filled_updated'], mixed: ['run_mixed_saved', 'run_mixed_updated'],
        }[src];
        offerUndo(t(said[hadSession ? 1 : 0]), written);
      }
    });
    // Delete this set and persist immediately. A logged one-set exercise can be
    // removed this way too; Undo puts it back at its original position. Only a
    // delete that WROTE offers Undo: an empty row was never in the database,
    // and the entry before it — the set just logged — is not this tap's.
    row.querySelector('[data-del-set]')?.addEventListener('click', () => {
      if (st.sets.length <= 1 && !st.savedSessionId) return;
      const previous = st.sets.slice();
      st.sets.splice(i, 1);
      const written = withUndo(() => commitExercise(ex.id, { removeEmpty: true }));
      if (!written.value) { st.sets = previous; return; }
      renderSessionRun(el);
      offerUndo(t('set_deleted'), written);
    });
  });

  $('[data-addset]', el)?.addEventListener('click', () => {
    const prev = st.sets[st.sets.length - 1];
    const hint = (v, ph) => (v !== '' && v != null ? v : (ph != null ? ph : ''));
    // New set starts EMPTY, hinting the previous set (its typed value, else its
    // own ghost) so ✓ still means "same again" without anything to delete.
    st.sets.push({
      reps: '', weight: '', done: false,
      phReps: prev ? hint(prev.reps, prev.phReps) : '',
      phWeight: prev ? hint(prev.weight, prev.phWeight) : '',
      // A row added under an untouched one hints the same figures FROM THE SAME
      // SOURCE, so its ✓ names it truly (v434): the suggestion — or an earlier
      // set of this workout, where carryHint had replaced the target (a typed 60
      // under a 62.5 target is the lifter's own number, not «the suggested» one).
      ...(prev && prev.phSug && runSetUntouched(prev) ? { phSug: true } : {}),
      ...(prev && prev.phCarry && runSetUntouched(prev) ? { phCarry: { ...prev.phCarry } } : {}),
    });
    renderSessionRun(el);
  });

  $('[data-prev]', el)?.addEventListener('click', () => {
    if (idx === 0) return;
    // Leaving this exercise ends its "Undo set" window — the toast restores into
    // THIS exercise's state, so it must not linger onto another exercise.
    hideToast();
    // Keep the rest timer running when moving between exercises (it lives on
    // .app and survives the re-render) — the user asked for it not to reset.
    commitExercise(ex.id);
    runCtx.runIdx = idx - 1;
    renderSessionRun(el);
  });

  $('[data-ex-menu]', el)?.addEventListener('click', openRunExMenu);

  $('[data-next]', el)?.addEventListener('click', () => {
    hideToast();   // end this exercise's Undo window before moving on
    // Keep the rest timer running when moving to the NEXT exercise (don't reset
    // on navigate); only tear it down when the workout is actually finished.
    commitExercise(ex.id);
    if (isLast) {
      clearRestTimer();
      runCtx.runView = 'summary';
    } else {
      runCtx.runIdx = idx + 1;
    }
    renderSessionRun(el);
  });

  // The template above replaced this screen's DOM, taking the rest bar's slot
  // with it. Adding a set and moving to the next exercise BOTH re-render while
  // a rest is running, so re-attach the live element — same node, same running
  // interval, same listeners; the countdown does not restart.
  mountRestBar();
}

// ==========================================================================
// CALENDAR VIEW
// ==========================================================================
function renderCalendar(el) {
  const today = new Date();
  const ctx = viewContext.calendar || { year: today.getFullYear(), month: today.getMonth() };
  viewContext.calendar = ctx;

  const monthDate = new Date(ctx.year, ctx.month, 1);

  const monthLabel = monthDate.toLocaleDateString(
    (DB.prefs.get().lang || 'en') === 'ar' ? 'ar-u-nu-latn' : 'en-US',
    { month: 'long', year: 'numeric' }
  );

  // The sets-per-day map that used to be built HERE was dead: buildGrid()
  // computes its own `byDate`, and nothing ever read this one. It cost a full
  // listAll() copy+sort plus one Date allocation per session on every open —
  // for a value that was thrown away. `firstDow`/`daysInMonth` went with it for
  // the same reason: buildGrid recomputes both.

  function lvlFor(count) {
    if (count <= 0) return 0;
    if (count <= 3) return 1;
    if (count <= 8) return 2;
    if (count <= 15) return 3;
    return 4;
  }

  const dowLabels = ['dow_sun', 'dow_mon', 'dow_tue', 'dow_wed', 'dow_thu', 'dow_fri', 'dow_sat']
    .map((k) => `<div class="calendar-dow">${escapeHtml(t(k))}</div>`).join('');

  // Build just the month grid + label — called on prev/next so month nav
  // repaints only the grid, not the whole view (header, legend stay put).
  function buildGrid() {
    const first = new Date(ctx.year, ctx.month, 1);
    const firstDowN = first.getDay();
    const daysN = new Date(ctx.year, ctx.month + 1, 0).getDate();
    // One un-sorted pass, matched on the ISO string's own prefix. listAll()
    // copies and sorts, and neither matters here — a date-keyed bucket does not
    // care about order — and a Date per session just to read back the month it
    // was already spelling out is work the string does for free.
    const monthPrefix = `${ctx.year}-${String(ctx.month + 1).padStart(2, '0')}-`;
    const byDate = {};
    (DB.getAll().sessions || []).forEach((s) => {
      if (!s || !s.date || s.date.lastIndexOf(monthPrefix, 0) !== 0) return;
      byDate[s.date] = (byDate[s.date] || 0) + ((s.sets && s.sets.length) || 0);
    });
    const empties = Array.from({ length: firstDowN }, () => `<div class="calendar-cell empty"></div>`).join('');
    const cells = Array.from({ length: daysN }, (_, i) => {
      const day = i + 1;
      const iso = `${ctx.year}-${String(ctx.month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const lvl = lvlFor(byDate[iso] || 0);
      const isToday = today.getFullYear() === ctx.year && today.getMonth() === ctx.month && today.getDate() === day;
      // A pulled-forward or declined day is the only thing on this grid that is
      // about the PLAN rather than about what was logged, so it gets a corner
      // tick rather than another ring — `today` already owns the inset ring, and
      // a day can be both.
      const moved = DB.plan.isExtra(iso);
      const skipped = !moved && DB.plan.isRest(iso);
      const mark = moved ? ' is-moved' : skipped ? ' is-skipped' : '';
      const label = formatDate(iso) + (moved ? ' · ' + t('day_moved_in') : skipped ? ' · ' + t('day_rest_taken') : '');
      return `<button class="calendar-cell lvl-${lvl}${isToday ? ' today' : ''}${mark}"
              data-day-iso="${iso}" aria-label="${escapeHtml(label)}">${fmtNum(day)}</button>`;
    }).join('');
    return empties + cells;
  }

  el.innerHTML = `
    <div class="detail-top">
      <button class="back-btn" data-back aria-label="${escapeHtml(t('back'))}">${icon('back', 20)}</button>
      <div class="detail-top-title">${t('calendar_title')}</div>
    </div>

    <div class="page-header">
      <h1 class="page-title">${t('calendar_title')}</h1>
      <p class="page-subtitle">${t('calendar_subtitle')}</p>
    </div>

    <div class="calendar-head">
      <button class="calendar-nav-btn" id="cal-prev" aria-label="${escapeHtml(t('prev_month'))}">${icon('back', 20)}</button>
      <div class="calendar-month-label" id="cal-month-label">${escapeHtml(monthLabel)}</div>
      <button class="calendar-nav-btn" id="cal-next" aria-label="${escapeHtml(t('next_month'))}">${icon('chevronRight', 20)}</button>
    </div>

    <div class="calendar-dow-row">${dowLabels}</div>
    <div class="calendar-grid" id="calendar-grid">${buildGrid()}</div>

    <div class="calendar-legend">
      <span>—</span>
      <span class="calendar-legend-dot" style="background:var(--surface-2)"></span>
      <span class="calendar-legend-dot" style="background:rgba(var(--accent-rgb),0.18)"></span>
      <span class="calendar-legend-dot" style="background:rgba(var(--accent-rgb),0.32)"></span>
      <span class="calendar-legend-dot" style="background:rgba(var(--accent-rgb),0.55)"></span>
      <span class="calendar-legend-dot" style="background:var(--accent)"></span>
      <span>+</span>
    </div>

    <!-- A mark nobody can decode is decoration. Only rendered when the month
         actually contains one, so a user who has never moved a day never sees a
         legend for a thing they have never done. -->
    <div class="cal-plan-legend" id="cal-plan-legend"></div>
  `;

  function repaintMonth() {
    const label = $('#cal-month-label', el);
    const grid = $('#calendar-grid', el);
    if (label) label.textContent = new Date(ctx.year, ctx.month, 1)
      .toLocaleDateString((DB.prefs.get().lang || 'en') === 'ar' ? 'ar-u-nu-latn' : 'en-US', { month: 'long', year: 'numeric' });
    if (grid) grid.innerHTML = buildGrid();
    paintPlanLegend();
  }

  // Derived from the grid that was just built, so the legend can never claim a
  // mark the month does not contain.
  function paintPlanLegend() {
    const box = $('#cal-plan-legend', el);
    const grid = $('#calendar-grid', el);
    if (!box || !grid) return;
    const rows = [];
    if (grid.querySelector('.is-moved')) {
      rows.push(`<span class="cal-plan-key"><i class="cal-plan-tick moved"></i>${escapeHtml(t('day_moved_in'))}</span>`);
    }
    if (grid.querySelector('.is-skipped')) {
      rows.push(`<span class="cal-plan-key"><i class="cal-plan-tick skipped"></i>${escapeHtml(t('day_rest_taken'))}</span>`);
    }
    box.innerHTML = rows.join('');
  }
  paintPlanLegend();

  $('#cal-prev', el).addEventListener('click', () => {
    if (ctx.month === 0) { ctx.month = 11; ctx.year -= 1; } else ctx.month -= 1;
    repaintMonth();
  });
  $('#cal-next', el).addEventListener('click', () => {
    if (ctx.month === 11) { ctx.month = 0; ctx.year += 1; } else ctx.month += 1;
    repaintMonth();
  });

  // Delegated — cells are rebuilt on month nav, one listener survives.
  // Tapping a day opens that day's session (view / edit / log) instead of a
  // read-only popup — the calendar is no longer a dead end.
  $('#calendar-grid', el).addEventListener('click', (e) => {
    const cell = e.target.closest('[data-day-iso]');
    if (cell) navigate('session-day', { date: cell.dataset.dayIso });
  });
}

// ==========================================================================
// SUPPLEMENTS VIEW
// ==========================================================================
const SUPP_COLORS = ['#22d3ee', '#34d399', '#fbbf24', '#f472b6', '#a855f7', '#fb923c', '#60a5fa', '#f87171'];

// Common supplements, so the usual ones are one tap instead of typed by hand.
// Names carry their own `ar` rather than going through t(): this is DATA (like
// the seeded exercises), not interface chrome, and 20 entries would otherwise add
// 40 translation keys that no other screen ever reads. Doses are the ordinary
// serving — always editable after the tap, and the manual fields stay open.
const SUPP_PRESETS = [
  { en: 'Whey Protein',  ar: 'بروتين واي',      dose: '30 g',    color: '#60a5fa' },
  { en: 'Creatine',      ar: 'كرياتين',          dose: '5 g',     color: '#22d3ee' },
  { en: 'Multivitamin',  ar: 'فيتامينات متعددة', dose: '1',       color: '#fbbf24' },
  { en: 'Vitamin D3',    ar: 'فيتامين د',        dose: '2000 IU', color: '#fbbf24' },
  { en: 'Omega-3',       ar: 'أوميغا ٣',         dose: '1000 mg', color: '#fb923c' },
  { en: 'Magnesium',     ar: 'مغنيسيوم',         dose: '400 mg',  color: '#a855f7' },
  { en: 'Zinc',          ar: 'زنك',              dose: '25 mg',   color: '#60a5fa' },
  { en: 'Vitamin C',     ar: 'فيتامين ج',        dose: '500 mg',  color: '#fb923c' },
  { en: 'Iron',          ar: 'حديد',             dose: '18 mg',   color: '#f87171' },
  { en: 'Caffeine',      ar: 'كافيين',           dose: '200 mg',  color: '#f87171' },
  { en: 'Pre-workout',   ar: 'ما قبل التمرين',   dose: '1 scoop', color: '#f472b6' },
  { en: 'Beta-Alanine',  ar: 'بيتا ألانين',      dose: '3 g',     color: '#f472b6' },
  { en: 'BCAA',          ar: 'أحماض أمينية BCAA', dose: '5 g',    color: '#34d399' },
  { en: 'EAA',           ar: 'أحماض أمينية EAA',  dose: '10 g',   color: '#34d399' },
  { en: 'Collagen',      ar: 'كولاجين',          dose: '10 g',    color: '#f472b6' },
  { en: 'L-Carnitine',   ar: 'إل-كارنيتين',      dose: '2 g',     color: '#22d3ee' },
  { en: 'Ashwagandha',   ar: 'أشواغاندا',        dose: '600 mg',  color: '#a855f7' },
  { en: 'Probiotic',     ar: 'بروبيوتيك',        dose: '1',       color: '#34d399' },
];

function suppPresetName(p) { return (DB.prefs.get().lang === 'ar') ? p.ar : p.en; }

function renderSupplements(el) {
  const list = DB.supplements.list();
  const todayIso = todayISO();

  // One supplement row — rebuilt in place on toggle (class + streak change),
  // so a tap never re-renders the whole list or resets the scroll position.
  function suppRowHtml(s) {
    const taken = DB.supplements.isTaken(s.id, todayIso);
    const streak = DB.supplements.streak(s.id);
    return `
      <div class="supp-row ${taken ? 'taken' : ''}" data-supp-row="${s.id}">
        <div class="supp-color" style="background:${/^#[0-9a-fA-F]{3,8}$/.test(s.color) ? s.color : '#888888'}"></div>
        <div class="supp-main">
          <div class="supp-name">${escapeHtml(s.name)}</div>
          ${s.dose ? `<div class="supp-dose">${escapeHtml(s.dose)}</div>` : ''}
          ${streak > 0 ? `<div class="supp-streak">${icon('flame', 16)} ${suppStreakLabel(streak)}</div>` : ''}
        </div>
        <button class="supp-toggle ${taken ? 'taken' : ''}" data-toggle-supp="${s.id}" aria-label="${escapeHtml(taken ? t('taken') : t('not_taken'))}">
          ${icon(taken ? 'check' : 'plus', 18)}
        </button>
        <div class="data-actions">
          <button class="icon-btn" data-edit-supp="${s.id}" aria-label="${escapeHtml(t('edit'))}">${icon('edit', 16)}</button>
        </div>
      </div>
    `;
  }

  const anyUntaken = list.some((s) => !DB.supplements.isTaken(s.id, todayIso));

  el.innerHTML = `
    <div class="detail-top">
      <button class="back-btn" data-back aria-label="${escapeHtml(t('back'))}">${icon('back', 20)}</button>
      <div class="detail-top-title">${t('supplements_title')}</div>
    </div>

    <div class="page-header">
      <div class="page-eyebrow">${escapeHtml(formatDate(todayIso))}</div>
      <h1 class="page-title">${t('supplements_title')}</h1>
      <p class="page-subtitle">${t('supplements_subtitle')}</p>
    </div>

    <div class="row-between mb-16">
      <div class="section-title" style="margin:0">${t('todays_doses')}</div>
      <div style="display:flex;gap:8px">
        ${list.length > 0 ? `<button class="btn btn-ghost" id="take-all-btn" ${anyUntaken ? '' : 'disabled style="opacity:.5"'}>${icon('check', 20)} ${t('take_all')}</button>` : ''}
        <button class="btn btn-primary" id="add-supp-btn">${icon('plus', 20)} ${t('new_supplement')}</button>
      </div>
    </div>

    <div class="data-list" id="supp-list">
      ${list.length === 0
        ? emptyState({ iconName: 'pill', title: t('no_supplements'), text: t('no_supplements_text') })
        : list.map(suppRowHtml).join('')
      }
    </div>
  `;

  // Replace ONE supplement's row DOM in place from current DB state.
  function refreshSuppRow(id) {
    const row = el.querySelector(`[data-supp-row="${id}"]`);
    const s = DB.supplements.list().find((x) => x.id === id);
    if (!row || !s) return;
    row.outerHTML = suppRowHtml(s);
  }

  function syncTakeAllBtn() {
    const btn = $('#take-all-btn', el);
    if (!btn) return;
    const untaken = DB.supplements.list().some((s) => !DB.supplements.isTaken(s.id, todayIso));
    btn.disabled = !untaken;
    btn.style.opacity = untaken ? '' : '.5';
  }

  $('#add-supp-btn', el).addEventListener('click', () => openSupplementModal());

  // `todayIso` is the RENDER-time day. A tick after midnight on a screen that was
  // never backgrounded (so DATE_DERIVED_VIEWS never repainted it) wrote the
  // morning's doses against yesterday. Home's cardio row already answers this:
  // when the day has moved, repaint instead of writing the wrong day.
  const dayMoved = () => { if (todayISO() !== todayIso) { renderView('supplements'); return true; } return false; };
  $('#take-all-btn', el)?.addEventListener('click', () => {
    if (dayMoved()) return;
    DB.supplements.list().forEach((s) => {
      if (!DB.supplements.isTaken(s.id, todayIso)) {
        DB.supplements.setTaken(s.id, todayIso, true);
        refreshSuppRow(s.id);
      }
    });
    syncTakeAllBtn();
    showToast(t('all_taken'));
  });

  // Delegated toggle + edit — in-place row refresh, no full re-render.
  $('#supp-list', el).addEventListener('click', (e) => {
    const toggle = e.target.closest('[data-toggle-supp]');
    if (toggle) {
      if (dayMoved()) return;
      const id = toggle.dataset.toggleSupp;
      const isTaken = DB.supplements.isTaken(id, todayIso);
      DB.supplements.setTaken(id, todayIso, !isTaken);
      refreshSuppRow(id);
      syncTakeAllBtn();
      showToast(!isTaken ? t('taken') : t('not_taken'));
      return;
    }
    const edit = e.target.closest('[data-edit-supp]');
    if (edit) openSupplementModal(edit.dataset.editSupp);
  });
}

// Reminders: the master switch, the water schedule, and a read-only summary of
// what is actually queued. Supplement times are edited on each supplement, so
// this screen never becomes a second place to define them.
function openRemindersModal() {
  const render = () => {
    openModal(`
      <div class="modal-header">
        <div>
          <div class="modal-title">${t('remind_title')}</div>
        </div>
        <button class="icon-btn icon-btn-tile" data-close aria-label="${escapeHtml(t('close'))}">${icon('close', 20)}</button>
      </div>

      <!-- The master switch and the water schedule USED to live here. They were
           removed when the schedule moved to DB.notif: sync() no longer reads
           reminders.enabled or reminders.water, so both controls had become
           inert — they would have written a value nothing consults and told the
           user something was on or off when it was neither. Scheduling is the
           notifications page now; this modal is the native health check only.

           THE STATUS BOX BELOW WAS MISSING. paintStatus() has always begun by
           looking up #rem-status and bailing when it is absent — and when the
           two controls were deleted, the element went with them. So the screen
           whose entire job is to explain why a reminder never arrived rendered
           a title, a test button, and nothing else. Every diagnosis it computes
           — permission state, what Android actually holds, the exact-alarm fix,
           the battery hint — was thrown away at that first line. -->
      <div class="rem-status" id="rem-status"></div>

      <button type="button" class="settings-action-row" id="rem-test" style="margin-top:8px">
        <div class="settings-action-icon icon-mirror">${icon('send', 20)}</div>
        <div class="settings-action-main">
          <div class="settings-action-title">${t('remind_test')}</div>
          <div class="settings-action-sub">${t('remind_test_sub')}</div>
        </div>
      </button>

      <div class="form-actions">
        <button type="button" class="btn btn-primary btn-block" data-close>${t('done')}</button>
      </div>
    `);

    // Filled after paint: diagnose() has to cross the native bridge.
    const paintStatus = async () => {
      const box = $('#rem-status');
      if (!box || !window.Notify) return;
      const d = await Notify.diagnose();
      const rows = [];
      if (d.osEnabled === false) rows.push(`<div class="rem-status-row bad">${t('remind_stat_off')}</div>`);
      rows.push(`<div class="rem-status-row ${d.permission === 'granted' ? 'ok' : 'bad'}">${
        d.permission === 'granted' ? t('remind_stat_perm_ok') : t('remind_stat_perm_no')}</div>`);
      if (d.native && d.pending !== null) {
        rows.push(`<div class="rem-status-row ${d.pending ? 'ok' : ''}">${fmtNum(d.pending)} ${t('remind_stat_queued')}</div>`);
        // What we INTENDED vs what Android is holding. The two diverge whenever
        // the OS silently drops part of a schedule, and a screen that reports
        // only the intention looks healthy while nothing is armed. `+1` is the
        // test notification's own slot, which sync() never sweeps.
        if (d.scheduled && d.pending < d.scheduled) {
          rows.push(`<div class="rem-status-row bad">${escapeHtml(
            t('remind_stat_mismatch').replace('{a}', fmtNum(d.pending)).replace('{b}', fmtNum(d.scheduled)))}</div>`);
        }
        rows.push(`<div class="rem-status-row">${escapeHtml(
          t('notif_arm_days').replace('{n}', fmtNum(d.armDays || 7)))}</div>`);
      }
      // The single biggest reason a reminder never arrives. From Android 14 the
      // "Alarms & reminders" permission is DENIED by default, and the plugin then
      // re-arms each daily repeat with a plain non-wakeup alarm — which Doze can
      // hold indefinitely. It is one tap to fix and nothing was ever asking.
      if (d.exact === 'denied') {
        rows.push(`<button type="button" class="rem-status-row bad rem-status-action" id="rem-exact">
          <strong>${t('remind_exact_title')}</strong><span>${t('remind_exact_sub')}</span></button>`);
      } else if (d.exact === 'granted') {
        rows.push(`<div class="rem-status-row ok">${t('remind_exact_ok')}</div>`);
      }
      // Last resort, and deliberately last: an OEM battery restriction cannot be
      // detected or requested from here, only explained.
      if (d.native) {
        rows.push(`<div class="rem-status-row">
          <strong>${t('remind_battery_title')}</strong><span>${t('remind_battery_sub')}</span></div>`);
      }
      // diagnose() crossed the native bridge, so the modal may have closed while
      // we waited. Bail rather than write to a detached node — and bind INSIDE
      // `box`, not with a document-wide query, or a stale listener from the
      // previous modal ends up on the new one.
      if (!box.isConnected) return;
      box.innerHTML = rows.join('');
      box.querySelector('#rem-exact')?.addEventListener('click', async () => {
        if (window.Notify) await Notify.requestExactAlarms();
        paintStatus();
      });
    };
    paintStatus();

    // One reminder action at a time. Every handler below awaits the native
    // bridge, and a double-tap would otherwise interleave two syncs — leaving
    // alarms armed while the stored setting says "off".
    let busy = false;
    const once = (fn) => async (...a) => { if (busy) return; busy = true; try { await fn(...a); } finally { busy = false; } };

    // gate() is the ONLY prompt in this tap; Notify.test() then merely checks.
    // Asking twice in one press is how two dismissals — a permanent hard-deny on
    // Android 13+ — come out of a single button.
    $('#rem-test')?.addEventListener('click', once(async () => {
      if (window.Notify) await Notify.gate();
      const res = window.Notify ? await Notify.test() : { ok: false, reason: 'unsupported' };
      // A refused permission was explained by the gate a moment ago (and, when
      // the OS will not ask again, with the way to fix it); «could not send»
      // used to paint over that sentence.
      if (res.ok) showToast(t('remind_test_sent'));
      else if (res.reason !== 'denied') showToast(t('remind_test_failed'), { duration: 4000 });
      // The test lands in the log, so re-read the status: `pending` moved.
      paintStatus();
    }));
    // The handlers for #rem-sound and #rem-from/#rem-to/#rem-every used to sit
    // here. Their elements were deleted with the controls, so every one of them
    // was an `?.` against null — silently binding nothing. They are gone rather
    // than left as three more no-ops that read like working code.
  };
  render();
}

function openSupplementModal(id = null) {
  const existing = id ? DB.supplements.list().find((x) => x.id === id) : null;
  let pickedColor = existing ? existing.color : SUPP_COLORS[0];

  // A swatch is a colour and nothing else, so it is named by its place in the
  // row («Color 3») and says which one is chosen — eight unnamed buttons
  // before, announced as «button» eight times.
  const swatches = SUPP_COLORS.map((c, i) => `
    <button type="button" class="color-swatch ${pickedColor === c ? 'active' : ''}" role="radio" aria-checked="${pickedColor === c}" aria-label="${escapeHtml(t('color') + ' ' + fmtNum(i + 1))}" style="background:${c}" data-color="${c}"></button>
  `).join('');

  // Presets only when ADDING. On an edit they would silently overwrite the name
  // and dose the user came here to change.
  const taken = new Set(DB.supplements.list().map((s) => (s.name || '').trim().toLowerCase()));
  const presetsHtml = existing ? '' : `
    <div class="form-group">
      <label class="form-label">${t('common_supplements')}</label>
      <div class="supp-presets" id="supp-presets">
        ${SUPP_PRESETS.map((p, i) => {
          const already = taken.has(suppPresetName(p).toLowerCase()) || taken.has(p.en.toLowerCase());
          return `<button type="button" class="supp-preset${already ? ' added' : ''}" data-preset="${i}"${already ? ` title="${escapeHtml(t('already_added'))}"` : ''}>${escapeHtml(suppPresetName(p))}</button>`;
        }).join('')}
      </div>
    </div>`;

  openModal(`
    <div class="modal-header">
      <div>
        <div class="modal-title">${existing ? t('edit_supplement') : t('new_supplement')}</div>
      </div>
      <button class="icon-btn icon-btn-tile" data-close>${icon('close', 20)}</button>
    </div>

    ${presetsHtml}

    <div class="form-group">
      <label class="form-label">${t('supplement_name')}</label>
      <input type="text" id="supp-name" maxlength="40" placeholder="${t('ph_supplement_name')}" value="${existing ? escapeHtml(existing.name) : ''}"${existing ? '' : ' autofocus'}>
    </div>

    <div class="form-group">
      <label class="form-label">${t('dose')}</label>
      <input type="text" id="supp-dose" maxlength="40" placeholder="5 g" value="${existing ? escapeHtml(existing.dose || '') : ''}">
    </div>

    <div class="form-group">
      <label class="form-label">${t('color')}</label>
      <div class="color-swatches" id="color-swatches" role="radiogroup" aria-label="${escapeHtml(t('color'))}">${swatches}</div>
    </div>

    <div class="form-group">
      <label class="form-label">${t('remind_times')}</label>
      <div class="time-chips" id="supp-times"></div>
      <div class="time-add">
        <input type="time" id="supp-time-input" value="08:00">
        <button type="button" class="btn btn-ghost" id="supp-time-add">${icon('plus', 16)} ${t('remind_add_time')}</button>
      </div>
    </div>

    <div class="form-actions">
      ${existing ? `<button type="button" class="btn btn-danger" id="supp-delete" aria-label="${escapeHtml(t('delete'))}">${icon('trash', 20)}</button>` : ''}
      <button type="button" class="btn btn-ghost" data-close>${t('cancel')}</button>
      <button type="button" class="btn btn-primary" id="supp-save">${existing ? t('update') : t('save')}</button>
    </div>
  `);

  let times = existing && Array.isArray(existing.times) ? existing.times.slice() : [];
  const paintTimes = () => {
    const host = $('#supp-times');
    if (!host) return;
    host.innerHTML = times.length
      ? times.slice().sort().map((tm) => `
          <span class="time-chip">${escapeHtml(tm)}
            <button type="button" class="time-chip-x" data-rm-time="${escapeHtml(tm)}" aria-label="${escapeHtml(t('delete'))}">${icon('close', 16)}</button>
          </span>`).join('')
      : `<span class="time-empty">${t('remind_none')}</span>`;
  };

  const paintSwatches = () => $('#color-swatches').querySelectorAll('[data-color]').forEach((x) =>
    setChosen(x, x.dataset.color === pickedColor));

  $('#color-swatches').addEventListener('click', (e) => {
    const sw = e.target.closest('[data-color]');
    if (!sw) return;
    pickedColor = sw.dataset.color;
    paintSwatches();
  });

  paintTimes();
  // THE FIELD IS A PICK, NOT ONLY A STAGING BOX. times[] was filled by
  // «أضف وقتاً» alone and Save read times[] alone, so a time picked and saved —
  // the obvious gesture — made a supplement with no reminder, silently: the
  // failure class the reminders have already cost five causes of. A time the
  // user PICKED and never added is added on Save. Only a pick: the field opens
  // at 08:00, and an untouched default must not become an alarm nobody set.
  let timePicked = false;
  $('#supp-time-input')?.addEventListener('input', () => { timePicked = true; });
  $('#supp-time-add')?.addEventListener('click', async () => {
    const v = $('#supp-time-input').value;
    timePicked = false;                          // this press consumes the pick
    if (!v || times.indexOf(v) !== -1) return;   // ignore blanks and duplicates
    // Setting a time is asking to be reminded — so this is where the OS sheet
    // belongs, not buried in Settings behind a switch the user never found.
    // The time is kept either way: without the OS permission the reminder still
    // reaches them through the in-app catch-up.
    if (window.Notify) await Notify.gate();
    // The `DB.reminders.setEnabled(true)` that used to sit here is gone: it wrote
    // a v208 flag whose last reader (catchUp()'s gate) was removed in v251. What
    // actually makes this time fire is DB.notif.syncSuppDoses() on save.
    times.push(v);
    paintTimes();
  });
  $('#supp-times')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-rm-time]');
    if (!b) return;
    times = times.filter((x) => x !== b.dataset.rmTime);
    paintTimes();
  });

  // A preset FILLS the form, it does not submit it — the name, dose and colour
  // stay editable, which is what keeps the manual path intact.
  $('#supp-presets')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-preset]');
    if (!btn) return;
    const p = SUPP_PRESETS[Number(btn.dataset.preset)];
    if (!p) return;
    $('#supp-name').value = suppPresetName(p);
    $('#supp-dose').value = p.dose;
    pickedColor = p.color;
    paintSwatches();
    $('#supp-presets').querySelectorAll('[data-preset]').forEach((x) => x.classList.toggle('picked', x === btn));
  });

  $('#supp-save').addEventListener('click', () => {
    const name = $('#supp-name').value.trim();
    const dose = $('#supp-dose').value.trim();
    if (!name) { showToast(t('enter_name')); return; }
    const picked = $('#supp-time-input').value;
    if (timePicked && /^([01]\d|2[0-3]):[0-5]\d$/.test(picked) && times.indexOf(picked) === -1) {
      times.push(picked);
      // Setting a time is asking to be reminded, as the add button says: the OS
      // sheet is raised here too. It does not veto the save (Notify.gate never
      // does), so it is not waited for.
      if (window.Notify) Promise.resolve(Notify.gate()).catch(() => {});
    }
    let suppId = existing ? existing.id : null;
    if (existing) {
      DB.supplements.update(existing.id, { name, dose, color: pickedColor, times });
      showToast(t('updated'));
    } else {
      const created = DB.supplements.add({ name, dose, color: pickedColor, times });
      suppId = created && created.id;
      showToast(t('saved'));
    }
    // The times set HERE now actually schedule. They used to be written to
    // `sup.times`, which the scheduler has never read — the notifications page
    // wrote to a different list — so a time set on a supplement saved, showed in
    // the UI, and silently never fired.
    try { DB.notif.syncSuppDoses(suppId, name, times); } catch (_) {}
    // Times changed → the alarm set is stale. No-op off-native.
    try { window.dispatchEvent(new CustomEvent('vault:reminders-changed')); } catch (_) {}
    closeModal();
    renderView(currentView);
  });

  if (existing) {
    $('#supp-delete').addEventListener('click', () => {
      confirmDialog({
        title: t('delete_supplement_q'),
        text: t('delete_supplement_text'),
        onConfirm: () => {
          DB.supplements.remove(existing.id);
          // Drop its derived doses too, or the supplement is gone and its
          // reminders keep arriving — an orphan alarm for a deleted thing is
          // exactly what sync()'s full-replace exists to prevent.
          try { DB.notif.syncSuppDoses(existing.id, '', []); } catch (_) {}
          try { window.dispatchEvent(new CustomEvent('vault:reminders-changed')); } catch (_) {}
          closeModal();
          showToast(t('deleted'));
          renderView(currentView);
        },
      });
    });
  }
}

// ==========================================================================
// Initial boot
// ==========================================================================
// ==========================================================================
// Cloud auth gate (Supabase) — optional; app stays fully usable offline.
// ==========================================================================
let authMode = 'in'; // 'in' | 'up'

// THE DAYS WITHOUT TRAINING (v418) are recorded only on a blob known to be
// current. A planned day settled on a copy the cloud is about to replace would
// be recorded as missed when it was trained on another device, and the save
// would turn the coming pull into a conflict. So DB.skips.settle() runs at
// three seams, each a moment that is known: (a) the end of refreshAfterSync, a
// pull having landed; (b) a foreground sync whose answer left the blob current;
// (c) boot, once its first sync attempt has resolved — or at once when there
// is no account copy, or no network, to wait for. One run per tick however
// many seams fire in it: settle is idempotent, so a second would only repeat
// the walk.
let __skipsSettleTick = false;
function settleSkips() {
  if (__skipsSettleTick) return;
  __skipsSettleTick = true;
  setTimeout(() => { __skipsSettleTick = false; }, 0);
  let added = [];
  try { added = DB.skips.settle(); } catch (_) { return; }
  if (added && added.length && (currentView === 'home' || currentView === 'day')) renderView(currentView);
}
// A sync answer that leaves this device's blob current: nothing moved
// ('synced', the fast path), ours was the newer copy and went up ('pushed'),
// or there is no network to bring a newer one. Every other answer waits:
// 'pulled' settles through refreshAfterSync, a conflict through its dialog's
// finish(), and a failed round trip on a live network at the next foreground.
function settleSkipsAfter(r) {
  if (r === 'synced' || r === 'pushed'
      || (r === 'offline' && typeof navigator !== 'undefined' && navigator.onLine === false)) settleSkips();
}

// THE CLAUDE CONNECTOR'S INBOX — the drain (backend/docs/MCP-DESIGN.md §5).
// Claude records a meal, water or a weigh-in as an OPERATION on the server;
// the server never writes the blob. The signed-in app pulls the operations,
// applies them through DB.inbox.applyBatch() (one changeSlice, the house Undo)
// and pushes; the blob's own ledger (data.inbox.applied) is what says an
// operation landed, so a whole-blob replacement that drops an effect drops its
// record with it, and the operation is simply offered again.
//
// It runs only after a sync answer that leaves this blob current — 'synced',
// 'pushed', 'pulled', and the conflict dialog's 'ok' — from the same seams as
// settleSkipsAfter(r), plus afterLogin and the dialog's finish(). EVERY gate is
// passed BEFORE anything is claimed (inbox_pull claims the operations for this
// device), and checked again after every await. Silent when there is nothing to
// apply: no toast, no re-render, no write.
let inboxRunning = false;     // one drain at a time in this window (the Web Lock holds the others)
let inboxWanted = false;      // a drain stopped on a gate that opens by itself: retried ONCE on vault:push-ok
let inboxUnlinked = null;     // { uid, known }: this foreground's inbox_pull answered «no link» for uid (syncResume forgets it)
let inboxNoticeDue = null;    // the Undo token of a notice still waiting to be raised: its offer has not even begun
let inboxUndoTimer = null;    // the ONE timer that tries a drain again once an Undo on offer has passed
let inboxUndoVisible = false; // …or, the page hidden when it fired, the one listener for the page coming back
// The gates that open by themselves; a drain stopped on one is worth one retry.
const INBOX_WAIT = ['run', 'hidden', 'splash', 'flush', 'locked', 'undo'];
// An open sheet, as the vault:store-adopted rule spells it (a leaving one, .is-out, is not open).
const INBOX_SHEET_OPEN = '#modal-root .modal-overlay:not(.is-out), .sheet-overlay.open';
// AN UNDO IS ON OFFER — the app's one reading of it, in automatic sharing's own
// terms (food.js runAutoShare waits on a toast that carries an action, and for
// 11 s after it offered an Undo: autoShareHold(11000)). Answers how long to
// wait before looking again, 0 when nothing is on offer:
//  · a toast with an action is showing: a second (its timer pauses under a
//    pointer or the keyboard's focus, WCAG 2.2.1, so it can outlive its 10 s);
//  · the newest undo entry is younger than the toast's 10 s and one more: the
//    rest of that window (a plain toast may have replaced the Undo, and that
//    entry is still the only one «آخر التعديلات» lets undo).
// A write made under either puts a newer entry on top, and the offered Undo
// then answers STALE. `own` is a token that is no offer to wait for (the
// drain's own notice, about to be raised).
const UNDO_OFFER_MS = 11000;
function undoOnOffer(own) {
  try {
    const el = document.getElementById('toast');
    if (el && el.classList.contains('show') && el.classList.contains('has-action')) return 1000;
    const top = DB.undo.list()[0];
    const left = top && top.token !== own ? UNDO_OFFER_MS - (Date.now() - Number(top.time)) : 0;
    return left > 0 ? Math.min(left, UNDO_OFFER_MS) : 0;
  } catch (_) { return 0; }
}
// The gates a page can answer without a request: '' when all are open.
function inboxGate() {
  if (typeof DB === 'undefined' || !DB.inbox || typeof DB.inbox.applyBatch !== 'function') return 'db';
  if (typeof DB.loadFailed === 'function' && DB.loadFailed()) return 'readonly';
  if (typeof DB.schemaTooNew === 'function' && DB.schemaTooNew()) return 'schema';
  if (currentView === 'session-run') return 'run';
  if (document.visibilityState !== 'visible') return 'hidden';
  if (document.getElementById('splash')) return 'splash';
  // The owner's own Undo, or the last notice's (raised or still due), is on
  // offer: nothing is claimed or written under it. It passes by itself.
  if (inboxNoticeDue || undoOnOffer()) return 'undo';
  return '';
}
// The account whose session OWNS this store (the pushOnce rule), or null.
async function inboxOwner() {
  try {
    const s = await Cloud.getSession();
    const uid = s && s.user ? s.user.id : null;
    return uid && uid === Cloud.getLastUid() ? uid : null;
  } catch (_) { return null; }
}
// The Settings sheet's last connector_status answer (connectorKnown), read only.
function inboxKnown() {
  try { return connectorKnown; } catch (_) { return null; }
}
// «No link» was answered this session for this account: ask nothing again until
// the sheet has had a newer answer (a key made in this session lifts it).
function inboxUnlinkedFor(uid) {
  if (!inboxUnlinked || inboxUnlinked.uid !== uid) return false;
  if (inboxKnown() !== inboxUnlinked.known) { inboxUnlinked = null; return false; }
  return true;
}
// The blob is current and nothing waits to go up: Cloud.flush() would upload the
// whole blob again for nothing (push() always sends it), so the answer is 'ok'
// without a request. Anything else — dirty, a push in flight, an error — flushes.
async function inboxFlush(clean) {
  try {
    if (clean && typeof Cloud.syncState === 'function') {
      const st = Cloud.syncState();
      if (st && st.status === 'synced' && st.dirty === false) return 'ok';
    }
    return await Cloud.flush();
  } catch (_) { return 'error'; }
}
function drainInboxAfter(r) {
  if (r !== 'synced' && r !== 'pushed' && r !== 'pulled' && r !== 'ok') return Promise.resolve('skip');
  return inboxDrain(false);
}
// Answers why it ended (for the suite): 'applied', 'empty', 'conflict', or the
// gate that stopped it. Never throws.
async function inboxDrain(retry) {
  const stop = (gate) => {
    if (!retry && INBOX_WAIT.indexOf(gate) !== -1) inboxWanted = true;
    if (!retry && gate === 'splash') setTimeout(() => inboxAfterSplash(0), 200);
    // An Undo on offer ends by itself, and no push need follow it: the drain is
    // tried again once it has passed, however this attempt was started.
    if (gate === 'undo') { inboxWanted = true; inboxAfterUndo(); }
    return 'gate:' + gate;
  };
  try {
    if (inboxRunning) return 'gate:running';
    if (!window.Cloud || typeof Cloud.configured !== 'function' || !Cloud.configured()) return 'gate:cloud';
    if (['inboxPull', 'inboxMayAsk', 'flush', 'getSession', 'getLastUid'].some((k) => typeof Cloud[k] !== 'function')) return 'gate:cloud';
    if (!Cloud.inboxMayAsk()) return 'gate:off';   // «not available» for this account, younger than a week
    const g = inboxGate();
    if (g) return stop(g);
    inboxRunning = true;
    inboxWanted = false;
  } catch (_) { return 'gate:error'; }
  try {
    const uid = await inboxOwner();
    if (!uid) return 'gate:owner';
    if (inboxUnlinkedFor(uid)) return 'gate:unlinked';
    // FLUSH FIRST: the operations are applied over the copy the cloud holds, or not at all.
    if (await inboxFlush(true) !== 'ok') return stop('flush');
    const g = inboxGate();
    if (g) return stop(g);
    if (await inboxOwner() !== uid) return 'gate:owner';
    const claim = () => inboxClaim(uid, stop);
    // Held from the pull to the last push, across every window of this origin
    // (they share the device id the claim is made under). A lock that could not
    // be TAKEN is answered by draining without it, as pushExclusive does.
    if (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function') {
      let ran = false;
      try {
        return await navigator.locks.request('vault-inbox', { ifAvailable: true }, (lock) => { ran = true; return lock ? claim() : stop('locked'); });
      } catch (e) { if (ran) throw e; }
    }
    return await claim();
  } catch (_) {
    return 'gate:error';
  } finally {
    inboxRunning = false;
  }
}
// Under the lock: pull, trim, apply, push, then repaint and say what landed.
async function inboxClaim(uid, stop) {
  let p = null;
  try { p = await Cloud.inboxPull(); } catch (_) { p = null; }
  if (!p || p.ok !== true) return 'gate:pull';
  if (p.available !== true) return 'gate:off';
  if (await inboxOwner() !== uid) return 'gate:owner';
  // The answer is acted on only by a page still in the state that asked for it,
  // read after the last await and before anything is written: an Undo offered
  // while the owner was being asked must still stop the apply.
  const g = inboxGate();
  if (g) return stop(g);
  if (p.keep_after) { try { DB.inbox.trim(p.keep_after); } catch (_) {} }
  if (p.linked !== true) inboxUnlinked = { uid, known: inboxKnown() };
  const rest = (Array.isArray(p.ops) ? p.ops : []).filter((o) => !!o && !DB.inbox.has(o.id));
  if (!rest.length) return 'empty';
  const res = DB.inbox.applyBatch(rest);
  if (!res || res.ok !== true) return 'gate:retry';
  // Only operations dated past this device's tomorrow: nothing applied, nothing
  // said, no second pull — the next ordinary trigger asks again. A batch that
  // left some of them (res.retry) and applied the rest goes on as any other.
  if (!res.changed) return res.retry ? 'gate:future' : 'empty';
  if (res.undoToken) inboxRepaint();   // effects landed (a refusal alone changes nothing on screen)
  // never push(): it can hand back an upload whose snapshot predates the apply
  const f = await inboxFlush(false);
  if (f === 'conflict') return 'conflict';   // the conflict prompt owns the toast
  inboxNotice(res);
  return 'applied';
}
// The screens that draw what a batch writes — a meal, water, a weigh-in, and
// the figures read from them (the day's calories and cups left, the reminders
// that state them). Any other screen is left as it is: a repaint there would
// only rebuild what the owner is working on.
const INBOX_VIEWS = ['home', 'food', 'foodlog', 'suggestions', 'day', 'notifications'];
// A field being typed in: any input but a toggle or a button, a select, a
// textarea, an editable box.
const INBOX_TYPING = 'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="range"]):not([type="color"]):not([type="file"]):not([type="image"]), select, textarea, [contenteditable]:not([contenteditable="false"])';
let inboxRepaintOn = null;    // the field a held repaint waits on to be left
// The vault:store-adopted rule (not under an open sheet, not in the guided run),
// narrowed: only a screen that shows what the batch changed, and never under
// the caret. MEASURED (2026-12-21, the drain suite's page): a repaint rebuilt a
// set field being typed on the day page (focus lost, a half-typed «62.» gone)
// and a reminder's time field on the notifications page. While a field of the
// screen is being typed in, the repaint waits for it to be left; the scroll
// position is kept.
function inboxRepaint() {
  try {
    if (document.querySelector(INBOX_SHEET_OPEN)) return;
    if (currentView === 'session-run' || INBOX_VIEWS.indexOf(currentView) === -1) return;
    const view = document.querySelector(`.view[data-view="${currentView}"]`);
    const a = document.activeElement;
    if (view && a && a !== document.body && view.contains(a) && a.matches(INBOX_TYPING)) {
      if (inboxRepaintOn !== a) {
        inboxRepaintOn = a;
        a.addEventListener('focusout', () => { if (inboxRepaintOn === a) inboxRepaintOn = null; setTimeout(inboxRepaint, 0); }, { once: true });
      }
      return;
    }
    const main = document.querySelector('.main');
    const y = main ? main.scrollTop : 0;
    renderView(currentView);
    if (main && main.scrollTop !== y) main.scrollTop = y;
  } catch (_) {}
}
// One kind word, each a whole literal key (contract 38).
function inboxKindWord(op, code) {
  if (op === 'food.add') return t('cn_k_food');
  if (op === 'water.add') return t('cn_k_water');
  if (op === 'weight.set') return code === 'weight_exists' ? t('cn_k_weight_dup') : t('cn_k_weight');
  return '';   // an operation this build does not know: there is no word for it
}
// ONE notice: the kinds recorded, each once, no count, the day named when it is
// not today; the refused ones in a second sentence. The Undo is the house Undo.
function inboxNoticeText(res) {
  const sep = DB.prefs.get().lang === 'ar' ? '\u060c ' : ', ';
  const order = ['food.add', 'water.add', 'weight.set'];
  const today = todayISO(), yesterday = addDaysISO(today, -1);
  // Only the operations whose EFFECT the token takes back: a same-value weigh-in
  // is «applied» and changed nothing, so it is not announced.
  const eff = res.undoToken && typeof DB.inbox.idsForUndo === 'function' ? DB.inbox.idsForUndo(res.undoToken) : null;
  const applied = !res.undoToken ? [] : (res.applied || []).filter((a) => !!a && (!eff || eff.indexOf(a.id) !== -1));
  // today first, then the other days from the newest back
  const days = [...new Set(applied.map((a) => a.date))].sort((a, b) => (a === today ? -1 : b === today ? 1 : a < b ? 1 : -1));
  const parts = days.map((d) => {
    const list = order.filter((k) => applied.some((a) => a.date === d && a.op === k)).map((k) => inboxKindWord(k)).join(sep);
    return d === today ? list : list + ' (' + (d === yesterday ? t('yesterday') : formatDateShort(d)) + ')';
  });
  const refusedWords = [];
  for (const x of res.refused || []) {
    const w = x ? inboxKindWord(x.op, x.code) : '';
    if (w && refusedWords.indexOf(w) === -1) refusedWords.push(w);
  }
  const said = [];
  if (parts.length) said.push(t('cn_applied').replace('{what}', parts.join(' \u00b7 ')));
  if (refusedWords.length) said.push(t('cn_refused').replace('{what}', refusedWords.join(sep)));
  // The two sentences carry no full stop of their own: a middle dot keeps them apart.
  return { text: said.join(' \u00b7 '), undo: !!(parts.length && res.undoToken) };
}
function inboxNotice(res) {
  const n = inboxNoticeText(res);
  if (!n.text) return;
  const token = n.undo ? res.undoToken : null;
  if (token) inboxNoticeDue = token;   // until it is raised, no other batch is written under it
  inboxRaise(() => {
    // Its Undo is offered only while it can still work: the newest entry. A
    // write made while the notice waited answers that Undo with STALE.
    const head = token ? (DB.undo.list()[0] || {}).token : null;
    if (token && head === token) offerUndo(n.text, res);
    else showToast(n.text, { duration: 6000 });
  }, token, 0);
}
// The notice has been raised, or will never be: a drain held for it may go on.
function inboxNoticeEnd(token) {
  if (token && inboxNoticeDue === token) inboxNoticeDue = null;
  if (inboxWanted) inboxAfterUndo();
}
// Never behind the splash door, never into the guided run, never to a hidden
// page, never over an open sheet (it covered what was being typed there), never
// over another Undo still on offer: the notice waits (a second at a time, ten
// minutes at most) and is dropped once its write has left the undo stack (a
// pull, an adopted window).
function inboxRaise(show, token, tries) {
  try {
    if (token && !DB.undo.list().some((e) => e.token === token)) { inboxNoticeEnd(token); return; }
    if (!document.getElementById('splash') && currentView !== 'session-run' && document.visibilityState === 'visible'
      && !document.querySelector(INBOX_SHEET_OPEN) && !undoOnOffer(token)) { inboxNoticeEnd(token); show(); return; }
  } catch (_) { inboxNoticeEnd(token); return; }
  if (tries < 600) setTimeout(() => inboxRaise(show, token, tries + 1), 1000);
  else inboxNoticeEnd(token);
}
// A drain stopped under an Undo on offer is tried again once the offer has
// passed — by ONE timer sized to what is left of it, never by a push: an Undo
// pushes nothing until it is pressed. A hidden page waits for its return; a
// notice still due calls this itself once it is raised or dropped.
function inboxAfterUndo() {
  if (inboxUndoTimer || inboxNoticeDue) return;
  inboxUndoTimer = setTimeout(() => {
    inboxUndoTimer = null;
    if (!inboxWanted || inboxRunning) return;
    const g = inboxGate();
    if (g === 'undo') { inboxAfterUndo(); return; }
    if (g === 'hidden') {
      if (inboxUndoVisible) return;
      inboxUndoVisible = true;
      const back = () => {
        if (document.visibilityState !== 'visible') return;
        document.removeEventListener('visibilitychange', back);
        inboxUndoVisible = false;
        inboxAfterUndo();
      };
      document.addEventListener('visibilitychange', back);
      return;
    }
    if (g) return;   // a gate with a retry of its own (a landed push, the splash door), or none
    inboxWanted = false;
    inboxDrain(true);
  }, Math.max(250, undoOnOffer()) + 50);
}
// Boot's sync can answer while the splash door is still up, and a clean store
// may push nothing for a long time: the door is watched instead (as update.js
// watches it), and the drain is tried once more when it has gone.
function inboxAfterSplash(waited) {
  if (document.getElementById('splash') && waited < 10000) { setTimeout(() => inboxAfterSplash(waited + 200), 200); return; }
  if (!inboxWanted || inboxRunning) return;
  const g = inboxGate();
  if (g === 'undo') { inboxAfterUndo(); return; }
  if (g) return;
  inboxWanted = false;
  inboxDrain(true);
}
// A drain stopped on a gate that opens by itself is tried once more when a push
// lands; the drain's own flush fires this event too, and is ignored.
window.addEventListener('vault:push-ok', () => {
  if (!inboxWanted || inboxRunning) return;
  const g = inboxGate();
  if (g === 'undo') { inboxAfterUndo(); return; }
  if (g) return;
  inboxWanted = false;
  inboxDrain(true);
});

// Everything that has to follow a cloud PULL, i.e. after the whole blob was
// replaced by a copy from another device.
function refreshAfterSync() {
  const prefs = DB.prefs.get();
  applyTheme(prefs.theme || 'dark');
  applyLang(prefs.lang || 'en');
  // THE FIRST-RUN CARD IS FOR AN EMPTY INSTALL, and init() decides that from
  // the local store BEFORE any pull — so on a new or wiped phone it was mounted
  // under the login card and stayed over the account's own data once sign-in
  // pulled it. A pull that brings an onboarded account, or any history, clears
  // it here, where every pull path passes (login, the cold boot, resume, Sync
  // now, the conflict's «keep the cloud»). setOnboarded is a saveLocal write:
  // it cannot manufacture a conflict.
  const onb = document.getElementById('onboard-gate');
  if (onb && (DB.prefs.onboarded() || DB.hasUserData())) {
    onb.remove();
    if (!DB.prefs.onboarded()) DB.prefs.setOnboarded();
  }
  renderView(currentView || 'home');
  // Photos: a device that pulled through resume / Sync now / the conflict dialog
  // never reconciled its images (only login and boot did), so a fresh device
  // showed initials until its next cold start with network. Cheap when there is
  // nothing to do — one pass over the custom exercises, no network.
  try { syncExerciseImages(); } catch (_) {}
  // The pulled blob carries its own reminder settings and supplement times, and
  // the OS alarms still reflect the ones this device had a moment ago. Nothing
  // else re-arms them: the boot sync runs once the scripts have loaded
  // (afterScripts, since v300) and can finish before the pull lands, so without
  // this a phone can sit on a schedule the user changed on their other device —
  // or on none at all.
  // The blob just changed under the reminders: re-arm the in-app timers (they
  // were armed from the pre-pull blob) and run the OS sequence in its one order.
  try { armNotifications(); } catch (_) {}
  try { if (window.Notify) Notify.foreground({ catchUp: false }); } catch (_) {}   // re-arm only: boot/visibility already ran the catch-up, a second one burns the bar
  settleSkips();   // seam (a): the pulled blob is the current one
}

function hideAuthGate() {
  const g = document.getElementById('auth-gate');
  if (g) g.remove();
}

// Is the app running on the maintainer's own machine (dev server) rather than
// for real users? The account gate is mandatory in production, but during
// development it has to be possible to reach the app without signing in on every
// cleared install.
//
// Hostname is the ONLY signal used, deliberately. A flag in localStorage or a URL
// parameter would be settable by anyone on the live site — this cannot be, because
// moathdarweesh.github.io is not localhost. The button below is not merely hidden
// on production: it is never rendered into the DOM at all.
function isDevHost() {
  try {
    const h = location.hostname;
    return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h === '';
  } catch (_) { return false; }
}

// THE AUTH SHEETS' ONE KIT (v401). The sign-in gate, the reset sheet, change
// password and feedback each carried their own error setter, their own busy
// relabel, and — three of them — their own Turnstile mount/token/reset, with
// three different guard policies. One kit, one policy: a sheet with no captcha
// slot (or no Cloud.captcha) gets a null token and resets that do nothing.
//   err(msg)  writes the sheet's error line ('' clears it)
//   busy(on)  disables the button and says «please wait», or puts its own label back
//   token()   the challenge token, or null where the sheet has no challenge
//   reset()   a token is single-use and expires in ~5 min: reset after a failed
//             attempt, or the NEXT try fails on the challenge, which reads as a
//             broken login
// The widget is mounted here, not in a template: Cloudflare draws into a LIVE node.
function authSheetKit(root, { errSel, btn, captchaSel } = {}) {
  const label = btn ? btn.textContent : '';
  const slot = captchaSel ? root.querySelector(captchaSel) : null;
  const armed = () => !!(slot && window.Cloud && Cloud.captcha);
  try {
    if (armed()) {
      Cloud.captcha.mount(slot, {
        theme: normalizeTheme(DB.prefs.get().theme) === 'light' ? 'light' : 'dark',
        lang: (DB.prefs.get().lang === 'ar') ? 'ar' : 'en',
      }).catch(() => {});
    }
  } catch (_) {}
  return {
    // Cleared first: writing the SAME sentence again changes nothing in a
    // role="alert" region, and a repeated error would not be announced.
    err: (msg) => { const e = root.querySelector(errSel); if (!e) return; e.textContent = ''; e.textContent = msg || ''; },
    busy: (on) => { if (!btn) return; btn.disabled = !!on; btn.textContent = on ? t('auth_signing') : label; },
    token: async () => (armed() ? Cloud.captcha.token() : null),
    reset: () => { if (armed()) Cloud.captcha.reset(); },
  };
}

function showAuthGate(mode) {
  authMode = mode || 'in';
  // Re-rendering (language switch, sign-in ⇄ sign-up) must not throw away what
  // the user already typed.
  const prev = document.getElementById('auth-gate');
  const keep = prev
    ? {
        email: (prev.querySelector('#auth-email') || {}).value || '',
        pw: (prev.querySelector('#auth-password') || {}).value || '',
      }
    : null;
  hideAuthGate();
  const up = authMode === 'up';
  const lang = (DB.prefs.get().lang === 'ar') ? 'ar' : 'en';
  const gate = document.createElement('div');
  gate.id = 'auth-gate';
  gate.className = 'auth-gate';
  gate.innerHTML = `
    <div class="auth-card">
      <div class="auth-lang" role="group" aria-label="${t('language')}">
        <button type="button" class="auth-lang-btn ${lang === 'ar' ? 'active' : ''}" data-setlang="ar" lang="ar" aria-pressed="${lang === 'ar'}">العربية</button>
        <button type="button" class="auth-lang-btn ${lang === 'en' ? 'active' : ''}" data-setlang="en" lang="en" aria-pressed="${lang === 'en'}">English</button>
      </div>
      <div class="auth-title">${brandLockup('splash')}</div>
      <div class="auth-sub">${up ? t('auth_sub_up') : t('auth_sub_in')}</div>
      <input type="email" id="auth-email" class="auth-input" placeholder="${t('auth_email')}" aria-label="${escapeHtml(t('auth_email'))}" autocomplete="email" inputmode="email">
      <input type="password" id="auth-password" class="auth-input" placeholder="${t('auth_password')}" aria-label="${escapeHtml(t('auth_password'))}" autocomplete="${up ? 'new-password' : 'current-password'}">
      <div class="auth-captcha" id="auth-captcha"></div>
      <div class="auth-err" id="auth-err" role="alert"></div>
      <button class="btn btn-primary btn-block" id="auth-submit">${up ? t('auth_signup') : t('auth_signin')}</button>
      ${up ? '' : `<button class="auth-toggle" id="auth-forgot">${t('auth_forgot')}</button>`}
      <!-- Mode switch: one small line UNDER the form, the way every sign-in page
           does it. It replaced a top segmented control that gave sign-in and
           sign-up equal visual weight and pushed the actual form down. -->
      <div class="auth-switch">
        ${up ? t('auth_have_account') : t('auth_no_account')}
        <button type="button" data-mode="${up ? 'in' : 'up'}">${up ? t('auth_signin') : t('auth_signup')}</button>
      </div>
      <a class="auth-legal" href="privacy.html?lang=${lang}" target="_blank" rel="noopener">${t('privacy_policy')}</a>
      ${isDevHost() ? `<button class="auth-dev-skip" id="auth-dev-skip">skip (dev only)</button>` : ''}
    </div>`;
  document.body.appendChild(gate);

  if (keep) {
    document.getElementById('auth-email').value = keep.email;
    document.getElementById('auth-password').value = keep.pw;
  }

  // The ONLY language control in the whole first-run flow. Both labels always
  // stay in their own script so each is legible to the person who wants it, and
  // neither is ever a question the user has to answer to get past this screen.
  gate.querySelectorAll('[data-setlang]').forEach((b) =>
    b.addEventListener('click', () => {
      if (b.dataset.setlang === lang) return;
      setUiLanguage(b.dataset.setlang);
      showAuthGate(authMode); // rebuild this card in the new language
    })
  );

  const submit = document.getElementById('auth-submit');
  // Rooted at the DOCUMENT, not the card: mountGoogleButton keeps `err` past a
  // rebuild (language switch, sign-in ⇄ sign-up), and it must write into the
  // card that is on screen then. The challenge is mounted here for the same
  // reason as every sheet's: this card is rebuilt on every flip.
  const kit = authSheetKit(document, { errSel: '#auth-err', btn: submit, captchaSel: '#auth-captcha' });
  const err = kit.err;

  mountGoogleButton(gate, err);

  const run = async () => {
    // Enter on the password field calls run() directly, around the disabled
    // button: a keyboard bounce sent two sign-ins and two afterLogin()s.
    if (submit.disabled) return;
    const email = (document.getElementById('auth-email').value || '').trim();
    const pw = document.getElementById('auth-password').value || '';
    if (!email || !pw) { err(t('auth_err_fields')); return; }
    if (up && pw.length < 8) { err(t('auth_pw_short')); return; }   // 8, not 6: Supabase allows ~1,800 sign-in attempts an hour from one IP
    err('');
    kit.busy(true);
    try {
      const tok = await kit.token();
      const res = up ? await Cloud.signUp(email, pw, tok) : await Cloud.signIn(email, pw, tok);
      if (res.error) {
        // The token is spent whether or not the attempt succeeded (kit.reset).
        kit.reset();
        err(translateAuthError(res.error));
        kit.busy(false);
        return;
      }
      if (up && !res.session) {
        // Email confirmation is required — no session yet.
        err(''); kit.busy(false);
        showToast(t('auth_signup_check_email'));
        showAuthGate('in');
        return;
      }
      await afterLogin();
    } catch (e) {
      kit.reset();
      err(translateAuthError((e && e.message) || ''));
      kit.busy(false);
    }
  };

  submit.addEventListener('click', run);
  document.getElementById('auth-password').addEventListener('keydown', (e) => { if (e.key === 'Enter') run(); });
  gate.querySelectorAll('[data-mode]').forEach((b) =>
    b.addEventListener('click', () => { if (b.dataset.mode !== authMode) showAuthGate(b.dataset.mode); })
  );
  // No skip button in production: an account is REQUIRED (see bootCloud), and
  // nothing dismisses the gate except a successful sign-in/sign-up. The dev-only
  // escape below exists solely so the app is testable on localhost; isDevHost()
  // means it is never rendered on the live site.
  const devSkip = document.getElementById('auth-dev-skip');
  if (devSkip) devSkip.addEventListener('click', () => { hideAuthGate(); });
  const forgot = document.getElementById('auth-forgot');
  if (forgot) forgot.addEventListener('click', () => showForgotPassword(document.getElementById('auth-email').value));
}

// Google's own four-colour "G", drawn as Google ships it. NOT an ICONS glyph and
// NOT under the duotone law: that law is about THIS app's marks, and Google's
// branding rules forbid recolouring theirs («you can't change the size or color
// of the Google "G" logo»). Every fill is a literal, so neither currentColor nor
// --icon-accent reaches it; aria-hidden because the label beside it says it all.
const GOOGLE_G_SVG = '<svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true" focusable="false">' +
  '<path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>' +
  '<path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>' +
  '<path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>' +
  '<path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>' +
  '</svg>';

// «Continue with Google» on the sign-in card — appended ONLY once the project
// itself says the provider is on (Cloud.providers() reads the public
// /auth/v1/settings). While that is unknown, or false, or unreachable, the card
// is exactly the card it was: nothing is reserved, the same rule as the
// Turnstile slot (v305), so a shut door costs no one a blank gap.
//
// ⚠️ NEVER IN THE NATIVE SHELL. Google forbids the authorization request in an
// embedded WebView, and Capacitor would hand the navigation to Chrome, so the
// session would land in a browser the app cannot read. The shell hands off to
// mountGoogleNativeButton (below): Credential Manager → an ID token →
// supabase.auth.signInWithIdToken, in this same slot, only on an APK that
// carries Capacitor.Plugins.GoogleSignIn.
function mountGoogleButton(gate, err) {
  if (isNativeShell()) { mountGoogleNativeButton(gate, err); return; }
  if (!window.Cloud || typeof Cloud.providers !== 'function' || typeof Cloud.signInWithGoogle !== 'function') return;
  Cloud.providers().then((p) => {
    if (!p || p.google !== true) return;
    // The card may have been rebuilt (language switch, sign-in ⇄ sign-up)
    // while the answer was in flight; that rebuild mounts its own.
    if (!gate.isConnected || gate.querySelector('#auth-google')) return;
    const anchor = gate.querySelector('.auth-switch');
    if (!anchor) return;
    anchor.insertAdjacentHTML('beforebegin', `
      <div class="auth-or" aria-hidden="true">${t('auth_or')}</div>
      <button type="button" class="btn btn-ghost btn-block auth-google" id="auth-google">${GOOGLE_G_SVG}<span>${t('auth_google')}</span></button>`);
    const btn = gate.querySelector('#auth-google');
    btn.addEventListener('click', async () => {
      if (btn.disabled) return;
      btn.disabled = true;
      err('');
      let r;
      try { r = await Cloud.signInWithGoogle(); } catch (e) { r = { error: (e && e.message) || 'network' }; }
      // Success means the browser is already leaving for Google; the button
      // stays disabled so a second tap cannot start a second round trip.
      if (r && r.error) { err(translateAuthError(r.error)); btn.disabled = false; }
    });
    // Back from Google's page by the browser's Back button: a page restored
    // from the back-forward cache would otherwise keep a dead button.
    window.addEventListener('pageshow', (e) => { if (e.persisted) btn.disabled = false; }, { once: true });
  }).catch(() => {});
}

// «متابعة بحساب Google» INSIDE THE ANDROID SHELL — the native door. Same slot,
// same markup and the same classes as the web button, so it is the same design;
// only the click differs: GoogleSignInPlugin.kt (Credential Manager) returns a
// Google ID token and Cloud.signInWithGoogleNative trades it for a session, with
// no trip through a browser. Then afterLogin() — the SAME path the password
// sign-in takes — so the duplicate-account guard, the username gate and
// enforceAccountStatus all apply unchanged.
//
// Drawn ONLY when the APK carries the plugin (build 24 does not: its
// Capacitor.Plugins has no GoogleSignIn, so its card is byte-identical to
// before), the owner has filled the web client ID (status().configured), and
// the project says the Google provider is on. Until all three, nothing is
// reserved.
function mountGoogleNativeButton(gate, err) {
  if (!isNativeShell()) return;
  if (typeof Capacitor === 'undefined' || !Capacitor.Plugins || !Capacitor.Plugins.GoogleSignIn) return;
  if (!window.Cloud || typeof Cloud.googleNativeReady !== 'function' || typeof Cloud.signInWithGoogleNative !== 'function') return;
  Cloud.googleNativeReady().then((ready) => {
    if (!ready) return;
    if (!gate.isConnected || gate.querySelector('#auth-google')) return;
    const anchor = gate.querySelector('.auth-switch');
    if (!anchor) return;
    anchor.insertAdjacentHTML('beforebegin', `
      <div class="auth-or" aria-hidden="true">${t('auth_or')}</div>
      <button type="button" class="btn btn-ghost btn-block auth-google" id="auth-google">${GOOGLE_G_SVG}<span>${t('auth_google')}</span></button>`);
    const btn = gate.querySelector('#auth-google');
    btn.addEventListener('click', () => nativeGoogleTap(btn, err));
  }).catch(() => {});
}

async function nativeGoogleTap(btn, err) {
  if (btn.disabled) return;
  btn.disabled = true;
  err('');
  let picked;
  try { picked = await Cloud.pickGoogleNative(); } catch (_) { picked = { error: 'native:unexpected' }; }
  if (picked.error) {
    btn.disabled = false;
    // Mapped by the plugin's CODE, never by message text. A closed sheet is
    // the person's own choice and says nothing.
    const code = String(picked.error).replace(/^native:/, '');
    if (code === 'cancelled') err('');
    else if (code === 'no_credential') err(t('auth_google_none'));
    else if (code === 'no_play_services') err(t('auth_google_no_play'));
    else err(t('auth_google_failed'));
    return;
  }
  // ⚠️ A DIFFERENT GOOGLE ADDRESS OVER THIS DEVICE'S DATA IS A SECOND ACCOUNT.
  // Signing it in would sweep this phone's history into the one rescue slot
  // (guardForeignBlob) and open the other account. Asked BEFORE Supabase is
  // called, while nothing has happened yet; cancelling leaves everything as it
  // was. The addresses are text from the network: confirmDialog escapes both.
  const held = Cloud.deviceHeldByOther ? Cloud.deviceHeldByOther(picked.cred.email) : '';
  if (held) {
    btn.disabled = false;
    confirmDialog({
      title: t('auth_google_other_title'),
      text: t('auth_google_other_text').replace('{held}', () => held).replace('{google}', () => picked.cred.email),
      confirmLabel: t('auth_google_other_go'),
      onConfirm: () => { finishNativeGoogle(btn, err, picked.cred); },
    });
    // ⚠️ A SHEET OPENED FROM THE SIGN-IN CARD WAS DRAWN UNDER IT. .modal-overlay is
    // z-index 100 and .auth-gate 1000 — measured: the card's own button took the
    // tap aimed at the sheet's. The stylesheet lifts every overlay over a mounted
    // gate (`body:has(> .auth-gate) .modal-overlay`, styles.css); nothing inline.
    return;
  }
  await finishNativeGoogle(btn, err, picked.cred);
}

async function finishNativeGoogle(btn, err, cred) {
  btn.disabled = true;
  // Supabase does not check a captcha on the id_token grant (see cloud.js), so
  // this never WAITS for one: a token already solved rides along, nothing more.
  let tok = '';
  try { if (Cloud.captcha) tok = await Cloud.captcha.token(1); } catch (_) { tok = ''; }
  let res;
  try { res = await Cloud.signInWithGoogleNative(cred, tok); } catch (e) { res = { error: (e && e.message) || 'network' }; }
  if (res.error) {
    try { if (tok && Cloud.captcha) Cloud.captcha.reset(); } catch (_) {}
    const m = String(res.error).toLowerCase();
    // Wrong audience, a nonce that does not match, or the provider switched
    // off between the settings read and the tap: all three are the project's
    // configuration, not anything the person did.
    if (m.includes('audience') || m.includes('nonce') || m.includes('provider')) err(t('auth_google_misconfig'));
    else if (m.startsWith('native:')) err(t('auth_google_failed'));
    else err(translateAuthError(res.error));
    btn.disabled = false;
    return;
  }
  await afterLogin();
}

// A FAILED OAuth return lands on the site root with the reason in the URL —
// «the error details will be returned as query fragments in the URL»
// (supabase.com/docs/guides/auth/redirect-urls): error, error_code,
// error_description, in the #fragment for this implicit-flow client (the query
// is read too, so a PKCE-shaped return is not silent either). Nothing read them,
// so a cancelled or refused Google sign-in dropped the user on the sign-in card
// with no word at all. This reads them ONCE, clears them from the address bar
// without a reload (a reload would lose the message, and a URL that still said
// #error would say it again on the next refresh), and returns an i18n KEY —
// never the description itself, which is text from the network and never
// rendered. A SUCCESSFUL return (#access_token=…) is left strictly alone: the
// SDK consumes that one.
function takeOAuthReturnError() {
  try {
    const hash = new URLSearchParams(String(location.hash || '').replace(/^#/, ''));
    const query = new URLSearchParams(String(location.search || ''));
    const inHash = hash.has('error') || hash.has('error_code') || hash.has('error_description');
    const inQuery = query.has('error_code') || query.has('error_description');
    if (!inHash && !inQuery) return null;
    const src = inHash ? hash : query;
    const code = String(src.get('error_code') || '').toLowerCase();
    const said = [src.get('error'), code, src.get('error_description')].join(' ').toLowerCase();
    const u = new URL(location.href);
    ['error', 'error_code', 'error_description'].forEach((k) => u.searchParams.delete(k));
    history.replaceState(history.state, '', u.pathname + u.search + (inHash ? '' : u.hash));
    // The same URL shape carries an EMAILED link's failure too, and this
    // project's only emailed link is the password reset: an expired or reused
    // one arrives as error=access_denied&error_code=otp_expired, which must not
    // read as «Google sign-in was cancelled».
    if (code.indexOf('otp') === 0) return 'auth_link_expired';
    return said.includes('access_denied') ? 'auth_google_cancelled' : 'auth_google_failed';
  } catch (_) { return null; }
}

// THE SAME PERSON, A SECOND ACCOUNT. Cloud's guard refused to sweep this device
// because the account that just signed in carries the same email as the one
// whose data is on it (see guardForeignBlob in js/cloud.js) — the usual cause is
// «Continue with Google» making a new account instead of linking. Nothing was
// pulled, pushed or swept, and pushes to the new account are refused.
//
// It cannot be dismissed, and its ONE action is a sign-out that touches ONLY
// the session. Settings' logout is deliberately not reused: it flushes and then
// CLEARS THIS DEVICE, which would delete exactly the data this dialog has just
// promised is safe. Shown from both doors — bootCloud (a cold start, which is
// where an OAuth return lands) and afterLogin (the interactive sign-in) — and
// from a resume, so no path leaves the person inside the empty second account.
//
// `kind` 'held' is the OTHER reason the guard leaves a device untouched: a
// shared phone whose previous account's data could not be set aside (the rescue
// would not write — a full phone). Same dialog, same two ways out, different
// words: nothing here is this account's, and nothing of it was uploaded.
let __duplicateHeld = false;
function showDuplicateAccountDialog(kind) {
  const held = kind === 'held';
  __duplicateHeld = true;
  hideAuthGate();
  // The username gate has no close and no sign-out; the second account has no
  // handle, so ensureUsername may already have mounted it over everything.
  const ug = document.getElementById('username-gate');
  if (ug) ug.remove();
  if (document.getElementById('dup-account-signout') || document.getElementById('dup-account-release')) return;
  // ONE dialog, TWO STAGES, and deliberately not confirmDialog(): that helper
  // closes the sheet on cancel, which here would drop the person into the
  // empty second account with the hold still set and nothing on screen
  // saying so. Both stages are the same non-dismissible dialog re-rendered,
  // so there is no state in which the hold is set and the dialog is gone.
  const label = (overlay) => {
    const dlg = overlay.querySelector('[role="dialog"]');
    if (dlg) dlg.setAttribute('aria-labelledby', 'dup-account-title');
  };
  const stage2 = () => {
    const overlay = openModal(`
      <div class="confirm-title" id="dup-account-title">${t('dup_account_confirm_title')}</div>
      <div class="confirm-text">${t('dup_account_confirm_text')}</div>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" id="dup-account-back">${t('back')}</button>
        <button type="button" class="btn btn-danger" id="dup-account-release">${t('dup_account_continue')}</button>
      </div>
    `, { variant: 'confirm', dismissible: false });
    label(overlay);
    overlay.querySelector('#dup-account-back').addEventListener('click', stage1);
    const go = overlay.querySelector('#dup-account-release');
    go.addEventListener('click', async () => {
      if (go.disabled) return;
      go.disabled = true;
      let released = false;
      try { released = await Cloud.releaseDuplicateHold(); } catch (_) { released = false; }
      // A rescue that could not be written swept nothing (cloud.js), so the
      // previous data is still here and the dialog stays up.
      if (!released) { go.disabled = false; showToast(t('dup_account_release_failed')); return; }
      location.reload();   // the device belongs to this account now; boot as it over the swept store
    });
  };
  function stage1() {
  const overlay = openModal(`
    <div class="confirm-title" id="dup-account-title">${t(held ? 'held_device_title' : 'dup_account_title')}</div>
    <div class="confirm-text">${t(held ? 'held_device_text' : 'dup_account_text')}</div>
    <button type="button" class="btn btn-primary btn-block" id="dup-account-signout">${t('logout')}</button>
    <button type="button" class="btn btn-ghost btn-block" id="dup-account-continue">${t('dup_account_continue')}</button>
  `, { variant: 'confirm', dismissible: false });
  label(overlay);
  const btn = overlay.querySelector('#dup-account-signout');
  btn.addEventListener('click', async () => {
    if (btn.disabled) return;
    btn.disabled = true;
    try { await Cloud.signOut(); } catch (_) {}
    let still = null;
    try { still = await Cloud.getSession(); } catch (_) { still = null; }
    // Offline, Supabase keeps the session rather than half-ending it; say so
    // and leave the dialog up rather than reloading into the same account.
    if (still) { btn.disabled = false; showToast(t('auth_err_network')); return; }
    location.reload();   // no session → the sign-in card, over this device's data, untouched
  });
  overlay.querySelector('#dup-account-continue').addEventListener('click', stage2);
  }
  stage1();
}

// Mandatory unique username. Once a user is logged in AND online, they MUST pick
// a handle before using the app — even already-registered users. Enforced by a
// blocking gate (no skip). No-ops when offline or logged out so a solo/offline
// user is never locked out.
const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;
async function ensureUsername() {
  if (!window.Cloud || !Cloud.configured || !Cloud.configured() || !Cloud.getUsername) return;
  if (__duplicateHeld) return;
  let info;
  try { info = await Cloud.getUsername(); } catch (_) { return; }
  if (__duplicateHeld) return;         // the second account of a held device has no handle, and must not be asked for one
  if (!info || info.offline) return;   // couldn't verify → don't lock anyone out
  if (info.username) return;           // already chosen
  showUsernameGate();
}

function showUsernameGate() {
  if (document.getElementById('username-gate')) return;
  const gate = document.createElement('div');
  gate.id = 'username-gate';
  gate.className = 'auth-gate';
  gate.innerHTML = `
    <div class="auth-card">
      <div class="auth-title">${t('username_title')}</div>
      <div class="auth-sub">${t('username_sub')}</div>
      <div class="uname-field">
        <span class="uname-at">@</span>
        <input type="text" id="uname-input" class="auth-input" placeholder="${t('username_ph')}" aria-label="${escapeHtml(t('username_title'))}"
               autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="20">
      </div>
      <div class="uname-rules">${t('username_rules')}</div>
      <div class="auth-err" id="uname-msg" role="alert"></div>
      <button class="btn btn-primary btn-block" id="uname-save" disabled>${t('username_save')}</button>
    </div>`;
  document.body.appendChild(gate);

  const input = document.getElementById('uname-input');
  const save = document.getElementById('uname-save');
  const msgEl = document.getElementById('uname-msg');
  const msg = (txt, cls) => { msgEl.textContent = txt || ''; msgEl.className = 'auth-err' + (cls ? ' ' + cls : ''); };
  let timer = null, valid = false;
  const setValid = (v) => { valid = v; save.disabled = !v; };

  input.addEventListener('input', () => {
    const v = input.value.trim();
    if (v !== input.value) input.value = v;
    setValid(false);
    clearTimeout(timer);
    if (!v) { msg(''); return; }
    if (!USERNAME_RE.test(v)) { msg(t('username_invalid'), 'err'); return; }
    msg(t('username_checking'), '');
    timer = setTimeout(async () => {
      const r = await Cloud.checkUsername(v);
      if (input.value.trim() !== v) return;            // typed more since
      if (r.offline) { msg(t('auth_err_network'), 'err'); return; }
      if (r.available) { msg(t('username_available_msg'), 'ok'); setValid(true); }
      else { msg(t('username_taken'), 'err'); }
    }, 350);
  });

  const claim = async () => {
    const v = input.value.trim();
    if (!USERNAME_RE.test(v)) { msg(t('username_invalid'), 'err'); return; }
    save.disabled = true;
    const label = save.textContent;
    save.textContent = t('auth_signing');
    const r = await Cloud.setUsername(v);
    if (r.ok) { gate.remove(); showToast(t('username_saved')); return; }
    save.textContent = label; save.disabled = false;
    if (r.taken) { msg(t('username_taken'), 'err'); setValid(false); }
    else if (r.error === 'offline') { msg(t('auth_err_network'), 'err'); }
    else { msg(t('username_invalid'), 'err'); }
  };
  save.addEventListener('click', claim);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && valid) claim(); });
  setTimeout(() => input.focus(), 60);
}

function showForgotPassword(prefillEmail) {
  const overlay = openModal(`
    <div class="modal-header">
      <div class="modal-title">${t('auth_reset_title')}</div>
      <button class="icon-btn icon-btn-tile" data-close>${icon('close', 20)}</button>
    </div>
    <div class="confirm-text" style="margin-bottom:12px">${t('auth_reset_sub')}</div>
    <input type="email" id="reset-email" class="auth-input" placeholder="${t('auth_email')}" aria-label="${escapeHtml(t('auth_email'))}" value="${escapeHtml(prefillEmail || '')}" autocomplete="email" inputmode="email">
    <div class="auth-captcha" id="reset-captcha"></div>
    <div class="auth-err" id="reset-err" role="alert"></div>
    <button class="btn btn-primary btn-block" id="reset-send">${t('auth_reset_send')}</button>
  `, { variant: 'confirm' });
  const btn = overlay.querySelector('#reset-send');
  const kit = authSheetKit(overlay, { errSel: '#reset-err', btn, captchaSel: '#reset-captcha' });
  const err = kit.err;
  btn.addEventListener('click', async () => {
    const email = (overlay.querySelector('#reset-email').value || '').trim();
    if (!email) { err(t('auth_err_email')); return; }
    err(''); kit.busy(true);
    try {
      const res = await Cloud.resetPassword(email, await kit.token());
      if (res.error) { kit.reset(); err(translateAuthError(res.error)); kit.busy(false); return; }
      closeModal();
      showToast(t('auth_reset_sent'));
    } catch (e) {
      err(translateAuthError((e && e.message) || '')); kit.busy(false);
    }
  });
}

// Map common Supabase auth errors to friendly localized text.
function translateAuthError(msg) {
  const m = String(msg).toLowerCase();
  // Supabase reports a failed or missing challenge as a plain 'captcha
  // protection: request disallowed', which would otherwise fall through to the
  // generic message and read as a wrong password.
  if (m.includes('captcha')) return t('auth_err_captcha');
  if (m.includes('invalid login')) return t('auth_err_invalid');
  if (m.includes('already registered') || m.includes('already been registered')) return t('auth_err_exists');
  if (m.includes('password')) return t('auth_pw_short');
  if (m.includes('email')) return t('auth_err_email');
  if (m.includes('network') || m.includes('fetch')) return t('auth_err_network');
  return t('auth_err_generic');
}

async function afterLogin() {
  // How we reveal the app after a valid sign-in depends on whether THIS device
  // already holds the user's data:
  //   • Device already has data  → reveal immediately, reconcile in background
  //     (fast; there is no empty state to worry the user).
  //   • Fresh / empty device     → KEEP the gate up until the cloud pull lands,
  //     so the user sees their real data appear, NEVER a scary empty home that
  //     could make them panic-sync. (Blocking here is the safe default; the
  //     speed win only applies when it's risk-free.)
  //   • Device holds ANOTHER account's data (a shared phone — LAST_UID is not
  //     this session's) → the gate stays up until resolveOnLogin's guard has
  //     swept or held it, and the screen init() painted from that store is
  //     painted again whatever the answer. It used to come down at once over
  //     the previous account's data, and 'offline' never repainted.
  const hasLocal = !!(Cloud.localHasData && Cloud.localHasData());
  let uid = null;
  try { const s = await Cloud.getSession(); uid = s && s.user ? s.user.id : null; } catch (_) {}
  const own = hasLocal && !!uid && !!Cloud.getLastUid && Cloud.getLastUid() === uid;
  if (own) { hideAuthGate(); showToast(t('syncing')); }
  ensureUsername();                                  // fire-and-forget
  if (Cloud.touchLastSeen) Cloud.touchLastSeen();
  enforceAccountStatus();
  try {
    const r = await Cloud.resolveOnLogin();
    if (r === 'conflict') { hideAuthGate(); showConflictDialog(); return; }
    if (r === 'duplicate' || r === 'held') { showDuplicateAccountDialog(r); return; }
    hideAuthGate();
    const synced = r === 'pushed' || r === 'pulled';
    if (synced || (hasLocal && !own)) refreshAfterSync();   // new data landed, or the store under init()'s paint was not this account's
    if (!synced) { showToast(t('sc_error')); return; }
    showToast(t('synced'));
    drainInboxAfter(r);   // the Claude connector's inbox: this blob is the account's current one
    syncExerciseImages(); // back up / heal custom images, best-effort
  } catch (_) {
    hideAuthGate(); // never trap the user behind the gate on a transient error
  }
}

function showConflictDialog() {
  // Already asking. A resume (visibilitychange, `online`) mid-answer used to
  // rebuild the dialog with fresh, enabled buttons while chooseLocal/chooseCloud
  // was still running behind it.
  if (document.querySelector('#modal-root .choice[data-keep]')) return;
  // THREE things were wrong with this dialog, and all three pointed the same way.
  //
  // 1. "Keep the cloud copy" was .btn-primary — the filled, visually default
  //    action — and it is the DESTRUCTIVE one for the person who is looking at
  //    this box, because they are here precisely for having unsynced local
  //    edits. Neither option is primary now; the choice is genuinely two-sided,
  //    and the cloud branch carries an explicit line saying what it discards.
  // 2. It was dismissible by backdrop tap and by Escape. Dismissing establishes
  //    no baseline, so the next launch could pull straight over the local data
  //    with nothing recorded to stop it. It now stays until answered.
  // 3. Either answer was unrecoverable. cloud.js snapshots the local blob
  //    immediately before any overwrite, so a wrong answer is undoable from
  //    Settings.
  // TWO OPTION CARDS, each naming its consequence, not two identical buttons
  // under an orange warning that only described one of them. The user is
  // choosing between two copies of their own data; the card says, in one
  // line, what happens to the other copy — and the footer says the loser is
  // kept (Settings → Restore, and the server's own history since v291).
  const overlay = openModal(`
    <div class="confirm-title">${t('conflict_title')}</div>
    <div class="confirm-text">${t('conflict_text')}</div>
    <div class="choice-list">
      <button type="button" class="choice" data-keep="local">
        <span class="choice-icon">${icon('upload', 20)}</span>
        <span class="choice-main"><span class="choice-title">${t('conflict_local')}</span><span class="choice-sub">${t('conflict_local_sub')}</span></span>
      </button>
      <button type="button" class="choice" data-keep="cloud">
        <span class="choice-icon">${icon('download', 20)}</span>
        <span class="choice-main"><span class="choice-title">${t('conflict_cloud')}</span><span class="choice-sub">${t('conflict_cloud_sub')}</span></span>
      </button>
    </div>
    <div class="choice-note">${t('conflict_undo_note')}</div>
  `, { variant: 'confirm', dismissible: false });
  const finish = () => { __conflictPending = false; closeModal(); hideAuthGate(); refreshAfterSync(); showToast(t('synced')); ensureUsername(); drainInboxAfter('ok'); };
  // Both branches used to call finish() unconditionally, so a chooseCloud that
  // silently failed still said "Synced" — leaving the user's explicit "keep the
  // account's data" decision UNEXECUTED while a later logout push clobbered the
  // very copy they chose to keep. On failure the dialog stays open so the choice
  // can be made again, and the toast tells the truth.
  //
  // ONE choice at a time, and both cards know it. Only the tapped card used to
  // go disabled, so a change of mind inside the round trip started the other
  // one too: chooseLocal's forced push and chooseCloud's pull + applyRemote
  // interleaved, both said «Synced», and the device and the server could end up
  // holding opposite copies. The first tap owns the dialog until it settles; on
  // failure both cards come back so the choice can be made again.
  const cards = [...overlay.querySelectorAll('.choice[data-keep]')];
  let inFlight = null;
  const run = (fn) => {
    if (inFlight) return inFlight;
    cards.forEach((b) => { b.disabled = true; });
    inFlight = (async () => {
      let r; try { r = await fn(); } catch (_) { r = 'failed'; }
      inFlight = null;
      if (r === 'ok') { finish(); return; }
      cards.forEach((b) => { b.disabled = false; });
      showToast(t('auth_err_network'));
    })();
    return inFlight;
  };
  overlay.querySelector('[data-keep="cloud"]').addEventListener('click', () => run(Cloud.chooseCloud));
  overlay.querySelector('[data-keep="local"]').addEventListener('click', () => run(Cloud.chooseLocal));
}

// `recovery` = the user arrived from the emailed reset link. Supabase has
// already proved they hold the mailbox, so asking for the CURRENT password
// would be asking for the one thing they came here because they lost. The form
// drops that field entirely on this path.
//
// BUT THE LINK'S ACCOUNT IS NAMED FIRST. A reset link signs a signed-out,
// data-less device into whatever account the link belongs to (cloud.js
// recoveryFits), and «type=recovery» is text anyone can put in a URL — so a
// forged link used to land straight on a new-password form that never said
// WHOSE. The sheet names the account and asks (audit 2026-09-27); `confirmed`
// is how the answer comes back, and only confirmRecoveryAccount passes it.
function confirmRecoveryAccount() {
  const overlay = openModal(`
    <div class="confirm-title">${t('recovery_confirm_title')}</div>
    <div class="confirm-text">${t('recovery_confirm_text')}</div>
    <button type="button" class="btn btn-primary btn-block" id="cpw-yes" style="white-space:normal;word-break:break-all" disabled>${t('recovery_confirm_yes')}</button>
    <button type="button" class="btn btn-ghost btn-block" id="cpw-no">${t('recovery_confirm_no')}</button>
  `, { variant: 'confirm', dismissible: false });
  if (!overlay) return;
  const yes = overlay.querySelector('#cpw-yes'), no = overlay.querySelector('#cpw-no');
  let uid = null, busy = false;
  // «Not my account»: end the session, and take with it what it left behind —
  // the device was signed out and held no other account's data when the link
  // arrived (recoveryFits), so the store now carries at most this session's own
  // residue (bootSync links the device on the way in). Another account's data
  // is never cleared here.
  const refuse = async () => {
    if (busy) return; busy = true; yes.disabled = true; no.disabled = true;
    try { await Cloud.signOut(); } catch (_) {}
    try {
      const last = Cloud.getLastUid ? Cloud.getLastUid() : '';
      if (!(last && last !== uid && Cloud.localHasData())) Cloud.clearLocalUserData();
    } catch (_) {}
    location.reload();
  };
  no.addEventListener('click', refuse);
  yes.addEventListener('click', () => { if (busy || yes.disabled) return; closeModal(); showChangePassword(true, true); });
  // The address comes from the SESSION the link opened, never from the link.
  Cloud.getSession().then((s) => {
    const email = s && s.user && s.user.email;
    if (!email) { refuse(); return; }
    uid = s.user.id;
    yes.textContent = t('recovery_confirm_yes').replace('{email}', email);
    yes.disabled = false;
  }).catch(refuse);
}
function showChangePassword(recovery, confirmed) {
  if (recovery && !confirmed) { confirmRecoveryAccount(); return; }
  const overlay = openModal(`
    <div class="modal-header">
      <div class="modal-title">${t('change_password')}</div>
      <button class="icon-btn icon-btn-tile" data-close>${icon('close', 20)}</button>
    </div>
    ${recovery ? `<div class="confirm-text" style="margin-bottom:12px">${t('change_password_recovery_sub')}</div>` : `<input type="password" id="cpw-current" class="auth-input" placeholder="${t('change_password_current')}" aria-label="${escapeHtml(t('change_password_current'))}" autocomplete="current-password">`}
    <input type="password" id="cpw-new" class="auth-input" placeholder="${t('change_password_new')}" aria-label="${escapeHtml(t('change_password_new'))}" autocomplete="new-password">
    <input type="password" id="cpw-confirm" class="auth-input" placeholder="${t('change_password_confirm')}" aria-label="${escapeHtml(t('change_password_confirm'))}" autocomplete="new-password">
    <!-- Only the re-auth path needs a challenge; a recovery session has already
         proved the mailbox and never calls signInWithPassword. The slot reserves
         no height — Turnstile is invisible here as it is on the login card. -->
    ${recovery ? '' : '<div id="cpw-captcha"></div>'}
    <div class="auth-err" id="cpw-err" role="alert"></div>
    <button class="btn btn-primary btn-block" id="cpw-save">${t('save')}</button>
  `, { variant: 'confirm' });
  // A recovery link can land while a dialog that must be answered is up; that
  // dialog stays, and the link can be opened again once it is answered.
  if (!overlay) return;
  const btn = overlay.querySelector('#cpw-save');
  // The recovery path has no challenge slot, so its token is null and its
  // resets do nothing — the kit's one policy, not a branch per call.
  const kit = authSheetKit(overlay, { errSel: '#cpw-err', btn, captchaSel: recovery ? null : '#cpw-captcha' });
  const err = kit.err;
  btn.addEventListener('click', async () => {
    const curEl = overlay.querySelector('#cpw-current');
    const cur = curEl ? (curEl.value || '') : '';
    const pw = overlay.querySelector('#cpw-new').value || '';
    const pw2 = overlay.querySelector('#cpw-confirm').value || '';
    if (!recovery && !cur) { err(t('change_password_current_req')); return; }
    if (pw.length < 8) { err(t('auth_pw_short')); return; }
    if (pw !== pw2) { err(t('change_password_mismatch')); return; }
    err(''); kit.busy(true);
    try {
      const tok = await kit.token();
      const res = await Cloud.changePassword(pw, cur, recovery, tok);
      if (res.error === 'reauth_failed') { kit.reset(); err(t('change_password_wrong_current')); kit.busy(false); return; }
      if (res.error) { kit.reset(); err(translateAuthError(res.error)); kit.busy(false); return; }
      closeModal();
      showToast(t('change_password_done'));
    } catch (e) {
      err(translateAuthError((e && e.message) || '')); kit.busy(false);
    }
  });
}

function showFeedback() {
  const overlay = openModal(`
    <div class="modal-header">
      <div class="modal-title">${t('feedback_title')}</div>
      <button class="icon-btn icon-btn-tile" data-close>${icon('close', 20)}</button>
    </div>
    <div class="confirm-text" style="margin-bottom:12px">${t('feedback_sub')}</div>
    <textarea id="fb-msg" class="auth-input" rows="4" style="resize:vertical;min-height:96px" placeholder="${t('feedback_ph')}" aria-label="${escapeHtml(t('feedback_ph'))}"></textarea>
    <div class="auth-err" id="fb-err" role="alert"></div>
    <button class="btn btn-primary btn-block" id="fb-send">${t('feedback_send')}</button>
  `, { variant: 'confirm' });
  const btn = overlay.querySelector('#fb-send');
  const kit = authSheetKit(overlay, { errSel: '#fb-err', btn });
  const err = kit.err;
  setTimeout(() => { const ta = overlay.querySelector('#fb-msg'); if (ta) ta.focus(); }, 60);
  btn.addEventListener('click', async () => {
    const msg = (overlay.querySelector('#fb-msg').value || '').trim();
    if (!msg) { err(t('feedback_empty')); return; }
    if (!window.Cloud || !Cloud.configured() || !Cloud.submitFeedback) { err(t('auth_err_network')); return; }
    err(''); kit.busy(true);
    try {
      const res = await Cloud.submitFeedback(msg, VAULT_BUILD);
      if (res && res.ok) { closeModal(); showToast(t('feedback_sent')); return; }
      err(res && res.error === 'offline' ? t('auth_err_network')
        : res && res.error === 'ratelimit' ? t('feedback_too_many')
        : t('auth_err_generic'));
    } catch (_) { err(t('auth_err_generic')); }
    kit.busy(false);
  });
}

// Account status enforcement. An admin can disable/ban an account from the
// control panel; on boot the app reads the user's own flags and, if the account
// is not active, shows a blocking screen. Fails OPEN (never locks out on a
// network error / before any flag is set) — the default is an active user.
async function enforceAccountStatus() {
  if (!window.Cloud || !Cloud.configured() || !Cloud.getMyFlags) return;
  let flags;
  try { flags = await Cloud.getMyFlags(); } catch (_) { return; }
  if (!flags || flags.offline || flags.status === 'active') return;
  showBlockedGate(flags.status, flags.reason);
}

function showBlockedGate(status, reason) {
  if (document.getElementById('blocked-gate')) return;
  const gate = document.createElement('div');
  gate.id = 'blocked-gate';
  gate.className = 'auth-gate';
  const msg = status === 'banned' ? t('account_banned_msg') : t('account_disabled_msg');
  gate.innerHTML = `
    <div class="auth-card">
      <div class="auth-title">${t('account_blocked_title')}</div>
      <div class="auth-sub">${escapeHtml(msg)}</div>
      ${reason ? `<div class="uname-rules">${escapeHtml(reason)}</div>` : ''}
    </div>`;
  document.body.appendChild(gate);
}

// What a failed account deletion SAYS. Cloud.deleteAccount throws two real
// keys (the image sweep's), two plain English words ('offline', 'not signed
// in') and whatever Supabase answers — and the toast used to print the message
// itself as t()'s fallback, so the most destructive action in the app reported
// failure as «not signed in» or «TypeError: Failed to fetch». Only a key
// reaches the screen now; anything else is the generic line, logged raw.
// (No «nothing was deleted» promise: some throws come after the images went.)
function deleteAccountErrorText(e) {
  const raw = String((e && e.message) || '');
  const key = raw === 'offline' ? 'auth_err_network' : raw === 'not signed in' ? 'auth_not_signed' : raw;
  const text = key ? t(key, '') : '';
  if (!text) console.warn('[vault] delete account failed:', raw);
  return text || t('delete_account_failed');
}

async function populateAccount(el) {
  const body = el.querySelector('#account-body');
  if (!body) return;
  await Cloud.ensureSdk(); // load the Supabase SDK on demand
  let email = null;
  try { email = await Cloud.currentEmail(); } catch (_) {}
  if (email) {
    body.innerHTML = `
      <div class="settings-action-row" style="cursor:default">
        <div class="settings-action-icon">${icon('globe', 20)}</div>
        <div class="settings-action-main">
          <div class="settings-action-title">${escapeHtml(email)}</div>
          <div class="settings-action-sub">${t('account_synced_sub')}</div>
        </div>
      </div>
      ${(() => {
        const rec = (window.Cloud && Cloud.recoveryInfo) ? Cloud.recoveryInfo() : null;
        if (!rec) {
          // No rescue — and if the last attempt to keep one FAILED (storage
          // full), say so. Quietly offering nothing is how the one user this
          // slot exists for finds out it was never there.
          const failedAt = (window.Cloud && Cloud.recoveryFailedAt) ? Cloud.recoveryFailedAt() : '';
          if (!failedAt) return '';
          return `
      <div class="settings-action-row is-static" role="status">
        <div class="settings-action-icon">${icon('refresh', 20)}</div>
        <div class="settings-action-main">
          <div class="settings-action-title">${t('sync_snapshot_failed')}</div>
          <div class="settings-action-sub">${escapeHtml(formatDateShort(dayOfTimestamp(failedAt)))}</div>
        </div>
      </div>`;
        }
        return `
      <button class="settings-action-row" id="sync-restore-btn">
        <div class="settings-action-icon">${icon('refresh', 20)}</div>
        <div class="settings-action-main">
          <div class="settings-action-title">${t('sync_restore')}</div>
          <div class="settings-action-sub">${escapeHtml(formatDateShort(dayOfTimestamp(rec.at)))}</div>
        </div>
      </button>`;
      })()}
      <button class="settings-action-row" id="change-pw-btn">
        <div class="settings-action-icon">${icon('settings', 20)}</div>
        <div class="settings-action-main">
          <div class="settings-action-title">${t('change_password')}</div>
          <div class="settings-action-sub">${t('change_password_sub')}</div>
        </div>
      </button>
      <button class="settings-action-row is-danger" id="logout-btn">
        <div class="settings-action-icon icon-mirror" style="background:var(--red-bg);color:var(--red)">${icon('back', 20)}</div>
        <div class="settings-action-main">
          <div class="settings-action-title">${t('logout')}</div>
          <div class="settings-action-sub">${t('logout_sub')}</div>
        </div>
      </button>
      <button class="settings-action-row is-danger" id="delete-account-btn">
        <div class="settings-action-icon" style="background:var(--red-bg);color:var(--red)">${icon('trash', 20)}</div>
        <div class="settings-action-main">
          <div class="settings-action-title">${t('delete_account')}</div>
          <div class="settings-action-sub">${t('delete_account_sub')}</div>
        </div>
      </button>`;
    // ⚠️ WRAPPED, NEVER PASSED BARE. showChangePassword(recovery) would receive
    // the click EVENT as `recovery` — truthy — which hid the current-password
    // field and put the whole feature down the recovery path it does not belong
    // on. Two handlers 160 lines above already use arrow wrappers; this one did
    // not, and that single missing `() =>` is what killed it.
    $('#change-pw-btn', el)?.addEventListener('click', () => showChangePassword());
    $('#delete-account-btn', el)?.addEventListener('click', () => {
      confirmDialog({
        title: t('delete_account'), text: t('delete_account_confirm'),
        confirmLabel: t('delete_account'), variant: 'danger',
        onConfirm: async () => {
          showToast(t('deleting_account'));
          try {
            await Cloud.deleteAccount();
            location.reload();   // fresh, empty state → auth gate
          } catch (e) { showToast(deleteAccountErrorText(e)); }
        },
      });
    });
    // Undo for the one action in the app that replaces everything at once.
    $('#sync-restore-btn', el)?.addEventListener('click', () => {
      confirmDialog({
        title: t('sync_restore_title'),
        text: t('sync_restore_text'),
        confirmLabel: t('sync_restore'),
        variant: 'danger',
        onConfirm: async () => {
          let r = false;
          try { r = await Cloud.restoreRecovery(); } catch (_) { r = false; }
          // Two halves, two messages: a restore that stays on this device is half
          // a rescue, and «restored» would have promised the cloud copy too.
          const restored = !!(r && r.restored);
          if (!restored) showToast(t('sync_restore_failed'), { duration: 4000 });
          else showToast(r.uploaded ? t('sync_restored') : t('sync_restored_local'));
          if (restored) { refreshAfterSync(); renderView(currentView); }
        },
      });
    });
    $('#logout-btn', el)?.addEventListener('click', () => {
      confirmDialog({
        title: t('logout'), text: t('logout_confirm'), confirmLabel: t('logout'),
        onConfirm: async () => {
          // Push local data to the cloud FIRST, and only clear this device if it
          // is safely uploaded — otherwise logging out could lose unsynced
          // sessions. If the push fails/offline, keep the local data intact.
          // FAIL CLOSED: only the explicit 'ok' from push() means "this device's
          // data is in the cloud". Anything else — 'nosession' (offline/expired
          // token), 'blocked', 'conflict', or a throw — means the local data was
          // NOT uploaded, so we must keep it rather than clear it.
          let safe = false;
          // flush(), not push(): push() hands back a push already in flight,
          // whose snapshot predates a set logged during the upload — 'ok' with
          // dirty still set. Wiping the device on that 'ok' lost the set.
          try { safe = (await Cloud.flush()) === 'ok'; } catch (_) { safe = false; }
          // ⚠️ NOT UPLOADED MEANS NOT SIGNED OUT — NOT SILENTLY. The row promises
          // «sign out and clear this device», and keeping the data is right, but
          // this used to sign out and reload anyway, without a word: the user
          // left a borrowed phone believing it was wiped, with their unsynced
          // sets still on it. It is said now, and nothing happens unless they
          // choose: Cancel stays signed in (tapping «log out» again retries the
          // upload), or they sign out KEEPING the data, knowingly — the only way
          // out for an account whose upload cannot succeed at all (blocked, or a
          // conflict to resolve first).
          if (!safe) {
            confirmDialog({
              title: t('logout_unsynced_t'), text: t('logout_unsynced'), confirmLabel: t('logout_keep'),
              onConfirm: async () => { try { await Cloud.signOut(); } catch (_) {} location.reload(); },
            });
            return;
          }
          try { await Cloud.signOut(); } catch (_) {}
          try { Cloud.clearLocalUserData(); } catch (_) {}
          location.reload();
        },
      });
    });
  } else {
    body.innerHTML = `
      <button class="settings-action-row" id="signin-btn">
        <div class="settings-action-icon">${icon('globe', 20)}</div>
        <div class="settings-action-main">
          <div class="settings-action-title">${t('auth_not_signed')}</div>
          <div class="settings-action-sub">${t('auth_signin_sub')}</div>
        </div>
      </button>`;
    $('#signin-btn', el)?.addEventListener('click', () => showAuthGate('in'));
  }
}

// ==========================================================================
// THE CLAUDE CONNECTOR — the Settings row and its sheet (MCP-DESIGN.md §5)
// ==========================================================================
// Owner-only: the row is drawn when connector_status answers `available`, OR
// when any link still exists (a demoted owner must still be able to cancel his
// link). Every Cloud call is typeof-guarded: the harness stubs and the suites'
// own Cloud objects may not carry these methods. The row is asked ONCE per
// session: renderSettings rebuilds the page on every toggle, so a known answer
// paints at once (an awaited repaint would blink the row out and back) and only
// an `ok` answer is kept (a failed one is asked again on the next render).
// The new key is shown ONCE, in a sheet that must be answered: it is written
// into the field's value PROPERTY (never into the HTML string), the copy
// buttons read the field when tapped, and nothing keeps or logs it.
let connectorKnown = null;    // { uid, r }: the last ok connector_status answer this session
let connectorAsking = null;   // { uid, p }: the request in flight, shared by every render
let connectorBusy = false;    // one connector call at a time (a double tap makes no second key)
function connectorLinked(r, scope) {
  const l = r && r.links && r.links[scope];
  return !!(l && l.linked === true);
}
function connectorShows(r) {
  return !!(r && r.ok && (r.available === true || connectorLinked(r, 'full') || connectorLinked(r, 'suggest')));
}
// A sentence holding {date}: the day the stamp fell on, in local time, as a
// figure. '' when the stamp cannot be read (the line is then left out).
function connectorDated(text, at) {
  const day = at ? dayOfTimestamp(at) : '';
  if (!day) return '';
  return escapeHtml(text).replace('{date}', () => `<span class="num">${escapeHtml(formatDateShort(day))}</span>`);
}
// A typed failure, as a sentence: cloud.js answers offline | signin | unavailable | error.
function connectorFailText(code) {
  if (code === 'offline') return t('auth_err_network');
  if (code === 'signin') return t('auth_not_signed');
  return t('cn_failed');
}
async function connectorUid() {
  if (!window.Cloud || typeof Cloud.getSession !== 'function') return null;
  try { const s = await Cloud.getSession(); return (s && s.user && s.user.id) || null; } catch (_) { return null; }
}
// connector_status, for this account. `force` asks again (the sheet always does).
function connectorAsk(uid, force) {
  if (!force && connectorKnown && connectorKnown.uid === uid) return Promise.resolve(connectorKnown.r);
  if (!force && connectorAsking && connectorAsking.uid === uid) return connectorAsking.p;
  const p = Promise.resolve()
    .then(() => Cloud.connectorStatus())
    .catch(() => ({ ok: false, code: 'offline' }))
    .then((r) => {
      const ans = r && typeof r === 'object' ? r : { ok: false, code: 'error' };
      if (connectorAsking && connectorAsking.p === p) connectorAsking = null;
      if (ans.ok) connectorKnown = { uid, r: ans };
      return ans;
    });
  connectorAsking = { uid, p };
  return p;
}
// The row, or nothing. Left OUT of the DOM while there is nothing to show
// (never a [hidden] on a class that sets a display).
function connectorRowPaint(slot, r) {
  if (slot.__cnAnswer === r) return;
  slot.__cnAnswer = r;
  if (!connectorShows(r)) { slot.innerHTML = ''; return; }
  const linked = ['full', 'suggest'].filter((s) => connectorLinked(r, s));
  const since = linked.map((s) => r.links[s].created_at).filter((at) => at && dayOfTimestamp(at))
    .sort((a, b) => Date.parse(a) - Date.parse(b))[0];
  const sub = linked.length ? connectorDated(t('cn_row_on'), since) : escapeHtml(t('cn_row_off'));
  slot.innerHTML = `
      <div class="settings-section">
        <button type="button" class="settings-action-row" id="connector-row">
          <div class="settings-action-icon">${icon('sparkle', 20)}</div>
          <div class="settings-action-main">
            <div class="settings-action-title">${t('cn_row')}</div>
            ${sub ? `<div class="settings-action-sub">${sub}</div>` : ''}
          </div>
        </button>
      </div>`;
  slot.querySelector('#connector-row').addEventListener('click', () => { openConnectorSheet(); });
}
// Settings' fill: nothing signed out, nothing until the answer says there is
// something to show, and nothing written into a page that has been replaced.
async function connectorFill(el) {
  const slot = el.querySelector('#connector-slot');
  if (!slot || !window.Cloud || typeof Cloud.connectorStatus !== 'function') return;
  const last = typeof Cloud.getLastUid === 'function' ? Cloud.getLastUid() : null;
  if (connectorKnown && last && connectorKnown.uid === last) connectorRowPaint(slot, connectorKnown.r);
  const uid = await connectorUid();
  if (!uid) { if (slot.isConnected) slot.innerHTML = ''; return; }
  const r = await connectorAsk(uid, false);
  if (slot.isConnected && r && r.ok) connectorRowPaint(slot, r);
}
// One link's block in the sheet. Create and replace only while the account may
// link (`available`); a link that exists can always be cancelled.
function connectorBlockHtml(r, scope, title, desc) {
  const l = (r.links && r.links[scope]) || {};
  const linked = l.linked === true;
  const lines = linked
    ? [connectorDated(t('cn_row_on'), l.created_at), l.used_at ? connectorDated(t('cn_used'), l.used_at) : escapeHtml(t('cn_unused'))]
    : [escapeHtml(t('cn_row_off'))];
  const acts = [];
  if (r.available === true && !linked) acts.push(`<button type="button" class="btn btn-primary" data-cn-make="${scope}">${t('cn_make')}</button>`);
  if (r.available === true && linked) acts.push(`<button type="button" class="btn btn-ghost" data-cn-remake="${scope}">${t('cn_remake')}</button>`);
  if (linked) acts.push(`<button type="button" class="btn btn-ghost" data-cn-revoke="${scope}">${t('cn_revoke')}</button>`);
  return `
      <div class="cx-stack" data-cn-link="${scope}">
        <div>
          <h3 class="settings-action-title">${title}</h3>
          <div class="settings-action-sub">${desc}</div>
          ${lines.filter(Boolean).map((x) => `<div class="settings-action-sub" data-cn-state>${x}</div>`).join('')}
        </div>
        ${acts.length ? `<div class="cx-actions">${acts.join('')}</div>` : ''}
      </div>`;
}
// The sheet: both links, each with its state and its actions; whether records
// wait for this app; the static line that a link outlives a sign-out. Asked
// afresh on every open, and the Settings row takes the same answer.
// Answers true when it opened its sheet (the one on screen is then replaced).
async function openConnectorSheet() {
  if (connectorBusy || !window.Cloud || typeof Cloud.connectorStatus !== 'function') return false;
  connectorBusy = true;
  let r = null;
  try {
    const uid = await connectorUid();
    r = uid ? await connectorAsk(uid, true) : { ok: false, code: 'signin' };
  } finally { connectorBusy = false; }
  const slot = document.getElementById('connector-slot');
  if (slot && r && r.ok) connectorRowPaint(slot, r);
  if (!r || !r.ok) { showToast(connectorFailText(r && r.code), { duration: 4000 }); return false; }
  if (!connectorShows(r)) return false;   // the last link of an account that may no longer link: the row has left too
  const overlay = openModal(`
    <div class="modal-header"><h2 class="modal-title">${t('cn_row')}</h2><button type="button" class="icon-btn" data-close aria-label="${escapeHtml(t('close'))}">${icon('close', 20)}</button></div>
    <div class="cx-stack">
      <p class="modal-subtitle">${t('cn_intro')}</p>
      ${r.pending > 0 ? `<p class="modal-subtitle" data-cn-waiting>${t('cn_waiting')}</p>` : ''}
      <div class="cx-list">${connectorBlockHtml(r, 'full', t('cn_full_t'), t('cn_full_d'))}${connectorBlockHtml(r, 'suggest', t('cn_suggest_t'), t('cn_suggest_d'))}</div>
      <p class="modal-subtitle">${t('cn_persist')}</p>
    </div>`);
  if (!overlay) return false;
  overlay.querySelectorAll('[data-cn-make]').forEach((b) => b.addEventListener('click', () => { b.disabled = true; connectorCreate(b.dataset.cnMake, b); }));
  overlay.querySelectorAll('[data-cn-remake]').forEach((b) => b.addEventListener('click', () => { connectorRemakeAsk(b.dataset.cnRemake); }));
  overlay.querySelectorAll('[data-cn-revoke]').forEach((b) => b.addEventListener('click', () => { connectorRevokeAsk(b.dataset.cnRevoke); }));
  return true;
}
// A confirm destroys the sheet it was raised over: its Cancel opens the sheet again.
function connectorCancelReopens(overlay) {
  const c = overlay && overlay.querySelector('[data-close]');
  if (c) c.addEventListener('click', () => { openConnectorSheet(); });
}
// What each confirm says follows the link: the conversations link («full»)
// takes the records still waiting with it; scheduled tasks («suggest») record
// nothing, so nothing of theirs waits, and the other link is not touched.
function connectorRemakeAsk(scope) {
  connectorCancelReopens(confirmDialog({
    title: t('cn_remake_q'), text: scope === 'suggest' ? t('cn_remake_text_s') : t('cn_remake_text'), confirmLabel: t('cn_replace'), variant: 'danger',
    onConfirm: () => { connectorCreate(scope); },
  }));
}
function connectorRevokeAsk(scope) {
  connectorCancelReopens(confirmDialog({
    title: t('cn_revoke_q'), text: scope === 'suggest' ? t('cn_revoke_text_s') : t('cn_revoke_text'), confirmLabel: t('cn_revoke'), variant: 'danger',
    onConfirm: () => { connectorRevokeNow(scope); },
  }));
}
async function connectorRevokeNow(scope) {
  if (connectorBusy || !window.Cloud || typeof Cloud.connectorRevoke !== 'function') return;
  connectorBusy = true;
  let r = null;
  try { r = await Cloud.connectorRevoke(scope); } catch (_) { r = null; } finally { connectorBusy = false; }
  if (r && r.ok) showToast(t('cn_revoked'));
  else showToast(connectorFailText(r && r.code), { duration: 4000 });
  openConnectorSheet();
}
// A new key for one link (a new key ends the old one: the caller asked first).
// `btn`, the sheet's «إنشاء» that was pressed: disabled for the request, and
// enabled again on every path that leaves this sheet on screen.
async function connectorCreate(scope, btn) {
  if (connectorBusy || !window.Cloud || typeof Cloud.connectorNewKey !== 'function') { if (btn) btn.disabled = false; return; }
  connectorBusy = true;
  let r = null;
  try { r = await Cloud.connectorNewKey(scope); } catch (_) { r = null; } finally { connectorBusy = false; }
  if (!r || !r.ok || typeof r.key !== 'string' || !r.key) {
    showToast(connectorFailText(r && r.code), { duration: 4000 });
    // A sheet asked afresh replaces this one; when it could not be (its status
    // failed too), the button pressed is pressable again.
    if (!(await openConnectorSheet()) && btn) btn.disabled = false;
    return;
  }
  connectorKeySheet(r.key);
  // The link changed: the row takes the new answer, behind the key's sheet.
  connectorUid().then((uid) => (uid ? connectorAsk(uid, true) : null)).then((s) => {
    const slot = document.getElementById('connector-slot');
    if (slot && slot.isConnected && s && s.ok) connectorRowPaint(slot, s);
  }).catch(() => {});
}
// The key, ONCE. A sheet that must be answered (dismissible:false: Escape, the
// backdrop, the drag and Back do nothing), whose only exit is «تم».
function connectorKeySheet(key) {
  const overlay = openModal(`
    <div class="modal-header"><h2 class="modal-title">${t('cn_key_title')}</h2></div>
    <div class="cx-stack">
      <p class="modal-subtitle">${t('cn_key_note')}</p>
      <label>${t('cn_addr')}<input class="input" id="cn-addr" type="text" readonly dir="ltr" spellcheck="false" autocomplete="off" autocapitalize="off"></label>
      <label>${t('cn_key')}<input class="input" id="cn-key" type="text" readonly dir="ltr" spellcheck="false" autocomplete="off" autocapitalize="off"></label>
      <p class="modal-subtitle">${t('cn_clip')}</p>
      <div class="cx-actions">
        <button type="button" class="btn btn-ghost" data-cn-copy="cn-addr">${t('cn_copy_addr')}</button>
        <button type="button" class="btn btn-ghost" data-cn-copy="cn-key">${t('cn_copy_key')}</button>
      </div>
      <p class="modal-subtitle">${t('cn_howto')}</p>
    </div>
    <div class="form-actions"><button type="button" class="btn btn-primary" data-close aria-label="${escapeHtml(t('cn_done'))}">${t('cn_done')}</button></div>`, { dismissible: false });
  if (!overlay) return;
  const addr = overlay.querySelector('#cn-addr');
  if (addr && typeof Cloud.connectorUrl === 'function') addr.value = String(Cloud.connectorUrl() || '');
  const field = overlay.querySelector('#cn-key');
  if (field) field.value = key;
  overlay.querySelectorAll('[data-cn-copy]').forEach((b) => b.addEventListener('click', () => { connectorCopy(overlay.querySelector('#' + b.dataset.cnCopy)); }));
}
// Copy a read-only field: the clipboard API, else the field selected and
// execCommand('copy'); when both fail the text is left selected and the toast
// says to copy it by hand. The button's own label never changes.
async function connectorCopy(field) {
  if (!field) return;
  let done = false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') { await navigator.clipboard.writeText(field.value); done = true; }
  } catch (_) { done = false; }
  if (!done) {
    try { field.focus({ preventScroll: true }); field.select(); done = document.execCommand('copy') === true; } catch (_) { done = false; }
  }
  if (done) { showToast(t('cn_copied')); return; }
  try { field.focus({ preventScroll: true }); field.select(); } catch (_) {}
  showToast(t('cn_copy_failed'), { duration: 4000 });
}

// ==========================================================================
// PERSONAL RECORDS VIEW
// ==========================================================================
// Manage the exercises the user created themselves: list all custom exercises,
// add a new one, edit any (name / category / image), or delete. Add + edit reuse
// openNewExerciseModal (which re-renders currentView on save, so this refreshes).
function renderCustomExercises(el) {
  const customs = DB.exercises.list()
    .filter((e) => e.isCustom)
    .sort((a, b) => exDisplayName(a).localeCompare(exDisplayName(b)));

  const rows = customs.map((ex) => {
    const url = exerciseImgSrc(ex);
    return `
      <button type="button" class="data-row fig-row" data-edit-custom="${escapeHtml(ex.id)}">
        <div class="fig-row-main">
          <span class="ms-thumb" data-cat="${escapeHtml(ex.category)}" aria-hidden="true">
            <span class="ms-thumb-fallback">${escapeHtml(initialsOf(exDisplayName(ex)))}</span>
            ${url ? `<img src="${escapeHtml(url)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}
          </span>
          <div class="fig-row-text">
            <div class="fig-row-title">${escapeHtml(exDisplayName(ex))}</div>
            <div class="fig-row-sub">${escapeHtml(categoryLabel(ex.category))}</div>
          </div>
        </div>
      </button>`;
  }).join('');

  el.innerHTML = `
    <div class="detail-top">
      <button class="back-btn" data-back aria-label="${escapeHtml(t('back'))}">${icon('back', 20)}</button>
      <div class="detail-top-title">${t('my_exercises_short')}</div>
    </div>

    <div class="page-header">
      <div class="row-between">
        <div>
          <h1 class="page-title">${t('my_exercises_short')}</h1>
        </div>
        <button class="btn btn-primary" id="ce-add">${icon('plus', 20)} ${t('add_custom')}</button>
      </div>
    </div>

    ${customs.length === 0
      ? emptyState({ title: t('ce_empty_title') })
      : `<div class="data-list">${rows}</div>`}
  `;

  $('#ce-add', el)?.addEventListener('click', () => openNewExerciseModal(null));
  // The row is the door (v395); delete lives in the exercise's own sheet.
  el.querySelectorAll('[data-edit-custom]').forEach((b) =>
    b.addEventListener('click', () => openNewExerciseModal(b.dataset.editCustom)));
}

// Every logged session for ONE muscle group, newest first, grouped by day.
// Reached by tapping a cell in the Program tab's muscle heatmap (renderProgram;
// the heatmap left Home in v368): the cell shows a 7-day count, this shows the
// whole history behind it (the user asked for ALL the sessions, not just the
// ones inside the heatmap's window).
//
// ALL OF THEM, ONE TAP AWAY — NOT ALL AT ONCE. A year of one muscle was 526
// cards, 12,838 nodes and ~1 s a render at phone speed, paid again on every
// Back from an exercise (a Back re-renders the view). The newest whole days are
// drawn until they hold MS_FIRST sessions (a day is never split); «show more»
// appends the rest in place, and the choice lives on the nav-stack entry, so a
// Back returns to the list as it was left. exercise-detail caps at 30 the same way.
const MS_FIRST = 30;
function renderMuscleSessions(el) {
  const ctx = viewContext;
  const cat = ctx.muscleCat || 'Chest';
  const exById = Object.fromEntries(DB.exercises.list().map((e) => [e.id, e]));
  const sessions = DB.sessions.listAll()
    .filter((s) => { const ex = exById[s.exerciseId]; return ex && ex.category === cat; })
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

  const lang = DB.prefs.get().lang || 'en';
  const byDate = {};
  sessions.forEach((s) => { (byDate[s.date] = byDate[s.date] || []).push(s); });
  const dates = Object.keys(byDate);
  let shown = dates.length;
  if (!ctx.muscleSessionsExpanded) {
    let n = 0;
    for (shown = 0; shown < dates.length && n < MS_FIRST; shown++) n += byDate[dates[shown]].length;
  }
  // ONE formatter for every day label: toLocaleDateString builds a new one per
  // call (45 µs against 0.5 µs), same locale, same options, same words.
  const dayFmt = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-u-nu-latn' : 'en-US', { weekday: 'long', day: 'numeric', month: 'long' });
  // v428: under the count line, the readiness word and the day of the last
  // session (the newest is first) — nothing with no session (the empty state
  // already says it). The day's label is a function replacement: never a
  // replacement STRING that could hold a dollar sign.
  const readiness = muscleReadiness(sessions.length ? sessions[0].date : null, new Date());
  const readyWord = muscleReadinessWord(readiness);
  const readyHtml = readyWord
    ? `<p class="page-subtitle ms-ready"><span class="ms-ready-state${readiness === 'fresh' ? ' is-fresh' : ''}">${escapeHtml(readyWord)}</span> · ${escapeHtml(t('mr_last').replace('{d}', () => dayFmt.format(new Date(sessions[0].date + 'T00:00:00'))))}</p>`
    : '';

  const groupHtml = (date) => {
    const label = dayFmt.format(new Date(date + 'T00:00:00'));
    const cards = byDate[date].map((s) => {
      const ex = exById[s.exerciseId];
      const sets = (s.sets || []).filter((x) => x && (x.reps || x.weight));
      const best = sets.reduce((m, x) => Math.max(m, x.weight || 0), 0);
      const url = exerciseImgSrc(ex);
      const chips = sets.map((x) =>
        `<span class="ms-set"><span class="num">${fmtNum(x.reps || 0)}</span><span class="ms-x">×</span><span class="num">${fmtWeight(x.weight || 0)}</span></span>`
      ).join('');
      return `
        <button class="ms-card" data-open-ex="${ex.id}">
          <span class="ms-thumb" data-cat="${escapeHtml(ex.category)}">
            <span class="ms-thumb-fallback">${escapeHtml(initialsOf(exDisplayName(ex)))}</span>
            ${url ? `<img src="${escapeHtml(url)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}
          </span>
          <span class="ms-main">
            <span class="ms-name">${escapeHtml(exDisplayName(ex))}</span>
            <span class="ms-meta">${fmtNum(sets.length)} ${escapeHtml(t('ms_sets_label'))}${best > 0 ? ` · ${escapeHtml(t('pr_max_weight'))} ${fmtWeight(best)}${unitLabel()}` : ''}</span>
            ${chips ? `<span class="ms-sets">${chips}</span>` : ''}
          </span>
        </button>
      `;
    }).join('');
    return `<div class="ms-group"><div class="ms-date">${escapeHtml(label)}</div>${cards}</div>`;
  };

  el.innerHTML = `
    <div class="detail-top">
      <button class="back-btn" data-back aria-label="${t('back')}">${icon('back', 20)}</button>
      <div class="detail-top-title">${escapeHtml(categoryLabel(cat))}</div>
    </div>

    <div class="page-header">
      <div class="page-eyebrow">${t('muscle_focus')}</div>
      <h1 class="page-title">${escapeHtml(categoryLabel(cat))}</h1>
      <p class="page-subtitle"><span class="num">${fmtNum(sessions.length)}</span> ${escapeHtml(t('ms_sessions_logged'))}</p>
      ${readyHtml}
    </div>

    ${sessions.length === 0
      ? emptyState({ iconName: 'dumbbell', title: t('ms_empty_title'), text: t('ms_empty_text') })
      : `<div class="ms-list">${dates.slice(0, shown).map(groupHtml).join('')}</div>
         ${shown < dates.length ? `<button type="button" class="btn btn-ghost btn-block" id="ms-show-more">${t('show_more')}</button>` : ''}`}
  `;

  // One listener for every card — the ones «show more» appends included.
  $('.ms-list', el)?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-open-ex]');
    if (b) navigate('exercise-detail', { exerciseId: b.dataset.openEx });
  });
  $('#ms-show-more', el)?.addEventListener('click', (e) => {
    const list = $('.ms-list', el);
    const first = list.children.length;
    list.insertAdjacentHTML('beforeend', dates.slice(shown).map(groupHtml).join(''));
    ctx.muscleSessionsExpanded = true;
    e.currentTarget.remove();
    // The pressed button is gone: focus goes to the first card it brought.
    list.children[first]?.querySelector('.ms-card')?.focus({ preventScroll: true });
  });
}

function renderPersonalRecords(el) {
  const exercises = DB.exercises.list();

  // Build rows: skip exercises with no sessions or bodyweight-only (maxWeight === 0); null-guard orphan ids
  // One grouping pass for the whole catalog — see DB.sessions.statsByExercise().
  const prIndex = DB.sessions.statsByExercise();
  const rows = exercises
    .map((ex) => {
      if (!ex) return null;
      const snap = prIndex[ex.id];
      if (!snap || snap.sessionCount === 0) return null;
      if (snap.maxWeight === 0) return null; // bodyweight-only exercises (push-ups, pull-ups, etc.)
      return { ex, snap };
    })
    .filter(Boolean)
    .sort((a, b) => a.ex.name.localeCompare(b.ex.name));

  const listHtml = rows.map(({ ex, snap }) => `
    <div class="data-row fig-row">
      <div class="fig-row-main">
        ${figRowFig(fmtWeight(snap.maxWeight), unitLabel(), t('pr_max_weight'), true)}
        <div class="fig-row-text">
          <div class="fig-row-title">${escapeHtml(exDisplayName(ex))}</div>
          <div class="fig-row-sub">${escapeHtml(t('pr_est_orm'))}: <span class="num" dir="ltr">${fmtWeight(Math.round(snap.bestORM))} ${unitLabel()}</span></div>
        </div>
        <div class="data-icon custom fig-row-tile" aria-hidden="true">${icon('trophy', 18)}</div>
      </div>
    </div>
  `).join('');

  el.innerHTML = `
    <div class="detail-top">
      <button class="back-btn" data-back aria-label="${t('back')}">${icon('back', 20)}</button>
      <div class="detail-top-title">${t('pr_view_title')}</div>
    </div>

    <div class="page-header">
      <h1 class="page-title">${t('pr_view_title')}</h1>
    </div>

    ${rows.length === 0
      ? emptyState({ iconName: 'trophy', title: t('pr_empty_title'), text: t('pr_empty_text') })
      : `<div class="data-list">${listHtml}</div>`
    }
  `;
}

async function bootCloud() {
  if (!window.Cloud || !Cloud.configured()) { settleSkips(); return; } // not set up → local-only; seam (c): no cloud copy exists to be newer
  // Read (and clear) a failed OAuth return BEFORE the SDK starts: it is a key
  // or null, and it is said below on whichever surface this boot ends on.
  const oauthErr0 = takeOAuthReturnError();
  await Cloud.ensureSdk(); // load the Supabase SDK on demand
  // Opened from a password-reset link → let the user set a new password.
  Cloud.onPasswordRecovery(() => showChangePassword(true));
  let session = null;
  try { session = await Cloud.getSession(); } catch (_) {}
  // A sign-in link this app did not ask for was refused (Cloud's
  // urlSessionAllowed) — or a reset link that would have replaced the account
  // signed in here. Known only once the SDK has looked at the URL, which the
  // getSession() above waited for; said on the same surfaces as a failed return.
  const oauthErr = oauthErr0 || (Cloud.takeUrlRefusal && Cloud.takeUrlRefusal() ? 'auth_link_refused' : null);
  if (!session) {
    // AN ACCOUNT IS REQUIRED — the gate has no skip and cannot be dismissed.
    //
    // ONE exception, and it is not a loophole: a user who is ALREADY signed in on
    // this device, whose token merely could not be refreshed because there is no
    // network (a gym basement is the normal case for this app), must not be
    // locked away from data that is sitting on their own phone. Requiring an
    // account is a product decision; holding someone's own workouts hostage to a
    // signal is not.
    //
    // The valve is deliberately narrow: it needs BOTH a device previously linked
    // to an account AND real local data AND the browser reporting offline. A
    // fresh install can never satisfy it, so sign-up stays mandatory. The next
    // launch with a connection re-runs this check and re-gates normally.
    const offline = (typeof navigator !== 'undefined' && navigator.onLine === false);
    const known = !!(Cloud.wasLinked && Cloud.wasLinked()) && !!(Cloud.localHasData && Cloud.localHasData());
    if (offline && known) {
      try { showToast(t(oauthErr || 'auth_offline_grace')); } catch (_) {}
      settleSkips();   // seam (c): no network, so this blob is the only copy there is to read
      return; // let them train; sync resumes when the connection does
    }
    if (!Cloud.getLastUid()) settleSkips();   // seam (c): never linked — no account copy exists to be newer
    showAuthGate('in');
    if (oauthErr) { const e = document.getElementById('auth-err'); if (e) e.textContent = t(oauthErr); }
    return;
  }
  if (oauthErr) { try { showToast(t(oauthErr)); } catch (_) {} }
  // Already logged in — pick up any changes from other devices in the background.
  try {
    const r = await Cloud.bootSync();
    if (r === 'pulled') refreshAfterSync();
    else if (r === 'conflict') showConflictDialog(); // both sides changed → ask
    else if (r === 'duplicate' || r === 'held') { showDuplicateAccountDialog(r); return; }   // nothing below may act as the second account
    else settleSkipsAfter(r);   // seam (c): boot's first sync attempt has resolved
    drainInboxAfter(r);         // the Claude connector's inbox: only an answer that leaves this blob current
  } catch (_) {}
  ensureUsername(); // enforce a handle for already-logged-in users too
  if (Cloud.touchLastSeen) Cloud.touchLastSeen();  // fire-and-forget activity stamp
  enforceAccountStatus();                          // block disabled/banned accounts
  syncExerciseImages();                            // back up / heal custom images
}

// ==========================================================================
// Admin-managed global catalog (Supabase `exercises` / `food_catalog` /
// `preset_plans` / `app_config`, written from admin.html) — pulled additively
// at boot so the app simply shows more when the owner adds content, and
// behaves exactly as it always has when a table is empty, unreachable, or the
// user is offline. Works logged-out too (these tables are public-read).
// Every step is independently wrapped so a failure here is silent and can
// NEVER block boot or break local/offline usage.
// ==========================================================================
// Throttled. It hangs off visibilitychange, which fires every time the phone is
// glanced at, and the announcement it refreshes is edited by hand a few times a
// year — a fresh read per glance bought nothing and cost a request each time.
let __catalogAt = 0;
async function bootCatalog(opts) {
  if (!window.Cloud || !Cloud.pullCatalog) return;
  const force = !!(opts && opts.force);
  const now = Date.now();
  if (!force && now - __catalogAt < 300000) return;   // 5 minutes
  __catalogAt = now;
  let catalog;
  try { catalog = await Cloud.pullCatalog(); } catch (_) { return; }
  if (!catalog) return;

  // a) Global exercises → merged into the library as ordinary (non-custom)
  // entries. DB.exercises.mergeGlobal dedupes by lowercased name, so calling
  // this on every boot is always safe and never creates duplicates.
  try {
    if (Array.isArray(catalog.exercises) && catalog.exercises.length && DB.exercises && DB.exercises.mergeGlobal) {
      const added = DB.exercises.mergeGlobal(catalog.exercises.map((g) => ({
        name: g && g.name,
        category: g && g.category,
        imageSlug: g && g.image_slug,
        machineType: g && g.machine_type,
      })));
      // Reflect immediately if the library happens to already be open.
      if (added && currentView === 'exercises') renderView('exercises');
    }
  } catch (_) {}

  // b) Ready-made plans → additive to the built-in templates browse.
  try { setServerPresetPlans(catalog.presets); } catch (_) {}

  // c) Global foods → additive to the quick-add picker.
  try { setServerFoodCatalog(catalog.foods); } catch (_) {}

  // d) Dismissible announcement banner + e) one-time default-unit seed.
  try { if (catalog.config) showAnnouncementBanner(catalog.config); } catch (_) {}
  try { if (catalog.config) seedDefaultUnitIfNew(catalog.config); } catch (_) {}
}

// Dismissible in-app banner for the admin's `app_config.announcement_*`.
// Localized per the current UI language; falls back to whichever language IS
// filled in if only one was set. Dismissal is remembered by the announcement's
// own text (not a version number), so editing the message shows it again, but
// re-showing the exact same text never nags a user who already dismissed it.
function showAnnouncementBanner(config) {
  if (!config || !config.announcement_active) return;
  const lang = (DB.prefs.get().lang) || 'en';
  const text = String(
    (lang === 'ar' ? config.announcement_ar : config.announcement_en)
    || config.announcement_en || config.announcement_ar || ''
  ).trim();
  if (!text) return;
  if (document.getElementById('announcement-banner')) return;
  // Dismissal is keyed on the announcement's identity — its updated_at stamp
  // (fallback: the text). So editing OR re-saving it in the admin panel bumps
  // updated_at and it shows again to everyone, even users who dismissed the
  // previous one; an untouched announcement stays dismissed.
  const DISMISS_KEY = VAULT_KEYS.announcement;
  const sig = String(config.updated_at || text);
  let dismissed = '';
  try { dismissed = localStorage.getItem(DISMISS_KEY) || ''; } catch (_) {}   // eslint-disable-line vault/no-direct-storage-in-views -- a per-DEVICE flag from the registry, not blob state
  if (dismissed === sig) return;

  const el = document.createElement('div');
  el.id = 'announcement-banner';
  el.className = 'update-banner announcement-banner';
  el.innerHTML = `
    <div class="update-banner-main">
      <div class="update-banner-icon">${icon('info', 20)}</div>
      <div class="update-banner-text">
        <div class="update-banner-notes">${escapeHtml(text)}</div>
      </div>
    </div>
    <div class="update-banner-actions">
      <button type="button" class="icon-btn icon-btn-tile" id="announcement-dismiss" aria-label="${escapeHtml(t('close'))}">${icon('close', 20)}</button>
    </div>
  `;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));

  // Best-effort: if the native-shell "new APK" banner is also showing (both
  // use the same fixed bottom slot), stack ours above it instead of
  // overlapping. Purely cosmetic — never affects function.
  let repositionObserver = null;
  const reposition = () => {
    const upd = document.getElementById('update-banner');
    if (upd && upd !== el) {
      el.style.bottom = `calc(var(--nav-h) + var(--safe-b) + var(--sp-3) + ${upd.offsetHeight + 12}px)`;
    } else {
      el.style.bottom = '';
    }
  };
  try {
    reposition();
    repositionObserver = new MutationObserver(reposition);
    repositionObserver.observe(document.body, { childList: true });
  } catch (_) {}

  el.querySelector('#announcement-dismiss').addEventListener('click', () => {
    try { localStorage.setItem(DISMISS_KEY, sig); } catch (_) {}   // eslint-disable-line vault/no-direct-storage-in-views -- per-device flag, see above
    if (repositionObserver) { try { repositionObserver.disconnect(); } catch (_) {} }
    el.classList.remove('show');
    setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 300);
  });
}

// One-time seed of the weight-unit preference from the admin's
// `app_config.default_unit` — ONLY for a genuinely brand-new install (no
// logged data yet). An existing user's setup (even an untouched 'kg' default)
// is never overridden once they've started using the app. Guarded by a
// persisted flag so this is attempted at most once per install, ever.
function seedDefaultUnitIfNew(config) {
  if (!config || (config.default_unit !== 'kg' && config.default_unit !== 'lb')) return;
  const FLAG = VAULT_KEYS.unitSeeded;
  try { if (localStorage.getItem(FLAG)) return; } catch (_) { return; }   // eslint-disable-line vault/no-direct-storage-in-views -- a once-per-install flag, deliberately outside the blob
  try { localStorage.setItem(FLAG, '1'); } catch (_) { return; }   // eslint-disable-line vault/no-direct-storage-in-views -- one-time, regardless of the outcome below
  try {
    const all = DB.getAll();
    const hasUserData = DB.hasUserData();   // the one list, in storage.js
    if (hasUserData) return; // not a brand-new user — never override their setup
    if ((all.prefs && all.prefs.unit) !== config.default_unit) {
      DB.prefs.setUnit(config.default_unit);
    }
  } catch (_) {}
}

// Fade newly-loaded images in smoothly. One capture listener covers every
// <img> in the app (load events don't bubble, so capture is required) —
// no per-render JS needed. CSS pairs .machine-photo/.detail-hero img with
// opacity 0 → .loaded 1.
document.addEventListener('load', (e) => {
  if (e.target && e.target.tagName === 'IMG') e.target.classList.add('loaded');
}, true);

// ==========================================================================
// Mobile keyboard handling. When the on-screen keyboard opens it shrinks the
// (dynamic) viewport, which pulls the absolute bottom-nav up on top of the
// field being edited and can leave the field hidden behind the keyboard. We
// (1) flag `body.keyboard-open` so CSS slides the nav out of the way, and
// (2) scroll the focused field into the visible area above the keyboard.
// Detection compares the current viewport height to a remembered baseline —
// this covers BOTH keyboard modes: browsers that shrink only the visual
// viewport AND WebViews (the APK) that resize the whole window.
// ==========================================================================
// ===========================================================================
// THE EMBER — the void's reaction to the hand  (v321)
//
// Two class toggles and three custom-property writes per press. NOTHING runs
// per frame and nothing is sampled: the ember anchors where the finger LANDED
// and does not follow a drag, so the gesture that decides whether this app
// feels smooth — scrolling — costs exactly zero here. Rise and decay are CSS
// transitions on opacity and transform, which stay on the compositor.
//
// The custom properties are written on the .ember ELEMENT, never on .app or
// :root. A custom property changed on .app would invalidate style for every
// descendant that inherits it — hundreds of nodes, on every touch. On a leaf
// with no children the invalidation set is one element.
// ===========================================================================
// ===========================================================================
// THE TOP BAR LEAVES WHILE YOU READ  (v327)
//
// «البار هذا اذا نزلت خليه يختفي وما يطلع الا اذا طلعت فوق اخر شي» — it goes on
// the way down and comes back only at the very top.
//
// ONE listener, not twenty: .main is the single scroll container every view
// shares, and exactly one .vault-bar is in the DOM at a time, so the state lives
// as a class on .main and whichever bar is mounted obeys it.
//
// Passive + rAF-coalesced: scrolling is the gesture that decides whether this app
// feels smooth, so the handler never blocks it and never runs more than once a
// frame. It reads one number and toggles one class — no layout is forced.
// ===========================================================================
function setupBarAutoHide() {
  const main = document.querySelector('.main');
  if (!main || main.dataset.barAutohide) return;   // idempotent, like setupEmber
  main.dataset.barAutohide = '1';
  // A few pixels of tolerance so sub-pixel jitter at rest cannot flicker it.
  const TOP = 8;
  let ticking = false;
  const apply = () => {
    ticking = false;
    main.classList.toggle('bar-hidden', main.scrollTop > TOP);
  };
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(apply);
  };
  main.addEventListener('scroll', onScroll, { passive: true });
  // No view-change hook is needed: navigate() restores each view's saved offset
  // by WRITING main.scrollTop, which fires this same scroll event. When the two
  // views share an offset nothing moves, and the bar is already in the right
  // state for it.
  apply();
}
function setupEmber() {
  const app = document.querySelector('.app');
  if (!app) return;
  // Reduced motion gets no ember AT ALL. The global 0.01ms clamp would make
  // this a flash under every tap, so bail before creating the element: the
  // cost is not "cheap", it is zero.
  try {
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  } catch (_) {}

  const clip = document.createElement('div');
  clip.className = 'ember-clip';
  clip.setAttribute('aria-hidden', 'true');
  const el = document.createElement('div');
  el.className = 'ember';
  clip.appendChild(el);
  app.insertBefore(clip, app.firstChild);

  let left = 0, top = 0;
  const measure = () => { const r = app.getBoundingClientRect(); left = r.left; top = r.top; };
  measure();

  // The top of the shell is the one place a warm pixel could argue with
  // <meta name="theme-color">, so the ember's CENTRE never rises above this.
  // At 140px the screen's top edge sits at 61% of the radius, where the
  // gradient is ~0.02 alpha — less than --bg-grad's own static bloom already
  // puts at y=0, so the ember can never be the brightest thing at the top edge
  // and cannot create a seam that does not already exist.
  const TOP_GUARD = 140;

  let lastUp = 0;
  const down = (e) => {
    if (e.clientX == null) return;                 // synthetic / keyboard-driven
    // Behind an opaque gate the ember is invisible work; behind a blur surface
    // it is expensive work — .modal-overlay carries backdrop-filter: blur(10px),
    // and a moving backdrop makes the compositor re-rasterise it every frame.
    if (document.querySelector('.modal-overlay:not(.is-out), .sheet-overlay.open, .auth-gate')) return;
    const x = e.clientX - left;
    const y = Math.max(e.clientY - top, TOP_GUARD);
    // A COLD ember has nothing to slide: snap it, and spend no compositor work
    // animating an invisible layer across the screen. A WARM one migrates —
    // heat moving to the new hand rather than reappearing there.
    const warm = (Date.now() - lastUp) < 1400;
    const s = el.style;
    s.setProperty('--ember-move', warm ? '900ms' : '0ms');
    s.setProperty('--ember-x', x + 'px');
    s.setProperty('--ember-y', y + 'px');
    document.body.classList.add('ember-on');
  };
  const up = () => { lastUp = Date.now(); document.body.classList.remove('ember-on'); };

  // CAPTURE: a stopPropagation() inside any card or sheet handler must not be
  // able to starve this. PASSIVE: this never calls preventDefault, and saying
  // so keeps it off the critical path of a scroll start.
  const opts = { passive: true, capture: true };
  document.addEventListener('pointerdown', down, opts);
  document.addEventListener('pointerup', up, opts);
  // Chrome fires pointercancel the moment a touch is claimed by scrolling. That
  // is not a loss to work around, it IS the design: a scroll is not a still
  // hand, so the most frequent gesture in the app makes the least heat.
  document.addEventListener('pointercancel', up, opts);
  // A finger still down when the app is backgrounded never produces a pointerup,
  // and the ember would sit lit on a screen nobody is looking at.
  document.addEventListener('visibilitychange', () => { if (document.hidden) up(); });
  window.addEventListener('blur', up);
  window.addEventListener('resize', measure);
  // Orientation settles after the event — the same 350ms the keyboard handler uses.
  window.addEventListener('orientationchange', () => setTimeout(measure, 350));
}

function setupKeyboardHandling() {
  const vp = window.visualViewport;
  const curH = () => (vp ? vp.height : window.innerHeight);
  let baseH = curH();
  const root = document.documentElement;

  // Publish the VISIBLE viewport height so the CSS can shrink the app shell,
  // modals and gates to the area ABOVE the keyboard (only while it's open) —
  // otherwise `dvh` stays full-height in browsers and content/modals hide behind
  // the keyboard, which reads as everything getting crammed.
  // A keyboard cannot be open while nothing is focused. Requiring this SECOND
  // signal is what stops the height check from getting stuck.
  const typing = () => {
    const el = document.activeElement;
    return !!(el && el.matches && el.matches('input, textarea, [contenteditable="true"]'));
  };

  function evaluate() {
    const h = curH() || window.innerHeight;
    if (!h) return;                   // not laid out yet — don't publish a 0 height
    if (h > baseH) baseH = h;         // grow the baseline (browser chrome hiding, etc.)
    const shrunk = (baseH - h) > 120; // >120px shorter than the baseline
    // BUG THIS FIXES: the baseline only ever grew, so ANY genuine viewport shrink
    // — rotating, the browser chrome reappearing, a resized window — was read as
    // "keyboard is up" FOREVER, and the bottom nav stayed hidden (opacity 0,
    // pushed off-screen) until a reload. The nav vanishing with no keyboard in
    // sight is exactly that.
    const open = shrunk && typing();
    root.style.setProperty('--vvh', h + 'px');
    const opened = open && !document.body.classList.contains('keyboard-open');
    document.body.classList.toggle('keyboard-open', open);
    // A slow keyboard lands after the focus timer below has already looked.
    if (opened) setTimeout(keepFieldInView, 80);
    // With no field focused, whatever height we are at IS the true baseline.
    // Re-anchoring here lets the baseline SHRINK again, so the app can never get
    // stuck believing a keyboard it cannot see is still open.
    if (!typing()) baseH = h;
  }
  evaluate();
  // Orientation swaps portrait/landscape height — recapture the baseline so the
  // new (shorter, in landscape) height isn't mistaken for an open keyboard.
  function resetBaseline() {
    document.body.classList.remove('keyboard-open');
    setTimeout(() => { baseH = curH(); evaluate(); }, 350);
  }

  if (vp) vp.addEventListener('resize', evaluate);
  window.addEventListener('resize', evaluate);
  window.addEventListener('orientationchange', resetBaseline);
  // Re-check when focus enters or leaves a field. Blur is the reliable moment the
  // keyboard is dismissed — on some browsers no resize event follows it, which
  // would otherwise leave the nav hidden after closing a modal you typed in.
  document.addEventListener('focusin', () => setTimeout(evaluate, 60));
  document.addEventListener('focusout', () => setTimeout(evaluate, 60));

  // Keep the focused field visible above the keyboard. Wait for the keyboard to
  // animate in and settle the viewport before scrolling so we land in the right spot.
  document.addEventListener('focusin', (e) => {
    const el = e.target;
    if (!el || !el.matches || !el.matches('input, textarea, [contenteditable="true"]')) return;
    setTimeout(keepFieldInView, 320);
  });
  function keepFieldInView() {
    const el = document.activeElement;
    if (!el || !el.matches || !el.matches('input, textarea, [contenteditable="true"]')) return;
    try {
      // Only when the field is really out of view (under the keyboard or off
      // screen). 'center' scrolled EVERY tap into a visible set row by about
      // one row, so the guided screen glided under the thumb between sets.
      // A set field brings its quick-adjust strip with it (v431): the strip is
      // drawn UNDER the row on focus, so a field just clear of the keyboard left
      // the buttons it had come for behind it. The floor the scroller reserves
      // (scroll-padding-bottom) counts too: a bar pinned there hides what it covers.
      const after = el.closest('.run-set-row')?.nextElementSibling;
      const box = after && after.classList.contains('run-adjust') ? after : el;
      const vv = window.visualViewport;
      // The shell pays the status-bar inset as its own padding (v432), so the
      // scrollport starts BELOW it: a field above that edge is clipped, not shown.
      const shell = document.querySelector('.app');
      const inset = (shell && parseFloat(getComputedStyle(shell).paddingTop)) || 0;
      const top = ((vv && vv.offsetTop) || 0) + inset;
      const vh = ((vv && vv.height) || window.innerHeight) - inset;
      const scroller = el.closest('.main');
      const floor = Math.max(8, (scroller && parseFloat(getComputedStyle(scroller).scrollPaddingBottom)) || 0);
      if (el.getBoundingClientRect().top >= top + 8 && box.getBoundingClientRect().bottom <= top + vh - floor) return;
      box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    } catch (_) {}
  }
}

// ==========================================================================
// FIRST-RUN ONBOARDING
// A short, elegant welcome shown ONCE to brand-new installs (empty state).
// Existing users are silently marked onboarded so they never see it. Ends by
// handing off to the real calorie calculator — no duplicated goal logic.
// ==========================================================================
// NO language step here, and no separate language gate before the login screen.
// Both existed, and both ran on the same fresh install — its own gate asked, then
// onboarding's step 0 asked the exact same question again seconds later. The
// language is now guessed from the phone's locale (storage.js detectLang) and
// corrected with the ar/en toggle on the login screen, so it is never a question.
function showOnboarding() {
  if (document.getElementById('onboard-gate')) return;
  let step = 0;
  const gate = document.createElement('div');
  gate.id = 'onboard-gate';
  gate.className = 'auth-gate onboard-gate';
  document.body.appendChild(gate);

  const finish = (openGoal) => {
    DB.prefs.setOnboarded();
    gate.remove();
    // Reflect the unit picked during onboarding.
    if (typeof renderView === 'function' && typeof currentView !== 'undefined' && currentView) {
      try { renderView(currentView); } catch (_) {}
    }
    if (openGoal && !DB.nutrition.hasTargets()) {
      openCalculatorModal(() => {
        if (typeof renderView === 'function' && currentView) { try { renderView(currentView); } catch (_) {} }
      });
    }
  };

  const render = () => {
    const unit = DB.prefs.get().unit || 'kg';
    const dots = [0, 1, 2].map((i) => `<span class="onb-dot ${i === step ? 'active' : ''}"></span>`).join('');
    let inner = '';
    if (step === 0) {
      inner = `
        <div class="onb-wordmark">${brandLockup('splash')}</div>
        <div class="onb-title">${t('onb_welcome_title')}</div>
        <div class="onb-sub">${t('onb_welcome_sub')}</div>
        <div class="onb-feats">
          <div class="onb-feat">${icon('dumbbell', 20)}<span>${t('onb_feat_workouts')}</span></div>
          <div class="onb-feat">${icon('sparkle', 20)}<span>${t('onb_feat_ai')}</span></div>
          <div class="onb-feat">${icon('chart', 20)}<span>${t('onb_feat_progress')}</span></div>
        </div>
        <button type="button" class="btn btn-primary btn-block" data-next>${t('onb_start')}</button>`;
    } else if (step === 1) {
      inner = `
        <div class="onb-logo">${icon('settings', 34)}</div>
        <div class="onb-title">${t('onb_unit_title')}</div>
        <div class="onb-sub">${t('onb_unit_sub')}</div>
        <div class="onb-units" role="radiogroup" aria-label="${escapeHtml(t('onb_unit_title'))}">
          <!-- Bare unit NAME in the bold line and the (kg)/(lb) code down in the
               sub-line: kg_label carries both, and both together wrap inside a
               ~150px card, stranding "(kg)" on a line of its own. -->
          <button type="button" class="onb-unit ${unit === 'kg' ? 'active' : ''}" role="radio" aria-checked="${unit === 'kg'}" data-unit="kg"><b>${t('unit_kg_name')}</b><span>${t('onb_unit_metric')} (kg)</span></button>
          <button type="button" class="onb-unit ${unit === 'lb' ? 'active' : ''}" role="radio" aria-checked="${unit === 'lb'}" data-unit="lb"><b>${t('unit_lb_name')}</b><span>${t('onb_unit_imperial')} (lb)</span></button>
        </div>
        <button type="button" class="btn btn-primary btn-block" data-next>${t('next')}</button>`;
    } else {
      inner = `
        <div class="onb-logo">${icon('target', 34)}</div>
        <div class="onb-title">${t('onb_goal_title')}</div>
        <div class="onb-sub">${t('onb_goal_sub')}</div>
        <button type="button" class="btn btn-primary btn-block" data-goal>${t('onb_set_goal')}</button>
        <button type="button" class="onb-skip" data-skip>${t('onb_skip')}</button>`;
    }
    gate.innerHTML = `<div class="auth-card onb-card">${inner}<div class="onb-dots">${dots}</div></div>`;

    gate.querySelectorAll('[data-unit]').forEach((b) => b.addEventListener('click', () => {
      DB.prefs.setUnit(b.dataset.unit);
      render();
    }));
    gate.querySelector('[data-next]')?.addEventListener('click', () => { step += 1; render(); });
    gate.querySelector('[data-goal]')?.addEventListener('click', () => finish(true));
    gate.querySelector('[data-skip]')?.addEventListener('click', () => finish(false));
  };
  // This card is built at boot but the login gate is stacked ON TOP of it, so the
  // language can change after it is already rendered. setUiLanguage() calls this.
  gate.__render = render;
  render();
}

// Run `fn` once every classic <script> has executed and the page has loaded,
// still off the first paint. The modules after app.js (health, notify, foodai,
// update) exist by then; a fixed timer armed during app.js's own evaluation
// only guessed at that, and on a cold cache the guess was wrong.
function afterScripts(fn) {
  const run = () => setTimeout(fn, 400);
  if (document.readyState === 'complete') run();
  else window.addEventListener('load', run, { once: true });
}

(function init() {
  // READ-ONLY boot (unparseable store): say so before anything else renders.
  try { if (DB.loadFailed && DB.loadFailed()) setTimeout(showUnreadableDialog, 400); } catch (_) {}
  // A photo moved out of the blob during storage.js's own evaluation can hit the
  // quota before this file's 'vault:save-failed' listener exists; storage.js
  // keeps the fact, and it is re-raised here into that same listener.
  try { if (DB.bootSaveFailed && DB.bootSaveFailed()) setTimeout(() => window.dispatchEvent(new CustomEvent('vault:save-failed', { detail: { quota: true } })), 600); } catch (_) {}
  // Kick off the (large) Supabase SDK download in parallel with the first paint,
  // before anything awaits it — so the login gate / session check isn't blocked
  // on a cold download. Fire-and-forget; bootCloud awaits the same promise.
  try { if (window.Cloud && Cloud.ensureSdk && Cloud.configured && Cloud.configured()) Cloud.ensureSdk(); } catch (_) {}

  const prefs = DB.prefs.get();
  applyTheme(prefs.theme || 'dark');
  applyLang(prefs.lang || 'en');
  navigate('home', {}, { fromPop: true }); // root entry — don't grow history
  // The splash waits for this before it opens the door. It is set AFTER the
  // first render precisely because that is what it certifies: there is a real
  // screen behind the door now. The clock opens anyway after its cap, so a
  // boot that never reaches this line costs a delay, never a lock-out.
  window.__vltReady = 1;
  // The moment the app declares itself usable, on the door's own clock.
  try { if (window.__vltT && !window.__vltT.ready) window.__vltT.ready = performance.now() - window.__vltT.t0; } catch (_) {}
  setupKeyboardHandling(); // hide the nav + keep the focused field above the keyboard
  setupEmber();            // the void's reaction to the hand (no-op under reduced motion)
  setupBarAutoHide();      // the top bar leaves on the way down, returns at the top

  // First-run welcome — brand-new installs only. Existing users (any real
  // history) are silently marked onboarded so an update never re-shows it.
  if (!DB.prefs.onboarded()) {
    const st = DB.getAll();
    const hasHistory = (st.sessions && st.sessions.length)
      || (st.cardio && st.cardio.length)
      || (st.foodLogs && Object.keys(st.foodLogs).length)
      || (st.bodyweight && st.bodyweight.length)
      || DB.nutrition.hasTargets();
    if (hasHistory) DB.prefs.setOnboarded();
    else { try { showOnboarding(); } catch (_) {} }
  }

  bootCloud();
  bootCatalog(); // best-effort admin-content pull; works logged-out too

  // Reminders. sync() re-arms the OS alarms (native only, no-op on web);
  // catchUp() surfaces anything that came due earlier today and was not done —
  // which is the ONLY delivery available on web and on any shell built before
  // the notifications plugin landed. Deferred so neither blocks first paint.
  //
  // armNotifications() is here because it was in NEITHER boot path. Its only two
  // callers were the permission sheet's Allow button and the notifications
  // page's redraw, so a normal session armed exactly zero in-app timers: the bar
  // could not appear, and on the web — where there is no OS alarm — that meant
  // reminders simply did not exist. It also runs the v208 migration, which was
  // similarly stranded behind sync()'s native-only bail.
  // Gated on the load event, not a timer: notify.js is two scripts after this
  // one, and a 1.5 s timer armed while app.js was still being evaluated raced
  // its arrival — the callback found no window.Notify and silently armed nothing.
  afterScripts(() => {
    // The weekly review, once a week, on the first open after the week ends.
    // AFTER the scripts, so it can never race the splash or the boot render -
    // a sheet opened behind a closed door is a sheet nobody sees, and the
    // stamp would be spent on it. It is a no-op every other day of the week.
    try { openWeeklyReview(); } catch (_) {}
    try { armNotifications(); } catch (_) {}
    // reconcile() before sync(), and chained rather than merely ordered: sync()
    // rewrites the armed manifest that reconcile() reads to work out what fired
    // while the app was closed.
    try {
      if (window.Notify) {
        Promise.resolve(Notify.foreground()).catch(() => {});   // reconcile → sync → catchUp, owned by notify.js
      }
    } catch (_) {}
  });

  // When the app is re-foregrounded (common on the APK — Android keeps it warm),
  // refresh without a full restart: pull admin content again (so a freshly
  // activated announcement appears) and re-check for a newer web build (shows a
  // tap-to-update banner). Both are best-effort and no-op when nothing changed.
  // Views that derive their date from "now" at RENDER time. If the app sits open
  // across midnight (the common case: left open overnight, opened at the gym next
  // morning) they keep showing — and logging to — YESTERDAY until something forces
  // a re-render. Views with a user-CHOSEN date (session-day, session-run) are
  // deliberately excluded: their date is an explicit choice, not "today".
  // `supplements` and `notifications` belong here too, and their absence was a
  // real bug rather than an omission of tidiness: renderSupplements derives
  // `todayIso` from todayISO() at RENDER time and every tick writes to that
  // captured date, so a phone left open overnight recorded the morning's doses
  // against YESTERDAY. The notifications page reads today's log and today's
  // remaining schedule the same way. So does «اقتراحات اليوم» (v422): the
  // calories left, the «الآن» chip and the open list's ranking are read from
  // todayISO() and the clock at RENDER time — a page left open overnight kept
  // yesterday's «300 left» and «الآن» on dinner into the morning (on Food, in
  // v421, the card was redrawn with Food).
  // One place that acts on a background sync result, so foreground and reconnect
  // can never disagree about what "pulled" or "conflict" means. Quiet by design:
  // no toast on success — this fires whenever the app is opened, and "Synced"
  // every time is noise. Only a conflict, which needs an answer, speaks up.
  async function syncResume() {
    if (!window.Cloud || !Cloud.resume) return;
    let r; try { r = await Cloud.resume(); } catch (_) { return; }
    if (r === 'pulled') refreshAfterSync();
    else if (r === 'conflict') showConflictDialog();
    else if (r === 'duplicate' || r === 'held') showDuplicateAccountDialog(r);
    else settleSkipsAfter(r);   // seam (b): 'synced' is the fast path's «nothing moved»
    // «No link» holds for one foreground: a link made in Claude since the app was
    // last in front is found at this resume. A throttled or busy resume is the
    // same foreground and forgets nothing (a burst still costs one request).
    if (r === 'synced' || r === 'pushed' || r === 'pulled') inboxUnlinked = null;
    drainInboxAfter(r);         // the Claude connector's inbox: only an answer that leaves this blob current
  }
  // "Sync resumes when you reconnect" — app.js has promised this to the user in
  // both languages since the offline grace path was written, and NOTHING
  // implemented it: there was no online listener anywhere in the repo. Now there
  // is, so the sentence is true.
  window.addEventListener('online', () => { try { syncResume(); } catch (_) {} });

  const DATE_DERIVED_VIEWS = ['home', 'food', 'foodlog', 'suggestions', 'sleeplog', 'cardiolog', 'supplements', 'notifications'];
  let __lastActiveDay = todayISO();

  // GOING AWAY is the other half of the guided-run auto-save. Android can kill a
  // backgrounded WebView without ever firing blur on the focused field, so the
  // last number typed would die with it. Blurring on the way OUT runs the same
  // commit handler while the page is still alive. This must sit before the
  // visible-only guard below, because it fires precisely when NOT visible.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') return;
    try {
      const ae = document.activeElement;
      if (ae && typeof ae.blur === 'function' && ae.closest?.('.run-set-row')) ae.blur();
    } catch (_) {}
  });

  // COMING BACK TO THE APP IS A SYNC POINT. It was not one: Cloud.bootSync() ran
  // exactly once per COLD start, and this is a live-URL Capacitor shell, so a
  // phone that is merely backgrounded never resynced at all. Everything logged
  // since the last cold start sat on the device — which is the "saving does not
  // reach the cloud" half of the report — and a conflict could not be discovered
  // either, because discovering one requires a pull.
  //
  // Cloud.resume() is throttled (20s) and returns early when offline, so this is
  // safe to hang off an event that fires on every glance at the phone.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    try { syncResume(); } catch (_) {}
    try { bootCatalog(); } catch (_) {}
    // Re-check on foreground: a reminder may have come due while the app slept.
    //
    // sync() as well as catchUp(), and not only for tidiness. When the plugin
    // re-arms a DAILY repeat after it fires, it uses a plain non-wakeup alarm
    // (TimedNotificationPublisher: `set(AlarmManager.RTC, …)` — RTC, not
    // RTC_WAKEUP, and allowWhileIdle dropped), which Doze can defer a long way.
    // Only the INITIAL arming goes through the wakeup-capable path. Re-syncing
    // on every foreground keeps every reminder on that first-fire path, so the
    // degraded repeat is rarely the one that has to deliver.
    //
    // It is also what keeps the dated alarms alive: they are one-shots across a
    // 7-day horizon, so every foreground pushes the horizon back out and re-bakes
    // TODAY's text against the user's current numbers.
    //
    // reconcile() runs FIRST, and must: sync() rewrites the armed manifest, and
    // reconcile reads that manifest to work out which alarms fired while the app
    // was dead. Reversed, every one of those deliveries is lost from the log.
    try { armNotifications(); } catch (_) {}
    try {
      if (window.Notify) {
        Promise.resolve(Notify.foreground()).catch(() => {});   // reconcile → sync → catchUp, owned by notify.js
      }
    } catch (_) {}
    try { if (window.VaultUpdate && VaultUpdate.checkWeb) VaultUpdate.checkWeb(); } catch (_) {}
    // Re-resolve the calendar day on every foreground.
    try {
      const now = todayISO();
      if (now !== __lastActiveDay) {
        __lastActiveDay = now;
        if (DATE_DERIVED_VIEWS.indexOf(currentView) !== -1) renderView(currentView);
      }
    } catch (_) {}
  });
})();
