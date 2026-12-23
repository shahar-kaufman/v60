import * as store from './store.js';
import { html, ltr, text, $, toast, sheet, shield, slider, bindSliders, stepper, diamond, ICON } from './ui.js';
import * as device from './device.js';
import { GRINDERS, KIND_LABEL, resolveGrinder, formatGrind, parseGrind, snapGrind, unitWord, grindStep, grindBounds, grindEntryLimits, validateGrinder } from './core/grinders.js';
import { FILTERS, FLOW, resolveFilter } from './core/filters.js';
import { DEFAULT_THRESHOLDS, ageInDays, freshness, validThresholds, correctedAges } from './core/freshness.js';
import { ROASTS, LIMITS, SPLIT_LABEL, firstRecipe, calibration, strengthHabit, usualDose, doseDiffers, schedule, targetTime, shiftTarget, timeLimits, measuredTime, waterOf, changedVars, mmss } from './core/recipe.js';
import { ATTRS, DEAD_ZONE, suggest, diagnoseBrew, isRated, effectiveTaste, updateLock, unlockIfDeleted, isPerfect, startExploring, stopExploring, lockByHand, newBag, nextBag, onGoal, setGoal } from './core/engine.js';
import * as say from './core/explain.js';
import { GOAL_AXES, targetShape, cupShape, isNatural, openWish, wishFor } from './core/profile.js';
import { buildSummary } from './core/summary.js';
import { makeBackup, parseBackup } from './core/backup.js';
import { BAG_PROMPT, parseBag, sameCoffee, bagDetails, isNextBag } from './core/bag.js';

const DEFAULTS = { grinderId: null, filterId: 'hario-tabbed', dose: 15, coffeeId: null, thresholds: { ...DEFAULT_THRESHOLDS }, customGrinders: [], grinderOverrides: {}, customFilters: [], filterFlow: {}, lastBackup: null };
const S = { coffees: [], brews: [], settings: { ...DEFAULTS }, active: null, drafts: {}, update: null };
let draft = null;      // state of the screen being edited
let ticker = null;     // timer interval
let updating = false;  // the user tapped "update"

const app = $('#app');
const uid = () => crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
const go = (h) => { if (location.hash === h) route(); else location.hash = h; };
/** For leaving a screen that is finished or gone: "back" must not return to it. */
const leaveTo = (h) => { if (location.hash === h) route(); else location.replace(h); };
const screenName = () => location.hash.split('/')[1] || '';
const coffeeById = (id) => S.coffees.find((c) => c.id === id);
const brewById = (id) => S.brews.find((b) => b.id === id);
const brewsOf = (id) => S.brews.filter((b) => b.coffeeId === id).sort((a, b) => b.createdAt - a.createdAt);
const grinderOf = (id) => resolveGrinder(S.settings, id);
const filterOf = (id) => resolveFilter(S.settings, id);
const fresh = (c) => freshness(ageInDays(c.roastDate), S.settings.thresholds);
const dateText = (t) => new Date(t).toLocaleDateString('he-IL', { day: 'numeric', month: 'short' });
const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const num1 = (n) => String(Math.round(n * 10) / 10);

let writes = 0; // lets sync() notice that something was written while it was reading
const failure = (msg) => (e) => { console.error(e); toast(msg); throw e; };
/** What to store: a new record whole, an existing one only where it changed. */
function changesOf(list, item) {
  const old = list.find((x) => x.id === item.id);
  return { id: item.id, isNew: !old, patch: old ? Object.fromEntries(Object.entries(item).filter(([k, v]) => v !== old[k])) : item };
}
function putLocal(list, items, saved) {
  for (const { id } of items) {
    const i = list.findIndex((x) => x.id === id), now = saved.find((x) => x.id === id);
    if (now) list.splice(i < 0 ? list.length : i, 1, now); else if (i >= 0) list.splice(i, 1); // deleted in another window
  }
}
async function persist({ coffees = [], brews = [], settings, drafts, kv = {} }) {
  writes += 1;
  const saved = await store.save({ coffees: coffees.map((c) => changesOf(S.coffees, c)), brews: brews.map((b) => changesOf(S.brews, b)), settings, drafts, kv })
    .catch(failure('השמירה נכשלה. כדאי לסגור ולפתוח את האפליקציה ולנסות שוב.'));
  putLocal(S.coffees, coffees, saved.coffees);
  putLocal(S.brews, brews, saved.brews);
  for (const [k, d] of Object.entries(drafts || {})) if (!d) delete S.drafts[k];
  if ('active' in kv) S.active = kv.active;
}
// Updated in memory first, so quick taps build on each other.
function saveSettings(patch) { S.settings = { ...S.settings, ...patch }; return persist({ settings: patch }); }

async function load() {
  let at, d;
  do { at = writes; d = await store.loadAll(); } while (at !== writes);
  // The first version kept only one unfinished rating, under "taste".
  if (d.taste?.key) { d.drafts = { [d.taste.key]: d.taste, ...d.drafts }; store.save({ kv: { taste: null }, drafts: d.drafts }).catch(() => {}); }
  Object.assign(S, { coffees: d.coffees, brews: d.brews, settings: { ...DEFAULTS, ...d.settings }, active: d.active || null, drafts: { ...d.drafts, ...(unsaved && { [unsaved.key]: unsaved }) } });
}
/** Another window wrote something, or the app came back to the front. Never redraws a form, a rating, an open sheet, or Settings, where a file may be on its way from the picker. */
async function sync() {
  const active = S.active?.brew.id;
  await load().catch((e) => console.error(e));
  const name = screenName(), typing = app.querySelector('input:focus, textarea:focus, select:focus');
  if ($('dialog[open]') || typing) return;
  if (name === 'timer' ? S.active?.brew.id !== active : ['', 'history', 'brew'].includes(name)) refresh();
}

/** An unfinished first rating survives leaving the screen or closing the app. An abandoned correction does not. */
const isFirstRating = (b, cool) => !!b && !(cool ? b.tasting?.cool : b.tasting);
let tasteTimer = null, unsaved = null;
function writeDraft() {
  clearTimeout(tasteTimer);
  const d = unsaved; unsaved = null;
  if (d) store.save({ drafts: { [d.key]: d } }).catch(() => {});
}
function keepTaste() {
  if (draft?.screen !== 'taste' || !isFirstRating(brewById(draft.id), draft.cool)) return;
  if (unsaved && unsaved !== draft) writeDraft();
  S.drafts[draft.key] = unsaved = draft;
  clearTimeout(tasteTimer);
  tasteTimer = setTimeout(writeDraft, 300);
}

// ---------- suggestion for one coffee ----------
function suggestionFor(coffee, dose = S.settings.dose) {
  const grinder = grinderOf(S.settings.grinderId);
  if (!coffee || !grinder) return null;
  const filter = filterOf(S.settings.filterId), age = ageInDays(coffee.roastDate);
  const first = firstRecipe({ coffee, grinder, dose, freshnessKey: fresh(coffee).key, learned: calibration({ coffee, coffees: S.coffees, brews: S.brews, grinder }), strength: strengthHabit({ coffee, coffees: S.coffees }) });
  return suggest({ coffee, brews: brewsOf(coffee.id), grinder, filter, dose, ageDays: age, thresholds: S.settings.thresholds, first, grinders: grinderOf });
}
/** Target window; "my recipe" keeps the time that produced the good cup. */
function targetOf(coffee, core, mode) {
  const filter = filterOf(S.settings.filterId), general = targetTime(core, coffee.roast, filter), L = coffee.locked;
  if (mode !== 'locked' || !L?.target || L.grinderId !== S.settings.grinderId || changedVars(L.core, core, grinderOf(L.grinderId) || grinderOf(S.settings.grinderId)).length) return general;
  // Recipes saved before the pour rhythm was kept with them take it from the brew itself.
  const brewed = brewById(L.brewId)?.target, base = L.target.base || brewed?.base || brewed;
  return shiftTarget(base ? { ...L.target, base } : L.target, general.min - targetTime(L.core, coffee.roast, filterOf(L.filterId)).min);
}

// ---------- shared pieces ----------
const header = (title, { back, gear, edit } = {}) => html`<header class="top">
  ${back ? html`<a class="icon" href="${back}" aria-label="חזרה">${ICON.back}</a>` : html`<span class="icon"></span>`}
  <h1 dir="auto">${title}</h1>
  ${gear ? html`<a class="icon" href="#/settings" aria-label="הגדרות">${ICON.gear}</a>` : edit ? html`<a class="icon" href="${edit}" aria-label="עריכה">${ICON.edit}</a>` : html`<span class="icon"></span>`}
</header>`;
const tabs = (on) => html`<nav class="tabs"><a href="#/" class="${on === 'brew' ? 'on' : ''}">${ICON.cup}<span>חליטה</span></a><a href="#/history" class="${on === 'history' ? 'on' : ''}">${ICON.list}<span>היסטוריה</span></a></nav>`;
const badge = (f) => html`<span class="badge ${f.key}">${f.days != null && f.days >= 0 ? html`${say.daysText(f.days)} · ` : ''}${f.label}</span>`;
// Each part on its own, so an English roaster does not turn the order around.
const coffeeSub = (c) => { const parts = [c.roaster, c.origin, c.process].filter(Boolean); return parts.length ? parts.map((x, i) => html`${i ? ' · ' : ''}<bdi>${x}</bdi>`) : ROASTS[c.roast].label; };

function ruler(g, value) {
  const { lo, hi } = grindBounds(g), p = (v) => Math.min(100, Math.max(0, ((v - lo) / (hi - lo)) * 100));
  return html`<div class="ruler" aria-hidden="true"><i class="range" style="inset-inline-start:${p(g.min)}%;width:${p(g.max) - p(g.min)}%"></i><i class="mark" style="inset-inline-start:${p(value)}%"></i></div><div class="ruler-ends" aria-hidden="true"><span>דק</span><span>טווח V60</span><span>גס</span></div>`;
}

