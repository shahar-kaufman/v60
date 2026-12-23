// The flavour target of a coffee: an estimated shape that changes nothing, and a goal that does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Lab, taste } from './helpers.mjs';
import { setGoal, stopExploring, updateLock, onGoal, isPerfect, newBag, lockByHand, diagnoseBrew, ATTRS } from '../../js/core/engine.js';
import { GOAL_AXES, targetShape, cupShape, cleanGoal, wishFor, openWish } from '../../js/core/profile.js';
import { knownProcess, sameProcess } from '../../js/core/process.js';
import { parseBag } from '../../js/core/bag.js';
import { calibration } from '../../js/core/recipe.js';
import { makeBackup, parseBackup } from '../../js/core/backup.js';
import { buildSummary } from '../../js/core/summary.js';
import { C40, FILTER, G } from './helpers.mjs';

/** Rates like the app: the cup keeps the goal it was rated for. */
const cup = (l, t, o) => { const goal = l.coffee.goal; return l.brew({ ...t, ...(goal && { goal }), ratedAt: l.n + 1 }, o); };
const saved = (o) => { const l = new Lab(o); cup(l, { score: 8.5 }); assert.equal(l.next().mode, 'locked'); return l; };
const want = (l, goal) => { l.coffee = setGoal(l.coffee, goal, l.n + 0.5, l.brews); return l.next(); };

