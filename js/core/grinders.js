// Grinder catalogue and grind-number maths.
//
// A grind setting is always ONE number in the grinder's own units.
//   unit      smallest real adjustment, in those units (1 click, 0.1 number, 1/3 number...)
//   kind      'clicks' | 'stepped' (numbered dial with detents) | 'stepless'
//   min/max   V60 / pour-over range
//   start     optional starting point for a medium roast (default: middle of the range)
//   micron    burr movement per unit; micronEst = true when it is not from the manufacturer
//   status    'official' = range read in a manufacturer document
//             'start'    = the maker gives one starting point; the range around it is an estimate
//             'estimate' = anything else
//
// Every maker number below was read in the linked document.

const Z1 = 'https://1zpresso.coffee/grindsetting';
const Z1_IMG = 'https://1zpresso.coffee/wp-content/uploads/';
const KING_EXT = 'https://cdn.shopify.com/s/files/1/0294/5679/3675/files/Kingrinder_Manual_-_Exterior_Adjustment_-_V3.pdf';
const KING_INT = 'https://cdn.shopify.com/s/files/1/0294/5679/3675/files/Kingrinder_Manual_-_Interior_Adjustment_-_V2.pdf';
const NICHE = 'https://www.nichecoffee.co.uk/blogs/exploring-coffee/the-ultimate-grind-size-guide-for-niche-grinders';

const z1 = (id, name, img, extra) => ({
  id, name, type: 'hand', status: 'official',
  sources: [{ title: '1Zpresso – טבלת טחינה', url: Z1_IMG + img }, { title: '1Zpresso – גודל כל קליק', url: Z1 }],
  ...extra,
});

