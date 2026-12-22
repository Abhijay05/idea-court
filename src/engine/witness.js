// Past projects take the witness stand. Every word comes from record fields, never from AI.
const money = (n) => `$${Math.round(n).toLocaleString('en-US')}`;

export function witnessLines(record) {
  if (!record || record.type !== 'project') return [];
  const lines = [];
  if (record.plannedWeeks && record.actualWeeks) {
    lines.push(record.actualWeeks === record.plannedWeeks
      ? `I was planned for ${record.plannedWeeks} weeks, and I took ${record.actualWeeks}.`
      : `I was planned for ${record.plannedWeeks} weeks. I took ${record.actualWeeks}.`);
  }
  if (record.budget && record.actualCost) lines.push(`My budget was ${money(record.budget)}. I cost ${money(record.actualCost)}.`);
  if (record.status === 'Cancelled') lines.push(`I was cancelled${record.reason ? `: ${record.reason}` : ''}.`);
  if (record.status === 'In progress' && record.team) lines.push(`I am still in progress with the ${record.team} team.`);
  return lines;
}

// Witnesses for a set of cited keys: only projects that have something to say.
export function witnessesFor(keys, ctx) {
  return keys.map((k) => ctx.byKey.get(k)).filter(Boolean)
    .map((r) => ({ key: r.key, title: r.title, lines: witnessLines(r) }))
    .filter((w) => w.lines.length);
}
