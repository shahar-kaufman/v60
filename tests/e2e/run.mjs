// End-to-end checks in Chromium at iPhone size. Each scenario has its own server and browser profile.
//   node tests/e2e/run.mjs [folder for screenshots]
import { createRequire } from 'node:module';
import { cpSync, mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { serve } from '../../tools/serve.mjs';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const SHOTS = process.argv[2];
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

async function world(name) {
  const dir = mkdtempSync(join(tmpdir(), 'v60-')), site = join(dir, 'site');
  mkdirSync(site);
  for (const f of ['index.html', 'manifest.webmanifest', 'sw.js', 'package.json', 'css', 'js', 'icons', 'tools']) cpSync(join(ROOT, f), join(site, f), { recursive: true });
  const srv = await serve(site), url = `http://localhost:${srv.address().port}/v60/`;
  const w = { site, url, srv, errors: [] };
  w.open = async (opts = {}) => {
    const { defaultBrowserType, ...phone } = devices['iPhone 14'];
    w.ctx = await chromium.launchPersistentContext(join(dir, 'profile'), { ...phone, deviceScaleFactor: 2, locale: 'he-IL', timezoneId: 'Asia/Jerusalem', acceptDownloads: true, ...opts });
    const page = w.ctx.pages()[0] || await w.ctx.newPage();
    page.on('pageerror', (e) => w.errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') w.errors.push(m.text()); });
    page.setDefaultTimeout(8000);
    w.page = page;
    return page;
  };
  w.shot = (n) => SHOTS && w.page.screenshot({ path: join(SHOTS, `${name}-${n}.png`) });
  w.end = async () => { await w.ctx?.close().catch(() => {}); srv.closeAllConnections(); srv.close(); rmSync(dir, { recursive: true, force: true }); };
  return w;
}
const act = (p, a) => p.locator(`[data-act="${a}"]`).first();
const daysAgo = (n) => { const d = new Date(Date.now() - n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
async function setup(p, url, { grinder = 'comandante-c40', name = 'אתיופיה גוג׳י', roast = 'light', days = 12 } = {}) {
  await p.goto(url);
  await p.getByRole('link', { name: 'בחירת מטחנה' }).click();
  await p.locator('[data-change=grinder]').selectOption(grinder);
  await p.locator('.ginfo').waitFor();
  await p.goto(`${url}#/coffee/new`);
  await p.locator('[name=name]').fill(name); await p.locator('[name=roaster]').fill('נחת'); await p.locator('[name=process]').fill('שטוף');
  await p.locator(`[name=roast][value=${roast}]`).check({ force: true });
  await p.locator('[name=roastDate]').fill(daysAgo(days));
  await p.getByRole('button', { name: 'שמירה' }).click();
  await p.locator('.dial').waitFor();
}
/** Taps a slider at a value. RTL: low end on the right. */
async function slide(p, name, v, [min, max] = name === 'score' ? [1, 10] : [-10, 10]) {
  const t = p.locator(`[data-slider=${name}] .track`); await t.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await p.locator('.shield').waitFor({ state: 'detached' }); // a raw tap does not wait for it like click() does
  const b = await t.boundingBox();
  await p.touchscreen.tap(b.x + b.width - 22 - ((v - min) / (max - min)) * (b.width - 44), b.y + b.height / 2);
  assert.equal(Number(await p.locator(`[data-slider=${name}]`).getAttribute('data-value')), v, `${name} slider`);
}
async function rate(p, t, answer) {
  for (const [k, v] of Object.entries(t)) if (v !== 0) await slide(p, k, v);
  await act(p, 'save-taste').click();
  if (answer) { await p.locator('dialog.sheet').waitFor(); await p.getByRole('button', { name: answer }).click(); }
  await p.waitForURL(/#\/brew\//);
}
/** From the first screen: the three lines on the coffee, then the pencil. */
async function openCoffee(p, w) {
  await p.goto(`${w.url}#/`); await p.locator('.slot .icon').first().click(); await p.locator('.lines').first().waitFor(); await noOverflow(p, 'coffee details');
  await p.getByRole('link', { name: 'עריכה' }).click(); await p.locator('form[data-form=coffee]').waitFor();
}
const grindShown = (p) => p.locator('.dial strong').innerText();
const noOverflow = async (p, where) => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `sideways scroll on ${where}`);

const scenarios = {
  async profile() {
    const w = await world('profile'), p = await w.open(); await setup(p, w.url); const card = () => p.locator('.phead').evaluate((e) => scrollBy(0, e.getBoundingClientRect().top - 80)), details = async () => { await p.goto(`${w.url}#/`); await p.locator('.slot .icon').first().click(); await p.locator('.profile').waitFor(); };
    // Before the first cup: only the estimate, and nothing to ask for yet.
    await details(); assert.equal(await p.locator('.profile circle').count(), 0); assert.equal(await act(p, 'goal').count(), 0); await card(); await w.shot('1-no-cup'); await noOverflow(p, 'profile');
    await p.goto(`${w.url}#/`); await act(p, 'skip-timer').click(); assert.equal(await p.getByText('היעד בקפה הזה').count(), 0); await rate(p, { score: 8.5 });
    await details(); assert.equal(await p.locator('.profile circle.ok').count(), 4); await p.getByText('הכוס האחרונה על היעד').waitFor(); await card(); await w.shot('2-on-target');
    // One tap asks for more body: the drawing shows the gap, and the next recipe uses less water.
    await act(p, 'goal').click(); await p.locator('dialog.sheet .wishes').waitFor(); await w.shot('3-sheet'); await p.getByRole('button', { name: 'יותר גוף' }).click(); await p.getByText('היעד נשמר').waitFor();
    await p.getByText('לעומת היעד: פחות גוף').waitFor(); assert.equal(await p.locator('.profile circle.ok').count(), 3); await p.locator('.toast').waitFor({ state: 'detached' }); await card(); await w.shot('4-off-target');
    await p.goto(`${w.url}#/`); await p.getByText('לקראת היעד: יותר גוף').waitFor(); assert.match(await p.locator('.change').innerText(), /פחות מים/); await w.shot('5-advice'); await noOverflow(p, 'goal advice');
    await act(p, 'skip-timer').click(); await p.getByText('היעד בקפה הזה: יותר גוף').waitFor(); await w.shot('6-rating'); await noOverflow(p, 'goal rating'); await p.goto(`${w.url}#/`);
    // Dismissing changes nothing; cancelling from the sheet brings the saved recipe back.
    await details(); await act(p, 'goal').click(); await p.keyboard.press('Escape'); await p.getByText('היעד שנבחר: יותר גוף').waitFor();
    await act(p, 'goal').click(); await p.getByRole('button', { name: 'חזרה ליעד של המתכון שלי' }).click(); await p.getByText('הכוס האחרונה על היעד').waitFor(); await p.goto(`${w.url}#/`); await p.locator('.advice.locked').waitFor();
    // The same question from the first screen, and the way around it.
    await act(p, 'explore').click(); await p.getByRole('button', { name: 'פחות מרירות' }).click(); await p.getByText('לקראת היעד: פחות מרירות').waitFor(); await act(p, 'unexplore').click(); await p.locator('.advice.locked').waitFor();
    await act(p, 'explore').click(); await p.getByRole('button', { name: 'בלי יעד, רק ניסוי קטן' }).click(); await p.locator('.change').waitFor(); assert.equal(await p.getByText('לקראת היעד').count(), 0);
    await act(p, 'skip-timer').click(); await rate(p, { bitterness: 10, dryness: 5, score: 3 }); await details(); await p.getByText('לעומת היעד: יותר מרירות').waitFor(); await card(); await w.shot('7-very-bitter');
    return w;
  },
  async flow() {
    const w = await world('flow'), p = await w.open();
    await w.ctx.addInitScript(() => { window.__beeps = 0; const s = OscillatorNode.prototype.start; OscillatorNode.prototype.start = function (...a) { window.__beeps++; return s.apply(this, a); }; window.__locks = 0; const r = WakeLock.prototype.request; WakeLock.prototype.request = function (...a) { window.__locks++; return r.apply(this, a); }; });
    await p.goto(w.url); assert.equal(await p.evaluate(() => document.dir), 'rtl'); await w.shot('0-empty');
    await setup(p, w.url); await w.shot('1-brew'); await noOverflow(p, 'brew');
    assert.match(await p.locator('.bean.on .badge').innerText(), /12 ימים/); assert.ok(await p.locator('.bean.on .badge.green').count());
    assert.equal(await p.getByText(/offset|היסט(?!וריה)/i).count(), 0);
    const planned = await grindShown(p);
    await p.locator('main').evaluate(() => scrollTo(0, 500)); await w.shot('2-recipe'); await p.evaluate(() => scrollTo(0, 0));
    await p.clock.install(); await act(p, 'start').click(); await p.locator('#timer').waitFor();
    await p.clock.runFor(4000); assert.match(await p.locator('#now').innerText(), /בלום עד 45/); assert.ok(await act(p, 'stop').isDisabled());
    await p.clock.runFor(36000); assert.match(await p.locator('#now').innerText(), /עוד \d+ שנ׳/); await w.shot('3-timer'); await noOverflow(p, 'timer');
    assert.ok(await p.evaluate(() => window.__locks) >= 1, 'screen wake lock requested');
    await p.clock.runFor(120000); assert.match(await p.locator('#now').innerText(), /מחכים שהמים ירדו/);
    assert.ok(await p.evaluate(() => window.__beeps) >= 12, 'sound cues');
    await act(p, 'stop').click(); await p.locator('.taste').waitFor(); await p.clock.resume();
    await w.shot('4-taste'); await noOverflow(p, 'taste');
    // Correct the grind that was really used: one click coarser than advised.
    await p.locator('[data-name=grind][data-dir="1"]').click();
    const used = await p.locator('[data-stepper=grind] .val').innerText(); assert.equal(Number(used), Number(planned) + 1);
    assert.match(await p.locator('[data-stepper=grind]').innerText(), new RegExp(`ההמלצה הייתה ${planned}`));
    await rate(p, { acidity: 6, sweetness: -5, score: 5 });
    assert.match(await p.locator('main').innerText(), /מיצוי חסר/); await w.shot('5-result'); await noOverflow(p, 'result');
    await p.locator('.advice').last().scrollIntoViewIfNeeded(); await w.shot('6-advice');
    await p.goto(`${w.url}#/`); await p.locator('.change').waitFor();
    assert.match(await p.locator('.change').innerText(), new RegExp(`${used}\\s*←`), 'next step starts from the corrected grind');
    assert.ok(Number(await grindShown(p)) < Number(used));
    // A follow-up question appears only when needed.
    await act(p, 'skip-timer').click(); await rate(p, { acidity: 5, score: 6 }, 'נעימה ופירותית');
    // Now a perfect cup: it is locked as "my recipe".
    await p.goto(`${w.url}#/`); await act(p, 'skip-timer').click(); await rate(p, { score: 9 }); await w.shot('7-locked');
    assert.match(await p.locator('.advice.locked').innerText(), /נשמר כמתכון שלי/);
    await p.goto(`${w.url}#/`); await p.locator('.advice.locked').waitFor(); assert.equal(await p.locator('.change').count(), 0);
    await act(p, 'explore').click(); await p.getByRole('button', { name: 'בלי יעד, רק ניסוי קטן' }).click(); await p.locator('.change').waitFor(); await act(p, 'unexplore').click(); await p.locator('.advice.locked').waitFor();
    // Second rating after cooling.
    await p.getByText('הקפה התקרר?').click(); await rate(p, { acidity: 7, score: 5 }, 'חדה');
    assert.equal(await p.locator('.advice.locked').count(), 0, 'a bad cooled cup unlocks the recipe');
    await w.ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
    await act(p, 'copy').click(); await p.locator('.toast').waitFor(); const clip = await p.evaluate(() => navigator.clipboard.readText());
    assert.ok(clip.includes('### 3.') && clip.includes('אתיופיה') && !/undefined|NaN/.test(clip));
    await p.goto(`${w.url}#/history`); await p.locator('.row').first().waitFor(); await w.shot('8-history'); await noOverflow(p, 'history');
    await p.goto(`${w.url}#/settings`); await p.locator('.group').first().waitFor(); await w.shot('9-settings'); await noOverflow(p, 'settings');
    return w;
  },
  async persistence() { // closing the app, killing it mid-brew, updating to a new version, offline
    const w = await world('persist'); let p = await w.open(); await setup(p, w.url, { grinder: '1z-kultra' });
    await act(p, 'skip-timer').click(); await rate(p, { bitterness: 6, dryness: 5, score: 5 });
    await p.waitForFunction(() => navigator.serviceWorker.controller);
    const dump = (pg) => pg.evaluate(() => new Promise((ok, no) => { const r = indexedDB.open('v60'); r.onerror = no; r.onsuccess = () => { const t = r.result.transaction(['coffees', 'brews', 'kv']); const o = {}; for (const s of ['coffees', 'brews']) t.objectStore(s).getAll().onsuccess = (e) => { o[s] = e.target.result; }; t.objectStore('kv').get('settings').onsuccess = (e) => { o.settings = e.target.result; }; t.oncomplete = () => { r.result.close(); ok(JSON.stringify(o)); }; }; }));
    const before = await dump(p);
    await w.ctx.close(); p = await w.open(); await p.goto(w.url); await p.locator('.change').waitFor();
    assert.equal(await dump(p), before, 'closing and reopening keeps every record');
    // Killed in the middle of a brew.
    await act(p, 'start').click(); await p.locator('#timer').waitFor(); await w.ctx.close(); p = await w.open(); await p.goto(w.url);
    await p.locator('#timer').waitFor(); assert.match(p.url(), /#\/timer/); await act(p, 'cancel-brew').click(); await p.getByRole('button', { name: 'ביטול החליטה' }).click(); await p.locator('.change').waitFor();
    // Publish a new version while the app is installed.
    const css = join(w.site, 'css/app.css'); writeFileSync(css, `${readFileSync(css, 'utf8')}\n:root{--new-version:1}\n`);
    execFileSync('node', [join(w.site, 'tools/build-sw.mjs')]);
    const isNew = (pg) => pg.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--new-version').trim() === '1');
    await p.reload(); await act(p, 'update').waitFor(); assert.equal(await isNew(p), false, 'old version keeps running until approved');
    await act(p, 'update').click(); await p.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--new-version').trim() === '1');
    await p.locator('.change').waitFor(); assert.equal(await dump(p), before, 'updating keeps every record');
    assert.equal((await p.evaluate(() => caches.keys())).length, 1, 'old app files are removed');
    // Offline, after a full restart.
    w.srv.closeAllConnections(); await new Promise((r) => w.srv.close(r)); await w.ctx.close(); p = await w.open(); await p.goto(w.url); await p.locator('.change').waitFor();
    assert.ok(await isNew(p)); assert.equal(await dump(p), before, 'offline restart keeps every record');
    return w;
  },
  async backup() { // export, wipe, import; plus thresholds, custom and corrected grinders, archive, hostile text
    const w = await world('backup'), p = await w.open(); await setup(p, w.url, { name: '<img src=x onerror=alert(1)>' });
    assert.equal(await p.locator('.bean img').count(), 0); await act(p, 'skip-timer').click(); await rate(p, { body: -6, score: 6 });
    await p.goto(`${w.url}#/settings`); const dl = p.waitForEvent('download'); await act(p, 'export').click(); const file = join(w.site, 'b.json'); await (await dl).saveAs(file);
    await p.getByText('סימון טריות').click(); await p.locator('[name=green]').fill('14'); await p.getByRole('button', { name: 'שמירת הסימון' }).click(); await p.getByText('הסימון עודכן').waitFor(); await p.goto(`${w.url}#/`); await p.locator('.bean .badge.resting').waitFor(); await p.goto(`${w.url}#/settings`);
    await p.locator('.ginfo .btn').click(); await p.locator('[name=min]').fill('20'); await p.locator('[name=max]').fill('30'); await p.locator('[name=step]').fill('1'); await p.getByRole('button', { name: 'שמירה' }).click();
    await p.getByText('תוקן ידנית').waitFor();
    await p.locator('[data-change=grinder]').selectOption('__new'); await p.locator('[name=name]').fill('הסבא'); await p.locator('[name=kind]').selectOption('stepless'); await p.locator('[name=unit]').fill('0.5'); await p.locator('[name=min]').fill('10'); await p.locator('[name=max]').fill('20'); await p.getByRole('button', { name: 'שמירה' }).click();
    await p.getByText('הוזן ידנית').waitFor(); await w.shot('1-custom'); await p.goto(`${w.url}#/`); await p.getByText('המתכון נבנה על מטחנה אחרת').waitFor();
    await openCoffee(p, w); await act(p, 'archive').click(); await p.getByText('עבר לארכיון').waitFor(); await p.goto(`${w.url}#/settings`); await p.getByText('בארכיון (1)').waitFor();
    await p.setInputFiles('#file', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"app":"other"}') }); await p.getByText('זה לא קובץ גיבוי של האפליקציה').waitFor(); await p.getByText('בארכיון (1)').waitFor();
    await p.setInputFiles('#file', file); await p.getByRole('button', { name: 'שחזור והחלפה' }).click(); await p.getByText('הגיבוי שוחזר').waitFor();
    assert.equal(await p.getByText('בארכיון').count(), 0); assert.equal(await p.locator('[data-change=grinder]').inputValue(), 'comandante-c40'); await p.goto(`${w.url}#/`); await p.locator('.bean .badge.green').waitFor(); await p.locator('.change').waitFor(); assert.match(await p.locator('.change').innerText(), /פחות מים/);
    return w;
  },
  async review() { // screen-level traces from the independent review
    const w = await world('review'), p = await w.open(); await setup(p, w.url, { days: 6 });
    const grind = () => p.locator('[data-stepper=grind] .val').innerText(), home = async () => { await p.goto(`${w.url}#/`); await p.locator('.dial').waitFor(); };
    // Fast taps all count, and hand edits survive a dose change.
    await p.evaluate(() => { const b = document.querySelector('[data-name=dose][data-dir="1"]'); for (let i = 0; i < 4; i++) b.click(); });
    await p.getByText('17 ג׳', { exact: true }).waitFor();
    await act(p, 'edit-core').click(); await p.locator('[data-name=temp][data-dir="1"]').click(); await p.getByText('96°C').first().waitFor();
    await p.locator('[data-name=dose][data-dir="-1"]').click(); await p.getByText('16.5 ג׳', { exact: true }).waitFor(); assert.ok(await p.getByText('96°C').count());
    await act(p, 'reset-core').click(); await p.getByText('95°C').first().waitFor();
    // Next morning the same open screen shows fresh advice, not "edited by hand".
    assert.ok(await p.getByText('1:00', { exact: true }).count(), 'resting beans: 60 s bloom');
    await p.clock.install({ time: Date.now() + 864e5 }); await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await p.locator('.bean.on .badge.green').waitFor(); assert.ok(await p.getByText('0:45', { exact: true }).count()); assert.equal(await p.getByText('שונה ידנית').count(), 0);
    // An unfinished rating survives leaving the screen and a full restart.
    await act(p, 'skip-timer').click(); await slide(p, 'acidity', 7); await slide(p, 'score', 6); await home(); await p.locator('.banner').first().click();
    const val = (k) => p.locator(`[data-slider=${k}]`).getAttribute('data-value'); assert.equal(await val('acidity'), '7');
    await p.clock.runFor(500); await p.reload(); await p.locator('.taste').waitFor(); assert.equal(await val('acidity'), '7'); assert.equal(await val('score'), '6');
    // Closing the follow-up without answering does not save.
    await act(p, 'save-taste').click(); await p.locator('dialog.sheet').waitFor(); await p.keyboard.press('Escape'); assert.ok(await p.locator('.taste').count()); assert.match(p.url(), /#\/taste\//);
    await act(p, 'save-taste').click(); await p.getByRole('button', { name: 'חדה' }).click(); await p.waitForURL(/#\/brew\//);
    // A hand-picked recipe follows a corrected grind; an impossible number is refused.
    await act(p, 'lock').click(); await p.locator('.advice.locked').waitFor(); await p.getByText('תיקון הפרטים').click(); const old = Number(await grind());
    p.once('dialog', (d) => d.accept('250000')); await p.locator('[data-stepper=grind] .val').click(); await p.getByText('צריך להקליד מספר').waitFor(); assert.equal(Number(await grind()), old);
    p.once('dialog', (d) => d.accept('26')); await p.locator('[data-stepper=grind] .val').click(); assert.equal(await grind(), '26');
    await act(p, 'save-taste').click(); await p.getByRole('button', { name: 'חדה' }).click(); await p.waitForURL(/#\/brew\//); const url = p.url(); await home(); assert.equal(await grindShown(p), '26');
    // Deleting the brew behind it removes "my recipe".
    await p.goto(url); await act(p, 'del-brew').click(); await p.getByRole('button', { name: 'מחיקה', exact: true }).click(); await p.waitForURL(/#\/history/); await home(); assert.equal(await p.locator('.advice.locked').count(), 0);
    // Sound comes back after a restart in the middle of a brew.
    await act(p, 'start').click(); await p.locator('#timer').waitFor(); await p.reload(); await p.locator('#sound').waitFor(); await w.shot('1-sound'); await act(p, 'sound').click(); await p.clock.resume(); await p.locator('#sound').waitFor({ state: 'hidden' });
    return w;
  },
  async returning() { // found by the second QA pass: leaving the app and coming back, a brew deleted elsewhere
    const w = await world('returning'), p = await w.open(); await setup(p, w.url);
    const away = () => p.evaluate(async () => { let v = 'hidden'; Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v }); const tell = () => document.dispatchEvent(new Event('visibilitychange')); tell(); await new Promise((r) => setTimeout(r, 200)); v = 'visible'; tell(); await new Promise((r) => setTimeout(r, 300)); delete document.visibilityState; });
    assert.equal(await p.locator('.bean.on').getAttribute('aria-checked'), 'true');
    // Freshness limits being typed, and a backup chosen in the file picker, are still there after coming back.
    await p.goto(`${w.url}#/settings`); await p.getByText('סימון טריות').click(); const green = p.locator('form[data-form=thresholds] input').first(); await green.fill('9'); await green.blur(); await away(); assert.equal(await green.inputValue(), '9'); assert.ok(await green.isVisible());
    const [dl] = await Promise.all([p.waitForEvent('download'), act(p, 'export').click()]), file = join(w.site, 'r.json'); await dl.saveAs(file); await p.waitForTimeout(600);
    const [picker] = await Promise.all([p.waitForEvent('filechooser'), act(p, 'import').click()]); await away(); await picker.setFiles(file); await p.getByRole('button', { name: 'שחזור והחלפה' }).waitFor(); await p.keyboard.press('Escape');
    // The brew being rated was deleted in another window: say so and leave the screen.
    await p.goto(`${w.url}#/`); await act(p, 'skip-timer').click(); await slide(p, 'score', 6); const id = p.url().split('/').pop();
    const q = await w.ctx.newPage(); await q.goto(`${w.url}#/brew/${id}`); await act(q, 'del-brew').click(); await q.locator('.shield').waitFor({ state: 'detached' }); await q.getByRole('button', { name: 'מחיקה', exact: true }).click(); await q.waitForURL(/#\/history/); await q.close();
    await act(p, 'save-taste').click(); await p.getByText('החליטה הזו נמחקה').waitFor(); await p.locator('.dial').waitFor();
    return w;
  },
  async mistakes() { // found by the QA pass: double taps, two windows, failed restore, abandoned edits, forgotten finish
    const w = await world('mistakes'), p = await w.open(); await setup(p, w.url); const count = (n) => p.waitForFunction((k) => document.querySelectorAll('.row').length === k, n);
    const twice = async (loc) => { await loc.evaluate((e) => e.scrollIntoView({ block: 'center' })); await p.locator('.shield').waitFor({ state: 'detached' }); const b = await loc.boundingBox(); for (let i = 0; i < 2; i++) { await p.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); await p.waitForTimeout(150); } };
    const val = (k) => p.locator(`[data-slider=${k}]`).getAttribute('data-value'), pours = () => p.locator('.pours').innerText();
    // A double tap never acts on what just appeared: the follow-up question, the result screen, the delete confirmation.
    await act(p, 'skip-timer').click(); await slide(p, 'score', 7);
    await twice(act(p, 'save-taste')); await p.locator('dialog.sheet').waitFor(); await p.getByRole('button', { name: 'לא ברור לי' }).click(); await p.waitForURL(/#\/brew\//); const url = p.url();
    await twice(act(p, 'del-brew')); await p.locator('dialog.sheet').waitFor(); await p.keyboard.press('Escape'); await p.locator('dialog').waitFor({ state: 'detached' });
    // With a keyboard the shield is not in the way, and pressing Enter twice cancels.
    await act(p, 'del-brew').focus(); await p.keyboard.press('Enter'); await p.locator('dialog.sheet').waitFor(); await p.keyboard.press('Enter'); await p.locator('dialog').waitFor({ state: 'detached' }); assert.equal(p.url(), url);
    // Quick taps on a stepper all count.
    await p.goto(`${w.url}#/`); const plus = p.locator('[data-name=dose][data-dir="1"]'); await plus.waitFor(); await p.waitForTimeout(600); const box = await plus.boundingBox();
    for (let i = 0; i < 6; i++) await p.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2); await p.getByText('18 ג׳', { exact: true }).waitFor();
    // An abandoned correction of a saved rating is forgotten.
    await p.goto(url); await p.getByText('תיקון הפרטים').click(); await slide(p, 'acidity', -9); await p.locator('header a.icon').click(); await p.getByText('תיקון הפרטים').click(); await p.locator('.taste').waitFor(); assert.equal(await val('acidity'), '0');
    // A restore that fails half-way leaves everything as it was.
    const dl = p.goto(`${w.url}#/settings`).then(() => p.waitForEvent('download')); await act(p, 'export').click(); const file = join(w.site, 'm.json'); await (await dl).saveAs(file); await p.getByText('גיבוי אחרון').waitFor();
    await p.evaluate(() => { const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (...a) { if (this.name === 'brews') { IDBObjectStore.prototype.put = put; throw new RangeError('simulated'); } return put.apply(this, a); }; });
    await p.setInputFiles('#file', file); await p.getByRole('button', { name: 'שחזור והחלפה' }).click(); await p.getByText('השחזור נכשל').waitFor(); await p.reload(); await p.goto(`${w.url}#/history`); await count(1);
    // Two windows: neither undoes what the other saved, and both show it.
    const q = await w.ctx.newPage(); await q.goto(`${w.url}#/settings`); await q.locator('[data-change=grinder]').selectOption('1z-kultra'); await q.locator('.ginfo a[href="#/grinder/1z-kultra"]').waitFor(); await p.goto(`${w.url}#/`); await p.locator('.dial', { hasText: 'K-Ultra' }).waitFor();
    await p.locator('[data-name=dose][data-dir="-1"]').click(); await p.getByText('17.5 ג׳', { exact: true }).waitFor(); await q.reload(); assert.equal(await q.locator('[data-change=grinder]').inputValue(), '1z-kultra'); await q.close();
    // "Finish" pressed much too late: the time is not used, and the real one can be typed.
    await p.clock.install(); await act(p, 'start').click(); await p.locator('#timer').waitFor(); await p.clock.fastForward(900e3); await p.clock.runFor(500); await act(p, 'stop').click(); await p.locator('.taste .note.warn').waitFor(); await p.clock.resume(); await w.shot('1-forgot');
    assert.match(await p.locator('[data-stepper=time] .val').innerText(), /לא נמדד/); p.once('dialog', (d) => d.accept('99:00')); await p.locator('[data-stepper=time] .val').click(); await p.getByText('צריך להקליד זמן').waitFor();
    p.once('dialog', (d) => d.accept('3:55')); await p.locator('[data-stepper=time] .val').click(); await p.getByText('3:55', { exact: true }).waitFor();
    // "My recipe" shows the pours that were brewed, even after a slower finish.
    await rate(p, { score: 9 }); await p.locator('.advice.locked').waitFor(); const was = await pours(); await p.goto(`${w.url}#/`); await p.locator('.advice.locked').waitFor(); assert.equal(await pours(), was);
    // Edited from the first screen: the details show the new value, and "back" leads to the first screen.
    await openCoffee(p, w); await p.locator('[name=origin]').fill('סידאמו'); await p.getByRole('button', { name: 'שמירה' }).click(); await p.locator('.lines dd', { hasText: 'סידאמו' }).waitFor(); await p.getByRole('link', { name: 'חזרה' }).click(); await p.locator('.slot').first().waitFor();
    // The score waits at 1, grey, and saving without choosing one is refused.
    await act(p, 'skip-timer').click(); const score = p.locator('[data-slider=score]'); assert.equal(await score.getAttribute('data-value'), ''); assert.equal(await score.locator('.thumb').evaluate((e) => e.style.insetInlineStart), '0%'); await act(p, 'save-taste').click(); await p.getByText('חסר ציון כללי').waitFor(); await slide(p, 'score', 1); await act(p, 'skip-rating').click(); await p.locator('.slot').first().waitFor();
    // A long link in the notes wraps; "back" after deleting a coffee does not get stuck.
    await p.goto(`${w.url}#/history`); await p.locator('.row').nth(1).click(); await p.getByText('תיקון הפרטים').click(); await p.locator('[data-input=notes]').fill(`https://example.com/${'a'.repeat(200)}`); await act(p, 'save-taste').click(); await p.waitForURL(/#\/brew\//); await p.locator('.advice').first().waitFor(); await noOverflow(p, 'long link');
    await openCoffee(p, w); await act(p, 'del-coffee').click(); await p.getByRole('button', { name: 'מחיקה', exact: true }).click(); await p.getByText('הקפה נמחק').waitFor(); await p.goBack(); await p.goBack(); assert.doesNotMatch(p.url(), /#\/(coffee|edit)\//);
    return w;
  },
  async features() { // "my recipe" that stopped working, skipped brews, backup banner, usual dose, new bag, reading a bag
    const w = await world('features'), p = await w.open(); await setup(p, w.url, { roast: 'dark' });
    const home = async () => { await p.goto('about:blank'); await p.goto(`${w.url}#/`); await p.locator('.dial').waitFor(); }, top = (sel) => p.locator(sel).first().evaluate((e) => e.getBoundingClientRect().top + scrollY);
    const coffees = () => p.evaluate(() => new Promise((ok) => { const r = indexedDB.open('v60'); r.onsuccess = () => { const q = r.result.transaction('coffees').objectStore('coffees').getAll(); q.onsuccess = () => { r.result.close(); ok(q.result); }; }; }));
    // The first ratings explain the sliders. A brew that went wrong is skipped: the same recipe again, no reminder, and it can be rated later.
    const grind = await grindShown(p); await act(p, 'skip-timer').click(); await p.getByText('מה זה כל מדד?').click(); await p.getByText('כמו לימון').waitFor(); await w.shot('01-taste-help'); await noOverflow(p, 'help');
    await act(p, 'skip-rating').scrollIntoViewIfNeeded(); await w.shot('02-taste-skip'); await act(p, 'skip-rating').click(); await p.getByText('החליטה לא נספרה').waitFor(); await p.locator('.dial').waitFor();
    assert.equal(await p.locator('.banner').count(), 0); assert.equal(await grindShown(p), grind); await p.goto(`${w.url}#/history`); await p.locator('.row', { hasText: 'לא נספרה' }).click(); await p.getByText('החליטה הזו לא נספרה').waitFor(); await w.shot('03-skipped');
    await p.getByRole('link', { name: 'דירוג' }).click(); await p.locator('.taste').waitFor(); assert.equal(await act(p, 'skip-rating').count(), 0); await rate(p, { score: 8.5 }); assert.equal(await p.locator('main').getByText('לא נספרה').count(), 0); await p.locator('.advice.locked').waitFor();
    // Two weak cups on "my recipe": the card says so above the recipe, one tap suggests one change, and there is a way back.
    for (const score of [5, 4.5]) { await home(); await p.locator('.advice.locked').waitFor(); assert.ok(await top('.advice') > await top('.dial')); await act(p, 'skip-timer').click(); await rate(p, { acidity: 7, sweetness: -5, score }); }
    assert.match(await p.locator('.advice').innerText(), /קיבלו 5 ו־4.5, לעומת 8.5/); await w.shot('04-decline-result'); await home(); assert.equal(await p.locator('.advice.locked').count(), 0); assert.ok(await top('.advice') < await top('.dial')); await w.shot('05-decline-home'); await noOverflow(p, 'decline');
    await act(p, 'explore').click(); await p.locator('.change').waitFor(); assert.match(await p.locator('.change').innerText(), /טחינה דקה יותר/); await act(p, 'unexplore').click(); await p.locator('.advice.locked').waitFor(); assert.equal(await grindShown(p), grind);
    // Another dose is typed, the usual one is shown and is one tap away. Hand edits survive it.
    await act(p, 'edit-core').click(); await p.locator('[data-name=temp][data-dir="1"]').click(); await p.getByText('88°C').first().waitFor();
    const type = async (v) => { p.once('dialog', (d) => d.accept(v)); await p.locator('[data-stepper=dose] .val').click(); };
    await type('300'); await p.getByText('צריך להקליד מספר בין 8 ל־40').waitFor(); await type('30'); await p.getByText('30 ג׳', { exact: true }).waitFor(); await p.getByText('בדרך כלל 15 ג׳').waitFor(); assert.ok(await p.getByText('88°C').count()); await p.evaluate(() => scrollTo(0, 0)); await w.shot('06-dose'); await noOverflow(p, 'dose');
    await act(p, 'usual-dose').click(); await p.getByText('15 ג׳', { exact: true }).waitFor(); assert.equal(await act(p, 'usual-dose').count(), 0); await act(p, 'reset-core').click();
    // The reminder saves the backup itself, and a restored backup is not reported as missing one.
    for (let i = 0; i < 5; i++) { await home(); await act(p, 'skip-timer').click(); await rate(p, { score: 8 }); } await home(); await w.shot('07-backup-banner');
    const dl = p.waitForEvent('download'); await p.getByText('8 חליטות עדיין לא מגובות').click(); const file = join(w.site, 'f.json'); await (await dl).saveAs(file); await p.getByText('לא מגובות').waitFor({ state: 'detached' });
    await p.goto(`${w.url}#/settings`); await p.setInputFiles('#file', file); await p.getByRole('button', { name: 'שחזור והחלפה' }).click(); await p.getByText('הגיבוי שוחזר').waitFor(); await home(); assert.equal(await p.getByText('לא מגובות').count(), 0);
    // An archived coffee bought again, typed with a plain apostrophe: a new bag of the same coffee, with its roast level and recipe.
    await openCoffee(p, w); await act(p, 'archive').click(); await p.getByText('עבר לארכיון').waitFor(); await p.goto(`${w.url}#/settings`); await p.getByText('בארכיון (1)').click(); assert.equal(await p.locator('details .row .badge').count(), 0);
    const open = async () => { await p.goto('about:blank'); await p.goto(`${w.url}#/coffee/new`); await p.locator('[name=name]').waitFor(); }, save = () => p.getByRole('button', { name: 'שמירה' }).click(), sheet = p.locator('dialog.sheet');
    await open(); await p.locator('[name=name]').fill("אתיופיה  גוג'י"); await p.locator('[name=origin]').fill('אתיופיה'); await p.locator('[name=roastDate]').fill(daysAgo(3)); await save(); await p.getByText('הקפה הזה כבר שמור').waitFor(); await w.shot('08-same-coffee');
    await p.keyboard.press('Escape'); await sheet.waitFor({ state: 'detached' }); assert.equal(await p.locator('[name=origin]').inputValue(), 'אתיופיה'); await save(); await p.getByRole('button', { name: 'שקית חדשה' }).click(); await p.locator('.advice.locked').waitFor(); assert.match(await p.locator('.bean.on').innerText(), /3 ימים/);
    let all = await coffees(); assert.equal(all.length, 1); assert.deepEqual([all[0].roast, all[0].archived, all[0].origin, all[0].roastDate], ['dark', false, 'אתיופיה', daysAgo(3)]); assert.ok(all[0].locked && all[0].since);
    await open(); await p.locator('[name=name]').fill('אתיופיה גוג׳י'); await save(); await p.getByRole('button', { name: 'קפה אחר' }).click(); await p.getByText('מתכון התחלתי').waitFor(); assert.equal((await coffees()).length, 2);
    // From a photo of the bag, through Claude. First with the clipboard, keeping what was typed.
    const answer = (name) => `הנה:\n\`\`\`\nname: ${name}\nroaster: Nahat\norigin: Kenya\nprocess: Washed\nroast:\nroast date: ${daysAgo(5)}\nnotes: <b>berries</b>\n\`\`\``;
    await w.ctx.grantPermissions(['clipboard-read', 'clipboard-write']); await open(); await w.shot('09-new-coffee'); await p.locator('[name=roaster]').fill('בית קטן'); await act(p, 'bag').click(); await sheet.waitFor(); await w.shot('10-bag-sheet'); await p.getByRole('button', { name: 'העתקת הבקשה' }).click(); await p.getByText('הבקשה הועתקה').waitFor();
    const asked = await p.evaluate(() => navigator.clipboard.readText()); assert.ok(asked.includes('roast date:') && !/בית קטן|גוג/.test(asked)); await p.getByRole('button', { name: 'הדבקת התשובה' }).click(); await p.getByText('לא זוהו פרטים').waitFor(); await w.shot('11-bag-unrecognised');
    // iOS may close the app while the user is in Claude: the form is still there.
    await p.goto('about:blank'); await p.goto(`${w.url}#/`); await p.locator('.bean.add').click(); await p.locator('[name=name]').waitFor(); assert.equal(await p.locator('[name=roaster]').inputValue(), 'בית קטן');
    await p.evaluate((t) => navigator.clipboard.writeText(t), answer('Nyeri AA')); await act(p, 'bag').click(); await p.getByRole('button', { name: 'הדבקת התשובה' }).click(); await sheet.waitFor({ state: 'detached' });
    const field = (n) => p.locator(`[name=${n}]`).inputValue(); assert.deepEqual([await field('name'), await field('roaster'), await field('process'), await field('roastDate'), await field('notes')], ['Nyeri AA', 'בית קטן', 'שטוף', daysAgo(5), '<b>berries</b>']);
    assert.match(await p.locator('#bag-result').innerText(), /לבדוק את הפרטים.*לא נמצאה דרגת קלייה/); assert.equal((await coffees()).length, 2, 'nothing is saved yet'); await p.evaluate(() => scrollTo(0, 0)); await w.shot('12-bag-filled'); await noOverflow(p, 'bag'); await save(); await p.locator('.bean.on', { hasText: 'Nyeri AA' }).waitFor();
    // Reading the clipboard refused: paste by hand. The name is a known coffee, so saving asks about a new bag. An abandoned form is forgotten.
    await p.evaluate(() => { navigator.clipboard.readText = () => Promise.reject(new DOMException('no', 'NotAllowedError')); }); await p.locator('.bean.add').click(); await p.locator('[name=name]').waitFor(); assert.equal(await field('roaster'), '');
    await act(p, 'bag').click(); await p.getByRole('button', { name: 'הדבקת התשובה' }).click(); await sheet.locator('textarea').fill(answer('nyeri  aa').replace('roast:', 'roast: dark')); await w.shot('13-bag-by-hand'); await p.getByRole('button', { name: 'הדבקת התשובה' }).click(); await sheet.waitFor({ state: 'detached' });
    assert.ok(await p.locator('[name=roast][value=dark]').isChecked()); assert.doesNotMatch(await p.locator('#bag-result').innerText(), /דרגת קלייה/); await p.locator('[name=roaster]').fill(''); await save(); await p.getByRole('button', { name: 'שקית חדשה' }).click(); await p.getByText('שקית חדשה נשמרה').waitFor(); all = await coffees(); assert.equal(all.length, 3); assert.equal(all.find((c) => c.name === 'Nyeri AA').roast, 'light');
    return w;
  },
  async small() { // smallest supported iPhone, dark mode, every grinder in the list
    const w = await world('small'), p = await w.open({ viewport: { width: 375, height: 667 }, colorScheme: 'dark' }); await setup(p, w.url, { grinder: 'fellow-ode-2', roast: 'dark', days: 50 }); await w.shot('1-brew-dark'); await noOverflow(p, 'brew');
    await act(p, 'skip-timer').click(); await w.shot('2-taste-dark'); await noOverflow(p, 'taste'); await rate(p, { bitterness: 7, dryness: 5, score: 4 }); await noOverflow(p, 'result'); await w.shot('3-result-dark');
    const ids = await p.goto(`${w.url}#/settings`).then(() => p.locator('[data-change=grinder] option:not([disabled])').evaluateAll((o) => o.map((x) => x.value).filter((v) => v !== '__new')));
    for (const id of ids) { await p.goto(`${w.url}#/settings`); await p.locator('[data-change=grinder]').selectOption(id); await p.locator(`.ginfo a[href="#/grinder/${id}"]`).waitFor(); await noOverflow(p, `settings ${id}`); await p.goto(`${w.url}#/`); await p.locator('.dial').waitFor(); assert.ok(!/NaN|undefined/.test(await p.locator('main').innerText()), id); await noOverflow(p, id); }
    return w;
  },
};

const results = await Promise.all(Object.entries(scenarios).map(async ([name, fn]) => {
  const t = Date.now();
  try { const w = await fn(); const errs = w.errors.filter((e) => !/ERR_CONNECTION_REFUSED|Failed to update a ServiceWorker/.test(e)); await w.end(); assert.deepEqual(errs, []); console.log(`ok   ${name} (${Date.now() - t} ms)`); return true; } catch (e) { console.log(`FAIL ${name}: ${e.stack}`); return false; }
}));
process.exit(results.every(Boolean) ? 0 : 1);
