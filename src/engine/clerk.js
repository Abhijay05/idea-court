// The Clerk. Not AI: plain code that checks every record and number an agent cites.
// A claim that fails is "struck from the record". Nothing an agent says reaches the screen without this check.
import { tokens } from './similar.js';
import { compute, close } from './stats.js';

export const STANCES = ['object', 'withdraw', 'satisfied'];
const ALWAYS_RELEVANT = new Set(['policy', 'goal', 'request']);
const MAX_TEXT = 500;
const KEY_RE = /\b[A-Z][A-Z0-9]{1,9}-\d+\b/g;

// Pulls every number out of a sentence, ignoring the digits inside record keys like PAY-88.
// "$71,000" -> 71000, "71k" -> 71000, "69%" -> 69, "1.5m" -> 1500000.
export function numbersIn(text) {
  const clean = String(text || '').replace(KEY_RE, ' ');
  const out = [];
  for (const m of clean.matchAll(/(?<![\w.])\$?(\d[\d,]*(?:\.\d+)?)\s*(k|m)?\b/gi)) {
    let n = Number(m[1].replace(/,/g, ''));
    if (m[2]) n *= m[2].toLowerCase() === 'k' ? 1e3 : 1e6;
    if (Number.isFinite(n)) out.push(n);
  }
  return out;
}

// A record is relevant if it is about the same thing, belongs to the same team, was linked by the user,
// or is a kind of record that applies to every idea (policies, goals, customer demand).
export function isRelevant(record, pitch = {}) {
  if (ALWAYS_RELEVANT.has(record.type)) return true;
  if ((pitch.linked || []).includes(record.key) || (pitch.mergedWith || []).includes(record.key)) return true;
  if (pitch.team && record.team === pitch.team) return true;
  const words = new Set(tokens(`${pitch.title || ''} ${pitch.text || ''}`));
  return tokens(`${record.title} ${record.text || ''}`).some((t) => words.has(t));
}

const problem = (code, message) => ({ code, message });

// claim = { stance, text, citations: [key], numbers: [{ value, unit, statistic, field, recordKeys }] }
// opts.pitchChanged: the user changed the plan since this agent's objection (lets an agent withdraw on that basis).
// Returns { verdict: 'upheld' | 'struck', problems, checked }.
export function checkClaim(claim, ctx, pitch = {}, opts = {}) {
  const problems = [];
  const checked = [];
  if (!claim || typeof claim !== 'object' || typeof claim.text !== 'string' || !claim.text.trim()) {
    return { verdict: 'struck', problems: [problem('bad-shape', 'The claim had no text.')], checked };
  }
  const stance = STANCES.includes(claim.stance) ? claim.stance : 'object';
  const citations = [...new Set((Array.isArray(claim.citations) ? claim.citations : []).map(String))];
  const numbers = Array.isArray(claim.numbers) ? claim.numbers : [];
  if (claim.text.length > MAX_TEXT) problems.push(problem('too-long', `Keep claims under ${MAX_TEXT} characters.`));

  // 1. Every cited record must exist and be visible to this user.
  const spoken = `${claim.text} ${typeof claim.fix === 'string' ? claim.fix : ''}`;
  const keysInText = [...new Set([...spoken.matchAll(KEY_RE)].map((m) => m[0]))];
  for (const key of new Set([...citations, ...keysInText])) {
    const r = ctx.byKey.get(key);
    if (!r) problems.push(problem('missing-record', `${key} is not in the records.`));
    else if (!isRelevant(r, pitch)) problems.push(problem('unrelated-record', `${key} ("${r.title}") has nothing to do with this idea.`));
  }
  for (const key of keysInText) {
    if (!citations.includes(key)) problems.push(problem('uncited-record', `${key} is named in the text but not cited.`));
  }
  if (stance === 'object' && !citations.length) problems.push(problem('no-evidence', 'An objection must cite at least one record.'));
  if (stance === 'withdraw' && !opts.pitchChanged && !citations.some((k) => (pitch.linked || []).includes(k) || (pitch.mergedWith || []).includes(k))) {
    problems.push(problem('withdraw-without-evidence', 'A withdrawal must cite the record the user linked, or follow a change to the plan.'));
  }

  // 2. Every number must be recomputed from the records it names.
  for (const n of numbers) {
    const keys = Array.isArray(n?.recordKeys) ? n.recordKeys.map(String) : [];
    const value = Number(n?.value);
    if (!Number.isFinite(value)) { problems.push(problem('bad-shape', 'A number had no value.')); continue; }
    const uncited = keys.filter((k) => !citations.includes(k));
    if (uncited.length) problems.push(problem('uncited-record', `The figure ${value} uses ${uncited.join(', ')}, which is not cited.`));
    const records = keys.map((k) => ctx.byKey.get(k)).filter(Boolean);
    if (records.length !== keys.length) continue; // already reported as missing-record
    const result = compute(n.statistic, { field: n.field, records, pitch });
    if (result.error) { problems.push(problem('cannot-check', `${value}: ${result.error}`)); continue; }
    const actual = Math.round(result.value * 100) / 100;
    checked.push({ value, unit: n.unit || '', statistic: n.statistic, field: n.field || '', recordKeys: keys, actual });
    if (!close(value, actual)) problems.push(problem('wrong-number', `Claimed ${value}, but the records give ${actual}.`));
  }

  // 3. No number may appear in the text unless it was declared above, or comes from the pitch itself.
  const allowed = [...numbers.map((n) => Number(n?.value)), pitch.weeks, pitch.budget].filter(Number.isFinite);
  for (const n of numbersIn(spoken)) {
    if (!allowed.some((a) => close(n, a))) problems.push(problem('unverified-number', `The number ${n} in the text is not backed by any record.`));
  }

  return { verdict: problems.length ? 'struck' : 'upheld', problems, checked };
}