export const GRINDERS = [
  // ---- hand ----
  {
    id: 'comandante-c40', name: 'Comandante C40', type: 'hand', kind: 'clicks', unit: 1,
    min: 18, max: 35, start: 25, micron: 30, micronEst: true, status: 'official',
    sources: [{ title: 'Comandante – שאלות נפוצות', url: 'https://comandantegrinder.com/pages/faq' }],
    note: 'הטווח של היצרן הוא לכל סוגי הפור־אובר. נקודת ההתחלה (25) וגודל הקליק הם הערכה.',
  },
  {
    id: 'comandante-c40-redclix', name: 'Comandante C40 + Red Clix', type: 'hand', kind: 'clicks', unit: 1,
    min: 36, max: 70, start: 50, micron: 15, micronEst: true, status: 'estimate',
    sources: [{ title: 'Comandante – שאלות נפוצות', url: 'https://comandantegrinder.com/pages/faq' }],
    note: 'חושב ככפול מהטווח של C40 רגיל, כי ציר Red Clix מכפיל את מספר הקליקים.',
  },
  {
    id: 'timemore-c2', name: 'Timemore C2 / C2 Max', type: 'hand', kind: 'clicks', unit: 1,
    min: 18, max: 24, micron: 83, micronEst: true, status: 'official',
    sources: [{ title: 'Timemore – מדריך C2/C3', url: 'https://cdn.shopify.com/s/files/1/0406/3343/4269/files/Timemore_C2_C3_Bedienungsanleitung.pdf' }],
  },
  {
    id: 'timemore-c3', name: 'Timemore C3 / C3 Max', type: 'hand', kind: 'clicks', unit: 1,
    min: 13, max: 16, micron: 83, micronEst: true, status: 'official',
    sources: [{ title: 'Timemore – מדריך C2/C3', url: 'https://cdn.shopify.com/s/files/1/0406/3343/4269/files/Timemore_C2_C3_Bedienungsanleitung.pdf' }],
  },
  {
    id: 'timemore-x', name: 'Timemore Chestnut X', type: 'hand', kind: 'clicks', unit: 0.5,
    min: 13, max: 16, start: 15, stepUnits: 1, status: 'official',
    sources: [{ title: 'Timemore – מדריך Chestnut X', url: 'https://cdn.shopify.com/s/files/1/0642/9153/7138/files/Manual-Chestnut_X_20220425-2.pdf' }],
    note: 'תומכת בכוונון של חצי קליק.',
  },
  z1('1z-q', '1Zpresso Q / Q2 / Q Air', '2026/04/grind-setting_q_en_20260423.jpg', { kind: 'clicks', unit: 1, min: 54, max: 96, micron: 25, note: 'סיבוב מלא = 30 קליקים.' }),
  z1('1z-jx', '1Zpresso JX', '2020/09/JX-Grind-Setting-Reference-20200909.jpg', { kind: 'clicks', unit: 1, min: 66, max: 90, micron: 25, note: 'סיבוב מלא = 30 קליקים.' }),
  z1('1z-jxpro', '1Zpresso JX-Pro', '2020/09/JX-Pro-Grind-Setting-Reference-20200909.jpg', { kind: 'clicks', unit: 1, min: 128, max: 176, micron: 12.5, note: 'סיבוב מלא = 40 קליקים.' }),
  z1('1z-jmax', '1Zpresso J-Max', '2022/07/J-Max-Grind-setting-reference-20220721.jpg', { kind: 'clicks', unit: 1, min: 240, max: 300, micron: 8.8, note: 'סיבוב מלא = 90 קליקים.' }),
  z1('1z-jultra', '1Zpresso J-Ultra', '2023/11/J-Ultra-Grind-setting-reference-20231103-en.jpg', { kind: 'clicks', unit: 1, min: 270, max: 330, micron: 8, note: 'סיבוב מלא = 100 קליקים.' }),
  z1('1z-kmax', '1Zpresso K-Max / K-Plus / K-Pro', '2022/04/K-series-Grind-Setting-Reference-211129.jpg', { kind: 'stepped', unit: 0.1, min: 8, max: 9, micron: 22, note: 'כל קליק = 0.1 בחוגה.' }),
  z1('1z-kultra', '1Zpresso K-Ultra', '2022/10/Kultra-Grind-Setting-Reference-20221031.jpg', { kind: 'stepped', unit: 0.1, min: 8, max: 9, micron: 20, note: 'כל קליק = 0.1 בחוגה.' }),
  z1('1z-xultra', '1Zpresso X-Pro / X-Ultra', '2023/08/X-Ultra-Grind-setting-reference-20230802.jpg', { kind: 'clicks', unit: 1, min: 120, max: 160, micron: 12.5, note: 'סיבוב מלא = 60 קליקים.' }),
  z1('1z-zp6', '1Zpresso ZP6 Special', '2022/10/ZP6-special-Grind-Setting-Reference-20221031.jpg', { kind: 'stepped', unit: 0.1, min: 4, max: 5, micron: 22, note: 'כל קליק = 0.1 בחוגה.' }),
  {
    id: 'kingrinder-k6', name: 'KINGrinder K4 / K6', type: 'hand', kind: 'clicks', unit: 1,
    min: 60, max: 100, start: 85, micron: 16, micronEst: true, status: 'estimate',
    sources: [{ title: 'KINGrinder – מדריך K4/K6', url: KING_EXT }],
    note: 'היצרן מפרסם דרגות כלליות ולא טווח ל־V60: ‏60–90 בינוני־דק, 90–120 בינוני. הטווח כאן נגזר מהן.',
  },
  {
    id: 'kingrinder-k2', name: 'KINGrinder K0 / K1 / K2 / K3 / K5', type: 'hand', kind: 'clicks', unit: 1,
    min: 60, max: 90, start: 75, micron: 18, micronEst: true, status: 'estimate',
    sources: [{ title: 'KINGrinder – מדריך K0–K5', url: KING_INT }],
    note: 'היצרן מפרסם דרגות כלליות ולא טווח ל־V60: ‏60–80 בינוני־דק, 80–100 בינוני. הטווח כאן נגזר מהן.',
  },
  {
    id: 'kingrinder-p2', name: 'KINGrinder P1 / P2', type: 'hand', kind: 'clicks', unit: 1,
    min: 30, max: 50, stepUnits: 2, status: 'estimate', sources: [],
    note: 'הטווח לא אומת מול מסמך של היצרן. כדאי להשוות למדריך שמצורף למטחנה.',
  },
  {
    id: 'hario-skerton-pro', name: 'Hario Skerton Pro / Mini Slim Pro', type: 'hand', kind: 'clicks', unit: 1,
    min: 3, max: 7, stepUnits: 1, status: 'estimate',
    sources: [{ title: 'טבלת מטחנות Hario (כללית)', url: 'https://cdn.shopify.com/s/files/1/0530/5145/7703/files/Hario_Grinder_Side_by_Side_Comparison_Cheat_Sheet.pdf' }],
    note: 'המקורות סותרים זה את זה (2–8 קליקים). כל קליק גדול, ולכן ייתכן שעדיף לשנות קודם טמפרטורה.',
  },
  // ---- electric ----
  {
    id: 'baratza-encore', name: 'Baratza Encore', type: 'electric', kind: 'stepped', unit: 1, dialMin: 1, dialMax: 40,
    min: 13, max: 17, start: 15, stepUnits: 1, status: 'start',
    sources: [
      { title: 'Baratza – מדריך Encore 4.3', url: 'https://cdn.shopify.com/s/files/1/0197/6032/files/manual-encore-en-v4-3-120122.pdf' },
      { title: 'Baratza – מדריך Encore קודם', url: 'https://cdn.shopify.com/s/files/1/1656/1527/files/Encore-Manual.pdf' },
    ],
    note: 'היצרן נותן נקודת התחלה: 15 במדריך החדש, 13–14 בקודם. הקצה העליון (17) הוא הערכה.',
  },
  {
    id: 'baratza-encore-esp', name: 'Baratza Encore ESP', type: 'electric', kind: 'stepped', unit: 1, dialMin: 1, dialMax: 40,
    min: 22, max: 28, start: 25, stepUnits: 1, status: 'start',
    sources: [{ title: 'Baratza – מדריך Encore ESP', url: 'https://cdn.shopify.com/s/files/1/1656/1527/files/manual-encore-esp-v1-0-en.pdf' }],
    note: 'היצרן נותן נקודת התחלה אחת ל־V60: ‏25. הטווח סביבה הוא הערכה.',
  },
  {
    id: 'baratza-virtuoso-plus', name: 'Baratza Virtuoso+', type: 'electric', kind: 'stepped', unit: 1, dialMin: 1, dialMax: 40,
    min: 12, max: 18, start: 15, stepUnits: 1, status: 'start',
    sources: [{ title: 'Baratza – מדריך Virtuoso+', url: 'https://cdn.shopify.com/s/files/1/0197/6032/files/manual-virtuosoplus-en-v1-6.pdf' }],
    note: 'היצרן נותן נקודת התחלה אחת ל־V60: ‏15. הטווח סביבה הוא הערכה.',
  },
  {
    id: 'niche-zero', name: 'Niche Zero', type: 'electric', kind: 'stepless', unit: 1, dialMin: 0, dialMax: 100,
    min: 35, max: 45, status: 'official',
    sources: [{ title: 'Niche – מדריך טחינה', url: NICHE }],
  },
  {
    id: 'niche-duo', name: 'Niche Duo', type: 'electric', kind: 'stepless', unit: 1, dialMin: 0, dialMax: 100,
    min: 30, max: 45, status: 'official',
    sources: [{ title: 'Niche – מדריך טחינה', url: NICHE }],
  },
  {
    id: 'df64', name: 'DF64 / Turin DF64', type: 'electric', kind: 'stepless', unit: 1, dialMin: 0, dialMax: 90,
    min: 50, max: 80, micron: 10, micronEst: true, status: 'official',
    byRoast: { light: 55, medium: 65, dark: 75 },
    sources: [{ title: 'DFGrinders – טבלת טחינה', url: 'https://cdn.shopify.com/s/files/1/0774/3632/2009/files/1_DF64_Grind_Size_US.pdf' }],
  },
  {
    id: 'fellow-ode-2', name: 'Fellow Ode Gen 2', type: 'electric', kind: 'stepped', unit: 1 / 3, notation: 'thirds', dialMin: 1, dialMax: 11,
    min: 4, max: 7, start: 5, stepUnits: 1, status: 'estimate', sources: [],
    note: 'הטווח לא אומת מול המדריך של Fellow. 5.1 ו־5.2 הן שתי הנקישות שבין 5 ל־6. כדאי להשוות למדריך שמצורף למטחנה.',
  },
  {
    id: 'fellow-opus', name: 'Fellow Opus', type: 'electric', kind: 'stepped', unit: 0.25, dialMin: 1, dialMax: 11,
    min: 5, max: 8, start: 6, stepUnits: 1, status: 'estimate', sources: [],
    note: 'לא נמצא מקור רשמי. יש טבלה מודפסת בצד הפנימי של המכסה – כדאי להשוות ולתקן.',
  },
  {
    id: 'breville-sgp', name: 'Breville / Sage Smart Grinder Pro', type: 'electric', kind: 'stepped', unit: 1, dialMin: 1, dialMax: 60,
    min: 38, max: 50, start: 44, stepUnits: 2, status: 'estimate',
    sources: [{ title: 'Breville – מדריך BCG820', url: 'https://cdn.shopify.com/s/files/1/0487/2015/0691/files/Breville_ANZ-128875062-BCG820_ANZ_IB_B23_LR.pdf' }],
    note: 'היצרן מפרסם 31–45 לפרקולטור ו־46–54 למכונת פילטר, לא ל־V60. הטווח כאן נגזר מהם.',
  },
  {
    id: 'wilfa-uniform', name: 'Wilfa Uniform', type: 'electric', kind: 'stepped', unit: 1, dialMin: 1, dialMax: 41,
    min: 20, max: 28, start: 23, stepUnits: 1, status: 'estimate', sources: [],
    note: 'מבוסס על מידע של Square Mile, לא על מסמך של היצרן, ולא אומת.',
  },
  {
    id: 'oxo-brew', name: 'OXO Brew Conical Burr', type: 'electric', kind: 'stepped', unit: 0.5, dialMin: 1, dialMax: 15,
    min: 6, max: 10, stepUnits: 1, status: 'estimate', sources: [],
    note: 'הטווח לא אומת מול מדריך OXO. כדאי להשוות למדריך שמצורף למטחנה.',
  },
];

