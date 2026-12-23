// The improvement engine. Pure functions: everything is recomputed from the brew history,
// so correcting an old brew (for example its real grind) changes the next suggestion too.
//
// Taste values run from -10 (too little) through 0 (just right) to +10 (too much).
import { applyChange, between, changedVars, doseDiffers, measuredTime, schedule, VALUE_KEY } from './recipe.js';
import { mapGrind } from './grinders.js';
import { agesFarApart, DEFAULT_THRESHOLDS } from './freshness.js';
import { GOAL_STEP, cleanGoal, goalMoves, openWish } from './profile.js';

export const DEAD_ZONE = 2;     // |value| up to this counts as "just right"
export const TASTE_NOISE = 3;   // a taste change smaller than this is noise
export const SCORE_NOISE = 1;   // a score change smaller than this is noise
export const HIGH_SCORE = 8;    // score needed, with everything "just right", to lock "my recipe"
export const DECLINE = 1.5;     // points below the saved score, two cups in a row, that mean "my recipe" stopped working
export const TIME_MARGIN = 10;  // seconds outside the target window that still count as on time

export const ATTRS = ['acidity', 'bitterness', 'sweetness', 'body', 'dryness'];

// ---------- taste ----------

/**
 * One set of values per brew: hot tasting, averaged with the cooled one when it exists.
 * A flaw found in only one of the two is kept as a mild flaw instead of being averaged away.
 */
export function effectiveTaste(tasting) {
  const cool = tasting.cool;
  const out = {};
  for (const k of [...ATTRS, 'score']) out[k] = cool ? (tasting[k] + cool[k]) / 2 : tasting[k];
  if (cool) for (const k of ATTRS) {
    const [a, b] = [tasting[k], cool[k]].sort((x, y) => Math.abs(y) - Math.abs(x));
    const opposite = Math.abs(b) > DEAD_ZONE && Math.sign(a) !== Math.sign(b);
    if (Math.abs(out[k]) <= DEAD_ZONE && Math.abs(a) > DEAD_ZONE && !opposite) out[k] = Math.sign(a) * (DEAD_ZONE + 1);
  }
  out.dryness = Math.max(0, out.dryness); // "less dry than usual" is not a flaw
  return out;
}

const allJustRight = (t) => ATTRS.every((k) => (k === 'dryness' ? t[k] <= DEAD_ZONE : Math.abs(t[k]) <= DEAD_ZONE));

/** High score and everything just right, both hot and (if rated) cooled. */
export function isPerfect(tasting) {
  if (!tasting) return false;
  return [tasting, tasting.cool].filter(Boolean).every((t) => t.score >= HIGH_SCORE && allJustRight(t));
}

// A goal is a wish, not a flaw: the follow-up question about it is answered already.
const WISH_ANSWERS = { acidity: ['sourType', 'fruity', 1], bitterness: ['bitterType', 'roasty', 1], sweetness: ['sweetType', 'clean', -1], body: ['thinType', 'watery', -1] };
/**
 * The brew as it stands against today's goal. Only a goal that changed after the rating moves the values; the score and the saved data stay.
 * Adds `moves` (steps per axis) and `rated` (the values as they were given).
 */
export function onGoal(brew, goal) {
  const moves = brew.tasting && goalMoves(brew.tasting.goal, goal);
  if (!moves) return brew;
  const shift = (t) => ({ ...t, ...Object.fromEntries(Object.entries(moves).map(([k, d]) => [k, Math.min(10, Math.max(-10, t[k] - d * GOAL_STEP))])) });
  const tasting = shift(brew.tasting), answers = { ...brew.tasting.answers };
  if (tasting.cool) tasting.cool = shift(tasting.cool);
  for (const k of Object.keys(moves)) { const [q, a, side] = WISH_ANSWERS[k]; if (Math.abs(brew.tasting[k]) <= DEAD_ZONE && Math.sign(tasting[k]) === side) answers[q] ??= a; }
  return { ...brew, tasting: { ...tasting, answers, moves, rated: brew.tasting } };
}

const excess = (v) => Math.max(0, Math.abs(v) - DEAD_ZONE);
const totalDefect = (t) => ATTRS.reduce((s, k) => s + excess(t[k]), 0);

/** Seconds outside the target window: negative = fast, positive = slow, null = not measured. */
export function timeDeviation(brew) {
  const s = measuredTime(brew);
  if (s == null) return null;
  if (s < brew.target.min) return s - brew.target.min;
  if (s > brew.target.max) return s - brew.target.max;
  return 0;
}

const timeState = (dev) => (dev == null ? 'unknown' : dev < -TIME_MARGIN ? 'fast' : dev > TIME_MARGIN ? 'slow' : 'ok');

// ---------- diagnosis ----------

export const QUESTIONS = {
  sourType: ['sharp', 'fruity'],
  bitterType: ['roasty', 'drying'],
  thinType: ['watery', 'sourish'],
  sweetType: ['clean', 'sourish'],
  missing: ['sweetness', 'body', 'liveliness', 'nothing'],
};

