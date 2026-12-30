// Behavioural checks for the Claude connector's data layer and wire
// (backend/docs/MCP-DESIGN.md §5): DB.inbox in js/storage.js — the ledger
// slice, cleanInbox, applyBatch, the house Undo and markUndone, trim — and the
// connector wrappers in js/cloud.js, against a stub client. Node built-ins
// only; the real storage.js and cloud.js run in the vm harness of
// test-sync-status.js. No account, no network, no personal data.
// Run: node scripts/test-inbox.js
//
// What is held: every operation is untrusted data and is validated again here;
// the effect and its ledger entry are ONE save(); the same operation twice
// applies once; an undone or refused one is never applied again; a weigh-in is
// written only for a day that has none; a write that fails but may pass later
// writes nothing and ledgers nothing; an operation dated past this device's
// tomorrow is skipped alone (not written, not ledgered) while the rest of its
// batch is applied; a rebuild of the same blob keeps the ledger and a
// replacement takes the incoming blob's ledger as it is; a ledger alone is not
// user data, and another account's ledger never goes up into a new account's
// row; the wrappers never throw and answer the typed shapes, and a pull that
// never answers ends as a typed failure; logout sweeps the two device keys.
'use strict';
const assert = require('node:assert/strict');
const vm = require('node:vm');
const nodeCrypto = require('node:crypto');
const { context } = require('./test-sync-status');

const json = (v) => JSON.stringify(v);
// Values from the vm context are built from ITS Array and Object; strict
// deepEqual compares prototypes, so both sides go through JSON first.
const plain = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const deq = (got, want, msg) => assert.deepEqual(plain(got), plain(want), msg);
const uuid = () => nodeCrypto.randomUUID();
const AT = '2026-12-20T09:15:00.123456+00:00';
const KINDS = ['food.add', 'water.add', 'weight.set'];
let cases = 0;

// One isolated app: cloud.js + storage.js, the store's writes counted.
function app() {
  const h = context(), DB = h.c.DB;
  const run = (code) => vm.runInContext(code, h.c);
  const today = run('todayISO()');
  const day = (n) => run(`addDaysISO(${json(today)}, ${n})`);
  let writes = 0;
  const ls = h.c.localStorage, setItem = ls.setItem;
  ls.setItem = function (k, v) { if (k === h.keys.store) writes++; return setItem.call(this, k, v); };
  const S = () => JSON.parse(run('JSON.stringify(STATE)'));
  const stored = () => JSON.parse(h.values.get(h.keys.store));
  const apply = (ops) => plain(DB.inbox.applyBatch(ops));
  const client = h.c.supabase.createClient();
  return { h, DB, run, today, day, S, stored, apply, client, writes: () => writes, resetWrites: () => { writes = 0; } };
}
const food = (date, items, more) => ({ id: uuid(), op: 'food.add', payload: { date, items, ...(more || {}) }, created_at: AT });
const water = (date, ml, more) => ({ id: uuid(), op: 'water.add', payload: { date, ml, ...(more || {}) }, created_at: AT });
const weight = (date, kg, more) => ({ id: uuid(), op: 'weight.set', payload: { date, kg, ...(more || {}) }, created_at: AT });
const item = (name, calories, more) => ({ name, calories, ...(more || {}) });

