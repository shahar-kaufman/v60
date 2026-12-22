// What is printed on a bag of coffee: the request to Claude, reading its answer, and recognising a known coffee.
import { ageInDays } from './freshness.js';

/** Sent together with a photo of the bag. Says nothing about the user. */
export const BAG_PROMPT = `בצילום יש שקית קפה. צריך להחזיר רק את השורות הבאות, בתוך בלוק קוד אחד, בלי שום טקסט נוסף:

name:
roaster:
origin:
process:
roast:
roast date:
notes:

הסבר לשורות, לפי הסדר: שם הקפה, בית הקלייה, המקור, שיטת העיבוד, דרגת הקלייה, תאריך הקלייה, תווי הטעם שמודפסים על השקית.

כללים:
- להעתיק רק מה שמודפס על השקית. לא לנחש ולא להשלים ממקור אחר.
- מה שלא מודפס או לא קריא נשאר שורה ריקה, בלי הסבר.
- דרגת הקלייה היא אחת מהמילים light, medium, dark. אם היא לא מודפסת, השורה נשארת ריקה.
- תאריך הקלייה בצורה YYYY-MM-DD, ורק אם כתוב על השקית שזה תאריך הקלייה. לא תאריך אריזה ולא תאריך תפוגה.
- אם לא ברור מה היום ומה החודש, התאריך נשאר ריק.`;

const LABELS = {
  name: ['name', 'coffee', 'coffee name', 'שם', 'שם הקפה'],
  roaster: ['roaster', 'roastery', 'בית קלייה', 'בית הקלייה'],
  origin: ['origin', 'country', 'region', 'מקור', 'המקור', 'ארץ מקור'],
  process: ['process', 'processing', 'עיבוד', 'שיטת עיבוד', 'שיטת העיבוד'],
  roast: ['roast', 'roast level', 'קלייה', 'דרגת קלייה', 'דרגת הקלייה'],
  roastDate: ['roast date', 'roasted on', 'תאריך קלייה', 'תאריך הקלייה'],
  notes: ['notes', 'tasting notes', 'הערות', 'טעמים', 'תווי טעם', 'תווי הטעם'],
};
const FIELD = Object.fromEntries(Object.entries(LABELS).flatMap(([k, names]) => names.map((n) => [n, k])));
const ROAST = { light: 'light', medium: 'medium', dark: 'dark', 'light roast': 'light', 'medium roast': 'medium', 'dark roast': 'dark', 'בהירה': 'light', 'בהיר': 'light', 'בינונית': 'medium', 'בינוני': 'medium', 'כהה': 'dark' };
const PROCESS = { washed: 'שטוף', natural: 'טבעי', honey: 'האני', anaerobic: 'אנאירובי' }; // as the form suggests them
// "Nothing there", in the ways an answer may say it, also with more words after it.
const EMPTY = /^(?:[-–—?.]*|n\/?a|none|null|unknown|empty|ריק|ריקה|אין)$|^(?:(?:not|isn't|no) (?:printed|readable|visible|specified|available|stated|found|listed|shown|clear|legible|mentioned|indicated|provided|given|information|info|data)|unclear|unreadable|illegible|(?:לא|אינו|אינה) (?:מודפס|קריא|ידוע|מופיע|צוינ?|מצוינ?|ברור|כתוב|נמצא|רשומ?|זוהה|ניתן)|אין (?:מידע|נתון|פרטים)|(?:not )?applicable)(?![a-z])/i;
const MAX = { notes: 500 }, MAX_LINE = 80, MAX_INPUT = 20000, MAX_AGE = 730;

const strip = (s) => s.replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '').replace(/[\u0000-\u0009\u000b-\u001f\u007f\u00a0]/g, ' ');

/** 'YYYY-MM-DD' only: any other order could be a wrong day. Not in the future and not years ago. */
function roastDate(v, now) {
  const age = ageInDays(v, now);
  return age != null && age >= 0 && age <= MAX_AGE ? v : null;
}

function readLines(text, now) {
  const out = {};
  for (const raw of text.split('\n')) {
    // Only short pieces reach the patterns, so no pasted text can make them slow.
    const line = raw.replace(/\s+/g, ' '), colon = line.search(/[:：]/);
    if (colon < 0 || colon > MAX_LINE) continue;
    const m = /^[\s>*•\-_`"#|]*(?:\d+[.)]\s*)?[*_`"]*([a-zא-ת][a-zא-ת _]*?)\s*[*_`"]*\s*[:：]$/i.exec(line.slice(0, colon + 1));
    const label = m?.[1].toLowerCase().replace(/[\s_]+/g, ' '), key = m && Object.hasOwn(FIELD, label) && FIELD[label];
    if (!key || out[key]) continue;
    let v = line.slice(colon + 1, colon + 1000).trim().replace(/^[*_`"]+|[*_`"|,]+$/g, '').replace(/\s+/g, ' ').trim();
    if (EMPTY.test(v.replace(/^[([]|[)\]]$/g, ''))) continue;
    if (key === 'roast') v = Object.hasOwn(ROAST, v.toLowerCase()) ? ROAST[v.toLowerCase()] : null;
    else if (key === 'roastDate') v = roastDate(v, now);
    else if (key === 'process' && Object.hasOwn(PROCESS, v.toLowerCase())) v = PROCESS[v.toLowerCase()];
    if (v) out[key] = v.slice(0, MAX[key] || MAX_LINE).trim();
  }
  return out;
}

/**
 * Reads Claude's answer. The text is whatever was on the clipboard, so nothing in it is trusted.
 * @returns {{name?, roaster?, origin?, process?, roast?, roastDate?, notes?} | null} null when nothing was recognised
 */
export function parseBag(text, now = new Date()) {
  const t = strip(String(text ?? '').slice(0, MAX_INPUT).replace(/\r\n?/g, '\n'));
  // The answer is in a code block; sentences around it are read only when there is none.
  for (const part of [...[...t.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map((m) => m[1]), t]) {
    const found = readLines(part, now);
    if (Object.keys(found).length) return found;
  }
  return null;
}

/** The same name typed a little differently: spaces, letter case, kind of geresh. */
export const nameKey = (s) => strip(String(s ?? '').normalize('NFKC')).replace(/[׳‘’´`]/g, "'").replace(/[״“”]|''/g, '"').trim().replace(/\s+/g, ' ').toLowerCase();

/** A saved coffee that the typed one may be another bag of. Two different roasters are two coffees. */
export function sameCoffee({ name, roaster }, coffees) {
  const other = (a, b) => nameKey(a) && nameKey(b) && nameKey(a) !== nameKey(b);
  return coffees.filter((c) => nameKey(c.name) === nameKey(name) && !other(c.roaster, roaster));
}

/** What a new bag adds to a known coffee: its roast date, and typed details only where there were none. */
export function bagDetails(coffee, typed) {
  const out = { roastDate: typed.roastDate || '' };
  for (const k of ['roaster', 'origin', 'process']) if (!coffee[k] && typed[k]) out[k] = typed[k];
  if (typed.notes && typed.notes !== coffee.notes) out.notes = [coffee.notes, typed.notes].filter(Boolean).join('\n').slice(0, 500);
  return out;
}

/** A roast date edited to later than cups already brewed: those came from another bag. */
export const isNextBag = (brews, roastDate) => brews.some((b) => { const age = ageInDays(roastDate, new Date(b.createdAt)); return age != null && age < 0; });
