// Hebrew wording for engine results. No logic here beyond choosing sentences.
import { formatGrind } from './grinders.js';
import { mmss, SPLIT_LABEL } from './recipe.js';

export const ATTR_LABEL = { acidity: 'חמיצות', bitterness: 'מרירות', sweetness: 'מתיקות', body: 'גוף', dryness: 'יובש בפה' };

/** What each slider is about, for the first ratings. */
export const ATTR_HELP = {
  acidity: 'כמו לימון או תפוח ירוק.', bitterness: 'כמו שוקולד מריר. נשארת אחרי הבליעה.', sweetness: 'כמו פרי בשל או סוכר חום.',
  body: 'כמה הקפה סמיך בפה. מים מול חלב.', dryness: 'כמו תה שנשרה יותר מדי זמן.',
};

export const KIND_TITLE = {
  under: 'מיצוי חסר', over: 'מיצוי יתר', uneven: 'מיצוי לא אחיד', lowSweet: 'מאוזן, אבל חסרה מתיקות',
  bright: 'החמיצות בולטת מדי', weak: 'חלש מדי', strong: 'חזק מדי', flat: 'שטוח, חסר חיות', cloying: 'מתוק מדי ביחס לשאר',
  perfect: 'בדיוק נכון', fine: 'מאוזן', unclear: 'לא ברור מה חסר',
};

/** "1 ימים" reads wrong: one item gets its own wording. */
export const count = (n, one, many) => (n === 1 ? one : `${n} ${many}`);
export const daysText = (n) => count(n, 'יום אחד', 'ימים');

const KIND_TEXT = {
  under: 'המים לא הוציאו מספיק מהקפה.',
  over: 'המים הוציאו יותר מדי מהקפה.',
  uneven: 'חמוץ ומר (או יבש) יחד: חלק מהקפה מוצה יותר מדי וחלק פחות מדי.',
  lowSweet: 'אין פגם ברור, אבל המתיקות נמוכה.',
  bright: 'החמיצות נעימה באופייה, אבל תופסת יותר מדי מקום.',
  weak: 'הטעם מאוזן, אבל הקפה דליל.',
  strong: 'הטעם מאוזן, אבל הקפה מרוכז מדי.',
  flat: 'חסרות חיות וחמיצות נעימה.',
  cloying: 'המתיקות מכסה על שאר הטעמים.',
  perfect: 'כל המדדים בטווח ״בדיוק נכון״.', fine: 'אין מה לתקן.',
  unclear: 'כל המדדים בטווח התקין, אבל הציון לא גבוה.',
};

// Wording for when the flaw does not come alone, or not the way it usually does.
const BESIDE = {
  weak: { text: 'הקפה דליל, וזה הדבר הראשון לתקן.' },
  strong: { text: 'הקפה מרוכז מדי, וזה הדבר הראשון לתקן.' },
  lowSweet: { title: 'חסרה מתיקות', text: 'המתיקות נמוכה, וזה הפגם הבולט.' },
  uneven: { text: 'מר או יבש, למרות שהמים ירדו מהר: חלק מהקפה מוצה יותר מדי וחלק פחות מדי.' },
};
const OWN = { weak: 'thin', strong: 'heavy', lowSweet: 'lowSweet' };

const EVIDENCE = {
  sour: 'חמוץ מדי', flat: 'מעט חמיצות', bitter: 'מר מדי', dry: 'מייבש', lowSweet: 'חסרה מתיקות', cloying: 'מתוק מדי',
  thin: 'גוף דליל', heavy: 'גוף כבד', timeFast: 'ירד מהר יותר מהיעד', timeSlow: 'ירד לאט יותר מהיעד', timeOk: 'הזמן ביעד',
};

