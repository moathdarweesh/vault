// The sheets and dialogs — every top-level `open*` in the view scripts
// (js/ui.js, js/body.js, js/food.js, js/app.js) plus the five dialogs, and the
// arguments each one needs to open over the seeded fixture.
//
// ⚠️ A SHEET THAT IS NOT IN THIS LIST IS OUTSIDE THE NET. The matrix (stage 2)
// navigates VIEWS; most of what the food domain does lives in sheets, and a
// moved sheet that broke would have passed it. Contract 36 compares this file
// against the `function open*(` declarations in every view script: a new opener
// either joins the net here or is named in SKIP with a reason, or the commit
// fails.
//
// Arguments are TOKENS resolved inside the page at capture time:
//   '$today' '$exerciseId' … — a field of the seeded fixture (scripts/fp/fixture.js)
//   '$noop'                  — () => {}
//   '$tmpl'                  — WORKOUT_TEMPLATES[0]
//   '$lightbox'              — an inline SVG data: URL
//   { v: … }                 — a literal
// `host` is the view the sheet is opened from (some read the current view).
// `pre` is JS evaluated in the page just before the opener, with `fixture` in
// scope — for a sheet that answers only under a condition, which must be made
// true or the net captures an absence and calls it a failure.
'use strict';

// Two community recipes as Cloud.pullSharedRecipes hands them to the
// suggestions sheets («اقتراحات», v419) — one Arabic, one English, the list's
// columns only (the ingredients are read on a tap: see shared-recipe's `pre`).
// Declared up here because ENTRIES reads it; the entries themselves join at
// the END of the list.
const SHR_ROWS = [
  { id: 'shr-fx-1', lang: 'ar', name: 'شوربة عدس', servings: 4, meals: ['lunch', 'dinner'], kcal: 309, protein: 19.3, carbs: 47.5, fat: 4.3, created_at: '2026-10-01T09:00:00.000Z' },
  { id: 'shr-fx-2', lang: 'en', name: 'Chicken rice bowl', servings: 2, meals: ['lunch'], kcal: 540, protein: 48, carbs: 62, fat: 9.5, created_at: '2026-09-30T12:00:00.000Z' },
];

