// How the coffee was processed. Free text; only plain names of one known process are recognised, anything else stays as typed.
const NAMES = {
  'שטוף': ['washed', 'fully washed', 'full washed', 'wet', 'שטוף', 'שטוף לגמרי', 'שטוף מלא', 'רטוב', 'וושד'],
  'טבעי': ['natural', 'full natural', 'fully natural', 'dry', 'sun dried natural', 'טבעי', 'נטורל', 'יבש'],
  'האני': ['honey', 'pulped natural', 'האני', 'דבש'],
  'אנאירובי': ['anaerobic', 'אנאירובי'],
};
const FIELD = Object.fromEntries(Object.entries(NAMES).flatMap(([k, names]) => names.map((n) => [n, k])));
const plain = (s) => String(s ?? '').toLowerCase().replace(/[-–־_]/g, ' ').replace(/[.,]+$/, '').replace(/\s+/g, ' ').trim();

/** The name the app uses, or null when the text is mixed, unknown or empty. */
export function knownProcess(text) {
  const t = plain(text).replace(/ (?:process(?:ed|ing)?|method)$/, '').replace(/^(?:בעיבוד|עיבוד) /, '');
  return Object.hasOwn(FIELD, t) ? FIELD[t] : null;
}
export const sameProcess = (a, b) => !!plain(a) && !!plain(b) && (knownProcess(a) || plain(a)) === (knownProcess(b) || plain(b));