const TAG_ANSWERS = {
  sourType: { grassy: 'sharp', sour: 'sharp' },
  bitterType: { burnt: 'roasty', astringent: 'drying' },
  thinType: { watery: 'watery', grassy: 'sourish', sour: 'sourish' },
  sweetType: { grassy: 'sourish', sour: 'sourish' },
  missing: { watery: 'body' },
};

/**
 * @returns {{kind, confidence:1|2|3, severity:1|2, evidence:string[], question:string|null, time:string, key:string[]}}
 * kind: perfect | fine | unclear | under | over | uneven | lowSweet | bright | weak | strong | flat | cloying
 */
export function diagnose({ taste: t, timeDev = null, answers = {}, tags = [], roast = 'medium' }) {
  const time = timeState(timeDev);
  const harshV = Math.max(t.bitterness, t.dryness);
  const sour = t.acidity > DEAD_ZONE, harsh = harshV > DEAD_ZONE;
  const lowSweet = t.sweetness < -DEAD_ZONE;
  let thin = t.body < -DEAD_ZONE, heavy = t.body > DEAD_ZONE;
  const flat = t.acidity < -DEAD_ZONE, cloying = t.sweetness > DEAD_ZONE;

  const evidence = [];
  if (sour) evidence.push('sour');
  if (flat) evidence.push('flat');
  if (t.bitterness > DEAD_ZONE) evidence.push('bitter');
  if (t.dryness > DEAD_ZONE) evidence.push('dry');
  if (lowSweet) evidence.push('lowSweet');
  if (cloying) evidence.push('cloying');
  if (thin) evidence.push('thin');
  if (heavy) evidence.push('heavy');
  if (time === 'fast') evidence.push('timeFast');
  if (time === 'slow') evidence.push('timeSlow');
  if (time === 'ok') evidence.push('timeOk');

  const done = (kind, confidence, key, extra = {}) => ({
    kind, confidence: Math.min(3, Math.max(1, confidence)), evidence, time, key,
    severity: Math.max(...key.map((k) => Math.abs(t[k])), 0) >= 6 ? 2 : 1, question: null, ...extra,
  });
  // Answer from the follow-up, else from a tag, else null.
  const answerTo = (q) => answers[q] || tags.map((tag) => TAG_ANSWERS[q][tag]).find(Boolean) || null;
  const timeBonus = (good, bad) => (time === good ? 1 : time === bad ? -1 : 0);
  const harshKeys = ['bitterness', 'dryness'].filter((k) => t[k] > DEAD_ZONE);
  // Beside a much bigger flaw, a slightly thin or heavy body waits its turn.
  if (Math.max(-t.acidity, Math.abs(t.sweetness)) - Math.abs(t.body) >= TASTE_NOISE) thin = heavy = false;
  const alone = !lowSweet && !flat && !cloying;

  if (sour && harsh && Math.abs(t.acidity - harshV) < 5) {
    return done('uneven', Math.min(t.acidity, harshV) >= 5 ? 3 : 2, ['acidity', ...harshKeys]);
  }

  if (sour && t.acidity > harshV) {
    const key = lowSweet ? ['acidity', 'sweetness'] : ['acidity'];
    const base = 2 + (lowSweet ? 1 : 0) + timeBonus('fast', 'slow');
    const ambiguous = time === 'slow' || (!lowSweet && time !== 'fast');
    if (!ambiguous) return done('under', base, key);
    const a = answerTo('sourType');
    if (a === 'sharp') return done('under', base + 1, key);
    if (a === 'fruity') return done('bright', 2, key);
    return done('under', 1, key, { question: 'sourType' });
  }

  if (harsh) {
    const base = 2 + (harshKeys.length === 2 ? 1 : 0) + timeBonus('slow', 'fast');
    if (time === 'fast') {
      const a = answerTo('bitterType');
      if (a === 'roasty') return done('over', 2, harshKeys, { roasty: true });
      if (a === 'drying') return done('uneven', 2, harshKeys);
      return done('over', 1, harshKeys, { question: 'bitterType' });
    }
    const roasty = tags.includes('burnt') || (roast === 'dark' && time !== 'slow' && !(t.dryness > DEAD_ZONE));
    return done('over', base, harshKeys, { roasty });
  }

  if (lowSweet && thin) {
    const key = ['sweetness', 'body'];
    if (time === 'fast') return done('under', 2, key);
    const a = answerTo('thinType');
    if (a === 'watery') return done('weak', 2, ['body']);
    if (a === 'sourish') return done('under', 2, key);
    return done('weak', 1, ['body'], { question: 'thinType' });
  }

  if (lowSweet && flat) return done('flat', 2, ['acidity', 'sweetness']);

  if (lowSweet && !heavy) {
    if (time === 'fast') {
      const a = answerTo('sweetType');
      if (a === 'sourish') return done('under', 2, ['sweetness']);
      if (a !== 'clean') return done('lowSweet', 1, ['sweetness'], { question: 'sweetType' });
    }
    return done('lowSweet', time === 'ok' ? 3 : 2, ['sweetness']);
  }

  // Body that agrees with the clock points to the grind; otherwise it is plain strength.
  if (thin) return time === 'fast' ? done('under', 2, ['body']) : done('weak', time === 'ok' && alone ? 3 : 2, ['body']);
  if (heavy) return time === 'slow' ? done('over', 2, ['body']) : done('strong', time === 'ok' && alone ? 3 : 2, ['body']);
  if (flat) return done('flat', 2, ['acidity']);
  if (cloying) return done('cloying', 1, ['sweetness']);

  if (t.score >= HIGH_SCORE) return done('perfect', 3, []);
  switch (answerTo('missing')) {
    case 'sweetness': return done('lowSweet', 2, ['sweetness']);
    case 'body': return done('weak', 2, ['body']);
    case 'liveliness': return done('flat', 2, ['acidity']);
    case 'nothing': return done('fine', 2, []);
    default: return done('unclear', 1, [], { question: 'missing' });
  }
}

