import test from 'node:test';
import assert from 'node:assert/strict';
import { diagnose, isPerfect, effectiveTaste, suggest } from '../../js/core/engine.js';
import { changedVars, schedule, targetTime } from '../../js/core/recipe.js';
import { grindStep } from '../../js/core/grinders.js';
import { resolveFilter } from '../../js/core/filters.js';
import { Lab, taste, C40, G } from './helpers.mjs';

const dx = (t, o = {}) => diagnose({ taste: taste(t), timeDev: 0, ...o });

// ---------- diagnosis ----------
test('sour, not sweet, fast = under-extracted with high confidence', () => {
  const d = dx({ acidity: 6, sweetness: -4 }, { timeDev: -30 });
  assert.equal(d.kind, 'under'); assert.equal(d.confidence, 3); assert.equal(d.question, null);
});
test('bitter and dry, slow = over-extracted', () => {
  const d = dx({ bitterness: 5, dryness: 5 }, { timeDev: 30 });
  assert.equal(d.kind, 'over'); assert.equal(d.confidence, 3);
});
test('sour and bitter/dry together = uneven', () => {
  assert.equal(dx({ acidity: 5, bitterness: 5 }).kind, 'uneven');
  assert.equal(dx({ acidity: 4, dryness: 5 }).kind, 'uneven');
});
test('a slight second flaw does not hide a dominant one', () => {
  assert.equal(dx({ acidity: 9, bitterness: 3, sweetness: -5 }, { timeDev: -30 }).kind, 'under');
  assert.equal(dx({ acidity: 3, bitterness: 9 }).kind, 'over');
});
test('thin or heavy but balanced = strength', () => {
  assert.equal(dx({ body: -5 }).kind, 'weak');
  assert.equal(dx({ body: 5 }).kind, 'strong');
});
test('balanced but lacking sweetness', () => {
  const d = dx({ sweetness: -5 });
  assert.equal(d.kind, 'lowSweet'); assert.equal(d.question, null);
});
test('small slider values are treated as just right', () => {
  assert.equal(dx({ acidity: 2, bitterness: 2, sweetness: -2, body: -2, dryness: 1, score: 8 }).kind, 'perfect');
});
test('follow-up only when unclear, and the answer settles it', () => {
  assert.equal(dx({ acidity: 5, sweetness: -4 }, { timeDev: 30 }).question, 'sourType');
  assert.equal(dx({ acidity: 5 }).question, 'sourType');
  assert.equal(dx({ acidity: 5 }, { answers: { sourType: 'sharp' } }).kind, 'under');
  assert.equal(dx({ acidity: 5 }, { answers: { sourType: 'fruity' } }).kind, 'bright');
  assert.equal(dx({ bitterness: 5 }, { timeDev: -30 }).question, 'bitterType');
  assert.equal(dx({ bitterness: 5 }, { timeDev: -30, answers: { bitterType: 'drying' } }).kind, 'uneven');
  assert.equal(dx({ score: 6 }).question, 'missing');
  assert.equal(dx({ score: 6 }, { answers: { missing: 'nothing' } }).kind, 'fine');
});
test('a flavour tag can answer the follow-up', () => {
  const d = dx({ acidity: 5 }, { tags: ['grassy'] });
  assert.equal(d.kind, 'under'); assert.equal(d.question, null);
});
test('every slider combination gets a diagnosis without crashing', () => {
  const v = [-10, -3, 0, 3, 10];
  for (const acidity of v) for (const bitterness of v) for (const sweetness of v) for (const body of v) for (const dryness of v) for (const timeDev of [null, -50, 0, 50]) {
    const d = dx({ acidity, bitterness, sweetness, body, dryness: Math.max(0, dryness) }, { timeDev });
    assert.ok(d.kind && d.confidence >= 1 && d.confidence <= 3);
  }
});

// ---------- choosing one change ----------
const SOUR = { acidity: 6, sweetness: -4, score: 5 }, BITTER = { bitterness: 6, dryness: 5, score: 5 };

