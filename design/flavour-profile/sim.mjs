// (b) Simulated owners whose taste differs from the default cup. How many brews until a really good cup?
import * as oldE from './orig/js/core/engine.js';
import * as newE from './app/js/core/engine.js';
import { GRINDERS } from './app/js/core/grinders.js';
import { resolveFilter } from './app/js/core/filters.js';
import { firstRecipe, targetTime } from './app/js/core/recipe.js';
import { diagnoseBrew } from './orig/js/core/engine.js';
import { leadOf } from './app/js/core/profile.js';
const G = (id) => GRINDERS.find((g) => g.id === id), grinder = G('comandante-c40'), filter = resolveFilter({});
const N = +process.argv[2] || 1500, CAP = 12, AX = ['acidity', 'bitterness', 'sweetness', 'body', 'dryness'];
const rng = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
// Effect of one engine step on the cup, in slider units, order AX. All sizes are assumptions; the signs are what differs.
const WORLDS = {
  // the app's own rules are right
  rules: { finer: [-1.5, 1.5, 1, 1, 1], hotter: [-1, 1, .7, .2, .5], stronger: [.7, .7, -.3, 3, 0], split: [-1.5, 0, 1.5, 0, 0], pours: [-.8, .8, .5, .5, .5], bloom: [-.3, -.3, .3, 0, -.5] },
  // drip studies: strength raises sour and bitter and lowers sweet; temperature is weak; pour split does nothing
  lab: { finer: [-1.5, 1.5, -.5, .8, 1], hotter: [-.4, .4, 0, .1, .2], stronger: [1.5, 1.5, -1.5, 2.5, .3], split: [0, 0, 0, 0, 0], pours: [-.8, .8, -.2, .4, .5], bloom: [-.3, -.3, .3, 0, -.5] },
};
const step = 2; // C40 clicks per engine step
const cup = (W, c, base) => { const f = { finer: (base.grind - c.grind) / step, hotter: (c.temp - base.temp) / 2, stronger: base.ratio - c.ratio, split: c.split - base.split, pours: c.pours - base.pours, bloom: (c.bloomTime - base.bloomTime) / 15 }; return AX.map((_, i) => Object.entries(f).reduce((s, [k, n]) => s + W[k][i] * n, 0)); };
const MIN = { acidity: 0, bitterness: 1, sweetness: 2, body: 3 };
function owner(W, r, offset, base, want) { // `want` = extra distance the owner wants, e.g. { body: 3 }
  const dev = (core) => cup(W, core, base).map((v, i) => v + offset[i] - (want()[AX[i]] || 0));
  const good = (core) => { const d = dev(core); return d.every((v, i) => (i === 4 ? v : Math.abs(v)) <= 2.5) && score(d) >= 8; };
  const score = (d) => 9.6 - .3 * d.reduce((s, v, i) => s + (i === 4 ? Math.max(0, v) : Math.abs(v)), 0);
  const rate = (core) => {
    const d = dev(core), t = Object.fromEntries(AX.map((k, i) => [k, Math.max(-10, Math.min(10, Math.round(d[i] + .8 * gauss(r))))]));
    t.score = Math.max(1, Math.min(10, Math.round((score(d) + .3 * gauss(r)) * 2) / 2)); t.tags = [];
    const low = ['sweetness', 'body', 'acidity'].sort((a, b) => d[MIN[a]] - d[MIN[b]])[0];
    t.answers = { sourType: want().acidity < 0 ? 'fruity' : 'sharp', thinType: d[0] > 1 ? 'sourish' : 'watery', bitterType: d[4] > 1 ? 'drying' : 'roasty', sweetType: d[0] > 1 ? 'sourish' : 'clean', missing: d[MIN[low]] < -1 ? { sweetness: 'sweetness', body: 'body', acidity: 'liveliness' }[low] : 'nothing' };
    return t;
  };
  return { rate, good, dev };
}
/** Is there any recipe the app could reach that this owner would call good? Others are left out: no engine can help them. */
function reachable(me, base) {
  for (const g of [-4, -3, -2, -1, 0, 1, 2, 3, 4]) for (const temp of [80, 83, 85, 87, 89, 91, 93, 95, 97, 99]) for (const ratio of [13, 14, 15, 16, 17, 18]) for (const split of [-1, 0, 1, 2]) for (const pours of [2, 3, 4])
    if (me.good({ ...base, grind: base.grind + g * step, temp, ratio, split, pours })) return true;
  return false;
}
const setup = (process, roast) => { const coffee = { id: 'c', roast, process }; return { coffee, first: firstRecipe({ coffee, grinder, dose: 15, freshnessKey: 'green' }) }; };
const mk = (core, roast, n, r, t, baseId, first) => { const tt = targetTime(core, roast, filter), slow = (first.core.grind - core.grind) / step * 9; return { id: `b${n}`, coffeeId: 'c', createdAt: n, grinderId: grinder.id, filterId: filter.id, ageDays: 14, planned: core, actual: core, target: tt, actualTime: Math.round((tt.min + tt.max) / 2 + slow + 6 * gauss(r)), baseBrewId: baseId, tasting: t }; };
/** Brews until the first truly good cup (CAP + 1 when never). */
/** The app asks at most one follow-up question; only that answer is stored. */
const asked = (b, roast) => { if (oldE.isPerfect(b.tasting)) return { ...b, tasting: { ...b.tasting, answers: {} } }; const q = diagnoseBrew({ ...b, tasting: { ...b.tasting, answers: {} } }, roast).question; return { ...b, tasting: { ...b.tasting, answers: q ? { [q]: b.tasting.answers[q] } : {} } }; };
function run(E, st, me, r, { brews = [], stamp } = {}) {
  let { coffee } = st, n = 100;
  for (let i = 1; i <= CAP; i++) {
    const s = E.suggest({ coffee, brews, grinder, filter, dose: 15, ageDays: 14, first: st.first, grinders: G });
    if (me.good(s.core)) return i;
    const t = me.rate(s.core); if (stamp && coffee.goal) t.goal = coffee.goal;
    const b = asked(mk(s.core, coffee.roast, ++n, r, t, s.baseBrewId, st.first), coffee.roast);
    brews = [...brews, b]; coffee = E.updateLock(coffee, b);
    if (coffee.locked && !coffee.exploring) coffee = E.startExploring(coffee, null, n); // it was saved by a lucky rating: the owner goes on
  }
  return CAP + 1;
}
const stat = (xs) => {  const s = [...xs].sort((a, b) => a - b), m = xs.reduce((a, b) => a + b, 0) / xs.length; return `n ${xs.length}  mean ${m.toFixed(2)}  median ${s[s.length >> 1]}  within 3: ${Math.round(100 * xs.filter((x) => x <= 3).length / xs.length)}%  never: ${(100 * xs.filter((x) => x > CAP).length / xs.length).toFixed(1)}%`; };
const DIRS = ['acidity', 'sweetness', 'body', 'bitterness'].flatMap((k) => (k === 'bitterness' ? [[k, -1]] : [[k, 1], [k, -1]]));

