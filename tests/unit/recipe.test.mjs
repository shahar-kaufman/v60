import test from 'node:test';
import assert from 'node:assert/strict';
import { firstRecipe, schedule, targetTime, applyChange, changedVars, calibration, waterOf, LIMITS } from '../../js/core/recipe.js';
import { C40, FILTER } from './helpers.mjs';
import { resolveFilter } from '../../js/core/filters.js';

const first = (roast, freshnessKey = 'green', dose = 15) => firstRecipe({ coffee: { roast }, grinder: C40, dose, freshnessKey });

test('first recipe follows the agreed table', () => {
  assert.deepEqual(['light', 'medium', 'dark'].map((r) => { const { core } = first(r); return [core.temp, core.ratio, core.bloomTime, core.pours]; }),
    [[95, 16, 45, 3], [92, 16, 45, 3], [87, 15, 45, 3]]);
  assert.deepEqual(targetTime(first('light').core, 'light', FILTER), { min: 180, max: 210 });
  assert.equal(waterOf(first('light').core), 240);
});
test('bean age: resting gets a longer bloom, old gets a finer grind', () => {
  assert.equal(first('medium', 'resting').core.bloomTime, 60);
  assert.ok(first('medium', 'red').core.grind < first('medium').core.grind);
});
test('filter flow and dose move the target time', () => {
  const { core } = first('medium');
  const t = (f, d = 15) => targetTime({ ...core, dose: d }, 'medium', resolveFilter({ filterId: f })).min;
  assert.ok(t('sibarist-fast') < t('hario-tabbed') && t('hario-tabbed') < t('hario-untabbed'));
  assert.ok(t('hario-tabbed', 25) > t('hario-tabbed', 15));
});
test('every schedule is ordered, positive and ends exactly on the total water', () => {
  for (const roast of ['light', 'medium', 'dark']) for (let dose = 8; dose <= 40; dose += 0.5) for (const pours of [2, 3, 4, 5]) for (const split of [-1, 0, 1, 2]) for (const bloomTime of [30, 45, 60, 75]) {
    const core = { ...first(roast, 'green', dose).core, pours, split, bloomTime };
    const target = targetTime(core, roast, FILTER);
    const s = schedule(core, target);
    assert.equal(s.steps.at(-1).to, waterOf(core));
    assert.equal(s.steps.reduce((a, x) => a + x.add, 0), waterOf(core));
    s.steps.forEach((x, i) => { assert.ok(x.add > 0); if (i) assert.ok(x.at > s.steps[i - 1].at); });
    assert.ok(s.steps.at(-1).at < target.min, `last pour ${s.steps.at(-1).at} must be before ${target.min} (${roast} ${dose} ${pours} ${bloomTime})`);
  }
});
test('sweetness split: smaller first pour, larger second, same total', () => {
  const { core } = first('medium');
  const next = applyChange(core, { variable: 'split', dir: 1 }, C40);
  const t = targetTime(core, 'medium', FILTER);
  const a = schedule(core, t), b = schedule(next, t);
  assert.ok(b.steps[1].add < a.steps[1].add && b.steps[2].add > a.steps[2].add && b.steps[1].add < b.steps[2].add);
  assert.equal(a.water, b.water);
  assert.equal(a.bloomWater, b.bloomWater);
  assert.ok(Math.abs(a.steps[3].add - b.steps[3].add) <= 1);
  assert.deepEqual(changedVars(core, next, C40), ['split']);
});
test('each change moves exactly one variable and respects limits', () => {
  const { core } = first('light');
  for (const variable of ['grind', 'temp', 'ratio', 'bloom', 'pours', 'split']) for (const dir of [-1, 1]) {
    let c = core;
    for (let i = 0; i < 60; i++) {
      const n = applyChange(c, { variable, dir }, C40);
      if (!n) break;
      assert.deepEqual(changedVars(c, n, C40), [variable]);
      c = n;
      assert.ok(i < 59, `${variable} never stops`);
    }
    assert.ok(c.temp >= LIMITS.temp[0] && c.temp <= LIMITS.temp[1] && c.ratio >= 13 && c.ratio <= 18 && c.pours >= 2 && c.pours <= 5);
  }
});
test('learns grind habits from good brews of similar coffees only', () => {
  const coffee = { id: 'n', roast: 'light', process: 'שטוף' };
  const coffees = [coffee, { id: 'a', roast: 'light', process: 'שטוף' }, { id: 'd', roast: 'dark' }];
  const base = first('light').core.grind;
  const b = (coffeeId, grind, score, grinderId = C40.id) => ({ coffeeId, grinderId, actual: { grind }, tasting: { score } });
  assert.equal(calibration({ coffee, coffees, brews: [b('a', base - 2, 9)], grinder: C40 }).offset, -2);
  assert.equal(calibration({ coffee, coffees, brews: [b('a', base - 2, 5), b('d', 20, 9), b('a', 10, 9, 'other'), b('n', 10, 9)], grinder: C40 }), null);
});