test('first suggestion after a bad cup changes one variable only', () => {
  const cases = [[SOUR, 'fast', 'grind', -1], [BITTER, 'slow', 'grind', 1], [{ acidity: 5, bitterness: 5 }, 'ok', 'pours', -1], [{ sweetness: -5 }, 'ok', 'split', 1], [{ body: -5 }, 'ok', 'ratio', -1], [{ body: 5 }, 'ok', 'ratio', 1]];
  for (const [t, time, variable, dir] of cases) {
    const lab = new Lab(); const b = lab.brew(t, { time }); const s = lab.next();
    assert.equal(s.mode, 'change'); assert.equal(s.change.variable, variable); assert.equal(s.change.dir, dir);
    assert.deepEqual(changedVars(b.actual, s.core, C40), [variable]);
    assert.ok(s.why && s.confidence);
  }
});
test('two possible changes: time decides which, and says why', () => {
  const a = new Lab(); a.brew({ ...SOUR }, { time: 'slow' });
  assert.equal(a.next().change.variable, 'temp'); assert.equal(a.next().why, 'slowSoHeat');
  const b = new Lab(); b.brew({ bitterness: 6, score: 5 }, { time: 'fast' });
  assert.equal(b.next().change.variable, 'temp'); assert.equal(b.next().why, 'fastSoCooler');
});
test('uneven with resting beans lengthens the bloom', () => {
  const lab = new Lab({ age: 3 }); lab.brew({ acidity: 5, bitterness: 5 });
  assert.equal(lab.next().change.variable, 'bloom');
});
test('low sweetness: total water is unchanged', () => {
  const lab = new Lab(); const b = lab.brew({ sweetness: -5 }); const s = lab.next();
  const t = targetTime(b.actual, 'light', lab.filter);
  assert.equal(schedule(b.actual, t).water, schedule(s.core, t).water);
});
test('grind change uses the grinder step; strong flaws use the bigger step', () => {
  for (const id of ['comandante-c40', '1z-jultra', '1z-kultra', 'timemore-c2', 'baratza-encore', 'df64', 'fellow-ode-2']) {
    const g = G(id), step = grindStep(g);
    const mild = new Lab({ grinder: g }); const m = mild.brew({ acidity: 4, sweetness: -4, score: 5 }, { time: 'fast' });
    assert.ok(Math.abs(m.actual.grind - mild.next().core.grind - step) < 1e-3, id);
    const hard = new Lab({ grinder: g }); const h = hard.brew({ acidity: 9, sweetness: -9, score: 3 }, { time: 'fast' });
    assert.ok(Math.abs(h.actual.grind - hard.next().core.grind - grindStep(g, true)) < 1e-3, id);
  }
});
test('the next suggestion starts from the grind that was actually used', () => {
  const lab = new Lab(); const b = lab.brew(SOUR, { time: 'fast', actual: { grind: 30 } });
  assert.notEqual(b.planned.grind, 30);
  assert.equal(lab.next().change.from, 30);
  // Correcting it later changes the advice as well.
  b.actual = { ...b.actual, grind: 27 };
  assert.equal(lab.next().change.from, 27);
});

