import * as store from './store.js';
import { html, ltr, text, $, toast, sheet, slider, bindSliders, stepper, ICON } from './ui.js';
import * as device from './device.js';
import { GRINDERS, KIND_LABEL, resolveGrinder, formatGrind, parseGrind, snapGrind, unitWord, grindStep, grindBounds, grindEntryLimits, validateGrinder } from './core/grinders.js';
import { FILTERS, FLOW, resolveFilter } from './core/filters.js';
import { DEFAULT_THRESHOLDS, ageInDays, freshness, validThresholds } from './core/freshness.js';
import { ROASTS, LIMITS, SPLIT_LABEL, firstRecipe, calibration, schedule, targetTime, waterOf, changedVars, mmss } from './core/recipe.js';
import { ATTRS, DEAD_ZONE, suggest, diagnoseBrew, isRated, effectiveTaste, updateLock, unlockIfDeleted, lockFrom, isPerfect } from './core/engine.js';
import * as say from './core/explain.js';
import { buildSummary } from './core/summary.js';
import { makeBackup, parseBackup } from './core/backup.js';

const DEFAULTS = { grinderId: null, filterId: 'hario-tabbed', dose: 15, coffeeId: null, thresholds: { ...DEFAULT_THRESHOLDS }, customGrinders: [], grinderOverrides: {}, customFilters: [], filterFlow: {}, lastBackup: null };
const S = { coffees: [], brews: [], settings: { ...DEFAULTS }, active: null, taste: null, update: null };
let draft = null;      // state of the screen being edited
let ticker = null;     // timer interval
let updating = false;  // the user tapped "update"

const app = $('#app');
const uid = () => crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
const go = (h) => { if (location.hash === h) route(); else location.hash = h; };
const coffeeById = (id) => S.coffees.find((c) => c.id === id);
const brewById = (id) => S.brews.find((b) => b.id === id);
const brewsOf = (id) => S.brews.filter((b) => b.coffeeId === id).sort((a, b) => b.createdAt - a.createdAt);
const grinderOf = (id) => resolveGrinder(S.settings, id);
const filterOf = (id) => resolveFilter(S.settings, id);
const fresh = (c) => freshness(ageInDays(c.roastDate), S.settings.thresholds);
const dateText = (t) => new Date(t).toLocaleDateString('he-IL', { day: 'numeric', month: 'short' });
const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const num1 = (n) => String(Math.round(n * 10) / 10);

function putLocal(list, item) { const i = list.findIndex((x) => x.id === item.id); if (i < 0) list.push(item); else list[i] = item; }
async function persist({ coffees = [], brews = [], kv = {} }) {
  try { await store.save({ coffees, brews, kv }); } catch (e) {
    console.error(e);
    toast('השמירה נכשלה. כדאי לסגור ולפתוח את האפליקציה ולנסות שוב.');
    throw e;
  }
  coffees.forEach((c) => putLocal(S.coffees, c));
  brews.forEach((b) => putLocal(S.brews, b));
  if ('active' in kv) S.active = kv.active;
}
// Updated in memory first, so quick taps build on each other.
function saveSettings(patch) { S.settings = { ...S.settings, ...patch }; return persist({ kv: { settings: S.settings } }); }
/** An unfinished rating survives leaving the screen or closing the app. */
let tasteTimer = null;
function keepTaste(now = false) {
  if (draft?.screen !== 'taste') return;
  S.taste = draft;
  clearTimeout(tasteTimer);
  const write = () => { if (S.taste) store.set('taste', S.taste).catch(() => {}); };
  if (now) write(); else tasteTimer = setTimeout(write, 300);
}

// ---------- suggestion for one coffee ----------
function suggestionFor(coffee, dose = S.settings.dose) {
  const grinder = grinderOf(S.settings.grinderId);
  if (!coffee || !grinder) return null;
  const filter = filterOf(S.settings.filterId), age = ageInDays(coffee.roastDate);
  const first = firstRecipe({ coffee, grinder, dose, freshnessKey: fresh(coffee).key, learned: calibration({ coffee, coffees: S.coffees, brews: S.brews, grinder }) });
  return suggest({ coffee, brews: brewsOf(coffee.id), grinder, filter, dose, ageDays: age, thresholds: S.settings.thresholds, first, grinders: grinderOf });
}
/** Target window; "my recipe" keeps the time that produced the good cup. */
function targetOf(coffee, core, mode) {
  const filter = filterOf(S.settings.filterId), general = targetTime(core, coffee.roast, filter), L = coffee.locked;
  if (mode !== 'locked' || !L?.target || L.grinderId !== S.settings.grinderId || changedVars(L.core, core, grinderOf(L.grinderId) || grinderOf(S.settings.grinderId)).length) return general;
  const shift = general.min - targetTime(L.core, coffee.roast, filterOf(L.filterId)).min;
  return { min: L.target.min + shift, max: L.target.max + shift };
}

