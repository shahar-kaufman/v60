// Days since roast and the freshness flag.
export const DEFAULT_THRESHOLDS = { green: 7, yellow: 31, red: 46 };

const LABEL = { resting: 'נחים', green: 'בשיא', yellow: 'מתיישנים', red: 'ישנים', unknown: 'אין תאריך קלייה', future: 'תאריך עתידי' };

/** Whole calendar days between 'YYYY-MM-DD' and `now` (local time). Null when the date is missing or invalid. */
export function ageInDays(roastDate, now = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(roastDate || '');
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  const d = new Date(t);
  if (d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return null;
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((today - t) / 86400000);
}

export function freshness(days, thresholds = DEFAULT_THRESHOLDS) {
  let key;
  if (days == null) key = 'unknown';
  else if (days < 0) key = 'future';
  else if (days >= thresholds.red) key = 'red';
  else if (days >= thresholds.yellow) key = 'yellow';
  else if (days >= thresholds.green) key = 'green';
  else key = 'resting';
  return { key, label: LABEL[key], days };
}

/** Thresholds are the first day of each stage and must increase. */
export function validThresholds(t) {
  return [t.green, t.yellow, t.red].every((n) => Number.isInteger(n) && n > 0) && t.green < t.yellow && t.yellow < t.red;
}

/** True when two brews used beans of such different age that a taste comparison is shaky. */
export function agesFarApart(a, b, thresholds = DEFAULT_THRESHOLDS) {
  if (a == null || b == null) return false;
  const gap = Math.abs(a - b);
  const oneResting = a < thresholds.green !== b < thresholds.green;
  return gap >= 14 || (oneResting && gap >= 5);
}

/**
 * A corrected roast date also corrects the age stored with the brews that used the old one.
 * If any of them was brewed before the new date, it is a new bag and the old ages stay.
 * Returns the changed brews.
 */
export function correctedAges(brews, oldDate, newDate) {
  if (!newDate || newDate === (oldDate || '')) return [];
  const age = (date, b) => ageInDays(date, new Date(b.createdAt));
  const own = brews.filter((b) => (b.ageDays ?? null) === age(oldDate, b)).map((b) => ({ ...b, ageDays: age(newDate, b) }));
  return own.every((b) => b.ageDays >= 0) ? own : [];
}