const WHY = {
  fastSoFiner: 'הטעם והזמן המהיר מצביעים שניהם על טחינה גסה מדי, ולכן טחינה ולא טמפרטורה.',
  slowSoCoarser: 'הטעם והזמן האיטי מצביעים שניהם על טחינה דקה מדי, ולכן טחינה ולא טמפרטורה.',
  slowSoHeat: 'הזמן כבר ארוך, וטחינה דקה יותר תאט עוד. לכן נבחרה טמפרטורה.',
  fastSoCooler: 'הזמן כבר קצר, וטחינה גסה יותר תקצר עוד. לכן נבחרה טמפרטורה.',
  roastySoCooler: 'המרירות באה מהקלייה, וטמפרטורה נמוכה מרככת אותה בלי לדלל את הקפה.',
  grindStrongest: 'הטחינה היא המשתנה שמשפיע הכי הרבה על המיצוי, ולכן היא לפני הטמפרטורה.',
  gasSoBloom: 'הפולים עדיין טריים ופולטים גז שמפריע להרטבה אחידה, ולכן בלום לפני מספר המזיגות.',
  shortBloom: 'הבלום קצר, וזה הדבר הראשון שגורם להרטבה לא אחידה.',
  lessAgitation: 'פחות מזיגות זה פחות ערבוב ופחות סתימה של הפילטר. הבלום כבר ארוך מספיק.',
  splitForSweet: 'אין סימן לבעיית מיצוי, ולכן משנים רק את חלוקת המזיגות ולא טחינה או חום.',
  splitDespiteTime: 'הזמן חרג מהיעד, אבל אין חמיצות, מרירות או יובש. לכן משנים קודם רק את חלוקת המזיגות.',
  splitForLife: 'חלוקת המזיגות מדגישה חמיצות על חשבון מתיקות, בלי לשנות את המיצוי.',
  fastSoSplit: 'הזמן כבר קצר, וטחינה גסה או מים קרירים היו מחלישים את הקפה עוד. לכן נבחרה חלוקת המזיגות.',
  splitTamesAcid: 'החמיצות נעימה באופייה, ולכן מאזנים אותה בחלוקת המזיגות בלי לשנות את המיצוי.',
  ratioDirect: 'זו בעיית חוזק, לא מיצוי, והיחס בין קפה למים הוא הדרך הישירה לשנות חוזק. טחינה הייתה משנה גם את הטעם.',
  ratioForGoal: 'היחס בין קפה למים הוא הדרך הישירה לשנות את הגוף. טחינה הייתה משנה גם את שאר הטעם.',
  grindForBody: 'שינוי היחס כבר נוסה או הגיע לגבול. הטחינה משפיעה גם היא על הגוף, אבל פחות ישירות.',
  furtherRatio: 'גם הטחינה כבר נוסתה. היחס הוא הדרך הישירה לשנות חוזק, והוא עוד לא הגיע לגבול, ולכן ממשיכים בו עוד צעד.',
  further: 'שאר האפשרויות כבר נוסו, ובכיוון הזה היה שיפור קל. לכן ממשיכים בו עוד צעד.',
  between: 'במתכון אחד הטעם נטה לצד אחד, ובשני לצד ההפוך. לכן הערך הנכון כנראה ביניהם.',
  noMiddle: 'השינוי הקודם הלך רחוק מדי, ואין ערך ביניים שעוד לא נוסה. לכן משנים משתנה אחר.',
  coolForAcid: 'טמפרטורה נמוכה יותר שומרת על החמיצות. שינוי טחינה היה משנה גם את הזמן.',
  momentum: 'השינוי הקודם באותו כיוון עזר והבעיה עוד לא נעלמה, ולכן ממשיכים בו.',
  afterFailure: 'השינוי הקודם לא עזר, ולכן חוזרים למתכון הטוב ביותר ומנסים משתנה אחר.',
  afterNoEffect: 'השינוי הקודם לא הורגש, ולכן ממשיכים מהמתכון האחרון ומשנים משתנה אחר.',
  nextBest: 'האפשרויות שלפניה כבר נוסו או הגיעו לגבול, וזו הבאה בתור.',
  experiment: 'אין בעיה ברורה לתקן. זה ניסוי קטן, ואפשר תמיד לחזור.',
};

export const CONFIDENCE = { 1: 'נמוך', 2: 'בינוני', 3: 'גבוה' };
export const FULL_VAR = { grind: 'טחינה', temp: 'טמפרטורה', ratio: 'יחס', bloom: 'זמן בלום', pours: 'מספר מזיגות', split: 'חלוקת המזיגות' };

export function formatValue(variable, value, grinder) {
  switch (variable) {
    case 'grind': return formatGrind(grinder, value);
    case 'temp': return `${value}°`;
    case 'ratio': return `1:${value}`;
    case 'bloom': return `${value} שנ׳`;
    case 'split': return SPLIT_LABEL[value];
    default: return String(value);
  }
}

export function changeTitle({ variable, dir, to }) {
  const up = dir > 0;
  if (variable === 'split' && to != null) return to === 0 ? 'מזיגות שוות' : `מזיגה ${SPLIT_LABEL[to]}`;
  return {
    grind: up ? 'טחינה גסה יותר' : 'טחינה דקה יותר', temp: up ? 'מים חמים יותר' : 'מים פחות חמים',
    ratio: up ? 'יותר מים לאותו קפה' : 'פחות מים לאותו קפה', bloom: up ? 'בלום ארוך יותר' : 'בלום קצר יותר',
    pours: up ? 'מזיגה אחת נוספת' : 'מזיגה אחת פחות', split: up ? 'מזיגה ראשונה קטנה, שנייה גדולה' : 'מזיגה ראשונה גדולה, שנייה קטנה',
  }[variable];
}