export function diagnoseBrew(brew, roast) {
  return diagnose({
    taste: effectiveTaste(brew.tasting), timeDev: timeDeviation(brew),
    answers: brew.tasting.answers || {}, tags: brew.tasting.tags || [], roast,
  });
}

// ---------- which change to try ----------

/** Ordered options for a diagnosis. The first usable one is chosen; `why` explains the order. */
export function options(diag, { roast, core, resting }) {
  const { kind, time, severity } = diag;
  const mag = severity === 2 && diag.confidence >= 2 ? 2 : 1;
  const o = (variable, dir, why, m = 1) => ({ variable, dir, why, mag: m });
  switch (kind) {
    case 'under':
      return time === 'slow'
        ? [o('temp', 1, 'slowSoHeat', mag), o('grind', -1, 'nextBest'), o('pours', 1, 'nextBest')]
        : [o('grind', -1, time === 'fast' ? 'fastSoFiner' : 'grindStrongest', mag), o('temp', 1, 'nextBest', mag), o('pours', 1, 'nextBest')];
    case 'over':
      if (time === 'fast') return [o('temp', -1, 'fastSoCooler', mag), o('pours', -1, 'nextBest'), o('grind', 1, 'nextBest')];
      if (diag.roasty && time !== 'slow') return [o('temp', -1, 'roastySoCooler', mag), o('grind', 1, 'nextBest', mag), o('pours', -1, 'nextBest')];
      return [o('grind', 1, time === 'slow' ? 'slowSoCoarser' : 'grindStrongest', mag), o('temp', -1, 'nextBest', mag), o('pours', -1, 'nextBest')];
    case 'uneven':
      return resting || core.bloomTime < 45
        ? [o('bloom', 1, resting ? 'gasSoBloom' : 'shortBloom'), o('pours', -1, 'nextBest'), o('grind', 1, 'nextBest')]
        : [o('pours', -1, 'lessAgitation'), o('bloom', 1, 'nextBest'), o('grind', 1, 'nextBest')];
    case 'lowSweet':
      return [o('split', 1, time === 'ok' || time === 'unknown' ? 'splitForSweet' : 'splitDespiteTime'), o('temp', 1, 'nextBest'), o('grind', -1, 'nextBest')];
    case 'bright':
      return [o('split', 1, 'splitTamesAcid'), o('grind', -1, 'nextBest'), o('temp', 1, 'nextBest')];
    case 'weak':
      return [o('ratio', -1, 'ratioDirect'), o('grind', -1, 'grindForBody')];
    case 'strong':
      return [o('ratio', 1, 'ratioDirect'), o('grind', 1, 'grindForBody')];
    case 'flat':
      if (time === 'fast') return [o('split', -1, 'fastSoSplit'), o('temp', -1, 'nextBest')];
      if (time === 'slow') return [o('grind', 1, 'slowSoCoarser'), o('temp', -1, 'nextBest'), o('split', -1, 'nextBest')];
      return [o('temp', -1, 'coolForAcid'), o('grind', 1, 'nextBest'), o('split', -1, 'nextBest')];
    case 'cloying':
      return [o('split', -1, 'splitForLife'), o('temp', -1, 'nextBest')];
    case 'perfect': case 'unclear':
      return [o('split', 1, 'experiment'), o('temp', roast === 'dark' ? -1 : 1, 'experiment')];
    default: return [];
  }
}

// ---------- history ----------

export const isRated = (b) => !!b.tasting;

