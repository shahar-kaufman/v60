// Backup file format and validation.
import { ATTRS, QUESTIONS } from './engine.js';
import { DEFAULT_THRESHOLDS, validThresholds } from './freshness.js';
import { validateGrinder, KIND_LABEL } from './grinders.js';
import { ROASTS, LIMITS } from './recipe.js';
import { FLOW } from './filters.js';
import { cleanGoal } from './profile.js';

export const SCHEMA = 1;

export const makeBackup = ({ coffees, brews, settings }, now = new Date()) => ({ app: 'v60', schema: SCHEMA, exportedAt: now.toISOString(), settings, coffees, brews });

const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const isId = (v) => typeof v === 'string' && v.length > 0 && v.length < 100;
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

const okCore = (c) => isObj(c) && num(c.dose, 1, 200) && num(c.ratio, 5, 30) && num(c.temp, 50, 100) && num(c.grind, 0, 5000)
  && num(c.bloomMult, 0, 10) && num(c.bloomTime, 0, 600) && num(c.pours, 1, 10) && Number.isInteger(c.pours)
  && Number.isInteger(c.split) && num(c.split, ...LIMITS.split);
const okValues = (t) => isObj(t) && ATTRS.every((k) => num(t[k], -10, 10)) && num(t.score, 1, 10);
const okTaste = (t) => okValues(t) && (t.cool == null || okValues(t.cool)) && (t.tags == null || Array.isArray(t.tags)) && (t.answers == null || isObj(t.answers));
const okWindow = (t) => isObj(t) && num(t.min, 0, 3600) && num(t.max, 0, 3600);
const okTarget = (t) => okWindow(t) && (t.base == null || okWindow(t.base));
const okLock = (l) => l == null || (isObj(l) && okCore(l.core) && okTarget(l.target) && isId(l.grinderId));
const okCoffee = (c) => isObj(c) && isId(c.id) && typeof c.name === 'string' && c.name.trim() && Object.hasOwn(ROASTS, c.roast) && okLock(c.locked);
const okBrew = (b) => isObj(b) && isId(b.id) && isId(b.coffeeId) && num(b.createdAt, 0, 1e14) && isId(b.grinderId) && isId(b.filterId)
  && okCore(b.actual) && (b.planned == null || okCore(b.planned)) && okTarget(b.target)
  && (b.actualTime == null || num(b.actualTime, 0, 7200)) && (b.ageDays == null || num(b.ageDays, -1e4, 1e5)) && (b.tasting == null || okTaste(b.tasting));

// Small damage is repaired; everything in a valid record stays as it is.
const MAX_TEXT = 2000; // far above what the forms allow
function cleanText(o, keys) {
  const out = { ...o };
  for (const k of keys) if (o[k] != null) out[k] = typeof o[k] === 'string' ? o[k].slice(0, MAX_TEXT) : '';
  return out;
}
function cleanCoffee(c) {
  const out = cleanText(c, ['name', 'roaster', 'origin', 'process', 'notes', 'roastDate']);
  for (const k of ['since', 'exploringAt']) if (c[k] != null && !num(c[k], 0, 1e14)) delete out[k];
  if (out.locked) out.locked = keepGoal(out.locked);
  return keepGoal(out);
}
/** A goal is optional: a damaged one is dropped, and the rest stays. */
function keepGoal(o) {
  const { goal, ...out } = o, ok = cleanGoal(goal);
  return ok ? { ...out, goal: ok } : out;
}
function cleanBrew(b0) {
  const b = { ...b0 };
  if (b.ignoredTime != null && !num(b.ignoredTime, 0, 7200)) delete b.ignoredTime;
  if (b.skipped != null && typeof b.skipped !== 'boolean') delete b.skipped;
  if (!b.tasting) return b;
  const t = keepGoal(cleanText(b.tasting, ['notes']));
  if (t.cool) t.cool = Object.fromEntries([...ATTRS, 'score'].map((k) => [k, t.cool[k]]));
  if (t.tags) t.tags = t.tags.filter((x) => typeof x === 'string' && !(x in {}));
  if (t.answers) t.answers = Object.fromEntries(Object.entries(t.answers).filter(([q, a]) => Object.hasOwn(QUESTIONS, q) && QUESTIONS[q].includes(a)));
  return { ...b, tasting: t };
}
/** Only the fields the app itself writes; a step that is too big is dropped, not the whole grinder. */
function cleanGrinder(g) {
  if (!isObj(g)) return null;
  const { id, name, kind, unit, min, max, step } = g, out = { id, name, kind, unit, min, max, status: 'estimate', sources: [] };
  return step != null && !validateGrinder({ ...out, step }) ? { ...out, step } : out;
}