export function effectText({ variable, dir, kind }) {
  const up = dir > 0;
  if (variable === 'grind') {
    if (kind === 'weak' && !up) return 'יותר מיצוי וזרימה איטית יותר: יותר גוף.';
    if (kind === 'strong' && up) return 'פחות מיצוי וזרימה מהירה יותר: פחות גוף.';
    if (kind === 'flat' && up) return 'פחות מיצוי וזרימה מהירה יותר: החמיצות הנעימה בולטת יותר.';
  }
  return {
    grind: up ? 'פחות מיצוי וזרימה מהירה יותר: פחות מרירות ויובש.' : 'יותר מיצוי וזרימה איטית יותר: פחות חמיצות, יותר מתיקות וגוף.',
    temp: up ? 'מים חמים מוציאים יותר: פחות חמיצות, יותר מתיקות.' : 'מים פחות חמים מוציאים פחות: פחות מרירות, חמיצות נעימה יותר.',
    ratio: up ? 'הקפה יהיה קל ופחות מרוכז.' : 'הקפה יהיה מרוכז יותר, עם יותר גוף.',
    bloom: up ? 'יותר זמן לשחרור גזים, ולכן הרטבה אחידה יותר.' : 'פחות זמן מגע בתחילת החליטה.',
    pours: up ? 'יותר ערבוב ויותר מיצוי.' : 'פחות ערבוב, זרימה אחידה יותר ופחות מיצוי.',
    split: up ? 'מדגיש מתיקות על פני חמיצות. כמות המים הכוללת לא משתנה.' : 'מדגיש חמיצות וחיות. כמות המים הכוללת לא משתנה.',
  }[variable];
}

export function detectedText(diag) {
  const { kind, evidence } = diag;
  const other = kind === 'uneven' ? evidence.length && !evidence.includes('sour') : OWN[kind] && evidence.some((e) => e !== OWN[kind] && !e.startsWith('time'));
  return { title: KIND_TITLE[kind], text: KIND_TEXT[kind], ...(other ? BESIDE[kind] : {}), evidence: evidence.map((e) => EVIDENCE[e]) };
}

export const whyText = (code) => WHY[code] || '';

const num = (n) => String(Math.round(n * 10) / 10);

export function testText(test, grinder) {
  if (!test) return null;
  const score = `הציון: ${num(test.refScore)} ← ${num(test.score)}.`;
  const name = test.variable === 'split' ? FULL_VAR.split : changeTitle(test);
  const what = test.variable ? `${name} (${formatValue(test.variable, test.from, grinder)} ← ${formatValue(test.variable, test.to, grinder)})` : 'השינוי האחרון';
  if (test.confounded && test.outcome !== 'worse') {
    const names = test.vars.map((v) => FULL_VAR[v]).join(', ');
    return { tone: test.outcome === 'helped' ? 'good' : 'unsure', title: 'השתנה יותר מדבר אחד', text: `השתנו: ${names}. אי אפשר לדעת מה מהם השפיע. ${score}` };
  }
  const flip = test.crossed && `לפני השינוי: ${EVIDENCE[test.crossed.from]}. אחריו: ${EVIDENCE[test.crossed.to]}.`;
  if (flip && test.outcome === 'helped') return { tone: 'good', title: 'השינוי עזר, אבל הלך קצת רחוק מדי', text: `${what}. ${flip} ${score}` };
  if (flip && test.outcome === 'worse') return { tone: 'bad', title: 'השינוי הלך רחוק מדי', text: `${what}. ${flip} ${score}` };
  switch (test.outcome) {
    case 'helped': return { tone: 'good', title: 'השינוי עזר', text: `${what}. ${score}` };
    case 'worse': return { tone: 'bad', title: 'השינוי לא עזר', text: `${what}. ${score}${test.otherWorse ? ` ${ATTR_LABEL[test.otherWorse]}: התרחק מ״בדיוק נכון״.` : ''}` };
    case 'noEffect': return test.mixed ? { tone: 'bad', title: 'השינוי לא שיפר את הקפה בסך הכול', text: `${what}. משהו אחד השתפר, משהו אחר התקלקל, והציון כמעט לא השתנה. ${score}` } : { tone: 'bad', title: 'השינוי לא הורגש', text: `${what}. גם אחרי חזרה על המתכון לא היה הבדל ברור. ${score}` };
    default: return { tone: 'unsure', title: 'עוד לא ברור אם זה עזר', text: `${what}. ההבדל קטן מדי או מעורב. ${score}` };
  }
}