// ---------- did it help? ----------
test('helped: continues from the new recipe in the same direction', () => {
  const lab = new Lab(); lab.brew({ acidity: 8, sweetness: -8, score: 4 }, { time: 'fast' });
  const second = lab.brew({ acidity: 4, sweetness: -4, score: 6 }, { time: 'fast' });
  const s = lab.next();
  assert.equal(s.test.outcome, 'helped'); assert.equal(s.change.variable, 'grind');
  assert.equal(s.change.from, second.actual.grind); assert.equal(s.why, 'momentum');
});
test('did not help: returns to the best recipe and tries another variable', () => {
  const lab = new Lab(); const first = lab.brew(SOUR); lab.brew({ ...SOUR, bitterness: 6, score: 3 });
  const s = lab.next();
  assert.equal(s.test.outcome, 'worse'); assert.equal(s.mode, 'change');
  assert.equal(s.core.grind, first.actual.grind);
  assert.equal(s.change.variable, 'temp');
  assert.deepEqual(changedVars(first.actual, s.core, C40), ['temp']);
});
test('small differences are noise: repeat the same recipe before changing', () => {
  const lab = new Lab(); lab.brew(SOUR);
  const b = lab.brew({ acidity: 5, sweetness: -3, score: 5.5 });
  const s = lab.next();
  assert.equal(s.test.outcome, 'inconclusive'); assert.equal(s.mode, 'repeat'); assert.equal(s.repeatReason, 'noise');
  assert.deepEqual(changedVars(b.actual, s.core, C40), []);
});
test('still no difference after the repeat: drop that change', () => {
  const lab = new Lab(); lab.brew(SOUR); lab.brew({ ...SOUR, score: 5.5 }); lab.brew(SOUR);
  const s = lab.next();
  assert.equal(s.test.outcome, 'noEffect'); assert.equal(s.mode, 'change'); assert.equal(s.change.variable, 'temp');
});
test('mixed result (one better, one worse) is inconclusive', () => {
  const lab = new Lab(); lab.brew(SOUR); lab.brew({ acidity: 1, sweetness: 0, bitterness: 5, score: 5 });
  assert.equal(lab.next().mode, 'repeat'); assert.equal(lab.next().repeatReason, 'mixed');
});
test('overshooting is measured by distance from just right', () => {
  const lab = new Lab(); lab.brew(SOUR); lab.brew({ acidity: -9, sweetness: -9, score: 4 });
  assert.equal(lab.next().test.outcome, 'worse');
});
test('more than one variable changed: never credited to one of them', () => {
  const lab = new Lab(); lab.brew(SOUR);
  lab.brew({ acidity: 1, sweetness: 0, score: 7 }, { actual: { temp: 90 } });
  const s = lab.next();
  assert.ok(s.test.confounded); assert.equal(s.test.variable, null); assert.equal(s.mode, 'repeat'); assert.equal(s.repeatReason, 'confounded');
});
test('warns when compared brews had very different bean ages', () => {
  const lab = new Lab({ age: 10 }); lab.brew(SOUR); lab.age = 40; lab.brew({ acidity: 1, score: 7 });
  assert.ok(lab.next().warnings.some((w) => w.code === 'ageCompare' && w.a === 10 && w.b === 40));
  const near = new Lab({ age: 10 }); near.brew(SOUR); near.age = 13; near.brew({ acidity: 1, score: 7 });
  assert.equal(near.next().warnings.length, 0);
});

// ---------- my recipe ----------
test('a high score with everything just right locks the recipe and stops suggestions', () => {
  const lab = new Lab(); lab.brew(SOUR); const b = lab.brew({ score: 9 });
  assert.equal(lab.coffee.locked.brewId, b.id);
  assert.equal(lab.next().mode, 'locked');
  lab.brew({ acidity: 6, score: 4 });
  assert.equal(lab.next().mode, 'locked', 'one bad cup does not reopen it');
  assert.deepEqual(changedVars(lab.next().core, b.actual, C40), []);
  lab.coffee = { ...lab.coffee, exploring: true };
  assert.equal(lab.next().mode, 'change', 'only on request');
});
test('high score alone, or just right alone, does not lock', () => {
  assert.ok(!isPerfect(taste({ acidity: 5, score: 9 })));
  assert.ok(!isPerfect(taste({ score: 7 })));
  assert.ok(!isPerfect(taste({ score: 9, cool: taste({ acidity: 7, score: 6 }) })));
  assert.ok(isPerfect(taste({ score: 8, acidity: 2 })));
});
test('an experiment replaces my recipe only when it is not clearly weaker', () => {
  const lab = new Lab(); const top = lab.brew({ score: 10 });
  lab.coffee = { ...lab.coffee, exploring: true };
  lab.brew({ score: 8 });
  assert.equal(lab.coffee.locked.brewId, top.id); assert.equal(lab.coffee.exploring, false);
  lab.coffee = { ...lab.coffee, exploring: true };
  const b = lab.brew({ score: 10 });
  assert.equal(lab.coffee.locked.brewId, b.id);
});
test('second rating is averaged with the first', () => {
  assert.equal(effectiveTaste(taste({ acidity: 6, score: 6, cool: taste({ acidity: 2, score: 8 }) })).acidity, 4);
});

// ---------- changed setup ----------
test('new paper, dose or grinder: brew the known recipe first, change nothing else', () => {
  for (const mutate of [(l) => { l.filter = resolveFilter({ filterId: 'sibarist-fast' }); }, (l) => { l.dose = 25; }, (l) => { l.grinder = G('1z-kultra'); }]) {
    const lab = new Lab(); const b = lab.brew(SOUR); mutate(lab);
    const s = lab.next();
    assert.equal(s.mode, 'rebase'); assert.equal(s.warnings.length, 1);
    assert.deepEqual(changedVars({ ...b.actual, grind: 0 }, { ...s.core, grind: 0 }, C40), []);
    lab.brew(SOUR);
    assert.equal(lab.next().mode, 'change', 'and then it continues from the new setup');
  }
});
test('unrated brews are ignored', () => {
  const lab = new Lab(); const b = lab.brew(SOUR); b.tasting = null;
  assert.equal(lab.next().mode, 'first');
});