function recipeView(core, target, g) {
  const s = schedule(core, target);
  return html`<div class="dial"><small>טחינה</small><strong>${ltr(formatGrind(g, core.grind))}</strong><small>${unitWord(g)} · ${g.name}</small>${ruler(g, core.grind)}</div>
  <dl class="facts"><div><dt>טמפרטורה</dt><dd>${ltr(`${core.temp}°C`)}</dd></div><div><dt>מים</dt><dd>${s.water} ג׳ <small>${ltr(`1:${num1(core.ratio)}`)}</small></dd></div><div><dt>זמן יעד</dt><dd>${ltr(`${mmss(target.min)}–${mmss(target.max)}`)}</dd></div></dl>
  <ol class="pours">${s.steps.map((x) => html`<li><time>${ltr(mmss(x.at))}</time><span>${x.type === 'bloom' ? 'בלום' : `מזיגה ${x.n}`}</span><span class="add" dir="ltr">+${x.add}</span><b>עד ${x.to} ג׳</b></li>`)}</ol>`;
}

// Editing a core recipe, used before brewing and when correcting what was really done.
const FIELDS = {
  dose: { label: 'קפה', show: (c) => `${num1(c.dose)} ג׳`, step: 0.5, lim: LIMITS.dose },
  temp: { label: 'טמפרטורה', show: (c) => `${c.temp}°C`, step: 1, lim: [70, 100] },
  ratio: { label: 'יחס', show: (c) => `1:${num1(c.ratio)}`, step: 0.5, lim: [10, 20] },
  bloomTime: { label: 'זמן בלום', show: (c) => `${c.bloomTime} שנ׳`, step: 5, lim: [15, 90] },
  pours: { label: 'מזיגות אחרי הבלום', show: (c) => String(c.pours), step: 1, lim: LIMITS.pours },
  split: { label: 'חלוקה', show: (c) => SPLIT_LABEL[c.split], step: 1, lim: LIMITS.split },
};
const grindStepper = (g, core, label, hint) => stepper({ name: 'grind', label, value: formatGrind(g, core.grind), hint, typed: true });
const coreEditor = (core, skip = []) => html`${Object.entries(FIELDS).filter(([k]) => !skip.includes(k)).map(([k, f]) => (k === 'split'
  ? html`<label class="field"><span>חלוקת המזיגות</span><select data-change="split">${Object.entries(SPLIT_LABEL).sort((a, b) => a[0] - b[0]).map(([v, l]) => html`<option value="${v}" ${+v === core.split ? html`selected` : ''}>${l}</option>`)}</select></label>`
  : stepper({ name: k, label: f.label, value: f.show(core), hint: k === 'ratio' ? `${waterOf(core)} ג׳ מים` : null })))}`;
function stepCore(core, g, name, dir) {
  if (name === 'grind') { const { lo, hi } = grindEntryLimits(g); core.grind = Math.min(hi, Math.max(lo, snapGrind(g, core.grind + dir * g.unit))); return; }
  const f = FIELDS[name];
  core[name] = Math.round(Math.min(f.lim[1], Math.max(f.lim[0], core[name] + dir * f.step)) * 10) / 10;
}
/** The real finish time, typed as 3:15 (or 315). Empty means it was not measured. */
function typeTime(b) {
  const v = prompt('זמן בפועל (דקות:שניות). שדה ריק: לא נמדד', draft.time == null ? '' : mmss(draft.time));
  if (v == null) return;
  const { lo, hi } = timeLimits(draft.core, b.target), m = /^(\d{1,2})[:.,]?([0-5]\d)$/.exec(v.trim()), t = m && m[1] * 60 + +m[2];
  if (v.trim() && !(t >= lo && t <= hi)) { toast(`צריך להקליד זמן בין ${mmss(lo)} ל־${mmss(hi)}, למשל 3:15`); return; }
  draft.time = v.trim() ? t : null; keepTaste(); refresh();
}
/** From "not measured", + starts at the target; going below any possible time is "not measured" again. */
function stepTime(b, dir) {
  const { lo, hi } = timeLimits(draft.core, b.target);
  if (draft.time == null) return dir > 0 ? b.target.min : null;
  const t = draft.time + dir * 5;
  return t < lo ? null : Math.min(hi, t);
}
const setDose = (d) => saveSettings({ dose: Math.min(LIMITS.dose[1], Math.max(LIMITS.dose[0], Math.round(d * 10) / 10)) });
async function typeDose() {
  const v = prompt('כמות קפה (גרם)', num1(S.settings.dose));
  if (v == null) return;
  const n = /^\d+([.,]\d+)?$/.test(v.trim()) ? Number(v.trim().replace(',', '.')) : NaN, [lo, hi] = LIMITS.dose;
  if (!(n >= lo && n <= hi)) { toast(`צריך להקליד מספר בין ${lo} ל־${hi}`); return; }
  await setDose(n); refresh();
}
async function typeGrind(g, current) {
  const v = prompt(`מספר הטחינה (${unitWord(g)})`, formatGrind(g, current));
  if (v == null) return null;
  const n = parseGrind(g, v);
  if (n == null || n <= 0) { toast(g.notation === 'thirds' ? 'אפשר להקליד למשל 5, ‏5.1 או 5.2' : `צריך להקליד מספר שמתאים למטחנה, עד ${formatGrind(g, grindEntryLimits(g).hi)}`); return null; }
  return n;
}

function adviceView(s, g) {
  if (!s) return '';
  const warn = s.warnings.map((w) => html`<p class="note warn">${text(say.warningText(w))}</p>`);
  const t = say.testText(s.test, g);
  const testBlock = t && html`<div class="test ${t.tone}"><b>${t.title}</b><p>${text(t.text)}</p></div>`;
  const back = s.returnTo && html`<p class="note back">${text(say.returnText(s.returnTo, g))}</p>`;
  // Offered only when it changes something: with a real flaw the same suggestion would stay.
  const c0 = S.draftCoffee, canStop = c0?.exploring && (c0.locked || suggestionFor({ ...c0, exploring: false })?.mode === 'hold');
  const explore = c0?.archived ? '' : html`<button class="btn quiet" data-act="explore">הצעה לשינוי בכל זאת</button>`;
  const stopExploring = canStop ? html`<button class="btn quiet" data-act="unexplore">${S.draftCoffee.locked ? 'חזרה למתכון שלי' : 'הפסקת ההצעות'}</button>` : '';
  const conf = (n) => html`<div class="conf" role="img" aria-label="ביטחון ${say.CONFIDENCE[n]}"><span>ביטחון ${say.CONFIDENCE[n]}</span>${[1, 2, 3].map((i) => html`<i class="${i <= n ? 'on' : ''}"></i>`)}</div>`;
  if (s.decline) return html`<section class="advice"><h2>המתכון שלי</h2><p>שתי הכוסות האחרונות קיבלו ${num1(s.decline.scores[0])} ו־${num1(s.decline.scores[1])}, לעומת ${num1(s.decline.saved)} כשהמתכון נשמר.</p>${warn}${c0?.archived ? '' : html`<button class="btn quiet" data-act="explore" data-since="${s.decline.since}">הצעה לשינוי</button>`}</section>`;
  if (s.mode === 'locked') return html`<section class="advice locked"><h2>המתכון שלי</h2><p>${c0?.locked?.score != null ? `נשמר מחליטה עם הציון ${num1(c0.locked.score)}. ` : ''}אין הצעות לשינוי.</p>${warn}${explore}</section>`;
  if (s.mode === 'first') return html`<section class="advice"><h2>מתכון התחלתי</h2><p>לפי דרגת הקלייה, גיל הפולים והפילטר. אחרי הדירוג הראשון ההצעות יהיו לפי הטעם שלך.</p>${s.notes.map((n) => html`<p class="note">${say.NOTE_TEXT[n]}</p>`)}</section>`;
  if (s.mode === 'rebase') return html`<section class="advice"><h2>אותו מתכון, ציוד או כמות חדשים</h2><p>קודם חולטים את המתכון הטוב ביותר בלי שינוי נוסף, כדי לראות מה השתנה.</p>${warn}</section>`;
  if (s.mode === 'repeat') return html`<section class="advice">${testBlock}<h2>לחזור על אותו מתכון</h2><p>${say.REPEAT_TEXT[s.repeatReason]}</p>${warn}${stopExploring}</section>`;
  if (s.mode === 'hold') return html`<section class="advice">${testBlock}<h2>אין מה לשנות</h2><p>${say.detectedText(s.diagnosis).text} כדאי להמשיך עם המתכון הזה.</p>${back}${warn}${explore}</section>`;
  if (s.mode === 'exhausted') return html`<section class="advice">${testBlock}<h2>המתכון הטוב ביותר עד עכשיו</h2><p>כל השינויים שמתאימים לאבחון כבר נוסו. כדאי לבדוק מה שלא במתכון: מים אחרים, ניקוי המטחנה, שטיפת הנייר ויישור הקפה לפני המזיגה. אם זה לא עוזר, אפשר להעתיק סיכום ולהתייעץ עם Claude.</p>${back}${warn}${stopExploring}</section>`;
  const c = s.change, wish = say.moreLess(Object.fromEntries((s.toGoal || []).map((x) => [x.axis, x.dir]))).join(', ');
  const d = wish ? { title: `לקראת היעד: ${wish}`, text: 'הכוס הייתה טובה, ואחריה היעד השתנה. גודל הצעד הוא הערכה.', evidence: [] } : say.detectedText(s.diagnosis);
  return html`<section class="advice">${testBlock}${back}
    <h2>${s.returnTo && !wish ? `מה היה במתכון ההוא: ${d.title}` : d.title}</h2><p>${d.text}</p>
    ${d.evidence.length ? html`<p class="evidence">${d.evidence.map((e) => html`<span>${e}</span>`)}</p>` : ''}
    <div class="change"><small>מה משתנה</small><b>${say.changeTitle(c)}</b><p>${c.variable === 'split' ? `לפני כן: ${SPLIT_LABEL[c.from]}. ` : html`${ltr(say.formatValue(c.variable, c.from, g))} ← <strong>${ltr(say.formatValue(c.variable, c.to, g))}</strong>. `}${say.effectText(c)}</p></div>
    <p><b>למה דווקא זה?</b> ${say.whyText(wish && s.why === 'ratioDirect' ? 'ratioForGoal' : s.why)}</p>
    ${conf(s.confidence)}${warn}
    ${stopExploring}
  </section>`;
}

