// "My recipe" that stopped working, skipped brews, new bags, the usual dose, the strength habit and reading a bag.
import test from 'node:test';
import assert from 'node:assert/strict';
import { updateLock, unlockIfDeleted, startExploring, stopExploring, lockByHand, newBag } from '../../js/core/engine.js';
import { firstRecipe, changedVars, strengthHabit, usualDose } from '../../js/core/recipe.js';
import { makeBackup, parseBackup } from '../../js/core/backup.js';
import { buildSummary } from '../../js/core/summary.js';
import { ageInDays } from '../../js/core/freshness.js';
import { BAG_PROMPT, parseBag, nameKey, sameCoffee, bagDetails, isNextBag } from '../../js/core/bag.js';
import { Lab, C40, G, FILTER } from './helpers.mjs';

const SOUR = { score: 5, acidity: 6, sweetness: -4 }, BITTER = { score: 5, bitterness: 6 };
const declined = (o) => { const l = new Lab(o); l.coffee.name = 'א'; l.brew({ score: 8.5 }); l.brew(SOUR); l.brew(SOUR); return l; };
const explore = (l) => { l.coffee = startExploring(l.coffee, l.next().decline?.since); };
const quiet = (l, why) => { const s = l.next(); assert.equal(s.mode, 'locked', why); assert.equal(s.decline, null, why); };
const rerate = (l, id, t) => { const b = l.brews.find((x) => x.id === id), next = { ...b, tasting: { ...b.tasting, ...t } }; l.brews = l.brews.map((x) => (x === b ? next : x)); l.coffee = updateLock(l.coffee, next); };
const remove = (l, id) => { l.coffee = unlockIfDeleted(l.coffee, id); l.brews = l.brews.filter((b) => b.id !== id); };