test('a goal on a good cup gives the change that leads there, without touching the rating', () => {
  const cases = [[{ body: 1 }, 'ratio', -1], [{ body: -1 }, 'ratio', 1], [{ acidity: 1 }, 'temp', -1], [{ bitterness: -1 }, 'grind', 1], [{ sweetness: 1 }, 'split', 1]];
  for (const [goal, variable, dir] of cases) {
    const l = saved(), before = structuredClone(l.brews), s = want(l, goal);
    assert.deepEqual([s.mode, s.change.variable, Math.sign(s.change.to - s.change.from)], ['change', variable, dir], JSON.stringify(goal));
    assert.ok(s.confidence <= 2); assert.deepEqual(s.toGoal, [{ axis: Object.keys(goal)[0], dir: Object.values(goal)[0] }]);
    assert.deepEqual(l.brews, before);
  }
});
test('every single wish on every roast has a lever', () => {
  for (const roast of ['light', 'medium', 'dark']) for (const k of GOAL_AXES) for (const d of [-1, 1]) { const l = saved({ roast }), s = want(l, { [k]: d }); assert.equal(s.mode, 'change', `${roast} ${k} ${d}`); assert.ok(s.change); }
});
test('the estimate alone changes no suggestion, and a just-right cup is never "fixed"', () => {
  for (const process of ['טבעי', 'שטוף', 'Washed / Natural', undefined]) { const l = new Lab(); l.coffee.process = process; cup(l, { score: 9 }); assert.equal(l.next().mode, 'locked'); assert.ok(l.coffee.locked); }
  const g = new Lab(); g.coffee = setGoal(g.coffee, { body: 1 }, 0); cup(g, { score: 9 }); assert.equal(g.next().mode, 'locked', 'rated against the goal: nothing is added again');
});
test('a flaw that was really tasted comes before the goal', () => {
  for (const [flaw, goal] of [[{ body: 5 }, { body: 1 }], [{ acidity: 6, sweetness: -4 }, { acidity: 1 }], [{ bitterness: 6, dryness: 5 }, { bitterness: 1 }], [{ body: -5 }, { body: -1 }], [{ acidity: 6 }, { body: 1 }]]) {
    const a = new Lab(), b = new Lab(); cup(a, { score: 5, ...flaw }); cup(b, { score: 5, ...flaw }); const plain = a.next(), s = want(b, goal);
    if (s.change && plain.change && s.change.variable === plain.change.variable) assert.equal(Math.sign(s.change.to - s.change.from), Math.sign(plain.change.to - plain.change.from), JSON.stringify([flaw, goal]));
  }
});
test('"my recipe" waits while the goal is looked for, and one tap brings it and its goal back', () => {
  const l = saved(), mine = l.coffee.locked; want(l, { body: 1 });
  assert.deepEqual(l.coffee.locked, mine); assert.equal(l.coffee.exploring, true); assert.equal(l.next().mode === 'locked', false);
  const back = stopExploring(l.coffee, 9); assert.equal(back.goal, null, 'cleared in a way that is saved'); assert.equal(back.exploring, false); assert.deepEqual(back.locked, mine);
  for (const g of [{ body: 1 }, { body: -1 }, { acidity: 1 }, undefined]) want(l, g);
  assert.deepEqual(l.coffee.locked, mine); assert.equal(l.next().mode, 'locked'); assert.equal(l.next().decline, null);
});
test('a cup that reaches the goal is saved also with a lower score than the old recipe', () => {
  const l = saved(); want(l, { body: 1 }); const b = cup(l, { score: 8 });
  assert.equal(l.coffee.locked.brewId, b.id); assert.deepEqual(l.coffee.locked.goal, { body: 1 }); assert.equal(l.next().mode, 'locked'); assert.equal(openWish(l.coffee), null);
  assert.deepEqual(wishFor(l.coffee, 'body', 1), { body: 2 }); assert.deepEqual(wishFor(l.coffee, 'body', -1), undefined);
  // Back to the first goal: the first cup is still just right for it.
  want(l, undefined); assert.equal(l.coffee.locked.brewId, 'b1'); assert.equal(l.next().mode, 'locked');
});
test('a cup that did not reach the goal keeps the search going', () => {
  const l = saved(); want(l, { body: 1 }); cup(l, { score: 7.5, body: -4 }); let s = l.next(); if (s.mode === 'repeat') { cup(l, { score: 7.5, body: -4 }); s = l.next(); }
  assert.equal(l.coffee.locked.brewId, 'b1'); assert.equal(s.mode, 'change');
});
test('correcting an old cup after the goal changed does not lose "my recipe"', () => {
  const l = saved(), mine = l.coffee.locked; want(l, { body: 1 });
  const fixed = updateLock(l.coffee, { ...l.brews[0], tasting: { ...l.brews[0].tasting, notes: 'x' } }); assert.equal(fixed.locked.brewId, mine.brewId); assert.equal(fixed.exploring, true); assert.equal(fixed.locked.goal, undefined);
  const cooled = updateLock(l.coffee, { ...l.brews[0], tasting: { ...l.brews[0].tasting, cool: taste({ score: 8.5 }) } }); assert.equal(cooled.locked.brewId, mine.brewId);
  assert.equal(updateLock(l.coffee, { ...l.brews[0], tasting: { ...l.brews[0].tasting, score: 4 } }).locked, null, 'a real correction still counts');
});
test('the goal moves the hot and the cooled rating, never the score or the diagnosis shown for the old cup', () => {
  const b = saved().brews[0]; b.tasting.cool = taste({ score: 8, body: -9 }); const title = diagnoseBrew(b, 'light').kind, m = onGoal(b, { body: 1, bitterness: -1 });
  assert.deepEqual([m.tasting.body, m.tasting.cool.body, m.tasting.bitterness, m.tasting.score, m.tasting.cool.score], [-3, -10, 3, 8.5, 8]); assert.equal(diagnoseBrew(b, 'light').kind, title); assert.equal(b.tasting.body, 0);
  assert.equal(onGoal(b, undefined), b); assert.equal(isPerfect(onGoal(saved().brews[0], { body: 1 }).tasting), false);
});
test('a new bag keeps the way to a goal; saving by hand settles it', () => {
  const l = saved(); want(l, { body: 1 }); assert.deepEqual(newBag(l.coffee, 5).goal, { body: 1 }); assert.equal(newBag(l.coffee, 5).exploring, true);
  const h = lockByHand(l.coffee, l.brews[0], 6); assert.deepEqual(h.locked.goal, { body: 1 }); assert.equal(h.exploring, false);
});
test('shapes: an estimate by roast and natural process, "just right" exactly on it, a flaw at least a ring away', () => {
  assert.notDeepEqual(targetShape({ roast: 'light', process: 'Natural' }), targetShape({ roast: 'light', process: 'Fully washed' }));
  const c = { roast: 'light', goal: { body: 1 } }, t = targetShape(c); assert.equal(t.body, 3); assert.deepEqual(cupShape(c, taste({ body: 2, acidity: -2 }), 2), t);
  for (const v of [-10, -3, 3, 10]) { const s = cupShape(c, taste({ body: v, bitterness: v }), 2); assert.ok(Math.abs(s.body - t.body) >= 1); assert.ok(s.bitterness >= 0.4 && s.bitterness <= 5.4); }
});
test('process names mean the same in every spelling; mixed text is left alone', () => {
  for (const x of ['Washed', 'fully washed', 'FULLY-WASHED', 'שטוף', ' Washed process ']) assert.equal(knownProcess(x), 'שטוף', x);
  for (const x of ['Natural', 'טבעי', 'עיבוד טבעי']) assert.equal(knownProcess(x), 'טבעי', x);
  for (const x of ['Washed / Natural', 'constructor', 'natural anaerobic', '', null, 7]) assert.equal(knownProcess(x), null, String(x));
  assert.ok(sameProcess('Fully washed', 'שטוף')); assert.ok(!sameProcess('', '')); assert.ok(sameProcess('Carbonic', 'carbonic'));
  assert.equal(parseBag('process: FULLY WASHED').process, 'שטוף'); assert.equal(parseBag('process: Washed / Natural').process, 'Washed / Natural');
  const b = (id, grind) => ({ coffeeId: id, grinderId: C40.id, actual: { grind }, tasting: { score: 9 } });
  const got = (p) => calibration({ coffee: { id: 'n', roast: 'light', process: p }, coffees: [{ id: 'a', roast: 'light', process: 'שטוף' }, { id: 'b', roast: 'light', process: 'טבעי' }], brews: [b('a', 19), b('b', 27)], grinder: C40 });
  assert.deepEqual(got('Fully washed'), got('שטוף'));
});
test('backup: a goal survives, a damaged one is dropped and the rest is restored', () => {
  const l = saved(); want(l, { body: 1 }); const coffee = { ...l.coffee, name: 'x' }, load = (c, brews = l.brews) => parseBackup(JSON.stringify(makeBackup({ coffees: [c], brews, settings: {} })));
  assert.deepEqual(load(coffee).coffees[0].goal, { body: 1 });
  for (const bad of ['junk', 5, [], { body: 'NaN' }, { sweetness: 1e9 }, { x: 1 }, { body: 0.5 }, null]) { const d = load({ ...coffee, goal: bad, locked: { ...coffee.locked, goal: bad } }, l.brews.map((b) => ({ ...b, tasting: { ...b.tasting, goal: bad } }))); assert.ok(!d.coffees[0].goal && !d.coffees[0].locked.goal && !d.brews[0].tasting.goal, JSON.stringify(bad)); assert.equal(d.coffees[0].name, 'x'); }
  assert.deepEqual(cleanGoal({ body: 1, x: 3, acidity: 9 }), { body: 1 });
});
test('the summary names the goal', () => {
  const l = saved(); want(l, { body: 1 }); const t = buildSummary({ coffee: l.coffee, brews: l.brews, grinder: C40, filter: FILTER, suggestion: l.next(), ageDays: 14, getGrinder: G, getFilter: () => FILTER });
  assert.match(t, /היעד שלי.*יותר גוף/); assert.match(t, /היעד בזמן הדירוג: רגיל/); assert.ok(ATTRS.length);
});