const ENTRIES = [
  // Six sheets are NOT #modal-root sheets: they append their own overlay to .app
  // (the sheet-overlay family) or to body (the lightbox), so each names its root
  // and is closed by removing it — there is no closeModal() path for them.
  { id: 'notif-perm', name: 'openNotifPermSheet', args: [], host: 'notifications', root: '#notif-perm-overlay', closeBy: 'remove' },
  { id: 'time-entry-supps', name: 'openTimeEntryModal', args: [{ v: { kind: 'supps' } }, '$noop'], host: 'notifications' },
  { id: 'time-entry-food', name: 'openTimeEntryModal', args: [{ v: { kind: 'food' } }, '$noop'], host: 'notifications' },
  { id: 'lightbox', name: 'openImageLightbox', args: ['$lightbox', { v: 'photo' }], host: 'exercises', root: '.img-lightbox', closeBy: 'remove' },
  { id: 'weight', name: 'openWeightSheet', args: [], host: 'home' },
  // openWeeklyReview() answers ONLY when a review is due, so listed plain it
  // captured nothing and the run reported a failure on every pass. `pre` makes
  // the condition true: a session inside LAST week, and the seen-stamp cleared.
  { id: 'weekly-review', name: 'openWeeklyReview', args: [], host: 'home',
    pre: "var r = weekRanges(); var d = isoOf(r.lastStart); " +
         "DB.sessions.add({ exerciseId: fixture.exerciseId, date: d, sets: [{ reps: 8, weight: 60 }] }); " +
         "DB.prefs.setReviewSeen(null);" },
  { id: 'repeat-yesterday', name: 'openRepeatYesterday', args: ['$today', '$noop'], host: 'food' },
  { id: 'reorder', name: 'openReorderSheet', args: [{ v: 0 }, '$noop'], host: 'planner', root: '#reorder-sheet-overlay', closeBy: 'remove' },
  { id: 'add-exercise-chooser', name: 'openAddExerciseChooser', args: [{ v: 0 }, '$noop'], host: 'planner' },
  { id: 'new-exercise', name: 'openNewExerciseModal', args: [{ v: null }], host: 'exercises' },
  { id: 'edit-exercise', name: 'openNewExerciseModal', args: ['$exerciseId'], host: 'exercises' },
  { id: 'session-new', name: 'openSessionModal', args: ['$exerciseId'], host: 'exercise-detail' },
  { id: 'session-edit', name: 'openSessionModal', args: ['$exerciseId', '$sessionId'], host: 'exercise-detail' },
  { id: 'cardio-new', name: 'openCardioModal', args: [], host: 'cardio' },
  { id: 'cardio-edit', name: 'openCardioModal', args: ['$cardioId'], host: 'cardio' },
  { id: 'cardio-schedule-new', name: 'openCardioScheduleModal', args: [], host: 'workouts' },
  { id: 'cardio-schedule-edit', name: 'openCardioScheduleModal', args: ['$cardioPlanId'], host: 'workouts' },
  { id: 'cardio-type-new', name: 'openNewCardioTypeModal', args: ['$noop'], host: 'cardio' },
  { id: 'add-sheet', name: 'openAddSheet', args: ['$today', '$noop'], host: 'food', root: '#add-sheet-overlay', closeBy: 'remove' },
  { id: 'rest', name: 'openRestSheet', args: [], host: 'home', root: '#rest-sheet-overlay', closeBy: 'remove' },
  { id: 'train-anyway', name: 'openTrainAnywaySheet', args: [], host: 'home', root: '#rest-sheet-overlay', closeBy: 'remove' },
  { id: 'calculator', name: 'openCalculatorModal', args: ['$noop'], host: 'food' },
  { id: 'manual-food', name: 'openManualFoodEntry', args: ['$today', '$noop'], host: 'food' },
  { id: 'recipe-new', name: 'openRecipeEditor', args: ['$today', { v: null }, '$noop'], host: 'food' },
  { id: 'recipe-edit', name: 'openRecipeEditor', args: ['$today', '$recipe', '$noop'], host: 'food' },
  { id: 'recipe-view', name: 'openRecipeView', args: ['$today', '$recipe', '$noop'], host: 'food' },
  { id: 'saved-foods', name: 'openSavedFoodPicker', args: ['$today', '$noop', { v: 'foods' }], host: 'food' },
  { id: 'saved-recipes', name: 'openSavedFoodPicker', args: ['$today', '$noop', { v: 'recipes' }], host: 'food' },
  { id: 'saved-bundles', name: 'openSavedFoodPicker', args: ['$today', '$noop', { v: 'bundles' }], host: 'food' },
  { id: 'food-new', name: 'openFoodModal', args: [], host: 'food' },
  { id: 'food-edit', name: 'openFoodModal', args: ['$foodId'], host: 'food' },
  { id: 'food-library', name: 'openFoodLibraryModal', args: [], host: 'food' },
  { id: 'sleep-new', name: 'openSleepModal', args: [], host: 'sleep' },
  { id: 'sleep-edit', name: 'openSleepModal', args: ['$sleepId'], host: 'sleep' },
  { id: 'recent-changes', name: 'openRecentChanges', args: [], host: 'settings' },
  { id: 'search', name: 'openUnifiedSearch', args: [], host: 'home' },
  { id: 'search-day', name: 'openSearchDay', args: ['$today'], host: 'home' },
  { id: 'meal-new', name: 'openMealEditor', args: [], host: 'food' },
  { id: 'meal-edit', name: 'openMealEditor', args: ['$bundle'], host: 'food' },
  { id: 'meal-portion', name: 'openMealPortion', args: ['$bundle', '$today', '$noop'], host: 'food' },
  { id: 'shopping', name: 'openShoppingList', args: [], host: 'food' },
  { id: 'previous-programs', name: 'openPreviousPrograms', args: [], host: 'workouts' },
  { id: 'plan-image-import', name: 'openPlanImageImport', args: [], host: 'planner' },
  { id: 'plan-targets', name: 'openPlanTargetsEditor', args: [{ v: 0 }], host: 'workouts' },
  { id: 'templates', name: 'openTemplatesModal', args: [], host: 'planner' },
  { id: 'schedule', name: 'openScheduleModal', args: ['$tmpl'], host: 'planner' },
  { id: 'slot-editor', name: 'openSlotEditorModal', args: [{ v: 0 }, '$noop'], host: 'planner' },
  { id: 'reminders', name: 'openRemindersModal', args: [], host: 'settings' },
  { id: 'supplement-new', name: 'openSupplementModal', args: [], host: 'supplements' },
  { id: 'supplement-edit', name: 'openSupplementModal', args: ['$supplementId'], host: 'supplements' },
  // the dialogs
  { id: 'confirm', name: 'confirmDialog', args: [{ v: { title: 'Delete this?', text: 'It cannot be undone.' } }], host: 'settings', confirm: true },
  { id: 'unreadable', name: 'showUnreadableDialog', args: [], host: 'settings' },
  { id: 'conflict', name: 'showConflictDialog', args: [], host: 'settings' },
  { id: 'change-password', name: 'showChangePassword', args: [{ v: false }], host: 'settings' },
  { id: 'change-password-recovery', name: 'showChangePassword', args: [{ v: true }], host: 'settings' },
  { id: 'feedback', name: 'showFeedback', args: [], host: 'settings' },
  // A NEW SHEET JOINS AT THE END. openModal names every sheet's title with a
  // page-wide counter (vlt-modal-title-N), so an entry inserted mid-list
  // renumbers the title of every sheet after it, and the next diff reports 48
  // cells that did not change.
  // «استخراج وصفة» (openRecipeImport): the source sheet — four tiles, two hidden
  // pickers, the privacy line; its confirm and processing stages share the closure.
  { id: 'recipe-import', name: 'openRecipeImport', args: ['$today', '$noop'], host: 'food' },
  // The goal sheet (v410): one opener, two goals — the weekly cardio minutes
  // and the sleep hours — reached from each hero's goal button and Settings.
  { id: 'goal-cardio', name: 'openGoalModal', args: [{ v: 'cardio' }], host: 'cardio' },
  { id: 'goal-sleep', name: 'openGoalModal', args: [{ v: 'sleep' }], host: 'sleep' },
  // More than one dish in one source (v411, openRecipeChooser): two drafts as
  // the import builds them — a card each, and «احفظ الكل».
  { id: 'recipe-choose', name: 'openRecipeChooser', args: ['$today', { v: [
    { name: 'سلطة سيزر', servings: 1, note: '', items: [
      { name: 'خس', qty: 'خسة', calories: 52, protein: 4, carbs: 9, fat: 0, _src: 'ai', _auto: 'done' },
      { name: 'جبن بارميزان', qty: '٥٠ غ', calories: 216, protein: 19, carbs: 2, fat: 14, _src: 'ai', _auto: 'done' }] },
    { name: 'شوربة عدس', servings: 4, note: '', items: [
      { name: 'عدس أحمر', qty: '٣٠٠ غ', calories: 1070, protein: 76, carbs: 180, fat: 3, _src: 'ai', _auto: 'done' },
      { name: 'بصل', qty: 'بصلة', calories: 44, protein: 1, carbs: 10, fat: 0, _src: 'ai', _auto: 'done' },
      { name: 'زيت', qty: 'ملعقة', calories: 120, protein: 0, carbs: 0, fat: 14, _src: 'ai', _auto: 'done' }] }] }, '$noop'], host: 'food' },
  // «اقتراحات» (v419): a community recipe's sheet — its ingredients answered
  // by `pre` (the harness stub's getSharedRecipeItems answers null, which would
  // capture the failure line instead) — the share sheet over the fixture's own
  // recipe, and the report sheet. («show more» left with v422: the whole list
  // is the «suggestions» page now, in the views lane — scripts/fp/views.js.)
  { id: 'shared-recipe', name: 'openSharedRecipe', args: [{ v: SHR_ROWS[0] }, '$today', '$noop'], host: 'food',
    pre: "Cloud.getSharedRecipeItems = async function () { return [" +
         "{ name: 'عدس أحمر', qty: '٣٠٠ غ', calories: 1070, protein: 76, carbs: 180, fat: 3 }, " +
         "{ name: 'بصل', qty: 'بصلة', calories: 44, protein: 1, carbs: 10, fat: 0 }, " +
         "{ name: 'زيت زيتون', qty: 'ملعقة', calories: 120, protein: 0, carbs: 0, fat: 14 }]; };" },
  { id: 'share-recipe', name: 'openShareRecipe', args: ['$recipe', '$noop'], host: 'food' },
  { id: 'shared-report', name: 'openSharedReport', args: [{ v: SHR_ROWS[0] }, '$noop'], host: 'food' },
  // «الأقراص» (v427, openPlateCalc): the plate calculator the guided run's
  // quick-adjust bar opens — 60 kg over the default 20 kg bar, one 20 a side.
  // Its host is the guided screen in its fallback state (fp/views.js); the
  // sheet reads nothing from it.
  { id: 'plate-calc', name: 'openPlateCalc', args: [60, 'kg'], host: 'session-run' },
  // «ماذا آكل الآن؟» (v436, openWhatToEat): the one meal of the hour, fitted to
  // what is left of the day — the fixture's own target and clock decide which.
  { id: 'what-to-eat', name: 'openWhatToEat', args: ['$noop'], host: 'food' },
  // «ربط Claude» (openConnectorSheet, MCP-DESIGN.md §5): the owner's sheet in its two
  // states, the status answered by `pre` (the harness stubs answer the inert
  // «not available, nothing linked», which opens no sheet). The net sees the
  // sheet, never the Settings row (owner-only, held by scripts/test-connector-ui.js),
  // and never the shown-once key stage, which only a tap reaches (same suite).
  { id: 'connector-off', name: 'openConnectorSheet', args: [], host: 'settings',
    pre: "Cloud.connectorStatus = async function () { return { ok: true, available: true, pending: 0, links: { " +
         "full: { linked: false, created_at: null, used_at: null }, suggest: { linked: false, created_at: null, used_at: null } } }; };" },
  { id: 'connector-on', name: 'openConnectorSheet', args: [], host: 'settings',
    pre: "Cloud.connectorStatus = async function () { return { ok: true, available: true, pending: 2, links: { " +
         "full: { linked: true, created_at: '2026-08-20T09:00:00.000Z', used_at: '2026-08-31T18:30:00.000Z' }, " +
         "suggest: { linked: true, created_at: '2026-08-25T09:00:00.000Z', used_at: null } } }; };" },
];

/* Named, with the reason, so contract 36 can tell "left out on purpose" from
   "forgotten". Each one is a real gap in the net, stated rather than hidden. */
const SKIP = {
  openModal: 'the primitive every entry above goes through, not a sheet of its own (js/ui.js)',
  openBarcodeScanner: 'needs a camera (getUserMedia) — a device-only surface; the fence would block the stream anyway',
  openVoiceCapture: 'needs a microphone — device-only',
  openCoach: 'DORMANT by owner decision (v219): nothing calls it, so nothing can regress by moving it',
  openPreviousProgramPreview: 'takes an internal preview object built by openPreviousPrograms from cloud history the stub returns empty',
};

module.exports = { ENTRIES, SKIP };