// ---------- screens ----------
function brewScreen() {
  const list = S.coffees.filter((c) => !c.archived).sort((a, b) => (brewsOf(b.id)[0]?.createdAt ?? b.createdAt) - (brewsOf(a.id)[0]?.createdAt ?? a.createdAt));
  const g = grinderOf(S.settings.grinderId);
  const coffee = list.find((c) => c.id === S.settings.coffeeId) || list[0];
  S.draftCoffee = coffee;
  const pending = S.brews.filter((b) => !isRated(b) && !b.skipped && Date.now() - b.createdAt < 864e5).sort((a, b) => b.createdAt - a.createdAt)[0];
  const cooling = !pending && S.brews.filter((b) => isRated(b) && !b.tasting.cool && Date.now() - b.createdAt < 5400e3).sort((a, b) => b.createdAt - a.createdAt)[0];
  const since = S.brews.filter((b) => b.createdAt > (S.settings.lastBackup || 0)).length;
  const s = coffee && g ? suggestionFor(coffee) : null, dose = S.settings.dose;
  const below = s && ['first', 'locked', 'hold'].includes(s.mode) && !s.decline; // nothing to change: the recipe comes first
  const most = usualDose(S.brews), usual = most != null && doseDiffers(most, dose) ? most : null;
  if (s) {
    // Rebuilt whenever the advice changes (a new day, a corrected brew); hand edits survive a dose change.
    const key = [coffee.id, coffee.exploring, JSON.stringify(coffee.goal), g.id, S.settings.filterId, S.brews.length].join('|');
    if (draft?.screen !== 'brew' || draft.key !== key || !draft.touched) draft = { screen: 'brew', key, core: { ...s.core }, touched: false, editing: draft?.key === key && draft.editing };
    draft.core.dose = S.settings.dose;
  }
  const edited = s && changedVars(s.core, draft.core, g).length > 0;
  const target = s && targetOf(coffee, draft.core, edited ? 'edited' : s.mode);
  return html`${header('Coffee Time', { gear: true })}<main>
    ${pending && html`<a class="banner" href="#/taste/${pending.id}"><b>החליטה האחרונה מחכה לדירוג</b><span dir="auto">${coffeeById(pending.coffeeId)?.name}</span></a>`}
    ${cooling && html`<a class="banner soft" href="#/cool/${cooling.id}"><b>הקפה התקרר? אפשר לדרג שוב</b><span dir="auto">${coffeeById(cooling.coffeeId)?.name}</span></a>`}
    ${S.update && html`<button class="banner soft" data-act="update"><b>יש גרסה חדשה</b><span>לגעת כדי לעדכן. הנתונים נשמרים.</span></button>`}
    ${since >= 8 && html`<button class="banner soft" data-act="export"><b>${since} חליטות עדיין לא מגובות</b><span>לגעת כדי לשמור קובץ, עדיף ב־iCloud Drive</span></button>`}
    ${!g && html`<section class="empty"><h2>איזו מטחנה יש לך?</h2><p>הבחירה קובעת את מספר הטחינה ואת גודל השינויים.</p><a class="btn" href="#/settings">בחירת מטחנה</a></section>`}
    ${!coffee && html`<section class="empty"><h2>איזה קפה חולטים?</h2><p>אחרי הוספת קפה יופיע כאן מתכון מלא.</p><a class="btn ${g ? '' : 'quiet'}" href="#/coffee/new">הוספת קפה</a></section>`}
    ${list.length ? html`<div class="picker" role="radiogroup" aria-label="בחירת קפה">${list.map((c) => html`<div class="slot"><button role="radio" aria-checked="${String(c === coffee)}" class="bean ${c === coffee ? 'on' : ''}" data-act="pick" data-id="${c.id}"><b dir="auto">${c.name}</b><small><bdi>${c.roaster || c.origin || ROASTS[c.roast].label}</bdi></small>${badge(fresh(c))}</button><a class="icon" href="#/coffee/${c.id}" aria-label="הפרטים של ${c.name}">${ICON.details}</a></div>`)}<a class="bean add" href="#/coffee/new">+ קפה חדש</a></div>` : ''}
    ${s && html`${stepper({ name: 'dose', label: 'כמות קפה', value: `${num1(dose)} ג׳`, typed: true, hint: usual != null ? `בדרך כלל ${num1(usual)} ג׳` : dose > 30 ? 'הרבה למשפך בגודל 02' : dose < 12 ? 'מעט למשפך בגודל 02' : null })}
      ${usual != null && html`<button class="link" data-act="usual-dose" data-dose="${usual}">חזרה ל־${num1(usual)} ג׳</button>`}
      ${below ? '' : adviceView(s, g)}
      <section class="card">${recipeView(draft.core, target, g)}
        ${edited && html`<p class="note warn">המתכון שונה ידנית. אם משתנה יותר מדבר אחד, יהיה קשה לדעת מה השפיע.</p>`}
        ${draft.editing ? html`<div class="edit">${grindStepper(g, draft.core, 'טחינה')}${coreEditor(draft.core, ['dose'])}<button class="btn quiet" data-act="reset-core">חזרה להמלצה</button></div>` : html`<button class="btn quiet" data-act="edit-core">שינוי ידני</button>`}
      </section>
      ${below ? adviceView(s, g) : ''}
      <button class="link" data-act="skip-timer">כבר חלטתי, לדירוג בלי טיימר</button>`}
  </main>${s && html`<div class="cta"><button class="btn big" data-act="start">התחלת חליטה</button></div>`}${tabs('brew')}`;
}

function newBrew() {
  const coffee = S.draftCoffee, s = suggestionFor(coffee), g = grinderOf(S.settings.grinderId);
  const edited = changedVars(s.core, draft.core, g).length > 0;
  return { id: uid(), coffeeId: coffee.id, createdAt: Date.now(), grinderId: g.id, filterId: S.settings.filterId, ageDays: ageInDays(coffee.roastDate), planned: s.core, actual: { ...draft.core, dose: S.settings.dose }, target: targetOf(coffee, draft.core, edited ? 'edited' : s.mode), actualTime: null, baseBrewId: s.baseBrewId, mode: s.mode, tasting: null };
}

// ----- timer -----
function timerScreen() {
  const b = S.active?.brew;
  if (!b) { leaveTo('#/'); return html``; }
  const s = schedule(b.actual, b.target);
  return html`<div class="timer" id="timer"><div class="timer-top"><button class="btn quiet" data-act="cancel-brew">ביטול</button><span id="awake" role="status"></span></div><button class="btn quiet" id="sound" data-act="sound" hidden>הפעלת הצלילים</button>
    <div class="clock" id="clock" dir="ltr">0:00</div>
    <div class="now" id="now" aria-live="polite"></div>
    <div class="bar" aria-hidden="true"><i id="fill"></i>${s.steps.slice(1).map((x) => html`<u style="inset-inline-start:${(x.at / b.target.max) * 100}%"></u>`)}<em style="inset-inline-start:${(b.target.min / b.target.max) * 100}%"></em></div>
    <ol class="tsteps">${s.steps.map((x, i) => html`<li data-step="${i}"><time>${ltr(mmss(x.at))}</time><span>${x.type === 'bloom' ? 'בלום' : `מזיגה ${x.n}`}</span><b>עד ${x.to} ג׳</b></li>`)}<li data-step="${s.steps.length}"><time>${ltr(mmss(b.target.min))}</time><span>סוף משוער</span><b>${ltr(`${mmss(b.target.min)}–${mmss(b.target.max)}`)}</b></li></ol>
    <div class="cta"><button class="btn big" id="stop" data-act="stop">המים ירדו, סיום</button></div></div>`;
}
function startTicker() {
  const b = S.active?.brew;
  if (!b) return;
  const { steps } = schedule(b.actual, b.target);
  const cues = [];
  steps.forEach((x, i) => { if (i) for (const k of [3, 2, 1]) cues.push([x.at - k, 'tick']); cues.push([x.at, 'go']); });
  cues.push([b.target.min, 'end']);
  const elapsed = () => (Date.now() - S.active.startedAt) / 1000;
  // The phone's clock was set back: move the start by the same amount, so the brew goes on counting.
  const restart = (startedAt) => { S.active = { ...S.active, startedAt }; writes += 1; store.save({ kv: { active: S.active } }).catch(() => {}); };
  if (elapsed() < -4) restart(Date.now());
  let offset = Date.now() - performance.now();
  let last = elapsed() - 0.01, count = null;
  device.keepAwake((ok) => { const el = $('#awake'); if (el) el.textContent = ok ? 'המסך יישאר דלוק' : 'המסך עלול לכבות. כדאי לגעת בו מדי פעם'; });
  const tick = () => {
    if (!$('#timer') || !S.active) return stopTicker();
    const jump = Date.now() - performance.now() - offset;
    if (jump < -2000) restart(S.active.startedAt + jump);
    offset += jump;
    const t = elapsed();
    $('#sound').hidden = device.audioReady();
    // After a long pause (app in the background) skip the cues that were missed.
    const due = cues.filter(([at]) => at > last && at <= t && t - at < 1.5);
    if (due.length) { const kind = due[due.length - 1][1]; device.beep(kind); if (kind !== 'tick') { const el = $('#timer'); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); } }
    if (t < 0 && Math.ceil(-t) !== count) { count = Math.ceil(-t); device.beep('tick'); }
    last = t;
    let i = -1;
    steps.forEach((x, n) => { if (t >= x.at) i = n; });
    const cur = steps[i], next = steps[i + 1];
    $('#clock').textContent = t < 0 ? String(Math.ceil(-t)) : mmss(Math.min(5999, Math.floor(t)));
    const draining = !next && cur && t > cur.at + 25;
    const wait = next && next.at - t <= 10 ? `עוד ${Math.ceil(next.at - t)} שנ׳: עד ${next.to} ג׳` : next ? `הבאה ב־${mmss(next.at)}, עד ${next.to} ג׳` : t > b.target.max ? 'עבר זמן היעד' : `יעד לסיום: ${mmss(b.target.min)}–${mmss(b.target.max)}`;
    const nowHtml = t < 0 ? html`<b>מתכוננים</b><span>בלום: ${steps[0].to} ג׳</span>`
      : html`<b>${draining ? 'מחכים שהמים ירדו' : `${cur.type === 'bloom' ? 'בלום' : 'מזיגה'} עד ${cur.to} ג׳`}</b><span class="${next && next.at - t <= 10 ? 'soon' : ''}">${text(wait)}</span>`;
    if ($('#now').innerHTML !== String(nowHtml)) $('#now').innerHTML = nowHtml;
    $('#fill').style.width = `${Math.min(100, Math.max(0, (t / b.target.max) * 100))}%`;
    document.querySelectorAll('.tsteps li').forEach((li, n) => { li.className = n === i ? 'on' : n < i ? 'done' : ''; });
    $('#stop').disabled = t < 15;
  };
  tick();
  ticker = setInterval(tick, 100);
}
function stopTicker() { clearInterval(ticker); ticker = null; device.letSleep(); device.releaseAudio(); }

