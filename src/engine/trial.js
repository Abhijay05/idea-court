import { buildIndex } from './similar.js';
import { DEPARTMENTS, RULES } from './rules.js';

const COST = { high: 15, medium: 8 };
export const EDITABLE = ['title', 'text', 'weeks', 'budget', 'team', 'usesCustomerData'];

export function makeContext(records, settings = {}) {
  return {
    records,
    byKey: new Map(records.map((r) => [r.key, r])),
    index: buildIndex(records),
    settings: { maxActiveProjects: 3, ...settings },
  };
}

function checkRule(rule, pitch, ctx) {
  const hit = rule.check(pitch, ctx);
  if (!hit || !hit.evidence.length) return null; // no evidence, no objection
  return { id: rule.id, department: rule.department, severity: rule.severity, claim: hit.claim, fix: hit.fix,
    evidence: [...new Set(hit.evidence.map((r) => r.key))] };
}

export function runTrial(pitch, ctx) {
  if (!pitch?.title?.trim()) throw new Error('Pitch needs a title.');
  const objections = RULES.map((r) => checkRule(r, pitch, ctx)).filter(Boolean);
  const score = Math.max(0, 100 - objections.reduce((s, o) => s + COST[o.severity], 0));
  return { pitch, objections, score, silent: DEPARTMENTS.filter((d) => !objections.some((o) => o.department === d)) };
}

// A defence never wins on wording: it changes the pitch or links a record, then the same rule runs again.
// defence = { link: 'KEY' } | { coordinate: 'KEY' } | { change: { weeks: 14 } } | { accept: true }
export function defend(pitch, ruleId, defence, ctx) {
  const rule = RULES.find((r) => r.id === ruleId);
  if (!rule) throw new Error(`Unknown objection: ${ruleId}`);
  const next = { ...pitch, linked: [...(pitch.linked || [])], mergedWith: [...(pitch.mergedWith || [])] };
  if (defence.accept) return { ruling: 'accepted', reason: 'You accepted the objection.', pitch: next };
  const key = defence.link || defence.coordinate;
  if (key && !ctx.byKey.has(key)) return { ruling: 'sustained', reason: `${key} was not found, or you cannot see it.`, pitch };
  if (defence.link) next.linked.push(defence.link);
  if (defence.coordinate) next.mergedWith.push(defence.coordinate);
  for (const [field, value] of Object.entries(defence.change || {})) {
    if (!EDITABLE.includes(field)) throw new Error(`Cannot change "${field}".`);
    next[field] = value;
  }
  const still = checkRule(rule, next, ctx);
  return still
    ? { ruling: 'sustained', reason: still.claim, pitch: next }
    : { ruling: 'overruled', reason: 'Your evidence or change answers this objection.', pitch: next };
}

export function compareTrials(before, after) {
  const ids = (t) => new Set(t.objections.map((o) => o.id));
  const [b, a] = [ids(before), ids(after)];
  return { from: before.score, to: after.score,
    resolved: [...b].filter((i) => !a.has(i)), remaining: [...b].filter((i) => a.has(i)), added: [...a].filter((i) => !b.has(i)) };
}
