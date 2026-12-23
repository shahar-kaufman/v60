// Recipes. A "core" recipe holds only the variables that can change:
//   { dose, ratio, temp, grind, bloomMult, bloomTime, pours, split }
// Everything shown on screen (water, pour table, clock times) is derived from it.
import { sameProcess } from './process.js';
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
    hits.push({ offset: b.actual.grind - startGrind(grinder, coffee.roast), sameProcess: sameProcess(c.process, coffee.process) });
  }
  const pool = hits.some((h) => h.sameProcess) ? hits.filter((h) => h.sameProcess) : hits;
  if (!pool.length) return null;
  const s = pool.map((h) => h.offset).sort((x, y) => x - y);
  const mid = s.length >> 1;
  const offset = s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  return { offset, count: pool.length, sameProcess: pool[0].sameProcess };
}

/** Prefers stronger or weaker coffee? -1 / +1 when the last two recipes saved for other coffees moved the ratio the same way, else 0. */
export function strengthHabit({ coffee, coffees = [] }) {
  const moved = coffees.filter((c) => c.id !== coffee.id && c.locked?.score >= 8).sort((a, b) => b.locked.at - a.locked.at).slice(0, 2)
    .map((c) => c.locked.core.ratio - (ROASTS[c.roast] || ROASTS.medium).ratio);
  return moved.length === 2 && moved.every((d) => Math.abs(d) >= 0.5) && moved[0] * moved[1] > 0 ? Math.sign(moved[0]) : 0;
}

/** First recipe for a coffee, with the reasons for each adjustment. */
export function firstRecipe({ coffee, grinder, dose, freshnessKey, learned, strength = 0 }) {
  const r = ROASTS[coffee.roast] || ROASTS.medium;
  const notes = [];
  let grind = startGrind(grinder, coffee.roast);
  let bloomTime = 45;
  if (learned) { grind += learned.offset; notes.push('learned'); }
  const ratio = Math.min(LIMITS.ratio[1], Math.max(LIMITS.ratio[0], r.ratio + strength));
  if (ratio !== r.ratio) notes.push('strength');
  if (freshnessKey === 'resting') { bloomTime = 60; notes.push('resting'); }
  if (freshnessKey === 'yellow' || freshnessKey === 'red') { grind -= grindStep(grinder); notes.push('old'); }
  const core = { dose, ratio, temp: r.temp, grind: clampGrind(grinder, grind), bloomMult: 3, bloomTime, pours: 3, split: 0 };
  return { core, notes };
}

/** The dose used most in the last ten brews, or null when none was used at least three times. */
export function usualDose(brews) {
  const last = [...brews].sort((a, b) => b.createdAt - a.createdAt).slice(0, 10).map((b) => b.actual.dose);
  const times = (d) => last.filter((x) => x === d).length;
  const top = last.reduce((a, d) => (times(d) > times(a) ? d : a), last[0]);
  return times(top) >= 3 ? top : null;
}

export const waterOf = (core) => Math.round(core.dose * core.ratio);

/**
 * Full schedule. The last cumulative weight always equals the total water.
 * "My recipe" aims for the time of the good cup, but its pours keep the rhythm that was brewed: `target.base`.
 */
export function schedule(core, target) {
  const pace = target.base || target;
  const water = waterOf(core);
  const bloomWater = Math.min(Math.round(core.dose * core.bloomMult), water);
  const rest = water - bloomWater;
  const w = Array(core.pours).fill(1);
  if (core.pours >= 2) [w[0], w[1]] = SPLIT[core.split] || SPLIT[0];
  const sum = w.reduce((a, b) => a + b, 0);
  const mid = (pace.min + pace.max) / 2;
  let gap = Math.min(60, Math.max(25, Math.round((mid * 0.72 - core.bloomTime) / core.pours / 5) * 5));
  // The last pour has to leave time to drain before the target.
  if (core.pours > 1) gap = Math.max(10, Math.min(gap, Math.floor((pace.min - 15 - core.bloomTime) / (core.pours - 1) / 5) * 5));
  const steps = [{ type: 'bloom', at: 0, add: bloomWater, to: bloomWater }];
  let acc = 0;
  w.forEach((x, i) => {
    acc += x;
    const to = i === w.length - 1 ? water : bloomWater + Math.round((rest * acc) / sum);
    steps.push({ type: 'pour', n: i + 1, at: core.bloomTime + i * gap, add: to - steps[steps.length - 1].to, to });
  });
  return { water, bloomWater, steps, target };
}

/** Moves a target window, together with the one that sets the pour times. */
export function shiftTarget(t, sec) {
  const by = (x) => ({ min: x.min + sec, max: x.max + sec });
  return t.base ? { ...by(t), base: by(t.base) } : by(t);
}

/** Finish times that can be real. Before the last pour it cannot be over; far beyond the target "finish" was forgotten. */
export function timeLimits(core, target) {
  return { lo: schedule(core, target).steps.at(-1).at, hi: Math.max(target.max * 2, target.max + 180) };
}

/** The time the brew took, or null when it was not measured or cannot be real. */
export function measuredTime({ actual, target, actualTime: t }) {
  if (t == null || !target) return null;
  const { lo, hi } = timeLimits(actual, target);
  return t >= lo && t <= hi ? t : null;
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

const FINEST = { temp: 1, ratio: 0.5, bloom: 5, pours: 1, split: 1 };

/** Settings strictly between two values of one variable, nearest to `share` of the way first. */
export function between(core, variable, to, share, grinder) {
  const key = VALUE_KEY[variable], unit = variable === 'grind' ? grinder.unit : FINEST[variable];
  const n = Math.round(Math.abs(to - core[key]) / unit), sign = Math.sign(to - core[key]);
  const at = (k) => { const v = core[key] + sign * k * unit; return { ...core, [key]: variable === 'grind' ? snapGrind(grinder, v) : v }; };
  return Array.from({ length: Math.max(0, n - 1) }, (_, i) => i + 1).sort((a, b) => Math.abs(a - n * share) - Math.abs(b - n * share)).map(at);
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
