# THE VAULT — Release notes

One section per release since v309, newest first, moved verbatim from `CLAUDE.md` in v401 (batch 6 of the 2026-09-25 review; `docs/REVIEW-2026-09-25.md`). `CLAUDE.md` is the guide and the authority for how the app works now. A section here records what one release changed and why, in the words written at the time, so a later section — or the guide — can supersede what an earlier one says.

## v448 — the Claude connector: Claude reads the account, and records through the app (2026-12-30)

**Why.** The owner: «بدي اعمل ام سي بي للتطبيق هاد», and then that Claude be the main operator
of his apps. A connector that only reads is half of that; one that writes the blob from a
server breaks the app's first law (the phone is the source of truth, the cloud a copy). So
Claude's records are operations the app itself applies.

**What shipped.**
- A second Worker, `backend/mcp/` (`fitness-mcp`): a remote MCP server at `/mcp`, POST only,
  bearer key, no secret of its own. Ten tools: seven reads (status, a day, a week, the plan,
  the exercises, one exercise's history, the log status) and three records (food, water,
  weight). Deployed 2026-12-30, before this release was pushed (the version id is in `backend/README.md`).
- Migration `36_mcp-connector-v32.sql` (applied 2026-12-30, through the claude.ai Supabase connector, the database fetching the pushed file by commit and sha256): `mcp_connectors` and
  `mcp_inbox` with RLS on and no policy, three anon functions that answer `{"error": code}`
  and open with `mcp_auth`, four functions for the signed-in app, `delete_own_account()`
  extended. 300 calls an hour and 20 MB of reads a day per link; 40 records in 24 hours and 50
  waiting at most.
- The app: Settings «ربط Claude» (two links: conversations, and read-only for scheduled
  runs; the key is made on the phone and shown once), the inbox drain after a sync, one notice
  with Undo, the privacy page's paragraph.
- Contract 86, and four suites (`test-mcp.js`, `test-inbox.js`, `test-inbox-drain-ui.js`,
  `test-connector-ui.js`).

**How it was proved.** Two design reviews before a line was written and two code reviews after;
the second read the drain for an operation applied twice or lost and found no way. The contract
was attacked by a separate agent (83 attempts): 24 of its 36 misses were closed, the 12 left
are named in the contract. 232 in-memory plants run against it; the migration was dry-run three
times on the live project inside a transaction that was rolled back, fetched by the database
itself by commit and sha256.

**Defaults taken, his to change.** A record only adds. A new conversations key discards the
records still waiting. The link survives a sign-out. Invisible and control characters are
refused in every text. A weigh-in for a day that already has one is not recorded.

**Not done here.** A phone was not in the loop: the first real call from Claude is the
owner's (make a key in Settings, add the connector in Claude). The limits accepted are §9 of
`backend/docs/MCP-DESIGN.md`.

## v447 + APK 26 / 3.5 — the buzz the Vibration switch promised, under that switch, and the fonts' licences (2026-12-06)

**Why now.** Two native changes were waiting for a build. v417 declared
`android.permission.VIBRATE` (contract 76): the app buzzes on a set's ✓ in the guided run, on
a new record saved from the day card or the session sheet, and at the end of a rest, and
Settings has offered a Vibration switch since v378, but inside the WebView of build 25 and
earlier `navigator.vibrate` needs a permission the manifest never declared, so the phone stayed
still. The section below added the fonts' licences as an Android asset. The owner, asked
whether to build it: «سوي قرارات انت، لا تسألني» (make the decisions yourself, don't ask me);
so it was built and published the same evening.

**Read back from the binary** (`aapt2 dump badging` / `xmltree`, `apksigner verify`,
`unzip`, `zipalign -c`), not from the source: `com.moath.thevault` versionCode 26, versionName
3.5, target SDK 36, min SDK 26; the permission list is build 25's plus
`android.permission.VIBRATE`; signed with APK Signature Scheme v2 alone, as build 25, by the same
certificate as builds 24 and 25 (SHA-256 `e9472323…c010b4`, the owner's debug keystore read
with `keytool` first), so it installs over the current app; not debuggable; `allowBackup=false`;
the launcher foreground still opens `M2.7,9h0.6a1.2,1.2` (the barbell). Its file list is build
25's plus the four `assets/licenses/` files, each byte for byte the repo's; `classes.dex`,
`classes2.dex`, `resources.arsc`, the native bridge, the plugin list and the five fonts are the
same bytes as in build 25 (no Capacitor or Gradle dependency moved); the only other entries that
differ are the manifest and the bundled web copy (`assets/public`, v413 → v446), which the shell
never serves (`server.url` is the live site). 6,928,605 bytes, SHA-256 `976e64d4…36fa7357`
(`download/THE-VAULT.apk.sha256`, `version.json` → `apk`, contracts 11 and 11b).

**What the review found, and v447.** An independent review (a binary lens and a notes-and-docs
lens, each finding checked by a skeptic) found the binary clean and two things in what the
release said. (1) The end of a rest called `navigator.vibrate([200, 100, 200])` itself, outside
`buzz()`, so with Vibration OFF the phone still buzzed after every rest: in build 25 nobody felt
it, in build 26 everyone would have. Seen in real Chrome before the fix (switch off → `[[200,
100,200]]`). The switch is one promise, so the rest's end now goes through `buzz('rest')`,
with its own longer pattern as before (T3.4: it has to reach a phone lying face down); the rest
beep still sounds with the switch off, and a locked phone's rest notification follows the
system's own notification settings, as every notification. Contract 76 now also holds every
`navigator.vibrate` call to `buzz()`, `buzz()` to asking `DB.prefs.haptics()` first, and the
rest's end to `buzz('rest')`: 8 in-memory plants, 7 refused by the clause written for them
(the old rest line back, the switch check removed or moved after the call, the rest's buzz
removed, another file vibrating, `buzz` renamed, VIBRATE dropped) and a comment naming the call
in another file left green; the repo's bytes unchanged. (2) The first notes promised a buzz «on
a new record», which the guided run does not give (its record is shown on the summary, with no
buzz); the notes now name what holds on every path: a finished set and the end of a rest, and
where to turn it off. A web release (v447), because the fix is in `js/app.js`; the APK is
unchanged by it (the shell loads the live site).

**Seen working.** No phone or emulator is reachable from this machine (an ARM64 PC without a
system image), so the native half is what the binary declares. The page half ran in real
Chrome on the suites' harness with `navigator.vibrate` recorded, after the fix: Vibration on,
the ✓ on a guided-run set vibrated once, 12 ms, and the end of a 15 s rest 200-100-200; off,
neither vibrated; no page error.

**What a user sees.** The in-app banner (`js/update.js`) offers build 26 to every phone on 25
or older at its next open, with the gist: the phone vibrates when a set is finished and when a
rest ends, where to turn it off, and that the app carries its fonts' licences.

**The gate.** `npm run verify`: 85 contracts (76 with its new clauses), lint clean, 38 suites passed and none failed (278 s pooled); the APK-only draft before the fix passed the same gate (280 s).

## 2026-12-06 — every font the repo carries travels with its licence (an Android asset and a contract: no web release)

**What was missing.** The review of the harness's six faces (the next section) found that the
five fonts the APK bundles for the home-screen widgets (`android/app/src/main/res/font/`:
IBM Plex Sans Arabic 400 and 600, JetBrains Mono 500 and 700, Archivo ExtraBold) carried
their copyright notice inside each file but no licence text anywhere, in the repo (public)
or in the APK. All five are under the SIL Open Font License 1.1, whose §2 asks every copy to
carry the notice and the licence. The owner asked for the follow-up the same day.

**What now travels with them.** `android/app/src/main/assets/licenses/`, packaged into the
APK as it is (`res/font` takes font files only, and `assets/` is tracked apart from the
web copy `cap sync` writes): `OFL-IBMPlexSansArabic.txt` (Google Fonts' file for the family,
the same as `scripts/fp/faces/OFL.txt`, with IBM's Reserved Font Name «Plex»),
`OFL-JetBrainsMono.txt` and `OFL-Archivo.txt` (each opening with the notice the font itself
declares in its name table, nameID 0, word for word, then the OFL 1.1 text), and `README.txt`,
which maps each renamed file (`vault_sans.ttf` …) to its family, version and licence. Nothing
was downloaded: the OFL 1.1 text is the same in every copy (the two new files' text was
compared with IBM's line for line), and the two new notices came from their fonts. The
Plex licence keeps IBM's own notice (2017, with the Reserved Font Name), which is not the
one the Plex files declare («Copyright 2019 IBM Corp. All rights reserved.»): the index says
so, and the contract holds the holder's NAME on both sides, not one notice to the letter.

**Contract 85.** Every font file git carries (the index, so a staged file counts at the
pre-commit hook), and any font file lying in the two font folders, is listed with its
licence and its holder; the font's own nameID 0 names that holder; each licence opens with the
holder's notice and continues with the WHOLE OFL 1.1, held by one hash of the text from its
first sentence to its end (line endings aside); the index names each APK font with its
licence; and if git cannot list the fonts the contract says so rather than passing.

**Seen to fail first.** 10 plants in memory, the repo's bytes hashed before and after: the
Archivo licence cut (its TERMINATION clause), one word of the licence changed, the JetBrains
Mono notice replaced, the display font held to another foundry, a font with no licence line,
a licence listed for a font the repo no longer carries, a licence file missing, the index
losing a font, git unable to list the fonts: each refused by the clause written for it; and
a licence checked out with CRLF line endings, which must stay green and does.

**What it does not do.** The APK published today (build 25, `download/THE-VAULT.apk`) was
built before the licences; the next build carries them (building and publishing it is the
owner's call). No web file changed: the site stays at 446.

**The gate.** `npm run verify`: 85 contracts, lint clean, 38 suites passed and none failed
(278 s pooled). An independent review (two lenses, each finding checked by a skeptic) then
held three findings, all wording: the index and the guide said every licence opens with the
notice its font declares, which is false for Plex (above), and this line was a placeholder.
Corrected; the contracts and the ten plants were run again after it.

## 2026-12-06 — Plex Medium and Bold in their own files: every weight the app asks for is drawn true (a test-harness change: no release, no shipped file)

**The owner's word.** On 2026-11-22 the suites began to draw the app in its own faces, from the
four TTFs the repo carries for the Android widgets; Plex Medium and Bold were not among them, and
adding them was a download, his call. Asked again after v446 («أنزّلهما؟»), he answered «كمل لا
ترجعلي».

**The files.** `scripts/fp/faces/IBMPlexSansArabic-Medium.ttf` (224,816 bytes) and
`IBMPlexSansArabic-Bold.ttf` (229,352 bytes), with the family's licence, `OFL.txt` (IBM Corp.,
SIL Open Font License 1.1), from the font host the app itself uses: Google Fonts' «v15» TTFs
(`fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700`, a plain agent).
The same request returns the two Android files byte for byte (SHA-256 equal), so the four Plex
files are one build, Version 1.101. Before either file touched the repo, its name table was
read (the family, the weight class 500 and 700, the version; font tables only: outlines, metrics, layout, hinting).
They are for the tests: `scripts/build-www.js` copies none of `scripts/` into the APK.

**What is exact now.** Each Plex weight the font link asks for (400, 500, 600, 700) is drawn in
its own file. Against the faces a browser loads from the host, the two hosts admitted, at the
SAME weight: 25 strings in both scripts (the 19 of 2026-11-22 and six of the app's newest
words), every one equal to 0.000 px at every weight; the mono 0.6 em a figure at 400, 500 and
700 in both. Until this day a 500 line was drawn in the 400 file and a 700 line in the 600
file, up to 4.2 % and 2.7 % narrow.

**What went with the gap.** `FACE_GAP` and `window.__fpGap(el)` (the allowance a width check
multiplied by) are gone from the harness and from the two suites that used it
(`test-food-log-ui.js`: the ring's lines and the track heads; `test-cardio-sleep-ui.js`: the
sleep ring); a measured width is compared with its box as it is, and a line count or a
scrollWidth is no longer lenient for Plex text at 500 and 700. The two suites that list the
faces loaded in the page assert them against `BRAND_FACES` itself (six), not a typed copy.
`BRAND_FACES` holds a path per face (two folders), and a face that does not load names its
file in the error.

**Contract 83, rewritten.** Six files, each whole and each the face and weight it is registered
as (a Plex file exactly its own weight: the old «400 500» range is refused; the mono's file
may draw a range), each pinned by SHA-256 (a new build is measured against the host before its
pin moves), nothing pinned that is not registered; the licence beside the two downloaded files
and nothing else in their folder; every weight the font link asks for drawn by a registered
file and every registered weight asked for by the link (both ways: a weight dropped from the
link would be drawn true here and in a neighbour on a phone), the live link and its
`<noscript>` copy one and the same request, every family in the link naming its weights; the
two face lists asserted as the comparison itself (the page's loaded faces `deepEqual` to
`BRAND_FACES`, not the words in a comment, a string or a subset loop); no `__fpGap` or `FACE_GAP` in any script, the
harness under `scripts/fp/` included. Unchanged: the two families and no third, `fence()`
drawing them for every caller but the boot timer, every test page asking for them, no typed
widening factor. `*.ttf` is marked binary in `.gitattributes`.

**Seen to fail first.** 31 plants in memory, the repo's bytes hashed before and after: 22 on
the contract (21 refused, each by the clause written for it; one, the faces' lines reordered,
must stay green and does) and 9 in a browser: the Medium misnamed (the suite stops at its first
goto, naming the file), a missing Bold swallowed in silence (the food log's face list refuses),
a face that never finishes loading (an error after the wait, not a hang), the own-filter page
without its faces, and five of the 2026-11-22 cases made to fail again by a longer string, now
with no allowance (the sleep verdict, a macro name, the muscle hint, a Home label, the recipe
caption at 320 px). The first run of the plants found a hole: the clause against the retired
allowance read only the top of `scripts/`, not the harness in `scripts/fp/`, where the
allowance had lived; it reads both now.

**A review, read-only, from three angles** (the harness and the suites at run time, contract 83
as a check on Windows and on ubuntu, the truth of the docs and the licence), each finding
argued against by a second reader: no blocker; five held. What it changed: the weight
coverage now runs both ways and the live link and its `<noscript>` copy must be one request
(dropping 600 from the link left the contract green while a phone would draw that text in
700); the face-list clause pins the comparison itself (a subset loop passed the old substring
test); two comments that still described four files (`scripts/ux-audit.js`,
`scripts/measure-boot.js`) and the v442 line of the guide; OS litter (a dotfile,
`desktop.ini`, `Thumbs.db`) is not counted as a stranger beside the faces. Four plants were
added for the tightened clauses. One finding is older than this change and left for its own
piece of work: the five OFL fonts under `android/app/src/main/res/font/` (Plex 400 and 600,
the mono, Archivo) carry their copyright inside each file but no licence text anywhere in
the repo or the APK.

**What the true faces changed in the app's own checks: nothing failed.** With every weight
exact, the whole gate passed as it was: no fit case was hiding behind the allowance.

**The gate.** `npm run verify`: 84 contracts, lint clean, 38 suites passed and none failed (281 s pooled), run once more after the review's changes.

**After the push (7fbc8aa).** GitHub's run 47662629165 (Google Chrome 158, Playwright 1.65.2): contracts hold, 38 passed · 0 failed (281.8 s). The six faces load on ubuntu as here.

**What still differs from a phone:** a glyph the brand faces do not carry (an emoji) comes from
the machine's fallback, as on a phone; these are the full fonts, so a glyph the host's subsets
do not serve is drawn here in the brand face; and the browser build. The fingerprint net
refuses to diff a record taken before this day against one taken after (the faces stamp
changed).

## v446 — on the guided run nothing of the app's is raised at the foot

**The owner, in his words:** «لما أكون حاط الوضع الموجه وأنا بتمرن، الإشعارات ما بديها تطلع لي
تحت أبدا، خليها تيجي من فوق. كل الإشعارات: انتهت الجلسة، أي إشي ثاني من إشعارات التطبيق تطلع من
فوق، تطلع نبذة كذا صغيرة من فوق، كأنه إشعار طبيعي، لا تطلع لي إياها تحت.»

**What was at the foot of that screen.** Every toast: the Undo raised by each tick of a set
(ten seconds, above the rest bar and the floor bar, on the thumb's side), the refusals, a
swap's «always», a sync notice. «Session saved», raised just after the run on the screen it
returns to, and the Undo of a field typed as the run is left, raised one task after the blur.
And a banner (an update, an announcement), which lay on the floor bar itself, Prev and Next
under it, until it was answered. The reminder bar was already at the top.

**What changed.**
- A toast raised while the guided run is up comes from the top: the reminder bar's own anchor
  (the safe inset + 8 px), coming DOWN into view, a small pill capped so the run's two header
  corners (the back arrow, the exercise menu) stay in sight. `showToast()` decides the lane once, as the toast is raised (`.from-top`), and
  it is kept through the fade.
- The run's two late words come from the top too (`{ top: true }`), on whatever screen it
  returns to: «session saved», and the Undo of a field typed as the run is left. The next toast
  there is back at the foot: other screens are untouched.
- The top lane is shared with the reminder bar. A toast stands 8 px under a bar that is already
  there, and steps under a bar that arrives while it is up. It is not moved back up when the bar
  leaves: a jump under a thumb about to press Undo is worse than a gap above the toast.
- Undo's tap area grows toward the screen's edge instead of down onto the page.
- A sheet opened on the run keeps no empty room at its foot for a toast that is at the top.
- A banner WAITS while the run is up, and is at its own place the moment the run is left. It
  is not moved to the top: with no clock, two buttons and 70 to 120 px of height it would cover
  the run's two header corners, and the reminder bar whole (it is drawn over everything).
- The rest timer and Prev/Next stay where they are: they are the screen's controls.

**Why `bottom: auto !important`.** Every other rule that places a toast sets `bottom`, and
several are more specific than a class on the toast (a floating rest, Food's «+», an open
sheet). «Session saved» is raised on such screens. A box with `top` and `bottom` both set
stretches between them; a toast from the top has no bottom, whatever a bottom rule says. It is
the one place in the toast's rules where the word is needed, and contract 84 holds it.

**Why the lane is never taken off.** A hidden toast is transparent, not gone. If `hideToast()`
removed the class, a leaving toast would jump the height of the screen while it fades, the
fault for which an older top rule (`#toast { top }`) was removed long ago. The lane is set
when the next toast is raised, with the transition off for that one switch.

**Tests.** `scripts/test-toast-place-ui.js`: the run's case is rewritten and three are added
(16 cases, Arabic/dark and English/light), all by rectangles: at the top with a rest running,
in the upper half, on neither the floor bar nor the rest bar, the back arrow beside it, a
leaving toast waiting above its place in its lane, Undo's tap area above its button, over the
scrim of a sheet that keeps no room for it; under a reminder bar in both orders of arrival;
«session saved» at the top after a real run (a set typed and ticked, Finish, Save), the next
toast at the foot, and the Undo of a field typed as the run is left (driven from the page: a
mouse click blurs the field a task before it navigates, and would never show the defect); the
banner taking no room on the run and back at its own rectangle off it; at 320 px with larger
text the run's longest Undo beside both corners; the slide starting from above when the lane
changes; no top left behind on the next toast at the foot. `scripts/test-run-home-ui.js` asks its one toast for the upper half.
Contract 84 holds the wiring no rectangle shows on the day it is undone.

**Seen to fail first.** 31 plants in memory, the repo's bytes hashed before and after: 15 on
contract 84 (14 refused; one, a rule there that only pads the toast, must stay green and does)
and 16 in a browser, among them v445 as shipped (the two bottom rules back). Each was caught by
the check written for it.

**Seen for real.** The running app in a browser, Arabic/dark at 375 px and English/light at
320 px with larger text: a set ticked (the Undo at the top, under a reminder that was up), a
sheet opened over the run, the run finished and saved, and the next toast on Home. Measured
there too: the pill is one or two lines from 360 px up; the longest English Undo is four lines
(106 px) at 320 px with larger text, the Arabic two (64 px). Not seen: a phone with a notch;
the anchor adds the safe inset as the reminder bar's does.

**A review, read-only, from three angles** (the behaviour on that screen, the checks, the
stylesheet and the person), each finding argued against by a second reader: no blocker, 14
smaller points. What it changed: the run's late Undo (it would have been raised at the foot of
the next screen); the banner, which the first draft moved to the top, where it hid the reminder
bar and the header's corners, and now waits; the cap tied to the 480 px app column; a standing
toast no longer left with a stale top or moved up; four checks that were missing (the lane's
switch, the stale top, the corners at 320 px, the late Undo) and contract 84's bottom-rule
clause, which a selector list over two lines or a logical property escaped.

**The fingerprint net** (`v445a` → `v446b`, views and sheets): 314 of 314 cells identical,
26,706 elements compared, 0 differences. Nothing else moved.

**The gate.** `npm run verify`: 84 contracts, lint clean, 38 suites passed and none failed (301 s pooled).

**After the push (a8c1997).** Live at 446 (the site's `version.json`; the served `js/ui.js`
carries the top lane). GitHub's run 47557641452: 38 passed · 0 failed (296.6 s).

## v445 — a reminder says the gist and nothing else

**The owner, in his words:** «بدي إياك الإشعارات تطورها. في أشياء مو لازم تكون موجودة في
الإشعارات، مثلا الكرياتين مو لازم تكتب لي 2 من 1 أو 1 من 2. في إشعارات التمارين حدثها … حط
الأشياء المهمة، مو لازم تكتب تفاصيل في الإشعار، حط المختصر المفيد تماما.»

**What each reminder said, and says now** (title / body, Arabic; the English mirrors it):

| Reminder | Before | Now |
|---|---|---|
| Workout | «دفع — 6 تمارين» / «آخر مرة: ضغط الصدر 80 كغ × 8.» | «تمرين اليوم: دفع» / «استعدّ له.» |
| Supplement | «كرياتين» / «الجرعة 2 من 2 اليوم.» | «كرياتين» / «حان موعد الجرعة.» |
| Water | «1500 من 2500 مل» / «بقي 1000 مل — نحو 4 أكواب.» | «حان وقت شرب الماء» / «بقي نحو 4 أكواب.» |
| Meal | «الغداء — بقي 850 سعرة» / «ومتبقٍّ 70 غ بروتين.» | «الغداء» / «بقي 850 سعرة اليوم.» |
| Missed workout | «لم تسجّل تمرينًا اليوم» / «كان المخطَّط دفع. لا بأس؛ إن انتهى اليوم بلا جلسة سُجِّل يومًا بلا تمرين.» | «لم تسجّل تمرينًا اليوم» / «المخطَّط: دفع.» |
| Streak | «سلسلة 9 أيام على المحك» / «أي نشاط مسجّل قبل منتصف الليل يكفي.» | unchanged |

**Two of the removed details were wrong as well as long.** The dose counter ran over every
dose of the day, not over the doses of one supplement: a single creatine dose taken after
another supplement read «الجرعة 2 من 2». And the workout reminder quoted the last set of the
newest session, whatever exercise that was, on a day that might train something else.

**Small things that came with it.** A day with no name of its own (the editor saves a blank
name as «Workout») takes the plain title «تمرين اليوم»; the label would name nothing. The
workout body is «استعدّ له.», true half an hour before the usual time (the default) and at a
fixed one alike. Once the calorie target is met no meal reminder is sent at all (`stillDue`,
as before); a remainder that rounds to nothing says «بلغتَ هدف السعرات اليوم.» where it read
«بقي 0 سعرة». A reminder armed for a later day carries no figure of that day: «كوب واحد
الآن.», «حان وقت الوجبة.». The scheduling payloads no longer carry the counters nobody reads.

**Found by the review, and older than this release: the one figure left could be stale.**
Today's alarms are handed to the phone with their words baked in, and only a saved session, a
settings change or the next foreground re-armed them. A water reminder armed in the morning
therefore said «10 cups to go» in the evening although the cups had been logged since, and it
still came after the goal was met. Now a write that moves today's water or calories re-arms
the alarms (`remindFigures` on `vault:save-state`, on the same once-per-burst queue as a saved
session): the figure is the one of the last log, and a goal met withdraws what was left of the
day's reminders.

**The rule in the code.** The spec asked every body for a number from the user's own data;
by the owner's word a reminder is now its subject and at most one fact needed to act on it.
What stays: no praise, no guilt («not logged», never «you missed»), no «tap here», and
nothing stripped: `DB.notif.text` selects a different key rather than leave a hole.

**Left out on purpose, the owner's to call.** The «لا بأس؛ …» half of the missed-workout body
was his own v418 wording for «not binding»; it went with the rest of the detail, and the title
still says «not logged», never «missed». A dose's own amount («5 غ») is not printed.

**Tests.** `scripts/test-notif-events.js` gains the re-arm case (a save that moves neither
figure re-arms nothing; two drinks in a burst re-arm once; a meal re-arms again).
`scripts/test-i18n.js` section F, which held the unit of the weight the workout
reminder quoted, now holds the new rule through the real builder in both languages: the
workout title is the day and nothing else, today and armed ahead; a blank day name takes the
plain title; no figure on a dose; no millilitres; no protein line; the calories left, and the
sentence at the target; the missed-workout body in one sentence. Eighteen plants in
memory, each a piece of the old detail put back (or the re-arm taken out), each refused, the
repo's bytes unchanged. One check of mine was inert until the review: an Arabic unit word
is not found by `\b`, which follows ASCII letters only.

**Seen for real.** The running app in a browser, Arabic/dark and English/light at 375 px: the
nine wordings as the builder returns them, the in-app bar raised with the workout and the
supplement reminders (whole, uncut, on the two lines the bar has), and the notifications page
listing what is coming up in the same words. Not seen: the phone's own shade. It shows the
same two strings, and takes the new ones when the app is next opened (every foreground re-arms
the week ahead); an alarm armed before the update keeps its old words until then.

**A review, read-only, from two angles** (the words in both languages; the builder, its
leftovers and the delivery paths), each finding argued against by a second reader: no blocker. One older defect found and fixed in this release (the stale figure, above), six smaller points acted on (the workout body that was false half an hour early, the water title said whole, two leftover payload counters, an inert Arabic check, the missed body unheld by any test, three stale lines), two refuted.

**The gate.** `npm run verify`: 83 contracts, lint clean, 38 suites passed and none failed (271 s pooled).

**After the push (45ea08a).** Live at 445 (the site's `version.json`, and the served
`js/i18n.js` carries «استعدّ له»). GitHub's run 47553047083: 38 passed · 0 failed (275.5 s).

## v444 — on Food the «+» stands above the floating rest bar

**The item v437 and v443 left open, and the owner's decision.** A rest started in the guided run
follows the user to every tab as a floating bar on the nav + 16 px. That is the «+»'s own anchor
on Food; the bar is wider and painted over it, so the button was covered WHOLE. English at
375 px: the «+» [16,672,84,732] inside the bar [12,660,363,732]. Food could not be added from the
Food tab until the rest ended or was skipped. Asked whether to lift it, the owner answered
«نعم، ارفعه».

**The fix.** While a rest floats, on Food: the «+» takes the bar's anchor, the bar's measured
height and a 12 px gap, the formula the toast takes on every other view. It keeps its size and
its edge, and a real tap on it opens the add sheet. The toast goes one step higher, above the
«+» by the same clearance it takes without a rest. Measured after, 375 px in both languages: the
«+» from 588 to 648 over the bar from 660, an Undo from 523 to 576 over the «+»; at 320 px with
larger text the same gaps (12 and 12.5 px).

**The end of the page moves with them.** The Food page keeps the bar's height and the gap more
at its end while a rest floats, so its last box is clear of the button and of the toast there.

**What it does not do.** The «+» snaps up and back down with the rest; `bottom` is not animated,
as the toast's is not. A rest never starts on Food, so the user arrives to a button already in
its place, and it returns to its own place when the rest ends (the one moment a control moves
under the thumb). Under an open sheet nothing changes: v443's sheet rule is the more specific.

**Tests.** `scripts/test-toast-place-ui.js` gains one case and widens two (13 in all,
Arabic/dark and English/light, 375 px and 320 px with larger text). Written before the fix and
run on v443 as shipped: it failed in both languages on «the «+» [16,672,84,732] is under the
rest bar [12,660,363,732]». Then 29 plants in memory (the file on disk never written, its bytes
hashed before and after), each caught in both languages by every case it names: the 23 of v437
and v443, and six new ones: the «+» not lifted; no toast rule for Food while a rest floats (the
toast lands on the lifted button); the gap under the «+» closed; the bar's measured height not
read; no more room at the page's end; the gap between the toast and the «+» closed. One of the
old plants was nearly dropped as «equivalent now» and was run first instead: taking
`:not(.rest-active)` out of v437's Food rule still breaks the screen, because that rule
outranks the new one and puts the toast on the lifted button. It stays in the list.

**Gate.** `npm run verify`: the 83 contracts hold, ESLint clean, 38 suites passed · 0 failed (wall 273 s, --jobs 3).

**Fingerprint** (`diff v443y v444a`, both captured for this release on the app's own faces; the baseline is the working tree with the three rules removed in memory): sheets 130/130 identical (9,606 elements), views 184/184 identical (17,100 elements). No view or sheet of the net has a rest running, so the net cannot see this change; it shows that nothing else moved.

**Looked at** in real pictures, before and after: Arabic and English at 375 px, Arabic at 320 px
with larger text.

## 2026-11-22 — the suites measure the app in the app's own faces (a test-harness change: no release, no shipped file)

**What was red, and for how long.** On GitHub the «Test suites» step failed on every commit from
v415 (2026-09-27) on, while green on the owner's PC, on text-fit cases whose set changed as
suites were added. On v442's run (87265d6), five suites and seven cases: the sleep ring's
verdict («دون الهدف بـ0:45»: 121.1 px at ×1.12 against a 111.0 px chord); the food log's track
head («بروتين» + «125.5 / 150g»: 136.1 against 136); three on Program (a record's name cut at
its two-line clamp, the muscle hint under its caption, the legend's note out of sight at
375 px); Home's «Training days this week» on four lines at 340 px with larger text; and the
recipe bar's caption off its one line at 320 px with larger text.

**Why, measured.** The fence aborts the two font hosts, so a fenced page drew the app in the
machine's fallback face: Segoe UI here, DejaVu Sans on the runner. Three measurements settled it.
- DejaVu Sans and DejaVu Sans Mono (found on this PC inside a Python package) were served to the
  page in memory in place of the fallback: the five suites then failed HERE with the runner's
  own figures, to the tenth of a pixel. The face was the whole difference.
- The same five suites in the app's own faces (Plex and the mono, from the files the repo
  carries for the Android widgets): all pass.
- And in the faces a browser really loads, the two font hosts admitted for the run (the true
  Plex Medium and Bold among them): the five pass, and `test-next-target-ui.js` and
  `test-what-to-eat-ui.js` with them.
So none of the seven was a defect in the app's own faces; the checks were measuring a face that
is not the app's. Two of them carried a second error on top: a typed «× 1.12», written to guess
the brand's width from a NARROW fallback, which widened the runner's already wide face a second
time (and on this PC the fallback mono was not narrow either: 0.600 em a figure, the brand's own
advance).

**The fix is in the harness.** `scripts/fp/server.js` gains `brandFaces(page)`: it registers
IBM Plex Sans Arabic and JetBrains Mono from `android/app/src/main/res/font/` under the brand's
own names, served by the harness server over loopback (the fence and the app's CSP both admit
it), at the start of every document, and `page.goto` / `page.reload` resolve only once the four
faces have loaded. `fence()` calls it, so every fenced page draws the app in the same faces on
every machine. `test-sync-status-ui.js`, behind its own route filter, calls it before its first
`goto`, and so do the two extra pages `test-convenience-ui.js` opens; `scripts/measure-boot.js`
passes `{ faces: false }` (it times the app's own boot). A face that does not load, or has not
loaded in 15 s, is an error at that `goto`, never a silent fall back. No app file changed, and
no bound moved (the chord, the head's width, the line counts are what they were); what changed
is the multiplier on a measured width: from a typed 1.12 on every line to the allowance below.

**What is exact, and the allowance for what is not.** The repo's Plex 400 and 600 have the same
advances as the faces a browser loads from the host: 0.00 px over 19 strings in both scripts.
Its mono draws a figure at 0.6 em, as the host's 500 and 700 do (digits measured). It carries NO
Plex Medium and NO Plex Bold, so a 500 line is drawn in the 400 file and a 700 line in the 600
file, narrower than the truth by up to 4.2 % and 2.7 % (the same 19 strings). A check that
compares a measured width with a box therefore multiplies by `window.__fpGap(el)` (1.045, 1.03
or 1): the two rings and the food log's track head do, in place of the typed 1.12. A check that
reads a layout result (a line count, a scrollWidth against a clientWidth, one box's edge against
another's) cannot be widened, and is that much lenient for Plex text at those two weights.
**Open, the owner's call:** adding the two missing files (a download, about 230 KB each, the
same licence as the four) would retire the allowance.

**What still differs between machines, and from a phone.** A glyph the brand faces do not carry
(an emoji, Arabic set in the mono's stack) comes from the machine's fallback, as on a phone.
The repo's files are the full fonts: a glyph they carry that the host's subsets do not serve (an
arrow, a check mark) is drawn in the brand face here and in a phone's own face there. And the
browser: most suites launch the machine's own Chrome, so CI now prints its version before the
suites (`.github/workflows/ci.yml`).

**Contract 83** holds what no suite would notice on the machine where it breaks: each of the
four files is whole and is the face and the weight it is registered as, read from the file's own
tables (a Plex file its range's lowest weight); the allowance is not under the measured gaps;
the app's stylesheet, its scripts and its font link ask for the same two families and no third;
`fence()` draws the faces for every caller but the boot timer; every page a test file opens asks
for them (`test-startup.js` and `test-brand-icon.js` excepted by name: neither measures text);
the typed factor stays out, by its name and by its form, and the allowance stays at each site
that compares a width.

**The fingerprint net** stamps each record with the faces it was drawn in and refuses to diff
two records that disagree: a tag taken before this day cannot be compared with one taken after
(tried: `diff v443a faces1` stops at «the two captures disagree on faces»).

**Seen to fail first.** 42 plants in memory, the repo's bytes hashed before and after, each
caught: 28 on contract 83 and 14 in a browser. Among the browser ones, the seven cases that had
been red on CI, each made to fail again in the app's own faces by lengthening its own string or
tightening its own rule, so the checks are alive under the new faces. Three things the plants
corrected in the work itself: the clause «only the boot timer may switch the faces off» was
satisfied by a COMMENT in that file (it now reads code, and any second argument to `fence()`);
the comment remover first took the route pattern `'**/*'` for the start of a comment and
swallowed the calls after it; and a suite that loses the faces stops at its first measurement
with «window.__fpGap is not a function», before the assertion that names the faces.

**A review, read-only, from five angles** (the harness, the allowance, the contract, the words,
what can still differ on CI), each finding argued against by a second reader: no blocker, 26
smaller points, acted on above. The ones that changed code: the two extra pages of
`test-convenience-ui.js` opened past the faces; five contract clauses could be satisfied by a
comment or missed an ordinary form of the thing they refuse; a face that never finished loading
would have hung `goto` instead of failing it; a fingerprint taken before the change was
comparable with one taken after.

**Left as it is, on purpose.** `styles.css` still says in three comments that a ring line is
«widened ×1.12 when the brand faces are not loaded» and that the fallback mono is «~0.55em».
Both are about the retired guess. The stylesheet is a shipped file and this is not a release;
the next release that touches it corrects them.

**The gate.** `npm run verify`: 83 contracts, lint clean, 38 suites passed and none failed (271 s pooled). The suites were then run once more with DejaVu served as the fallback for every glyph outside the brand faces, which is what the runner will draw after this change: 38 of 38 (273 s). Whether the runner agrees is read from its own run after the push, below.

**After the push (c56e513).** GitHub's run 45058423291: the «Test suites» step is green for the
first time since v415 — 38 passed · 0 failed · 0 skipped, 276.8 s pooled (it took 480 to 556 s
while five suites failed and each bought its lonely retry). The runner agreed with the
emulation run here, suite for suite. Its browser, printed by the new step: Google Chrome
157.0.8103.78, Playwright 1.65.1. From here a red suites step on CI is a reading to make.

## v443 — a toast sits above the floating rest bar

**Left open by v437, with its measurement.** A rest started in the guided run follows the user to
every other tab as a FLOATING bar, standing on the nav + 16 px (where the Food tab's «+» stands
too). Every toast raised meanwhile lay ON that bar. Measured again on v441, English at 375 px: an
Undo [19,651,356,712] on the bar [12,660,363,732] (on v436, a plain toast [49,671,326,712]
wholly inside it). Asked
whether to fix the two small defects v437 had measured, the owner answered «نعم، أصلحهما». The
other one, the reminder bar's title touching its body, had meanwhile been fixed by another
session (v438, v440, v441), so this release is the one that was left.

**Why it was wrong.** `body.rest-active .toast` was written for a floating timer, then re-measured
from the screen FLOOR for the bar that sticks on the guided screen, which has no nav. v431 gave
the guided screen two rules of its own, and that left the old line to the floating bar alone,
still measured from the floor: 100 px, under a bar that stands from 80 to 152.

**The fix.** The line is measured from the floating bar's own anchor again: the nav + 16 px, the
bar's measured height (`--rest-h`) and a 12 px gap. The toast's bottom edge sits 12 px above the
bar, and Undo's tap halo ends 9 px short of it. Looked at in real pictures, before and after:
Arabic and English at 375 px, Arabic at 320 px with larger text.

**Under a sheet the toast goes back to its plain place.** An open sheet covers the floating bar
as it covers the «+», and has made room for the toast at the nav + 16 px. The old line left the
toast 36 px above the nav there, 20 px off the place the sheet reserved; the new line alone would
have put it 100 px above the nav, on the sheet's Save. So a second rule returns it to the plain
place while a sheet of either kind is open. A leaving sheet does not count: the toast a Save
raises as its sheet closes is above the bar from its first frame.

**The guided run is untouched, and that needed a name.** Its two rules are more specific than
the first line. The second rule carries `:has()` and would outrank them, so it excludes
`[data-view="session-run"]` by name. Measured before and after: with a rest running there, the
toast's bottom edge is the rest bar's height + 24 px above the floor bar, sheet or no sheet.

**Tests.** `scripts/test-toast-place-ui.js` gains three cases (12 in all, Arabic/dark and
English/light): above the floating bar on Food, Home, Program and the day page at 375 px, and on
Food and Home at 320 px with larger text, on Food exactly as on Home; under a sheet and under the
add sheet, with the first frame of a sheet's leaving; and the guided run where it was. Written
before the fix and run on v441 as shipped: the first two failed in both languages, naming the
rectangles above, and the third held, as it must. Then 23 plants in memory (the file on disk
never written, its bytes hashed before and after), each caught in both languages by every case
it names: v437's thirteen, and ten new ones: the rule measured from the floor; the gap closed; a
lift 60 px too far; the bar's measured height not read; no rule for a sheet over a floating rest;
a leaving sheet counted as open; the add sheet not counted as a sheet; the sheet rule reaching
the guided run; the floating bar's rule outranking the guided run's; the floating bar raised
24 px without the toast following (the two places that must agree). The suite also holds with
the whole app forced into Verdana, Tahoma, Courier New and Arial Black, the stand-in for CI.

**Gate.** `npm run verify`: the 82 contracts hold, ESLint clean, 38 suites passed · 0 failed (wall 270 s, --jobs 3). That was the second run. The first was 37 passed · 1 failed: `test-what-to-eat.js` took 15.5 s on its grid against a 15 s limit, while another session's Java build was loading the machine; alone it passed twice, and no file changed between the two runs.

**Fingerprint** (`diff v442x v443a`, both captured for this release: the baseline is the working tree with the two rules reverted in memory): sheets 130/130 identical (9,606 elements), views 184/184 identical (17,100 elements). No view or sheet of the net has a rest running, so the net cannot see this change; it shows that nothing else moved.

**Still open from v437, and not this release.** On Food the floating rest bar covers the «+»
whole, so food cannot be added from that tab until the rest ends or is skipped. Where the «+»
goes while a rest floats is a decision, not a measurement. An engine without `:has()` keeps the
first rule only: the toast is above the floating bar there too, and stays above it under a sheet.

## v442 — a set row's field holds its number

**The owner's answer to v439's open item.** v439 left one thing seen in its screenshots and not
measured: at 320 px with larger text the weight field of a set row cut «137.5». Asked whether to
fix it, the owner answered: **«نعم، أصلحه»**.

**Measured first, in the app's own fonts** (IBM Plex Sans Arabic loaded, real Chrome, the guided
run). A row is a grid of `34px 42px 1fr 1fr 46px` with 8 px gaps, so each of its two fields is
(viewport − 186) / 2 wide: 67 px at 320, 77 at 340, 87 at 360, 94.5 at 375. A field had a 1 px
border and 12 px of padding on each side, which left the number 41 / 51 / 61 / 68.5 px. The figures
are tabular, 0.6 em each with a 0.31 em point, so every five-character weight («137.5», «142.5»,
«402.5») is 43.4 px (47.7 with larger text) and every six-character one («142.88», a weight logged
in pounds and read in kilograms; «1012.5») is 53 px (58.3). How much of the number was cut, in px:

| viewport | five characters | with larger text | six characters | with larger text |
|---|---|---|---|---|
| 320 px | 2.4 | 6.7 | 12 | 17.3 |
| 340 px | whole | whole | 2 | 7.3 |
| 360 px and wider | whole | whole | whole | whole (2.7 px to spare at 360) |

So the item was wider than v439 saw it: not only larger text, and not only 320 px. The reps field
is the same box and held «100» everywhere.

**Which end is lost.** A value too long for its line is start-aligned, so the cut is at the line's
end: an Arabic page lost the number's FIRST figures and an English page its last. In Arabic at
320 px «142.88» stood in the field without its «1» (and, with larger text, without most of its «4»).
The browser cuts at the inner edge of the padding, so 24 px of empty field stood beside a cut
number.

**Two sets of figures, both measured.** A number input draws its VALUE in the figures of the
browser's own language, whatever the page's: Chrome started with `--lang=ar-SA` draws «١٣٧.٥» in
the same field (read back through a selection), in the Arabic and in the English interface alike.
The ghost — the placeholder, the next target — is the raw string and is always Latin. The
Arabic-Indic figures are narrower in this font («١٣٧.٥» 41.1 px and «١٤٢.٨٨» 47.8 px with larger
text), so there the cut was smaller: «١٤٢.٨٨» by 2.5 px at 320 px, 6.8 with larger text, and the
ghost beside it as in the table. The Latin string is the wider one and decided the fix.

**The fix.** `.run-set-row input` keeps `padding: 12px 2px` (it was `12px`). The number is centred,
so side padding gives a short number nothing; it only takes room from a long one. The room is now
the field less 6 px: 61 px at 320. Nothing else changes — the field's box, the columns, the header
and the row's height are what they were, and a short number stands where it stood.

**The day card had the same defect, smaller.** Its rows are `44px 1fr 1fr 32px`, its field 79 px at
320 px with `padding: 10px 12px`: 53 px of room, a six-character weight exactly filling it at the
default text size and cut by 5.3 px with larger text. Same fix (`10px 2px`, 73 px of room). The
session sheet's rows (`.set-edit-row`: an 88 px field with 66 px of room at 320 px) hold six
characters with 7.7 px to spare and were left alone.

**Measured after, on the built files, in the app's own fonts.** 48 cells of the run (320, 340, 360,
375, 393 and 412 px × both text sizes × Arabic and English × Chrome in English and in Arabic), five
weights in each, the Latin string and the string the browser drew: none is cut. The tightest is a
six-character weight at 320 px with larger text, with 2.7 px to spare (8 at the default size; 12.7
and 18 at 340); a five-character weight has 13.3 px to spare there. In every cell the field's box,
the row's height (50 px, 52.4 with larger text) and the place of the rows on the page are the same
numbers as before the change. The day card's field has 14.7 px to spare for six characters at
320 px with larger text. Under two wide stand-in fonts (Verdana, Tahoma: 48 more cells) no page
scrolls sideways and no child leaves its row.

**The guard, and why it counts em.** The 320 px case of `scripts/test-next-target-ui.js` now asks
both screens' rows for the room each field leaves its number — the box less its borders and its
padding, where the browser cuts — divided by the field's own font size, and refuses less than
3.32 em: six of the app's tabular figures. Em and not pixels of text, because that page is fenced
from the font hosts and would measure the machine's fallback font (CI's is not this machine's, and
neither is the app's); a room in em is the same number under any font. It also holds each field
inside its row. Contract 81 holds the two declarations (two more clauses).

**Each new check, seen failing first** — in memory (`fs.readFileSync` patched through a `node -r`
preload; the repo's bytes hashed before and after, unchanged):

- the run's old padding → «2.33 em»; the run at 4 px a side, where six characters are cut by 1.3 px → «3.24 em»;
- the day card's old padding → «3.01 em»;
- the run's fixed columns 10 px wider each, padding kept → «2.61 em»; the run's figure at 19 px, padding kept → «2.92 em»; the day row's fixed columns 20 px wider each → «3.01 em» — the check is about the room, not about the declaration;
- a reps field moved out of its row, on each screen: caught by the new check in the English run, and a step earlier in the Arabic one (there the move makes the page scroll sideways, which the case already refused);
- each contract clause on its own plant.

Ten of ten caught. The same case under four stand-in fonts for CI's (Verdana, Tahoma, Courier New,
Arial Black): passes under each.

**Gate.** `npm run verify` on the final tree: all contracts hold, ESLint clean, 38 suites passed · 0 failed · 0 skipped (wall 388 s, --jobs 3). It ran twice. After the first run (38 · 0 as well, 399 s) one comment in the suite was corrected — it said a scrollWidth does not report the cut, which the measurements below contradict — and the whole gate was run again on that tree.

**Fingerprint net** (`.fpnet/`, st441 → st442): 184 of 184 views and 130 of 130 sheets identical,
0 differences in 26,706 elements. It shows that no other screen moved. It does not see these
fields: its run cell has no run in context and its day cell is an empty day, so no set row is in
either.

**How it was measured** (scripts outside the repo, nothing in it written). The room is the field's
box less its borders and its padding; the number's width is a span in the field's computed font,
for the Latin string and for the string the browser drew. Chrome's own `scrollWidth − clientWidth`
on the field agreed with the second to the pixel in both browser languages (on an input
`clientWidth` is already the content box); it measures the value as drawn and never the ghost,
which is why the ghost was measured by the Latin string. The fix was tried first as a style
injected into the page, then measured again on the built files.

**Not claimed.**
- No phone was in hand. The measurements are real Chrome on a desktop at phone widths, with the
  app's fonts loaded; the cut and the fix follow from the field's box and the font's advances, which
  are the same on a phone, but it was not seen there.
- A weight of seven characters was not measured. By the same advances it needs 68.8 px with larger
  text and 320 px gives 61, so it would be whole from 340 px. The app does not write one below
  1,000 kg; a lifter can type one.
- Under Verdana a six-character weight is still cut at 320 px (1.7 px, 7.9 with larger text), and
  under Tahoma by 0.5 px with larger text. Those are stand-ins, not fonts the app ships; CI's own
  fonts were not measured, and the suite does not depend on them.
- Seen while measuring and not touched: under Tahoma the header word «مجموعة» is 1–5 px wider than
  its 42 px column (inside it in the app's font).

**For the owner, not changed here.** `fmtNum`'s rule is «Latin digits regardless of UI language»,
and a typed weight does not follow it where the browser's language is Arabic: the ghost reads
«137.5» and the same field, once filled, «١٣٧.٥». That is the browser drawing a number input, and
only replacing the input's type would change it — a decision about keyboards and validation, so it
is put to the owner and not taken. Measured in desktop Chrome with `--lang`; not seen on a phone.

**Three sessions, one checkout.** This work began while another session's v441 was mid-gate in
the same tree: until its push nothing was written here and no browser ran beside its tests. Then a
third session and this one both read «v441 pushed, tree clean» within minutes of each other. This
one's fingerprint baseline (04:41–04:44) overlapped the first minute of that session's in-memory
plants (from 04:43:42), and this fix was written to the working tree while they ran, so its «repo
bytes unchanged» proof could not hold for `styles.css`. It was sent a note naming the three files;
its plants had ended by 04:48, and before each of this release's browser runs the other sessions'
test processes were counted (none); what ran beside the gate while it ran was not watched. **A
clean tree is not a lock: two waiting sessions both see it. Say what you are about to write before
the first write, not after.**

## v441 — the English missed-workout sentence fits the bar's two lines

**The owner's answer to v440's open question.** v440 gave the bar's body a second line and left
one sentence that still did not fit it: the English body of the missed-workout reminder, whole at
430 px only. Asked whether to shorten it or leave it, the owner answered: **«Shorten it»**.

**Before.** «{slot} was planned. No pressure: if the day ends without a session, it is recorded as
a day without training.» With «Legs» that is 107 characters and 585 px of words in the bar's body
size; two lines of the bar hold 632 px at 430 px, 522 at 375, 492 at 360 and 412 at 320. Measured
on v440: cut for every day name at 375, 360 and 320 px, and at 430 px too with larger text.

**After.** «Planned: {slot}. No pressure: it can stay a day without training.» 63 characters and
343 px with «Legs»; 68 and 374 with «Shoulders», the longest day name the app writes itself. It
says the same three things: what was planned, that nothing is owed, and what the day is without a
session. The word «recorded» left the reminder; the Home card of the next morning still says it
(«The day is recorded as a day without training.», unchanged). The Arabic sentence is the owner's
own and is unchanged. The phone's own notification reads the same words (`DB.notif.text` is the
one source), so it is shorter there too.

**Measured after, in the app's own fonts** (IBM Plex Sans Arabic loaded), the reminder exactly as
the app writes it, at 430, 375, 360 and 320 px, at both text sizes, for the sixteen day names the
app writes itself (the fourteen of its ready plans, «Workout» for a day left unnamed, «Training»
when no day is known): the body is whole in every cell, in English and in Arabic, and the title is
never cut. How much room is left: at the default text size the English body is whole down to
300 px, the narrowest measured; with larger text down to 316 px, and «Shoulders» is the first to
lose a word, at 314 px.

**The break decided it, not the length.** Twenty-two sentences were measured beside the old one.
At 320 px with
larger text a line holds about 187 px of default-size words, and «{slot} was planned. No pressure:»
does not fit the first line for the seven names of seven letters and more, so «pressure:» falls to
the second line and pushes a word onto a third. A 62-character sentence that kept «was planned»
was cut there for those seven names while the 63-character one that opens «Planned: {slot}.» is
whole for all sixteen. That is why the opening changed and not only the ending.

**The guard, and why it counts letters.** `scripts/test-skips.js` now reads the app's own day
names from the app (`PLAN_DAY_AR`, `workout_label`, `notif_ch_train`), asks `DB.notif.text` for the
English body with the longest of them, and refuses more than 68 characters: the sentence that was
measured. Letters and not pixels, because that suite has no browser, and a pixel case in a browser
suite would read the machine's fonts (CI's are not the app's; v440's half five avoids the same
trap by finding its own words). The count is a tripwire, not a proof: a longer sentence, or a
longer day name of the app's own, must be measured again before the number moves.
Fail first, in memory (`fs.readFileSync` patched through a `node -r` preload, the repo's bytes
hashed before and after and unchanged): v440's sentence back (112 characters with «Shoulders»),
one word more («it can just stay», 73), and a longer day name of the app's own («Chest and back»,
73) each stop at the new assertion; the control with no plant passes.

**The gate was red first, and it was the calendar.** The first `npm run verify` on this tree
stopped at `scripts/test-arrival-ui.js`: four cases, beside the other suites and again alone
(37 passed · 1 failed). Not this change. That suite's fixture was «a session two days ago», and
the figure Home counts is the week's own (`startOfWeek`, the week starts on Sunday): on a Sunday
or a Monday the session is last week and Home has nothing to count. The gate ran on Sunday
2026-11-22; every release since the suite was written (v432) had been gated on a Tuesday, a
Wednesday or a Saturday. Measured with the page's clock held at noon on each of seven days: the
old fixture leaves no figure on Sunday and Monday and the week's numeral on the other five; the
new one (two days back when the week is that old, else as far back as the week goes) gives the
same numeral on all seven. Sunday is the day on which every «N days ago» fixture leaves the
week, and the other 37 suites passed on it. The fix is its own commit (`test:`), ahead of this
one. **A fixture dated «N days ago» against a figure that belongs to the week fails on the week's
first N days: date it from the week's start.**

**Gate.** `npm run verify` on the final tree, the second run: all contracts hold, ESLint clean,
38 suites passed · 0 failed (wall 399 s, --jobs 3).

**Known and open.** A day name the user typed can be any length: «Chest and triceps» still ends
in «…» at 320 px in English (in Arabic at 320 px with larger text only), and «Chest, shoulders
and triceps» does at 320 px, and at 360 px with larger text, in both languages. The bar still
leaves after five seconds.

## v440 — the reminder bar's body takes a second line

**The owner's answer to v438's open question.** v438 made the bar's title and body two boxes, and
with that its one-line cap became real for the first time: a long body no longer ran out of the
capsule, it ended in «…». Asked how such bodies should fit (a second line, or shorter words), the
owner answered: **«Two body lines»**.

**Measured before, on v439's stylesheet, in the app's own fonts** (IBM Plex Sans Arabic loaded;
the text box is 316 px wide at 430 px, 261 at 375, 246 at 360 and 206 at 320). The width a body
needs on ONE line, normal text / «خطّ أكبر»:

| body | Arabic | English |
|---|---|---|
| water («بقي 2,500 مل — نحو 10 أكواب.») | 156 / 172 px | 180 / 199 px |
| first session | 144 / 158 px | 203 / 223 px |
| streak | 194 / 213 px | 241 / 266 px |
| missed workout, plan day «أرجل» / «Legs» | 331 / 364 px | 585 / 644 px |
| missed workout, a plan day of four words | 448 / 492 px | 719 / 791 px |

So the missed-workout sentence was cut at every width in both languages, the streak body at
320 px in English (in Arabic too with larger text), and the first-session body at 320 px in
English with larger text.

**The fix.** `.ntf-body` is a two-line clamp (`display: -webkit-box`, `-webkit-line-clamp: 2`,
the stylesheet's fourth) and may break inside a long word (`overflow-wrap: anywhere`); the title
keeps its single line. A bar whose body takes its second line is 79.7 px tall (84.8 with larger
text); a body that fits in one keeps v438's 60.9 (64.1), a title alone its 58. At the text's
corners the words stay 9.1 px or more inside the capsule's arc.

**Measured after, the same matrix** (two languages, 430 / 375 / 360 / 320 px, larger text at 375
and 320, seven real reminders each): every title on one line and none cut, both nodes inside the
capsule everywhere, the gap between them 2 px. **Every Arabic body the app writes is whole**, at
every width and both text sizes, when the plan day's name is short; with a name of four words
(«الصدر والكتفان وثلاثية الرؤوس») the missed-workout body is whole from 360 px up and still ends
in «…» at 320 px. In English the streak and first-session bodies are whole everywhere, and **the
missed-workout sentence is whole only at 430 px**: it is 585 px of words, and two lines hold 522
at 375 px and 412 at 320.

**The cut is at the body's floor only.** Two lines need a cut under them: with none, the third
line is painted below the box (compared by pixels: it is). `overflow: hidden` gives that cut and
three more. At 320 px and 3× density, the same bar drawn with `hidden`, with the stylesheet as
shipped, and with no cut at all, for the app's own Arabic bodies at both text sizes: `hidden`
took 30 pixels off the top of the shadda in «ومتبقٍّ» (the food reminder's first word), 20 off
the flag of the «ك» that opens the missed-workout sentence and 6 off the «آ» of «آخر مرة», the
last two at the line's start, where a glyph overhangs its box. The body is therefore
`overflow: visible` under a clip path whose bottom edge is the box's own and whose other three
stand a `--sp-1` outside it (`clip-path: inset(-4px -4px 0)`, inside `@supports`; an engine
without `clip-path` keeps `hidden`): **the shipped picture equals the uncut one, pixel for pixel,
for every body the app writes**, and differs from `hidden` under the box by nothing, so no third
line is painted. v438's sideways-only rule now names the title alone. What the floor still
takes, and must: a sentence built to hang kasratan under the last word of the last line («…
عميقٍ») loses 28 of its pixels there at that density; no reminder the app writes has ink there.

**Tests.** Half five of `scripts/test-notif-events.js`, rewritten. In Arabic and English at 375
and 320 px, four bars each, every figure read off rectangles: the app's own water words (whole,
on two lines at most); a one-word body (one line: the height the others are read against); **the
first body that needs a second line, found a word at a time through the bar's own in-place
swap** (two lines, whole, the bar exactly one body line taller, nothing under its box); and words
far too long (the title one line, the body two and no more, the rest unseen, **nothing painted
under the body's box**, asked of the page with `elementFromPoint`, the bar no taller than for
exactly two). Last, off the computed style, the two cuts. No case assumes how wide a word is, so
the suite holds in whatever font the fence leaves: it passes with the whole app forced into
Verdana, Tahoma, Courier New and Arial Black (the stand-ins for CI's Linux fonts).

**Fail first: thirteen plants, each in memory (the file on disk never written, its bytes hashed
before and after), each caught by the assertion it names.** v439's stylesheet («a body that needs
a second line takes it»); v437's («apart», 0 px); three lines allowed, and the cap dropped («two
and no more», 3 and 6); the body uncut, and the floor of the cut opened by 4 px («no third line
is painted under the body's box», both); the `@supports` block removed, and the clip path drawn
on the box's own four edges («cut at its floor only», both); the title allowed to wrap («the
title is one line»); the title's sideways cut removed; the column's gap closed; the two rows with
a physical margin (v438's).

**Gate.** `npm run verify` on the final tree: all contracts hold, ESLint clean, 38 suites
passed · 0 failed (wall 265 s, --jobs 3).

**Known and open.** The English missed-workout sentence still ends in «…» at 375 px and under;
it needs a shorter sentence, not a taller bar. A plan day named in four words does the same in
Arabic at 320 px. The bar still leaves after five seconds, whatever the length of its body.

## v439 — the run's two stat cells never leave their row

**Left open by v435, and wider than v435 knew.** v435 measured the two cells above the set rows
(`.run-stats`, «أعلى وزن» / «آخر وزن») with a 60 kg history and wrote «9 px outside the row at
320 px with larger text». Measured again on 2026-11-21 with the figures a lifter over 100 kg
actually has, in the app's own fonts (IBM Plex Sans Arabic and JetBrains Mono loaded, checked
with `document.fonts.check`): how far the second cell sat OUTSIDE its row, Arabic–English.

| viewport | «102.5 KG × 10» or «142.5 KG × 12» in both cells, normal text | the same, «خطّ أكبر» |
|---|---|---|
| 320 px | 65–74 px | 91–101 px |
| 340 px | 45–54 px | 71–81 px |
| 360 px | 25–34 px (9–18 px of it past the screen edge, cut) | 51–61 px |
| 375 px | 10–19 px (inside the page gutter) | 36–46 px |
| 412 px | 0 | 0–9 px |

A pound figure of the same length («132.5 LB», «402.5 LB») was 4 px better; «142.88 KG» (a set
logged in pounds and read in kilograms) and «1,012.5 LB» were 26 and 49 px worse. Of the 160
cells of the matrix (5 widths × 2 text sizes × 2 languages × 8 figures) 117 had a cell outside
its row in the app's fonts, by up to 154 px. Under Verdana every heavy figure was another
33–41 px out, under Tahoma 5–17 px (the two stand-ins for CI's Linux fallback font). The cause
is the one v435 named: `grid-template-columns: 1fr 1fr` is `minmax(auto, 1fr)` twice, a track
cannot go below its content, and the figure was ONE unbreakable line («142.5 KG × 12 تكرار»,
151–155 px, 164–168 with larger text) in a cell with 22 px of padding and border.

**So «stack them under 360 px with larger text» was never the answer:** the defect was on the
360 and 375 px phones at normal text. Three shapes were built as in-memory style sheets (no file
written), measured on the same matrix in all three fonts, and put to the owner as real
screenshots at 375 px and at 320 px with larger text. In all three nothing leaves its box and no
page scrolls, in any of the three fonts.

| shape | strip height, normal / larger text (it was 62.5 / 66.2 px) | what changes | the rows move between two exercises when |
|---|---|---|---|
| (أ) two ledger rows, the label beside its figure | 86 / 90.4 px | the cells stack on every phone, +23.5 px | «1,012.5 LB» in English at 320 px with larger text |
| (ب) two columns as today, «142.5 KG × 12» | 62.5 / 66.2 px (64 under 360 px with larger text) | the word «تكرار» / «reps» after the × goes; the figure is 19 px under 360 px | a weight of six characters or more on a narrow phone: it breaks before its × |
| (ج) two columns, the figure always in two lines | 84.5 / 90.4 px | the weight over «× 12 تكرار», +22 px | never, in any font |

**The owner chose (ب):** it takes nothing from the height of the working screen, and the strip
stays the one he knows.

**The fix.** `cell()` in `renderSessionRun` builds the figure as two `.run-stat-part` groups,
«142.5 KG» and «× 12», and prints no «reps» word after the × (the form `nxtFigure` already
writes; the column under the strip is headed «تكرار»). A bodyweight set has no × and keeps its
word; Home's «80 KG × 6 reps» has a card to itself and is not touched. In `styles.css` the tracks
are `minmax(0, 1fr)`, the figure wraps (between its two parts, the only items of its line), the
cell's side padding is 6 px where it was 10, the × keeps 5 px of air on each side, and under
360 px the figure is 19 px where it is 22 (at 22 px «142.5 KG × 12» is 126 px, 137 with larger
text, and a cell holds 126 px at 320 px and 136 at 340).

**Measured after, on the files themselves.** The same matrix: no cell outside its row, no piece
of a figure outside its cell and no sideways scroll, in the app's fonts, Verdana and Tahoma (480
cells). Then every width from 320 to 430 px, both text sizes, both languages, six realistic
figures («60 KG × 12», «102.5 KG × 10», «142.5 KG × 12», «132.5 LB × 12», «402.5 LB × 12», a
heavy one beside a light one) in the app's fonts, 2,664 renders: every figure on ONE line, the
least air between a figure and its cell's border 7.3 px (320 px, larger text). The strip is
62.5 px tall at normal text at every width, as it was; with larger text 66.2 px from 360 px, as
it was, and 64 px under it (the smaller figure). So for every weight of up to five characters
the rows under the strip do not move on Next.

**What still breaks, and where.** In the app's fonts, at the five widths of the matrix, a figure
takes two lines (and that exercise's strip is 84.5–96.4 px tall, so the rows move by 22–30 px on
Next to or from it) only for «142.88 KG» with larger text at 360 px and under, and for
«1,012.5 LB» at 320 and 360 px at normal text (340 px holds it: the figure is smaller there) and
at 375 px and under with larger text. Under Verdana the five-character weights
break too at 320 px (to 360 px with larger text): that is a test machine's font, not a phone's,
and nothing leaves its box there either.

**Tests.** `test-next-target-ui.js`, the 320 px case: the page-wide measure is asked of the run
again for every state (`fit('.run-nxt', true)`, excused since v435); `statsHold` measures by
rectangles that each cell is inside the strip and every piece of a figure inside its cell, for
every state with a history and for «142.5 KG × 12», «402.5 LB × 12» and «1,012.5 LB × 12» in
both cells; the last one must break before its ×, the weight keeping its unit and the × its
reps; and the figure's computed size under 360 px is 19 px × the scale. `test-run-home-ui.js`, a
new case: both cells read «142.5KG×12» in two parts on one line at 375 px, and a bodyweight set
reads «12 reps». Contract 81 gains four clauses (the tracks, the wrap, the 19 px rule, the
figure's ending in `app.js`): the suites' pages are fenced from the font hosts, so what was
measured in the app's fonts is held there.

**Each check seen failing.** Both new checks were written first and run on the v438 tree: the
320 px case answered «3 px outside the row» for its own 60 kg history in the fenced page's
fallback font, the reading case «142.5KG×12reps». Then thirteen plants in memory through an
`fs.readFileSync` preload that refuses a plant that does not land exactly once (the five files'
hashes equal before and after): the old strip whole (the page-wide measure names it), the figure
unable to wrap (`statsHold`, and the break check), 22 px under 360 px (the size check), the word
back after the ×, the two parts ungrouped (the reading case and the break check), a bodyweight
set without its word, a figure too large for one line at 375 px, and the four contract clauses
one by one. Twelve were caught. **One was not, and no suite can catch it:** the tracks put back
to `1fr 1fr` with the wrap kept. A figure that wraps is never wider than its widest part, and no
part the suite can seed is wider than a cell, so `minmax(0, 1fr)` is the promise for a part that
does not exist yet; contract 81 alone holds it (that clause was one of the four seen failing).

**Gate.** `npm run verify` on the final tree: all contracts hold (82 by number, contract 81 with
four more clauses), ESLint clean, 38 suites passed · 0 failed · 0 skipped (wall 263 s, --jobs 3).

**Fingerprint, both records made in this session before the bump** (`diff st438 st439`): views
184/184 and sheets 130/130 identical, 26,706 elements, 0 differences: the edit reached no other
screen. It does NOT speak for the strip: the net's run cell has no history, so its record holds
no `.run-stat` node at all. The strip stands on the measurements above.

**Not claimed.** That the rows do not move on Next is measured in the app's fonts by a script
outside the repo; no suite holds it, because a fenced page draws the same figures in a fallback
font and breaks them at other widths. The 19 px rule and the reading are held; the stillness is
a measurement of this release, to be taken again when the figure, its fonts or the cell change.

**Seen in the same screenshots, older, and left open.** At 320 px with larger text the weight
FIELD of a set row cuts a five-character weight («137.5»: part of the leading digit in Arabic,
of the trailing one in English). Seen in real screenshots in both languages; not measured
further here (an input's `scrollWidth` did not agree with the picture), and not part of this
release.

**A second session was in the checkout.** While this release was being measured, another
session released v438 from the same tree. Nothing of this one was written to the repo until its
push had landed and the tree was clean; the «before» fingerprint was recorded on v438 itself.

**After the push.** The live `version.json` read back 439, and the deployed `styles.css?v=439`
carries `.run-stat-part`. GitHub CI on this commit: 33 passed · 5 failed, the same five suites
as on the commit before it (their fit cases are measured in Linux system fonts; red since v415,
its own task). `test-next-target-ui.js` passes there, in CI's wide fallback font, with the
page-wide measure back on the run and the new cell checks: the case v435 had to narrow.
`test-run-home-ui.js` is one of the five, for its old Home-label case alone; its new case
passes there in both languages.

## v438 — the reminder bar's title and body are two lines

**Seen on 2026-11-16, and as old as the bar (v231).** The in-app reminder bar printed its bold
title and its dim body as ONE run with nothing between them: «0 من 2,500 ملبقي 2,500 مل — نحو 10
أكواب.», the last letter of the title touching the first of the body. Both are `<span>`s written
with no space between them, and nothing in the stylesheet made them boxes, so the three rules each
carried (`overflow: hidden`, `text-overflow: ellipsis`, the one-line cap) meant nothing: those
apply to a box, never to an inline run.

**Measured before the fix** (real Chrome, the app's own fonts loaded, the water reminder's own
words, Arabic and English, 375 and 320 px): the gap between the two nodes' rectangles was 0 in all
four, both on one line. At 320 px the run was 240 px (Arabic) and 250 px (English) in a 206 px box
and left the capsule; without the web font the Arabic body began at −1.4 px, past the screen's own
edge. By the same arithmetic a longer body left the bar at every width (the missed-workout one:
116 + 331 px of words on one line in a 261 px box).

**The fix, styles.css only.** `.ntf-text` is a column with a gap of half a `--sp-1` (2 px, the
reminder log's own gap between its title and body): the title over the body, each a box of the
column's width, so the cap and the ellipsis now do what their comments always said, in either
direction, with no margin to mirror. After: the gap is 2 px and both nodes lie inside the capsule
in all four cells; a bar with a body is 60.9 px tall where it was 58 (64.1 with larger text); a
bar with a title alone is unchanged at 58.

**A second cut, made and removed in the same release.** The day the two lines became boxes their
`overflow: hidden` began to cut on all four sides, and at these line heights Arabic ink leaves its
line box. Compared by pixels with the cut on and off (320 px, 3× density, the app's font): the
tanwin of «يوماً» lost 3 px above the title and the tail of «بقي» 1 px below it. So where the
engine knows `overflow: clip` the two lines are cut along the line only (`overflow-x: clip;
overflow-y: visible`, inside `@supports`, the stylesheet's first): the same comparison shows no
pixel lost above or below, and a long title's pixels identical inside its line, ellipsis included.
An older engine keeps `overflow: hidden`.

**Tests.** `scripts/test-notif-events.js`, half five: the app's own water reminder raised in
Arabic and English at 375 and 320 px; the two nodes' rectangles read against each other and
against the bar's; then the same words four times as long. It holds: a gap of at least 1 px in
READING order (along the line when the two share one, down the bar otherwise), both inside the
capsule, cut sideways only, one line each however long. The fence keeps the web font out of the
suite, so it holds the structure; the figures above are the hand measurement in the app's font.
Seen failing on seven plants in memory (the file on disk never written, its bytes hashed before
and after), each by the assertion it names: v437's stylesheet (gap 0, one run); the column with
its gap closed; one line with a physical `margin-left` (caught in Arabic) and with a physical
`margin-right` (Arabic passes all four of its cases, caught in English); one line with a logical
margin and nothing that shrinks (long words leave the capsule); the `@supports` block removed;
the body's one-line cap dropped (under the long words the bar grows to 98 px).

**Gate.** `npm run verify`: the 82 contracts hold, ESLint clean, 38 suites passed · 0 failed
(wall 264 s, --jobs 3). Run twice: once before a figure in the stylesheet's comment was corrected,
once on the final tree. No contract was added: the defect is a layout, held by the suite.

**After the push: one setup made independent of the font.** The long-words case joined the title
to itself with « — », a glyph the short title does not have; from another font it could change a
line's height by itself, and the case compares the two bars' heights. It now repeats the same
words with a space and nothing else. Then the suite was run with the whole app forced into
Verdana, Tahoma, Courier New and Arial Black (the stand-in for CI's fonts that v435 recorded): it
holds in all four, and the seven plants were run again, each caught. A test-only commit.

**Known and open, by the bar's own design and not this release.** The body is capped at one line
(v231: «a glance, not a document»), so a body longer than the bar now ends in «…» where before
it ran out of the capsule. Of the seven reminders' words measured in the app's font: the
missed-workout body at every width in both languages (331 px of Arabic words, 585 of English, in
261 at 375 px); the streak body in English at 320 px (241 in 206) and in Arabic at 320 px with
larger text (213 in 206); the first-session body in English at 320 px with larger text (223 in
206). No title was cut. Whether those sentences are shortened or the bar takes a second body
line is a decision about the bar, not part of this fix.

## v437 — a toast on Food sits above the «+»

**Measured on v436, and older than it.** The toast and the Food tab's floating «+» shared ONE
anchor, the nav + 16 px. So every toast on Food (a logged food, an error, an Undo) lay on the
button for its whole life, ten seconds for an Undo, with the button's edge showing past the
toast's round corner. English at 375 px: the toast [19,671,356,732] on the «+» [16,672,84,732].
English at 320 px with larger text: [16,496,304,560] on [16,500,84,560]. Arabic the same, on the
other side.

**The fix.** On Food the toast is lifted by the button's height and a 12 px gap (`--fab-clear`;
the button's own height now reads `--fab-h`, so the two cannot drift apart). Its bottom edge sits
12 px above the «+», and Undo's tap halo ends 9 px short of it. Looked at in real pictures, before
and after: Arabic and English at 375 px, Arabic at 320 px with larger text.

**The end of the page moves with it.** Lifted alone, the toast lay on the page's last box at the
end of the scroll: 45 px of the «ماذا آكل الآن؟» door's 52 at 375 px in English, 37 in Arabic,
where before it stood 27 px clear of it. So the Food page keeps the same 72 px more room at its end, and the last
box is 27 px clear of the toast again. The cost is stated: the empty band above the «+» at the
very end of the page is 100 px where it was 28.

**The plain rule was wrong in two places, both found before it was written.**
`body[data-view="food"] .toast` also matches while a sheet opened FROM Food is up (the body keeps
its view), and there the «+» is under the sheet and the sheet has already made room for the toast
at its OLD place: lifted, the unsaved-changes instruction lay on the manual entry's «Add to log»
(618–660 on 622–674). And a selector that carries the conditions it needs outranks
`body.rest-active .toast`, so source order cannot keep the rest bar's rule in charge. The selector
names both: not while `.rest-active`, and not while a sheet of either kind is OPEN
(`.modal-overlay:not(.is-out)`, `.sheet-overlay.open`). A leaving sheet does not count, so the
toast a Save raises as its sheet closes is above the «+» from its first frame, with no jump when
the node goes. An engine without `:has()` drops the rule and keeps the old place.

**Tests.** `scripts/test-toast-place-ui.js`: 10 cases in Arabic/dark and English/light, every place
read off the screen and compared with the things around it (the «+», the nav, the page's last box,
the sheet's Save), never with a figure copied from the stylesheet. Written before the fix and run
on v436 as shipped: 5 of its first 9 failed in each language, naming the rectangles above; the
other four hold what must not move. A tenth holds a toast ALREADY on screen: it goes back to its
old place when a sheet opens under it, and above the «+» again when the sheet has closed. Then thirteen plants in memory (the file on disk never written, its
bytes hashed before and after), each caught in both languages by every case it names: no lift at
all; the plain rule (caught by the sheet, the add sheet and the rest); a running rest not
excluded; an open sheet not excluded; the open add sheet not excluded; a leaving sheet counted as
open, and a leaving add sheet (the first-frame cases); the page's end keeping room for the «+»
alone; the lift on every view; a lift 40 px short; a lift 60 px too far; the «+» made taller by a
literal the lift does not follow; the gap closed.

**Gate.** `npm run verify`: the 82 contracts hold, ESLint clean, 38 suites passed · 0 failed (wall 266 s, --jobs 3). Run twice: once before the tenth case was added, once on the final tree.

**Fingerprint against v436a** (`diff v436a v437a`): sheets 130/130 identical (9,606 elements, 0 differences); views 168/184: the version label on Home in its eight cells (v436a was recorded before that release's bump), and the Food view 72 px taller at its end in its eight cells (its box [0,0,375,471] → [0,0,375,543]), with nothing inside it moved.

**Known and open, measured the same day, older, and not this release.** While a rest bar FLOATS
(a rest started in the guided run, then another tab) the toast lies on that bar on every view:
`body.rest-active .toast` is still measured from the screen floor (100 px), while the floating bar
stands on the nav (from 80 to 152 px above the floor). English at 375 px: a toast [49,671,326,712]
wholly inside the bar [12,660,363,732]. And on Food that bar covers the «+» [16,672,84,732]
whole, so food cannot be added from that tab until the rest ends or is skipped. The first is one
line; the second is a decision about where the «+» goes while a rest floats. This release leaves
both as they were, on purpose: with a rest running, the toast on Food is exactly where it is on
Home (the suite holds that).

**After the push: CI, and two setups made independent of the font.** On GitHub the new suite
passed as pushed (20 cases). The run stays red for the five suites that have been red since v415
(33 passed · 5 failed); this release adds none. The suite was then run locally with the whole app
forced into four wide fonts, the stand-in for CI that v435 recorded, and it failed in three of
them: in the SUITE's own setups, not in the app's rule. The 320 px case assumed that its Arabic
toast wraps (under a Latin-only font the fallback Arabic face fits it on one line), and the sheet
case compared the sheet's Save with an Undo that carried a long name, which under Courier New
needs three lines where the sheet makes room for two (that limit is the sheet's own, and older).
Now «wrapped» is measured against a one-line toast of the same page, with a name long enough to
wrap in any font, and the Save is compared with a toast of the size the sheet made room for.
After: 20 cases hold in the app's font and in Verdana, Tahoma, Courier New and Arial Black, and
the thirteen plants were run again on that suite, each caught in both languages. A test-only
commit; no shipped file changed.

## v436 — «ماذا آكل الآن؟»: one meal, its portion fitted to what is left

**The second of the two features the owner kept** when he asked for something that sets the app
apart («بدي اضيف ميزه جديده تميزني عن المنافسين … ميزه جذريه اخرى وليس تحسين»; «3و5 حلوه» — v434 was
number 5). His own framing, corrected twice: «مو لازم يكون من مطاعم … وجبات عاديه من البيت», then «مش
لازم يكون شي من بيت او من مطعم يكون اكلمه محسوب سعراتها وبس». In one line: one meal, its calories
worked out, fitted to what is left of the day, from any source.

**What existed, read before a line was designed.** «اقتراحات اليوم» (v419–v422) lists meals by
period and sorts them; its only use of «what is left» was a yes or no (does ONE unscaled serving
fit), macros were not read, every log was exactly one serving, and nothing picked a meal. A prose
«coach» that sent the remaining macros to the AI has sat unreachable in the file since v219.

**What it is.** A second door on Food, «ماذا آكل الآن؟», opens ONE sheet with ONE meal: its name;
one line «غداء · حصّة واحدة · 180 غ» (the meal of the hour, the portion, a catalogue dish's weight);
four cells, one figure each (kcal in the accent, protein, carbs, fat); with a target «يبقى بعدها
1,070 سعرة», which is what the ring will read after it; the ingredients at that portion; and on the
sheet's floor «سجّلها» and «وجبة أخرى», which never move under the thumb. One tap logs it, with an
Undo. It answers on day one, offline and signed out: with no target it names a meal of the hour
at one serving and says once how to get a fitted portion. With the goal met it says so and offers
nothing.

**The rule** (pure functions `wte*` in js/food.js, run bare by the node suite):
- THE MEAL OF THE HOUR is the clock's period, and the night (00–04) a late snack. Once 150 kcal
  are logged inside the current period's hours the question moves on: after lunch to the snack,
  after dinner to a late snack, never a second dinner.
- ITS BUDGET is what is left, spread over the periods still to come by the shares of a large
  dietary survey (USDA WWEIA, adults: breakfast 18 %, lunch 23 %, snacks 23 %, dinner 36 %): at
  least min(150, left), at most half the target, never above what is left, and a snack never more
  than its own 23 % of the day. The split is chosen for comfort: at an equal total, meal
  distribution does not change weight loss (ISSN nutrient timing 2017, PMID 28919842).
- THE PORTION is the quarter step from ½ to 2 closest to the budget, and NEVER one that would push
  the ring past the target.
- THE CHOICE is ordered: within tolerance (10 %, at least 50 kcal: food figures themselves carry
  about ±20 %, 21 CFR 101.9), a meal of this period, not eaten today, the protein aim met (0.4 g
  per kg per meal, Schoenfeld & Aragon 2018, PMID 29497353; 30 g with no body weight), nearest one
  serving, nearest the budget. «وجبة أخرى» walks only meals as defensible as the first.
- THE POOL is every meal the device holds with worked-out figures: the 25 ready meals, 51
  catalogue dishes (`WTE_CAT` gives each the periods it is eaten in), the user's recipes and meal
  bundles: 76 on day one. THE SOURCE IS NEVER SHOWN, as he asked. No AI, no network, no new field
  in the blob.

**How it was made.** Six read-only maps (one of them the literature and the vendors' own pages);
three independent proposals, one synthesis, three critics and a revised specification (12 blockers,
each answered with a measurement); four builders in sequence (the engine and its node suite, the
sheet, the browser suite and contract 82, the in-memory plants); a review by five lenses with a
skeptic re-deriving every finding (28 findings, 21 stood, all minor); one fix pass; the plants again.

**What the integrator changed after the specification.**
1. THE DOOR'S PLACE. The specification put it directly under the ring. Measured at scroll 0 on
   360×740 and 360×780, that pushed the water steppers under the nav — the harm `renderFood`'s own
   comment records for two slabs that once sat above the calories — and put the door's glyph and
   the first 20 px of its label under the floating «+», which sits at the inline START of the lane
   above the nav. The door is the dashboard's LAST box in both states, under «اقتراحات اليوم» («تحت
   المي», his words for this family in v421): whole and clear of the «+» at the end of the scroll on
   every size measured (320×640 with larger text to 412×915), and the first screen is v435's.
2. THREE DISHES of `WTE_CAT`: «مراصيع» and «جمرية» are a breakfast or an afternoon bite, «معصوب» a
   breakfast and a dinner.

**What the review changed.**
- A log is refused as stale (`cx_stale`, the sheet stays) when the day, the eaten total, the
  target or the meal's own figures moved under the open sheet. Before, rows pulled from another
  device let the tap pass the target, an edited bundle logged figures other than the ones shown,
  and midnight logged the old day's answer to the new day. The clock passing an hour, or an
  unrelated new recipe, refuses nothing.
- A row repeated by «كرّر الأمس» or a recent chip keeps its `sourceId`: a bundle is known as «eaten
  today» only by it.
- A one-ingredient meal draws no figures line under its grid: it repeated the grid.
- The toast isolates the meal's name: in English an Arabic name reordered the sentence («1 — كبسة
  البيت serving in today's log», measured on the glyphs).
- The kcal figure steps down a size only where it must (under 360 px).
- AN OLDER DEFECT of every recipe sheet: in English an ingredient's amount floated mid-row; it
  hugs the row's end in both languages now.
- The rule's last function is total too: no budget, or a figure that is not a number, draws
  nothing or 0, never «NaN».

**Honest positioning** (the vendors' own pages, read 2026-11-17). Portion scaling to the day's
budget exists elsewhere: Fitia Premium adjusts servings to the day's progress, Eat This Much
regenerates a day and uses custom recipes, Cronometer Gold suggests foods by AI. No vendor page
read offers together: ONE answer, the portion scaled to what is left, from the user's own recipes
and ready meals, Arabic-first, offline, free, one tap to log.

**Tests.** Contract 82 (the purity list, the constants on one line, the door's place, the log's
row, the device's own pool, every `WTE_CAT` key a catalogue meal, the actions on a sticky floor).
`scripts/test-what-to-eat.js` (new): 57 cases and a grid of 103,680 budgets asserting fifteen
properties — never past the target, the quarter grid, the same answer under any order of the pool,
an honest cycle, the snack cap, the after-line equal to the ring after a real log.
`scripts/test-what-to-eat-ui.js` (new): 30 cases in Arabic/dark and English/light; it also holds
with the whole app forced into Verdana, Tahoma, Courier New and Arial Black, the local stand-in for
CI's Linux font.

**Fail first.** 213 in-memory plants on the final tree, the repo bytes unchanged: 212 caught by
every check they name, and one that must NOT be caught (js/food.js served with CRLF line endings
leaves the node suite green). On the way 24 plants first showed a check that could not fail, and
those checks were strengthened.

**Gate.** `npm run verify`: the 82 contracts hold, ESLint clean, 37 suites passed · 0 failed (wall 253 s, --jobs 3).

**Fingerprint against v435a** (`diff v435a v436a`): sheets 124/130 — two new cells (this sheet), and the ingredient rows of the two older recipe sheets, where the amount now takes its own width at the row's end (in Arabic its drawn text stays at x 19; in English it moved from mid-row to the end); views 168/184 — the Food tab's eight cells (the new door, 64 px more) and the version label on Home.

**The owner's open decisions** (each ships with a default; each is one line to change).
1. No «تقدير» word on the answer, as the recipe sheets.
2. The `WTE_CAT` table: which dish answers which meal.
3. A late dinner (22:00–23:59) keeps the dinner budget.
4. A dish counted in pieces can be asked for a fraction of a piece («قطعة صدر دجاج مقلي · حصّة وربع ·
   225 غ»), and «شاورما», «برجر» and «بيتزا» print no weight: the quarter step is uniform.

**Accepted limits.** With a target the door is below the fold on short phones, as «اقتراحات اليوم»
is. The same answer most days at the same hour: the rule is deterministic, and «وجبة أخرى» — forward
only, its place forgotten on reload — is the way to variety. An own recipe or a bundle answers in
every period. The printed kcal and the after-line can sum to one more than what is left (both are
correct roundings; the after-line is the ring's own figure). With 50–57 kcal left the answer is
«too little for the smallest meal». Every toast on Food sits over the floating «+» (older; its own
task).

## v435 — the day page's toolbar never leaves its box

**Found by v434's own suite, on CI.** The push of v434 turned `test-next-target-ui.js` red on
GitHub while it was green on the owner's machine: its 320 px case reported the day page scrolling
SIDEWAYS. The line the case was written for was fine (inside its card, not cut). Reproduced
locally by giving the page a font as wide as CI's Linux fallback (Verdana and Tahoma standing in
for DejaVu Sans): the element pushing the page was the toolbar above the cards — the date field
and the KG/LB toggle.

**It was wrong in the app's own font too, only less.** Measured at 320 px with «خطّ أكبر»: a flex
item's `min-width` is `auto`, so the date group could not shrink below its intrinsic 187 px, and
the toggle sat 14 px outside the toolbar's box — 2 px from the screen edge, and out of line with
the «الوضع الموجّه» button under it. Under Tahoma it was 26 px out and the page scrolled.

**The fix is two declarations.** The date group may narrow to 160 px (the field still shows its
date whole — looked at in a real screenshot), and the row wraps if even that does not fit, so no
font can push the toggle out. Measured after: the toggle's edge is on the toolbar's edge in the
app font and in both wide fonts, on one row; 375 px is unchanged to the pixel (231/102 and
228/105).

**Tests.** The 320 px case now measures every child of the toolbar against the toolbar's own box,
by rectangles — a `scrollWidth` would count the toggle's tap halo. It was written before the fix
and seen failing on the unfixed stylesheet. Contract 81 holds the wrap. Two plants in memory, both
caught.

**Gate.** `npm run verify`: the 81 contracts hold, ESLint clean, 35 suites passed · 0 failed (wall 237 s, --jobs 3).

**Fingerprint against v434a** (`diff v434a v435a`): sheets 128/128 identical; views 168/184 — the version label, and `flex-wrap: nowrap → wrap` on the day page's toolbar in its eight cells, with no box moved at 375 or 412 px.

**Not claimed.** GitHub CI stays red for the five suites whose text-fit cases are measured in
Linux system fonts (since v415); that is its own task. This release removes the one failure v434
added there and fixes the defect it pointed at.

**After the push: a second one, measured and left open.** With the toolbar fixed, CI failed the
same case one step later, on the GUIDED RUN. The same local method (the whole app forced into a
wide font) named the element: the two stat cells above the set rows (`.run-stats`, «أعلى وزن» /
«آخر وزن») cannot shrink below their figures. Measured at 320 px with larger text: the second
cell sits 9 px outside its row in Arabic (3 px in English) in the app's OWN font — inside the
page gutter, so nothing scrolls — and 31–55 px out under Verdana or Tahoma, which scrolls the
page. It is NOT fixed here: the plain remedy (stack the two cells) moves the set rows, and that
screen promises to keep them still between exercises, so the shape of the fix is a design
decision with its own measurements. The suite's case was asking the whole page a question about
one line; on the run it now holds the line itself (inside its parent, on the screen, wrapping,
not cut) and keeps the page-wide measure on the day page. With that, the case holds locally under
four wide fonts (Verdana, Tahoma, Courier New, Arial Black) — a stand-in for CI that the five red
suites can be worked through with.

## v434 — «البرنامج الذي يتقدّم وحده»: the grey figure is the next target

**The owner asked for a feature that sets the app apart — «بدي اضيف ميزه جديده تميزني عن
المنافسين … ميزه جذريه اخرى وليس تحسين» — and of five ideas kept two: «3و5 حلوه».** Number 5 is
this release: a program that progresses by itself. (Number 3, «ماذا آكل؟», is next.)

**What existed, read before a line was written.** Since v281 the guided run drew a «Suggested
today» card (`runSuggest`): double progression judged on the BEST set only, applied by a tap,
absent from the day card, and silent on every exercise whose plan slot carried a target. The grey
figures in the rows were last time's numbers (v375). So one screen gave two answers for one
exercise — the ghost said «60 × 12 again», the card said «62.5 × 8» — and the other screen gave
none.

**What it is now.** The grey figure in every open set row, on the guided run AND on the day card,
IS the next target, and one line under the exercise says why (`.run-nxt` / `.sd-nxt`). It is
still a ghost (v375): a ✓, or the card's «اعتمد المقترح», takes it and says so with Undo; typing
overrides it; nothing is written by opening a screen. NOTHING IS STORED — both screens ask one
door, `nxtFor(exId, date, unit, target)`, which hands the sessions BEFORE the day on screen to one
pure function, `nextTarget(sessions, o)`, each time a card or a run opens. An Undo, a sync or an
older build cannot disagree with a figure that is replayed from `DB.sessions`. A logged card ends
on the next figure («المرّة القادمة: 62.5 KG × 8»), so a first day ends on a computed number.

**The rule is double progression, on what the literature says.** WHEN: raise the load only when
the top of the range was reached on TWO CONSECUTIVE sessions (ACSM position stand 2009, PMID
19204579; the NSCA's 2-for-2), and on EVERY working set, not the best one — 12, 8, 7 is not twelve
reps. HOW MUCH: ACSM gives 2–10%; here it is the step table shipped since v281 (+2.5 kg, +5 kg for
legs from 50 kg, +5 lb, +10 lb for legs from 110 lb), computed in the unit the bar is loaded in and
rounded to its plate, so a pound user is never asked for 137.8. Where one step is MORE than 10% of
the weight (a 10 kg curl), the bar to clear first is two reps past the range — ACSM's «one to two
repetitions over». THE ZONE: 8–12 unless the plan declares another range, or the lifter plainly
runs a scheme of their own (Schoenfeld's meta-analyses, 2017 PMID 28834797 and 2021 PMID 33671664,
show growth across a broad loading spectrum, so the zone is an anchor, not dogma). STALL: three
sessions running under the range at one weight — about 10% lighter, on the plate grid, and only
where the grid HAS a lighter weight (product documentation only; the rest is judgement). LAYOFF:
21 days or more — repeat your own figures; no source gives a percent to cut, so nothing is cut.
Nine states: `first, up, confirm, rep, stretch, hold, deload, back, bw`. Judgement with no source,
named as such in the code: `own`, `gap`, `sane`, the one-rep step, the reps of a deload.

**How it was designed.** A three-phase workflow at tiered models (the owner's order of
2026-11-11: the fitting model for the fewest tokens): five read-only maps of the code and the
literature, three independent proposals (rule-first, screen-first, engineering-first) merged into
one spec, then one writer with a strict hunk applier — every edit must match exactly once.

**What the review changed** (four lenses, one skeptic per lens: 28 findings, 22 confirmed, 6
refuted).

- **Two critical, both the same mistake.** A row under the range was asked for the BOTTOM of the
  range at once: a 5×5 at 100 kg with one missed rep read «100 × 8», and a heavy single over
  back-off sets read «140 × 8». The rule is now ONE REP AT A TIME — at an unchanged weight no row
  is asked for more than one rep over the weakest working set — and the line still says the weight
  stays until every set reaches the range. A scheme of the lifter's own becomes the range (no
  range declared, three or more working sets within one rep of each other under the zone, the
  session before it not in the zone: 5,5,5,5,4 is one missed rep, not a new plan; the first
  session after a raise is not a scheme). A deload asks two reps over the best set, the bottom of
  the range at most — never eight reps at nine tenths of a single.
- **The plan's rep target was misread.** «3 sets» was three reps; «12×3» (reps × sets, as Arabic
  sheets write it) was three reps — the slot's set count now settles it and it is refused without
  one; «RIR 2», «10 max», «30٪», a load («20kg», «10 كيلو»), a time in either script («30 ثانيه»,
  «1 hour», «30″») and a calorie count now read as «not a count of reps», where nothing is
  prescribed and the plan stays the instruction; «8~12» and «8 حتى 12» are ranges.
- **The plan's set count is a count of WORKING sets.** Warm-up rows pushed planned sets off the
  card; a set the plan does not ask for decided whether the plan was met.
- **Bodyweight** under a DECLARED range stops at its top: the next step is added load, which is
  the lifter's call, so nothing is prescribed. With no declared range it keeps climbing.
- **The day card kept a stale target.** A session logged or deleted on the exercise page and
  reached by Back, or the unit switch, left the old figure: an untouched, unlogged card is now
  asked again on every render (a card with typing on it, or a logged one, keeps its state).
- **Sources are named truly.** A deload's back-off row that would now be heavier comes down with it
  and is marked prescribed; a set added under rows that hint a figure the lifter TYPED keeps that
  source (`phCarry`) — its ✓ said «the suggested numbers» of a weight the lifter chose.
- **The lines cite the range they speak of** — «(8–12)» — except on the run when the plan block
  above already prints it. In a left-to-right isolate, written `\u2066…\u2069` in the source and
  never as the invisible character: measured in the Arabic line, a bare «8–12» is drawn «12–8».
  An editing tool turned the escape into the invisible character three times while this was
  written, and nothing a test can see changes — so contract 81 refuses a literal bidi control
  character in any shipped file.
- **«Next time» states each row** when they differ («60 KG × 12 · 12 · 10»: a lifter who did
  twelves must not read «× 10»), reps alone at bodyweight, and is asked about TODAY when the
  newest session is old (three weeks on: repeat).
- **The first-time sentence** names no weight (it is also said of a push-up), is said once per
  RANGE per page (a 6–8 card is not answered by a sentence about 8–12), and names no count for a
  core exercise with no declared target (a plank is held, not counted).

Refuted, no action: a pair of «top» sessions a year apart still raises (the newest is recent, and
no source gives a window); a half-typed Save taking its other figure from the ghost (v375's rule,
unchanged — the ghost is now the target); the session sheet still prefills last time; «first
time» on a past day; `NXT` being reassignable; a determinism property.

**Beside the rule.** The planner offers «تعديل المجموعات والتكرارات» on every slot that has
exercises — until now only an imported plan could carry a rep range, so a plan built by hand could
not declare one. `.sd-card-actions` wraps: a pre-existing overflow, measured at 320 px (the row
258 px, its content 283–297 px). Eight `sug_*` keys left both dictionaries with the card;
`sd_take_sug` and thirteen `nxt_*` keys arrived. Three dead guards found while writing the plants
were removed rather than left untestable.

**Tests.** Contract 81 holds the agreement (both screens ask `nxtFor`, neither reads «last time»,
nine states each with its line, the rule pure and sliceable, the old card gone, the planner's
door, the two CSS facts, no literal bidi control character in a shipped file). `scripts/test-next-target.js` (new) runs the rule bare: 87 histories to
their target, 79 rep targets read or refused, and a 49,600-case grid of properties — a raise is
one step, on the plate grid and loadable with real plates; a deload is 8.3–16.7% and needs three
sessions; a hold returns the stored kilograms untouched; one rep at a time. Both dictionaries are
checked with the real words (the citation present, isolated, and gone where the range is on
screen). `scripts/test-next-target-ui.js` (new, 25 cases in AR/dark and EN/light) drives the two
screens the way a thumb does. Re-pinned: `test-run-home-ui.js`, `test-convenience-ui.js`,
`test-i18n.js`.

**Fail first.** 51 plants on the first build and 109 on the review fixes (63 against the rule, its
dictionary lines and the source text, 46 against the two screens), every one in memory with the
repo bytes unchanged, every one caught. One was MISSED on its first run, and that was the finding: the «timed
plan target» case used a bodyweight history, where the review's own rule (nothing prescribed at
the top of a declared range) made the wrong reading print the same rows — the check could no
longer fail, and its history is now a loaded one. One check exists only because of a measurement:
a string comparison cannot see bidi reordering, so the DRAWN order of the cited range is measured
on the glyphs; its plant removes the isolates from the app AND from the expected string, and only
that measurement fails, in Arabic only.

**Gate.** `npm run verify`: the 81 contracts hold, ESLint clean, 35 suites passed · 0 failed (wall 237 s, --jobs 3).

**Fingerprint against v433a** (`diff v433a v434a`): sheets 128/128 identical; views 176/184, the differences all the version label. The net's cells are an EMPTY install — no card on the day page, no slot in the planner — so the surfaces this release changes are held by the new suite, and were looked at in real screenshots (375 px AR/dark, 320 px EN/light).

**Accepted limits, recorded.** The guided run's own state is not re-asked while the run is up (it
is rebuilt from the sessions on entry; only the day card is asked again on every render). There
is no switch to turn the targets off: the figure is a ghost, and typing is the override. The
session sheet opened from the exercise page still prefills last time's numbers. The rule knows
nothing of RPE or RIR, tempo or supersets, and an exercise logged under a plan target it cannot
read gets no target at all. At 320 px the day card's two buttons sit on two rows.

## v433 — typed work and stored rows are not lost to one press

**The owner: «كمل بشرط الأحسن اللي تنفّذه».** The data-safety half of what the two vendored UI
skills found when they were applied to the app (v432 was the motion half). Three losses, each one
press wide, and a batch of names, caps and error sentences.

**A sheet that holds unsaved typing is no longer thrown away without a word.** Six doors closed
it: the backdrop, the X (and the session sheet's labelled Cancel), Escape (the sheet's trap and
the global handler behind it), the drag, and Back. Each now asks `requestClose()` /
`dirtyRefusal()` in js/ui.js, and a sheet says whether it is dirty through `openModal(html,
{ guardDirty })`. A question in a dialog was not possible — there is one `#modal-root`, so the
dialog would destroy the sheet it asks about — so the FIRST press is refused and says why in a
toast (`sheet_dirty_close`), and a second press, while that toast is still what the screen
shows, closes. Code closes (a Save, a hand-over, an owner change) call `closeModal()` and are
never asked. Four sheets say so: the session sheet (dirty = differs from what it opened with — it
is PRE-FILLED from the last session), the recipe editor (what a Save would store; a saved recipe
or a chooser's dish opened untouched is clean, a lone import draft is dirty from the start), the
meal editor, and the manual-food sheet (anything typed).

**What the review changed in that design** (four lenses, each finding re-derived by a skeptic: 31
findings, 23 confirmed, 8 refuted). The warning had a 5 s clock: a screen-reader or switch user
could miss it every time and be warned for ever, so the instruction is now a STICKY toast with no
timer, withdrawn when it is answered, when the sheet changes (typing, or a control pressed — the
warning was about the sheet as it was) or when the sheet leaves (`dirtyUnsay()`; it also used to
stay on screen for seconds after the sheet it spoke of had gone). A press sooner than
`DIRTY_REFLEX` (400 ms) is the same press twice and is ignored; so is the auto-repeat of a HELD
Escape or Enter, which arrived past the reflex window and answered its own warning. The toast
`holds-sheet`: the sheet makes room for it as it does for an Undo, because a toast that stands
until answered must not lie on the Save it is the alternative to. A refused drag springs back
through `.settling` (`dragToDismiss(el, onDismiss, mayDismiss)`), and the rise is pinned off
inline once a finger has moved the sheet — on a fresh sheet dropping `.settling` replayed the
whole 400 ms entrance. A refused close also cancels a recipe Save that was waiting on a figure:
since v420 a saved recipe is published, and it must not land by itself a second after the user
pressed a way out. `goBack()` answers true after a refusal (false would exit the APK).

**Two deletes are one undoable write each.** The trash on a weight entry (`DB.bodyweight.remove`:
the ledger holds that ONE row, never the array) and the trash on an exercise of a plan day
(`DB.plan.removeExerciseFromSlot`: the whole plan, as `removeSlot` is) are `changeSlice` writes;
their handlers offer the Undo. `applyConvenienceUndo` keeps the typed sets for these two labels
(`keepDrafts`): the Undo sits on the page where sets are being typed, and it wiped them — the
cards beside it, and (the review) the removed card's own draft, which the handler now keeps while
the removal is undoable. **The notification log** is device-local, outside the blob, so no Undo
can bring it back: its clear asks through `confirmDialog`, and a confirm dialog is now NAMED by
its question (`.confirm-title` → `aria-labelledby`; every confirm opened as «dialog» and nothing
else).

**Names, caps, keyboards, focus.** `aria-label` on nine placeholder-only inputs and the chat's
icon-only send; `inputmode="decimal"` on the two portion fields; `maxlength` on eight free-text
names (exercise 100, workout 80, supplement and dose 40 — the reminder's dose name is 40 —
manual and saved food 80, unit 24, cardio type 40); `role="alert"` on three error regions, which
are cleared before each write so a repeated error is announced; `[autofocus]` on a NEW exercise
or supplement only — an edit opens on the dialog and raises no keyboard — with the exercise
editor's unconditional 60 ms focus removed and the food editor's kept for a new food and guarded
(it takes the caret only from the dialog: v432's lesson); the AI edit fields' focus on
`--border-focus` with the app-wide ring back (their `outline: none` outranked it);
`<html translate="no">`.

**Errors that say what to do next.** `img_error`, `ai_err_too_large`, `cardio_sched_limit`,
`voice_no_mic`, `remind_test_failed` and `sync_restore_failed` carry a cause and one step, and
the long ones stay 4 s (a plain toast honours `opts.duration`). The failed backup copy offers
«أعد المحاولة» ON its toast: the Settings row a first draft named exists only while the last
write is still failed. The reminder test no longer paints «could not send» over the gate's own
refusal. And «تعذّرت الاستعادة. بياناتك لم تتغيّر» is now true: `Cloud.restoreRecovery()` swapped
the rescue slot BEFORE the import, so a restore that failed had already overwritten the one copy
it was restoring, and a second tap «restored» the current data — the slot is written back.

**Accepted limits, recorded.** A dialog that REPLACES a dirty sheet still destroys it (the
save-failed alert, a held dialog, the meal editor's own Delete confirm then Cancel). The Undo of a
weight delete closes the weight sheet, as the shopping list's does. A plan Undo goes STALE after
any raw plan write. An Undo raised over an open sheet is not reachable by Tab (the sheet's focus
trap; true of the shopping list's since it shipped). On the web the reminder test's own toast
still follows the gate's.

**Tests.** Contract 80 holds the wiring (the six doors, the fail-open guard, the sticky
instruction and its withdrawal, the held-key rule, the four guarded sheets, the two changeSlice
writes and their handlers, `keepDrafts`, the question before the log clear, focus on new only,
the attribute batch, the toast lives). `scripts/test-data-safety-ui.js` (new, 22 cases) drives
the doors the way a thumb does — a click, a key, Back, a mouse drag on a fresh sheet. Node cases
in `test-convenience.js` (the weight row and the plan removal: write, Undo byte for byte, STALE,
quota) and `test-multi-window.js` (a failed restore keeps the rescue copy); B23 now asserts both
ways a waiting Save must die (a refused close, and a close by code).

**Fail first.** 56 plants in memory over two rounds (33 on the first build, 23 on the review fixes), every one caught by contract 80 and/or a suite with the repo bytes unchanged. One assertion was found VACUOUS by its own plant and rewritten: «the toast does not lie on Save» was a hit-test, and a plain toast lets taps through — it is now a rectangle overlap (measured without the room: the toast at y 691–732 on Save at 694–738).

**Gate.** `npm run verify`: the 80 contracts hold, ESLint clean, 33 suites passed · 0 failed (wall 239 s, --jobs 3).

**Fingerprint against v432b** (`diff v432b v433a`): views 176/184 identical, the differences all the version label; sheets 90/128, every difference one this release declares — the confirm dialogs named by their question (and the title ids after them renumbered), `role="alert"` on three error regions, `inputmode` on the two portion fields, and the focus styles of the edit sheets that no longer open on their name field.

## v432 — the arrival rests inside half a second

**The owner, after the two vendored UI skills were applied to the app rule by rule and every
verdict re-derived by an independent skeptic: «كمل بشرط الأحسن اللي تنفّذه».** The best of the
motion findings, in one release; the data-safety ones (a dirty sheet dismissed without a
question; three silent deletes) follow in v433.

**What was measured before.** In the running app (375 px, normal motion, real clock): a child
screen rested at 5 × 140 + 400 = 1,100 ms after it was opened, a tab switch at 700, Back to
Home at 1,100 (a return took the ceremonial step because only a move between two tabs carried
a direction), and the last card of a screen was hit-testable at 15 ms while invisible — half
visible at 404–658 ms, fully at 623–894. The synchronous render was 35–230 ms: the wait was
written in the tokens, not in the work. The tab glyph's press pulse was a literal 500 ms, so
it was still swelling after the screen had landed; Home's three figures counted up from 0 for
600 ms on EVERY render (a water tap, a sync); a sheet that handed over to another replayed the
scrim from clear and the rise from the floor; 24 pressables had no press feedback at all.

**The numbers.** `--stagger` 140 → 50 ms, `--stagger-fast` 60 → 30 ms, the arrival card on
`--dur-fast` (260 ms) instead of `--dur-base` (400) — the design literature's budget is 30–80 ms a
step, the group under about 300 ms, a plain UI entrance under 300 ms; the sheets keep 400 (a
drawer's band is 200–500). The spec's 140 ms was the owner's own design document; it was kept
as his decision until he asked for smoothness and the measurement put the slowest thing in the
app on that one token. A Back (`goBack()`) and a tap on the lit tab now take the fast step
(`VltMotion.stagger(el, dir, drop, fast)`; the intent travels as `opts.fast`, set by `goBack()` and
the bottom-nav tap, never read off `fromPop` — the boot and the widget quick action pass
`fromPop` only to keep the history flat and those are deliberate openings). The pulse runs
`--dur-fast` in CSS and in its timer. `openModal` marks an overlay that replaces one still in the
root — open OR leaving — `.vlt-swap` (no `overlayIn`, no `sheetUp`; a fresh sheet still rises):
the app's own handovers call `closeModal()` first and open in the same tick, so a leaving overlay
has to count, which the review caught. The count-up runs once per arrival (`__vltArriving`); a
re-render writes the figure; behind the splash door Home writes the figures and hands the count
to the drop (`window.__vltSplashCount`, played by `stagger()` on the drop) — the cold launch is
the one arrival the user watches, and it counted to nobody. 23 classes joined the global
`:active` rule (`button.schedule-prev-row` by tag: the planner's preview rows wear the class as
plain divs; the colour swatch left out, its selected state being a 1.08 scale). The keyboard
handler's «already visible» guard now counts the shell's inset (the scrollport starts below it).

**Two findings from the other skill rode along.** The status-bar inset moved from `.main` to
`.app`: inside the scroller, Chrome measured a sticky top bar from the padding edge, so a
`.detail-top` scrolled past the inset pinned at y=0 — under the clock on a phone that reports a
top inset (the APK from Android 15, an iPhone home-screen install); on the shell the scrollport
itself starts below the bar. And `color-scheme` is declared per theme on `body` (the two
input-only lines are gone): an EMPTY native checkbox (#mf-keep, the meal editor's favourite,
the import's keep-exceptions) fell back to the browser's white on the dark surface.

**Measured after.** A child screen rests at 410–510 ms, a tab switch at 410–546, Back to Home at
410; the last card is half-visible at 173–280 ms and fully at 279–414. The ✓ on a set, the
add-set and Next re-renders, the toasts and the sheets are unchanged.

**Tests.** Contract 79 holds the budget as arithmetic over the tokens (5 steps + one card ≤ 600 ms
for a deliberate opening, ≤ 500 for the fast step; the fast branch in motion.js and app.js; the
pulse and the handover on tokens). `scripts/test-arrival-ui.js` (new, 18 cases) reads the delay
and duration the arriving cards were given at the instant they arrived: a deliberate opening,
Back, the lit tab, a tab switch with the glyph's press, the handover swap (open over open, and
closeModal() then open) against a fresh rise, the count-up once per arrival and behind the door,
the inset on the shell with a sticky bar below it, color-scheme following the theme. Fourteen
plants in memory, every one caught by the contract and/or the suite (the step back to 140, the
card back to 400, the fast branch dropped in motion.js and in app.js and in goBack, the swap class,
the swap rule, the swap blind to a leaving overlay, the count-up on every render, the count behind
the shut door, the drop not playing it, the inset back in the scroller, color-scheme off the body,
the pulse back to a literal). Three independent reviewers read the diff before the gate
(correctness, the app's laws, accessibility/RTL/both themes); their confirmed findings — the swap
that never fired on the app's own handover, the count behind the door, the press on the planner's
preview divs and on the selected swatch, the inset the keyboard guard ignored, `fromPop` read as
intent — are the fixes above. The gate then caught a fourth in the editor's own B12 case: the recipe
editor's deferred name focus (60 ms past the open) stole the caret from a row opened at once over a
swapped-in sheet — a sheet that does not rise is tappable at once — and it now takes the caret only
from the dialog.

**Gate.** `npm run verify`: the 79 contracts hold, ESLint clean, 32 suites passed · 0 failed (16 node, 15 browser pooled three at a time, test-startup alone; wall 209 s). The fourteen plants in memory were each caught by the contract and/or the suite with the repo bytes unchanged; the focus guard's own proof is the gate run that failed before it (B12: `f: undefined, caret: 0`).

**Fingerprint against v431a** (`node scripts/fingerprint-net.js diff v431a v432b`): sheets 128/128 cells identical (9,484 elements compared); views 176/184 identical (17,020 elements) with the 24 differences all Home's version label «VAULT · v431» and the four whole-page accessible-name cells that carry it. No other screen, sheet or dialog moved.

## v431 — the guided run's Prev/Next on the page floor; the keyboard no longer crowds it

**The owner, on `.run-nav` with a screenshot: «خليها ثابتة بأسفل الصفحة لا تتحرك بتحريك الصفحة،
وحل مشكلة التزاحم اللي بتصير لما يفتح الكيبورد».** Prev/Next sat at the end of the content, so
they scrolled away on a long exercise and landed somewhere else on every short one.

**The floor bar.** `.run-nav` is STICKY in the view, not fixed: still a block in the flow, so
the rest bar stays above it by source order, the DOM and contract 25 are untouched, and nothing
reserves padding. On top of that: the view is a column at least as tall as the scroller and
`margin-top: auto` takes the bar to its end on a short exercise (a bottom-sticky element only
pulls up, never pushes down); the scroller's and the view's bottom padding go, because Chrome
measures sticky from the padding edge and those 28 px left a strip under the bar and a jump at
the end of the scroll; the bar paints `--bg` edge to edge under a hairline, so rows pass behind
it. `--run-nav-h` is its whole height, and the three things that must clear it read that one
figure: the live rest bar (stuck and at rest in the same place, 8 px above), the toast (16 px
keeps Undo's downward halo off Next) and `scroll-padding-bottom` on the scroller. The bar
refuses the arrival stagger as chrome does. `:has()` degrades under WebView 105: the bar still
sticks, it just follows a short exercise.

**The keyboard.** Measured at 375×460: the floor bar and a pinned rest bar would take 150 px of
what is left. While `body.keyboard-open` the bar steps aside as the tab bar does, and the rest
bar returns to its place in the flow with its clock running. The second defect was older: the
quick-adjust strip is drawn UNDER the row on focus, and the focus handler measured only the
field, so a field just clear of the keyboard left the strip behind it (506 px of 460 on the last
row). `keepFieldInView` now brings the strip with its field, counts the scroller's reserved
floor, and runs again when the keyboard lands, because a slow keyboard arrives after the 320 ms
timer has already looked.

**Tests.** `scripts/test-run-home-ui.js` gains two cases: the floor (on the floor, edge to edge,
unmoved scrolled and at the end of the scroll, a short exercise at 375×1100, the rest bar above
it in one place, a toast above both) and the keyboard (bar gone, rest in the flow, the last row's
strip above the fold, the bar back on the floor after). Seven plants in memory, all caught: the
bar not sticky, no `margin-top: auto`, the scroller's padding kept, the rest bar on its old
anchor, the bar or the pinned rest left up with the keyboard, the strip not followed. Gate:
contracts, ESLint and 31 suites green (248 s, --jobs 3). Fingerprint against v428a: views 176/184
with Home's version label the only change, sheets 124/128 with only v430's recipe editor; no other screen moved.

## v430 — the recipe editor's totals bar, in order

**The owner, on the bar under the ingredients, with a screenshot: «عيد تصميم هذي الواجهة
اجعلها أرتب وأسهل للاستخدام».** v411's bar put a bare servings stepper («− ١ +», nothing saying
what it counts) at one edge with empty room beside it, a two-reading toggle («للحصّة» /
«للوصفة») beside it past one serving, and the four figures as one run of text under it.

**Three lines now, the same height in every state.** The SERVINGS ROW: the caption «عدد الحصص»
at the start and ONE joined stepper at the end (v429's strip language: one border, hairlines
inside, the field borderless between the buttons). One CAPTION line: «لكلّ حصّة», and past one
serving «· الوصفة كاملة ٥٢٠ سعرة» beside it. The GRID: four cells, each figure over its name —
kcal wider and in the accent (the number logging writes), protein, carbs, fat — on one line
box so the four names sit level. The toggle is gone: per serving and the whole recipe's kcal
are on screen at once (`rec_total` and `rec_view_group` deleted; `rec_bar_per`,
`rec_bar_whole` new). With the keyboard up the bar folds to the grid (`.rec-tight`).

**Tests.** `scripts/test-convenience-ui.js` B13 now pins the caption at one serving and with
the whole recipe past it, the visible «عدد الحصص», no toggle, the height kept, every cell per
serving; B14 pins the bar at 340 and 320 px, normal and larger text, with four-digit figures
(1,234 kcal, 123.4 g): nothing out of the bar, no figure out of its cell, the caption on one
line. Gate: contracts, ESLint and 31 suites green (257 s, --jobs 3).

## v429 — the quick-adjust bar rebuilt: one joined strip, no card

**The owner, on v427's bar with two screenshots: «عيد التصميم جذريا».** Both pictures showed
the complaint this app keeps getting — the box did not fit what was in it: the reps bar was
two 44 px buttons in the corner of a 340 px card, and the weight bar wrapped so «الأقراص» sat
alone on a second line under five steps.

**Now there is no card.** The steps are ONE joined strip that fills the row — equal cells
split by hairlines, the strip's own border making it one control, the lowering steps in the
dim ink and the raising ones in full. Reps: two halves, «−1» and «+1», each half the row.
Weight: five cells and, beside them, the plate button as a square of the strip's height (the
barbell glyph, named «الأقراص» by its label and title) — one line at 320 px with «خطّ أكبر».
Cells are 44 px tall inside the 1 px border, so no halo is needed; behaviour is unchanged
(the same steps, the ghost as the base, focus kept, nothing committed).

**Tests.** `scripts/test-run-home-ui.js` reads a glyph-only button's face from its label and
accepts a cell 44 px tall by itself as reachable; its fit case (375 and 320 px, normal and
larger text: nothing cut, nothing out of the bar, every button ≥ 44 px) passes on the new
layout. Gate: contracts, ESLint and 31 suites green (259 s, --jobs 3).

## v428 — THE BODY plate says which muscles are ready

**From the same pasted UX prompt as v427, the third item the owner kept:** a three-tier
readiness per muscle (fatigued under 24 h, recovering 24–48 h, fresh after), with the last
session a tap away. Left out on purpose: the prompt's «recommended exercises» — the app
records and transcribes, it does not advise, and the muscle screen already lists what he did.

**The word under each well.** THE BODY plate's six muscle wells keep their last-7-days
count and fill (they answer «how much»); under the name each gains ONE word that answers
«when»: «متعبة» when the muscle's last session is today, «تتعافى» when yesterday, «جاهزة»
from two days on — read by the CALENDAR DAY, not the hour (sessions carry a day; «I trained
yesterday» means yesterday at 20:00 as much as at 08:00), from the whole history, not the
window (a muscle trained ten days ago reads «جاهزة» beside a zero count). A muscle never
trained shows nothing — an empty well is already a hole, and «جاهزة» for a muscle with no
history would be a claim. No legend: three words that explain themselves. The state is a
word and a token, never a traffic-light palette: the waiting states in `--text-mute`, the
one actionable state in `--accent-text`; the well's `aria-label` ends with it. The muscle
screen gains one line under «n sessions logged»: the word and «آخر جلسة: الأحد ٢٧ سبتمبر».
`muscleReadiness(lastDate, now)` and `muscleReadinessWord(state)` are pure, top-level, and
pinned by a new node suite (`scripts/test-muscle-readiness.js`).

**Measured before the words were chosen.** At 340 px under «خطّ أكبر» a well is 41 px wide
and the word is 12 px bold: Arabic «تتعافى» measures 34.1 px — it fits with 7 px to spare.
The spec's English did not fit anywhere: «Fatigued» 47.8 px and «Recovering» 61.4 px (43.8 /
56.2 even at the 11 px floor), over the cell at 340 AND at 375 (46.8 px), neighbours touching
— so the English words are «Tired / Sore / Ready» (the dictionary line carries the figures).
The suite pins every word whole in its cell at 340 and 375, normal and larger, one line, no
two words touching, and the caption/hint still on one line.

**Tests.** `scripts/test-program-ui.js` gains the readiness case at its fixed clock (Chest
today, Back yesterday, Legs four days, Arms the 48-hour edge, Core ten days with a zero count,
Shoulders never) and the muscle screen's line; 16 plants in memory, all caught (the day start
dropped, a future day as fresh, the state read inside the window only, the count windowed
by mistake, the word in the wrong token, the word one size too big).

Gate: all contracts, lint, 31 suites (pooled, 240 s, no retry) — `scripts/test-muscle-readiness.js` joined the pool.

Fingerprint net, v427 → v428: the sheets lane 128/128 identical; the views lane 176/184 — the eight Home cells whose only difference is the footer version label. The matrix renders the EMPTY state, where no muscle has a session and so no well draws a word; the word is pinned by the Program suite at its fixed clock instead.

## v427 — the guided run: a quick-adjust bar under the set you are typing, and a plate calculator

**The owner, 2026-10-30, pasted a generic «UX overhaul» prompt and asked what was worth
taking from it.** Read against the app, most of its twelve items already existed (the
floating rest bar that follows you, the ghost figures of last time, Undo on every delete, the
save centre's sync states, the portion multiplier on every AI card, the one buzzer and its
Settings switch, the PR toast) or contradicted the app's own laws (a gold badge against the one
accent colour; floating «pills» against the no-capsule contract; meal slots the food log does
not have; a staged «calculating…» progress for a single request). Two were real and he chose
them: «خطط لها بشكل صحيح ونفذها».

**The quick-adjust bar.** Focus a set's reps or weight field in the guided run and one bar
slides in directly UNDER that row — in the page's flow, never fixed over the keyboard, never
colliding with the sticky rest bar: for weight, five S-size buttons in the bar's own unit
(kg: −2.5 −1 +1 +2.5 +5; lb: −5 −2.5 +2.5 +5 +10) and «الأقراص»; for reps, «−1» «+1» alone.
A tap adds to the field's value — or to its GHOST when the field is empty, so «+2.5» on an
untouched set means «last time plus 2.5», which is what a lifter means — clamped at zero,
weight on the unit's 0.5 step, reps whole; the field keeps focus and the keyboard stays
(`pointerdown`/`mousedown` are prevented on the bar), and NOTHING is committed: the ✓ and the
blur-commit stay the only writers (v296's law). The bar moves to the next row you focus and
leaves 120 ms after focus goes elsewhere. The gaps between its buttons are 10 px, not 8: two
4 px halos meeting at exactly 8 px made the 44 px hit-test a matter of pixel snapping.

**The plate calculator (`openPlateCalc`).** From the bar's «الأقراص»: a sheet with the target
weight (editable), the bar as a segmented choice (kg 20/15/10, lb 45/35; remembered for the
session, no new pref), and the plates PER SIDE walked greedily from the largest (kg 25, 20, 15,
10, 5, 2.5, 1.25; lb 45, 35, 25, 10, 5, 2.5) drawn as rounded RECTANGLES whose height grows
with the weight — the app has no circles — with the line «لكل جهة: 20 + 2.5» for a screen
reader, the total under the bar, and, when the weight cannot be loaded exactly, the NEAREST
loadable weight below with the shortfall named («الأقرب: ٦٠ كغ (ناقص ١)»); lighter than the
bar and the bar alone each have their line. «استخدم هذا الوزن» writes the loaded weight into
the focused field through the same path as the bar. `platesPerSide` and `runAdjustValue` are
pure top-level functions, pinned by a new node suite (`scripts/test-plates.js`, 39 rows: the
greedy walk over both racks — 200 kg over a 20 bar is 25+25+25+15, which the suite corrected
in the builder's own expectation — the nearest-below rule, the bar-only and under-bar cases,
the clamp and the 0.5 step). The sheet joins the fingerprint net (`plate-calc`, the end of the
list). `unit_kg`/`unit_lb` are new keys: the aria-labels needed a unit WORD the dictionary
lacked.

**Tests.** `scripts/test-run-home-ui.js` gains six cases (the bar's contents per field and per
unit, the ghost as the base, focus kept and nothing committed, the clamp, the bar moving
between rows and leaving on blur, the sheet's per-side line, the nearest line, «استخدم هذا
الوزن», 375/320 with «خطّ أكبر» at ≥ 44 px a button); 18 plants in memory, all caught — two of
them the project's own contracts caught on the way (66 refused a comment naming the
conversion constant).

Gate: all contracts, lint, 30 suites (pooled, 240 s, no retry) — `scripts/test-plates.js` joined the pool.

Fingerprint net, v426 → v427: the sheets lane 126/128 — the two cells are the NEW `plate-calc` sheet (one per context), nothing else; the views lane 184/184 identical — the run screen is captured in its fallback state and the bar exists only while a set field has focus.

## v426 — the schedule import's Save never demands what the user already did

**The owner, 2026-10-21, after reading his programme from photos: «بعد ما سجلت تماريني من صور وكل
شي كامل وصحيح بدي اعمل حفظ بتطلع لي رساله سمِّ كل يوم وكل تمرين واربطه بالمكتبه …والخ. انا عامل
كل هذي الاشياء اصلا. راجع المشكله وحلها وما تخلي هاي الشي الزامي واذا التمرين اصلا مش موجود حطه
جديد».** Read against the code, the refusal came from any one of: a row whose exercise was
not linked (the review's `match()` links a library exercise only on an EXACT folded name, so
most AI-read rows arrived unlinked and every one needed a tap — one missed anywhere refused
the whole save); the same exercise twice in one workout (a superset, or two rows resolving to
one library exercise); sets typed as anything but a whole number 1–20; an empty day name —
all answered by the one generic `pi_invalid` paragraph that pointed nowhere.

**Now (js/storage.js `DB.plan.importImagePlan`, js/app.js the import sheet).** An unlinked row
is a NEW exercise: the review preselects «إضافة كتمرين جديد» (category «أخرى», the category
select shown) for every name the library does not hold, and the store treats `''` or an
unknown id the same way; a new name that equals a library name by `DB.search.fold`
(hamza, ta-marbuta, diacritics, case — «بنش برس» and «بِنش بَرس» are one) reuses that
exercise. A repeated exercise in one workout is MERGED, never refused: sets summed (capped
at 20, the plan's own ceiling), reps the first non-empty, notes joined with « · » and the
second occurrence noted «ورد مرتين في الجدول» (the sheet appends it to a COPY of the draft
before Save, so a refused save leaves the review as drawn); the merged row keeps the first
one's place. What still refuses says WHERE: the store answers `{ reason: 'invalid', at: { day,
row, field } }` (1-based) and the sheet shows ONE line — «سمِّ يوم التمرين {n}.», «اليوم {n}:
تمرين بلا اسم.», «اليوم {n}، التمرين {m}: المجموعات عدد من ١ إلى ٢٠، أو فارغة.», «حدد أيام
التدريب.» — and puts the cursor on that field; the generic line is reworded to drop the two
demands that are no longer true. The atomic write and the `changed`/`storage` answers are
unchanged; logged sessions untouched.

**Tests.** `scripts/test-plan-import.js`'s store block: unlinked rows saved as custom/Other,
the fold reuse in three Arabic forms, the merge (sum, first reps, joined notes, position, the
20 cap, survival of a reload), every `at` shape, refusals leaving plan and library untouched.
`scripts/test-plan-import-ui.js` cases 14–18: the select reads «new» with no tap, Save opens
the planner and the exercise exists, a library pair and a same-fold new pair each save as one
row with the note, a cleared day name / a cleared row name / sets «ab» / no weekday each show
their own line with the figure filled and the cursor on the field. 31 plants in the first
round and 5 on the final bytes, all caught.

**Built fast on the owner's word** («استعجل»): one builder, its own suites and plants, the
gate once; the fingerprint net ran after the push (the review state it changes is not a cell
of the net; the picker cell is untouched) and its line follows below.

Gate: all contracts, lint, 29 suites (pooled, 246 s, no retry).

Fingerprint net, v425 → v426 (run after the push — the owner pressed for the release): the sheets lane 126/126 identical; the views lane 176/184, the eight Home cells whose only difference is the footer version label. Nothing moved — the change lives in the review state the net does not capture, and in storage.

## v425 — real sections instead of «البقالة», a «+» on every section, and a recipe that keeps its clip

**The owner, 2026-10-21, three messages on the morning v423 and v424 went live:** «بعدين قائمه
المشتريات ايش البقاله؟ احذفها» — what is «البقالة»? delete it; «وخلي العنوان لكل قائمه اوضح وخلي
علامه زائد انو اضيف في مثلا قائمه الخضار» — clearer headings, and a plus to add straight into,
say, the vegetables; and «لما اكون داخل على الوصفات ويكون فيه وصفه طلعتها بالذكاء الاصطناعي من
رابط خلي الرابط هذا بالوصفه عشان اقدر اشوف الوصفه من المقطع» — a recipe read from a link keeps
the link.

**«البقالة» is gone.** The word means a corner shop, not a department, and it hid rice, sugar,
oil, pasta, spices, cans, legumes, nuts and tea under one sign that told him nothing. Its items
now sit under four signs a store actually hangs, in the walking order after the bakery: «الأرز
والمكرونة والحبوب» (rice, pasta, flour, oats, the baking shelf), «الزيوت والبهارات والصلصات»
(oils, sugar, salt, every spice, sauces, honey, tahini, jams, olives and pickles, peanut
butter), «المعلبات والبقوليات» (cans, ambient milks and coconut milk, dry legumes, soups,
instant noodles) and «المكسرات والتمور» (nuts, seeds, raisins — and dates, which leave the
produce aisle: a Saudi store signs «التمور» beside the nuts). Tea, coffee and the hot-drink
shelf join «المشروبات». Fifteen departments; a list shows only those with rows. The lexicon's
header writes down every placement the spec left open; the classifier was re-measured on the
same 457 real list items (0 disagreements) and the 100-name table in
`scripts/test-convenience.js` re-expected.

**Clearer headings, and a «+» on each.** Every department with rows now has a heading ROW —
its name at the section-title voice (`--fs-label`, 700, `--text`, the identity layer's bar
tick) and a 36 px «+» at the end (a 44 px halo, labelled «إضافة إلى {القسم}») — drawn for a
lone department too: v423's «no heading over the only group» rule is withdrawn by the owner's
words, because the heading now carries a control. Tapping the «+» opens an inline line at the
end of THAT department — «أضف إلى الخضار والفواكه…» — Enter or «✓» adds the name INTO it and
keeps the line open and focused (several items in a row); Escape closes it and hands focus
back to the «+»; an empty line losing focus closes itself. The row carries `section` (one of
the fifteen, taken by name; an unknown one is dropped, never a refusal); `grouped()` honours
it over the classifier, a merge never moves a row, and the bottom composer still lets the
classifier decide. The fp `shopping` cell changes with it (declared).

**A recipe keeps its clip.** A recipe «استخراج وصفة» read from a YouTube, TikTok or Instagram
link now remembers that link: the draft carries it from the link the user typed (never from
the Worker's answer), `DB.recipes.update` stores it AT CREATION ONLY and only when it passes
`recipeLinkOk` — `https:`, one of the eleven hosts the importer accepts (one list, held equal
to foodai's and the Worker's by `test-plan-import.js`), at most 300 characters; an edit keeps
the original and takes none from a patch; a copy saved from the community or a ready meal has
none; the share payload never carries it (pinned). The recipe's view draws one row above the
servings scaler — the play glyph and «شاهد المقطع على يوتيوب» / «… تيك توك» / «… إنستغرام» by
the host — an `<a target="_blank" rel="noopener noreferrer">` with the escaped link, re-checked
at draw so a synced or imported blob can never put anything but `https://` + those hosts in
the href; a 44 px target, the app's link voice, nothing new in the editor or the picker rows.
«احفظ الكل» on a two-dish link import keeps the link on both. The link survives the v309
client's round trip, the undo ledger and the validator, and `shrSig` ignores it, so a stored
link never makes automatic sharing re-publish.

**How it was built.** Two specs in the owner's words; two builders in sequence (the shopping
list, then the recipe link — they share storage.js, food.js and the convenience suites), each
with every new assertion seen failing on an in-memory plant (23 and 24), each running the
hosting browser suite once on its final bytes; then the gate once. No separate review round
this time — the owner asked for speed («خلصه بسرعه خلال 10 دقائق») — so the next change to
these sheets should start with a reader over this diff.

Gate: all contracts, lint, 29 suites (pooled, 245 s, no retry).

Fingerprint net, v424 → v425: the sheets lane 124/126 — the `shopping` cell in both contexts (the heading rows with their «+» on every department, «Rice» under «الأرز والمكرونة والحبوب») and nothing else — the recipe view is identical because the fixture's recipe has no link; the views lane 176/184 — the eight Home cells whose only difference is the footer's «VAULT · v423 → v424». Nothing else moved.

## v424 — a schedule from several photos, or a PDF

**The owner, 2026-10-21: «بدي يكون في خاصيه استيراد الجدول من صوره اقدر احط مثلا اكثر من صوره
او احط بي دي اف بحد معين طبعا».** The v309 import read ONE photo. A printed programme is
often two or three pages, or a PDF from a coach; now the import takes up to six photos, or
one PDF, and the AI reads them as ONE schedule.

**The Worker first (commit A, deployed as 87a1e05e before the client shipped).** Mode
`workout-plan` takes `pages` — one to six `{mimeType, data}` — or the old `image`, read as
one page, so the live v423 client was served throughout. A PDF (`application/pdf`) travels
whole, unparsed, straight to Google, which reads PDFs natively: it must be ALONE, start with
`JVBERi` (the base64 of `%PDF`) and stay under 8,000,000 base64 characters — six megabytes.
Every page is checked before the budget and the model: the count, the kind, the size, and the
base64 rule the recipe path already uses (the head and tail against the alphabet, no quote or
backslash anywhere, a length divisible by four) — a whole-string regex over eight million
characters costs about 8 ms of the free plan's 10 ms CPU, measured. The model gets the text
part and one `inline_data` per page in the order sent, under `PLAN_SYSTEM` with one new
sentence: the pages are one schedule, read in order; a workout that continues on the next page
is the same workout, never repeated. One budget unit per request whatever the page count.
The log line carries the page count and the kind, never data. Pinned by P1–P11 in
`scripts/test-plan-import.js` (21 plants). The Worker README documents the mode.

**The sheet (js/app.js `openPlanImageImport`).** The file input takes several photos, or a
PDF; the camera adds one photo at a time. Each page lands as a 96 × 96 numbered tile in a
wrapping strip — a PDF as a full-width file row with its name and size — each with a 36 px
remove button on the reading-end corner (a 44 px halo), and the review's «عرض المصدر» shows
every page in order as a tile that opens the page FULL SIZE in the app's lightbox (the tiles
themselves are 192 px copies; the full picture is kept for the lightbox alone). Limits on the phone, before any upload: six photos (the seventh and
after are skipped and said once, `pi_too_many`), a PDF of 6,000,000 bytes — exactly the
Worker's 8,000,000 base64 characters (`pi_pdf_big`); a file that is not a photo or a PDF, or a
«.pdf» whose first bytes are not `%PDF`, refuses the whole pick (`pi_bad_file`); a PDF and
photos replace each other across picks, and ONE pick holding both kinds, or two PDFs, is
refused whole with «اختر صورًا أو ملف PDF واحدًا، لا الاثنين معًا» (nothing half-taken). Each photo still goes
through `processImage` (1800/0.85, then 1600/0.7, ≤ 1,400,000); the PDF is read whole with
`FileReader` — no PDF library, no new dependency. «قراءة الجدول» posts the OLD shape for one
photo (an old Worker still serves it) and `pages` for more or a PDF; a 400 «no input» with no
code on `pages` is an old Worker, read as «غير متاحة حاليًا» with no retry. The sheet's
abort is 45 s for one photo and 85 s for more or a PDF — past the Worker's three attempts of
25 s, under foodai's 90 s deadline (pinned from the three sources by test-plan-import.js). The hint reads «حتى ٦ صور أو ملف PDF واحد (حتى ٦ ميغابايت)
في كل مرة: حتى ١٤ يوم تمرين، و٢٠ تمرينًا في كل يوم.» `pi_photo` and `.plan-import-photo`
are gone (no reader left).

**Tests.** `scripts/test-plan-import-ui.js` is new (13 cases × AR/dark + EN/light, ~11 s): the
input takes several files, the numbered tiles, remove and re-add keeping order, seven files
→ six tiles and the message, a PDF row with its escaped name and size, a 7 MB PDF refused, a
«.txt» and a fake «.pdf» refused, the source showing every page, the wire shape for one
photo (`image`), two photos (`pages`, each tile's JPEG in strip order) and a PDF, an old
Worker's refusal read as «not available», the strip at 375 px (tiles wrap, 44 px remove
targets, ellipsised file name, the RTL corners). Every assertion seen failing on an in-memory
plant (29 plants; two RTL plants fail in the Arabic pass only, as they should). The PNGs and
the PDF are built in memory by the suite.

**How it was built.** A written spec; the Worker builder and the client builder in parallel on
disjoint files (the protocol fixed by the spec); the Worker deployed between the two commits;
one reviewer over the whole, read-only; the gate once.

**The review (one reader over both halves, read-only) confirmed four things, all fixed before the
release:** the review's «عرض المصدر» had become 96 px cover-cropped tiles nobody could check a
schedule against — v309 showed the photo at 320 px — so a tile now opens the page full size in
the lightbox; the sheet's 75 s abort for pages equalled the Worker's 3 × 25 s of model time, so a
third-attempt answer was always thrown away (85 s now, pinned against the Worker's own constants);
a single pick holding photos AND a PDF, or two PDFs, dropped pages silently (refused whole now);
every review redraw re-serialised up to 8.4 M characters of full-size pictures into 96 px tiles
(192 px copies now). Accepted and recorded: a page's base64 is checked the recipe way (head,
tail, no quote, length % 4) rather than whole — a photo corrupted only in its middle now spends
a unit and reads «تعذّرت القراءة» instead of being refused first; a second pick ADDS a tile (a
re-taken blurry photo is two pages until one is removed).

Gate: all contracts, lint, 29 suites (pooled, 239 s, no retry, on the final bytes after the review fixes) — the new suite joined the pool.

Fingerprint net, v423 → v424: the sheets lane 124/126 — the `plan-image-import` sheet in both contexts (its new title, hint and pick button), nothing else; the views lane 168/184 — the eight planner cells, where the import entry's text became «استيراد الجدول من صور أو PDF» / "Import a schedule from photos or a PDF" (and its glyph moved with the longer label), and the eight Home cells whose only difference is the footer's «VAULT · v422 → v423». Nothing else moved.

## v423 — the shopping list in the supermarket's own departments, and a recipe poured once

**The owner, 2026-10-17: «اخلي التطبيق يقسم المشتريات للاصناف المعروفه قسم الخضار والفواكه
والخ» and «اخليه ما يكرر الوصفه لما احط وصفه في المشتريات عشان ما احط الوصفه 10 مرات».** A
first draft grouped by nutrition (بقوليات، مكسرات وزيوت…); he corrected it before a line was
built: «لا قصدي الاقسام الي بتكون عاده موجوده بالسوبر ماركت».

**The departments.** The list is drawn as the store is signed, in the order a shopper walks
it: الخضار والفواكه · اللحوم والدواجن · الأسماك والمأكولات البحرية · الألبان والأجبان والبيض ·
المخبوزات · البقالة · المجمّدات · المشروبات · الحلويات والمقرمشات · المنظفات ومستلزمات المنزل ·
العناية الشخصية · أخرى (`SHOPPING_SECTIONS`, `slcat_*`). Only departments with rows are
drawn, and a heading only when MORE THAN ONE has rows — a heading over the only group names
what he can already see. Rows keep their stored order inside a department, and a ticked row
still never moves (the v329 law; a plant that sorted bought rows to the end is caught).

**How a name finds its department (`DB.shopping.sectionOf`).** The calorie catalogue is a
list of dishes and portions, not groceries — «دجاج», «بصل», «خبز», «بيض», «أرز», «ملح» all
missed it by name — so `SHOPPING_LEXICON` (js/catalog.js) holds what people WRITE, by
department, in both scripts, dialect spellings included (matched, never shown; the dialect
scan reads the catalogue and the ready meals, not this). A name is folded (DB.search.fold,
a leading «ال» off each word BEFORE the fold — «ألبان» and «الألبان» both reach dairy — the
FOOD_SYNONYMS table, word breaks including «.», «-», «×», «*», «؟»), then read token by
token: the longest lexicon window (up to three words: «حليب جوز الهند», «زبدة الفول السوداني»)
at the FIRST matching position decides, a plural/dual suffix stripped when the bare word
misses («بصلتين», «بيضتان», «tomatoes»); the freezer's MARKER words (مجمد/مثلج/frozen) win
wherever they stand («دجاج مجمد» → المجمّدات), its item words do not («جبنة بيتزا» stays in
the chiller — the review's catch); English compounds are head-final, so the common ones are
two-word entries (garlic bread, chicken nuggets, vanilla ice cream, coconut milk, peanut
butter); then the catalogue by whole name; then «أخرى». Decisions are written in the
lexicon's header: eggs with the chiller, tuna and sardines in grocery unless «طازج», tea and
coffee in grocery, dates with produce, «زعتر» in grocery but «زعتر أخضر» with produce, unit
words («كيلو», «كيس», «علبة», «كرتون») deliberately absent so «3 أكياس حليب» reads dairy.
Measured on 457 real list items before the review and 470 more by the reviewer; the misses
the review found are fixed and pinned (a 100-name table in both scripts in
`scripts/test-convenience.js`).

**A recipe poured once.** Measured before this was written: pouring the same recipe twice
added 0 rows (names merge), but NOTHING said so — the chip looked the same, the toast read
«أُضيف 0», and bought rows were silently unticked; that is why he tapped ten times. Now a
recipe or meal whose every ingredient is on the list and unbought (`DB.shopping.listedFrom`:
`total > 0 && unticked === total`, by the SAME key the merge uses) shows a disabled chip with
an accent check that reads «<name> — في القائمة»; a row bought or deleted frees it, and
tapping a live chip pours what is missing and unticks what was bought, with a true toast:
«أُضيف {n}», else «أُعيد {n} إلى القائمة» (`relisted`, new in `addNames`), else the generic
«حُدّثت القائمة» for a joined amount, and no toast when nothing changed. Only the glyph node
is swapped on a repaint — the chip's binding is made once. The identity layer's `[disabled]`
rule dims a disabled control; `.sl-chip.added` outranks it by specificity on purpose (the
chip is DONE, not off).

**How it was built — the MEDIUM tier, with one correction.** A written spec, revised to his
words before any code; one builder (lexicon, classifier, sheet, strings, CSS, node + browser
tests, every assertion seen failing on an in-memory plant, 457 items measured) → two review
lenses with a skeptic per finding (confirmed: the freezer rule too wide, the «ال» strip after
the fold, English head-final compounds, lexicon gaps, missing word breaks, a weak aria-label
assertion, an unproven «never moves» line; refuted: a silent pour onto a full list — v422
behaved the same) → one fixer (all addressed, each with a plant). The session died at
midnight with the fixer's final report half-sent; the integrator re-ran every node plant on
the final bytes (22/22 caught), ran the gate, and — the checker agent died with the next
session — checked the fix round himself: 66 names across the seven findings, 0 misses;
listedFrom and relisted as specified; the exact aria-label assertion and the «never moves»
plant in place; 2,000 classifications in 14 ms.

Gate: all contracts, lint, 28 suites (pooled, 240 s, no retry), run once on the final bytes after the session restart.

Fingerprint net, v422 → v423: the sheets lane 124/126 — only the `shopping` cell, in both contexts (the fixture's «Rice 1 kg» now under «البقالة» and «Eggs» under «الألبان والأجبان والبيض», two headings where one flat list was; the recipe chip whose two ingredients are on the list reads `added` and `disabled`). The views lane 176/184: the eight Home cells, whose only difference is the footer's «VAULT · v421 → v422» (each before-capture predates its own release's marker bump). Nothing else moved — Food, the Suggestions page and every other sheet identical.

## v422 — «اقتراحات اليوم» is a door on Food, and a page of its own

**The owner, 2026-10-07, on a screenshot of v421's card: «ما تكون كذا. لا، يكون فقط اسمها
الاقتراحات وبعدها يودّيه لصفحة ثانية يكون فيها خيارات الغدا والفطور والخ، ثم يضغط على الفطور
وتطلع معها الأكلات بشكل منظّم متناسق سهل جميل».** He asked for Claude Design; the session
could not reach it (DesignSync needs a one-time `/design-login` from an interactive
terminal), and offered the three ways, he chose «صمّمها أنت»: the page is designed in the
app's own identity. Everything v421 computes (the three sources, the ready meals, every
ingredient in grams, copies standing in, the sheets) is unchanged; v422 changes where it is
shown.

**The door.** The Food screen draws ONE button where the card was (under the water card, or
under «حدّد هدفك اليومي» with no target): the utensils glyph, «اقتراحات اليوم», and a chevron
toward the reading end — no periods, no rows, no figures, his «فقط اسمها». 52 px, radius 16,
the card surface and its elevation: an accent fill would compete with the setup button above it
(the browser suite compares its background with `--card-bg` at every width and text size).

**The page (`suggestions`, `renderSuggestions` in js/food.js).** The food log's top — the back
arrow (`data-back`) and the bar title, `show-title`, with the real heading as an sr-only h1
(contract 43) — then the calories left today, only when a target exists (`widget_remaining`;
0 past the target, as the ranking reads it), then four cards in the day's order: فطور، غداء،
وجبة خفيفة، عشاء. Each header is a 56 px button (`aria-expanded`, `aria-controls`) with a 36 px
icon tile (meal, utensils, zap, moon — `ICONS` has no sun; sparkle means AI, flame the streak,
droplet water), the period's name, «الآن» on the clock's period only, and a chevron that
turns; tile, name, chip and chevron share one centre line. Radius 16 on the header, 8 on the
tile and the chip (the 2:1 corner law; the spec's 12 was corrected by the builder).

**His flow, exactly.** On arrival all four are closed. A tap unfolds that period's meals under
its header and closes the one open; a second tap closes it. The open period survives a
re-render (a logged serving, a save, an Undo, an approval, a new day) and a Back to the page;
a new arrival — the door again, the Food tab — starts closed (`navigate()` gives every arrival
its own context; `__shrCtx` notices). The open panel lists the WHOLE period (no «show more»
any more), ranked by what fits the calories left, grouped «من وصفاتي» → «من المستخدمين» →
«اقتراحات جاهزة», captions only when more than one group has rows. A period whose list would
start below the fold is brought into view (smooth only without reduced motion), and a tapped
header keeps its place when a long list above it closes. On day one every period unfolds to
ready meals.

**In place, never under a sheet.** `shrPagePaint` repaints the line, the chip, the headers'
state and the open panel only — the headers stay the same nodes, so focus stays. The community
list is pulled when the page opens (Food pulls nothing now) and arrives into the open period
by itself. A repaint — or a whole render, on a new day or a pull's refresh — under an open
sheet replaces the row the sheet was opened from; the sheet's way back
(`__modalReturnFocus`) moves to the row drawn anew, or to its period's header, so closing it
never drops focus to `<body>`. `suggestions` joins `DATE_DERIVED_VIEWS`: a page left on show
overnight is drawn again for the new day.

**Removed:** the card, the period buttons on Food, «عرض المزيد» and its sheet
(`openSharedSuggestions`, gone from `scripts/fp/modals.js`), `sharedCardHtml`, `shrCardOrder`,
`shrPeriod`, `SHR_PICK`, the per-row caption, and their CSS.

**How it was built — the LARGE tier.** A written spec (`spec-v422.md`, the owner's words and
the one-line idea first, then «what does he see on day one?») → a page builder (who measured
the result in real Chrome at 375/320 × both languages × larger text) → a test builder → three
review lenses with a skeptic each (his intent; logic and what v419–v421 did; layout and
accessibility): five confirmed — the page missing from the day-change repaint (found by two
lenses), focus dropped when a repaint under a sheet replaced its row (two lenses), and a node
assertion that claimed to test Back and tested a re-render — fixed by a fixer; one more found
by the checker (the same focus loss through a WHOLE render) and fixed by hand. One finding was
refuted (the moon glyph also marks the Sleep tab: one meaning, the night).

**Tests.** `scripts/test-shared-recipes.js` (11 cases: J — the door, Food and an open period's
list; K — the page). `scripts/test-shared-recipes-ui.js`: 38 cases × two passes, every case
that read the card rewritten to the page, plus the door and the way back (36), the scroll (37)
and the new day (38, with the whole render under a sheet). `scripts/test-convenience-ui.js`'s
44×44 scan now reaches the door, the four headers and an open period's rows. Every new
assertion seen failing on an in-memory plant (141 in the list, the retired ones kept as
comments), the repo hash-identical after each.

Gate: all contracts, lint, 28 suites (pooled, 324 s, no retry). The first full run is not counted: it took 1,581 s, two suites were killed at the 300 s limit after 896 s and 411 s of wall time — the runner's own timers fired late, so the process had been suspended — and `test-startup.js`, run alone, printed nothing at all; the same suite passed alone in 63 s. The machine had gone to sleep under the run. It was held awake (the app's keep-awake) and the gate ran again from the start, green, with no lonely retry.

Fingerprint net, v421 → v422: the sheets lane 122/128 — `shared-list` gone (the «show more» sheet, removed), and two later sheets (`share-recipe`, `shared-report`) renumbered by one in their title id and `aria-labelledby` only (openModal numbers titles page-wide, and a sheet before them left the list). The views lane 160/184: the eight Food cells (the door instead of the card), the eight new `suggestions` cells, and the eight Home cells whose only difference is the footer's «VAULT · v420 → v421» (each capture predates its release's marker bump). Nothing else moved. In the running app (preview, 375×812, Arabic, 15:20): the door under «حدّد هدفك اليومي»; a real tap opened the page with the Food tab lit, four 56 px headers closed, «الآن» on غداء; a tap on فطور unfolded its meals (جبن قريش بالفراولة 179، زبادي يوناني بالفراولة واللوز 247، بيض مسلوق ولبنة وخبز 437 …), the header brought to the top. The chevron is the shopping list's `arrowDown` turned 180° when open, the app's one disclosure glyph.

## v421 — «اقتراحات اليوم»: what to eat today, there from the first day

**The owner, 2026-10-06, after v420 went live and the card never showed: «انت اصلا متذكر ايش
الفكره الاساسيه؟ هي انو خانه الاقتراحات تكون اقتراح ايش اكل اليوم عادي ممكن انت تحطها او تاخذها
من وصفات الناس او ال ai يحطها فحطها مربع بار تحت المي وسميها اقتراحات اليوم وكل وجبه او مكون
موجود يكون محسوب السعرات والغرامات».** v419/v420 built a card that showed ONLY recipes other users
had published, and hid itself while there were none — the database held zero rows, so nobody had
ever seen it. The card is now a permanent «اقتراحات اليوم» under the water card (under the setup
button when there is no target) that answers «what do I eat now?» from three sources, in this
order: the user's own recipes, other users' approved recipes, and 25 READY meals that ship with the
app (no AI call, offline). Every row carries its calories and macros per serving; every ingredient
in a suggestion's sheet carries its amount in grams (millilitres for a liquid) and its own figures.

**The ready meals (`js/catalog.js`, data only).** `SUGGESTION_PRESETS`: 25 everyday and Gulf meals
(فول بزيت الزيتون، شوفان بالحليب والموز، دجاج مشوي مع أرز وسلطة، شوربة عدس، سلطة تونة، كبسة دجاج…),
2–5 items each, at least 4 per period (breakfast 11 · lunch 9 · snack 10 · dinner 14). An item names
the EXACT `en` of one `FOOD_PRESETS` entry with `g` (grams, only where the serving names grams) or
`n` (a count of the entry's own serving); no figure is stored — every figure is computed from the
catalogue entry (`g` ÷ the grams its serving names, or × `n`; kcal whole, macros to 0.1, the
rounding of `DB.recipes.perServing`). `SERVING_WEIGHTS` gives the eight unit-measured entries a
weight per serving (olive oil 14 g, Arabic bread 60 g, banana 120 g, apple 180 g, egg 50 g, dates
24 g, milk 250 ml, lentil soup 240 ml — standard portions whose energy matches the entry's own
figure), so a counted item reads «14 غ», never «ملعقة». Amounts are Latin digits in both languages,
like the figures beside them (ui.js's rule): an Arabic-Indic amount switched script at the scaler's
first step.

**The pool and the card (`js/food.js`).** `suggestionItems(preset)` prices a meal (null when any
item fails to resolve — a partial list would show figures nothing in it accounts for);
`suggestionPool()` is the three sources as normalised rows (`mine:<recipe id>`, the feed's own ids,
`builtin:<preset id>`), each judged by `cleanSuggestion` the way a feed row is, each priced inside its
own try/catch (a price that throws never blanks Food — v420 case 20). The card's three rows are the
best-ranked `mine`, the best `community`, the best `builtin` (each when it exists), then the rest by
rank (`shrCardOrder`; `rankSuggestions` unchanged: the period, the fit to the calories left, protein
per kcal, newer). A `mine` or `community` row carries a caption above its name («من وصفاتي» / «من
المستخدمين»); a ready meal carries none (the default says nothing). «عرض المزيد» groups the period's
rows under those captions plus «اقتراحات جاهزة» — and draws no caption when only one source has rows
(day one: a single heading over everything would distinguish nothing). The title is «اقتراحات اليوم» /
"Today's suggestions"; the card never returns `''`.

**One meal, one row.** The user's own published recipe appears once, as theirs (its feed copy left
out by the marker, as v420), under its published copy's periods; an unpublished one suits every
period. A saved COPY stands in for what it copies: a ready meal's copy (`origin: 'builtin'`, one
serving, equal per-serving figures and item count — language-free) and a community recipe's copy
(`origin: 'shared'`, same folded name, servings and all four figures within 1 — two users' recipes
can share a name, servings and kcal) each take their source's place and periods; an edited copy is
a different meal and stands beside it. A copy that leaves the server leaves the card at once
(`shrForget(id)` → `SHR_HIDDEN`): «أزل من المشاركة», an Undo that removes a published recipe, and a
re-share, whose server REPLACES the old copy (the old id would otherwise come back from a stale or
cached list beside the user's own row).

**The sheets.** A ready meal opens the suggestion sheet with its ingredients at once (no fetch, no
`aria-busy`), a figures line under every ingredient (`recViewRowsHtml(items, withFigs)` — opt-in;
the user's own recipe view in the picker is byte-identical to v420), the scaler moving amounts and
figures together, «سجّل حصّة» (one serving, `source: 'builtin'`, `sourceId` = the preset id, Undo),
«احفظها في وصفاتي» (a copy with `origin: 'builtin'` AND `noAuto: true` in the same Undo step — so a
phone still on v420, which refuses only `origin === 'shared'`, never auto-publishes it), no report. A
community recipe's sheet gains the same figures line. The user's own recipe opens its recipe view
with «سجّل حصّة» first (`openRecipeView(date, rec, onSave, { log: true })` — the card's first row
used to be the one row nobody could eat from; the redraws inside the view keep it, and «تعديل»
returns to Food), three actions measured at 320 px with larger text. `autoShareWants` refuses any
recipe that carries an `origin`; the share sheet's fourth term follows it. A `$` in a recipe or feed
name reaches the toasts as written (function-form `replace`).

**How it was built — the LARGE tier.** A written spec → three builders in sequence (the ready
meals / the pool, card and sheet / the browser suite) → three review lenses with a skeptic per
finding (figures and logic, the project's rules and the screen, what v419/v420 already did): nine
confirmed, six fixes (`fixes-v421.md`: the own row could not be logged; «ملعقة» amounts that never
moved with the scaler; the same meal twice after a save or a withdraw; a copy a v420 phone would
publish; a lone caption; `$` in a name) → one fix builder + two checkers with a skeptic each: four
more (a re-share's replaced copy, the numeral flip, a community twin matched on kcal alone, two stale
test descriptions), fixed by hand. The run straddled a model change mid-build (the workflow resumed
with its two finished builders replayed from cache).

**Tests.** `scripts/test-shared-recipes.js` case J (the catalogue half: every item one entry in its
own unit, weights, ids and names; the figures by hand and by the file's own reading; the pool's
three sources, the card's order, the copies standing in, `shrForget`, «show more» bare with one
source) and `scripts/test-i18n.js` §M now reads the ready meals' Arabic names. `scripts/test-shared-
recipes-ui.js`: 35 cases × two passes (cases 1–5, 8, 14, 16, 18 rewritten to the new card; 33 the
user's own row, 34 a ready meal's sheet, log, save, copy and the engine, 35 the layout at 375/320
with and without larger text). Every new assertion was seen failing on an in-memory plant, the repo
files hash-identical after: 23 + 28 node plants, 42 browser plants, 31 for the fixes, 4 for the
follow-up (the Arabic-digit plant fails in the Arabic pass only — it is an Arabic-only defect).

Gate: all contracts, lint, 28 suites (pooled, 256 s, no retry). The first full run failed for a real reason, alone as well as pooled: the card is on every Food render now, and its «عرض المزيد» (a 32 px `.link-btn` whose halo reaches 44 by 6 px below) met the period buttons' 5 px halo across the card's 10 px gap — the periods won the shared pixel and the link measured 43 (`test-convenience-ui.js`'s 44×44 scan). `.shr-head` gained 2 px below it; measured 12 px between the two boxes, and the second run was green.

Fingerprint net, v420 → v421: the sheets lane 124/128 cells identical — the picker's recipe view among them, byte-identical as promised; the four that differ are the community recipe's sheet (a figures line under each ingredient) and «عرض المزيد» (the title, the list's structure), in both contexts. The views lane 160/176: the eight Food cells, where the card now appears in the empty state with ready meals (declared), and the eight Home cells, whose only difference is the footer's «VAULT · v419 → v420» (each before-capture predates its own release's marker bump). Nothing else moved. In the running app (preview, Arabic, after midnight): the card under «حدّد هدفك اليومي», «عشاء» pressed, three ready meals; the first one's sheet lists «صدر دجاج 150 غ · 248 سعرة …» and «زيت زيتون 14 غ · 119 سعرة …», 248 + 197 + 17 + 119 = 581 = its header, and at two servings every amount and figure doubles.

## v420 — recipes are shared automatically: «اقتراحات» fills itself

**The owner, 2026-10-03, two hours after v419 went live: «مش لازم احد يشارك فيها
بل اي وصفه حدا حطها تتشارك على طول».** v419 made sharing an act — a button, a
sheet with four terms — and its card stayed empty until someone performed it.
Now every recipe a signed-in user SAVES is submitted for the same automatic
review and published without their name; the user's own published recipes
appear in their own card too; and the recipes already in the account are sent in
the background, in small batches, after a one-time notice.

**The engine (`js/food.js`, after the share flow).** Three triggers only: the
recipe editor's save (new or edited), the import chooser's «احفظ الكل», and a
render of the Food tab (the backfill). One request at a time, 1.5 s after a
trigger, 4 s between requests. A recipe is WANTED when it has no marker or its
content changed since the published copy (`shared.sig`, eight hex characters of
FNV-1a over the name, servings and items AS SENT), is the user's own (a copy
saved from the list carries `origin: 'shared'` and is never republished), was
not withdrawn (`noAuto`, set by «أزل من المشاركة», lifted by a hand share), has
whole servings and some calories, and was not refused with this same content
(a device ledger, `vault_share_auto`, per account: the refusals, the day's
count, a pause). The budget is the user's: at most 12 requests a day per device
(the day's 60 AI units are shared with the calorie features), a `daily_limit`
or an AI-budget refusal pauses automatic sharing for six hours, a cap on held
recipes or an unknown answer stops it until the app is opened again. The
session must OWN the store (the `pushOnce` rule: a 'duplicate' or 'held'
device sends nothing), a sync on the wire holds the step, an Undo on offer
holds the marker write, and a step that throws stops the engine instead of
asking the server again. Approval writes `{id, at, sig}` — unless the recipe
was taken out of sharing, or the setting turned off, while the review ran: then
no marker and the fresh copy is withdrawn. An approval pulls the list past both
caches and repaints the card alone.

**The notice, and the switch.** Before the first automatic request an account
ever sends from a device, a toast says what happens — «تُنشر وصفاتك الآن في
الاقتراحات دون اسمك» — with «أوقِفها» on it for twelve seconds. It counts as
seen only when it ENDED on screen (its whole window with the page visible, or
its button tapped); a notice replaced by another toast, hidden by a navigation,
under a hidden page, or displaced while a gate held the step is raised again,
and nothing is sent until one has run its window. Settings gained «مشاركة
وصفاتي: تلقائية / متوقفة» (the haptics row's shape, first in the data group)
whose hint says, when off, that new recipes are not published and what was
published stays until removed one by one. The setting follows the account; the
«seen» stamp is a device housekeeping write (`saveLocal`, listed in
`test-sync-status.js`'s HOUSEKEEPING).

**What else moved.** The card no longer hides the user's own published rows;
in their sheet the copy button is already spent («في وصفاتي») and there is no
report. The share sheet's fourth term is `shr_term_follow` («تُحدَّث نسختها
المنشورة حين تعدّلها») only when the engine will follow the recipe (setting on,
not a copy). A background marker write used to turn «آخر التعديلات» stale:
`setShared`/`setNoAuto` now carry the written field into the ledger's snapshots
(`carryRecipeField`), and an Undo that removes a published recipe (the undo of
an add) withdraws its copy (`shrOrphanedIds`, from `applyConvenienceUndo`).
`autoShareWants` is total (a blob row of `items:[null]` no longer breaks the
Food render), and the backfill is wrapped. `privacy.html` (3 October) says it
all: a recipe you save is reviewed and published unless you turn automatic
sharing off, the library already in the account too, a hand share still sends
with the setting off, removal and account deletion. No server change: the
Worker mode, the RPCs, the caps and the budget are v419's.

**How it was built and checked.** A read-only map of the code by three readers,
a written spec, three builders in sequence (data, engine and UI, the browser
suite) each proving every new assertion on planted defects, then three
reviewers (logic, privacy and cost, the project's rules) with a skeptic per
finding: 16 confirmed, three major — the notice stamped as seen the moment it
was drawn; a session that does not own the store publishing another account's
recipes; «أزل من المشاركة» during an in-flight re-share leaving the new copy up
— all fixed, and the fixes checked again by two more readers, who found one
more (a notice displaced while a gate stopped the step), fixed here too. The
live `shared_recipes` table was empty throughout, so no v419-era copy or
withdrawal exists that the new fields do not describe. The browser suite `scripts/test-shared-recipes-ui.js` has 32 cases now (64 runs, AR/dark and EN/light; it was 17), every one proved on planted defects; the node suite 9.

Gate: 74 contracts, lint, 28 suites (pooled, 235 s, no retry). Fingerprint net, v419 → v420: the sheets lane 128/128 cells identical (the four share sheets and the recipe view unchanged); the views lane 168/176, the eight differing cells all `settings` (ar/en × dark/light × 375/412), where the new «مشاركة وصفاتي» row re-keys the siblings of its group — the declared change and nothing else.

## v419 — «اقتراحات»: meal suggestions from recipes users share, reviewed by the AI

**The owner's ask (2026-10-02): a box of suggestions for breakfast, lunch, a
snack and dinner, fed by recipes users share with each other, each checked
before anyone sees it.** His answers set the shape: the AI is the moderator at
this stage (no human queue), no author name, food only. It is the first content
in the app that crosses accounts — until now a recipe lived only in its owner's
blob, and the one shared table was the admin-curated food catalog.

**The suggestions card.** The Food tab carries «اقتراحات», outside the hero:
four period buttons — فطور، غداء، وجبة خفيفة، عشاء («سناك» is dialect, and
`scripts/test-i18n.js` now pins the four terms) — with the clock's period
pressed (05–10, 11–15, 16–18, else dinner), and up to three community recipes
with their per-serving kcal and macros, the ones that fit what is left of the
day's calories first. A tap opens the ingredients (fetched for that one recipe;
the list never carries them) with a stepper that scales the amounts only,
«سجّل حصّة» (always one serving, `source: 'shared'`, with Undo), «احفظها في
وصفاتي» (a copy with new ids) and a report (a `feedback` row with context
`recipe-report:<id>`; the recipe leaves the card). The card is absent while
there is nothing to suggest, the user's own published recipes never appear in
it, and the list is cached 30 minutes per account.

**Sharing, and the moderator.** A recipe's own view gains «شاركها», whose sheet
states four terms (reviewed automatically; published without your name;
withdrawable at any time; the copy does not follow later edits, and sharing
again replaces it). The Worker's new `share-recipe` mode asks a model — never a
`-lite` one — for a verdict, corrected NAMES and meal tags, and nothing else:
figures, amounts, servings and the item count stay the user's, a name
"corrected" into another script is dropped, and a different item count is a
parse error. A refusal arrives as a CODE (`not_food`, `offensive`,
`personal_data`, `link_or_ad`, `spam`, `unsafe`, `implausible`, and the
database's `daily_limit`, `active_limit`, `blocked`, `unavailable`) that the app
translates (`shr_rej_<code>`); model-written prose never reaches the screen. On
approval the recipe carries `shared: {id, at}` (`DB.recipes.setShared`, outside
the undo ledger), so «أزل من المشاركة» shows offline and on every device.

**The trust path: the Worker publishes.** After the model approves, the Worker
calls `publish_shared_recipe` with the caller's own token and the server key
`SHARE_KEY`, which the DEFINER function compares with a Supabase Vault secret —
no service-role key anywhere, and the moderated text never passes back through
the phone before it is stored. The database re-checks the shape, the ban and the
caps itself (10 a day, 100 held), so a leaked key still cannot write garbage,
and computes the per-serving figures with `DB.recipes.perServing`'s rounding.
Re-sharing replaces: one row per author and source recipe. A caller the Worker
could not verify (the auth-outage path) gets a 503 and nothing is published.

**Anonymity is structural.** `authenticated` holds SELECT on a column list
without `author` and `source_id`, and no client role holds a write privilege —
the console cannot read the author from this table either (an admin session can
still match a published row's id to the blob that carries `recipes[].shared.id`:
migration 35's header, point 2). Contract 78 holds every client read
to that list: never `author`, `source_id` or `*`, filters and orders included.
Withdrawing is an RPC that deletes the row, and `delete_own_account()` now
deletes the account's published recipes. The privacy page says all three — the
exception to isolation, the AI review, withdrawal and deletion — dated
2026-10-02.

**What waits for v2.** A console centre and `admin_remove_shared_recipe` (until
then the owner removes a recipe with the one SQL line in 35's header), a reports
table, `my_shared_recipes()`, a status chip beyond the picker's «مُشارَكة»,
hiding after N reports, and restore.

**The gate.** Migration `35_shared-recipes-v31.sql` (with the `share_recipe_key`
Vault secret and the Worker's `SHARE_KEY`, the same hex) was applied before this
release could pass the hook: contract 4 refuses a client read of a table no
applied migration creates, and 14 an RPC call it cannot match to the SQL.
`scripts/test-share-recipe.js` (node, the Worker's mode),
`scripts/test-shared-recipes.js` (node) and `scripts/test-shared-recipes-ui.js`
(browser, AR/dark and EN/light) are new, and so is contract 78.
**Found on the way: a signed-out device lost every convenience sheet on every
write.** `guardConvenienceModal` wrote `Cloud.getLastUid()` into a data
attribute, and a device that never signed in has `null` there, which a data
attribute stores as the string "null"; the `vault:save-state` listener then saw
an owner that never matched and closed the sheet — the quick-log water cup in
the search sheet, a saved copy in the new recipe sheet, the share sheet while
its marker was written. Both sides now compare `|| ''`. Surfaced by three of
the new suite's cases failing for one cause; pinned by its case 17.

**How 35 reached the database (2026-10-03).** Before it ran, four reviewers read
it against the live project, each finding checked by a skeptic: no blocker, no
major, seven minors — fixed first (35f7993): an ingredient name is bounded as
SENT, since the array is stored verbatim and `x` plus a megabyte of spaces trims
to one character; a figure's text is at most 16 characters (a value bound alone
admits 16 000 decimals); GATE 0 now refuses a live `delete_own_account()` that
GAINED a statement, not only one that lost one; the header says what anonymity
covers (other users — an admin session can match a row's id to the author's
blob), that a ban does not take down what an account already shared, and the
way back in the order that does not break account deletion; and the Worker's
`readShare` refuses a serving that would round past 100000 before the budget —
unrefused it was moderated, charged a unit, then answered 502 on every retry
(counted in whole tenths; equal to the database's numeric rounding over 621 471
cases against a BigInt oracle; S7 fails on the unfixed Worker and on a float
rewrite). The owner then said «انت طبقها». The key was generated on his machine
by a script that pipes it to `wrangler secret put` and copies it for the Vault
form without printing it (ASCII stdin: under a UTF-8 console the writer prepends
a byte-order mark to the secret; the clipboard entry is marked to stay out of
Windows clipboard history); he pasted it into the Vault. The file itself went
through the Supabase MCP `execute_sql` as ONE DO block: the text between
`begin;` and `commit;` as eleven dollar-quoted parts, each checked against the
md5 of the committed file before an EXECUTE ran them — a 50 KB script copied by
hand is otherwise unverifiable, and no SQL editor was being driven. It was
rehearsed first the same way with a throwaway key the database generated and a
final RAISE (all seven VERIFY blocks passed, everything rolled back), then run
for real. Read back: the three functions' `prosrc` md5 equals the file's
bodies, 0 rows, 2 SELECT policies, the 12-column grant, no probe user, and anon
gets 42501 through REST for the table and both functions. The Worker is version
`5f14979a`.

Gate: 74 contracts, lint, 28 suites (run pooled, `--jobs 3`).

## npm test — the browser suites three at a time, one verdict (no version bump: nothing shipped changed)

**The owner's complaint (2026-10-03): «المهمة اللي كانت تخلص بنص ساعة صارت تخلص
بثلاث ساعات».** Measured on the v419 build, the time went to two places: every
task, whatever its size, through the whole agent pipeline (now the task tiers in
`CLAUDE.md`, «How to run & verify»), and the gate — `npm test` ran its browser
suites one after another, ~560 s of the gate's ~600 s, while the node suites
finished in 2 s. Each browser suite starts its own server on port 0 and its own
Chrome; they share nothing that could let one pass for another, so they can run
side by side.

**The shape.** `scripts/test-all.js` runs the node suites first, one at a time (a
broken one is on screen within 2 s), then the browser suites `--jobs N` at a time
from one queue — default `min(3, cores − 1)`, `$TEST_JOBS` sets it too, the flag
wins — longest first (`HEAVY`, the seconds each took alone in its comments, so the
longest never starts last), then the `EXCLUSIVE` ones alone after the pool
(`test-startup.js`, whose assertion IS a timing). `--jobs 1` is the previous
runner character for character: alphabetical, one at a time, no retry; the
equivalence was proved by running the committed runner and the new one over the
same directory of fake suites and diffing the output with the timings normalised.
The four verdict lines, the failure blocks and the counts line are unchanged. Two
lines are new: `wall … s, --jobs N`, and `RUNNER BUG — never run, so NOT passing`
should any suite reach no verdict.

**The one new way a gate could lie, and how it is refused.** Under load a case
with a short timeout can fail although nothing is wrong (`test-convenience-ui.js`
did, inside an agent worktree beside another Chrome). A pool that simply re-ran it
would turn that into a silent green. So a browser suite that FAILS beside others
runs ONCE more, alone. The second verdict is the verdict — but a pass there is
printed as `PASSED ONLY ALONE — load-sensitive`, with the pooled failure's tail
above it: a case to fix, or a suite to name in `EXCLUSIVE` with its reason, never a
result to accept. A skip and a silent exit are never retried (neither is load), a
suite that fails both times says `failed beside others AND alone`, and
`--no-retry` keeps the first verdict for a CI that wants such a case red.

**The runner has a test now.** `scripts/test-runner.js` builds a temp directory
of fake suites — node fakes, browser fakes that hold a few hundred ms, a library,
a delegated file, a flaky one that fails its first run and passes its second —
points the runner at it with `TEST_ALL_DIR`, and asserts 24 things from the output
and from per-fake interval files (order, overlap and «alone» are computed from
start/end stamps, never from shared state): the classification rules the 2026-09
CI section records, the exact verdict and counts lines, silent exit = FAIL, the
SKIP/`--strict` exits, `--jobs 1` = alphabetical with overlap 1 and no retry,
identical final verdicts in both modes, node before browser, exactly N at a time,
`TEST_JOBS` and the flag's precedence, HEAVY first, EXCLUSIVE alone and after the
pool, the lonely retry (named, printed, really alone, never for a skip or a silent
exit), `--no-retry`, `--jobs 0` and `TEST_JOBS=abc` refused with exit 2. Each
assertion was seen to FAIL on a defect planted in a scratch copy of the runner
(`TEST_RUNNER_UNDER_TEST`), the real file untouched: 29 plants, all caught — a
pool that drops the last suite (R12), one that runs everything at once or one at a
time (R14), a retry that runs inside the live pool (R20), a summary that omits the
load-sensitive line (R19), a `--jobs 0` accepted (R23). It runs as an ordinary node
suite in `npm test` (~14 s). One of its own helpers lied first: «max overlap»
counted how many intervals TOUCHED the longest one (five, for a 600 ms fake that
five shorter ones brushed in turn) instead of how many ran at one instant; a sweep
over starts and ends replaced it before any plant was trusted.

**Measured, six timed runs alternating on the owner's laptop (12 cores), after one
untimed pooled warm-up, the same 28 suites each time.** The per-suite final
verdict sets, the module and delegated lines, and every PASS line's suite-written
tail (numbers normalised) were identical across all nine runs; **zero RETRY
lines**, so no suite proved load-sensitive at three workers.

| run | `--jobs` | wall | result | RETRY |
|---|---|---|---|---|
| 1 | 1 | 598 s | 28 passed · 0 failed · 0 skipped | 0 |
| 2 | 3 | 227 s | 28 passed · 0 failed · 0 skipped | 0 |
| 3 | 1 | 597 s | 28 passed · 0 failed · 0 skipped | 0 |
| 4 | 3 | 227 s | 28 passed · 0 failed · 0 skipped | 0 |
| 5 | 1 | 609 s | 28 passed · 0 failed · 0 skipped | 0 |
| 6 | 3 | 231 s | 28 passed · 0 failed · 0 skipped | 0 |
| + | 4 | 244 s | 28 passed · 0 failed · 0 skipped | 0 |
| + | 3, `--strict` | 229 s | 28 passed · 0 failed · 0 skipped | 0 |

**Median wall: `--jobs 1` 598 s · `--jobs 3` 227 s — 2.6×.** The floor is
`test-sync-status-ui.js` (181 s alone, 167 s pooled), which hosts every
`test-convenience-ui.js` case in one page; `--jobs 4` measured 244 s — slower than
3, because the floor does not move and the fourth Chrome only adds contention — so
the default stays 3. Splitting the convenience cases out was assessed and deferred:
sync-status-ui's own work is ~5–10 s, so the split alone would move the floor from
~181 to ~170 s, and the real gain needs the convenience sections sharded into
separate files, each passing alone three times and failing on a plant before it
replaces the in-sequence run — worth doing when a pooled sync-status-ui nears the
300 s timeout. Contention per browser suite, pooled ÷ alone (medians): sync-status
0.92, cardio-sleep 0.96, ai-retry 1.00, program 1.01, fingerprint 1.04 (47 → 49 s,
its 1500 ms `SLOW_MS` render check green in every pooled run), run-home 0.98,
food-quick 1.04, shared-recipes 1.24 (13.7 → 17.0 s), admin-console 0.94, skips-ui
1.16 (8.8 → 10.2 s), food-log 0.98, notif-events 1.12, brand-icon 0.70; the node
suites' 1.3–1.5 on 150–300 ms figures is ~70 ms of process-start noise. Inside an
agent worktree the rule is `TEST_JOBS=1`: two pools from two trees are six Chromes,
and that is the recorded false failure. CI (4 vCPU) takes the default 3; if its
runs show RETRY lines, its step gets `TEST_JOBS: 2`.

**On CI the first pooled run took 529 s, not less — the runner being honest about a red
tree.** `ci.yml` had been failing at «Test suites» on every commit since v415 (2026-09-27;
480–556 s each), unread because the gate that blocks is the local one. The cases that measure
whether text fits its box — `test-program-ui.js`, `test-run-home-ui.js`,
`test-cardio-sleep-ui.js`, `test-food-log-ui.js`, the convenience bar at 340 px «Larger
text» — are font-metric assertions, and the harness fence blocks the font hosts by design, so
Chrome measures Windows' `system-ui` here and Linux's wider one there; plus
`test-share-recipe.js` S4, which reads an i18n key that lands only with v419's client. Each
of those FAILs bought its lonely retry (sync-status-ui alone is 181 s), every retry failed
again («failed beside others AND alone» — a real failure, not load), and the verdict set
equalled the sequential CI run's exactly. On a green tree the same job is the ~230 s measured
here. Making CI green is its own task: admit the two read-only font hosts in the suites' fence
as `scripts/ux-audit.js` does, install the fonts on the runner, or make the fit checks
relative to the rendered font — the owner's call.

## v418 — a planned day that passes without a workout is recorded, and the user is told

**«خلي انو اذا ما سجلت ولا جلسة بتمارين ينحط انو راحة او عدم الذهاب الى النادي
وترسل للمستخدم اشعار له انو ما اكمل التمرين — وطبعا مش لازم يكمل التمرين».**
A planned training day that ends with no session logged is now RECORDED, as a
day without training («يوم بلا تمرين»): `STATE.skips` = `{ last, days }`, a new
top-level slice behind `DB.skips`, settled once the device holds a current blob
on a later day (`settleSkips()` in app.js, only where no pending pull can still
replace it). A session is any `DB.sessions` row on that date, a «minimum» one
too; cardio is not a session. The record looks back seven days at most, starts
on the first settle (nothing is back-filled for an existing user), keeps 400
days, and is not user data for `hasUserData`. It is the OTHER status beside the
rest date: `plan.restDates` postpones the day's slot, a skip moves nothing — the
rotation behaves for a missed day exactly as before — and wherever both could
be said of a date, the rest date wins.

**The reminder, and its silence after a session.** A sixth channel, `missed`
(«تمرين لم يُسجَّل», on by default at 21:00, its own time on the reminders page),
fires on a planned training day while no session is logged. Not binding, as the
owner said: «لم تسجّل تمرينًا اليوم — كان المخطَّط {slot}. لا بأس؛ إن انتهى اليوم
بلا جلسة سُجِّل يومًا بلا تمرين.» It is in every place a channel lives, and
contract 77 now holds every channel to all eight of them (the cap's rank map,
destFor, text(), stillDue, both icon maps, both dictionaries) — each fails
silently on its own. The counts that said five reminders say six.

**The Home card and the flip.** The newest unseen day is said once, in one card
under the hero: «لم تتمرّن يوم {day}» and what was planned, «حسنًا», and
«كان يوم راحة» with its consequence beside it («يُؤجَّل {slot} إلى موعدك
التالي»). The flip makes the day a rest date through `setRest`, so that slot
moves to today's hero; its toast carries an Undo that puts both back. The Day
view of that date carries the same line and the same flip.

**The training reminder that fired after you trained.** `stillDue()` had no
`train` case, so the training reminder arrived even with today's session
logged. `train` and `missed` both go quiet once a session is logged, or once the
day is declared a rest (a rest taken at noon used to leave the in-app timer
live), and a saved session now re-syncs the OS alarms (debounced, 1.5 s) so an
alarm already handed to Android is withdrawn too — from the day screen's
`vault:session-saved` and from the guided run's own commits, which fire no
event: without the second, a run still going at 21:00 got «no workout logged
today» mid-workout. `scripts/test-notif-events.js` pins the new listener in place
of the old one-call pin, which it quotes.

**The gate.** `scripts/test-skips.js` (node) failed on v417 at its first case
(«a blob without `skips` loads with the default … — got null»), and named 15 of
16 defects planted in the new storage code (the sixteenth changes nothing: a
rest date already has no slot); `scripts/test-skips-ui.js` drives the card, the
flip and its Undo, the reminders row and «6 of 6», the Day view and the re-sync
in AR/dark and EN/light; the fix pass added two more, each seen failing with its
line put back: a rest declared today silences both reminders (node), and the
guided run's own commit re-syncs the alarms with no session-saved event behind
it (browser, through the real run: Start → guided → a set ticked → Next).
Contract 77 was seen naming a channel removed from each place in turn, and a
new channel wired nowhere. Gate: 73 contracts, lint, 24
suites.

## v417 — the Program page as three plates; six things made easier; vibration for APK 26

**The Program page (owner: redesign it radically, same function, with explanatory
words).** A judge panel chose "three plates" from three directions; the owner
approved it and asked for words on every part. THE WEEK: «2/4 أيام» against last
week, seven wells (a trained day rises to its sets, today ringed, planned
outlined, missed with a floor), the legend «تمرّنت · اليوم · مخطّط · الرقم =
المجموعات», sets and new records. THE ROTATION: «دورتك» with a labelled edit
button, the ribbon with the current slot, «التمارين القادمة» as tiles (today
solid), «الكارديو المجدول». THE BODY: «العضلات · آخر ٧ أيام» wells and «أفضل
أرقامك». Every door kept in one tap; past days and each record now open too. Two
reviews (17 findings), 16 fixed and one part rejected with its reason; new suite
`test-program-ui.js` (36 cases).

**Easier to use (owner: are there more things; then: run more agents).** Three
builders in parallel, two reviews (14 findings, all fixed), three new suites:
- «كرّر أمس» comes pre-ticked with yesterday's meals near this hour (never when
  the whole day was logged in one write, never across the day line wrongly).
- «أطعمة تناولتها مؤخرًا»: up to five recent foods at the top of the add sheet,
  one tap logs again with Undo, no AI call.
- Search finds the food catalogue as its last group, with a plus mark saying a
  tap logs it; the saved-food picker too.
- A failed AI call keeps what was typed, photographed or recorded, and offers one
  retry (off for a minute after a rate limit; never where it cannot work).
- The guided run carries a new weight or reps to the later untouched sets of the
  same hint; the suggestion fills every open set.
- Home's cells say their period: «أيام التمرين هذا الأسبوع», «الكارديو هذا الأسبوع».

**Vibration.** The published APK has no android.permission.VIBRATE, so every
buzz was most likely silent on the phone. The manifest declares it now and
contract 76 holds it; it reaches phones with APK 26.

**The gate.** A suite passed at 19:00 and failed at 20:55 on the same code: an
in-app reminder bar due at that hour covered controls (silenced in that suite),
and two cases raced a timer (a stubbed photo, a fading sheet) — both made
deterministic. The catalogue search no longer throws when catalog.js is absent.
Gate: 72 contracts, lint, 22 suites.

## v416 — sleep and cardio logs like the food log; the AI named in the recipe row; the two-dish import hardened

Three owner requests and the finish of a fourth, in one release.

**«بدي السجل يكون نفس فكرة السجل تبع الأكل» (sleep), then «نفس الشغل … من ناحية
السجل» (cardio).** Both pages lose the history block under their card (the
section title, its add, the day ledger, older days). Each header now carries a
text link where Food's is — «سجل النوم» / «سجل الكارديو» with the mirrored chevron
— opening a dated log built on the food log's model: back and title, the day
arrows (next stops at today), THAT day's card, that day's rows, and an add that
writes to that day. The sleep card on the page and in the log is one function
(a past night reads as a closed record); tapping the ring opens its night, and
a day's bar in the cardio week opens that day. One add stays under each page's
card. `dayLedgerHtml` and its dead keys and CSS are gone; contract 75 now keeps
the fingerprint net's view list equal to the page's sections.
- The review of that build, fixed with checks seen failing first: a logged
  night's log offered an add preset to that very night, and one Save wrote a
  copy — a logged night has no add now, its row is the door; a watch sync never
  repainted an open log (health.js refreshes both, and the sleep log asks for
  a sync); the day arrows, Save and the tick dropped focus to `<body>`; the
  sleep header link opened an old night instead of today; and a past day's
  scheduled tick back-wrote a session months ago and could not be un-ticked —
  only today's log carries a tick now, as Home.

**«خلّي فيه شي يدل على التحليل بالذكاء الاصطناعي» (the recipe ingredient row).**
The open row names the AI where it acts, in the foot's free space: a pulsing
sparkle and «يحلّل الذكاء الاصطناعي…» while the figures are out, «تقدير الذكاء
الاصطناعي» when they land, and a failed row's retry reads «حلّل بالذكاء
الاصطناعي» with the same sparkle (it read a bare «أعد المحاولة»). One line at
340 px (B17).

**«كمّلها» — the two-dish import test.** A 12-agent review of the v411 path
(four code finders, each verified by a skeptic, plus a stubbed-browser prober)
confirmed nine defects and reproduced three more; all are fixed, each with a
case seen failing first (B18–B28, W16–W19):
- One Escape in a dish's editor closed the chooser too, losing the other
  dishes; Escape on the chooser closed the recipes picker it handed over to; a
  double tap on «احفظ الكل» closed that picker on its rising backdrop.
- A saved recipe with a salt row could not be saved again (a model call, then a
  refusal); an imported zero row could never be re-estimated; changing a salt
  row's amount now keeps its zero, and a rename the AI prices at zero settles.
- A dish editor closed while its Save waited still saved ~0.9 s later; a slow
  photo could replace a newer choice; the retry dropped focus; a YouTube link
  now says only its first five minutes are read.
- The Worker (deployed, version 277ae869, commit a1e56d3): the recipe turn
  asked for ONE recipe although the instruction asked for every dish; the
  once-each rule could sum an ingredient two dishes share into one; names were
  cut mid-emoji, leaving a lone surrogate that Postgres jsonb refuses (a failed
  sync push) — cut by whole characters now, and the app strips any lone
  half before storage too.
- Still open: the LIVE two-dish run needs a signed-in session, which only the
  owner can start (the browser pane is not signed in).
- Gate: 71 contracts, 18 suites (cardio+sleep 52 cases).

## v415 — the logo is the barbell alone: VAULT / TRAIN removed

«شيلهم خلص», on the sign-in card's VAULT and TRAIN. The splash dropped its word
in v409; now the in-app logo does too, on the top bar of five screens, the
sign-in card and onboarding.

- `brandLockup()` draws `barbellMark()` and nothing else, at the old lockup's
  full HEIGHT so the rows around it keep their place: 18.5px in the top bar
  (32.4px wide), 52px on the sign-in card and onboarding (91px wide). With no
  word left to read it names itself: `role="img"`, `aria-label="VAULT"`.
- The wordmark's four CSS rules are gone. An inline box with no text sat on the
  title's baseline and kept a descender under it (the sign-in title measured
  63px around the 52px mark), so the lockup is top-aligned, and on the sign-in
  card it is a centred block: 20px under the language toggle, 16px above the
  subtitle (the old words rode 8px into the toggle and hung 38px above the
  subtitle; the fields now sit 5.5px lower). Onboarding's spacing is unchanged.
- **Archivo is no longer downloaded by the app.** It existed for the VAULT word
  alone; the font link and its `noscript` twin drop it, and the warm-up script
  that pre-loaded it for the door goes. Measured: zero Archivo faces in
  `document.fonts`. `get/`, `privacy.html` and the console keep their own.
- **Contract 72 holds it**: no `.bl-name` / `.bl-sub` / `.bl-text` and no
  VAULT/TRAIN text in the lockup, a `role="img"` + `aria-label`, no CSS rule for
  the retired classes, and no Archivo in `index.html` while nothing in
  `styles.css` sets it (or a warm-up for it). Seen to fail first: four problems
  on v414, the fifth once the CSS went.
- Web only: no APK change (the widgets' mark, APK 25, never had the words).

## v414 — APK 25: the barbell on the phone's home screen

«الوقو الي بتكلم عنه هو الي بيكون برا التطبيق», then «مربع مدور رائع» and
«انشره». The launcher icon is baked into the APK, so everything v403 changed
outside the app reached a phone only as this build.

- **APK build 25 / v3.4**, built from this tree and read back out of the
  binary, never the source: `aapt2 dump badging` gives versionCode 25 /
  versionName 3.4; the manifest keeps `allowBackup=false`; the launcher
  foreground's first path is `M2.7,9h0.6a1.2,1.2` (the barbell's outer plate)
  with the fills #b84a00 / #ff6a00 / #fdfaf7; the signer is SHA-256
  `e9472323…c010b4`, build 24's, so it installs over it.
- It carries the v403 icon family (launcher, Android 13+ themed icon, status
  icon), the eleven splash PNGs rendered from the stylesheet (frame 0 = the
  barbell, no flash of the old five bolts) and v390's `textZoom` 100.
- **The widgets wore the old logo, and nothing had said so.** Each widget's
  mark was the in-app lockup's pre-v413 look: two plate halves with a gap
  (`widget_mark_start` / `widget_mark_end`). A widget changes only with a new
  APK, so building 25 without them would have shipped the old logo on the home
  screen for another build. They are gone; `drawable/widget_mark.xml` draws the
  whole barbell in the dark icon's fills (the widget tile is dark), and each of
  the three widgets shows it ONCE at the glyph's 21:12 box and the old height
  (19.25×11, 35×20, 52.5×30 dp). Read from the built APK: the drawable's
  five paths and fills, and `widget_today`'s holder pointing at it at 35×20 dp;
  no plate-half resource remains.
- **Contract 72 holds the widgets now**: the mark joins the vectors held to
  `ICONS.dumbbell` (shape, arcs, centre, fills role by role), neither plate
  half may exist or be referenced, and every widget holder is one image at
  21:12. Seen to fail first: nine problems named on the old tree, then a
  planted shaft colour named as «the shaft disagree», file restored byte for
  byte.
- `download/THE-VAULT.apk` + its `.sha256`, and `version.json` → `apk` 25 /
  3.4 / the new hash and notes (contracts 11, 11b and 32). Installed apps show
  the download banner; the share page is `/vault/get/`.

## v413 — the logo inside the app is the ember barbell too

«ليش ما تم تغيير اللوقو». It had not been, where the owner looks most: v403 changed
every OUTSIDE surface (icon, launcher, themed and status icons, badge, splash)
and deliberately kept the in-app lockup — two cropped, all-orange plate halves
flanking VAULT/TRAIN — on the top bar of five screens, the sign-in page,
onboarding and the console. That was the lead's call, not the owner's, and it
was the wrong one: to him that lockup IS the app's logo.

- `brandLockup()` now draws `barbellMark()`: the WHOLE glyph (the five
  rectangles of `ICONS.dumbbell`) before the name, in the icon's three role
  fills — `--mark-outer` #b84a00, `--mark-inner` (the accent; `--accent-2` on the
  bone ground, as icons/icon.svg's light variant), the shaft in `--text` (bone
  on black, ink on bone). Measured: 26.1×14.9 px in the header, the same
  footprint as the old plates and their second gap (lockup 83 px wide), and
  exactly the icon's fills in both themes.
- The console's two hand-inlined copies draw the barbell too (dark-only, so
  the dark icon's literals).
- **Contract 72 holds it**: the lockup's rectangles against the glyph, their
  roles outer/inner/shaft/inner/outer, the three fill rules, and no cropped
  plate half in js/ui.js or admin.html — seven problems named on v412.
- docs/BRAND.md §1a and the guide describe the new lockup.
- **Still the old icon on the phone's home screen** until APK 25 is installed:
  the launcher icon is baked into the APK (its sources changed in v403).
- Gate: 70 contracts, 18 suites.

## v412 — a barcode product with unreadable calories is not logged at 0

The last item of the 2026-09-27 pentest. Open Food Facts is crowd data: a
product whose `energy-kcal_100g` was a string such as «abc» (or negative)
became NaN, passed the lookup's null check, and the card offered it at 0 kcal
with a live Add — a wrong figure logged in one tap, with nothing said. The
lookup now refuses a non-finite or negative figure and says so:
`barcode_unreadable` «وُجد المنتج، لكن سعراته غير مقروءة — جرّب الصورة أو
اليدوي.» / «Found, but its calories cannot be read — try Photo or Manual.»; the
camera keeps scanning, as after a miss.

- New browser case (test-convenience-ui, run by test-sync-status-ui): failed
  first on v411 with «1 !== 0» (the Add button was there). Writing it found a
  harness trap worth keeping: the previous case's sheet is still fading out for
  320ms when the next one opens, and a locator typed into the LEAVING sheet;
  the case waits for no `.modal-overlay.is-out` first.
- Gate: 70 contracts, 18 suites.

## v411 — a clip with two dishes gives two recipes, and the ingredients page is a ledger

«مقطع الفيديو ممكن يكون فيه وصفتين وهو هنا يدمجها بوصفة واحدة — أريد حلًّا جذريًا
وسلسًا واحترافيًا» and «صفحة المكونات مش منظمة، زحمة، العميل راح يبعد عنها — تغيير
جذري». Three editor directions were written independently and scored by three
judges; **THE LEDGER** won (46.7 against 40.7 and 39.7). Built in an isolated
worktree with failing-first cases, reviewed twice (code + browser QA, 16
findings), all fixed.

- **More than one dish stays more than one.** The Worker's recipe instruction
  now reads every distinct dish in the source, in order, never merged (a sauce
  or side made FOR a dish stays with it), at most 4; it answers
  `{recipe, recipes}` — `recipe` is the first dish, so an older client still
  works, and the new client reads either shape (an old Worker's single dish opens
  the editor as before). `clampRecipes` keeps at most 4 dishes and 60
  ingredients in all, drops empty dishes, and the request still costs one budget
  unit.
- **The chooser.** Two or more dishes open `openRecipeChooser`: one row per dish
  (kcal per serving in mono, the name, «n مكوّنات · n حصص» with correct Arabic
  counts), a tap opens that dish in the editor, and saving (or closing) brings
  the chooser back with that card marked «حُفظت» and focus on the next; «احفظ الكل»
  saves every unsaved dish as its own recipe and names any that failed. One dish
  still goes straight to the editor.
- **The ledger.** Each ingredient at rest is one figure row — kcal first in mono,
  the name, one muted line «amount · macros», «تقدير» for an AI estimate, no
  buttons painted on it. A tap turns the row into an edit strip (name and amount,
  the four figures, trash and «تم»); one strip at a time; Enter moves to the next
  row; Escape closes the strip, not the sheet; a removed row folds away and can be
  undone. A new recipe opens on two tiles («أضف مكوّنًا», «استخرج من مقطع أو صورة»)
  instead of a blank row. Servings and totals are one bar above a Save that stays
  on screen; a per-serving / whole-recipe reading appears only when servings is
  more than 1 and never changes the bar's height. The open strip scrolls clear of
  the sticky footer; the reading toggle fits at 340 px and under Larger text.
- **Every earlier rule holds**: the length limits, the save guards, exactly
  `{id,name,qty,calories,protein,carbs,fat}` written, the import hand-off, the
  recipe view's scaler. Contract 65 now also holds the dish cap equal on both
  sides (4), and fails on a planted 3.
- **The Worker is deployed with this release** (no secret change).
- Also: version labels corrected in the comments two builders wrote from a stale
  base (the recipe code said v406, the cardio/sleep code v405).
- Gate: 70 contracts, 18 suites.

## v410 — cardio and sleep redesigned: one instrument each, a ring for the night, new cardio icons

«إعادة تصميم جذرية … مودرن وأحلى وفخم … عملي وأسهل وأنميشن» for the Cardio
and Sleep pages, and «هذا بالذات الأيقونات ليش كذا؟ غيّرها وحسّنها» for the cardio
type picker; then, mid-build, «نفس التغيير الذي حصل بصفحة الأكل يحصل هنا» for
Sleep. Three design directions were written independently and scored by three
judges (reaction, practicality, identity, animation, icons, feasibility):
**THE INSTRUMENT** won (49.7 against 44.5 and 42), with grafts from the other two.
Built in an isolated worktree with a failing-first suite, reviewed twice
(code + browser QA, 20 findings, then 21 more), fixed and polished.

- **Cardio: one instrument card.** The eyebrow and the three stat boxes are gone:
  the week's range and an S-size goal button («الهدف الأسبوعي 150 د», new
  `DB.prefs` cardio goal, default 150 min — WHO), the week's minutes as one mono
  figure with what is left or met, the sessions and calories as labelled
  readouts, and a SEVEN-WELL track (one well per day, a day with two sessions
  shows two stacked segments with a seam, the pace line flat across, future
  days dimmed, one long session cannot flatten the week — the scale is capped).
  The «سجّل» button carries the last-used type's glyph and opens on it.
- **Sleep: the food log's ring.** One card: a 144 px ring filled by last night
  against the sleep goal (new `DB.prefs` sleep goal, default 8 h; the ring never
  turns red — sleeping less is information, not an error), the duration in the
  centre with its verdict («دون الهدف بـ0:45» / «فوق الهدف بـ…» / «على الهدف»),
  and beside it the 7-night average with its delta, and «عميق» and «كفاءة النوم»
  as two short bars when the night has stages; the quality word sits in the
  caption. No night yet: an empty ring and the log button. The sleep sheet
  opens on last night's times. Stacks below 360 px (375 px with Larger text);
  every centre line measured against the ring's chord in both languages.
- **Goals in Settings too**: a «الأهداف» group («هدف الكارديو الأسبوعي», «هدف
  النوم»), the same sheet as the hero buttons, with a range check that keeps
  the sheet open and says why; both goals travel in backups.
- **The cardio type picker**: tiles as radios (aria-checked, the node kept so
  the selection tint animates), a solid accent plate for the chosen type, and
  the four glyphs REDRAWN from scratch: walk and run as one trainer family (flat
  with an accent sole / tipped onto the toe with three accent speed bars), the
  bike as an A-frame over two thick rings with an accent saddle, the treadmill
  as a deck and post with an accent console — two masses each, no stroke,
  checked at 18/22/64 px on dark, light and the accent plate.
- **Motion**: arrival only, scoped to `.enter`: the wells grow, the ring draws,
  the figure settles; reduced motion lands on the same end state. Contract 73
  holds that every piece settles inside motion.js's cleanup window.
- **Checks**: new suite `scripts/test-cardio-sleep-ui.js` (34 cases, AR/dark +
  EN/light) failed first on v404's pages; contract 73; test-i18n rule 16 covers
  the goal hints. Fingerprint net: only cardio, sleep and settings view cells and
  the cardio/sleep/goal sheets differ.
- Gate: 70 contracts, 18 suites.

## v409 — the door: no word, it opens from the vertical middle, the page drops in

«ما تطلع كلمة VAULT فيه، ما لها داعي … الشعار والأنميشن من النصف الطولي يفتح،
مش بالعرض، وينزل بعدها مكونات الصفحة».

- **No word.** The splash carries the barbell alone: `.vs-word` and its markup
  are gone, and so is phase B's hand-over to it (`vs-part` pulled the bolts
  apart and faded them to make room for the name; `vs-name` brought it in).
- **The door opens from the vertical middle.** The leaves were a top and a
  bottom half swinging up and down; they are a LEFT and a RIGHT leaf now
  (`.vs-leaf-l` / `.vs-leaf-r`), each carrying its copy of the mark cut at the
  seam, so the barbell splits through its shaft and each half leaves with its
  leaf. The half-pixel overlap and the 1px face correction moved to the new
  axis. Physical left/right on purpose: a door opens the same way in both
  languages.
- **The page drops in.** `VltMotion.stagger(el, dir, drop)` gained the drop:
  the door's clock asks for it (`stagger(host, 0, true)`) and the first view's
  cards come DOWN 24px into place instead of rising; every other arrival is
  unchanged.
- **Faster.** Without the hand-over the leaves start 80ms after phase B (was
  400ms) and the node leaves at 830ms (was 1150ms); the cards drop at 260ms.
- **Measured on the real app** (375×812, motion on): no text anywhere in
  `#splash`; the bolts rest at 11×23 / 15×45 / 19×12 px; in phase B the left
  leaf goes 0 → −188px and the right 188 → 375px with the vertical position
  fixed at 0; the node is removed as the slide ends; the first view's `--ey` is
  −24px; no page error. Frame 0 is unchanged — the eleven native launch PNGs
  re-render byte-identical.
- **Contract 72 holds the door**: no text in `#splash`, no `.vs-word` rule, a
  left and a right leaf that open with `translateX` only, and the clock asking
  for the drop — all failing first on v408.

## v408 — the console gets a test (and two broken screens back), sync stops downloading for nothing

The performance review of 2026-09-27 and the pentest's hardening notes, each
confirmed by a check that failed first.

- **Two console screens were broken live.** `dayOf()` lived inside
  `renderUsers`, but the feedback and roles screens call it: both threw
  «dayOf is not defined» on their first row. Moved to script level, body
  unchanged. Nothing had ever loaded `admin.html` in a test.
- **New suite `scripts/test-admin-console.js`** (the 17th): drives the console
  over a stubbed SDK that records every request, fenced to 127.0.0.1 — login
  shell, every centre with no page error, ordered ranges, keyset paging, one-table
  reloads, framing. Against v407's console it fails 11 of 14.
- **Console paging.** Every `.range()` read is ordered by its primary key
  (stable pages); `client_errors` is read by keyset (`.lt('id')`, 1000 a page,
  stops on a short page) instead of offset; feedback and the audit log load their
  newest 500 with «عرض الأقدم» — feedback pages on (created_at, id) so a tie at
  the page edge loses no row. The export orders every table and pages the blobs
  50 at a time.
- **A console write re-reads one table**, not everything: a food save was 17
  requests (both admin RPCs, every blob decompressed); it is now the RPC plus one
  `food_catalog` read.
- **The console cannot be framed.** GitHub Pages sends no `X-Frame-Options` and a
  meta CSP cannot carry `frame-ancestors`, so the page hides first, tries to
  leave the frame, and builds no client if it cannot (measured: the one-liner
  still let a framed console send 17 requests). Contract 74 holds the buster,
  the ordered ranges, the keyset and the one-table reloads.
- **Sync: a dirty resume at equal versions downloaded the whole blob for
  nothing** — every path after it ended in a push. It now adopts the stamp from
  the meta read and pushes; clean and version-behind resumes pull exactly as
  before, and the v405 held/duplicate guards run first.
- `pullCatalog` reads the six columns its mapper uses instead of `*`; AI replies
  are capped at the Worker's own 40 items (`AI_MAX_ITEMS`, contract 65 holds the
  two equal).
- **For the owner (not applied):** `backend/pending/32` (drop the unused
  `client_errors_build_idx`, gated on 14 days of zero scans), `33` (the DB audit's
  repairs; §4 founder-only admin changes is the owner's call) and `34`
  (performance): dry-run on a replayed schema — `admin_user_stats` identical row
  for row (1,491 rows over 7 week windows, malformed blobs included) and ×6 to
  ×41 faster as accounts grow; the upload's image count ×42 faster with identical
  counts for 407 callers; policies evaluated once per statement (a 50k-row admin
  count ×59). 19 of 19 planted defects caught by its VERIFY blocks; idempotent;
  composes with 31–33; the 131-probe isolation suite shows 0 regressions.
  `backend/README.md` carries rows 32–34 (PENDING) and the bootstrap order for a
  from-scratch replay (migration 14 fails in plain number order).
- Gate: 69 contracts, 17 suites.

## v407 — the splash stays the barbell

«تصميم السبلاش الابتدائي ليس الجمرة الذي اتفقنا عليه». It was not, after the
first 0.3 s: v403 made frame 0 the ember barbell but kept the old phase-A
keyframes, which grew each bolt from the glyph to the five-bolt heights (86u /
58u / 40u). The barbell turned back into five tall bars — the shaft a white
pillar — and held that shape through the dwell: the old splash in the new
colours. Measured at 375 px: the shaft went from 18.8 × 12 px to 18.8 × 56 px.

- Phase A is now ONE rep: the whole row lifts 2.4 glyph units and settles
  (`vs-lift`, 560 ms from 120 ms — it ends at 680 ms, where the old rise did),
  a rigid move, while the bloom comes up behind it. Measured frame by frame at
  0/250/400/560/680/1000 ms: every bolt keeps its size (11.3×22.5, 15×45,
  18.8×12 px), only the row's centre moves (406 → 398 → 407 → 406 px).
- Frame 0, the hand-over to VAULT, the door and every timing are unchanged, so
  the native launch PNGs (rendered from frame 0 in v403) still match.
- **Contract 72 now refuses the regression**: every phase-A keyframe on a bolt
  or its row may move or fade the barbell (transform / opacity) but never
  resize, recolour or re-space it, and must end where it starts. Seen failing
  on v406 with the three offending keyframes named (`vs-throw`, `vs-rise-in`,
  `vs-rise-out` animate height).
- docs/BRAND.md: the splash row says the barbell stays the barbell.

## v406 — the bug hunt on v403/v404: thirteen findings, each reproduced before it was fixed

A read-only bug hunt on the logo and food-log releases returned no Critical and
no High, three Medium and nine Low. Every one was reproduced by a check that
failed first, then fixed; an adversarial code review and a browser QA pass on
the result added five more (one Medium, four Low), all fixed.

- **The food log refreshes the right shape.** `refreshTotals` decided
  miniature-or-tiles from `hasTargets()` at refresh while the DOM was built from
  the value at render: targets set from another tab while a row editor was open
  left the old totals on screen. It now re-renders when targets flipped, when
  the day closed at midnight (`closed` and `isToday` recomputed per refresh), and
  keeps the bar title and the focus on the list after that re-render.
- **An empty ring is empty.** `stroke-linecap: round` painted a dot at 12
  o’clock on a zero dash — on the miniature and on the Food tab’s hero; the
  gauge now marks `.is-empty` (stroke-opacity 0), checked by reading the pixel.
- **Legacy rows cannot break the ring.** A stored negative or non-numeric row
  drew a FULL ring (a negative dasharray is invalid SVG) and printed NaN. The
  totals are coerced once at the source (`DB.foodLogs.totalsForDate`), the gauge
  clamps every percentage to 0–100, and the row list prints the same coerced
  figures.
- **The verdict has three words.** Exactly on target reads «على الهدف»
  (`fl_day_on`), not «0 دون الهدف»; a past day with nothing logged reads
  «لم يُسجَّل طعام في هذا اليوم» (`no_food_logged_day`), not «اليوم».
- **The ring’s text is measured in the real fonts’ worst case.** The suite
  fenced Google Fonts and so measured the fallback faces; it now multiplies each
  centre line by 1.12 when the brand mono is not loaded (the real/fallback ratio
  measured 1.094). The miniature’s sub line drops the unit («868 / 2,300»; the
  hero keeps it) so it clears the chord with room.
- **Narrow phones.** The ring stacks above the tracks below 360 px, and below
  375 px under «Larger text» — measured at 375/360/340 in both scales: at 340
  the English macro head wrapped in the real fonts.
- **The web notification badge has no seams.** It was five separate rects whose
  joins landed on half pixels (alpha ≈191 in two columns); it is now one path of
  five subpaths, as `ic_stat_vault.xml` is. `test-brand-icon.js` samples the joins.
- **Contract 72 sees corners and placement.** Arc flags are parsed (a flipped
  sweep or a large arc fails) and each surface’s glyph must sit on its canvas
  centre inside its safe zone (a launcher glyph moved off-centre failed nothing
  before). Two geometry comments corrected (164 px, 22.9 dp).
- **Kept as is, recorded:** a closed day’s verdict is measured against the
  CURRENT target — no per-day target is stored; the comments say so.
- Gate: 68 contracts, 16 suites; fingerprint net: only foodlog/food cells.

## v405 — the security batch: the session and sync layer close the two doors RLS cannot see

Four audits ran on 2026-09-27 (access control, OWASP + crash paths, secrets,
the database with 131 cross-tenant probes on a replayed schema) and one
authorised pentest. The database layer held everywhere; every finding that
was code is fixed here, each one reproduced first and refused by a check that
failed before the fix. No Critical anywhere; no secret in the tree or in the
424-commit history.

- **HIGH — the console could swap the app's session.** `admin.html` created
  its SDK client with the defaults, so a forged `#access_token…&type=recovery`
  link written over the app's own storage slot signed the whole device into
  the attacker's account, and the `type=recovery` branch returned before the
  non-admin sign-out. Now: its own `storageKey` (`vault-admin-auth`), the
  app's `urlSessionAllowed` rule, and `judgeRecovery()` asks `is_admin()`
  before the new-password panel may open. Contract 47 extended to admin.html
  (six named problems on the old file). Reproduced in
  scripts/test-multi-window.js: «'mallory' !== 'alice'».
- **HIGH — a shared phone could upload the previous user's history into the
  next account.** `pushOnce` checked only «same e-mail»; when the rescue
  snapshot failed on quota, `resolveOnLogin` returned `pushed()` before the
  first-link question and INSERTed A's blob under B. Now `deviceHeldFrom(uid)`
  → `'held'`, `guardForeignBlob` answers `'held'` when it declines to sweep,
  and every sync entry stops on it like `'duplicate'`, with the same two ways
  out in the dialog (`held_device_title/text`).
- **MEDIUM — a reset link now names the account** it resets («Continue as
  {email}» from the SESSION, never the link; «Not my account» signs out and
  clears) before the new-password form opens. The fingerprint net's
  `change-password-recovery` cell changes on purpose.
- **MEDIUM — the live two-account isolation script could not run**
  (`Cloud.getClient()` had been removed): rewritten with in-page probe clients
  and a 15-name probe ledger that fails if any probe never ran — reads,
  writes and upserts with the other user's id, the bucket, profiles / flags /
  feedback / errors, five admin RPCs, anon. Still `--live` only, by the owner.
- **Crash path — a synced or imported blob could re-point an object's
  prototype** (`Object.assign` from `{"__proto__":…}` at the nutrition
  profile/targets and the notification channels → later `TypeError`).
  `pickOwn()` named copies at both sites, `stripProtoKeys()` as the
  validator's first pass; the pull door now writes the VALIDATED object, not
  the raw string. Reproduced in scripts/test-sync-status.js.
- **The console's APK link** takes the same https + host allowlist as
  `js/update.js` (a `javascript:` URI passed `esc()`); contract 70 extended.
- **Worker** (not deployed by this commit — `npx wrangler deploy`, no secret
  change): the budget fails CLOSED on a 401/403; an auth outage admits only a
  token whose `iss`/`sub`/`exp` are ours, and logs it; food photos and voice
  clips are base64-checked in every mode (the ledger's backend#7); a Gemini
  400 is no longer mislabelled as a key problem; post covers are fetched only
  from the platforms' own CDNs (`STILL_HOSTS`). Cases in
  scripts/test-plan-import.js.
- **The previous account's screen no longer shows** before the sign-in guard
  answers, and every guard answer repaints ('offline' included).
- `.gitignore`: `.dev.vars`, `.dev.vars.*`, `.wrangler/`.
- **For the owner, not applied here:** `backend/pending/31` (the cap
  triggers answer only about the caller — the one-bit oracle), `32` (drop the
  unused `client_errors_build_idx`, gated on 14 days of zero scans), `33` (the
  DB audit's repairs: storage rename shape, `username_available` case,
  the 7-argument food upsert's audit row, founder-only admin changes — the
  owner's call — and trigger-function EXECUTE hygiene), and the coming `34`
  (performance: `admin_user_stats` O(n²) → LATERAL, the upload count by name
  range, policies evaluated once per statement). Also APK 25: a nonce on the
  widget's quick-action Intents.
- Gate: 68 contracts, 16 suites; docs: CLAUDE.md line 20, AUTOMATION.md, the
  30 header's «not applied» drift.

## v404 — the food log's miniature hero: a closed day reads as a verdict

«بدي صورة مصغّرة نفس الي بالصفحة الرئيسية للأكل الي فيها دائرة … موضّح أنها
لأيام فاتت … مع سجل الأكلات تحتها، وبار الماء لا تحطه». The food log's day page
(`renderFoodLog`) replaces its four macro tiles with a miniature of the Food
tab's hero when targets are set: the calorie ring (144 px) beside the three
macro tracks, the eaten rows under it. On a CLOSED day (before today) the big
figure is the day's verdict — how far under or over the target it ended — with
`fl_day_under` «دون الهدف» / `fl_day_over` «فوق الهدف»; today keeps the hero's
own «متبقٍّ» / «زيادة». No water card, no pencil, no third «left» line, no
click (the hero opens the log; the log's card opens nothing), and nothing
that names the day — `.day-nav` already does. Without targets the four tiles
stay exactly as they were.

- **One arithmetic.** `nutritionGauge(date)` in js/food.js is the single
  source of the ring's dash, the left/over figure and the three macro
  percentages; `nutritionDashboardHtml` (the hero) and the new
  `nutritionMiniHtml` both read it, so the two can never disagree — case (h)
  of the suite navigates to both for the same day and deep-compares them.
- **The ring is 144 px and the type stays on the floor.** The centre's sub
  line («1,100 / 2,000 سعرة») wears `--fs-caption`, not a bespoke 9 px
  (nothing in the app renders under 11 px): 104 px wide in Arabic at normal
  scale, 113 under «Larger text», where the unit alone wraps (`max-width`
  75 %). The suite measures every centre line of ink against the ring's inner
  chord (`Range.getClientRects`), in both languages, at the app's largest
  `--fs-scale` (1.1), and refuses a ring the text does not fit — it refused
  132 (EN at 1.1: «93.9px wide, 91.9px chord»), 136 (AR at 1: «103.7px wide,
  99.4px chord») and a 144 that let the Arabic line stay whole at 1.1
  («113.1px wide, 103.3px chord») before the wrap was allowed.
- **Suite `scripts/test-food-log-ui.js`** (real clicks over `scripts/fp/server.js`
  on port 0; failed first on v402: «a closed day renders the miniature hero
  (.nutri-mini.closed) — found 0, with 1 .macro-totals»): a closed under-day,
  today, a closed over-day (danger ring, figure in `--text`), a delete
  re-rendering `#fl-summary` with the Undo toast, the no-targets tiles, the
  day arrows, AR/dark and EN/light. Gate: 68 contracts, 16 suites. Fingerprint
  net 160/160 identical — structurally: the views lane never sets targets, so
  the tiles path is what it captures; the miniature is proved by the suite.
- Built by a Fable agent in an isolated worktree; the lead took the one open
  decision (the type floor over a smaller ring) and merged.

## v403 — THE BARBELL is the logo: one glyph on every outside surface

«غيّر لوقو التطبيق إلى نفس اللوقو الذي يظهر في السبلاش … خمسة أعمدة على شكل
بار فيه أوزان». The owner made the splash's five bolts the app's mark, refined
into a barbell — and into the barbell the app already owned: `ICONS.dumbbell`
(outer plates 3×6, inner plates 4×12, a 5×3.2 shaft), the glyph the in-app
lockup already crops. Colouring B «الجمر», the owner's pick over the lead's A:
outer plates `#b84a00`, inner plates `#ff6a00`, shaft `#fdfaf7` on black; under
a light scheme `icons/icon.svg` steps the inner plates to `#e05c00` (3.40:1 on
the bone tile; the raw accent is 2.65:1 there) — no contrast exception carried.

- **Surfaces.** `icons/icon.svg` (the V, its slot, the hairline and the
  pinstripe are gone), `res/drawable/ic_launcher_foreground.xml` (three fills,
  ink 44 dp = 61% of the safe zone), `ic_launcher_monochrome.xml` and
  `ic_stat_vault.xml` (one white silhouette each; no `evenOdd` — there is
  nothing to cut), `icons/badge-96.png`, `icons/apple-touch-icon-180.png`, and
  the splash: `.vs-n1…n5` rest as the glyph in `--vs-g` (one glyph unit = 1 vmin,
  so the ink is 21% of the short edge, the width the five bolts had), the throw
  and the rises start from those sizes and end where they always did, and the
  hand-over parts from gap 0. The word, the door, the bloom and every timing
  are untouched.
- **Rasters are rendered, never hand-exported.** New
  `scripts/build-brand-assets.js` draws `apple-touch-icon-180.png` from
  `icon.svg` and the eleven `drawable-*/splash.png` from the LIVE stylesheet's
  frame 0 (measured on the xxxhdpi file: ink 268×154 px centred at 50.0/50.0%,
  exactly the three fills); `scripts/build-notif-icons.js` now draws the badge
  from `ICONS.dumbbell` (the six category tiles re-rendered byte-identical).
- **Checks that failed first.** Contract 72 «one glyph on every surface» reads
  the rects, the VectorDrawable path data and the resting `.vs-*` boxes (first
  keyframes included) and holds all five surfaces to the glyph within 0.02
  units — on v402: «icons/icon.svg: 1 of its 1 shape(s) are not rectangles»,
  «ic_stat_vault.xml: 3 of its 3 shape(s) are not rectangles», «the splash's
  first frame … outer #1 h 4.61 ≠ 6 (+17 more)». New suite
  `scripts/test-brand-icon.js` renders `icon.svg` at 512/192/48 in both
  schemes: fills by role, every plate ≥ 3:1 and the shaft ≥ 4.5:1, the ink
  inside the maskable circle (31.3% of the tile from the centre, limit 40%),
  and the touch icon and badge pixel-checked — on v402: «mark group holds 0
  rect(s)», «badge-96.png's silhouette spans [11,13,84,82], the barbell at 0.95
  spans [8,25,87,70]». The gate ticks 68 contracts and 15 suites. Fingerprint
  net: 160/160 view cells identical (the splash sits outside the views).
- **Docs.** `docs/BRAND.md` §1 rewritten — 1b the barbell (fills, geometry per
  surface), 1c the cut on the two public pages only, «the barbell is the mark
  again», the DON'Ts; the guide's identity section; the stylesheet's identity
  banner and its frozen-frame note.
- **Waits for APK 25 (owner builds).** The three Android vectors and the eleven
  splash PNGs. Until it is installed a phone launches with the v340 bolts for
  one frame before the barbell paints — accepted.
- **Unchanged.** The in-app lockup (`brandLockup`), `admin.html`'s plates, the
  cut wordmark on `get/` and `privacy.html`, the six category tiles.

## v402 — «استخراج وصفة» from the recipe calculator itself

«خلي مكانها مباشر من عند حاسبة الوصفة». The recipe editor, when it opens for a
NEW recipe (the add sheet's «حاسبة الوصفة» tile, or «وصفة جديدة» in وصفاتي), now
carries `#rec-import` «استخراج وصفة» right under its subtitle; tapping it closes
the editor and opens `openRecipeImport(date, onDone)` with the editor's own
`onDone`, so the imported draft returns where the calculator would have. An edit
of an existing recipe and an imported draft do not get the button. The picker's
`#sf-import` stays. Real-click case B8 (failed first: «the calculator carries
#rec-import — v401 has none (0)»; six planted defects each caught by name;
scoped to `.modal-overlay:not(.is-out)` because a sheet fading out for 320 ms is
still "visible" to Playwright). Fingerprint: only the two `recipe-new` cells
differ, by the one added button (52 px + 12 px margin). Noted, not changed: the
button stays visible after typing starts and, like the close X, drops what was
typed without asking.

## v401 — batch 6, the last: one weight rule, one context key, and a guide that is a guide again

The final batch of the 2026-09-25 review (`docs/REVIEW-2026-09-25.md` is the
ledger: 211 confirmed findings, batch → version table, the 65 lows still open,
the owner's actions). Every code change shipped with a check that FAILED first;
every pure refactor shows 0 differences in the fingerprint net. Six new
contracts (66–71; the gate ticks 67).

- **The kg↔lb rule lives once** — `toDisplayWeight` / `toStoredKg` / `kgToUnit`
  in js/ui.js. app.js carried eight per-screen converters and `KG_TO_LB` in
  eleven places, and a probe found 20 disagreements between them (the preference
  converters rounded to 4 decimals where the four copies rounded to 0.01 — they
  now round to 0.01, as the copies always did). **Contract 66** refuses a
  converter written by hand.
- **One context key per concept**: every dated screen reads `ctx.date`, a
  screen with its own unit `ctx.unit`; `dayDate`, `sdDate`, `runDate`, `foodLog`,
  `sdUnit`, `runUnit` are gone from js/ and from the two tools that drive
  screens. **Contract 67** refuses the old spellings AND every key a `navigate()`
  passes must be read by that screen (it caught the review's old `{dow}` shape).
- Dead `groupMusclesFromExercises` + `MUSCLE_INFO` removed (**contract 68**
  refuses an uncalled top-level function); five stale comments rewritten; the
  body.js header lists its real inbound edges; the four auth sheets share one
  error/busy/captcha kit (a 40-state real-Chrome probe is byte-identical before
  and after, in both languages).
- **The identity-layer banner had swallowed a rule since v364:** a `/*` opened
  inside the banner comment turned its prose into the selector of
  `body { --card-border: 0 }`, so body read `1px solid rgba(58,38,22,.10)` —
  nothing rendered differently only because every consumer is zeroed by name.
  Fixed; **contract 69** refuses a comment opened inside a comment.
- Arabic: the streak chip says «يوم واحد» / «يومان» (words, no digit) and
  digits from 3 (`streakFigure`); the seven food presets say «أرز»
  (`test-i18n.js` now reads the 598 catalogue strings too); the cardio icon
  chips are named in the reader's language; the «new cardio type» sub-sheet is
  the SIXTH sheet under `holdSheetFocus` (contract 64 counts 6).
- **Contract 70**: `version.json`'s `apk.url` must be on a host the two openers
  allow (the old Drive instruction would have left the download button dead).
  **Contract 71**: any document that writes out the script order must match
  `scripts/shipped.js`.
- **CLAUDE.md is a guide again** (154 KB, was 514 KB loaded into every
  session): 16 guide sections stay; the 84 release sections since v309 moved
  VERBATIM into this file (byte assertion: 136,108 + 378,973 = the original +
  the pointer + this header). Load-bearing invariants that lived only in a moved
  section got one-line pointers naming the version; corrected along the way:
  «FIVE places rebuild the plan» → SEVEN, «Pending SQL: NONE» → pending/30, the
  three Drive lines, the seven-script order, «No automated test framework», the
  stale counts, and a signing paragraph (`~/.android/debug.keystore` is
  per-machine; the shipped signer's fingerprint; keep an encrypted copy
  off-machine). `README.md` rewritten for a new maintainer; `docs/AUTOMATION.md`
  brought to 14 suites and the current tools; `docs/LLD.md` marked historical.
- **Skipped, recorded in the ledger:** `maintain:modules#4` (DB.* has two write
  disciplines) — touching every storage caller is not a small, provable change.

67 contracts · lint · **14 suites, 0 failed, 0 skipped**. `ux-flows.js` identical
to v400 line for line. Fingerprint: 0 differences on every pure refactor; the
intended diffs are the sixth sheet's role/name/tabindex and the «أرز» names.

## v400 — «استخراج وصفة»: a recipe from a clip, a link, a photo or text

«اخلي فيه زر معين عند وصفاتي اقدر اعطيه فيديو او صوره او نص وهو يستخرج المكونات
ويحسب سعراتها». Planned by Fable (`~/.claude/plans/twinkling-forging-pelican.md`),
built by Opus in two commits (A = the Worker's `recipe` mode, shipped in v399;
B = this). The owner's decisions: the video is a clip saved in the gallery OR a
link (YouTube full, TikTok caption + cover, Instagram best-effort); the result
opens the existing recipe editor PREFILLED for review; clips are short (≤ ~5 min);
a 0-kcal ingredient (salt, water) is accepted as is.

**Where:** «وصفاتي» (the saved-food picker's recipes tab) — `#sf-import`
«استخراج وصفة» beside «وصفة جديدة» in `.sfp-actions`, shown on that tab only via
`style.display` (never `[hidden]`: `.btn` sets its own display — the v332 trap).

**How a clip is read — ON THE DEVICE, never uploaded whole** (`decomposeVideo`,
js/foodai.js): a hidden `<video>` over a blob URL, ≤ `RX_FRAMES` (10) evenly
spaced stills drawn to one canvas as JPEG ≤ 768 px (q .6, then .45 to fit
`RX_FRAME_B64` 150 000), the soundtrack decoded with `OfflineAudioContext` →
mono → 16/12/8 kHz to fit `RX_AUDIO_B64` 1 800 000 chars of 16-bit WAV (≈84 s at
most; a longer soundtrack is cut and the editor's subtitle says so; no track /
silence / a decode failure → stills only, with a note). `Infinity` duration
(MediaRecorder WebM) falls back through `currentTime = 1e101`; every await races
the cancel signal; cleanup is in `finally`. A clip over 10 min is refused
(`rx_video_long`). The sound is decoded after the stills to keep peak memory down.

**The request** (`FoodAI.analyzeRecipe`, through the ONE `workerPost`):
`{mode:'recipe', lang, frames[], recipeAudio?, recipeText?}` or `{mode:'recipe',
lang, link}` — recipe-only field names, so the OLD Worker answers `400 'no input'`
before its budget and the sheet says «غير متاح بعد» (`rx_unavailable`; nothing is
spent — B3 proves it). A link is refused on the phone when its host is not one of
the Worker's eleven (`rxLinkKind` mirrors `readLink`; a node case holds the two
lists equal); `LINK_UNSUPPORTED` / `LINK_BLOCKED` map to `rx_link_unsupported` /
`rx_link_blocked`, checked BEFORE the old-Worker rule (both arrive as 400). Nothing
is cached. **Contract 65** holds the client budget under the Worker's caps
(stills × size, audio, text, 30 ingredients, the editor's maxlengths) and fails
loudly on any number it cannot read.

**The sheets** (`openRecipeImport(date, onDone)`, js/food.js — one `open*`, one
`fp/modals.js` entry, placed LAST because openModal numbers sheet titles with a
page-wide counter): source tiles (video / link / image / text, hidden pickers
without `capture`, the privacy line) → confirm (clip name+size and an optional
caption `#rx-text`; `#rx-link`; a photo thumbnail via `recipeImage` 1600 → 1280 px;
text required) → a HELD processing sheet (cancel, meter `--rx-p`, live step line,
error slot, «رجوع» / «أعد المحاولة» that re-sends the kept stills and sound only; a
MutationObserver aborts when the sheet goes; session and owner checked) → the
draft built FIELD BY FIELD (never spread the Worker's object — `cleanMealItems`
keeps extras), names ≤ 60, qty ≤ 24, zero rows `_manual:true` and `_src:'ai'` →
**`closeModal()` FIRST** (a held sheet makes `openModal` return null), then
`openRecipeEditor(date, draft, onDone)` + `rx_review_toast`.

**The editor learned drafts:** `existing` without an id is a draft — title
`rx_review_title`, the import's notes in the subtitle, an empty name refused first
with `rec_need_title` (the old wrong message was «أضف مكوّناً واحداً…»), and
`existing && existing.id ? update : add` (a draft used to save only because
`update(undefined)` happened to create). 40 new keys in both dictionaries
(`test-i18n.js` passes); CSS after `.ai-capture-row`, tokens only, the meter fills
from the reading edge in both scripts.

**Checks, all failing first:** `test-plan-import.js` clientRecipe/helpers (export,
old-Worker rule, exact payload keys, the single fetch, `rxWav` header bytes,
`rxAudioPlan` 60/75/100/300 s, `rxFrameTimes`, `rxLinkKind`, the host mirror);
contract 65; contract 36's entry; **B1–B7 real-click cases** in
`test-convenience-ui.js` — B2 generates a 2 s WebM WITH sound in headless Chromium
(canvas `captureStream` + an oscillator → MediaRecorder) and asserts the stills,
the 16 kHz mono WAV, the caption, that the WebM header never left the phone, and
the editor's rows and save shape. 18 planted mutations, 18 caught. Fingerprint:
views 160/160 identical; sheets differ only in the three saved-food cells (the
`.sfp-actions` wrapper) and the new `recipe-import` cell. `ux-flows.js` identical
to v399 line by line.

**⚠️ The Worker is NOT deployed yet** (wrangler's login on this PC expired — the
owner runs `npx wrangler login` then `npx wrangler deploy` in
`backend/worker/`). Until then the button answers «غير متاح بعد» and spends
nothing. **Owner, after the deploy:** a real reel (~60 s), a 3-min clip (sound cut
at ~84 s), an iPhone `.mov`, a low-end Android, a YouTube and a TikTok link, a
caption with an injection attempt; read the CPU line in Workers Logs (the free
plan allows 10 ms; this PC measured ~4.7 ms handler + ~7 ms upload encode for a
typical clip — the recorded next step if it is over is a raw-bytes pass-through).
Editing an imported row's amount re-estimates it through the editor's batch path
(review finding bugs:food-body#9 lives there, not in the import).

61 contracts · lint · **14 suites, 0 failed, 0 skipped**.

## v399 — batches 4, 5 and 8: the Arabic is فصحى, «Larger text» is larger, and the recipe Worker

Batches 4 (Arabic quality + i18n integrity, 18 findings), 5 (design system +
accessibility, 6) and 8 (performance, 1) of the 2026-09-25 review, plus
**commit A of «استخراج وصفة»** (the Worker's `recipe` mode — client half in
v400). Every fix shipped with a check that FAILED first. New suite
`scripts/test-i18n.js` (120 problems on v398, 0 now); **contracts 60–64** (56–59 are unused numbers).

**The Arabic is formal, and a suite keeps it so.** `test-i18n.js` refuses a
dialect word list in every ar value (its 17 hits were exactly the reviewer's:
بتصير، فاضية، بينحذف، شي، صار، نهارك، رز، الغدا، الإيميل، «ما … بعد», «سجّل دخول»
without its article), pins one term per concept anchored on the EN column
(«التذكيرات» = Reminders, «الإشعارات» = Notifications, «غ», «محادثة», «طعام»,
«الجلسة»), checks the count ladders through the REAL code (`daysAgoLocalized`
now says «منذ يومين / منذ 3 أسابيع / منذ شهرين» and «1 week ago»; `streakUnitLabel`
and `suppStreakLabel` replace the `.replace('ago','')` hack; water/hours/streak
reminders have `_1/_2/_n/_many` forms; «1 1 day» is gone), one digit script per
phrase, the training reminder in the user's unit (`{w} {u}`), `planDayName('Workout')`
→ «يوم تمرين», the delete-account and coach errors through translated keys, and
the coach prompt in فصحى under the Worker's cap. Partial by decision: «كارب» stays
until a box measurement; the Latin g beside figures (v374 rule) and «الأكل» stay.
Owner decision pending: the streak chip reads «2 يومان» (digit beside the dual)
vs the flat «2 يوم».

**«Larger text» reaches every size.** It grew 14.8% of on-screen text; now 99.1%
(the lockup is a mark). 302 px font-size literals became tokens or
`calc(Npx * var(--fs-scale))` (`--fs-scale` 1 / 1.1) — **contract 62** refuses a
new literal outside five named exceptions, **63** refuses `body.text-lg` rules
nested inside `:root` (they were swallowing the `--fw-*`/`--tracking-*` tokens on
WebViews without CSS nesting). Normal size is byte-identical in the fingerprint
net (no font-size change in 160 views). `ux-audit.js --text-lg` / `--compare A B`
measure it (exit 1 on any clipped box).
- **Every field has a name** (30 unnamed, 57 placeholder-only → 0):
  `labelSheetFields()` in `openModal` ties captions to fields (a MutationObserver
  covers fields drawn later); ~10 fields got `aria-label` from existing keys.
- **Focus lives inside every sheet:** `openModal` focuses the `[autofocus]` field
  itself (the browser honours the attribute once per page); one `trapTab` pulls a
  forward Tab from outside back in; the five sheets on `.app` use
  `holdSheetFocus(overlay)` / `release()` (**contract 64**), focus returns to the
  opener, and stays inside after a repaint.
- **A chosen option says so:** `setChosen()` writes class + ARIA state in one call;
  exclusive groups are named radiogroups, day toggles `aria-pressed`, the bottom
  nav `aria-current` (**contracts 60/61**: 33 stateless options, 13 bare class
  flips, 8 unnamed swatches → 0). The schedule sheet binds only its own seven days
  (it was listening to Home's chips).
- **Tap targets:** 25 controls under 44 px → 0 (halos or the 36/44 rungs; two
  sticky bars painted over their halos — 8/4 px more top margin). Reduced motion
  now holds in dark mode too (the theme classes overrode it: 260/400 ms → 0).
- **muscle-sessions** renders the newest whole days up to 30 sessions with «show
  more» (526 sessions: 12,838 nodes / 143 ms → 761 / 18 ms; ×4 CPU 1,157 → 42 ms).
  `fmtNum` caches one `Intl.NumberFormat`.

**The Worker's `recipe` mode (commit A, NOT deployed yet).** Recipe-only fields
(`frames[]`, `recipeAudio`, `recipeText`, `link`, `lang` enum) under a fixed
`RECIPE_SYSTEM` (the source is DATA, never instructions; every ingredient once;
name without amount; qty as written; figures for the whole amount, never per
serving; zero rows kept; ≤30 items; EN + AR examples), `clampRecipe`, `readRecipe`
(audio/stills checked head+tail and for `"`/`\` — a raw splice into the JSON body
is safe only for pure base64, and the tests plant the injection), the body built
ONCE per request (`recipeWire`), links: YouTube via `file_data.file_uri` + first
300 s + low media resolution, TikTok via oEmbed (caption + cover), Instagram
best-effort (login wall → `LINK_BLOCKED`); a link walks MODELS under ONE shared
deadline (`LINK_ATTEMPT_MS` 60 s; a 429/404 passes on, anything else ends it, the
video is never read twice); `LINK_UNSUPPORTED` (400) / `LINK_BLOCKED` (502) as
literals on both sides (contract 30); the eleven allowed hosts pinned across the
header, the README and `readLink` (L7). On the OLD Worker every recipe request is
`400 'no input'` before the budget. Measured on this PC: a typical 60 s clip costs
~4.7 ms of handler time (~12 ms with the upload encode) — the free plan allows
10 ms; **read the real CPU in Workers Logs after the deploy**; the recorded next
step if it is over is a raw-bytes pass-through. Owner: `cd backend/worker && npx
wrangler deploy` (this also ships the v391/v397 Worker changes).

60 contracts · lint · **14 suites, 0 failed, 0 skipped**. Fingerprint net: no
element added or removed, no font-size change at normal size; the diffs are ARIA,
`for=`, halos and the two 8/4 px margins. Still open from these batches: the «new
cardio type» sub-sheet is a sixth sheet outside the focus handling; the cardio
icon chips are named with raw English ids in Arabic.

## v398 — batches 2b and 3: Back knows every sheet, and what the watch brings back

Batches 2b (router, sheets, Home, notifications, dialogs — 21 findings) and 3
(food and body — 14 findings) of the 2026-09-25 review. Every fix shipped with a
check that FAILED on v397 first; the finisher re-proved all of them independently
against a `git archive` of v397 (exactly contracts 49–55 fail there, the other 48
hold; 27 of 27 new real-click cases fail there, all pass here). Seven new
contracts: 49–55.

**Back knows the sheets that live on `.app`.** `goBack()` closed the lightbox,
the food add-sheet and `#modal-root` — not the rest, train-anyway, reorder and
notification-permission sheets, so Android Back on Home with the rest sheet open
QUIT THE APP. Every `.app > .sheet-overlay` now carries a `__close` hook the
router, the Escape handler and `navigate()`'s teardown call (`liveAppSheet` /
`closeAppSheet`); **contract 49** pins it. Twelve back arrows hard-coded with
`data-goto` (they navigated FORWARD and grew the stack) are `data-back`
(**contract 50**, 17 arrows, 0 named) — including the food log's, whose arrow
sent every entry point to «food». A toast is raised after `navigate()` («train
tomorrow's session today» kept losing its Undo).

- **Sheets that must be answered are never replaced** — `openModal({hold})`
  defaults to `!dismissible`, the unreadable-storage dialog is held, and the
  boot-time weekly review opens only on Home over nothing (`bootSheetMayOpen`;
  **contract 52**). The conflict dialog runs ONE choice: both cards disable on
  the first tap. A pull that brings an existing account clears the first-run
  card. The widget's launch URL is spent once per launch (`DB.launch`), so the
  post-release reload cannot pour the cup twice.
- **Plan day names read in Arabic everywhere** — the hero, the day view, the
  session day, the run title and summary, the slot editor and the training
  reminder all go through `planDayName()` (**contract 51**). Arabic search folds
  hamza/alef, taa marbuta, alef maqsura, tatweel and diacritics (`DB.search.fold`,
  both sides). The 30-day volume and the one-day view print in the user's unit;
  the day's sleep sums every entry as H:MM.
- **Notifications:** three reminders due in one minute no longer leave the bar
  stuck — one queue per channel, no write into a leaving bar; a reminder asks one
  predicate, `DB.notif.stillDue()`, when it is armed AND when it fires (a ticked
  supplement, a met calorie target, a kept streak no longer fire; **contract
  54**); the weekly review's «one comparable improvement» can appear at last —
  `weekRanges()` hands out Dates, and one reached `addDaysISO()` as
  `'NaN-NaN-NaN'` (**contract 53** refuses that read). A time picked in the
  supplement sheet is saved on Save, not only after «أضف وقتًا». Deleting a custom
  exercise takes its photo off the server (`deleteCustomExercise`, both paths;
  **contract 55**).
- **Food:** a recipe with a trailing empty row saves; a row with figures and no
  name is named as the problem (`rec_need_name`). `parseGrams` reads «0,5 كغ» as
  500 g and «1,000 g» as 1000 (the comma rule is shared with the servings
  scaler; the helper is module-scope now). A negative figure is refused by name
  and clamped in `DB.foodLogs.add` / `foods.add` / `foods.update`. A meal's
  portion has a ceiling the sheet names (`DB.mealBundles.maxPortion`,
  `cx_portion_cap`). The barcode lookup answers found / unknown / failed / busy /
  gone: a miss clears the previous product, a network failure is retried, the
  camera keeps scanning after a typed miss. Closing the voice sheet mid-recording
  uploads nothing; a camera or mic granted after the sheet closed is stopped.
  Every Worker call goes through `workerPost()` with a 90 s deadline
  (`ai_err_timeout`).
- **Body:** a deleted watch night or session STAYS deleted — `healthDeleted`
  keeps the hcKeys for 32 days (cap 200, pruned at delete, validated, not
  user data), and both importers skip them. A walk ticked on Home and then
  imported from the watch is ONE row (the import adopts the `planAuto` row: id
  and planId kept, the watch's figures taken). A hand-logged night and the
  watch's night that overlaps more than half of the longer stretch merge.
  «خروج ومسح هذا الجهاز» signs nobody out when the upload failed: it asks first
  (`logout_unsynced`).

55 contracts · lint · **13 suites, 0 failed, 0 skipped** (`test-sync-status-ui.js`
~100 s now: 27 more real-click cases). `ux-flows.js` all lanes LANDED, resume
RESUMED.

## v397 — batches 2a and 7: the workout core, and the budget nobody could bill

Batch 2a of the 2026-09-25 review (17 findings, the guided run and the day
card), plus batch 7 (backend + Worker, 7 findings — the SQL is written for the
owner, not applied). Every fix shipped with a check that FAILED on v396 first.

**Undo offers only what the write just wrote.** `offerUndo` used to fall back to
the newest undo entry, so a save that changed nothing — deleting an empty row, a
no-op edit — offered an Undo that reversed an earlier, unrelated change (three
lenses found it independently). One helper, `withUndo(write)` (js/app.js), marks
the newest entry before the write and hands back an entry only if the write added
one; every offerUndo-after-write site goes through it, and **contract 48**
refuses an `offerUndo` that reads the undo list or is called with a message
alone. The PR toast now carries the Undo instead of being erased by it (both
sites), in the sheet's own unit, and the sheet buzzes on a record.

- **The suggestion tap fills a placeholder and writes nothing** — the ✓ logs it,
  with Undo («سُجِّلت بالأرقام المقترحة»). The invented-set class is closed.
- **PR detection** judges the guided run against history only
  (`prSnapshot(exId, existingId)`) and re-judges the stashed message on every
  commit; `prPrior` reconciles the sheet and the day card (re-saving a record does
  not announce it twice; a first-ever session is never a record).
- **`storedSet` (js/storage.js) is the one per-set rule** for loadState, add and
  update: an edit overwrites reps/weight/done and carries every other field
  along, so an older build can no longer strip what a newer one stored.
- **The day shows what was logged**, not only what the rotation assigns:
  `dayIds` = the plan slot plus every exercise with a session on that date, the
  substitute in its place (sessions carry an optional `replaces`), and
  `runResumeIdx` reopens the run where it was. A calendar day before the plan
  began now shows its training. Reorder appears only for a multi-exercise slot;
  a logged-only card has no «remove from day».
- **The rotation keeps today's workout when its shape changes**: `planPosition`
  / `anchorAt` re-anchor on `setTrainingDays`, `addSlot`, `removeSlot` and the
  importer's append (no new plan field, so none of the SEVEN rebuild sites
  moved). An empty plan gets no anchor on load; `addSlot` anchors when the plan
  is built, not when the app happened to open.
- Also: «Remove from cycle» is one undoable write with Undo on its toast;
  applying a template over a plan that holds exercises asks first; the trash
  works before anything is stored; `reorderMerge` writes nothing when nothing
  moved and never resurrects an exercise removed meanwhile; a rest day's «Add
  exercise» is a one-off, never a new rotation slot; a half-typed row takes the
  other figure from its ghost and the card is rebuilt from what was stored;
  deleting an exercise drops every undo entry that could bring an orphan session
  back (`forgetUndoOf`); a new empty workout no longer says «Day saved».
- **Partial:** a swap with nothing logged, and drops, still live only on the
  screen and are lost on leaving (bugs:app-3#7). The planner's ↑/↓ slot reorder
  still moves today's workout — same class as the re-anchor, not in the finding.

**The resume probe was wrong, not the app.** `ux-flows.js` said the run did not
resume because the reopened page is a fresh boot and the weekly-review sheet
rose 400 ms later over session-day; the tap meant for «الوضع الموجّه» closed the
sheet instead. The probe now lets the boot timers run, closes whatever the boot
opened with a real tap on its own line, and records what every tap lands on;
forcing the run to open on its first exercise makes the lane fail by name.
Measured: the run reopens on the same exercise, rows 3→3, tick kept, DB
unchanged — RESUMED. (A real user can still tap into that sheet after a reopen;
noted for batch 2b.)

**Batch 7 — the shared AI budget** (`backend/pending/30_ai-budget-and-caps-v26.sql`,
NOT applied; supersedes 29): `ai_budget_take()` takes NO arguments — 60 per
account and 800 in total per UTC day are constants in its body (the old
`(integer, integer)` overload let any signed-in caller pass 1e9 and drain the
shared counter); the global counter lives in its own `ai_usage_global` table so
28's foreign key can be VALIDATED and the sentinel row goes; banned/disabled
accounts get `blocked` (`is_banned()`, the one place the ban reaches the Worker);
`feedback`/`client_errors` lose table-level INSERT for column-level grants on
exactly the columns cloud.js sends, and a BEFORE INSERT trigger stamps
`created_at = now()` so a backdated row cannot dodge the hourly caps. Four VERIFY
blocks call every path they constrain; the transaction rolls back whole. The
Worker (not deployed): logs a budget-RPC failure by status/code (fail-open kept,
by decision, but never silent), audio runs under a fixed `AUDIO_SYSTEM`,
`MAX_ITEMS` 40 in every mode, English twins for every few-shot example (3 of 5
English meals came back in Arabic, measured live). `unverified/` is retired into
`archive/`; backend/README rows 01, 06, 10, 11, 26–28 corrected; 28's VERIFY used
`position(x in y)`, which cannot compile — `strpos()` now.

**Owner, by hand:** (1) backup, then paste `backend/pending/30_…sql` whole into
the Supabase SQL editor and Run — expect exactly `VERIFY 1 ok` … `VERIFY 4 ok`;
make one AI call and confirm `ai_usage_global.n` rose by one; then `git mv` it to
`migrations/` and move its README row. (2) `cd backend/worker && npx wrangler
deploy` (no secret change). After the deploy: remove `VOICE_PROMPT` from
js/foodai.js with contract 24's clause, and bump the AI cache key once.

48 contracts · lint · **13 suites, 0 failed, 0 skipped** (`test-sync-status-ui.js`
now ~57 s: twenty new real-click cases). `ux-flows.js` all lanes LANDED, resume
RESUMED.

## v396 — the review's first batch: what a synced blob may carry, and a push that cannot conflict with itself

«راجع الكود والداتا بيس والتصميم والذكاء الاصطناعي … وصيانة التطبيق لو بكرا راح
يشوفه مبرمج محترف». An 18-lens review (77 agents, every non-low finding read again
by a skeptic) returned 211 findings; this is the first of eight batches, the one
about security and the data layer. Full ledger: `docs/REVIEW-2026-09-25.md` (lands
with the last batch). Every fix below shipped with a check that FAILED on v395
first — the failure text is in the suites' own comments.

- **A blob is CLAMPED where it comes in, not trusted at the sink.** `prefs.lang`
  reached an `href` and `prefs.unit` five templates unescaped, so a backup, a
  pull or another window could carry markup into both. `loadState()` now clamps
  lang to en|ar and unit to kg|lb (theme was already clamped by the v210
  migration), `setLang()` clamps too, and **contract 46** refuses any sink that
  prints either as text. Logged cardio rows are normalised the same way
  (duration/calories become finite numbers) — the week totals were string
  concatenation with a poisoned value, on the Cardio tab, Home's `data-count`
  and Compare. Record lists must hold objects only; a food-log day must be an
  array, a supplement day a map; and an import or pull whose RELOAD lands
  READ-ONLY is a FAILED import: both keys are put back (`storeSnapshot` /
  `restoreStore`) and it reports false.
- **The app no longer conflicts with itself.** The nine `push-version-moved`
  rows with `localVer == remoteVer` (the open lead at ~line 1947) had two causes,
  both closed in `test-multi-window.js` / `test-sync-status.js`: a sibling window's
  slow reply wound the shared version BACK under the row (`advanceVersion` only
  moves it forward; pushes are serialised across windows with Web Locks), and a
  push whose reply was lost had its stamp overwritten by the next push
  (`pushEarlier` keeps the last few unanswered stamps until the server next
  answers). A genuine remote change still returns `'conflict'` — that case is in
  the suite too. `noteConflict` now records `sentVer`/`sentStamp`/`earlier`.
- **The rescue slot is not spent on routine pulls** — `applyRemote` snapshots
  only when the device is dirty or not linked. `setReviewSeen` is a
  `saveLocal()` write (it ran at load + 400 ms and manufactured the false
  'conflict' the hardening pass warned about); `housekeepingIsNotAnEdit` lists all
  six boot-time housekeeping writes and proves each is silent.
- **A photo removed while its upload is in flight stays removed:** uploads are
  serialised per exercise, the pointer is written only if the bytes are still
  the photo, and a late upload deletes its own object. An unchanged, backed-up
  photo is not re-uploaded on a rename.
- **A newer build's blob is kept whole.** `SCHEMA_VERSION` (js/storage.js) is
  stamped on load and never lowered; sets are normalised, never rebuilt, so
  unknown per-set fields survive; a blob stamped higher than this build's is not
  pushed (`DB.schemaTooNew`, status 'blocked') and «keep this device» refuses to
  force over it. Bump the constant when a stored shape changes meaning.
- **Login CSRF closed.** supabase-js 2.108's `detectSessionInUrl` accepts a
  function; `urlSessionAllowed` takes a URL session only for the Google return
  THIS tab started (one-shot sessionStorage mark, ten minutes) or a
  `type=recovery` link whose token names the signed-in account (or no account,
  on a device holding no one's data). Anything else is stripped from the address
  bar and toasted (`auth_link_refused`). **Contract 47** holds
  `VAULT_KEYS.authToken` equal to the key the SDK derives from `SUPABASE_URL` and
  keeps the hook wired. Residual, stated: a completely fresh browser still
  accepts a crafted recovery link — there is nothing of the victim's there.
- **A guided run is not ten uploads.** While the run is open the first change
  arms one 5-minute timer and later sets ride along; leaving the screen, the app
  going to the background, or the timer sends it; a pull cancels a held push;
  `flush()` is untouched. Measured: 10 sets → 2 uploads during the run + 1 on
  leaving, nothing left dirty.

Still open from this batch, for later batches or the owner: `admin.html` creates
its client on the SDK defaults (the same CSRF shape); removing a backed-up photo
never deletes its bucket object; the older set editors still rebuild sets from
reps/weight/done; the save centre's 'blocked' button opens the conflict dialog,
which does not fit the newer-schema case. After release: one real password-reset
link on a device, and one real Google round trip once the provider is on.

47 contracts · lint · **13 suites, 0 failed, 0 skipped**. `ux-flows.js` unchanged
against v395 (its resume probe fails on v395 too — batch 2).

## v395 — every row the sleep row's shape: the figure row

The owner, on v394: **«خلّي صفّ الكارديو وأيّ شي آخر بيتّفق بالتصميم القديم
يصيروا زي التصميم الجديد»**. «The old design» is the `.data-row` component —
tile first, title and meta, a value, a pencil and a bin — and seven sites
still drew it. All seven are the **figure row** now, one component:

| site | figure | end square | the row is |
|---|---|---|---|
| sleep ledger (v394) | 6:40 | sleep tile | the door → the night's sheet |
| cardio ledger | 30 د | the type's tile | the door → the session's sheet (Delete moved in) |
| Home — today's cardio | 30 د | **the tick / the undo** | a task row, not a door |
| Program — cardio schedule | 30 د | the type's tile | the door → the schedule's sheet (it had Delete) |
| Program — top records | 142.5 kg | trophy | static |
| Personal records | 142.5 kg | trophy | static |
| «تماريني» | — (the photo leads) | — | the door → the exercise's sheet (Delete moved in) |

- **`figRowFig(value, unit, srLabel)` in `js/ui.js` is the ONE first column.**
  It is a flex container in the ROW's direction, so the figure hugs the row's
  start edge whatever its width (the v394 inset lesson, now structural rather
  than a `body[dir=rtl]` patch — that rule is gone). A Latin unit («kg»,
  «min») keeps the pair in ltr order, v374's rule for a measurement; an
  Arabic unit («د») follows the row, so «30 د» reads number-then-unit in both
  scripts. `srLabel` names a figure whose meaning the eye takes from context
  (the record row's «أعلى وزن»).
- **ONE square at the end of a row**: the category tile where the row is a
  door, the CONTROL where the row carries an action. Home's cardio rows are
  the second kind, so the tick took the tile's place and the type is named by
  its title.
- **Delete moved into the sheet** for the cardio session and the custom
  exercise, the sleep sheet's shape: `confirmDialog` → remove → repaint through
  the router → focus lands on the screen's add button. From the exercise's own
  page the sheet's delete leaves the page the way that page's own delete does.
- A cardio session with **0 calories** draws no «0 سعرة»: that is not a fact
  about the walk.
- `.sleep-row*` → `.fig-row*`; `.pr-row`, `.pr-stats` and the
  `.data-row.is-done` wash went with their last users.

Measured seeded at ar/dark/375 and en/light/412, every site: row heights 72
(76 with sleep's edge; 73 inside Home's block, whose rows run to the block's
padding), the figure 14px from the start edge, the end square 14px from the
end, 0 controls inside a door, 0 overflowing descendants, each door opening
its sheet, each sheet delete removing its row and landing focus on «سجّل» /
the add button.

### What the pre-push review found — 19 agents, 4 lenses, every finding verified

- **The exercise page's delete from the sheet showed no toast.** `navigate()`
  hides any toast it finds, and the sheet raised its toast BEFORE navigating
  — the v296 rule, missed. It navigates first now, with the page's own
  «تم حذف التمرين».
- **`overflow: hidden` on every figure row clipped Home's tick** — its focus
  ring and one pixel of its 44px halo, because a Home row is a div holding a
  control flush to its edge. The clip exists only so sleep's edge reaches the
  card's corners, so it lives on the door rows (`button.data-row.fig-row`) now.
- **Focus after a sheet delete** now lands on an add control on every path:
  the cardio schedule's sheet (a door since this release) and the exercise
  sheet reached from the post-create toast on other views, not only
  «تماريني».
- **A weight column needs a wider floor.** «142.5 kg» outgrows the 76px that
  fits «10:15», so the record titles started at different x down one list;
  `figRowFig(…, wide)` gives weights 100px. Measured: both titles at 126px.
- The record sub-line's «166 kg» could wrap between number and unit
  (`.fig-row-sub .num { white-space: nowrap }`); the `.sr-only` label was
  positioned against `.app` and did not scroll with its row
  (`.fig-row-fig { position: relative }`); the door rows' names now read
  figure-first, the way the row reads.
- Dead: `.data-main`, `.data-title`, `.data-meta`, `.data-value` had no users
  left, and `.data-icon`'s 42px/20px sizing was overridden everywhere — it is
  colour and centring only now. Three comments that still described the
  [42][name][42] geometry and a «meta line» were rewritten.
- **Refuted but fixed anyway:** the exercise sheet was titled «تعديل الجلسة»
  (Edit Session) — pre-existing, but the «تماريني» row now leads straight
  into it and it now holds the delete. `edit_exercise` «تعديل التمرين».

**Still on the old pattern, deliberately NOT converted here** because each is
its own component rather than the `.data-row` the owner pointed at: the
supplement row (a toggle plus a pencil), the food-log rows, an exercise's
session history, the weight history in its sheet, and the recipe cards. Each
is a design decision about a different screen.

> ⚠️ **THE PATCHER FOUND A FILE WHOSE LINE ENDINGS CHANGE INSIDE ONE
> BLOCK.** `js/body.js`'s cardio row mixed CRLF template lines with LF comment
> lines written by an earlier edit, so an anchor matched in neither ending.
> The patch now normalises each file to LF before matching; `core.autocrlf`
> stores LF in the repo either way, so the committed diff carries only the
> real edits (177 lines in, 144 out, across four files).

## v394 — the sleep row: the number first

The owner, on the v389 row: **«تصميمها مش مرتب — غيّر التصميم بشكل أرتب
وجذري»**. Three directions were drawn on a design canvas beside the current
row, each at the app's own tokens; he chose **ب · الرقم أوّلًا**.

The v389 row put five things in one line — a range that wrapped to two, a
caption, the stage bar, the figure, and two icon buttons — and measured
**128px**. Now:

- **The duration is the row's identity**, at title size (26px mono) in the
  first column; the range sits beside it — one ltr run that breaks only at
  the arrow if a zoomed font ever forces it (v374/v389; a `nowrap` first
  written on it was INERT, `.time-range { white-space: normal }` sits later
  in the file and wins, and the review caught that its behaviour is the right
  one); «من الساعة» under it only for a watch night; the tile shrinks to
  36px at the row's end; the stage bar is the card's own **bottom edge**
  (`.sl-edge`, 4px, no radius). A night with no stage data draws the empty
  track, so every row keeps one shape and an empty edge says «no stage data»
  rather than painting a fill that means nothing.
- **The row holds no controls: it IS the control.** The whole row is a
  `<button>` that opens the night's sheet, and **delete moved into that
  sheet** — the meal card's precedent (v314) and the recipe view's (v391). The
  pencil and the bin were half the old row's height in halos alone.
- `.sleep-row-text` is a flex column with `align-items: flex-start`, so the
  ltr range hugs the row's reading edge in both scripts with no
  per-direction rule.

The pre-push review (four lenses, every finding adversarially verified)
added two things: **the button's accessible name** — its text is three
unlabelled numerals, «7:30 11:10 PM 7:05 AM», in which a screen reader cannot
tell the duration from a third clock time, so `aria-label` carries the date,
«مدة النوم», «وقت النوم», «وقت الاستيقاظ» and the source around the visible
strings; and **focus after delete** lands on the ledger's «سجّل» button
rather than `<body>` (the repaint detaches the row `closeModal()` had just
focused — inherited from the v389 path, fixed while here). Two more: the
row's press joins the **global press list** (fast `--ease-out` down, 300ms
`--ease-back` return) instead of its own overshoot curve on the way down;
and in Arabic the duration hugs the row's start edge — `.num` makes the
figure `ltr`, so `start` in its 76px box was LEFT and «7:55» sat 15px further
in than «10:15»; `body[dir="rtl"] .sleep-row-dur { text-align: right }`.
Six of the review's eighteen verifiers were cut off by a model usage limit;
every finding they would have checked was either already confirmed by
another verifier or is an «info — verified clean» note.

The label also surfaced two dialect strings the sleep SHEET had carried
since it was written — `wake_time` «وقت الصحيان» and `sleep_quick` «الصباح
الذي صحيت فيه» — the v336 per-screen sweep applied to a screen that sweep
never reached. «وقت الاستيقاظ» and «استيقظت» now.

The cardio ledger row beside it keeps its v389 shape: its icon is the type's
own colour and IS its identity (walk vs run), which is the one thing this
row's design moved to the end. Making them one shape is a separate decision.

## v393 — the completed workout says «مكتمل», and stops pointing at food

The owner, on the finished hero: **«ليش هنا طلع لي سجّل أكلك؟ … ما بدي تطلع
هنا سجّل أكلك بسبب إنه تحتها بشوي فيه لتسجيل الأكل»** — and: **«إذا أنهيت
التمرين يتسجّل إنه مكتمل، بس خلّي لها شروط: مش أي واحد يعمل تخطّي كل التمارين
ويحطّ إنهاء تحطّ له مكتمل»**.

The first is the v387 law read back at v372: the calories card directly below
IS where food is logged, so a «سجّل أكلك» line two cards above it named what
the screen already showed. Gone, with `home_log_food` from both dictionaries
(contract 38 named it). The completed hero holds **no control** now: the
eyebrow says «مكتمل», a soft check tile (`.hero-done-mark`, `--accent-soft`,
not a filled control) sits where the rest chip was, and the meta is the day's
own sets and heaviest weight.

The second was already true and is now stated in the code: **there is no
«finish» button that marks a day done.** `workoutDone` is coverage of the
PLAN — every exercise in today's slot has a session today with at least one
real set (`commitExercise` drops a row with no reps and no weight). Dropping
or skipping exercises in the guided run narrows the RUN (`runOnly`), never the
plan slot, so a run that skipped three of four and walked past the last reads
«1 من 4», not «مكتمل». Measured seeded: 4 of 4 covered → «مكتمل», the mark,
no button; 3 of 4 with the fourth dropped from the run → «قيد التنفيذ · 3 من
4» and the filled «أكمل تمرينك»; a fourth session with an empty set list →
still 3 of 4.

45 contracts · lint · 13 suites.

## v392 — same recipe, different amounts: the ingredients sheet scales

The owner, one release after the ingredients sheet: **«بدي بقصة الوصفة أقدر
أغير الكميات … على أساس إني بدي نفس الوصفة وكميات غير»** — asked which of two
readings he meant (edit the stored amounts, or scale them for today's
cooking), the second sentence answered it: the recipe stays, the amounts move.

So the servings line at the top of `openRecipeView` is the editor's own
stepper (`.rt-serv` / `.rt-step`, `rec_servings` / `rec_serv_less` /
`rec_serv_more` — zero new keys) used as a **SCALER, not an edit**: it opens
at the recipe's count, and every amount is rewritten in place at
`chosen ÷ base`. An amount is free text, so `recScaleQty()` moves only its
leading number — Latin or Arabic-Indic, with a decimal — and leaves the rest
of the string alone; a string with no number («رشّة») is left exactly as
written, and at the recipe's own count every amount is the original string
again, digits and all. Nothing is written to the recipe.

Measured seeded, ar/dark/375, a 4-serving recipe:

| servings | أرز بسمتي | دجاج | بصل | ملح |
|---|---|---|---|---|
| 4 (opens here) | 500 غ | ١ كيلو | ٣ حبات | رشّة |
| 5 | 625 غ | 1.25 كيلو | 3.75 حبات | رشّة |
| 2 | 250 غ | 0.5 كيلو | 1.5 حبات | رشّة |
| back to 4 | 500 غ | ١ كيلو | ٣ حبات | رشّة |

The floor is 1, the stored recipe is byte-identical afterwards, the step
buttons are 36px with the stepper's own 44px halo.

> **The probe caught the first version stepping 1 → 0 → 4.** `parseInt(v) ||
> base` reads a typed or stepped 0 as «blank» and jumps to the recipe's count
> — 0 is a number and `||` cannot tell it from `NaN`. It asks
> `Number.isFinite(raw)` now and clamps to 1–99.

45 contracts · lint · 13 suites.

## v391 — the recipe's name opens its ingredients

The owner, on the recipe card: **«بدي زر يكون بإمكاني أشوف المكونات عشان أعمل
الطبخة نفسها لما بدي إياها»**. The card had three controls — add, edit, delete
— and none of them was *read*: the only way to see what goes into «كبسة دجاج»
was to open the editor, a form.

**No fourth control was added.** The NAME is the door, which is the meal
card's own precedent (v314: «the NAME is a `<button>` that opens the
editor»), and `openRecipeView()` (`js/food.js`) is a read-only sheet: the
recipe's name as its title, one line with the one number a cook needs («٤
حصص»), then every ingredient with its amount **exactly as typed** — «500 غ»,
«١ كيلو», or nothing at all — never parsed, never scaled, and no macros: at
the stove the arithmetic is noise. The list holds zero controls; «تعديل»
under it is the way to change anything and returns to the picker the way the
card's own pencil does. Zero new dictionary keys — the title is the data, and
`rec_u_serv` / `rec_edit` / `close` already existed.

Measured seeded, ar/dark/375 and en/light/412: the name button 194–219×60,
the sheet named by `aria-labelledby` after the recipe, three rows with the
amounts hugging the end (`.rec-view-qty`, `flex: none` — `.cx-row > span` is
`flex: 1`, which would have split each row 50/50 with a two-character
amount), a blank amount rendering the name alone, 0 controls inside the
list, «تعديل» 44px tall and opening the editor with the same three rows. The
sheet is in the fingerprint net (`recipe-view`, contract 36).

### And «كرّر أمس» starts with nothing ticked

The owner, on the repeat-yesterday sheet: **«لا تجعل الديفلت كله مختار — لا
تجعل ولا شي مختار»**. v376 ticked everything on the reasoning that the common
case is most of the day; he has overruled it, and the sheet is a list to pick
FROM now. The add button is disabled until a box is ticked and re-derives
that on every change — a filled «أضف المختار» that answers a tap with «اختر
شيئًا أولًا» is a button that does nothing, which this project deletes rather
than ships. `fl_repeat_none` stays as the belt behind it.

### And the split's day names follow the exercise-name setting

The owner, on the templates sheet: **«ليش صارت أسماء الجداول معرّبة تمام وأنا
مختار إنها تكون كل الأسامي بالإنجليزي؟»** He was right: v383's `planDayName`
asked only «is the UI Arabic?», so a person who chose English exercise names
(`prefs.exNames === 'en'`) read «دفع / سحب / أرجل» over «Bench Press» — two
decisions on one screen. «Push / Pull / Legs» is the same vocabulary as the
exercise names beside it, so it takes the same decision: `planDayName` and
`tmplDisplayName` return the English name when `exNamesMode()` is `'en'`,
and the Arabic display map otherwise (`translit` is Arabic letters too). The
stored value never moves, as before. The sheet's subtitle — «اختار برنامج
يعبّي خطتك الأسبوعية», dialect AND a v387 subtitle that describes the sheet
you are standing on — went with it, from both dictionaries.

### Barcode: the amount starts at the product's own serving

The owner: **«خاصية الباركود ليش المنتجات اللي فيها قليلة، وممكن يطلع المنتج
صح بس وزنه مختلف كليًّا؟»** Two different answers. The coverage is the
database's, not the app's: Open Food Facts is the free, crowd-sourced source
and its Gulf shelf is thin — a product nobody has ever scanned into it is
«not found» here, and there is no free source with better GCC coverage to
fall back to. The weight WAS ours: the figures come per 100 g and the box
opened at **100 g for every product** — a 30 g bar, a 330 ml can — so the
product read as right and its weight as wrong. It now asks for
`serving_quantity` and `product_quantity` too, and `defaultGrams()` opens the
box at the label's serving, else a single-serve package (≤ 400), else 100.
Still editable; nothing else on the card changed.

### And the photo analysis that «got slow like never before»

Not measurable from here without a session token, so it is made measurable
instead: `callModel` in the Worker now logs **every attempt's model, status
and milliseconds** (Workers Logs, on since v388) and bounds each attempt at
**25 s** — a timeout falls through to the next id exactly as a network error
does. The likely shape, to be read off the next slow photo's log: the loop
tries three ids in order and each attempt re-uploads the photo, so a
rate-limited first id plus a slow second one is three sequential round trips.
Deployed with `npx wrangler deploy` (no secret changed).

45 contracts · lint · 13 suites.

## v390 — no zoom, «Continue with Google», and the hold that had no way out

Three owner instructions, one build workflow (Opus 5.5, six verifier
MUST_FIXes applied), and the sleep hero's arrow from the v389 pass.

### 1. «ما بدي ينعمل زوم» — the app is pinned to scale 1

The phone had enlarged the app mid-session. Two causes, two halves:

- **Web:** the viewport meta carried no `maximum-scale`, so a pinch or a
  double-tap scaled the whole shell. It reads `maximum-scale=1,
  user-scalable=no` now, and **contract 45** refuses a commit where either
  token is missing — proved by removing `user-scalable=no` and watching it
  fire by name, `index.html` restored byte-for-byte.
- **Native:** Android's WebView also honours the phone's own font-size
  setting through `textZoom`, which no meta can touch. `MainActivity.
  pinTextZoom()` sets it to 100 and `capacitor.config.json` carries
  `android.zoomEnabled: false`. **That half reaches phones only with APK 25**
  (built, unpublished — see §4); until then the web meta alone is what an
  installed phone gets, and the phone's font-size slider can still scale it.

The in-app «خطّ أكبر» (v380) is the accessible route and is untouched.
Inputs stay ≥16px: iOS ignores `user-scalable=no` and would focus-zoom.

### 2. Google sign-in — the web half is live but DARK, the native half waits for APK 25

**Web (`Cloud.providers()` / `signInWithGoogle`):** the button is gated on
`GET /auth/v1/settings → external.google`, one cached request per load, 4 s
ceiling, any failure reads as «shut». So it appears the moment the owner
enables the provider in Supabase and never before — a button for a door that
is not open would answer «provider is not enabled» after a full-page trip.
It is hidden inside the native shell: Google refuses OAuth in a WebView.

**Native (`GoogleSignInPlugin.kt`, Credential Manager + googleid →
`signInWithIdToken` with a raw nonce; Supabase hashes it SHA-256):**
contract 44 pins the JS ↔ Kotlin surface. Ships only in APK 25, and only
after the owner fills `plugins.GoogleSignIn.webClientId` in
`capacitor.config.json` — it is an empty string in the committed tree.

> ⚠️ **SUPABASE LINKS A GOOGLE IDENTITY TO AN EXISTING EMAIL ACCOUNT ONLY WHEN
> THAT ADDRESS IS CONFIRMED.** Sign-up here is auto-confirmed without
> verification, so «Continue with Google» on an existing email account creates
> a SECOND uid with the same address. `guardForeignBlob` treats that as
> «duplicate», not as a shared phone: nothing swept, pulled or pushed, and
> `showDuplicateAccountDialog` explains. `VAULT_KEYS.lastEmail` is a `{uid,
> email}` pair so it can never describe a uid other than `lastUid`.

### 3. The six MUST_FIXes, and the one that was a lockout

The verifiers' list, in the order they were applied:

| # | finding | fix |
|---|---|---|
| 2 | Back closed the non-dismissible hold dialog | `goBack()` returns early over a `[data-dismissible="0"]` overlay |
| 4 | the native Google tap set `ov.style.zIndex` inline to clear the auth gate | `body:has(> .auth-gate) .modal-overlay { z-index: 1001 }` in `styles.css`; the inline line and its dead `const ov` are gone |
| 5 | `test-multi-window.js` had no same-email case | `sameEmailSecondAccountIsHeld`, both entry points + push, 7/7 mutations caught |
| 3, 6 | reporting: the meta is a no-op inside the APK; textZoom needs APK 25 | §1 above, and CLAUDE.md's accessibility invariants |
| **1** | **the hold dialog's only button was «sign out» — a person whose old password is lost, or who wants two accounts, was locked out of the app for good** | **«المتابعة بهذا الحساب»** |

**#1 is the v351 shared-phone sweep offered DELIBERATELY.** `Cloud.
releaseDuplicateHold()` reads the uid and address from the SESSION (never
from an argument a dialog could get wrong), rescues the previous account's
blob under ITS uid — restorable by that account, refused to this one — sweeps
the device through `clearLocalUserData()`, and hands the device to the new
uid, so the next boot and the next push stop reading as a second account.
The sweep is one function now, `sweepToAccount(uid, email, prev)`, with two
callers: the guard when two different addresses prove a shared phone, and
the release when the person chooses. A rescue that cannot be written sweeps
nothing, exactly as the guard behaves.

> ⚠️ **ONE DIALOG, TWO STAGES, AND DELIBERATELY NOT `confirmDialog()`.** That
> helper closes the sheet on cancel — which here would drop the person into
> the empty second account with the hold still set and nothing on screen
> saying so. Both stages are the same non-dismissible dialog re-rendered, and
> «رجوع» re-renders stage 1, so there is no state in which the hold is set and
> the dialog is gone.

Measured in the running app, ar/dark/375 and en/light/412: two 50px buttons
per stage, `aria-labelledby` on both, `data-dismissible="0"` on both, no raw
key; «رجوع» → stage 1; a refused release keeps the dialog, re-enables the
button and toasts «تعذّر وضع البيانات السابقة جانبًا…»; an accepted one calls
`releaseDuplicateHold` once and reloads. The suite's new case
(`releaseSweepsUnderTheOldUid`, login + boot) asserts the rescue's
`uid === 'alice'`, the store no longer holds the session, the photo side
store went with it, `lastUid`/`lastEmail` describe the new account, and
neither the next sync nor a push says «duplicate» — **and it fails by name
when the release is mutated to claim success without sweeping.**

### 4. The sleep hero, and the release notes on what is NOT live

The v389 row fix left the hero above it wrapping «11:10» over «PM»; it uses
the same `.time-range` / `.time-word` idiom now, `dir="ltr"`.

**Owner steps, none of them code:** in Google Cloud create an Android OAuth
client with the debug cert's SHA-1 (`79:8A:7B:E5:A7:4F:1E:07:A1:04:16:F3:B2:
7F:D2:9E:47:ED:1F:83`) and a Web client; enable Google in Supabase Auth with
the Web client's id/secret (the secret never enters this repo — the owner
pastes it); write the Web client id into `plugins.GoogleSignIn.webClientId`;
then build and publish APK 25 (`versionCode` stays 24 in the committed tree
until that day). The web button lights up on its own the moment the provider
is enabled.

45 contracts · lint · **13 suites, 0 failed, 0 skipped**.

## v389 — the «الساعة» badge that sat in the middle of the sleep row

The owner: **«في النوم المسجَّل فيه علامة الساعة أو المزامنة — علامة الساعة بتيجي
بالنصف وشكلها مش كويس»**. Measured on an imported night at ar/dark/375 before
anything was touched:

| | |
|---|---|
| the badge's box | x 109–175 |
| its own title column | x 166–289 |
| the duration value's column | x 124–154 |

So the badge had **spilled 57px out of the title column and was sitting on top
of the value column**, beside `7:55`, reading as a third figure — exactly
«بالنصف». And the same screenshot showed the second half of «شكلها مش كويس»: the
title had wrapped as **«11:10» over «PM», «7:05» over «AM»** — four fragments.

### One cause for both: `.data-title` is a non-wrapping flex row

The range was three flex items — a time, an arrow, a time — plus the badge as a
fourth. A flex row that cannot wrap does two bad things to items that do not fit:
it lets text break *inside* an item (so each time split at its own space), and it
pushes whatever is left clean out of the box (so the badge landed in the middle of
the row). The badge was not misplaced; it was **overflow**.

- **The range is ONE item now** — `<span class="num time-range" dir="ltr">` holding
  two `.time-word` spans that cannot break — so it wraps as text, at the arrow,
  never inside a time. `dir="ltr"` is v374's rule applied one row over: a range
  has an order and the arrow points along it in both scripts. Measured after:
  «11:10 PM →» / «7:05 AM», **0 elements outside the title box** (was 1).
- **The source is a word in the meta line** — «مدة النوم · من الساعة» — the way the
  cardio row already carries «تم» (v326): a standing property of the row is text,
  never a chip. `.src-badge` was a **capsule** (`border-radius: 999px`) on a
  `<span>`, which is why contract 42 could not see it (its scope is controls), and
  it went with its markup. Both dictionaries: «الساعة» → «من الساعة», 'Watch' →
  'From the watch'.
- **The cardio twin got the same edit** (`js/body.js:273`), and the measurement
  turned up one more thing there: its meta read **«30 الدقائق»** — `t('minutes')`
  is the COLUMN LABEL, and after a numeral the definite article is the v383
  «20 المجموعات» trap — and `js/body.js:281` was the **only** cardio site in the
  app spelling it that way; the Home rows, the day view and the stat strip all use
  `unit_min`. It reads «30 د · 150 سعرة · من الساعة» now.

> The probe's first run seeded the night with `DB.sleep.add({…, source:
> 'health'})` and **no badge appeared** — `add()` is a field whitelist and drops
> `source`. `importFromHealth()` is the only writer of `source`/`hcKey`, so the
> probe seeds through it, the way Health Connect really does. A seed that
> silently loses the field under test proves nothing, which is the widget suite's
> lesson (v365) met again.

### Named, not fixed

`formatTime12` paints Latin **PM / AM** inside the Arabic UI («11:10 PM»). Every
sleep figure on the Home card and the ledger carries it. It is a separate
decision about the whole formatter, not a side effect of this row.

### What both net lanes say

Sheets **110/110 identical**. Views **152/160**, and all 24 differences are one
string — the footer's build label, `v386 → v388`, because the baseline was
captured before v388's marker bump. Neither lane renders an imported night (the
matrix is the empty state; the fixture seeds none), so the evidence for the
change itself is the seeded probe above, and the net's job here is the other
one: proving nothing else moved. It holds.

## v388 — «صار خطأ» on every food photo: one message hiding six different failures

The owner's report: **«فيه مشكلة بالتصوير — دائماً بيطلع لي صار خطأ»**, on the
installed app.

«صار خطأ» is `ai_error`, and it is not a message — it is `friendlyErr`'s
**fallback**, reached when an error matches none of the five it can name. So the
first job was not to fix anything, it was to find out *which* failure the app had
stopped being able to describe. Five parallel lenses, every finding
adversarially verified, and the answer turned out to be that **six distinct
failures all render as that one sentence.**

### The measurement that located it, and it is not in the app at all

`ai_budget_take` is called by the Worker **only after** every gate — method,
CORS, per-IP limit, the caller's identity, the per-caller burst, input
validation, the size caps, **and the check that `GEMINI_KEY` is bound** — and
**immediately before** the Gemini loop. So its call log is a tracer through the
whole request. Supabase `edge_logs`, read-only:

```
21 POSTs to /rest/v1/rpc/ai_budget_take in 24h · every one 409 · three in the last hour
```

That single query settles nine hypotheses at once: the photos **do** reach the
Worker, the key **is** bound, the session is valid, the image is not too large,
CORS and CSP are fine, and the request shape has not drifted. The failure is
inside the model loop, and nowhere else.

### ⚠️ AND THE OBVIOUS SUSPECT IS THE ONE THE CODE RULES OUT

`gemini-2.0-flash` **was shut down by Google on 2026-06-01** and was still the
second entry in `MODELS`, 112 days later. That is a real defect and it is fixed
here. **It is not what the owner was seeing**, and the reason is one line:

```js
if (res.status === 429 || res.status === 404) return { rateLimited: true };
```

A retired model answers **404**, which this treats as **429** — so had all three
ids been dead, the Worker would have returned `RATE_LIMIT` and the app would
have said «الخدمة مشغولة — جرّب بعد دقيقة»: advice about a wait that would never
end. A model retirement could never produce «صار خطأ». The eliminating evidence
and the bug were the same line.

What is left is the only upstream shape that reaches the fallback: a non-2xx
that is **neither 404 nor 429** — a **400 or 403**, which are properties of the
**key or its project**, never of a model. That is why all three fail together,
on every request, for ever: *«دائماً»* was the diagnosis all along.

### Six failures, one sentence — now five sentences

| upstream | before | after |
|---|---|---|
| 403 — Google refuses the KEY | «صار خطأ» | **`UPSTREAM_AUTH`** → «تعذّر الوصول إلى خدمة الذكاء — الخلل عندنا لا عندك» |
| 400 — Google refuses the REQUEST | «صار خطأ» | **`UPSTREAM_AUTH`** → the same |
| 404 — every id retired | **«مشغولة، جرّب بعد دقيقة»** (a lie) | **`MODEL_RETIRED`** → «الخلل عندنا», and the log **names each dead id** |
| 429 — genuinely busy | «مشغولة، جرّب بعد دقيقة» | unchanged |
| 500 — upstream broken | «صار خطأ» | «صار خطأ» — correct, nothing more to say |
| the photo never left the phone | «صار خطأ» | «الملف كبير جداً» / «تعذّرت قراءة هذه الصورة» |

Proved by running the **real** `gemini-worker.js` in a vm against a stubbed
upstream and the **real** `friendlyErr` over the result — never a copy, so the
table cannot drift from what ships.

### ⚠️ THE SECOND PRODUCER WAS IN THE CLIENT, AND IT NEVER TOUCHED THE NETWORK

```js
try { const pic = await processImage(file); … } catch (_) {}   // the reason, destroyed
…
if (!image) throw new Error(tr('ai_error'));                    // «صار خطأ», no request at all
```

`processImage` rejects for two ordinary reasons — a photo over **40 megapixels**
(a 50MP or 200MP phone camera clears that by itself) and a file the browser
cannot decode (HEIC) — and both were thrown away and replaced with the generic
error. The `catch` keeps the reason now.

> **A free discriminator this leaves behind, for the next time:** the picker
> replaces the bubble with a `<img>` thumbnail **only on success**. Thumbnail
> visible → the photo was processed and the failure is downstream. The bare word
> «صورة» → it never left the phone.

### ⚠️ THE 502 CARRIED NOTHING, SO THIS CLASS WAS UNDIAGNOSABLE FROM A PHONE

`callModel` returns four distinct failures — `upstream fetch failed`,
`upstream_error`, `no result`, `parse error` — and the loop assigned every one of
them to `lastError`, **logged it, and returned the fixed string `service
unavailable`**. So all four were unreachable by any client, and the only record
of which one it was went to a console with no sink attached. The code travels
now; the message never does, because a Google error message can quote the key's
own project.

### ⚠️ AND WRANGLER WAS ACTIVELY SWITCHING THE BLACK BOX OFF

`wrangler.toml` had no `[observability]` block. Cloudflare enables Workers Logs
by default only for **newly created** Workers, and this one's first deploy was
2026-07-18 — but the stronger half is that **wrangler sends
`observability: { enabled: false }` on every deploy when the config omits it**,
so switching it on in the dashboard is undone by the next `wrangler deploy`. It
has to live in the file. It does now (`enabled = true`, full sampling; the free
plan keeps 3 days).

That is the third time this project has recorded the same shape — `reportError`
posting into a table that did not exist, the feedback cap that could never be
true, and now the one log line that names Google's refusal, written to nothing.

### One defect the proof caught in the fix itself

The new «تعذّرت قراءة هذه الصورة» branch was placed **below** the network branch,
whose test is the **unanchored** `/load failed/` — and `processImage` rejects
with the literal `image load failed`. So an undecodable HEIC would have told the
user to check their internet connection. Caught by running the mapping rather
than reading it; the branch sits above the network test now, with a comment
saying why the order is load-bearing.

### Four spellings of one agreement, and three of them had drifted

The same failed-response block existed **four times** — photo/food, plan import,
chat and voice — each worded slightly differently. The first fix taught one of
them the new codes; the other three would have gone on showing «صار خطأ» for
exactly the failure this release exists to name. `workerError(res, data,
dailyKey)` is the one reader now, and `dailyKey` is the only thing a caller may
vary (the plan import says it in its own words).

> It is spelled `data.code === '…'` throughout on purpose. **Contract 30 reads
> both sides of this boundary by grepping for that literal**, and it failed the
> commit twice while this was written: once for the Worker assembling
> `code: code` into a variable, and once for a two-character `d.code` alias
> here. Both times the checker was right — a computed or abbreviated spelling
> makes the agreement invisible to the next reader as well.

### Deployed

Worker version **`6338e97f-cc65-4304-b12b-d776931eef71`**, 2026-09-21T18:55Z,
read back from `wrangler deployments list` as 100% of live traffic rather than
inferred from a successful upload. No secret changed, so this is the ordinary
`npx wrangler deploy` path from `backend/worker/`.

### Still the owner's, and named plainly

- **The daily AI budget has been dead since 2026-09-06** — 21 of 21 calls
  refused with 409, `ai_usage` frozen at that date, and the Worker fails **open**
  on it. So the shared free-tier cap has protected nothing for over two weeks.
  `backend/pending/29_ai-usage-fk-repair-v25.sql` is the repair and it is a live
  write.
- **The next photo now names its own cause.** «الخلل عندنا» confirms the key or
  its project; check in AI Studio / Google Cloud whether
  the Generative Language API is still enabled, whether the key has gained an
  HTTP-referrer or IP restriction (a Worker's egress IP is not stable, so such a
  restriction fails permanently), and whether the free tier still covers it.

## v387 — the app-wide declutter: thirty lines that named what you were already looking at

The owner's instruction, and it is the rule for every screen from here on:

> «التطبيق كامل بدي ما يكون فيه كتابة ما إلها معنى أو ما إلها لازم — بدي واجهته
> نظيفة تمامًا ومش زحمة، ويكون فقط الأشياء الي المستخدم بيحتاجها»

v386 answered the two examples he named (the export route, and «تقدير» beside a
food). This is the sweep those two implied, over every view and every sheet.

**Thirty strings left the screens, twenty-nine keys left both dictionaries, and
five CSS rules left the stylesheet with them.** Measured seeded, ar/dark/375,
before and after, on the same fixture:

| | before | after |
|---|---|---|
| Settings | 2503px · 15 section labels | **2409px · 13** |
| Program | 1116px | 1091px |
| Planner | 1043px | 1017px |
| Cardio | 924px | 898px |
| Sleep | 1082px | 1057px |
| Reminders | 1789px | 1720px |
| Records | 236px | **188px** |
| the first-run hero | **184px** — «الثلاثاء / جاهز للتمرين؟ / سجّل أول تمرين لتبدأ. / ابدأ أول تمرين» | **144px** — «جاهز للتمرين؟ / ابدأ أول تمرين» |

Every affected view lost **exactly one element per removed line** (149 → 148,
957 → 956, 177 → 175 …), which is the accounting that says nothing else went
with them, and **every screen still renders a real heading and zero empty
boxes** — measured, per view and per sheet, not inferred.

### What the thirty were, and the one question that decided each

*Does it tell you something you cannot already see on this screen?*

- **Seven page subtitles** under seven page titles — «دورتك، وحجم عملك الأسبوعي،
  وأرقامك القياسية» under «برنامجي», «تتبّع متى تنام ومتى تصحى» under «النوم».
  Each describes the screen you are standing on.
- **Six sheet subtitles**, same shape — «معادلة Mifflin-St Jeor» under «حاسبة
  السعرات», «تنبيهات المكمّلات والماء» under «التذكيرات».
- **Nine empty-state second lines** telling you to press a button that is on
  screen and already labelled: «اضغط "سجّل جلسة" لتسجيل أول مجموعة»، «جرّب بحث
  مختلف»، «سجّل جلسةً بالزرّ في الأعلى».
- **The weekday, printed twice on Home.** Every one of the six hero branches
  appended `· الخميس` to its eyebrow while `.home-hello` prints «الخميس، ٢٠
  سبتمبر» in full, from the same `now`, directly above it.
- **«البيانات»** labelling one row, and **«إرسال ملاحظة»** painted twice four
  lines apart — a heading and then the button's own title.
- **«أدوات»** as the eyebrow of the personal-records page, which is not a tool.
- **`cx_amount_hint`**, which said «كميات المشتريات مستقلة عنها» — about the
  purchase-quantity layer **v329 deleted**. A sentence describing a feature that
  has not existed for fifty-eight releases.

### Two defects the sweep turned up on the way

- **`empty_day_drop` was still in dialect** — «يوم راحة — اضغط + أو اسحب تمرين
  **لهون**» — a v336 violation that survived that release's sweep because that
  string is only drawn on an empty rotation slot. It is «يوم راحة» now: the
  state, with the instruction and the dialect gone in one edit.
- **`.heat-cell` carried an `aria-label` that duplicated its own visible name**,
  and an `aria-label` REPLACES an element's content — so a screen reader heard
  «صدر» and never the SET COUNT inside it, which is the only reason that cell
  exists. The attribute is gone; the name now comes from the content, count and
  all. (The same lesson as v324's favourited meal button, in a second place.)
- And the reminder test toast joined `t('remind_test_failed')` to `res.reason`,
  an internal English token — «تعذّر الإرسال · unsupported». The suffix is gone.

### ⚠️ THE METHOD, BECAUSE THE FIRST ATTEMPT AT THIS DESTROYED THREE FILES

The first pass deleted whole LINES containing a needle. Several of those needles
sat inside a ternary branch:

```
-      ? emptyState({ iconName: 'dumbbell', title: t('no_sessions'), text: t('log_session_tap') })
```

so `js/app.js`, `js/food.js` and `js/body.js` all stopped parsing —
`SyntaxError: Missing } in template expression`. **And the patcher reported 22
successes, because its read-back only checked that the string was gone.** A
needle can be gone from a file that no longer parses.

Three things fix that class, and all three are in this release:

1. **`emptyState()`'s `text` is OPTIONAL now** (`js/ui.js`) — the `.empty-text`
   div is not drawn at all rather than drawn empty. So nine of the thirty are a
   removed PROPERTY, never a removed line.
2. **A line is dropped only when it is self-contained** — the patcher counts
   braces and backticks on it and refuses otherwise, which is exactly what would
   have stopped the ternary cuts.
3. **`node --check` after EVERY single edit**, with the pre-edit bytes restored
   on any failure. Not after the file, not at the end: after each one. 38 of 38
   applied, every one parsed back.

### What was deliberately KEPT, and why

The instruction is about text with no meaning, not about text that is short.

- **The greeting** («صباح الخير») and **«الراحة جزء من الخطة — العضلة تكبر اليوم
  لا أمس»** — the app's voice on the two screens where it has something to say.
- **`boot_title` + the launch timings** — v381, which the owner commissioned.
- **«الأصناف» and «كل الجلسات»** — each sits in a `.row-between` with its screen's
  primary button, so removing the label moves the button to the other edge. A
  layout regression to save one word is not a trade.
- **`sl_empty`** and **`barcode_hint`** — each is the ONLY content of the box it
  is in; deleting it leaves an empty box, which is the owner's own first law.
- **`delete_sleep_text`** — a confirm dialog naming what a destructive action
  does. One line from being removable, and it should not be.

### What the checks say

43 contracts · lint · **13 suites, 0 failed, 0 skipped**. Both fingerprint lanes
on the finished tree: **no page errors, no empty cells, no raw keys, no empty
icons** across 160 view cells and 110 sheet cells. **Contract 38 named all
twenty-nine dead keys itself** the moment their last caller went — the v358
inverse doing the whole job it was built for — and both dictionaries stay at
parity (**en 1085 / ar 1085**, from 1114).

## v386 — the route out of the app is closed, and a word that told you nothing

Two owner instructions, one of them with a screenshot: **«شيل اي شي بيصدر بيانات
عشان يكون المستخدم محكور عندي»**, and — as the example of the whole rule —
**«كلمة تقدير الي بتكون عند الاكله»**.

### The data rows are gone from Settings

| | before | after |
|---|---|---|
| action rows in Settings | **11** | **9** |
| the Data group | تصدير · استيراد · إعادة تعيين | **إعادة تعيين** |
| the screen | 2669px | **2503px** |

`exportBackupFile()` itself **survives, reachable from exactly two places, and
neither is a way out of the app**:

- **`showUnreadableDialog()`** — the stored blob will not parse, so the app is in
  READ-ONLY mode and refuses every write. This is the only action it offers, and
  what it writes is the raw unreadable original, which `importJSON()` **refuses
  by definition** (v350). It is not a file anyone can leave with.
- **the save centre, and only on `failed`** — the device could not WRITE.

> **I kept those two deliberately, and it is one line to overrule me.** A user in
> either state is not choosing to go elsewhere; they are about to lose
> everything. Deleting the rescue would not add lock-in, it would add data loss —
> and this project has already paid that bill once, when a set of exercise photos
> became unrecoverable. If they should go too, it is those two call sites.

`DB.importJSON()` also survives and is **not** dead code: `cloud.js`'s
`applyRemote()` calls `importRaw()` on every pull, which is how a new device is
restored from the cloud.

### «تقدير» — and why it is the right example

v376 painted a source tag beside every food name — «تقدير» for an AI or voice
estimate, «من الملصق» for a barcode. Measured on a seeded day, before and after:

```
before   ["شوفان من الملصق", "دجاج مشوي تقدير", "أرز"]
after    ["شوفان",           "دجاج مشوي",       "أرز"]
tags painted: 2 → 0
```

**Nothing left the data.** `source` is still stored on every row — measured after
the change: `[barcode, ai, manual]`. What went is a word on screen that told you
where a figure came from, which is not something you can act on while reading
your day's calories.

### What the contracts did on their own

Contract 38 — the v358 inverse — named **all seven** strings the moment their
screens went: `export_data_sub`, `import_data`, `import_data_sub`, `imported`,
`import_failed`, `fl_src_label`, `fl_src_estimate`. Deleted from both
dictionaries, which stay at parity (**en 1114 / ar 1114**). `.food-log-src` went
with its markup, and its comment with it.

## v385 — T4.2: the heading ladder, and the dialogs that had no name

The last of the plan's furniture threads, and the two things it found are both
larger than the word «ladder» suggests.

### ⚠️ NO DIALOG IN THIS APP HAD AN ACCESSIBLE NAME

`openModal()` emits `role="dialog" aria-modal="true"` with **neither
`aria-labelledby` nor `aria-label`**, and **35 of the 38 titles under it are
`<div class="modal-title">`**. So every sheet in the app announced itself as
*"dialog"* and nothing else — the saved-food picker, the calculator, the recipe
ledger, the weight sheet, the reminders page, all of them, for as long as they
have existed.

The wiring is in `openModal`, not at the call sites: one edit names all 38 and
carries every sheet written after it, where 38 edits would be 38 chances to
forget. A sheet with no title keeps no name rather than gaining a wrong one.
Measured on three:

```
saved-foods  {"labelledby":"vlt-modal-title-1","name":"أكل محفوظ"}
calculator   {"labelledby":"vlt-modal-title-2","name":"حاسبة السعرات"}
weight       {"labelledby":"vlt-modal-title-3","name":"الوزن"}
```

### Four of twenty views rendered no heading at all

`home`, `exercise-detail`, `foodlog` and `notifications`. Each **does** draw a
title — as a `<div>` with a class that looks like a heading — and a styled div
is invisible to the document outline and to every heading shortcut.

> ⚠️ **AND THE BAR TITLE CANNOT BE THAT HEADING.** `.detail-top` sets
> `bar.inert = tuck` on scroll-down, so an `<h1>` inside it **leaves the
> accessibility tree the moment the user scrolls** — a heading that exists only
> while you are at the top of the page. That is worse than none, because it
> looks fixed.

So `exercise-detail`'s hero name — visible, in the content, in both its photo
and no-photo branches — becomes the real `<h1>` it always was. The other three
carry an `sr-only` `<h1>` in the content, each named with the key that screen
already uses (Home takes the word from its own nav button, so the nav and the
outline cannot drift apart). No pixel moves.

**`emptyState()`'s headline went with them.** It is often the WHOLE of what a
screen has to say — `exercise-detail` renders nothing else when the id is gone,
which is exactly the state the fingerprint net captures it in — so its `<div>`
is an `<h2>` now. Measured after: **20 of 20 views render a real heading**,
where it had been 16, and the net's own fallback captures are covered too.

### The ladder: three rungs, and the reason it was five

| | was | is |
|---|---|---|
| `.page-title` (17 sites) | 26px **literal** | `--fs-h1` |
| `.detail-hero-name` | 28px | `--fs-h1` (26) |
| `.run-ex-name` | `--fs-title` (24) | `--fs-h1` (26) |
| `.modal-title` (38 sheets) | 20px | `--fs-h2` |
| `.detail-top-title` | 18px | `--fs-h2` (20) |
| `.settings-group-title` | 17px | `--fs-h3` |
| `.empty-title` | 16px | `--fs-h3` (17) |

> ⚠️ **AND EVERY ONE OF THOSE WAS A LITERAL, WHICH MEANT v380 NEVER REACHED
> THEM.** The comment above the type scale has claimed since v200 that
> «`--fs-page` is the 26px `.page-title`» — **that token was never declared**.
> So when v380 raised the eleven tokens for larger text, the person who asked
> for bigger type got a bigger BODY under headings that had not moved a pixel.
> Prose describing a change that did not land is how the app's most-used heading
> sat out its own accessibility feature.

Measured on the Settings screen, which is the one view with two levels:

```
normal  h1 26px · h3 17px
large   h1 29px · h3 19px
```

> **One measurement of my own was wrong first, and the mistake is the useful
> part.** A probe that toggled `body.text-lg` and read `getComputedStyle` in the
> same synchronous block reported 26px at both sizes — so I went looking for a
> broken selector in a stylesheet that was fine. Reading the custom properties
> straight off `body` in a fresh pass said 15→17 and 26→29 immediately. **Toggle
> and measure in the same task and you can read the state you started from.**

### Contract 43

Every view in the `renderView` switch must emit an `<h1>`–`<h6>` from its own
renderer — brace-matched from the declaration, so a heading emitted by a
different function does not count for this view. **Proved able to fail 3 of 3**,
both scripts restored byte-for-byte: Home's heading removed fires by name,
foodlog's fires, and a `<div class="page-title">` in place of the `<h1>` fires —
which is the whole point, since that div is exactly what the four were already
drawing.

### And the mark documentation, corrected at last

v367 recorded that «BRAND.md and CLAUDE.md's mark sections are still wrong and
are now **knowingly** wrong — correcting them is its own commit». This is that
commit, and every claim in it was read out of the code rather than the documents:

- **`.cut` and `--cut-bg` do not exist in `styles.css`** and have not since v227.
  The file says so in its own words. Both documents pointed the in-app top bar at
  that class.
- **The in-app mark is `brandLockup()`** — two half-`dumbbell` plates flanking
  VAULT over TRAIN, exactly two sizes, three call sites. `admin.html` hand-inlines
  the same two plate SVGs twice because it cannot reach `js/ui.js`, and nothing
  keeps those copies in step.
- **THE CUT survives on FOUR surfaces**, not three: the icons, the download page,
  and **`privacy.html`**, which paints its own `--cut-slot` / `--cut-hair` and
  which `docs/BRAND.md`'s shipping table had never listed at all.
- **The identity layer's banner lists SEVEN devices and its seventh has no rule
  block** — the numbered sections stop at 6, because the cut left the stylesheet
  at v227. CLAUDE.md said «four devices». Contracts 41 and 42 now enforce two of
  them outright.
- **The web splash still draws the five bars**, which the same page forbids as a
  mark. It is frame 0 of a sequence whose first frame is a PNG already on phones
  (v340), so it is the launch animation and not a logo — stated, because a reader
  checking the rule against the app will otherwise find it and assume drift.

Two more stale claims in the type-scale law went with them: **fractional sizes
are not gone** (23 declarations still carry `.5px`, corrected rather than acted
on — re-rounding 23 sizes is its own measured change), and `.section-title` no
longer draws a `::after` rule; the identity layer sets `content: none` on it and
adds the 2px bar tick instead.

### What both net lanes say, and why the headline number is not the answer

This is the first release where reading `N/M cells identical` would have been
useless: **8 of 160 views and 20 of 110 sheets**. `emptyState()` appears on
nearly every screen in the EMPTY state, which is exactly what the matrix
renders, so a one-pixel change to its headline touches almost every cell. The
number says "this release moved a lot of screens", which is true and tells you
nothing about whether it moved anything it should not have.

So the diff was accounted for element by element instead:

| | |
|---|---|
| **sheets** | **ZERO elements whose class changed.** 90 `acc` + 90 `id` — every dialog gaining the accessible name it never had — plus 4 on the empty state. Nothing else, in 110 cells. |
| **views** | **24 cells gained exactly ONE element** — the `sr-only` `<h1>`, on home, notifications and foodlog, across all 8 contexts. The other 136 have the identical element count. |
| the rest | `detail-top-title` 18→20 (96), the empty state's tag and its 1px, and the boxes that reflow by that 1px |

**Every difference is one this change made.** The per-element accounting is what
proves that; the cell count could not have.

## v384 — T4.2: the chips group — what a control is, not what it is called

The identity layer states both halves of this law in its own words:

```
4. No circles          — straight edges, butt caps, mitre joins
/* Capsules are for TRANSIENT chips only. Anything that holds STATE gets the
   machined corner. */
```

> ⚠️ **AND NOTHING COULD SEE A BREACH OF EITHER.** A class called `*-chip` reads
> as a chip in review however it is emitted — so a `<button data-goto="calendar">`
> in the Home header of every session, and a 20px `<button>` at `999px` (which on
> a 20px box **is** a circle), both sat in the app for as long as they had
> existed. The question the law actually asks is not what a class is called: it
> is whether the **element** is a control.

Measured in the running app, before and after:

| | tag | before | after |
|---|---|---|---|
| `.streak-chip` — Home header, every session | `button` | `999px` | **12px**, hit 87×45 |
| `.supp-preset` — stateful (`.picked`/`.added`) | `button` | `999px`, 40px tall | **10px**, hit 84×**44** |
| `.color-swatch` — stateful (`.active`) | `button` | **`50%`**, 32px | **10px**, 36px, hit 48×48 |
| `.time-chip-x` | `button` | **`999px` on 20×20 — a circle** | **8px**, 28×28 |
| `.cycle-chip-num` — repainted by `.current` | `span` | **`999px` on 20×20** | **8px** |
| `.cardio-icon-chip` | `button` | 10px literal, **38px, no halo** | token, hit 60×**44** |
| `.toast-action` | `button` | `999px` | **0**, hit 46×46 |

Four of those are also the tap floor: `.supp-preset` stood at 40, `.color-swatch`
at 32, `.time-chip-x` at **20** — the worst target in the app — and
`.cardio-icon-chip` at 38 with nothing around it.

> **Every halo had to be paid for in the GAP, which is the v373 lesson arriving
> from the other side.** A 4px halo in a 6px grid gap means two halos overlap by
> 2px and the later one wins the shared strip, so the earlier control measures 42.
> `.cardio-icon-chips` went 6 → 8, `.color-swatches` 8 → 12, and `.time-chip-x`
> was GROWN (20 → 28) rather than haloed further, because its rows wrap at gap 8
> and a 12px halo would have reached into the row above.

### `.toast-action` and `.color-swatch` were found by the contract, not by me

Both turned up on contract 42's first run over a tree I had already swept by
hand. `.toast-action` then answered itself by being read: it is
`background: transparent; border: none` in every state, so the `999px` had
nothing to round — not an exception to name, a declaration that painted nothing.

### Contract 42, and the trap it walked into first

It refuses a capsule or a circle on any class a `<button>` or an `<a>` is emitted
with, across the four view scripts and the four pages.

> ⚠️ **ITS FIRST RUN REPORTED `.filter-pill`, WHICH IS CORRECT.** That rule
> declares `var(--radius-pill)` at 1128 and the identity layer overrides it to
> `var(--radius-btn-s)` at 8743 — the layer is physically last and wins by source
> order, which is the whole reason it is last. Reading the FIRST declaration
> would have reported a control that is already right and, worse, **would have
> missed a control made wrong by a later rule.** It takes the last declaration
> now: the same trap contract 41 had to close two releases ago, met again from
> the other direction.

It attributes each declaration by walking BACK to its own opening brace rather
than splitting the file into rules — a rule walk desynchronises on the first
`@media`, and the identity layer sits past several of them.

**Proved able to fail, 5 of 5**, `styles.css` restored byte-for-byte: both
shipped defects replanted at their own rules fire by name, a new circular control
fires, and a non-control `<span>` at `999px` and a later rule that CORRECTS an
earlier capsule both stay silent.

One named exception: **`.rest-chip`**, the one capsule argued for in writing —
`styles.css` and `js/app.js` both state the case, and the code backs it (no state
class, a static label, the decision belongs to the sheet it opens).

### ⚠️ A STRIP THAT IS "NOT INTERACTIVE" WAS REACHABLE BY KEYBOARD

`.wk-compact .wk-chip` is `pointer-events: none`, and the stylesheet says in its
own words that the strip *"is not interactive there"*. It is not — **to a
finger**. `pointer-events` does not stop Enter, so a keyboard reached all seven
and could fire the `[data-day]` handler from a sheet with no day to open. They
carry `disabled` now: out of the tab order, and the click never dispatches.

### What this does NOT do, named rather than implied

**`.wk-disc` is still a 50% circle**, and it is the most-rendered shape in the
app — seven of them on Home and seven more in the Day view, with the plan state
painted on the circle itself. It is a `<span>` inside the button, so contract 42
cannot reach it by design (the contract's scope is the class a CONTROL is emitted
with), and it is a device-4 contradiction rather than a chip wearing a button's
clothes, which is what this thread was asked to fix. Changing it is one line —
`border-radius: var(--radius-sm)` — and it restyles the screen the owner looks at
most, so it is his call and not a side effect of this one.

Also left: the three unread `--chip-*` properties, and now `--chip-radius` with
them. The token is the CHIP radius and a capsule is correct for a chip; what was
wrong was a stateful `<button>` reading it. v358's decision stands — an empty
rung in a designed scale is not dead weight.

### What both net lanes say

Views **160/160 identical** — every chip in this release lives in a sheet, so
that is containment and nothing more. Sheets **104 of 110 identical**, and every
difference is one this change made: `999px → 10px` (36), `50% → 10px` (32),
`999px → 8px` (2), `position: static → relative` (88, which is what a halo
needs), the two gaps, and the boxes of the controls that grew.

> ⚠️ **AND 60 `overflowX` FLIPS, WHICH HAD TO BE CHASED RATHER THAN WAVED AT.**
> A halo is CONTENT to its scroll ancestor, and `.modal` is `overflow-y: auto`,
> which makes its `overflow-x` computed non-visible — so a negative-inset
> `::after` can give a sheet a horizontal scrollbar **without moving a single
> box**, which is exactly what `.rec-del` did in v329. Every changed box in the
> diff was identical before and after, so the flip is the halo being visible to
> `scrollWidth` on the inner containers. Measured on the two sheets that carry
> these controls: `scrollWidth === clientWidth` on both, `scrolls: false`, and
> the document does not scroll either. The halos sit inside the sheet's own
> padding.

## v383 — T4.2: the Arabic copy group — a numeral's noun, and the fold's English

Two threads the plan names, both measured in the running app first because both
are claims about a rendered string.

### 1. «20 المجموعات» — the definite article after a numeral

```
ar  exercises  ["20 المجموعات · 65 kg", …]
ar  compare    ["9 المجموعات", "11 المجموعات"]
```

> ⚠️ **`t('sets')` IS THE COLUMN LABEL.** «المجموعات» is right over a column and
> wrong after a numeral, and **v372 hit this exact trap on the Home hero** — it
> was still live in three more places, two of them reading `t('sessions_n')`,
> whose name says *sessions* and whose value says *sets*.

One key for the count, named for what it is rather than for the first screen
that needed it: `home_done_sets` → **`n_sets`** (`'{n} sets'` / `'{n} مجموعة'`),
used at all four sites. `sessions_n` had no caller left afterwards and **contract
38 named it in the same run** — the v358 inverse doing exactly its job. Measured
after: «20 مجموعة», «9 مجموعة», «11 مجموعة», and the English untouched.

> **What was deliberately NOT changed, and the reason is not laziness.**
> `${n} ${t('exercises')}` paints «٥ تمارين». Formal Arabic takes the plural
> genitive for 3–10 and the singular accusative for 11+ («٢٠ تمرينًا»), so the
> code's English-shaped singular/plural rule is **right in the common range and
> wrong above ten** — while the house style since v372 is a flat singular. Both
> are defensible, a tamyīz engine is not what a UI needs, and swapping one
> imperfect rule for another under cover of a copy fix would be a change nobody
> asked for. Named here instead.

### 2. The four templates spoke English inside the Arabic fold

```
titles     ["Push / Pull / Legs", "Upper / Lower", "Full Body", "Bro Split"]
day chips  ["Push","Pull","Legs","Upper A","Lower A", … ,"Chest","Back","Legs","Shoulders","Arms"]
cycle      ["Push","Pull","Legs"]           ← and these are in the user's PLAN
```

The DESCRIPTIONS were already translated (`tmpl_desc_*`, in both dictionaries);
the names and the day chips never were, so each card read half in one language
and half in the other.

> ⚠️ **TRANSLATING THE CATALOG WOULD HAVE BEEN THE WRONG FIX, AND WORSE THAN
> NONE.** Adopting a template writes `{ name: w.name }` into the cycle, so the
> day name is **user data**. A translated literal would fix only plans adopted
> afterwards, and would freeze whichever language was current at adoption into
> the blob for ever.

So `PLAN_DAY_AR` (js/catalog.js) is a **display map**, and `planDayName()` is
the same decision `exDisplayName()` already makes for exercises — which means it
repairs every plan ever adopted, and a day the user renamed is simply not in the
map. Proved in the running app rather than asserted:

```
stored in the plan : ["Push","Pull","Legs","يوم الكتف عندي"]
displayed, ar      : ["دفع","سحب","أرجل","يوم الكتف عندي"]
displayed, en      : ["Push","Pull","Legs","يوم الكتف عندي"]
stored is untouched: true
```

Eight render sites go through it. **The vocabulary is the app's own** — صدر /
ظهر / أرجل / أكتاف / ذراع are `cat_Chest`…`cat_Arms`, and the Arabic
descriptions already said «دفع / سحب / أرجل», so the sheet now speaks one
language to itself. `tmpl_name_*` joins the existing `tmpl_desc_*` family and
contract 5 picked it up without being told (12 prefix families → 13).

Two smaller things fell out of the same sweep: the rotation editor carried a
**hard-coded English `'Workout'`** fallback while its two siblings both used
`t('workout_label')`, and `openScheduleModal()` takes either a built-in or an
admin-curated server preset with no flag on the object to tell them apart —
hence `tmplDisplayName()`, which asks the only question that can be answered
(is this id one of the four?) instead of guessing from the shape.

### What both net lanes say

The sheets lane: **108 of 110 cells identical**, and every difference in the
other two is a word this change translated, plus the box each translated word
now occupies. The views lane: **160/160 identical, 0 differences** — which is
containment and **not** evidence for the change, because the matrix runs the
EMPTY state, where there is no plan to draw a cycle chip for and no set to
count. The evidence for the change itself is the seeded probe above.

## v382 — T4.2: the corner law, and the rung the scale had abandoned

Measured across all 20 views before anything was touched — every box at least
24px square, so a 2px chip's corner is not counted as a design decision:

```
across all views: 9 distinct radii — 5px, 8px, 9px, 10px, 12px, 14px, 16px, 24px, 999px
```

Three of the nine are on no rung. **And the largest group was wearing a value the
scale itself had thrown away:** `--radius` is declared `14px` at line 148 and
redefined to `16px` by the identity layer at 8677, which is physically last and
wins by source order — so `14px` has been dead since v227, and thirteen boxes
went on spelling it out by hand.

| | |
|---|---|
| 13 × `14px` | → `var(--radius)` — the rung they were already trying to be |
| 4 × `9px` | → `var(--radius-sm)` |
| `.modal` `20px 20px 0 0` | → the token: the identity layer already renders it 24, so the declaration was **describing a paint that never happened** |
| `.nav-btn.active::before` `13px` at line 810 | **deleted** — the identity layer sets the same selector and says in its own comment that the earlier one changes nothing |
| `.add-sheet` 26 · `.food-fab` 20 · `.onb-logo` 20 | → `var(--radius-lg)` |
| `.add-tile-icon` 15 | → `var(--radius)`, the same rung as the `.add-tile` beside it |
| `.ai-edit-f > input` 11 · `.health-card-icon` 11 | → `var(--radius-btn-m)` |

**Measured after: 9 distinct radii → 7, and every survivor is a rung** (`5px` is
the named exception below; `999px` is `--radius-pill`).

### Contract 41, and the two decisions that make it checkable

> ⚠️ **THE SCALE HAS TO BE THE EFFECTIVE ONE, OR THE CONTRACT BLESSES THE EXACT
> VALUE IT EXISTS TO CATCH.** My first draft collected every `--radius*`
> declaration in the file — which includes the dead `14px` and the dead `22px`.
> It would have passed a stylesheet full of the drift it was written for. It
> takes the LAST declaration of each name now, which is what the cascade does
> here, and the rung count fell from 8 to 6 the moment it did.

> **And it governs only radii at or above the scale's own floor (8px).** Under
> that there is no token to reach for — a 2px scrollbar thumb, a 1px dash, a 3px
> dot are shapes, not corners. That boundary is derived from the scale rather
> than a range waved through, which is the difference between a contract and a
> filter.

Two named exceptions, each naming its selector: **`5px`** for the two
theme-swatch miniatures (a card at about a quarter scale, where 16 would be four
times too round) and **`13px`** for the nav's active pill, which the identity
layer already justifies in writing — the icon spec fixes it at 13 around a 32px
box. Nothing else. A radius earns a place there only where the scale has nothing
to offer, never where nobody has snapped it yet: that is how a contract launders
drift instead of catching it.

**Proved able to fail, 5 of 5**, `styles.css` restored byte-for-byte: a planted
`14px` — *the historical defect* — fires, an ordinary off-scale `19px` fires,
and a real token, a `3px` below the floor and a nested `var(--card-radius,
var(--radius))` all stay silent. The nested case needed the strip to run
innermost-first; one pass left the outer half of the call as debris and reported
a token's own fallback as a literal.

### What both net lanes say

Every difference in 318 (views) and 275 (sheets) is a radius this change made —
`14px→16px`, `9px→8px`, `15px→16px`, `26px→24px` — plus the known
image-load race. **Nothing else moved**, which is the containment the net exists
for; the visual change itself is the point and is listed above.

### ⚠️ AND THE NET HAD BEEN REPORTING A FAILURE NOBODY ACTED ON

Capturing the sheets lane printed, on both sides of the diff and so on every run
since v379:

```
✗ modal/ar/dark/375/weekly-review: rendered EMPTY (0 children) — the renderer threw or did nothing
```

`openWeeklyReview()` opens **only when a review is due** (`if (!due) return`), and
the fixture seeds no session in last week. So the sheet was listed in the net,
captured nothing, and announced it every time — the exact shape this project
keeps paying for, a red check that everyone learns to read past.

`scripts/fp/modals.js` entries take a **`pre`** now: JS evaluated in the page just
before the opener, with the fixture in scope. Weekly review's makes its condition
true — a session dated inside last week, and the seen-stamp cleared. Measured
after: **16 elements and the review's own Arabic in the cell**, where there had
been zero.

### Still open in T4.2, named rather than implied

The corner group is closed. The plan's other threads are not: the heading ladder
(**4 of 20 views render no `<h1>`–`<h6>` at all**, and Settings is the only screen
with a second level), chips wearing a button's clothes, the «20 المجموعات»
grammar, and the English template names inside the Arabic fold. Each is its own
measurement and its own release.

## v381 — T4.3: the launch, timed on a phone instead of inferred

**Every measurement in this project so far has run under `reduced-motion`**,
where the vault door is never mounted at all — so the launch sequence the owner
actually sees has never been timed. The plan asked for «بضع لقطاتٍ زمنيّة …
تُقرأ من هاتفك بعد التثبيت», and that is what this is: four numbers, in the
order a person experiences them, on the Settings screen.

The door already kept its own clock (`performance.now()`, since v343, because
the wall clock can be corrected backwards mid-boot). It now also records when
the app said it was ready and when the leaves parted, and Settings reads them
beside the navigation timings the browser already has.

Measured on a real launch with the door genuinely running:

```
أوّل بايت 30ms · أوّل رسم 344ms · جاهزيّة التطبيق 363ms · انفتاح الباب 1468ms
```

> ⚠️ **TWO ORIGINS ON ONE LINE IS A READING THAT LIES, AND THE EYE ACCEPTS IT.**
> The door's clock starts when the door mounts, not at navigation, so the first
> version of this line reported `app ready 211ms` beside `first paint 504ms` —
> the app apparently ready 293ms **before the first pixel**. Every number was
> correct and the line was nonsense. All four are on navigation time now, and
> they read monotonically, which is the only way a reader can use them.

> **And one bug lint could not see:** `bootTimingText()` declared
> `const t = window.__vltT` — shadowing `t`, the translator — so every
> `t('boot_…')` call inside it became a call on a plain object. The name is
> legal, so no rule fires; it would simply have thrown on the Settings screen.
> It is `stamps` now.

## v380 — T4.1: larger text, and the two boxes that could not take it

The app is written in **pixels throughout** — no `rem` root to scale, no
`text-size-adjust` — so honouring the OS font size would mean rewriting
thousands of declarations. What IS possible is the plan's own limited version:
**the type scale is already ELEVEN tokens**, so raising those eleven raises
every size in the app from one place. `body.text-lg` redefines them at +10%,
rounded to whole pixels.

Declared on **body, not `:root`**, for the reason `--accent-text` is: `var()`
resolves on the element the property is declared on, and the class lives on
body.

> ⚠️ **THE PRE-PAINT SCRIPT WRITES `className =`, WHICH REPLACES EVERY CLASS.**
> The size has to be written in the same breath as the theme, because
> `applyTheme()` later uses `classList` and would not have restored it — the app
> would paint at one size and jump to the other a few hundred milliseconds in.
> Measured across a real relaunch (a new page on the same store): `--fs-body`
> `15px → 17px`, the class present in the first frame, and `theme-dark` still
> beside it.

### What the measurement found, which is the point of the task

The plan asks that this be measured «أنّ لا صندوقًا ينقصّ». Walked across all 20
views in both contexts, comparing each view at normal size against itself at
+10% so a box that already overflowed is not blamed on this change. **Three
cells gained a clipped box, from two causes:**

- **`.row-between` overflowed by 23px on Supplements**, pushing the whole view
  7px wide — a horizontal page scroll. A heading beside two labelled buttons,
  in a flex row with no wrap. **It wraps now**, and that is worth having
  regardless: a long translation would have done the same thing at the normal
  size.
- **`.stat-cell-label` ran 6–8px past its cell** on Home and Program. It
  already declares `text-overflow: ellipsis`, so it was truncating *by design*
  — but «SESSIO…» is the opposite of what someone asking for larger text wants.
  It wraps at the large size instead: two readable lines beat one truncated
  one, and the cell is already a centred flex column.

Measured after: **no box clips at +10% that did not already clip at normal
size.**

> **And the shared utility was proved inert at the normal size** rather than
> assumed. Diffing the stylesheet change alone against the identical tree:
> **96 differences, every one of them the two declared properties**
> (`flex-wrap`, `gap`) across 48 cells, and **zero `box` changes**. The wrap
> costs nothing while the row fits.

## v379 — T3.1 and T3.2: the routine is derived, and the week reports itself once

### T3.1 — `DB.routine`, and it stores nothing

What time you usually train, which weekdays you actually turn up on, how many
sessions a normal week holds — every one of those is already implied by the
sessions in the blob. So **none of it is stored**: no new key, no new blob
field, nothing to migrate, nothing that can go stale or disagree with the log
it came from, nothing extra to sync.

> ⚠️ **THE HABIT IS WHAT YOU DID, NOT WHAT YOU PLANNED.** The plan already
> says which days are training days; asking it would only report what the user
> once intended. These answers come from `createdAt` and `date` on real
> sessions — which is exactly why they can disagree with the plan, and that
> disagreement is the whole point of a weekly review.

Two details that decide whether the answers are true:

- **The hour is the MODE, not the mean.** An average of 07:00 and 19:00 is
  13:00 — a time this person has never trained.
- **Days are counted once each, not once per exercise.** Five exercises on a
  Monday are one Monday.

Everything is `null`/`enough: false` rather than a guess below six sessions: a
"usual hour" derived from two sessions is not a habit, it is two numbers.
Measured against eight seeded weeks of Sun/Tue/Thu:

```
no history      {enough: false, sessions: 0}
eight weeks     {enough: true, sessions: 24, perWeek: 3, usualHour: 21, usualDays: [0,2,4]}
```

### T3.2 — the weekly review

Once, on the first open after a week ends, and never again for that week.
**Three things and no more**: whether the week happened, one comparable
improvement, one suggestion with its reason. A review that lists everything is
a report nobody finishes.

**The suggestion is never applied by the sheet.** It names what it would change
and opens the screen that owns that change — the plan is edited where the plan
is edited. A review that quietly rearranged the week would be one nobody could
trust opening.

The improvement uses the same rule v378 put on the Compare panel, for the same
reason: both weeks must have a figure, because an exercise done last week and
not the week before is **new**, not improved.

> ⚠️ **`weekRanges()` RETURNS DATE OBJECTS, NOT ISO STRINGS**, and that one
> assumption would have shipped the feature inside out. The stamp stored
> `String(date)` — a locale-formatted sentence — and then compared that string
> against a `Date`, which can never be equal. **Measured before the fix: the
> review opened on every single app open, for ever.** It is `isoOf(lastStart)`
> now, storage.js's own local-day formatter, on both sides. The stamp is a
> DATE rather than a flag for the same family of reason: a boolean would need
> something to reset it, and whatever reset it would be a second place that
> decides when a week ends.

Measured: it opens once, returns `nothing opened` on the next call in the same
week, and «لا تعرضها مجدّدًا» keeps it away even with the stamp cleared.

## v378 — T3.3 and T3.4, and the red drop the weekly review was to be built on

Three changes, each measured; they ship together because each is small,
independent, and the first is the defect T3.2 says must be fixed before the
weekly review is built on top of it.

### ⚠️ NOT DOING SOMETHING YET IS NOT DOING IT WORSE

`renderCompareWorkouts` handed `deltaBlock` this week's best against last
week's. With nothing logged this week the figure is **0**, so an exercise the
user simply had not reached yet was drawn as a **red drop the full size of last
week's best**. On a Tuesday that is most of the Compare screen in red, about a
week that has barely started.

A delta is only meaningful when BOTH weeks have a number. The two one-sided
cases are states, not changes, and each now says which it is — «لم تتمرّنه بعد
هذا الأسبوع» or «جديد هذا الأسبوع». Measured: trained last week, nothing yet
this week → `compare-delta flat`, no arrow, no red.

### T3.3 — coming back

A gap is the moment an app is most likely to be deleted, and Home met it with
the same hero as any other day: no acknowledgement, and no route back in that
did not start with a decision.

**The tone IS the design.** It states a fact and opens two doors — no streak
language, no "you missed 12 days", no red, and nothing that reads as a warning.
The one thing a returning user is actually unsure of is whether their plan
survived, so that is the sentence: «خطّتك محفوظة كما تركتها».

Seven days, counted from the last session **of any kind** — a fortnight of
cardio is not a break — and it disappears the moment anything is logged, so
nobody sees it twice. Measured at 12 days away, then again after logging today:

```
12 days away      title "خطّتك محفوظة كما تركتها" · "مضى 12 يومًا منذ آخر جلسة"
                  doors ["تابِع اليوم", "رتّب أسبوعك"]
after logging     no card
```

> ⚠️ **AND MY FIRST DRAFT BLANKED THE WHOLE HOME SCREEN.** The block read
> `todayIsoNow`, a `const` declared further down the same function — a TDZ
> `ReferenceError` that took the entire render with it. Contracts and lint both
> passed; **the probe caught it**, which is the argument for measuring a change
> rather than reading it.

### T3.4 — the buzz

One `buzz(kind)`, so the rule lives in one place, and deliberately short
patterns: a set ✓ is the tap you make forty times in a workout and gets the
smallest possible tick (12ms); a personal best is the rare one and earns a
double. The rest alarm keeps its own longer pattern — it has to reach you with
the phone face down.

Measured: ON → `[12]` and `[16,60,26]`; OFF → nothing at all; and with
`navigator.vibrate` deleted entirely it does not throw. **It is a no-op on iOS**
— Safari has never shipped the API — and that is acceptable because it is a
confirmation and never the only signal: every caller already shows something.

The switch reuses the **unit toggle's** shape, the two-option control this
settings page already has, rather than adding a third kind of switch;
`.ntfs-switch` is the reminders page's `role="switch"` button and copying it
here would be a second spelling of "on or off". Tapping ON answers with the
thing itself.

> **Contract 35 caught an invented token on the way**: `--radius-card` does not
> exist (`--card-radius` does). That is the `--text-muted` class of bug from
> v314, in the exact place the contract was written for.

## v377 — T2.5: the search speaks the language people type

The plan asked for «٢٠ استعلامًا حقيقيًّا تُقاس أوّلًا». Twenty-four were, against
the app's own 219 presets — written the way a Gulf or Levantine speaker types
them, not the way the catalogue spells them:

> **17 of 24 found something. SEVEN found nothing** — and not for one reason
> but two, which is why measuring first mattered.

| what failed | the real cause |
|---|---|
| `تونه` (while `تونة` found 3) | **ة is the one letter the normaliser never folded**, beside the أ and ى folds it already had |
| `جبنة` (while `جبن` found 8) | **folding could not have fixed it**: the query is LONGER than the catalogue's word |
| `فراخ` `بطاطس` `بندورة` `عيش` `معكرونة` | genuine synonyms — a different word for the same food |

So both halves were needed, and neither alone would have done: `ة → ه` in
`DB.search.normalize`, and a six-entry `FOOD_SYNONYMS` map in `js/catalog.js`,
where the food data lives. **Measured after: 24 of 24.**

**The synonym pass canonicalises BOTH sides**, which is what makes it
symmetric: query and catalogue entry go through the same table, so «فراخ»
finds «دجاج» and a row the user named «فراخ» is found by «دجاج». It runs per
WORD, because entries are phrases («صدر دجاج مشوي») and only the word is the
synonym.

> ⚠️ **THE KEYS ARE THE FOLDED FORM** — after ة→ه and أ→ا. A key written in its
> unfolded spelling is an entry that can never match, silently, which is this
> project's favourite shape of bug.

> ⚠️ **لبن AND حليب ARE NOT MERGED, AND THAT IS THE DECISION.** In the Gulf and
> the Levant لبن is yoghurt or buttermilk; in Egypt it is milk. A synonym that
> is only a synonym in some dialects is a WRONG ANSWER for the rest — and both
> words already find their own rows (6 and 5). A map like this earns its bytes
> only where the two words name the same food everywhere.

## v376 — T2.4: where a figure came from, and yesterday in one sheet

### The log never said which numbers were guesses

Every food row has carried a `source` since the day it was written — `ai`,
`voice`, `barcode`, `manual`, `recipe`, `saved` — and **none of it had ever
been drawn.** A figure read off a package and a figure a model estimated looked
exactly alike, which is the one distinction a calorie log actually owes you.

**Only the two that change how you should READ the number are labelled**:
`barcode` → «من الملصق», `ai`/`voice` → «تقدير». A tag on every row is five
tags on five rows, which is noise — `manual`, `saved` and `recipe` are the
user's OWN figures and need no comment on themselves. Measured on a seeded day:

| | |
|---|---|
| شوفان (barcode) | **«من الملصق»** |
| دجاج مشوي (ai) | **«تقدير»** |
| أرز (manual) | no tag |

It is a quiet aside on the name line, deliberately **not** a chip: the identity
layer reserves a capsule for a TRANSIENT chip, and this is a standing property
of the row.

### «كرّر أمس»

Most days are not new days — the breakfast is the breakfast. Logging it again
cost the whole capture path (chat, photo, barcode, or a hunt through saved
foods) for food the app already had, with the portions already decided.

**A list with choices, never a "copy the day" button.** Nobody eats the same
four things every day, and an all-or-nothing repeat would be wrong often enough
to stop being used. Everything starts ticked because the common case is most of
it. The tile appears only when yesterday actually holds something.

**The portions come across verbatim**, which is the other half of "as they
were": a repeat that silently logged one serving of a 1.5-serving meal would be
a different meal. Measured — three items yesterday (×1.5, ×1, ×2), one unticked:

```
logged to today: [{"شوفان", servings: 1.5, src: barcode},
                  {"أرز",   servings: 2,   src: manual}]
```

The unticked item stayed behind, the portions and the sources survived, and it
is ONE `addMany` write with an Undo offered on it. The day is resolved with
`todayISO()` at the moment the button is pressed, never captured when the sheet
opened — the sheet can stand open across midnight.

The row reuses **`.sl-tick`, the ticked row this app already has** (the shopping
list's), rather than a second one that merely resembles it — so its checkbox is
the app's own orange square from v330 and not the browser's white one.

> ⚠️ **AND I REPEATED, IN THE SAME SESSION, THE PATCHER BUG I HAD JUST WRITTEN
> DOWN.** A script added the English keys, threw on the Arabic anchor, and
> discarded the English write with it — because it still buffered and wrote at
> the end. **Contract 5 caught it by name** (`AR only: fl_repeat_*`), and
> contract 36 caught the new sheet missing from the fingerprint net in the same
> run. Two checks, two real catches, on a change that looked finished.

## v375 — T2.2: last time's numbers are a suggestion, not a record

The day card pre-filled every row with last week's figures **as real input
values**, so one tap on Save logged them all as performed sets. Measured in the
tap probe before the change: **typing ONE set and saving wrote TWO** — the
second being last week's — and nothing on the screen told the two apart.

The plan calls this «تمييزٌ واضح بين المقترَح والمنجَز», and the fix is the
shape the guided run has always used: **they are ghosts now.** The save path
already drops a row with no reps and no weight, so confirming the whole card
became a deliberate act instead of a side effect of saving.

**The zero-effort path is kept, not removed.** «كالمرّة السابقة» (141×44) turns
every ghost into a real figure in one tap, and is offered only while there is
something to confirm — a ghost to take and no figure of your own yet.

| | before | after |
|---|---|---|
| on arrival | last week's numbers, as values | empty, ghosts `8/40` · `8/42.5` |
| type ONE set, Save | **2 sets written** | **1 set** — `{reps:9, weight:62.5}` |
| «كالمرّة السابقة» → Save | — | both rows, deliberately |

Two controls the audit measured under the tap floor went with it, and both for
the reason v373 recorded — **a halo is measured from the PADDING box, so a 1px
border costs it 2px**:

| | before | after |
|---|---|---|
| `.run-set-done` — the ✓ on every set of every workout | 26px box, `inset:-9px` → **42** | `-10px` → **44 × 44** |
| `.sd-save-btn` — the card's own commit | `height: auto` → **69 × 40** | `min-height: var(--btn-h-m)` → **69 × 44** |

> **One thing that looked like a defect and was not.** The probe reported the
> card's buttons `covered`, and what covered them was `div.add-sheet.ntfp-sheet`
> — the notification-permission sheet the app raises on the FIRST logged workout
> (v363's `vault:session-saved`). Real behaviour; the probe was working behind
> it. Worth recording because "the control is covered" reads as a layout bug and
> was a sequencing one.

## v374 — T2.6: a measurement is one object, and its parts have an order

The plan listed five Arabic number/unit defects. **Measured in the running app,
three of the five were not defects at all**, and that is the useful half:

| the plan | painted, in an RTL line | verdict |
|---|---|---|
| «g160» — a unit before its number | `<span class="num">160kg</span>` → **`160kg`** | **refuted** — digits and a Latin unit inside one span form one run and read correctly |
| «30 الدقائق» | «مدة: 30 دقيقة» → **`مدة: 30 دقيقة`** | **refuted** |
| «660 1,455 lb kg» on 7 of 7 cards | authored `660 · lb · 299.4 kg` → **`lb 660 kg 299.4`** | **confirmed** |

**The confirmed one is not a bidi problem, it is a FLEX problem**, which is why
the existing `body[dir="rtl"]` rules could never have fixed it: they flipped the
`margin-left`/`margin-right` of `.w-unit` and `.w-alt` — moving the unit to the
other side of a number it had already been torn from. The three spans are flex
items, and in an RTL row flex lays them out right to left, so each unit lands
beside the wrong figure.

`.sets-row-weight` and `.session-card-volume-value` carry `direction: ltr` now,
so the group keeps its authored order while the row around it stays RTL.
Measured after: **`299.4 kg 660 lb`** and **`1,200 kg 2,646 lb`**, both exactly
as authored. The margin flips are gone — with an LTR group the authored margins
are the correct ones.

> ⚠️ **`direction` ALSO DECIDES WHAT `flex-start` MEANS.** The cell had
> `body[dir="rtl"] … { justify-content: flex-start }`, which was the RIGHT edge
> while it inherited `rtl` and became the LEFT edge the moment the group turned
> LTR. It says `flex-end` now, and the edge was measured rather than reasoned:
> the content sits at x 270–375 inside a cell spanning 35–375 — flush right,
> where it has always been. `.sets-row-reps` is deliberately left alone: it
> shares the rule but not the problem.

## v373 — T2.3: the halos that were 42, and the rail that made one unfixable

The audit found ≥7 controls whose "44px" halo measured 42, and named the cause:

> ⚠️ **`inset: -4px` IS MEASURED FROM THE PADDING BOX, so each 1px border costs
> the halo 2px.** A 36px bordered control with `inset: -4px` reaches 42, not 44.

Seven of the eleven haloed controls carry a 1px border and moved to `-5px`;
the four that are borderless (`.compare-tab`, `.bundle-add`, `.rec-del`,
`.rec-act`) were already right and growing them would have made them 46 for
nothing. **Which ones have a border was checked, not assumed.**

Two more had a different cause and would not have answered to any inset:

- **`.data-actions` was `gap: 2px`** — two 32px controls whose 44px halos
  overlap, so the later one wins the shared strip and each measured **34 wide
  against 44 tall**. `.vault-bar-actions` was `gap: 4px` with the same result
  (**40 wide**). 12px each, the arithmetic v324 already applied to `.link-btn`.

> ⚠️ **AND `overflow-x: auto` MAKES THE OTHER AXIS CLIP TOO.** CSS does not
> allow `visible` on one axis beside a scrolling one, so `.filter-bar` cut every
> child's `::after` at its own padding box — 2px above. `.filter-pill` measured
> **42 with its inset computing to `-5px`**, and no change to the pill could ever
> have fixed it. The rail's top padding is 6px now. This is worth remembering
> for every future halo: **a control inside a horizontal rail cannot have a halo
> bigger than that rail's padding.**

Measured after, by real hit-testing outward from each centre — a halo counts, a
neighbour stealing an edge counts against:

| | box | before | after |
|---|---|---|---|
| `.calendar-nav-btn` | 36×36 | 42 | **44 × 44** |
| `.vault-action` | 36×36 | 40 wide | **44 × 44** |
| `.ledger-add` | 343×36 | 42 tall | **81 × 44** |
| `.filter-pill` | 57×36 | 42 tall | **58 × 44** |
| `.data-actions .icon-btn` | 32×32 | 34 wide | **44 × 44** |

Also removed: `.hero-card .planner-day-muscles`, which **v368 left behind** when
it deleted the markup and the muscle block. Nothing catches a dead selector
here — contract 35 checks that every `var(--x)` exists, not that every rule has
something to style.

## v372 — T2.1: Home knows the workout is half done

Home had three hero branches and **not one of them knew a session was open.**
Log two exercises of five, come back, and the hero still read «ابدأ تمرين
اليوم» — the same words and the same filled button as before you started. The
screen the owner looks at most had no idea he was mid-workout.

A fourth branch now sits ahead of `hasPlanToday`, in two states of one fact:

| | eyebrow | meta | CTA |
|---|---|---|---|
| not started | خطة اليوم | ٢ تمارين · ٢ مجموعة هذا الأسبوع | **تمرين اليوم** (filled) |
| open | **قيد التنفيذ** | **١ من ٢ تمارين** | **أكمل تمرينك** (filled) |
| finished | **اكتمل** | **٣ مجموعة · 65 kg** | **سجّل أكلك** (line, not slab) |

**Counted by EXERCISES COVERED, never by sets.** A plan slot is a list of
exercises, and "1 of 2" is the only count that means anything to the person
reading it. A session with no sets is not coverage: the guided run writes a row
the moment a number is typed, and an empty one is an intention.

**Finished is not a task, so it loses the filled button.** What is left of the
day is eating, and that is a line, not a slab. The rest chip goes with it — a
finished workout has nothing to decline.

> **The CTA keeps its PLACE and the comment says exactly how much it moves.**
> First draft asserted "THE CTA DOES NOT MOVE"; the measurement said 352 → 352
> → **338**, because a ghost control is shorter than a filled one and the
> eyebrow row lost its chip. 14px, in the state where the label changed anyway
> — but a comment this file's own numbers contradict is a defect, so it states
> the number instead of denying it.

Two defects in my own branch, both caught by rendering it rather than reading
it: the meta read **«3 المجموعات · 65»** — `t('sets')` is the COLUMN LABEL, and
a definite article after a numeral is not Arabic, while `fmtWeight()` returns a
bare figure and the unit comes from `unitLabel()` separately. It is
«٣ مجموعة · 65 kg» now, the singular tamyīz being the house style
`sessions_this_week` already uses.

## v371 — T1.4: the save centre shrinks when there is nothing to do

Measured before touching it, at 375×812, and the number that decided the
change is not the height but its **invariance**:

| | card | share of the settings fold |
|---|---|---|
| synced | 261px | **34.8%** |
| error | 261px | 34.8% |
| every other state | 261px | 34.8% |

The block was IDENTICAL in every state — including a **52px «إعادة المزامنة»
button with no job** when everything is already synced, and a **44px caveat**
about photo backups, describing a failure that is not happening.

**CALM is derived in `saveCenterModel`, beside every other decision about this
card**, and it is exactly "nothing failed and the cloud is confirmed". In it
the device line goes (it is implied — a device that failed to write is never
calm), the action goes, the caveat goes. What is left is the state and when it
was confirmed:

| | before | after |
|---|---|---|
| synced | 261px · 34.8% | **111px · 14.8%** |
| error | 261px | **261px — unchanged** |

**The nine v310 state strings are untouched**, per v364's rule: each carries
real information and the calm line is composed from the ones that already
exist rather than from a new sentence. No key was added or removed.

The rows are hidden with `display: none` rather than visually — the status
block is `aria-live`, and a screen reader should hear what the screen shows,
not the two lines it no longer shows.

> **The fingerprint net could not see this either, and says so honestly:** the
> matrix runs the empty, signed-out state, where the cloud is not `synced`, so
> `calm` is false and the card stays whole. Its 144/160 is containment — the
> only differences are the build label and the one `id` this change adds.

## v370 — T1.2: the tick that logs numbers you never typed

The plan said sets have no undo. **They do** — `changeSlice` records every
session write and four paths already offer it. What had none was the one write
that can happen with no input at all: **✓ on an untouched row fills reps and
weight from last time's ghost and commits them.** Measured before the fix:

| | on screen | in the database | toast |
|---|---|---|---|
| before ✓ | empty, ghost `8 / 40` | — | none |
| after ✓, nothing typed | `8 / 40` | **`{reps:8, weight:40}`** | **none at all** |
| after un-✓ | `8 / 40` | **still there**, `done:false` | none |

Un-ticking does not take it back — it means "not done", not "delete" — and per
v298 an un-ticked set still counts in stats and PRs. So a mis-tap wrote a set
the user never performed, into their volume and their records, silently.

**Only the ✓ that INVENTED the numbers offers Undo.** An ordinary ✓ over
figures you typed stays silent: a toast every ninety seconds mid-workout is
noise, and that tick is already its own undo. The token is captured before the
write and compared after — the same guard the blur commit uses — because
`commitExercise` can decline to write and offering the PREVIOUS entry would
undo something nobody asked about.

Measured after, in three phases: the offer appears («سُجّلت بأرقام المرّة
السابقة»), taking it leaves **`db: []`** and an empty row; un-ticking still
keeps the set; a typed ✓ raises nothing. Proved able to fail both ways —
`invented &&` → `false &&` loses the offer, → `true &&` fires on the typed
tick — with `js/app.js` restored byte-for-byte each time.

> ⚠️ **`DB.undo.apply` IS LIFO, SO EACH PHASE STARTS FROM THE SAME STATE.** The
> first probe ticked, un-ticked, re-ticked and then tapped Undo — testing a
> token that was no longer the newest entry. It reported STALE against working
> code, which reads exactly like a broken feature.

## v369 — T1.1: the guided run resumes its POSITION, and now its plan too

v189 built the resume and v296 reshaped it, and in the eleven months since,
**it had never once been measured against a real close.** Every check was a
re-render inside one living page — which is the case the feature does not have
to survive. `viewContext` dies with the document; the database does not, and
the run's position is DERIVED from it rather than stored, so a close is the
only gesture that touches the part that can be wrong.

`ux-flows.js` has a fifth path now: start the run, move to the second
exercise, log a set, **close the page**, reopen, and walk back in. The close is
a NEW PAGE in the same context, not a reload — the old document and every JS
global go, `localStorage` stays, which is what an Android WebView kill leaves
behind. It arrives through `openPage()`, split out of `openContext()` for this
and exported, so the reopened page is fenced, clocked and ready by the same
code the first one used; a second spelling would drift, and the first thing to
drift would be the fence. **The split was proved inert the way this project
requires: a matrix on each side, 160/160 cells identical, 0 differences.**

### ⚠️ MY FIRST PROBE COULD NOT HAVE FAILED, AND THE PLANTED DEFECT PROVED IT

The plan's own suggested mutation is `runIdx = 0` always. Planted against a
probe that logged its set on the FIRST exercise, **the report did not change at
all** — because the correct answer there is also 0. A probe whose subject is
the default value is a probe that cannot see the bug it was written for.

It logs on the **second** exercise now. With the same mutation planted it fails
by name — `NOT the exercise it was on (كيبل كروس أوفر)`, the tick gone, the
rows empty — and with `js/app.js` restored byte-for-byte it passes. 1 of 1.

### What the proof then found: the position came back, the PLAN did not

| after closing mid-exercise | before | after |
|---|---|---|
| the exercise | كيبل كروس أوفر | **the same** |
| the logged set, in the database | `{reps:10, weight:55}` | **unchanged** |
| its ✓ | restored | restored |
| **set rows on screen** | **3** | **1** |

`runInit`'s saved-session branch mapped today's sets 1:1, so the moment a
session existed for today the row count — which is how many sets you are
DOING, and which comes from the slot's `targets` or from last time — was
dropped. Close the app after set 1 of 3 and you came back to one row, with
nothing waiting for the set you were about to do. The feature's own comment
says **"RESUME, do not restart"**; it resumed the position and restarted the
plan. It now pads back out to the planned count, and the padding can never
invent history because `commitExercise` drops every row with no reps and no
weight — measured: **3 → 3, and the database still holds exactly one set.**

> ⚠️ **INSIDE THAT BRANCH, `last` IS TODAY.** `lastForExercise` sorts by date
> descending and today's own session is the newest, so padding to `last.sets
> .length` there is padding to your own length — a no-op that reads as a fix.
> It reads `lastForExercise(exId, today.id)`, with today's row excluded, which
> is the same discipline v189 already applied to the suggestion and the
> best/last cells for exactly this reason.

**The fingerprint net's 160/160 is again WEAK evidence for this change** and is
reported as such: the matrix runs the empty state, where `runInit` takes its
no-history branch and never reaches the code that moved. What the net is doing
here is its second job — proving nothing ELSE moved — and that holds.

### T1.3 — the duplicate-tap lane, and three ways it lied before it was true

`ux-flows.js` now runs each of the four daily writes a second time with the
final button tapped **twice, 120ms apart** — a bounced thumb, a dropped frame,
or a phone that read one press as two. Nobody taps twice in 120ms on purpose.

**Every one of the four holds, and each by a DIFFERENT mechanism** — which is
the useful part, because three of those mechanisms are accidents of something
else and only one is a guard:

| | | how |
|---|---|---|
| water +250 | **doubles, by design** | a cup is a STEPPER — three taps mean 750ml |
| body weight | one row | the button stays live and **accepts** the second tap; `changeSlice`short-circuits a write whose value is unchanged, and the day already holds that entry |
| a set | one row | the card's Save **removes itself** once it commits — `the control is gone` |
| a saved food | one row | the v357 800ms `disabled` guard, measured **refusing** |

Nothing needed fixing, so nothing was changed. **Named residual:** body weight
is the only one of the four with no guard of any kind — it is protected by a
data coincidence, not a decision, and it would break silently if that sheet
ever gained a second field or logging ever became multi-entry per day.

#### ⚠️ THREE WAYS THE LANE REPORTED SOMETHING FALSE FIRST

1. **"2 sets after a double tap" is not a duplicate.** The day card also
   commits the rows it pre-filled from last time, so a single, correct save
   already produces more than one set. I had written the expected count as a
   constant I guessed, and it read as a defect. The fix is that the set case
   carries **its own one-tap control**, run from the same cleared state, so the
   pre-filled rows cancel out. Both come out `1 session / 2 sets`.
2. **A fixed-coordinate second tap could not reach the guard it claimed to
   test.** Proved by DELETING the v357 guard: the lane still said ONE — because
   the undo toast resizes the open sheet (v324's `:has(.toast.show)`
   reservation), the row slid **134px** out from under the point, and the
   second click landed on the modal. That case was decoration. The second tap
   FOLLOWS the control now, which is also the likelier human gesture; what a
   fixed-point bounce *would* have hit is recorded beside it from the same
   instant, without spending a second click. With the guard removed the lane
   now says **DOUBLED, 2 rows**, and with it restored, ONE.
3. **Counting the undo ledger proved nothing at all.** It reported `0 new
   entries` for all four — including the saved-food add, which demonstrably
   pushes one. The ledger is a **ring buffer capped at 5**, `changeSlice`
   shifts the oldest out, and the fixture already saturates it, so the length
   is pinned at 5 forever: the delta was a property of the container. It reads
   the HEAD now, which is what the user sees in «آخر التعديلات» — and the set
   case then shows exactly one `session_saved` above my own `session_deleted`.
   **Water and body weight never appear in that ledger at all**, so for those
   two the row count is the only evidence there is; that is stated rather than
   left to look like a clean result.

#### ⚠️ AND MY OWN PATCHER PRINTED THREE SUCCESSES IT THEN THREW AWAY

It accumulated edits in memory and wrote the file **once at the end**, so when
a later assertion fired, the two edits already applied were discarded — while
the `ok` lines they had printed stood as evidence they had landed. I only
caught it because the next run showed `undefined` where the new field should
be. A patcher writes after each edit and **reads the bytes back**, or it says
up front that nothing is written until all of them pass. Printing success
before durability is the same failure this project keeps recording in the app,
turned inward on the tooling that checks it.

## v368 — T1.5: the three actions the shell's own furniture was hiding

The first task out of the owner's research plan, and the one it ranked first
because it was already measured. Every number below is from `.uxaudit/pass2` —
the 20 views WITH data, ar/dark/375 and en/light/412 — taken before anything
was touched.

| | before | after |
|---|---|---|
| Home hero | 315px | **186px** |
| calories card visible above the fold | **45** of 214px | **174** of 214px |
| the weight card | y=1028 | y=**899** |
| water «+250» hit box (ar) | **35**×36 | **53**×36 |
| exercise-detail hero | 281 / 309 | **211 / 232** |
| «سجّل جلسة» | y=718 / 758 — **below the 748 fold** | y=**648 / 681**, above it in both |
| its hit box (ar) | 53×**30** | 53×**44** |

### 1. Home's hero carried a SECOND copy of the muscle heatmap

`js/app.js:1727` already recorded the decision: *"The muscle heatmap moved to
the Program tab (renderProgram)."* The hero kept its own copy anyway — 117px of
chips plus a 12px margin, **129px inside a 315px card**. That is why the
calories numeral's top edge landed on **y=748 exactly**, the fold line, and why
v318's own measured ladder (151–252px of that card visible) had stopped holding.

Deleting it took `groupMusclesFromExercises`'s only caller, twelve now-dead CSS
rules (1,578 bytes) and — the part a grep would miss — the last reader of
`anterior` and `posterior`. **Contract 38 (every dictionary key must be
reachable) would have failed the commit**, so both keys left both dictionaries
in the same change. That is the contract doing exactly the job v358 built it for.

### 2. ⚠️ THE FLOATING ADD BUTTON OWNS A COLUMN, NOT A MOMENT

The Food screen's FAB is absolutely positioned in `.app` at
`inset-inline-start: 16px` and is 68 wide, so it covers x 16..84 of the start
edge **at every scroll position**. The water row sits under it: in Arabic the
«+250» cup measured a **35px** effective hit box out of a 126px-wide control,
while «+500» beside it measured a full 53. In English 53px of it were covered.

So the fix is a reserved column (`padding-inline-start: 76px` = the FAB's 16px
inset + its 68px width − the card's own 16px padding + 8px of clearance), not a
shorter hero. **A height fix would only have held at `scrollTop: 0`.**

> **And the cup is still flagged `tap<44`, honestly**: it is **36px TALL** with
> no halo, which is a different defect — T2.3 in the plan, one line of `inset`
> away, and not this task's to claim.

### 3. The detail hero photo went 4:3 → 16:9, and NOT into the top bar

At 4:3 a decorative stock photo took **281px of a 375px phone — 37.6% of the
fold** — and pushed the screen's only filled action to y=718 (30 of its 44px
visible) in Arabic and y=758, entirely under the nav, in English. Seven of the
eight seeded screens that have a filled action keep it above the fold; this was
the exception.

> ⚠️ **Moving the button into `.detail-top` was the tidy-looking fix and is
> wrong.** That bar tucks itself away on scroll (`app.js` adds `.tuck` and sets
> `bar.inert = true`), so an action parked there would leave the accessibility
> tree the moment the user scrolled — hiding it *more* thoroughly than the nav
> did. The photo is `object-fit: cover`, so 16:9 crops rather than distorts.

### What the fingerprint net can and cannot say here

Both lanes report **160/160 views and 106/106 sheets identical**, and that is
**weak evidence for this change** — stated plainly rather than quoted as a pass.
The matrix runs the **EMPTY state**: Home takes a different hero branch, Food
shows the setup card, and exercise-detail renders its not-found stub. The net
never renders what moved.

The real containment check is the audit's own 40 **seeded** cells, diffed
`pass2` against `t15`:

```
CHANGED  ar_dark_375/home              scrollH 1516 -> 1387 · primary y 481 -> 352
CHANGED  ar_dark_375/exercise-detail   flags {tap<44:1, belowFold:14} -> {belowFold:14}
                                       scrollH 2811 -> 2741 · primary y 718 (below) -> 648 (above)
CHANGED  en_light_412/home             scrollH 1516 -> 1387 · primary y 481 -> 352
CHANGED  en_light_412/exercise-detail  flags {belowFold:15} -> {belowFold:14}
                                       scrollH 2582 -> 2504 · primary y 758 (below) -> 681 (above)

4 cells changed · 36 identical, of 40 seeded cells
```

> **Food is absent from that list and it was NOT untouched.** The comparison key
> is `counts.flags`, and the cup's count stayed `tap<44: 6` because its height
> still fails — so a real 35→53 improvement produced no diff at this resolution.
> **A coarse key that cannot see a fix it should see is a coarse key that cannot
> see a regression either**; the per-element hit box is what proved this one, and
> the diff key is the thing to sharpen before the next task leans on it.

### ⚠️ DETECT THE DOMINANT LINE ENDING, NEVER ITS PRESENCE

The patcher wrote LF search strings against CRLF files and matched nothing, so
it gained an ending-detector — `s.includes('\r\n')`. Then one of my own
replacements joined with `'\r\n'` into a file the tool was treating as LF,
**and the detector then read those 22 self-inflicted CRLF as proof the whole
file was CRLF**, silently breaking the next edit. A file's ending is the one
most of its lines use, not any ending that occurs in it. (`core.autocrlf` is
`true` here, so the working tree is CRLF throughout and git stores LF — which
is also why the committed diff is 13 added / 74 removed and not a whole file.)

The allow-list guard caught a second one: my own class list omitted
`planner-side-label`, and the CSS removal refused rather than cutting a rule it
had not been told about.

## v367 — APK build 24: four widgets, and the mark the app actually uses

The owner's verdict on build 23's widget: «ما عجبتني، ما فيها هويّة ولا شكل
جذّاب». Then, on the first redesign: **«هذي الهويّة لا أريدها، انظر في التصميم
الحالي»** — and he was reading his own app correctly.

### ⚠️ I DESIGNED AGAINST A DOCUMENT THAT HAS BEEN WRONG FOR 140 RELEASES

`docs/BRAND.md` §1 and this file both say the in-app mark is THE CUT. It is not.
`styles.css` says so in its own words — `/* --- THE CUT is retired --- */` — and
has since **v227**. CLAUDE.md's own v348 note already recorded the problem:
*"three documents agree with each other and disagree with the app."* I read the
documents instead of the running app, and built a whole widget family on a mark
the app dropped 140 releases ago.

**The live mark is `brandLockup()` (js/ui.js:522):** two bar PLATES flanking
`VAULT` with `TRAIN` beneath it. Measured off the running app rather than
guessed — plate 10×15, gap 6, VAULT 11px Archivo 800 at .2em, TRAIN 5.5px mono
at .3em, plates in `--accent`.

Then the owner cut it further: **the plates ALONE, no wordmark** — «الي علامته
خطوط البرتقاليّة فقط كأنّها أثقال». He is right on the measurement too:
`brandLockup` derives TRAIN at half the VAULT size, so inside a widget it lands
at **6.5px**, under every legibility floor this project has; and the app itself
drops the sub-line below size 10. A shape reads at any size. A 5.5px word does
not.

> **The rule this leaves behind: measure the app, not the document.** BRAND.md
> and CLAUDE.md's mark sections were still wrong and knowingly wrong after this
> release — **corrected at v385**, from the code: both now describe TWO marks,
> the lockup inside the app and the cut on the icons and the download page, and
> both name `privacy.html`, which paints a cut and which BRAND.md had never
> listed at all.

### The four, and why four in ONE build

| | size | what it is |
|---|---|---|
| `VaultWidgetProvider` | 4×2 | today's workout + kcal/protein/water, the streak chip, the mark |
| `CaloriesWidgetProvider` | 2×2 | what is LEFT to eat, one big mono number |
| `StreakWidgetProvider` | 2×2 | the streak, today's split under a rule |
| `QuickWidgetProvider` | 4×1 | workout · weight · +250, three buttons |

⚠️ **Every widget is a manifest receiver, so every widget revision costs a new
APK and a manual install for ~10 people.** Four now, in one build, rather than
four builds. The class name `VaultWidgetProvider` is kept for the same reason:
a widget the owner already placed is bound to THAT name, and renaming it would
make it vanish on update rather than change.

### The quick-log widget cannot write, and does not pretend to

The app's data lives in the WebView's own storage, which nothing outside it may
open — that is the whole reason `DB.widget.push()` hands out a snapshot. So each
button carries `thevault://quick/<action>` and the web side performs it.

> ⚠️ **TWO DOORS, AND BOTH ARE REAL.** A cold launch delivers the url through
> `App.getLaunchUrl()`; a warm one — the app already in memory, the common case
> on Android — delivers it through `appUrlOpen`, and `getLaunchUrl` still
> returns the ORIGINAL launch. Listening to one means the button works once and
> then silently stops.
> ⚠️ **AND AN ACTION IS SPENT ONCE.** Without the 4-second guard a resume
> re-runs the last one: tap +250 in the morning, come back at noon, and a second
> cup is logged that nobody poured.
> ⚠️ **AND EACH PENDINGINTENT NEEDS ITS OWN REQUEST CODE.** Intents differing
> only by DATA are "the same" to `PendingIntent.getActivity`, so three buttons
> sharing a request code collapse into whichever was created last — three
> buttons, one action, silently. The action is hashed into the request code.

### What build 23 got wrong in the pixels

- ⚠️ **The machined edge was never drawn.** The tile's stroke was `#1F2B2620` —
  a **dark** line at 12% on a `#0d0a07` tile, i.e. invisible. `--border` is
  `rgba(255,232,212,.11)`, which in Android's `#AARRGGBB` is **`#1CFFE8D4`** —
  light. Every colour in the widget drawables is computed from the token now
  rather than typed, because that conversion is exactly where it went wrong.
- The tile had no texture. It carries the icon's own bar field now: a 2dp bar on
  an 11dp pitch at 3.5% white, as an 11×1 **mdpi** PNG tiled by the platform.
  mdpi is deliberate — 11px at mdpi IS 11dp, so the PITCH stays 11dp on every
  density; `nodpi` would pin it to 11 physical px, a 3.7dp pitch on a 3× screen.
- The widget drew in the launcher's font. Three faces ship in `res/font/` now
  (Archivo, JetBrains Mono, IBM Plex Sans Arabic — all OFL, 776 KB, header of
  every file checked), so numbers are mono and words are the app's face.

### Rules that bite, found while writing it

> ⚠️ **REMOTEVIEWS HAS A FIXED VIEW SET AND PLAIN `View` IS NOT IN IT** — nor is
> `Space`. Every bar, plate and divider is an `ImageView` with a background,
> which IS in the set and which `setInt(id,"setBackgroundResource",…)` repaints.
> A `View` inflates fine in the app and throws in the launcher's process, on the
> home screen, where there is no console. The generator asserts the view set.
> ⚠️ **THE LAYOUT DIRECTION FOLLOWS THE APP, NOT THE PHONE.** A widget inflated
> in the launcher's process takes the LAUNCHER's locale, so an Arabic app on an
> English phone would draw its Arabic words left-to-right.
> `setLayoutDirection` from the snapshot's own `lang` is what keeps them together.
> ⚠️ **`--` MAY NOT APPEAR IN AN XML COMMENT**, and the guard I wrote for it
> caught *my own* comment (`--border`) on its first run. It cost a build on 23.

**Not a lock-screen widget.** The design called the streak tile «القفل» at
first; Android removed lock-screen widgets from phones in 12 and brought them
back in 14 for TABLETS only, so a phone cannot host one. It is a home-screen
identity tile, which is what it always was.

### Measured

40 contracts · lint · **13 suites, 0 failed, 0 skipped**. The widget suite
caught the six new snapshot words itself and was updated to expect fourteen.
Read out of the BINARY, never the source — and AAPT2 path shortening renames
every resource file (`res/EY.xml`, `res/Cf.ttf`), so a filename grep proves
nothing and every id is resolved through the resource table:

| | |
|---|---|
| `versionCode='24' versionName='3.3'` | ✓ |
| `android:debuggable` | absent · `allowBackup=false` intact |
| the four receivers | all present by class name |
| the six Kotlin classes | all in `classes2.dex` |
| 5 fonts · 4 layouts · 9 drawables · 4 labels | all resolve through the table |
| `widget_today` compiled | links real `@font/…` and `@drawable/widget_mark_*` ids |

> The build printed `e: Daemon compilation failed: Could not connect to Kotlin
> compile daemon` and then `BUILD SUCCESSFUL`. That is exactly the case where
> reading the binary is the only honest check — Gradle fell back to in-process
> compilation and every class is genuinely there.

## v366 — APK build 23: the widget reaches the phone, and a leak found on the way

v365 shipped the web half and said the APK was owed whether or not a widget ever
shipped, because **every installed copy is debuggable and that voids
`allowBackup="false"`** — the `debuggable false` fix had sat in `build.gradle`
since v348 with `versionCode` never moving. Seventeen releases. This build
carries it, the native bridge and the widget together.

### ⚠️ DB.widget.clear() CALLED A METHOD THE PLUGIN DOES NOT HAVE

`clearLocalUserData()` calls `DB.widget.clear()` on logout. It called
**`P.remove(…)`**, and `WidgetBridgePlugin.kt` declares `set`, `clear`,
`status`. No `remove`.

> **A Capacitor call rejects ASYNCHRONOUSLY, so the synchronous `try/catch`
> around it cannot see the failure: `clear()` returned `true` having cleared
> nothing.** The next account on a shared phone would find the previous user's
> weight, calories and workout name ON THE HOME SCREEN — the v351 leak, on the
> least private surface the device has, which is the exact outcome `clear()`'s
> own doc comment says it exists to prevent.

The cause is a half-finished swap: the code was written against
`@capacitor/preferences` (`Preferences.remove({key})`), the plugin was replaced
with our own, and `_plugin()` was updated — the call NAMES and their `key`
arguments were not. `P.set({ value })` and `P.clear()` now; the plugin owns the
storage name, which is why neither passes a key.

**And the suite that should have caught it was blind twice.** Its stub was
`Plugins.Preferences` with `remove({key})` — mirroring a package this app does
not use — so `clear()` "passed" against a plugin that does not exist. And the
`labels` block added for the snapshot called `t()` bare while `computeStreak`
two lines above it is guarded on `typeof` for the same reason (both live in
later scripts), so the suite was failing outright with `ReferenceError: t is not
defined` by the time the native half landed.

> **A STUB IS A PROMISE ABOUT A SURFACE THE HARNESS CANNOT LOAD, AND A PROMISE
> HAS TO BE KEPT.** The stub is now read against `WidgetBridgePlugin.kt` on
> every run — both the name it registers under and its `@PluginMethod` set — the
> same move v356 made when it derived the Cloud stub surface from the scripts.

### Contract 40, and the anchor it needed

Two agreements with no compiler between them, both failing silently:

| | what a mismatch does |
|---|---|
| `Capacitor.Plugins.X` ↔ `@CapacitorPlugin(name = "X")` | `_plugin()` returns null, and `push()` is DOCUMENTED to return false then — so the widget never updates, for ever, and nothing reports it because that IS the no-APK path |
| `P.m(` ↔ `@PluginMethod fun m` | the async rejection above |

**Proved able to fail, 6 of 6**, every file restored byte-for-byte: the shipped
defect verbatim, the plugin renamed from either side, `clear` renamed to `wipe`,
the annotation commented out, and a negative control (`P.status`, a legal
method, stays silent).

> ⚠️ **The commented-out case is the one that taught something.** It did NOT
> fire at first, because the method regex is unanchored and so counts
> `// @PluginMethod` as an export. Anchored to line start in **contracts 15 and
> 40** — 15 had carried the same hole for the Health plugin since v298.

### Read out of the binary, never the source

The rule this project paid for three times with the launcher icon. AAPT2 path
shortening renames every resource file (`res/RC.xml`, `res/EY.xml`), so a
filename grep finds nothing and proves nothing — the resource IDs are resolved
through the table instead:

| | |
|---|---|
| `versionCode='23' versionName='3.2'` | ✓ |
| `android:debuggable` | **absent entirely** — build 22 carried `=true` |
| `android:allowBackup=false` | survived ✓ |
| `<receiver .VaultWidgetProvider exported=true>` + `APPWIDGET_UPDATE` + meta-data → `@0x7f100002` → `xml/widget_today_info` | ✓ |
| that provider info | 140×140dp, `updatePeriodMillis=0`, `resizeMode=3`, 2×2 cells |
| the layout `@0x7f0b002d` | all **16** ids resolve BY NAME; only FrameLayout / LinearLayout / TextView / ProgressBar, so RemoteViews can inflate every one |
| `MainActivity.onCreate`, disassembled from `classes2.dex` | `const-class HealthConnectPlugin → registerPlugin`, then `const-class WidgetBridgePlugin → registerPlugin` |

**5.29 MB against build 22's 6.74**, and the drop is explained rather than
assumed: `debuggable false` turns nine un-merged dex files into two
(16.9 MB → 14.4 MB uncompressed). The web bundle's 32 `assets/public/` entries
and `assets/capacitor.config.json` are all present, and `js/ui.js`, `js/body.js`
and `js/food.js` appear for the first time — the v359–v362 split reaching the
shell.

### The widget itself

- **RemoteViews, deliberately not Glance.** Glance needs Jetpack Compose, and
  this project's first law is no dependencies and no build step. The cost is
  real and paid here: no arbitrary drawing, a fixed set of view types, every
  value set by id.
- **Every word it draws travels in the snapshot**, not in `strings.xml`.
  Android keys resources off the SYSTEM locale, but this app's language is a
  preference set inside the app — a widget reading its own resources would sit
  in English beside an Arabic app with no way to correct it. Eight words cost
  ~140 bytes and mean a copy change reaches the widget on an ordinary web push,
  with no new APK.
- **An age, not a clock**, and only past 120 minutes. A widget is a state AS OF
  a moment; saying when it was taken is the difference between stale and wrong.
- **`updatePeriodMillis=0`** — Android never polls it. `WidgetBridgePlugin.set()`
  repaints every placed widget itself, because otherwise logging a set would
  leave the home screen stating the old number for up to half an hour.
- ⚠️ **Every widget is a manifest receiver, so every widget revision costs a new
  APK and a manual install for ~10 people.** That is why this build ships the
  one resizable provider that reads a single snapshot, and not the quick-log
  widget — working buttons are the only part with real unknowns, and an install
  is not spent on an unknown.
- ⚠️ **`--` MAY NOT APPEAR IN AN XML COMMENT**, and I wrote `--surface-1` in
  `widget_bg.xml` and `--surface-3` in `widget_meter.xml`. The resource compiler
  refuses the file outright. CLAUDE.md records this trap for `icon.svg`; it
  applies to every XML resource, and it cost a build.

### Measured

40 contracts · lint · **13 suites, 0 failed, 0 skipped**. The fingerprint net
against a v365 baseline captured on a stashed tree: **160/160 views and 106/106
sheets, 0 differences** — the web change lives entirely inside `DB.widget` and
draws nothing, so the net's second job applies: proving the fix did not leak
into anything else.

## v365 — the widget snapshot: the half that can be proved before the APK exists

The owner asked for home-screen widgets on both platforms, chose to defer iOS
entirely, and left the Android decision to me. I read the shipped binary rather
than the source to decide it:

```
aapt2 dump xmltree download/THE-VAULT.apk --file AndroidManifest.xml
versionCode = 22   debuggable = true   allowBackup = false
```

> ⚠️ **EVERY INSTALLED COPY IS DEBUGGABLE, WHICH VOIDS `allowBackup="false"`.**
> `adb run-as` and `chrome://inspect` both work on a debuggable app, so the
> WebView storage — session token included — is readable, which is exactly what
> build 21 added the backup flag to prevent. **The fix has been in
> `build.gradle` since v348 (`debuggable false`) and `versionCode` is still 22,
> so it has never been built.** Sixteen releases of waiting.

So the APK is owed whether or not a widget ever ships, and the widget's marginal
cost becomes the widget itself. **And every Android widget is a manifest
receiver, so every widget revision costs a new APK and a manual install for ~10
people** — which is why build 23 will carry the three that read ONE snapshot and
not the fourth (quick-log needs working buttons, the only part with real
unknowns; an install is not spent on an unknown).

### This release is the WEB half, and it is inert

`DB.widget.snapshot()` is a pure read over eight DB namespaces; `push()` hands it
to a Capacitor Preferences plugin **no shipped APK carries yet** and does nothing
when it is absent — the same shape `js/health.js` and `js/notify.js` use, which
contract 26 enforces. So it ships on an ordinary push, is verified by the
machinery that already exists, and starts landing the day an APK carries the
plugin. Holding it back until then would mean shipping both halves at once,
untested. Views 40/40, sheets 106/106, zero differences.

### Two rules the snapshot is built around

> ⚠️ **THE DAY IS RESOLVED AT WRITE TIME, NEVER PASSED IN FROM A RENDER.** This
> codebase has shipped the render-time-day bug six times. A widget makes it
> strictly worse than a screen does: a phone left untouched past midnight keeps
> the snapshot on screen for hours, so a stale day is not a flicker, it is the
> whole display.

> ⚠️ **AND LOGOUT MUST CLEAR IT, WHICH NO EXISTING SWEEP COULD DO.** The snapshot
> lives in native storage, outside every `localStorage.removeItem` in
> `clearLocalUserData`. Without the one line added there, the next account on a
> shared phone finds the previous user's weight and calories **on the home
> screen** — the v351 leak, on the least private surface the device has.

It carries numbers and the plan slot's own name: no photos, no session token, no
logs. Measured at **331 bytes**, and the suite fails if it grows past 900 or
gains an array.

### scripts/test-widget-snapshot.js — the thirteenth suite

A source half asserts the day comes from `todayISO()` and never from a sliced
timestamp. A behaviour half runs the real `js/storage.js` in a vm: shape, an
explicit past date honoured, nothing forbidden in the JSON, **inert with no
plugin**, landing and clearing with one, a throwing plugin contained, an empty
install answering with nulls, and `computeStreak` read at call time because it
lives in a later script.

**6 of 6 mutations caught**, `js/storage.js` restored byte-for-byte: the UTC
slice, a captured day, `push()` claiming success with no plugin, `clear()` not
removing the key, a history array reaching the snapshot, and `computeStreak`
called unguarded.

> **Two of my own mistakes are in the suite as comments, because both make a test
> vacuous rather than red.** Objects built inside the vm realm are not
> `deepStrictEqual` to ours — the failure prints them looking identical (the trap
> already recorded on `test-plan-import.js`), so the comparisons are JSON. And my
> cardio seed passed `'walk'`, which is the ICON name; the type id is
> `'walking'`, so `add()` refused, nothing was created, and every assertion about
> `snap.cardio` would have been testing an absence. **Every seed asserts it took
> now** — a seed that fails silently makes the whole suite prove nothing.

### Next, and what it needs from the owner

Build 23 = the `debuggable false` fix + the plugin + the three widgets. Before
any build, `npm run sync`: the root `capacitor.config.json` differs from the copy
in `android/app/src/main/assets`. Same debug signing key, so it installs over
build 22 with no uninstall and no data loss; the signing-key decision stays
separate and is the owner's.

> ⚠️ **And none of this project's verification reaches native code.** 39
> contracts, 13 suites and the fingerprint net are all web-side. The widget will
> be verified the way v212, v304 and build 22 were: build it, then read the built
> binary with `aapt2` — never trust the source. This project has shipped an icon
> that was right in source and wrong in the binary three times.

## v364 — «وين المنطق؟»: the ledger, and twelve headings at one weight

Two owner reports on the running app, both correct.

### 1. «هل معقول يظهر فيه كل الايام زي كذا وين المنطق؟»

With no cardio logged, the screen was **seven identical dashed rows** — the
same sentence «لا كارديو» seven times, each with its own date, under a heading
reading «كل الجلسات» and over three stat boxes already reading 0, 0, 0.

> **The v299 design is right and so is the complaint — they are about different
> situations. An empty day is information only AS A GAP.** Between days that
> have something, "nothing on the 17th" is a fact worth a row and a + to fill
> it. With nothing in the window at all it is not a ledger, it is the word "no"
> repeated `days` times.

So an empty WINDOW collapses to one empty state; an empty DAY inside a window
that has entries is untouched. Measured in the running app: **7 rows → 1 box**
with no data (view height 544px), and **7 rows with 5 gaps** once two sessions
three days apart exist. `dayLedgerHtml` is shared, so sleep got the same rule
from the same line — which is the boundary v362 chose it for.

### 2. «زبط الاعدادات وخلي الها معنى والشكل خليه افضل»

Settings opened with **two unexplained full-width buttons** — «برامج سابقة» and
«آخر التعديلات», both niche history tools, in the loudest position on the page
with no heading over them — and then **twelve `.section-title` dividers at one
weight in no order**: language, exercise names, theme and unit are four
headings for one thing, while the cloud copy, the account and the export sat
apart from each other.

> ⚠️ **THE MISSING LEVEL IS ABOVE .section-title, NOT BELOW IT.** That class is
> 11px, uppercase, 0.18em tracking, with a rule line after it — it is already a
> LABEL. The instinct was to demote the twelve and add a smaller label under a
> new heading; that would have produced a page of 9px text. The fix adds ONE
> level above and changes nothing inside: **25 ids/data-attributes and 41
> strings, the same sets**, asserted by the patch itself.

Five groups: حسابك والمزامنة · المظهر واللغة · التذكيرات والصحة · النسخ والسجلّ ·
التطبيق. The two orphan buttons moved under «السجلّ» inside the backups group,
where they are what they are — your data's history.

### ⚠️ AND CONTRACT 38 CAUGHT MY OWN PATCH DESTROYING MARKUP

The restructure locates each block and re-emits it. The first spelling found a
block's close with `at('</div>', …)` — any line CONTAINING one — which matched
`<div class="settings-action-icon">${icon('refresh', 20)}</div>` and truncated
two blocks.

> **The patch's own check passed**, because it compared the set of ids and
> data-attributes and every line it dropped carried neither. **Contract 38 — the
> v358 inverse, every dictionary key must be reachable — is what caught it**, by
> noticing `reset_data`, `reset_data_sub` and `privacy_policy_sub` had stopped
> being referenced by anything. A hook-set check proves the handlers still have
> elements; it does not prove the markup is intact. The patch asserts the STRING
> set too now, and closes only on a line that IS `    </div>`.

### The save centre: one column, because the label was the value

The rows asked for a label and a value, and the values are complete
self-describing sentences — so the label repeated them and the repetition was
what squeezed the sentence into a column too narrow for it:

| label | value |
|---|---|
| على هذا الجهاز | **محفوظ على هذا الجهاز** — the same phrase twice |
| النسخة السحابية | **المزامنة السحابية غير مرتبطة بهذا الجهاز** — «السحابية» twice, wrapped to two lines |

The nine state strings are NOT touched — they were written in v310 and each
carries real information («your saved device copy is available» during an
outage is reassurance, not decoration). What went is the column that repeated
them, and with it `sc_device`/`sc_cloud` from both dictionaries. Measured after:
**44px and 43px, one line each**, in Arabic and in English. And `sc_title`
narrowed from «الحفظ والمزامنة» to «حالة الحفظ», because the group heading now
carries «المزامنة» and the eye tripped on the echo.

### The net proved the change was CONFINED, which is its other job

A design change is supposed to differ. What must not differ is everything else:
**6 of 40 view cells changed — cardio, sleep and settings, in both contexts —
and the sheets lane is 106/106 identical.** Nothing else moved.

> A crude first pass called 23 cells changed and sent me hunting through `home`
> and `calendar`. It was comparing the whole record including `renderMs`; the
> tool's own diff had said 34/40 identical all along and was right. **Compare
> what the tool compares, or you will chase your own timing jitter.**

## v363 — the reminder system is TOLD, not called

Five call sites in two domains reached into the notification domain by name:
three workout save paths called `maybeAskNotifPermission()`, and two supplement
paths called `armNotifications()` then `syncRemindersOrWarn()`. They are two
`vault:*` events now — `vault:session-saved` and `vault:reminders-changed` —
with both listeners INSIDE the notifications block, so they travel with it.

### ⚠️ THE REASON IS NOT TIDINESS: A CHECK CAN SEE AN EVENT

Every one of those five calls sat inside a bare `try { … } catch (_) {}` or was
unguarded, so a rename or a load failure made it **silently do nothing, for
ever**. That is verbatim the v251 failure — the arming function "was never
called at boot… so a normal session armed zero in-app timers, and on the web
reminders did not exist at all". **Contract 7 refuses a `vault:*` event that is
dispatched and never listened for, or listened for and never dispatched. It has
no way to see a swallowed ReferenceError.**

The dispatch is synchronous, so nothing about the order of work moved: the same
code runs at the same moment, reached by a name the tooling can check. The three
workout sites also carried a comment saying there are THREE save paths and all
three must ask — one name now, and a fourth save path cannot forget.

Shell calls were deliberately left direct (`afterScripts`, `refreshAfterSync`):
the shell is allowed to call a domain, that is what a shell is. What went was
domain→domain.

### scripts/test-notif-events.js — the twelfth suite, and the first to test this at all

Two halves, because either alone proves nothing. A **source** half asserts no
function outside the notifications domain or the shell names those three by
name — a green browser check over an app that still called directly would say
nothing about whether the old path was removed. A **browser** half spies on the
three and dispatches each event, asserting the calls happen synchronously, once,
and in the pair's original order, and that an unrelated `vault:*` event reaches
neither.

> ⚠️ **THE SPIES WORK ONLY BECAUSE A TOP-LEVEL `function` IN A CLASSIC SCRIPT IS
> A PROPERTY OF THE GLOBAL OBJECT.** `const`/`let` are not — they live in the
> declarative record and cannot be replaced from outside. The technique covers
> function declarations only, which is what these five names are.

Proved able to fail, 3 of 3: the pair reordered, a workout path calling by name
again, and the listener deleted (that one is caught by contract 7, not the
suite). Views 40/40, sheets 106/106, zero differences.

## v362 — js/body.js, and a boundary that turns a shared helper into a private one

The third file out of `js/app.js`: **sleep, body weight and cardio**. app.js
**10,004 → 9,183 lines (502 → 464 KB)**. Views **40/40 identical**, sheets
**106/106**, zero differences each.

### Why the three go together, and it is not "they felt related"

`dayLedgerHtml` — the one-row-per-day renderer — has **exactly two callers**,
`renderSleep` and `renderCardio`. Split sleep from cardio and it has to stay
behind in app.js as a shared helper forever; kept together it is **internal to
this file**. That is the deciding measurement:

> **A boundary is better when it turns a shared helper into a private one, and
> worse when it does the reverse.** Sleep+weight alone was 389 lines and left
> `dayLedgerHtml` in app.js. Sleep+weight+cardio is 799 lines and takes it.

All three are also the same SHAPE — a day entry, one row per calendar day —
against a workout, which is a structured session of sets.

### ⚠️ ONE LATERAL EDGE IN, AND IT IS THE FEATURE, NOT DEBT

`renderProgram` calls `resolveCardioType()` and `openCardioScheduleModal()`. The
Program screen is **where cardio is scheduled** (v315), and `resolveCardioType`
was lifted to module scope in that release precisely because Program and Home
both render a cardio row. Inventing an indirection to hide that edge would buy
nothing. Outward the file reaches only shell, router and shared primitives —
zero lateral edges out.

### Compare did NOT come, and the criterion is v359's own

It was the obvious thing to bundle in. Measured instead, by DB namespaces — the
test that kept `renderHome` with the router:

| | namespaces |
|---|---|
| `renderHome` / `renderDay` | **10 / 11** — genuinely cross-domain |
| `renderCompare` | **0** — a dispatcher |
| its three panels | 2 / 1 / 1 — one domain each |

So Compare is not a composition like Home; it is three single-domain panels
behind a mode toggle. But `renderCompareWorkouts` reads `exercises`+`sessions` —
the WORKOUT domain — so filing the view under "body" would put a workout panel
in it, and **splitting one view across three files would be worse than leaving
it whole**. It stays with the router. `MODE_LIST`/`modeToggleHtml` stayed too:
that is the THEME toggle, settings chrome, and it sits beside the save centre.

### ⚠️ MY OWN SPLICE CUT THREE LINES OF LIVE CODE, AND THE ASSERTIONS DID NOT SEE IT

The extraction removes three runs and two orphaned banners. The runs went
bottom-up correctly; the orphans went in a **second pass whose `.reverse()` left
them ASCENDING**, so removing the earlier one shifted the later one and it cut
three lines of real code instead of the banner it named.

> **Every assertion I had written passed.** They ran against the ORIGINAL line
> numbers, before any splicing — which is exactly the window an index-shift bug
> lives in. It surfaced only because a `grep` afterwards found the banner still
> there. **Assert at the point of the cut, or do not assert:** the removal list
> is one list now, sorted strictly descending, checked for overlap, and every
> splice reads back what it is about to take before taking it.

### Three comment banners describing code that is not there

Found by scanning every view script for a banner block followed only by another
banner. **Two were left by v359** — `// Calorie / macro calculator` and
`// FOOD LOG VIEW`, whose functions moved to js/food.js — and the third
**predates v358**: the saved-food picker's banner has been sitting 560 lines
above its own function, immediately over the recipe calculator's banner (checked
against `018563f`, so the split did not cause it — it made it visible). All
three healed; the picker's is back over `openSavedFoodPicker`.

### The v360 structure work paid for itself immediately

**39 contracts and lint passed on the first run.** Contracts 26 and 36 and the
ESLint `DB.*` law all read `VIEWS` from `scripts/shipped.js` now, so wiring a
third view script was two list entries and a script tag — against v359, where
four hand-written file lists had to be found and corrected one at a time.

### Proved, and the one that failed was my test

**9 defects planted in js/body.js, 9 caught**: contract 36 (a sheet outside the
net), 34 (the same name in two scripts), 26 (an unguarded module call), 1 (the
file dropped from the list), 39 (VIEWS naming an unshipped file), and four
ESLint rules — `no-undef`, the `DB.*` law, the UTC-day rule and the active-view
rule. One case first read MISSED, and the mutation was wrong, not the contract:
it inserted a decoy list without removing anything, so contract 39 was correctly
silent. Rewritten to actually name an unshipped file, it fires by name.

### The cost is now below what this harness can resolve

Alternated before/after/before/after, as v360's lesson requires:

| | BEFORE (12) | AFTER (13) | BEFORE (12) | AFTER (13) |
|---|---|---|---|---|
| local | 47.1 ms | 46.6 ms | 48.5 ms | 45.7 ms |
| 200 ms RTT | 862.2 ms | 863.9 ms | 875.2 ms | 875.1 ms |

**Two of the four deltas are negative, and two identical BEFORE runs differ by
1.4 ms.** So the thirteenth script costs something on the order of v360's
measured +1.3 ms and this harness cannot resolve it at n=8 — which is the
honest statement, not "it got faster". Do not read a negative delta here as a
speed-up.

### Next

What is left in app.js is the shell plus three domains. **Notifications** is the
largest single block (836 lines, one run, no top-level statements) and carries
the last lateral debt worth inverting: four sites — `openSessionModal`,
`renderSessionDay`, `renderSessionRun`, `openSupplementModal` — call
`armNotifications()` directly. That is one concern, a domain arming the reminder
system, and it inverts into a `vault:*` event for free, with contract 7 already
enforcing that every such event is both dispatched and listened for. **Planner**
(815 lines) and **supplements** (430) follow, and workout last.

## v360 — the floor: js/ui.js, and the measurement that reversed its own headline

The second file out of `js/app.js`, and the opposite kind of cut from the first.
`js/food.js` was a DOMAIN, chosen for having no lateral edges. This is the
**FLOOR**: the bottom of the call graph, the words every view is written in.
**10,597 → 10,004 lines (531 → 502 KB)**, and both fingerprint lanes say nothing
moved — views **40/40 identical**, sheets **106/106**, zero differences each.

### The set is a CLOSURE, computed, not a list somebody liked

Seeded with the obvious primitives and closed over what they mention: **41
declarations, 6 runs, 485 lines, ZERO top-level statements**, and the closure
dragged in exactly three names — `openModal`'s own state bindings. Its ten
top-level bindings all initialise to literals, so loading before app.js is safe
in both directions for the same reason js/food.js is: every borrowed name —
`I18N`, `ICONS`, `DB`, `startOfWeek` — is read at CALL time.

### ⚠️ DB.prefs IS ALLOWED AND THE REST OF DB IS NOT — measured, not chosen

The tidy rule to write was "a primitive touches no DB at all". It is false, and
the check said so before it shipped: **`t()` — the most-called name in the app,
101 callers — reads `DB.prefs.get().lang`**, and all five weight formatters read
`DB.prefs.get().unit`. Unit and language ARE presentation; user DATA is what must
never be reachable from here. **A rule known to be false is a rule people route
around**, so the rule says what is true and **contract 39** enforces exactly that
line: `DB.prefs` yes, any other `DB.x` no, no Cloud, no module, no `navigate()`,
no `renderView()`, no `localStorage` — plus no dead primitive, and no name in
VIEWS that is not a shipped script.

### ⚠️ FOUR MORE CONTRACTS READ A MOVED FUNCTION OUT OF app.js — ALL FOUR LOUD

v359 caught two that would have gone SILENT. This release found four more of the
same family, and every one of them **failed the commit** instead:

| | read | broke on |
|---|---|---|
| contract 21 | `src['js/app.js']` for `mirrorUi({…})` | `applyLang` moved |
| contract 21 | …and for `'theme-' + theme` | `applyTheme` moved |
| theme-color | `applyTheme`'s two `#…` literals | `applyTheme` moved |
| contract 36 | app.js + food.js, hand-listed | `openModal`/`openImageLightbox` moved |

The difference between loud and silent is the whole lesson of the two releases:
**a check that MATCHES a pattern fails loudly when its subject moves; a check
that matches and then tests the result goes quiet.** Contract 24 was the second
kind. All four now read `VIEWS` from `scripts/shipped.js`, so this is the last
release in which a moved function can break a hand-written file list.

### VIEWS and EARLY are spelled POSITIVELY, and that is a bug class too

Contract 26 derived its scan by SUBTRACTION — `JS` minus a hand-listed six —
which has the failure mode backwards: **a script added to JS and forgotten there
silently JOINS the view layer** and gets view rules applied to it, with nothing
to say so. `scripts/shipped.js` now spells `VIEWS` (the three that render) and
derives `EARLY` (everything loading before the four late modules) from the ORDER
rather than from a list. Contract 39 refuses a VIEWS entry that is not shipped.

> And v359 left contract 26 reporting `` `app.js:${i + 1}` `` over a CONCATENATION of
> five files — so a real unguarded call in js/food.js would have been reported at
> a line number in a file that does not have it. The check was right and the
> report was a wild goose chase. Each line keeps its own file now.

### A sentence that had been severed across 850 lines

`let toastTimeout = null;` sat at line 388 carrying two lines of `hideToast`'s
doc comment ending mid-clause — **"…Safe to"** — while the third line,
**"call anytime (navigation, view change…)"**, sat at 1241 above the function it
documents. An earlier edit had cut a comment in half and moved the halves 850
lines apart. Both ends came out in the same extraction; deleting one blank line
rejoined them.

### ⚠️ MY FIRST BOOT MEASUREMENT WAS WRONG BY A FACTOR OF FIFTEEN, IN MY FAVOUR

v359 shipped with an upper BOUND (215 ms of TTFB budget) instead of a number, so
this release measured it. Done the obvious way — baseline first, then the change
— DOMContentLoaded went **71.9 ms → 47.3 ms**: adding a twelfth script had
apparently made boot **34% FASTER**, with the two distributions not even
overlapping. A flattering result with a clean separation is exactly when to
distrust it. Alternated before/after/before/after in one window:

| | BEFORE (11) | AFTER (12) | BEFORE (11) | AFTER (12) |
|---|---|---|---|---|
| local | 45.6 ms | 46.7 ms | 44.8 ms | 46.3 ms |
| 200 ms RTT | 867.1 ms | 863.7 ms | 859.2 ms | 861.0 ms |

The whole 24 ms was **the cold first browser launch of the session**. The honest
cost of a twelfth `<script defer>` is **about +1.3 ms of parse/execute and
nothing measurable at 200 ms RTT** — because deferred scripts are discovered in
one HTML parse and fetched in parallel. That also retires v359's 215 ms bound:
it was honest and it was ~165× too loose.

`scripts/measure-boot.js` keeps the method, in two lanes (`local` isolates parse
and execute; `rtt200` uses this project's own measured TTFB), and it reports
`first sample vs median` so a cold run announces itself instead of flattering.
**One un-alternated run measures the machine, not the change.**

### ⚠️ AND THE FINGERPRINT NET'S TWO LANES SHARED ONE TAG NAMESPACE

`matrix --tag X` then `modals --tag X` both wrote `.fpnet/X.json`, so the second
**silently ate the first** and the views evidence was gone. v357 added a guard
refusing to compare a views record with a sheets record — it simply never got the
chance, because the overwrite had already happened. **The check was right and
could not run**, which is this project's most expensive recurring shape.

The lane is part of the filename now (`X.views.json`, `X.sheets.json`), a bare
tag means EVERY lane under it, and a lane captured on only one side is a FAILURE
rather than a smaller report — proved by feeding it a one-lane tag and watching
it refuse with exit 1. `diff uiB uiA` now reports both lanes in one command.

### Proved, not assumed

**16 defects planted, 16 caught**, all three files restored byte-for-byte: each
of contract 39's six refusals plus its dead-primitive and VIEWS arms; DB.prefs
staying allowed (a negative control — the rule is a line, not a ban); both halves
of contract 21; the theme-color literal; a new sheet in ui.js the net does not
know; the same name in two scripts; a reordered script list; and two ESLint rules.

### What did NOT move, and why

`setUiLanguage()` re-renders, so it stayed: applying a language is vocabulary,
deciding to repaint is the router's job. `vaultBar()` reaches the unified search
and the undo ledger. The in-app notification bar closes cleanly as a nine-name
cluster but **exactly one caller opens it, inside one domain** — a surface with
one caller is not shared, and moving it here would mean moving it twice.
`isNativeShell()` has one caller and sits under `exportBackupFile`'s own doc
comment; taking it would have split a comment from the function it documents.

### ⚠️ AND CI CAUGHT WHAT THE LOCAL RUN COULD NOT (v361)

v360 was pushed with every gate green and **CI went red**. The filename was the
smaller half of it. `scripts/test-fingerprint.js` built the record path itself as
`<tag>.json`; the lane change moved it to `<tag>.views.json` — and **locally the
old file was still on disk from an earlier commit**, so all four assertions
passed against a record the run they had just performed did not write. On CI,
with an empty `.fpnet`, it failed honestly.

> **The stale read is the defect; the rename merely exposed it.** That suite could
> have passed with the tool writing NOTHING, and had no way to say so. It deletes
> the record first now — so "the file exists" genuinely means "this run wrote it"
> — and it takes the path from the tool itself (`fingerprint-net.js` exports
> `OUT` and `recordFile` behind a `require.main` guard) rather than spelling it a
> second time, which is what broke it.

Proved three ways: green against an EMPTY `.fpnet` (the CI case); a planted stale
2-cell record at both the old and the new filename **ignored**, the suite still
reading 160 fresh cells; and with the tool mutated to write nothing the assertion
**fires by name** — `the matrix wrote no record at …ci-smoke.views.json`. The
tool was restored byte-for-byte.

> And the wider lesson, which this project has paid for before: **a local `npm
> test` runs against a working directory that CI does not have.** `.fpnet/` holds
> 40-odd records from earlier commits. Any suite that reads an artifact it did not
> just create is reading history, and history passes.

### Next

The floor is down and proved. Body/health and settings next, then **workout
last**: 28 inbound edges and the only lateral debt left, seven sites of which are
one concern — a domain arming the reminder system — that inverts into a `vault:*`
event for free.

## v359 — the split begins: js/food.js, and the two checks it would have silenced

The first domain leaves `js/app.js`. **12,974 → 10,597 lines (644 → 531 KB)**, and
both fingerprint lanes say nothing moved: views **40/40 identical**, sheets
**106/106**, zero differences each.

### Food went first because it was measured to, not chosen

Re-derived on this tree rather than taken from the survey: **28 declarations, 4
runs, 2,377 lines, and ZERO top-level statements inside any run** — which is what
makes a pure cut-and-paste safe. Of the four domains it is the only one with **no
lateral edge in either direction**:

| | inbound | outbound |
|---|---|---|
| **food** | **8 sites, every one shell/router** (renderView ×2, the unified search ×4, bootCatalog, showOnboarding) | 23 names — all shared primitives, router or chrome |
| workout | 28 | owes lateral debt in three directions |

> ⚠️ **AND IT LOADS BEFORE app.js — THE ONE ORDER THAT IS NOT ARBITRARY.**
> `bootCatalog()` calls `setServerFoodCatalog()` inside a bare `catch (_) {}`, and
> `Cloud.configured()` is synchronous — so with food.js AFTER app.js the
> continuation after `await Cloud.pullCatalog()` can drain in the microtask
> checkpoint at the end of app.js's own execution, the ReferenceError is
> swallowed, and the server food catalog silently never merges. Forever, with
> nothing to see. Contract 1 pins the order and fails loudly on it.

The other direction is safe for a measured reason: all three of food.js's
top-level bindings initialise to **literals** (`FOOD_CAT_ORDER`,
`SERVER_FOOD_PRESETS`, `_zxingPromise`), and there is not one top-level statement
in the file. Every name it borrows — `t`, `escapeHtml`, `icon`, `$`, `openModal`,
`DB`, `Cloud`, `FoodAI` — is read at CALL time.

### ⚠️ TWO CHECKS WOULD HAVE GONE SILENT, AND NEITHER WOULD HAVE SAID SO

**Contract 24** read `src['js/app.js'].match(/len \+ line\.length \+ 1 > (\d+)/)`,
and its **only** match in the repository is inside `openRecipeEditor` — food. After
the move: `undefined` → `Number(undefined)` is `NaN` → `if (batch && …)` is falsy
→ **prints ✓ while checking nothing.** It searches the concatenation now AND
asserts it found the cap, so it can never go quiet by losing its file again.

**Contract 26** scanned only `js/app.js` for unguarded module calls. **Ten
`FoodAI.` sites moved.** It loops the view scripts now.

Two more were loud rather than silent, which is the good failure: **contract 1**
refuses an eleventh script tag that is not in the list, and **contract 36** would
have reported all twelve moved openers as "not a top-level sheet any more" — a
true alarm with the wrong diagnosis. It reads both files.

And **ESLint's `vault/no-direct-storage-in-views`** was scoped to `files:
['js/app.js']`, so the `DB.*` law would have stopped covering 2,400 lines of view
code the moment they moved.

### Proved, not assumed

Six defects planted **in js/food.js**, each caught by the check that is supposed
to see it: the batch cap raised past the Worker cap; the cap deleted (contract 24
says **"has gone silent"** by name); an unguarded `FoodAI.` call; a misspelled
identifier (`no-undef`); `localStorage` from view code; a sliced stored timestamp.
**6 of 6**, and `js/food.js` restored byte-for-byte.

### The cost, stated plainly

**One extra request and zero bytes saved.** This is a maintainability change, not
a performance one — and this project measured itself LATENCY-bound in v253
(median TTFB 215 ms against 3 ms of body download), so the honest upper bound is
215 ms of TTFB budget, less in wall-clock because h2 overlaps them. Food **cannot**
be lazy-loaded: `renderView` is synchronous, `food` is a bottom-nav tab, and
`bootCatalog` touches it on every boot.

### What did NOT move, and why

`openUnifiedSearch`, `openSearchDay` and `openRecentChanges` sit inside the food
line span and are **global search and undo** — shell, not food. The convenience
primitives (`convenienceError`, `offerUndo`, `convenienceModal`, `cxHeader`) stay
in app.js because body/health and workout use them too. `renderHome` and
`renderDay` each read eight `DB` namespaces across four domains and belong with
whatever keeps the router — any scheme that files them under a domain is wrong.

`openCoach` moved with the food domain rather than being deleted: it is dead
code, but it is dead **by a recorded owner decision** (v219, with a TO RESTORE
comment beside it and its own SKIP entry in `fp/modals.js`). Reopening that is
the owner's call, not a side effect of a refactor.

### Next

`js/ui.js` (the 22 shared primitives) is second, not first — extracting it first
would put 3,000 call sites across a new boundary before the contract and lint
machinery had been proved on a smaller one. It has been, now. Then body/health
and settings, and **workout last**: it has 28 inbound edges and the only lateral
debt left, seven sites of which are one concern — a domain arming the reminder
system — that inverts into a `vault:*` event for free.

## v358 — the dead-code phase, and the inverse of contract 5

The "clean" half of clean-then-split. **176 lines removed and 0 pixels moved** —
both fingerprint lanes, before and after: views 40/40 identical, sheets 106/106,
zero differences each.

### What was actually dead

| | |
|---|---|
| `VltMotion.count`, `.bar`, `.pulse`, `.numFlip` | exported by `js/motion.js` and called by **nothing** — zero `VltMotion.x` across the ten scripts and four pages |
| `styles.css` §2, §5, §6 + four `@keyframes` | the CSS only those four could apply. `.vlt-bar-fill` was never written by ANY file, so it was unreachable even from `bar()` |
| 15 i18n keys × 2 dictionaries | mostly the leftovers of the meal-bundle sheet whose CSS v337 already removed |
| 5 `DB.*` members, `window.CARDIO_TYPES`, `Cloud.getClient` | no call site anywhere in the shipped client |
| `.btn-accent`, `.vs-noscript`, 4 unread custom properties, 4 dead `admin.html` rules | — |

### ⚠️ THREE WAYS A DEAD-CODE SCAN LIES, ALL THREE MEASURED HERE

1. **A substring test is green by construction.** `no_cardio` survived an earlier
   survey because `ledger_no_cardio` contains its name. A reference is a WHOLE
   QUOTED LITERAL or it is not a reference.
2. **The quote style is not uniform.** My first deletion pass removed 28 of 30
   entries and stopped, because `cx_tools` is the one **double-quoted** entry in
   `js/i18n.js` and the pattern only knew `'`.
3. **The key regex only saw the first key on a line.** `^\s{4}(\w+):` found 883
   names where contract 5 counts 1,079 entries — this dictionary puts two on a
   line in places. The gap was the tell; without it `cardio_sched_empty` would
   have been missed the way `no_cardio` was.

> Each of those is the same shape from a different angle: **a detector whose
> "found a reference" test can be satisfied by something that is not one.** They
> are recorded because the next scan will meet them again.

### Contract 38 — contract 5, inverted

Contract 5 proves every `t()` call has a key. **Nothing proved every key has a
caller**, which is why fifteen outlived their screens. Contract 38 does, and it
was built against all three traps: a whole quoted literal in either quote style,
`data-t="…"` on the pages, and the prefix families rediscovered from the corpus
(`t|tr|F('x' + y)` — `js/foodai.js` uses `tr(`, and a `t(`-only scanner reports
two live keys as dead and blocks a good commit).

Six planted cases: a dead key **fires**; reached by `t()`, double-quoted,
reached by a `tr()` family, and reached only from a page by `data-t` all stay
**silent**; and a key rescued only by a longer key containing it **fires**.
Unreferenced is still allowed when it is a decision — the `KEPT` map takes the
key and the reason, the way `fp/modals.js` names its SKIPs. It ships empty.

### What was NOT removed, and why

- **`DB.cardioTypes.remove` and `DB.foods.remove`** are unreached and stay: each
  is the only delete path for a row the USER created. Removing the only way to
  undo a creation is not dead-code removal.
- **`--green-2`, `--green-ink`, `--chip-h`, `--chip-pad-x`, `--chip-fs`** are
  unread and stay: an empty rung in a designed scale is not the same thing as
  dead weight, and which one they are is the owner's call, not a measurement.
  (`--chip-radius` IS read, at `styles.css:1310`, through the **fallback** form
  `var(--chip-radius, 999px)` — which is why no inverse contract was added for
  custom properties: a regex that requires `var(--x)` would declare it dead.)

### ⚠️ AND ONE THING THE SCAN COULD NOT HAVE SEEN

`DB.mealBundles.add` is dead in the app — and `scripts/test-convenience.js`
called it. The scan was scoped to the shipped client, which is the right scope
for "does the app use it" and the wrong one for "will this break the build". **It
was the suite run that caught it**, which is the system working as designed.

The fix was not to keep the method: `add(data)` was a thin wrapper around
`update(null, data)`, which is what the app calls — so a suite using `add` was
testing a path that could not regress for a user. The suite uses the live one now.

## v357 — the day a write lands on, and the tidy-up the review asked for

The second half of the same adversarial review. v356 took the guards; this takes
the dates, the double-taps, and the structure the owner asked for in his own
words — «الكود مرتب بشكل مخيف كأنّ محترفًا كتبه، عشان الصيانة بعدين».

### ⚠️ THE UTC-DAY BUG CLASS, SIXTH APPEARANCE — IN THE LINT RULE'S BLIND SPOT

v353 shipped `vault/no-utc-calendar-day` for exactly this class. It keys on a
`toISOString()` call — and **six sites had no `toISOString()` in them at all**:
the timestamp was already a stored string and the code did `String(rec.at)
.slice(0, 10)`, which reads its **UTC** day. For every UTC+ user before 03:00
that is yesterday.

The rule learned the second shape — a `.slice(0, 10)` on anything named `at`,
`*_at`, `*At`, `created*`, `updated*`, `replaced*`, `*seen*` — and it was widened
**before** the sites were fixed, so it could be shown naming them: three errors
on the unfixed tree, exactly the three in `js/*.js`. The other three live in
`admin.html`, which ESLint does not read — so they get **contract 37**, which
scans the four pages for the same shapes.

> ⚠️ **AND CONTRACT 37 FLAGGED ITS OWN COMMENT ON ITS FIRST RUN** — the comment
> above `dayOf()` quotes the pattern it warns about. That is the v333 trap (a name
> that appears only inside a REMOVAL comment reads as live), arriving from the
> other direction. It strips whole-line comments now, the way contract 26 already
> does, and only when the slashes OPEN the line so a `https://` URL is never cut.

`dayOfTimestamp(ts)` in storage.js and `dayOf(ts)` in admin.html are the local
answer. Seven planted cases: the defect fires in both files, and the three
correct forms — `dayOfTimestamp(x)`, an ordinary `list.slice(0, 10)`, a comment
about the pattern — all stay silent.

### Two writes landed on the day the SCREEN was drawn, not the day they happened

- **Water on the Food dashboard.** `renderFood` resolves `const date = todayISO()`
  and the tap 60 lines below wrote `DB.water.add(date, …)`. The comment two lines
  above the repaint already says «todayISO() HERE, not the render-time `date`» —
  applied to the repaint, never to the write.
- **Every supplement tick.** Same shape, and here the app already had the better
  answer: Home's cardio row **repaints when the day has moved** rather than
  writing the wrong one. Supplements now does the same (`dayMoved()`), which is
  stronger than swapping in `todayISO()` — the row would otherwise paint "taken"
  consistently with a day the user is no longer in.

Both are the phone-left-open-past-midnight case, which `DATE_DERIVED_VIEWS` only
repairs on a `visibilitychange` that never comes.

### Three more from the same pass

- **The food picker's two "add" buttons had no repeat-tap guard.** The verifier
  refuted the original P1 («rapid taps duplicate the record in five sheets») and
  was right — every sheet save is synchronous and ends in `closeModal()`, and
  `.is-out` carries `pointer-events: none`. But these two sheets **stay open by
  design**, and their sibling meal button already disables for 800 ms. They do now.
- **A barcode network failure said «this barcode is not in the database».** A DNS
  failure, an offline phone, a CSP refusal and a genuinely unknown barcode were
  one message. `auth_err_network` already exists in both dictionaries.
- **`exportJSON()` lost EVERY photo when one was unreadable.** One `try` around
  the whole re-attach loop; one bad side-store key aborted it and the backup was
  handed over incomplete under a success toast. One try per photo now, and it
  says how many it could not read.

### ⚠️ `scripts/build-notif-icons.js` HAD BEEN BROKEN FOR TWENTY-TWO RELEASES

It reads `ICONS` out of a file by `indexOf('const ICONS')`. v334 moved `ICONS` to
`js/catalog.js` — and the substring still matched, because `js/app.js` contains
`const ICONS_FOR` (a local inside `renderNotifications`). It brace-walked an
unrelated block, reported all six glyphs missing and exited 1. **No npm script, no
contract and no CI runs it, which is why nobody noticed.** It reads
`js/catalog.js` now, matches `const ICONS = `, and throws by name rather than
guessing. Verified by running it: six PNGs, byte-identical to the committed ones.

> This is the survey's own thesis, already realised in the repo: it is precisely
> what a hard-coded file path does to a tool when the code moves underneath it,
> and it is the argument for the split's change-list being complete.

### The structure pass

| | |
|---|---|
| `cellProblems()` **crashed the whole run** with a `TypeError` on the `{error}` cell `pageCapture` returns for a missing root | returns and names the cell — proved by pointing a sheet at an overlay that never mounts: `✗ modal/ar/dark/375/notif-perm: no root for …`, no TypeError |
| `diff` accepted a views record and a sheets record as comparable | `lane` and `contexts` are in the record and in the comparability list |
| the ten-file list and the top-level regex were spelled **twice** (check-contracts + eslint), each under a comment saying a second spelling would drift | `scripts/shipped.js`, required by both |
| `scripts/fp/views.js` promised `ctx` "resolved at capture time from the seeded fixture" — **nothing read it** | the six detail views are named as fallback captures, with what each shows; the seeded VIEWS lane is stage 4 |
| `DB.loadFailed`'s comment sat **54 lines** above its declaration, glued to the top of the adopt block | back beside its code |
| `guardForeignBlob`'s "returns true so the caller can re-read" — no caller does | the comment says so |
| the net's header and usage line never learned the `modals` lane or `--contexts` existed; the focus comment cited timers the grep it prescribes does not yield | corrected against the code beside them |

> ⚠️ **THE `ctx` ONE IS THE ONE THAT MATTERED.** Six of twenty views were being
> captured in their NOT-FOUND state — `exercise-detail` is four elements against
> home's 121 — and certified identical on every refactor step. `views.js`'s own
> header names that outcome: «the net is green then becomes true and meaningless».
> The file is honest about it now instead of promising otherwise.

### Measured

Both lanes, twice each, on the finished tree: views **40/40 identical, 4,099
elements**; sheets **106/106 identical, 8,842 elements**; 0 differences. Against
the pre-v356 baselines the same, so nothing in v356 or v357 moved a pixel. 37
contracts, lint, and eleven suites pass.

> The review that produced v356 and v357 ran as eight agents over four lenses;
> three verifiers were cut short by a model usage limit, so **the correctness,
> structure and test-quality lenses are reviewed but not adversarially verified**.
> Every finding acted on above was re-derived here against the files before it was
> touched. The unverified remainder is listed in the next section.

### Still open from the same review

The `scripts/fp/server.js` stub surface is three pasted 1,100-character lines and
has already drifted (all three stub `pushOnce`, which is internal and not on
`window.Cloud`); the two lanes repeat the same 25-line per-cell tail and
`pageCapture` belongs in `scripts/fp/`; contract 36 hand-lists the five dialogs a
second time and never checks `host` against the view list; four auth/gate dialogs
are in neither the net nor its SKIP map. Then the dead-code phase (~9.5 KB, 15
i18n keys, four `VltMotion` helpers nothing calls) and the split, whose first file
is measured to be `js/food.js`.

## v356 — the review of the review: two guards that failed open, one of them mine

> v356 and v357 were written as two bodies of work and SHIP IN ONE PUSH — the
> markers passed through v356 and rest at v357, so no device ever loads a build
> labelled v356. They are kept apart here because they answer different halves of
> the same review: this one the guards, the next one the dates and the structure.

An adversarial pass over everything shipped since v350 (four lenses, every finding
re-derived by a skeptic) plus the six-lens survey that preceded it. The headline is
the shape this project keeps naming: **a guard that fails open and passes review.**
Three of them, and the third was written eight releases ago by me.

### ⚠️ THE EMPTY-BLOB BACKUP GUARD FAILED OPEN

`pushOnce` refuses to overwrite a cloud row that holds real data with a local
blob that holds none — the guard against «Reset all data» destroying the only
backup. It read the row with `try { remote = await pull(); } catch (_) { remote =
undefined; }` and then tested `if (remote && …)`. **A read that threw passed the
guard.** Measured by the verifier on the real `cloud.js`: with the read answering
500, the UPDATE went out carrying `sessions=0` over a row holding `sessions=20`.
Reachable by ordinary means — Reset-all, then one flaky read inside the 1.2 s
debounce. Migration 20 keeps ten prior versions server-side, so the owner could
recover it in SQL; the user could not.

It refuses now: a read that fails, or no client/session, returns `'error'` — the
documented outcome `runPush()` already turns into a retry — and no write is
offered. The dirty flag stays; the next foreground tries again.

> The cloud suite's first case had to change with it, and the reason is worth a
> line: its fixture was data-less, so after the fix the guard's own read failed
> BEFORE the CAS the case exists to test, and «failed CAS never overwrites» would
> have gone green without ever attempting the CAS. The fixture logs a session
> first now, and the case asserts the UPDATE was actually attempted.

### ⚠️ `guardForeignBlob` (v351) DISCARDED THE RESCUE'S OWN FAILURE

`snapshotRaw` returns `false` when it cannot write (quota, private mode) and
records `RECOVERY_FAILED_KEY`. The v351 guard discarded both and swept the device
anyway — the comment said «the blob is KEPT», the code could destroy it. On a
full phone, the previous account's data was deleted by the code that existed to
preserve it.

**No rescue, no sweep.** The snapshot's boolean is the gate; on `false` the device
is left exactly as it was, `localHasData()` stays true, the caller takes the
conflict path it always took (which asks rather than acts), and the failure is
reported. The write-back after the sweep is covered too: it cannot fail for quota
(the sweep freed strictly more than it rewrites) but if it fails at all the blob
goes back where it was. `test-multi-window.js` reproduces the quota case: every
`setItem` throwing, the previous account's blob untouched, `lastUid` unchanged.

### ⚠️ ONE HEALTH METRIC REACHED HOME'S innerHTML UNESCAPED

`js/health.js` coerces eight of its nine metrics through `fmt()`/`round()`;
`exercise.minutes` was interpolated raw into the card, and the card into Home's
`innerHTML`. `health` was in neither validator's list, so a poisoned backup
imported cleanly, and the CSP carries `'unsafe-inline'` on purpose — executed in
a vm over the shipped file with the REAL `fmtNum`: `<img src=x onerror=…>` came
out of `homeSectionHtml()` verbatim. Coerced like its siblings, escaped as well
(the rule, not just the fix), and `health` is validated as an object when present.

> A harness that stubs `fmtNum` as `String(n)` produces a FALSE second finding
> (`heartRate.latest` appears to be a sink). The verifier hit exactly that and
> corrected it; `scripts/test-untrusted-render.js` uses the real formatter.

### `exerciseImageUrl` had no character guard — and escaping could not have helped

The slug lands inside `style="background-image:url('…')"` at three sites. **The
HTML parser decodes `&#39;` back to a quote BEFORE the CSS parser reads the
attribute**, so `escapeHtml()` is no defence there — measured in real Chromium:
`a'); position:fixed; inset:0; …` injected a full-screen overlay. A slug is an
identifier and is now validated as one (`/^[A-Za-z0-9_.-]+$/`); all 73 seed slugs
were checked against the pattern before it shipped, so it cannot blank a real
photo. Ten payloads refused in the new suite.

### `restoreRecovery()` said «restored» after a failed upload

Its own header promised «true only if BOTH the local restore and the upload
succeeded»; it returned `true` unconditionally. It returns `{restored, uploaded}`
now and the toast says which half happened (`sync_restored_local`, both
dictionaries): a restore that stays on one device is half a rescue.

### Proved, in this order

Every new assertion was run against the UNFIXED tree first and went red: the
poisoned metric reached innerHTML, the guard offered no refusal, the sweep ran.
Then the fix, then green. `scripts/test-untrusted-render.js` is the eleventh
suite.

### The fingerprint net, stage 3 — the sheets, and a settle that was still racing

`node scripts/fingerprint-net.js modals --tag X` opens **every `open*()` sheet and
the five dialogs** — 53 entries in `scripts/fp/modals.js` over a seeded fixture
(`scripts/fp/fixture.js`, one of everything through the real `DB.*` API) — captures
them at their root, and asserts each one CLOSES (a corpse in `#modal-root` is a
defect the v341 review found live). Two contexts by default (ar/dark/375 +
en/light/412, ~1.5 min), all eight on request. **Contract 36** compares the list
against the `open*` declarations in `app.js`: a new sheet joins the net, is named
in `SKIP` with a reason, or the commit fails — the six own-overlay sheets and the
camera/microphone/dormant ones are listed with theirs.

| planted, both sheet-only | the views matrix | the sheets lane |
|---|---|---|
| `.rec-sum-t` at full ink + `.modal-title` at weight 400 | 5 differences | **157 differences, 18/106 identical, each named by sheet** |

> ⚠️ **THREE NOISE SOURCES THE VIEWS LANE HAD NEVER SHOWN.** Sheets focus their
> first field from a `setTimeout` (30/60/150 ms), own-overlay sheets reach rest by
> adding `.open` inside a rAF, and `syncDetailTopTitle` toggles a class whose
> opacity then TRANSITIONS — a predicate evaluated before the app's own frame saw
> no animation, and a capture after it read the transition mid-flight
> (`.detail-top-title` flipped in 4 of 40 cells of an unchanged tree). `settle()`
> now runs the app's rAF FIRST, then a predicate in which a PENDING animation
> counts as in flight, then waits for focus to hold still. Measured after: views
> **40/40**, sheets **106/106**, 0 differences each, twice.

Also caught on the way: the harness stubs lacked 36 `Cloud` members the app
reaches (`ensureSdk` first), so eight sheets threw and read as "empty"; the stub
surface is derived from the scripts now. And the fixture had no calorie goal, so
`renderFood` kept opening the calculator over whatever the lane had opened —
eleven sheets "did not close" for that reason alone.

**Still outside the net:** the motion lane (everything runs under reduced motion),
the seeded-data VIEWS (the matrix is the empty state; only the sheets see the
fixture), camera and microphone.

### Still open from the same review, next

The date-write pair (water on the Food dashboard and every supplement tick write
to the RENDER-time day; six display sites slice a UTC timestamp); the food
picker's two unguarded add buttons; `scripts/build-notif-icons.js`, already broken
by the catalog split exactly the way the food split would break it; the dead-code
phase (~9.5 KB, 15 i18n keys, four motion helpers nothing calls); and the split
itself, whose first file is now measured to be `js/food.js` — the only domain with
zero lateral edges in either direction.

## v355 — the net sees all eight cells now, and one of them runs on every push

Stage 1 of the fingerprint net recorded ONE cell of eight — ar/dark/375 — so a
refactor step that broke the light theme, the English layout or a wider phone
would have been certified identical. That is not a theoretical gap; it was
measured before this shipped, and it is the reason the `js/app.js` split could
not start yet.

### `matrix` — stage 2

`node scripts/fingerprint-net.js matrix --tag X` records **8 contexts × 20 views**
— ar/en × dark/light × 375/412 — in one browser, as one record, with **every
property band on** (41 properties, where stage 1 kept 13 so a human could read
the first baseline). `diff` treats the whole thing as one capture and refuses to
compare records taken with different property sets.

| | |
|---|---|
| one matrix | **49 seconds** — 160 cells, 16,396 elements, 41 properties each |
| two matrices, no change | **160/160 cells identical, 0 differences** |
| slowest synchronous render, anywhere | `exercises` at **34ms** |

### The proof that stage 2 was needed, not merely nice

Two defects planted at once — mute text painted at full ink **only in the light
theme** (the v314 shape), and the page title at weight 400 **only in English**:

| | verdict |
|---|---|
| stage 1, ar/dark/375 | **20/20 cells identical, 0 differences — certified, blind** |
| stage 2, the matrix | **98/160 identical, 108 differences — caught**, and each group names its cell: `en/dark/375/calendar` for the weight, `ar/light/375/settings` for the colour |

Both files restored byte-for-byte afterwards.

### The hang lane

The owner's condition on the whole refactor is «لا يعلّق التطبيق». `page.evaluate`
has **no default timeout**, so a render that never returned would have left the
run looking "in progress" rather than failed. Every render is now raced against
a hard ceiling on the Node side: past **8 s** the capture aborts naming the view
— **THE APP HUNG** — because a hung page's main thread cannot be recovered; past
**1.5 s** the render is a PROBLEM (a visible freeze on a phone) and the run fails.
The three slowest renders are printed on every capture so the number is seen
before it is a problem.

> ⚠️ **A NOISE SOURCE STAGE 1 HAD "CLOSED" WAS STILL OPEN, and only eight contexts
> showed it.** The `loaded machine-photo` flip — recorded above as noise source 1
> — reappeared in 5 of 160 cells. `img.complete` is true BEFORE the load event has
> dispatched, and the app's capture-phase `load` listener is what adds the class,
> so the settle predicate was waiting on the browser's flag and not on the state
> the app writes. It now requires a loaded image to CARRY `loaded` (a broken one,
> `naturalWidth` 0 because the fence blocked it, never will). A state, not an
> event. 160/160 identical afterwards.

### `scripts/test-fingerprint.js` — the CI smoke lane the header promised

The net's own header named this file for two releases and it did not exist —
stale prose, which this project treats as a defect. It runs the full matrix on
every push and asserts the four free failure signals plus the hang lane across
all 160 cells: no page error, no empty view, no raw i18n key, no empty `<svg>`,
no slow or hung render, and 0 requests escaped the fence. **It does not diff
against a committed baseline**: fonts are blocked by the fence, so the app under
test renders in `system-ui`, which differs by machine — a byte baseline would
fail everywhere but where it was recorded. The invariants hold everywhere; the
diff stays a local tool. Ten suites now; under `--strict` a missing browser is a
failure, so the lane cannot silently stop running.

**Still outside the net, stated so it is not trusted beyond its reach:** modals
and sheets, the motion lane (everything is captured under reduced motion), and
the seeded-data scenarios — the matrix is the empty state. Each is stage 3–5 and
each is built when a refactor step needs it.

## v354 — the backup that went to the clipboard now asks first

Item 6 of the security plan. Inside the APK, `exportBackupFile()` has two routes
off the phone: the system share sheet when the WebView offers one, else **the
clipboard** — added in v291 because an `<a download>` is inert in a Capacitor
WebView and the export button had been "a button that visibly did nothing at the
exact moment a copy off the phone mattered most". That fallback copied the whole
backup silently, under a success toast.

**The clipboard is not private, and the user is told so before the copy.** On
Android the foreground app and the KEYBOARD can read it, and a keyboard's own
clipboard history keeps a copy for as long as it likes. The copy now happens only
after `confirmDialog` names who can read it and what to do afterwards («ألصقها
فورًا في مكانٍ آمن، ثم انسخ شيئًا آخر»), and the success toast ends the same way.

> ⚠️ **DELIBERATELY NO TIMED AUTO-CLEAR.** It was the obvious addition and it is
> wrong twice over: a wipe of our own write would not reach the keyboard's history,
> which is the copy that actually persists — and it WOULD destroy whatever the
> user copied next. A mitigation that does not mitigate and costs the user data
> is the shape this project deletes, not ships.

It stays the last resort rather than being refused: on a build with no share
sheet it is the only route out at the moment (storage full, corrupt store) one
matters most, and refusing it would be the v291 dead button again. The real fix —
a native share/filesystem plugin — is a NEW APK and the owner's call.

Measured in a fenced browser with the native shell faked and no share sheet: the
dialog appears, **0 copies before OK, 1 copy of 23,458 bytes after it, 0 on
cancel**, the OK button on the primary (not danger) style, nothing left the
machine. Three keys in both dictionaries (en/ar 1078).

## v353 — the linter, and the first thing it found was a rule nobody could see

The agreed refactor is "clean first, then split by domain", under the owner's
condition that nothing changes. The clean half starts with a tool, because this
project has NO BUILD STEP: nothing type-checks, nothing compiles, and a misspelled
identifier in a vanilla-JS file is a ReferenceError that reaches a phone.

**ESLint 9, as a dev tool that never ships** — exactly the decision already made
for Playwright: `npm i --no-save`, never in `package.json`, never in a lockfile,
never in the bundle a user downloads. `scripts/lint.js` reports a loud SKIP when
it is absent locally and a FAILURE under `--strict`, which CI passes — because a
linter that is not running looks exactly like a linter that found nothing, and
that is the shape this project has paid for three times.

### Five rules, each one a defect that actually shipped

`eslint.config.js` encodes the project's own laws, not a style guide:

| rule | the defect it exists for |
|---|---|
| `no-bare-handler-with-params` | v348 — `addEventListener('click', showChangePassword)` handed the Event to `recovery`; change-password dead on both paths |
| `no-utc-calendar-day` | `toISOString().slice(0,10)` — the bug class this codebase has hit **five** times |
| `no-date-string-parse` | `new Date('2026-08-04')` parses as UTC — the previous day for every UTC+ user |
| `no-direct-storage-in-views` | CLAUDE.md's non-negotiable: view code goes through `DB.*` |
| `no-active-view-query` | v324 — a render that asked for `.view.active` while rendering a different view |

Plus `no-undef` with the cross-file global surface **derived from the ten files at
lint time**, never hand-listed — a hand-written list would be a second spelling of
the source and would drift on the first addition.

> ⚠️ **THE FIRST RUN REFINED TWO OF THEM, and that is recorded on the rules.** The
> bare-handler rule flagged seven handlers whose first parameter IS the event
> (`end(e)`, `release(e)`, `down(e)`) — the ordinary, correct case. The defect is
> a first parameter that is NOT the event, which the Event then satisfies as
> truthy. And the active-view rule needed an allow-list of shell functions BY NAME
> (`navigate`, `bindVaultAction`, `syncDetailTopTitle`…), each read and confirmed
> to run outside any render. A new `.view.active` anywhere else is an error until
> it is read and added — that is the rule working, not an exception to it.

### What the first run found

- **`enter_name` was declared TWICE in both dictionaries.** Identical strings, so
  no user saw a wrong word — but in an object literal the last key silently wins,
  so the first line was dead and an edit to it would have changed nothing.
  Contract 5 proves a key EXISTS in both dictionaries and cannot see a duplicate.
- **`js/foodai.js` carried a 13-line copy of the Worker's system prompt** that
  nothing referenced — since v291 the Worker owns the prompt and ignores any
  client copy. A second spelling that could only drift.
- Two dead locals in `app.js`, four in the tooling, one dead `require`.

### Two contracts a per-file linter cannot express

**34 — no top-level name declared in two shipped scripts.** The ten files are
classic scripts sharing one global lexical scope; a `const` declared in two of
them is a SyntaxError that stops the SECOND file from executing at all — a blank
app, with the error in a console nobody on a phone will open. 339 names checked.

**35 — every `var(--x)` names a defined custom property.** A CSS variable that
does not exist FAILS SILENTLY: the declaration is dropped and the element
inherits. v314 shipped `--text-muted` for `--text-mute` and four sheets lost
their hierarchy. **This contract caught one on its first run:** `.rot-section-title`
read `var(--fs-eyebrow, 11px)` — a token that has never existed anywhere, so the
rule had been rendering on its fallback alone. It is `var(--fs-caption)` now, the
real 11px token, and the fingerprint net confirms the computed value did not move.

### Proved able to fail, then proved inert

Eleven mutations planted into the shipped files — each rule's exact defect, two
negative controls that must NOT fire, a misspelled identifier, a duplicate key,
`DB` declared in a second file, and `--fs-eyebrow` restored: **11 of 11 caught**,
all four files restored byte-for-byte. Fingerprint net v351 → v353: **19/20 cells
identical, 2,053 elements, the only three differences the build label.**

> ⚠️ **ONE `--no-save` INSTALL FOR EVERYTHING OUTSIDE THE MANIFEST.** An --no-save
> install PRUNES every package the manifest does not list — so a second one for
> eslint silently removed playwright, and the two browser suites read as "needs an
> external runtime". And an unpinned install resolved ESLint **10**, which no
> longer carries `globals` transitively; the config had leaned on a dependency
> nobody had declared. Both are fixed at the source: `npm i --no-save playwright
> eslint@9 globals`, one command, in CI and in the runbook. A tool that moves on
> someone else's schedule is not a control — the same reason Node is pinned.

**35 contracts + lint + 9 suites.** No shipped behaviour changes beyond the dead
code removed and the one token corrected; `package.json` gains three script lines
and no dependency.

## v352 — nobody could say which libraries were running. Now a contract does.

The security plan named this and it is the cheapest real gap in the app: two
third-party bundles execute with full privileges in this origin, with access to
the `localStorage` the session token lives in — and **nothing in this repo
recorded which version either one was.** No filename version, no `package.json`
entry, no note in the commit that added them.

> ⚠️ **So "is the library in my app clean?" was not "probably yes" — it was
> UNANSWERABLE.** You cannot check a bundle against an advisory list without
> knowing what it is.

Both were identified the only way that proves anything: **download the published
artifact and compare SHA-256.** Not by reading a version string out of the
bundle — the bundle is the thing under suspicion.

| | `js/vendor/supabase.js` | `js/vendor/zxing.min.js` |
|---|---|---|
| package | `@supabase/supabase-js` | `@zxing/library` |
| version | **2.108.2** | **0.21.3** |
| artifact | `dist/umd/supabase.js` | `umd/index.min.js` |
| bytes | 204,619 | 336,008 |
| upstream match | **byte-identical** | **byte-identical** |

`@zxing/library` carries no version marker anywhere in its bundle, so it was
found by **hashing 22 candidate artifacts across 11 published versions until one
matched**. Byte-identical means something worth stating plainly: neither vendored
copy carries a local edit, so nothing was quietly patched into them on the way in.

`npm audit` against exactly those two pinned versions: **0 critical · 0 high ·
0 moderate · 0 low.** Both are behind the current release (2.116.0 / 0.23.0).
Neither gap is a security one today — and **being behind is only safe while
someone is checking**, which is why the re-check is now a row in
`docs/AUTOMATION.md` under "what does not update itself", beside the APK build.

### Contract 33, and it was made to fail before it was trusted

`js/vendor/SOURCES.md` records package, version, artifact, source URL and hash.
Contract 33 recomputes each hash **from the bytes on disk** — the same shape as
contract 32 for the APK — and also refuses a new file in `js/vendor/` with no
block written for it, so a third library cannot arrive unrecorded.

| planted | |
|---|---|
| five bytes appended to `zxing.min.js` | **caught** — named the file, the recorded hash and the real one |
| a new unrecorded `js/vendor/newthing.js` | **caught** — "ships to every device and SOURCES.md does not say what it is" |
| both reverted | green, and the file byte-identical |

> **A hash that does not match its file is worse than no hash**, because it tells
> the reader a tampered file is genuine. That is why this is a contract and not a
> note — the same reasoning v349 recorded for the published APK fingerprint.

**33 contracts now.** This release changes no shipped behaviour: `SOURCES.md` is
documentation and the contract is a dev-time check. Nothing was added to the
bundle the user downloads — the "no dependencies, no build step" law is untouched,
and it is still most of why this app has no supply-chain surface to begin with.

## v351 — the last two P1s: two windows of one app, and two accounts on one phone

The 22-axis audit left exactly two confirmed P1s in code. Both are closed here,
both had their own repro steps corrected on the way, and both are now under a
suite that has been proved able to fail.

### ⚠️ TWO WINDOWS OF THIS APP SILENTLY DESTROYED EACH OTHER'S DATA

`changeSlice` refuses to write over bytes it did not write. **`writeStore` — a
plain `save()` — has no such guard**, so tab A's next ordinary save rewrote the
whole blob from a STATE that had never seen tab B's work. `Cloud.onLocalChange`
then flagged that loss for upload, and the conditional UPDATE was **accepted** —
so the session was absent from the only backup too.

Measured in two real Chromium tabs of one context, fenced:

| | before | now |
|---|---|---|
| B logs a session, then A saves a pref | **B's session is gone** | B's session survives, A's pref lands |
| a refused transaction | `DB.saveState()` still read `{ok:true}` | `{ok:false, code:'STALE'}` |
| what the save centre said | «التخزين غير متاح» — a storage failure | «نافذةٌ أخرى من التطبيق غيّرت هذه البيانات» |
| A's undo stack after B's write | kept, against a state that no longer exists | cleared |

Exposure is narrower than it looks and is stated rather than guessed: **the APK
is a Capacitor WebView with its own storage partition, so APK-beside-Chrome is
NOT this.** What is exposed is two browser tabs, a Chrome-installed PWA beside a
Chrome tab, and the password-reset link opening a second tab.

> ⚠️ **`DB.adoptForeignWrite()` IS DELIBERATELY NOT `reloadState()`, AND THE TWO
> DIFFERENCES ARE BOTH LOAD-BEARING.** `reloadState()` is for a DELIBERATE
> whole-blob replacement — a cloud pull, a restore, a reset. It clears
> `STATE_LOAD_FAILED` unconditionally, and READ-ONLY may only be lifted by a
> deliberate act; and it ends in `imgPrune()`, which deletes every `vault_img_*`
> key absent from the newly loaded STATE — **and photos are device-local**, so
> adopting a sibling's write would have taken this window's photos with it.

The listener is installed in `js/storage.js`, beside the state it refreshes,
because storage.js is the single owner of `STATE`. It refuses anything it cannot
trust: a blob that will not parse (a half-written or quota-truncated write), one
that fails `DB._validateBlob`, a removal of the key (another window logging out —
treating that as a blob would wipe this one), and any key that is not the store.

**The repaint is the other half, and it has one rule.** `app.js` listens for
`vault:store-adopted` and re-renders — but **never over an open sheet and never
inside the guided run**, where a re-render destroys half-typed set fields.
Answering a silent data loss with a smaller one is not a fix. Measured with the
search sheet open and text half-typed in it: **1 adoption, 0 view repaints, the
sheet still open, the typed text intact** — and the data adopted all the same.

### ⚠️ A SHARED PHONE SHOWED THE NEXT ACCOUNT THE PREVIOUS USER'S DATA

Every sync path asked "does the device have data?" and **none asked "whose?"**.
`localHasData()` is anonymous, and `getLastUid()` was never compared with the new
session's uid on either path. So alice's blob was offered to bob as a conflict
whose «keep this device» **upserts alice's sessions into bob's cloud row** — and
the other branch snapshots it into the single rescue slot stamped *bob*, so bob
was then OFFERED a Restore of it.

> ⚠️ **REPRO CORRECTION, recorded because the obvious story is wrong.** "Go
> offline and tap Logout" does NOT produce this state: offline with a valid token
> makes `signOut()` fail with `AuthRetryableFetchError` and the user stays signed
> in. The real triggers are **(a) ONLINE, where `signOut()` SUCCEEDS and it is the
> PUSH that failed** — another device advanced the row, a 5xx, a banned account —
> which is exactly the case where app.js deliberately skips `clearLocalUserData()`
> to preserve the unpushed blob; and **(b) offline with an already-expired access
> token.**

`guardForeignBlob(uid)` runs at the top of BOTH `resolveOnLoginCore` and
`bootSyncCoreUnguarded` — they reach the same `pushed()` branch — and before the
boot path's own fast-path `localHasData()`. The blob is **kept, not discarded**:
snapshotted under the OLD owner's uid, so it stays recoverable by the person it
belongs to and is refused to everyone else by the uid stamp `recoveryInfo()` and
`restoreRecovery()` already check.

**`clearLocalUserData()` is reused rather than re-spelled.** This IS the state it
describes — the device no longer belongs to the account whose residue is on it —
and its prefix sweep already covers the photo side store, the reminder log, the
AI cache and the pre-paint mirror, each of which is the same disclosure by another
route («user B on a shared phone used to read user A's log» is a bill this project
has already paid). A second copy of that key list is how the last one drifted. The
rescue is read back and written again after the sweep, because that sweep removes
it too.

> **The honest limit:** `snapshotRaw` re-attaches an un-backed-up photo only for a
> **custom** exercise, so a photo on a seed exercise with no bucket copy is not in
> the rescue. That is pre-existing — every rescue this app takes has the same
> shape — and `imgPrune()` would have deleted those keys at the next boot anyway.
> It is named here so nobody reads "the blob is kept" as "everything is kept".

### A ninth suite, and it was made to fail before it was trusted

`scripts/test-multi-window.js` runs the real `storage.js` and `cloud.js` in an
isolated vm. Both defects are invisible to a single-document test, which is every
other suite in this project. **Ten mutations were written back into the shipped
files — both defects restored verbatim, plus eight plausible neighbours — and
the suite was run against each: 10 of 10 caught**, with all three files restored
byte-for-byte afterwards. A suite that survives its own bug being reintroduced is
decoration.

> ⚠️ **AND THE ELEVENTH MUTATION FOUND A HOLE IN THE HARNESS ITSELF.** "Adoption
> prunes the photo side store" was NOT caught — because `imgPrune()` sweeps with
> `Object.keys(localStorage)`, and the harness's fake storage was a plain object,
> which yields its METHOD names. **So every prefix sweep in every suite in this
> project had been a silent no-op** — `imgPrune()` and `clearLocalUserData()`
> both. A real `Storage` is an exotic object; the fake is a Proxy now, and with it
> the mutation is caught and "the previous account's photos and reminder log are
> off the device" is a measured fact rather than an inference.

The harness also keeps the PAYLOAD offered to the wire, not just the verb, so
"alice's data never reached bob's row" is checked against the bytes.

### The fingerprint net, again

Both fixes are invisible to every ordinary render: **19/20 cells identical, 2,053
elements, and the only three differences are the build label in the footer**
(`VAULT · v349` → `VAULT · v350`, the marker the v350 capture was taken before).

### Still open

No P1 remains in code. The owner-only list is unchanged and still headed by
`backend/pending/29_ai-usage-fk-repair-v25.sql`; the 43 P2/P3 findings from the
22-axis audit and the clean-then-split refactor of `js/app.js` are next.

## v350 — the 22-axis audit: the rescue that rescued nothing, and the tool that printed a dangerous command

The owner supplied his own audit framework — 22 axes, 10 executable stress
scenarios, and a rules section written specifically against **fake auditing**: no
finding without evidence, confidence separated from severity, every axis
classified explicitly including «NOT TESTED», and a standing ban on writing
"tested" when you only read the code.

Run as written: **22 agents · 1,563 tool calls · 103 findings raised · 47
confirmed after editing · 9 refuted · every P0/P1 and every CONFIRMED claim
adversarially re-checked with REFUTED as the default verdict.**

**Two axes came back clean, and they are the two worth naming first.** Axis 08
(permissions and user isolation) is the strongest positive result in the whole
audit: RLS on all 14 tables, 49 policies all keyed on `auth.uid()`,
`anon`/`authenticated` both `rolbypassrls = false`, storage pinned to
`foldername(name)[1] = auth.uid()`, and all 14 `admin_*` definer RPCs re-checking
`is_admin()` behind `SET search_path TO ''`. **Three identities were simulated —
one synthetic and two real non-admin accounts — and each saw exactly its own row
and zero foreign rows.** Axis 12 (performance) likewise found no defect in the
tested scope. The stated limit is honest: WRITE isolation was proved by reading
the `WITH CHECK` expressions and the grant map, never by executing a cross-tenant
write, because the session was read-only.

### ⚠️ THE ONE RESCUE OFFERED IN READ-ONLY MODE EXPORTED NONE OF THE USER'S DATA

When the stored blob cannot be parsed, `loadState()` quarantines a copy at
`VAULT_KEYS.corrupt` and runs the app on `defaultState()` **in memory**, refusing
every write. The dialog the user then sees offers exactly one action: export a
backup. That button called `DB.exportJSON()`, which serialises `STATE` — and
`STATE` is the default.

Measured in the running app, on a real store truncated to 80%:

| | the old path | now |
|---|---|---|
| bytes | **23,167** | **14,893** |
| parseable | yes | no — it is the raw original |
| **`hasUserData()`** | **false** | — |
| contents | 73 freshly-id'd seed exercises, **0 sessions, 0 foods** | byte-identical to the quarantined copy |
| file name | `vault-backup-…` | `vault-corrupt-…` |
| toast | «تصدير البيانات» — **success** | says it is the unreadable ORIGINAL and **not** a restorable backup |
| nothing quarantined | exports the empty default, reports success | **refuses** |

`grep -n corrupt js/app.js` returned **zero hits**: the quarantined copy was
never named to the user anywhere, and logout deletes it.

> **This is the shape this project has paid for before: a rescue that runs,
> reports success, and does nothing.** It is the same family as `reportError`
> posting into a table that did not exist, and as the feedback cap that could
> never be true.

Three details are load-bearing. The bytes are read through **`DB.corruptRaw()`**,
never a `localStorage` literal in app.js — contract 8 refuses an unregistered key
spelling. The file is **never called a backup**: it is by definition unparseable,
so `importJSON()` would refuse it, and labelling it as restorable would be a
second lie on top of the first. And with nothing quarantined the export
**refuses**, because a file whose `hasUserData()` is false is worse than no file.

### ⚠️ THE PRE-COMMIT HOOK PRINTED THE ONE STAGING COMMAND CLAUDE.md FORBIDS BY NAME

`scripts/check-release.js:61` printed `Fix: npm run release && git add -A` every
time it refused a commit — the most common refusal in this project —
and `docs/AUTOMATION.md` repeated it three times as the release runbook. Against
CLAUDE.md's own «Stage explicitly, never `git add -A`», which names the owner's
private working files.

Measured in the tree at that moment: **493,863 bytes** of the owner's own
untracked working documents, sitting exactly where that printed advice would
sweep them — into a **public** repository, irrevocably.

`git add -u` stages tracked modifications only and **cannot** pick up an untracked
file. The advice is safe by construction now, rather than by the reader
remembering a rule written in a different file. Whether any past commit actually
swept one was not reconstructed from history: this is a latent trigger, not a
realised loss.

### The fingerprint net earned its keep on its first real use

Both fixes change behaviour only in READ-ONLY mode and in a printed hook message
— neither of which appears in a normal render. Capturing against the v349
baseline: **20/20 cells identical, 2,053 elements, 0 differences.** That is the
net's actual job: not to find the bug, but to prove the fix did not leak into
anything else.

### Nine claims the verifier REFUTED, kept because a refutation is worth a finding

Among them: that rapid repeat taps on Save duplicate the record in five sheets
(raised P1); that "go offline and tap Logout" triggers the shared-device leak —
it does not, because offline with a valid token makes `signOut()` fail and the
user stays signed in; that the fingerprint net executes 48.1% of `js/app.js`; that
a dev skip-login button ships to production; and that `www/` and the native asset
copies are stale published copies. **CLAUDE.md:1670 was also corrected by
measurement**: the domain boundary for splitting `js/app.js` is not merely
"designable", it is measurable — 750 of ~1,000 internal edges land in 19 shared
primitives, and only 8 lateral food/workout/body/settings references exist.

### Still open, highest first

Two P1s remained in code and were the next release: **two documents of one origin
silently destroying each other's data** (reproduced in real Chromium, two tabs,
with the loss propagating to the single cloud copy), and **a shared device showing
the next account the previous user's data and letting it upload into its own cloud
row** (reproduced in a vm over the real cloud.js, with a second and worse branch
the first lens missed). Both carried corrections to their own original repro steps.
**Both are closed in v351** — see its note above.

The owner-only list is unchanged and still headed by
`backend/pending/29_ai-usage-fk-repair-v25.sql`.

## v349 — the console could not log in, and the download could not be checked

The owner asked for a full review — database, code, design, security — plus the
published catalogue of vibe-coding failures compared against this app. Fourteen
agents across five lenses, then three more surveys. **The headline is worth
stating before the findings: against that catalogue this app is an outlier in
the right direction.** The five failures that most often kill a vibe-coded app —
RLS off, a privileged key in the client, no server-side authorization, hardcoded
secrets, no input validation — are all absent, and absent *by construction*: no
build step and no npm means the highest-rate supply-chain risk (19.7% of
AI-recommended packages do not exist) has no surface at all; one blob per user
means BOLA has no surface; RLS plus definer RPCs means client-side authorization
has no surface.

> **What did land is almost entirely two shapes the research says survive
> competence: a guard that fails open and passes review, and a verification that
> proves the wrong thing.** Both are already in this file's history, and both are
> in this release.

### ⚠️ THE ADMIN CONSOLE HAS BEEN LOCKED SINCE v305, AND NOBODY TRIED

One probe settled it, against the live project, with a fake email and no token:

```
POST /auth/v1/token   → {"error_code":"captcha_failed",
                         "msg":"request disallowed (no captcha_token found)"}
POST /auth/v1/signup  → the same
```

The gate refuses **before it looks at the credentials**. `admin.html` sends a
bare `signInWithPassword` with no `captchaToken` — and a bare
`resetPasswordForEmail` too — so **every** sign-in and every reset from that page
has been refused for as long as Turnstile has been on. The app carries the token
at all three of its doors; this page is standalone, duplicates its own auth, and
was never taught to.

It has its own small Turnstile owner now, shaped like the app's: lazy script load
with a hard timeout, explicit render into a live node, and a reset on every
failure — because a token is single-use and expires in about five minutes, so
without the reset a mistyped password makes the *next* attempt fail on the
challenge instead, which reads as a broken login.

> The probe is worth keeping as a technique: **a fake email answers "is this gate
> on?" without touching a real account or a real password.**

### ⚠️ THE APK IS SIGNED WITH THE ANDROID DEBUG KEY

Read out of the shipped binary, not inferred:

```
Signer #1 certificate DN: C=US, O=Android, CN=Android Debug
Signer #1 certificate SHA-256: e9472323a854d50fd75be5c957feb79c51479177e61e8f378528aa4c89c010b4
```

That key ships with the Android SDK and sits on every developer machine on
earth. **Anyone can sign a modified build with it, and Android will install it
over this app as an update** — inheriting its localStorage, its session token,
its photo side store and its notification log. This is the concrete answer to
"can someone trojan my app", and the signature proves nothing about who built it.

Replacing the key is the owner's call and has a real cost: a new key forces an
uninstall, which takes the device-local photo side store and the notification log
with it. What can be done without touching the key is to **publish what the real
binary hashes to**, so a tampered copy is detectable at all. Before this release
`version.json` carried **zero** hash fields and there was no sidecar.

Now: `apk.sha256` in `version.json`, `download/THE-VAULT.apk.sha256` beside the
binary, and **contract 32** recomputing it from the bytes on every commit.

> **A hash that does not match the file is worse than no hash** — it tells the
> user a tampered binary is genuine. That is why it is a contract and not a note.

### Two navigation sinks that accepted anything

`apk.url` comes from `version.json` and went straight into a main-frame
navigation in two places — `openLink()` in `js/update.js` and `ready()` in
`get/index.html` — with no check of scheme or host. `apk.build` beside it is
type-checked *and* contract-enforced; the URL was not checked at all.

⚠️ **And `javascript:` would actually have run.** The CSP carries
`'unsafe-inline'` in `script-src` — deliberately, for the pre-paint scripts and
Capacitor's bridge — so it cannot stop a `javascript:` URI. The source is
same-origin (it needs repo write), which makes this defence in depth rather than
a live hole, and it is the cheapest possible check.

Both now require `https:` and a host from the release allowlist, and a URL that
fails is **refused**, not silently swapped — `get/index.html` falls back to its
own constant. Measured against eight hostile or malformed inputs
(`javascript:`, `data:`, `http:` on a good host, a wrong host, a lookalike host
`raw.githubusercontent.evil.com`, a protocol-relative `//evil`, empty, null):
**8 of 8 refused, and the real release URL passes.**

### What the audit found that is still the owner's, in order

1. **The daily AI budget has been failing open for nine days** — proven from the
   live logs this time: 16 POSTs to `rpc/ai_budget_take` in 24 hours, **16 × 409,
   zero 2xx**, with matching foreign-key violations in `postgres_logs` at the same
   milliseconds. `backend/pending/29` is the fix and is a live write.
2. **Email confirmation** (the owner's choice over closing sign-up) — without it
   every per-account cap is undone by a second address.
3. **The 8-character floor server-side, and leaked-password protection on.**
4. **The signing key decision** above.
5. **One restore drill.** The runbook says "a backup you have never restored does
   not exist" and none has ever been run — and images were lost here once already.
6. **`pg_cron`, or something that calls the prune functions.** Retention is
   aspirational: the functions exist and nothing invokes them.

## v348 — the full audit: what it found, and the four it could fix in code

The owner asked for a review of the database, the code, the design and the
security, plus web research on the failure modes of AI-built ("vibe coded") apps
compared against this one. Fourteen agents, five lenses, every headline finding
adversarially verified: **26 findings, 8 verified in depth, 0 refuted.**

Against the published vibe-coding failure list — hardcoded credentials, no access
control, silent error handling, happy-path-only code — this app is far above the
norm: no secret ships to a client, RLS is on every table, and cross-tenant probes
return nothing. **The one failure mode it did hit is the most common one on that
list: a guard that fails silently and open.**

### ⚠️ CHANGE PASSWORD WAS DEAD ON BOTH PATHS, AND ONE MISSING `() =>` DID IT

```js
$('#change-pw-btn', el)?.addEventListener('click', showChangePassword);
```

The function is passed BARE, so the click **Event** arrives as its `recovery`
argument and is truthy. That hid the current-password field, skipped its own
required-field check, and reached `if (recovery) return null` in cloud.js — a
`return` from the whole function, not a skip of the re-auth. `updateUser` was
never called, `res.error` on `null` threw, the catch translated `undefined`, and
the password was never changed. **The real recovery path, from the emailed link,
hit the same `return null` and was equally dead.** Two handlers 160 lines above
already use arrow wrappers; this one did not.

Reviving it was not enough on its own. **Turnstile has guarded sign-in since
v305, and the re-auth IS a sign-in** — so `signInWithPassword` would have been
refused with `captcha_failed`, which the old code collapsed into `reauth_failed`
and showed as «كلمة السر الحالية غير صحيحة»: wrong, and unfixable by the user.
The sheet carries a challenge now (re-auth path only — a recovery session never
signs in), the token is passed, the widget is reset on every failure because a
token is single-use, and a captcha refusal is let through so
`translateAuthError` reaches its `auth_err_captcha` branch.

Measured after: both paths return a result OBJECT, never null; the settings sheet
shows the current-password field and the challenge slot, the recovery sheet shows
neither.

### ⚠️ THE SELF-CONFLICT COMPARE COULD NEVER BE TRUE

`same = JSON.stringify(cur.data) === JSON.stringify(payload)` — and
`vault_data.data` is **jsonb**, which canonicalises object key order (by length,
then bytewise) at every level. The app re-imposes its own fixed order on every
load: `defaultNutrition()` declares `sex, age, heightCm, …` and
`Object.assign(dn.profile, parsed…)` keeps the TARGET's order, so the default
wins every time. **The bytes coming back never matched the bytes going out**, so
every silent self-conflict adoption escalated into the user-facing conflict toast
the branch exists to prevent.

`stableJson()` sorts OBJECT keys only — **array order is data here** (a list of
sets, meals, days) and is untouched, which is exactly what jsonb itself does.
Measured on the real shape: the old compare says different, the new one says
same, and a reordered `sessions` array still compares different.

### Two more, cheap

- **Every push echoed the whole blob back to read one integer.** `.select('*')`
  on the conditional UPDATE and on the INSERT/upsert, when only `version` is ever
  read. Narrowed to `.select('version')`. **The 0-rows probe at cloud.js:726 is
  deliberately NOT narrowed** — it reads `cur.data` for the self-conflict compare
  above, and narrowing it would turn every silent adoption into a conflict toast.
- ⚠️ **THE SHIPPED APK IS DEBUGGABLE, AND THAT VOIDS `allowBackup=false`.** Read
  back out of build 22 with `aapt2 dump xmltree`: `android:debuggable=true` sits
  next to `android:allowBackup=false`. `adb run-as` and `chrome://inspect` both
  work on a debuggable app, so the WebView storage the backup flag was added to
  protect (v302) was reachable anyway. AGP sets it implicitly for the debug type
  and this file never declared it. `debug { debuggable false }` now does. The
  debug signingConfig is KEPT on purpose: build 23 must install over build 22
  without an uninstall, or the device-local photo side store and the notification
  log go with it. **This one needs a new APK to reach a phone.**

### What the audit found that only the owner can fix

Recorded here so it is not lost, in the order that matters:

1. **The daily AI budget has been failing OPEN for nine days** — and this pass
   proved it from the LIVE LOGS, not just the catalog: 16 POSTs to
   `rpc/ai_budget_take` in 24 hours, **16 × 409**, zero 2xx, with 16 matching
   `violates foreign key constraint "ai_usage_user_fk"` lines in postgres_logs at
   the same milliseconds. `ai_usage` still holds 2 rows, both `day=2026-09-06`.
   `backend/pending/29_ai-usage-fk-repair-v25.sql` is the fix and is a live write.
   > Correction to that file's own header: it argues the FK is safe to drop
   > because `admin_prune_ai_usage()` clears orphans after 30 days. **pg_cron is
   > not installed**, so that function has no caller. The decision does not
   > change — an orphan row is ~1 per user per day and a dead cap is bleeding now
   > — but the durable repair is to move the global counter into its own table.
2. **Sign-up is open and auto-confirmed**, so a ban is undone by registering a
   second email.
3. **Leaked-password protection is off** in Supabase Auth; the 8-character floor
   is enforced only in the client.
4. **`feedback` has no deletion path anywhere** — not in the app, not in the
   console, not in any RPC.
5. **The image bucket caps object COUNT but never BYTES** — one account can claim
   ~102 MB of a 1 GB tier.

### And one that is neither code nor SQL

**CLAUDE.md, docs/BRAND.md and the identity layer still describe THE CUT as the
in-app mark, 120 versions after v227 replaced it with the AJ lockup.** Three
documents agree with each other and disagree with the app. This is the same class
as the stale prose v345 removed, but larger: a future session reading those files
would "restore" a mark the app has not used for a hundred releases.

## v347 — a duration is a clock reading, everywhere

The owner's rule, verbatim, and it is absolute:

> «الوقت خليه يكون بالتطبيق كذا **4:59** — مش يكون 4 س 55 د، لا تخلي ولا شي زي كذا أبدًا»

Swept the whole app for compound hour+minute renderings. There were exactly
**two producers**, and the second one was a duplicate of the first:

- **`formatDuration()` (js/storage.js)** — every sleep figure in the app: the Home
  stat cell, the sleep hero, deep sleep, the stage legend, the day ledger, both
  weekly averages, the week-over-week delta, and the live preview inside the log
  sheet. Eleven call sites, one function.
- **`sleepValue()` (js/health.js)** — the Health Connect card had its OWN copy of
  the hour/minute arithmetic, so the rule would have had to be applied twice and
  could drift. It calls `formatDuration` now. One formatter, not two.

`durUnits()` went with it — the س/د и h/m abbreviations existed only to be
concatenated by the old shape. **A clock reading needs no translating**, so the
figure is now byte-identical in both languages. `unit_hr` was retired from both
dictionaries after checking it had no other reader: no dynamic `t('unit_' + x)`
family exists and no `METRICS` entry carries it. `unit_min` stays — cardio still
logs minutes.

### Two decisions inside it

- **ALWAYS `H:MM`, including under an hour.** 45 minutes is `0:45`, not `45د`.
  The sleep card must not change shape between a short night and a long one — a
  column of figures that switches format is what the reading eye actually trips
  over.
- **Rounded inside the formatter**, because the weekly averages arrive
  fractional: 431.5 minutes used to render as `7س 11.5د`. It is `7:12`.

### Measured, not assumed

| minutes | 0 | 5 | 45 | 59 | 60 | 65 | **299** | 431.5 | 1439 |
|---|---|---|---|---|---|---|---|---|---|
| renders | 0:00 | 0:05 | 0:45 | 0:59 | 1:00 | 1:05 | **4:59** | 7:12 | 23:59 |

Identical in Arabic and English, and no abbreviation survives anywhere in the
output.

> **RTL needs no wrapper, and this was measured rather than reasoned.** Digits are
> European Numbers and the colon is a Common Separator, so the bidi algorithm
> keeps `4:59` as ONE left-to-right run inside an Arabic line. Rendered inside
> «نمت 4:59 الليلة» on the live page: x = 303 / 322 / 332 for 4, 5, 9 — left to
> right, in an `rtl` document. The `dir="ltr"` on a few older call sites is
> harmless and was left alone.

**Deliberately not changed: cardio still logs «٣٠ د».** That is a single-unit
quantity like calories or millilitres, not the hours-and-minutes form the rule
names — and `0:30` for a thirty-minute walk reads worse, not better. One line
here if that is wanted too.

## v346 — the frame stops moving, the content moves instead

Two owner reports, one cause:

1. «بعد الانزلاق والانتقال لشاشة أخرى خليها تيجي أنيميشن التدرّج» — the staggered
   card entrance should play on tab switches too, not only on other arrivals.
2. «فيه تأخير بسيط بيكون خلفية سودة ثم تظهر الشاشة المنتقل إليها».

**Measured on a real home → food switch before touching anything:** the arriving
view carried exactly one animation — `vlt-slide-in`, **50ms delay + 500ms**, from
`translateX(100%)`. So for the first 50ms the new screen was **entirely
off-screen** while the old one was already `display: none`, and it was only fully
in place at **550ms**. For that whole window most of the screen was nothing but
`--bg-grad`.

> ⚠️ **THAT VOID IS NOT A BUG IN THE SLIDE — IT IS THE SLIDE.** A frame can only
> arrive from off-screen, and v342 deleted the outgoing ghost that used to fill
> the gap. There were exactly two ways out: put the old screen back underneath —
> which is the thing the owner asked to stop seeing («دون أثر الصفحة التي قبل
> الانتقال») — or stop moving the frame.

So the frame no longer moves at all. The screen is in place from the first
frame, and the CARDS arrive in sequence from the side you moved toward. That is
report 1's stagger and report 2's fix in a single change, and it is the only
shape that answers both without reintroducing the screen he asked to stop
seeing.

### How the direction travels

`--ex` / `--ey` are the offset each card starts from, set on the host by
`stagger(host, dir)` and inherited by `.enter > *`. A tab switch sets
`--ex: ±26px` with `--ey: 6px` because the motion is sideways; every other
arrival keeps the defaults (`0`, `24px`) and the cards simply rise. **One
keyframe serves both.**

`dir` is the tab ORDER (+1 later, −1 earlier) and carries no writing direction of
its own, so **the RTL flip is applied in `stagger()`** — the last place before it
becomes a physical translate. Measured in the running app, Arabic:

| | `--ex` | reads as |
|---|---|---|
| home → food (a later tab) | **−26px** | comes from the left, which is "later" in RTL |
| food → workouts (earlier) | **+26px** | mirrored |
| → settings (not a tab) | unset → `0` | the plain 24px rise |

`viewDisplacedOffScreen: false` on every one of them, and the first card's
`animation-delay` is `0s` — **nothing is ever off-screen and nothing waits.**

### What this deleted

`.view.vlt-in`, `@keyframes vlt-slide-in`, `flushSlide()`, `clearSlideMarks()`,
the per-slide cleanup closure and its timer, `__vltSlid`, and the `--dur-slide`
token (v341 retired `--nav-bg` the same way — a token with no readers goes).

> The v341 lesson those existed to carry outlives their code, and is kept as a
> comment on `switchTab`: **ONE TIMER FOR N CONCURRENT ELEMENTS IS NOT A
> DEBOUNCE.** Cancelling a shared timer does not cancel the work, it abandons
> it. Anything that schedules per-element teardown here must keep the cleanup as
> a closure beside its timer and RUN it rather than drop it.

`switchTab()` survives with one job — pulsing the tab that was tapped, 500ms
`--ease-back`, so the tab is still answering while the cards land.

### Rule 5 is retired, not broken

APPLY-motion.md's rule 5 said the stagger and the slide must never run together.
With the frame no longer moving there is nothing to keep apart: **every arrival
is the stagger**, and `__vltEnterDir` carries the only thing the render still
needs to know. It is spent by the render it belongs to and zeroed either way, so
a render that stands down cannot leave a direction behind for the next one.

### The review, run before any of it shipped — chrome was arriving like content

21 agents over four lenses, every finding adversarially verified: **17 raised, 12
confirmed, 5 refuted.** They collapse to four causes.

> ⚠️ **`.vault-bar` IS THE FIRST CHILD OF ALL FIVE TAB VIEWS**, so `.enter > *`
> made the brand header itself fade in and travel 26px on every tab tap — the most
> frequent navigation in the app. This stylesheet already says what that element
> is, a few hundred lines up: *"Chrome, not content: it used to scroll away with
> the page and re-animate on every tab tap."* v346 handed back the behaviour v316
> took away.
>
> And it was worse than cosmetic: `vlt-enter` ends on `transform: none`, which
> **overrode `.main.bar-hidden .vault-bar { transform: translateY(-100%) }`** for
> the whole entrance window — so returning to a scrolled tab showed the header for
> a second and then snapped it away in one frame.

`.enter > .vault-bar, .enter > .detail-top` now refuse the entrance. The
specificity was checked both ways: (0,2,0) beats `.enter > *` and loses to
`.main.bar-hidden .vault-bar` at (0,3,0), so the v327 auto-hide still wins. No
restart trap either — the bar's base `animation-name` is already `none`.

**The CSS exemption alone would have introduced a new wait**, which the review
caught: `stagger()` numbers every child, so an exempt-but-numbered bar spends
index 0 and the first real card starts a whole step late. `stagger()` skips
persistent chrome when numbering, so the first card is still at 0ms. Measured
after: bar `animation-name: none`, opacity 1, no `--i`; first card `--i: 0`,
delay `0s`.

### The other three

- **`--ex` / `--ey` were written only when there was a direction.** The host is a
  PERSISTENT node — the same `.view` for the life of the app — so the last tab
  switch's sideways offset stayed on it, and the next directionless arrival at
  that view replayed a direction it had not moved in. They are written every time
  now. Measured: arriving at Settings after a tab switch reads `0px` / `24px`.
- **A re-render inside the stagger window replayed the whole entrance at delay 0.**
  The class lives on the host, which SURVIVES an innerHTML rewrite of its own
  contents — so brand-new children match `.enter > *`, have no `--i`, and all
  animate together. Every save in this app re-renders the current view, and after
  v346 that is reachable right after a tab tap. `VltMotion.cancelStagger(host)` is
  called by any render that is not an arrival: the entrance was introducing
  content that no longer exists. Same shape as the `animationend` lesson — the
  cleanup cannot be left to the timer, because the thing being cleaned up is gone
  before it fires.
- ⚠️ **THE HOME TAB HAS NEVER ANSWERED THE TOUCH, SINCE v340.** Its glyph is
  wrapped in `.home-center-icon`, so `.nav-btn.vlt-pulse > svg` never matched it —
  the middle tab, the one under the thumb, was the only one that did not pulse.
  Measured after the fix: both scale to 1.16.

### And one number the owner would have felt

The tab arrival finished at **1100ms** against the 550ms the frame slide took.
First content is at 0ms either way, so nothing is late — but the screen kept
assembling for twice as long, in the change whose whole purpose was to stop it
looking late. `--stagger-fast: 60ms` is a second step for the arrival you make
forty times a day; the ceremonial 140ms stays for a screen you opened
deliberately. Last card now lands at **700ms**.

**Refuted, and worth recording:** that 26px would clip full-bleed rows past the
16px gutter (nothing legible is ever cut — the offset exceeds the gutter only in
the first ~60ms, at opacity ≤ 0.4); that the six-child cap concentrates ten
concurrent animations on Home; and that `opts.noSlide` is now dead.

**Known and deliberately left:** the arriving cards are `opacity: 0` but still
focusable and tappable for up to 700ms. They occupy their final positions, so a
tap lands on the control the user is aiming at — making them inert would cost
more than it buys.

## v345 — the rest of the review: the updater was cutting the door in half

The v342 review finished with **15 raised, 11 confirmed after adversarial
verification, 4 refuted.** v343 and v344 took the first six. These are the rest,
and the first one was already happening on the owner's phone.

### ⚠️ A BACKGROUND UPDATE MUST NEVER NAVIGATE OUT FROM UNDER THE DOOR

`js/app.js` is deferred script #6 and `js/update.js` is #11, so `__vltReady` is
**always** set before update.js runs; the boot reload then fires at
DOMContentLoaded plus one round trip for `version.json`, while the door is on
screen until at least 2450ms. So **on every release, the first launch got a door
cut off mid-sequence** — and the `__splash_v1` stamp, written at parse time, then
suppressed it on the load the user actually keeps. A release day meant one broken
splash and then none.

I watched it happen live, minutes after v342 shipped: the page loaded v342 from
cache, started the door, and update.js replaced it with `?u=343`.

> **Moving the stamp to the teardown is the obvious fix and it is the wrong one.**
> Load 1 would then leave no stamp, so load 2 would play the door from frame 0 —
> a partial door followed by a whole one, which is exactly the double door the
> stamp exists to prevent. **The reload waits instead**, with a 6s ceiling so a
> door that never left cannot strand it. Proven on the running app with a faked
> newer build: the previous page unloaded at **2515ms with the door already
> gone**, where before it went at ~300ms.

### ⚠️ THE STATUS BAR WENT LIGHT OVER A BLACK DOOR

`applyTheme()` runs seven lines before the app declares itself ready, and it is
unconditional — so a **light-theme** user was handed dark status-bar icons painted
over the black door for the whole launch. Invisible icons, every launch.

Only the two SURFACE signals wait: the `theme-color` meta and Capacitor's
SystemBars style. **The body theme class never waits** — the app behind the door
has to already be in the user's theme at the moment the leaves part. The splash
claims the bar at mount (the pre-paint script may already have set it to the bone
ground) and `applyTheme` keeps it there while `#splash` is in the DOM; the
teardown re-runs `applyTheme`, which is idempotent and is the only writer of both
surfaces. Measured: light + door → `#000000` with `body.theme-light` already on;
light + no door → `#faf5f0`; dark → `#000000` throughout.

> Contract 21 refused the first attempt, correctly: it pins the shape
> `theme === 'light' ? '#…' : '#…'` so the two grounds stay greppable and in step
> with styles.css, the static meta and the pre-paint script. The splash condition
> folds in on the NEXT line instead of inside that expression.

### The rest

- **The hand-off yields to a slide.** A tab can still be reached by keyboard in
  the ~400ms between the door opening and `__vltSplash` clearing. That sets
  `__vltSlid`, and the slide IS the entrance — handing the host over anyway would
  fire a stagger on top of a screen that is still moving, and the flag would
  survive to eat the next arrival too.
- **Three prose blocks still described the `position: fixed` pin as the live
  mechanism**, including `switchTab`'s own API contract — a mechanism v342
  deleted. The contract is real but its reason had changed: call it before the
  caller toggles `.active` because `navigate()` resolves the leaving view with
  `.view.active`, so after the toggle that lookup returns the ARRIVING view and
  no slide runs at all. **This project has been burned by stale prose before**
  (CLAUDE.md's mark documentation was 100 versions out of date), so a comment that
  describes deleted code is treated as a defect, not as history.
- **The Archivo warm-up comment now says what is true.** The call at parse time
  fetches nothing — the font sheet is still `media="print"`, its `@font-face`
  rules are not in the screen font source, and `fonts.load()` resolves against an
  empty match list. It is re-armed on the sheet's load and on a timer, but
  `.vs-word` is rendered (opacity 0, not `display: none`), so the browser asks for
  Archivo at the first style recalc after promotion anyway. It is a belt, not a
  shortcut; the only thing that would actually beat the two round trips is
  self-hosting a five-glyph subset, which the CSP already permits.

### What the verifier REFUTED, and why it is worth keeping

- **"Back during the door quits the app."** The path is real and every cited line
  is accurate — but Back at the nav root exiting is `goBack()`'s documented
  contract, Android's convention, and what Android's own SplashScreen API does.
  v344 swallows it anyway: a press on what looks like a loading screen should not
  close the app, and the guard costs one line. Recorded here as a **deliberate
  divergence from the platform default**, not as a bug fix.
- **"iOS draws the mark at 21% of the LONG edge."** Refuted — the iOS launch
  images are square (2732×2732), so short and long edge are the same number.
- **"The 2500ms cap opens onto an empty shell"** and **"the app behind the door is
  not aria-hidden"** — both already answered in v343's note.

## v343 — what the review found in the door, an hour after it shipped

A 10-agent adversarial pass over v342. Three findings were real, and one of them
was **visible on the live site**, so it is recorded before anything else.

> ⚠️ **THE DOOR OPENED ONTO ITSELF.** `.vs` carried `background: #000000`,
> straight from the design's `.stage`. In the canvas that is right — the thing
> behind the door there is a FAKE app drawn INSIDE the stage. Here the real app
> is behind the whole element, so the leaves swung away to reveal a 375×812
> sheet of opaque black, and the app appeared by POPPING IN when the node was
> removed 50ms later. **The entire reveal — the one beat the sequence exists
> for — was invisible.** Measured on the live site at full open: both leaves off
> screen, `rgb(0, 0, 0)` still covering everything.

The stage is transparent now. The two leaves (50% + 0.5px and 50%) cover it
completely at rest, so frame 0 is still solid black, and `index.html`'s critical
inline style paints the page black underneath in any case.

**Nothing in the CSS or the DOM said this was wrong.** Every computed style,
every colour, every keyframe measured correct. It is only wrong in relation to
what sits BEHIND the element — which is the one thing a design file cannot tell
you, because in the design file there is nothing behind it.

- **The door went pointer-transparent 600ms before it stopped covering the
  screen.** `pointerEvents = none` was set at the START of phase B, but the
  leaves do not begin to move for another 400ms and are not clear of the screen
  for 1100ms — so for most of a second a tap passed THROUGH a closed door onto
  controls the user could not see. The door now blocks taps for exactly as long
  as it is on screen: the node is removed 50ms after the swing ends, which is
  when the app really is reachable.
- **`document.fonts.load()` was fetching nothing.** It runs at parse time, when
  the Google Fonts sheet is still `media="print"` and its `@font-face` rules are
  not in the document yet — so it finds no matching face and resolves without
  requesting anything. It is armed again on that sheet's load event, and once
  more on a short timer for the case where the sheet had already landed.
- **The splash branch of `renderView` did not consume `__vltSlid`.** A tab tapped
  in the ~400ms between the door opening and that flag clearing sets it on the
  way in, and it then survived to eat the NEXT screen's entrance.
- **`performance.now()`, not `Date.now()`.** The wall clock can be corrected
  backwards mid-boot, and that clock decides both when the door MAY open and when
  it MUST.

> ⚠️ **AND BACK QUIT THE APP.** On the APK, Back at the root screen calls
> `App.exitApp()` — so a press during the 2.4-second launch sequence closed the
> app outright, which is the one thing an impatient tap on what looks like a
> loading screen must never do. `goBack()` swallows it while `#splash` is in the
> DOM, and the popstate handler re-pushes the entry so the history depth is
> unchanged. Proven on the running app: at root with no door `goBack()` returns
> false (exit, as before); with the door up it returns true.

**Two findings were deliberately not acted on, and the reasoning is the record:**

- *"The app behind the door is not `aria-hidden`."* Correct, and left that way on
  purpose. The splash is `aria-hidden` decoration; hiding the app for 2.4 seconds
  would give a screen-reader user **silence** instead of the app they can already
  use. The visual door is not their door.
- *"The 2500ms cap can open onto an empty shell."* That is the trade the cap
  exists to make, and a late render is not stranded: `__vltSplash` is cleared when
  the door opens, so the render that eventually arrives finds `__vltArriving` set
  and staggers itself.

## v342 — the door exists now, and the transition stops leaving a trace

### 1. «بيضل فيه أثر من الصفحة الأولى» — and he was reading it exactly right

Measured mid-slide (t=300 of 500) before touching anything:

| | position | z-index | opacity | background |
|---|---|---|---|---|
| the view being LEFT | `fixed` | **1** | **0.7** | transparent |
| the view being OPENED | `static` | **auto (0)** | 1 | **transparent** |

So the screen you were leaving was composited **on top of** the screen you were
opening, at 70%, over a transparent arrival — two screens superimposed for half a
second. v340 built the ghost to keep the outgoing view visible while the two
overlapped, and never asked what it would be drawn *over*.

Stacking the ghost underneath an opaque arrival is the iOS answer and was the
other candidate. The instruction was «دون أثر الصفحة التي قبل الانتقال», so the
ghost is **deleted, not re-ordered**: `.view.vlt-ghost`, `@keyframes
vlt-slide-out`, the `position:fixed` pin, the rectangle read, and every
`from`-side line in `switchTab`. Only the arriving screen moves, over the app's
own `--bg-grad`.

> **What the deletion buys is worth more than what it fixes.** With nothing
> pinned there is no rectangle to read, no inline geometry to restore, and no
> cleanup that can be abandoned — so **the v341 stranded-ghost class of bug has
> no surface left to happen on.** Verified: three bottom-nav taps 80ms apart
> leave zero ghost nodes, zero `position:fixed` views and exactly one displayed
> view; the arriving view is transparent-backed on purpose, so no flat-vs-radial
> seam travels with the slide.

### 2. ⚠️ THE SECOND DEFECT, FOUND WHILE MEASURING THE FIRST

After the slide settled, the **arrived** view measured `opacity: 0; transform:
translateY(8px)` — `fadeUp` at its first frame, 640ms after the slide began.

`.view` carried `animation: fadeUp`, and `.view.vlt-in` overrides that shorthand.
So when the cleanup removed `.vlt-in`, the computed animation-name changed
`vlt-slide-in` → `fadeUp`, **and a changed animation-name starts a new
animation.** Every tab switch was followed, a third of a second after it landed,
by the same screen fading out to nothing and back over 200ms. It is v341's
`.dragging` lesson in a second place: **a class removal is not a neutral act.**

`fadeUp` had exactly one consumer in the whole stylesheet — `.view` itself — and
two later mechanisms had made it redundant: a tab arrival is `vlt-slide-in`, and
every other arrival is the child stagger `navigate()` arms. It was a third
entrance running on top of both. Deleted. Safe by construction: `vlt-slide-in`
already ends at `transform: none`, so losing the declaration reverts the element
to the state it was already holding. Measured after: opacity 1, transform none,
**zero animations**, no leftover `style` attribute.

### 3. THE SPLASH — the vault door, from the canvas into the app

«السبلاش مش موجود» — correct, and it had never existed. v340 replaced the
fourteen **native** launch images (the Android window background and the iOS
launch asset) and CLAUDE.md said so, but the *web* splash was only ever a design
file. `grep splash` over the shipped app returned nothing but `brandLockup('splash')`,
which is a font SIZE.

`.design/Main.dc.html` is a **looping** canvas piece on a 4200ms `--cycle`. A
one-shot is not that file pasted in. Converted, the authored percentages turn out
to be a 10ms grid in disguise (39.3% × 4200 = 1650.6; the author meant 1650):

| ms | beat |
|---|---|
| 0 → 320 | the middle bolt throws, 12 → 86 units — the lock, before anything else |
| 260 → 600 | the inner pair rises, 18 → 58 |
| 340 → 680 | the outer pair rises, 18 → 40 |
| 0 → 700 | the light blooms behind the door |
| **680 → 1300** | **the dwell** — the author's own note: an open lock you never see is a transition, not a state |
| 1300 → 1650 | the bolts part and fade: the hand-over |
| 1650 → 2060 | **VAULT** fades in where they were |
| 1700 → 2400 | the two leaves swing apart and the app is there |

**Four families of keyframes exist only so the loop has no seam, and two of them
are actively dangerous here:**

> ⚠️ **`cycleFade` starts the stage at `opacity: 0` and lights it at 1.6% = 67ms.**
> Android paints the PNG as the window background and the web splash takes over
> from 0ms — so a verbatim copy **dips the handover to black and re-lights it**.
> Dropped: this splash is at full opacity in frame 1.
> ⚠️ **Every `100%` keyframe resets to frame 0** for the loop. The app's global
> reduced-motion clamp forces every animation onto its LAST keyframe in 0.01ms,
> so pasting the resets would hand a reduced-motion user a **closed door with the
> app sealed behind it, permanently.** Dropped — and the splash is not mounted at
> all under reduced motion, with a `display:none` media query as the brace.

Also dropped: `.behind`, the design's four placeholder cards. The real UI is
behind this door.

#### FRAME 0 IS A CONTRACT WITH FOURTEEN SHIPPED PNGs

Those images are already on phones and only a new APK can replace them, so the
web side is the side that must conform. Verified in the bytes of
`drawable-port-xxxhdpi/splash.png` and then in the browser:

| | native PNG | the CSS, composited |
|---|---|---|
| dim bolt | `rgb(40, 35, 32)` | `#6f6259` × .36 → **`rgb(40, 35, 32)`** |
| middle bolt | `rgb(224, 93, 0)` | `#ff6a00` × .88 → **`rgb(224, 93, 0)`** |
| group width | 21% of the short edge | **70.09px** vs the rule's **70.14px** |

> ⚠️ **SCALE IS WHERE A LITERAL PASTE BREAKS.** The encoder sizes the 82-unit
> group to 21% of the SHORT EDGE; the design is a fixed 82px on a fixed 390px
> stage. Those agree only at exactly 390pt. On a 360pt Android the web bolts
> would appear **8.5% larger** the instant the WebView paints, and on a 430pt
> iPhone **9% smaller**. `--vs-u: 0.2561vmin` is one design unit — 0.21/82 of a
> vmin — and every dimension in section 8 is a multiple of it.

The colours are literals, not tokens, for the same reason: a theme change must
never desynchronise the web splash from images a phone cannot update.

#### TWO PHASES, because the app behind the door does not arrive on a clock

Phase A (0 → 1300ms) is self-contained. Phase B — the part that reveals the app —
is **held by JS until `window.__vltReady`**, which `js/app.js` sets immediately
after its first render, capped at 2500ms. A slow launch therefore stands with the
lock open a little longer, which is the one beat this sequence can afford to
stretch: it is a state, not a transition. Measured:

| | door opens | node removed |
|---|---|---|
| app ready before 1300ms (normal) | 1306ms | 2465ms |
| app renders at 2000ms | 2041ms | 3193ms |
| app **never** reports ready | 2558ms (the cap) | 3708ms |

Never `animationend` — it does not fire in a hidden document, and a door that
never opens is worse than one that opens early.

#### Details that are load-bearing

- **The mark is duplicated once per leaf**, and that is the design, not a
  redundancy: the light sits BEHIND the door, so a single bloom under two opaque
  black leaves is invisible — Main.dc.html:69-73 records the bug. Both copies are
  cut at the same seam, and the top leaf overlaps by **0.5px** because a flush
  50/50 join renders as a hairline at any fractional DPR.
- **The markup is in `index.html`, not built by a script.** `styles.css` is
  render-blocking, so the door and the first paint arrive in the same frame and
  there is never an unpainted shell behind it. The controller is inline and runs
  at parse time, before all ten deferred scripts — the whole point is that the
  first painted frame is already the right one.
- ⚠️ **`vs-bloom-in` is RESTATED in phase B, first in the list and byte-identical.**
  Declaring only the out-animation would drop phase A's `both` fill and the light
  would blink back to `opacity: 0` before the fade began. Measured across the
  phase change: `currentTime` preserved, opacity 1 throughout — the running
  animation is kept, not restarted.
- **The stagger belongs to the door.** app.js's boot render happens behind a
  closed door, so staggering there would play the arrival to nobody and leave a
  static screen for the door to reveal. `window.__vltSplash` makes renderView
  hand its host over; the clock fires it 400ms into phase B, as the leaves part —
  which is exactly what the design draws, and the design was quoting this app's
  own `--stagger`/`--dur-base`/`--ease-out` tokens all along.
- **An automatic reload must not replay it.** `js/update.js` reloads the entry
  html with `?u=` when a newer web build exists, and the service-worker cleanup
  reloads once too — both within a couple of seconds. A `__splash_v1`
  sessionStorage stamp (the `__cleaned_vN` precedent: no `vault_` prefix, so
  outside the VAULT_KEYS registry and outside the release script's rewrite)
  suppresses a second door inside 10 seconds. A deliberate refresh a minute later
  is a relaunch and still gets it.
- **Archivo is started at t=0.** Left alone the wordmark's face is discovered only
  when the non-blocking font stylesheet is promoted — two sequential round trips
  AFTER first paint — and the word is due at 1650ms. `document.fonts.load()` in
  the controller moves that download 1.6 seconds earlier without touching the
  timeline.
- **`direction: ltr` is pinned on the wordmark.** `letter-spacing` adds its space
  after each glyph and `text-indent` compensates from the inline START edge —
  which is the right-hand side in Arabic, so the two scripts would place the
  glyphs differently inside an identically centred box. It is the same object in
  both languages.
- **The bolts animate `height` and `gap`** — layout properties, during the busiest
  700ms of a cold launch — so `.vs-mark` is a fixed-size box with
  `contain: layout size` to keep that work inside it.
- **The splash is black for everyone**, including light theme. The native launch
  image is black on every device and cannot be themed; a bone-coloured door would
  disagree with the frame the phone just painted. The reveal is a wipe, not a
  flash — the leaves part to show the app rather than cross-fading to it.

## APK build 22 (v3.1) — the native half of v337–v341 reaches the phone

Every web change since build 21 already reached installed devices on the next app open (the
shell loads the live URL). **The fourteen splash images did not**: they are native assets
baked into the APK, so until this build a phone still flashed the blue Capacitor ✕ on launch
while the web splash it introduces played a different story one frame later.

`versionCode 21 → 22`, `versionName "3.0" → "3.1"`, `version.json` → `apk.build: 22` /
`apk.version: "3.1"` (contract 11 refuses a commit where those disagree), same debug
certificate so it installs over build 21.

**Verified by UNPACKING THE BUILT BINARY, never by checking a filename** — the rule v212 paid
for three times:

| read from the `.apk` | |
|---|---|
| `aapt2 dump badging` | `versionCode='22' versionName='3.1'`, minSdk 26, targetSdk 36 |
| all **11** `res/*/splash.png` entries | PNG colour-type **2** — my RGB encoder, not the stock asset |
| `aapt2 dump xmltree AndroidManifest.xml` | `android:allowBackup=false` survived, plus `POST_NOTIFICATIONS`, `RECEIVE_BOOT_COMPLETED`, `USE_EXACT_ALARM` |

`npx cap sync android` warns that `@capacitor/core@8.5.1` is ahead of `@capacitor/android@8.4.1`.
Benign, and left alone deliberately: no plugin or permission changed in this build, so the safe
move before an APK is to change nothing else.

## v341 — no blur at all, and the ghost that would not leave

### The nav loses its backdrop-filter, permanently

«الانميشن خليه فقط انزلاق بدون ضبابية». v340 lifted the blur for the slide and put it back —
which meant **the bar changed appearance in the middle of the motion.** The owner removed the
conflict instead of scheduling around it, and he is right: now nothing changes at all, ever, and
the compositor never re-rasterises a 24px blur — not during a slide, not during a scroll, not
behind THE EMBER.

It also finishes a decision this project already made: **v297 deleted every per-card
backdrop-filter for exactly this cost, and the bar was the one survivor.** Measured before
removing it: blurred `rgb(15,12,9)` against the solid `rgb(13,10,7)` — three levels apart on a
near-black ground, which is why the loss is not visible. `--nav-bg` had no readers left and is
retired; `.app.vlt-sliding` is gone from the CSS and the JS together.

### ⚠️ ONE TIMER FOR N CONCURRENT ELEMENTS IS NOT A DEBOUNCE

A 93-agent adversarial review of v337–v340 raised 29 findings; 5 survived verification, and
**three separate dimensions independently found the same blocker and each reproduced it live.**

`switchTab` kept ONE timer on the function object and cancelled it to schedule the next slide:

```js
clearTimeout(switchTab.__t);            // looks like a debounce
switchTab.__t = setTimeout(cleanup, ms) // but each cleanup closes over ITS OWN from/to/pin
```

Cancelling it did not cancel the work — it **abandoned** it. Two bottom-nav taps inside the 640ms
window (a mis-tap and its correction; ordinary use) left the first view pinned as a ghost
**forever**: `position: fixed`, `pointer-events: none`, and `vlt-slide-out` holding it at 22% and
.4 opacity by its `both` fill. Returning to that tab showed it **displayed but dead to touch**,
with the scroller collapsed — and `.view.vlt-ghost` is (0,2,0) and later in the file than
`.view.active`, so losing `.active` could not even hide it.

The fix is not a second timer. The cleanup is a **closure kept beside** its timer, and the next
slide RUNS it rather than dropping it — **synchronously, before the new rectangle is read**,
because otherwise `getBoundingClientRect()` returns the stale pinned rect of a ghost that has not
been undone. A defensive sweep strips `.vlt-ghost`/`.vlt-in` from every view at the start of a
slide, so a node can never be both a live ghost and an arriving screen. Measured after: two taps
150ms apart → **0 stranded**; three taps 80ms apart → **0**; the returned-to view is `static`,
`pointer-events: auto`, no inline style, scroller full.

### ⚠️ DROPPING `.dragging` RESTARTS THE ENTRANCE

`.dragging` suspends the sheet entrance with `animation: none`. The abort path simply removed the
class — which is the **restart-an-animation idiom `pulse()` uses on purpose** — so a drag the user
changed their mind about replayed the whole 400ms entrance from off-screen. `.settling` keeps the
animation suspended and springs the inline transform back instead, dropped on a timer (never
`transitionend`: it does not fire in a hidden document, and a sheet stuck in `.settling` could
never be dragged again). Measured: `replayedEntrance: false`.

### ⚠️ A LEAVING SHEET IS NOT AN OPEN SHEET

v339 deferred the sheet's DOM removal by 320ms for its exit — but nothing else in the app was
taught that a node in `#modal-root` can now be a **corpse**. Every "is a dialog open?" test read a
stale answer for a third of a second: `goBack()` closed a corpse instead of popping the view (one
Back press did nothing), the Escape handler honoured the dead node's `data-dismissible="0"`, and
the overlay still ate taps full-screen. Now `.is-out` carries `pointer-events: none`, and the
three tests select `.modal-overlay:not(.is-out)`.

> And `setPointerCapture` throws on a pointer the element does not own. Unguarded it aborted the
> rest of the handler, leaving `.dragging` on with no transform — a sheet with its animation
> suspended and nothing moving it. It is in a try/catch now.

**What the review refuted: 24 of 29.** The five that survived are above.


## v340 — the tab slide, and the Capacitor logo finally leaves

### §3 — the owner chose variant (2)

> ⚠️ **THE SPEC ASSUMES `.screen { position: absolute; inset: 0 }`. THIS APP HAS TWENTY `.view`
> SECTIONS IN NORMAL FLOW** inside the `.main` scroller, so two of them displayed at once stack
> VERTICALLY rather than overlapping. Making them absolute for the slide would pin them to the
> scroller's padding box and throw the scroll position away — with the sticky rest bar and the
> v327 bar-auto-hide both reading that same scroller.

So the OUTGOING view leaves as a **GHOST**: `position: fixed` at the rectangle it already
occupied, read while it is still laid out. That takes it out of flow instantly, `.main` is left
holding only the arriving view, and the two overlap for exactly one slide. `.main` contains
nothing but the twenty views, which is what makes this safe.

> ⚠️ **AND §3 CONTRADICTS RULE 11 OF ITS OWN SPEC.** Rule 11 forbids animated blur;
> `.bottom-nav` carries `backdrop-filter: blur(24px)` and samples exactly the view that slides.
> The owner chose variant (2): the live blur is LIFTED for the slide and the bar wears
> `--nav-bg-solid`, the same colour at full alpha. Over this app's near-black ground the blurred
> and the solid read the same, so the swap is invisible — and the bar stops re-rasterising a
> 24px blur every frame, which is what v297 deleted every per-card backdrop-filter to avoid.

**`--dir` is +1/−1 and already carries the RTL flip**, so ONE keyframe pair serves both
directions and both writing systems. `translateX` is physical; deriving the sign in JS is what
keeps the keyframes logical.

> ⚠️ **I NEGATED THE DIRECTION TWICE.** The first draft multiplied tab order by `opts.fromPop`.
> But Back to an earlier tab is the same physical move as TAPPING that earlier tab — the order
> is the whole answer. Measured: forward and Back both came out −1. The order alone now decides,
> and home→food (−1) mirrors food→home (+1).

Only the five BOTTOM-NAV tabs slide. A detail screen is a step INTO the tab you are on, not a
move across the row, and sliding it would say something untrue about where you went.

### ⚠️ OWNER OVERRIDE: the entry plays EVERY time, not once

«خلي حتى لو رجعت لصفحة وطلعت ورجعت» — rule 5 of the spec says first render only. The owner
overruled it. But **arriving is not the same as re-rendering**: every save in this app calls
`renderView` again (log a set, tick a cardio row, land a sync), and staggering there would make
the screen jump under your thumb while you work. So `__vltArriving` is set by `navigate()` alone
and cleared by the render that consumes it.

Measured: three separate visits to Settings → **15 stagger animations each time**. A re-render in
place → **0**. A tab slide → **0**, because the slide IS the arrival — that half of rule 5 stays,
or the cards would climb while the screen is still moving.

### The Capacitor logo is gone from all fourteen files

The blue ✕ had been the native splash since the FIRST Android commit (`e7b5d3a`) and was never
touched — v212 fixed the LAUNCHER icon, which is a different asset. Eleven Android densities
and three iOS images, all replaced.

> **THE NATIVE SPLASH IS FRAME 0 OF THE WEB SPLASH, and that is not decoration.** Android paints
> this PNG as the window background (`styles.xml`: `android:background="@drawable/splash"`) before
> the WebView has anything, and the web splash then plays from 0ms. Draw the lock already thrown
> and the sequence jumps BACKWARDS the instant the web takes over. So the image is literally
> t=0 from `.design/Main.dc.html`: five bolts, tight, flat, the middle one orange — composited
> over black by hand, because a PNG has no CSS opacity.

Written with a ~60-line PNG encoder (zlib + CRC32 in Node) because no image library is installed
on this machine. Rounded ends are antialiased from a signed-distance field — a jagged 2px cap is
visible on a 320-wide mdpi screen. Every file also got **smaller** (40.3K → 26.5K on iOS).

⚠️ **These are NATIVE assets: they need a new APK to reach an installed device.** Until then a
phone still flashes the blue ✕ on launch.

### Three scale fixes the owner picked

`.sd-set-remove` 36px circle → `--radius-btn-s`; `.img-lightbox-close` 42px/50% → the M rung
(44/`--radius-btn-m`, which also clears the tap floor it was 2px under); the update banner's two
buttons off the scale on all three axes → 44/12/14. Measured after: 36/r10, 44/r12, 44/r12/14px.


## v339 — the motion engine (APPLY-motion.md, part one)

`js/motion.js` is the tenth `defer` script and the first new one since v334. It publishes
`window.VltMotion` — `stagger · count · bar · pulse · numFlip · dragToDismiss` — and reads no
other module, so it only has to sit ahead of app.js. Contract 1 now fixes TEN scripts:
i18n → catalog → cloud → storage → **motion** → app → health → notify → foodai → update.

> ⚠️ **EVERY SELECTOR IN THE SPEC MATCHED ZERO RULES IN THIS APP.** `.screen`, `.tab-indicator`,
> `.tab-icon`, `.bar-fill`, `.toggle-knob`, `.sheet`, `.sheet-scrim`, `.btn-secondary`,
> `.row-tappable`, `.chip-tappable` — checked before a line was written, all zero. Pasted
> verbatim the handoff would have shipped ~120 lines of CSS styling nothing and a module nothing
> calls. The real vocabulary is `.view`, `.nav-btn`, `.modal`/`.modal-overlay`, `.btn-ghost`,
> `.data-row`, `.ntfs-switch`, `.run-progress-fill`. **The spec's VALUES and RULES are kept
> exactly; only the names are translated.** A design spec names the app it was drawn against, not
> necessarily the one in front of you.

### ⚠️ I SHIPPED A DUPLICATE AND THE MEASUREMENT CAUGHT IT

The app has raised its sheets since long before this spec — `.modal` runs `sheetUp`,
`.modal-overlay` runs `overlayIn`. I added a SECOND mechanism on top (a transform transition
behind `.vlt-sheet.is-in`) without grepping for the one that existed, which is **verbatim the
failure v314 recorded**: "v312 added its features ON TOP of existing components without first
asking whether the app already had one. Before adding a component, grep for it."

Caught by reading `getAnimations()` on a live sheet: TWO effects on one element, the wrong one
winning. The entrance is the app's own again, merely retuned to the tokens — `sheetUp` 300ms/`--ease`
→ **400ms/`--ease-out`**, and the scrim 200ms → **400ms linear** so the two now arrive together
instead of the scrim finishing first. What the app genuinely LACKED is what stayed new: an EXIT
(260ms — an arrival is worth watching, a departure is not) and drag-to-dismiss at the spec's 120px.

### Two defects that only a hidden document exposes

> ⚠️ **`requestAnimationFrame` DOES NOT FIRE IN A HIDDEN DOCUMENT, AND NEITHER DOES
> `animationend`.** Both bit here, and both would have shipped:
>
> - The sheet got its `is-in` class from a double rAF. In a hidden or backgrounded document it
>   never arrived, so the sheet sat at `translateY(100%)` — invisible, stuck, no error. Replaced
>   with a synchronous reflow flush (`void el.offsetWidth`), which is all a transition needs and
>   works whatever the visibility.
> - The stagger removed its `.enter` class on `animationend`. Measured: the class survived, and
>   a later re-render of the same screen replayed the WHOLE stagger at once, every child at delay
>   0, because the new children still match `.enter > *`. It is a TIMER now, sized to the real
>   window — `min(n-1,5) × --stagger + --dur-base`. **Every save re-renders a view in this app**,
>   so "the animating children are gone before they finish" is the ordinary case, not the edge one.

### The stagger, measured

First render of `cardio`: six children at **0 / 140 / 280 / 420 / 560 / 700ms** — the cap is in the
calc (`min(var(--i), 5)`), so a twenty-row list cannot make the reader wait three seconds for
content that has already arrived. Revisiting the screen: **0 animations**. Re-rendering it in place
(what a save does): **0 animations**. The guard is `data-entered` on the container, and the
distinction it draws is the whole point — the stagger says "this screen just arrived", and a screen
that was already here must not claim it.

`--stagger` is a token and not the spec's literal 140ms because the global reduced-motion clamp
flattens `animation-duration` and never touches `animation-DELAY` (see v337).

### What contract 15 caught in my own code

It refused `wrap.querySelector('svg')` as "JS queries #svg". The scanner is RIGHT: this app's `$()`
helper accepts `$('modal-root')` meaning `#modal-root`, so a bare word inside a query genuinely is
ambiguous — and the ambiguity was mine. `getElementsByTagName('svg')[0]` says TAG and means tag.

### Deliberately NOT in this release

**§3, the tab slide.** It contradicts rule 11 of its own spec: sliding `.view` for 500ms under a
`.bottom-nav` that carries `backdrop-filter: blur(24px)` IS animated blur, and `js/app.js:12376`
already states the mechanism in this codebase's own words. It is its own piece of work with an
owner decision in front of it. The nav also has FIVE tabs, not the four the spec assumes.

Also not here: the `.pulse-ring` uses `--radius-btn-m`, **not** the spec's `border-radius: 50%` —
device 4 of the identity layer forbids circles.


## v337 — the motion tokens, and five ticks that were painting orange on orange

Two jobs in one release: the foundation of `APPLY-motion.md` (§0 only — the rest waits on an
owner decision), and the confirmed findings of a 314-agent audit for surviving old-design remnants.

### §0 — the motion tokens, plus the gap the spec left open

`--ease-out/-inout/-back` and `--dur-tap/fast/base/slide/open` are in `:root`. Two decisions:

- **`--dur-press` became an ALIAS (`var(--dur-tap)`), not a rival.** It was already exactly 120ms and
  31 declarations read it. One number, two names, and it cannot drift.
- ⚠️ **A STAGGER IS A DELAY, AND THE GLOBAL REDUCED-MOTION CLAMP NEVER TOUCHED DELAYS.** The clamp
  flattens `animation-duration` and `transition-duration` only. §2's stagger is
  `animation-delay: calc(var(--i) * 140ms)`, so left as a literal a reduced-motion user would still
  wait 6 x 140 = 840ms for a list to finish arriving, each item snapping in at 0.01ms — the motion
  removed and the WAIT kept, which is the worse half. The step is a token (`--stagger`) zeroed with
  the rest, and the clamp now names `animation-delay` and `transition-delay` explicitly.

**Measured before touching anything:** §4 (the message bar) was ALREADY implemented to the letter —
`0.14`, `240`, `170`, `0.15`, `90`, `460`, `56` are all live in `.ntf-bar`, from an earlier spec. And
the spec disagrees with the code in three places: the nav has FIVE tabs not four; the "indicator" is a
per-button 32x32 `--accent-soft` pill that cannot slide, not a dash; and no splash screen exists.

> ⚠️ **§3 CONTRADICTS §6 OF ITS OWN SPEC.** §3 slides the `.view` for 500ms; `.bottom-nav` carries
> `backdrop-filter: blur(24px) saturate(180%)` and samples exactly that view. `js/app.js:12376` already
> states the mechanism in this codebase's own words — a moving backdrop makes the compositor
> re-rasterise every frame, which is why THE EMBER refuses to run behind a modal overlay — and v297
> deleted every per-card `backdrop-filter` for the same reason. §6 forbids animated blur. Unresolved.

### The icon colour law, re-derived by MEASUREMENT

v315 found `.supp-toggle.taken` missing from the `--icon-accent: currentColor` list and shipping a tick
as a bare diagonal slash. That list was never re-derived — it was only patched. Doing it properly
(render a duotone glyph in each accent-filled container, compare its accent leg to its own background)
found **five more**:

| | background | accent leg |
|---|---|---|
| `.run-set-done.done` | `rgb(255,106,0)` | `rgb(255,106,0)` |
| `.sd-status-pill` | `rgb(255,106,0)` | `rgb(255,106,0)` |
| `.bento-pr` | `rgb(255,106,0)` | `rgb(255,106,0)` |
| `.health-card-toggle.on` | `rgb(255,106,0)` | `rgb(255,106,0)` |
| `.supp-toggle.taken` (the v315 fix, as control) | `rgb(255,106,0)` | one mass only ✓ |

**`.run-set-done.done` is the tick you touch on every set of every workout**, and it has been half
invisible since the duotone set landed. The control case is what proves the method: a correct container
renders ONE fill colour.

> ⚠️ **`color: transparent` HID A GLYPH ONLY WHILE THE SET WAS STROKED.** `.picker-row-check` and
> `.health-card-toggle` use it for their unchecked state — a v202 idiom. Since v211 a glyph has TWO
> masses and the second is driven by `--icon-accent`, so an orange mark sat inside a box the user reads
> as empty. Both now set `--icon-accent: transparent` beside it.

All five went into the identity layer's list, never onto the component rule: **the list is the
authority, or the next person has two places to check.**

### Dead weight removed

`.bundle-pick` (v312), `.cta-card` in six grouped lists, `.exercise-chev`/`.cta-card-chev` in the RTL
flip, `@keyframes shimmer`, `--accent-dim`/`--accent-quiet` (the v218 split bar), and the
`cardio-settled` class still shipping on every settled row with zero rules behind it (v325).
**styles.css 8340 -> 8313 lines.** `privacy.html` also still shipped a STROKED arrow at
`stroke-width="2.4"` — literally the old hard-coded nav width v211 removed — now the duotone `back`
master.

> ⚠️ **`www/` AND `android/.../assets/public/` ARE BUILD ARTIFACTS AND MUST NOT COUNT AS USAGE.** A
> deadness grep across the whole tree reported `.bundle-pick` as alive with 8 references; every one was
> in a stale build copy. Scope the check to `js/*.js` plus the four HTML pages, or a dead class looks
> load-bearing.


## v336 — the ingredient weight becomes optional, and the rest day stops speaking slang

«خلي اضافة الوزن اختيارية مش الزامية — لأنه لما أقولك حبة فليفلة غالباً ما راح أعرف وزنها».
He was right, and it was worse than "inconvenient": **the weight was mandatory in practice,
and nothing said so.** Measured on the live app before a line was written — «حبة فليفلة» with
no weight stayed `data-state="idle"` forever (the auto-fill gate never even fired), and the
save guard then refused the row with «لا أرقام له — اكتبها أو احذفه». A dead end with no exit.

### The weight is optional — but a different signal had to replace it

Simply deleting the qty requirement from `scheduleAuto` costs a SECOND model call in the
common case: you type the name, pause to think, the debounce fires on the name alone, then you
type the weight and it fires again. That breaks v299's law — **never one call per row** — on a
quota that is per-UTC-day and shared by every user.

> **A row with a weight waits for a PAUSE IN TYPING. A row without one waits for the row to be
> LEFT.** `scheduleAuto(it, settled)`: `settled` comes from a new fourth delegated `focusout`
> listener and from `trySave`. Leaving the row is the moment you have demonstrably declined to
> give a weight. Both paths arm the SAME `autoTimer`, so rows still batch into one request.

Measured, model stubbed, no network and no write to the owner's data:

| | before | after |
|---|---|---|
| «حبة فليفلة», no weight | **never computed, then refused** | 1 call on leaving the row |
| name typed, still in the row | — | **0 calls** |
| …then the weight typed | 1 call | **1 call** (not 2) |
| a saved food, no weight | refused | **0 calls** — its own serving, offline |
| leaving the same finished row again | — | **0 calls** |
| triple-tapping save | — | **1 call** |

`localLookup` answers a weightless row from the saved food's OWN serving, unscaled — the
offline path, no model call at all. The line sent to the model is `(q ? q + ' ' : '') + name`,
so a weightless row sends `حبة فليفلة` and the name carries the amount.

### What the pre-push review found — 49 raised, 12 confirmed, TWO blockers

Both blockers were mine, both introduced by this change, and neither was reachable from any
contract or suite. They collapse to two root causes, and each carries a lesson.

> ⚠️ **`!hasFigures(it)` IS NOT "this row has been settled".** A row can compute, honestly and
> successfully, to 0/0/0/0 — a zero-macro saved food is trivially reachable (`ماء`, `شاي`,
> and the shipped presets `كولا دايت` and `كرياتين` are all zeros; `DB.foods.add` requires only
> a name). My first guard on the `trySave` sweep tested `!hasFigures`, so such a row was armed,
> settled at zero, re-entered `trySave` through `finishSaveIfWanted(true)`, and **looped**.
> Measured before the fix: 7 toasts in 6 seconds, the save button frozen on «سيُحفظ بعد الحساب»,
> the recipe unsaveable — and on the AI variant **66 model calls a minute** against the shared
> daily quota, from a tab the user could simply walk away from. `NaN` reaches the same place
> (`Math.round('165 kcal')`) from an imported blob.

> ⚠️ **`parseGrams()` RETURNS null FOR TWO DIFFERENT STATES** — "no amount was given" and "an
> amount was given that is not grams". My no-weight branch keyed on `!g` and so treated
> «٣ حبات», «٢ كوب», «ملعقة زيت» — the wordings the amount field deliberately invites, and which
> v301 chose free text precisely to allow — as *no amount at all*, answering with ONE unscaled
> serving. «٣ حبات بطاطا» came out 90 kcal instead of ~400, tagged «محسوبة لهذا الوزن», flowing
> through `perServing` into the food log permanently. It fired on the ORDINARY weighted path,
> with no new gesture, for exactly the users who have saved foods. Ask about the STRING
> (`!String(qtyRaw||'').trim()`), never about what `parseGrams` did with it.

**The fix for both lives in ONE place.** `scheduleAuto` now owns the rule and the callers carry
no copy of it: `if (settled && (hasFigures(it) || it._auto)) return;`. The settled path is not
an edit — nothing about the row changed, the user just left it — so it may only start work that
has **never** been done. `it._auto` is truthy for every one of pending/sent/done/fail; the retry
and recompute buttons clear it to null first, which is exactly what lets them through. That one
line closes the loop, stops a focusout through N finished rows costing N calls, and stops a
save tapped twice from re-sending a request that is already in flight.

Verified by reproducing each blocker first and watching it stop: zero-macro row → no loop, 0
calls, an honest refusal; «٣ حبات بطاطا» → 1 call to the model, 400 kcal; «200 غ بطاطا» → 0
calls, 180 kcal offline (correctly scaled); focusout through a finished row → 0 extra calls.

**Known and deliberately NOT changed:** a genuinely zero-calorie ingredient (water) still cannot
be saved in a recipe — v301's named-zero guard refuses it. That is pre-existing, identical at
HEAD with a weight, and fixing it means changing what `rec_need_figs` is for. It is a separate
decision, not a side effect of this one.

### The rest day stops speaking slang

«خلي التطبيق يكون لهجة بيضاء خاصة لأهل الرياض — طلع لي البارح باللهجة العامية (صار خطأ)».

Measured before rewriting anything: ~1,070 Arabic strings are clean, and **one family** broke
ranks. `git log -S` on a known-bad string dated it to **v226**, not yesterday — he only SAW it
yesterday, because that screen appears only on a rest day.

> ⚠️ **A REGISTER CHANGE IS PER-SCREEN, NOT PER-STRING.** A later pass had converted HALF of
> v226's family — `rest_sheet_*` and `rest_min_*` became فصحى — and left the `anyway_*` block
> beside them in slang. So one screen spoke in **two voices at once**, which is more jarring
> than either voice alone, and is what finally produced the complaint. When converting, sweep
> every key the SCREEN renders.

A keyword scan would not have found this family — «حاس», «نشوفك» and «بقائمتك» match no common
marker list. What found it was `git log -S` on one known-bad string, then reading every Arabic
string that commit introduced.

Ten strings moved to the neutral register: «حاس إنك قادر اليوم؟» → «أتشعر أنك قادر اليوم؟»,
«ما في تمرين بقائمتك يشتغل على هذي العضلة» → «لا يوجد في قائمتك تمرين يعمل على هذه العضلة»,
«نشوفك بكرة» → «إلى الغد», «بكرة» → «الغد», «ما يتعب» → «لا يُجهد», «رجع» → «عاد». No key was
added or removed, so the dictionaries stay at parity and contract 5 is untouched. Both sheets
render in AR and EN with zero box overflow and no raw key on screen.

> **THE v226 DIALECT EXCEPTION IS REVOKED.** From 2026-07-30 a design spec's Arabic copy was
> pasted verbatim, dialect included, because asked directly the owner chose «طبّق المواصفة
> حرفيًا — باللهجة». He has reversed it: a spec supplies the MEANING and the tone, never the
> dialect. Every shipped Arabic string is translated into this register first.

### One measurement that corrects an earlier note

Asked why the background has no interaction, I measured rather than answered: THE EMBER (v321)
is intact and live. But the exposed void on Home measures **22.7%** at 329×687, not the **13%**
this file records — the conclusion is unchanged (it can only read in the gutters) but the number
was wrong. A real tab switch was also measured to fire **zero** `focusout` events, which is why
the new listener needs no `document.hasFocus()` guard; adding one would have been a dead line
with a false comment attached, which this project has reverted before.
## v335 — the run's order becomes four pure functions, with teeth

«انت شوف الافضل وطبق». The v334 note said splitting app.js by DOMAIN needs a designed boundary, so
that is deliberately not what this is. The better answer was the other thing that note named: the
largest function in the file, and the fact that **the logic deciding which exercise is on screen has
broken silently twice while every contract and every suite stayed green.**

| | |
|---|---|
| v307 | a swapped-in exercise moved to the END of the run; you finished on the one you replaced |
| v331 | «دائمًا» re-sorted the run under a positional cursor — the exercise just made permanent sat behind it and was **never reached**, while its neighbour was shown twice |

Neither was reachable from a test, because it lived inside `renderSessionRun`'s closure.

`runOrder`, `runReplace`, `runIdxAfterDrop` and `runSwapAllowed` are top-level now — plain arrays
in, plain values out, no DOM, no `DB`, no `viewContext`. `renderSessionRun` 847 → 828 lines; the
point is not the 19 lines, it is that the part that can be *wrong* is now the part that is *tested*.

### The test reads the shipped source

`scripts/test-run-list.js` pulls the four declarations out of `js/app.js` by name and runs them in a
bare `vm` context. **Nothing is copied into the test**, so it cannot drift from what the app
executes — and app.js is never evaluated whole (it touches `document` at top level), so no DOM shim
is needed. If a function is renamed or stops being top-level, the test fails on that, by name.

> ⚠️ **A passing test proves nothing until it can fail.** Eight mutations were written back into
> `js/app.js` — both shipped regressions and six plausible neighbours — and the suite was run
> against each. **8 of 8 caught**, and app.js restored byte-for-byte afterwards. A suite that
> survives its own bug being reintroduced is decoration.

The four, and what each refuses:

- **`runOrder(planIds, only, ordered)`** — the whole v331 fix in one expression. `runOnly` carries
  two meanings: a SELECTION from another screen has no order of its own (the plan orders it, with
  non-plan ids appended), while the run's OWN list, once `runListNow()` materialised it, **is** the
  order. The test asserts both, and asserts that the same input without the flag produces exactly
  the v307 defect — so the difference between the two is itself pinned down.
- **`runReplace(list, oldId, newId)`** — a substitute takes the POSITION of what it replaced; a
  drop closes the gap. Returns a NEW array, which one mutation exists to keep true.
- **`runIdxAfterDrop(idx, len)`** — stay on the position so the next exercise slides in; past the
  end step back one; an empty run is 0, never −1.
- **`runSwapAllowed(ids, oldId, newId)`** — the three states where «دائمًا» must not be offered:
  the slot no longer holds the old exercise, it ALREADY holds the new one (a write would duplicate
  rather than swap — reachable whenever `runOnly` has narrowed the run), and `oldId === newId`.

Verified live afterwards as well, because a pure function being right is not the same as the screen
being right: swap → stays in place, «دائمًا» → plan written and every exercise reached exactly once,
drop → the next slides in with the plan untouched, and a scrambled selection `[D, outsider, B]`
still comes out `B, D, outsider`. The owner's plan was restored byte-for-byte.

**Six Node suites now**, not five. `scripts/test-run-list.js` is the first one in this project that
tests app.js at all — every other suite exercises `storage.js`, `cloud.js` or the Worker.


## v334 — the catalog follows the translations out

«حسن الكود اكثر ومنظم اكثر». Same move as v333, on what the v333 note said was left:
`ICONS` (66 lines), `WORKOUT_TEMPLATES` (45), `EXERCISE_MUSCLES` (74), the two exercise-name maps
(150) and `FOOD_PRESETS` (235) — **570 lines of static data** that no view reads line by line and
that never changes at runtime. All six were referenced from **app.js only**, which is what made the
move mechanical rather than a refactor.

`js/catalog.js` holds them. Across v333 and v334 together:

| js/app.js | lines | KB |
|---|---|---|
| before v333 | 15,191 | 815 |
| after v333 (i18n out) | 13,260 | 698 |
| **after v334 (catalog out)** | **12,644** | **637** |

**17% of the lines and 22% of the bytes** left the file, and nothing about the app changed. Nine
`defer` scripts now, in the order i18n → catalog → cloud → storage → app → health → notify →
foodai → update, which contract 1 enforces.

**`icon()` deliberately stayed in app.js.** The icon SET is data; rendering one is code — the same
split as `t()` against `js/i18n.js`. A file called "catalog" that also contains a renderer is the
shape this was moving away from.

**Three contracts now read `js/catalog.js` instead of app.js** — the exercise-name maps agreeing
with each other and with the seeds (13), the seven glyphs duplicated in index.html and update.js
matching their masters (22), and every `icon('name')` in the scripts being a real key (23). Their
counts are unchanged: 73 seed exercises, 7 glyphs, 51 names against 54 keys.

Verified in a real browser, because every icon in the app now depends on a second file having
executed: all six globals visible from app.js's scope with their exact sizes (ICONS 54,
FOOD_PRESETS 219, EXERCISE_MUSCLES 72, EXERCISE_NAME_AR 73, WORKOUT_TEMPLATES 4), **all 54 keys
render non-empty svg content**, both back-compat aliases resolve, an unknown name still renders
empty exactly as documented, and six views paint with zero empty `<svg>` elements.

> My first check asserted `icon('dumbbell')` contains `<path` and it came back false — because that
> glyph starts with `<rect`. The assertion was wrong, not the code. Check every key for *content*,
> never one key for a particular element.

### What is left in app.js, and what it would cost

Pure data is now **0 lines**. What remains is genuinely views and router — 34 declared sections,
12,644 lines. The next largest thing is not data but a single function: **`renderSessionRun` at 847
lines**, followed by `openRecipeEditor` (484) and `renderHome` (483). Splitting app.js further means
splitting by DOMAIN — food, workout, settings — and those sections call freely across each other
through the shared global scope, so the boundary would have to be designed rather than measured.
That is a different kind of work from these two commits, and it should not be started by accident.


## v333 — the translations move out of js/app.js

«حسن من الكود عشان يتحسن القراف» — improve the CODE so the graph improves. The graph is a
measurement of the codebase, so the route to a better graph is a better-shaped source tree, not a
better-looking picture.

The graph was mined for structural defects and every candidate measured before acting. **Two of the
three leads were false**, which is the part worth keeping:

- **"83 functions in storage.js are never called."** The AST extractor does not see a call through
  an object literal (`DB.prefs.setTheme`), a handler binding (`el.onclick = fn`), or a
  `window.X = {…}` public surface — so most of its own "dead" list is alive. A source-level scan of
  all **256** top-level functions across the seven scripts found **zero** genuinely dead ones.
  (`$` and `$$` looked dead only because `$` is a regex anchor — my scan's bug, not the code's.)
- **"three helper names are defined in more than one file."** `pull`, `open` and `sync` — each in
  its own module namespace (`Cloud.pull` vs `Health.pull`). Correct as they are.

### What the measurement did find

| js/app.js | |
|---|---|
| total | **15,191 lines · 815 KB** |
| `I18N` (both dictionaries) | **1,931 lines · 115 KB — 13% of the lines, 14% of the bytes** |
| all pure-data blocks | 2,501 lines · 171 KB — 21% of the bytes |
| references to `I18N` inside app.js | **one**, in `t()` |

A dictionary is not a view and not a router, and this file is documented as being "ALL
views/rendering + the router". 1,931 lines of data in the middle of it is most of why this guide has
to tell readers to Grep rather than trust the file's shape.

`js/i18n.js` holds it now. **app.js: 15,191 → 13,260 lines, 815 → 698 KB.**

> ⚠️ **A top-level `const` in a classic script is NOT on `window` — but it IS shared.** It lives in
> the global LEXICAL environment, which every later classic script can read, so app.js's `t()` still
> resolves `I18N` — **only because i18n.js executes first**. It is the first of the eight `defer`
> scripts and contract 1 enforces that order. Verified in a real browser rather than assumed:
> `typeof I18N !== 'undefined'` from app.js's scope, 1073 keys in each dictionary, `t()` correct in
> both languages, switching both ways, `body[dir=rtl]` intact, and no raw key on screen.

Contract changes: the `JS` list gains `js/i18n.js` (first), contract 1's title says **eight**
scripts, and contract 5 reads the dictionaries from their own file. The key counts are unchanged —
937 literal keys + 12 prefixes, en 1073 / ar 1073 — which is the proof nothing was lost in transit.

**Still in app.js, measured and deliberately left:** `FOOD_PRESETS` (235 lines), the two exercise
name maps (150), `EXERCISE_MUSCLES` (74), `ICONS` (66), `WORKOUT_TEMPLATES` (45) — ~570 lines
together. Each is read by a contract that would have to move with it, and none is 13% of the file.
Worth doing as one `js/catalog.js` when there is a reason to touch them; not worth the contract
churn on its own.

## v332 — the two named boxes over the shopping list

«ليش ما نحطهم بخانه اسمها … عشان تكون ارتب»

The sheet's whole subject is the list, and its top third was not the list. Measured on the owner's
own data at 375×812 BEFORE anything was designed — these are the numbers the change is judged by:

| | before | after (shut) |
|---|---|---|
| top block | **212px** | **96px** |
| share of a 632px sheet | **34%** | **15%** |
| first shopping item at | y=**325**, past half the screen | y=**209** |
| his 6 items | needed a scroll | **all visible** |
| at 36 sources | ~20 rows, ~850px | **96px — unchanged** |

> ⚠️ **GROUPING ALONE MAKES IT WORSE.** Two headings *add* 2×44 + 2×8 = 104px to a block that is
> already too tall — 212px becomes ~316px, half the sheet. The heading has to be able to **CLOSE**.
> That is the whole design: a box without a lid is not a box.

**Which box is open is DERIVED FROM THE LIST, once, at render** — `const srcOpen =
!DB.shopping.get().items.length`. An empty list is the one moment filling it IS the task, so وجباتي
opens itself and the pour stays **one tap**; a list with items on it is a list he came to read, so
both are shut. It is never re-read: `draw()` rewrites `#sl-list` only, so a box can never open or
shut under the thumb — and `sl_empty` is worded to be true in BOTH states, which is what lets
`draw()` stay untouched.

The two names are not new vocabulary: `tab_recipes` (وصفاتي) and `tab_bundles` (وجباتي) are the
literal tabs he already taps in `openSavedFoodPicker`. Both are passed as `t('…')` **literals** at
the call site so contract 5's usage scanner keeps counting them.

### Two traps, one of them already shipped

> ⚠️ **`[hidden]` DOES NOT HIDE AN ELEMENT THIS FILE GAVE A `display` TO.** An author `display`
> beats the UA `[hidden]` rule at any specificity. Measured live before writing the fix: a
> `[hidden]` `.sl-chips` computed `display: flex` and stood 22.5px tall. Without
> `.sl-chips[hidden] { display: none }` every "shut" box ships **wide open** — a no-op that looks
> delivered.

Looking for that trap found **its twin, live since v329**: `.cx-actions` is `display: flex` and
`.sl-foot` had no rule at all, so `foot.hidden = !items.length` had **never hidden anything** —
«امسح المشترى» and «أفرغ القائمة» rendered under an empty list. Measured (`hidden: true`,
`display: flex`, height > 0), then fixed with `.sl-foot[hidden] { display: none }`.

The third catch is one no contract can make: `sl_empty` read «اضغط وصفةً في الأعلى» — a string that
became a **lie** the moment the chips went behind a lid. The key still existed in both dictionaries,
so contract 5 stayed green. Only reading the string catches it. Now: «اختر من «وصفاتي» أو «وجباتي»
في الأعلى» — true whether a box is open or shut.

### Two details worth keeping

- `data-src` stays the index into the **FLAT** `sources` array (`map` then `filter`, never a
  per-group index) — the existing `[data-src]` handler indexes `sources[]` directly, so a
  per-group index would silently pour the wrong recipe in. That handler is untouched.
- The chevron is `arrowDown` rotated 180°, **not** a rotated `chevronRight`, and deliberately
  carries **no** `.icon-mirror`: the icon law in styles.css names the six glyphs that flip in
  Arabic and says in its own words that vertical arrows are not among them.

### The honest cost

Open, وجباتي is 272px — taller than the 212px he complained about. That is a state he opens
deliberately and shuts with one tap, not the state that greets him every time. And the chips keep
their ragged widths inside the box: ellipsising a long recipe name so it lines up with its
neighbours would break the first law — the box fits what is in it, you do not trim what is in it to
fit the box.

## v331 (2026-09-13) — the second decision, and three logs behind one button

«ابني الثنتين الاخيرات بشكل احترافي سلس» — the two features the owner picked out of a shortlist.

### 1. A swap can now be made permanent, afterwards

A swap in the guided run has always been TODAY-ONLY: it edits `runCtx.runOnly`, an in-memory list
that dies with `viewContext`. But «الجهاز مشغول» is rarely a one-day fact, and the only way to make
it stick was to leave the run, open Program, and edit the rotation by hand.

**The decision is offered AFTER the swap, not before it.** A "and for good?" dialog in the chooser
would put a commitment in front of someone mid-set; the confirmation toast carries «دائمًا» as an
action instead. One tap takes it, ignoring it lets it expire in 8s, and the workout never stops
either way.

- **The slot is resolved at ACTION time, never captured.** The toast outlives the render that raised
  it, and between the swap and the tap the plan can be edited on another device and pulled in.
- **It writes through `DB.plan.setSlotExercises(i, ids)`** — the narrow slot API — because
  `setRotation()` rebuilds the plan object field by field and erases every field it is not handed.
  `i` comes from `cycle.indexOf(workoutForDate(D))`, which is sound because `workoutForDate`
  returns the live cycle element (the same idiom `renderSessionDay` already uses).
- **Three states are NOT offerable, and fall back to the plain toast:** a rest day or no plan
  (`workoutForDate` → null); the slot no longer holding the old exercise; and the slot ALREADY
  holding the new one — reachable when `runOnly` has narrowed the run, where a write would
  *duplicate* an exercise rather than swap it. All three measured against a live run.
- **The replacement takes the old exercise's POSITION**, because an exercise order is a session
  order. Survivors keep their `targets`; the departed exercise's prescription leaves with it and the
  newcomer inherits none of it — `normalizePlanTargets` already guarantees this, and
  `scripts/test-plan-import.js` now asserts it.
- The new exercise is added to the Train list, the same as the day editor's save: an exercise that is
  in the program but not in the list is scheduled and unfindable.
- **The toast is scoped to the account that raised it.** It is the only deferred *write handle* on
  the run screen — live for 8s and surviving navigation — so it follows the rule the convenience
  sheets and scoped undo already follow: a `Cloud.getLastUid()` captured at offer time, compared at
  tap time. Verified by swapping the uid under a live toast: the write is refused and the plan is
  byte-identical.
- `run_ex_today_only` was rewritten — it used to end "edit the rotation to change it for good",
  which is now false.

> ⚠️ **`scripts/test-plan-import.js` compares arrays as JSON, and that is not a style choice.**
> `DB` builds its arrays inside the `vm` realm, and `assert.deepStrictEqual` compares prototypes —
> two identical lists of strings are **not** deepEqual across realms. The failure looks like data
> corruption (both arrays print the same) and is not.

### 2. Quick log — the search sheet's empty state

Water, weight and a saved meal were **2, 4 and 6 taps** away, each on a different screen (weight's
card is below Home's fold). They are the three things logged most often and the three least worth
navigating for.

**It adds no new control.** `openUnifiedSearch()` is opened by the search button, which is the one
thing already in every screen's top bar, and the space under its field was blank — worse, any save
anywhere in the app fires `vault:save-state`, which re-dispatches `input` here, so an untouched
sheet would repaint itself as «لا توجد نتائج». The empty query has an answer now: +250 / +500,
الوزن, وجباتي — every one of them an existing component (`.cx-actions`, `.cx-stack .btn`, the
existing water/weight/meal APIs), and every one two taps from anywhere.

- **The launcher lives OUTSIDE `#cx-results`, in its own `#cx-quick`.** `#cx-results` is an
  `aria-live` region, and a live region is for results that arrive on their own — interactive
  controls inside one get the whole block re-announced on every tap and every background save.
  Results stay live; the launcher does not. One delegated listener, on a box that is never rewritten.
- **A water tap rewrites ONE number, never the block.** Replacing it destroyed the button under the
  user's thumb (measured: focus fell to `<body>` on every tap). `syncWaterNow()` is called from the
  tap *and* from the save-state repaint, so a cup logged on the Food screen still moves this number
  while the sheet is open.
- **The running total under the cups IS the confirmation.** A toast would sit on top of the two
  buttons that produced it, and the sheet stays open for a second tap. The `−250` undo comes across
  from the Food hero too: a mis-tap must not be fixable only by the navigation this feature removes.
- Weight and وجباتي simply call `openWeightSheet()` / `openSavedFoodPicker(todayISO(), null,
  'bundles')`: `openModal` rewrites `#modal-root`, so the search sheet is replaced, not stacked.
- **Measured at a keyboard-shrunk viewport (375×500):** the whole block, last button included, is
  visible without scrolling — so auto-focusing the search field costs nothing.


### What the pre-push review found

Thirty-four agents read the change before it reached a device; 29 findings, 13 confirmed after
adversarial verification. **Two of the confirmed ones I then measured to be wrong**, and both are
recorded here because the measurement is the useful part.

**HIGH — «دائمًا» re-sorted the live run, and the exercise it had just made permanent was never
reached.** Confirmed by walking a five-exercise run in the browser:

    before   start A → swap A→X → screen jumps to B → «دائمًا» → Next shows B AGAIN → C, D, E, end
                                                                 X is never displayed
    after    start A → swap A→X → screen stays on X  → «دائمًا» → Next shows B, C, D, E, end

> ⚠️ **`runOnly` carries TWO different meanings and they need different maths.** A *selection*
> (`navigate('session-run', {runOnly})`) is a set of ids chosen on another screen: it has no order,
> so the order comes from the plan with non-plan ids appended. **The run's own list**, once
> `runListNow()` has materialised it, IS the order — `replaceInRun` puts a substitute at the
> position it replaced, and a drop slides the next exercise into the gap. Re-deriving the second
> from the plan threw that position away.

`runCtx.runOrdered` distinguishes them. This also repairs a **pre-existing v307 defect**: before
v331 a swap already moved the new exercise to the END of the run and jumped the screen forward one.
And the drop path's comment — "the next exercise slides into it" — was a *lie* until this fix;
it now measurably does.

**MEDIUM — a write from the quick log never repainted the screen behind the sheet**, which invites
logging the same cup twice. `refreshCaller()` (`renderView(currentView)`; the sheet lives in
`#modal-root` and survives) now runs after each. Chasing it turned up **a pre-existing bug at a door
that has nothing to do with this feature**: logging 77.7 kg from Home's *own* weight card and closing
the sheet left the card still reading «سجّل وزنك». `openWeightSheet` refreshes its caller now, so
both doors are fixed.

**MEDIUM — the «دائمًا» button was a 31.5px target**, under the project's 44px floor, and it is the
only route into the whole feature. It gets a `::after` halo that grows **downward only**: while a
rest timer runs the toast clears `.run-nav` by just 7px, and a symmetric halo measurably started
stealing the run's own Next/Prev taps. Measured 44×61 in both geometries.

**LOW — a spent toast action stayed in the tab order.** `.toast.show .toast-action` already drops
`pointer-events`, and `showToast`'s `spent` flag refuses the handler — measured, a click after
expiry fires nothing. But a hidden toast is `opacity: 0`, not `display: none`, so the button stayed
*focusable*: a keyboard user tabbed to the end of the page and landed on an announced, invisible
"Undo". `hideToast` sets `tabIndex = -1` + `aria-hidden` now. Pre-existing for every Undo toast
the app has ever shown.

**LOW — the options sheet contradicted itself**, promising «لا يتغيّر برنامجك» four lines above a hint
that says it can. The subtitle is «لهذا اليوم، إلا أن تختار غير ذلك» now.

**Refuted by measurement — "hideToast never disarms the action, so the cancelled button still
rewrites the program."** It does not: after expiry the computed `pointer-events` is `none` *and*
the `spent` flag returns early, so a synthetic `.click()` fired the handler **zero** times. Only the
focusability half of that finding was real.

**Refuted by measurement — "the action toast covers the run's controls."** With a real live rest
timer the toast box overlaps `.run-nav` by 4px, but `#toast` is `pointer-events: none` and the
action button sat 7px clear, so no tap was ever stolen. Cosmetic, pre-existing, and left alone
rather than risking shared toast geometry for 4px.

## v330 (2026-09-13) — the shopping tick is the app's own square

«ليش المربعات بيضه مش نفس كل مربعات التم الي الاخرى في التطبيق البرتقاليه». Correct, and the reason
is worth keeping:

> ⚠️ **`accent-color` only paints a checkbox's CHECKED state.** An UNCHECKED native box keeps the
> browser's own chrome — white on this palette — so it reads as a foreign control beside
> `.run-set-done` and `.supp-toggle`. Every other native checkbox in this app
> (`.bundle-pick-row`, `.mf-keep`, `.plan-import-confirm`) has the same latent problem.

The box is now `appearance: none` and drawn to `.run-set-done`'s exact values — 26px, r8,
transparent until ticked, then `--accent` fill with an `--accent-ink` mark. Verified against a live
`.run-set-done.done`: same `rgb(255,106,0)` fill and border, same radius.

- **Transparent when empty, deliberately not `--surface-2`** — the reason `.run-set-done` documents:
  a filled empty box reads as a STATE rather than as an absence.
- **The mark is DRAWN** (two rotated borders), because an `<input>` cannot hold an `<svg>` — and
  keeping it a real checkbox is what lets the whole row stay a `<label>` target.
- ⚠️ **The global `input, select, textarea` rule sets `padding: 13px 14px`, and under `border-box`
  that padding is a SIZE FLOOR.** With `width/height: 26px` the box still came out **30×28**. Any
  input styled to a fixed small size in this app must zero its padding explicitly.

## v329 (2026-09-13) — the shopping list, rebuilt from its foundation

«عدل الميزه من اساسها جذريا خليها اسهل وابسط وتاخذ المكونات من وصفاتي». A judge panel scored three
rebuilds (343 / 337 / 333) and **three judges independently caught the same dangerous instruction in
the winner**: its "delete js/app.js 10099–10371" would have destroyed `openPreviousPrograms`,
`openPreviousProgramPreview` and `renderSettings`, which sit inside that span. Functions are deleted
BY NAME here, with an assertion that the neighbours survived.

### The measurement that decided the design

Taken from the owner's own live data before a line was written:

| | |
|---|---|
| recipes / meals | 3 / 7 |
| **shopping lists ever saved** | **0** |
| **ingredients carrying purchase data** | **0** |
| **ingredient IDs ever typed** | **0** |

**The quantity/unit/identity/preparation layer was never filled in once.** It existed so `combine()`
could merge, and `combine()` merged only on the one field nobody ever entered — so every row arrived
saying «تحتاج تحديد الكمية» and the feature was never completed. Five sheets became **one**.

- **One tap** from Food to a usable list; **two** to fill it from a recipe. There is no create, no
  list name, no list-of-lists. Recipes and meals are CHIPS that pour their ingredient names in.
- **Amounts are the recipe's own words**, carried as a caption and joined as text — «أرز · 200 غ +
  كوب». Never parsed, never scaled, never summed. That is v301's decision for `recipe.qty` applied
  one layer out. **A meal bundle has no `qty` field at all**, so it contributes names only; the old
  design treating that as an error is half of why it felt broken.
  > `combine()`'s old law — "never a name guess" — is a rule about ARITHMETIC: 500 g + 1 kg is wrong
  > unless you know the two rows are the same substance. Joining TEXT computes nothing, so a name
  > match is safe here for the first time. `DB.search.normalize` is the one normaliser.
- **A tick never moves its row and never enters undo history.** One class on one `<li>`, no redraw —
  the next unticked item stays where the eye already is. `changeSlice(..., remember = false)`:
  twenty ticks would otherwise flush «آخر التعديلات» of every change that matters.
- **Re-adding a name you already have un-ticks it** — you need it again.

### Two traps the panel missed, both caught by reading storage.js

> ⚠️ **`_validateBlob` REQUIRED `typeof list.name === 'string'`.** Dropping the list name would have
> made the blob fail validation, so a sync pull would refuse. The gate now permits every legacy
> field (`list.name`, `it.quantity`, `it.unit`) and requires none — a device on an older build still
> syncs the old shape into this row. Verified: legacy shape validates, new shape validates, a
> non-array `amounts` is rejected.
> ⚠️ **`hasUserData()` counts `shoppingLists.length`.** A list auto-created on first render would
> make a FRESH INSTALL read as "has data" and defeat the empty-device guard — the exact failure that
> guard exists to prevent. **The list is never materialised while empty**: `get()` returns a virtual
> one and writes nothing, and removing the last item drops it again. It stays `shoppingLists[0]`, an
> array of one, so all six blob registrations keep working untouched.

### What was deleted

`openShoppingLists`, `openShoppingDetail`, `openShoppingSources`, `openPurchaseEditor`,
`openShoppingEditor` — **195 lines**; `DB.shopping.preview/combine/save/remove/list`; the shopping
branch of the search index; the v322 purchase-ledger CSS; and **24 i18n keys × 2 dictionaries**.
> Contract 5 caught a real break while I did it: `cx_portion_unset` has a live call site in the meal
> editor and my line replacement had taken it as collateral. `cx_amount_hint` and `cx_name` are also
> still in use and were never candidates. **Never delete a key without grepping its `t()` sites,
> including the dynamic `t('cx_' + x)` families.**

### One more trap, in the CSS

`.sl-tick` is a `<label>` inside `.cx-stack`, and `.cx-stack label` sets `flex-direction: column` at
higher specificity — so the checkbox and the text **stacked** and every row stood 71px instead of 44.
`.cx-stack label.cx-row` already exists as the precedent for exactly this; the fix is the same idiom.
And `.rec-del`'s 44px `::after` halo pushed the sheet 4px wide (341 against 337), so the list carries
4px of inline padding to keep the halo inside.

## v328 (2026-09-13) — the last four, restored and corrected

These four were written as v323, then removed when the owner reverted that turn, and never made it
back into the shipped tree — v324's work was the review's findings, not these. Re-applied now, with
one of them corrected by what the review had since found.

- **Chained sheets lost focus entirely.** `openModal` captured its return-focus anchor AFTER
  `root.innerHTML` had already replaced the sheet that was open, so in a chain the captured node was
  detached one line earlier and `closeModal`'s `document.contains()` check handed focus to `<body>`.
  Captured BEFORE the rewrite now, and only from OUTSIDE `#modal-root`, so a sheet that opens a
  sheet returns to the control that started the chain. Verified: Food → Shopping → "new list" →
  close now focuses `[data-shopping]`.
- **The save centre's one action had zero margin on every side**, jammed between two hints — and
  `.settings-hint` carries `margin-top: -4px`, a pull-up meant for a hint that follows a control, so
  the trailing line was drawn 4px INTO the button. Now 18px above and 12px below.
- **The shopping editor's footer was four full-width slabs** with the one filled action buried
  third. The secondaries share a row and the primary keeps the width: **4 slabs → 1** (measured:
  164px each against a 337px Save).
- **`.cx-list`, and the correction that matters.** A list is not a form: `.cx-stack`'s 14px gap is
  the rhythm between FIELDS, so rows of the same kind floated apart. But the first draft applied it
  to BOTH list-shaped sheets, and the pre-push review caught what that did to the second one —
  > ⚠️ **`.cx-list`'s children MUST be borderless.** `.cx-list > :first-child` takes the top edge
  > off, at (0,2,0). On a child that carries its own border — `openShoppingLists`' rows are
  > `.btn-ghost`, `border: 1px solid var(--border)` at (0,1,0) — that leaves a rounded box with
  > left, right and bottom edges and an open top. It is applied to `openRecentChanges` only, whose
  > rows are borderless `div.cx-row`. Verified in the running app: first row `border-top: 0`, the
  > rest `1px`, 8px between, and every child genuinely borderless.

## v327 (2026-09-13) — the top bar leaves while you read

«البار هذا اذا نزلت خليه يختفي وما يطلع الا اذا طلعت فوق اخر شي». It goes on the way down and
comes back **only at the very top** — not on the way up, which is the stricter half of the spec and
the part a generic hide-on-scroll header would get wrong. Verified: hidden at 300, **still hidden at
120 on the way back up**, visible again at 0.

- **ONE listener, not twenty.** `.main` is the single scroll container all twenty views share, and
  exactly one `.vault-bar` is in the DOM at a time — so the state is a class on `.main` and whichever
  bar is mounted obeys it. `setupBarAutoHide()` is idempotent the same way `setupEmber()` is.
- **Passive and rAF-coalesced.** Scrolling is the gesture that decides whether this app feels
  smooth, so the handler never blocks it and never runs more than once a frame. It reads one number
  and toggles one class; no layout is forced.
- **`translateY`, not height or display.** It stays on the compositor, and a sticky element keeps its
  place in flow either way, so nothing below it reflows.
- **No view-change hook is needed, and I nearly added a fake one.** The first draft listened for a
  `vault:view` event that **this codebase never dispatches** — contract 7 ("every `vault:*` event is
  both dispatched and listened for") is what would have caught it. It is unnecessary anyway:
  `navigate()` restores each view's saved offset by WRITING `main.scrollTop`, which fires the same
  scroll event. When two views share an offset nothing moves, and the bar is already in the right
  state for it.

## v326 (2026-09-13) — one geometry for every cardio row

«عدل الابعاد وخليها متناسقه». Measured before touching anything, and the numbers named the fault:

| | owed row | settled row |
|---|---|---|
| category tile | 42 × 42 | 42 × 42 |
| **control** | **36 × 36** | **70 × 36** |
| **name column** | **217px** | **183px** |

A 34px difference between the two controls moved the name column between rows, so two rows of the
same kind did not line up. **Both controls are now the SAME SQUARE as the tile that opens the row**,
so a row reads `[42][name][42]` and every row is the mirror of every other — measured after: tiles,
controls, name columns and row heights all identical.

- The undo lost its «تراجع» for the same reason the check lost «سجّله». **The done state is still
  carried by text, never by colour alone**: «تم» sits in the meta line and the `.is-done` wash mutes
  the title and dims the tile. The accessible name still says the action and the activity
  («تراجع — جري»), which is what an icon-only control needs.
- The 44px tap target is preserved on a 42px control by `inset: -1px`, the same halo pattern every
  sub-44 control in this app uses.
- The title's 8px margin and the list's 12px were stacking into 20px above the first divider against
  12px of row padding below it. One 12px value now, so the rhythm above the list matches the rhythm
  inside it.

## v325 (2026-09-13) — every cardio is the same row, and the tick is the whole control

Two rounds of the owner's own feedback on the block v318 built, and both retired code rather than
adding it.

- **«هذي كلها كارديو ليش كذا منفصلين؟»** The lead cardio was a raised `.hero-card` and each queued
  one a raised `.data-row`, every one carrying its own `--elev-1` — so two things of the SAME kind
  sat in two unrelated boxes. Fixed in v324: the BLOCK is the one surface, everything inside is flat
  and divided by a rule.
- **«خلي تصميم المشي نفس الجري احلا»** — and having seen both shapes he chose the row. So the card
  form is **gone entirely**: one row shape, one height (measured: 68px each), sorted owed-first.
- **«وخلي علامه صح بدون كلمه سجله»** — the owed control is now the check ALONE, a 36px square with a
  20px glyph and the 44px halo every sub-44 control here carries. The word repeated what the tick
  already said and cost more width than the duration beside it. Its accessible name still says the
  action and the activity («سجّله — مشي»), because an icon-only button has no visible label to
  match. The settled control KEEPS its «تراجع»: that is a different action, and a second unlabelled
  glyph on the same row would be a riddle.

**What this deleted is the point.** The card form took `.cardio-task`, `.cardio-task-head`,
`.cardio-done-cta`, `.is-folding`, `.is-unfolding`, the `cardio-cta-in` keyframes and their
reduced-motion pair with it — styles.css lost 4.4KB — plus the `cardio_task_of` and
`cardio_task_scheduled` keys and the `cardio_mark_done` word.

> ⚠️ **And it retired the 180ms deferred render with them.** That fold was this app's first async
> render, and it is what let Home's handlers escape onto whatever view the user switched to inside
> the window (see v324). The repaint is synchronous again. The structural fix in `bindVaultAction` —
> scope to the element being rendered, never to `.view.active` — stays, because it is what makes the
> NEXT deferred render safe.

## v324 (2026-09-13) — what the pre-push review found, and one block instead of two boxes

A 74-agent adversarial review of the whole unpushed range (v316–v322) before it reached any device.
Two blockers, fourteen more confirmed, seven killed by refutation.

### The two blockers

- **`bindVaultAction` asked for "the ACTIVE view" instead of the view it was rendering.** Every view
  stays in the DOM, and v318 gave this app **its first DEFERRED render** (the cardio fold waits
  180ms) — so those two stopped being the same thing. Tick «سجّله» then switch to Program inside the
  window and Home's Settings handler was attached to **Program's** top-bar button: reproduced live,
  the dumbbell landed on Settings and pushed a junk history entry. It now takes the element being
  rendered, which kills the class for any future deferred render. The fold also bails if the user
  left Home, and the toast is raised immediately instead of 180ms later — deferred, it arrived after
  a `navigate()` that was meant to clear it, and a second tick could leave one toast describing the
  other row.
  > **A deferred render is a different animal from a synchronous one.** Anything that queries
  > `.view.active` from inside a render is correct only while renders are synchronous, and this app
  > is no longer that.
- **v322 broke the browser QA suite and "all five suites pass" was wrong twice.**
  `test-convenience-ui.js` fills `[data-quantity]`, which the purchase ledger now keeps
  `display:none` inside a collapsed well. That suite needs an external Playwright runtime, so it
  **skips silently** in ordinary runs. This is the SECOND time in one range the same blind spot hid
  a break (the first was `[data-my-meals]` in v316). **The honest claim for a normal run is four
  suites, not five** — `test-convenience-ui.js` is only exercised under Playwright.

### One block, not two boxes

The owner, on the Home cardio block: **«هذي كلها كارديو ليش كذا منفصلين؟»** — and he was right. The
lead cardio was a raised `.hero-card` and each queued one a raised `.data-row`, every one carrying
its own `--elev-1`, so two things of the same kind sat in two unrelated boxes. **Today's cardio is
one object, so it now gets one surface**: `.home-sched` is the card, and the lead cardio and the
rows are flat inside it, divided by a rule instead of by a gap. Measured after: exactly **one**
raised surface in the block.

### The rest

- «كارديو اليوم» lived inside the CARD, so ticking the last owed cardio removed the only heading on
  screen and left the settled strips labelled by nothing. It belongs to the block now.
- **WCAG 2.5.3 Label in Name**: visible «تمّ» against an accessible name of «سجّل إنجاز مشي» shares
  no word, so voice control could not address it — and «تمّ» collided with the «تم» the settled strip
  prints one row below, a state word doing an action's job. Both names start from «سجّله» now.
- An `aria-label` REPLACES an element's whole text, so labelling a favourited meal button silenced
  the item count and calories a screen reader otherwise reads from inside it. The label carries them.
- Every summary button in the purchase ledger took its name from the summary text, so all of them
  announced the same sentence and none said which ingredient it belonged to.
- `body:has(.toast.show) .modal` fired for EVERY toast, so an ordinary «تم الحفظ» resized an open
  sheet by 134px mid-interaction. Only an action toast is tall enough to reach a sheet's buttons and
  only it needs to stay reachable, so only it earns the reservation.
- `.link-btn` is ~28px of text reaching 44px through `inset: -6px -8px`, so the Food header's two
  links at `gap: 2px` had halos **overlapping by 10px** and the lower one won the shared strip — the
  bottom edge of «قوائم المشتريات» opened Food history. 14px of gap clears them with 2px to spare.

## v322 (2026-09-13) — the purchase editor becomes a ledger

The last and largest of the v316 review's findings, deliberately deferred then and closed now.
`openPurchaseEditor` was a spreadsheet: **four always-open labelled controls per ingredient**, so a
six-ingredient recipe put **24 controls** on one sheet and the names they belonged to were lost
among them.

It is the **v301 ingredient ledger's** shape now, and it reuses that component outright —
`.rec-row`, `.rec-line`, `.rec-sum`, `.rec-sum-t`, `.rec-sum-ic`, `.rec-more`, `.rec-f`, `.rec-cap`
are all inherited unchanged. **There is one ledger idiom in this app now, not two that merely
resemble each other.** Measured on a six-ingredient recipe: 6 rows of 86px, and **0 controls
reachable at rest** where 24 used to be visible.

- **Line 1 is the ingredient and what the recipe calls for** («أرز» · «200 غ»); line 2 is a
  READ-ONLY summary of the shopping amount that opens a well on tap. Closed, the summary carries
  the whole answer on one line — «500 غ · نيء · أرز أبيض» — so nothing has to be opened to read it.
- **`paint(row)` is the ONE writer of line 2**, derived from that row's own fields and nothing
  else, exactly as `updateSummary()` is in the recipe ledger. The line can never disagree with the
  well underneath it.
- **Three delegated listeners on the list, bound once** — the ledger's own rule. Editing a field
  repaints only its own summary, so nothing the user is typing into is re-rendered underneath them.
- **The well is two columns, not the recipe well's four.** That well holds four NUMBER inputs; this
  one holds two selects and a free-text id, and `.pur-f-id` spans the row because the id is the only
  free-text field here. `.rec-f` styles `input` only — the recipe well never had a select — so
  `.pur-row .rec-f select` matches it exactly, and sets `color` explicitly because a styled control
  that does not measured 2.23:1 here once before.
- **`cx_identity_hint` moved into the well**, where identity is actually set. It used to be the
  second of two asides stacked above the content before the user reached anything editable.
- The save path is unchanged: it still reads `[data-quantity]`, `[data-unit]`, `[data-identity]`
  and `[data-preparation]` out of each `[data-purchase]` row, and `originalText` still carries the
  recipe's own wording through. Verified end to end — `{quantity: 500, unit: 'g', ingredientId:
  'أرز أبيض', preparation: 'raw', originalText: '200 غ'}`.

## v321 (2026-09-13) — THE EMBER: the void answers the hand

«خلي الخلفيه السودا الي ورا يكون الها تفاعل منظر رائع بشكل سلس». A judge panel scored three
takes: react to the hand (308), to the day's progress (280), to scroll depth (258).

**The headline is not the winner. All three scored LOWEST on "can you even see it" — 56 / 42 / 42
— and three independent judges reached that separately.** Verified here rather than taken on
trust: the winner's own numbers put a 120ms tap at `rgba(255,138,48,0.0145)` over `#000`, which is
**rgb(4,2,1) — a 4/255 delta**. Beautiful, cheap, law-abiding, and invisible. The fix applied is
the owner-intent judge's: rise **700ms → 260ms** and dark peak **0.085 → 0.16**, which puts a tap
at rgb(19,10,4) and a held press at **rgb(41,22,8) — 4.35× the luminance of the brightest pixel
`--bg-grad` already paints** (measured rgb(13,7,3)). `--text-mute` over that peak still measures
**7.25:1**.

- **At rest it is exactly zero.** No finger on the glass means `opacity: 0` and nothing animating,
  so the void is byte-identical to v320. This is not an always-running animation.
- **The physics ARE the throttle.** The rise is LINEAR, so contact time and brightness are the same
  number — and a scroll fires `pointercancel` the instant Chrome claims the touch, so the single
  most frequent gesture in the app makes the LEAST heat. Nothing is sampled and nothing runs per
  frame: two class toggles and three custom-property writes per press. Those properties are written
  on the `.ember` LEAF, never on `.app` or `:root` — a custom property changed on `.app` invalidates
  style for every descendant that inherits it, which is hundreds of nodes on every touch.
- **`.ember-clip` stops at the nav's top edge, and that is not cosmetic.** `.bottom-nav` lives inside
  `.app` and carries `backdrop-filter: blur(24px) saturate(180%)`. A warm mass drifting under it
  would make the compositor re-rasterise that blur on every frame of every press — the same cost
  this project already deleted the per-card `backdrop-filter` layers for (v297). `down()` also
  returns early when a `.modal-overlay`, an open `.sheet-overlay` or the `.auth-gate` is up: behind
  an opaque gate the work is invisible, behind a blur surface it is expensive.
- **`isolation: isolate` on `.app` was verified against index.html, not assumed.** `.app` closes at
  line 117 while `#modal-root` (181) and `#toast` (182) are SIBLINGS at body level, so the subtree
  was already below them and isolating it traps nothing.
- **Physical `left`/`top`, never `inset-inline-start`.** The coordinate comes from pointer `clientX`,
  which is physical, so a logical property would mirror the ember away from the finger in Arabic.
- **Reduced motion gets no ember at all** — `setupEmber()` returns before it creates the element,
  because the global `0.01ms !important` clamp would turn this into a hard flash under every tap.
  The CSS rule is only the belt to that brace, for a user who flips the OS setting mid-session.

> ⚠️ **THE CEILING, measured, and worth knowing before anyone tries to make this grander.** The
> effect paints BEHIND the content, and **87% of the Home screen is covered by cards — only 13% of
> the shell is exposed void.** So any background effect in this app can only ever read in the
> gutters and the gaps between cards. That is not a flaw in this design; it is the budget every
> background effect here has to live inside. If more presence is wanted, the lever is the peak
> alpha in `--ember-grad`, not the mechanism.

## v318 (2026-09-13) — Home's cardio is a task card that shrinks when the task is paid

The owner's words: «مابدي خيار الكارديو كذا خليه قريب او نفس خيار ابدا التمرين لكن بدل ما
اضغط عليه وابدا التمرين لا ينحط عليه تم». A judge panel scored three shapes (323 / 310 / 289)
and the LITERAL one — the workout hero's exact size with «تمّ» on the bar — lost, scoring
highest on project law (87) and **lowest on "the day after" (62)**. The measurement is why:
the workout hero is 184px, and on a 375px phone the calories hero below it already ends 117px
past the fold. A third 184px card starts the calories card at 646px — entirely below it.

**THREE SIZES, ONE FAMILY, and the ladder between them IS the design.** CARD (owed, 145px) →
ROW (owed, queued, 68px) → STRIP (settled, 44px). Prime space under the workout hero stays
proportional to what is still owed. Measured through the whole cycle at 375×812:

| | block | calories card visible |
|---|---|---|
| before (v317) | 95px | 192px |
| owed — the card | 145px | 151px |
| done — the strip | **44px** | **252px** |

You pay 41px while you owe it and are repaid 60px when it is done, and the calories card never
goes below the fold — which the literal shape could not promise.

- **THE CARD IS ALWAYS "THE CARDIO YOU OWE NEXT" — exactly one, or none.** Everything else
  queues below at row weight, capped at 2 while a card exists (3 when none does). Height is
  bounded whatever the schedule holds, and `DB.cardioPlan.MAX` is 20. With more than one owed,
  the card's meta says «١ من ٢» so the card never pretends to be the whole day.
- **The `.section-title` is gone, and its job was inherited, not dropped.** A heading reading
  «كارديو اليوم» above one row saying «مشي · ٣٠ د» spent 26px to label a single item, and
  neither hero on this screen does that — each names itself in its own eyebrow. The identical
  key moved into the card's eyebrow; no string was added or deleted.
  > ⚠️ **The tick did NOT survive with it, and the attempt is worth recording.** v318 stood the
  > identity layer's device 5 (one bar of the mark) on end down the card's inline-start edge as
  > `.hero-card.cardio-task::before`. The owner's reaction was «ليش فيه خط برتقالي؟» — which is
  > the verdict: a mark that has to be explained has failed. It was also broken, and measurably
  > so: the bar was inset 12px top and bottom while the card's corner radius is 24px, so
  > `overflow: hidden` clipped it against the curve — **fully hidden 12px in, half visible at 16,
  > whole only at 24**. What shipped was a tapered stroke stuck to the edge. Removed in v320
  > (`content: none`). **When you inset a decoration along a rounded edge, the inset must be at
  > least the corner radius, or the curve eats its ends.** The identity layer already permits
  > going without: `.rot-section-title` deliberately does not take the tick either.
- **The radial glow is deliberately NOT inherited.** It marks the two NAVIGATIONAL heroes —
  cards that take you somewhere. This card completes in place. That, the 145-vs-184 height, and
  the size-M bar are what keep three stacked cards legible without it.
- **No plus glyph survives anywhere in the block**, on the card or the queued rows. A "+" in a
  square is what made the day's job read as "add something", which was the whole complaint.
  Both controls are labelled: «تمّ» filled while owed, «تراجع» outlined once settled.
- **The settled strip is not a ticked box.** A check sitting in a square still offers itself as
  something to tick. Four independent signals say "done" so colour is never alone: the word
  «تم» in the meta, the `.is-done` wash, the geometry (44 against 145), and an accessible name
  that says what pressing it DOES — «تراجع عن تسجيل مشي», not «تراجع».
- **It keeps `var(--elev-1)`.** Dropping the elevation was tempting (settled things recede) but
  `--surface-1` on `--bg` is ~1.08:1 in dark: with no border and no bevel the strip would have
  had no edge at all.
- **`--icon-accent: currentColor` on both controls is not optional.** The duotone `check` and
  `refresh` glyphs would otherwise resolve their accent leg to `--accent-text` and paint brand
  orange on a muted control — the exact `.supp-toggle.taken` failure recorded under v315.
- **The fold animates the button and nothing else.** It is the one element that genuinely ceases
  to exist; the icon, the name and the duration sit perfectly still and survive into the strip.
  The card is not replaced, it is de-boned. The icon is the continuity anchor — the one element
  present at all three sizes, in its own category colour, which is never orange. The write
  happens BEFORE the 180ms fold, so an interrupted teardown costs nothing but a repaint, and
  `prefers-reduced-motion` skips it entirely.
- **Swipe was asked for as an alternative («او») and deliberately NOT built.** It fixes neither
  half of the complaint (the control was the wrong size and the wrong verb; a full-width labelled
  bar fixes both), it has no affordance so the button must ship anyway, `app.js` has exactly one
  `pointerdown` listener in 14,800 lines, and "swipe right to complete" means the opposite
  physical motion to an Arabic and an English reader in an app that flips `dir` on a preference.
  A mis-swipe also writes a real `DB.cardio` row and can silently claim an unclaimed watch
  import. If it is ever wanted: gesture on `.cardio-task` only, ≥56px travel with ≤14px drift,
  `setPointerCapture` after the axis locks, either direction accepted, calling the same code path
  the CTA calls.
- The toast is direction-aware now (`cardio_sched_undone`); it used to say "logged" for an
  un-tick too. The `DB.cardioPlan` completion contract is untouched: ticking still CLAIMS an
  unclaimed same-type row rather than adding one, and un-ticking still never hard-deletes a row
  the tick did not create.

## v316 (2026-09-13) — the design pass, continued: 38 defects across the v312 sheets

v314 fixed the seven worst. This finishes the sweep the owner asked for
(«صلحهم كلهم»). Same method, and it is the only method that works here: **no test
in this project looks at design**, so every one of these was found by reading the
shipped files and then proved by measuring the rendered DOM.

**Two of the fifty-six "confirmed" findings were wrong, and measuring is what
caught them. Both are recorded so they are not re-opened:**

- **Positive `letter-spacing` does NOT break Arabic joins in this app.** The
  theory was sound — Arabic is cursive, forty-two label rules pair
  `text-transform: uppercase` (a no-op in a script with no uppercase) with
  +0.01em..+1px of tracking, and tracking a joined script should pull it apart. A
  42-selector RTL override and a contract to keep it honest were written, and
  then measured in the live browser: at 0.18em on 11px IBM Plex Sans Arabic, a
  12-character Arabic string grows by **1.98px** and the identical-length Latin
  string by **23.77px**. The delta is exactly `spaces × 1.98`; a single Arabic
  word of ANY length grows by **zero**. Blink applies letter-spacing at run
  boundaries, not between joined glyphs. The fix was a no-op with a false comment
  attached, so it was reverted. Contract count stays 31.
- **Arabic-Indic numerals in `pi_*` are the house style, not an anomaly.**
  `١٥ ميغابايت` was flagged as inconsistent. It is not: `username_rules` (٣–٢٠),
  `auth_pw_short` (٨), `last_7_days` (آخر ٧ أيام), the progression reasons and all
  219 `FOOD_PRESETS` Arabic serving strings (`١٠٠غ`) use them. Latin digits are
  for RENDERED figures (`.num`, JetBrains Mono); Arabic-Indic digits are for
  digits embedded in Arabic prose. Changing `pi_*` would have been the defect.

### What actually shipped

- **`t('delete') + '؟'` titled three confirm sheets** — an English word beside an
  Arabic question mark in the Arabic UI, naming nothing. One `delete_q` key, both
  scripts, all three sites.
- **The saved-foods picker's three `role="tab"` buttons carried no
  `aria-selected` and no `aria-controls`**, so the tablist announced three
  unselected tabs pointing at no panel. And its search box was built once, from
  the Foods tab, and never changed: standing on Recipes the empty field still read
  «ابحث عن أكل…». **`applyTab()` is now the one writer of every per-tab surface**
  (the `on` class, `aria-selected`, the placeholder, the new-button label) and both
  the first render and the click handler call it, so they cannot drift.
- **`.cx-stack .btn` set `white-space: normal` without `height: auto`.** `.btn`
  fixes its height, so a label that wrapped overflowed its own button. Measured: two
  lines (21px) still fit the 44px box; at three the text is 63px and spilled 9.5px
  past the button's edge, top and bottom. (`.cx-tools` went with it — THIS release
  moved its only user to `.header-links`; an earlier draft of this line credited
  v314, but `.header-links` does not exist in `4041fc5`.)
- **Six free-text fields in the convenience sheets had no `dir="auto"`** — the meal
  name, the list name, the item name, both ingredient-identity fields and the
  category. The recipe editor and the photo import set it on every such field; a
  Latin name typed into an RTL page put its punctuation on the wrong end.
- **The meal editor asked for a portion without ever saying what it was worth.**
  Each row now carries its own calorie figure under the name, patched in place on
  `input` — a redraw per keystroke would take the caret out of the field being
  typed in (verified: 130 × 3 → 390, focus retained). The portion control is
  `flex: 0 0 auto` so the NAME takes the leftover width instead of splitting it
  50/50 with a two-character number field (126px → 132px, and the long-name row
  no longer overflows).
- **`cx_amount_hint` was a muted `.settings-hint` in the meal editor and
  full-strength body text in the purchase editor** — the same sentence, two
  weights, and in the louder place it was the loudest line on the sheet, sitting
  above a second aside that was correctly muted. Measured after: both
  `rgb(176,166,158)`.
- **The shopping-sources sheet asked the user to choose sources and then listed
  none.** With no saved meals and no recipes it showed «اختر الوجبات أو الوصفات»
  over empty space, with «Review» (primary) above the only thing that could
  actually work. The instruction is now conditional, the empty state says why, and
  the blank-list button becomes the primary — and `#cx-shopping-preview`'s handler
  is guarded, because the button it binds is no longer always there.
- **Two accessible names were lies.** The servings field on each source row was
  named after the MEAL, so a screen reader repeated the row's own heading and never
  said what the number meant; and both preparation `<select>`s were named
  `cx_unspecified` — **the name of one of their own options** — so each announced
  itself as its default value. The servings and edit controls now name the field
  AND the meal; preparation is `<label>`-wrapped like its three siblings, which
  also gives it the visible caption it was the only control on those sheets to
  lack (measured: zero uncaptioned controls left in the purchase editor).

**Still open, and deliberately not attempted here:** `openPurchaseEditor` is still
a spreadsheet — four controls per ingredient in one flat stack. Rebuilding it onto
the v301 ingredient-ledger primitives (one summary line per row, a well that opens
on tap) is the right shape and is its own piece of work.

## v315 (2026-09-13) — scheduled cardio

"Schedule cardio in Program, tick it off on Home." Designed by a judge panel
(three shapes scored 262 / 256 / 213) and then attacked: 20 defects were found
against the winner and folded in before a line was written. `scripts/test-cardio-plan.js`
is the verification script — the project's form of TDD, per the deviation noted below.

- **`STATE.cardioPlan` is a TOP-LEVEL slice, deliberately not a field of `plan`.**
  The plan object is rebuilt from a literal in **seven** places, not the five named
  above: `defaultState`, both `migratePlan` branches, `plan.get()`'s fallback,
  `setRotation`, `clearAll` — **and `planSlot()`, which rebuilds every cycle SLOT on
  every load**. `setRotation` is the trap: adopting a template would silently delete
  a plan field it does not name, and "Clear plan" would take the cardio schedule
  with the lifting one. `shoppingLists` (v312) is the template for the six additive
  edits; the `hasUserData` line is mandatory, or a device whose only content is a
  schedule reads as "empty" to cloud.js and is pulled over with no rescue snapshot.
- **There is no second "done" store.** Completion is a real `DB.cardio` row carrying
  `planId`. That is what buys the streak, the week strip, the stat strip and the day
  ledger for free — a private done-map would have to be taught to every one of them.
- **Ticking CLAIMS an existing unclaimed row rather than adding one.** A walk
  imported from the watch on the same day, of the same type, is adopted. Without
  this, using the app after a watch-tracked walk guaranteed the minutes were counted
  twice with no way for the user to avoid it.
- **Un-ticking never hard-deletes a row the tick did not create.** Rows the tick
  wrote carry `planAuto: true` and are removed; a claimed row is merely UNCLAIMED,
  so an imported walk's minutes and calories survive.
- **The join is guarded on `entityIdSafe(r.id)`**, because `undefined === undefined`
  would let one imported walk tick every id-less row at once — and `_idsSafe` now
  refuses a `cardioPlan` row with no id rather than tolerating it.
- `forDate` builds its weekday with the **numeric** Date constructor.
  `new Date('2026-09-13')` parses as UTC and returns the previous day for every
  UTC+ user — the bug class this codebase has now hit five times.
- **Home stamps the rendered day into `data-iso` and checks it before writing.** A
  phone left on Home across midnight never fires `visibilitychange`, so the card can
  be painted for yesterday; it repaints instead of writing the wrong day. The row is
  re-read at CLICK time, never captured at render time.
- Home caps the list at 3 with done sunk to the bottom, and carries a `.section-title`
  — without a heading, two rows with a "+" between the hero and the calories card
  read as "add something", not "mark this done".
- `resolveCardioType` was nested inside `renderCardio` and is now module scope:
  Program and Home both render a cardio row, and a second copy would be an agreement
  between three call sites with nothing keeping them equal.
- ⚠️ **`.supp-toggle.taken` was missing from the identity layer's
  `--icon-accent: currentColor` list**, whose comment claimed "these six" while
  naming five. It fills with `--accent` while `--icon-accent` still resolved to
  `--accent-text` — the same orange in dark mode — so the short leg of the duotone
  check was painted orange on orange and the tick rendered as **a bare diagonal
  slash**. Live in Supplements ever since that toggle shipped; scheduled cardio
  reuses the control, which is how it finally surfaced. Verified after the fix:
  the leg resolves to `rgb(26,8,0)` on the `rgb(255,106,0)` fill.

## v314 (2026-09-13) — the design pass over v309–v313, and the iOS build that runs without a Mac

The owner's verdict on v309–v313 was «التصميم ما عجبني لكن الميزة عجبتني» — the features
were right, the design was not. All five feature test suites passed and all 31 contracts
held, because **no test in this project looks at design**. Every defect below was found
by reading the shipped files and measuring the rendered DOM.

**Three of them are one family, and that is the lesson worth keeping: v312 added its
features ON TOP of existing components without first asking whether the app already had
one.** A global search button was added beside a search button that already existed; a
new search field was hand-built instead of using `.search-wrap`; and new CSS was appended
under the banner that says not to append under it. Before adding a component, grep for it.

- **The v312 convenience CSS sat BELOW the identity-layer banner** — 18 declarations
  inside the region whose authority is pure source order. Exactly the v218–v227 drift that
  `styles.css`'s own banner exists to prevent. Moved above it, and **the move was proved
  inert the way v262's was**: 110 computed-style fingerprints across four sheets, of which
  103 were byte-identical and the 7 that changed were the intended token fix.
- **`--text-muted` does not exist in this project; the token is `--text-mute`.** It was
  used twice, so `.cx-stack label` and `.cx-result span` painted at full `--text`. Measured:
  `rgb(253,250,247)` where a real muted line is `rgb(176,166,158)`. Every field caption in
  My Meals / Shopping / Search / Recent changes had no hierarchy at all — which is most of
  what "crowded" looked like. **A CSS variable that does not exist fails silently**: the
  property is simply dropped and the element inherits. Grep the definition before using a token.
- **`.vault-bar` is `justify-content: space-between` and was built for TWO children.** The
  v312 search button made it three, so `space-between` distributed it into the middle of the
  bar — measured at 90px of dead space on each side on a 375px phone. Search and the
  screen's action now share a trailing `.vault-bar-actions` group, which also retires the
  `<span style="width:40px">` that only existed to balance the old layout.
- **The Program tab's bar action was a MAGNIFIER labelled `search_exercises`, and its
  handler is `navigate('exercises')`** — it never searched anything; it opens the exercise
  browser, which titles itself `t('train')`. So it both lied about itself and put a second
  magnifier beside the global one. It is `icon('dumbbell')` / `t('train')` now. The
  duplication was always there; grouping the bar is what made it visible.
- **`openUnifiedSearch` was the only search in the app not using `.search-wrap`** (the
  exercise browser, food picker, exercise picker and swap chooser all do). It had a CAPTION
  above an empty box reading «تمرين أو وجبة أو YYYY-MM-DD» — a format token shown to a user.
  Rebuilt on the shared component: inline magnifier, placeholder, no caption, zero new CSS
  (`.search-wrap` already mirrors the icon for RTL via `inset-inline-start`). The date format
  moved to `cx_ambiguous`, which appears only when an ambiguous date is actually typed.
- **The meal card carried four controls and was forced to wrap** — 179px of buttons in a
  335px card, so v312 added `flex-wrap: wrap` rather than reduce it, and every card stood
  115px tall. It is one row again (measured 66px, `nowrap`): the NAME is a `<button>` that
  opens the editor, plus portion and add. **DELETE moved into `openMealEditor`, which had
  none** — it used to sit 8px from the button that LOGS the meal. Same shape the v301
  ingredient ledger settled on.
- **`apple-touch-icon` pointed at an SVG, and iOS does not support SVG for it** — Safari
  ignores it and puts a SCREENSHOT OF THE PAGE on the Home Screen. `icons/apple-touch-icon-180.png`
  is rendered from `icon.svg` onto an opaque black tile (iOS applies its own squircle mask and
  does not expect alpha). `rel="icon"` stays SVG for desktop.
  > The first attempt wrote a CORRUPT file: the base64 was damaged in transit and the IDAT
  > chunk's CRC was bad. **The browser did not error — it rendered the icon fully
  > transparent.** Caught only by reading the bytes. If an image is ever generated this way
  > again, verify the PNG's own chunk CRCs and defilter the rows before trusting a pixel
  > count — raw IDAT bytes are per-row deltas, not pixels, so a naive read reports nonsense.

### The plan is rebuilt in SEVEN places, not five — and `planSlot` is the dangerous one
The "FIVE places rebuild the plan" note above is **half stale and half incomplete**, and
both halves matter:
- `migratePlan`'s ROTATION branch was fixed in v298 to spread (`...plan`), so an unknown
  TOP-LEVEL plan field now survives a load. The load path is no longer where data dies.
- But **`planSlot()` (storage.js) rebuilds every cycle SLOT field by field with no spread,
  and `migratePlan` runs it on every slot on every load.** Anything attached to a rotation
  slot that `planSlot` does not enumerate is erased silently, everywhere, forever. `targets`
  survives only because v309 added it to `planSlot` explicitly.
- The remaining write sites that rebuild from a literal and preserve nothing are
  `setRotation`, `clearAll`, `defaultState`, `plan.get()`'s fallback and `migratePlan`'s
  legacy branch. **`setRotation` is the trap**: adopting a template would silently delete any
  plan field it does not name.
- Practical rule: **new per-user data that is not part of the rotation belongs at the TOP
  LEVEL of the blob, not inside `plan`.** `shoppingLists` (v312) is the template — 6 additive
  edits (defaultState, the loadState presence backfill, the array-shape loop, `_validateBlob`,
  `_idsSafe`, `hasUserData`), none of which can erase anything. The `hasUserData` line is
  mandatory, not optional: without it a device whose only content is that field reads as
  "empty" to cloud.js, gets pulled over with no rescue snapshot, and is refused a push.

### iOS builds in CI now — no Mac, no Apple account, no signing
`.github/workflows/ios-build.yml` builds the app for the simulator on **`macos-26`** and
uploads the `.app`. The runner is pinned, and pinned to 26 on purpose: since **28 April
2026** App Store Connect refuses any upload not built with Xcode 26 against the iOS 26 SDK,
so an older runner would prove the app compiles against an SDK Apple will not accept.
Never `macos-latest` — that label moves on Apple's schedule.
- **The run log needs repo-admin rights** (the REST logs endpoint answers 403 to everyone
  else), so `scripts/ci-step.sh` re-emits any failure as a GitHub `::error::` **annotation**,
  which IS public on a public repo (verified: logs 403, `/check-runs/<id>/annotations` 200).
  Every stage is its own step so the step NAME alone locates a failure.
- Three defects it exposed, all the same shape — a file that exists and is invisible to the
  thing that consumes it: **there was no shared scheme at all** (Xcode writes the automatic
  one into `xcuserdata`, which is per-user and gitignored, so `xcodebuild -scheme App` could
  never have worked on any other machine); and `PrivacyInfo.xcprivacy` plus both
  `InfoPlist.strings` were tracked but **not referenced in `project.pbxproj`**, so Xcode would
  have built an app without them — App Store Connect refuses an upload with no privacy
  manifest, and every Arabic permission prompt would have been English.
- CI reads the BUILT `.app` for the privacy manifest, the web bundle and `ar.lproj` — not the
  source. This project has shipped an Android icon three times that was right in source and
  wrong in the binary.
- **A simulator build cannot run on a real iPhone** (unsigned, simulator slice). The free
  route onto a phone today is the PWA: Safari → Share → Add to Home Screen. A native install
  needs either the $99 Apple Developer Program (then CI → TestFlight) or self-signed
  sideloading; both are the owner's decision and neither is code.
- `scripts/sync-ios.js` must never apply `shell: true` to `process.execPath`: Node's own path
  on Windows is `C:\Program Files\nodejs\node.exe` and cmd.exe splits it at the space. The
  shell is for the `.cmd` shim only.

## Everyday convenience features (v312)

- `docs/USER_CONVENIENCE_IMPLEMENTATION.md` records scope and validation. Keep all original iOS work separate.
- `changeSlice` in storage.js owns scoped rollback and ephemeral Undo. `DB.undo.list/apply/clear` bounds history by age/count/size, verifies account and expected after-state, and is cleared on reload/logout. Feature transactions refuse when another tab changed the stored bytes. Do not restore a whole blob to undo one food or set.
- Meals use `DB.mealBundles.update/log` and `DB.foodLogs.addMany`: one write, snapshot nutrition, explicit portion/date and operation deduplication. Recipes also edit in one write. `purchase` metadata is separate from nutrition math.
- `DB.shopping` stores optional `shoppingLists` in the existing blob; unknown quantities stay unknown. Merge only an explicit ingredient identity with compatible units/preparation. Existing lists are snapshots, not live recipe references.
- `DB.search` derives bounded local results on demand; no query history or persisted index. Modal results verify their owner and refresh on save. Use the real route contexts (`exercise-detail.exerciseId`, `foodlog.foodLog.date`).
- `Cloud.listPlanHistory/readPlanHistory/checkPlanRestoreVersion` use existing own-row history, metadata first. Program restoration verifies references/current plan/catalog/version, snapshots before mutation, and changes only plan plus explicitly recreated exercise definitions.
- Conditional push errors no longer fall back to unconditional upsert. Unknown versions insert only; force-upsert is reserved for explicit conflict resolution. Do not reintroduce fallback overwrite.
- Verification: `test-convenience.js`, `test-convenience-cloud.js`, and `test-sync-status-ui.js` (which invokes `test-convenience-ui.js`). Browser/cloud faults use isolated synthetic data. The opt-in live probe was refused by Turnstile (600010), created no accounts, and is not a completed production RLS audit.

## Save center (v310)

- Settings owns one Saving & sync center. `saveCenterModel` maps storage/cloud outcomes; `updateSaveCenter` patches its text and actions. Save/sync events are coalesced without polling or extra network requests.
- `DB.saveState()` returns a copy of the latest local write outcome. `writeStore` keeps its boolean contract; `save`/`saveLocal` return the outcome. This does not make legacy mutators transactional: undo and rollback are separate work.
- `Cloud.syncState()` preserves linked/dirty/stamp/version and adds status/online/confirmedAt. Runtime outcomes are account-scoped; durable dirty/version markers remain authoritative. Conflict resolution updates the center too.
- The center covers records, not separate exercise-photo backups. No schema, SQL, Worker, or application dependency changes. Scope and verification: `docs/SAVE_CENTER_PHASE_1.md`; tests: `scripts/test-sync-status.js` and optional `scripts/test-sync-status-ui.js` (external Playwright runtime).

## Photo schedule import (v309)

- Entry: **Program → Edit cycle → Import a workout photo** (`openPlanImageImport`, app.js). Pick/capture one JPG/PNG/WebP image, explicitly read, then review names, matches, sets, rep/duration text, notes and weekdays. Up to 14 workouts × 20 exercises. Exact bilingual matching only; ambiguous/unmatched names require choosing a library exercise or explicitly adding a custom one. Append is the default for an existing cycle; replacement requires a checkbox and preserves logged sessions.
- `FoodAI.analyzePlanImage` uses `mode: 'workout-plan'` on the existing Worker, with the same auth and daily budget. The Worker owns the fixed transcription prompt; client text and instructions in the photo are not trusted. An older Worker response fails explicitly. The photo is compressed locally, never persisted in the blob or photo side store, and the request is cancelled on dismissal/timeout.
- **Targets are not history.** Optional `cycle[i].targets[exerciseId] = {sets: number|null, reps: string, notes: string}` belongs to a particular cycle slot. `planSlot`/`normalizePlanTargets` preserve it through migration and rotation replacement, and prune removed IDs. The guided run displays the reviewed targets and starts fresh planned rows empty/unchecked. It never logs targets automatically or changes existing sessions. Targets remain editable from the cycle card.
- `DB.plan.importImagePlan` writes the cycle and new exercises atomically, restores the old in-memory state if storage fails, and refuses a stale review if the plan changed. All draft edits are transient until explicit save. Do not create custom exercises during analysis/review.
- Verification: `node scripts/test-plan-import.js`; `node scripts/preview-plan-import.js` is a **loopback-only synthetic QA environment** using the real UI and Worker with mocked auth/model responses. It must never replace production auth. Detailed scope and deployment status: `docs/PLAN_PHOTO_IMPORT.md`.