/** Brews of the same recipe are averaged together, so a repeat sharpens the picture. */
export function groupBrews(brews, grinder) {
  const groups = [];
  for (const b of [...brews].sort((x, y) => x.createdAt - y.createdAt)) {
    const g = groups.find((x) => changedVars(x.core, b.actual, grinder).length === 0);
    if (g) g.brews.push(b); else groups.push({ core: b.actual, brews: [b] });
  }
  const mean = (xs) => (xs.length ? xs.reduce((a, c) => a + c, 0) / xs.length : null);
  for (const g of groups) {
    const tastes = g.brews.map((b) => effectiveTaste(b.tasting));
    g.taste = {};
    for (const k of [...ATTRS, 'score']) g.taste[k] = mean(tastes.map((t) => t[k]));
    if (g.brews.some((b) => b.tasting.moves)) {
      // Without what the change of goal added: a flaw that was really tasted is fixed before the goal is chased.
      g.tasted = { ...g.taste };
      for (const k of ATTRS) {
        const v = mean(g.brews.map((b, i) => (b.tasting.rated ? effectiveTaste(b.tasting.rated) : tastes[i])[k]));
        g.tasted[k] = Math.sign(v) !== Math.sign(g.taste[k]) ? 0 : Math.abs(v) < Math.abs(g.taste[k]) ? v : g.taste[k];
      }
    }
    g.timeDev = mean(g.brews.map(timeDeviation).filter((x) => x != null));
    g.answers = Object.assign({}, ...g.brews.map((b) => b.tasting.answers || {}));
    g.tags = [...new Set(g.brews.flatMap((b) => b.tasting.tags || []))];
    g.last = g.brews[g.brews.length - 1];
    g.ageDays = g.last.ageDays;
    g.n = g.brews.length;
  }
  return groups;
}

const diagnoseGroup = (g, roast) => diagnose({ taste: g.tasted && !allJustRight(g.tasted) ? g.tasted : g.taste, timeDev: g.timeDev, answers: g.answers, tags: g.tags, roast });

// The two ends of each slider that count as flaws, by their evidence code.
const ENDS = { acidity: ['flat', 'sour'], sweetness: ['lowSweet', 'cloying'], body: ['thin', 'heavy'] };

/**
 * Did the cup go past "just right" to the opposite flaw? That is a big effect, however similar the distances are.
 * Returns both flaws and `share`: how far back towards `ref` "just right" probably is. Null when nothing was crossed.
 */
export function crossing(ref, cur, refDiag, curDiag) {
  const a = ref.taste, b = cur.taste, harsh = (t) => Math.max(t.bitterness, t.dryness);
  const harshCode = (t) => (t.bitterness >= t.dryness ? 'bitter' : 'dry');
  const result = (from, to, x, y) => ({ from, to, share: Math.abs(y) / (Math.abs(x) + Math.abs(y)) });
  const k = [...refDiag.key].sort((x, y) => Math.abs(a[y]) - Math.abs(a[x]))[0];
  if (ENDS[k] && Math.abs(a[k]) > DEAD_ZONE && Math.abs(b[k]) > DEAD_ZONE && Math.sign(a[k]) !== Math.sign(b[k])) {
    return result(ENDS[k][+(a[k] > 0)], ENDS[k][+(b[k] > 0)], a[k], b[k]);
  }
  if (refDiag.kind === 'under' && a.acidity > DEAD_ZONE && curDiag.kind === 'over' && b.acidity <= DEAD_ZONE && harsh(b) > DEAD_ZONE) return result('sour', harshCode(b), a.acidity, harsh(b));
  if (refDiag.kind === 'over' && harsh(a) > DEAD_ZONE && curDiag.kind === 'under' && harsh(b) <= DEAD_ZONE && b.acidity > DEAD_ZONE) return result(harshCode(a), 'sour', harsh(a), b.acidity);
  return null;
}

/**
 * Did `cur` improve on `ref`? Small differences are noise ('inconclusive').
 * When one thing improved and another got worse the first cup is 'inconclusive' too;
 * after a repeat the overall score decides.
 */
export function evaluate(ref, cur, refDiag, curDiag) {
  const dScore = cur.taste.score - ref.taste.score;
  let keyGain = 0;
  let otherWorse = null;
  for (const k of ATTRS) {
    const change = Math.abs(ref.taste[k]) - Math.abs(cur.taste[k]); // distance from "just right"
    if (refDiag.key.includes(k)) keyGain += change;
    else if (change <= -TASTE_NOISE && excess(cur.taste[k]) > 0) otherWorse = k;
  }
  if (refDiag.key.length) keyGain /= refDiag.key.length;
  const crossed = crossing(ref, cur, refDiag, curDiag);
  const scoreUp = dScore >= SCORE_NOISE, scoreDown = dScore <= -SCORE_NOISE;
  const better = keyGain >= TASTE_NOISE || scoreUp;
  const worse = keyGain <= -TASTE_NOISE || scoreDown || !!otherWorse;
  // A cup that scored a little higher is not "worse" because of one slider.
  const mixed = worse && (better ? dScore > -2 : dScore > 0);
  let outcome;
  if (mixed && cur.n < 2) outcome = 'inconclusive';
  else if (mixed) outcome = scoreUp ? 'helped' : scoreDown || crossed ? 'worse' : 'noEffect';
  else if (worse) outcome = 'worse';
  else if (better) outcome = 'helped';
  else if (crossed) outcome = 'worse';
  else outcome = cur.n < 2 ? 'inconclusive' : 'noEffect';
  return { outcome, mixed, dScore, keyGain, otherWorse, crossed };
}

/** The recipe to go on from: the highest score; when equal, the one with fewer flaws, then the newer one. */
function bestGroup(groups) {
  return groups.reduce((a, b) => {
    const d = b.taste.score - a.taste.score || totalDefect(a.taste) - totalDefect(b.taste);
    return d > 0 || (d === 0 && b.last.createdAt > a.last.createdAt) ? b : a;
  });
}