// ---------- F1 ----------
test('two weak cups in a row on "my recipe" are noticed, one is not', () => {
  const l = new Lab(); l.brew({ score: 8.5 }); l.brew(SOUR); quiet(l, 'one cup'); l.brew({ ...SOUR, score: 4.5 });
  const { decline } = l.next(); assert.deepEqual(decline, { since: l.brews[1].createdAt, scores: [5, 4.5], saved: 8.5 });
  l.brew({ score: 8 }); quiet(l, 'a good cup again');
});
test('what does not count as a decline', () => {
  const twice = (t, o) => { const l = new Lab(); l.brew({ score: 8.5 }); l.brew(t, o); l.brew(t, o); return l; };
  quiet(twice({ score: 5 }), 'no flaw named'); quiet(twice({ ...SOUR, score: 7.5 }), 'only a little weaker'); quiet(twice(SOUR, { actual: { temp: 90 } }), 'another recipe');
  const mixed = new Lab(); mixed.brew({ score: 8.5 }); mixed.brew(SOUR); mixed.brew(BITTER); quiet(mixed, 'opposite flaws'); mixed.brew(BITTER); assert.ok(mixed.next().decline);
  const ages = new Lab({ age: 12 }); ages.brew({ score: 8.5 }); ages.age = 8; ages.brew(SOUR); ages.age = 45; ages.brew(SOUR); quiet(ages, 'beans of 8 and 45 days'); ages.brew(SOUR); assert.ok(ages.next().decline);
  for (const change of [{ dose: 30 }, { grinder: G('baratza-encore') }, { filter: { ...FILTER, id: 'other' } }]) quiet(Object.assign(declined(), change), Object.keys(change)[0]);
  const said = new Lab(); said.brew({ score: 8.5 }); for (let i = 0; i < 2; i++) said.brew({ score: 5, answers: { missing: 'sweetness' } }); assert.ok(said.next().decline, 'the flaw may come from the follow-up question');
});
test('after a decline the change starts from the recent cups, and a good cup below the old score is saved', () => {
  const l = new Lab(); for (let i = 0; i < 4; i++) l.brew({ score: 9 }); l.brew(SOUR); l.brew(SOUR); explore(l);
  const s = l.next(); assert.equal(s.mode, 'change'); assert.equal(s.change.variable, 'grind'); assert.ok(s.change.dir < 0); assert.equal(changedVars(l.brews[0].actual, s.core, C40).length, 1);
  const fix = l.brew({ score: 8.5 }); assert.equal(l.coffee.locked.brewId, fix.id); assert.equal(l.coffee.exploring, false); assert.equal(l.coffee.since, null); quiet(l, 'saved again');
});
test('an ordinary experiment still has to beat "my recipe"', () => {
  const l = new Lab(), top = l.brew({ score: 9 }); explore(l); l.brew({ score: 8.5 }); assert.equal(l.coffee.locked.brewId, top.id);
  const old = declined(); explore(old); old.coffee = startExploring(old.coffee); assert.equal(old.coffee.since, null, 'an older mark is cleared');
});
test('going back, saving by hand and a new bag start counting again', () => {
  for (const act of [(l) => { explore(l); l.brew({ score: 4, bitterness: 6 }); l.coffee = stopExploring(l.coffee, ++l.n); }, (l) => { l.coffee = lockByHand(l.coffee, l.brews[0], ++l.n); }, (l) => { explore(l); l.coffee = newBag(l.coffee, ++l.n); l.age = 8; }]) {
    const l = declined(); act(l); assert.equal(l.coffee.exploring, false); quiet(l, act.toString()); l.brew(SOUR); quiet(l, 'one'); l.brew(SOUR); assert.ok(l.next().decline, 'two new weak cups');
  }
});
test('correcting or deleting the cup behind "my recipe"', () => {
  const bag = declined(); bag.coffee = newBag(bag.coffee, ++bag.n); rerate(bag, 'b1', { notes: 'x' }); quiet(bag, 'the old bag does not come back');
  const mid = declined(); explore(mid); const { since } = mid.coffee; rerate(mid, 'b1', { notes: 'x' }); assert.ok(mid.coffee.exploring); assert.equal(mid.coffee.since, since);
  for (const f of [(l) => rerate(l, 'b1', { score: 6, acidity: 4 }), (l) => remove(l, 'b1')]) { const l = declined(); explore(l); f(l); assert.deepEqual([l.coffee.locked, l.coffee.exploring, l.coffee.since], [null, false, null]); assert.equal(l.next().mode, 'change'); }
  const none = declined(); explore(none); remove(none, 'b2'); remove(none, 'b3'); assert.equal(none.next().mode, 'change');
});
test('asking for a change after one off cup uses that cup, not a random experiment', () => {
  for (const bad of [1, 2]) { const l = new Lab(); for (let i = 0; i < 4; i++) l.brew({ score: 8.5 }); for (let i = 0; i < bad; i++) l.brew({ score: 5, acidity: 5, sweetness: -4 }); l.coffee = startExploring(l.coffee); const s = l.next(); assert.equal(s.diagnosis.kind, 'under'); assert.equal(s.change.variable, 'grind'); }
});