export const REPEAT_TEXT = {
  noise: 'ההבדל קטן ויכול להיות מקרי. כדאי לחזור על אותו מתכון בדיוק לפני שמשנים משהו.',
  mixed: 'משהו אחד השתפר ומשהו אחר התקלקל. כדאי לחזור על אותו מתכון לפני שמחליטים.',
  confounded: 'השתנה יותר מדבר אחד. כדאי לחזור על אותו מתכון כדי לוודא את התוצאה.',
  age: 'הטעם נחלש, אבל הפולים היו בגיל שונה מאוד. כדאי לחזור על אותו מתכון לפני שפוסלים את השינוי.',
  unclear: 'אין עדיין סימן ברור מה לשנות. כדאי לחזור על אותו מתכון ולטעום שוב.',
};

export function returnText(r, grinder) {
  return `חוזרים למתכון עם הציון ${num(r.score)}: ${r.diffs.map((d) => `${FULL_VAR[d.variable]} ${formatValue(d.variable, d.from, grinder)} ← ${formatValue(d.variable, d.to, grinder)}`).join(', ')}.`;
}

export function warningText(w) {
  switch (w.code) {
    case 'ageCompare': return `הפולים היו בגיל שונה מאוד בין שתי החליטות (${w.a} מול ${daysText(w.b)}), ולכן ההשוואה פחות אמינה.`;
    case 'ageNow': return `המתכון נבנה כשהפולים היו בני ${daysText(w.a)}, ועכשיו הם בני ${daysText(w.b)}. הטעם עשוי להיות שונה.`;
    case 'grinderChanged': return 'המתכון נבנה על מטחנה אחרת. מספר הטחינה הומר בקירוב וכדאי לבדוק אותו.';
    case 'filterChanged': return 'המתכון נבנה עם פילטר אחר, ולכן הזרימה עשויה להשתנות.';
    case 'doseChanged': return `המתכון נבנה עם ${w.a} גרם, ועכשיו ${w.b}. הזמן והטעם עשויים להשתנות.`;
    default: return '';
  }
}

/** ["יותר גוף", "פחות מרירות"] for a goal, or for the distance between a cup and its target. */
export const moreLess = (moves) => Object.entries(moves || {}).filter(([, d]) => d).map(([k, d]) => `${d > 0 ? 'יותר' : 'פחות'} ${ATTR_LABEL[k]}`);
export const goalText = (goal) => Object.entries(goal || {}).filter(([, d]) => d).map(([k, d]) => `${Math.abs(d) > 1 ? 'הרבה ' : ''}${d > 0 ? 'יותר' : 'פחות'} ${ATTR_LABEL[k]}`).join(', ');

export const NOTE_TEXT = {
  strength: 'היחס הותאם לפי שני המתכונים האחרונים שנשמרו.',
  learned: 'הטחינה הותאמה לפי חליטות טובות שלך בקפה דומה.',
  resting: 'הפולים עוד נחים, ולכן הבלום ארוך יותר.',
  old: 'הפולים כבר לא טריים, ולכן הטחינה מעט דקה יותר.',
};

export const QUESTION_TEXT = {
  sourType: { q: 'איזו חמיצות הרגשת?', a: { sharp: 'חדה, כמו לימון או פרי בוסר', fruity: 'נעימה ופירותית, פשוט יותר מדי' } },
  bitterType: { q: 'איזו מרירות הרגשת?', a: { roasty: 'קלויה, כמו שוקולד מריר', drying: 'מייבשת, כמו תה חזק מדי' } },
  thinType: { q: 'איך הקפה הרגיש?', a: { watery: 'נעים, פשוט מימי', sourish: 'ריק ומעט חמוץ או ירוק' } },
  sweetType: { q: 'הקפה ירד מהר. מה נשאר בפה?', a: { clean: 'נקי, פשוט לא מתוק', sourish: 'מעט חמוץ או ירוק' } },
  missing: { q: 'הכול נראה מאוזן. מה היה חסר?', a: { sweetness: 'מתיקות', body: 'גוף', liveliness: 'חיות וחמיצות', nothing: 'כלום, זה פשוט הקפה' } },
};

export const TAGS = {
  fruity: 'פירותי', citrus: 'הדרים', berries: 'פירות יער', floral: 'פרחוני', chocolate: 'שוקולד', nutty: 'אגוזי', caramel: 'קרמל', tea: 'תה', spice: 'תבלינים',
  sour: 'חמצמץ', grassy: 'ירוק / דשא', astringent: 'עפיץ', burnt: 'שרוף', watery: 'מימי',
};
export const DEFECT_TAGS = ['sour', 'grassy', 'astringent', 'burnt', 'watery'];

export const splitLine = (sch) => sch.steps.map((s) => `${mmss(s.at)} עד ${s.to} ג׳`).join(' · ');
