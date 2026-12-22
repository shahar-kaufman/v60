// Recipes. A "core" recipe holds only the variables that can change:
//   { dose, ratio, temp, grind, bloomMult, bloomTime, pours, split }
// Everything shown on screen (water, pour table, clock times) is derived from it.
import { startGrind, clampGrind, grindStep, sameGrind, grindBounds, snapGrind } from './grinders.js';

export const ROASTS = {
  light: { label: 'בהירה', temp: 95, ratio: 16, time: [180, 210] },
  medium: { label: 'בינונית', temp: 92, ratio: 16, time: [165, 195] },
  dark: { label: 'כהה', temp: 87, ratio: 15, time: [150, 180] },
};

export const LIMITS = { temp: [80, 99], ratio: [13, 18], bloomTime: [30, 75], pours: [2, 5], split: [-1, 2], dose: [8, 40] };

// Weights of the first two pours after the bloom. The total never changes.
const SPLIT = { '-1': [1.3, 0.7], 0: [1, 1], 1: [0.7, 1.3], 2: [0.5, 1.5] };
export const SPLIT_LABEL = { '-1': 'ראשונה גדולה, שנייה קטנה', 0: 'מזיגות שוות', 1: 'ראשונה קטנה, שנייה גדולה', 2: 'ראשונה קטנה מאוד, שנייה גדולה מאוד' };

/** Moves a value in one direction, stopping at the limit on that side. Null if it cannot move that way. */
function move([lo, hi], value, delta) {
  const next = delta > 0 ? Math.min(hi, value + delta) : Math.max(lo, value + delta);
  return Math.sign(next - value) === Math.sign(delta) ? next : null;
}

export function targetTime(core, roast, filter) {
  const [a, b] = (ROASTS[roast] || ROASTS.medium).time;
  const shift = (filter?.shift || 0) + Math.round((core.dose - 15) * 4) + (core.bloomTime - 45) + (core.pours - 3) * 10;
  const round5 = (x) => Math.round(x / 5) * 5;
  return { min: Math.max(90, round5(a + shift)), max: Math.max(120, round5(b + shift)) };
}

/** Grind habits learned from other coffees with the same roast on the same grinder (score 8+). */
export function calibration({ coffee, coffees = [], brews = [], grinder }) {
  const hits = [];
  for (const b of brews) {
    if (b.coffeeId === coffee.id || b.grinderId !== grinder.id || !(b.tasting?.score >= 8)) continue;
    const c = coffees.find((x) => x.id === b.coffeeId);
    if (!c || c.roast !== coffee.roast) continue;
    hits.push({ offset: b.actual.grind - startGrind(grinder, coffee.roast), sameProcess: !!c.process && c.process === coffee.process });
  }
  const pool = hits.some((h) => h.sameProcess) ? hits.filter((h) => h.sameProcess) : hits;
  if (!pool.length) return null;
  const s = pool.map((h) => h.offset).sort((x, y) => x - y);
  const mid = s.length >> 1;
  const offset = s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  return { offset, count: pool.length, sameProcess: pool[0].sameProcess };
}

/** First recipe for a coffee, with the reasons for each adjustment. */
export function firstRecipe({ coffee, grinder, dose, freshnessKey, learned }) {
  const r = ROASTS[coffee.roast] || ROASTS.medium;
  const notes = [];
  let grind = startGrind(grinder, coffee.roast);
  let bloomTime = 45;
  if (learned) { grind += learned.offset; notes.push('learned'); }
  if (freshnessKey === 'resting') { bloomTime = 60; notes.push('resting'); }
  if (freshnessKey === 'yellow' || freshnessKey === 'red') { grind -= grindStep(grinder); notes.push('old'); }
  const core = { dose, ratio: r.ratio, temp: r.temp, grind: clampGrind(grinder, grind), bloomMult: 3, bloomTime, pours: 3, split: 0 };
  return { core, notes };
}

export const waterOf = (core) => Math.round(core.dose * core.ratio);

/** Full schedule. The last cumulative weight always equals the total water. */
export function schedule(core, target) {
  const water = waterOf(core);
  const bloomWater = Math.min(Math.round(core.dose * core.bloomMult), water);
  const rest = water - bloomWater;
  const w = Array(core.pours).fill(1);
  if (core.pours >= 2) [w[0], w[1]] = SPLIT[core.split] || SPLIT[0];
  const sum = w.reduce((a, b) => a + b, 0);
  const mid = (target.min + target.max) / 2;
  let gap = Math.min(60, Math.max(25, Math.round((mid * 0.72 - core.bloomTime) / core.pours / 5) * 5));
  // The last pour has to leave time to drain before the target.
  if (core.pours > 1) gap = Math.max(10, Math.min(gap, Math.floor((target.min - 15 - core.bloomTime) / (core.pours - 1) / 5) * 5));
  const steps = [{ type: 'bloom', at: 0, add: bloomWater, to: bloomWater }];
  let acc = 0;
  w.forEach((x, i) => {
    acc += x;
    const to = i === w.length - 1 ? water : bloomWater + Math.round((rest * acc) / sum);
    steps.push({ type: 'pour', n: i + 1, at: core.bloomTime + i * gap, add: to - steps[steps.length - 1].to, to });
  });
  return { water, bloomWater, steps, target };
}

/** Applies one change; returns null when it would leave the allowed range or change nothing.
 *  A recipe the user set outside the range can still move back towards it. */
export function applyChange(core, { variable, dir, mag = 1 }, grinder) {
  const next = { ...core };
  switch (variable) {
    case 'grind': {
      const { lo, hi } = grindBounds(grinder);
      next.grind = snapGrind(grinder, core.grind + dir * grindStep(grinder, mag >= 2));
      if ((dir < 0 && next.grind < lo - 1e-6) || (dir > 0 && next.grind > hi + 1e-6) || sameGrind(grinder, next.grind, core.grind)) return null;
      return next;
    }
    case 'temp': next.temp = move(LIMITS.temp, core.temp, dir * (mag >= 2 ? 3 : 2)); break;
    case 'ratio': next.ratio = move(LIMITS.ratio, core.ratio, dir); break;
    case 'bloom': next.bloomTime = move(LIMITS.bloomTime, core.bloomTime, dir * 15); break;
    case 'pours': next.pours = move(LIMITS.pours, core.pours, dir); break;
    case 'split': if (core.pours < 2) return null; next.split = move(LIMITS.split, core.split, dir); break;
    default: throw new Error(`unknown variable ${variable}`);
  }
  return next[VALUE_KEY[variable]] == null || !changedVars(core, next, grinder).length ? null : next;
}

/** Which variables differ between two core recipes. */
export function changedVars(a, b, grinder) {
  const out = [];
  if (!sameGrind(grinder, a.grind, b.grind)) out.push('grind');
  if (Math.abs(a.temp - b.temp) >= 1) out.push('temp');
  if (Math.abs(a.ratio - b.ratio) >= 0.3) out.push('ratio');
  if (Math.abs(a.bloomTime - b.bloomTime) >= 5 || Math.abs(a.bloomMult - b.bloomMult) >= 0.3) out.push('bloom');
  if (a.pours !== b.pours) out.push('pours');
  if (a.split !== b.split) out.push('split');
  return out;
}

export const VALUE_KEY = { grind: 'grind', temp: 'temp', ratio: 'ratio', bloom: 'bloomTime', pours: 'pours', split: 'split' };

export const doseDiffers = (a, b) => Math.abs(a - b) / Math.max(a, b) > 0.12;

export function mmss(sec) {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