// ---------- backup, F2 ----------
const file = (l, coffee = l.coffee, brews = l.brews) => JSON.stringify(makeBackup({ coffees: [coffee], brews, settings: {} }));
test('backups: `since` and `skipped` survive, older files work, damaged marks are dropped', () => {
  const l = declined(), { since, ...before } = l.coffee; l.coffee = parseBackup(file(l, before)).coffees[0]; assert.ok(l.next().decline, 'a file without the mark'); assert.equal(since, null);
  explore(l); assert.equal(parseBackup(file(l)).coffees[0].since, l.coffee.since);
  assert.equal(parseBackup(file(l, { ...l.coffee, since: 'x' })).coffees[0].since, undefined);
  const b = { ...l.brews[2], tasting: null }; for (const [v, want] of [[true, true], ['yes', undefined]]) assert.equal(parseBackup(file(l, l.coffee, [{ ...b, skipped: v }])).brews[0].skipped, want);
  const d = JSON.parse(file(l)); assert.equal(parseBackup(JSON.stringify(d)).exportedAt, Date.parse(d.exportedAt)); delete d.exportedAt; assert.equal(parseBackup(JSON.stringify(d)).exportedAt, null);
});
test('a skipped brew changes no suggestion and the summary says so', () => {
  const l = new Lab(); l.brew(SOUR, { time: 'fast' }); const before = l.next(), b = l.brew(BITTER); Object.assign(b, { tasting: null, skipped: true });
  assert.deepEqual(l.next(), before);
  const text = buildSummary({ coffee: { ...l.coffee, name: 'א' }, brews: l.brews, grinder: C40, filter: FILTER, suggestion: l.next(), ageDays: 14, getGrinder: G, getFilter: () => FILTER }); assert.match(text, /לא נספרה/);
});

// ---------- F4, F5 ----------
test('usual dose: the most common of the last ten, only when it is really usual', () => {
  const of = (...doses) => usualDose(doses.map((dose, i) => ({ createdAt: i, actual: { dose } })));
  assert.equal(of(), null); assert.equal(of(15, 15), null); assert.equal(of(15, 15, 15, 30), 15); assert.equal(of(15, 15, 15, 18, 18, 18), 18, 'a tie goes to the newer');
  assert.equal(of(...Array(20).fill(15), ...Array(6).fill(18)), 18, 'moved to another dose');
});
test('strength habit: the last two saved recipes have to agree', () => {
  const c = (id, ratio, at, o = {}) => ({ id, roast: 'light', locked: { score: 8.5, at, core: { ratio } }, ...o }), me = { id: 'me', roast: 'light' };
  const of = (...coffees) => strengthHabit({ coffee: me, coffees: [me, ...coffees] });
  assert.equal(of(c('a', 15, 1), c('b', 15, 2)), -1); assert.equal(of(c('a', 17, 1), c('b', 17, 2)), 1);
  assert.equal(of(c('a', 15, 1)), 0); assert.equal(of(c('a', 15, 1), c('b', 17, 2)), 0); assert.equal(of(c('a', 15, 1), c('b', 16, 2)), 0);
  assert.equal(of(c('old', 17, 0), c('a', 15, 1), c('b', 15, 2)), -1, 'only the last two');
  assert.equal(of(c('a', 15, 1), c('dark', 15, 2, { roast: 'dark' })), 0, 'measured from the default of each roast');
  assert.equal(strengthHabit({ coffee: me, coffees: [c('a', 15, 1), { ...c('b', 15, 2), locked: { score: 5, at: 2, core: { ratio: 15 } } }] }), 0, 'a weak cup saved by hand');
  const first = (strength) => firstRecipe({ coffee: me, grinder: C40, dose: 15, freshnessKey: 'green', strength });
  assert.equal(first(-1).core.ratio, 15); assert.ok(first(-1).notes.includes('strength')); assert.deepEqual(first(0).notes, []); assert.deepEqual(changedVars(first(0).core, first(1).core, C40), ['ratio']);
});

