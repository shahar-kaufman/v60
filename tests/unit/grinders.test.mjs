import test from 'node:test';
import assert from 'node:assert/strict';
import { GRINDERS, grindStep, snapGrind, startGrind, formatGrind, parseGrind, grindBounds, clampGrind, mapGrind, validateGrinder, resolveGrinder } from '../../js/core/grinders.js';
import { G, C40 } from './helpers.mjs';

const isMultiple = (v, u) => Math.abs(v / u - Math.round(v / u)) < 1e-3;

test('catalogue is well formed', () => {
  assert.equal(new Set(GRINDERS.map((g) => g.id)).size, GRINDERS.length);
  for (const g of GRINDERS) {
    assert.equal(validateGrinder(g), null, g.id);
    assert.ok(['official', 'start', 'estimate'].includes(g.status), g.id);
    if (g.status !== 'estimate') assert.ok(g.sources.length && g.sources.every((s) => s.url.startsWith('https://')), `${g.id} needs a source`);
    else assert.ok(g.note, `${g.id}: an estimate must say why`);
  }
});
test('every step and starting point is a setting the grinder really has', () => {
  for (const g of GRINDERS) {
    const step = grindStep(g);
    assert.ok(step >= g.unit - 1e-3 && isMultiple(step, g.unit), `${g.id} step ${step}`);
    assert.ok(step <= (g.max - g.min) / 2 + 1e-6, `${g.id} step ${step} too big for its range`);
    const s = ['light', 'medium', 'dark'].map((r) => startGrind(g, r));
    for (const v of s) assert.ok(isMultiple(v, g.unit) && v >= g.min - 1e-3 && v <= g.max + 1e-3, `${g.id} ${v}`);
    assert.ok(s[0] <= s[1] && s[1] <= s[2] && s[0] < s[2], `${g.id}: lighter must be finer`);
  }
});
test('step follows the real click size, not a fixed click count', () => {
  assert.equal(grindStep(G('1z-jultra')), 6);      // 8 µm clicks
  assert.equal(grindStep(G('1z-jxpro')), 4);       // 12.5 µm clicks
  assert.equal(grindStep(G('1z-kultra')), 0.2);    // 20 µm, a tenth of a number each
  assert.equal(grindStep(G('timemore-c2')), 1);    // coarse clicks
  assert.equal(grindStep(G('timemore-x')), 0.5);   // half clicks
  assert.deepEqual([C40, G('1z-jultra'), G('timemore-c2')].map((g) => grindStep(g, true)), [3, 10, 1], 'strong flaw: about 80 µm');
  assert.equal(grindStep({ ...C40, step: 3 }), 3); // user's own step
  assert.equal(grindStep({ ...C40, step: 0.2 }), 1, 'never below one real click');
});
test('formatting and parsing round-trip, including thirds', () => {
  for (const g of GRINDERS) for (let v = g.min; v <= g.max; v += g.unit) {
    const s = snapGrind(g, v);
    assert.ok(Math.abs(parseGrind(g, formatGrind(g, s)) - s) < 1e-3, `${g.id} ${s}`);
  }
  const ode = G('fellow-ode-2');
  assert.equal(formatGrind(ode, 5 + 2 / 3), '5.2');
  assert.equal(formatGrind(ode, 6), '6');
  assert.equal(parseGrind(ode, '5.5'), null);
  assert.equal(parseGrind(C40, 'abc'), null);
  assert.equal(parseGrind(G('1z-kultra'), '8,3'), 8.3);
  assert.equal(formatGrind(G('1z-kultra'), 8), '8.0');
});
test('decimal steps do not drift', () => {
  const g = G('1z-kultra');
  let v = 8;
  for (let i = 0; i < 10; i++) v = snapGrind(g, v + 0.1);
  assert.equal(v, 9);
});
test('bounds stay on the dial', () => {
  for (const g of GRINDERS) {
    const { lo, hi } = grindBounds(g);
    assert.ok(lo > 0 && lo <= g.min + 1e-3 && hi >= g.max - 1e-3, g.id);
    if (g.dialMax) assert.ok(hi <= g.dialMax, g.id);
    assert.equal(clampGrind(g, 1e6), hi);
  }
});
test('moving to another grinder keeps the relative position', () => {
  assert.equal(mapGrind(C40, G('1z-kultra'), 25), 8.5);
  assert.ok(mapGrind(C40, G('1z-kultra'), 22) < 8.5);
});
test('user corrections and custom grinders', () => {
  const s = { grinderId: 'df64', grinderOverrides: { df64: { min: 30, max: 50 } } };
  const g = resolveGrinder(s);
  assert.equal(startGrind(g, 'medium'), 40, 'per-roast source values no longer apply');
  assert.ok(g.corrected);
  assert.equal(resolveGrinder({ grinderId: 'x', customGrinders: [{ id: 'x', name: 'Mine' }] }).name, 'Mine');
  assert.equal(resolveGrinder({ grinderId: 'gone' }), null);
  assert.ok(validateGrinder({ name: 'A', unit: 1, min: 20, max: 10 }));
  assert.ok(validateGrinder({ name: '', unit: 1, min: 1, max: 10 }));
});