/** The recipe group a group was derived from, or null for a fresh start. */
function referenceOf(group, groups) {
  const id = group.brews[0].baseBrewId;
  if (!id) return null;
  const ref = groups.find((g) => g.brews.some((b) => b.id === id));
  return ref && ref !== group ? ref : null;
}

/** Result of testing `group` against the recipe it came from. */
function testResult(group, groups, grinder, roast, thresholds) {
  const ref = referenceOf(group, groups);
  if (!ref) return null;
  const vars = changedVars(ref.core, group.core, grinder);
  const ev = evaluate(ref, group, diagnoseGroup(ref, roast), diagnoseGroup(group, roast));
  const single = vars.length === 1;
  const v = single ? vars[0] : null;
  const from = v && ref.core[VALUE_KEY[v]], to = v && group.core[VALUE_KEY[v]];
  const ageGap = agesFarApart(ref.ageDays, group.ageDays, thresholds) ? { a: ref.ageDays, b: group.ageDays } : null;
  let outcome = ev.outcome;
  // More than one variable moved: the taste may be clearly worse, but never credit one variable.
  if (!single && outcome === 'helped' && group.n < 2) outcome = 'inconclusive';
  // Beans of a very different age could explain a weaker cup, so one cup does not rule the change out.
  if (ageGap && outcome === 'worse' && ev.dScore > -3 && group.n < 2) outcome = 'inconclusive';
  return {
    ref, group, vars, variable: v, dir: v ? Math.sign(to - from) : 0, from, to, outcome, confounded: !single,
    mixed: ev.mixed, dScore: ev.dScore, keyGain: ev.keyGain, otherWorse: ev.otherWorse, crossed: ev.crossed, refScore: ref.taste.score, score: group.taste.score,
    ageGap,
  };
}

const failed = (t) => t && (t.outcome === 'worse' || t.outcome === 'noEffect');

// ---------- next suggestion ----------

/**
 * @param coffee   { roast, locked, exploring, since }
 * @param brews    all brews of this coffee
 * @param first    { core, notes } recipe to use when there is no history
 * @param grinders function id -> grinder, for history made on another grinder
 * @returns {{ mode, core, baseBrewId, change, diagnosis, test, confidence, warnings, notes, why }}
 * mode: first | locked | change | repeat | rebase | hold | exhausted
 * A locked recipe that stopped working also has `decline`.
 */