async function run() {
  // ------------------------------------------------------------ cleanInbox
  {
    const a = app();
    const clean = (v) => plain(a.run(`cleanInbox(${json(v)})`));
    deq(clean(null), { applied: [] }, 'a missing slice becomes the empty ledger');
    deq(clean([]), { applied: [] }, 'an array is not a slice');
    deq(clean({ applied: 'x', keep: 1 }), { keep: 1, applied: [] }, 'a non-array list becomes empty; unknown slice fields ride through');
    const got = clean({ applied: [
      null, [1], 7, { id: '<img>', at: AT, o: 'applied' }, { at: AT, o: 'applied' },
      { id: 'a1', at: AT, o: 'applied', extra: 'kept' },
      { id: 'a1', at: AT, o: 'undone' },
      { id: 'b2', at: AT, o: 'lost' },
      { id: 'c3', at: 5, o: 'refused', c: 99 },
      { id: 'd4', at: AT, o: 'undone', c: 'x'.repeat(41) },
      { id: 'e5', at: AT, o: 'refused', c: 'bad_text' },
    ] });
    deq(got, { applied: [
      { id: 'a1', at: AT, o: 'applied', extra: 'kept' },
      { id: 'b2', at: AT, o: 'refused' },
      { id: 'c3', at: '', o: 'refused' },
      { id: 'd4', at: AT, o: 'undone' },
      { id: 'e5', at: AT, o: 'refused', c: 'bad_text' },
    ] }, 'records with a safe id only; a repeated id keeps its first entry; an unknown outcome is kept as refused; a bad code is dropped; unknown fields ride through');
    assert.equal(json(clean(got)), json(got), 'a clean ledger comes back byte for byte (a load that changes nothing writes nothing)');
    const many = { applied: Array.from({ length: 600 }, (_, i) => ({ id: 'id' + i, at: AT, o: 'applied' })) };
    const capped = clean(many).applied;
    assert.equal(capped.length, 500, 'the ledger keeps at most 500 entries');
    assert.equal(capped[0].id, 'id100', 'the NEWEST 500 by order are kept');
    // the blob gate: the object list refuses a slice of the wrong type; a malformed list is normalised
    assert.equal(a.DB._validateBlob({ exercises: [], inbox: [] }), false, 'an array inbox is refused like any slice of the wrong type');
    assert.equal(a.DB._validateBlob({ exercises: [], inbox: 'x' }), false, 'a string inbox is refused');
    const blob = a.run(`(function () { const b = { exercises: [], inbox: { applied: [{ id: 'ok1', at: ${json(AT)}, o: 'applied' }, { id: 'bad id', o: 'applied' }] } }; return { ok: DB._validateBlob(b), inbox: b.inbox }; })()`);
    assert.equal(blob.ok, true, 'a malformed entry is not worth refusing a pull');
    deq(blob.inbox, { applied: [{ id: 'ok1', at: AT, o: 'applied' }] }, '_validateBlob normalises the ledger (cleanInbox)');
    assert.equal(a.DB._validateBlob({ exercises: [] }), true, 'a blob without the slice is still valid');
    // loadState: an older blob is backfilled; a malformed one is normalised
    const old = a.S(); delete old.inbox;
    a.h.values.set(a.h.keys.store, json(old));
    a.run('reloadState()');
    deq(a.S().inbox, { applied: [] }, 'an older blob loads with the empty ledger');
    const bad = a.S(); bad.inbox = { applied: [{ id: 'k1', o: 'gone' }, 'junk'] };
    a.h.values.set(a.h.keys.store, json(bad));
    a.run('reloadState()');
    deq(a.S().inbox, { applied: [{ id: 'k1', o: 'refused', at: '' }] }, 'loadState normalises the ledger');
    cases += 13;
  }

  // ------------------------------------------------------------ applyBatch: every op, every field
  {
    const a = app();
    const d0 = a.today, d1 = a.day(-1);
    // food.add: rows built field by field
    const f = food(d0, [item('  Chicken rice ', 650, { protein: 40, carbs: 70, fat: 18 }), item('Laban', 120)]);
    const r = a.apply([f]);
    deq(r.applied, [{ id: f.id, op: 'food.add', date: d0 }], 'food.add is reported applied with its day');
    deq(r.refused, [], 'nothing refused');
    assert.equal(r.ok, true); assert.equal(r.retry, false); assert.equal(r.changed, true);
    assert.ok(typeof r.undoToken === 'string' && r.undoToken, 'an applied effect offers the house Undo');
    const rows = a.S().foodLogs[d0];
    assert.equal(rows.length, 2, 'one row per item');
    deq(Object.keys(rows[0]), ['id', 'name', 'calories', 'protein', 'carbs', 'fat', 'servings', 'source', 'operationId', 'addedAt'], 'a row has exactly the named fields, in order');
    deq({ ...rows[0], id: 0, addedAt: 0 }, { id: 0, name: 'Chicken rice', calories: 650, protein: 40, carbs: 70, fat: 18, servings: 1, source: 'claude', operationId: f.id, addedAt: 0 }, 'the row: trimmed name, the figures, servings 1, source claude, the operation id');
    deq({ p: rows[1].protein, c: rows[1].carbs, f: rows[1].fat }, { p: 0, c: 0, f: 0 }, 'absent protein/carbs/fat default to 0');
    assert.equal(rows[0].addedAt, new Date(AT).toISOString(), 'addedAt is the operation time (when he said it)');
    assert.notEqual(rows[0].id, rows[1].id, 'each row has its own id');
    deq(a.S().inbox.applied, [{ id: f.id, at: AT, o: 'applied' }], 'the ledger entry: id, the server created_at, applied');
    // water.add adds to the day
    a.DB.water.add(d1, 250);
    const w = water(d1, 500);
    deq(a.apply([w]).applied, [{ id: w.id, op: 'water.add', date: d1 }], 'water.add applied');
    assert.equal(a.DB.water.get(d1), 750, 'water ADDS to the day total');
    // weight.set on an empty day
    const g = weight(d1, 80.3);
    deq(a.apply([g]).applied, [{ id: g.id, op: 'weight.set', date: d1 }], 'weight.set applied');
    deq(a.S().bodyweight.filter((e) => e.date === d1), [{ date: d1, kg: 80.3 }], 'a weigh-in for a day that had none');
    // repeat is tolerated as a boolean
    const rp = water(d0, 250, { repeat: true });
    assert.equal(a.apply([rp]).applied.length, 1, 'a boolean `repeat` key is tolerated');
    cases += 16;
  }

  // ------------------------------------------------------------ the validation branches
  {
    const a = app();
    const d = a.today;
    const refusedAs = (op, code, msg) => {
      const before = json(a.S().foodLogs) + json(a.S().water) + json(a.S().bodyweight);
      const r = a.apply([op]);
      deq(r.refused, [{ id: op.id, op: KINDS.includes(op.op) ? op.op : null, code }], msg);
      assert.equal(r.applied.length, 0, msg + ' (nothing applied)');
      assert.equal(json(a.S().foodLogs) + json(a.S().water) + json(a.S().bodyweight), before, msg + ' (nothing written)');
      deq(a.S().inbox.applied.find((e) => e.id === op.id), { id: op.id, at: AT, o: 'refused', c: code }, msg + ' (ledgered refused, with its code)');
      cases++;
    };
    refusedAs({ id: uuid(), op: 7, payload: { date: d, ml: 250 }, created_at: AT }, 'bad_op', 'an op that is not a string');
    refusedAs({ id: uuid(), op: 'food.remove', payload: { date: d }, created_at: AT }, 'unknown_op', 'an unknown op');
    refusedAs({ id: uuid(), op: 'water.add', payload: [d, 250], created_at: AT }, 'bad_op', 'a payload that is not an object');
    refusedAs({ id: uuid(), op: 'water.add', payload: null, created_at: AT }, 'bad_op', 'a null payload');
    refusedAs(water(d, 250, { note: 'x' }), 'bad_op', 'an extra payload key (exact key set)');
    refusedAs({ id: uuid(), op: 'water.add', payload: { ml: 250 }, created_at: AT }, 'bad_op', 'a missing date key');
    refusedAs({ id: uuid(), op: 'weight.set', payload: { date: d }, created_at: AT }, 'bad_op', 'a missing kg key');
    refusedAs(water(d, 250, { repeat: 'yes' }), 'bad_op', 'a repeat that is not a boolean');
    refusedAs(water('2026-02-30', 250), 'bad_date', 'an impossible date');
    refusedAs(water(20261220, 250), 'bad_date', 'a date that is not a string');
    refusedAs(water('20-12-2026', 250), 'bad_date', 'a date in another shape');
    for (const ml of [49, 3001, 50.5, '500', -250, null]) refusedAs(water(d, ml), 'bad_number', 'water ml ' + json(ml));
    for (const kg of [19.9, 400.1, 80.25, '80', null]) refusedAs(weight(d, kg), 'bad_number', 'weight kg ' + json(kg));
    refusedAs(food(d, []), 'bad_items', 'no items');
    refusedAs(food(d, Array.from({ length: 11 }, () => item('Egg', 70))), 'bad_items', 'eleven items');
    refusedAs(food(d, 'Egg'), 'bad_items', 'items that are not a list');
    refusedAs(food(d, [null]), 'bad_items', 'an item that is not an object');
    refusedAs(food(d, [item('Egg', 70, { servings: 2 })]), 'bad_items', 'an extra item key (never spread: servings is not his to send)');
    refusedAs(food(d, [{ name: 'Egg' }]), 'bad_items', 'an item without calories');
    refusedAs(food(d, [item(42, 70)]), 'bad_items', 'a name that is not a string');
    refusedAs(food(d, [item('', 70)]), 'bad_text', 'an empty name');
    refusedAs(food(d, [item('   ', 70)]), 'bad_text', 'a name of spaces');
    refusedAs(food(d, [item('x'.repeat(81), 70)]), 'bad_text', 'a name of 81 characters');
    refusedAs(food(d, [item(String.fromCodePoint(0x1F600).repeat(81), 70)]), 'bad_text', 'a name of 81 emoji');
    refusedAs(food(d, [item('Egg' + String.fromCharCode(0xD83D), 70)]), 'bad_text', 'a lone surrogate');
    for (const [k, v] of [['calories', 5001], ['calories', -1], ['calories', '100'], ['protein', 501], ['carbs', -0.5], ['fat', 'x']]) {
      refusedAs(food(d, [item('Egg', k === 'calories' ? v : 70, k === 'calories' ? {} : { [k]: v })]), 'bad_number', `food ${k} ${json(v)}`);
    }
    // THE ONE refused-character class, written here a second time as plain numbers: C0, DEL and C1,
    // the line/paragraph separators, U+FFFD, the interlinear marks, and every code point Unicode
    // draws as nothing, less the four that writing needs (U+200C, U+200D, U+FE0E, U+FE0F).
    const RANGES = [[0x00, 0x1F], [0x7F, 0x9F], [0xAD, 0xAD], [0x34F, 0x34F], [0x61C, 0x61C], [0x115F, 0x1160], [0x17B4, 0x17B5], [0x180B, 0x180F],
      [0x200B, 0x200B], [0x200E, 0x200F], [0x2028, 0x202E], [0x2060, 0x206F], [0x3164, 0x3164], [0xFE00, 0xFE0D], [0xFEFF, 0xFEFF], [0xFFA0, 0xFFA0],
      [0xFFF0, 0xFFFB], [0xFFFD, 0xFFFD], [0x1BCA0, 0x1BCA3], [0x1D173, 0x1D17A], [0xE0000, 0xE0FFF]];
    const inClass = (n) => RANGES.some(([lo, hi]) => n >= lo && n <= hi);
    // BAD_TEXT is exactly that set: every code point there is, both ways (a lone surrogate is wellFormedText's)
    const off = [];
    for (let n = 0; n <= 0x10FFFF; n++) {
      if (n >= 0xD800 && n <= 0xDFFF) continue;
      if (a.DB.inbox.BAD_TEXT.test(String.fromCodePoint(n)) !== inClass(n)) off.push('U+' + n.toString(16).toUpperCase());
    }
    deq(off.slice(0, 8), [], 'BAD_TEXT and the class written here disagree on ' + off.length + ' code points');
    cases++;
    // …and a name carrying one is refused whole: every member of the short stretches, the ends of the long one
    const cls = [0xE0041, 0xE007F, 0xE0080, 0xE0100, 0xE01EF, 0xE01F0];
    for (const [lo, hi] of RANGES) {
      if (hi - lo < 40) { for (let c = lo; c <= hi; c++) cls.push(c); } else cls.push(lo, lo + 1, hi - 1, hi);
    }
    for (const c of cls) refusedAs(food(d, [item('Egg' + String.fromCodePoint(c) + 'x', 70)]), 'bad_text', 'U+' + c.toString(16).toUpperCase().padStart(4, '0') + ' in a name');
    // …and its neighbours pass (the class is exactly that wide)
    const ok = [0x20, 0x7E, 0xA0, 0xAC, 0xAE, 0x034E, 0x0350, 0x061B, 0x061D, 0x115E, 0x1161, 0x17B3, 0x17B6, 0x180A, 0x1810, 0x200A, 0x200C, 0x200D, 0x2010, 0x2027,
      0x202F, 0x205F, 0x2070, 0x3163, 0x3165, 0xFE0E, 0xFE0F, 0xFE10, 0xFEFE, 0xFF9F, 0xFFA1, 0xFFEF, 0xFFFC, 0x1BC9F, 0x1BCA4, 0x1D172, 0x1D17B, 0x1F600, 0xDFFFF, 0xE1000];
    const near = [];
    for (let i = 0; i < ok.length; i += 10) near.push(food(d, ok.slice(i, i + 10).map((c) => item('Egg' + String.fromCodePoint(c) + 'x', 70))));   // ten items an operation
    assert.equal(near.length, 4);
    assert.equal(a.apply(near).applied.length, near.length, 'the code points beside the class are accepted');
    // a hostile row, parsed INSIDE the app's realm as supabase-js parses it: an own "__proto__" or
    // "constructor" key is a refused key like any other, and nothing reaches Object.prototype
    {
      const inRealm = (rows) => JSON.parse(a.run(`JSON.stringify(DB.inbox.applyBatch(JSON.parse(${json(JSON.stringify(rows).replace(/"__P__"/g, '"__proto__"'))})))`));
      const ids = [uuid(), uuid(), uuid(), uuid(), uuid()];
      const water0 = a.S().water[d] || 0;
      const r = inRealm([
        { id: ids[0], op: 'water.add', payload: { date: d, ml: 250, __P__: { polluted: 1 } }, created_at: AT },
        { id: ids[1], op: 'food.add', payload: { date: d, items: [{ name: 'Egg', calories: 70, __P__: { polluted: 1 } }] }, created_at: AT },
        { id: ids[2], op: '__proto__', payload: { date: d, ml: 250 }, created_at: AT },
        { id: ids[3], op: 'constructor', payload: { date: d, ml: 250 }, created_at: AT },
        { id: ids[4], op: 'water.add', payload: { date: '__proto__', ml: 250 }, created_at: AT },
        { id: '__proto__', op: 'water.add', payload: { date: d, ml: 250 }, created_at: AT },
      ]);
      deq(r.refused, [{ id: ids[0], op: 'water.add', code: 'bad_op' }, { id: ids[1], op: 'food.add', code: 'bad_items' }, { id: ids[2], op: null, code: 'unknown_op' },
        { id: ids[3], op: null, code: 'unknown_op' }, { id: ids[4], op: 'water.add', code: 'bad_date' }], 'hostile keys, kinds and dates are refused by name');
      deq(r.applied.map((x) => x.id), ['__proto__'], 'an id spelled __proto__ is only an id');
      assert.equal((a.S().water[d] || 0) - water0, 250, 'and only its own 250 ml was written');
      deq(a.S().inbox.applied.filter((e) => e.id === '__proto__'), [{ id: '__proto__', at: AT, o: 'applied' }], 'ledgered as one plain entry');
      deq(JSON.parse(a.run('JSON.stringify([typeof ({}).polluted, typeof ({}).ml, typeof ({}).date, typeof ({}).items, Object.keys(Object.prototype).length])')),
        ['undefined', 'undefined', 'undefined', 'undefined', 0], 'Object.prototype is untouched in the app\'s realm');
      cases += 5;
    }
    // the bounds themselves are accepted
    const edge = [food(d, [item(String.fromCodePoint(0x1F600).repeat(80), 5000, { protein: 500, carbs: 0, fat: 0 })]), water(d, 50), water(d, 3000), weight(a.day(-3), 20), weight(a.day(-4), 400)];
    assert.equal(a.apply(edge).applied.length, 5, 'every bound is inside the range (80 characters counted by code point, not code unit)');
    // an op whose id cannot be ledgered
    const unsafe = { ...water(d, 250), id: '"><img>' };
    const r = a.apply([unsafe, null, 7, []]);
    deq(r.refused, [{ id: null, op: 'water.add', code: 'bad_op' }], 'an unsafe id is listed refused with no id, and junk is skipped');
    assert.ok(!json(a.S().inbox).includes('img'), 'an unsafe id is written nowhere');
    cases += 4;
  }

  // ------------------------------------------------------------ weight is fill-only
  {
    const a = app();
    const d = a.day(-2);
    a.DB.bodyweight.log(d, 81);
    const lower = weight(d, 80);
    const r = a.apply([lower]);
    deq(r.refused, [{ id: lower.id, op: 'weight.set', code: 'weight_exists' }], 'a different weigh-in for a day that has one is refused');
    deq(a.S().bodyweight.filter((e) => e.date === d), [{ date: d, kg: 81 }], 'his own weigh-in is untouched');
    const same = weight(d, 81.0);
    const r2 = a.apply([same]);
    deq(r2.applied, [{ id: same.id, op: 'weight.set', date: d }], 'the same value is an applied no-op');
    assert.equal(a.S().bodyweight.filter((e) => e.date === d).length, 1, 'the no-op adds nothing');
    assert.equal(r2.undoToken, null, 'a no-op offers no Undo');
    const e = a.day(-5);
    const x = weight(e, 80), y = weight(e, 79), z = weight(e, 80);
    const r3 = a.apply([x, y, z]);
    deq(r3.applied.map((q) => q.id), [x.id, z.id], 'inside one batch the second weigh-in sees the first: 80 applied, 80 again a no-op');
    deq(r3.refused, [{ id: y.id, op: 'weight.set', code: 'weight_exists' }], '…and 79 is refused');
    deq(a.S().bodyweight.filter((q) => q.date === e), [{ date: e, kg: 80 }], 'one weigh-in for the day');
    cases += 8;
  }

  // ------------------------------------------------------------ effect and ledger in ONE save
  {
    const a = app();
    const d = a.today;
    a.resetWrites();
    const ops = [food(d, [item('Dates', 140)]), water(d, 500), water(d, 250), weight(d, 77.4), water(d, 10)];
    const r = a.apply(ops);
    assert.equal(a.writes(), 1, 'a batch of effects and a refusal is ONE write of the store, got ' + a.writes());
    assert.equal(r.applied.length, 4); assert.equal(r.refused.length, 1);
    const st = a.stored();
    assert.equal(st.water[d], 750, 'two water ops on one day are summed, in the stored blob');
    assert.equal(st.foodLogs[d].length, 1, 'the food row is in the stored blob');
    deq(st.bodyweight.filter((e) => e.date === d), [{ date: d, kg: 77.4 }], 'the weigh-in is in the stored blob');
    deq(st.inbox.applied.map((e) => (e.c ? [e.id, e.o, e.c] : [e.id, e.o])),
      ops.map((o, i) => (i === 4 ? [o.id, 'refused', 'bad_number'] : [o.id, 'applied'])), 'every ledger entry is in the SAME stored bytes');
    // refusals alone are still one write (the ledger has to land)
    a.resetWrites();
    const only = a.apply([water(d, 1), weight(d, 70)]);
    assert.equal(a.writes(), 1, 'refusals alone are one write');
    assert.equal(only.changed, true); assert.equal(only.undoToken, null, 'nothing to undo');
    assert.equal(a.stored().inbox.applied.length, 7, 'and they are stored');
    // nothing new: no write
    a.resetWrites();
    const again = a.apply(ops);
    assert.equal(a.writes(), 0, 'a batch of known operations writes nothing');
    deq([again.applied, again.refused, again.changed], [[], [], false], 'and reports nothing');
    assert.equal(a.apply([]).changed, false); assert.equal(a.apply(null).ok, true, 'an empty or missing batch is a no-op');
    cases += 13;
  }

  // ------------------------------------------------------------ idempotency
  {
    const a = app();
    const d = a.today;
    const f = food(d, [item('Oats', 300)]);
    const r = a.apply([f, f]);
    assert.equal(r.applied.length, 1, 'the same op twice in one batch applies once');
    assert.equal(a.S().foodLogs[d].length, 1);
    const w = water(d, 500);
    a.apply([w]);
    a.apply([w, f]);
    assert.equal(a.DB.water.get(d), 500, 'the same water op in a later batch adds nothing');
    assert.equal(a.S().foodLogs[d].length, 1, 'nor the same food op');
    // a row of the op already in the day (a ledger lost by a build that did not carry it): applied, nothing added
    const g = food(d, [item('Tea', 5)]);
    a.run(`STATE.foodLogs[${json(d)}].push({ id: 'pre1', name: 'Tea', calories: 5, protein: 0, carbs: 0, fat: 0, servings: 1, source: 'claude', operationId: ${json(g.id)}, addedAt: ${json(AT)} }); save();`);
    const r2 = a.apply([g]);
    assert.equal(r2.applied.length, 1, 'an op whose rows are already in the day is applied…');
    assert.equal(a.S().foodLogs[d].length, 2, '…and adds no second copy');
    assert.equal(a.DB.inbox.outcomeOf(g.id), 'applied');
    assert.equal(a.DB.inbox.has(g.id), true); assert.equal(a.DB.inbox.has('nope'), false); assert.equal(a.DB.inbox.has('<x>'), false);
    assert.equal(a.DB.inbox.outcomeOf('nope'), null);
    cases += 10;
  }

  // ------------------------------------------------------------ the house Undo and markUndone
  {
    const a = app();
    const d = a.day(-1);
    assert.equal(a.DB.hasUserData(), false, 'a fresh device holds no user data');
    const f = food(d, [item('Kabsa', 700)]), w = water(d, 500), g = weight(d, 82.1);
    const r = a.apply([f, w, g]);
    const top = plain(a.DB.undo.list()[0]);
    assert.equal(top.label, 'inbox_applied', 'the batch is ONE house Undo entry, labelled inbox_applied');
    assert.equal(top.token, r.undoToken);
    deq(a.DB.inbox.idsForUndo(r.undoToken), [f.id, w.id, g.id], 'the token names the operations it takes back');
    deq(a.DB.inbox.idsForUndo('nope'), [], 'an unknown token names none');
    a.resetWrites();
    const u = plain(a.DB.undo.apply(r.undoToken));
    assert.equal(u.ok, true, 'the house Undo restores the slice');
    const s = a.S();
    assert.ok(!(d in s.foodLogs), 'the emptied food day loses its key (absence restored as absence)');
    assert.ok(!(d in s.water), 'the water key goes too');
    assert.equal(s.bodyweight.filter((e) => e.date === d).length, 0, 'the weigh-in goes');
    assert.equal(a.DB.hasUserData(), false, 'an undone batch leaves an empty device empty');
    assert.equal(a.DB.inbox.outcomeOf(f.id), 'applied', 'the Undo alone does not touch the ledger');
    const m = plain(a.DB.inbox.markUndone(a.DB.inbox.idsForUndo(r.undoToken)));
    deq(m, { ok: true, changed: true }, 'markUndone flips the entries');
    assert.equal(a.writes(), 2, 'the Undo and the flip are two writes');
    for (const id of [f.id, w.id, g.id]) assert.equal(a.DB.inbox.outcomeOf(id), 'undone');
    assert.ok(a.stored().inbox.applied.every((e) => e.o === 'undone'), 'the flip is stored');
    deq(plain(a.DB.inbox.markUndone([f.id])), { ok: true, changed: false }, 'a second flip changes nothing');
    const back = a.apply([f, w, g]);
    deq([back.applied, back.refused], [[], []], 'an UNDONE operation offered again is never applied again');
    assert.ok(!(d in a.S().foodLogs) && !(d in a.S().water), 'nothing came back');
    // a refused entry stays refused
    const bad = water(d, 1);
    a.apply([bad]);
    a.DB.inbox.markUndone([bad.id]);
    assert.equal(a.DB.inbox.outcomeOf(bad.id), 'refused', 'markUndone never turns a refusal into undone');
    assert.equal(a.apply([bad]).applied.length, 0, 'a REFUSED operation is never applied again');
    // the Undo removes only the batch rows, and is refused after a hand edit of what it wrote
    const e = a.today;
    a.DB.foodLogs.add(e, { name: 'Mine', calories: 100 });
    const r2 = a.apply([food(e, [item('Soup', 200)]), water(e, 500)]);
    a.DB.foodLogs.add(e, { name: 'Mine later', calories: 50 });
    assert.equal(plain(a.DB.undo.apply(r2.undoToken)).ok, true);
    deq(a.S().foodLogs[e].map((x) => x.name), ['Mine', 'Mine later'], 'the Undo takes back only the rows the batch added');
    const r3 = a.apply([water(e, 300)]);
    a.DB.water.add(e, 250);
    deq(plain(a.DB.undo.apply(r3.undoToken)), { ok: false, code: 'STALE' }, 'water changed by hand since: the house Undo refuses (never overwrites his water)');
    assert.equal(a.DB.water.get(e), 550, 'his water stands');
    cases += 22;
  }

  // ------------------------------------------------------------ a no-op is never marked undone
  {
    const a = app();
    const d = a.day(-1);
    a.DB.bodyweight.log(d, 81);
    const g = food(d, [item('Tea', 5)]);
    a.run(`STATE.foodLogs[${json(d)}] = [{ id: 'pre2', name: 'Tea', calories: 5, protein: 0, carbs: 0, fat: 0, servings: 1, source: 'claude', operationId: ${json(g.id)}, addedAt: ${json(AT)} }]; save();`);
    const same = weight(d, 81), w = water(d, 500);
    const r = a.apply([same, g, w]);
    deq(r.applied.map((x) => x.id), [same.id, g.id, w.id], 'the two no-ops and the effect are all applied');
    deq(a.DB.inbox.idsForUndo(r.undoToken), [w.id], 'the token names only the operation whose effect it takes back');
    assert.equal(plain(a.DB.undo.apply(r.undoToken)).ok, true, 'the house Undo');
    a.DB.inbox.markUndone(r.applied.map((x) => x.id));
    assert.equal(a.DB.inbox.outcomeOf(w.id), 'undone', 'the effect is undone');
    assert.equal(a.DB.inbox.outcomeOf(same.id), 'applied', 'his weigh-in is still in the data: the no-op stays applied, even handed every id');
    assert.equal(a.DB.inbox.outcomeOf(g.id), 'applied', 'the rows already in the day are still there: applied');
    deq(a.S().bodyweight.filter((e) => e.date === d), [{ date: d, kg: 81 }], 'the Undo left his weigh-in');
    assert.equal(a.S().foodLogs[d].length, 1, 'and the rows that were there before');
    // the same op, offered again after a replacement dropped its entry, now carries an effect: its Undo flips it
    const other = a.S();
    other.bodyweight = other.bodyweight.filter((e) => e.date !== d);
    other.inbox = { applied: [] };
    assert.equal(a.h.c.Cloud.applyRemote({ data: other, version: 5 }, 'alice'), true, 'a pull without the entry and without the weigh-in');
    const r2 = a.apply([same]);
    deq(a.DB.inbox.idsForUndo(r2.undoToken), [same.id], 'now it has an effect, and the token names it');
    assert.equal(plain(a.DB.undo.apply(r2.undoToken)).ok, true);
    a.DB.inbox.markUndone([same.id]);
    assert.equal(a.DB.inbox.outcomeOf(same.id), 'undone', 'an op that was a no-op once and an effect later is undone with its effect');
    cases += 10;
  }

  // ------------------------------------------------------------ a future day is skipped alone; a failed write is retry
  {
    const a = app();
    const d = a.today;
    // A day later than this device's tomorrow: THAT operation is skipped — neither written nor ledgered, so
    // the server offers it again — and the rest of the batch is applied; `retry` says one was left. (The old
    // rule held back the whole batch, and pulled oldest-first it blocked everything queued behind it.)
    a.resetWrites();
    const ok1 = water(d, 500), fut = water(a.day(2), 500), ok2 = food(d, [item('Dates', 140)]);
    const r = a.apply([ok1, fut, ok2]);
    deq({ ok: r.ok, retry: r.retry, changed: r.changed, applied: r.applied, refused: r.refused },
      { ok: true, retry: true, changed: true, applied: [{ id: ok1.id, op: 'water.add', date: d }, { id: ok2.id, op: 'food.add', date: d }], refused: [] },
      '[today, today+2, today]: the two of today applied, the future one left, retry true');
    assert.equal(a.writes(), 1, 'one write for what was applied');
    assert.ok(typeof r.undoToken === 'string' && r.undoToken, 'what was applied offers its Undo');
    deq(a.DB.inbox.idsForUndo(r.undoToken), [ok1.id, ok2.id], 'and the Undo names those two only');
    assert.equal(a.DB.water.get(d), 500, 'the water landed');
    assert.equal(a.S().foodLogs[d].length, 1, 'the meal landed');
    deq([a.DB.inbox.outcomeOf(ok1.id), a.DB.inbox.outcomeOf(ok2.id)], ['applied', 'applied'], 'both ledgered');
    assert.equal(a.DB.inbox.has(fut.id), false, 'the future one is not ledgered: the server offers it again');
    assert.equal(json(a.S()).includes(fut.id), false, 'and it is written nowhere');
    // beside a refusal: the refusal is ledgered (the ledger-only save), the future one still left
    a.resetWrites();
    const bad = water(d, 1);
    const r1 = a.apply([fut, bad]);
    deq({ ok: r1.ok, retry: r1.retry, changed: r1.changed, applied: r1.applied, refused: r1.refused, undoToken: r1.undoToken },
      { ok: true, retry: true, changed: true, applied: [], refused: [{ id: bad.id, op: 'water.add', code: 'bad_number' }], undoToken: null }, 'a refusal beside a future day: the refusal lands, retry true');
    assert.equal(a.writes(), 1, 'one write: the refusal');
    assert.equal(a.DB.inbox.has(fut.id), false, 'the future one is still not ledgered');
    // future days alone: nothing applied, nothing written, nothing ledgered
    a.resetWrites();
    const fut2 = weight(a.day(3), 80);
    const only = a.apply([fut, fut2]);
    deq({ ok: only.ok, retry: only.retry, changed: only.changed, applied: only.applied, refused: only.refused, undoToken: only.undoToken },
      { ok: true, retry: true, changed: false, applied: [], refused: [], undoToken: null }, 'a batch of future days alone: retry, nothing of it');
    assert.equal(a.writes(), 0, 'and it writes nothing');
    assert.equal(a.DB.inbox.has(fut.id) || a.DB.inbox.has(fut2.id), false, 'and ledgers nothing');
    assert.equal(a.DB.water.get(a.day(2)), 0);
    const tmr = water(a.day(1), 250);
    assert.equal(a.apply([tmr]).applied.length, 1, 'tomorrow (another zone ahead) is accepted');
    // the write fails: STALE, QUOTA, WRITE_FAILED, READ_ONLY
    const failing = (label, arm, disarm, code) => {
      a.resetWrites();
      const before = json(a.S());
      const ops = [water(d, 500), food(d, [item('Rice', 300)]), weight(a.day(-6), 70), water(d, 1)];
      arm();
      const x = a.apply(ops);
      disarm();
      deq({ ok: x.ok, code: x.code, retry: x.retry, changed: x.changed, applied: x.applied, refused: x.refused, undoToken: x.undoToken },
        { ok: false, code, retry: true, changed: false, applied: [], refused: [], undoToken: null }, label + ': retry');
      assert.equal(json(a.S()), before, label + ': the state in memory is exactly as before (effects and ledger)');
      for (const o of ops) assert.equal(a.DB.inbox.has(o.id), false, label + ': nothing ledgered');
      // and the refusals alone (the ledger-only save) the same way
      const lone = water(d, 2);
      arm();
      const y = a.apply([lone]);
      disarm();
      assert.equal(y.retry, true, label + ': a refusal-only batch is retry too');
      assert.equal(a.DB.inbox.has(lone.id), false, label + ': its refusal is not ledgered');
      cases += 5;
    };
    let saved = '';
    failing('STALE', () => { saved = a.h.values.get(a.h.keys.store); a.h.values.set(a.h.keys.store, saved + ' '); }, () => a.h.values.set(a.h.keys.store, saved), 'STALE');
    failing('QUOTA', () => a.h.fail('QuotaExceededError'), () => a.h.fail(''), 'QUOTA');
    failing('WRITE_FAILED', () => a.h.fail('SecurityError'), () => a.h.fail(''), 'WRITE_FAILED');
    failing('READ_ONLY', () => a.run('STATE_LOAD_FAILED = true'), () => a.run('STATE_LOAD_FAILED = false'), 'READ_ONLY');
    // after the failures the batch goes through
    const later = water(d, 500);
    assert.equal(a.apply([later]).applied.length, 1, 'the same batch passes at the next drain');
    cases += 18;
  }

  // ------------------------------------------------------------ trim
  {
    const a = app();
    const ago = (days) => new Date(Date.now() - days * 86400000).toISOString();
    const entries = [
      { id: 'old1', at: ago(20), o: 'applied' }, { id: 'new1', at: ago(5), o: 'refused', c: 'bad_text' },
      { id: 'odd1', at: '', o: 'undone' }, { id: 'old2', at: ago(11), o: 'undone' }, { id: 'new2', at: ago(1), o: 'applied' },
    ];
    a.run(`STATE.inbox = { applied: ${json(entries)} }; saveLocal();`);
    const dirty0 = a.h.c.Cloud.syncState().dirty;
    a.resetWrites();
    assert.equal(a.DB.inbox.trim(ago(10)), 2, 'trim drops the entries older than keep_after');
    deq(a.S().inbox.applied.map((e) => e.id), ['new1', 'odd1', 'new2'], 'the newer and the undated stay, in order');
    assert.equal(a.writes(), 1, 'one write');
    deq(a.stored().inbox.applied.map((e) => e.id), ['new1', 'odd1', 'new2'], 'stored');
    assert.equal(a.h.c.Cloud.syncState().dirty, dirty0, 'housekeeping: trim does not flag the blob for upload');
    a.resetWrites();
    assert.equal(a.DB.inbox.trim(ago(10)), 0, 'nothing to drop: 0');
    assert.equal(a.writes(), 0, 'and no write');
    assert.equal(a.DB.inbox.trim('not a date'), 0, 'an unreadable keep_after drops nothing by age');
    // the device's own floor: whatever keep_after says, nothing younger than 8 days goes, so a wrong
    // answer can never bring an applied or an undone record back
    a.run(`STATE.inbox.applied = ${json([{ id: 'y1', at: ago(1), o: 'applied' }, { id: 'y2', at: ago(7.5), o: 'undone' }, { id: 'o1', at: ago(9), o: 'applied' }])}; saveLocal();`);
    assert.equal(a.DB.inbox.trim(new Date().toISOString()), 1, 'keep_after = now: only the entry older than 8 days goes');
    deq(a.S().inbox.applied.map((e) => e.id), ['y1', 'y2'], 'the two younger than 8 days stay, the undone one among them');
    assert.equal(a.DB.inbox.trim('9999-12-31T00:00:00Z'), 0, 'keep_after in the far future: nothing more goes');
    assert.equal(a.DB.inbox.outcomeOf('y2'), 'undone', 'an undone record is still undone');
    const many = Array.from({ length: 520 }, (_, i) => ({ id: 'm' + i, at: ago(1), o: 'applied' }));
    a.run(`STATE.inbox.applied = ${json(many)}; saveLocal();`);
    assert.equal(a.DB.inbox.trim(ago(10)), 20, 'the ceiling: 500');
    assert.equal(a.S().inbox.applied[0].id, 'm20', 'the newest 500 stay');
    // never over another window's write
    a.run(`STATE.inbox.applied.unshift({ id: 'z0', at: ${json(ago(30))}, o: 'applied' }); saveLocal();`);
    const saved = a.h.values.get(a.h.keys.store);
    a.h.values.set(a.h.keys.store, saved + ' ');
    assert.equal(a.DB.inbox.trim(ago(10)), 0, 'another window wrote: trim waits');
    a.h.values.set(a.h.keys.store, saved);
    cases += 11;
  }

  // ------------------------------------------------------------ resetAll keeps the ledger; a replacement takes its own
  {
    const a = app();
    const d = a.today;
    const f = food(d, [item('Bread', 200)]), bad = water(d, 1);
    a.apply([f, bad]);
    const ledger = a.S().inbox;
    a.DB.resetAll();
    deq(a.S().inbox, ledger, 'resetAll carries the current ledger into the fresh state');
    assert.ok(!(d in a.S().foodLogs), 'while the data itself is reset');
    deq(a.stored().inbox, ledger, 'and stores it');
    assert.equal(a.apply([f]).applied.length, 0, 'so a Reset never brings the week\'s operations back');
    // a replacement by ANOTHER blob: its ledger, as it is, never merged
    const other = a.S();
    other.sessions = [{ id: 'srow1', exerciseId: other.exercises[0].id, date: d, sets: [{ reps: 5, weight: 60 }] }];
    other.inbox = { applied: [{ id: 'theirs1', at: AT, o: 'applied' }] };
    assert.equal(a.h.c.Cloud.applyRemote({ data: other, version: 9 }, 'alice'), true, 'a pull lands');
    deq(a.S().inbox, { applied: [{ id: 'theirs1', at: AT, o: 'applied' }] }, 'a pulled blob\'s ledger is taken as it is (nothing of the old one merged)');
    assert.equal(a.DB.inbox.has(f.id), false, 'the old entries are gone with the old effects');
    const bare = a.S(); delete bare.inbox;
    assert.equal(a.DB.importJSON(json(bare)), true, 'a restore lands');
    deq(a.S().inbox, { applied: [] }, 'a replacement without the slice gets the empty ledger');
    cases += 8;
  }

  // ------------------------------------------------------------ hasUserData is unchanged by a ledger alone
  {
    const a = app();
    a.apply([water(a.today, 1), weight(a.today, 10)]);
    assert.ok(a.S().inbox.applied.length === 2, 'a ledger of refusals');
    assert.equal(a.DB.hasUserData(), false, 'a device whose only content is a ledger is empty');
    assert.equal(a.DB.hasUserData({ exercises: [], inbox: { applied: [{ id: 'x1', at: AT, o: 'applied' }] } }), false, 'a blob holding a ledger alone is empty');
    cases += 2;
  }

  // ------------------------------------------------------------ another account's ledger never reaches a new account's row
  // alice: Claude's records applied, then «Reset» (the ledger is kept, the store holds nothing of the
  // user's), then a logout that could not upload (fail-closed: the store and LAST_UID stay). bob signs in
  // on this phone and his row is empty, so the store is seeded from here: guardForeignBlob finds «nothing
  // to protect», and alice's operation ids and stamps went up into bob's row with that first push.
  {
    const a = app();
    const C = a.h.c.Cloud;
    const f = food(a.today, [item('Bread', 200)]), w = water(a.today, 300);
    a.apply([f, w]);
    a.DB.resetAll();
    assert.equal(a.S().inbox.applied.length, 2, 'a Reset keeps the ledger');
    assert.equal(a.DB.hasUserData(), false, 'and leaves nothing of the user\'s');
    assert.equal(C.getLastUid(), 'alice', 'the failed logout left the store alice\'s');
    a.h.session({ user: { id: 'bob', email: 'bob@example.invalid' } });
    const requests = [];
    a.h.query(async (q) => { requests.push(q); return { data: null, error: null }; });   // bob's row is empty
    await C.resolveOnLogin();
    const sent = requests.filter((q) => q.kind !== 'read' && q.table !== 'client_errors');
    assert.ok(sent.length >= 1 && json(sent.map((q) => q.rows)).includes('"inbox"'), 'the store was uploaded to bob\'s row (the path under test)');
    for (const op of [f, w]) assert.equal(json(sent.map((q) => q.rows)).includes(op.id), false, 'alice\'s operation never reaches bob\'s row');
    deq(a.S().inbox, { applied: [] }, 'the device\'s ledger was alice\'s: it is empty now');
    assert.equal(C.getLastUid(), 'bob', 'and the device is bob\'s');
    // the negative control: the same account keeps its ledger (a Reset never brings the week's operations back)
    const b = app();
    const g = water(b.today, 400);
    b.apply([g]);
    b.DB.resetAll();
    b.h.query(async () => ({ data: null, error: null }));
    await b.h.c.Cloud.resolveOnLogin();
    assert.equal(b.DB.inbox.has(g.id), true, 'alice signing in again keeps her own ledger');
    cases += 9;
  }

  // ------------------------------------------------------------ the cloud wrappers
  {
    const a = app();
    const C = a.h.c.Cloud, K = a.h.keys;
    const calls = [];
    let answer = async () => ({ data: null, error: null });
    a.client.rpc = (name, args) => { calls.push([name, plain(args)]); return answer(name, args); };
    const reply = (data, error, status) => { answer = async () => ({ data, error: error || null, status: status || 200 }); };
    assert.equal(C.connectorUrl(), 'https://fitness-mcp.moathdarweesh2000.workers.dev/mcp', 'the one connector address');
    // connectorStatus: field by field
    reply({ available: true, links: { full: { linked: true, created_at: '2026-12-01T10:00:00Z', used_at: null, token_hash: 'f'.repeat(64) }, suggest: 7 }, pending: '3', hash: 'x' });
    deq(await C.connectorStatus(), { ok: true, available: true,
      links: { full: { linked: true, created_at: '2026-12-01T10:00:00Z', used_at: null }, suggest: { linked: false, created_at: null, used_at: null } }, pending: 3 },
    'connectorStatus answers the typed shape and nothing else');
    deq(calls.pop(), ['connector_status', undefined], 'connector_status takes no argument');
    reply({ available: false, links: null, pending: -2 });
    deq(await C.connectorStatus(), { ok: true, available: false,
      links: { full: { linked: false, created_at: null, used_at: null }, suggest: { linked: false, created_at: null, used_at: null } }, pending: 0 }, 'not available: no link, nothing pending');
    // the failures are typed, never thrown
    const typed = async (label, arm, code) => {
      arm();
      for (const fn of [() => C.connectorStatus(), () => C.connectorNewKey('full'), () => C.connectorRevoke('full'), () => C.inboxPull()]) {
        let got;
        await assert.doesNotReject(async () => { got = plain(await fn()); }, label + ': never throws');
        deq(got, { ok: false, code }, label + ' → ' + code);
      }
      cases++;
    };
    await typed('the function is not there yet', () => reply(null, { code: 'PGRST202', message: 'Could not find the function' }, 404), 'unavailable');
    await typed('a refusal for a non-admin', () => reply(null, { code: 'P0001', message: 'not available' }, 400), 'unavailable');
    await typed('a network failure', () => reply(null, { message: 'TypeError: Failed to fetch' }, 0), 'offline');
    await typed('the request throws', () => { answer = async () => { throw new Error('boom'); }; }, 'offline');
    await typed('an expired session', () => reply(null, { code: 'PGRST301', message: 'JWT expired' }, 401), 'signin');
    await typed('not authenticated', () => reply(null, { code: 'P0001', message: 'not authenticated' }, 400), 'signin');
    await typed('any other error', () => reply(null, { code: '22023', message: 'bad request' }, 400), 'error');
    await typed('an empty answer', () => reply(null), 'error');
    await typed('an answer that is a list', () => reply([1, 2]), 'error');
    a.h.session(null);
    await typed('no session', () => reply({ ok: true }), 'signin');
    a.h.session({ user: { id: 'alice' } });
    const realGet = a.client.auth.getSession;
    a.client.auth.getSession = async () => { throw new Error('auth down'); };
    await typed('the session read rejects', () => reply({ ok: true }), 'signin');
    a.client.auth.getSession = realGet;
    // connectorNewKey: the key is made here; only its SHA-256 and the zone leave
    calls.length = 0;
    reply({ ok: true });
    const k1 = plain(await C.connectorNewKey('full'));
    assert.equal(k1.ok, true, 'a new key');
    assert.match(k1.key, /^fit_[A-Za-z0-9_-]{43}$/, 'fit_ + 43 base64url characters');
    deq(Object.keys(k1), ['ok', 'key'], 'the answer is {ok, key}');
    const [name, args] = calls.pop();
    assert.equal(name, 'connector_create');
    deq(Object.keys(args), ['p_scope', 'p_hash', 'p_tz'], 'connector_create gets the scope, the hash and the zone');
    assert.equal(args.p_scope, 'full');
    assert.equal(args.p_hash, nodeCrypto.createHash('sha256').update(k1.key, 'utf8').digest('hex'), 'p_hash is the SHA-256 of the key, 64 hex');
    assert.equal(args.p_tz, a.run('Intl.DateTimeFormat().resolvedOptions().timeZone'), 'p_tz is the device zone');
    assert.ok(args.p_tz, 'and it is not empty');
    assert.ok(!json([...a.h.values.values()]).includes(k1.key.slice(4)), 'the raw key is stored nowhere');
    const k2 = plain(await C.connectorNewKey('suggest'));
    assert.notEqual(k2.key, k1.key, 'every key is new');
    assert.equal(Buffer.from(k1.key.slice(4), 'base64url').length, 32, 'the key carries 32 random bytes');
    calls.length = 0;
    deq(await C.connectorNewKey('admin'), { ok: false, code: 'error' }, 'an unknown scope is refused…');
    deq(await C.connectorRevoke(''), { ok: false, code: 'error' }, '…by every scoped wrapper');
    assert.equal(calls.length, 0, '…before any request');
    reply({ ok: false });
    deq(await C.connectorNewKey('full'), { ok: false, code: 'error' }, 'no key unless the server said ok');
    const realCrypto = a.h.c.crypto;
    a.h.c.crypto = { getRandomValues: (b) => realCrypto.getRandomValues(b) };
    reply({ ok: true });
    deq(await C.connectorNewKey('full'), { ok: false, code: 'error' }, 'no digest available: a typed failure, never a throw');
    a.h.c.crypto = realCrypto;
    // connectorRevoke
    reply({ ok: true });
    deq(await C.connectorRevoke('suggest'), { ok: true }, 'connectorRevoke answers ok');
    deq(calls.pop(), ['connector_revoke', { p_scope: 'suggest' }], 'connector_revoke gets the scope');
    // inboxPull: the device id, the zone, the ops field by field
    const op = { id: uuid(), op: 'water.add', payload: { date: a.today, ml: 500 }, created_at: AT, claimed_by: 'dev', user_id: 'alice' };
    reply({ available: true, linked: true, keep_after: '2026-12-10T09:00:00+00:00', ops: [op, null, 7, [1]], extra: 1 });
    const p = plain(await C.inboxPull());
    deq(p, { ok: true, available: true, linked: true, keep_after: '2026-12-10T09:00:00+00:00',
      ops: [{ id: op.id, op: 'water.add', payload: { date: a.today, ml: 500 }, created_at: AT }] }, 'inboxPull answers the typed shape; each op field by field');
    const [pn, pa] = calls.pop();
    assert.equal(pn, 'inbox_pull');
    deq(Object.keys(pa), ['p_device', 'p_tz'], 'inbox_pull gets the device id and the zone');
    assert.match(pa.p_device, /^[A-Za-z0-9_-]{8,64}$/, 'the device id has the shape inbox_pull accepts');
    assert.equal(a.h.values.get(K.inboxDevice), pa.p_device, 'it is kept under VAULT_KEYS.inboxDevice');
    await C.inboxPull();
    assert.equal(calls.pop()[1].p_device, pa.p_device, 'and reused');
    assert.equal(plain(a.DB.inbox.applyBatch(p.ops)).applied.length, 1, 'what inboxPull answers, applyBatch takes');
    // A PULL THAT NEVER ANSWERS: the drain must not be held (its lock, its «one at a time») until a reload.
    // The harness's timers fire only when the clock is advanced, so the answer is read from a flag, never
    // awaited: a pull with no ceiling would leave this suite waiting on nothing and exit without its PASS line.
    {
      let settled = null, signal = null;
      a.h.c.AbortController = AbortController;   // the browser's; the client takes it where it can
      a.client.rpc = (name, args) => { calls.push([name, plain(args)]); const q = new Promise(() => {}); q.abortSignal = (s) => { signal = s; return q; }; return q; };
      C.inboxPull().then((v) => { settled = plain(v); });
      await a.h.advance(14900);
      assert.equal(settled, null, 'before its ceiling the pull is still waiting');
      await a.h.advance(200);
      deq(settled, { ok: false, code: 'offline' }, 'a pull that never answers ends as a typed «offline» after 15 s');
      assert.ok(signal && signal.aborted === true, 'and its request is aborted');
      deq(calls.pop()[0], 'inbox_pull', 'it was the inbox_pull request');
      // an answer before the ceiling is the answer (and the ceiling then says nothing)
      settled = null;
      a.client.rpc = (name, args) => { calls.push([name, plain(args)]); return answer(name, args); };
      reply({ available: true, linked: true, keep_after: null, ops: [] });
      C.inboxPull().then((v) => { settled = plain(v); });
      await a.h.advance(16000);
      deq(settled, { ok: true, available: true, linked: true, keep_after: null, ops: [] }, 'a pull that answers is that answer');
      delete a.h.c.AbortController;
      cases += 5;
    }
    // the week memo
    assert.equal(C.inboxMayAsk(), true, 'no memo: the drain may ask');
    reply(null, { message: 'TypeError: Failed to fetch' });
    await C.inboxPull();
    assert.equal(a.h.values.has(K.inboxOff), false, 'an error never writes the memo (an outage must not silence the drain for a week)');
    reply({ available: false });
    deq(await C.inboxPull(), { ok: true, available: false, linked: false, keep_after: null, ops: [] }, 'not available: nothing to pull');
    const memo = JSON.parse(a.h.values.get(K.inboxOff));
    assert.equal(memo.uid, 'alice', 'the memo names the account');
    assert.equal(C.inboxMayAsk(), false, 'while it is fresh the drain asks nothing');
    a.h.values.set(K.inboxOff, json({ uid: 'bob', at: Date.now() }));
    assert.equal(C.inboxMayAsk(), true, 'another account\'s memo does not hold this one');
    a.h.values.set(K.inboxOff, json({ uid: 'alice', at: Date.now() - 8 * 86400000 }));
    assert.equal(C.inboxMayAsk(), true, 'a memo older than a week has lapsed');
    a.h.values.set(K.inboxOff, json({ uid: 'alice', at: Date.now() + 3600000 }));
    assert.equal(C.inboxMayAsk(), true, 'a memo from the future is stale');
    a.h.values.set(K.inboxOff, '{not json');
    assert.equal(C.inboxMayAsk(), true, 'an unreadable memo never throws');
    a.h.values.set(K.inboxOff, json({ uid: 'alice', at: Date.now() }));
    reply({ available: true, links: {}, pending: 0 });
    await C.connectorStatus();
    assert.equal(a.h.values.has(K.inboxOff), false, 'an «available» answer lifts the memo');
    reply({ available: 'yes' });
    deq(await C.inboxPull(), { ok: false, code: 'error' }, 'an answer that is neither available nor not is an error');
    // logout sweeps the two keys
    reply({ available: false });
    await C.inboxPull();
    assert.ok(a.h.values.has(K.inboxDevice) && a.h.values.has(K.inboxOff), 'both keys are present before logout');
    C.clearLocalUserData();
    assert.equal(a.h.values.has(K.inboxDevice), false, 'logout sweeps the device id');
    assert.equal(a.h.values.has(K.inboxOff), false, 'logout sweeps the memo');
    a.h.account('alice');
    reply({ available: true, linked: false, ops: [] });
    await C.inboxPull();
    assert.notEqual(calls.pop()[1].p_device, pa.p_device, 'the next sign-in makes a new device id');
    assert.ok(K.inboxDevice === 'vault_inbox_device' && K.inboxOff === 'vault_inbox_off', 'the registry names (design §5)');
    cases += 40;
  }
  return cases;
}

module.exports = { run };
if (require.main === module) {
  run().then((n) => console.log(`PASS inbox: ${n} checks — cleanInbox normalises and never refuses; applyBatch validates every op and field (the one character class, code point by code point), writes the effect and its ledger in ONE save, applies the same op once, never re-applies an undone or refused op, adds a weigh-in only to a day without one, writes nothing when the write fails, and skips an operation dated past tomorrow alone while the rest of its batch lands; the house Undo restores the slice and markUndone flips the entries; trim; resetAll keeps the ledger and a replacement takes its own; a ledger alone is not user data and never reaches another account's row; the connector wrappers never throw and answer the typed shapes, and a pull that never answers ends after its ceiling; logout sweeps the two keys`))
    .catch((error) => { console.error(error); process.exitCode = 1; });
}