// ----- tasting -----
const LEVEL = (v) => { const a = Math.abs(v); return a <= DEAD_ZONE ? 'בדיוק נכון' : `${a <= 4 ? 'קצת ' : a >= 8 ? 'הרבה ' : ''}${v > 0 ? 'יותר מדי' : 'פחות מדי'}`; };
const SCORE = (v) => (v == null ? 'לגעת כדי לבחור' : `${v} מתוך 10`);
const tasteSliders = (t) => html`${ATTRS.map((k) => slider({ name: k, label: say.ATTR_LABEL[k], value: t[k], min: -10, max: 10, lowText: 'מעט מדי', highText: 'יותר מדי', zone: [-DEAD_ZONE, DEAD_ZONE], describe: LEVEL }))}
  ${slider({ name: 'score', label: 'ציון כללי', value: t.score, min: 1, max: 10, step: 0.5, lowText: '1', highText: '10', describe: SCORE })}`;
// A cup is measured against the goal of the day it was first rated, also when it is corrected later.
const goalOf = (b, c) => (b.tasting ? b.tasting.goal : c?.goal);
const emptyTaste = () => ({ ...Object.fromEntries(ATTRS.map((k) => [k, 0])), score: null });

function tasteScreen(id, cool) {
  const b = brewById(id);
  if (!b) { leaveTo('#/'); return html``; }
  if (cool && !b.tasting) { leaveTo(`#/taste/${id}`); return html``; }
  const key = `${cool ? 'cool' : 'taste'}|${id}`;
  if (lastRoute !== location.hash || draft?.key !== key) draft = isFirstRating(b, cool) ? S.drafts[key] : null;
  if (!draft) {
    const src = cool ? b.tasting?.cool : b.tasting;
    draft = { screen: 'taste', key, id, cool, taste: { ...emptyTaste(), ...(src || {}) }, core: { ...b.actual }, time: measuredTime(b), tags: [...(b.tasting?.tags || [])], notes: b.tasting?.notes || '', more: false };
    delete draft.taste.cool;
  }
  const g = grinderOf(b.grinderId), c = coffeeById(b.coffeeId), first = !cool && !b.tasting;
  // A time that cannot be real is not counted: say so here, with the real one a tap away.
  const odd = cool ? null : b.ignoredTime ?? (measuredTime(b) == null ? b.actualTime : null);
  const timeStepper = stepper({ name: 'time', label: 'זמן בפועל', value: draft.time == null ? 'לא נמדד' : mmss(draft.time), hint: `יעד ${mmss(b.target.min)}–${mmss(b.target.max)}`, typed: true });
  const chip = (k) => html`<button class="chip ${draft.tags.includes(k) ? 'on' : ''}" aria-pressed="${String(draft.tags.includes(k))}" data-act="tag" data-tag="${k}">${say.TAGS[k]}</button>`;
  return html`${header(cool ? 'דירוג אחרי שהתקרר' : 'איך הקפה?', { back: b.tasting ? `#/brew/${id}` : '#/' })}<main class="taste">
    <p class="sub">${c?.name}${cool ? ' · הדירוג ישוקלל עם הקודם' : ''}</p>
    ${goalOf(b, c) && html`<p class="note">היעד בקפה הזה: ${say.goalText(goalOf(b, c))}. ״בדיוק נכון״ הוא ביחס אליו.</p>`}
    ${first && S.brews.filter(isRated).length < 10 && html`<details><summary>מה זה כל מדד?</summary>${ATTRS.map((k) => html`<p><b>${say.ATTR_LABEL[k]}:</b> ${say.ATTR_HELP[k]}</p>`)}</details>`}
    ${!cool && g && html`<div class="used">${grindStepper(g, draft.core, 'הטחינה שהשתמשתי בה', Math.abs((b.planned?.grind ?? draft.core.grind) - draft.core.grind) > 1e-6 ? `ההמלצה הייתה ${formatGrind(g, b.planned.grind)}` : unitWord(g))}</div>`}
    ${odd != null && html`<div class="used"><p class="note warn">${text(`נמדדו ${mmss(odd)}, ${odd > b.target.max ? 'הרבה מעבר ליעד' : 'לפני המזיגה האחרונה'}. הזמן הזה לא נספר. אפשר לגעת במספר ולהקליד את הזמן האמיתי.`)}</p>${timeStepper}</div>`}
    ${tasteSliders(draft.taste)}
    ${first && !b.skipped && html`<button class="link" data-act="skip-rating">משהו השתבש, בלי דירוג</button>`}
    ${!cool && html`<h3>מה מרגישים?</h3><div class="chips">${Object.keys(say.TAGS).filter((k) => !say.DEFECT_TAGS.includes(k)).map(chip)}</div><div class="chips defects">${say.DEFECT_TAGS.map(chip)}</div>
    <details ${draft.more ? html`open` : ''} data-more><summary>עוד דברים שהיו שונים מהמתכון</summary>
      ${odd == null && timeStepper}${coreEditor(draft.core)}</details>
    <label class="field"><span>הערות</span><textarea rows="2" data-input="notes" maxlength="500">${draft.notes}</textarea></label>`}
  </main><div class="cta"><button class="btn big" data-act="save-taste">שמירה</button></div>`;
}

function brewGone() { delete S.drafts[draft?.key]; draft = unsaved = null; leaveTo('#/'); toast('החליטה הזו נמחקה'); } // in another window
async function saveTaste() {
  const b = brewById(draft.id), coffee = coffeeById(b?.coffeeId);
  if (!b || !coffee) { brewGone(); return; }
  if (draft.taste.score == null) { toast('חסר ציון כללי'); $('[data-slider=score]').scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
  const values = Object.fromEntries([...ATTRS, 'score'].map((k) => [k, draft.taste[k]]));
  let next;
  if (draft.cool) next = { ...b, tasting: { ...b.tasting, cool: values } };
  else next = { ...b, skipped: undefined, actual: { ...draft.core }, actualTime: draft.time, ignoredTime: draft.time == null ? b.ignoredTime : undefined, target: targetFix(b, draft.core, coffee), tasting: { ...values, tags: draft.tags, notes: draft.notes.trim(), answers: {}, cool: b.tasting?.cool, ratedAt: b.tasting?.ratedAt ?? Date.now(), goal: goalOf(b, coffee) } };
  const q = isPerfect(next.tasting) ? null : diagnoseBrew(next, coffee.roast).question;
  if (q && !(draft.cool && next.tasting.answers?.[q])) {
    const Q = say.QUESTION_TEXT[q];
    const a = await sheet({ title: Q.q, buttons: [...Object.entries(Q.a).map(([value, label]) => ({ value, label })), { label: 'לא ברור לי', value: 'unsure', style: 'quiet' }] });
    if (!a) return; // closed without answering: stay on the rating
    if (a !== 'unsure') next.tasting.answers = { ...next.tasting.answers, [q]: a };
  }
  clearTimeout(tasteTimer); unsaved = null;
  await persist({ brews: [next], coffees: [updateLock(coffee, next)], drafts: { [draft.key]: null } });
  navigator.storage?.persist?.().catch(() => {});
  draft = null;
  location.replace(`#/brew/${next.id}`);
}
/** The target only moves when dose, bloom or number of pours were corrected. */
function targetFix(b, core, coffee) {
  const f = filterOf(b.filterId), d = targetTime(core, coffee.roast, f).min - targetTime(b.actual, coffee.roast, f).min;
  return shiftTarget(b.target, d);
}

function brewDetail(id) {
  const b = brewById(id);
  if (!b) { leaveTo('#/history'); return html``; }
  const c = coffeeById(b.coffeeId), g = grinderOf(b.grinderId), latest = brewsOf(b.coffeeId).find(isRated)?.id === id;
  S.draftCoffee = c;
  const locked = c.locked?.brewId === id, d = b.tasting && say.detectedText(diagnoseBrew(b, c.roast));
  const bars = (t) => html`<div class="bars">${ATTRS.map((k) => html`<div><span>${say.ATTR_LABEL[k]}</span><i class="axis"><u class="${Math.abs(t[k]) <= DEAD_ZONE ? 'ok' : ''}" style="inset-inline-start:${50 + t[k] * 4.6}%"></u></i><small>${LEVEL(t[k])}</small></div>`)}</div>`;
  const s = latest && suggestionFor(c, b.actual.dose);
  return html`${header(c.name, { back: '#/history' })}<main>
    <p class="sub">${dateText(b.createdAt)}${b.ageDays != null ? ` · ${say.daysText(b.ageDays)} מהקלייה` : ''}</p>
    ${locked && html`<section class="advice locked"><h2>נשמר כמתכון שלי</h2><p>${c.locked.manual ? 'בחרת במתכון הזה.' : 'ציון גבוה וכל המדדים בדיוק נכון.'} בפעם הבאה הוא יופיע כמו שהוא, בלי שינויים.</p></section>`}
    ${b.tasting ? html`<section class="card"><div class="score"><strong>${ltr(num1(b.tasting.score))}</strong><span>${d.title}</span></div>${bars(b.tasting)}
      ${b.tasting.cool && html`<h3>אחרי שהתקרר: ${ltr(num1(b.tasting.cool.score))}</h3>${bars(b.tasting.cool)}`}
      ${b.tasting.tags?.length ? html`<p class="evidence">${b.tasting.tags.map((t) => html`<span>${Object.hasOwn(say.TAGS, t) ? say.TAGS[t] : t}</span>`)}</p>` : ''}${b.tasting.notes && html`<p>${b.tasting.notes}</p>`}
      ${!b.tasting.cool && html`<a class="btn quiet" href="#/cool/${id}">דירוג שני אחרי שהתקרר</a>`}</section>` : html`${b.skipped && html`<p>החליטה הזו לא נספרה.</p>`}<a class="btn big" href="#/taste/${id}">דירוג</a>`}
    ${s && !locked && g && html`<h3 class="next">בחליטה הבאה</h3>${adviceView(s, grinderOf(S.settings.grinderId) || g)}`}
    <section class="card">${g ? recipeView(b.actual, b.target, g) : html`<p>המטחנה של החליטה הזו כבר לא קיימת.</p>`}
      <p class="sub">זמן בפועל: ${measuredTime(b) == null ? 'לא נמדד' : ltr(mmss(b.actualTime))} · ${filterOf(b.filterId).name}</p></section>
    <div class="stack">${b.tasting && html`<a class="btn quiet" href="#/taste/${id}">תיקון הפרטים או הדירוג</a>`}
      ${b.tasting && !locked && html`<button class="btn quiet" data-act="lock" data-id="${id}">שמירה כמתכון שלי</button>`}
      <button class="btn quiet" data-act="copy" data-id="${c.id}">העתקת סיכום ל־Claude</button>
      <button class="btn danger" data-act="del-brew" data-id="${id}">מחיקת החליטה</button></div>
  </main>${tabs('history')}`;
}