export function suggest({ coffee, brews, grinder, filter, dose, ageDays = null, thresholds = DEFAULT_THRESHOLDS, first, grinders = () => null }) {
  const roast = coffee.roast;
  const warnings = [];
  brews = brews.map((b) => onGoal(b, coffee.goal));
  const out = (mode, core, extra = {}) => ({
    mode, core: { ...core, dose }, baseBrewId: null, change: null, returnTo: null, diagnosis: null, test: null,
    confidence: null, notes: [], why: null, repeatReason: null, warnings, ...extra,
  });
  const warnAge = (then) => { if (agesFarApart(then, ageDays, thresholds)) warnings.push({ code: 'ageNow', a: then, b: ageDays }); };

  if (coffee.locked && !coffee.exploring) {
    const L = coffee.locked;
    let core = L.core;
    if (L.grinderId !== grinder.id) {
      core = { ...core, grind: mapGrind(grinders(L.grinderId), grinder, core.grind) };
      warnings.push({ code: 'grinderChanged' });
    }
    if (L.filterId !== filter.id) warnings.push({ code: 'filterChanged' });
    if (doseDiffers(L.core.dose, dose)) warnings.push({ code: 'doseChanged', a: L.core.dose, b: dose });
    warnAge(L.ageDays);
    return out('locked', core, { baseBrewId: L.brewId, decline: declineOf({ coffee, brews, grinder, filter, dose, thresholds }) });
  }

  // When "my recipe" stopped working, only the cups since then show how the beans are now.
  const every = brews.filter(isRated), recent = coffee.exploring && coffee.since ? every.filter((b) => b.createdAt >= coffee.since) : every;
  const rated = recent.length ? recent : every;
  if (!rated.length) return out('first', first.core, { notes: first.notes, confidence: 1 });

  // History is only comparable on the same grinder, paper and roughly the same dose.
  const sameSetup = rated.filter((b) => b.grinderId === grinder.id && b.filterId === filter.id && !doseDiffers(b.actual.dose, dose));
  if (!sameSetup.length) {
    const own = rated.filter((b) => b.grinderId === grinder.id);
    const latest = [...rated].sort((a, b) => a.createdAt - b.createdAt).pop();
    const pool = own.length ? own : rated.filter((b) => b.grinderId === latest.grinderId);
    const oldGrinder = own.length ? grinder : grinders(latest.grinderId);
    const base = bestGroup(groupBrews(pool, oldGrinder || grinder));
    let core = base.core;
    if (!own.length) {
      core = { ...core, grind: oldGrinder ? mapGrind(oldGrinder, grinder, core.grind) : first.core.grind };
      warnings.push({ code: 'grinderChanged' });
    } else {
      if (base.last.filterId !== filter.id) warnings.push({ code: 'filterChanged' });
      if (doseDiffers(base.core.dose, dose)) warnings.push({ code: 'doseChanged', a: base.core.dose, b: dose });
    }
    warnAge(base.ageDays);
    return out('rebase', core, { baseBrewId: base.last.id, confidence: 1 });
  }

  const groups = groupBrews(sameSetup, grinder);
  const lastBrew = [...sameSetup].sort((a, b) => a.createdAt - b.createdAt).pop();
  const current = groups.find((g) => g.brews.includes(lastBrew));
  const test = testResult(current, groups, grinder, roast, thresholds);
  if (test?.ageGap) warnings.push({ code: 'ageCompare', ...test.ageGap });

  const currentDiag = diagnoseGroup(current, roast);
  if (test?.outcome === 'inconclusive') {
    return out('repeat', current.core, {
      baseBrewId: lastBrew.id, diagnosis: currentDiag, test, confidence: 1,
      repeatReason: test.confounded ? 'confounded' : test.mixed ? 'mixed' : test.ageGap ? 'age' : 'noise',
    });
  }
  // While experimenting on top of "my recipe", that recipe is the one to beat: earlier ones do not count.
  const mine = coffee.exploring && coffee.locked && groups.find((g) => changedVars(g.core, coffee.locked.core, grinder).length === 0);
  const best = bestGroup(mine ? groups.slice(groups.indexOf(mine)) : groups);
  if (!test && current === best && currentDiag.kind === 'unclear' && current.n < 2) {
    return out('repeat', current.core, { baseBrewId: lastBrew.id, diagnosis: currentDiag, confidence: 1, repeatReason: 'unclear' });
  }

  // A change that helped is kept, unless an earlier recipe is clearly better still.
  const helped = test?.outcome === 'helped' && best.taste.score - current.taste.score < SCORE_NOISE;
  const known = (core) => groups.some((g) => changedVars(g.core, core, grinder).length === 0);
  // Went too far: the right setting is between the last two, if there is one that was not tried.
  const beaten = test && best.taste.score - Math.max(test.score, test.refScore) >= SCORE_NOISE;
  const middle = test?.crossed && test.variable && !beaten ? between(current.core, test.variable, test.from, test.crossed.share, grinder).find((c) => !known(c)) : null;
  const base = helped || middle ? current : best;
  let diag = diagnoseGroup(base, roast);
  // Asked for a change although the average shows no flaw: use the latest cup if it was off.
  if (['perfect', 'unclear'].includes(diag.kind) && coffee.exploring && current === base) {
    const latest = diagnoseBrew(lastBrew, roast);
    if (latest.kind !== 'unclear') diag = latest;
  }
  // Not continuing from the latest cup: say exactly what has to be set back.
  const back = current === base ? [] : changedVars(current.core, base.core, grinder);
  const returnTo = back.length ? { score: base.taste.score, diffs: back.map((v) => ({ variable: v, from: current.core[VALUE_KEY[v]], to: base.core[VALUE_KEY[v]] })) } : null;
  // What is off only because the goal changed after the cup was rated.
  const moves = base.last.tasting.moves, toGoal = moves && allJustRight(base.tasted) ? diag.key.filter((k) => moves[k]).map((axis) => ({ axis, dir: Math.sign(moves[axis]) })) : [];
  const ctx = { baseBrewId: base.last.id, diagnosis: diag, test, returnTo, ...(toGoal.length && { toGoal }) };
  warnAge(base.ageDays);
  if (Math.abs(base.core.dose - dose) / dose > 0.05) warnings.push({ code: 'doseChanged', a: base.core.dose, b: dose });

  if (diag.kind === 'fine' && !coffee.exploring) return out('hold', base.core, ctx);
  if (diag.kind === 'perfect' && !coffee.exploring) return out('hold', base.core, ctx);

  const resting = ageDays != null && ageDays < thresholds.green;
  let list = options(diag.kind === 'fine' ? { ...diag, kind: 'perfect' } : diag, { roast, core: base.core, resting });

  const tests = groups.map((g) => testResult(g, groups, grinder, roast, thresholds)).filter(failed);
  // Recipes with no clear difference between them count as one: what was tried on one is not tried again on another.
  const alike = new Set([base]);
  for (let n = 0; n < alike.size;) {
    n = alike.size;
    for (const t of tests) if (t.outcome === 'noEffect' && (alike.has(t.ref) || alike.has(t.group))) alike.add(t.ref).add(t.group);
  }
  const matches = (o, t) => t.variable === o.variable && t.dir === o.dir;
  const spent = (o) => tests.some((t) => t.variable === o.variable && (alike.has(t.ref) || t.group === base) && (t.outcome === 'noEffect' || t.dir === o.dir));
  const all = list;
  // What already failed here -> skip; earlier on the way here -> try last.
  list = list.filter((o) => !spent(o));
  const stale = (o) => tests.some((t) => matches(o, t));
  list = [...list.filter((o) => !stale(o)), ...list.filter(stale)];

  // If the last change helped and the same problem remains, keep going the same way,
  // unless the clock says that direction has gone far enough.
  const cameFrom = testResult(base, groups, grinder, roast, thresholds);
  const againstClock = cameFrom?.variable === 'grind' && diag.time === (cameFrom.dir < 0 ? 'slow' : 'fast');
  if (cameFrom?.outcome === 'helped' && cameFrom.variable && !againstClock && diagnoseGroup(cameFrom.ref, roast).kind === diag.kind) {
    const i = list.findIndex((o) => matches(o, cameFrom));
    if (i >= 0) list = [{ ...list[i], why: 'momentum' }, ...list.slice(0, i), ...list.slice(i + 1)];
  }

  const change = (o, core, extra = {}) => {
    const key = VALUE_KEY[o.variable];
    let confidence = diag.confidence + (base.n >= 2 ? 1 : 0) + (o.why === 'momentum' ? 1 : 0);
    confidence -= tests.filter((t) => t.ref === base).length;
    if (diag.time === 'unknown') confidence -= 1;
    if (warnings.some((w) => w.code.startsWith('age'))) confidence -= 1;
    if (toGoal.length) confidence = Math.min(2, confidence); // how far a step is, is an estimate
    if (diag.question || o.why === 'experiment') confidence = 1;
    // Not "set it back" for a value that stays as it was in the latest cup because of this very change.
    const diffs = returnTo?.diffs.filter((d) => d.variable !== o.variable || Math.abs(d.from - core[key]) > 1e-6);
    return out('change', core, {
      ...ctx, returnTo: diffs?.length ? { ...returnTo, diffs } : null, why: o.why, confidence: Math.min(3, Math.max(1, confidence)),
      change: { variable: o.variable, dir: Math.sign(core[key] - base.core[key]), from: base.core[key], to: core[key], kind: diag.kind }, ...extra,
    });
  };
  if (middle) return change({ variable: test.variable, why: 'between' }, middle);

  for (const o of list) {
    const key = VALUE_KEY[o.variable], gap = (c) => Math.abs(c[key] - base.core[key]);
    // The nearest recipe already tried in this direction. Never jump past it; half-way to it is fine.
    const wall = groups.filter((g) => Math.sign(g.core[key] - base.core[key]) === o.dir && changedVars(base.core, g.core, grinder).join() === o.variable).sort((a, b) => gap(a.core) - gap(b.core))[0];
    const picks = (o.mag >= 2 ? [2, 1] : [1]).map((mag) => applyChange(base.core, { ...o, mag }, grinder)).filter((c) => c && (!wall || gap(c) < gap(wall.core)));
    if (wall) picks.push(...between(base.core, o.variable, wall.core[key], 0.5, grinder));
    const picked = picks.find((c) => !known(c));
    if (picked) return change({ ...o, why: whyAfter(test, o, returnTo, beaten) }, picked);
  }
  // Nothing else is left: go on in a direction that made no clear difference, if it is the direct
  // way to change strength or if it did improve things a little.
  for (const o of all) {
    const tried = tests.filter((t) => matches(o, t) && alike.has(t.ref));
    const direct = o.variable === 'ratio';
    if (!tried.length || tried.some((t) => t.outcome !== 'noEffect') || !(direct || tried.at(-1).keyGain > 0)) continue;
    let c = applyChange(base.core, { ...o, mag: 1 }, grinder);
    while (c && known(c)) c = applyChange(c, { ...o, mag: 1 }, grinder);
    if (c) return change({ ...o, why: direct ? 'furtherRatio' : 'further' }, c, { confidence: 1 });
  }
  return out('exhausted', base.core, { ...ctx, confidence: 1 });
}

