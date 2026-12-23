// "Copy summary for Claude": plain-text history of one coffee.
import { ROASTS, waterOf, schedule, measuredTime, mmss, SPLIT_LABEL, targetTime } from './recipe.js';
import { formatGrind, unitWord, KIND_LABEL } from './grinders.js';
import { isRated, diagnoseBrew } from './engine.js';
import { ATTR_LABEL, TAGS, QUESTION_TEXT, changeTitle, detectedText, formatValue, whyText, CONFIDENCE, REPEAT_TEXT, daysText, goalText } from './explain.js';

const signed = (n) => (n > 0 ? `+${n}` : String(n));
const tasteLine = (t) => `${Object.entries(ATTR_LABEL).map(([k, l]) => `${l} ${signed(t[k])}`).join(', ')}, ציון ${t.score}/10`;

export function buildSummary({ coffee, brews, grinder, filter, suggestion, ageDays, getGrinder, getFilter }) {
  const L = [];
  L.push('סיכום של חליטות V60 מהאפליקציה שלי. המטרה: לשפר את המתכון.', '');
  L.push('## הקפה');
  const rows = [['שם', coffee.name], ['בית קלייה', coffee.roaster], ['מקור', coffee.origin], ['עיבוד', coffee.process], ['קלייה', ROASTS[coffee.roast]?.label], ['תאריך קלייה', coffee.roastDate], ['ימים מהקלייה', ageDays], ['הערות', coffee.notes]];
  for (const [k, v] of rows) if (v != null && v !== '') L.push(`- ${k}: ${v}`);
  if (coffee.goal) L.push(`- היעד שלי בקפה הזה, לעומת הכוס הרגילה שלו: ${goalText(coffee.goal)}`);
  L.push('', '## ציוד');
  if (grinder) L.push(`- מטחנה: ${grinder.name} (${KIND_LABEL[grinder.kind]}; טווח V60 באפליקציה ${formatGrind(grinder, grinder.min)}–${formatGrind(grinder, grinder.max)}, מספר גבוה = גס יותר)`);
  if (filter) L.push(`- פילטר: ${filter.name}`);
  L.push('', '## חליטות (מהישנה לחדשה)', 'סולם הטעם: ‎-10 = מעט מדי, 0 = בדיוק נכון, ‎+10 = יותר מדי.');
  const sorted = [...brews].sort((a, b) => a.createdAt - b.createdAt);
  if (!sorted.length) L.push('אין עדיין חליטות.');
  sorted.forEach((b, i) => {
    const c = b.actual, g = getGrinder(b.grinderId) || grinder, f = getFilter(b.filterId);
    const target = b.target || targetTime(c, coffee.roast, f);
    const sch = schedule(c, target);
    L.push('', `### ${i + 1}. ${new Date(b.createdAt).toLocaleDateString('he-IL')}${b.ageDays != null ? `, ${daysText(b.ageDays)} מהקלייה` : ''}`);
    L.push(`- ${c.dose} ג׳ קפה, ${waterOf(c)} ג׳ מים (1:${c.ratio}), ${c.temp}°C`);
    L.push(`- טחינה: ${g ? `${formatGrind(g, c.grind)} ${unitWord(g)} (${g.name})` : c.grind}${g && b.planned && Math.abs(b.planned.grind - c.grind) > 1e-6 ? `, ההמלצה הייתה ${formatGrind(g, b.planned.grind)}` : ''}`);
    L.push(`- מזיגות: בלום ${sch.bloomWater} ג׳ ל־${c.bloomTime} שנ׳, ואז ${sch.steps.slice(1).map((s) => `${mmss(s.at)} עד ${s.to}`).join(', ')} (${SPLIT_LABEL[c.split]})`);
    L.push(`- זמן: ${measuredTime(b) != null ? mmss(b.actualTime) : 'לא נמדד'}, יעד ${mmss(target.min)}–${mmss(target.max)}; פילטר: ${f?.name || '–'}`);
    if (isRated(b)) {
      L.push(`- טעם: ${tasteLine(b.tasting)}`);
      if (coffee.goal || b.tasting.goal) L.push(`- היעד בזמן הדירוג: ${goalText(b.tasting.goal) || 'רגיל'}`);
      if (b.tasting.cool) L.push(`- אחרי שהתקרר: ${tasteLine(b.tasting.cool)}`);
      if (b.tasting.tags?.length) L.push(`- תגיות: ${b.tasting.tags.map((t) => TAGS[t] || t).join(', ')}`);
      for (const [q, a] of Object.entries(b.tasting.answers || {})) if (QUESTION_TEXT[q]?.a[a]) L.push(`- ${QUESTION_TEXT[q].q} ${QUESTION_TEXT[q].a[a]}`);
      if (b.tasting.notes) L.push(`- הערות: ${b.tasting.notes}`);
      L.push(`- אבחון האפליקציה: ${detectedText(diagnoseBrew(b, coffee.roast)).title}`);
    } else L.push(b.skipped ? '- לא נספרה, משהו השתבש' : '- לא דורג');
  });
  L.push('', '## מה האפליקציה מציעה עכשיו');
  if (coffee.locked && !coffee.exploring) L.push('המתכון ננעל כ״המתכון שלי״ ואין הצעה לשינוי.');
  else if (suggestion?.change && grinder) {
    const ch = suggestion.change;
    L.push(`- אבחון: ${detectedText(suggestion.diagnosis).title}`, `- שינוי: ${changeTitle(ch)} (${formatValue(ch.variable, ch.from, grinder)} ← ${formatValue(ch.variable, ch.to, grinder)})`, `- סיבה: ${whyText(suggestion.why)}`, `- ביטחון: ${CONFIDENCE[suggestion.confidence]}`);
  } else if (suggestion?.mode === 'repeat') L.push(REPEAT_TEXT[suggestion.repeatReason]);
  else L.push('אין הצעה לשינוי.');
  L.push('', 'מה דעתך על האבחון, ומה היית משנה בחליטה הבאה? עדיף שינוי אחד בכל פעם.');
  return L.join('\n');
}
