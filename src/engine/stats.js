// The statistics agents may quote. The Clerk and the project_stats tool both use this file,
// so a number an agent reads from a tool is exactly the number the Clerk will recompute.
import { median } from './rules.js';

export const FIELDS = ['plannedWeeks', 'actualWeeks', 'budget', 'actualCost'];
export const PITCH_FIELDS = ['weeks', 'budget'];

const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
const has = (r, f) => typeof r?.[f] === 'number' && Number.isFinite(r[f]);
const overrun = { weeks: ['plannedWeeks', 'actualWeeks'], cost: ['budget', 'actualCost'] };

// Each statistic returns { value } or { error }. `records` are the cited records, in order.
export const STATISTICS = {
  value: ({ field, records }) => {
    if (records.length !== 1) return { error: 'A "value" must cite exactly one record.' };
    if (!FIELDS.includes(field)) return { error: `Unknown field "${field}".` };
    return has(records[0], field) ? { value: records[0][field] } : { error: `${records[0].key} has no ${field}.` };
  },
  count: ({ records }) => ({ value: records.length }),
  distinct_customers: ({ records }) => ({ value: new Set(records.filter((r) => r.customer).map((r) => r.customer)).size }),
  median: ({ field, records }) => over(field, records, median),
  mean: ({ field, records }) => over(field, records, mean),
  min: ({ field, records }) => over(field, records, (xs) => Math.min(...xs)),
  max: ({ field, records }) => over(field, records, (xs) => Math.max(...xs)),
  median_overrun_pct: ({ field, records }) => {
    const pair = overrun[field];
    if (!pair) return { error: 'median_overrun_pct needs field "weeks" or "cost".' };
    const missing = records.filter((r) => !has(r, pair[0]) || !has(r, pair[1]) || r[pair[0]] <= 0);
    if (!records.length || missing.length) return { error: `Missing ${pair.join('/')} on ${missing.map((r) => r.key).join(', ') || 'every record'}.` };
    return { value: median(records.map((r) => (r[pair[1]] / r[pair[0]] - 1) * 100)) };
  },
  median_cost_per_week: ({ records }) => costPerWeek(records),
  pitch: ({ field, pitch }) => {
    if (!PITCH_FIELDS.includes(field)) return { error: `The pitch has no field "${field}".` };
    return has(pitch, field) ? { value: pitch[field] } : { error: `The pitch has no ${field} yet.` };
  },
  // Median cost per week of the cited projects, times the pitch's weeks.
  projected_cost: ({ records, pitch }) => {
    const cpw = costPerWeek(records);
    if (cpw.error) return cpw;
    return has(pitch, 'weeks') ? { value: cpw.value * pitch.weeks } : { error: 'The pitch has no weeks yet.' };
  },
};

function over(field, records, fn) {
  if (!FIELDS.includes(field)) return { error: `Unknown field "${field}".` };
  const missing = records.filter((r) => !has(r, field));
  if (!records.length) return { error: 'No records cited.' };
  if (missing.length) return { error: `${missing.map((r) => r.key).join(', ')} ${missing.length > 1 ? 'have' : 'has'} no ${field}.` };
  return { value: fn(records.map((r) => r[field])) };
}

function costPerWeek(records) {
  const bad = records.filter((r) => !has(r, 'actualCost') || !has(r, 'actualWeeks') || r.actualWeeks <= 0);
  if (!records.length || bad.length) return { error: `Missing actualCost/actualWeeks on ${bad.map((r) => r.key).join(', ') || 'every record'}.` };
  return { value: median(records.map((r) => r.actualCost / r.actualWeeks)) };
}

export function compute(statistic, { field = '', records = [], pitch = {} } = {}) {
  const fn = STATISTICS[statistic];
  return fn ? fn({ field, records, pitch }) : { error: `Unknown statistic "${statistic}".` };
}

// Rounded figures are fine ("about $76k"), invented ones are not.
export const close = (claimed, actual) =>
  Math.abs(claimed - actual) <= Math.max(0.5, Math.abs(actual) * 0.03);

// Everything an agent can learn from a set of projects in one tool call.
export function projectStats(records) {
  const done = records.filter((r) => r.type === 'project' && r.status === 'Done');
  const pick = (stat, field) => {
    const r = compute(stat, { field, records: done.filter((x) => (field === 'weeks' ? has(x, 'plannedWeeks') && has(x, 'actualWeeks')
      : field === 'cost' ? has(x, 'budget') && has(x, 'actualCost') : !field || has(x, field))) });
    return r.error ? null : Math.round(r.value);
  };
  const withCpw = done.filter((r) => has(r, 'actualCost') && has(r, 'actualWeeks'));
  return {
    finishedProjects: done.map((r) => r.key),
    count: done.length,
    medianPlannedWeeks: pick('median', 'plannedWeeks'),
    medianActualWeeks: pick('median', 'actualWeeks'),
    medianWeeksOverrunPct: pick('median_overrun_pct', 'weeks'),
    medianBudget: pick('median', 'budget'),
    medianActualCost: pick('median', 'actualCost'),
    medianCostOverrunPct: pick('median_overrun_pct', 'cost'),
    medianCostPerWeek: withCpw.length ? Math.round(costPerWeek(withCpw).value) : null,
    note: 'Quote these with recordKeys = the projects used for that figure, and the matching statistic name.',
  };
}