// ---------- long runs ----------
// A coffee with a hidden ideal recipe. Taste depends on the distance from it.
function drink(core, ideal, g, rnd, noise) {
  const n = () => (rnd() - 0.5) * 2 * noise;
  const step = grindStep(g);
  const ext = (ideal.grind - core.grind) / step * 2.2 + (core.temp - ideal.temp) * 0.9 + (core.pours - ideal.pours) * 1.2;
  const str = (ideal.ratio - core.ratio) * 4;
  const swe = (core.split - ideal.split) * 3.5;
  const c = (x) => Math.max(-10, Math.min(10, Math.round(x)));
  const t = { acidity: c(-ext + n()), bitterness: c(ext * 0.9 + n()), sweetness: c(-Math.abs(ext) * 0.6 + Math.min(0, swe) + n()), body: c(str + n()), dryness: c(Math.max(0, ext * 0.7) + n()) };
  const bad = Math.abs(ext) + Math.abs(str) * 0.7 + Math.abs(swe) * 0.7;
  t.score = Math.max(1, Math.min(10, Math.round((9.3 - bad * 0.55 + n() * 0.25) * 2) / 2));
  return { t, dev: ext * 6 };
}
const rng = (s) => () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };

test('simulated coffees: improves, never loops, never leaves the limits', () => {
  let solved = 0, better = 0, runs = 0, brewsNeeded = [];
  for (const id of ['comandante-c40', '1z-jultra', 'baratza-encore', 'niche-zero']) for (const roast of ['light', 'medium', 'dark']) for (let seed = 1; seed <= 25; seed++) {
    const g = G(id), rnd = rng(seed * 7919), lab = new Lab({ roast, grinder: g });
    const start = lab.next().core;
    const ideal = { ...start, grind: start.grind + Math.round((rnd() - 0.5) * 6) * grindStep(g), temp: start.temp + Math.round((rnd() - 0.5) * 4), ratio: start.ratio + Math.round((rnd() - 0.5) * 2), split: rnd() < 0.3 ? 1 : 0 };
    let firstScore = null, bestScore = 0, repeats = 0;
    for (let i = 0; i < 15 && !lab.coffee.locked; i++) {
      const s = lab.next();
      if (s.mode === 'repeat') { repeats += 1; assert.ok(repeats <= 1, 'never two repeats in a row'); } else repeats = 0;
      const base = lab.brews.find((b) => b.id === s.baseBrewId);
      if (base) assert.ok(changedVars(base.actual, s.core, g).length <= 1, 'one variable at a time');
      const { t, dev } = drink(s.core, ideal, g, rnd, 1);
      const b = lab.brew(t, { time: 'ok' });
      b.actualTime = (b.target.min + b.target.max) / 2 + dev;
      firstScore ??= t.score; bestScore = Math.max(bestScore, t.score);
    }
    runs += 1;
    if (lab.coffee.locked) { solved += 1; brewsNeeded.push(lab.brews.length); }
    if (lab.coffee.locked || bestScore > firstScore) better += 1;
  }
  brewsNeeded.sort((a, b) => a - b);
  console.log(`simulation: ${solved}/${runs} reached "my recipe", median ${brewsNeeded[brewsNeeded.length >> 1]} brews; ${better}/${runs} improved`);
  assert.ok(solved / runs > 0.7, `solved ${solved}/${runs}`);
  assert.ok(better / runs > 0.9);
});
test('pure-noise tasting never crashes or repeats forever', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const rnd = rng(seed), lab = new Lab({ roast: 'medium' }); const v = () => Math.round((rnd() - 0.5) * 20);
    let repeats = 0;
    for (let i = 0; i < 40; i++) {
      const s = lab.next();
      repeats = s.mode === 'repeat' ? repeats + 1 : 0; assert.ok(repeats <= 1);
      lab.brew({ acidity: v(), bitterness: v(), sweetness: v(), body: v(), dryness: v(), score: 1 + Math.round(rnd() * 6) }, { time: ['ok', 'fast', 'slow', 'none'][Math.floor(rnd() * 4)] });
    }
  }
});
