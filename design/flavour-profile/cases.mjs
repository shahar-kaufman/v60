// (a) The same ratings on different coffees, before (orig/) and after (app/).
import * as oldE from './orig/js/core/engine.js';
import * as newE from './app/js/core/engine.js';
import { target, estimate } from './app/js/core/profile.js';
import { GRINDERS } from './app/js/core/grinders.js';
import { resolveFilter } from './app/js/core/filters.js';
import { firstRecipe, targetTime } from './app/js/core/recipe.js';
const G = (id) => GRINDERS.find((g) => g.id === id), grinder = G('comandante-c40'), filter = resolveFilter({});
const T = (o) => ({ acidity: 0, bitterness: 0, sweetness: 0, body: 0, dryness: 0, score: 6, tags: [], answers: {}, ...o });
const show = (s) => (s.change ? `${s.change.variable} ${s.change.from}->${s.change.to} (${s.diagnosis.kind}, why ${s.why}, conf ${s.confidence}${s.toGoal?.length ? ', toGoal ' + s.toGoal.map((g) => (g.dir > 0 ? '+' : '-') + g.axis) : ''})` : s.mode + (s.mode === 'first' ? ` 1:${s.core.ratio} ${s.core.temp}° split ${s.core.split} [${s.notes}]` : ''));
const coffees = {
  'Guji natural, light, no goal': { roast: 'light', process: 'טבעי' },
  'Rwanda washed, light, no goal': { roast: 'light', process: 'שטוף' },
  'Rwanda washed, light, goal body+': { roast: 'light', process: 'שטוף', goal: { body: 1 } },
  'Guji natural, light, goal acidity+': { roast: 'light', process: 'טבעי', goal: { acidity: 1 } },
  'Blend, light, goal acidity-': { roast: 'light', goal: { acidity: -1 } },
  'Dark, goal bitterness-': { roast: 'dark', goal: { bitterness: -1 } },
};
const run = (E, coffee, tasting, lock) => {
  const first = firstRecipe({ coffee, grinder, dose: 15, freshnessKey: 'green' }), t = targetTime(first.core, coffee.roast, filter);
  const b = tasting && { id: 'b1', coffeeId: 'c', createdAt: 1, grinderId: grinder.id, filterId: filter.id, ageDays: 14, planned: first.core, actual: first.core, target: t, actualTime: (t.min + t.max) / 2, baseBrewId: null, tasting };
  let c = { id: 'c', ...coffee, goal: undefined };
  if (lock) c = E.updateLock(c, b);
  if (E.setGoal) c = E.setGoal(c, coffee.goal, 2); 
  return show(E.suggest({ coffee: c, brews: b ? [b] : [], grinder, filter, dose: 15, ageDays: 14, first, grinders: G }));
};
const ratings = { 'before the first cup': null, 'all just right, 8.5 (saved as my recipe), goal set afterwards': T({ score: 8.5 }), 'body -4, sweetness 0, score 6 (rated before the goal)': T({ body: -4 }), 'acidity +4 fruity, score 6 (rated before the goal)': T({ acidity: 4, answers: { sourType: 'fruity' } }) };
for (const [n, c] of Object.entries(coffees)) console.log(n.padEnd(38), 'estimate', JSON.stringify(Object.values(estimate(c))), 'target', JSON.stringify(Object.values(target(c))), '[acid, sweet, body, bitter]');
for (const [rn, r] of Object.entries(ratings)) {
  console.log(`\n== ${rn}`);
  for (const [n, c] of Object.entries(coffees)) console.log(`  ${n.padEnd(36)} BEFORE ${run(oldE, c, r, r?.score >= 8).padEnd(62)} AFTER ${run(newE, c, r, r?.score >= 8)}`);
}