// ---------- shared pieces ----------
const header = (title, { back, gear } = {}) => html`<header class="top">
  ${back ? html`<a class="icon" href="${back}" aria-label="חזרה">${ICON.back}</a>` : html`<span class="icon"></span>`}
  <h1>${title}</h1>
  ${gear ? html`<a class="icon" href="#/settings" aria-label="הגדרות">${ICON.gear}</a>` : html`<span class="icon"></span>`}
</header>`;
const tabs = (on) => html`<nav class="tabs"><a href="#/" class="${on === 'brew' ? 'on' : ''}">${ICON.cup}<span>חליטה</span></a><a href="#/history" class="${on === 'history' ? 'on' : ''}">${ICON.list}<span>היסטוריה</span></a></nav>`;
const badge = (f) => html`<span class="badge ${f.key}">${f.days != null && f.days >= 0 ? html`${f.days} ימים · ` : ''}${f.label}</span>`;
const coffeeSub = (c) => [c.roaster, c.origin, c.process].filter(Boolean).join(' · ');

function ruler(g, value) {
  const { lo, hi } = grindBounds(g), p = (v) => Math.min(100, Math.max(0, ((v - lo) / (hi - lo)) * 100));
  return html`<div class="ruler" aria-hidden="true"><i class="range" style="inset-inline-start:${p(g.min)}%;width:${p(g.max) - p(g.min)}%"></i><i class="mark" style="inset-inline-start:${p(value)}%"></i></div><div class="ruler-ends" aria-hidden="true"><span>דק</span><span>טווח V60</span><span>גס</span></div>`;
}

