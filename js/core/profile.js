// The flavour target of a coffee. Its shape is an estimate from roast and process, and changes no recipe.
// What the owner wants different is `coffee.goal`: { acidity?, sweetness?, body?, bitterness? }, whole steps from -2 (less) to 2 (more).
// Ratings are distances from the goal, so every cup keeps the goal it was rated for in `tasting.goal`, and "my recipe" in `locked.goal`.
import { knownProcess } from './process.js';

export const GOAL_AXES = ['acidity', 'sweetness', 'body', 'bitterness'];
export const GOAL_STEP = 3; // slider units in one step: the smallest distance the engine treats as a flaw. An assumption.
const MOST = 2;

// Levels 1..5
const BASE = {
  light: { acidity: 4, sweetness: 3, body: 2, bitterness: 2 },
  medium: { acidity: 3, sweetness: 3, body: 3, bitterness: 3 },
  dark: { acidity: 2, sweetness: 2, body: 4, bitterness: 4 },
};
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const isNatural = (coffee) => knownProcess(coffee.process) === 'טבעי';

/** The shape of the target: the estimate, moved by the owner's goal. */
export function targetShape(coffee) {
  const p = { ...(BASE[coffee.roast] || BASE.medium) };
  if (isNatural(coffee)) { p.acidity -= 1; p.body += 1; }
  for (const k of GOAL_AXES) p[k] = clamp(p[k] + (coffee.goal?.[k] || 0), 1, 5);
  return p;
}
/** The cup on the same rings: "just right" sits exactly on the target, a flaw is a ring or more away from it. */
export function cupShape(coffee, taste, deadZone) {
  const p = targetShape(coffee);
  for (const k of GOAL_AXES) if (Math.abs(taste[k]) > deadZone) p[k] = clamp(p[k] + taste[k] / GOAL_STEP, 0.4, 5.4);
  return p;
}

/** Only known axes with whole steps; undefined when nothing is left. Also used on backups, so `g` can be anything. */
export function cleanGoal(g) {
  const out = {};
  for (const k of GOAL_AXES) { const v = g?.[k]; if (Number.isInteger(v) && v && Math.abs(v) <= MOST) out[k] = v; }
  return Object.keys(out).length ? out : undefined;
}
/** Steps per axis from one goal to another; null when they are the same. */
export function goalMoves(from, to) {
  const out = {};
  for (const k of GOAL_AXES) { const d = (to?.[k] || 0) - (from?.[k] || 0); if (d) out[k] = d; }
  return Object.keys(out).length ? out : null;
}
/** What was asked for and not reached yet: the distance from the goal of "my recipe". */
export const openWish = (coffee) => goalMoves(coffee.locked?.goal, coffee.goal);
/** The goal after asking for one thing: a step from what "my recipe" already gives. An earlier wish that was not reached is replaced. */
export function wishFor(coffee, axis, dir) {
  const had = coffee.locked?.goal;
  return cleanGoal({ ...had, [axis]: clamp((had?.[axis] || 0) + dir, -MOST, MOST) });
}