/** A failed change explains the next one better than "next in line" does. */
function whyAfter(test, o, returnTo, beaten) {
  if (!test?.variable || test.variable === o.variable) return o.why;
  if (test.crossed && !beaten) return 'noMiddle';
  if (!failed(test) || o.why !== 'nextBest') return o.why;
  return returnTo ? 'afterFailure' : test.outcome === 'noEffect' ? 'afterNoEffect' : o.why;
}

// ---------- "my recipe" ----------

/** Returns the coffee with its locked recipe updated after `brew` was rated (or re-rated). */
export function updateLock(coffee, brew) {
  const locked = coffee.locked || null, right = (goal) => isPerfect(onGoal(brew, goal).tasting);
  if (locked && locked.brewId === brew.id) {
    // The same cup, corrected: a running experiment goes on, and `since` stays.
    if (right(locked.goal)) return { ...coffee, locked: lockFrom(brew, false, locked.goal) };
    // Chosen by hand: keep it, but follow corrections to what was really brewed.
    return locked.manual ? { ...coffee, locked: lockFrom(brew, true, locked.goal) } : { ...coffee, ...UNLOCKED };
  }
  if (!right(coffee.goal) || (locked && !coffee.exploring)) return coffee;
  // A note or a second rating on a cup from before the experiment is not its result.
  if (coffee.exploring && (brew.tasting.ratedAt ?? brew.createdAt) < (coffee.exploringAt ?? coffee.since ?? 0)) return coffee;
  // An experiment that also came out perfect replaces the recipe only if it is at least as good.
  // After a decline the old score no longer holds, so any perfect cup does.
  // Nor does the score of a recipe that was saved for another goal.
  if (locked && !coffee.since && !openWish(coffee) && locked.score != null && effectiveTaste(brew.tasting).score < locked.score) return { ...coffee, exploring: false };
  return { ...coffee, locked: lockFrom(brew, false, coffee.goal), exploring: false, since: null };
}
const UNLOCKED = { locked: null, exploring: false, since: null };