function recipeView(core, target, g) {
  const s = schedule(core, target);
  return html`<div class="dial"><small>טחינה</small><strong>${ltr(formatGrind(g, core.grind))}</strong><small>${unitWord(g)} · ${g.name}</small>${ruler(g, core.grind)}</div>
  <dl class="facts"><div><dt>טמפרטורה</dt><dd>${ltr(`${core.temp}°C`)}</dd></div><div><dt>מים</dt><dd>${s.water} ג׳ <small>${ltr(`1:${num1(core.ratio)}`)}</small></dd></div><div><dt>זמן יעד</dt><dd>${ltr(`${mmss(target.min)}–${mmss(target.max)}`)}</dd></div></dl>
  <ol class="pours">${s.steps.map((x) => html`<li><time>${ltr(mmss(x.at))}</time><span>${x.type === 'bloom' ? 'בלום' : `מזיגה ${x.n}`}</span><span class="add">+${x.add}</span><b>עד ${x.to} ג׳</b></li>`)}</ol>`;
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
  const stopExploring = S.draftCoffee?.exploring ? html`<button class="btn quiet" data-act="unexplore">${S.draftCoffee.locked ? 'חזרה למתכון שלי' : 'הפסקת ההצעות'}</button>` : '';
  const conf = (n) => html`<div class="conf" role="img" aria-label="ביטחון ${say.CONFIDENCE[n]}"><span>ביטחון ${say.CONFIDENCE[n]}</span>${[1, 2, 3].map((i) => html`<i class="${i <= n ? 'on' : ''}"></i>`)}</div>`;
  if (s.mode === 'locked') return html`<section class="advice locked"><h2>המתכון שלי</h2><p>המתכון הזה יצא בדיוק נכון, ולכן אין הצעות לשינוי.</p>${warn}<button class="btn quiet" data-act="explore">הצעה לשינוי בכל זאת</button></section>`;
  if (s.mode === 'first') return html`<section class="advice"><h2>מתכון התחלתי</h2><p>לפי דרגת הקלייה, גיל הפולים והפילטר. אחרי הדירוג הראשון ההצעות יהיו לפי הטעם שלך.</p>${s.notes.map((n) => html`<p class="note">${say.NOTE_TEXT[n]}</p>`)}</section>`;
  if (s.mode === 'rebase') return html`<section class="advice"><h2>אותו מתכון, ציוד או כמות חדשים</h2><p>קודם חולטים את המתכון הטוב ביותר בלי שינוי נוסף, כדי לראות מה השתנה.</p>${warn}</section>`;
  if (s.mode === 'repeat') return html`<section class="advice">${testBlock}<h2>לחזור על אותו מתכון</h2><p>${say.REPEAT_TEXT[s.repeatReason]}</p>${warn}${stopExploring}</section>`;
  if (s.mode === 'hold') return html`<section class="advice">${testBlock}<h2>אין מה לשנות</h2><p>${say.detectedText(s.diagnosis).text} כדאי להמשיך עם המתכון הזה.</p>${back}${warn}<button class="btn quiet" data-act="explore">הצעה לשינוי בכל זאת</button></section>`;
  if (s.mode === 'exhausted') return html`<section class="advice">${testBlock}<h2>המתכון הטוב ביותר עד עכשיו</h2><p>כל השינויים שמתאימים לאבחון כבר נוסו. אולי זה האופי של הקפה. אפשר להעתיק סיכום ולהתייעץ עם Claude.</p>${back}${warn}${stopExploring}</section>`;
  const d = say.detectedText(s.diagnosis), c = s.change;
  return html`<section class="advice">${testBlock}${back}
    <h2>${s.returnTo ? `מה היה במתכון ההוא: ${d.title}` : d.title}</h2><p>${d.text}</p>
    ${d.evidence.length ? html`<p class="evidence">${d.evidence.map((e) => html`<span>${e}</span>`)}</p>` : ''}
    <div class="change"><small>מה משתנה</small><b>${say.changeTitle(c)}</b><p>${c.variable === 'split' ? '' : html`${ltr(say.formatValue(c.variable, c.from, g))} ← <strong>${ltr(say.formatValue(c.variable, c.to, g))}</strong>. `}${say.effectText(c)}</p></div>
    <p><b>למה דווקא זה?</b> ${say.whyText(s.why)}</p>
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
  const pending = S.brews.filter((b) => !isRated(b) && Date.now() - b.createdAt < 864e5).sort((a, b) => b.createdAt - a.createdAt)[0];
  const cooling = !pending && S.brews.filter((b) => isRated(b) && !b.tasting.cool && Date.now() - b.createdAt < 5400e3).sort((a, b) => b.createdAt - a.createdAt)[0];
  const since = S.brews.filter((b) => b.createdAt > (S.settings.lastBackup || 0)).length;
  const s = coffee && g ? suggestionFor(coffee) : null;
  if (s) {
    // Rebuilt whenever the advice changes (a new day, a corrected brew); hand edits survive a dose change.
    const key = [coffee.id, coffee.exploring, g.id, S.settings.filterId, S.brews.length].join('|');
    if (draft?.screen !== 'brew' || draft.key !== key || !draft.touched) draft = { screen: 'brew', key, core: { ...s.core }, touched: false, editing: draft?.key === key && draft.editing };
    draft.core.dose = S.settings.dose;
  }
  const edited = s && changedVars(s.core, draft.core, g).length > 0;
  const target = s && targetOf(coffee, draft.core, edited ? 'edited' : s.mode);
  return html`${header('V60', { gear: true })}<main>
    ${pending && html`<a class="banner" href="#/taste/${pending.id}"><b>החליטה האחרונה מחכה לדירוג</b><span>${coffeeById(pending.coffeeId)?.name}</span></a>`}
    ${cooling && html`<a class="banner soft" href="#/cool/${cooling.id}"><b>הקפה התקרר? אפשר לדרג שוב</b><span>${coffeeById(cooling.coffeeId)?.name}</span></a>`}
    ${S.update && html`<button class="banner soft" data-act="update"><b>יש גרסה חדשה</b><span>לגעת כדי לעדכן. הנתונים נשמרים.</span></button>`}
    ${since >= 8 && html`<a class="banner soft" href="#/settings"><b>${since} חליטות עדיין לא מגובות</b><span>לגיבוי בהגדרות</span></a>`}
    ${!g && html`<section class="empty"><h2>איזו מטחנה יש לך?</h2><p>הבחירה קובעת את מספר הטחינה ואת גודל השינויים.</p><a class="btn" href="#/settings">בחירת מטחנה</a></section>`}
    ${!coffee && html`<section class="empty"><h2>איזה קפה חולטים?</h2><p>אחרי הוספת קפה יופיע כאן מתכון מלא.</p><a class="btn ${g ? '' : 'quiet'}" href="#/coffee/new">הוספת קפה</a></section>`}
    ${list.length ? html`<div class="picker" role="radiogroup" aria-label="בחירת קפה">${list.map((c) => html`<button role="radio" aria-checked="${c === coffee}" class="bean ${c === coffee ? 'on' : ''}" data-act="pick" data-id="${c.id}"><b>${c.name}</b><small>${coffeeSub(c) || ROASTS[c.roast].label}</small>${badge(fresh(c))}</button>`)}<a class="bean add" href="#/coffee/new">+ קפה חדש</a></div>` : ''}
    ${s && html`${stepper({ name: 'dose', label: 'כמות קפה', value: `${num1(S.settings.dose)} ג׳`, hint: S.settings.dose > 30 ? 'הרבה למשפך בגודל 02' : S.settings.dose < 12 ? 'מעט למשפך בגודל 02' : null })}
      ${['first', 'locked', 'hold'].includes(s.mode) ? '' : adviceView(s, g)}
      <section class="card">${recipeView(draft.core, target, g)}
        ${edited && html`<p class="note warn">המתכון שונה ידנית. אם משתנה יותר מדבר אחד, יהיה קשה לדעת מה השפיע.</p>`}
        ${draft.editing ? html`<div class="edit">${grindStepper(g, draft.core, 'טחינה')}${coreEditor(draft.core, ['dose'])}<button class="btn quiet" data-act="reset-core">חזרה להמלצה</button></div>` : html`<button class="btn quiet" data-act="edit-core">שינוי ידני</button>`}
      </section>
      ${['first', 'locked', 'hold'].includes(s.mode) ? adviceView(s, g) : ''}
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
  if (!b) { go('#/'); return html``; }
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
  let last = elapsed() - 0.01, count = null;
  device.keepAwake((ok) => { const el = $('#awake'); if (el) el.textContent = ok ? 'המסך יישאר דלוק' : 'המסך עלול לכבות. כדאי לגעת בו מדי פעם'; });
  const tick = () => {
    if (!$('#timer') || !S.active) return stopTicker();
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
    $('#clock').textContent = t < 0 ? String(Math.ceil(-t)) : mmss(Math.floor(t));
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
const emptyTaste = () => ({ ...Object.fromEntries(ATTRS.map((k) => [k, 0])), score: null });

function tasteScreen(id, cool) {
  const b = brewById(id);
  if (!b) { go('#/'); return html``; }
  const key = `${cool ? 'cool' : 'taste'}|${id}`;
  if (draft?.key !== key && S.taste?.key === key) draft = S.taste;
  if (draft?.key !== key) {
    const src = cool ? b.tasting?.cool : b.tasting;
    draft = { screen: 'taste', key, id, cool, taste: { ...emptyTaste(), ...(src || {}) }, core: { ...b.actual }, time: b.actualTime, tags: [...(b.tasting?.tags || [])], notes: b.tasting?.notes || '', more: false };
    delete draft.taste.cool;
  }
  const g = grinderOf(b.grinderId), c = coffeeById(b.coffeeId);
  const chip = (k) => html`<button class="chip ${draft.tags.includes(k) ? 'on' : ''}" aria-pressed="${draft.tags.includes(k)}" data-act="tag" data-tag="${k}">${say.TAGS[k]}</button>`;
  return html`${header(cool ? 'דירוג אחרי שהתקרר' : 'איך הקפה?', { back: b.tasting ? `#/brew/${id}` : '#/' })}<main class="taste">
    <p class="sub">${c?.name}${cool ? ' · הדירוג ישוקלל עם הקודם' : ''}</p>
    ${!cool && g && html`<div class="used">${grindStepper(g, draft.core, 'הטחינה שהשתמשתי בה', Math.abs((b.planned?.grind ?? draft.core.grind) - draft.core.grind) > 1e-6 ? `ההמלצה הייתה ${formatGrind(g, b.planned.grind)}` : unitWord(g))}</div>`}
    ${tasteSliders(draft.taste)}
    ${!cool && html`<h3>מה מרגישים?</h3><div class="chips">${Object.keys(say.TAGS).filter((k) => !say.DEFECT_TAGS.includes(k)).map(chip)}</div><div class="chips defects">${say.DEFECT_TAGS.map(chip)}</div>
    <details ${draft.more ? html`open` : ''} data-more><summary>עוד דברים שהיו שונים מהמתכון</summary>
      ${stepper({ name: 'time', label: 'זמן בפועל', value: draft.time == null ? 'לא נמדד' : mmss(draft.time), hint: `יעד ${mmss(b.target.min)}–${mmss(b.target.max)}` })}${coreEditor(draft.core)}</details>
    <label class="field"><span>הערות</span><textarea rows="2" data-input="notes" maxlength="500">${draft.notes}</textarea></label>`}
  </main><div class="cta"><button class="btn big" data-act="save-taste">שמירה</button></div>`;
}

async function saveTaste() {
  const b = brewById(draft.id), coffee = coffeeById(b.coffeeId);
  if (draft.taste.score == null) { toast('חסר ציון כללי'); $('[data-slider=score]').scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
  const values = Object.fromEntries([...ATTRS, 'score'].map((k) => [k, draft.taste[k]]));
  let next;
  if (draft.cool) next = { ...b, tasting: { ...b.tasting, cool: values } };
  else next = { ...b, actual: { ...draft.core }, actualTime: draft.time, target: targetFix(b, draft.core, coffee), tasting: { ...values, tags: draft.tags, notes: draft.notes.trim(), answers: {}, cool: b.tasting?.cool, ratedAt: b.tasting?.ratedAt ?? Date.now() } };
  const q = isPerfect(next.tasting) ? null : diagnoseBrew(next, coffee.roast).question;
  if (q && !(draft.cool && next.tasting.answers?.[q])) {
    const Q = say.QUESTION_TEXT[q];
    const a = await sheet({ title: Q.q, buttons: [...Object.entries(Q.a).map(([value, label]) => ({ value, label })), { label: 'לא ברור לי', value: 'unsure', style: 'quiet' }] });
    if (!a) return; // closed without answering: stay on the rating
    if (a !== 'unsure') next.tasting.answers = { ...next.tasting.answers, [q]: a };
  }
  clearTimeout(tasteTimer);
  await persist({ brews: [next], coffees: [updateLock(coffee, next)], kv: { taste: null } });
  S.taste = null;
  navigator.storage?.persist?.().catch(() => {});
  draft = null;
  location.replace(`#/brew/${next.id}`);
}
/** The target only moves when dose, bloom or number of pours were corrected. */
function targetFix(b, core, coffee) {
  const f = filterOf(b.filterId), d = targetTime(core, coffee.roast, f).min - targetTime(b.actual, coffee.roast, f).min;
  return { min: b.target.min + d, max: b.target.max + d };
}

function brewDetail(id) {
  const b = brewById(id);
  if (!b) { go('#/history'); return html``; }
  const c = coffeeById(b.coffeeId), g = grinderOf(b.grinderId), latest = brewsOf(b.coffeeId).find(isRated)?.id === id;
  S.draftCoffee = c;
  const locked = c.locked?.brewId === id, d = b.tasting && say.detectedText(diagnoseBrew(b, c.roast));
  const bars = (t) => html`<div class="bars">${ATTRS.map((k) => html`<div><span>${say.ATTR_LABEL[k]}</span><i class="axis"><u class="${Math.abs(t[k]) <= DEAD_ZONE ? 'ok' : ''}" style="inset-inline-start:${50 + t[k] * 4.6}%"></u></i><small>${LEVEL(t[k])}</small></div>`)}</div>`;
  const s = latest && suggestionFor(c, b.actual.dose);
  return html`${header(c.name, { back: '#/history' })}<main>
    <p class="sub">${dateText(b.createdAt)}${b.ageDays != null ? ` · ${b.ageDays} ימים מהקלייה` : ''}</p>
    ${locked && html`<section class="advice locked"><h2>נשמר כמתכון שלי</h2><p>${c.locked.manual ? 'בחרת במתכון הזה.' : 'ציון גבוה וכל המדדים בדיוק נכון.'} בפעם הבאה הוא יופיע כמו שהוא, בלי שינויים.</p></section>`}
    ${b.tasting ? html`<section class="card"><div class="score"><strong>${ltr(num1(b.tasting.score))}</strong><span>${d.title}</span></div>${bars(b.tasting)}
      ${b.tasting.cool && html`<h3>אחרי שהתקרר: ${ltr(num1(b.tasting.cool.score))}</h3>${bars(b.tasting.cool)}`}
      ${b.tasting.tags?.length ? html`<p class="evidence">${b.tasting.tags.map((t) => html`<span>${say.TAGS[t] || t}</span>`)}</p>` : ''}${b.tasting.notes && html`<p>${b.tasting.notes}</p>`}
      ${!b.tasting.cool && html`<a class="btn quiet" href="#/cool/${id}">דירוג שני אחרי שהתקרר</a>`}</section>` : html`<a class="btn big" href="#/taste/${id}">דירוג</a>`}
    ${s && !locked && g && html`<h3 class="next">בחליטה הבאה</h3>${adviceView(s, grinderOf(S.settings.grinderId) || g)}`}
    <section class="card">${g ? recipeView(b.actual, b.target, g) : html`<p>המטחנה של החליטה הזו כבר לא קיימת.</p>`}
      <p class="sub">זמן בפועל: ${b.actualTime == null ? 'לא נמדד' : ltr(mmss(b.actualTime))} · ${filterOf(b.filterId).name}</p></section>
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
    ${list.map((c) => html`<section class="group"><h2>${c.name}</h2>${brewsOf(c.id).map((b) => { const g = grinderOf(b.grinderId); return html`<a class="row" href="#/brew/${b.id}"><span class="rscore">${b.tasting ? ltr(num1(effectiveTaste(b.tasting).score)) : '–'}</span><span><b>${b.tasting ? say.KIND_TITLE[diagnoseBrew(b, c.roast).kind] : 'לא דורג'}</b><small>${dateText(b.createdAt)} · טחינה ${g ? ltr(formatGrind(g, b.actual.grind)) : '–'} · ${ltr(`${b.actual.temp}°`)}${b.actualTime != null ? html` · ${ltr(mmss(b.actualTime))}` : ''}</small></span>${c.locked?.brewId === b.id ? html`<em class="star">המתכון שלי</em>` : ''}</a>`; })}
      <button class="btn quiet" data-act="copy" data-id="${c.id}">העתקת סיכום ל־Claude</button></section>`)}
  </main>${tabs('history')}`;
}

// ----- settings -----
function settingsScreen() {
  const st = S.settings, g = grinderOf(st.grinderId), f = filterOf(st.filterId), t = st.thresholds;
  const opt = (x) => html`<option value="${x.id}" ${x.id === st.grinderId ? html`selected` : ''}>${x.name}</option>`;
  const custom = g && st.customGrinders.some((x) => x.id === g.id);
  const active = S.coffees.filter((c) => !c.archived), archived = S.coffees.filter((c) => c.archived);
  const row = (c) => html`<a class="row" href="#/coffee/${c.id}"><span><b>${c.name}</b><small>${coffeeSub(c) || ROASTS[c.roast].label}</small></span>${badge(fresh(c))}</a>`;
  return html`${header('הגדרות', { back: '#/' })}<main>
  <section class="group"><h2>מטחנה</h2>
    <label class="field"><span>הדגם שלי</span><select data-change="grinder"><option value="" ${g ? '' : html`selected`} disabled>בחירה מהרשימה</option>
      <optgroup label="ידניות">${GRINDERS.filter((x) => x.type === 'hand').map(opt)}</optgroup><optgroup label="חשמליות">${GRINDERS.filter((x) => x.type === 'electric').map(opt)}</optgroup>
      ${st.customGrinders.length ? html`<optgroup label="שהוספתי">${st.customGrinders.map(opt)}</optgroup>` : ''}<option value="__new">אחרת, הזנה ידנית…</option></select></label>
    ${g && html`<div class="ginfo"><p>${KIND_LABEL[g.kind]}. טווח V60: <b>${ltr(`${formatGrind(g, g.min)}–${formatGrind(g, g.max)}`)}</b>. שינוי מומלץ: <b>${ltr(formatGrind({ ...g, notation: null }, g.notation === 'thirds' ? Math.round(grindStep(g) * 3) : grindStep(g)))}</b>${g.notation === 'thirds' ? ' נקישות' : ''}.</p>
      <p><span class="src ${custom || g.corrected ? 'mine' : g.status}">${custom ? 'הוזן ידנית' : g.corrected ? 'תוקן ידנית' : g.status === 'official' ? 'לפי היצרן' : g.status === 'start' ? 'נקודת התחלה לפי היצרן' : 'הערכה'}</span>${(g.sources || []).filter((s) => /^https:\/\//.test(s.url)).map((s) => html` <a href="${s.url}" target="_blank" rel="noopener">${s.title}</a>`)}</p>
      ${g.note ? html`<p class="note">${text(g.note)}</p>` : ''}
      <a class="btn quiet" href="#/grinder/${g.id}">תיקון הערכים</a></div>`}</section>
  <section class="group"><h2>פילטרים</h2>
    <label class="field"><span>הנייר שלי</span><select data-change="filter">${[...FILTERS, ...st.customFilters].map((x) => html`<option value="${x.id}" ${x.id === f.id ? html`selected` : ''}>${x.name}</option>`)}<option value="__new">אחר, הזנה ידנית…</option></select></label>
    <label class="field"><span>מהירות זרימה (הערכה, אפשר לתקן)</span><select data-change="flow">${Object.entries(FLOW).map(([k, v]) => html`<option value="${k}" ${k === f.flow ? html`selected` : ''}>${v.label}</option>`)}</select></label></section>
  <section class="group"><h2>הקפה שלי</h2>${active.map(row)}<a class="btn quiet" href="#/coffee/new">הוספת קפה</a>
    ${archived.length ? html`<details><summary>בארכיון (${archived.length})</summary>${archived.map(row)}</details>` : ''}
    <details ${draft?.thOpen ? html`open` : ''}><summary>סימון טריות לפי ימים מהקלייה</summary>
      <form data-form="thresholds" class="th">${[['green', 'בשיא, מיום'], ['yellow', 'מתיישנים, מיום'], ['red', 'ישנים, מיום']].map(([k, l]) => html`<label class="field"><span><i class="dot ${k}"></i>${l}</span><input name="${k}" type="number" inputmode="numeric" min="1" value="${t[k]}" required></label>`)}<p class="note">לפני כן הפולים מסומנים ״נחים״.</p><button class="btn quiet">שמירת הסימון</button></form></details></section>
  <section class="group"><h2>גיבוי</h2><p>${st.lastBackup ? `גיבוי אחרון: ${dateText(st.lastBackup)}.` : 'עוד לא נוצר גיבוי.'} מחיקת האפליקציה מהמסך עלולה למחוק גם את הנתונים.</p>
    <button class="btn" data-act="export">ייצוא גיבוי</button><button class="btn quiet" data-act="import">שחזור מגיבוי</button><input type="file" id="file" accept="application/json,.json" hidden></section>
  </main>`;
}

function grinderScreen(id) {
  const isNew = id === 'new', g = isNew ? null : grinderOf(id);
  if (!isNew && !g) { go('#/settings'); return html``; }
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

function coffeeScreen(id) {
  const c = id === 'new' ? { roast: 'light' } : coffeeById(id);
  if (!c) { go('#/settings'); return html``; }
  const max = isoDay(new Date());
  const inp = (name, label, list) => html`<label class="field"><span>${label}</span><input name="${name}" value="${c[name] ?? ''}" maxlength="80" ${name === 'name' ? html`required` : ''} ${list ? html`list="${name}-l"` : ''}>${list && html`<datalist id="${name}-l">${list.map((x) => html`<option value="${x}">`)}</datalist>`}</label>`;
  return html`${header(id === 'new' ? 'קפה חדש' : 'עריכת קפה', { back: id === 'new' ? '#/' : '#/settings' })}<main><form data-form="coffee" data-id="${id}">
    ${inp('name', 'שם')}${inp('roaster', 'בית קלייה')}${inp('origin', 'מקור')}${inp('process', 'עיבוד', ['שטוף', 'טבעי', 'האני', 'אנאירובי'])}
    <fieldset class="seg"><legend>דרגת קלייה</legend>${Object.entries(ROASTS).map(([k, r]) => html`<label><input type="radio" name="roast" value="${k}" ${c.roast === k ? html`checked` : ''}><span>${r.label}</span></label>`)}</fieldset>
    <label class="field"><span>תאריך קלייה</span><input name="roastDate" type="date" max="${max}" value="${c.roastDate ?? ''}"></label>
    <label class="field"><span>הערות</span><textarea name="notes" rows="3" maxlength="500">${c.notes ?? ''}</textarea></label>
    <button class="btn big">שמירה</button></form>
    ${id !== 'new' ? html`<div class="stack">${brewsOf(id).length ? html`<a class="btn quiet" href="#/history/${id}">החליטות של הקפה הזה</a>` : ''}<button class="btn quiet" data-act="archive" data-id="${id}">${c.archived ? 'החזרה מהארכיון' : 'נגמר, להעביר לארכיון'}</button><button class="btn danger" data-act="del-coffee" data-id="${id}">מחיקת הקפה</button></div>` : ''}</main>`;
}

// ---------- routing ----------
let lastRoute = null;
function route({ keepScroll = false } = {}) {
  const [, name = '', id] = location.hash.split('/');
  if (S.active && name !== 'timer') { location.replace('#/timer'); return; }
  if (ticker) stopTicker();
  const y = window.scrollY, same = lastRoute === location.hash;
  const view = { '': brewScreen, timer: timerScreen, taste: () => tasteScreen(id, false), cool: () => tasteScreen(id, true), brew: () => brewDetail(id), history: () => historyScreen(id), settings: settingsScreen, grinder: () => grinderScreen(id), coffee: () => coffeeScreen(id) }[name] || brewScreen;
  document.body.dataset.screen = name || 'home';
  app.innerHTML = view();
  lastRoute = location.hash;
  window.scrollTo(0, keepScroll || same ? y : 0);
  if (name === 'timer') startTicker();
  if (name === 'taste' || name === 'cool') bindSliders(app, (k, v) => { draft.taste[k] = v; keepTaste(); return k === 'score' ? SCORE(v) : LEVEL(v); });
  $('.bean.on')?.scrollIntoView({ block: 'nearest', inline: 'center' });
}
const refresh = () => route({ keepScroll: true });

// ---------- actions ----------
const actions = {
  pick: async (el) => { await saveSettings({ coffeeId: el.dataset.id }); refresh(); },
  step: async (el) => {
    const { name, dir } = el.dataset, d = +dir;
    if (draft?.screen === 'brew' && name === 'dose') { await saveSettings({ dose: Math.min(LIMITS.dose[1], Math.max(LIMITS.dose[0], S.settings.dose + d * 0.5)) }); }
    else if (name === 'time') draft.time = draft.time == null ? brewById(draft.id).target.min : Math.max(30, draft.time + d * 5);
    else stepCore(draft.core, grinderOf(draft.screen === 'taste' ? brewById(draft.id).grinderId : S.settings.grinderId), name, d);
    if (draft?.screen === 'brew' && name !== 'dose') draft.touched = true;
    keepTaste(); refresh();
  },
  type: async () => { const g = grinderOf(draft.screen === 'taste' ? brewById(draft.id).grinderId : S.settings.grinderId), v = await typeGrind(g, draft.core.grind); if (v != null) { draft.core.grind = v; draft.touched = true; keepTaste(); refresh(); } },
  'edit-core': () => { draft.editing = true; refresh(); },
  'reset-core': () => { draft = null; refresh(); },
  explore: async () => { const c = S.draftCoffee; await persist({ coffees: [{ ...c, exploring: true }] }); await saveSettings({ coffeeId: c.id }); draft = null; if (location.hash.startsWith('#/brew/')) go('#/'); else refresh(); },
  unexplore: async () => { await persist({ coffees: [{ ...S.draftCoffee, exploring: false }] }); draft = null; refresh(); },
  start: async () => { device.unlockAudio(); const brew = newBrew(); await persist({ kv: { active: { brew, startedAt: Date.now() + 3000 } } }); go('#/timer'); },
  'skip-timer': async () => { const brew = newBrew(); await persist({ brews: [brew] }); go(`#/taste/${brew.id}`); },
  'cancel-brew': async () => { if (!(await sheet({ title: 'לבטל את החליטה?', buttons: [{ label: 'ביטול החליטה', value: true, style: 'danger' }, { label: 'להמשיך לחלוט', style: 'quiet' }] }))) return; stopTicker(); await persist({ kv: { active: null } }); go('#/'); },
  stop: async () => {
    const { brew, startedAt } = S.active, t = Math.round((Date.now() - startedAt) / 1000);
    // Left running for a long time: the measured time is meaningless.
    const done = { ...brew, createdAt: startedAt, actualTime: t > 1200 ? null : t };
    await persist({ brews: [done], kv: { active: null } });
    stopTicker(); location.replace(`#/taste/${brew.id}`);
  },
  tag: (el) => { const k = el.dataset.tag, on = !draft.tags.includes(k); draft.tags = on ? [...draft.tags, k] : draft.tags.filter((x) => x !== k); el.classList.toggle('on', on); el.setAttribute('aria-pressed', on); keepTaste(); },
  sound: () => device.unlockAudio(),
  update: () => { updating = true; S.update.postMessage('skipWaiting'); },
  'save-taste': saveTaste,
  lock: async (el) => { const b = brewById(el.dataset.id), c = coffeeById(b.coffeeId); await persist({ coffees: [{ ...c, locked: lockFrom(b, true), exploring: false }] }); draft = null; refresh(); toast('נשמר כמתכון שלי'); },
  copy: async (el) => {
    const c = coffeeById(el.dataset.id);
    const t = buildSummary({ coffee: c, brews: brewsOf(c.id), grinder: grinderOf(S.settings.grinderId), filter: filterOf(S.settings.filterId), suggestion: suggestionFor(c), ageDays: ageInDays(c.roastDate), getGrinder: grinderOf, getFilter: filterOf });
    toast((await device.copyText(t)) ? 'הסיכום הועתק. אפשר להדביק ב־Claude' : 'ההעתקה נכשלה');
  },
  'del-brew': async (el) => { const b = brewById(el.dataset.id); if (!(await sheet({ title: 'למחוק את החליטה?', body: 'ההצעות יחושבו מחדש בלעדיה.', buttons: [{ label: 'מחיקה', value: true, style: 'danger' }, { label: 'ביטול', style: 'quiet' }] }))) return; const c = unlockIfDeleted(coffeeById(b.coffeeId), b.id); await store.removeBrew(b.id, c); putLocal(S.coffees, c); S.brews = S.brews.filter((x) => x.id !== b.id); draft = null; location.replace('#/history'); },
  archive: async (el) => { const c = coffeeById(el.dataset.id); await persist({ coffees: [{ ...c, archived: !c.archived }] }); toast(c.archived ? 'הקפה חזר לרשימה' : 'הקפה עבר לארכיון'); go('#/settings'); },
  'del-coffee': async (el) => { const c = coffeeById(el.dataset.id), n = brewsOf(c.id).length; if (!(await sheet({ title: `למחוק את ${c.name}?`, body: n ? `יימחקו גם ${n} חליטות. אפשר להעביר לארכיון במקום.` : '', buttons: [{ label: 'מחיקה', value: true, style: 'danger' }, { label: 'ביטול', style: 'quiet' }] }))) return; await store.removeCoffee(c.id, brewsOf(c.id).map((b) => b.id)); S.coffees = S.coffees.filter((x) => x.id !== c.id); S.brews = S.brews.filter((b) => b.coffeeId !== c.id); draft = null; go('#/settings'); },
  'reset-grinder': async (el) => { const o = { ...S.settings.grinderOverrides }; delete o[el.dataset.id]; await saveSettings({ grinderOverrides: o }); draft = null; go('#/settings'); },
  'del-grinder': async (el) => { const id = el.dataset.id; if (S.brews.some((b) => b.grinderId === id)) { toast('יש חליטות עם המטחנה הזו, ולכן אי אפשר למחוק אותה'); return; } await saveSettings({ customGrinders: S.settings.customGrinders.filter((g) => g.id !== id), grinderId: S.settings.grinderId === id ? null : S.settings.grinderId }); draft = null; go('#/settings'); },
  export: async () => {
    const now = new Date(), name = `v60-backup-${isoDay(now)}.json`;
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
  const k = e.target.dataset?.change;
  if (k) { await changes[k](e.target.value); return; }
  if (e.target.id === 'file' && e.target.files[0]) {
    try {
      const data = parseBackup(await e.target.files[0].text());
      const ok = await sheet({ title: 'לשחזר מהגיבוי?', body: `בקובץ יש ${data.coffees.length} סוגי קפה ו־${data.brews.length} חליטות. הם יחליפו את כל מה ששמור עכשיו באפליקציה.`, buttons: [{ label: 'שחזור והחלפה', value: true }, { label: 'ביטול', style: 'quiet' }] });
      if (ok) { const settings = { ...DEFAULTS, ...data.settings }; await store.replaceAll({ ...data, settings }); Object.assign(S, { coffees: data.coffees, brews: data.brews, settings, active: null, taste: null }); draft = null; toast('הגיבוי שוחזר'); }
    } catch (err) { toast(err.message || 'השחזור נכשל'); }
    refresh();
  }
});
app.addEventListener('input', (e) => { if (e.target.dataset?.input === 'notes') { draft.notes = e.target.value; keepTaste(); } });
app.addEventListener('toggle', (e) => { if (e.target.dataset && 'more' in e.target.dataset && draft) draft.more = e.target.open; }, true);

const forms = {
  coffee: async (f, id) => {
    const old = id === 'new' ? { id: uid(), createdAt: Date.now(), archived: false, locked: null, exploring: false } : coffeeById(id);
    const v = Object.fromEntries([...new FormData(f)].map(([k, x]) => [k, x.trim()]));
    if (!v.name) { toast('חסר שם לקפה'); return; }
    if (v.roastDate && ageInDays(v.roastDate) < 0) { toast('תאריך הקלייה עוד לא הגיע'); return; }
    await persist({ coffees: [{ ...old, ...v }] });
    if (id === 'new') await saveSettings({ coffeeId: old.id });
    draft = null; go(id === 'new' ? '#/' : '#/settings');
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
    draft = null; go('#/settings');
  },
};
app.addEventListener('submit', async (e) => { e.preventDefault(); const f = e.target, b = $('button:not([type])', f); if (b) b.disabled = true; try { await forms[f.dataset.form](f, f.dataset.id); } catch (err) { console.error(err); } finally { if (b) b.disabled = false; } });
window.addEventListener('hashchange', () => { document.querySelector('dialog[open]')?.close(); route(); });

// A new day or a return from the background: refresh ages, never while typing or timing.
// Any touch on the timer turns the sound back on after iOS restarted the app.
app.addEventListener('pointerdown', () => { if (ticker && !device.audioReady()) device.unlockAudio(); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') { keepTaste(true); return; }
  if (!location.hash.split('/')[1]) refresh();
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
    const [coffees, brews, settings, active, taste] = await Promise.all([store.all('coffees'), store.all('brews'), store.get('settings'), store.get('active'), store.get('taste')]);
    Object.assign(S, { coffees, brews, settings: { ...DEFAULTS, ...settings }, active: active || null, taste: taste || null });
  } catch (e) {
    console.error(e);
    app.innerHTML = html`<main><section class="empty"><h2>אי אפשר לפתוח את הנתונים</h2><p>הנתונים לא נמחקו. כדאי לסגור את האפליקציה לגמרי ולפתוח שוב.</p><button class="btn" data-act="reload">ניסיון נוסף</button></section></main>`;
    return;
  }
  route();
}
await boot();
registerWorker().catch((e) => console.warn('service worker', e));
