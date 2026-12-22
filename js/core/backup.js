// Backup file format and validation.
import { ATTRS } from './engine.js';
import { DEFAULT_THRESHOLDS, validThresholds } from './freshness.js';
import { validateGrinder, KIND_LABEL } from './grinders.js';
import { ROASTS, LIMITS } from './recipe.js';
import { FLOW } from './filters.js';

export const SCHEMA = 1;

export const makeBackup = ({ coffees, brews, settings }, now = new Date()) => ({ app: 'v60', schema: SCHEMA, exportedAt: now.toISOString(), settings, coffees, brews });

const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const isId = (v) => typeof v === 'string' && v.length > 0 && v.length < 100;
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

const okCore = (c) => isObj(c) && num(c.dose, 1, 200) && num(c.ratio, 5, 30) && num(c.temp, 50, 100) && num(c.grind, 0, 5000)
  && num(c.bloomMult, 0, 10) && num(c.bloomTime, 0, 600) && num(c.pours, 1, 10) && Number.isInteger(c.pours)
  && Number.isInteger(c.split) && num(c.split, ...LIMITS.split);
const okTaste = (t) => isObj(t) && ATTRS.every((k) => num(t[k], -10, 10)) && num(t.score, 1, 10)
  && (t.cool == null || okTaste(t.cool)) && (t.tags == null || Array.isArray(t.tags)) && (t.answers == null || isObj(t.answers));
const okTarget = (t) => isObj(t) && num(t.min, 0, 3600) && num(t.max, 0, 3600);
const okLock = (l) => l == null || (isObj(l) && okCore(l.core) && okTarget(l.target) && isId(l.grinderId));
const okCoffee = (c) => isObj(c) && isId(c.id) && typeof c.name === 'string' && c.name.trim() && Object.hasOwn(ROASTS, c.roast) && okLock(c.locked);
const okBrew = (b) => isObj(b) && isId(b.id) && isId(b.coffeeId) && num(b.createdAt, 0, 1e14) && isId(b.grinderId) && isId(b.filterId)
  && okCore(b.actual) && (b.planned == null || okCore(b.planned)) && okTarget(b.target)
  && (b.actualTime == null || num(b.actualTime, 0, 7200)) && (b.ageDays == null || num(b.ageDays, -1e4, 1e5)) && (b.tasting == null || okTaste(b.tasting));

function cleanSettings(s) {
  if (!isObj(s)) return {};
  const out = { ...s };
  out.customGrinders = (Array.isArray(s.customGrinders) ? s.customGrinders : []).filter((g) => isObj(g) && isId(g.id) && typeof g.name === 'string' && Object.hasOwn(KIND_LABEL, g.kind) && !validateGrinder(g));
  out.customFilters = (Array.isArray(s.customFilters) ? s.customFilters : []).filter((f) => isObj(f) && isId(f.id) && typeof f.name === 'string' && Object.hasOwn(FLOW, f.flow));
  if (!isObj(s.thresholds) || !validThresholds(s.thresholds)) out.thresholds = { ...DEFAULT_THRESHOLDS };
  out.grinderOverrides = Object.fromEntries(Object.entries(isObj(s.grinderOverrides) ? s.grinderOverrides : {})
    .filter(([, o]) => isObj(o) && ['min', 'max', 'step'].every((k) => o[k] == null || num(o[k], 0.001, 5000)) && (o.min == null || o.max == null || o.min < o.max))
    .map(([id, o]) => [id, Object.fromEntries(['min', 'max', 'step'].filter((k) => o[k] != null).map((k) => [k, o[k]]))]));
  out.filterFlow = Object.fromEntries(Object.entries(isObj(s.filterFlow) ? s.filterFlow : {}).filter(([, v]) => Object.hasOwn(FLOW, v)));
  if (!num(s.dose, ...LIMITS.dose)) delete out.dose;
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
  return { coffees: d.coffees, brews: d.brews, settings: cleanSettings(d.settings) };
}
