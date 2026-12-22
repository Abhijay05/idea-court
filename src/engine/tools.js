// The tools agents can call. Pure functions over the trial's records: no network.
import { findSimilar } from './similar.js';
import { projectStats, compute } from './stats.js';
import { isRelevant } from './clerk.js';

const KEEP = ['key', 'type', 'title', 'status', 'team', 'plannedWeeks', 'actualWeeks', 'budget', 'actualCost',
  'customer', 'topic', 'covers', 'reason', 'updated'];

// Short form sent to the AI: no free text beyond the title and a clipped description.
const NO_STATUS = new Set(['policy', 'goal', 'request', 'case']); // their Jira status means nothing here
export function summarize(r) {
  const out = {};
  for (const k of KEEP) if (r[k] !== undefined && r[k] !== null && r[k] !== '' && !(k === 'status' && NO_STATUS.has(r.type))) out[k] = r[k];
  if (r.text) out.text = String(r.text).slice(0, 160);
  return out;
}

export const TOOL_NAMES = ['search_records', 'get_record', 'project_stats'];

export function searchRecords(ctx, pitch, { query = '', type = '', limit = 8 } = {}) {
  // The agent's own words lead; the pitch fills in, so a two-word query still finds the right history.
  const q = { title: `${query} ${query}`.trim() || pitch.title || '', text: `${pitch.title || ''} ${pitch.text || ''}` };
  const kind = ['project', 'request', 'policy', 'review', 'case', 'goal', 'staffing'].includes(type) ? type : undefined;
  let hits = findSimilar(ctx.index, q, { type: kind, min: 0.05 }).map((m) => m.record);
  // Policies and goals rarely share words with an idea, so list them when asked for by type.
  if (!hits.length && kind && ['policy', 'goal', 'staffing'].includes(kind)) hits = ctx.records.filter((r) => r.type === kind);
  // Same-team active work matters for capacity even when the words differ.
  if (kind === 'project' && pitch.team) {
    for (const r of ctx.records) if (r.type === 'project' && r.team === pitch.team && r.status === 'In progress' && !hits.includes(r)) hits.push(r);
  }
  return hits.filter((r) => isRelevant(r, pitch)).slice(0, Math.min(10, Math.max(1, limit))).map(summarize);
}

export function getRecord(ctx, key) {
  const r = ctx.byKey.get(String(key || '').trim().toUpperCase());
  return r ? summarize(r) : { error: `No record ${key}.` };
}

// Runs one tool call. The result always includes stats for any finished projects found,
// so agents that argue about time or money get the exact figures the Clerk will check.
export function runTool(ctx, pitch, call = {}) {
  const tool = TOOL_NAMES.includes(call.tool) ? call.tool : 'search_records';
  if (tool === 'get_record') {
    const rec = getRecord(ctx, call.key);
    return { tool, records: rec.error ? [] : [rec], error: rec.error };
  }
  const records = searchRecords(ctx, pitch, { query: call.query, type: tool === 'project_stats' ? 'project' : call.type });
  const full = records.map((r) => ctx.byKey.get(r.key));
  return { tool, records, stats: projectStats(full) };
}

// Ready-made, labelled figures for the agents. Each one is exactly what the Clerk will recompute,
// so an agent that copies a figure cannot get the number or its meaning wrong.
export function keyFigures(ctx, pitch) {
  const out = [];
  const add = (label, statistic, field, records) => {
    const keys = records.map((r) => r.key);
    const r = compute(statistic, { field, records, pitch });
    if (r.error || !Number.isFinite(r.value)) return;
    const value = Math.abs(r.value) >= 1000 ? Math.round(r.value / 10) * 10 : Math.round(r.value);
    out.push({ label, value, statistic, field, recordKeys: keys });
  };
  const similar = findSimilar(ctx.index, pitch, { type: 'project' }).map((m) => m.record);
  const done = similar.filter((r) => r.status === 'Done');
  const timed = done.filter((r) => r.plannedWeeks && r.actualWeeks);
  const costed = done.filter((r) => r.budget && r.actualCost);
  const both = done.filter((r) => r.actualWeeks && r.actualCost);
  if (pitch.weeks) add('weeks in this pitch', 'pitch', 'weeks', []);
  if (pitch.budget) add('budget in this pitch (US dollars)', 'pitch', 'budget', []);
  if (done.length) add('number of finished similar projects', 'count', '', done);
  if (timed.length) {
    add('median weeks similar projects actually took', 'median', 'actualWeeks', timed);
    add('median weeks similar projects planned', 'median', 'plannedWeeks', timed);
    add('median % similar projects ran over their planned weeks', 'median_overrun_pct', 'weeks', timed);
  }
  if (costed.length) {
    add('median actual cost of similar projects (US dollars)', 'median', 'actualCost', costed);
    add('median % similar projects ran over budget', 'median_overrun_pct', 'cost', costed);
  }
  if (both.length) {
    add('median cost per week of similar projects (US dollars)', 'median_cost_per_week', '', both);
    if (pitch.weeks) add(`projected cost of THIS idea at its ${pitch.weeks} weeks, at that cost per week (US dollars)`, 'projected_cost', '', both);
  }
  const cancelled = similar.filter((r) => r.status === 'Cancelled');
  if (cancelled.length) add('number of similar projects that were cancelled', 'count', '', cancelled);
  if (pitch.team) {
    const busy = ctx.records.filter((r) => r.type === 'project' && r.status === 'In progress' && r.team === pitch.team);
    if (busy.length) add(`number of projects the ${pitch.team} team already has in progress`, 'count', '', busy);
  }
  const requests = ctx.records.filter((r) => r.type === 'request');
  const mine = new Set(findSimilar(ctx.index, pitch, { type: 'request', min: 0.05 }).map((m) => m.record.topic));
  const topics = [...new Set(requests.map((r) => r.topic).filter(Boolean))];
  for (const t of topics) {
    add(`customers asking for "${t}"${mine.has(t) ? ' (this idea)' : ' (a different idea)'}`, 'distinct_customers', '', requests.filter((r) => r.topic === t));
  }
  return out;
}
