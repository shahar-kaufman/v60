import assert from 'node:assert/strict';
import { Lab } from './app/tests/unit/helpers.mjs';
import { setGoal, stopExploring, updateLock } from './app/js/core/engine.js';
import { makeBackup, parseBackup } from './app/js/core/backup.js';
const rate = (l, t) => { const b = l.brew(t); if (l.coffee.goal) b.tasting.goal = l.coffee.goal; return b; };
const locked = () => { const l = new Lab(); l.brew({ score: 8.5 }); assert.equal(l.next().mode, 'locked'); return l; };
{ const l = locked(), old = l.coffee.locked; l.coffee = setGoal(l.coffee, { body: 1 }, 1); let s = l.next();
  assert.deepEqual([s.mode, s.change.variable, s.change.to, s.confidence], ['change', 'ratio', 15, 2]);
  assert.equal(stopExploring(l.coffee, 6).goal, undefined, 'back to my recipe = back to its goal'); assert.deepEqual(setGoal(l.coffee, {}, 7).exploring, false);
  // a correction of the saved cup does not unlock it while the goal is different
  assert.equal(updateLock(l.coffee, l.brews[0]).locked.brewId, old.brewId);
  // the new cup is just right but scored lower than the old one: it is what was asked for, so it is saved
  const b = l.brew({ score: 8 }); b.tasting.goal = { body: 1 }; l.coffee = updateLock(setGoal({ ...l.coffee, locked: old }, { body: 1 }, 1), b); assert.equal(l.coffee.locked.brewId, b.id); assert.deepEqual(l.coffee.locked.goal, { body: 1 }); assert.equal(l.next().mode, 'locked'); }
{ // still too thin after the change: goes on the same way; too heavy: a value between
  for (const [body, to] of [[-4, 14], [5, 15.5]]) { const l = locked(); l.coffee = setGoal(l.coffee, { body: 1 }, 1); rate(l, { score: 7.5, body }); let s = l.next(); if (s.mode === 'repeat') { rate(l, { score: 7.5, body }); s = l.next(); } console.log('after goal body+, rated body', body, '->', s.mode, s.change && `${s.change.variable} ${s.change.from}->${s.change.to} (${s.why})`, s.returnTo ? 'returns first' : ''); } }
{ const l = locked(); l.coffee = { ...setGoal(l.coffee, { body: 1, acidity: 1 }, 5), name: 'x' }; const s = l.next(); console.log('two wishes at once ->', s.change.variable, s.diagnosis.kind);
  const brews = l.brews.map((b) => ({ ...b, tasting: { ...b.tasting, goal: { body: 7, x: 1, acidity: -1 } } })), d = parseBackup(JSON.stringify(makeBackup({ coffees: [l.coffee], brews, settings: {} })));
  assert.deepEqual(d.coffees[0].goal, { body: 1, acidity: 1 }); assert.deepEqual(d.brews[0].tasting.goal, { acidity: -1 }); }
console.log('checks ok');