function historyScreen(coffeeId) {
  const withBrews = S.coffees.filter((c) => brewsOf(c.id).length).sort((a, b) => brewsOf(b.id)[0].createdAt - brewsOf(a.id)[0].createdAt);
  const list = coffeeId ? withBrews.filter((c) => c.id === coffeeId) : withBrews;
  return html`${header('היסטוריה', { gear: true })}<main>
    ${withBrews.length > 1 ? html`<label class="field"><span>קפה</span><select data-change="history"><option value="">הכול</option>${withBrews.map((c) => html`<option value="${c.id}" ${c.id === coffeeId ? html`selected` : ''}>${c.name}</option>`)}</select></label>` : ''}
    ${!list.length ? html`<section class="empty"><h2>עוד אין חליטות</h2><p>אחרי החליטה הראשונה היא תופיע כאן.</p></section>` : ''}
    ${list.map((c) => html`<section class="group"><h2 dir="auto">${c.name}</h2>${brewsOf(c.id).map((b) => { const g = grinderOf(b.grinderId); return html`<a class="row" href="#/brew/${b.id}"><span class="rscore">${b.tasting ? ltr(num1(effectiveTaste(b.tasting).score)) : '–'}</span><span><b>${b.tasting ? say.detectedText(diagnoseBrew(b, c.roast)).title : b.skipped ? 'לא נספרה' : 'לא דורג'}</b><small>${dateText(b.createdAt)} · טחינה ${g ? ltr(formatGrind(g, b.actual.grind)) : '–'} · ${ltr(`${b.actual.temp}°`)}${measuredTime(b) != null ? html` · ${ltr(mmss(b.actualTime))}` : ''}</small></span>${c.locked?.brewId === b.id ? html`<em class="star">המתכון שלי</em>` : ''}</a>`; })}
      <button class="btn quiet" data-act="copy" data-id="${c.id}">העתקת סיכום ל־Claude</button></section>`)}
  </main>${tabs('history')}`;
}