export const KIND_LABEL = { clicks: 'קליקים', stepped: 'חוגה עם נקישות', stepless: 'חוגה רציפה' };

/** Burr movement that a "one step" change aims for. Converted to real clicks per grinder. */
export const TARGET_STEP_MICRONS = 45;
/** For a strong flaw. Less than double, so coarse-clicking grinders do not overshoot. */
export const BIG_STEP_MICRONS = 80;

export const clean = (n) => Math.round(n * 1e4) / 1e4;

/** Nearest setting the grinder can physically hold. */
export function snapGrind(g, value) {
  return clean(Math.round(value / g.unit) * g.unit);
}

/** A step bigger than half the V60 range is a typing slip (20 instead of 2). */
const maxStep = (g) => Math.max(g.unit, clean(Math.floor((g.max - g.min) / 2 / g.unit + 1e-6) * g.unit));

/** Size of one recommended change, in the grinder's units; always a multiple of its real adjustment. */
export function grindStep(g, big = false) {
  let units;
  if (!(g.step > 0) && !g.stepUnits && g.micron > 0) units = Math.round((big ? BIG_STEP_MICRONS : TARGET_STEP_MICRONS) / g.micron);
  else {
    units = Math.max(1, g.step > 0 ? Math.round(Math.min(g.step, maxStep(g)) / g.unit) : g.stepUnits || Math.round((g.max - g.min) / 5 / g.unit));
    // Double for a strong flaw, unless one step is already a big part of the V60 range.
    if (big && (units * g.unit) / (g.max - g.min) < 0.15) units *= 2;
  }
  return clean(Math.max(1, units) * g.unit);
}

