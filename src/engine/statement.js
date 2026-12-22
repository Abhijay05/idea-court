// The Clerk for free text, used by the check-claim action that Rovo and MCP clients call.
// It finds each number in a plain sentence and tries every statistic over the cited records.
import { numbersIn } from './clerk.js';
import { compute, close, FIELDS } from './stats.js';

const KEY_RE = /\b[A-Z][A-Z0-9]{1,9}-\d+\b/g;
const TRIES = [
  ...FIELDS.flatMap((f) => [['value', f], ['median', f], ['mean', f], ['min', f], ['max', f]]),
  ['count', ''], ['distinct_customers', ''], ['median_overrun_pct', 'weeks'], ['median_overrun_pct', 'cost'],
  ['median_cost_per_week', ''],
];

export function keysIn(text) {
  return [...new Set([...String(text || '').matchAll(KEY_RE)].map((m) => m[0]))];
}

// Returns { verdict: 'supported' | 'not supported' | 'cannot check', findings, records }.
export function checkStatement(text, extraKeys, ctx) {
  const keys = [...new Set([...keysIn(text), ...(extraKeys || [])].map((k) => String(k).trim().toUpperCase()).filter(Boolean))];
  const missing = keys.filter((k) => !ctx.byKey.has(k));
  const records = keys.map((k) => ctx.byKey.get(k)).filter(Boolean);
  const findings = missing.map((k) => ({ ok: false, message: `${k} was not found, or you cannot see it.` }));
  if (!records.length) {
    return { verdict: 'cannot check', findings: [...findings, { ok: false, message: 'Name at least one Jira issue key, like PAY-88.' }], records: [] };
  }
  const numbers = numbersIn(text);
  for (const n of numbers) {
    const match = TRIES.map(([statistic, field]) => ({ statistic, field, r: compute(statistic, { field, records }) }))
      .find((t) => !t.r.error && close(n, t.r.value));
    findings.push(match
      ? { ok: true, message: `${n} matches the ${label(match.statistic, match.field)} of ${keys.filter((k) => ctx.byKey.has(k)).join(', ')}.` }
      : { ok: false, message: `${n} does not match any figure in ${records.map((r) => r.key).join(', ')}.` });
  }
  if (!numbers.length) findings.push({ ok: true, message: 'No numbers to check. The cited records exist.' });
  return {
    verdict: findings.every((f) => f.ok) ? 'supported' : 'not supported',
    findings,
    records: records.map((r) => ({ key: r.key, title: r.title, status: r.status,
      ...Object.fromEntries(FIELDS.filter((f) => r[f] !== undefined).map((f) => [f, r[f]])) })),
  };
}

const label = (statistic, field) => ({
  value: field, median: `median ${field}`, mean: `average ${field}`, min: `lowest ${field}`, max: `highest ${field}`,
  count: 'number of records', distinct_customers: 'number of customers',
  median_overrun_pct: `median ${field} overrun (%)`, median_cost_per_week: 'median cost per week',
}[statistic] || statistic);
