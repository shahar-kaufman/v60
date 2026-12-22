import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { apply, manifest } from '../../tools/build-sw.mjs';
import { makeBackup, parseBackup } from '../../js/core/backup.js';
import { buildSummary } from '../../js/core/summary.js';
import { warningText, detectedText, whyText, effectText, changeTitle, testText, REPEAT_TEXT, QUESTION_TEXT } from '../../js/core/explain.js';
import { QUESTIONS, options, isPerfect } from '../../js/core/engine.js';
import { Lab, G, C40, FILTER } from './helpers.mjs';

const read = (f) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');

test('sw.js matches the app files (run `npm run build` if this fails)', () => assert.equal(apply(read('sw.js')), read('sw.js')));
test('manifest and page point at files that exist, with relative paths', () => {
  const m = JSON.parse(read('manifest.webmanifest'));
  for (const i of m.icons) assert.ok(existsSync(new URL(`../../${i.src}`, import.meta.url)), i.src);
  for (const [, f] of read('index.html').matchAll(/(?:href|src)="([^"]+)"/g)) { assert.ok(!f.startsWith('/')); assert.ok(existsSync(new URL(`../../${f}`, import.meta.url)), f); }
  assert.ok(manifest().files.includes('js/app.js'));
});

const lab = () => { const l = new Lab(); Object.assign(l.coffee, { name: 'קפה', createdAt: 1, archived: false }); l.brew({ acidity: 6, sweetness: -4, score: 5, tags: ['sour'] }, { time: 'fast' }); l.brew({ score: 9 }); return l; };

test('backup round-trip', () => {
  const l = lab(), settings = { grinderId: C40.id, grinderOverrides: { [C40.id]: { min: 20, max: 30 } } };
  const d = parseBackup(JSON.stringify(makeBackup({ coffees: [l.coffee], brews: l.brews, settings })));
  assert.deepEqual(d.coffees, JSON.parse(JSON.stringify([l.coffee])));
  assert.deepEqual(d.brews, JSON.parse(JSON.stringify(l.brews)));
  assert.deepEqual(d.settings.grinderOverrides, settings.grinderOverrides);
});
test('damaged or foreign backups are rejected whole', () => {
  const l = lab(), good = () => JSON.parse(JSON.stringify(makeBackup({ coffees: [l.coffee], brews: l.brews, settings: {} })));
  const bad = [(d) => { d.app = 'x'; }, (d) => { d.schema = 99; }, (d) => { delete d.schema; }, (d) => { d.brews[0].actual.grind = 'abc'; }, (d) => { d.brews[0].tasting.acidity = 99; }, (d) => { d.brews[0].coffeeId = 'gone'; }, (d) => { d.coffees[0].roast = 'x'; }, (d) => { d.brews[1] = null; }, (d) => { d.coffees[0].locked.core.pours = 1.5; }];
  for (const f of bad) { const d = good(); f(d); assert.throws(() => parseBackup(JSON.stringify(d)), f.toString()); }
  assert.throws(() => parseBackup('not json'));
});
test('summary for Claude holds the coffee, every brew and the current advice', () => {
  const l = lab(); l.coffee.locked = null;
  const t = buildSummary({ coffee: l.coffee, brews: l.brews, grinder: C40, filter: FILTER, suggestion: l.next(), ageDays: 14, getGrinder: G, getFilter: () => FILTER });
  assert.ok(t.includes('קפה') && t.includes('### 2.') && t.includes('Comandante') && t.includes('חמיצות +6'));
  assert.ok(!/undefined|NaN|null|\[object/.test(t), t);
});
test('every engine result has Hebrew wording', () => {
  const kinds = ['under', 'over', 'uneven', 'lowSweet', 'bright', 'weak', 'strong', 'flat', 'cloying', 'perfect', 'unclear'];
  for (const kind of kinds) for (const time of ['fast', 'ok', 'slow', 'unknown']) for (const resting of [true, false]) for (const roasty of [true, false]) {
    assert.ok(detectedText({ kind, evidence: [] }).title);
    for (const o of options({ kind, time, severity: 1, confidence: 2, roasty }, { roast: 'light', core: { bloomTime: 45 }, resting })) { assert.ok(whyText(o.why), o.why); assert.ok(effectText(o) && changeTitle(o)); }
  }
  for (const w of ['momentum', 'afterFailure']) assert.ok(whyText(w));
  for (const [q, a] of Object.entries(QUESTIONS)) assert.deepEqual(Object.keys(QUESTION_TEXT[q].a), a);
  for (const r of ['noise', 'mixed', 'confounded', 'age', 'unclear']) assert.ok(REPEAT_TEXT[r]);
  for (const c of ['ageCompare', 'ageNow', 'grinderChanged', 'filterChanged', 'doseChanged']) assert.ok(warningText({ code: c, a: 1, b: 2 }));
  assert.ok(isPerfect && testText(null) === null);
});
test('every icon and opening image that is linked exists, in the size it is linked for', async () => {
  const { readFileSync } = await import('node:fs'), root = new URL('../../', import.meta.url), size = (f) => { const b = readFileSync(new URL(f, root)); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
  const page = readFileSync(new URL('index.html', root), 'utf8'), shots = [...page.matchAll(/device-width: (\d+)px\) and \(device-height: (\d+)px\) and \(-webkit-device-pixel-ratio: (\d)\).*href="(.+?)"/g)];
  assert.ok(shots.length > 10); for (const [, w, h, d, f] of shots) assert.deepEqual(size(f), [w * d, h * d], f);
  assert.deepEqual(size(/apple-touch-icon" href="(.+?)"/.exec(page)[1]), [180, 180]);
  for (const i of JSON.parse(readFileSync(new URL('manifest.webmanifest', root), 'utf8')).icons) assert.equal(size(i.src).join('x'), i.sizes);
});
test('the app has one name everywhere the phone shows it', async () => {
  const { readFileSync } = await import('node:fs'), read = (f) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8'), m = JSON.parse(read('manifest.webmanifest'));
  assert.deepEqual([m.name, m.short_name, /<title>(.+?)</.exec(read('index.html'))[1], /web-app-title" content="(.+?)"/.exec(read('index.html'))[1]], Array(4).fill('Coffee Time'));
});