/** Deleting the brew behind "my recipe" removes the lock as well. */
export const unlockIfDeleted = (coffee, brewId) => (coffee.locked?.brewId === brewId ? { ...coffee, ...UNLOCKED } : coffee);

export function lockFrom(brew, manual = false, goal = undefined) {
  // The time that produced the good cup becomes the target from now on; the pours stay as they were brewed.
  const t = measuredTime(brew), base = brew.target.base || brew.target;
  const last = t == null ? 0 : schedule(brew.actual, brew.target).steps.at(-1).at;
  return {
    core: { ...brew.actual }, brewId: brew.id, grinderId: brew.grinderId, filterId: brew.filterId, ageDays: brew.ageDays ?? null,
    score: brew.tasting ? effectiveTaste(brew.tasting).score : null,
    target: t != null ? { min: Math.max(last, Math.round(t - 10)), max: Math.round(t + 10), base: { min: base.min, max: base.max } } : brew.target, at: brew.createdAt, manual, ...(goal && { goal }),
  };
}

// `coffee.since`: cups before this moment say nothing about the beans as they are now.
export const startExploring = (coffee, since = null, now = null) => ({ ...coffee, exploring: true, exploringAt: now, since });
// Back to "my recipe" is also back to the goal it was saved for.
export const stopExploring = (coffee, now) => ({ ...(coffee.locked ? withGoal(coffee, coffee.locked.goal) : coffee), exploring: false, since: now });
export const lockByHand = (coffee, brew, now) => ({ ...coffee, locked: lockFrom(brew, true, coffee.goal), exploring: false, since: now });
/** A new bag ends an experiment, but not the way to a goal: that is about the coffee, not about the beans in one bag. */
export const nextBag = (coffee, now) => (coffee.locked && openWish(coffee) ? coffee : stopExploring(coffee, now));
export const newBag = (coffee, now) => ({ ...nextBag(coffee, now), archived: false });

function withGoal(coffee, goal) {
  const next = cleanGoal(goal);
  return next || coffee.goal ? { ...coffee, goal: next || null } : coffee; // null, not missing: saving writes only the fields that are there
}
/**
 * Changes the goal. No rating is rewritten. "My recipe" stays the one to beat while suggestions look for the new goal,
 * and going back to its goal brings it back. A cup that was already just right for the new goal is used as it is.
 */
export function setGoal(coffee, goal, now, brews = []) {
  const next = withGoal(coffee, goal), fixing = coffee.exploring && coffee.since != null; // looking for a recipe that works again
  if (!coffee.locked) return next;
  if (!openWish(next)) return fixing ? next : stopExploring(next, now);
  const had = brews.filter((b) => isPerfect(b.tasting) && !goalMoves(b.tasting.goal, next.goal) && (!fixing || b.createdAt >= coffee.since))
    .sort((a, b) => effectiveTaste(b.tasting).score - effectiveTaste(a.tasting).score || b.createdAt - a.createdAt)[0];
  if (had) return { ...next, locked: lockFrom(had, false, next.goal), exploring: false, since: now };
  return startExploring(next, fixing ? coffee.since : null, now);
}

/**
 * "My recipe" stopped working: its last two cups were both clearly weaker than when it was saved, with the same flaw.
 * @returns {{ since:number, scores:number[], saved:number } | null}
 */
export function declineOf({ coffee, brews, grinder, filter, dose, thresholds = DEFAULT_THRESHOLDS }) {
  const L = coffee.locked;
  if (!L || L.score == null || L.grinderId !== grinder.id || L.filterId !== filter.id || doseDiffers(L.core.dose, dose)) return null;
  const from = coffee.since || L.at;
  const [a, b] = brews.filter((x) => isRated(x) && x.id !== L.brewId && x.createdAt >= from && x.grinderId === L.grinderId && x.filterId === L.filterId
    && !doseDiffers(x.actual.dose, L.core.dose) && !changedVars(L.core, x.actual, grinder).length).sort((x, y) => x.createdAt - y.createdAt).slice(-2);
  if (!b || agesFarApart(a.ageDays, b.ageDays, thresholds)) return null;
  const scores = [a, b].map((x) => effectiveTaste(x.tasting).score);
  if (scores.some((s) => s > L.score - DECLINE)) return null;
  const [da, db] = [a, b].map((x) => diagnoseBrew(x, coffee.roast)), both = diagnoseGroup(groupBrews([a, b], grinder)[0], coffee.roast);
  const shared = da.kind === db.kind || da.evidence.some((e) => !e.startsWith('time') && db.evidence.includes(e));
  return shared && !['perfect', 'fine', 'unclear'].includes(both.kind) ? { since: a.createdAt, scores, saved: L.score } : null;
}
