// Regression tests: each one is a bug found by the QA pass (the B numbers are from its report).
import test from 'node:test';
import assert from 'node:assert/strict';
import { diagnose, diagnoseBrew, lockFrom } from '../../js/core/engine.js';
import { schedule, targetTime, changedVars, measuredTime, applyChange } from '../../js/core/recipe.js';
import { changeTitle, detectedText, effectText, testText, whyText, daysText } from '../../js/core/explain.js';
import { formatGrind, grindStep, resolveGrinder, validateGrinder } from '../../js/core/grinders.js';
import { correctedAges } from '../../js/core/freshness.js';
import { makeBackup, parseBackup } from '../../js/core/backup.js';
import { Lab, taste, C40, G, FILTER } from './helpers.mjs';

const dx = (t, o = {}) => diagnose({ taste: taste(t), timeDev: 0, ...o });

test('B3: "my recipe" keeps the pour times that were brewed', () => {
  const core = new Lab().next().core, target = targetTime(core, 'light', FILTER);
  for (const actualTime of [170, 195, 215, 235, 330]) {
    const lock = lockFrom({ id: 'b', actual: core, target, actualTime, grinderId: 'comandante-c40', filterId: FILTER.id, tasting: taste({ score: 9 }) });
    assert.deepEqual(schedule(lock.core, lock.target).steps, schedule(core, target).steps, String(actualTime));
    // ... also after the saved recipe itself is brewed and saved again.
    const again = lockFrom({ id: 'c', actual: core, target: lock.target, actualTime: 200, grinderId: 'comandante-c40', filterId: FILTER.id, tasting: taste({ score: 9 }) });
    assert.deepEqual(schedule(again.core, again.target).steps, schedule(core, target).steps, `${actualTime} twice`);
    assert.ok(lock.target.min >= schedule(core, target).steps.at(-1).at);
  }
});
test('B5: from too sour to flat or bitter is an overshoot, answered with a value between', () => {
  for (const after of [{ acidity: -6, score: 5 }, { bitterness: 7, dryness: 5, score: 3 }]) {
    const lab = new Lab(), a = lab.brew({ acidity: 6, score: 5 }), b = lab.brew(after), s = lab.next();
    assert.ok(s.test.crossed); assert.equal(s.mode, 'change'); assert.equal(s.why, 'between');
    assert.ok(s.core.grind > b.actual.grind && s.core.grind < a.actual.grind);
    const text = testText(s.test, C40); assert.match(`${text.title} ${text.text}`, /רחוק מדי/); assert.match(whyText(s.why), /ביניהם/);
  }
});
test('B5: with no value between, another variable is changed and the text does not promise a middle', () => {
  const lab = new Lab({ grinder: G('baratza-encore') }); const a = lab.brew({ acidity: 6, score: 5 }); const b = lab.brew({ acidity: -6, score: 5 }, { actual: { grind: a.actual.grind - 1 } });
  const s = lab.next(); assert.equal(s.mode, 'change'); assert.notEqual(s.change.variable, 'grind'); assert.notEqual(s.why, 'between'); assert.equal(changedVars(s.core, lab.brews.find((x) => x.id === s.baseBrewId).actual, lab.grinder).length, 1); assert.ok(b);
});
test('B6: a recipe with a lower score is never called the best', () => {
  const lab = new Lab(); lab.brew({ acidity: 9, sweetness: -7, score: 4 }, { time: 'fast' });
  const better = { acidity: 7, sweetness: -5, score: 4.5 }, b = lab.brew(better); lab.brew(better);
  const s = lab.next(); assert.equal(s.test.outcome, 'noEffect'); assert.equal(s.returnTo, null);
  assert.deepEqual(changedVars(s.core, b.actual, C40), [s.change.variable]); assert.notEqual(s.change.variable, 'grind');
});
test('B7: a forgotten "finish" is not a brewing time, a clogged brew is', () => {
  const actual = new Lab().next().core, target = targetTime(actual, 'light', FILTER), at = (actualTime) => measuredTime({ actual, target, actualTime });
  assert.equal(at(900), null); assert.equal(at(16), null); assert.equal(at(null), null); assert.equal(at(330), 330); assert.equal(at(150), 150);
  const lab = new Lab(); lab.brew({ acidity: 6, sweetness: -5, score: 5 }); lab.brews[0].actualTime = 900;
  assert.equal(lab.next().change.variable, 'grind');
  const b = { ...lab.brews[0], tasting: taste({ bitterness: 6, dryness: 5, score: 4 }), actualTime: 330 }; assert.ok(diagnoseBrew(b, 'light').evidence.includes('timeSlow'));
});
test('B8: the text matches the main flaw', () => {
  assert.equal(dx({ acidity: -9, body: -3 }).kind, 'flat'); assert.equal(dx({ sweetness: -8, body: 4 }).kind, 'lowSweet');
  assert.doesNotMatch(detectedText(dx({ sweetness: -6, body: -6 }, { tags: ['watery'] })).text, /מאוזן/);
});
test('B9: pour changes are named after what will be poured', () => {
  assert.match(changeTitle({ variable: 'split', dir: -1, from: 1, to: 0 }), /שוות/); assert.match(changeTitle({ variable: 'split', dir: 1, from: -1, to: 0 }), /שוות/);
  assert.notEqual(changeTitle({ variable: 'split', dir: 1, from: 0, to: 1 }), changeTitle({ variable: 'split', dir: 1, from: 1, to: 2 }));
});
test('B13: correcting the roast date corrects the brews; a new bag does not', () => {
  const brews = [{ id: 'a', createdAt: new Date(2026, 4, 20, 9).getTime(), ageDays: 60 }];
  assert.equal(correctedAges(brews, '2026-03-21', '2026-05-10')[0].ageDays, 10); assert.deepEqual(correctedAges(brews, '2026-03-21', '2026-05-25'), []);
});
test('B14, B15: no sourness or falling score that was not there', () => {
  assert.doesNotMatch(detectedText(dx({ bitterness: 3, dryness: 6 }, { timeDev: -40, answers: { fastBitter: 'dry' } })).text, /חמוץ/);
  const lab = new Lab(), up = { acidity: 1, bitterness: 5, score: 5.5 }; lab.brew({ acidity: 6, score: 5 }); lab.brew(up); lab.brew(up); const t = lab.next().test;
  if (t && t.outcome !== 'helped') assert.doesNotMatch(testText(t, C40).text, /לא עלה/);
});
test('B16: thin coffee reaches a stronger ratio, and a finer grind is explained by the body', () => {
  const lab = new Lab(); for (let i = 0; i < 9 && lab.next().mode !== 'exhausted'; i++) lab.brew({ body: -5, score: 5 });
  assert.ok(Math.min(...lab.brews.map((b) => b.actual.ratio)) <= 14); assert.match(effectText({ variable: 'grind', dir: -1, kind: 'weak' }), /גוף/);
});
test('B17: a step bigger than half the V60 range is refused, and a saved one is limited', () => {
  assert.ok(validateGrinder({ ...C40, step: 20 })); assert.equal(validateGrinder({ ...C40, step: 4 }), null);
  const g = resolveGrinder({ grinderOverrides: { 'comandante-c40': { step: 20 } } }, 'comandante-c40'); assert.ok(grindStep(g) <= (g.max - g.min) / 2);
  const c = applyChange(new Lab().next().core, { variable: 'grind', dir: 1 }, g); assert.ok(c.grind <= g.max);
});
test('B21: damaged details in a backup are repaired, a good backup is unchanged', () => {
  const lab = new Lab(); lab.brew({ acidity: 6, sweetness: -5, score: 5, notes: 'א', tags: ['sour'], cool: taste({ score: 5 }) }); delete lab.brews[0].tasting.cool.tags; delete lab.brews[0].tasting.cool.answers;
  const coffee = { id: 'c', name: 'קפה', roast: 'light', roastDate: '2026-05-01', notes: '' }, own = { id: 'g', name: 'שלי', kind: 'clicks', unit: 1, min: 10, max: 20, status: 'estimate', sources: [] };
  const good = { coffees: [coffee], brews: lab.brews, settings: { grinderId: 'g', filterId: 'hario-tabbed', dose: 15, coffeeId: 'c', thresholds: { green: 7, yellow: 31, red: 46 }, customGrinders: [own], grinderOverrides: {}, customFilters: [], filterFlow: {}, lastBackup: 5 } };
  const file = (d) => JSON.stringify(makeBackup(d)), same = parseBackup(file(good));
  assert.deepEqual([same.coffees, same.brews, same.settings], JSON.parse(JSON.stringify([good.coffees, good.brews, good.settings])));
  const bad = structuredClone(good); bad.settings.customGrinders[0].sources = 'abc'; bad.settings.lastBackup = 'abc'; bad.brews[0].tasting.tags = [{ a: 1 }, 'constructor', 'sour']; bad.coffees[0].notes = { a: 1 }; bad.brews[0].tasting.cool.cool = { cool: {} };
  const out = parseBackup(file(bad)); assert.deepEqual(out.settings.customGrinders[0].sources, []); assert.equal(out.settings.lastBackup, undefined); assert.deepEqual(out.brews[0].tasting.tags, ['sour']); assert.equal(out.coffees[0].notes, ''); assert.equal(out.brews[0].tasting.cool.cool, undefined);
});
test('B25, B26: numbers and singular', () => {
  assert.equal(formatGrind(G('fellow-ode-2'), 5), '5'); assert.equal(daysText(1), 'יום אחד'); assert.equal(daysText(12), '12 ימים');
});
test('no loops: a change is never suggested twice, exactly one variable changes, a lower score is never returned to', () => {
  for (let seed = 1; seed <= 200; seed++) {
    let x = seed; const rnd = () => (x = (x * 1103515245 + 12345) % 2147483648) / 2147483648, v = () => Math.round((rnd() - 0.5) * 16);
    const lab = new Lab({ roast: ['light', 'medium', 'dark'][seed % 3] }), seen = new Set();
    for (let i = 0; i < 25; i++) {
      const s = lab.next(); if (s.mode === 'exhausted' || s.mode === 'locked') break;
      const base = lab.brews.find((b) => b.id === s.baseBrewId);
      if (s.mode === 'change') { assert.deepEqual(changedVars(base.actual, s.core, C40), [s.change.variable]); const k = JSON.stringify(s.core); assert.ok(!seen.has(k), `seed ${seed}: ${k}`); seen.add(k); }
      if (s.returnTo && s.test) assert.ok(s.returnTo.score >= s.test.score, `seed ${seed}`);
      lab.brew({ acidity: v(), bitterness: v(), sweetness: v(), body: v(), dryness: v(), score: 1 + Math.round(rnd() * 13) / 2 });
    }
    assert.ok(lab.brews.length < 25, `seed ${seed} ends`);
  }
});
test('retest R4: a card never asks to set a value back and change it again to the same value', () => {
  const lab = new Lab(); const a = lab.brew({ acidity: 6, sweetness: -4, score: 7 }, { time: 'fast' });
  const b = lab.brew({ acidity: 6, sweetness: -4, score: 5 }, { time: 'fast', actual: { temp: a.actual.temp - 3 } }), s = lab.next();
  assert.equal(s.baseBrewId, a.id); assert.ok(s.returnTo.diffs.some((d) => d.variable === 'temp'));
  if (s.change?.variable === 'grind' && s.change.to === b.actual.grind) assert.ok(!s.returnTo.diffs.some((d) => d.variable === 'grind'));
  assert.equal(s.change.to, b.actual.grind, 'the case that was found');
});