// ----- settings -----
function settingsScreen() {
  const st = S.settings, g = grinderOf(st.grinderId), f = filterOf(st.filterId), t = st.thresholds;
  const opt = (x) => html`<option value="${x.id}" ${x.id === st.grinderId ? html`selected` : ''}>${x.name}</option>`;
  const custom = g && st.customGrinders.some((x) => x.id === g.id);
  const archived = S.coffees.filter((c) => c.archived);
  const row = (c) => html`<a class="row" href="#/coffee/${c.id}"><span><b dir="auto">${c.name}</b><small>${coffeeSub(c)}</small></span></a>`;
  return html`${header('הגדרות', { back: '#/' })}<main>
  <section class="group"><h2>מטחנה</h2>
    <label class="field"><span>הדגם שלי</span><select data-change="grinder"><option value="" ${g ? '' : html`selected`} disabled>בחירה מהרשימה</option>
      <optgroup label="ידניות">${GRINDERS.filter((x) => x.type === 'hand').map(opt)}</optgroup><optgroup label="חשמליות">${GRINDERS.filter((x) => x.type === 'electric').map(opt)}</optgroup>
      ${st.customGrinders.length ? html`<optgroup label="שהוספתי">${st.customGrinders.map(opt)}</optgroup>` : ''}<option value="__new">אחרת, הזנה ידנית…</option></select></label>
    ${g && html`<div class="ginfo"><p>${KIND_LABEL[g.kind]}. טווח V60: <b>${ltr(`${formatGrind(g, g.min)}–${formatGrind(g, g.max)}`)}</b>. שינוי מומלץ: <b>${g.notation === 'thirds' ? say.count(Math.round(grindStep(g) * 3), 'נקישה אחת', 'נקישות') : ltr(formatGrind(g, grindStep(g)))}</b>.</p>
      <p><span class="src ${custom || g.corrected ? 'mine' : g.status}">${custom ? 'הוזן ידנית' : g.corrected ? 'תוקן ידנית' : g.status === 'official' ? 'לפי היצרן' : g.status === 'start' ? 'נקודת התחלה לפי היצרן' : 'הערכה'}</span>${(Array.isArray(g.sources) ? g.sources : []).filter((s) => /^https:\/\//.test(s?.url)).map((s) => html` <a href="${s.url}" target="_blank" rel="noopener">${s.title}</a>`)}</p>
      ${g.note ? html`<p class="note">${text(g.note)}</p>` : ''}
      <a class="btn quiet" href="#/grinder/${g.id}">תיקון הערכים</a></div>`}</section>
  <section class="group"><h2>פילטרים</h2>
    <label class="field"><span>הנייר שלי</span><select data-change="filter">${[...FILTERS, ...st.customFilters].map((x) => html`<option value="${x.id}" ${x.id === f.id ? html`selected` : ''}>${x.name}</option>`)}<option value="__new">אחר, הזנה ידנית…</option></select></label>
    <label class="field"><span>מהירות זרימה (הערכה, אפשר לתקן)</span><select data-change="flow">${Object.entries(FLOW).map(([k, v]) => html`<option value="${k}" ${k === f.flow ? html`selected` : ''}>${v.label}</option>`)}</select></label></section>
  <section class="group"><h2>הקפה שלי</h2><p class="note">הוספה ועריכה: במסך החליטה, בכפתור שלושת הקווים שעל הקפה.</p>
    ${archived.length ? html`<details><summary>בארכיון (${archived.length})</summary>${archived.map(row)}</details>` : ''}
    <details ${draft?.thOpen ? html`open` : ''}><summary>סימון טריות לפי ימים מהקלייה</summary>
      <form data-form="thresholds" class="th">${[['green', 'בשיא, מיום'], ['yellow', 'מתיישנים, מיום'], ['red', 'ישנים, מיום']].map(([k, l]) => html`<label class="field"><span><i class="dot ${k}"></i>${l}</span><input name="${k}" type="number" inputmode="numeric" min="1" value="${t[k]}" required></label>`)}<p class="note">לפני כן הפולים מסומנים ״נחים״.</p><button class="btn quiet">שמירת הסימון</button></form></details></section>
  <section class="group"><h2>גיבוי</h2><p>${st.lastBackup > 0 ? `גיבוי אחרון: ${dateText(st.lastBackup)}.` : 'עוד לא נוצר גיבוי.'} מחיקת האפליקציה מהמסך עלולה למחוק גם את הנתונים.</p>
    <button class="btn" data-act="export">ייצוא גיבוי</button><button class="btn quiet" data-act="import">שחזור מגיבוי</button><input type="file" id="file" accept="application/json,.json" hidden></section>
  </main>`;
}

function grinderScreen(id) {
  const isNew = id === 'new', g = isNew ? null : grinderOf(id);
  if (!isNew && !g) { leaveTo('#/settings'); return html``; }
  const custom = isNew || S.settings.customGrinders.some((x) => x.id === id);
  const inp = (name, label, value, hint, req = true) => html`<label class="field"><span>${label}</span><input name="${name}" type="text" inputmode="decimal" dir="ltr" value="${value ?? ''}" ${req ? html`required` : ''}>${hint && html`<small>${hint}</small>`}</label>`;
  const f = (v) => (v == null ? '' : formatGrind(g, v));
  return html`${header(isNew ? 'מטחנה אחרת' : g.name, { back: '#/settings' })}<main><form data-form="grinder" data-id="${id}">
    ${custom && html`<label class="field"><span>שם</span><input name="name" value="${g?.name ?? ''}" required maxlength="60"></label>
    <label class="field"><span>סוג הכוונון</span><select name="kind">${Object.entries(KIND_LABEL).map(([k, l]) => html`<option value="${k}" ${g?.kind === k ? html`selected` : ''}>${l}</option>`)}</select></label>
    ${inp('unit', 'הכוונון הקטן ביותר', g?.unit, 'בקליקים: 1. בחוגה רציפה: השינוי הקטן ביותר שאפשר לקרוא, למשל 0.5')}`}
    ${inp('min', 'טווח V60, הקצה הדק', f(g?.min))}${inp('max', 'טווח V60, הקצה הגס', f(g?.max), 'מספר גבוה = טחינה גסה יותר. אם אין מידע מהיצרן, אפשר להתחיל בהערכה ולתקן.')}
    ${g?.notation === 'thirds' ? '' : inp('step', 'גודל שינוי מומלץ (לא חובה)', g?.step, isNew ? 'אם השדה ריק, יחושב לפי הטווח' : `אם השדה ריק: ${grindStep({ ...g, step: null })}`, false)}
    <button class="btn big">שמירה</button></form>
    ${!isNew && !custom && S.settings.grinderOverrides[id] ? html`<button class="btn quiet" data-act="reset-grinder" data-id="${id}">חזרה לערכים המקוריים</button>` : ''}
    ${!isNew && custom ? html`<button class="btn danger" data-act="del-grinder" data-id="${id}">מחיקת המטחנה</button>` : ''}</main>`;
}

// ----- flavour profile -----
const AXES = GOAL_AXES.map((k) => [k, say.ATTR_LABEL[k]]);
function profileView(c) {
  const last = brewsOf(c.id).find(isRated), taste = last && effectiveTaste(onGoal(last, c.goal).tasting);
  const aim = targetShape(c), cup = taste && cupShape(c, taste, DEAD_ZONE);
  const off = taste ? say.moreLess(Object.fromEntries(GOAL_AXES.map((k) => [k, Math.abs(taste[k]) > DEAD_ZONE ? taste[k] : 0]))) : [];
  const words = !cup ? 'עוד אין כוס מדורגת.' : off.length ? `הכוס האחרונה לעומת היעד: ${off.join(', ')}` : 'הכוס האחרונה על היעד';
  return html`<section class="card"><div class="phead"><h2>פרופיל טעמים</h2><span class="src estimate">הערכה</span></div>
    ${diamond({ axes: AXES, target: aim, cup, label: `היעד, מ־1 עד 5: ${AXES.map(([k, l]) => `${l} ${aim[k]}`).join(', ')}. ${words}` })}
    ${cup && html`<p class="key"><span><i></i>היעד</span><span><i class="line"></i>הכוס האחרונה</span></p>`}
    <p class="gap">${words}</p>
    <p class="note">הצורה מוערכת לפי קלייה ${ROASTS[c.roast].label}${isNatural(c) ? ' ועיבוד טבעי' : ''}.${c.goal ? ` היעד שנבחר: ${say.goalText(c.goal)}.` : ''}</p>
    ${c.archived ? '' : cup ? html`<button class="btn quiet" data-act="goal" data-id="${c.id}">שינוי היעד</button>` : html`<p class="note">אחרי הכוס הראשונה אפשר יהיה לבקש יותר או פחות מכל טעם.</p>`}</section>`;
}
/** One wish at a time, one tap. Resolves to { goal }, 'experiment', or undefined when dismissed. */
function goalSheet(c, { experiment } = {}) {
  const same = c.locked?.goal, wish = (k, l, dir) => { const goal = wishFor(c, k, dir); return JSON.stringify(goal) !== JSON.stringify(same) && { label: `${dir > 0 ? 'יותר' : 'פחות'} ${l}`, value: { goal } }; };
  return sheet({
    title: 'מה לשנות בטעם של הקפה הזה?', body: `בקשה אחת בכל פעם. ההצעה הבאה תתחשב בה${c.goal ? `, במקום ״${say.goalText(c.goal)}״` : ''}.`,
    grid: AXES.flatMap(([k, l]) => [wish(k, l, 1), wish(k, l, -1)]).filter(Boolean),
    buttons: [...(openWish(c) ? [{ label: c.locked ? 'חזרה ליעד של המתכון שלי' : 'ביטול היעד', value: { goal: same }, style: 'quiet' }] : []), ...(experiment ? [{ label: 'בלי יעד, רק ניסוי קטן', value: 'experiment', style: 'quiet' }] : [])],
  });
}
async function saveGoal(c, { goal }) {
  await persist({ coffees: [setGoal(coffeeById(c.id), goal, Date.now(), brewsOf(c.id).filter(isRated))] });
  toast(goal ? 'היעד נשמר. ההצעה הבאה תתחשב בו.' : 'היעד בוטל');
}

/** Everything known about one coffee. The pencil opens the form. */
function coffeeScreen(id) {
  if (id === 'new') return coffeeForm(id);
  const c = coffeeById(id);
  if (!c) { leaveTo('#/'); return html``; }
  const [y, m, d] = (c.roastDate || '').split('-'), brews = brewsOf(id), scores = brews.filter(isRated).map((b) => effectiveTaste(b.tasting).score);
  const L = c.locked, g = L && grinderOf(L.grinderId);
  const line = (label, value) => html`<div><dt>${label}</dt><dd dir="auto">${value || html`<small>לא מולא</small>`}</dd></div>`;
  return html`${header('פרטי הקפה', { back: c.archived ? '#/settings' : '#/', edit: `#/edit/${id}` })}<main>
    <section class="card"><h2 dir="auto">${c.name}</h2><dl class="lines">${line('בית קלייה', c.roaster)}${line('מקור', c.origin)}${line('עיבוד', c.process)}${line('דרגת קלייה', ROASTS[c.roast].label)}${line('תאריך קלייה', y && html`${ltr(`${+d}.${+m}.${y}`)} ${badge(fresh(c))}`)}${line('הערות', c.notes)}</dl></section>
    ${profileView(c)}
    ${L && g && html`<section class="card"><h2>המתכון שלי</h2><dl class="lines">${line('טחינה', html`${ltr(formatGrind(g, L.core.grind))} <small>${g.name}</small>`)}${line('טמפרטורה', ltr(`${L.core.temp}°C`))}${line('קפה ומים', `${num1(L.core.dose)} ג׳ · ${waterOf(L.core)} ג׳`)}${L.score != null ? line('ציון', ltr(num1(L.score))) : ''}</dl></section>`}
    <section class="card"><h2>חליטות</h2>${brews.length ? html`<p>${say.count(brews.length, 'חליטה אחת', 'חליטות')}${scores.length ? html` · הציון הגבוה: ${ltr(num1(Math.max(...scores)))}` : ''}</p><a class="btn quiet" href="#/history/${id}">החליטות של הקפה הזה</a>` : html`<p class="sub">עוד לא נחלט.</p>`}</section></main>`;
}

function coffeeForm(id) {
  const isNew = id === 'new', kept = isNew && keptForm();
  const c = isNew ? { roast: 'light', ...kept?.values } : coffeeById(id);
  if (!c) { leaveTo('#/'); return html``; }
  const max = isoDay(new Date());
  const inp = (name, label, list) => html`<label class="field"><span>${label}</span><input name="${name}" value="${c[name] ?? ''}" maxlength="80" ${name === 'name' ? html`required` : ''} ${list ? html`list="${name}-l"` : ''}>${list && html`<datalist id="${name}-l">${list.map((x) => html`<option value="${x}">`)}</datalist>`}</label>`;
  return html`${header(id === 'new' ? 'קפה חדש' : 'עריכת קפה', { back: id === 'new' ? '#/' : `#/coffee/${id}` })}<main><form data-form="coffee" data-id="${id}" ${kept?.roastSet ? html`data-roast-set` : ''}>
    ${isNew && html`<button type="button" class="link" data-act="bag">מילוי מצילום של השקית</button><p class="note" id="bag-result" role="status" hidden></p>`}
    ${inp('name', 'שם', isNew && S.coffees.length ? [...new Set(S.coffees.map((x) => x.name))] : null)}${inp('roaster', 'בית קלייה')}${inp('origin', 'מקור')}${inp('process', 'עיבוד', ['שטוף', 'טבעי', 'האני', 'אנאירובי'])}
    <fieldset class="seg"><legend>דרגת קלייה</legend>${Object.entries(ROASTS).map(([k, r]) => html`<label><input type="radio" name="roast" value="${k}" ${c.roast === k ? html`checked` : ''}><span>${r.label}</span></label>`)}</fieldset>
    <label class="field"><span>תאריך קלייה</span><input name="roastDate" type="date" max="${max}" value="${c.roastDate ?? ''}"></label>
    <label class="field"><span>הערות</span><textarea name="notes" rows="3" maxlength="500">${c.notes ?? ''}</textarea></label>
    <button class="btn big">שמירה</button></form>
    ${id !== 'new' ? html`<div class="stack"><button class="btn quiet" data-act="archive" data-id="${id}">${c.archived ? 'החזרה מהארכיון' : 'נגמר, להעביר לארכיון'}</button><button class="btn danger" data-act="del-coffee" data-id="${id}">מחיקת הקפה</button></div>` : ''}</main>`;
}

// The answer comes from the Claude app, and iOS may close this one meanwhile: the unsaved form waits for a day.
const NEW_COFFEE = '#/coffee/new', FORM = 'coffee|new';
let formTimer;
function keptForm() { const d = S.drafts[FORM]; return d && Date.now() - d.at < 864e5 ? d : null; }
function keepForm() {
  clearTimeout(formTimer);
  const f = location.hash === NEW_COFFEE && $('form[data-form=coffee]');
  if (!f) return;
  const values = Object.fromEntries(new FormData(f)), roastSet = 'roastSet' in f.dataset;
  if (!roastSet && !Object.entries(values).some(([k, v]) => k !== 'roast' && v.trim())) { forgetForm(); return; } // nothing typed
  S.drafts[FORM] = { values, roastSet, at: Date.now() };
  store.save({ drafts: { [FORM]: S.drafts[FORM] } }).catch(() => {});
}
function forgetForm() { clearTimeout(formTimer); if (S.drafts[FORM]) { delete S.drafts[FORM]; store.save({ drafts: { [FORM]: null } }).catch(() => {}); } }

async function bagSheet() {
  const tell = (d, msg) => { $('p', d).textContent = msg; };
  const paste = async (d) => {
    const box = $('.field', d), byHand = !box.hidden && $('textarea', d).value.trim();
    const t = byHand || await device.pasteText(), found = t && parseBag(t);
    if (found) return found;
    box.hidden = false;
    tell(d, t ? 'לא זוהו פרטים בטקסט שהודבק.' : 'אפשר להדביק את התשובה כאן וללחוץ שוב על הכפתור.');
    return undefined;
  };
  const found = await sheet({
    title: 'מילוי מצילום של השקית', body: 'להדביק ב־Claude יחד עם צילום השקית, להעתיק את התשובה ולחזור לכאן.',
    extra: html`<div class="field" hidden><textarea rows="4" dir="auto" aria-label="התשובה של Claude"></textarea></div>`,
    buttons: [
      { label: 'העתקת הבקשה', run: async (d) => { keepForm(); tell(d, (await device.copyText(BAG_PROMPT)) ? 'הבקשה הועתקה. להדביק ב־Claude יחד עם צילום השקית, להעתיק את התשובה ולחזור לכאן.' : 'ההעתקה נכשלה.'); } },
      { label: 'הדבקת התשובה', run: paste },
    ],
  });
  if (found) fillCoffee(found);
}
/** Only empty fields. The roast level always has a value, so it counts as empty until someone chose it. */
function fillCoffee(found) {
  const f = $('form[data-form=coffee]'), out = $('#bag-result');
  if (!f) return;
  for (const [k, v] of Object.entries(found)) {
    if (k === 'roast') { if (!('roastSet' in f.dataset)) { f.elements.roast.value = v; f.dataset.roastSet = ''; } } else if (!f.elements[k].value.trim()) f.elements[k].value = v;
  }
  const noDate = !f.elements.roastDate.value, noRoast = !('roastSet' in f.dataset);
  out.textContent = ['כדאי לבדוק את הפרטים לפני השמירה.', noDate && 'לא נמצא תאריך קלייה.', noRoast && 'לא נמצאה דרגת קלייה, והסימון הוא ברירת המחדל.'].filter(Boolean).join(' ');
  out.hidden = false;
  keepForm();
}

// ---------- routing ----------
let lastRoute = null;
const SCREENS = { '': brewScreen, timer: timerScreen, taste: (id) => tasteScreen(id, false), cool: (id) => tasteScreen(id, true), brew: brewDetail, history: historyScreen, settings: settingsScreen, grinder: grinderScreen, coffee: coffeeScreen, edit: coffeeForm };
/** `quick`: redraw after a stepper tap, where the next tap on the same spot is meant. */
function route({ keepScroll = false, quick = false } = {}) {
  const [, hashName = '', id] = location.hash.split('/'), name = Object.hasOwn(SCREENS, hashName) ? hashName : '';
  if (S.active && name !== 'timer') { location.replace('#/timer'); return; }
  if (ticker) stopTicker();
  const y = window.scrollY, same = lastRoute === location.hash;
  if (lastRoute === NEW_COFFEE && !same) forgetForm();
  document.body.dataset.screen = name || 'home';
  const focused = same && focusKey(document.activeElement);
  app.innerHTML = SCREENS[name](id);
  lastRoute = location.hash;
  window.scrollTo(0, keepScroll || same ? y : 0);
  if (name === 'timer') startTicker();
  if (name === 'taste' || name === 'cool') bindSliders(app, (k, v) => { draft.taste[k] = v; keepTaste(); return k === 'score' ? SCORE(v) : LEVEL(v); });
  $('.bean.on')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  if (focused) $(focused, app)?.focus({ preventScroll: true });
  if (!quick) shield();
}
/** Finds the same button again after a redraw, so the keyboard does not start from the top. */
function focusKey(el) {
  if (!el?.matches?.('#app button[data-act]')) return null;
  return `button${['act', 'name', 'dir', 'id', 'tag'].filter((k) => el.dataset[k] != null).map((k) => `[data-${k}="${CSS.escape(el.dataset[k])}"]`).join('')}`;
}
const refresh = (quick = false) => route({ keepScroll: true, quick });

// ---------- actions ----------
const DELETE_FAILED = 'המחיקה נכשלה ושום דבר לא נמחק. כדאי לסגור ולפתוח את האפליקציה ולנסות שוב.';
const actions = {
  pick: async (el) => { await saveSettings({ coffeeId: el.dataset.id }); refresh(); },
  step: async (el) => {
    const { name, dir } = el.dataset, d = +dir;
    if (draft?.screen === 'brew' && name === 'dose') await setDose(S.settings.dose + d * 0.5);
    else if (name === 'time') draft.time = stepTime(brewById(draft.id), d);
    else stepCore(draft.core, grinderOf(draft.screen === 'taste' ? brewById(draft.id).grinderId : S.settings.grinderId), name, d);
    if (draft?.screen === 'brew' && name !== 'dose') draft.touched = true;
    keepTaste(); refresh(true);
  },
  'usual-dose': async (el) => { await setDose(+el.dataset.dose); refresh(); },
  type: async (el) => {
    if (el.dataset.name === 'time') { typeTime(brewById(draft.id)); return; }
    if (el.dataset.name === 'dose') { await typeDose(); return; }
    const g = grinderOf(draft.screen === 'taste' ? brewById(draft.id).grinderId : S.settings.grinderId), v = await typeGrind(g, draft.core.grind);
    if (v != null) { draft.core.grind = v; draft.touched = true; keepTaste(); refresh(); }
  },
  'edit-core': () => { draft.editing = true; refresh(); },
  'reset-core': () => { draft = null; refresh(); },
  goal: async (el) => { const c = coffeeById(el.dataset.id), wish = await goalSheet(c); if (!wish) return; await saveGoal(c, wish); draft = null; refresh(); },
  explore: async (el) => {
    const c = coffeeById(S.draftCoffee.id), wish = el.dataset.since ? 'experiment' : await goalSheet(c, { experiment: true }); // nothing is wrong with the cup: ask what for
    if (!wish) return;
    if (wish !== 'experiment') await saveGoal(c, wish); else await persist({ coffees: [startExploring(c, +el.dataset.since || null, Date.now())] }); await saveSettings({ coffeeId: c.id }); draft = null; if (location.hash.startsWith('#/brew/')) go('#/'); else refresh(); },
  unexplore: async () => { await persist({ coffees: [stopExploring(coffeeById(S.draftCoffee.id), Date.now())] }); draft = null; refresh(); },
  start: async () => { device.unlockAudio(); const brew = newBrew(); await persist({ kv: { active: { brew, startedAt: Date.now() + 3000 } } }); go('#/timer'); },
  'skip-timer': async () => { const brew = newBrew(); await persist({ brews: [brew] }); go(`#/taste/${brew.id}`); },
  'cancel-brew': async () => { if (!(await sheet({ title: 'לבטל את החליטה?', buttons: [{ label: 'ביטול החליטה', value: true, style: 'danger' }, { label: 'להמשיך לחלוט', style: 'quiet' }] }))) return; stopTicker(); await persist({ kv: { active: null } }); leaveTo('#/'); },
  stop: async () => {
    const { brew, startedAt } = S.active, t = Math.round((Date.now() - startedAt) / 1000);
    const done = { ...brew, createdAt: startedAt, actualTime: t };
    // "Finish" was forgotten or pressed by mistake: not a brewing time. The rating screen says so and asks for the real one.
    if (measuredTime(done) == null) Object.assign(done, { actualTime: null, ignoredTime: t });
    await persist({ brews: [done], kv: { active: null } });
    stopTicker(); location.replace(`#/taste/${brew.id}`);
  },
  tag: (el) => { const k = el.dataset.tag, on = !draft.tags.includes(k); draft.tags = on ? [...draft.tags, k] : draft.tags.filter((x) => x !== k); el.classList.toggle('on', on); el.setAttribute('aria-pressed', on); keepTaste(); },
  sound: () => device.unlockAudio(),
  // If another window already switched to the new version, opening it again is all that is left.
  update: () => { updating = true; if (S.update.state === 'installed') S.update.postMessage('skipWaiting'); else location.reload(); },
  'save-taste': saveTaste,
  // Not rated means not used by any suggestion; the mark only stops the reminder and says so in the history.
  'skip-rating': async () => {
    const { id, key } = draft;
    if (!brewById(id)) { brewGone(); return; }
    clearTimeout(tasteTimer); unsaved = null;
    await persist({ brews: [{ ...brewById(id), skipped: true }], drafts: { [key]: null } });
    draft = null; leaveTo('#/'); toast('החליטה לא נספרה');
  },
  bag: bagSheet,
  lock: async (el) => { const b = brewById(el.dataset.id), c = coffeeById(b.coffeeId); await persist({ coffees: [lockByHand(c, b, Date.now())] }); draft = null; refresh(); toast('נשמר כמתכון שלי'); },
  copy: async (el) => {
    const c = coffeeById(el.dataset.id);
    const t = buildSummary({ coffee: c, brews: brewsOf(c.id), grinder: grinderOf(S.settings.grinderId), filter: filterOf(S.settings.filterId), suggestion: suggestionFor(c), ageDays: ageInDays(c.roastDate), getGrinder: grinderOf, getFilter: filterOf });
    toast((await device.copyText(t)) ? 'הסיכום הועתק. אפשר להדביק ב־Claude' : 'ההעתקה נכשלה');
  },
  'del-brew': async (el) => { const b = brewById(el.dataset.id); if (!(await sheet({ title: 'למחוק את החליטה?', body: 'ההצעות יחושבו מחדש בלעדיה.', buttons: [{ label: 'מחיקה', value: true, style: 'danger' }, { label: 'ביטול', style: 'quiet' }] }))) return; writes += 1; await store.removeBrew(b.id, b.coffeeId, (c) => unlockIfDeleted(c, b.id)).catch(failure(DELETE_FAILED)); await load(); draft = null; leaveTo('#/history'); toast('החליטה נמחקה'); },
  archive: async (el) => { const c = coffeeById(el.dataset.id); await persist({ coffees: [{ ...c, archived: !c.archived }] }); leaveTo('#/'); toast(c.archived ? 'הקפה חזר לרשימה' : 'הקפה עבר לארכיון. הוא נשאר בהגדרות.'); },
  'del-coffee': async (el) => { const c = coffeeById(el.dataset.id), n = brewsOf(c.id).length; if (!(await sheet({ title: `למחוק את ${c.name}?`, body: n ? `${say.count(n, 'תימחק גם חליטה אחת', 'חליטות יימחקו איתו')}. אפשר להעביר לארכיון במקום.` : '', buttons: [{ label: 'מחיקה', value: true, style: 'danger' }, { label: 'ביטול', style: 'quiet' }] }))) return; writes += 1; await store.removeCoffee(c.id).catch(failure(DELETE_FAILED)); await load(); draft = null; leaveTo('#/'); toast('הקפה נמחק'); },
  'reset-grinder': async (el) => { const o = { ...S.settings.grinderOverrides }; delete o[el.dataset.id]; await saveSettings({ grinderOverrides: o }); draft = null; leaveTo('#/settings'); },
  'del-grinder': async (el) => { const id = el.dataset.id; if (S.brews.some((b) => b.grinderId === id)) { toast('יש חליטות עם המטחנה הזו, ולכן אי אפשר למחוק אותה'); return; } await saveSettings({ customGrinders: S.settings.customGrinders.filter((g) => g.id !== id), grinderId: S.settings.grinderId === id ? null : S.settings.grinderId }); draft = null; leaveTo('#/settings'); },
  export: async () => {
    const now = new Date(), name = `coffee-time-backup-${isoDay(now)}.json`;
    const data = JSON.stringify(makeBackup({ coffees: S.coffees, brews: S.brews, settings: S.settings }, now), null, 1);
    // Never hand out a file that could not be restored without saying so.
    try { parseBackup(data); } catch (e) { console.error(e); toast('יש חליטה עם ערך לא תקין, ולכן אי אפשר יהיה לשחזר את הגיבוי. כדאי לתקן אותה קודם.'); return; }
    if (await device.shareFile(name, data)) { await saveSettings({ lastBackup: Date.now() }); refresh(); }
  },
  import: () => $('#file').click(),
  reload: () => location.reload(),
};

app.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const slow = !['step', 'tag'].includes(el.dataset.act);
  if (slow) el.disabled = true; // a double tap must not start two brews
  try { await actions[el.dataset.act](el); } catch (err) { console.error(err); } finally { el.disabled = false; }
});