/** Hard limits for suggestions: a margin around the V60 range, never outside the dial. */
export function grindBounds(g) {
  const margin = Math.max(g.max - g.min, 5 * grindStep(g));
  const lo = Math.max(g.min - margin, g.dialMin ?? g.unit, g.unit);
  const hi = Math.min(g.max + margin, g.dialMax ?? Infinity);
  return { lo: clean(Math.ceil(lo / g.unit - 1e-6) * g.unit), hi: clean(Math.floor(hi / g.unit + 1e-6) * g.unit) };
}

export function clampGrind(g, value) {
  const { lo, hi } = grindBounds(g);
  return snapGrind(g, Math.min(hi, Math.max(lo, value)));
}

/** Starting grind: lighter roasts finer, darker roasts coarser, inside the V60 range. */
export function startGrind(g, roast) {
  if (g.byRoast?.[roast] != null) return snapGrind(g, g.byRoast[roast]);
  const range = g.max - g.min;
  const mid = g.start ?? g.min + range / 2;
  const shift = { light: -0.22, medium: 0, dark: 0.22 }[roast] ?? 0;
  return snapGrind(g, Math.min(g.max, Math.max(g.min, mid + shift * range)));
}

export function sameGrind(g, a, b) {
  return Math.abs(a - b) < g.unit * 0.5;
}

