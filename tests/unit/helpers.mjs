import { GRINDERS } from '../../js/core/grinders.js';
import { resolveFilter } from '../../js/core/filters.js';
import { firstRecipe, targetTime } from '../../js/core/recipe.js';
import { suggest, updateLock } from '../../js/core/engine.js';

export const G = (id) => GRINDERS.find((g) => g.id === id);
export const C40 = G('comandante-c40');
export const FILTER = resolveFilter({});
export const taste = (o = {}) => ({ acidity: 0, bitterness: 0, sweetness: 0, body: 0, dryness: 0, score: 6, tags: [], answers: {}, ...o });

/** Drives the engine the way the app does: suggest -> brew -> rate -> suggest. */
export class Lab {
  constructor({ roast = 'light', grinder = C40, dose = 15, age = 14 } = {}) {
    Object.assign(this, { coffee: { id: 'c', roast }, grinder, filter: FILTER, dose, age, brews: [], n: 0 });
  }
  next() {
    const first = firstRecipe({ coffee: this.coffee, grinder: this.grinder, dose: this.dose, freshnessKey: 'green' });
    return suggest({ coffee: this.coffee, brews: this.brews, grinder: this.grinder, filter: this.filter, dose: this.dose, ageDays: this.age, first, grinders: G });
  }
  brew(t, { actual = {}, time = 'ok' } = {}) {
    const s = this.next();
    const core = { ...s.core, ...actual };
    const target = targetTime(core, this.coffee.roast, this.filter);
    const actualTime = { ok: (target.min + target.max) / 2, fast: target.min - 25, slow: target.max + 25, none: null }[time];
    const b = { id: `b${++this.n}`, coffeeId: 'c', createdAt: this.n, grinderId: this.grinder.id, filterId: this.filter.id, ageDays: this.age, planned: s.core, actual: core, target, actualTime, baseBrewId: s.baseBrewId, tasting: taste(t) };
    this.brews.push(b);
    this.coffee = updateLock(this.coffee, b);
    return b;
  }
}