for (const [wn, W] of Object.entries(WORLDS).filter(([w]) => !process.argv[3] || w === process.argv[3])) {
  console.log(`\n##### world "${wn}", ${N} owners, cap ${CAP}`);
  // A. A new coffee. The owner wants one axis a step away from what the default cup gives.
  const A = { 'today': [], 'goal set right': [], 'goal set wrong way': [] };
  // B. A good cup is saved as "my recipe"; then the owner wants it a step different.
  const B = { 'today: asks for a change': [], 'today: re-rates the old cup': [], 'goal edited': [], 'goal edited, wrong axis': [] };
  const perAxis = {};
  for (let i = 0; i < N; i++) {
    const [k, d] = DIRS[i % DIRS.length], goal = { [k]: d }, roast = ['light', 'light', 'medium', 'dark'][i % 4], process = ['שטוף', 'טבעי'][(i >> 2) % 2];
    const arm = (E, g, stamp, name, box) => { const r = rng(i * 7919 + 1), st = setup(process, roast), off = AX.map(() => 1.3 * gauss(r)), me = owner(W, r, off, st.first.core, () => ({ [k]: 3 * d })); if (g) st.coffee = E.setGoal(st.coffee, g, 1); if (!reachable(me, st.first.core)) return; box[name].push(run(E, st, me, r, { stamp })); };
    arm(oldE, null, false, 'today', A); arm(newE, goal, true, 'goal set right', A); arm(newE, { [k]: -d }, true, 'goal set wrong way', A);
    // B
    const other = DIRS[(i * 5 + 3) % DIRS.length], arm2 = (E, mode, name) => {
      const r = rng(i * 104729 + 5), st = setup(process, roast), off = AX.map(() => .5 * gauss(r)); let want = {};
      const me = owner(W, r, off, st.first.core, () => want), t = me.rate(st.first.core); Object.assign(t, { score: 8.5 }); for (const a of AX) t[a] = Math.max(-2, Math.min(2, t[a]));
      let b = asked(mk(st.first.core, roast, 1, r, t, null, st.first), roast); st.coffee = E.updateLock(st.coffee, b); want = { [k]: 3 * d }; if (!reachable(me, st.first.core)) return null;
      if (mode === 'explore') st.coffee = E.startExploring(st.coffee, null, 2);
      if (mode === 'rerate') { b = asked({ ...b, tasting: me.rate(st.first.core) }, roast); st.coffee = E.updateLock(st.coffee, b); }
      if (mode === 'goal') st.coffee = E.setGoal(st.coffee, goal, 2);
      if (mode === 'wrong') st.coffee = E.setGoal(st.coffee, other[0] === k ? { [k]: -d } : { [other[0]]: other[1] }, 2);
      const x = run(E, st, me, r, { brews: [b], stamp: E === newE }); B[name].push(x); return x;
    };
    const x = arm2(oldE, 'explore', 'today: asks for a change'); arm2(oldE, 'rerate', 'today: re-rates the old cup'); const y = arm2(newE, 'goal', 'goal edited'); arm2(newE, 'wrong', 'goal edited, wrong axis');
    if (x == null) continue; const q = (perAxis[(d > 0 ? '+' : '-') + k] ||= [[], []]); q[0].push(x); q[1].push(y);
  }
  console.log('A. new coffee, taste one step from the default cup'); for (const [n, xs] of Object.entries(A)) console.log('  ', n.padEnd(30), stat(xs));
  console.log('B. saved good cup, then the owner wants one step different'); for (const [n, xs] of Object.entries(B)) console.log('  ', n.padEnd(30), stat(xs));
  const mean = (x) => (x.reduce((a, b) => a + b, 0) / x.length).toFixed(1);
  console.log('   per wish (today asks -> goal edited):', Object.entries(perAxis).map(([a, [x, y]]) => `${a} ${mean(x)}->${mean(y)}`).join('  '));
  // C. Should the estimated shape itself steer the experiments? (rule tried and measured)
  for (const [title, pick] of [['wish = the axis the estimate leads with, more', (st, i) => [leadOf(st.coffee) || 'sweetness', 1]], ['wish unrelated to the estimate', (st, i) => DIRS[i % DIRS.length]]]) {
    const C = { 'experiments as today': [], 'experiments follow the estimate': [] };
    for (let i = 0; i < N; i++) for (const lead of [false, true]) {
      newE.FLAGS.lead = lead;
      const r = rng(i * 31337 + 9), st = setup(['שטוף', 'טבעי'][(i >> 2) % 2], ['light', 'light', 'medium', 'dark'][i % 4]), off = AX.map(() => .5 * gauss(r)), [k, d] = pick(st, Math.floor(i / 8)); let want = {};
      const me = owner(W, r, off, st.first.core, () => want), t = me.rate(st.first.core); t.score = 8.5; for (const a of AX) t[a] = Math.max(-2, Math.min(2, t[a]));
      const b = asked(mk(st.first.core, st.coffee.roast, 1, r, t, null, st.first), st.coffee.roast); st.coffee = newE.startExploring(newE.updateLock(st.coffee, b), null, 2); want = { [k]: 3 * d }; if (!reachable(me, st.first.core)) continue;
      C[lead ? 'experiments follow the estimate' : 'experiments as today'].push(run(newE, st, me, r, { brews: [b] }));
    }
    newE.FLAGS.lead = false;
    console.log(`C. ${title}`); for (const [n, xs] of Object.entries(C)) console.log('  ', n.padEnd(34), stat(xs));
  }
}
// D. No goal anywhere: the new engine must answer exactly as today.
let same = 0, diff = 0;
for (let i = 0; i < 400; i++) {
  const r = rng(i + 77), st = setup('שטוף', ['light', 'medium', 'dark'][i % 3]); let co = st.coffee, cn = st.coffee, brews = [];
  for (let n = 1; n < 10; n++) {
    const arg = { grinder, filter, dose: 15, ageDays: 14, first: st.first, grinders: G, brews }, a = oldE.suggest({ ...arg, coffee: co }), b = newE.suggest({ ...arg, coffee: cn });
    delete b.toGoal; JSON.stringify(a) === JSON.stringify(b) ? same++ : diff++;
    const t = Object.fromEntries(AX.map((k) => [k, Math.max(-10, Math.min(10, Math.round(3 * gauss(r))))])); t.score = 4 + Math.round(r() * 6); if (r() < .2) for (const k of AX) t[k] = 0;
    const br = mk(a.core, st.coffee.roast, n, r, t, a.baseBrewId, st.first); brews = [...brews, br]; co = oldE.updateLock(co, br); cn = newE.updateLock(cn, br);
    if (co.locked && r() < .5) { co = oldE.startExploring(co, null, n); cn = newE.startExploring(cn, null, n); }
  }
}
console.log(`\nD. no goal set: ${same} identical suggestions, ${diff} different`);