// ---------- F3 ----------
test('the same coffee is recognised however the name was typed', () => {
  for (const [a, b] of [["גוג'י", 'גוג׳י'], ['גוג’י ', 'גוג׳י'], ['אתיופיה  גוג׳י', 'אתיופיה גוג׳י'], ['Guji', 'guji'], ['קפה "א"', 'קפה ״א״'], ['\u200fגוג׳י', 'גוג׳י']]) assert.equal(nameKey(a), nameKey(b));
  for (const [a, b] of [['גוג׳י', 'גוג׳י 2'], ['קניה', 'קניה AA']]) assert.notEqual(nameKey(a), nameKey(b));
  const saved = [{ name: 'גוג׳י', roaster: 'נחת' }]; assert.equal(sameCoffee({ name: "גוג'י" }, saved).length, 1); assert.equal(sameCoffee({ name: "גוג'י", roaster: ' נחת ' }, saved).length, 1); assert.equal(sameCoffee({ name: "גוג'י", roaster: 'אחר' }, saved).length, 0);
});
test('a new bag keeps what is known and loses nothing that was typed', () => {
  const known = { name: 'א', roast: 'dark', roaster: 'נחת', origin: '', notes: 'ישן', roastDate: '2026-01-01', locked: { a: 1 } };
  const out = bagDetails(known, { name: 'א', roast: 'light', roaster: 'אחר', origin: 'קניה', process: '', notes: 'חדש', roastDate: '' });
  assert.deepEqual(out, { roastDate: '', origin: 'קניה', notes: 'ישן\nחדש' }); assert.equal(bagDetails(known, { notes: 'ישן' }).notes, undefined);
});
test('editing the roast date to after the last cups means the next bag, a correction does not', () => {
  const brews = [{ createdAt: new Date(2026, 11, 10).getTime() }];
  assert.equal(isNextBag(brews, '2026-12-15'), true); for (const d of ['2026-12-10', '2026-11-01', '', undefined]) assert.equal(isNextBag(brews, d), false);
});

