// Filter papers. `shift` is how many seconds the paper is expected to move the target time.
// These are estimates (no manufacturer publishes a V60 drawdown time); the user can change the flow.
export const FLOW = {
  slow: { label: 'איטית', shift: 15 },
  normal: { label: 'רגילה', shift: 0 },
  fast: { label: 'מהירה', shift: -15 },
  veryfast: { label: 'מהירה מאוד', shift: -30 },
};

export const FILTERS = [
  { id: 'hario-tabbed', name: 'Hario לבן (עם לשונית)', flow: 'normal' },
  { id: 'hario-untabbed', name: 'Hario לבן (בלי לשונית)', flow: 'slow' },
  { id: 'hario-natural', name: 'Hario חום (לא מולבן)', flow: 'normal' },
  { id: 'cafec-abaca', name: 'CAFEC Abaca', flow: 'fast' },
  { id: 'cafec-t90', name: 'CAFEC T-90 (קלייה בינונית)', flow: 'normal' },
  { id: 'cafec-t92', name: 'CAFEC T-92 (קלייה בהירה)', flow: 'fast' },
  { id: 'cafec-t83', name: 'CAFEC T-83 (קלייה כהה)', flow: 'fast' },
  { id: 'sibarist-fast', name: 'Sibarist FAST', flow: 'veryfast' },
  { id: 'cloth', name: 'פילטר בד', flow: 'fast' },
];

export function resolveFilter(settings, id = settings?.filterId) {
  const f = FILTERS.find((x) => x.id === id) || (settings?.customFilters || []).find((x) => x.id === id) || FILTERS[0];
  const flow = settings?.filterFlow?.[f.id] || f.flow;
  return { ...f, flow, shift: (FLOW[flow] || FLOW.normal).shift };
}