const changes = {
  split: (v) => { draft.core.split = +v; draft.touched = true; keepTaste(); refresh(); },
  history: (v) => go(v ? `#/history/${v}` : '#/history'),
  grinder: async (v) => { if (v === '__new') { go('#/grinder/new'); return; } await saveSettings({ grinderId: v }); draft = null; refresh(); },
  filter: async (v) => {
    if (v !== '__new') { await saveSettings({ filterId: v }); draft = null; refresh(); return; }
    const name = prompt('שם הפילטר')?.trim();
    if (name) { const id = uid(); await saveSettings({ customFilters: [...S.settings.customFilters, { id, name: name.slice(0, 60), flow: 'normal' }], filterId: id }); draft = null; }
    refresh();
  },
  flow: async (v) => { await saveSettings({ filterFlow: { ...S.settings.filterFlow, [S.settings.filterId]: v } }); draft = null; refresh(); },
};
app.addEventListener('change', async (e) => {
  if (e.target.name === 'roast') e.target.form.dataset.roastSet = '';
  const k = e.target.dataset?.change;
  if (k) { await changes[k](e.target.value); return; }
  if (e.target.id === 'file' && e.target.files[0]) {
    try {
      const data = parseBackup(await e.target.files[0].text());
      const ok = await sheet({ title: 'לשחזר מהגיבוי?', body: `בקובץ יש ${say.count(data.coffees.length, 'סוג קפה אחד', 'סוגי קפה')} ו${say.count(data.brews.length, 'חליטה אחת', 'חליטות').replace(/^\d/, '־$&')}. הם יחליפו את כל מה ששמור עכשיו באפליקציה.`, buttons: [{ label: 'שחזור והחלפה', value: true }, { label: 'ביטול', style: 'quiet' }] });
      if (ok) { const settings = { ...DEFAULTS, ...data.settings, lastBackup: Math.min(data.exportedAt || Date.now(), Date.now()) }; writes += 1; await store.replaceAll({ ...data, settings }); Object.assign(S, { coffees: data.coffees, brews: data.brews, settings, active: null, drafts: {} }); draft = null; toast('הגיבוי שוחזר'); }
    } catch (err) { toast(/[א-ת]/.test(err.message) ? err.message : 'השחזור נכשל. הנתונים שהיו באפליקציה לא השתנו.'); }
    refresh();
  }
});
app.addEventListener('input', (e) => { if (e.target.form?.dataset.form === 'coffee') { clearTimeout(formTimer); formTimer = setTimeout(keepForm, 400); } if (e.target.dataset?.input === 'notes') { draft.notes = e.target.value; keepTaste(); } });
app.addEventListener('toggle', (e) => { if (e.target.dataset && 'more' in e.target.dataset && draft) draft.more = e.target.open; }, true);

