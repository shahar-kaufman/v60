// Regression tests: each one is a trace found by the independent review.
import test from 'node:test';
import assert from 'node:assert/strict';
import { diagnose, effectiveTaste, updateLock, unlockIfDeleted, lockFrom, options } from '../../js/core/engine.js';
import { applyChange, changedVars, VALUE_KEY } from '../../js/core/recipe.js';
import { grindStep, parseGrind, resolveGrinder, startGrind, GRINDERS } from '../../js/core/grinders.js';
import { parseBackup, makeBackup } from '../../js/core/backup.js';
import { returnText } from '../../js/core/explain.js';
import { Lab, taste, C40, G } from './helpers.mjs';

const dx = (t, o = {}) => diagnose({ taste: taste(t), timeDev: 0, ...o });
const SOUR = { acidity: 6, sweetness: -4, score: 5 };

test('a much better score wins once the repeat confirms it', () => {
  const lab = new Lab(); lab.brew({ acidity: 8, sweetness: -6, score: 4 }, { time: 'fast' });
  const t = { acidity: 1, sweetness: -1, bitterness: 3, score: 7 };
  const b = lab.brew(t); assert.equal(lab.next().mode, 'repeat');
  lab.brew(t); const s = lab.next();
  assert.equal(s.test.outcome, 'helped'); assert.equal(s.change.from, b.actual[VALUE_KEY[s.change.variable]]); assert.equal(s.returnTo, null);
});
test('a much higher score is never called worse', () => {
  const lab = new Lab(); lab.brew({ acidity: 4, score: 5 }, { time: 'fast' }); const t = { acidity: -8, score: 8 };
  lab.brew(t); assert.equal(lab.next().mode, 'repeat'); lab.brew(t); assert.equal(lab.next().test.outcome, 'helped');
});
test('changes always go the way they are described, even from values outside the limits', () => {
  const base = new Lab().next().core;
  const odd = [{ temp: 100 }, { temp: 72 }, { ratio: 19 }, { ratio: 11 }, { bloomTime: 90 }, { bloomTime: 15 }, { grind: 60 }, { grind: 1 }];
  for (const o of odd) for (const variable of ['grind', 'temp', 'ratio', 'bloom', 'pours', 'split']) for (const dir of [-1, 1]) for (const mag of [1, 2]) {
    const c = { ...base, ...o }, n = applyChange(c, { variable, dir, mag }, C40);
    if (n) { assert.equal(Math.sign(n[VALUE_KEY[variable]] - c[VALUE_KEY[variable]]), dir, JSON.stringify([o, variable, dir])); assert.deepEqual(changedVars(c, n, C40), [variable]); }
  }
});
test('a grind far outside the range can still be corrected towards it', () => {
  const lab = new Lab({ grinder: G('baratza-encore') }); lab.brew(SOUR, { actual: { grind: 25 }, time: 'fast' });
  const s = lab.next(); assert.equal(s.change.variable, 'grind'); assert.ok(s.change.to < 25);
});
test('watery, empty and fast is under-extraction, not "flat"', () => {
  assert.equal(dx({ acidity: -6, sweetness: -6, body: -6 }, { timeDev: -50, tags: ['watery'] }).kind, 'under');
  assert.notEqual(options({ kind: 'flat', time: 'fast', severity: 1, confidence: 2 }, { core: { bloomTime: 45 } })[0].variable, 'grind');
});
test('actual time is part of the diagnosis', () => {
  const opts = (d, roast = 'light') => options(d, { roast, core: { bloomTime: 45 } })[0];
  const dark = dx({ bitterness: 6 }, { timeDev: 60, roast: 'dark' });
  assert.deepEqual([opts(dark, 'dark').variable, opts(dark, 'dark').dir], ['grind', 1]);
  assert.deepEqual([opts(dx({ body: -5 }, { timeDev: -60 })).variable, opts(dx({ body: -5 }, { timeDev: -60 })).dir], ['grind', -1]);
  assert.deepEqual([opts(dx({ body: 5 }, { timeDev: 60 })).variable, opts(dx({ body: 5 }, { timeDev: 60 })).dir], ['grind', 1]);
  assert.equal(dx({ sweetness: -6 }, { timeDev: -28 }).question, 'sweetType');
  assert.equal(opts(dx({ sweetness: -6 }, { timeDev: 70 })).why, 'splitDespiteTime');
});
test('momentum stops when the clock says the grind is already too fine', () => {
  const lab = new Lab(); lab.brew({ acidity: 9, sweetness: -8, score: 3 }, { time: 'fast' }); lab.brew({ acidity: 5, sweetness: -4, score: 5 }, { time: 'slow' });
  const s = lab.next(); assert.equal(s.change.variable, 'temp'); assert.equal(s.why, 'slowSoHeat');
});
test('momentum needs the same problem to remain', () => {
  const lab = new Lab(); lab.brew(SOUR, { time: 'fast' }); lab.brew({ body: -5, score: 7 });
  assert.notEqual(lab.next().why, 'momentum');
});
test('manual "my recipe" follows a corrected grind; a deleted brew unlocks', () => {
  const lab = new Lab(); const b = lab.brew(SOUR); const c = { ...lab.coffee, locked: lockFrom(b, true) };
  const fixed = { ...b, actual: { ...b.actual, grind: 26 } };
  assert.equal(updateLock(c, fixed).locked.core.grind, 26); assert.ok(updateLock(c, fixed).locked.manual);
  assert.equal(unlockIfDeleted(c, b.id).locked, null); assert.equal(unlockIfDeleted(c, 'other'), c);
});
test('going back to an earlier recipe says what to set back', () => {
  const lab = new Lab(); const a = lab.brew(SOUR), b = lab.brew({ ...SOUR, bitterness: 7, dryness: 5, score: 3 }); const s = lab.next();
  assert.deepEqual(s.returnTo.diffs, [{ variable: 'grind', from: b.actual.grind, to: a.actual.grind }]);
  assert.ok(returnText(s.returnTo, C40).includes(`טחינה ${b.actual.grind} ← ${a.actual.grind}`));
});
test('typing slips in the grind are refused', () => {
  assert.equal(parseGrind(C40, '250000'), null); assert.equal(parseGrind(G('baratza-encore'), '99'), null); assert.equal(parseGrind(G('1z-kultra'), '85'), null);
  for (const g of GRINDERS) assert.ok(parseGrind(g, String(Math.round(g.max))) != null, g.id);
});
test('experiments cannot lower "my recipe" step by step', () => {
  const lab = new Lab(); const top = lab.brew({ score: 9.5 });
  for (const score of [9, 8.5, 8]) { lab.coffee = { ...lab.coffee, exploring: true }; lab.brew({ score }); }
  assert.equal(lab.coffee.locked.brewId, top.id);
});
test('heavy and not sweet is a strength problem; too sweet is not "flat"', () => {
  assert.equal(dx({ sweetness: -6, body: 6 }).kind, 'strong'); assert.equal(dx({ sweetness: 5 }).kind, 'cloying');
});
test('one weaker cup with much older beans does not rule a change out', () => {
  const lab = new Lab({ age: 8 }); lab.brew({ ...SOUR, score: 6 }); lab.age = 45; lab.brew({ ...SOUR, score: 4 });
  const s = lab.next(); assert.equal(s.mode, 'repeat'); assert.equal(s.repeatReason, 'age');
});
test('a strong flaw does not double the step on coarse grinders', () => {
  for (const id of ['hario-skerton-pro', 'baratza-encore', 'timemore-c2', 'timemore-c3']) assert.equal(grindStep(G(id), true), grindStep(G(id)), id);
});
test('a flaw that appears only after cooling is not averaged away', () => {
  assert.equal(effectiveTaste(taste({ score: 9, cool: taste({ acidity: 4, score: 8 }) })).acidity, 3);
  assert.equal(effectiveTaste(taste({ acidity: -4, cool: taste({ acidity: 4 }) })).acidity, 0);
});
test('experimenting starts from the recipe the user chose', () => {
  const lab = new Lab(); const a = lab.brew(SOUR, { time: 'fast' }); lab.brew({ acidity: 3, sweetness: -3, score: 7 });
  lab.coffee = { ...lab.coffee, locked: lockFrom(a, true), exploring: true };
  assert.equal(lab.next().baseBrewId, lab.brews[1].id, 'a later, better recipe still counts');
  const lab2 = new Lab(); lab2.brew({ acidity: 3, sweetness: -3, score: 7 }, { time: 'fast' }); const mine = lab2.brew(SOUR, { actual: { grind: 28 } });
  lab2.coffee = { ...lab2.coffee, locked: lockFrom(mine, true), exploring: true };
  assert.equal(lab2.next().change.from, 28);
});
test('correcting only the step keeps the maker\'s roast settings', () => {
  assert.equal(startGrind(resolveGrinder({ grinderId: 'df64', grinderOverrides: { df64: { step: 3 } } }), 'light'), 55);
});
test('confidence drops after a failed attempt; small dose changes are mentioned', () => {
  const lab = new Lab(); lab.brew(SOUR, { time: 'fast' }); const before = lab.next().confidence; lab.brew({ ...SOUR, bitterness: 7, score: 3 });
  assert.ok(lab.next().confidence < before); lab.dose = 16.5; assert.ok(lab.next().warnings.some((w) => w.code === 'doseChanged'));
});
test('backup: prototype names, duplicates and bad settings', () => {
  const l = new Lab(); Object.assign(l.coffee, { name: 'א' }); l.brew(SOUR); const mk = (f) => { const d = JSON.parse(JSON.stringify(makeBackup({ coffees: [l.coffee], brews: l.brews, settings: { dose: 'x', filterFlow: { a: 'constructor' }, grinderOverrides: { df64: { step: 3 } } } }))); f(d); return JSON.stringify(d); };
  assert.throws(() => parseBackup(mk((d) => { d.coffees[0].roast = 'constructor'; }))); assert.throws(() => parseBackup(mk((d) => { d.brews.push(d.brews[0]); })));
  const { settings } = parseBackup(mk(() => {})); assert.equal(settings.dose, undefined); assert.deepEqual(settings.filterFlow, {}); assert.deepEqual(settings.grinderOverrides, { df64: { step: 3 } });
});