// ---------- F12 ----------
const NOW = new Date(2026, 11, 22), read = (t) => parseBag(t, NOW);
const CLEAN = '```\nname: Guji Uraga\nroaster: Nahat\norigin: Ethiopia\nprocess: Washed\nroast: light\nroast date: 2026-12-10\nnotes: peach, jasmine\n```';
const ALL = { name: 'Guji Uraga', roaster: 'Nahat', origin: 'Ethiopia', process: 'שטוף', roast: 'light', roastDate: '2026-12-10', notes: 'peach, jasmine' };
test('bag: a clean answer, a chatty one, other orders and markers', () => {
  assert.deepEqual(read(CLEAN), ALL);
  assert.deepEqual(read(`הנה הפרטים. שם: לא בטוח\n\n${CLEAN}\n\nהערות: התאריך היה קצת מטושטש`), ALL, 'only the block counts');
  assert.deepEqual(read(CLEAN.replaceAll('```\n', '').replace('\n```', '').split('\n').reverse().join('\r\n')), ALL);
  assert.deepEqual(read('- **Name:** Guji Uraga\n- **Roast date**: 2026-12-10\n* `process`: natural\n1. Tasting Notes: peach'), { name: 'Guji Uraga', roastDate: '2026-12-10', process: 'טבעי', notes: 'peach' });
  assert.deepEqual(read('\u200fשם הקפה: גוג׳י\n\u200fבית קלייה : נחת\nדרגת קלייה: כהה\nתאריך קלייה: 2026-12-01\nתווי טעם: אפרסק'), { name: 'גוג׳י', roaster: 'נחת', roast: 'dark', roastDate: '2026-12-01', notes: 'אפרסק' });
  assert.deepEqual(read('{\n "name": "Guji",\n "roast": "dark"\n}'), { name: 'Guji', roast: 'dark' });
});
test('bag: what is missing, impossible or not a roast date stays empty', () => {
  assert.deepEqual(read('name: Guji\nroaster:\norigin: לא מודפס\nprocess: N/A\nroast: omni\nroast date: -\nnotes: (not printed)'), { name: 'Guji' });
  for (const d of ['10-12-2026', '10/12/2026', '2026-13-01', '2026-02-30', '2026-12-23', '2019-01-01', '2026-12-10 (best before)', 'December 10']) assert.deepEqual(read(`name: a\nroast date: ${d}`), { name: 'a' }, d);
  assert.deepEqual(read('name: a\nbest before: 2026-12-10\nתאריך אריזה: 2026-12-10'), { name: 'a' });
  assert.equal(ageInDays('2026-12-22', NOW), 0); assert.equal(read('roast date: 2026-12-22').roastDate, '2026-12-22', 'today is fine');
});
test('bag: hostile, huge or unrelated text', () => {
  assert.equal(read('name: <img src=x onerror=alert(1)>').name, '<img src=x onerror=alert(1)>', 'kept as text; the screen never runs it');
  const long = read(`name: ${'א'.repeat(5000)}\nnotes: ${'ב '.repeat(5000)}`); assert.equal(long.name.length, 80); assert.ok(long.notes.length <= 500);
  assert.doesNotMatch(read('name: a\u0000\u202eb').name, /[\u0000\u202e]/);
  for (const t of ['', null, undefined, 'שלום, מה שלומך?', 'https://example.com/name', 'constructor: x\n__proto__: y\ntoString: z', '```\n```', BAG_PROMPT, `x${'`'.repeat(3)}\n`.repeat(5000)]) assert.equal(read(t), null, String(t).slice(0, 30));
  const slow = ['name '.repeat(4000), `${' '.repeat(19000)}x`, '*'.repeat(20000), '_'.repeat(20000), `name${' '.repeat(19000)}`, `name${' '.repeat(9000)}:${' '.repeat(9000)}x`, `name: ${'*'.repeat(19000)}x`, `name: ${'* '.repeat(9000)}x`, `${'a_ '.repeat(6000)}:`, `${'name: x '.repeat(2500)}`];
  for (const x of slow) { const t = process.cpuUsage().user; read(x); assert.ok(process.cpuUsage().user - t < 100000, `no slow patterns: ${x.slice(0, 12)}`); }
});
test('bag: the request asks for exactly what is read, and says nothing personal', () => {
  const asked = BAG_PROMPT.split('\n').filter((l) => /^[a-z ]+:$/.test(l)); assert.equal(asked.length, 7);
  assert.equal(Object.keys(read(asked.map((l, i) => `${l} ${{ 4: 'dark', 5: '2026-12-10' }[i] || 'x'}`).join('\n'))).length, 7);
});
test('final QA S1: saving an older cup does not end a running experiment', () => {
  const lab = new Lab(); lab.brew({ score: 8.5 }); const older = lab.brew({ score: 9 }), lock = lab.coffee.locked; assert.ok(lock);
  for (const since of [null, 3]) {
    const c = startExploring(lab.coffee, since, 10);
    assert.equal(updateLock(c, { ...older, tasting: { ...older.tasting, notes: 'x' } }), c);
    assert.equal(updateLock(c, { ...older, tasting: { ...older.tasting, score: 8 } }), c);
    const result = { ...older, id: 'new', createdAt: 11 }; assert.equal(updateLock(c, result).locked.brewId, 'new'); assert.equal(updateLock(c, result).exploring, false);
    assert.equal(updateLock(c, { ...older, id: 'late', tasting: { ...older.tasting, ratedAt: 12 } }).locked.brewId, 'late', 'brewed before, first rated now');
  }
});
test('final QA S2: "not stated" in other words stays empty; real names do not', () => {
  for (const v of ['לא מצוין על השקית', 'not listed', 'Not specified on the bag', 'לא ברור', 'לא צוין', 'אינו מופיע', 'unclear', 'No information', 'לא רשום', '(לא קריא)']) assert.deepEqual(Object.keys(parseBag(`name: A\nroaster: ${v}`)), ['name'], v);
  for (const v of ['Notting Hill', 'Nomad', 'No. 6', 'Unclearly', 'לאון', 'לא רק קפה', 'אינדונזיה', 'Noted Coffee', 'None Such Roasters']) assert.equal(parseBag(`name: A\nroaster: ${v}`).roaster, v);
  assert.equal(parseBag('name: A\nroast: Light roast').roast, 'light'); assert.equal(parseBag('name: A\nroast: Medium-Light').roast, undefined);
});