const forms = {
  coffee: async (f, id) => {
    const isNew = id === 'new', old = isNew ? { id: uid(), createdAt: Date.now(), archived: false, locked: null, exploring: false } : coffeeById(id);
    const v = Object.fromEntries([...new FormData(f)].map(([k, x]) => [k, x.trim()]));
    if (!v.name) { toast('חסר שם לקפה'); return; }
    if (v.roastDate && ageInDays(v.roastDate) < 0) { toast('תאריך הקלייה עוד לא הגיע'); return; }
    if (isNew) {
      const known = sameCoffee(v, S.coffees).sort((a, b) => (brewsOf(b.id)[0]?.createdAt ?? b.createdAt) - (brewsOf(a.id)[0]?.createdAt ?? a.createdAt))[0];
      const answer = known && await sheet({ title: 'הקפה הזה כבר שמור', body: html`${coffeeSub(known)}. זו שקית חדשה שלו, או קפה אחר?`, buttons: [{ label: 'שקית חדשה', value: 'bag' }, { label: 'קפה אחר', value: 'other', style: 'quiet' }] });
      if (known && !answer) return; // closed without answering: stay on the form
      if (answer === 'bag') {
        // The roast level stays: the form starts with a default one.
        await persist({ coffees: [{ ...newBag(known, Date.now()), ...bagDetails(known, v) }] });
        await saveSettings({ coffeeId: known.id });
        draft = null; leaveTo('#/'); toast('שקית חדשה נשמרה. המתכון וההיסטוריה נשארו.');
        return;
      }
    }
    // Only what was edited here, so a form that stayed open does not undo a change made in another window.
    if (!isNew) for (const el of f.elements) if (el.name in v && (el.type === 'radio' ? el.checked && el.defaultChecked : el.value === el.defaultValue)) delete v[el.name];
    const brews = 'roastDate' in v ? correctedAges(brewsOf(old.id), old.roastDate, v.roastDate) : [];
    const lockedBrew = brews.find((b) => b.id === old.locked?.brewId);
    const bag = !isNew && isNextBag(brewsOf(old.id), v.roastDate);
    await persist({ coffees: [{ ...(bag ? nextBag(old, Date.now()) : old), ...v, ...(lockedBrew && { locked: { ...old.locked, ageDays: lockedBrew.ageDays } }) }], brews });
    if (isNew) await saveSettings({ coffeeId: old.id });
    draft = null; leaveTo(isNew ? '#/' : `#/coffee/${id}`);
  },
  thresholds: async (f) => {
    const t = Object.fromEntries([...new FormData(f)].map(([k, x]) => [k, Number(x)]));
    if (!validThresholds(t)) { toast('המספרים צריכים לעלות מהראשון לאחרון'); return; }
    draft = { thOpen: true }; await saveSettings({ thresholds: t }); toast('הסימון עודכן'); refresh();
  },
  grinder: async (f, id) => {
    const d = Object.fromEntries(new FormData(f)), n = (x) => (x == null || String(x).trim() === '' ? null : Number(String(x).replace(',', '.')));
    const custom = id === 'new' || S.settings.customGrinders.some((x) => x.id === id);
    if (custom) {
      const g = { id: id === 'new' ? uid() : id, name: d.name.trim(), kind: d.kind, unit: n(d.unit), min: n(d.min), max: n(d.max), status: 'estimate', sources: [] };
      if (n(d.step) != null) g.step = n(d.step);
      const err = validateGrinder(g);
      if (err) { toast(err); return; }
      await saveSettings({ customGrinders: [...S.settings.customGrinders.filter((x) => x.id !== g.id), g], grinderId: g.id });
    } else {
      const base = GRINDERS.find((x) => x.id === id), min = parseGrind(base, d.min), max = parseGrind(base, d.max), step = n(d.step);
      const err = min == null || max == null ? 'צריך להקליד מספרים' : validateGrinder({ ...base, min, max, step });
      if (err) { toast(err); return; }
      // Only what really differs, so the maker's other values stay in use.
      const o = { ...(Math.abs(min - base.min) > 1e-6 ? { min } : {}), ...(Math.abs(max - base.max) > 1e-6 ? { max } : {}), ...(step != null ? { step } : {}) };
      await saveSettings({ grinderOverrides: { ...S.settings.grinderOverrides, [id]: o } });
    }
    draft = null; leaveTo('#/settings');
  },
};
app.addEventListener('submit', async (e) => { e.preventDefault(); const f = e.target, b = $('button:not([type])', f); if (b) b.disabled = true; try { await forms[f.dataset.form](f, f.dataset.id); } catch (err) { console.error(err); } finally { if (b) b.disabled = false; } });
window.addEventListener('hashchange', () => { document.querySelector('dialog[open]')?.close(); route(); });

// A new day or a return from the background: refresh ages, never while typing or timing.
// Any touch on the timer turns the sound back on after iOS restarted the app.
app.addEventListener('pointerdown', () => { if (ticker && !device.audioReady()) device.unlockAudio(); });
// A write that starts while Safari is leaving the page can lock the data for the next page. Then what was saved while typing has to do.
let leaving = false;
window.addEventListener('pagehide', () => { leaving = true; });
window.addEventListener('pageshow', () => { leaving = false; });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') { if (!leaving) { writeDraft(); keepForm(); } return; }
  sync();
  navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {});
});

// ---------- app updates ----------
function offerUpdate(worker) {
  S.update = worker;
  if (!location.hash.split('/')[1]) refresh();
}
async function registerWorker() {
  if (!('serviceWorker' in navigator)) return;
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (updating) location.reload(); });
  const reg = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
  if (reg.waiting && had) offerUpdate(reg.waiting);
  reg.addEventListener('updatefound', () => { const w = reg.installing; w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offerUpdate(w); }); });
}

async function boot() {
  try {
    await load();
  } catch (e) {
    console.error(e);
    app.innerHTML = html`<main><section class="empty"><h2>אי אפשר לפתוח את הנתונים</h2><p>הנתונים לא נמחקו. כדאי לסגור את האפליקציה לגמרי ולפתוח שוב.</p><button class="btn" data-act="reload">ניסיון נוסף</button></section></main>`;
    return;
  }
  route();
  store.onOtherWindow(sync);
}
await boot();
registerWorker().catch((e) => console.warn('service worker', e));