/** Keep the relative position in the V60 range when moving a recipe to another grinder. */
export function mapGrind(from, to, value) {
  if (!from || from.max <= from.min) return snapGrind(to, to.start ?? (to.min + to.max) / 2);
  const a = from.start ?? (from.min + from.max) / 2;
  const b = to.start ?? (to.min + to.max) / 2;
  return clampGrind(to, b + ((value - a) / (from.max - from.min)) * (to.max - to.min));
}

export function formatGrind(g, value) {
  if (value == null || Number.isNaN(value)) return '–';
  if (g.notation === 'thirds') {
    const units = Math.round(value * 3);
    const whole = Math.floor(units / 3);
    const rest = units - whole * 3;
    return rest ? `${whole}.${rest}` : `${whole}`;
  }
  const decimals = (String(clean(g.unit)).split('.')[1] || '').length;
  return decimals > 3 ? String(Number(Number(value).toFixed(3))) : Number(value).toFixed(decimals);
}

/** What the user may enter as "the grind I used": anything on the dial, but not a typing slip. */
export function grindEntryLimits(g) {
  return { lo: Math.max(g.unit, g.dialMin ?? 0), hi: g.dialMax ?? clean(g.max * 3) };
}

/** Parses typed input. Returns a snapped number, or null when it is not a valid setting. */
export function parseGrind(g, text) {
  const s = String(text).trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  if (g.notation === 'thirds') {
    const [w, r] = s.split('.');
    if (r != null && !/^[0-2]$/.test(r)) return null;
    return inEntryRange(g, clean(Number(w) + Number(r || 0) / 3));
  }
  return inEntryRange(g, snapGrind(g, Number(s)));
}

function inEntryRange(g, v) {
  const { lo, hi } = grindEntryLimits(g);
  return v >= lo - 1e-6 && v <= hi + 1e-6 ? v : null;
}

export const unitWord = (g) => (g.kind === 'clicks' ? 'קליקים' : 'בחוגה');

/** Checks user-entered grinder data. Returns an error string (Hebrew) or null. */
export function validateGrinder(g) {
  if (!g.name?.trim()) return 'חסר שם למטחנה';
  for (const k of ['unit', 'min', 'max']) if (!(Number.isFinite(g[k]) && g[k] > 0)) return 'המספרים צריכים להיות גדולים מאפס';
  if (g.max > 1500) return 'המספר גדול מדי';
  if (g.max <= g.min) return 'הקצה הגס צריך להיות גדול מהקצה הדק';
  if (g.unit > g.max - g.min) return 'הכוונון הקטן ביותר גדול מכל הטווח';
  if (g.step != null && !(g.step > 0)) return 'גודל הצעד צריך להיות גדול מאפס';
  if (g.step > maxStep(g) + 1e-6) return `גודל השינוי גדול מדי לטווח הזה. אפשר עד ${maxStep(g)}`;
  return null;
}

/** Resolves the selected grinder: catalogue or custom entry, plus the user's corrections. */
export function resolveGrinder(settings, id = settings?.grinderId) {
  const base = GRINDERS.find((g) => g.id === id) || (settings?.customGrinders || []).find((g) => g.id === id);
  if (!base) return null;
  const o = settings?.grinderOverrides?.[id];
  if (!o) return base;
  const merged = { ...base, ...o, corrected: true };
  if (o.min != null || o.max != null) {
    delete merged.byRoast;
    if (!(merged.start >= merged.min && merged.start <= merged.max)) delete merged.start;
  }
  return merged;
}