function cleanSettings(s) {
  if (!isObj(s)) return {};
  const out = { ...s };
  out.customGrinders = (Array.isArray(s.customGrinders) ? s.customGrinders : []).map(cleanGrinder).filter((g) => g && isId(g.id) && typeof g.name === 'string' && Object.hasOwn(KIND_LABEL, g.kind) && !validateGrinder(g));
  out.customFilters = (Array.isArray(s.customFilters) ? s.customFilters : []).filter((f) => isObj(f) && isId(f.id) && typeof f.name === 'string' && Object.hasOwn(FLOW, f.flow));
  if (!isObj(s.thresholds) || !validThresholds(s.thresholds)) out.thresholds = { ...DEFAULT_THRESHOLDS };
  out.grinderOverrides = Object.fromEntries(Object.entries(isObj(s.grinderOverrides) ? s.grinderOverrides : {})
    .filter(([, o]) => isObj(o) && ['min', 'max', 'step'].every((k) => o[k] == null || num(o[k], 0.001, 5000)) && (o.min == null || o.max == null || o.min < o.max))
    .map(([id, o]) => [id, Object.fromEntries(['min', 'max', 'step'].filter((k) => o[k] != null).map((k) => [k, o[k]]))]));
  out.filterFlow = Object.fromEntries(Object.entries(isObj(s.filterFlow) ? s.filterFlow : {}).filter(([, v]) => Object.hasOwn(FLOW, v)));
  if (!num(s.dose, ...LIMITS.dose)) delete out.dose;
  if (!num(s.lastBackup, 1, 1e14)) delete out.lastBackup;
  for (const k of ['grinderId', 'filterId', 'coffeeId']) if (!isId(s[k])) delete out[k];
  return out;
}

/** Parses a backup. Throws an Error with a Hebrew message; never returns partly valid data. */
export function parseBackup(text) {
  let d;
  try { d = JSON.parse(text); } catch { throw new Error('זה לא קובץ גיבוי תקין.'); }
  if (!isObj(d) || d.app !== 'v60' || !Array.isArray(d.coffees) || !Array.isArray(d.brews)) throw new Error('זה לא קובץ גיבוי של האפליקציה.');
  if (!(d.schema <= SCHEMA)) throw new Error('הגיבוי נוצר בגרסה חדשה יותר. צריך לעדכן את האפליקציה ולנסות שוב.');
  if (!d.coffees.every(okCoffee) || !d.brews.every(okBrew)) throw new Error('הקובץ פגום, ולכן לא שוחזר ממנו כלום.');
  const ids = new Set(d.coffees.map((c) => c.id));
  if (ids.size !== d.coffees.length || new Set(d.brews.map((b) => b.id)).size !== d.brews.length) throw new Error('הקובץ פגום, ולכן לא שוחזר ממנו כלום.');
  if (!d.brews.every((b) => ids.has(b.coffeeId))) throw new Error('בקובץ יש חליטות בלי קפה מתאים, ולכן לא שוחזר ממנו כלום.');
  return { coffees: d.coffees.map(cleanCoffee), brews: d.brews.map(cleanBrew), settings: cleanSettings(d.settings), exportedAt: Date.parse(d.exportedAt) || null };
}
